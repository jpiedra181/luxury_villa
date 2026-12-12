// Motion profile of the film (camera/path.ts): per segment length, duration, peak speed (m/s), peak turning rate (°/s), peak accelerations, and
// the same over the page scroll (what the hand feels): peak metres / degrees per 100 vh, and stretches where nothing moves.
// Usage: node scripts/motion.mjs   env: PORT
import { chromium } from 'playwright-core';
const { PORT = '5179' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto(`http://localhost:${PORT}/?debug&nointerior`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
const r = await page.evaluate(async () => {
  const { film } = await import('/src/camera/path.ts'); const t = await import('/src/tour.ts'); const { Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const p = new Vector3(), d = new Vector3(), out = []; const H = 60;
  for (let i = 0; i <= film.total * H; i++) { const s = film.at(i / H, false, p, d); out.push([p.x, p.y, p.z, d.x, d.y, d.z, s.fov]); }
  return { out, stops: film.stops, total: film.total, vhs: t.VH_PER_SECOND, track: t.TRACK_VH };
});
console.log('film', r.total.toFixed(1), 's · track', r.track.toFixed(0), 'vh');
const H = 60, names = ['hero', 'arrival', 'living', 'kitchen', 'pool', 'terrace', 'golden', 'night', 'bedroom'];
for (let k = 0; k + 1 < r.stops.length; k++) {
  const a = Math.round(r.stops[k] * H), e = Math.round(r.stops[k + 1] * H); const v = [], w = []; let len = 0, turn = 0;
  for (let i = a + 1; i <= e; i++) { const A = r.out[i - 1], B = r.out[i]; if (!B) break; const ds = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); const da = Math.acos(Math.min(1, A[3] * B[3] + A[4] * B[4] + A[5] * B[5])) * 57.2958; v.push(ds * H); w.push(da * H); len += ds; turn += da; }
  const ac = (x) => { let m = 0; for (let i = 6; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 6]) * 10); return m; };
  const mx = (x) => Math.max(...x); const f = 100 / r.vhs;
  console.log(`${names[k]}→${names[k + 1]}`.padEnd(18), `${(r.stops[k + 1] - r.stops[k]).toFixed(1)} s (${((r.stops[k + 1] - r.stops[k]) * r.vhs).toFixed(0)} vh)  ${len.toFixed(0)} m  ${turn.toFixed(0)}°  peak ${mx(v).toFixed(1)} m/s  ${mx(w).toFixed(0)}°/s  accel ${ac(v).toFixed(1)} m/s² ${ac(w).toFixed(0)}°/s²  | per 100vh: ${(mx(v) * f).toFixed(0)} m ${(mx(w) * f).toFixed(0)}°  min speed ${Math.min(...v.slice(2, -2)).toFixed(2)} m/s`);
}
await b.close();
