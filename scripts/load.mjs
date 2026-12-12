// Load timeline of a PRODUCTION build under a throttled network (cold cache), system Chrome + real GPU.
// Usage: npx vite preview --port 4180 (in another shell), then node scripts/load.mjs [port=4180] [mbps=20] [runs=2]
// Prints: loader painted (story visible), first JS done, GLB request start, hero revealed (#loader[hidden]).
import { chromium } from 'playwright-core';

const [port = '4180', mbps = '20', runs = '2'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (let r = 0; r < +runs; r++) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: (+mbps * 1e6) / 8, uploadThroughput: 5e6 / 8 });
  const t0 = Date.now();
  const marks = {};
  let js = 0;
  page.on('requestfinished', async (q) => {
    const u = new URL(q.url());
    if (u.pathname.endsWith('.js') && u.pathname.includes('/assets/')) { js += (await q.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize; marks.jsDone = Date.now() - t0; }
  });
  page.on('request', (q) => { if (q.url().endsWith('.glb') && q.method() === 'GET' && !marks.glb) marks.glb = Date.now() - t0; });
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'commit' });
  await page.waitForFunction(() => (document.querySelector('.ld__brand')?.textContent ?? '') !== '', null, { polling: 50, timeout: 60000 });
  marks.loader = Date.now() - t0;
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 180000 });
  marks.hero = Date.now() - t0;
  console.log(`run ${r}: loader ${marks.loader} ms · js done ${marks.jsDone} ms (${(js / 1e3).toFixed(0)} kB on the wire) · GLB GET ${marks.glb} ms · hero ${marks.hero} ms`);
  await ctx.close();
}
await b.close();
