// Slow line, impatient visitor: scrolls towards the living room as soon as the visit opens. The film must wait at the front door
// (app.ts `gate`) until the furniture is in, and never show a room without it.
// Usage: node scripts/slow.mjs [query, e.g. tier=high]   env: PORT=5179 MBPS=4 RTT=80 TOUCH=1 CPU=1 SHOTS=dir WAIT=0 (ms before scrolling)
import { chromium } from 'playwright-core';
const q = process.argv[2] ?? '';
const { PORT = '5179', MBPS = '4', RTT = '80', TOUCH, CPU = '1', SHOTS, WAIT = '0', BASE = '' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
if (+MBPS) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: +RTT, downloadThroughput: (+MBPS * 1e6) / 8, uploadThroughput: 5e5 });
if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
// a finger's swipe (real touch events: the page does not scroll on touch screens, scroll.ts moves the film itself)
const swipe = async (dy, steps = 8) => {
  const pt = (y) => [{ x: 195, y, id: 1 }];
  const y0 = dy < 0 ? 660 : 240;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
  for (let k = 1; k <= steps; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + (dy * k) / steps) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const t0 = Date.now();
await page.goto(`http://localhost:${PORT}/${BASE}?debug&rise&${q}`, { waitUntil: 'commit' });
await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 180000 });
const ready = Date.now() - t0;
await page.waitForTimeout(+WAIT);
const living = await page.evaluate(() => window.__stopP('living'));
const state = () => page.evaluate(() => ({
  p: window.__p(), held: !!document.querySelector('.wait.is-on'), text: document.querySelector('.wait')?.textContent ?? '',
  furnished: performance.getEntriesByName('furnished').length > 0, interior: !!window.__scene?.getObjectByName('interior'),
  marks: Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)])),
}));
let heldAt = 0, freeAt = 0, maxBare = 0, bareInside = false, shotHeld = false, s;
const start = Date.now();
for (;;) {
  if (TOUCH) await swipe(-400);
  else { for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(25); } }
  s = await state();
  const t = Date.now() - t0;
  if (!s.interior) maxBare = Math.max(maxBare, s.p);
  if (s.held && !heldAt) heldAt = t;
  if (s.held && !shotHeld && SHOTS && t - heldAt > 900) { shotHeld = true; await page.screenshot({ path: `${SHOTS}/slow_held${TOUCH ? '_touch' : ''}.jpg`, type: 'jpeg', quality: 80 }); }
  if (s.furnished && !freeAt) freeAt = t;
  if (s.p >= living - 0.002 || Date.now() - start > 120000) break;
}
await page.waitForTimeout(1200);
s = await state();
if (!s.interior) bareInside = true;
if (SHOTS) await page.screenshot({ path: `${SHOTS}/slow_living${TOUCH ? '_touch' : ''}.jpg`, type: 'jpeg', quality: 80 });
const gate = await page.evaluate(() => window.__gate);
console.log(`${q || '(auto)'}${TOUCH ? ' touch' : ''} ${MBPS} Mbps rtt${RTT}${+CPU > 1 ? ' cpu/' + CPU : ''}: open ${ready} ms · gate p ${gate?.toFixed(4)} (living ${living.toFixed(4)})`);
console.log(`  held at the door: ${heldAt ? `${heldAt} ms → free ${freeAt} ms (waited ${((freeAt - heldAt) / 1000).toFixed(1)} s, "${s.text}")` : 'never'} · furthest without furniture p ${maxBare.toFixed(4)} ${maxBare <= (gate ?? 1) + 0.002 ? 'OK' : 'PAST THE GATE'} · living reached at ${Date.now() - t0 - 1200} ms, furnished: ${s.interior}${bareInside ? ' — BARE ROOM' : ''}`);
console.log('  marks', JSON.stringify(s.marks));
if (errs.length) console.log('ERRORS', [...new Set(errs)].join('\n'));
await b.close();
