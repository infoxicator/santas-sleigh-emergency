import { createLink, roomName } from '../shared/link.js';
import { normalizeAction, applyAction, initialState, toolResultText, STAR_COLORS, modeForDate, normalizeMode } from '../shared/actions.js';
import { buildGreeting, toyName, spokenKids } from '../shared/santaPrompt.js';
import { fillNames, findLine } from '../shared/script.js';
import { createFx } from './fx.js';
import { createScene } from './scene.js';
import { createPhotoSanta } from './photoSanta.js';
import * as sfx from './audio.js';
import * as cam from './camera.js';
import { createRehearsalProvider } from './providers/rehearsal.js';
import { createTavusProvider } from './providers/tavus.js';
import { createGeminiProvider } from './providers/gemini.js';
import { createOpenAIProvider } from './providers/openai.js';
import QRCode from 'qrcode';
import { targetsFor } from '../../server/vision.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const els = {
  app,
  stars: $('stars'),
  stageInner: $('stage-inner'),
  ornament: $('ornament'),
  ornamentImg: $('ornament-img'),
  bubble: $('kid-bubble'),
  flash: $('flash'),
  wand: $('wand'),
  rooftops: $('rooftops'),
  countdown: $('countdown'),
  moodPop: $('mood-pop')
};

const fx = createFx($('fx'));
const scene = createScene({ fx, els });
const face = createPhotoSanta($('santa-face'));
window.__santaFace = face; // test hook
$('caller-face').innerHTML = '<img class="caller-photo" src="/santa/santa.jpg" alt="Santa" />';

const CFG_KEY = 'santa-cfg-v1';
let cfg = loadCfg();
let server = { tavus: { hasKey: false }, gemini: { hasKey: false, model: '', voice: 'Charon' }, openai: { hasKey: false }, parentUrl: '' };
let state = initialState();
let provider = null;
let stopRing = null;
let stopMusic = null;
let drawingCaptured = false;
const litStars = new Set();

// ---------------------------------------------------------------- helpers
function loadCfg() {
  try {
    return JSON.parse(localStorage.getItem(CFG_KEY)) || {};
  } catch {
    return {};
  }
}
function saveCfg() {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  } catch {
    /* private mode */
  }
}
let toastT;
function toast(text, ms = 3500) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}
function log(text, level = 'info') {
  console[level === 'error' ? 'error' : 'log'](`[santa] ${text}`);
  link.send({ t: 'status', log: text, level });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setPhase(phase, { broadcast = true } = {}) {
  if (app.dataset.phase === phase) return;
  app.dataset.phase = phase;
  window.__phase = phase;
  if (broadcast) link.send({ t: 'control', type: 'set_phase', payload: { phase } });
  if (phase === 'idle' || phase === 'goodbye') {
    stopMusic ||= sfx.startMusicBox();
  } else {
    stopMusic?.();
    stopMusic = null;
  }
  if (phase !== 'ringing') {
    stopRing?.();
    stopRing = null;
  }
}

// ---------------------------------------------------------------- action runner (sequential)
let chain = Promise.resolve();
function enqueue(fn) {
  chain = chain
    .then(async () => {
      const t0 = performance.now();
      await Promise.race([fn(), sleep(9000)]);
      if (window.__debugQueue) console.log(`[queue] ${Math.round(performance.now() - t0)}ms`);
    })
    .catch((e) => console.error(e));
  return chain;
}

async function captureDrawing(title = 'Magic Drawing') {
  await scene.wandFlash();
  let url = cam.snapshot($('kid-video'));
  if (!url) url = placeholderDrawing(title);
  drawingCaptured = true;
  await scene.flyDrawingToSleigh(url);
  const thumb = cam.snapshot($('kid-video'), { maxW: 360, quality: 0.7 }) || url;
  link.send({ t: 'drawing', thumb: url.length < 380000 ? url : thumb, title });
  window.__lastDrawing = url;
}

function placeholderDrawing(title) {
  const c = document.createElement('canvas');
  c.width = c.height = 400;
  const g = c.getContext('2d');
  g.fillStyle = '#fffdf5';
  g.fillRect(0, 0, 400, 400);
  g.font = '220px serif';
  g.textAlign = 'center';
  g.fillText('⭐', 200, 270);
  g.font = 'bold 34px sans-serif';
  g.fillStyle = '#c8102e';
  g.fillText(title.slice(0, 18), 200, 360);
  return c.toDataURL('image/png');
}

async function runAction(action) {
  const { name, args } = action;
  switch (name) {
    case 'santa_react':
      scene.mood(args.mood);
      face.setMood(args.mood);
      if (args.mood === 'love') face.wave();
      break;
    case 'trigger_effect':
      ({
        snow_storm: () => scene.snowStorm(),
        jingle_bells: () => scene.jingle(),
        magic_sparkles: () => scene.sparkles(),
        rudolph_glow: () => scene.rudolphGlow(true),
        reindeer_jump: () => scene.reindeerJump()
      })[args.kind]?.();
      await sleep(400);
      break;
    case 'award_star': {
      const n = args.starNumber;
      const color = args.accentColor || STAR_COLORS[n - 1];
      if (litStars.has(n)) {
        scene.sparkles(color);
        break;
      }
      litStars.add(n);
      if (n === 1) {
        await scene.rudolphGlow(true);
        await scene.lightStar(1, color, { fromBubble: false });
      } else if (n === 2) {
        await scene.lightStar(2, color);
        scene.goldenWrap();
      } else if (n === 3) {
        scene.reindeerJump();
        await scene.lightStar(3, color);
      } else if (n === 4) {
        if (!drawingCaptured) await captureDrawing(args.itemSeen && !/^Star \d$/.test(args.itemSeen) ? args.itemSeen : 'Magic Drawing');
        await scene.lightStar(4, color);
      } else {
        await scene.lightStar(5, color);
        face.wave();
      }
      if (litStars.size === 5) {
        await sleep(500);
        sfx.cheer();
        for (let i = 0; i < 5; i++) setTimeout(() => scene.randomFirework(), i * 380);
        els.stars.classList.add('all');
      }
      break;
    }
    case 'capture_drawing_to_sleigh':
      await captureDrawing(args.title);
      break;
    case 'launch_sleigh':
      if (app.dataset.phase === 'flight') break;
      await scene.launch(() => setPhase('flight'));
      break;
    case 'drop_present':
      if (app.dataset.phase !== 'flight') {
        await scene.launch(() => setPhase('flight'));
        await sleep(1500);
      }
      await scene.dropPresent(args.side, args.color);
      break;
  }
}

/**
 * Second opinion before a star lights: grab the camera frame NOW and ask a quick vision model whether the
 * thing is really there. Returns refusal text for Santa, or null to allow. Fails open (slow/down → allow).
 */
async function verifyStar(action) {
  const n = action.args.starNumber;
  const image = cam.jpegFrame($('kid-video'), 640);
  if (!image) {
    log(`👀 Star ${n}: no camera picture to check, allowing it`, 'warn');
    return null;
  }
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5500);
    const r = await fetch('/api/vision/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image, star: n, mode: callMode(), room: roomName(), apiKey: cfg.geminiApiKey || undefined }),
      signal: ac.signal
    }).finally(() => clearTimeout(timer));
    const v = await r.json();
    if (!v.checked) {
      log(`👀 Star ${n}: couldn't double-check (${v.error}), allowing it`, 'warn');
      return null;
    }
    if (v.seen) {
      log(`👀 Star ${n} confirmed on camera: ${v.what}`);
      return null;
    }
    log(`👀 Star ${n} NOT lit: Santa said "${action.args.itemSeen || '?'}" but the camera shows ${v.what}`, 'warn');
    return `Star ${n} did NOT light: the camera does not show ${targetsFor(callMode())[n]} right now (what is really visible: ${v.what}). Do not say the star is lit and do not pretend you saw it. Kindly tell the kids you can't quite see it yet and ask them to hold it up close to the magic window. Then stop talking and wait for them.`;
  } catch (e) {
    log(`👀 Star ${n}: check failed (${e.name === 'AbortError' ? 'timeout' : e.message}), allowing it`, 'warn');
    return null;
  }
}

/** Entry point for Santa tool calls (Tavus / Gemini). Returns text for the model. */
async function dispatch(name, args, source = 'santa') {
  const res = normalizeAction(name, args);
  if (!res.ok) {
    log(`Santa tool rejected: ${name}: ${res.error}`, 'warn');
    return { ok: false, error: res.error };
  }
  if (source === 'santa' && res.action.name === 'award_star' && !state.stars[res.action.args.starNumber - 1]) {
    const refused = await verifyStar(res.action);
    if (refused) return { ok: true, result: refused };
  }
  const next = applyAction({ ...state, mode: callMode() }, res.action);
  const result = toolResultText(res.action, next);
  if (link.connected) {
    link.send({ t: 'action', name: res.action.name, args: res.action.args, source });
  } else {
    state = next;
    enqueue(() => runAction(res.action));
  }
  return { ok: true, result };
}
window.__dispatch = dispatch;

// ---------------------------------------------------------------- transcript relay
let tBuf = { who: null, text: '' };
const transcript = (who, text) => log(`${who === 'santa' ? '🎅' : '🧒'} ${text}`);
const transcriptChunk = (who, text) => {
  if (tBuf.who && tBuf.who !== who) transcriptFlush();
  tBuf.who = who;
  tBuf.text += text;
};
const transcriptFlush = () => {
  if (tBuf.text.trim()) transcript(tBuf.who, tBuf.text.trim());
  tBuf = { who: null, text: '' };
};

// ---------------------------------------------------------------- providers
function providerCtx() {
  const callCfg = { ...cfg, mode: callMode() };
  return {
    cfg: callCfg,
    server,
    room: roomName(),
    face,
    greeting: buildGreeting(callCfg),
    videoEl: $('santa-video'),
    audioEl: $('santa-audio'),
    kidVideo: $('kid-video'),
    getStream: () => cam.getStream(),
    dispatch,
    getState: () => state,
    log,
    toast,
    transcript,
    transcriptChunk,
    transcriptFlush,
    setConnecting: (on) => $('santa-window').classList.toggle('is-connecting', on),
    showVideo: (on) => $('santa-window').classList.toggle('video-on', on),
    onSpeaking: (on) => {
      quiet.talking = on;
      quiet.lastVoice = Date.now();
      $('santa-window').classList.toggle('speaking', on);
      link.send({ t: 'status', status: { santaSpeaking: on } });
    },
    onRemoteEnded: () => endCall()
  };
}

// ---------------------------------------------------------------- quiet watchdog
// Live models sometimes miss a little voice (or wait too long). If Santa has been silent for a while
// mid-call, give him a quiet push so the kids are never left staring at a silent Santa.
const QUIET_MS = 8000;
const quiet = { talking: false, lastVoice: Date.now(), lastWake: 0, phase: '' };
const QUIET_LINES = ['Ooh, say that again for Santa? My ears are a bit frosty!', 'Are you still there? Santa can see you! What are you doing now?', 'Ho ho ho! Tell Santa, what shall we do next?', 'My magic window went quiet! Can you say hello again?'];
setInterval(() => {
  const phase = app.dataset.phase;
  if (phase !== quiet.phase) {
    quiet.phase = phase;
    quiet.lastVoice = Date.now();
  }
  if ((phase !== 'call' && phase !== 'flight') || !provider || quiet.talking) return;
  if (provider.kind !== 'gemini' && provider.kind !== 'openai') return;
  const now = Date.now();
  if (now - quiet.lastVoice < QUIET_MS || now - quiet.lastWake < 20000) return;
  quiet.lastWake = now;
  log(`🤫 Santa was quiet for ${Math.round((now - quiet.lastVoice) / 1000)}s: nudging him`, 'warn');
  if (provider.kind === 'gemini') {
    provider.nudge('It has gone quiet. The kids may have answered while you were talking (you cannot hear them while you speak). Say ONE short, warm thing now: ask them to tell you again ("Ooh, say that again for Santa?"), or react to what you really see on the camera. Then wait.');
  } else {
    provider.say(fillNames(QUIET_LINES[Math.floor(Math.random() * QUIET_LINES.length)], spokenKids(cfg.kids), toyName(cfg)));
  }
}, 2000);

function makeProvider(kind) {
  const ctx = providerCtx();
  if (kind === 'tavus') return createTavusProvider(ctx);
  if (kind === 'gemini') return createGeminiProvider(ctx);
  if (kind === 'openai') return createOpenAIProvider(ctx);
  return createRehearsalProvider(ctx);
}

async function fallbackToRehearsal(err) {
  // Tavus / OpenAI → Gemini (if it has a key) → Rehearsal. Gemini keeps a real AI Santa on the call.
  const next = (provider?.kind === 'tavus' || provider?.kind === 'openai') && server.gemini?.hasKey ? 'gemini' : 'rehearsal';
  log(`${provider?.kind} failed: ${err.message}. Switching to ${next === 'gemini' ? 'Gemini' : 'Rehearsal'} Santa.`, 'error');
  toast('Switching to backup Santa ✨');
  try {
    await provider?.stop();
  } catch {
    /* ignore */
  }
  provider = makeProvider(next);
  $('santa-window').classList.remove('video-on', 'is-connecting', 'face-off');
  link.send({ t: 'config', kids: cfg.kids, provider: next, mode: callMode() });
  try {
    await provider.start();
  } catch (e) {
    if (next !== 'rehearsal') return fallbackToRehearsal(e);
    throw e;
  }
}

// ---------------------------------------------------------------- call flow
async function ring() {
  if (app.dataset.phase === 'ringing' || app.dataset.phase === 'call' || app.dataset.phase === 'connecting') return;
  provider?.stop?.();
  provider = makeProvider(cfg.provider || 'rehearsal');
  setPhase('ringing');
  sfx.unlockAudio();
  stopRing = sfx.startRinging();
  // Pre-warm Tavus while the phone rings, so Santa appears faster.
  provider.prepare?.().catch((e) => log(`Prepare failed: ${e.message}`, 'warn'));
}

async function answer() {
  if (app.dataset.phase !== 'ringing') return;
  sfx.unlockAudio();
  stopRing?.();
  stopRing = null;
  sfx.chime(6);
  sfx.jingleBells(10, 0.12);
  const c = scene.bubbleCenter();
  $('santa-window').classList.toggle('face-off', !provider.usesFace);
  setPhase('call');
  setTimeout(() => fx.burst(c.x, c.y, { color: ['#ffd76a', '#fff'], count: 60 }), 600);
  try {
    await provider.start();
  } catch (e) {
    await fallbackToRehearsal(e);
  }
}

async function endCall() {
  if (app.dataset.phase === 'goodbye') return;
  face.wave();
  setPhase('goodbye');
  sfx.cheer();
  for (let i = 0; i < 12; i++) setTimeout(() => scene.randomFirework(), 800 + i * 900);
  setTimeout(() => provider?.stop(), 2500);
}

// ---------------------------------------------------------------- server messages
const link = createLink({
  role: 'tv',
  onStatus: (on) => {
    window.__linked = on;
    if (on) link.send({ t: 'config', kids: cfg.kids || [], provider: cfg.provider || 'rehearsal', mode: callMode() });
  },
  onMessage: (msg) => {
    if (msg.state) state = msg.state;
    switch (msg.t) {
      case 'state':
        if (app.dataset.phase !== 'setup') scene.setStarsFromState(state);
        break;
      case 'action': {
        enqueue(() => runAction(msg.action));
        if (msg.source !== 'santa' && provider) provider.notifyAction?.(msg.action, toolResultText(msg.action, { ...state, mode: callMode() }));
        break;
      }
      case 'control':
        handleControl(msg.type, msg.payload || {});
        break;
    }
  }
});

function handleControl(type, p) {
  switch (type) {
    case 'ring':
      ring();
      break;
    case 'answer':
      answer();
      break;
    case 'end_call':
      endCall();
      break;
    case 'reset':
      resetMagic();
      break;
    case 'set_phase':
      if (p.phase === 'setup') {
        if (app.dataset.phase !== 'setup') showSetup();
      }
      else if (p.phase === 'idle' && app.dataset.phase !== 'idle') {
        provider?.stop?.();
        setPhase('idle', { broadcast: false });
      }
      break;
    case 'say': {
      const line = p.lineId ? findLine(p.lineId) : null;
      const text = fillNames(line ? line.text : String(p.text || ''), spokenKids(cfg.kids), toyName(cfg));
      if (text && provider) provider.say(text);
      if (line?.action) dispatch(line.action[0], line.action[1], 'parent');
      if (line?.also) setTimeout(() => dispatch(line.also[0], line.also[1], 'parent'), 900);
      break;
    }
    case 'nudge':
      if (p.text) provider?.nudge?.(String(p.text));
      break;
    case 'capture_now':
      dispatch('capture_drawing_to_sleigh', { title: p.title || 'Magic Drawing' }, 'parent');
      break;
  }
}

function resetMagic() {
  litStars.clear();
  drawingCaptured = false;
  els.stars.classList.remove('all');
  scene.reset();
  if (app.dataset.phase === 'flight') setPhase('call');
}

// ---------------------------------------------------------------- setup screen
/** Which call: a choice made today wins; otherwise Christmas Day on Dec 25-26, else Christmas Eve. */
function callMode() {
  return cfg.mode && cfg.modeDate === new Date().toDateString() ? normalizeMode(cfg.mode) : modeForDate();
}
function applyModeUi() {
  const day = callMode() === 'day';
  app.dataset.mode = callMode();
  scene.setMode(callMode());
  const h1 = document.querySelector('#setup h1');
  if (h1) h1.textContent = day ? "🎅 Santa's Christmas Thank-You Call" : "🎅 Santa's Sleigh Emergency";
}
const form = $('setup-form');
function fillForm() {
  const k = cfg.kids || [];
  form.k1name.value = k[0]?.name || '';
  form.k1age.value = k[0]?.age || '';
  form.k1say.value = k[0]?.say || '';
  form.k2name.value = k[1]?.name || '';
  form.k2age.value = k[1]?.age || '';
  form.k2say.value = k[1]?.say || '';
  form.facts.value = cfg.facts || '';
  form.toy.value = toyName(cfg);
  form.tavusApiKey.value = cfg.tavusApiKey || '';
  form.tavusReplicaId.value = cfg.tavusReplicaId || '';
  form.tavusPersonaId.value = cfg.tavusPersonaId || '';
  form.geminiApiKey.value = cfg.geminiApiKey || '';
  form.openaiApiKey.value = cfg.openaiApiKey || '';
  form.geminiVoice.value = cfg.geminiVoice || '';
  const modeRadio = form.querySelector(`input[name=mode][value=${callMode()}]`);
  if (modeRadio) modeRadio.checked = true;
  applyModeUi();
  const p = cfg.provider || (server.gemini.hasKey ? 'gemini' : server.tavus.hasKey ? 'tavus' : 'rehearsal');
  const radio = form.querySelector(`input[name=provider][value=${p}]`);
  if (radio) radio.checked = true;
}
function readForm() {
  const kids = [
    { name: form.k1name.value.trim(), age: form.k1age.value.trim(), say: form.k1say.value.trim() },
    { name: form.k2name.value.trim(), age: form.k2age.value.trim(), say: form.k2say.value.trim() }
  ].filter((k) => k.name);
  cfg = {
    ...cfg,
    kids,
    facts: form.facts.value.trim(),
    toy: form.toy.value.trim(),
    provider: form.querySelector('input[name=provider]:checked')?.value || 'rehearsal',
    tavusApiKey: form.tavusApiKey.value.trim(),
    tavusReplicaId: form.tavusReplicaId.value.trim(),
    tavusPersonaId: form.tavusPersonaId.value.trim(),
    geminiApiKey: form.geminiApiKey.value.trim(),
    openaiApiKey: form.openaiApiKey.value.trim(),
    geminiVoice: form.geminiVoice.value,
    mode: form.querySelector('input[name=mode]:checked')?.value || modeForDate(),
    modeDate: new Date().toDateString()
  };
  saveCfg();
  applyModeUi();
  link.send({ t: 'config', kids: cfg.kids, provider: cfg.provider, mode: callMode() });
}

function updateBadges() {
  const set = (k, ok, text) => {
    const b = form.querySelector(`[data-badge=${k}]`);
    b.textContent = text;
    b.className = ok ? 'ok' : 'warn';
  };
  const tavusKey = server.tavus.hasKey || form.tavusApiKey.value.trim();
  const tavusFace = server.tavus.replicaId || form.tavusReplicaId.value.trim() || server.tavus.personaId || form.tavusPersonaId.value.trim();
  set('tavus', tavusKey && tavusFace, !tavusKey ? 'needs key' : !tavusFace ? 'needs Santa replica ID' : 'ready');
  set('gemini', server.gemini.hasKey || form.geminiApiKey.value.trim(), server.gemini.hasKey || form.geminiApiKey.value.trim() ? 'ready' : 'needs key');
  const openaiKey = server.openai?.hasKey || form.openaiApiKey.value.trim();
  set('openai', openaiKey, openaiKey ? 'ready' : 'needs key');
}

async function testCamera() {
  const box = form.querySelector('.cam-check');
  try {
    await cam.startCamera();
    cam.attach($('setup-video'));
    cam.attach($('kid-video'));
    box.classList.add('ok');
    return true;
  } catch (e) {
    $('cam-msg').textContent = `Camera problem: ${e.message}`;
    toast(`Camera problem: ${e.message}`);
    return false;
  }
}

async function leaveSetup(thenRing) {
  readForm();
  sfx.unlockAudio();
  await testCamera();
  document.documentElement.requestFullscreen?.().catch(() => {});
  link.send({ t: 'control', type: 'reset' });
  resetMagic();
  setPhase('idle');
  $('parent-hint').textContent = `📱 ${server.parentUrl || '/parent'} · press R to ring`;
  if (thenRing) setTimeout(ring, 600);
}

function showSetup() {
  provider?.stop?.();
  provider = null;
  setPhase('setup');
  fillForm();
  updateBadges();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  leaveSetup(false);
});
$('btn-ring').addEventListener('click', () => {
  if (!form.reportValidity()) return;
  leaveSetup(true);
});
$('btn-camera').addEventListener('click', testCamera);
form.addEventListener('input', updateBadges);
form.addEventListener('change', (e) => { if (e.target.name === 'mode') readForm(); });
$('answer-btn').addEventListener('click', answer);
$('answer-btn').addEventListener('touchstart', (e) => {
  e.preventDefault();
  answer();
}, { passive: false });

// Hidden keyboard remote (for rehearsing without a phone).
document.addEventListener('keydown', (e) => {
  if (app.dataset.phase === 'setup' || e.target.matches?.('input, textarea')) return;
  const k = e.key.toLowerCase();
  const act = (name, args = {}) => dispatch(name, args, 'tv');
  if (k === 'r') ring();
  else if ((k === 'enter' || k === ' ') && app.dataset.phase === 'ringing') answer();
  else if (k >= '1' && k <= '5') act('award_star', { starNumber: Number(k) });
  else if (k === 'd') act('capture_drawing_to_sleigh', { title: 'Magic Drawing' });
  else if (k === 'l') act('launch_sleigh');
  else if (k === 'arrowleft') act('drop_present', { side: 'left' });
  else if (k === 'arrowright') act('drop_present', { side: 'right' });
  else if (k === 'arrowdown') act('drop_present', { side: 'center' });
  else if (k === 's') act('trigger_effect', { kind: 'snow_storm' });
  else if (k === 'j') act('trigger_effect', { kind: 'jingle_bells' });
  else if (k === 'g') act('trigger_effect', { kind: 'rudolph_glow' });
  else if (k === 'm') act('trigger_effect', { kind: 'magic_sparkles' });
  else if (k === 'h') act('santa_react', { mood: 'laughing' });
  else if (k === 'e') endCall();
  else if (k === 'f') document.documentElement.requestFullscreen?.().catch(() => {});
  else if (k === 'escape' && !document.fullscreenElement) showSetup();
});

// Any tap unlocks audio (autoplay rules) and resumes Santa's audio element.
document.addEventListener('pointerdown', () => {
  sfx.unlockAudio();
  $('santa-audio').play?.().catch(() => {});
});

// ---------------------------------------------------------------- boot
(async () => {
  try {
    server = await (await fetch('/api/config')).json();
  } catch {
    /* offline: rehearsal still works */
  }
  fillForm();
  updateBadges();
  const pu = new URL(server.parentUrl || `${location.origin}/parent`, location.href);
  if (roomName() !== 'north-pole') pu.searchParams.set('room', roomName());
  const parentUrl = pu.toString();
  server.parentUrl = parentUrl;
  $('parent-link').textContent = parentUrl;
  $('parent-link').href = parentUrl;
  // QR drawn in the browser (works on Node and on Cloudflare); falls back to the Node /api/qr route.
  QRCode.toString(parentUrl, { type: 'svg', margin: 1, color: { dark: '#3b1d0f', light: '#fff8e7' } })
    .then((svg) => ($('qr').src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`))
    .catch(() => ($('qr').src = `/api/qr?text=${encodeURIComponent(parentUrl)}`));
  // If the camera permission was already granted, show the preview straight away.
  try {
    const perm = await navigator.permissions?.query({ name: 'camera' });
    if (perm?.state === 'granted') testCamera();
  } catch {
    /* not supported */
  }
  link.send({ t: 'control', type: 'set_phase', payload: { phase: 'setup' } });
  window.__ready = true;
})();
