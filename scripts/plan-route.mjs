// Living plan: where the film walks, seen from above (the route drawn on the plan and the "you are here" dot).
// Usage: node scripts/plan-route.mjs [dir=../blender/exports/plan]   env: PORT=5179 · STEP=0.02 (stop space)
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const [dir = '../blender/exports/plan'] = process.argv.slice(2);
const { PORT = '5179', STEP = '0.02' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 800, height: 450 } });
await page.goto(`http://localhost:${PORT}/?debug&nopost`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
const route = await page.evaluate((step) => {
  const out = [];
  for (let s = -1; s <= 7 + 1e-9; s += step) { const [p, d] = window.__rail(s); out.push([+s.toFixed(3), +p[0].toFixed(2), +p[1].toFixed(2), +p[2].toFixed(2), +d[0].toFixed(3), +d[2].toFixed(3)]); }
  return out;
}, +STEP);
writeFileSync(`${dir}/route.json`, JSON.stringify(route));
console.log(route.length, 'points [s, x, y, z, dx, dz]');
await b.close();
