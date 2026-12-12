// Frame-time timeline from the loader end: fps per second + resolution scale, at one view. UNCAPPED=1 disables vsync.
// Usage: node scripts/stall.mjs "<query>" [seconds=12]
import { chromium } from 'playwright-core';
const q = process.argv[2] ?? ''; const secs = +(process.argv[3] ?? 12);
const un = process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [];
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...un] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:5179/?debug&${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
const r = await page.evaluate((secs) => new Promise((res) => {
  let ready = 0; const t0 = performance.now(); window.__ready?.then(() => (ready = performance.now() - t0));
  const per = []; let last = t0; let n = 0, worst = 0, sec = 0;
  const f = (now) => { n++; worst = Math.max(worst, now - last); last = now;
    if (now - t0 > (sec + 1) * 1000) { per.push(`${n}/${Math.round(worst)}ms/${window.__r.scale.toFixed(2)}`); n = 0; worst = 0; sec++; }
    if (now - t0 < secs * 1000) requestAnimationFrame(f); else res({ per, ready: Math.round(ready) }); };
  requestAnimationFrame(f);
}), secs);
console.log(q, 'deferred ready', r.ready, 'ms |', r.per.join('  '));
await b.close();
