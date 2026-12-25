// Cloudflare Worker version of server/index.js — same app, served from the edge over HTTPS.
//   • static TV + /parent pages from ./dist (Workers Static Assets, behind the access gate)
//   • /ws        → RoomDO Durable Object (one per room: TV + phone remotes, same Room logic as Node)
//   • /gemini    → GeminiProxy Durable Object (holds the key, pipes to Google's Live API)
//   • /api/*     → config, Tavus start/end, health
// Deploy: `npm run deploy`. Secrets: `npx wrangler secret put SANTA_ACCESS_KEY` (and TAVUS_API_KEY, …).
import { DurableObject } from 'cloudflare:workers';
import { Room, roomKey } from '../server/room.js';
import { createConversation, endConversation, ensurePersona, DEFAULT_SANTA_FACE } from '../server/tavus.js';
import { checkAccess, publicOrigin, LOCKED_PAGE } from '../server/access.js';
import { GEMINI_WS, DEFAULT_GEMINI_MODEL, NO_GEMINI_KEY } from '../server/geminiConfig.js';
import { checkStarVision } from '../server/vision.js';
import { createLiveSession, applyServerSettings, DEFAULT_OPENAI_LIVE_MODEL, DEFAULT_OPENAI_DELEGATE_MODEL, DEFAULT_OPENAI_VOICE } from '../server/openaiLive.js';

const json = (status, obj, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

const text = (data) => (typeof data === 'string' ? data : new TextDecoder().decode(data));

/** The bits of a Node IncomingMessage that server/access.js looks at. */
function nodeLikeReq(request, url) {
  const headers = Object.fromEntries([...request.headers].map(([k, v]) => [k.toLowerCase(), v]));
  headers['x-forwarded-proto'] = url.protocol === 'https:' ? 'https' : 'http';
  headers.host = url.host;
  return { headers, socket: {} };
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function api(request, url, env, req) {
  const p = url.pathname;
  if (p === '/api/health') return json(200, { ok: true, edge: true });
  if (p === '/api/config') {
    const pub = publicOrigin(req) || url.origin;
    const key = env.SANTA_ACCESS_KEY;
    return json(200, {
      tavus: { hasKey: !!env.TAVUS_API_KEY, replicaId: env.TAVUS_REPLICA_ID || DEFAULT_SANTA_FACE, personaId: env.TAVUS_PERSONA_ID || '' },
      gemini: { hasKey: !!env.GEMINI_API_KEY, model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL, voice: env.GEMINI_VOICE || 'Algenib' },
      openai: {
        hasKey: !!env.OPENAI_API_KEY,
        model: env.OPENAI_LIVE_MODEL || DEFAULT_OPENAI_LIVE_MODEL,
        voice: env.OPENAI_VOICE || DEFAULT_OPENAI_VOICE,
        delegateModel: env.OPENAI_DELEGATE_MODEL || DEFAULT_OPENAI_DELEGATE_MODEL
      },
      lan: [],
      parentUrl: `${pub}/parent${key ? `?key=${encodeURIComponent(key)}` : ''}`
    });
  }
  if (p === '/api/openai/session' && request.method === 'POST') {
    const body = await readJson(request);
    try {
      const session = applyServerSettings(body.session, { model: env.OPENAI_LIVE_MODEL, voice: env.OPENAI_VOICE, delegateModel: env.OPENAI_DELEGATE_MODEL });
      const out = await createLiveSession({ apiKey: env.OPENAI_API_KEY || body.apiKey, session, sdp: body.sdp });
      console.log(`[openai] live session ${out.id || ''} (${session.model}, helper ${session.delegation?.responses?.model || '-'})`);
      return json(200, out);
    } catch (err) {
      console.log(`[openai] live session failed: ${err.message}`);
      return json(err.status || 502, { error: err.message });
    }
  }
  if (p === '/api/vision/check' && request.method === 'POST') {
    const body = await readJson(request);
    const out = await checkStarVision({ apiKey: env.GEMINI_API_KEY || body.apiKey, image: body.image, star: Number(body.star), mode: body.mode === 'day' ? 'day' : 'eve' });
    console.log(`[vision] star ${body.star}: ${out.checked ? (out.seen ? 'seen' : 'NOT seen') : `skipped (${out.error})`} ${out.what || ''} ${out.model || ''}`);
    return json(200, out);
  }
  if (p === '/api/openai/models') {
    // Which GPT-Live / Realtime / backend models this OpenAI key can use. Gated like every other route.
    if (!env.OPENAI_API_KEY) return json(400, { error: 'No OPENAI_API_KEY secret yet' });
    const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` } });
    const j = await r.json();
    const ids = (j.data || []).map((m) => m.id).sort();
    return json(r.ok ? 200 : r.status, { live: ids.filter((i) => /live|realtime/i.test(i)), gpt6: ids.filter((i) => /^gpt-6/.test(i)), error: j.error?.message });
  }
  if (p === '/api/gemini/models') {
    // Which Live (voice) models this key can use. Gated like every other route.
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${env.GEMINI_API_KEY}`);
    const j = await r.json();
    const pick = (meth) => (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes(meth)).map((m) => m.name.replace('models/', ''));
    const live = pick('bidiGenerateContent');
    const generate = pick('generateContent');
    return json(r.ok ? 200 : r.status, { live, generate, error: j.error?.message });
  }
  if (p === '/api/tavus/start' && request.method === 'POST') {
    const body = await readJson(request);
    const log = (m) => console.log(`[tavus] ${m}`);
    try {
      const out = await createConversation({
        apiKey: env.TAVUS_API_KEY || body.apiKey,
        replicaId: body.replicaId || env.TAVUS_REPLICA_ID || DEFAULT_SANTA_FACE,
        personaId: body.personaId || env.TAVUS_PERSONA_ID,
        cfg: body.cfg || {},
        log
      });
      log(`conversation ready: ${out.conversationId}`);
      return json(200, out);
    } catch (err) {
      log(`start failed: ${err.message}`);
      return json(err.status && err.status < 500 ? err.status : 502, { error: err.message });
    }
  }
  // Create the Santa persona ahead of time (no call, no minutes). Save the returned id as the
  // TAVUS_PERSONA_ID secret so every call reuses it. ?force=1 makes a fresh one (e.g. after prompt edits).
  if (p === '/api/tavus/persona' && request.method === 'POST') {
    const logs = [];
    try {
      const force = url.searchParams.get('force') === '1';
      const personaId = await ensurePersona({
        apiKey: env.TAVUS_API_KEY,
        replicaId: env.TAVUS_REPLICA_ID || DEFAULT_SANTA_FACE,
        personaId: force ? undefined : env.TAVUS_PERSONA_ID,
        log: (m) => logs.push(m)
      });
      return json(200, { personaId, reused: !force && personaId === env.TAVUS_PERSONA_ID, logs });
    } catch (err) {
      return json(err.status && err.status < 500 ? err.status : 502, { error: err.message, logs });
    }
  }
  if (p === '/api/tavus/end' && request.method === 'POST') {
    const body = await readJson(request);
    try {
      await endConversation({ apiKey: env.TAVUS_API_KEY || body.apiKey, conversationId: body.conversationId });
      return json(200, { ok: true });
    } catch (err) {
      return json(502, { error: err.message });
    }
  }
  return json(404, { error: 'not found' });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const req = nodeLikeReq(request, url);
    const isUpgrade = (request.headers.get('Upgrade') || '').toLowerCase() === 'websocket';

    if (isUpgrade) url.searchParams.delete('key'); // sockets authenticate with the cookie only
    const gate = checkAccess(req, url, env.SANTA_ACCESS_KEY || '');
    if (!gate.ok) {
      if (gate.redirect) return new Response(null, { status: 302, headers: { Location: gate.redirect, 'Set-Cookie': gate.setCookie, 'Cache-Control': 'no-store' } });
      if (isUpgrade || url.pathname.startsWith('/api/')) return json(401, { error: 'locked' });
      return new Response(LOCKED_PAGE, { status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/ws' || url.pathname === '/gemini') {
      if (!isUpgrade) return new Response('Expected a WebSocket', { status: 426 });
      const room = roomKey(url.searchParams.get('room') || undefined);
      const ns = url.pathname === '/ws' ? env.ROOMS : env.GEMINI;
      // Rooms: one object per room name. Gemini: a fresh object per call (each holds one live session).
      const id = url.pathname === '/ws' ? ns.idFromName(room) : ns.newUniqueId();
      return ns.get(id).fetch(request);
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(request, url, env, req);
      } catch (err) {
        return json(500, { error: err.message });
      }
    }
    return env.ASSETS.fetch(request); // /parent → parent.html via Cloudflare's html_handling
  }
};

/** One room: the TV screen and any number of phone remotes, kept in sync. */
export class RoomDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    this.room ??= new Room(roomKey(url.searchParams.get('room') || undefined));
    const { 0: clientEnd, 1: server } = new WebSocketPair();
    server.accept();
    const client = {
      role: url.searchParams.get('role') === 'tv' ? 'tv' : 'parent',
      send: (s) => server.send(s)
    };
    this.room.join(client);
    server.addEventListener('message', (e) => {
      let msg;
      try {
        msg = JSON.parse(text(e.data));
      } catch {
        return;
      }
      this.room.handle(client, msg);
    });
    let gone = false;
    const bye = () => {
      if (gone) return;
      gone = true;
      this.room.leave(client);
      try {
        server.close(1000, 'bye');
      } catch {
        /* already closed */
      }
    };
    server.addEventListener('close', bye);
    server.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: clientEnd });
  }
}

/** Gemini Live proxy: the browser never sees the API key (unless it pasted one itself). */
export class GeminiProxy extends DurableObject {
  async fetch() {
    const { 0: clientEnd, 1: client } = new WebSocketPair();
    client.accept();
    const safeSend = (s) => {
      try {
        client.send(s);
      } catch {
        /* closed */
      }
    };
    let upstream = null;
    let first = true;
    const pending = [];

    const open = async (key) => {
      if (!key) {
        safeSend(JSON.stringify({ proxyError: NO_GEMINI_KEY }));
        client.close(1011, 'no key');
        return;
      }
      let res;
      try {
        res = await fetch(`${GEMINI_WS.replace(/^wss:/, 'https:')}?key=${encodeURIComponent(key)}`, { headers: { Upgrade: 'websocket' } });
      } catch (err) {
        res = { status: 0, statusText: err.message };
      }
      const ws = res.webSocket;
      if (!ws) {
        safeSend(JSON.stringify({ proxyError: `Gemini refused the connection (${res.status} ${res.statusText || ''})` }));
        client.close(1011, 'upstream refused');
        return;
      }
      ws.accept();
      upstream = ws;
      console.log('[gemini] connected');
      let n = 0;
      ws.addEventListener('message', async (e) => {
        try {
          const d = e.data;
          const s = typeof d === 'string' ? d : d instanceof Blob ? await d.text() : new TextDecoder().decode(d);
          if (n++ < 3) console.log(`[gemini] ← ${typeof d === 'string' ? 'text' : d?.constructor?.name} ${s.slice(0, 80)}`);
          safeSend(s);
        } catch (err) {
          console.log(`[gemini] relay error: ${err.message}`);
        }
      });
      ws.addEventListener('close', (e) => {
        console.log(`[gemini] closed (${e.code}) ${e.reason}`);
        safeSend(JSON.stringify({ proxyClosed: { code: e.code, reason: e.reason } }));
        try {
          client.close(1000, 'upstream closed');
        } catch {
          /* closed */
        }
      });
      console.log(`[gemini] flushing ${pending.length} queued message(s)`);
      for (const m of pending.splice(0)) ws.send(m);
    };

    client.addEventListener('message', (e) => {
      const data = text(e.data);
      if (first) {
        first = false;
        let key = this.env.GEMINI_API_KEY;
        try {
          const m = JSON.parse(data);
          if (m.proxyAuth) {
            open(key || m.proxyAuth.apiKey);
            return;
          }
        } catch {
          /* not an auth message */
        }
        open(key);
      }
      if (upstream) upstream.send(data);
      else pending.push(data);
    });
    client.addEventListener('close', () => {
      try {
        upstream?.close(1000, 'client left');
      } catch {
        /* closed */
      }
    });
    return new Response(null, { status: 101, webSocket: clientEnd });
  }
}
