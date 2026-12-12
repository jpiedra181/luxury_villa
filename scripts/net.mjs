// Download weight before / after the loader hides (dev server, real Chrome). Budget: initial < 15 MB.
// Usage: node scripts/net.mjs [port=5179] [query, e.g. "lm2k"]
import { chromium } from 'playwright-core';
const [port = '5179', q = ''] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const rows = []; let phase = 'initial'; const t0 = Date.now();
page.on('requestfinished', async (r) => {
  const u = new URL(r.url()); if (!/\/(models|textures|basis)\//.test(u.pathname)) return;
  const s = await r.sizes().catch(() => null); rows.push([phase, u.pathname, s ? s.responseBodySize : 0, Date.now() - t0, r.method()]);
});
await page.goto(`http://localhost:${port}/?${q}`, { waitUntil: 'load' });
await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
phase = 'deferred';
await page.waitForTimeout(9000);
const sum = { initial: 0, deferred: 0 };
for (const [ph, p, n, t, m] of rows) { if (m !== 'GET') continue; sum[ph] += n; console.log(ph.padEnd(9), String(t).padStart(5) + 'ms', (n / 1e6).toFixed(2).padStart(6), 'MB', p); }
console.log('initial', (sum.initial / 1e6).toFixed(2), 'MB · deferred', (sum.deferred / 1e6).toFixed(2), 'MB');
await b.close();
