// GPU cost per frame (60 frames back to back) at the stops. Usage: node scripts/gpu.mjs [desktop|mobile] [query]   env: PORT=5190 STOPS="hero,arrival,…"
// The desktop GPU here is ~25× a mid-range phone: aim for < 0.6 ms in the mobile profile.
import { chromium } from 'playwright-core';
const [dev = 'mobile', q = ''] = process.argv.slice(2);
const { PORT = '5190', STOPS = 'hero,arrival,living,pool,kitchen,terrace,golden,night,bedroom' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl-developer-extensions'] });
const ctx = await b.newContext(dev === 'mobile' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
for (const s of STOPS.split(',')) {
  await page.goto(`http://localhost:${PORT}/?debug&at=${s === 'hero' ? 0 : s}${q ? '&' + q : ''}`);
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
  await page.evaluate(() => Promise.race([window.__ready, new Promise((r) => setTimeout(r, 12000))]));
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => {
    window.__bench(20); const ms = Math.min(window.__bench(60), window.__bench(60)); const c = window.__r.gl.domElement; return { ms: +ms.toFixed(2), px: c.width + 'x' + c.height, ...window.__r.stats, programs: window.__r.gl.info.programs.length };
  });
  console.log(s.padEnd(9), JSON.stringify(r));
}
await b.close();
