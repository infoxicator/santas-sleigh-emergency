// Photoreal Santa: a real-looking portrait (public/santa/santa.jpg) brought to life with one WebGL
// fragment shader, driven live by Santa's voice level.
//   • jaw + beard drop and the moustache lifts, revealing a dark mouth with a hint of teeth
//   • eyelids slide down to blink (and squint when he laughs)
//   • the head sways / nods / tilts over a still background (2.5D parallax), shoulders breathe
//   • subtle webcam grain + vignette so it reads as a live video call
// Same interface the game expects from a face: { el, setMouth(0..1), setMood(mood), wave() }.

const IMG = { w: 1280, h: 720 };
// Landmarks measured on santa.jpg (image pixels).
const L = {
  mouth: { cx: 658, seam: 393, hw: 68 }, // lip seam y, half width (corners ≈ 592 / 725)
  eyeL: { cx: 586, cy: 233, rx: 35, ry: 10.5 },
  eyeR: { cx: 735, cy: 229, rx: 32, ry: 10.5 },
  brows: { y: 186 },
  toy: { cx: 945, cy: 515, rx: 205, ry: 235 }, // the kids' plush dog in Santa's arms: kept still
  head: { cx: 655, cy: 330, rx: 270, ry: 345 }, // hat + face + beard
  pivot: { x: 655, y: 600 }, // neck
  focusX: 655 // crop centre for narrow windows
};

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uImg;
uniform vec2 uImgSize;
uniform vec4 uCrop;        // xy = image px offset, zw = image px per screen uv
uniform float uTime;
uniform float uOpen;       // mouth opening in image px
uniform float uRound;      // 0 wide … 1 rounded ("oo")
uniform float uBlink;      // 0 open … 1 closed
uniform float uBrow;       // eyebrow raise px
uniform vec2 uHead;        // head offset px
uniform float uTilt;       // head roll (radians)
uniform float uBreath;     // shoulders px
uniform vec3 uMouth;       // cx, seam, half width
uniform vec4 uEyeL;        // cx, cy, rx, ry
uniform vec4 uEyeR;
uniform vec4 uHeadE;       // cx, cy, rx, ry
uniform vec2 uPivot;
uniform float uBrowY;
uniform vec4 uToy;      // cx, cy, rx, ry: region excluded from jaw/head warps

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 tex(vec2 px) { return texture2D(uImg, clamp(px / uImgSize, vec2(0.0), vec2(1.0))).rgb; }

// Eyelid: returns source px for a pixel near one eye (and a lash-line darkening factor in z).
vec3 eyelid(vec2 p, vec4 e, float blink) {
  float dx = (p.x - e.x) / (e.z * 1.25);
  if (abs(dx) >= 1.0 || blink <= 0.001) return vec3(p, 0.0);
  float arc = sqrt(1.0 - dx * dx);
  float top = e.y - e.w * arc * 1.15;
  float bot = e.y + e.w * arc * 0.95;
  float H = 16.0;                                  // lid skin above the eye that slides down
  float lid = mix(top, bot, blink);
  vec2 s = p;
  if (p.y > top - H && p.y < lid) {
    s.y = (top - H) + (p.y - (top - H)) * (H / max(lid - (top - H), 0.001));
  } else if (p.y >= lid && p.y < bot) {
    s.y = bot - (bot - p.y) * ((bot - top) / max(bot - lid, 0.001));
  }
  float lash = exp(-pow((p.y - lid) / 1.6, 2.0)) * smoothstep(0.0, 0.25, blink) * arc;
  return vec3(s, lash);
}

void main() {
  vec2 p = uCrop.xy + vec2(vUv.x, 1.0 - vUv.y) * uCrop.zw;   // image px (y down)

  // ---- head: 2.5D sway/tilt over the still background
  vec2 hd = (p - uHeadE.xy) / uHeadE.zw;
  float toyMask = 1.0 - smoothstep(0.8, 1.05, length((p - uToy.xy) / uToy.zw));
  float headMask = (1.0 - smoothstep(0.78, 1.12, length(hd))) * (1.0 - toyMask);
  vec2 rel = p - uPivot;
  float c = cos(-uTilt), s = sin(-uTilt);
  vec2 q = uPivot + vec2(c * rel.x - s * rel.y, s * rel.x + c * rel.y) - uHead;
  vec2 src = mix(p, q, headMask);
  // shoulders breathe
  src.y -= uBreath * smoothstep(430.0, 720.0, p.y) * (1.0 - headMask * 0.6);

  // ---- mouth (in head space so it follows the head)
  // Real mouths aren't symmetric lenses: the upper edge stays almost flat under the moustache and only the
  // corners pinch; the lower lip + jaw drop in a rounder U. The lips themselves are moved (warped), never cut.
  vec2 m = src;
  float dx = m.x - uMouth.x;
  float hw = uMouth.z * (0.9 - 0.2 * uRound);                     // opening a bit narrower than the lips
  float side = clamp(abs(dx) / hw, 0.0, 1.0);
  float seam = uMouth.y + 2.5 * side * side;                       // the lip line dips slightly at the corners
  float topProf = pow(max(1.0 - pow(side, 3.2 - uRound), 0.0), 0.4);
  float botProf = pow(max(1.0 - pow(side, 2.0), 0.0), 0.75 - 0.2 * uRound);
  float lift = uOpen * 0.24 * topProf;                             // upper lip + moustache rise a little
  float gap = uOpen * 0.76 * botProf;                              // lower lip + jaw drop
  float topE = seam - lift;
  float botE = seam + gap;
  // Don't drag the photo's dark lip line onto both edges: the upper edge shows upper-lip skin, the lower edge lower lip.
  float sep = smoothstep(0.5, 5.0, lift + gap);
  // jaw field: whole chin + beard moves down with the jaw, fading sideways and toward the beard tip
  float fx = 1.0 - smoothstep(uMouth.z * 0.4, uMouth.z * 2.6, abs(dx));
  float fy = 1.0 - 0.45 * smoothstep(uMouth.y + 110.0, uMouth.y + 330.0, m.y);
  float jaw = uOpen * 0.95 * fx * fy * (1.0 - toyMask);
  bool cavity = false;
  float depth = 0.0;                                               // px below the upper edge
  if (m.y < topE) {
    float w = 1.0 - smoothstep(0.0, 34.0, topE - m.y);
    m.y += (lift - 2.5 * sep) * w;
  } else if (m.y < botE) {
    cavity = true;
    depth = m.y - topE;
    // edge pixels blend toward the neighbouring lip skin (upper lip above, lower lip below), not the dark lip line
    m.y = depth < 0.5 * (botE - topE) ? seam - 2.5 : seam + 4.0;
  } else {
    float k = smoothstep(0.0, 95.0, m.y - botE);                   // spread the chin stretch so beard hairs don't streak
    m.y -= gap - 4.0 * sep * (1.0 - k) + (max(jaw, gap) - gap) * k;
  }
  // ---- eyes (blink / squint) and brows
  vec3 el = eyelid(m, uEyeL, uBlink);
  vec3 er = eyelid(vec2(el.xy), uEyeR, uBlink);
  m = er.xy;
  float lash = max(el.z, er.z);
  float browMask = exp(-pow((m.y - uBrowY) / 26.0, 2.0)) * (1.0 - smoothstep(110.0, 190.0, abs(m.x - uMouth.x)));
  m.y += uBrow * browMask;

  vec3 col = tex(m);
  col *= 1.0 - 0.55 * lash;

  float openPx = botE - topE;
  if (cavity) {
    float t = depth / max(openPx, 0.001);                          // 0 top … 1 bottom of the opening
    // dark, warm interior: deepest under the upper lip, a dim tongue toward the bottom
    vec3 inside = mix(vec3(0.07, 0.028, 0.022), vec3(0.24, 0.085, 0.07), smoothstep(0.25, 1.0, t));
    float tongue = smoothstep(0.5, 0.95, t) * smoothstep(10.0, 20.0, openPx) * (1.0 - smoothstep(0.3, 0.85, side));
    inside = mix(inside, vec3(0.44, 0.16, 0.14), tongue * 0.6);
    // upper teeth: a soft, shadowed hint under the lip (a gentle blob, not a line), only when well open
    float teeth = smoothstep(12.0, 24.0, openPx) * smoothstep(0.5, 3.0, depth) * (1.0 - smoothstep(3.0, 9.0, depth))
                * (1.0 - smoothstep(0.1, 0.55, side));
    inside = mix(inside, vec3(0.50, 0.45, 0.39), teeth * 0.32);
    // corners and the top fall into shadow
    inside *= 1.0 - 0.55 * smoothstep(0.45, 1.0, side);
    // inner lower lip: moist, slightly lighter red rim
    inside = mix(inside, vec3(0.42, 0.17, 0.15), smoothstep(openPx - 4.0, openPx, depth) * 0.6);
    // moustache strands hang over the top of the opening (bright, low-saturation pixels = hair)
    vec3 hair = tex(vec2(m.x, uMouth.y - 4.0 - 2.0 * hash(vec2(floor(m.x * 0.7), 3.0))));
    float hl = dot(hair, vec3(0.299, 0.587, 0.114));
    float hairy = smoothstep(0.42, 0.62, hl) * (1.0 - smoothstep(0.10, 0.25, max(hair.r, max(hair.g, hair.b)) - min(hair.r, min(hair.g, hair.b))));
    float strandLen = 2.0 + 7.0 * hash(vec2(floor(m.x * 0.9), 7.0));
    inside = mix(inside, hair * 0.8, hairy * (1.0 - smoothstep(0.0, strandLen, depth)) * 0.9);
    inside += (hash(src * 1.3 + fract(uTime)) - 0.5) * 0.02;       // same grain as the photo
    // soft, photo-matched edges (no drawn outline), tapering into the corners
    float aa = smoothstep(0.0, 2.6, depth) * smoothstep(0.0, 2.6, botE - src.y) * (1.0 - smoothstep(0.82, 1.0, side));
    col = mix(col, inside, aa);
  } else if (openPx > 0.5) {
    // contact shadow on the lips right at the opening, and a little sheen on the lower lip
    float dTop = topE - src.y;
    float dBot = src.y - botE;
    float near = smoothstep(0.0, 1.0, openPx / 8.0) * (1.0 - smoothstep(0.7, 1.0, side));
    if (dTop > 0.0) col *= 1.0 - 0.25 * near * exp(-dTop / 3.0);
    if (dBot > 0.0) {
      col *= 1.0 - 0.18 * near * exp(-dBot / 2.5);
      col += 0.05 * near * exp(-pow((dBot - 5.0) / 2.2, 2.0));
    }
  }

  // ---- camera feel: vignette + grain + slight warmth
  vec2 v = vUv - 0.5;
  col *= 1.0 - 0.28 * dot(v, v) * 2.2;
  col += (hash(vUv * 917.0 + fract(uTime * 13.7)) - 0.5) * 0.035;
  col = pow(col, vec3(0.98, 1.0, 1.03));
  gl_FragColor = vec4(col, 1.0);
}`;

export function createPhotoSanta(container, { src = '/santa/santa.jpg' } = {}) {
  container.classList.add('photo-santa');
  const canvas = document.createElement('canvas');
  canvas.className = 'photo-santa-canvas';
  container.appendChild(canvas);
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });

  // State, smoothed every frame.
  let target = 0;
  let level = 0;
  let open = 0;
  let round = 0;
  let blink = 0;
  let blinkUntil = 0;
  let nextBlink = performance.now() + 1800;
  let squint = 0;
  let brow = 0;
  let nod = 0;
  let mood = 'happy';
  let moodUntil = 0;
  let waveUntil = 0;
  let lastLevel = 0;
  let speakEnergy = 0;
  let debug = null;

  const api = {
    el: container,
    setMouth(v) {
      target = Math.max(0, Math.min(1, v));
    },
    setMood(m) {
      mood = m || 'happy';
      moodUntil = performance.now() + 4000;
    },
    wave() {
      waveUntil = performance.now() + 2400;
    },
    /** Test hook: freeze the face in a given pose ({open: 0..1, blink: 0..1, mood}). */
    debugPose(pose) {
      debug = pose;
    }
  };

  if (!gl) {
    // No WebGL: still show the photo.
    const img = new Image();
    img.src = src;
    img.className = 'photo-santa-canvas';
    canvas.replaceWith(img);
    return api;
  }

  const sh = (type, code) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ['uToy', 'uImg', 'uImgSize', 'uCrop', 'uTime', 'uOpen', 'uRound', 'uBlink', 'uBrow', 'uHead', 'uTilt', 'uBreath', 'uMouth', 'uEyeL', 'uEyeR', 'uHeadE', 'uPivot', 'uBrowY'])
    U[n] = gl.getUniformLocation(prog, n);
  gl.uniform2f(U.uImgSize, IMG.w, IMG.h);
  gl.uniform3f(U.uMouth, L.mouth.cx, L.mouth.seam, L.mouth.hw);
  gl.uniform4f(U.uEyeL, L.eyeL.cx, L.eyeL.cy, L.eyeL.rx, L.eyeL.ry);
  gl.uniform4f(U.uEyeR, L.eyeR.cx, L.eyeR.cy, L.eyeR.rx, L.eyeR.ry);
  gl.uniform4f(U.uHeadE, L.head.cx, L.head.cy, L.head.rx, L.head.ry);
  gl.uniform2f(U.uPivot, L.pivot.x, L.pivot.y);
  gl.uniform1f(U.uBrowY, L.brows.y);
  gl.uniform4f(U.uToy, L.toy.cx, L.toy.cy, L.toy.rx, L.toy.ry);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let ready = false;
  const img = new Image();
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    ready = true;
    container.dataset.ready = '1';
  };
  img.src = src;

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    // "cover" crop centred on the face
    const ca = w / h;
    const ia = IMG.w / IMG.h;
    let cw = IMG.w;
    let ch = IMG.h;
    if (ca < ia) cw = IMG.h * ca;
    else ch = IMG.w / ca;
    const ox = Math.max(0, Math.min(IMG.w - cw, L.focusX - cw / 2));
    const oy = Math.max(0, Math.min(IMG.h - ch, (IMG.h - ch) * 0.35));
    gl.viewport(0, 0, w, h);
    gl.uniform4f(U.uCrop, ox, oy, cw, ch);
  };

  const t0 = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (!ready || !canvas.clientWidth) return;
    resize();
    const t = (now - t0) / 1000;

    // --- voice → mouth: fast attack, slower release, a little jitter so it never looks robotic
    level += (target - level) * (target > level ? 0.55 : 0.22);
    const rise = Math.max(0, level - lastLevel);
    lastLevel = level;
    speakEnergy += (Math.min(1, level * 1.6) - speakEnergy) * 0.04;
    if (rise > 0.18) nod = Math.min(1, nod + rise * 1.4); // stressed syllable → small nod
    nod *= 0.9;
    const jitter = level > 0.05 ? 0.12 * Math.sin(t * 23.0) * level : 0;
    // boosted curve: quiet syllables still open the mouth visibly, loud ones open it wide
    let o = Math.min(1, Math.pow(level, 0.6) * 1.45 + jitter);
    round += ((level > 0.08 ? 0.5 + 0.5 * Math.sin(t * 3.1 + Math.sin(t * 1.7)) : 0.2) - round) * 0.08;

    // --- blinks (random, double-blink sometimes)
    if (now > nextBlink) {
      blinkUntil = now + 130;
      nextBlink = now + 2400 + Math.random() * 3600;
      if (Math.random() < 0.18) nextBlink = now + 260;
    }
    const bTarget = now < blinkUntil ? 1 : 0;
    blink += (bTarget - blink) * (bTarget ? 0.75 : 0.45);

    // --- moods
    if (now > moodUntil) mood = 'happy';
    const laughing = mood === 'laughing';
    const warm = mood === 'love' || mood === 'proud' || laughing;
    squint += ((laughing ? 0.45 : warm ? 0.25 : 0.06) - squint) * 0.08;
    brow += ((mood === 'surprised' ? 6 : mood === 'thinking' ? 3 : speakEnergy * 1.5) - brow) * 0.1;
    if (laughing) o = Math.max(o, 0.45 + 0.35 * Math.abs(Math.sin(t * 11))); // "ho ho ho"

    // --- head motion
    const waving = now < waveUntil;
    const idleX = 3.0 * Math.sin(t * 0.37) + 1.4 * Math.sin(t * 0.91 + 1.3);
    const idleY = 1.6 * Math.sin(t * 0.53 + 0.4);
    const talkY = speakEnergy * 2.2 * Math.sin(t * 5.3) + nod * 3.5;
    const laughY = laughing ? 3.0 * Math.sin(t * 12) : 0;
    const tilt = 0.012 * Math.sin(t * 0.29) + (waving ? 0.05 * Math.sin(((now - (waveUntil - 2400)) / 2400) * Math.PI * 3) : 0) + (warm ? 0.02 : 0);
    const breath = 2.2 * Math.sin(t * 1.35);

    if (debug) {
      o = debug.open ?? o;
      blink = debug.blink ?? 0;
      squint = 0;
    }

    open = o;
    gl.uniform1f(U.uTime, t);
    gl.uniform1f(U.uOpen, open * 34); // image px at full voice
    gl.uniform1f(U.uRound, round);
    gl.uniform1f(U.uBlink, Math.max(blink, squint));
    gl.uniform1f(U.uBrow, brow);
    gl.uniform2f(U.uHead, debug ? 0 : idleX, debug ? 0 : idleY + talkY + laughY);
    gl.uniform1f(U.uTilt, debug ? 0 : tilt);
    gl.uniform1f(U.uBreath, debug ? 0 : breath);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  requestAnimationFrame(frame);
  return api;
}
