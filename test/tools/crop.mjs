// Dev helper: node test/tools/crop.mjs <dir-with-grid.html> <out.png> x,y,w,h,zoom
import { chromium } from '@playwright/test';
const [dir, out, spec] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(`file://${dir}/grid.html#${spec}`); await p.waitForFunction(() => document.title === 'ok');
await (await p.$('#c')).screenshot({ path: out }); await b.close();
