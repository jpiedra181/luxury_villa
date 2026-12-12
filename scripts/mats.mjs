// Materials of the web GLBs: world-space area per material, base colour / normal / roughness pictures and factors, lightmap UV yes/no.
// Usage: node scripts/mats.mjs [glb ...] (default: exterior_geo + interior). Filter: MIN=<m²> (default 2). JSON=out.json to dump.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// pictures live in packs (tools/pack_textures.py), named by extras.img: id → size and bytes
const packs = new Map();
for (const f of ['tex_ext', 'tex_int', 'tex_ext_m', 'tex_int_m']) {
  const p = `public/models/${f}.pack`; if (!existsSync(p)) continue;
  const b = readFileSync(p), n = b.readUInt32LE(0);
  for (const e of JSON.parse(b.subarray(4, 4 + n).toString())) if (!packs.has(e.id)) packs.set(e.id, `${e.w}×${e.h} ${(e.n / 1024).toFixed(0)}k ${f}`);
}
// GLBs whose textures have no source (the packs supply them): give each a 1-px image so gltf-transform can read them
const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
function patch(f) {
  const b = readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
  if (!j.textures || j.images) return null;
  j.images = j.textures.map((t, i) => ({ uri: PX, name: t.extras?.img ?? `t${i}` }));
  j.textures.forEach((t, i) => (t.source = i));
  let js = Buffer.from(JSON.stringify(j)); const pad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const rest = b.subarray(20 + n), out = Buffer.alloc(12 + 8 + js.length + rest.length);
  b.copy(out, 0, 0, 12); out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16); js.copy(out, 20); rest.copy(out, 20 + js.length);
  out.writeUInt32LE(out.length, 8);
  return out;
}

const files = process.argv.slice(2);
if (!files.length) files.push('public/models/exterior_geo.glb', 'public/models/interior.glb');
const MIN = +(process.env.MIN ?? 2);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const tp = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const all = [];
for (const f of files) {
  const pb = patch(f); const doc = pb ? await io.readBinary(new Uint8Array(pb)) : await io.read(f);
  const stats = new Map();
  const texInfo = (t) => { if (!t) return ''; const id = t.getExtras()?.img ?? t.getName(); return `${t.getName() && t.getName() !== id ? t.getName() + ' ' : ''}${id}${packs.has(id) ? ' (' + packs.get(id) + ')' : ''}`; };
  const visit = (node, parent) => {
    const m = mul(parent, node.getMatrix());
    const mesh = node.getMesh();
    if (mesh) {
      const inst = node.getExtension('EXT_mesh_gpu_instancing');
      const mats = [];
      if (inst) {
        const T = inst.getAttribute('TRANSLATION'), R = inst.getAttribute('ROTATION'), S = inst.getAttribute('SCALE');
        const n = (T ?? R ?? S).getCount();
        for (let i = 0; i < n; i++) {
          const t = T ? T.getElement(i, []) : [0, 0, 0], q = R ? R.getElement(i, []) : [0, 0, 0, 1], s = S ? S.getElement(i, []) : [1, 1, 1];
          const [x, y, z, w] = q;
          const r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
          for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) r[k * 4 + j] *= s[k];
          r[12] = t[0]; r[13] = t[1]; r[14] = t[2];
          mats.push(mul(m, r));
        }
      } else mats.push(m);
      for (const prim of mesh.listPrimitives()) {
        const mat = prim.getMaterial();
        const key = mat ? mat.getName() : '(none)';
        const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
        const uv1 = !!prim.getAttribute('TEXCOORD_1');
        let area = 0;
        const n = idx ? idx.getCount() : pos.getCount();
        const a = [], b = [], c = [];
        for (const M of mats) for (let i = 0; i < n; i += 3) {
          const i0 = idx ? idx.getScalar(i) : i, i1 = idx ? idx.getScalar(i + 1) : i + 1, i2 = idx ? idx.getScalar(i + 2) : i + 2;
          const p0 = tp(M, ...pos.getElement(i0, a)), p1 = tp(M, ...pos.getElement(i1, b)), p2 = tp(M, ...pos.getElement(i2, c));
          const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
          area += 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
        }
        const s = stats.get(key) ?? { file: f.split('/').pop(), name: key, area: 0, prims: 0, lm: 0, nodes: new Set(), mat };
        s.area += area; s.prims++; if (uv1) s.lm++; s.nodes.add(node.getName());
        stats.set(key, s);
      }
    }
    for (const c of node.listChildren()) visit(c, m);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const sc of doc.getRoot().listScenes()) for (const n of sc.listChildren()) visit(n, I);
  for (const s of [...stats.values()].sort((x, y) => y.area - x.area)) {
    if (s.area < MIN) continue;
    const m = s.mat;
    const row = {
      file: s.file, name: s.name, area: +s.area.toFixed(1), prims: s.prims, lm: `${s.lm}/${s.prims}`,
      col: m ? m.getBaseColorFactor().slice(0, 3).map((x) => x.toFixed(2)).join(',') : '', base: m ? texInfo(m.getBaseColorTexture()) : '',
      nrm: m ? texInfo(m.getNormalTexture()) : '', rgh: m ? `${m.getRoughnessFactor().toFixed(2)}${m.getMetallicRoughnessTexture() ? ' +tex' : ''}` : '',
      ex: m ? JSON.stringify(m.getExtras() ?? {}).slice(0, 80) : '', nodes: [...s.nodes].slice(0, 4).join(' | '),
    };
    all.push(row);
    console.log(`${row.file.padEnd(16)} ${row.area.toString().padStart(7)} m²  lm ${row.lm.padEnd(6)} ${row.name.slice(0, 34).padEnd(34)} col ${row.col}  base ${row.base}  nrm ${row.nrm}  r ${row.rgh}  ${row.ex}  ⟵ ${row.nodes.slice(0, 90)}`);
  }
}
if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(all, null, 1));
