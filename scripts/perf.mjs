// Start-up and scroll smoothness under emulation. Usage: node scripts/perf.mjs [desktop|mobile] [query]
//   (mobile + SCROLL needs `debug&rise` in the query: the ride reads window.__p)
//   env: PORT=5190 MBPS=10 RTT=60 CPU=1 SCROLL=1 (wheel / touch ride of the whole tour, frame times) SHOTS=dir (filmstrip of the load)
import { chromium } from 'playwright-core';
const [dev = 'desktop', q = ''] = process.argv.slice(2);
const { PORT = '5190', MBPS = '10', RTT = '60', CPU = dev === 'mobile' ? '4' : '1', SCROLL, SHOTS, BASE = '' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(dev === 'mobile' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
let bytes = 0, done = [];
const url = new Map();
cdp.on('Network.requestWillBeSent', (e) => url.set(e.requestId, e.request.method + ' ' + e.request.url));
cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; done.push([Date.now(), e.encodedDataLength, url.get(e.requestId)]); });
if (+MBPS) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: +RTT, downloadThroughput: (+MBPS * 1e6) / 8, uploadThroughput: 5e5 });
if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
await page.addInitScript(() => {
  window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__fcp = Math.round(e.startTime); }).observe({ type: 'paint', buffered: true });
});
const t0 = Date.now();
await page.goto(`http://localhost:${PORT}/${BASE}?${q}`, { waitUntil: 'commit' });
let shot = 0;
if (SHOTS) (async () => { for (; shot < 40; shot++) { await page.screenshot({ path: `${SHOTS}/load_${String(Date.now() - t0).padStart(5, '0')}.jpg`, quality: 60, type: 'jpeg' }).catch(() => {}); await page.waitForTimeout(350); if (await page.evaluate(() => document.getElementById('loader').hidden).catch(() => 0)) break; } })();
await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
const ready = Date.now();
const init = done.filter((d) => d[0] <= ready);
console.log(`${dev} ${MBPS}Mbps rtt${RTT} cpu/${CPU}: READY ${ready - t0} ms · initial ${(init.reduce((s, d) => s + d[1], 0) / 1e6).toFixed(2)} MB · FCP ${await page.evaluate(() => window.__fcp)} LCP ${await page.evaluate(() => window.__lcp)}`);
for (const d of init.filter((d) => d[1] > 60000)) console.log('  ', String(d[0] - t0).padStart(6), (d[1] / 1e6).toFixed(2).padStart(5), 'MB', d[2]?.replace(/http:..localhost:\d+/, ''));
console.log('  marks', await page.evaluate(() => performance.getEntriesByType('mark').map((m) => m.name + ' ' + Math.round(m.startTime)).join(' · ')));
console.log('  long tasks (start,dur) > 100:', JSON.stringify(await page.evaluate(() => window.__lt.filter((x) => x[1] > 100))));
if (SCROLL) {
  if (+MBPS) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 5, downloadThroughput: -1, uploadThroughput: -1 });
  await page.waitForTimeout(+(process.env.SETTLE ?? 9000));
  await page.evaluate(() => { window.__ft = []; let l = performance.now(); const f = (n) => { window.__ft.push(n - l); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (dev === 'mobile') {
    // real touch events (the page does not scroll on touch screens since scroll.ts moves the film itself: a synthesized scroll gesture did nothing)
    const pt = (y) => [{ x: 195, y, id: 1 }];
    for (let i = 0; i < 400 && (await page.evaluate(() => window.__p?.() ?? 1)) < 0.999; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(660) });
      for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(660 - k * 50) }); await page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  } else for (let y = 0; y < H * 1.15; y += 110) { await page.mouse.wheel(0, 110); await page.waitForTimeout(33); }
  const r = await page.evaluate(() => { const a = window.__ft.slice(5).sort((x, y) => x - y); const s = a.reduce((p, c) => p + c, 0); return { n: a.length, fps: (a.length * 1000 / s).toFixed(1), p50: a[a.length >> 1].toFixed(1), p95: a[Math.floor(a.length * 0.95)].toFixed(1), p99: a[Math.floor(a.length * 0.99)].toFixed(1), max: a[a.length - 1].toFixed(0), over25: a.filter((x) => x > 25).length, over50: a.filter((x) => x > 50).length }; });
  console.log('  scroll', JSON.stringify(r), 'long tasks', JSON.stringify(await page.evaluate(() => window.__lt.slice(-12))));
}
if (errs.length) console.log('ERRORS', [...new Set(errs)].join('\n'));
await b.close();
