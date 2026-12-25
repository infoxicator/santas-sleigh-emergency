import { applyAction, initialState, normalizeAction, normalizeMode, PHASES, CONTROL_TYPES } from '../src/shared/actions.js';

/**
 * One "room" = one TV screen + any number of parent remotes.
 * Transport-agnostic: clients are objects with send(string) and a role.
 */
export class Room {
  constructor(name) {
    this.name = name;
    this.clients = new Set();
    this.state = initialState();
    this.lastDrawing = null;
    this.log = [];
  }

  join(client) {
    this.clients.add(client);
    this.sendTo(client, { t: 'state', state: this.state, drawing: this.lastDrawing, log: this.log.slice(-15) });
    this.broadcastPresence();
  }

  leave(client) {
    this.clients.delete(client);
    this.broadcastPresence();
  }

  presence() {
    let tv = 0;
    let parent = 0;
    for (const c of this.clients) {
      if (c.role === 'tv') tv++;
      else if (c.role === 'parent') parent++;
    }
    return { tv, parent };
  }

  broadcastPresence() {
    this.broadcast({ t: 'presence', ...this.presence() });
  }

  sendTo(client, msg) {
    try {
      client.send(JSON.stringify(msg));
    } catch {
      /* socket gone */
    }
  }

  broadcast(msg, except) {
    const data = JSON.stringify(msg);
    for (const c of this.clients) {
      if (c === except) continue;
      try {
        c.send(data);
      } catch {
        /* ignore */
      }
    }
  }

  addLog(text, level = 'info') {
    const entry = { at: Date.now(), text: String(text).slice(0, 300), level };
    this.log.push(entry);
    if (this.log.length > 100) this.log.shift();
    this.broadcast({ t: 'log', entry });
  }

  /** Handle a parsed message from a client. Returns a short result for tests. */
  handle(client, msg) {
    if (!msg || typeof msg !== 'object') return { ok: false, error: 'bad message' };
    switch (msg.t) {
      case 'hello':
        client.role = msg.role === 'tv' ? 'tv' : 'parent';
        this.broadcastPresence();
        return { ok: true };

      case 'action': {
        const res = normalizeAction(msg.name, msg.args);
        if (!res.ok) {
          this.addLog(`Ignored ${msg.name}: ${res.error}`, 'warn');
          return res;
        }
        this.state = applyAction(this.state, res.action);
        const source = ['santa', 'parent', 'tv'].includes(msg.source) ? msg.source : 'parent';
        this.broadcast({ t: 'action', action: res.action, source, id: msg.id || null, state: this.state });
        this.addLog(`${source === 'santa' ? '🎅' : source === 'parent' ? '📱' : '📺'} ${res.action.name} ${JSON.stringify(res.action.args)}`);
        return res;
      }

      case 'control': {
        if (!CONTROL_TYPES.includes(msg.type)) return { ok: false, error: 'unknown control' };
        const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
        if (msg.type === 'reset') {
          const keep = { kids: this.state.kids, provider: this.state.provider, mode: this.state.mode };
          this.state = { ...initialState(), ...keep, phase: 'idle' };
          this.lastDrawing = null;
        } else if (msg.type === 'set_phase') {
          if (!PHASES.includes(payload.phase)) return { ok: false, error: 'bad phase' };
          this.state = { ...this.state, phase: payload.phase };
        } else if (msg.type === 'ring') {
          this.state = { ...this.state, phase: 'ringing' };
        } else if (msg.type === 'end_call') {
          this.state = { ...this.state, phase: 'goodbye' };
        }
        this.broadcast({ t: 'control', type: msg.type, payload, state: this.state });
        if (msg.type !== 'say') this.addLog(`control: ${msg.type}${payload.phase ? ` → ${payload.phase}` : ''}`);
        return { ok: true };
      }

      case 'config': {
        // TV announces kids/provider so the parent remote can show them.
        const kids = Array.isArray(msg.kids)
          ? msg.kids.slice(0, 4).map((k) => ({ name: String(k?.name || '').slice(0, 30), age: String(k?.age || '').slice(0, 3) }))
          : this.state.kids;
        const provider = ['tavus', 'gemini', 'openai', 'rehearsal'].includes(msg.provider) ? msg.provider : this.state.provider;
        const mode = msg.mode === undefined ? this.state.mode : normalizeMode(msg.mode);
        this.state = { ...this.state, kids, provider, mode };
        this.broadcast({ t: 'state', state: this.state });
        return { ok: true };
      }

      case 'drawing': {
        if (typeof msg.thumb === 'string' && msg.thumb.startsWith('data:image/') && msg.thumb.length < 400_000) {
          this.lastDrawing = { thumb: msg.thumb, title: String(msg.title || '').slice(0, 40) };
          this.broadcast({ t: 'drawing', ...this.lastDrawing }, client);
          return { ok: true };
        }
        return { ok: false, error: 'bad drawing' };
      }

      case 'status': {
        // TV-side status (Santa speaking, provider connected, errors) relayed to remotes.
        this.broadcast({ t: 'status', status: msg.status ?? null }, client);
        if (msg.log) this.addLog(msg.log, msg.level || 'info');
        return { ok: true };
      }

      case 'ping':
        this.sendTo(client, { t: 'pong' });
        return { ok: true };

      default:
        return { ok: false, error: 'unknown type' };
    }
  }
}

/** Sanitized room name (shared by the Node server and the Cloudflare Durable Object). */
export function roomKey(name = 'north-pole') {
  return String(name ?? 'north-pole').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'north-pole';
}

export class Rooms {
  constructor() {
    this.map = new Map();
  }
  get(name = 'north-pole') {
    const key = roomKey(name);
    if (!this.map.has(key)) this.map.set(key, new Room(key));
    return this.map.get(key);
  }
}
