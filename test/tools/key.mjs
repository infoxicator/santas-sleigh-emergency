// Dev helper: green-screen key + despill + tight crop, in headless Chromium (no image libs needed).
// node test/tools/key.mjs <in.jpg> <out.png> [lo=16] [hi=42]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [inp, out, lo = '16', hi = '42'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage();
const data = 'data:image/jpeg;base64,' + fs.readFileSync(inp).toString('base64');
const res = await p.evaluate(async ({ data, lo, hi }) => {
  const img = new Image(); img.src = data; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height); const px = d.data;
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = (y * c.width + x) * 4; const r = px[i], gg = px[i + 1], bl = px[i + 2];
    const m = Math.max(r, bl); const green = gg - m;
    const a = 1 - ss(lo, hi, green);
    if (green > 0) px[i + 1] = m + green * 0.15;          // despill
    px[i + 3] = Math.round(a * 255);
    if (a > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  g.putImageData(d, 0, 0);
  const pad = 6; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return { url: o.toDataURL('image/png'), box: [x0, y0, o.width, o.height] };
}, { data, lo: +lo, hi: +hi });
fs.writeFileSync(out, Buffer.from(res.url.split(',')[1], 'base64'));
console.log(out, 'crop', res.box.join(','));
await b.close();
