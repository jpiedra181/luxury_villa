// What the hand feels: real wheel notches (headless Chrome, GPU) → per-frame camera displacement and turning on SCREEN time, at a given
// resolution. Reports fps, worst frame, frames > 25 ms, peak speed / turn rate, and jerkiness (frame-to-frame change of speed).
// Usage: node scripts/feel.mjs [notches=60] [ms between notches=90]   env: PORT W H DPR
import { chromium } from 'playwright-core';
const [n = '60', gap = '90'] = process.argv.slice(2);
const { PORT = '5179', W = '2560', H = '1300', DPR = '1.5' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +DPR });
const errs = []; page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`http://localhost:${PORT}/?debug`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready); await page.waitForTimeout(2500);
await page.mouse.move(+W / 2, +H / 2);
await page.evaluate(() => { const s = (window.__log = []); let l = performance.now(); const c = window.__cam; const f = (t) => { s.push([t - l, c.position.x, c.position.y, c.position.z, ...c.getWorldDirection(c.position.clone()).toArray(), window.__r.scale]); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
for (let i = 0; i < +n; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(+gap); }
await page.waitForTimeout(1800);
const s = await page.evaluate(() => window.__log);
let pv = 0, pw = 0, jv = 0, worst = 0, slow = 0, T = 0, scale = 1; const V = [];
for (let i = 1; i < s.length; i++) { const A = s[i - 1], B = s[i], dt = Math.max(B[0], 1) / 1000; T += B[0]; worst = Math.max(worst, B[0]); if (B[0] > 25) slow++; scale = Math.min(scale, B[7]);
  const v = Math.hypot(B[1] - A[1], B[2] - A[2], B[3] - A[3]) / dt, w = Math.acos(Math.min(1, A[4] * B[4] + A[5] * B[5] + A[6] * B[6])) * 57.3 / dt; V.push(v); pv = Math.max(pv, v); pw = Math.max(pw, w); if (i > 1) jv += Math.abs(v - V[V.length - 2]); }
console.log(`${W}x${H}@${DPR}  fps ${(1000 * s.length / T).toFixed(0)}  worst ${worst.toFixed(0)} ms  >25ms ${slow}/${s.length}  min scale ${scale}  peak ${pv.toFixed(1)} m/s ${pw.toFixed(0)}°/s  mean Δspeed/frame ${(jv / V.length).toFixed(3)} m/s  end p ${await page.evaluate(() => (scrollY / (document.documentElement.scrollHeight - innerHeight)).toFixed(2))}`);
// the sun by hand
await page.mouse.move(+W / 2, +H / 2);
const sun = await page.locator('.dial__sun i').boundingBox(); const body = await page.locator('.dial__body').boundingBox();
const label = () => page.locator('.dial__sun b').textContent();
console.log('sun', await label());
await page.mouse.move(sun.x + 11, sun.y + 11); await page.mouse.down();
await page.evaluate(() => { window.__log.length = 0; });
for (let i = 0; i <= 60; i++) { await page.mouse.move(body.x + body.width * (0.1 + 0.8 * i / 60), sun.y); await page.waitForTimeout(16); }
const d = await page.evaluate(() => window.__log.map((x) => x[0])); await page.mouse.up(); await page.waitForTimeout(700);
console.log('dragged to', await label(), '| while dragging: fps', (1000 * d.length / d.reduce((a, x) => a + x, 0)).toFixed(0), 'worst', Math.max(...d).toFixed(0), 'ms | held', await page.evaluate(() => document.documentElement.dataset.hour));
if (process.env.OUT) await page.screenshot({ path: process.env.OUT });
await page.mouse.move(+W / 2, +H / 3); for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(90); } await page.waitForTimeout(2600);
console.log('after scrolling on:', await label(), await page.evaluate(() => document.documentElement.dataset.hour));
await page.click('.dial__play'); await page.evaluate(() => { window.__log.length = 0; }); const seen = []; for (let i = 0; i < 9; i++) { await page.waitForTimeout(2300); seen.push(await label()); }
const e = await page.evaluate(() => window.__log.map((x) => x[0])); console.log('day passing:', seen.join(' '), '| fps', (1000 * e.length / e.reduce((a, x) => a + x, 0)).toFixed(0), 'worst', Math.max(...e).toFixed(0), 'ms');
if (errs.length) console.log('ERRORS', [...new Set(errs)].slice(0, 4).join('\n'));
await b.close();
