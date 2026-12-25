// Tavus CVI: photorealistic Santa with real voice, lip-sync and webcam vision over a Daily WebRTC room.
// We use Daily's call object (not the iframe) so Santa's video renders inside our golden frame and we
// receive Tavus tool-call events (`conversation.tool_call`) as Daily app-messages.
import { parseTavusEvent, toolResultMessage } from '../../shared/tavusEvents.js';

export { parseTavusEvent, toolResultMessage };

export function createTavusProvider(ctx) {
  let call = null;
  let conv = null;
  let preparing = null;
  let stopped = false;

  const send = (event_type, properties) => {
    if (!call || !conv) return;
    try {
      call.sendAppMessage({ message_type: 'conversation', event_type, conversation_id: conv.conversationId, properties }, '*');
    } catch (e) {
      ctx.log(`sendAppMessage failed: ${e.message}`, 'warn');
    }
  };

  async function prepare() {
    if (conv) return conv;
    if (preparing) return preparing;
    preparing = (async () => {
      const res = await fetch('/api/tavus/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: ctx.room,
          cfg: { kids: ctx.cfg.kids, facts: ctx.cfg.facts, mode: ctx.cfg.mode, toy: ctx.cfg.toy },
          apiKey: ctx.cfg.tavusApiKey || undefined,
          replicaId: ctx.cfg.tavusReplicaId || undefined,
          personaId: ctx.cfg.tavusPersonaId || undefined
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Tavus start failed (${res.status})`);
      conv = json;
      return conv;
    })();
    try {
      return await preparing;
    } finally {
      preparing = null;
    }
  }

  async function onAppMessage(ev) {
    const e = parseTavusEvent(ev?.data);
    if (!e) return;
    if (e.kind === 'tool') {
      const res = await ctx.dispatch(e.name, e.args, 'santa');
      if (e.toolCallId) {
        call.sendAppMessage(toolResultMessage(conv.conversationId, e.toolCallId, res.ok ? res.result : res.error, res.ok), '*');
      }
    } else if (e.kind === 'speaking' && (e.role === 'pal' || e.role === 'replica')) {
      ctx.onSpeaking(e.on);
    } else if (e.kind === 'utterance' && e.text) {
      ctx.transcript(e.role === 'user' ? 'kids' : 'santa', e.text);
    }
  }

  return {
    kind: 'tavus',
    usesFace: false,
    prepare,
    async start() {
      ctx.setConnecting(true);
      const c = await prepare();
      const stream = ctx.getStream();
      const { default: DailyIframe } = await import('@daily-co/daily-js'); // lazy: keeps TV load fast
      call = DailyIframe.createCallObject({
        videoSource: stream?.getVideoTracks()[0] || true,
        audioSource: stream?.getAudioTracks()[0] || true,
        subscribeToTracksAutomatically: true
      });
      call.on('track-started', (ev) => {
        if (ev.participant?.local) return;
        const t = ev.track;
        if (t.kind === 'video') {
          ctx.videoEl.srcObject = new MediaStream([t]);
          ctx.videoEl.play().catch(() => {});
          ctx.showVideo(true);
          ctx.setConnecting(false);
          ctx.log('🎅 Tavus Santa video is live');
        } else if (t.kind === 'audio') {
          ctx.audioEl.srcObject = new MediaStream([t]);
          ctx.audioEl.play().catch(() => ctx.toast('Tap the screen to hear Santa'));
        }
      });
      call.on('app-message', onAppMessage);
      call.on('participant-left', (ev) => {
        if (!ev.participant?.local && !stopped) {
          ctx.log('Tavus Santa left the call');
          ctx.onRemoteEnded();
        }
      });
      call.on('error', (ev) => ctx.log(`Daily error: ${ev?.errorMsg || ev?.error?.msg || 'unknown'}`, 'error'));
      call.on('camera-error', (ev) => ctx.log(`Camera error: ${ev?.errorMsg?.errorMsg || 'unknown'}`, 'warn'));
      await call.join({ url: c.conversationUrl, ...(c.meetingToken ? { token: c.meetingToken } : {}) });
      ctx.log(`Joined Tavus room (${c.conversationId})`);
    },
    /** Make the photoreal Santa say an exact line (parent puppet lines also work in Tavus mode). */
    say(text) {
      send('conversation.echo', { modality: 'text', text, done: true });
    },
    nudge(text) {
      send('conversation.append_llm_context', { context: `Director note (never mention this to the kids): ${text}` });
    },
    notifyAction(action, result) {
      send('conversation.append_llm_context', {
        context: `Director note: the magic "${action.name}" ${JSON.stringify(action.args)} just happened on screen. ${result || ''}`
      });
    },
    async stop() {
      stopped = true;
      try {
        await call?.leave();
        await call?.destroy();
      } catch {
        /* ignore */
      }
      ctx.showVideo(false);
      if (conv) {
        fetch('/api/tavus/end', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conversationId: conv.conversationId, apiKey: ctx.cfg.tavusApiKey || undefined })
        }).catch(() => {});
      }
    }
  };
}
