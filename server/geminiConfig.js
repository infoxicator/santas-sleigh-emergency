// Shared by the Node proxy (server/gemini.js) and the Cloudflare Worker (worker/index.js).
export const GEMINI_WS =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

// gemini-4-live: fastest to answer (~0.5 s), says the kids' names right, and actually waits to SEE a
// challenge before awarding a star. If Google says it's busy, the TV falls back down this list.
export const DEFAULT_GEMINI_MODEL = 'gemini-4-live';
export const GEMINI_FALLBACK_MODELS = ['gemini-3.8-live', 'gemini-2.5-flash-native-audio-latest'];

/** Model order to try: the configured one first, then the fallbacks. */
export function geminiModelChain(primary = DEFAULT_GEMINI_MODEL) {
  const clean = (m) => String(m || '').replace(/^models\//, '');
  return [clean(primary) || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
}

/** Upstream close that means "try another model" (overloaded, quota, or model unavailable). */
export function isModelBusy(close) {
  if (!close) return false;
  return close.code === 1011 || close.code === 1013 || /demand|overload|unavailable|capacity|exhausted|quota|not found|not supported/i.test(close.reason || '');
}

export const NO_GEMINI_KEY = 'No Gemini API key: set GEMINI_API_KEY on the server or paste it in setup.';
