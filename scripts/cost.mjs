// What a frame is made of (low tier): turns parts off one by one. Usage: node scripts/cost.mjs [stop]   env: PORT=5190 TIER=low
import { chromium } from 'playwright-core';
const { PORT = '5190', TIER = 'low' } = process.env; const stop = process.argv[2] ?? 'pool';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(`http://localhost:${PORT}/?debug&tier=${TIER}&at=${stop}`);
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => Promise.race([window.__ready, new Promise((r) => setTimeout(r, 15000))]));
await page.waitForTimeout(2500);
console.log(stop, await page.evaluate(() => {
  let top = window.__scene; while (top.parent) top = top.parent;
  window.__r.gl.setAnimationLoop(null);
  const out = {}; const run = (k) => { window.__bench(30); out[k] = +Math.min(window.__bench(40), window.__bench(40), window.__bench(40)).toFixed(2); };
  const all = []; top.traverse((o) => { if (o.isMesh) all.push(o); });
  run('all');
  const group = {}; for (const o of all) { let k = (o.parent?.name === 'interior' || (() => { let p = o; while (p) { if (p.name === 'interior') return true; p = p.parent; } return false; })()) ? 'interior' : /lea(f|ves)/i.test(o.material.name) ? 'leaves' : /hedge|cypress|ground/i.test(o.name + o.material.name) ? 'landscape:' + (o.name || o.material.name) : /water|absorb/.test(o.name) ? 'water' : o === top.children.find((c) => c === o) && o.renderOrder === -1000 ? 'dome' : o.geometry.attributes.uv1 ? 'arch' : 'props'; (group[k] ??= []).push(o); }
  for (const k in group) { const v = group[k].map((o) => o.visible); group[k].forEach((o) => (o.visible = false)); run('-' + k); group[k].forEach((o, i) => (o.visible = v[i])); }
  const vis = all.map((o) => o.visible); all.forEach((o) => (o.visible = false)); run('empty'); all.forEach((o, i) => (o.visible = vis[i]));
  const B = new (Object.getPrototypeOf(all.find((o) => o.material.type === 'MeshStandardMaterial').material).constructor)({ color: 0x888888 });
  top.overrideMaterial = B; run('plain standard'); top.overrideMaterial = null;
  run('all again');
  for (const k of [0.1, 0.5, 1, 2]) { const w = Math.round(662 * Math.sqrt(k)), h = Math.round(1433 * Math.sqrt(k)); window.__size(w, h); run('px ' + (w * h / 1e6).toFixed(2) + 'M'); }
  return out;
}));
await b.close();
