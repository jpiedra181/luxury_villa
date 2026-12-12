// Frame-time probe after the loader hides: longest frames + count > 50 ms (deferred loads / shader compiles), first standing still,
// then (RIDE) scrolling back and forth around the place.
// Usage: node scripts/hitch.mjs "[query, e.g. at=pool or at=0.1667&nointerior]"
//   env: PORT=5179 · SECS=10 (standing) · RIDE=8 (s of scrolling to and fro, 0 = none) · TOUCH=1 (phone: 390×844 @3, touch) · CPU=4 (throttle)
//        HEADED=1 (a real window: vsync and the compositor of a visit) · VIEW=2560x1300 DPR=1.5 · SPAN=28 (wheel steps each way)
import { chromium } from 'playwright-core';
const q = process.argv[2] ?? '';
const { PORT = '5179', SECS = '10', RIDE = '0', TOUCH, CPU = '1', HEADED, VIEW = '1280x720', DPR = '1', SPAN = '28' } = process.env;
const [VW, VH] = VIEW.split('x').map(Number);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: !HEADED, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: VW, height: VH }, deviceScaleFactor: +DPR });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const cdp = await ctx.newCDPSession(page);
if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
await page.goto(`http://localhost:${PORT}/?${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
// a finger's swipe (real touch events: the page does not scroll on touch screens, scroll.ts moves the film itself)
const swipe = async (dy, steps = 8) => {
  const pt = (y) => [{ x: 195, y, id: 1 }];
  const y0 = dy < 0 ? 660 : 240;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
  for (let k = 1; k <= steps; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + (dy * k) / steps) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const probe = (ms) => page.evaluate((ms) => new Promise((res) => {
  const d = []; let last = performance.now(); const t0 = last;
  const f = (now) => { d.push([Math.round(now - t0), Math.round(now - last)]); last = now; if (now - t0 < ms) requestAnimationFrame(f); else res(d); };
  requestAnimationFrame(f);
}), ms);
const report = (name, r) => {
  const dts = r.map((x) => x[1]).sort((a, b) => a - b);
  const sum = dts.reduce((s, x) => s + x, 0);
  console.log(`${name.padEnd(6)} frames ${String(r.length).padStart(4)} · ${(r.length * 1000 / sum).toFixed(1)} fps · p50 ${dts[dts.length >> 1]} p99 ${dts[Math.floor(dts.length * 0.99)]} · >25ms ${dts.filter((x) => x > 25).length} · >50ms ${dts.filter((x) => x > 50).length} · worst ${[...r].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, dt]) => `${dt}ms@${t}`).join(' ')}`);
};
console.log(`${q || '(default)'}${TOUCH ? ' touch' : ''}${+CPU > 1 ? ' cpu/' + CPU : ''}`);
report('still', await probe(+SECS * 1000));
if (+RIDE) {
  const ride = probe(+RIDE * 1000);
  const t0 = Date.now();
  // to and fro, ~3 film seconds each way
  for (let i = 0; Date.now() - t0 < +RIDE * 1000; i++) {
    const dir = Math.floor(i / +SPAN) % 2 ? -1 : 1;
    if (TOUCH) { await swipe(-40 * dir, 2); continue; }
    else await page.mouse.wheel(0, 40 * dir);
    await page.waitForTimeout(30);
  }
  report('ride', await ride);
}
const info = await page.evaluate(() => { const r = window.__r; return r ? { scale: r.scale ?? null, calls: r.stats?.calls, tris: r.stats?.tris, programs: r.gl?.info.programs?.length, tex: r.gl?.info.memory.textures } : null; });
if (info) console.log('  ', JSON.stringify(info));
if (errs.length) console.log('ERRORS', [...new Set(errs)].join('\n'));
await b.close();
