// Fly the camera along a straight path (A → B → A) at constant speed and log the tone-mapping exposure per frame: is the
// indoor/outdoor adaptation smooth? Usage: node scripts/path.mjs <out dir> "<ax,ay,az>" "<bx,by,bz>" <seconds one way> <tod> [stills=8] ["query"]
// Writes path_<dir>_<i>.png stills (static positions after the run, same inside factor) and path.json (samples).
import { writeFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const [out, as, bs, secs = '3', tod = '0.1', n = '8', extra = ''] = process.argv.slice(2);
const A = as.split(',').map(Number), B = bs.split(',').map(Number);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 960, height: 540 } });
await page.goto(`http://localhost:5179/?debug&${extra}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.waitForTimeout(3500);
await page.addStyleTag({ content: '#overlay, .debug, .skip { display: none !important; }' });
const rows = {};
for (const [dir, P, Q] of [['in', A, B], ['out', B, A]]) {
  await page.evaluate(([P, Q, tod]) => { const d = Q.map((v, i) => P[i] + (v - P[i]) * 0.001); void d; window.__view({ pos: P, target: [P[0] + (Q[0] - P[0]) * 10, P[1], P[2] + (Q[2] - P[2]) * 10], fov: 60 }, tod, 1); }, [P, Q, +tod]);
  await page.waitForTimeout(2500);
  // real run: exposure per frame; the stills are grabbed from the canvas in flight (post-processed frame) at n fractions
  rows[dir] = await page.evaluate(([P, Q, T, tod, n]) => new Promise((res) => {
    const c = document.getElementById('gl'); const s = []; const pics = []; let t0 = 0; let k = 0;
    const f = (now) => {
      if (!t0) t0 = now;
      const u = Math.min(1, (now - t0) / 1000 / T);
      const pos = P.map((v, i) => v + (Q[i] - v) * u);
      const tgt = [pos[0] + (Q[0] - P[0]) * 2, pos[1] - 0.15, pos[2] + (Q[2] - P[2]) * 2];
      window.__view({ pos, target: tgt, fov: 60 }, tod, 1);
      s.push([+(now - t0).toFixed(0), +pos[0].toFixed(2), +pos[2].toFixed(2), +window.__r.gl.toneMappingExposure.toFixed(3)]);
      if (k < n && u >= k / (n - 1)) { const o = document.createElement('canvas'); o.width = 480; o.height = 270; window.__shot = window.__shot || []; pics.push([u, pos[2]]); k++; }
      if (now - t0 < T * 1000 + 1500) requestAnimationFrame(f); else res({ s, pics });
    };
    requestAnimationFrame(f);
  }), [P, Q, +secs, +tod, +n]);
  // stills: same positions, replayed at the same speed up to each fraction then captured (exposure still adapting as in flight)
  for (let i = 0; i < +n; i++) {
    const frac = i / (n - 1);
    await page.evaluate(([P, Q, T, tod, frac]) => new Promise((res) => {
      let t0 = 0;
      window.__view({ pos: P, target: [P[0] + (Q[0] - P[0]) * 2, P[1] - 0.15, P[2] + (Q[2] - P[2]) * 2], fov: 60 }, tod, 1);
      setTimeout(() => { const f = (now) => {
        if (!t0) t0 = now;
        const u = Math.min(frac, (now - t0) / 1000 / T);
        const pos = P.map((v, i) => v + (Q[i] - v) * u);
        window.__view({ pos, target: [pos[0] + (Q[0] - P[0]) * 2, pos[1] - 0.15, pos[2] + (Q[2] - P[2]) * 2], fov: 60 }, tod, 1);
        if (u < frac) requestAnimationFrame(f); else res(0);
      }; requestAnimationFrame(f); }, 1200);
    }), [P, Q, +secs, +tod, frac]);
    await page.screenshot({ path: `${out}/path_${dir}_${i}.png` });
  }
  const s = rows[dir].s; let max = 0;
  for (let i = 1; i < s.length; i++) max = Math.max(max, Math.abs(Math.log2(s[i][3] / s[i - 1][3])) / Math.max((s[i][0] - s[i - 1][0]) / 1000, 1e-3));
  // 10–90 % rise time and turning points (monotonic = 0)
  const e = s.map((r) => r[3]); const lo = e[0], hi = e[e.length - 1]; let turns = 0, back = 0;
  for (let i = 1; i < e.length; i++) if ((e[i] - e[i - 1]) * (hi - lo) < -1e-4) { turns++; back = Math.max(back, Math.abs(e[i] - e[i - 1])); }
  const at = (f) => s.find((r) => (r[3] - lo) * Math.sign(hi - lo) >= f * Math.abs(hi - lo));
  console.log(dir, 'tod', tod, 'exp', lo, '->', hi, 'frames', s.length, 'max', max.toFixed(2), 'EV/s', 'non-monotonic frames', turns, '| 10% at z', at(0.1)?.[2], '90% at z', at(0.9)?.[2], 't', at(0.1)?.[0], '-', at(0.9)?.[0], 'ms');
}
writeFileSync(`${out}/path.json`, JSON.stringify(rows));
await b.close();
