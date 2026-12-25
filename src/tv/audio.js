// All sounds are synthesized with Web Audio: no files to load, nothing to break offline.
let ctx = null;
let master = null;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  return ctx;
}

export function unlockAudio() {
  const c = ac();
  if (c.state === 'suspended') c.resume();
  return c;
}

export function setVolume(v) {
  ac();
  master.gain.value = v;
}

function noiseBuffer(c, seconds = 1) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
let _noise = null;
const noise = (c) => (_noise ||= noiseBuffer(c, 2));

/** A metallic bell: inharmonic partials with exponential decay. */
export function bell(freq = 880, when = 0, vol = 0.25, decay = 1.6) {
  const c = ac();
  const t = c.currentTime + when;
  const partials = [1, 2.76, 5.4, 8.93];
  partials.forEach((p, i) => {
    if (freq * p > c.sampleRate * 0.45) return; // above Nyquist: inaudible, skip
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq * p;
    const v = vol / (i * 1.6 + 1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay / (i * 0.7 + 1));
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + decay + 0.1);
  });
}

/** Sleigh-bell shaker: high-passed noise bursts. */
export function shaker(when = 0, vol = 0.18, len = 0.12) {
  const c = ac();
  const t = c.currentTime + when;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 6000;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(hp).connect(g).connect(master);
  src.start(t, Math.random());
  src.stop(t + len + 0.05);
  // tiny jingles on top
  for (let i = 0; i < 3; i++) bell(3000 + Math.random() * 2500, when + Math.random() * len, vol * 0.25, 0.25);
}

export function jingleBells(beats = 8, tempo = 0.16) {
  for (let i = 0; i < beats; i++) shaker(i * tempo, i % 2 ? 0.12 : 0.2);
  bell(1318, 0, 0.12, 1.2);
  bell(1568, tempo * 4, 0.12, 1.2);
}

const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1568, 1760];

export function chime(steps = 5, base = 0) {
  for (let i = 0; i < steps; i++) bell(PENTA[(base + i) % PENTA.length], i * 0.09, 0.16, 1.4);
}

export function sparkle(count = 10) {
  for (let i = 0; i < count; i++) bell(2000 + Math.random() * 3000, i * 0.035 + Math.random() * 0.02, 0.05, 0.4);
}

export function starFanfare(n = 1) {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.slice(0, 3 + Math.min(2, n - 1)).forEach((f, i) => bell(f, i * 0.12, 0.22, 2));
  sparkle(14);
  shaker(0.5, 0.15, 0.4);
}

export function whoosh(dur = 1.2, up = true) {
  const c = ac();
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(up ? 300 : 3000, t);
  bp.frequency.exponentialRampToValueAtTime(up ? 3500 : 250, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.35, t + dur * 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
}

export function boing(when = 0) {
  const c = ac();
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(620, t + 0.18);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.35);
}

export function pop(when = 0) {
  const c = ac();
  const t = c.currentTime + when;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1200;
  const g = c.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  src.connect(lp).connect(g).connect(master);
  src.start(t, Math.random());
  src.stop(t + 0.45);
  for (let i = 0; i < 8; i++) shaker(when + 0.1 + Math.random() * 0.5, 0.05, 0.05);
}

export function beep(freq = 660, len = 0.25) {
  const c = ac();
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + len + 0.05);
  bell(freq * 2, 0, 0.08, 0.6);
}

export function cheer() {
  // A joyful swell: bell fanfare + rising shimmer (no kid voices needed).
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * 0.08, 0.2, 2.2));
  [659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(f, 0.5 + i * 0.08, 0.2, 2.2));
  jingleBells(10, 0.12);
  sparkle(20);
}

/** Phone ring: two-tone bell trill, repeats until stopped. */
export function startRinging() {
  let stopped = false;
  const ringOnce = () => {
    if (stopped) return;
    for (let i = 0; i < 10; i++) bell(i % 2 ? 1318.5 : 1568, i * 0.07, 0.11, 0.35);
    jingleBells(6, 0.12);
  };
  ringOnce();
  const id = setInterval(ringOnce, 2200);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}

// Public-domain "Jingle Bells" chorus as a soft music box (only on idle / goodbye screens).
const MELODY = 'E4 E4 E4h E4 E4 E4h E4 G4 C4 D4 E4w F4 F4 F4 F4 F4 E4 E4 E4 E4 D4 D4 E4 D4h G4h';
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function noteFreq(n) {
  const m = /^([A-G])(\d)/.exec(n);
  const midi = 12 * (Number(m[2]) + 1) + NOTE[m[1]] + 12; // one octave up = music box
  return 440 * 2 ** ((midi - 69) / 12);
}

export function startMusicBox(vol = 0.07) {
  let stopped = false;
  const notes = MELODY.split(' ');
  const play = () => {
    if (stopped) return;
    let t = 0;
    for (const n of notes) {
      bell(noteFreq(n), t, vol, 1.1);
      t += n.endsWith('w') ? 0.9 : n.endsWith('h') ? 0.5 : 0.25;
    }
    timer = setTimeout(play, (t + 1.5) * 1000);
  };
  let timer = setTimeout(play, 100);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
