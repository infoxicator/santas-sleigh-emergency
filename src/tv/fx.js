// Full-screen canvas particle engine: ambient snow, sparkle bursts, magic streams, fireworks.
export function createFx(canvas) {
  const g = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let dpr = 1;
  const parts = [];
  const flakes = [];
  let snowTarget = 60;
  let wind = 0;
  let windTarget = 0;
  let last = performance.now();
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function makeFlake(top = false) {
    return {
      x: Math.random() * W,
      y: top ? -10 : Math.random() * H,
      r: 1 + Math.random() * 3.2,
      vy: 20 + Math.random() * 45,
      sway: Math.random() * Math.PI * 2,
      a: 0.4 + Math.random() * 0.6
    };
  }

  // Pre-rendered glow sprites (far cheaper than canvas shadowBlur on TVs/laptops).
  const sprites = new Map();
  function sprite(color, shape) {
    const key = `${color}|${shape}`;
    let c = sprites.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const sg = c.getContext('2d');
    const grad = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color);
    grad.addColorStop(0.25, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sg.globalAlpha = 0.55;
    sg.fillStyle = grad;
    sg.fillRect(0, 0, 64, 64);
    sg.globalAlpha = 1;
    sg.fillStyle = color;
    if (shape === 'star') {
      sg.beginPath();
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 ? 6 : 14;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        sg.lineTo(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr);
      }
      sg.closePath();
      sg.fill();
    } else {
      sg.beginPath();
      sg.arc(32, 32, 9, 0, Math.PI * 2);
      sg.fill();
    }
    sprites.set(key, c);
    return c;
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    g.clearRect(0, 0, W, H);

    // snow
    wind += (windTarget - wind) * dt * 1.5;
    while (flakes.length < snowTarget) flakes.push(makeFlake(true));
    if (flakes.length > snowTarget + 5) flakes.splice(0, flakes.length - snowTarget);
    g.fillStyle = '#fff';
    for (const f of flakes) {
      f.sway += dt;
      f.y += f.vy * dt * (1 + Math.abs(wind) * 0.01);
      f.x += (Math.sin(f.sway) * 12 + wind) * dt;
      if (f.y > H + 10 || f.x < -40 || f.x > W + 40) Object.assign(f, makeFlake(true), { x: Math.random() * W });
      g.globalAlpha = f.a;
      g.beginPath();
      g.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      g.fill();
    }

    // particles (hard cap keeps old laptops smooth)
    if (parts.length > 1400) parts.splice(0, parts.length - 1400);
    g.globalCompositeOperation = 'lighter';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      if (p.path) {
        const k = Math.min(1, p.t / p.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        const { a, c, b } = p.path;
        const x = (1 - e) ** 2 * a.x + 2 * (1 - e) * e * c.x + e * e * b.x;
        const y = (1 - e) ** 2 * a.y + 2 * (1 - e) * e * c.y + e * e * b.y;
        p.x = x + Math.sin(p.t * 9 + p.seed) * p.wobble * (1 - e);
        p.y = y + Math.cos(p.t * 7 + p.seed) * p.wobble * (1 - e);
        if (k >= 1) {
          parts.splice(i, 1);
          continue;
        }
      } else {
        p.vy += p.grav * dt;
        p.vx *= 1 - p.drag * dt;
        p.vy *= 1 - p.drag * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.t > p.life) {
          parts.splice(i, 1);
          continue;
        }
      }
      const life = p.path ? 1 : 1 - p.t / p.life;
      g.globalAlpha = Math.max(0, life) * (p.twinkle ? 0.6 + 0.4 * Math.sin(p.t * 20 + p.seed) : 1);
      const size = p.r * (p.shape === 'star' ? 4.6 : 3.6);
      const img = sprite(p.color, p.shape === 'star' ? 'star' : 'dot');
      if (p.shape === 'star') {
        const rot = p.t * 3 + p.seed;
        g.translate(p.x, p.y);
        g.rotate(rot);
        g.drawImage(img, -size / 2, -size / 2, size, size);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        g.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      }
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const rnd = (a, b) => a + Math.random() * (b - a);

  return {
    setSnow(n, w = 0) {
      snowTarget = reduced ? Math.min(n, 40) : n;
      windTarget = w;
    },
    burst(x, y, { color = '#ffd76a', count = 40, speed = 380, grav = 260, life = 1.3, shape = 'star', size = [3, 8] } = {}) {
      const colors = Array.isArray(color) ? color : [color, '#fff7d1'];
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = rnd(speed * 0.3, speed);
        parts.push({
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s - speed * 0.25,
          grav,
          drag: 1.2,
          t: 0,
          life: rnd(life * 0.6, life),
          r: rnd(size[0], size[1]),
          color: colors[i % colors.length],
          shape: Math.random() < 0.6 ? shape : 'dot',
          twinkle: true,
          seed: Math.random() * 10
        });
      }
    },
    /** Particles fly along a curve from a → b. Resolves when the first wave arrives. */
    stream(a, b, { color = '#ffd76a', count = 70, dur = 1.4, spread = 0.5, arc = -0.35 } = {}) {
      const colors = Array.isArray(color) ? color : [color, '#fff7d1', color];
      const c = { x: (a.x + b.x) / 2 + (b.y - a.y) * arc * 0.3, y: (a.y + b.y) / 2 + Math.abs(b.x - a.x) * arc };
      for (let i = 0; i < count; i++) {
        parts.push({
          path: { a: { x: a.x + rnd(-20, 20), y: a.y + rnd(-20, 20) }, c, b },
          dur: dur + i * (spread / count),
          t: 0,
          r: rnd(2.5, 7),
          color: colors[i % colors.length],
          shape: i % 3 ? 'star' : 'dot',
          wobble: rnd(10, 40),
          twinkle: true,
          seed: Math.random() * 10
        });
      }
      return new Promise((r) => setTimeout(r, dur * 1000));
    },
    firework(x, y, color) {
      const palette = color ? [color, '#fff', color] : ['#ff5d73', '#ffd166', '#06d6a0', '#7dd3fc', '#c084fc'];
      this.burst(x, y, { color: palette, count: 90, speed: 420, grav: 140, life: 1.8, shape: 'dot', size: [2, 4.5] });
    },
    /** Golden ribbons spiraling around a rectangle (e.g. the sleigh). */
    wrap(rect, color = '#ffd76a') {
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      for (let i = 0; i < 80; i++) {
        const a = (i / 80) * Math.PI * 6;
        const rx = rect.width * 0.6;
        const ry = rect.height * 0.6;
        const p0 = { x: cx + Math.cos(a) * rx * 1.6, y: cy + Math.sin(a) * ry * 1.6 };
        const p1 = { x: cx + Math.cos(a + 1.5) * rx * 0.5, y: cy + Math.sin(a + 1.5) * ry * 0.5 };
        parts.push({ path: { a: p0, c: { x: cx + Math.cos(a + 0.8) * rx, y: cy + Math.sin(a + 0.8) * ry }, b: p1 }, dur: 1.2 + i * 0.012, t: 0, r: rnd(2, 6), color: i % 2 ? color : '#fff4c2', shape: 'star', wobble: 6, twinkle: true, seed: i });
      }
    },
    count: () => parts.length
  };
}
