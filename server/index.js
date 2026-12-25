// One command: `npm run dev` → TV screen at http://localhost:5173, phone remote at http://<lan-ip>:5173/parent
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { Rooms } from './room.js';
import { createConversation, endConversation, DEFAULT_SANTA_FACE } from './tavus.js';
import { attachGeminiProxy, DEFAULT_GEMINI_MODEL } from './gemini.js';
import { checkStarVision } from './vision.js';
import { createLiveSession, applyServerSettings, DEFAULT_OPENAI_LIVE_MODEL, DEFAULT_OPENAI_DELEGATE_MODEL, DEFAULT_OPENAI_VOICE } from './openaiLive.js';
import { checkAccess, publicOrigin, LOCKED_PAGE } from './access.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Tiny .env reader (process.loadEnvFile needs Node ≥ 20.12; this runs on any Node).
// Like loadEnvFile, it never overrides variables already set in the shell.
function loadEnv(file) {
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || m[1] in process.env) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    process.env[m[1]] = v;
  }
}
for (const f of ['.env', '.env.local']) {
  const p = path.join(root, f);
  if (fs.existsSync(p)) loadEnv(p);
}

const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';
const env = () => ({
  tavusKey: process.env.TAVUS_API_KEY || '',
  tavusReplica: process.env.TAVUS_REPLICA_ID || DEFAULT_SANTA_FACE,
  tavusPersona: process.env.TAVUS_PERSONA_ID || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  geminiVoice: process.env.GEMINI_VOICE || 'Algenib',
  openaiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_LIVE_MODEL || DEFAULT_OPENAI_LIVE_MODEL,
  openaiVoice: process.env.OPENAI_VOICE || DEFAULT_OPENAI_VOICE,
  openaiDelegate: process.env.OPENAI_DELEGATE_MODEL || DEFAULT_OPENAI_DELEGATE_MODEL
});

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

const rooms = new Rooms();
const serverLog = (room) => (text) => {
  console.log(`[${room.name}] ${text}`);
  room.addLog(text);
};

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function api(req, res, url) {
  const e = env();
  if (url.pathname === '/api/config') {
    const lan = lanAddresses().map((ip) => `http://${ip}:${PORT}`);
    const pub = publicOrigin(req);
    // Deployed: hand out the public link (with the magic key, so scanning the QR unlocks the phone).
    // This route is itself behind the gate, so only people who already have the key ever see it.
    const key = process.env.SANTA_ACCESS_KEY;
    const parentUrl = pub
      ? `${pub}/parent${key ? `?key=${encodeURIComponent(key)}` : ''}`
      : `${lan[0] || `http://localhost:${PORT}`}/parent`;
    return sendJson(res, 200, {
      tavus: { hasKey: !!e.tavusKey, replicaId: e.tavusReplica, personaId: e.tavusPersona },
      gemini: { hasKey: !!e.geminiKey, model: e.geminiModel, voice: e.geminiVoice },
      openai: { hasKey: !!e.openaiKey, model: e.openaiModel, voice: e.openaiVoice, delegateModel: e.openaiDelegate },
      lan: pub ? [] : lan,
      parentUrl
    });
  }
  if (url.pathname === '/api/qr') {
    const text = url.searchParams.get('text') || '';
    const svg = await QRCode.toString(text.slice(0, 300), { type: 'svg', margin: 1, color: { dark: '#3b1d0f', light: '#fff8e7' } });
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    return res.end(svg);
  }
  if (url.pathname === '/api/tavus/start' && req.method === 'POST') {
    const body = await readJson(req);
    const room = rooms.get(body.room);
    try {
      const out = await createConversation({
        apiKey: e.tavusKey || body.apiKey,
        replicaId: body.replicaId || e.tavusReplica,
        personaId: body.personaId || e.tavusPersona,
        cfg: body.cfg || {},
        log: serverLog(room)
      });
      serverLog(room)(`Tavus conversation ready: ${out.conversationId}`);
      return sendJson(res, 200, out);
    } catch (err) {
      serverLog(room)(`Tavus start failed: ${err.message}`);
      return sendJson(res, err.status && err.status < 500 ? err.status : 502, { error: err.message });
    }
  }
  if (url.pathname === '/api/tavus/end' && req.method === 'POST') {
    const body = await readJson(req);
    try {
      await endConversation({ apiKey: e.tavusKey || body.apiKey, conversationId: body.conversationId });
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }
  if (url.pathname === '/api/openai/session' && req.method === 'POST') {
    const body = await readJson(req);
    const room = rooms.get(body.room);
    try {
      const session = applyServerSettings(body.session, { model: process.env.OPENAI_LIVE_MODEL, voice: process.env.OPENAI_VOICE, delegateModel: process.env.OPENAI_DELEGATE_MODEL });
      const out = await createLiveSession({ apiKey: e.openaiKey || body.apiKey, session, sdp: body.sdp });
      serverLog(room)(`OpenAI Live session ${out.id || ''} (${session.model})`);
      return sendJson(res, 200, out);
    } catch (err) {
      serverLog(room)(`OpenAI Live failed: ${err.message}`);
      return sendJson(res, err.status || 502, { error: err.message });
    }
  }
  if (url.pathname === '/api/vision/check' && req.method === 'POST') {
    const body = await readJson(req);
    const out = await checkStarVision({ apiKey: e.geminiKey || body.apiKey, image: body.image, star: Number(body.star), mode: body.mode === 'day' ? 'day' : 'eve' });
    serverLog(rooms.get(body.room))(`👀 star ${body.star} check: ${out.checked ? (out.seen ? 'seen' : 'NOT seen') : `skipped (${out.error})`} ${out.what || ''}`);
    return sendJson(res, 200, out);
  }
  if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true });
  return sendJson(res, 404, { error: 'not found' });
}

// Default: build once at startup and serve static files (fast + rock-solid on the TV).
// SANTA_HOT=1 npm run dev → live Vite dev middleware for hacking on the code.
const HOT = process.env.SANTA_HOT === '1';
const dist = path.join(root, 'dist');
let vite = null;
if (HOT) {
  const { createServer: createVite } = await import('vite');
  vite = await createVite({ root, appType: 'mpa', server: { middlewareMode: true, hmr: false, ws: false }, logLevel: 'warn' });
} else {
  // Vite needs Node ^20.19 || >=22.12. On older Node (e.g. the one a managed Mac's firewall
  // allows) — or with SANTA_NO_BUILD=1 — serve the dist/ folder built earlier (`npm run build`).
  const [maj, min] = process.versions.node.split('.').map(Number);
  const viteOk = (maj === 20 && min >= 19) || (maj === 22 && min >= 12) || maj > 22;
  const haveDist = fs.existsSync(path.join(dist, 'index.html')) && fs.existsSync(path.join(dist, 'parent.html'));
  if (process.env.SANTA_NO_BUILD === '1' || !viteOk) {
    if (!haveDist) {
      console.error(`\n  ✋ No dist/ folder yet and Node ${process.versions.node} can't run Vite.\n     Run \`npm run build\` with a newer Node first (or just use \`npm run lan\`).\n`);
      process.exit(1);
    }
    console.log(`  ✨ Serving the pre-built North Pole (dist/) on Node ${process.versions.node}`);
  } else {
    const { build } = await import('vite');
    const t0 = Date.now();
    await build({ root, logLevel: 'error' });
    console.log(`  ✨ Built the North Pole in ${Date.now() - t0} ms`);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};
function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(dist, rel));
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const gate = checkAccess(req, url);
  if (!gate.ok) {
    if (gate.redirect) {
      res.writeHead(302, { Location: gate.redirect, 'Set-Cookie': gate.setCookie, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname.startsWith('/api/')) return sendJson(res, 401, { error: 'locked' });
    res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(LOCKED_PAGE);
  }
  if (url.pathname.startsWith('/api/')) {
    try {
      return await api(req, res, url);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }
  const isParent = url.pathname === '/parent' || url.pathname === '/parent/';
  if (!vite) return serveStatic(req, res, isParent ? '/parent.html' : url.pathname);
  if (isParent) req.url = `/parent.html${url.search}`;
  vite.middlewares(req, res, () => {
    res.statusCode = 404;
    res.end('Not found');
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
const geminiWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  url.searchParams.delete('key'); // WebSockets authenticate with the cookie only
  if (!checkAccess(req, url).ok) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    return;
  }
  if (url.pathname === '/ws') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      const room = rooms.get(url.searchParams.get('room') || undefined);
      ws.role = url.searchParams.get('role') === 'tv' ? 'tv' : 'parent';
      ws.isAlive = true;
      ws.on('pong', () => (ws.isAlive = true));
      room.join(ws);
      ws.on('message', (data) => {
        let msg;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }
        room.handle(ws, msg);
      });
      ws.on('close', () => room.leave(ws));
    });
  } else if (url.pathname === '/gemini') {
    geminiWss.handleUpgrade(req, socket, head, (ws) => {
      const room = rooms.get(url.searchParams.get('room') || undefined);
      attachGeminiProxy(ws, { apiKey: env().geminiKey, log: serverLog(room) });
    });
  } else {
    socket.destroy();
  }
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000).unref();

server.listen(PORT, HOST, async () => {
  const e = env();
  const lan = lanAddresses();
  const parent = `http://${lan[0] || 'localhost'}:${PORT}/parent`;
  const pub = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (pub) {
    const k = process.env.SANTA_ACCESS_KEY ? `?key=${encodeURIComponent(process.env.SANTA_ACCESS_KEY)}` : '';
    console.log(`\n🎅  Santa's Sleigh Emergency is live at ${pub}`);
    console.log(`  🔐  Access key ${k ? 'ON' : 'OFF (set SANTA_ACCESS_KEY!)'} · open ${pub}/${k ? '?key=…' : ''} on the TV laptop`);
    console.log(`  Santa provider keys: Tavus ${e.tavusKey ? '✅' : '—'}   Gemini ${e.geminiKey ? '✅' : '—'}\n`);
    return;
  }
  console.log('\n🎅  Santa\'s Sleigh Emergency is running!\n');
  console.log(`  📺  TV screen (open on the laptop): http://localhost:${PORT}`);
  console.log(`  📱  Parent remote (phone, same Wi-Fi): ${parent}`);
  console.log(`\n  Santa provider keys: Tavus ${e.tavusKey ? '✅' : '—'}   Gemini ${e.geminiKey ? '✅' : '—'}   (Rehearsal mode always works)\n`);
  try {
    console.log(await QRCode.toString(parent, { type: 'terminal', small: true }));
  } catch {
    /* optional */
  }
});
