import { createLink } from '../shared/link.js';
import { scriptFor, fillNames } from '../shared/script.js';
import { goalsFor, STAR_COLORS } from '../shared/actions.js';

const $ = (id) => document.getElementById(id);
let state = null;

const link = createLink({
  role: 'parent',
  onStatus: (on) => {
    $('conn').textContent = on ? 'linked' : 'offline…';
    $('conn').className = `pill ${on ? 'ok' : 'bad'}`;
  },
  onMessage: (msg) => {
    if (msg.state) render(msg.state);
    if (msg.t === 'state' && msg.log) msg.log.forEach(addLog);
    if (msg.t === 'state' && msg.drawing) showDrawing(msg.drawing);
    if (msg.t === 'presence') {
      $('tv').textContent = msg.tv ? '📺 TV on' : '📺 TV off';
      $('tv').className = `pill ${msg.tv ? 'ok' : 'bad'}`;
    }
    if (msg.t === 'log') addLog(msg.entry);
    if (msg.t === 'drawing') showDrawing(msg);
    if (msg.t === 'status' && msg.status && 'santaSpeaking' in msg.status) $('speaking').hidden = !msg.status.santaSpeaking;
  }
});

function vibrate() {
  navigator.vibrate?.(25);
}
function flash(btn) {
  btn?.classList.add('sent');
  setTimeout(() => btn?.classList.remove('sent'), 500);
}
const action = (name, args, btn) => {
  vibrate();
  flash(btn);
  link.send({ t: 'action', name, args, source: 'parent' });
};
const control = (type, payload = {}, btn) => {
  vibrate();
  flash(btn);
  link.send({ t: 'control', type, payload });
};

function render(s) {
  state = s;
  $('phase').textContent = s.phase;
  $('provider').textContent = s.provider;
  $('mini-stars').textContent = s.stars.map((x) => (x ? '⭐' : '☆')).join('');
  document.querySelectorAll('#star-buttons button').forEach((b, i) => b.classList.toggle('lit', !!s.stars[i]));
  renderScript();
}

function showDrawing(d) {
  if (!d?.thumb) return;
  $('drawing-preview').hidden = false;
  $('drawing-img').src = d.thumb;
  $('drawing-caption').textContent = `✅ "${d.title || 'Drawing'}" is on the sleigh`;
}

function addLog(entry) {
  if (!entry) return;
  const li = document.createElement('li');
  li.className = entry.level || 'info';
  li.textContent = `${new Date(entry.at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} ${entry.text}`;
  const ol = $('log');
  ol.prepend(li);
  while (ol.children.length > 80) ol.lastChild.remove();
}

// Stars
const renderStars = () => ($('star-buttons').innerHTML = goalsFor(state?.mode).map((g) => `<button data-star="${g.n}" title="${g.title}">${g.n}</button>`).join(''));
renderStars();
$('star-buttons').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-star]');
  if (!b) return;
  const n = Number(b.dataset.star);
  const itemSeen = $('item-seen').value.trim() || undefined;
  action('award_star', { starNumber: n, itemSeen, accentColor: STAR_COLORS[n - 1] }, b);
  $('item-seen').value = '';
});

// Script
let lastScriptKey = '';
function renderScript() {
  const kids = state?.kids || [];
  const key = JSON.stringify([kids, state?.mode]);
  if (key === lastScriptKey) return;
  lastScriptKey = key;
  renderStars();
  const open = [...document.querySelectorAll('#script details')].map((d) => d.open);
  $('script').innerHTML = scriptFor(state?.mode).map(
    (sec, i) => `<details ${open[i] ?? i === 0 ? 'open' : ''}><summary>${sec.act}</summary>${sec.lines
      .map((l) => `<button class="line" data-line="${l.id}">${escapeHtml(fillNames(l.text, kids))}${l.action ? `<span class="tag">${l.action[0]}</span>` : ''}</button>`)
      .join('')}</details>`
  ).join('');
}
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
renderScript();
$('script').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-line]');
  if (b) control('say', { lineId: b.dataset.line }, b);
});
$('say-btn').addEventListener('click', (e) => {
  const text = $('say-text').value.trim();
  if (!text) return;
  control('say', { text }, e.currentTarget);
  $('say-text').value = '';
});
$('nudge-btn').addEventListener('click', (e) => {
  const text = $('nudge-text').value.trim();
  if (!text) return;
  control('nudge', { text }, e.currentTarget);
  $('nudge-text').value = '';
});

// Generic buttons
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.control) control(b.dataset.control, {}, b);
  else if (b.dataset.phase) control('set_phase', { phase: b.dataset.phase }, b);
  else if (b.dataset.effect) action('trigger_effect', { kind: b.dataset.effect }, b);
  else if (b.dataset.mood) action('santa_react', { mood: b.dataset.mood }, b);
  else if (b.dataset.present) action('drop_present', { side: b.dataset.present }, b);
  else if (b.dataset.nudge) control('nudge', { text: b.dataset.nudge }, b);
});
$('capture').addEventListener('click', (e) => {
  control('capture_now', { title: $('drawing-title').value.trim() || 'Magic Drawing' }, e.currentTarget);
  $('drawing-title').value = '';
});
$('launch').addEventListener('click', (e) => action('launch_sleigh', {}, e.currentTarget));

// Keep the phone awake during the call.
(async () => {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* needs https on some browsers: fine */
  }
})();
