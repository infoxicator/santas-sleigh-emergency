import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { parseTavusEvent, toolResultMessage } from '../../src/shared/tavusEvents.js';
import { buildSetup, geminiTools } from '../../src/tv/providers/gemini.js';
import { attachGeminiProxy } from '../../server/gemini.js';

// tavus.js writes a persona cache to cwd: run those tests in a temp dir.
let tavus;
const cwd = process.cwd();
beforeAll(async () => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'santa-')));
  tavus = await import('../../server/tavus.js');
});
afterAll(() => process.chdir(cwd));

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method, body, headers: init.headers });
    const handler = routes.shift();
    const [status, json] = handler(url, body);
    return { ok: status < 300, status, statusText: String(status), text: async () => JSON.stringify(json) };
  };
  fn.calls = calls;
  return fn;
}

describe('Tavus server helper', () => {
  it('creates a persona with the 6 tools + raven perception, then a personalized conversation', async () => {
    const f = fakeFetch([
      () => [200, { persona_id: 'p123' }],
      () => [200, { conversation_id: 'c1', conversation_url: 'https://tavus.daily.co/c1' }]
    ]);
    const out = await tavus.createConversation({
      apiKey: 'k',
      replicaId: 'rSANTA',
      cfg: { kids: [{ name: 'Mia', age: '5' }, { name: 'Leo', age: '2' }], facts: 'loves unicorns' },
      fetchImpl: f
    });
    expect(out).toMatchObject({ conversationId: 'c1', conversationUrl: 'https://tavus.daily.co/c1', personaId: 'p123' });
    const [persona, conv] = f.calls;
    expect(persona.url).toBe('https://tavusapi.com/v2/personas');
    expect(persona.headers['x-api-key']).toBe('k');
    expect(persona.body.default_replica_id).toBe('rSANTA');
    expect(persona.body.layers.llm.tools.map((t) => t.function.name)).toContain('capture_drawing_to_sleigh');
    expect(persona.body.layers.perception.perception_model).toBe('raven-0');
    expect(conv.url).toBe('https://tavusapi.com/v2/conversations');
    expect(conv.body).toMatchObject({ persona_id: 'p123', replica_id: 'rSANTA' });
    expect(conv.body.conversational_context).toContain('Mia, age 5');
    expect(conv.body.custom_greeting).toContain('Mia and Leo');
  });

  it('reuses the cached persona on the next call', async () => {
    const f = fakeFetch([() => [200, { conversation_id: 'c2', conversation_url: 'https://x/c2' }]]);
    const out = await tavus.createConversation({ apiKey: 'k', replicaId: 'rSANTA', fetchImpl: f });
    expect(out.personaId).toBe('p123');
    expect(f.calls).toHaveLength(1);
  });

  it('falls back to simpler persona bodies, and to pal_id/face_id naming, on 400s', async () => {
    const f = fakeFetch([
      () => [400, { message: 'unknown field ambient_awareness_queries' }],
      () => [400, { message: 'bad perception' }],
      () => [200, { persona_id: 'p9' }],
      () => [400, { message: 'replica_id is deprecated' }],
      () => [200, { conversation_id: 'c3', conversation_url: 'https://x/c3' }]
    ]);
    const out = await tavus.createConversation({ apiKey: 'k', replicaId: 'rOTHER', fetchImpl: f });
    expect(out.conversationId).toBe('c3');
    expect(f.calls[2].body.layers.perception).toBeUndefined();
    expect(f.calls[4].body).toMatchObject({ pal_id: 'p9', face_id: 'rOTHER' });
  });

  it('stops immediately on auth errors with a helpful message', async () => {
    const f = fakeFetch([() => [401, { message: 'Invalid access token' }]]);
    await expect(tavus.createConversation({ apiKey: 'bad', replicaId: 'rNEW', fetchImpl: f })).rejects.toThrow(/401.*Invalid access token/);
    expect(f.calls).toHaveLength(1);
  });

  it('uses a provided persona id without creating one', async () => {
    const f = fakeFetch([() => [200, { conversation_id: 'c4', conversation_url: 'https://x/c4' }]]);
    await tavus.createConversation({ apiKey: 'k', personaId: 'pMINE', fetchImpl: f });
    expect(f.calls[0].body.persona_id).toBe('pMINE');
    expect(f.calls[0].body.replica_id).toBeUndefined();
  });

  it('requires an API key', async () => {
    await expect(tavus.createConversation({ apiKey: '' })).rejects.toThrow(/Missing Tavus API key/);
  });
});

describe('Tavus app-message parsing', () => {
  it('parses LLM and perception tool calls', () => {
    expect(
      parseTavusEvent({ message_type: 'conversation', event_type: 'conversation.tool_call', properties: { tool_call_id: 't1', name: 'award_star', arguments: '{"starNumber":1}' } })
    ).toEqual({ kind: 'tool', toolCallId: 't1', name: 'award_star', args: '{"starNumber":1}', perception: false });
    expect(parseTavusEvent({ event_type: 'conversation.perception_tool_call', properties: { name: 'award_star', arguments: '{}' } }).perception).toBe(true);
  });
  it('parses speaking + utterance events (new and legacy names)', () => {
    expect(parseTavusEvent({ event_type: 'conversation.started_speaking', properties: { role: 'pal' } })).toEqual({ kind: 'speaking', role: 'pal', on: true });
    expect(parseTavusEvent({ event_type: 'conversation.replica.stopped_speaking', properties: {} })).toEqual({ kind: 'speaking', role: 'replica', on: false });
    expect(parseTavusEvent({ event_type: 'conversation.utterance', properties: { role: 'user', speech: 'a red truck!' } })).toEqual({ kind: 'utterance', role: 'user', text: 'a red truck!' });
    expect(parseTavusEvent(null)).toBeNull();
  });
  it('builds tool_result messages', () => {
    expect(toolResultMessage('c1', 't1', 'Star 1 is lit')).toEqual({
      message_type: 'conversation',
      event_type: 'conversation.tool_result',
      conversation_id: 'c1',
      properties: { tool_call_id: 't1', output: 'Star 1 is lit', status: 'success' }
    });
    expect(toolResultMessage('c1', 't1', 'nope', false).properties.status).toBe('error');
  });
});

describe('Gemini Live', () => {
  it('builds an audio setup with Santa prompt + function declarations', () => {
    const s = buildSetup({ kids: [{ name: 'Mia' }] }, { model: 'gemini-x', voice: 'Charon' }).setup;
    expect(s.model).toBe('models/gemini-x');
    expect(s.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(s.systemInstruction.parts[0].text).toContain('Mia');
    const decl = s.tools[0].functionDeclarations;
    expect(decl).toHaveLength(6);
    const star = geminiTools()[0].functionDeclarations.find((d) => d.name === 'award_star');
    expect(star.parameters.properties.starNumber.minimum).toBeUndefined();
  });
  it('speaks as a British Santa: en-GB on new models, never on 2.5 (it rejects languageCode)', () => {
    const s = buildSetup({ kids: [] }, { model: 'gemini-4-live' }).setup;
    expect(s.generationConfig.speechConfig).toEqual({ voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Algenib' } }, languageCode: 'en-GB' });
    expect(s.systemInstruction.parts[0].text).toMatch(/BRITISH Father Christmas/);
    const old = buildSetup({ kids: [] }, { model: 'gemini-2.5-flash-native-audio-latest', voice: 'Charon' }).setup;
    expect(old.generationConfig.speechConfig.languageCode).toBeUndefined();
    expect(old.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Charon');
    const picked = buildSetup({ kids: [], geminiVoice: 'Gacrux' }, { model: 'gemini-4-live', voice: 'Algenib' }).setup;
    expect(picked.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Gacrux');
  });

  it('proxy refuses politely without a key', () => {
    const ws = new EventEmitter();
    ws.sent = [];
    ws.readyState = 1;
    ws.send = (m) => ws.sent.push(JSON.parse(m));
    ws.close = () => (ws.closed = true);
    attachGeminiProxy(ws, { apiKey: '' });
    ws.emit('message', Buffer.from(JSON.stringify({ proxyAuth: {} })));
    expect(ws.sent[0].proxyError).toMatch(/GEMINI_API_KEY/);
    expect(ws.closed).toBe(true);
  });
});

describe('Gemini long calls', () => {
  it('enables sliding-window compression (no 2-minute cap) and session resumption', () => {
    const s = buildSetup({ kids: [] }, { model: 'm', voice: 'Charon' }).setup;
    expect(s.contextWindowCompression).toEqual({ slidingWindow: {} });
    expect(s.sessionResumption).toEqual({});
    expect(buildSetup({}, { model: 'm', handle: 'h1' }).setup.sessionResumption).toEqual({ handle: 'h1' });
  });
});

describe('gemini model fallback', async () => {
  const { geminiModelChain, isModelBusy, DEFAULT_GEMINI_MODEL } = await import('../../server/geminiConfig.js');
  it('starts with gemini-4-live and falls back without duplicates', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-4-live');
    expect(geminiModelChain()).toEqual(['gemini-4-live', 'gemini-3.8-live', 'gemini-2.5-flash-native-audio-latest']);
    expect(geminiModelChain('models/gemini-3.8-live')).toEqual(['gemini-3.8-live', 'gemini-2.5-flash-native-audio-latest']);
  });
  it('recognises "busy" closes from Google', () => {
    expect(isModelBusy({ code: 1011, reason: 'This model is currently experiencing high demand.' })).toBe(true);
    expect(isModelBusy({ code: 1008, reason: 'models/x is not found for API version v1beta' })).toBe(true);
    expect(isModelBusy({ code: 1000, reason: '' })).toBe(false);
    expect(isModelBusy(null)).toBe(false);
  });
});

describe('spoken tool safety net', async () => {
  const { spokenToolCalls } = await import('../../src/tv/providers/gemini.js');
  it('parses tool calls read out loud', () => {
    expect(spokenToolCalls('Snowy is cheering! award_star(itemSeen="red object", starNumber=1, accentColor="red")')).toEqual([
      { name: 'award_star', args: { itemSeen: 'red object', starNumber: 1, accentColor: 'red' } }
    ]);
    expect(spokenToolCalls('award_star(2) and trigger_effect("magic_sparkles")')).toEqual([
      { name: 'award_star', args: { starNumber: 2 } },
      { name: 'trigger_effect', args: { kind: 'magic_sparkles' } }
    ]);
    expect(spokenToolCalls('Ho ho ho! That is star number one!')).toEqual([]);
  });
});

describe('spoken star claims', async () => {
  const { claimedStars } = await import('../../src/tv/providers/gemini.js');
  it('spots claims that a star is lit', () => {
    expect(claimedStars('Look at that, the second star is glowing too!')).toEqual([2]);
    expect(claimedStars("That's star number one! Snowy is dancing")).toEqual([1]);
    expect(claimedStars('The first star is shining bright!')).toEqual([1]);
    expect(claimedStars('Star 3 is lit!')).toEqual([3]);
    expect(claimedStars('Look, a star just lit up! Now we need something soft.')).toEqual([0]);
  });
  it('ignores asks and plans', () => {
    expect(claimedStars("Let's find star number two. Can you grab something soft?")).toEqual([]);
    expect(claimedStars('My sleigh lost its five Magic Stars.')).toEqual([]);
  });
});
