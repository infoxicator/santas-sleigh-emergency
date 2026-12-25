// Visual QA for the photoreal Santa: screenshots the call window in frozen poses.
// BASE=http://localhost:5291 node test/tools/face-poses.mjs <outDir> [zoom-crop: x,y,w,h in window px]
import { chromium } from '@playwright/test';
const out = process.argv[2];
const BASE = process.env.BASE || 'http://localhost:5291';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => localStorage.clear());
await page.goto(`${BASE}/?room=poses`);
await page.waitForFunction(() => window.__ready);
await page.fill('input[name=k1name]', 'Mia');
await page.check('input[name=provider][value=rehearsal]');
await page.click('#btn-ring');
await page.waitForSelector('#app[data-phase=ringing]');
await page.waitForSelector('#answer-btn', { state: 'visible' });
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/ringing.png` });
await page.click('#answer-btn', { force: true });
await page.waitForSelector('#app[data-phase=call]');
await page.waitForFunction(() => document.querySelector('#santa-face')?.dataset.ready === '1');
await page.evaluate(() => speechSynthesis.cancel());
await page.waitForTimeout(1500);
const win = page.locator('#santa-window');
const poses = [['closed', { open: 0, blink: 0 }], ['half', { open: 0.5, blink: 0 }], ['open', { open: 1, blink: 0 }], ['blink', { open: 0, blink: 1 }]];
for (const [name, pose] of poses) {
  await page.evaluate((p) => window.__santaFace.debugPose(p), pose);
  await page.waitForTimeout(250);
  await win.screenshot({ path: `${out}/pose-${name}.png` });
  const box = await win.boundingBox();
  await page.screenshot({ path: `${out}/zoom-${name}.png`, clip: { x: box.x + box.width * 0.38, y: box.y + box.height * 0.44, width: box.width * 0.24, height: box.height * 0.2 } });
}
await page.evaluate(() => window.__santaFace.debugPose(null));
await page.screenshot({ path: `${out}/full-call.png` });
console.log('errors:', errors.length ? errors : 'none');
await b.close();
