import { describe, it, expect } from 'vitest';
import { checkStarVision, visionPrompt } from '../../server/vision.js';

const reply = (obj, ok = true) => async () => ({ ok, status: ok ? 200 : 503, json: async () => (ok ? { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } : { error: { message: 'busy' } }) });

describe('star vision check', () => {
  it('asks only about the challenge, not the claimed item', () => {
    const p = visionPrompt(1);
    expect(p).toContain('something red');
    expect(p).not.toMatch(/claim|ball|dress/i);
  });
  it('reports a thing that is not there', async () => {
    const out = await checkStarVision({ apiKey: 'k', image: 'abc', star: 1, fetchImpl: reply({ seen: false, what: 'an empty sofa' }) });
    expect(out).toMatchObject({ checked: true, seen: false, what: 'an empty sofa' });
  });
  it('confirms a thing that is there', async () => {
    const out = await checkStarVision({ apiKey: 'k', image: 'abc', star: 2, fetchImpl: reply({ seen: true, what: 'a brown teddy' }) });
    expect(out).toMatchObject({ checked: true, seen: true });
  });
  it('fails open when Google is down or there is no picture', async () => {
    expect(await checkStarVision({ apiKey: 'k', image: 'abc', star: 1, fetchImpl: reply(null, false) })).toMatchObject({ checked: false, seen: true });
    expect(await checkStarVision({ apiKey: 'k', image: '', star: 1 })).toMatchObject({ checked: false, seen: true });
    const slow = () => new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('x'), { name: 'AbortError' })), 50));
    expect(await checkStarVision({ apiKey: 'k', image: 'abc', star: 1, fetchImpl: slow, timeoutMs: 400 })).toMatchObject({ checked: false, error: 'timeout' });
  });
});
