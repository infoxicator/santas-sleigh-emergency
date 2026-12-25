// OpenAI GPT-Live (Live Sessions API, /v1/live/sessions) — WebRTC handshake done server-side so the key never
// reaches the browser. Mic, camera and Santa's voice then flow directly browser ⇄ OpenAI over WebRTC
// (gpt-live-1.2 takes live video only over WebRTC, and Chrome's echo cancellation works on WebRTC audio).
// Shared by the Node server and the Cloudflare Worker.

export const OPENAI_LIVE_URL = 'https://api.openai.com/v1/live/sessions';
export const DEFAULT_OPENAI_LIVE_MODEL = 'gpt-live-1.2'; // full-duplex voice + live video (Dec 2026)
export const DEFAULT_OPENAI_DELEGATE_MODEL = 'gpt-6-luna'; // backend "brain" that presses the magic buttons and sees frames
export const DEFAULT_OPENAI_VOICE = 'stone';
export const NO_OPENAI_KEY = 'No OpenAI API key: set OPENAI_API_KEY on the server (wrangler secret put OPENAI_API_KEY) or paste it in setup.';

const MODEL_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/i;

/** Server-side overrides (env) win over what the browser asked for; names are sanity-checked. */
export function applyServerSettings(session, { model, voice, delegateModel } = {}) {
  const s = structuredClone(session || {});
  const pick = (want, fallback) => (MODEL_RE.test(String(want || '')) ? String(want) : fallback);
  s.model = pick(model, pick(s.model, DEFAULT_OPENAI_LIVE_MODEL));
  if (voice || s.audio?.output?.voice) {
    s.audio = { ...(s.audio || {}), output: { ...(s.audio?.output || {}), voice: pick(voice, pick(s.audio?.output?.voice, DEFAULT_OPENAI_VOICE)) } };
  }
  if (s.delegation?.responses) s.delegation.responses.model = pick(delegateModel, pick(s.delegation.responses.model, DEFAULT_OPENAI_DELEGATE_MODEL));
  return s;
}

/**
 * POST the browser's SDP offer + session config to OpenAI; returns { sdp, id, retriedWithoutVoice }.
 * If OpenAI rejects the voice name, retries once with its default voice so Santa still answers.
 */
export async function createLiveSession({ apiKey, session, sdp, fetchImpl = fetch }) {
  if (!apiKey) throw Object.assign(new Error(NO_OPENAI_KEY), { status: 400 });
  if (!sdp || typeof sdp !== 'string') throw Object.assign(new Error('Missing SDP offer'), { status: 400 });
  const post = async (sess) => {
    const r = await fetchImpl(OPENAI_LIVE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sess, transport: { type: 'webrtc', sdp } })
    });
    let j = {};
    try {
      j = await r.json();
    } catch {
      /* non-JSON error */
    }
    return { r, j };
  };
  let { r, j } = await post(session);
  let retriedWithoutVoice = false;
  if (!r.ok && session?.audio?.output?.voice && /voice/i.test(`${j.error?.param || ''} ${j.error?.message || ''}`)) {
    const { voice, ...output } = session.audio.output;
    ({ r, j } = await post({ ...session, audio: { ...session.audio, output } }));
    retriedWithoutVoice = true;
  }
  if (!r.ok) {
    const msg = j.error?.message || `OpenAI said ${r.status}`;
    throw Object.assign(new Error(`OpenAI Live: ${msg}`), { status: r.status >= 400 && r.status < 500 ? r.status : 502 });
  }
  const answer = j.transport?.sdp;
  if (!answer) throw Object.assign(new Error('OpenAI Live returned no SDP answer'), { status: 502 });
  return { sdp: answer, id: j.session?.id || null, retriedWithoutVoice };
}
