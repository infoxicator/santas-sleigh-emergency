// Tavus CVI (Conversational Video Interface) server-side helper.
// The API key never reaches the browser: the TV asks this server to create a conversation,
// then joins the returned Daily WebRTC room directly.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { TOOL_DEFS } from '../src/shared/actions.js';
import { SANTA_PERSONA, buildKidsContext, buildGreeting } from '../src/shared/santaPrompt.js';

const API = 'https://tavusapi.com/v2';

// Tavus's stock "Santa" face (Phoenix-3), listed in docs.tavus.io/sections/faces/stock-face-model-map.
export const DEFAULT_SANTA_FACE = 'raa1d440ec4a';
const CACHE_FILE = path.resolve(process.cwd(), '.santa-cache.json');

// Persona ids are cached on disk locally; on Cloudflare (no writable disk) they live in memory.
let memCache = {};
function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return memCache;
  }
}
function writeCache(c) {
  memCache = c;
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(c, null, 2));
  } catch {
    /* read-only fs is fine */
  }
}

export class TavusError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function tavusFetch(fetchImpl, apiKey, method, url, body) {
  const res = await fetchImpl(`${API}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = json?.message || json?.error || text || res.statusText;
    throw new TavusError(`Tavus ${method} ${url} → ${res.status}: ${String(msg).slice(0, 300)}`, res.status, json);
  }
  return json;
}

export function personaTools() {
  // Inline OpenAI-style function tools (legacy persona format, still accepted by /v2/personas).
  return TOOL_DEFS.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }));
}

/** Candidate persona bodies, richest first: we fall back if Tavus rejects optional fields. */
export function personaBodies(replicaId) {
  const base = {
    persona_name: "Santa - Sleigh Emergency",
    system_prompt: SANTA_PERSONA,
    pipeline_mode: 'full',
    ...(replicaId ? { default_replica_id: replicaId } : {})
  };
  const tools = personaTools();
  return [
    {
      ...base,
      layers: {
        llm: { tools },
        perception: {
          perception_model: 'raven-0',
          ambient_awareness_queries: [
            'Is a child holding up something red? What is it exactly?',
            'Is a child holding a teddy, stuffed animal, pillow or blanket?',
            'Are the children jumping or flapping their arms?',
            'Is a child holding up a paper drawing? What is drawn on it?',
            'Are the children waving?'
          ]
        }
      }
    },
    { ...base, layers: { llm: { tools }, perception: { perception_model: 'raven-0' } } },
    { ...base, layers: { llm: { tools } } }
  ];
}

function fingerprint(replicaId) {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify({ replicaId, p: SANTA_PERSONA, t: TOOL_DEFS }))
    .digest('hex')
    .slice(0, 12);
}

export async function ensurePersona({ apiKey, replicaId, personaId, fetchImpl = fetch, log = () => {} }) {
  if (personaId) return personaId;
  const fp = fingerprint(replicaId);
  const cache = readCache();
  if (cache.personas?.[fp]) return cache.personas[fp];

  let lastErr;
  for (const body of personaBodies(replicaId)) {
    try {
      const res = await tavusFetch(fetchImpl, apiKey, 'POST', '/personas', body);
      const id = res.persona_id || res.pal_id || res.id;
      if (!id) throw new TavusError('Tavus did not return a persona id', 500, res);
      cache.personas = { ...(cache.personas || {}), [fp]: id };
      writeCache(cache);
      log(`Created Tavus Santa persona ${id}`);
      return id;
    } catch (e) {
      lastErr = e;
      if (e.status && e.status !== 400 && e.status !== 422) throw e; // auth / quota errors: stop
      log(`Persona attempt rejected (${e.message}); trying a simpler persona…`);
    }
  }
  throw lastErr;
}

export async function createConversation({ apiKey, replicaId, personaId, cfg = {}, fetchImpl = fetch, log = () => {} }) {
  if (!apiKey) throw new TavusError('Missing Tavus API key', 400);
  const pid = await ensurePersona({ apiKey, replicaId, personaId, fetchImpl, log });
  const common = {
    conversation_name: `Santa call ${new Date().toISOString().slice(0, 16)}`,
    conversational_context: buildKidsContext(cfg),
    custom_greeting: buildGreeting(cfg),
    properties: { max_call_duration: 1200, participant_left_timeout: 30, participant_absent_timeout: 120 }
  };
  const bodies = [
    { ...common, persona_id: pid, ...(replicaId ? { replica_id: replicaId } : {}) },
    { ...common, pal_id: pid, ...(replicaId ? { face_id: replicaId } : {}) }
  ];
  let lastErr;
  for (const body of bodies) {
    try {
      const res = await tavusFetch(fetchImpl, apiKey, 'POST', '/conversations', body);
      const url = res.conversation_url || res.room_url;
      if (!url) throw new TavusError('Tavus did not return a conversation_url', 500, res);
      return { conversationId: res.conversation_id, conversationUrl: url, personaId: pid, meetingToken: res.meeting_token || null };
    } catch (e) {
      lastErr = e;
      if (e.status && e.status !== 400 && e.status !== 422) throw e;
    }
  }
  throw lastErr;
}

export async function endConversation({ apiKey, conversationId, fetchImpl = fetch }) {
  if (!apiKey || !conversationId) return;
  await tavusFetch(fetchImpl, apiKey, 'POST', `/conversations/${encodeURIComponent(conversationId)}/end`);
}

/** Server-side "director note": quietly append context to the live conversation. */
export async function sendAppMessage({ apiKey, conversationId, event, fetchImpl = fetch }) {
  await tavusFetch(fetchImpl, apiKey, 'POST', `/conversations/${encodeURIComponent(conversationId)}/send-app-message`, event);
}
