// Gemini Live (free tier): real-time voice + camera vision + function calling.
// Audio and video go through our server's /gemini WebSocket proxy (the key stays server-side).
// Santa's mouth follows the actual output audio amplitude.
import { TOOL_DEFS } from '../../shared/actions.js';
import { buildFullPrompt } from '../../shared/santaPrompt.js';
import { geminiModelChain, isModelBusy } from '../../../server/geminiConfig.js';
import { unlockAudio } from '../audio.js';
import { jpegFrame } from '../camera.js';

const WORKLET = `
class Mic16k extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.ratio = sampleRate / 16000; this.acc = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += 1;
      if (this.acc >= this.ratio) { this.acc -= this.ratio; this.buf.push(ch[i]); }
    }
    if (this.buf.length >= 1600) {
      const out = new Int16Array(this.buf.length);
      for (let i = 0; i < this.buf.length; i++) { const s = Math.max(-1, Math.min(1, this.buf[i])); out[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
      this.port.postMessage(out.buffer, [out.buffer]);
      this.buf = [];
    }
    return true;
  }
}
registerProcessor('mic-16k', Mic16k);`;

/** Gemini's function declarations accept an OpenAPI subset: drop min/max to be safe. */
export function geminiTools() {
  const strip = (schema) => {
    if (!schema || typeof schema !== 'object') return schema;
    const { minimum, maximum, ...rest } = schema;
    if (rest.properties) rest.properties = Object.fromEntries(Object.entries(rest.properties).map(([k, v]) => [k, strip(v)]));
    return rest;
  };
  return [{ functionDeclarations: TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, parameters: strip(t.parameters) })) }];
}

export const DEFAULT_GEMINI_VOICE = 'Algenib';
/** British Santa. gemini-2.5 native-audio rejects languageCode (closes the socket), so only send it to newer models. */
export function speechConfigFor(model, voice) {
  const sc = { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || DEFAULT_GEMINI_VOICE } } };
  if (!/gemini-2\.5|gemini-2\.0/.test(model)) sc.languageCode = 'en-GB';
  return sc;
}

export function buildSetup(cfg, { model, voice, handle } = {}) {
  return {
    setup: {
      model: model.startsWith('models/') ? model : `models/${model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: speechConfigFor(model, cfg.geminiVoice || voice)
      },
      systemInstruction: { parts: [{ text: buildFullPrompt(cfg) }] },
      tools: geminiTools(),
      outputAudioTranscription: {},
      inputAudioTranscription: {},
      // Without compression, audio+video sessions stop after ~2 minutes. Sliding window = unlimited length.
      contextWindowCompression: { slidingWindow: {} },
      // Lets us reconnect (Google recycles connections every ~10 min) without Santa forgetting the story.
      sessionResumption: handle ? { handle } : {}
    }
  };
}

const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function bytesToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const SPOKEN_TOOL_RE = new RegExp(`\\b(${TOOL_DEFS.map((t) => t.name).join('|')})\\s*\\(([^)]*)\\)`, 'g');

/** Find tool calls the model read out loud, e.g. 'award_star(itemSeen="red ball", starNumber=1)'. */
export function spokenToolCalls(text) {
  const out = [];
  for (const m of String(text || '').matchAll(SPOKEN_TOOL_RE)) {
    const args = {};
    for (const a of m[2].matchAll(/(\w+)\s*[=:]\s*("([^"]*)"|'([^']*)'|[\w#.-]+)/g)) {
      const raw = a[3] ?? a[4] ?? a[2];
      args[a[1]] = /^\d+$/.test(raw) ? Number(raw) : raw;
    }
    // positional forms like award_star(1) or trigger_effect("rudolph_glow")
    const pos = m[2].trim().match(/^"?([\w#-]+)"?$/);
    if (pos && !Object.keys(args).length) {
      const def = TOOL_DEFS.find((t) => t.name === m[1]);
      const key = def?.parameters?.required?.[0] || Object.keys(def?.parameters?.properties || {})[0];
      if (key) args[key] = /^\d+$/.test(pos[1]) ? Number(pos[1]) : pos[1];
    }
    out.push({ name: m[1], args });
  }
  return out;
}

const ORDINALS = { first: 1, one: 1, '1': 1, second: 2, two: 2, '2': 2, third: 3, three: 3, '3': 3, fourth: 4, four: 4, '4': 4, fifth: 5, five: 5, '5': 5 };

/** Star numbers Santa claims are lit, e.g. "the second star is glowing", "star number one is lit", "that's star two!". */
export function claimedStars(text) {
  const w = '(first|second|third|fourth|fifth|one|two|three|four|five|[1-5])';
  const res = [
    new RegExp(`\\b${w}\\s+(?:magic\\s+|thank-you\\s+)?(?:star|heart)\\s+(?:is|'s)\\s+(?:now\\s+)?(?:\\w+\\s+)?(?:lit|glowing|shining|sparkling)`, 'gi'),
    new RegExp(`\\b(?:star|heart)\\s+(?:number\\s+)?${w}\\s+(?:is\\s+)?(?:now\\s+)?(?:lit|glowing|shining)`, 'gi'),
    new RegExp(`\\bthat(?:'s| is)\\s+(?:star|heart)\\s+(?:number\\s+)?${w}\\b`, 'gi')
  ];
  const generic = /\b(?:a|another|our|the)\s+(?:magic\s+|thank-you\s+)?(?:star|heart)\s+(?:just\s+)?(?:lit\s+up|is\s+(?:now\s+)?(?:lit|glowing|shining))/i;
  const out = new Set();
  for (const re of res) for (const m of String(text || '').matchAll(re)) out.add(ORDINALS[m[1].toLowerCase()]);
  if (!out.size && generic.test(String(text || ''))) out.add(0);
  return [...out];
}

/** A short recap so a different model can pick the story up mid-call. */
function storyRecap(st) {
  const lit = (st?.stars || []).filter(Boolean).length;
  const where = st?.phase === 'flight' || st?.phase === 'finale' ? (st?.mode === 'day' ? 'the reindeer are already on their victory lap' : 'the sleigh is already flying and dropping presents') : `${lit} of 5 ${st?.mode === 'day' ? 'thank-you hearts are glowing' : 'magic stars are lit'}`;
  return `(Director note, never mention it: the call blipped for a moment. Do NOT greet again. Say something like "Oops! The North Pole wind wobbled my magic mirror!" and carry on the adventure: ${where}. Keep saying the kids' names exactly as described.)`;
}

export function createGeminiProvider(ctx) {
  const models = geminiModelChain(ctx.server?.gemini?.model);
  let modelIdx = 0;
  let lastClose = null; // { code, reason } of the most recent upstream close
  let needRecap = false;
  let ws = null;
  let stopped = false;
  let mediaStarted = false;
  let resumeHandle = null;
  let reconnecting = false;
  let micNode = null;
  let micSrc = null;
  let frameTimer = null;
  let raf = 0;
  let nextTime = 0;
  let speakingUntil = 0;
  let turnSaid = ''; // what Santa has said so far this turn (for the spoken-tool safety net)
  const turnTools = new Set();
  let lastAwardAt = 0;
  const sources = new Set();
  let analyser = null;
  let outGain = null;

  const sendJson = (obj) => ws && ws.readyState === 1 && ws.send(JSON.stringify(obj));
  const sendText = (text, turnComplete = true) => sendJson({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete } });

  function playPcm(b64) {
    const ac = unlockAudio();
    if (!analyser) {
      analyser = ac.createAnalyser();
      analyser.fftSize = 512;
      outGain = ac.createGain();
      outGain.gain.value = 1.4;
      outGain.connect(analyser).connect(ac.destination);
    }
    const bytes = b64ToBytes(b64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const buf = ac.createBuffer(1, pcm.length, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(outGain);
    nextTime = Math.max(nextTime, ac.currentTime + 0.06);
    src.start(nextTime);
    nextTime += buf.duration;
    speakingUntil = nextTime;
    sources.add(src);
    src.onended = () => sources.delete(src);
    ctx.onSpeaking(true);
  }

  function flushAudio() {
    for (const s of sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    sources.clear();
    nextTime = 0;
    speakingUntil = 0;
  }

  function mouthLoop() {
    const ac = unlockAudio();
    const data = new Uint8Array(256);
    let wasSpeaking = false;
    const tick = () => {
      let level = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        level = Math.sqrt(sum / data.length);
      }
      ctx.face.setMouth(Math.min(1, level * 5));
      const speaking = ac.currentTime < speakingUntil;
      if (wasSpeaking && !speaking) ctx.onSpeaking(false);
      wasSpeaking = speaking;
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  async function startMic() {
    const stream = ctx.getStream();
    const track = stream?.getAudioTracks()[0];
    if (!track) {
      ctx.log('No microphone: Gemini Santa can only see, not hear.', 'warn');
      return;
    }
    const ac = unlockAudio();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ac.audioWorklet.addModule(url);
    micSrc = ac.createMediaStreamSource(new MediaStream([track]));
    micNode = new AudioWorkletNode(ac, 'mic-16k');
    const silent = ac.createGain();
    silent.gain.value = 0;
    micSrc.connect(micNode).connect(silent).connect(ac.destination);
    // Half-duplex echo guard: while Santa's voice is (still) coming out of the speakers, send silence instead of
    // the mic, or he hears himself and starts answering his own sentences. TVs, Bluetooth and AirPlay add delay,
    // so wait for the device's reported output latency plus a room-echo margin.
    const echoTail = () => 0.6 + (ac.outputLatency || 0) + (ac.baseLatency || 0);
    ctx.log(`Mic echo guard: ${echoTail().toFixed(2)} s after Santa stops talking`);
    micNode.port.onmessage = (e) => {
      const quiet = ac.currentTime < speakingUntil + echoTail();
      const data = quiet ? new ArrayBuffer(e.data.byteLength) : e.data; // zeros keep the stream's timing intact
      sendJson({ realtimeInput: { audio: { data: bytesToB64(data), mimeType: 'audio/pcm;rate=16000' } } });
    };
  }

  /** Safety net: the model sometimes SAYS a tool ("award_star(starNumber=1)") instead of calling it. Press it for him. */
  function catchSpokenTools() {
    for (const hit of spokenToolCalls(turnSaid)) {
      const sig = `${hit.name}:${JSON.stringify(hit.args)}`;
      if (turnTools.has(hit.name) || turnTools.has(sig)) continue;
      turnTools.add(sig);
      ctx.log(`Santa said "${hit.name}" out loud instead of pressing it: pressing it for him`, 'warn');
      Promise.resolve(ctx.dispatch(hit.name, hit.args, 'santa')).then((res) =>
        sendText(`(Director note: you said a magic button out loud instead of pressing it. I pressed it for you. Result: ${res.ok ? res.result : res.error} Never say tool names out loud; press them silently.)`)
      );
    }
  }

  /** Santa said "the second star is glowing!" but never pressed award_star: have him gently take it back. */
  function checkStarClaims() {
    const st = ctx.getState?.();
    if (!st) return;
    for (const n of claimedStars(turnSaid)) {
      // n = 0 means "a star just lit up" (no number): fine if a star really lit in the last few seconds.
      if (n === 0 ? Date.now() - lastAwardAt < 15000 : st.stars[n - 1]) continue;
      ctx.log(`Santa said ${n ? `star ${n}` : 'a star'} is lit but didn't award it: asking him to correct himself`, 'warn');
      sendText(`(Director note: you just said ${n ? `star ${n} is` : 'a star'} glowing, but it is NOT lit: you did not use the award_star tool, and only do that once you truly see the challenge done. Gently correct yourself, e.g. "Oops, not yet! Show me again!", then wait.)`);
      return;
    }
  }

  function startFrames() {
    let missed = 0;
    let blind = false;
    frameTimer = setInterval(() => {
      const data = jpegFrame(ctx.kidVideo, 640);
      if (data) {
        sendJson({ realtimeInput: { video: { data, mimeType: 'image/jpeg' } } });
        if (blind) sendText('(Director note: the camera works again. You can see the kids now.)');
        missed = 0;
        blind = false;
      } else if (++missed === 3 && !blind) {
        blind = true;
        ctx.log('No camera picture: Santa cannot see the kids right now', 'warn');
        sendText('(Director note: the camera is NOT working, you cannot see anything. Do not pretend to see. Ask the kids to TELL you instead.)');
      }
    }, 1000);
  }

  async function onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : await raw.text());
    } catch {
      return;
    }
    if (msg.proxyError) throw new Error(msg.proxyError);
    if (msg.proxyClosed) {
      lastClose = msg.proxyClosed;
      ctx.log(`Gemini closed: ${msg.proxyClosed.reason || msg.proxyClosed.code}`, isModelBusy(lastClose) ? 'warn' : 'error');
      return;
    }
    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
      resumeHandle = msg.sessionResumptionUpdate.newHandle;
    }
    if (msg.setupComplete) {
      ctx.setConnecting(false);
      if (mediaStarted) {
        ctx.log(`🎅 Gemini Santa reconnected${needRecap ? ` on ${models[modelIdx]}` : ' (story kept)'}`);
        if (needRecap) sendText(storyRecap(ctx.getState?.()));
        needRecap = false;
        return;
      }
      mediaStarted = true;
      ctx.log(`🎅 Gemini Santa connected (${models[modelIdx]})`);
      await startMic().catch((e) => ctx.log(`Mic failed: ${e.message}`, 'warn'));
      startFrames();
      // Give the model a first frame, then ask for the greeting.
      setTimeout(() => sendText(`(The video call just connected. Say hello with: "${ctx.greeting}" Then ask them ONE simple question and wait for their answer.)`), 1200);
      return;
    }
    const sc = msg.serverContent;
    if (sc) {
      for (const part of sc.modelTurn?.parts || []) {
        if (part.inlineData?.data && /audio/.test(part.inlineData.mimeType || 'audio')) playPcm(part.inlineData.data);
      }
      if (sc.interrupted) flushAudio();
      if (sc.outputTranscription?.text) {
        ctx.transcriptChunk('santa', sc.outputTranscription.text);
        turnSaid += sc.outputTranscription.text;
        catchSpokenTools();
      }
      if (sc.inputTranscription?.text) ctx.transcriptChunk('kids', sc.inputTranscription.text);
      if (sc.turnComplete) {
        ctx.transcriptFlush();
        checkStarClaims();
        turnSaid = '';
        turnTools.clear();
      }
    }
    if (msg.toolCall?.functionCalls?.length) {
      const functionResponses = [];
      // Stars first: if the camera check refuses one, skip the celebration effects that came with it.
      const calls = [...msg.toolCall.functionCalls].sort((a, b) => (b.name === 'award_star') - (a.name === 'award_star'));
      let refused = false;
      for (const fc of calls) {
        turnTools.add(fc.name);
        if (refused && (fc.name === 'trigger_effect' || fc.name === 'santa_react')) {
          functionResponses.push({ id: fc.id, name: fc.name, response: { result: 'Skipped: the star did not light, so no celebration yet.' } });
          continue;
        }
        const res = await ctx.dispatch(fc.name, fc.args || {}, 'santa');
        if (fc.name === 'award_star') {
          if (res.ok && /did NOT light/.test(res.result || '')) refused = true;
          else if (res.ok) lastAwardAt = Date.now();
        }
        functionResponses.push({ id: fc.id, name: fc.name, response: res.ok ? { result: res.result } : { error: res.error } });
      }
      sendJson({ toolResponse: { functionResponses } });
    }
    if (msg.goAway) {
      ctx.log('Gemini is recycling the connection: reconnecting seamlessly…', 'warn');
      reconnect();
    }
  }

  /** Open a socket and resolve on setupComplete. Messages are handled by onMessage. */
  function openSocket(handle) {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = new WebSocket(`${proto}://${location.host}/gemini?room=${encodeURIComponent(ctx.room)}`);
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        err ? reject(err) : resolve(sock);
      };
      sock.onopen = () => {
        sock.send(JSON.stringify({ proxyAuth: { apiKey: ctx.cfg.geminiApiKey || undefined } }));
        sock.send(JSON.stringify(buildSetup(ctx.cfg, { model: models[modelIdx], voice: ctx.server.gemini.voice, handle })));
      };
      sock.onmessage = async (ev) => {
        if (sock !== ws && settled) return; // an old socket still draining after a swap
        const text = typeof ev.data === 'string' ? ev.data : await ev.data.text();
        if (!settled && text.includes('setupComplete')) {
          ws = sock; // swap in before handling so greeting / media use the new socket
          done();
        }
        try {
          await onMessage(text);
        } catch (e) {
          if (!settled) done(e);
          else ctx.log(e.message, 'error');
        }
      };
      sock.onclose = (ev) => {
        if (!settled) return done(new Error(`Gemini connection closed (${ev.code})`));
        if (sock === ws && !stopped) {
          ctx.log(`Gemini connection dropped (${ev.code}); reconnecting…`, 'warn');
          reconnect();
        }
      };
      setTimeout(() => done(new Error('Gemini took too long to connect')), 15000);
    });
  }

  /** Move to the next model in the chain (a resume handle can't cross models, so recap instead). */
  function switchModel() {
    if (modelIdx >= models.length - 1) return false;
    modelIdx++;
    lastClose = null;
    resumeHandle = null;
    if (mediaStarted) needRecap = true;
    ctx.log(`Google says Santa's line is busy: switching to ${models[modelIdx]}`, 'warn');
    return true;
  }

  async function reconnect() {
    if (reconnecting || stopped) return;
    reconnecting = true;
    const old = ws;
    for (let attempt = 1; attempt <= 4 && !stopped; attempt++) {
      if (isModelBusy(lastClose)) switchModel();
      try {
        await openSocket(resumeHandle);
        if (old && old !== ws) {
          try {
            old.close();
          } catch {
            /* already closed */
          }
        }
        reconnecting = false;
        return;
      } catch (e) {
        ctx.log(`Reconnect attempt ${attempt} failed: ${e.message}`, 'warn');
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    reconnecting = false;
    if (!stopped) {
      ctx.log('Gemini Santa could not reconnect. Use the phone script lines, or end and ring again.', 'error');
      ctx.toast?.('Santa’s line is crackly… ring again ✨');
    }
  }

  return {
    kind: 'gemini',
    usesFace: true,
    async prepare() {},
    async start() {
      stopped = false;
      ctx.setConnecting(true);
      mouthLoop();
      for (;;) {
        try {
          await openSocket(null);
          return;
        } catch (e) {
          if (stopped || !switchModel()) throw e;
        }
      }
    },
    say(text) {
      sendText(`(Say exactly this, warmly, in Santa's voice, then wait: "${text}")`);
    },
    nudge(text) {
      sendText(`(Director note, never mention it to the kids: ${text})`);
    },
    notifyAction(action, result) {
      sendText(`(Director note: the magic "${action.name}" ${JSON.stringify(action.args)} just happened on screen. React with delight. ${result || ''})`);
    },
    stop() {
      stopped = true;
      clearInterval(frameTimer);
      cancelAnimationFrame(raf);
      flushAudio();
      try {
        micSrc?.disconnect();
        micNode?.disconnect();
      } catch {
        /* ignore */
      }
      ws?.close();
      ctx.face.setMouth(0);
    }
  };
}
