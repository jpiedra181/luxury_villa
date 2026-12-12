// Does the camera go through anything? Samples the real rail (doors moving with it) and raycasts from every camera position:
//   hit  = something between two consecutive positions · near = clearance (m) in 26 directions, reported under NEAR.
// Usage: node scripts/collide.mjs [from=0] [to=8] [step=0.02] (stop space)   env: PORT NEAR=0.35 PX=0.4 (also ±parallax) ASPECT
import { chromium } from 'playwright-core';
const [from = '0', to = '8', step = '0.02'] = process.argv.slice(2);
const { PORT = '5179', NEAR = '0.35' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('ERR', String(e))); page.on('crash', () => console.log('CRASH')); page.on('framenavigated', (f) => console.log('NAV', f.url()));
await page.goto(`http://localhost:${PORT}/?debug&nopost`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.evaluate(() => window.__collideInit());
let bad = 0, prev = null;
for (let s = +from; s <= +to + 1e-6; s += +step) {
  const r = await page.evaluate(([s, p, n]) => window.__collide(s, p, n), [s, prev, +NEAR]);
  if (r.hit || r.near) { bad++; console.log('s', s.toFixed(2), 'pos', r.pos.map((v) => v.toFixed(2)).join(','), r.hit ? `HIT ${r.hit}` : '', r.near ? `near ${r.near}` : ''); }
  prev = r.pos;
}
console.log(bad ? `${bad} positions to check` : 'clear', `(${from}..${to}, step ${step}, clearance ${NEAR} m)`);
await b.close();
