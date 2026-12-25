import { describe, it, expect } from 'vitest';
import { createLiveSession, applyServerSettings, DEFAULT_OPENAI_LIVE_MODEL } from '../../server/openaiLive.js';
import { buildLiveSession, functionCallFrom } from '../../src/tv/providers/openai.js';

const cfg = { kids: [{ name: 'Niamh', say: 'Neeve', age: '6' }, { name: 'Aoife', say: 'Eefa', age: '3' }], toy: 'Snowy' };

describe('GPT-Live session config', () => {
  const s = buildLiveSession(cfg, {});
  it('defaults to gpt-live-1.2 with a voice, a greeting and the magic functions on the backend', () => {
    expect(DEFAULT_OPENAI_LIVE_MODEL).toBe('gpt-live-1.2');
    expect(s.model).toBe('gpt-live-1.2');
    expect(s.audio.output.voice).toBeTruthy();
    expect(s.input[0]).toMatchObject({ type: 'message', role: 'developer' });
    expect(s.input[0].content[0].type).toBe('input_text');
    expect(s.input[0].content[0].text).toContain('Hello Neeve and Eefa');
    expect(s.delegation.type).toBe('responses');
    const names = s.delegation.responses.tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['award_star', 'trigger_effect', 'launch_sleigh', 'drop_present']));
    expect(s.delegation.responses.tools[0]).toMatchObject({ type: 'function', strict: false });
    expect(s.instructions).toContain('DELEGATE');
    expect(s.instructions).toContain('ALWAYS say it exactly like "Neeve"');
  });
  it('lets the server override model, voice and helper model (and rejects junk names)', () => {
    const o = applyServerSettings(s, { model: 'gpt-live-1.1', voice: 'marin', delegateModel: 'gpt-6-sol' });
    expect([o.model, o.audio.output.voice, o.delegation.responses.model]).toEqual(['gpt-live-1.1', 'marin', 'gpt-6-sol']);
    expect(applyServerSettings({ ...s, model: 'bad model; drop' }).model).toBe('gpt-live-1.2');
  });
});

describe('GPT-Live handshake', () => {
  const ok = (body, status = 201) => ({ ok: status < 300, status, json: async () => body });
  it('posts session + webrtc offer with the key and returns the answer', async () => {
    let sent;
    const out = await createLiveSession({
      apiKey: 'sk-test',
      session: { model: 'gpt-live-1.2' },
      sdp: 'v=0 offer',
      fetchImpl: async (url, opts) => {
        sent = { url, opts, body: JSON.parse(opts.body) };
        return ok({ session: { id: 'live_1' }, transport: { type: 'webrtc', sdp: 'v=0 answer' } });
      }
    });
    expect(sent.url).toBe('https://api.openai.com/v1/live/sessions');
    expect(sent.opts.headers.Authorization).toBe('Bearer sk-test');
    expect(sent.body).toEqual({ session: { model: 'gpt-live-1.2' }, transport: { type: 'webrtc', sdp: 'v=0 offer' } });
    expect(out).toEqual({ sdp: 'v=0 answer', id: 'live_1', retriedWithoutVoice: false });
  });
  it('retries without the voice if OpenAI rejects the voice name', async () => {
    const bodies = [];
    const out = await createLiveSession({
      apiKey: 'k',
      session: { model: 'gpt-live-1.2', audio: { output: { voice: 'stone' } } },
      sdp: 'o',
      fetchImpl: async (u, o) => {
        bodies.push(JSON.parse(o.body));
        return bodies.length === 1 ? ok({ error: { message: 'Invalid voice', param: 'session.audio.output.voice' } }, 400) : ok({ transport: { sdp: 'a' } });
      }
    });
    expect(bodies[1].session.audio.output.voice).toBeUndefined();
    expect(out.retriedWithoutVoice).toBe(true);
  });
  it('explains a missing key and passes OpenAI errors through', async () => {
    await expect(createLiveSession({ apiKey: '', session: {}, sdp: 'o' })).rejects.toThrow(/OPENAI_API_KEY/);
    await expect(createLiveSession({ apiKey: 'k', session: {}, sdp: 'o', fetchImpl: async () => ok({ error: { message: 'model not found' } }, 404) })).rejects.toThrow(/model not found/);
  });
});

describe('delegated function calls', () => {
  it('reads function calls from response.event envelopes', () => {
    const evt = { type: 'response.event', delegation_id: 'd1', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c1', name: 'award_star', arguments: '{"starNumber":1}' } } };
    expect(functionCallFrom(evt)).toEqual({ callId: 'c1', name: 'award_star', args: { starNumber: 1 } });
    expect(functionCallFrom({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'message' } } })).toBeNull();
    expect(functionCallFrom({ type: 'response.event', event: { type: 'response.completed' } })).toBeNull();
  });
});
