// What happens around a long frame: scrolls to and fro around a place and prints, for every frame over LONG ms, the resolution scale,
// programs, textures and draw calls before and after it (a resolution change, a shader compiled late, or neither = the GPU itself).
// It also names every mesh whose geometry goes up to the GPU during the ride (= drawn for the very first time: the warm-up missed it).
// and splits each frame over 50 ms into script and style + layout (long-animation-frame entries); scripts/busy.mjs then names the functions.
// Usage: node scripts/why.mjs "[query, e.g. at=pool]"   env: PORT=5179 RIDE=10 VIEW=2560x1300 DPR=1.5 HEADED=1 LONG=40 SPAN=28 CPU=1 TOUCH=1
//        MBPS=6 (slow line: what arrives while the film moves) · WAIT=4000 (ms after the loader before scrolling)
import { chromium } from 'playwright-core';
const q = process.argv[2] ?? '';
const { PORT = '5179', RIDE = '10', TOUCH, CPU = '1', HEADED, VIEW = '1280x720', DPR = '1', SPAN = '28', LONG = '40', MBPS = '0', WAIT = '4000' } = process.env;
const [VW, VH] = VIEW.split('x').map(Number);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: !HEADED, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: VW, height: VH }, deviceScaleFactor: +DPR });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const cdp = await ctx.newCDPSession(page);
if (+MBPS) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: (+MBPS * 1e6) / 8, uploadThroughput: 5e5 }); }
if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
await page.goto(`http://localhost:${PORT}/?timing&${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.waitForTimeout(+WAIT);
const swipe = async (dy, steps = 2) => {
  const pt = (y) => [{ x: 195, y, id: 1 }];
  const y0 = dy < 0 ? 660 : 240;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
  for (let k = 1; k <= steps; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + (dy * k) / steps) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const probe = page.evaluate(([ms, long]) => new Promise((res) => {
  const r = window.__r, out = [], ups = [], loaf = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) loaf.push({ t: Math.round(e.startTime - t0), dur: Math.round(e.duration), script: Math.round(e.scripts.reduce((a, x) => a + x.duration, 0)), style: Math.round(e.startTime + e.duration - e.styleAndLayoutStart), forced: Math.round(e.scripts.reduce((a, x) => a + x.forcedStyleAndLayoutDuration, 0)) }); }).observe({ type: 'long-animation-frame' }); } catch { /* older browsers */ }
  let last = performance.now(); const t0 = last;
  window.__scene?.traverse((o) => { const a = o.geometry?.attributes?.position; if (!a) return; (a.isInterleavedBufferAttribute ? a.data : a).onUpload(() => ups.push({ t: Math.round(performance.now() - t0), name: o.name || o.parent?.name || o.type, mat: [].concat(o.material)[0]?.name ?? '', tris: Math.round((o.geometry.index?.count ?? a.count) / 3), inst: o.count ?? 0, up: [o.parent?.name, o.parent?.parent?.name].filter(Boolean).join(' < ') })); });
  const at = () => performance.getEntriesByType('mark').filter((m) => /interior|textures|light|rest|eased|back/.test(m.name)).map((m) => m.name).join('+');
  const snap = () => ({ marks: at(), scale: r.scale, prog: r.gl.info.programs.length, tex: r.gl.info.memory.textures, geo: r.gl.info.memory.geometries, calls: r.stats.calls, tris: r.stats.tris, w: r.gl.domElement.width });
  let prev = snap(), n = 0;
  const f = (now) => {
    const s = snap(); n++;
    if (now - last > long) out.push({ t: Math.round(now - t0), dt: Math.round(now - last), before: prev, after: s });
    prev = s; last = now;
    if (now - t0 < ms) requestAnimationFrame(f); else res({ n, out, ups, loaf, marks: performance.getEntriesByType('mark').map((m) => `${m.name}@${Math.round(m.startTime)}`).join(' ') });
  };
  requestAnimationFrame(f);
}), [+RIDE * 1000, +LONG]);
const t0 = Date.now();
for (let i = 0; Date.now() - t0 < +RIDE * 1000; i++) {
  const dir = Math.floor(i / +SPAN) % 2 ? -1 : 1;
  if (TOUCH) { await swipe(-40 * dir); continue; }
  await page.mouse.wheel(0, 40 * dir);
  await page.waitForTimeout(30);
}
const { n, out, ups, loaf, marks } = await probe;
console.log('  ' + (await page.evaluate(() => [...document.querySelectorAll('body > pre')].pop()?.textContent ?? '')).split('\n').slice(0, 3).join(' | '));
console.log(`${q} · ${n} frames in ${RIDE} s · ${out.length} over ${LONG} ms`);
const d = (a, b, k) => (a[k] === b[k] ? `${k} ${a[k]}` : `${k} ${a[k]}→${b[k]}`);
for (const o of out) console.log(`  ${String(o.dt).padStart(5)} ms @${o.t}  ${['scale', 'w', 'prog', 'tex', 'geo', 'calls', 'tris'].map((k) => d(o.before, o.after, k)).join(' · ')}`);
for (const u of ups) console.log(`  first drawn @${u.t}  ${u.name} · ${u.mat} · ${u.tris} tris${u.inst ? ' ×' + u.inst : ''} · in ${u.up}`);
for (const l of loaf) console.log(`  long frame @${l.t}  ${l.dur} ms = script ${l.script} (of it forced layout ${l.forced}) + style and layout ${l.style}`);
console.log('  marks', marks);
if (errs.length) console.log('ERRORS', [...new Set(errs)].join('\n'));
await b.close();
