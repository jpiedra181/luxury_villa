// Living plan, step 1: the scene's own triangles, in world space, out of the running page (what the visitor sees is what gets
// drawn and what casts the shadows: no second source of truth). One record per mesh: name, material, whether it casts a shadow
// in the scene, whether it is glazing. Everything else (plan-draw.mjs, plan-sun.mjs) works offline from this dump.
// Usage: node scripts/plan-geo.mjs [outDir=../blender/exports/plan]
//   env: PORT=5179 · BOX='-24,-24,28,26' (x0,z0,x1,z1 of the plot kept)
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs';

const [out = '../blender/exports/plan'] = process.argv.slice(2);
const { PORT = '5179', BOX = '-24,-24,28,26' } = process.env;
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto(`http://localhost:${PORT}/?debug&nopost&tod=0.4`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
// late pieces (furniture, garden) arrive after the visit opens
await page.waitForTimeout(12000);

const fd = openSync(`${out}/geo.bin`, 'w');
const meshes = [];
let offset = 0;
await page.exposeFunction('__dump', (meta, b64) => {
  const buf = Buffer.from(b64, 'base64');
  writeSync(fd, buf);
  meshes.push({ ...meta, offset, tris: buf.length / 36 });
  offset += buf.length;
});
const info = await page.evaluate(async (box) => {
  const [x0, z0, x1, z1] = box;
  let top = window.__scene;
  while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
  let skipped = 0;
  const jobs = [];
  top.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) jobs.push(o); });
  for (const o of jobs) {
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const n = idx ? idx.count : pos.count;
    const inst = o.isInstancedMesh ? o.count : 1;
    if (o.isInstancedMesh && inst > 400) { skipped++; continue; } // grass, far trees
    const V = pos.array.constructor === Float32Array && !pos.isInterleavedBufferAttribute ? null : 1;
    const e = o.matrixWorld.elements;
    const local = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { local[i * 3] = pos.getX(i); local[i * 3 + 1] = pos.getY(i); local[i * 3 + 2] = pos.getZ(i); }
    void V;
    const mats = [];
    if (o.isInstancedMesh) { const im = o.instanceMatrix.array; for (let k = 0; k < inst; k++) { const m = new Float32Array(16); const a = im.subarray(k * 16, k * 16 + 16); // world = matrixWorld * instance
        for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = e[r] * a[c * 4] + e[4 + r] * a[c * 4 + 1] + e[8 + r] * a[c * 4 + 2] + e[12 + r] * a[c * 4 + 3];
        mats.push(m); } } else mats.push(e);
    const outA = new Float32Array(n * 3 * mats.length);
    let w = 0, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, miny = 1e9, maxy = -1e9;
    for (const m of mats) for (let i = 0; i < n; i++) {
      const j = (idx ? idx.getX(i) : i) * 3, x = local[j], y = local[j + 1], z = local[j + 2];
      const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      outA[w++] = X; outA[w++] = Y; outA[w++] = Z;
      if (X < minx) minx = X; if (X > maxx) maxx = X; if (Z < minz) minz = Z; if (Z > maxz) maxz = Z; if (Y < miny) miny = Y; if (Y > maxy) maxy = Y;
    }
    if (maxx < x0 || minx > x1 || maxz < z0 || minz > z1) { skipped++; continue; }
    let shown = true, path = '';
    for (let q = o; q; q = q.parent) { if (!q.visible) shown = false; if (q !== o && q.name) path = q.name + '/' + path; }
    await window.__dump({
      name: o.name, path: path.slice(0, 120), mat: mat?.name ?? '', cast: !!(o.castShadow || o.userData.caster), shown, own: o.visible,
      transparent: !!mat?.transparent, opacity: mat?.opacity ?? 1, inst,
      box: [minx, miny, minz, maxx, maxy, maxz].map((v) => Math.round(v * 1000) / 1000),
    }, b64(new Uint8Array(outA.buffer)));
  }
  // where the film stands at each stop (labels, "you are here")
  const stops = [];
  for (let s = -1; s < 8; s++) { const r = window.__rail?.(s); if (r) stops.push({ s, pos: r[0], target: r[1] }); }
  return { skipped, stops };
}, BOX.split(',').map(Number));
closeSync(fd);
writeFileSync(`${out}/geo.json`, JSON.stringify({ box: BOX, stops: info.stops, meshes }));
const tris = meshes.reduce((a, m) => a + m.tris, 0);
console.log(`${meshes.length} meshes, ${tris} triangles, ${(offset / 1e6).toFixed(1)} MB, skipped ${info.skipped}`);
console.log('stops', JSON.stringify(info.stops.map((s) => [s.s, ...s.pos.map((v) => +v.toFixed(1))])));
await b.close();
