// OpenAI GPT-Live (gpt-live-1.2 by default): full-duplex voice + LIVE camera video over WebRTC.
// The server does the SDP handshake with the key (/api/openai/session); media then flows browser ⇄ OpenAI.
// GPT-Live's voice layer has no tools itself: it "delegates" to a backend Responses model that sees sampled
// camera frames and calls our magic functions (award_star, trigger_effect, …), which we run here.
// Santa's mouth follows the real output audio level.
import { TOOL_DEFS, goalsFor } from '../../shared/actions.js';
import { buildFullPrompt, buildGreeting } from '../../shared/santaPrompt.js';
import { DEFAULT_OPENAI_LIVE_MODEL, DEFAULT_OPENAI_DELEGATE_MODEL, DEFAULT_OPENAI_VOICE } from '../../../server/openaiLive.js';
import { unlockAudio } from '../audio.js';
import { claimedStars } from './gemini.js';

const clip = (s, n = 1800) => (s.length > n ? s.slice(0, n) : s); // append events take ≤500 tokens

/** Voice-layer addendum: GPT-Live can't call tools, it asks its backend helper. */
const LIVE_DELEGATION = `HOW YOUR MAGIC WORKS ON THIS CALL (important)
- You have no buttons yourself. Your backend helper has every magic tool and sees the camera.
- Wherever the instructions above say to call or use a tool, DELEGATE to your backend helper instead and say what should
  happen, e.g. "Award star 1: Mia is holding up a red fire truck" or "Play the jingle bells effect".
Delegation policy
Delegate to the backend when:
- a child shows or does a star challenge (so the star can be checked and lit),
- it's time for a magic effect, the sleigh launch, a present drop, or capturing a drawing.
Do not delegate when:
- you are just chatting, asking a question, or waiting for the kids.
- Never say tool names out loud. While the helper works, keep chatting warmly ("Let me check my magic window…").`;

/** Backend (Responses model) instructions: it presses the buttons, honestly. */
export function backendInstructions(mode) {
  const day = mode === 'day';
  return `You are the magic helper behind Santa on a live video call with two young children. Santa (the voice) delegates to you.
Use the functions to make the magic happen on the kids' TV, then reply with ONE short sentence Santa can say (kid-friendly, warm).
You receive sampled camera frames. Only call award_star when the frames REALLY show the challenge being done; if they don't,
do not award it and reply with a gentle sentence asking the kids to hold it up to the magic window.
Stars, in order:
${goalsFor(mode).map((g) => `${g.n}. ${g.title}: ${g.hint}`).join('\n')}
With a star, also trigger an effect: ${day ? '1 magic_sparkles, 2 rudolph_glow' : '1 rudolph_glow, 2 magic_sparkles'}, 3 reindeer_jump, 5 jingle_bells. For star 4, call
capture_drawing_to_sleigh while the drawing is visible, then award_star 4. Only call launch_sleigh after all 5 stars.
The function results tell you what happened (a star may come back "did NOT light" after the app's own camera check: believe it).${day ? '\nToday is Christmas Day: on the TV the stars are shown as THANK-YOU HEARTS, so in your sentence for Santa always say "heart", never "star".' : ''}`;
}

/** The session config sent (via our server) with the WebRTC offer. */
export function buildLiveSession(cfg, { model, voice, delegateModel } = {}) {
  return {
    model: model || DEFAULT_OPENAI_LIVE_MODEL,
    instructions: `${buildFullPrompt(cfg)}\n\n${LIVE_DELEGATION}`,
    speech_eagerness: 'low', // little kids pause mid-sentence: don't jump in
    audio: { output: { voice: voice || DEFAULT_OPENAI_VOICE } },
    input: [
      {
        type: 'message',
        role: 'developer',
        content: [{ type: 'input_text', text: `The video call just connected and you can see the kids. Say hello with: "${buildGreeting(cfg)}" Then ask them ONE simple question and wait for their answer.` }]
      }
    ],
    delegation: {
      type: 'responses',
      responses: {
        model: delegateModel || DEFAULT_OPENAI_DELEGATE_MODEL,
        instructions: backendInstructions(cfg.mode),
        tools: TOOL_DEFS.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false })),
        tool_choice: 'auto',
        parallel_tool_calls: true
      }
    }
  };
}

/** Pull a function call out of a delegated backend event (`response.event` envelope), tolerating shape variants. */
export function functionCallFrom(evt) {
  const inner = evt?.event || evt;
  if (!inner || inner.type !== 'response.output_item.done') return null;
  const item = inner.item || inner.output_item || inner;
  if (item?.type !== 'function_call' || !item.name) return null;
  let args = item.arguments;
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args || '{}');
    } catch {
      args = {};
    }
  }
  return { callId: item.call_id || item.id, name: item.name, args: args || {} };
}

/** Prefer H.264 for the camera (gpt-live-1.2 requires it in the offer). */
function preferH264(transceiver) {
  try {
    const caps = RTCRtpSender.getCapabilities?.('video');
    if (!caps || !transceiver.setCodecPreferences) return;
    const h264 = caps.codecs.filter((c) => /h264/i.test(c.mimeType));
    const rest = caps.codecs.filter((c) => !/h264/i.test(c.mimeType));
    if (h264.length) transceiver.setCodecPreferences([...h264, ...rest]);
  } catch {
    /* browser decides */
  }
}

export function createOpenAIProvider(ctx) {
  let pc = null;
  let dc = null;
  let stopped = false;
  let raf = 0;
  let analyser = null;
  let speaking = false;
  let quietSince = 0;
  let flushTimer = 0;
  let santaTurn = '';
  let lastAwardAt = 0;
  const pending = new Map(); // delegation_id → function calls waiting for that helper turn to finish

  const send = (obj) => dc && dc.readyState === 'open' && dc.send(JSON.stringify(obj));
  const append = (type, content) => send({ type, delegation_id: null, content: clip(content) });

  function mouthLoop() {
    const data = new Uint8Array(256);
    const tick = () => {
      let level = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        level = Math.sqrt(sum / data.length);
      }
      ctx.face.setMouth(Math.min(1, level * 5));
      const now = performance.now();
      if (level > 0.02) {
        quietSince = now;
        if (!speaking) {
          speaking = true;
          ctx.onSpeaking(true);
        }
      } else if (speaking && now - quietSince > 450) {
        speaking = false;
        ctx.onSpeaking(false);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  function attachRemoteAudio(stream) {
    // Chrome only routes WebRTC audio into Web Audio if it is also attached to a media element.
    const el = ctx.audioEl || new Audio();
    el.srcObject = stream;
    el.autoplay = true;
    el.play?.().catch(() => {});
    const ac = unlockAudio();
    analyser = ac.createAnalyser();
    analyser.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(analyser); // level only (the element plays the sound)
  }

  // Transcripts arrive as deltas with no "turn complete": flush after a short pause.
  function transcript(who, text) {
    ctx.transcriptChunk(who, text);
    if (who === 'santa') santaTurn += text;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      ctx.transcriptFlush();
      checkStarClaims();
      santaTurn = '';
    }, 1200);
  }

  /** Santa said a star is glowing that isn't lit: have him take it back (same safety net as Gemini). */
  function checkStarClaims() {
    const st = ctx.getState?.();
    if (!st) return;
    for (const n of claimedStars(santaTurn)) {
      if (n === 0 ? Date.now() - lastAwardAt < 15000 : st.stars[n - 1]) continue;
      ctx.log(`Santa said ${n ? `star ${n}` : 'a star'} is lit but it isn't: asking him to correct himself`, 'warn');
      append('session.instructions.append', `Director note, never mention it: you said ${n ? `star ${n} is` : 'a star'} glowing, but it is NOT lit yet. Gently correct yourself ("Oops, not yet! Show me again!") and wait.`);
      return;
    }
  }

  function sendOutput(call, output) {
    send({ type: 'response.item.create', item: { type: 'function_call_output', call_id: call.callId, output } });
  }

  /** Run one helper turn's calls. Stars first: if the camera check refuses one, skip the celebration that came with it. */
  async function runBatch(calls) {
    const ordered = [...calls].sort((a, b) => (b.name === 'award_star') - (a.name === 'award_star'));
    let refused = false;
    for (const call of ordered) {
      if (refused && (call.name === 'trigger_effect' || call.name === 'santa_react')) {
        sendOutput(call, 'Skipped: the star did not light, so no celebration yet.');
        continue;
      }
      const res = await ctx.dispatch(call.name, call.args, 'santa');
      if (call.name === 'award_star') {
        if (res.ok && /did NOT light/.test(res.result || '')) refused = true;
        else if (res.ok) lastAwardAt = Date.now();
      }
      sendOutput(call, res.ok ? res.result : `Error: ${res.error}`);
    }
  }

  async function onEvent(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'session.output_transcript.delta':
        if (msg.delta) transcript('santa', msg.delta);
        break;
      case 'session.input_transcript.delta':
        if (msg.delta) transcript('kids', msg.delta);
        break;
      case 'session.delegation.created':
        ctx.log(`🎅 Santa asked his magic helper (${msg.delegation?.target || msg.target || 'backend'})`);
        break;
      case 'response.event': {
        const id = msg.delegation_id || 'session';
        const call = functionCallFrom(msg);
        if (call) {
          if (!pending.has(id)) pending.set(id, []);
          pending.get(id).push(call);
        }
        const innerType = msg.event?.type;
        if (/^response\.(completed|done|failed|incomplete)$/.test(innerType || '') && pending.has(id)) {
          const calls = pending.get(id);
          pending.delete(id);
          await runBatch(calls);
          if (calls.length) send({ type: 'response.create' }); // let the backend finish with the results
        }
        break;
      }
      case 'error':
        ctx.log(`OpenAI Live error: ${msg.error?.message || JSON.stringify(msg.error || msg)}`, 'error');
        break;
      case 'session.closed':
        ctx.log(`OpenAI Live session ended (${msg.reason || 'closed'})`, stopped ? 'info' : 'warn');
        if (!stopped && msg.reason !== 'close_requested') ctx.toast?.('Santa’s line dropped… ring again ✨');
        break;
      default:
        break;
    }
  }

  return {
    kind: 'openai',
    usesFace: true,
    async prepare() {},
    async start() {
      stopped = false;
      ctx.setConnecting(true);
      const server = ctx.server?.openai || {};
      const stream = ctx.getStream();
      pc = new RTCPeerConnection();
      pc.ontrack = (e) => {
        if (e.track.kind === 'audio') attachRemoteAudio(e.streams[0] || new MediaStream([e.track]));
      };
      pc.onconnectionstatechange = () => {
        if (!stopped && (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')) {
          ctx.log(`OpenAI Live connection ${pc.connectionState}`, 'warn');
        }
      };
      const mic = stream?.getAudioTracks()[0];
      if (mic) pc.addTrack(mic, stream);
      else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        ctx.log('No microphone: OpenAI Santa can only see, not hear.', 'warn');
      }
      // Live camera video (gpt-live-1.2): a send-only H.264 video section in the offer.
      const cam = stream?.getVideoTracks()[0];
      const vt = pc.addTransceiver('video', { direction: 'sendonly' });
      preferH264(vt);
      if (cam) await vt.sender.replaceTrack(cam);
      else ctx.log('No camera: OpenAI Santa cannot see the kids', 'warn');

      dc = pc.createDataChannel('oai-events'); // must exist before the offer
      const opened = new Promise((resolve, reject) => {
        dc.onopen = resolve;
        setTimeout(() => reject(new Error('OpenAI Live took too long to connect')), 20000);
      });
      dc.onmessage = (e) => onEvent(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const session = buildLiveSession(ctx.cfg, { model: server.model, voice: server.voice, delegateModel: server.delegateModel });
      const r = await fetch('/api/openai/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sdp: pc.localDescription.sdp, session, room: ctx.room, apiKey: ctx.cfg.openaiApiKey || undefined })
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out.sdp) throw new Error(out.error || `OpenAI Live handshake failed (${r.status})`);
      if (out.retriedWithoutVoice) ctx.log('OpenAI did not know that voice name: using its default voice', 'warn');
      await pc.setRemoteDescription({ type: 'answer', sdp: out.sdp });
      await opened;
      ctx.setConnecting(false);
      ctx.log(`🎅 OpenAI Santa connected (${session.model}, helper ${session.delegation.responses.model})`);
      mouthLoop();
    },
    say(text) {
      append('session.commentary.append', `Say this now, warmly, in Santa's voice: "${text}"`);
    },
    nudge(text) {
      append('session.instructions.append', `Director note, never mention it to the kids: ${text}`);
    },
    notifyAction(action, result) {
      append('session.thinking.append', `The magic "${action.name}" ${JSON.stringify(action.args)} just happened on the kids' screen. React with delight. ${result || ''}`);
    },
    stop() {
      stopped = true;
      clearTimeout(flushTimer);
      cancelAnimationFrame(raf);
      try {
        send({ type: 'session.close' });
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        try {
          dc?.close();
          pc?.close();
        } catch {
          /* ignore */
        }
      }, 300);
      if (ctx.audioEl) ctx.audioEl.srcObject = null;
      ctx.face.setMouth(0);
      if (speaking) ctx.onSpeaking(false);
    }
  };
}
