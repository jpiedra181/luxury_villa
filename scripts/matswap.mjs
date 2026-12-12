// Material candidates in the real page: loads each view once, photographs it as it is, then with every set of swapped pictures (debug.ts
// `__matSwap`), and lays the results out in a sheet (rows = sets, columns = views).
// Usage: node scripts/matswap.mjs <spec.json> <outdir> [port=5179]
//   spec: { "w":960, "h":600, "dir":"<folder with <id>/diff.jpg nor.jpg rough.jpg>", "views":[{"label":"08:00","q":"at=living&tod=0"}],
//           "sets":[{"label":"Oak","swaps":[{"name":"Wood floor","id":"wood_floor","m":1.7,"tint":[1,1,1],"rough":1}]}] }
//   The first row is always the model as it is. CLEAN UI (no overlay) unless "ui":true; "touch":true + "dpr":2 = phone. WAIT=ms before the first shot (default 9000: late textures).
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [specPath, out = 'matswap', port = '5179'] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
spec.dir = spec.dir.replace(/^\/([a-z])\//, (_, d) => `${d.toUpperCase()}:/`); // Git Bash path → Windows
const W = spec.w ?? 960, H = spec.h ?? 600;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: spec.dpr ?? 1, ...(spec.touch ? { isMobile: true, hasTouch: true } : {}) })).newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.route('**/__mt/**', (r) => {
  const rel = decodeURIComponent(new URL(r.request().url()).pathname.split('/__mt/')[1]);
  const f = `${spec.dir}/${rel}`;
  return existsSync(f) ? r.fulfill({ path: f, contentType: 'image/jpeg' }) : r.fulfill({ status: 404 });
});
const grid = []; // grid[set][view] = file
const info = {};
for (let v = 0; v < spec.views.length; v++) {
  const view = spec.views[v];
  await page.goto(`http://localhost:${port}/${spec.base ?? ""}?debug&${view.q}`, { waitUntil: 'load' });
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 }).catch(() => errors.push('loader never finished'));
  await page.addStyleTag({ content: spec.ui ? '.debug { display: none !important; }' : '#overlay, .debug, .skip { display: none !important; }' });
  await page.waitForTimeout(+(process.env.WAIT ?? 9000));
  const shoot = async (s) => {
    const f = `${out}/s${s}_v${v}.jpg`;
    await page.screenshot({ path: f, type: 'jpeg', quality: 86 });
    (grid[s] ??= [])[v] = f;
  };
  await shoot(0);
  for (let s = 0; s < spec.sets.length; s++) {
    for (const sw of spec.sets[s].swaps) {
      const urls = { diff: `/__mt/${sw.id}/diff.jpg`, nor: existsSync(`${spec.dir}/${sw.id}/nor.jpg`) ? `/__mt/${sw.id}/nor.jpg` : undefined, rough: existsSync(`${spec.dir}/${sw.id}/rough.jpg`) ? `/__mt/${sw.id}/rough.jpg` : undefined };
      const r = await page.evaluate(([n, u, m, t, ro]) => window.__matSwap(n, u, m, t ?? undefined, ro ?? undefined), [sw.name, urls, sw.m, sw.tint ?? null, sw.rough ?? null]);
      info[`${sw.name} ← ${sw.id}`] = r;
    }
    await page.waitForTimeout(1800); // TAA settles
    await shoot(s + 1);
  }
}
console.log(JSON.stringify(info, null, 1));
// sheet
const labels = ['As it is', ...spec.sets.map((s) => s.label)];
const cw = Math.round(W / 2), ch = Math.round(H / 2);
const cells = grid.map((row, s) => `<div class="l">${labels[s]}</div>` + row.map((f) => `<img src="data:image/jpeg;base64,${readFileSync(f).toString('base64')}">`).join('')).join('');
const head = '<div></div>' + spec.views.map((v) => `<div class="h">${v.label}</div>`).join('');
const sp = await browser.newPage({ viewport: { width: 140 + cw * spec.views.length, height: 30 + ch * grid.length } });
await sp.setContent(`<style>body{margin:0;background:#111;color:#eee;font:13px system-ui;display:grid;grid-template-columns:140px repeat(${spec.views.length},${cw}px)}img{width:${cw}px;height:${ch}px;display:block}.l{padding:8px}.h{padding:6px 8px;height:18px}</style>${head}${cells}`);
await sp.screenshot({ path: `${out}/sheet.jpg`, type: 'jpeg', quality: 84 });
writeFileSync(`${out}/info.json`, JSON.stringify(info, null, 1));
console.log('sheet', `${out}/sheet.jpg`);
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
await browser.close();
