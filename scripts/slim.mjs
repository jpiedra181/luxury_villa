// Geometry of the web models, without what nothing reads: UVs of materials with no texture go, tiled (float) UVs become int16 with a
// per-primitive scale (extras.uv, undone at load: core/packs.ts). Vertices are welded and reordered for size. The interior gets its textures by
// reference (tools/pack_textures.py).   Usage: node scripts/slim.mjs   (sources: blender/exports/exterior_geo_src.glb, interior_proto.glb)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const E = '../blender/exports', M = 'public/models';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const glb = (b) => { const n = b.readUInt32LE(12); return { j: JSON.parse(b.subarray(20, 20 + n)), bin: b.subarray(20 + n) }; };
const save = (p, { j, bin }) => {
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + s.length + bin.length, 8); h.writeUInt32LE(s.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([h, s, bin]);
  writeFileSync(p, out);
  return out;
};

async function slim(src, out, { refs = null }) {
  const raw = glb(readFileSync(src)).j;
  const doc = await io.read(src);
  const root = doc.getRoot();
  let dropped = 0, packed = 0, t0 = 0, t1 = 0;
  // image index -> id of the pack
  if (refs) {
    const of = {};
    raw.textures.forEach((t, i) => { of[t.extensions?.KHR_texture_basisu?.source ?? t.source] = refs[i].extras.img; });
    root.listTextures().forEach((t, i) => { t.setName(of[i]).setMimeType('image/png').setImage(new Uint8Array(4)); });
    root.listExtensionsUsed().filter((x) => x.extensionName === 'KHR_texture_basisu').forEach((x) => x.dispose());
  }
  const textured = new Map(root.listMaterials().map((m) => [m, root.listTextures().some((t) => t.listParents().some((p) => p === m || m.listExtensions().includes(p)))]));
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    t0 += p.getIndices().getCount() / 3;
    if (!textured.get(p.getMaterial()) && p.getAttribute('TEXCOORD_0')) { p.setAttribute('TEXCOORD_0', null); dropped++; }
  }
  await doc.transform(weld());
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    t1 += p.getIndices().getCount() / 3;
    const uv = p.getAttribute('TEXCOORD_0');
    const a = uv?.getArray();
    if (!(a instanceof Float32Array)) continue;
    let m = 0;
    for (const v of a) m = Math.max(m, Math.abs(v));
    // 1/4096 of a repeat at least (a quarter of a texel at 1K) while it fits
    const k = Math.max(m / 32767, 1 / 4096);
    uv.setArray(Int16Array.from(a, (v) => Math.round(v / k))).setNormalized(false);
    p.setExtras({ ...p.getExtras(), uv: k });
    packed++;
  }
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true, propertyTypes: ['Accessor', 'Buffer'] }));
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const g = glb(Buffer.from(await io.writeBinary(doc)));
  if (refs) {
    for (const t of g.j.textures) { t.extras = { img: g.j.images[t.source].name }; delete t.source; }
    delete g.j.images;
  }
  const b = save(out, g);
  console.log(out, `${Math.round(t0)} → ${Math.round(t1)} tris, uv dropped ${dropped}, packed ${packed}, ${(b.length / 1e6).toFixed(2)} MB, gz ${(gzipSync(b, { level: 9 }).length / 1e6).toFixed(2)} MB`);
}
const refs = JSON.parse(readFileSync(`${E}/interior_textures.json`));
await slim(`${E}/exterior_geo_src.glb`, `${M}/exterior_geo.glb`, {});
await slim(`${E}/interior_proto.glb`, `${M}/interior.glb`, { refs });
