// "Did Santa really see it?" — a quick second opinion from a fast Gemini vision model before a star lights.
// Shared by the Node server and the Cloudflare Worker. Fails OPEN: if Google is slow or down, the star is allowed.

export const VISION_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];

/** What each star needs to be visible in a single camera frame (jumps and shouts can't be checked from a still). */
export const STAR_TARGETS = {
  1: 'something red (a red toy, clothing, book or any red object)',
  2: 'something soft and cuddly (a teddy, stuffed animal, plush toy, blanket or pillow)',
  3: 'at least one child',
  4: 'a drawing, picture or piece of paper with drawing on it',
  5: 'at least one child'
};

// The claimed item is deliberately left out: "red ball" vs a red blanket must still count as "something red".
/** Christmas Day "thank-you stars". */
export const DAY_TARGETS = {
  1: 'a toy, present or gift being shown (any toy, game, book or new thing counts)',
  2: 'something soft and cuddly (a teddy, stuffed animal, plush toy, blanket or pillow)',
  3: 'at least one child',
  4: 'a drawing, card, picture or piece of paper with drawing on it',
  5: 'at least one child'
};

export const targetsFor = (mode) => (mode === 'day' ? DAY_TARGETS : STAR_TARGETS);

// The fast vision model sometimes answers seen=false while describing exactly the right thing
// ("seen": false, "what": "a red square"). If its own description names the target, trust the description.
const TARGET_WORDS = {
  eve: { 1: /\bred\b/i, 2: /teddy|plush|stuffed|soft|cuddly|blanket|pillow|cushion/i, 3: /child|girl|boy|kid|toddler|baby/i, 4: /drawing|picture|paper|sketch/i, 5: /child|girl|boy|kid|toddler|baby/i },
  day: { 1: /toy|present|gift|game|book|doll|puzzle|box|lego/i, 2: /teddy|plush|stuffed|soft|cuddly|blanket|pillow|cushion/i, 3: /child|girl|boy|kid|toddler|baby/i, 4: /drawing|picture|paper|card|sketch/i, 5: /child|girl|boy|kid|toddler|baby/i }
};
export function describesTarget(star, mode, what) {
  const re = TARGET_WORDS[mode === 'day' ? 'day' : 'eve'][star];
  const s = String(what || '');
  return !!re && re.test(s) && !/\b(no|not|none|without|empty)\b/i.test(s);
}

export function visionPrompt(star, mode) {
  const target = targetsFor(mode)[star] || 'at least one child';
  return [
    'This is one webcam frame from a family video call with young children.',
    `Question: is ${target} clearly visible in this frame?`,
    'Be generous with real things, but never imagine things that are not there.',
    'Reply as JSON: {"seen": true|false, "what": "<under 10 words: the matching thing, or what is visible instead>"}'
  ].filter(Boolean).join('\n');
}

/**
 * @returns {Promise<{checked: boolean, seen: boolean, what?: string, model?: string, error?: string}>}
 *   checked=false means we could not verify (no key/image, timeout, API error) and the caller should allow.
 */
export async function checkStarVision({ apiKey, image, star, mode, fetchImpl = fetch, timeoutMs = 4500 }) {
  if (!apiKey || !image) return { checked: false, seen: true, error: !apiKey ? 'no key' : 'no image' };
  const body = {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: image } }, { text: visionPrompt(star, mode) }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { seen: { type: 'BOOLEAN' }, what: { type: 'STRING' } }, required: ['seen', 'what'] }
    }
  };
  const deadline = Date.now() + timeoutMs;
  let lastErr = 'unknown';
  for (const model of VISION_MODELS) {
    const left = deadline - Date.now();
    if (left < 300) break;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), left);
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ac.signal
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      const out = JSON.parse(text);
      const what = String(out.what || '').slice(0, 80);
      return { checked: true, seen: !!out.seen || describesTarget(star, mode, what), what, model };
    } catch (e) {
      lastErr = e.name === 'AbortError' ? 'timeout' : e.message;
    } finally {
      clearTimeout(timer);
    }
  }
  return { checked: false, seen: true, error: lastErr };
}
