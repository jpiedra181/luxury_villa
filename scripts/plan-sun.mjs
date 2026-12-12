// Living plan, step 3: the sun. For every cell of the plan and every few minutes of the day, a ray towards the scene's own sun
// (the samples of src/scene/villa.ts, read from the source) against the scene's own shadow casters (plan-geo.mjs: what has
// castShadow in the page; glazing lets the sun through, tree leaves let half of it). Nothing is estimated by hand.
// Output: sun/<minute>.png (what the sun touches, seen from above under the cut) and sun.json (hours of sun per room).
// Usage: node scripts/plan-sun.mjs [dir=../blender/exports/plan]
//   env: STEP=10 (minutes) · PX=0.0625 (metres per cell) · FROM=06:40 · TO=19:48 (the site's own first light and sunset) · ONLY='13:00,17:45'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { loadGeo, grid, footprint, buildBVH } from './plan-lib.mjs';
import { ROOMS, inside, area } from './plan-rooms.mjs';

const [dir = '../blender/exports/plan'] = process.argv.slice(2);
const { STEP = '10', PX = '0.0625', FROM = '06:40', TO = '19:48', ONLY = '' } = process.env;
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

// ---------- the scene's sun, from the source (one truth: if the light samples change, run this again)
const villa = readFileSync('src/scene/villa.ts', 'utf8'), time = readFileSync('src/time.ts', 'utf8'), hero = readFileSync('src/content/heroView.ts', 'utf8');
const HERO = /elev: ([\d.-]+), azim: ([\d.-]+)/.exec(hero);
const samples = [...villa.matchAll(/^\s*S\(([-\d.]+), '#\w+', [\d.]+, [\d.]+, '#\w+', '#\w+', ([\w.-]+), ([\w.-]+),/gm)]
  .map((m) => ({ t: +m[1], elev: m[2] === 'HERO_SUN.elev' ? +HERO[1] : +m[2], azim: m[3] === 'HERO_SUN.azim' ? +HERO[2] : +m[3] }));
const light = [...(/const light: Pairs = \(\[(.+?)\] as const\)/s.exec(time)[1]).matchAll(/\['(\d\d:\d\d)', ([-\d.]+)\]/g)].map((m) => [toMin(m[1]), +m[2]]);
if (samples.length < 5 || light.length < 5) throw new Error('could not read the sun from the source');
const lerpKeys = (keys, x, a, b) => { let i = 0; while (i < keys.length - 2 && x > keys[i + 1][a]) i++; const p = keys[i], q = keys[i + 1], k = Math.min(1, Math.max(0, (x - p[a]) / (q[a] - p[a]))); return p[b] + (q[b] - p[b]) * k; };
export const sunAt = (min) => {
  const t = Math.min(1, Math.max(samples[0].t, lerpKeys(light, min, 0, 1)));
  let i = 0; while (i < samples.length - 2 && t > samples[i + 1].t) i++;
  const a = samples[i], b = samples[i + 1], k = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  const elev = a.elev + (b.elev - a.elev) * k, azim = a.azim + (b.azim - a.azim) * k, e = (elev * Math.PI) / 180, z = (azim * Math.PI) / 180;
  return { elev, azim, d: [Math.sin(z) * Math.cos(e), Math.sin(e), Math.cos(z) * Math.cos(e)] };
};

// ---------- casters and receivers
const geo = loadGeo(dir);
const plan = JSON.parse(readFileSync(`${dir}/plan.json`, 'utf8'));
const V = plan.view, G = grid(V.x0, V.z0, V.x1, V.z1, +PX);
const join = (ms) => { const n = ms.reduce((a, m) => a + m.tri.length, 0), out = new Float32Array(n); let o = 0; for (const m of ms) { out.set(m.tri, o); o += m.tri.length; } return out; };
const LEAF = /leaves|cypress/i;
const hard = geo.meshes.filter((m) => (m.cast || /Bark/.test(m.mat)) && !LEAF.test(m.mat) && m.mat !== 'shadow words');
const soft = geo.meshes.filter((m) => LEAF.test(m.mat));
console.log(`casters: ${hard.length} meshes (${hard.reduce((a, m) => a + m.tris, 0)} tris) + foliage ${soft.reduce((a, m) => a + m.tris, 0)} tris`);
let t0 = Date.now();
const solid = buildBVH(join(hard)), leaves = buildBVH(join(soft));
console.log(`bvh ${Date.now() - t0} ms`);
// what the plan sees from above under the cut: its height is where the sun is measured
const height = new Float32Array(G.w * G.h).fill(-1e9);
for (const m of geo.meshes) if (!LEAF.test(m.mat) && !/Bark|Glass|glass|Pool water|water-absorb|^$/.test(m.mat) && m.mat !== 'shadow words') footprint(m.tri, G, -3, plan.cut, undefined, height);
for (let i = 0; i < height.length; i++) if (height[i] < -1e8) height[i] = 0;
const LEAF_PASS = 0.5;

const cellsOf = (r) => { const c = []; for (let row = 0; row < G.h; row++) for (let col = 0; col < G.w; col++) { const x = G.x0 + (col + 0.5) * G.px, z = G.z0 + (row + 0.5) * G.px; if (inside(r.poly, x, z)) c.push(row * G.w + col); } return c; };
const rooms = ROOMS.map((r) => ({ ...r, cells: cellsOf(r), frac: [] }));

mkdirSync(`${dir}/sun`, { recursive: true });
const times = ONLY ? ONLY.split(',').map(toMin) : []; if (!ONLY) for (let m = toMin(FROM); m <= toMin(TO); m += +STEP) times.push(m);
const lit = new Uint8Array(G.w * G.h);
t0 = Date.now();
for (const min of times) {
  const s = sunAt(min), [dx, dy, dz] = s.d;
  const cast = (x, y, z) => (dy <= 0.01 || solid.blocked(x, y, z, dx, dy, dz) ? 0 : leaves.blocked(x, y, z, dx, dy, dz) ? LEAF_PASS : 1);
  for (let row = 0; row < G.h; row++) for (let col = 0; col < G.w; col++) {
    const i = row * G.w + col;
    lit[i] = cast(G.x0 + (col + 0.5) * G.px, height[i] + 0.04, G.z0 + (row + 0.5) * G.px) * 255;
  }
  // rooms measured at their own level (the balcony upstairs) get their own rays
  for (const r of rooms) {
    let sum = 0;
    if (r.y === undefined) for (const i of r.cells) sum += lit[i];
    else for (const i of r.cells) sum += cast(G.x0 + ((i % G.w) + 0.5) * G.px, r.y + 0.04, G.z0 + (Math.floor(i / G.w) + 0.5) * G.px) * 255;
    r.frac.push(+(sum / 255 / r.cells.length).toFixed(4));
  }
  await sharp(Buffer.from(lit), { raw: { width: G.w, height: G.h, channels: 1 } }).png({ compressionLevel: 9 }).toFile(`${dir}/sun/${String(min).padStart(4, '0')}.png`);
}
console.log(`${times.length} frames of ${G.w}×${G.h} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------- hours of sun: the minutes in which direct sun reaches at least MIN_M2 of the room
const MIN_M2 = 0.5;
const out = { from: FROM, to: TO, step: +STEP, px: +PX, view: V, size: [G.w, G.h], times, sun: times.map((m) => { const s = sunAt(m); return [+s.elev.toFixed(1), +s.azim.toFixed(1)]; }), rooms: {} };
for (const r of rooms) {
  const a = area(r.poly), need = MIN_M2 / a;
  const on = r.frac.map((f) => f >= need);
  const spans = []; let start = null;
  on.forEach((v, i) => { if (v && start === null) start = i; if ((!v || i === on.length - 1) && start !== null) { const end = v ? i : i - 1; spans.push([times[start], times[end]]); start = null; } });
  const minutes = on.filter(Boolean).length * +STEP;
  const peak = r.frac.reduce((b, f, i) => (f > b[0] ? [f, times[i]] : b), [0, 0]);
  out.rooms[r.id] = { stop: r.stop, kind: r.kind, poly: r.poly, area: +a.toFixed(1), minutes, spans, peak: [+peak[0].toFixed(3), peak[1]], frac: r.frac };
  console.log(r.id.padEnd(9), `${a.toFixed(0).padStart(4)} m²`, `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`.padStart(8), spans.map(([a2, b]) => `${hhmm(a2)}–${hhmm(b)}`).join(' · ').padEnd(40), `peak ${(peak[0] * 100).toFixed(0)} % at ${hhmm(peak[1])}`);
}
if (!ONLY) writeFileSync(`${dir}/sun.json`, JSON.stringify(out));
