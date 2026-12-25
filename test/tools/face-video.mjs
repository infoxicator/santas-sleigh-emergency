// Records a short clip of the photoreal Santa "talking" (synthetic speech envelope) for visual QA.
// BASE=http://localhost:5291 node test/tools/face-video.mjs <outDir>
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const out = process.argv[2];
const BASE = process.env.BASE || 'http://localhost:5291';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await b.newContext({ viewport: { width: 960, height: 720 }, recordVideo: { dir: out, size: { width: 960, height: 720 } } });
const page = await ctx.newPage();
await page.addInitScript(() => localStorage.clear());
await page.goto(`${BASE}/?room=video`);
await page.waitForFunction(() => window.__ready);
await page.fill('input[name=k1name]', 'Mia');
await page.check('input[name=provider][value=rehearsal]');
await page.click('#btn-ring');
await page.waitForSelector('#answer-btn', { state: 'visible' });
await page.click('#answer-btn', { force: true });
await page.waitForSelector('#app[data-phase=call]');
await page.evaluate(() => { speechSynthesis.cancel(); document.querySelector('#santa-window').style.cssText = 'left:0;top:0;width:100vw;max-height:none;border-radius:0;border:0;z-index:99'; });
await page.waitForFunction(() => document.querySelector('#santa-face')?.dataset.ready === '1');
// syllable-like envelope: bursts of 3-6 syllables with pauses, like real speech
await page.evaluate(() => new Promise((done) => {
  const f = window.__santaFace; const t0 = performance.now();
  const env = (t) => { const phrase = Math.floor(t / 1.6); const inPhrase = (t % 1.6) < 1.15; if (!inPhrase) return 0;
    const syl = Math.sin((t % 1.6) * Math.PI * (4.2 + (phrase % 3))); return Math.max(0, syl) * (0.55 + 0.45 * Math.sin(phrase * 2.7 + t)); };
  const tick = () => { const t = (performance.now() - t0) / 1000; f.setMouth(Math.min(1, env(t)));
    if (t > 5 && t < 5.05) f.setMood('laughing'); if (t > 2.5 && t < 2.55) f.wave();
    if (t < 9) requestAnimationFrame(tick); else { f.setMouth(0); done(); } };
  tick();
}));
await page.waitForTimeout(800);
const vid = await page.video().path();
await ctx.close(); await b.close();
fs.renameSync(vid, `${out}/santa-talking.webm`);
console.log('saved', `${out}/santa-talking.webm`);
