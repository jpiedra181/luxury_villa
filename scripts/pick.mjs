// World point under screen pixels of a view (authoring hotspot anchors). Dev server + `?debug` (window.__pick).
// Usage: node scripts/pick.mjs "<view: progress or raw query>" "x,y;x,y;..." [port=5179] [w=1280] [h=720]
// Prints x, y, z (three.js world), hit distance and material:object per pixel. Tip: take the pixels from a shot.mjs screenshot.
import { chromium } from 'playwright-core';
const [view = '0', pts = '640,360', port = '5179', w = '1280', h = '720'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: +w, height: +h } });
const q = view.includes('=') ? view : `at=${view}`;
await page.goto(`http://localhost:${port}/?debug&${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.waitForTimeout(2500);
for (const p of pts.split(';')) {
  const [x, y] = p.split(',').map(Number);
  const r = await page.evaluate(([x, y]) => window.__pick?.(x, y) ?? null, [x, y]);
  const m = await page.evaluate(([x, y]) => window.__pickMat?.(x, y) ?? null, [x, y]);
  console.log(`${x},${y} ->`, r ? `[${r.slice(0, 3).join(', ')}]  d=${r[3]}  ${m ?? ''}` : 'miss');
}
await b.close();
