// Ride the whole tour by scroll at constant speed and report frame times per segment (fps, worst frame, frames > 25 ms, scale, max calls).
// Usage: node scripts/ride.mjs [seconds=60] ["query"]   env: PORT W H BACK=1 (from the end to the start) UNCAPPED=1 (no vsync: headroom)
import { chromium } from 'playwright-core';
const [secs = '60', extra = ''] = process.argv.slice(2);
const { PORT = '5179', W = '1280', H = '720', BACK, UNCAPPED } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])] });
const page = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +(process.env.DPR ?? 1) });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`http://localhost:${PORT}/?debug&${extra}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.waitForTimeout(3000);
const rows = await page.evaluate(([T, back]) => new Promise((res) => {
  const max = document.documentElement.scrollHeight - innerHeight;
  const units = document.querySelectorAll('.card').length + 0.7;
  const seg = {}; let t0 = 0, last = 0;
  scrollTo(0, back ? max : 0);
  const f = (n) => {
    if (!t0) { t0 = n; last = n; return requestAnimationFrame(f); }
    const u = Math.min(1, (n - t0) / T); const p = back ? 1 - u : u;
    const dt = n - last; last = n;
    const k = Math.min(Math.floor(units), Math.floor(p * units));
    const s = (seg[k] ??= { n: 0, ms: 0, worst: 0, slow: 0, calls: 0, scale: 1 });
    s.n++; s.ms += dt; s.worst = Math.max(s.worst, dt); if (dt > 25) s.slow++;
    s.calls = Math.max(s.calls, window.__r.stats.calls); s.scale = Math.min(s.scale, window.__r.scale);
    scrollTo(0, p * max);
    if (u < 1) requestAnimationFrame(f); else res(seg);
  };
  setTimeout(() => requestAnimationFrame(f), 2500);
}), [+secs * 1000, !!BACK]);
for (const [k, s] of Object.entries(rows)) console.log(`segment ${k - 1}→${k}`, 'fps', Math.round(1000 * s.n / s.ms), 'worst', Math.round(s.worst), 'ms  >25ms', s.slow, '/', s.n, ' max calls', s.calls, ' min scale', s.scale.toFixed(2));
if (errs.length) console.log('ERRORS', [...new Set(errs)].slice(0, 5).join('\n'));
await b.close();
