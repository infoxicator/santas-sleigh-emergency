// The North Pole stage: star slots, sleigh, reindeer, the drawing ornament, presents.
import * as sfx from './audio.js';

const STAR_PATH = 'M50 4 L62 38 L98 38 L69 59 L80 94 L50 73 L20 94 L31 59 L2 38 L38 38 Z';
// Christmas Day: the 5 slots become "thank-you hearts", each with a picture of its challenge.
const HEART_PATH = 'M50 90 C22 70 4 54 4 32 C4 15 16 5 30 5 C40 5 46 11 50 19 C54 11 60 5 70 5 C84 5 96 15 96 32 C96 54 78 70 50 90 Z';
const DAY_ICONS = ['🎁', '🧸', '🦌', '🖼️', '👋'];

// Photoreal cut-outs (public/scene/*.png). Each deer keeps the .deer > .deer-bob structure so the
// jump / bob / gallop animations still work; Rudolph keeps an invisible .nose for the glow effects.
function deer(x, y, h, { src, aspect, delay = 0, nose = null, flip = false }) {
  const w = h * aspect;
  return `
  <g class="deer ${nose ? 'rudolph' : ''}" transform="translate(${x} ${y})" style="--d:${delay}s">
    <g class="deer-bob">
      <image href="${src}" width="${w}" height="${h}" ${flip ? `transform="translate(${w} 0) scale(-1 1)"` : ''} preserveAspectRatio="none"/>
      ${nose ? `<circle class="nose" cx="${(nose[0] * w).toFixed(1)}" cy="${(nose[1] * h).toFixed(1)}" r="7"/>` : ''}
    </g>
  </g>`;
}

const STAGE_SVG = `
<svg viewBox="0 0 820 440" class="stage-svg" aria-hidden="true">
  <defs>
    <radialGradient id="noseGlow"><stop offset="0" stop-color="#ff6b6b"/><stop offset=".4" stop-color="#ff1f1f" stop-opacity=".7"/><stop offset="1" stop-color="#ff0000" stop-opacity="0"/></radialGradient>
  </defs>
  <g class="ground-shadow"><ellipse cx="170" cy="392" rx="170" ry="10"/><ellipse cx="372" cy="376" rx="60" ry="7"/><ellipse cx="530" cy="351" rx="70" ry="7"/><ellipse cx="684" cy="324" rx="56" ry="6"/></g>
  <g class="flyer">
    <g class="reins" stroke="#5b2a12" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".9">
      <path d="M316 289 Q370 300 415 269"/><path d="M316 289 Q470 270 587 246"/><path d="M316 289 Q560 240 714 221"/>
    </g>
    <g class="sleigh">
      <image href="/scene/sleigh.png" x="0" y="235" width="340" height="155" preserveAspectRatio="none"/>
      <rect class="ornament-anchor" x="153" y="305" width="112" height="46" fill="none"/>
    </g>
    ${deer(300, 205, 170, { src: '/scene/reindeer-b.png', aspect: 607 / 700, delay: 0.2 })}
    ${deer(440, 180, 170, { src: '/scene/reindeer-a.png', aspect: 700 / 653, delay: 0.1 })}
    ${deer(615, 158, 165, { src: '/scene/rudolph.png', aspect: 586 / 700, nose: [0.9727, 0.3415] })}
    <circle class="nose-glow" cx="749" cy="214" r="40" fill="url(#noseGlow)"/>
  </g>
</svg>`;

/** Pick the realistic present whose wrapping best matches the requested colour. */
export function giftImage(color = '#ef4444') {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color) || [];
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i] || '80', 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 25 || h >= 290) return 'gift-red.png';
  if (h < 170) return 'gift-gold.png';
  return 'gift-blue.png';
}

export function createScene({ fx, els }) {
  const { stars, stageInner, ornament, ornamentImg, bubble, flash, wand, rooftops, countdown, moodPop, app } = els;

  stageInner.innerHTML = STAGE_SVG;
  let mode = 'eve';
  function renderSlots() {
    const day = mode === 'day';
    stars.classList.toggle('hearts', day);
    stars.setAttribute('aria-label', day ? 'Thank-you hearts' : 'Magic stars');
    stars.innerHTML = [1, 2, 3, 4, 5]
      .map((n) => `<div class="star-slot" data-n="${n}"><svg viewBox="0 0 100 100"><path d="${day ? HEART_PATH : STAR_PATH}"/></svg><b>${day ? DAY_ICONS[n - 1] : n}</b></div>`)
      .join('');
  }
  renderSlots();

  const $ = (sel) => stageInner.querySelector(sel);
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const bubbleCenter = () => center(bubble);
  const flyer = () => $('.flyer');

  function retrigger(el, cls, ms) {
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
    if (ms) setTimeout(() => el.classList.remove(cls), ms);
  }

  const api = {
    bubbleCenter,

    async rudolphGlow(fromBubble = true) {
      const nose = $('.nose');
      if (fromBubble) {
        sfx.sparkle(12);
        await fx.stream(bubbleCenter(), center(nose), { color: ['#ff3b3b', '#ff9f9f', '#fff'], count: 70 });
      }
      stageInner.classList.add('rudolph-lit');
      retrigger(stageInner, 'nose-pop', 1200);
      sfx.chime(5, 2);
      fx.burst(center(nose).x, center(nose).y, { color: ['#ff3b3b', '#ffd1d1'], count: 40, speed: 260 });
    },

    goldenWrap() {
      const sleigh = $('.sleigh');
      fx.wrap(sleigh.getBoundingClientRect(), '#ffd76a');
      sfx.chime(7, 0);
      setTimeout(() => stageInner.classList.add('golden'), 900);
    },

    reindeerJump() {
      retrigger(stageInner, 'jumping', 2200);
      [0, 0.55, 1.1].forEach((t) => sfx.boing(t));
      fx.setSnow(260, 120);
      setTimeout(() => fx.setSnow(app.dataset.phase === 'flight' ? 90 : 60, 0), 3500);
      setTimeout(() => stageInner.classList.add('hover'), 1600);
    },

    snowStorm() {
      fx.setSnow(420, -160);
      sfx.whoosh(2.4, true);
      setTimeout(() => fx.setSnow(app.dataset.phase === 'flight' ? 90 : 60, 0), 6000);
    },

    sparkles(color = '#ffd76a') {
      const c = bubbleCenter();
      fx.burst(c.x, c.y, { color: [color, '#fff6c9'], count: 60, speed: 420 });
      const st = center(stageInner);
      fx.burst(st.x, st.y, { color: [color, '#fff'], count: 50, speed: 360 });
      sfx.sparkle(18);
    },

    jingle() {
      sfx.jingleBells(12, 0.13);
      retrigger(stageInner, 'shake', 1600);
      const st = center(stageInner);
      fx.burst(st.x, st.y - 40, { color: ['#ffd76a', '#fff'], count: 30, speed: 300 });
    },

    async lightStar(n, color = '#ffd76a', { fromBubble = true } = {}) {
      const slot = stars.querySelector(`.star-slot[data-n="${n}"]`);
      if (!slot) return;
      if (fromBubble) await fx.stream(bubbleCenter(), center(slot), { color: [color, '#fff7d1'], count: 60, dur: 1.2, arc: -0.5 });
      slot.style.setProperty('--c', color);
      slot.classList.add('lit');
      retrigger(slot, 'pop', 1000);
      const c = center(slot);
      fx.burst(c.x, c.y, { color: mode === 'day' ? ['#ff5c8a', '#ffb3c7', color, '#fff'] : [color, '#fff'], count: mode === 'day' ? 70 : 50, speed: 340 });
      sfx.starFanfare(n);
    },

    /** 'eve' = Magic Stars, 'day' = thank-you hearts. Keeps what is already lit. */
    setMode(next) {
      next = next === 'day' ? 'day' : 'eve';
      if (next === mode) return;
      const lit = [...stars.querySelectorAll('.star-slot')].map((s) => (s.classList.contains('lit') ? s.style.getPropertyValue('--c') : null));
      mode = next;
      renderSlots();
      lit.forEach((c, i) => {
        if (!c) return;
        const slot = stars.querySelector(`.star-slot[data-n="${i + 1}"]`);
        slot.classList.add('lit');
        slot.style.setProperty('--c', c);
      });
    },

    setStarsFromState(state) {
      state.stars.forEach((s, i) => {
        const slot = stars.querySelector(`.star-slot[data-n="${i + 1}"]`);
        slot.classList.toggle('lit', !!s);
        if (s) slot.style.setProperty('--c', s.accentColor);
      });
    },

    async wandFlash() {
      retrigger(wand, 'swing', 1300);
      sfx.sparkle(16);
      await new Promise((r) => setTimeout(r, 650));
      retrigger(flash, 'go', 700);
      sfx.bell(2093, 0, 0.3, 0.8);
      sfx.bell(1568, 0.05, 0.2, 0.8);
    },

    /** Fly a captured image from the camera bubble onto the sleigh as a glowing ornament. */
    async flyDrawingToSleigh(dataUrl) {
      const from = bubble.getBoundingClientRect();
      ornamentImg.src = dataUrl;
      ornament.hidden = false;
      ornament.classList.remove('landed');
      const to = ornament.getBoundingClientRect();
      const card = document.createElement('img');
      card.src = dataUrl;
      card.className = 'flying-card';
      document.body.appendChild(card);
      const size = Math.min(from.width, from.height) * 0.9;
      Object.assign(card.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
      ornament.style.visibility = 'hidden';
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      const s0 = size / to.width;
      fx.stream(bubbleCenter(), { x: to.left + to.width / 2, y: to.top + to.height / 2 }, { color: ['#ffd76a', '#fff', '#c4b5fd'], count: 90, dur: 1.8, arc: -0.6 });
      sfx.whoosh(1.8, true);
      const anim = card.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(-8deg)`, opacity: 0.3 },
          { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 160}px) scale(${s0 * 1.25}) rotate(10deg)`, opacity: 1, offset: 0.45 },
          { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 }
        ],
        { duration: 1900, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' }
      );
      await anim.finished.catch(() => {});
      card.remove();
      ornament.style.visibility = '';
      ornament.classList.add('landed');
      const c = center(ornament);
      fx.burst(c.x, c.y, { color: ['#ffd76a', '#fff', '#f9a8d4'], count: 70, speed: 380 });
      sfx.chime(8, 1);
    },

    async countdown() {
      for (const n of ['3', '2', '1']) {
        countdown.textContent = n;
        retrigger(countdown, 'show');
        sfx.beep(n === '1' ? 880 : 660);
        await new Promise((r) => setTimeout(r, 1000));
      }
      countdown.textContent = '🚀';
      retrigger(countdown, 'show');
      setTimeout(() => countdown.classList.remove('show'), 900);
    },

    async launch(onFlight = () => (app.dataset.phase = 'flight')) {
      await api.countdown();
      sfx.whoosh(2.2, true);
      sfx.jingleBells(16, 0.1);
      stageInner.classList.add('hover');
      onFlight();
      fx.setSnow(90, -40);
      setTimeout(() => {
        for (let i = 0; i < 4; i++) setTimeout(() => api.randomFirework(), i * 450);
      }, 1200);
    },

    randomFirework(color) {
      const x = window.innerWidth * (0.2 + Math.random() * 0.6);
      const y = window.innerHeight * (0.12 + Math.random() * 0.25);
      fx.firework(x, y, color);
      sfx.pop();
    },

    async dropPresent(side = 'center', color = '#ef4444') {
      const house = rooftops.querySelector(`.house[data-side="${side}"]`) || rooftops.querySelector('.house.center');
      const chim = house.querySelector('.chimney').getBoundingClientRect();
      const start = center(flyer().querySelector('.sleigh'));
      const gift = document.createElement('div');
      gift.className = 'gift';
      gift.style.setProperty('--gift', color);
      gift.innerHTML = `<img class="canopy" src="/scene/canopy.png" alt=""/><svg class="cords" viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M6 0L50 40M28 3L50 40M50 4L50 40M72 3L50 40M94 0L50 40"/></svg><img class="present" src="/scene/${giftImage(color)}" alt=""/>`;
      document.body.appendChild(gift);
      const w = 96;
      const endX = chim.left + chim.width / 2 - w / 2;
      const endY = chim.top - 30;
      sfx.whoosh(1.6, false);
      const anim = gift.animate(
        [
          { transform: `translate(${start.x - w / 2}px, ${start.y}px) scale(.4)`, opacity: 0 },
          { transform: `translate(${(start.x + endX) / 2}px, ${start.y + (endY - start.y) * 0.3}px) scale(1) rotate(-8deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${endX}px, ${endY - 40}px) scale(1) rotate(6deg)`, opacity: 1, offset: 0.85 },
          { transform: `translate(${endX}px, ${endY + 40}px) scale(.5)`, opacity: 0 }
        ],
        { duration: 2600, easing: 'ease-in-out', fill: 'forwards' }
      );
      await anim.finished.catch(() => {});
      gift.remove();
      retrigger(house, 'glow', 2500);
      fx.burst(chim.left + chim.width / 2, chim.top, { color: [color, '#ffd76a', '#fff'], count: 70, speed: 380 });
      fx.firework(chim.left + chim.width / 2, chim.top - window.innerHeight * 0.25, color);
      sfx.pop();
      sfx.chime(6, 3);
      sfx.jingleBells(6, 0.12);
    },

    mood(mood) {
      const glyph = { happy: '✨', laughing: 'HO HO HO!', surprised: '❗', proud: '⭐', thinking: '💭', love: '❤️' }[mood] || '✨';
      moodPop.textContent = glyph;
      moodPop.dataset.mood = mood;
      retrigger(moodPop, 'show', 2600);
      const c = center(moodPop);
      const color = mood === 'love' ? ['#ff6b9a', '#ffd1e0'] : ['#ffd76a', '#fff'];
      fx.burst(c.x, c.y, { color, count: 24, speed: 220, grav: 40 });
      if (mood === 'laughing') sfx.jingleBells(6, 0.11);
      else sfx.sparkle(6);
    },

    reset() {
      stageInner.classList.remove('rudolph-lit', 'golden', 'hover', 'jumping');
      ornament.hidden = true;
      ornamentImg.removeAttribute('src');
      stars.querySelectorAll('.star-slot').forEach((s) => s.classList.remove('lit'));
    }
  };
  return api;
}
