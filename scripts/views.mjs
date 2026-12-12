// Many fixed views in ONE page load (after every deferred asset arrived): screenshots + fps / worst frame / scale / calls /
// tris / exposure per view. Usage: node scripts/views.mjs <views.json> <outdir> ["extra query"]   env: PORT W H MEASURE=ms
//   SHOT=0 (measure only) · LINEAR=1 also writes <name>.f32 (linear RGBA float frame, bottom-up, LW×LH) for numeric comparisons
// views.json: [{ "name", "cam": [x,y,z,tx,ty,tz,fov] | null, "tod", "clay", "p": progress }]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const [file, out, extra = ''] = process.argv.slice(2);
const { PORT = '5179', W = '1280', H = '720', MEASURE = '2000', SHOT = '1', LINEAR, LW = '960', LH = '540' } = process.env;
const views = JSON.parse(readFileSync(file, 'utf8'));
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: +W, height: +H } });
const errs = [];
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`http://localhost:${PORT}/?debug&${extra}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.waitForTimeout(4000);
await page.addStyleTag({ content: '#overlay, .debug, .skip { display: none !important; }' });
const rows = [];
for (const v of views) {
  await page.evaluate((v) => {
    if (v.p !== undefined) window.scrollTo(0, v.p * (document.documentElement.scrollHeight - innerHeight));
    const c = v.cam;
    window.__view(c ? { pos: c.slice(0, 3), target: c.slice(3, 6), fov: c[6] ?? 50 } : null, v.tod ?? null, v.clay ?? 1);
  }, v);
  await page.waitForTimeout(2500); // exposure adaptation, resolution recovery, scroll
  const m = await page.evaluate((ms) => new Promise((res) => {
    const d = []; let last = performance.now(); const t0 = last;
    const f = (n) => { d.push(n - last); last = n; if (n - t0 < ms) requestAnimationFrame(f); else {
      d.shift(); const s = [...d].sort((a, b) => a - b);
      res({ fps: Math.round(1000 * d.length / d.reduce((a, b) => a + b, 0)), worst: Math.round(s[s.length - 1]), scale: +window.__r.scale.toFixed(2),
        calls: window.__r.stats.calls, tris: window.__r.stats.tris, exp: +window.__r.gl.toneMappingExposure.toFixed(2) });
    } };
    requestAnimationFrame(f);
  }), +MEASURE);
  if (SHOT !== '0') await page.screenshot({ path: `${out}/${v.name}.png` });
  if (LINEAR) writeFileSync(`${out}/${v.name}.f32`, Buffer.from(await page.evaluate(([w, h]) => window.__linear(w, h), [+LW, +LH]), 'base64'));
  rows.push({ name: v.name, ...m });
  console.log(v.name, JSON.stringify(m));
}
writeFileSync(`${out}/metrics.json`, JSON.stringify(rows, null, 1));
if (errs.length) console.log('ERRORS', [...new Set(errs)].slice(0, 5).join('\n'));
await b.close();
