import {
  BufferAttribute, BufferGeometry, DataTexture, Euler, type InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, Mesh, Quaternion, RGBAFormat,
  SRGBColorSpace, UnsignedByteType, Vector3, type Material, type MeshStandardMaterial, type Object3D,
} from 'three';
import { cameraKeys } from '../content/camera';
import { isMinimal } from '../core/device';

/**
 * New crowns on the old trunks. The model's trees carry a few thousand large loose leaf cards and bare, short boughs; here they grow
 * as olives: branches that fork from the modelled wood out to where the old leaves were (a small space colonisation: every clump of
 * leaves is joined to the nearest wood), and sprigs of fine leaves (drawn in code, no download) that ALL start on a branch: nothing
 * floats. The canopy is lifted off the ground so that every trunk shows. Bushes get the same, with stems from their foot.
 * Each sprig carries the point it grows from (`aBase`): clay.ts opens it and folds it from there.
 */
const CELL = 256;

function mulberry(seed: number): () => number {
  let a = seed;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 2 × 2 atlas of sprigs, straight alpha, with a mip chain that keeps the coverage (distant crowns do not thin out) */
function sprigAtlas(): DataTexture {
  const S = CELL * 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const rnd = mulberry(5);
  const leaf = (x: number, y: number, a: number, len: number, w: number, tone: number): void => {
    c.save();
    c.translate(x, y); c.rotate(a);
    const g = c.createLinearGradient(0, -w, 0, w);
    const base = [84 + tone * 40, 112 + tone * 34, 46 + tone * 30];
    g.addColorStop(0, `rgb(${base.map((v) => Math.round(v * 1.12)).join(' ')})`);
    g.addColorStop(0.49, `rgb(${base.map((v) => Math.round(v * 1.02)).join(' ')})`);
    g.addColorStop(0.51, `rgb(${base.map((v) => Math.round(v * 0.72)).join(' ')})`);
    g.addColorStop(1, `rgb(${base.map((v) => Math.round(v * 0.82)).join(' ')})`);
    c.fillStyle = g;
    c.beginPath(); c.moveTo(0, 0);
    c.quadraticCurveTo(len * 0.42, -w, len, 0);
    c.quadraticCurveTo(len * 0.42, w, 0, 0);
    c.fill();
    c.restore();
  };
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * CELL, oy = Math.floor(k / 2) * CELL;
    c.save();
    c.beginPath(); c.rect(ox + 2, oy + 2, CELL - 4, CELL - 4); c.clip();
    // three to four curved twigs fanning out of the bottom centre
    const twigs = 4 + (k % 2);
    for (let t = 0; t < twigs; t++) {
      let x = ox + CELL * (0.5 + (rnd() - 0.5) * 0.12), y = oy + CELL * 0.97, a = -Math.PI / 2 + ((t + 0.5) / twigs - 0.5) * 1.75 + (rnd() - 0.5) * 0.2;
      const bend = (rnd() - 0.5) * 0.09 + ((t + 0.5) / twigs - 0.5) * 0.05, steps = 12 + Math.floor(rnd() * 4), step = CELL * 0.062;
      for (let i = 0; i < steps; i++) {
        c.strokeStyle = '#6a5f48'; c.lineWidth = 3.2 * (1 - i / steps) + 0.8;
        const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
        c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
        x = nx; y = ny; a += bend;
        if (i > 1) for (const sd of [-1, 1]) if (rnd() < 0.94) leaf(x, y, a + sd * (0.62 + rnd() * 0.5), CELL * (0.115 + rnd() * 0.06), CELL * (0.02 + rnd() * 0.008), rnd());
      }
      leaf(x, y, a, CELL * 0.14, CELL * 0.022, 0.8);
    }
    c.restore();
  }
  const img = c.getImageData(0, 0, S, S);
  let lv = new Uint8Array(img.data);
  // colour under the transparent texels (no dark fringes)
  for (let i = 0; i < lv.length; i += 4) if (lv[i + 3] < 8) { lv[i] = 98; lv[i + 1] = 122; lv[i + 2] = 58; }
  const REF = 0.42 * 255;
  // alpha histogram: coverage at any gain without reading the texels again
  const hist = (d: Uint8Array): Uint32Array => { const h = new Uint32Array(256); for (let i = 3; i < d.length; i += 4) h[d[i]]++; return h; };
  const cover = (h: Uint32Array, k: number): number => { let n = 0, all = 0; for (let a = 0; a < 256; a++) { all += h[a]; if (a * k >= REF) n += h[a]; } return n / all; };
  const target = cover(hist(lv), 1);
  const mips: { data: Uint8Array; width: number; height: number }[] = [{ data: lv, width: S, height: S }];
  let w = S;
  while (w > 1) {
    const h = w >> 1, out = new Uint8Array(h * h * 4), row = w * 4;
    for (let y = 0, o = 0; y < h; y++) {
      for (let x = 0, a = y * 2 * row; x < h; x++, a += 8) {
        for (let ch = 0; ch < 4; ch++, o++) out[o] = (lv[a + ch] + lv[a + 4 + ch] + lv[a + row + ch] + lv[a + row + 4 + ch]) >> 2;
      }
    }
    const hs = hist(out);
    let lo = 0.5, hi = 4;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (cover(hs, m) < target) lo = m; else hi = m; }
    const scaled = new Uint8Array(out);
    for (let i = 3; i < scaled.length; i += 4) scaled[i] = Math.min(255, scaled[i] * hi);
    mips.push({ data: scaled, width: h, height: h });
    lv = out; w = h;
  }
  const t = new DataTexture(mips[0].data, S, S, RGBAFormat, UnsignedByteType);
  t.mipmaps = mips as never;
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** metres, foot of the plant at the origin, y up */
interface Plant {
  /** centroids of the old leaves */
  leaves: Vector3[];
  /** points of the modelled wood (empty: the foot) */
  wood: Vector3[];
}
interface Spec {
  /** clumps of leaves = ends of branches */
  clumps: number;
  sprigs: number;
  /** length of a sprig (m) */
  size: number;
  /** height free of leaves (m) */
  clear: number;
  /** sides of a branch, its radius at the thick end per metre, and the most it gets (m) */
  sides: number; taper: number; thick: number;
}
interface Wood { P: number[]; N: number[]; U: number[]; I: number[] }
interface Leafage { sprigs: number; P: number[]; N: number[]; U: number[]; C: number[]; B: number[]; I: number[] }
interface Branch { a: Vector3; c: Vector3; b: Vector3 }
interface Node { p: Vector3; r: number; dir: Vector3 | null }

/** spread points: each next one is the farthest from those already chosen */
function spread(pts: Vector3[], n: number, first: number): Vector3[] {
  const d = new Float32Array(pts.length).fill(Infinity), out: Vector3[] = [];
  let k = first;
  for (let c = 0; c < Math.min(n, pts.length); c++) {
    const p = pts[k];
    out.push(p);
    let far = -1;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i].distanceToSquared(p);
      if (q < d[i]) d[i] = q;
      if (d[i] > far) { far = d[i]; k = i; }
    }
  }
  return out;
}

const at = (br: Branch, t: number, out: Vector3): Vector3 => out.copy(br.a).multiplyScalar((1 - t) * (1 - t)).addScaledVector(br.c, 2 * t * (1 - t)).addScaledVector(br.b, t * t);
const tan = (br: Branch, t: number, out: Vector3): Vector3 => out.set(0, 0, 0).addScaledVector(br.a, t - 1).addScaledVector(br.c, 1 - 2 * t).addScaledVector(br.b, t).normalize();

function grow(pl: Plant, sp: Spec, seed: number): { wood: Wood; leaf: Leafage } {
  const rnd = mulberry(seed);
  const wood: Wood = { P: [], N: [], U: [], I: [] }, leaf: Leafage = { sprigs: sp.sprigs, P: [], N: [], U: [], C: [], B: [], I: [] };
  const Y = new Vector3(0, 1, 0);
  const pts = pl.leaves.filter((p) => p.y > sp.clear);
  if (!pts.length) return { wood, leaf };
  const mid = pts.reduce((a, p) => a.add(p), new Vector3()).multiplyScalar(1 / pts.length);
  const reach = pts.reduce((m, p) => Math.max(m, p.distanceTo(mid)), 0);
  const ends = spread(pts, sp.clumps, Math.floor(rnd() * pts.length));
  // ---- branches: the clump nearest to some wood is joined first; its branch is wood for the next ones
  const nodes: Node[] = (pl.wood.length ? pl.wood : [new Vector3()]).map((p) => ({ p, r: sp.thick, dir: null }));
  const best = ends.map(() => ({ d: Infinity, n: nodes[0] }));
  const offer = (n: Node): void => {
    ends.forEach((e, i) => {
      let d = e.distanceTo(n.p);
      // a fork leaves forwards: going back along the branch costs more
      if (n.dir && d > 1e-3) d *= 1.25 - (0.35 * ((e.x - n.p.x) * n.dir.x + (e.y - n.p.y) * n.dir.y + (e.z - n.p.z) * n.dir.z)) / d;
      if (d < best[i].d) best[i] = { d, n };
    });
  };
  nodes.forEach(offer);
  const todo = new Set(ends.map((_, i) => i));
  const branches: Branch[] = [];
  const x = new Vector3(), z = new Vector3(), dir = new Vector3(), v = new Vector3(), nor = new Vector3();
  const SEG = sp.sides > 3 ? 4 : 3;
  while (todo.size) {
    let pick = -1;
    for (const i of todo) if (pick < 0 || best[i].d < best[pick].d) pick = i;
    todo.delete(pick);
    const n = best[pick].n, a = n.p.clone(), b = ends[pick].clone(), L = a.distanceTo(b);
    // leaves along the parent, then rises to its place
    const c = a.clone().lerp(b, 0.5);
    if (n.dir) c.lerp(v.copy(a).addScaledVector(n.dir, L * 0.5), 0.45);
    c.addScaledVector(Y, (rnd() * 0.22 - 0.04) * L).add(v.set(rnd() - 0.5, 0, rnd() - 0.5).multiplyScalar(0.22 * L));
    const br = { a, c, b };
    branches.push(br);
    const r0 = Math.min(n.r * 0.8, sp.thick, sp.taper * (0.35 + L)), r1 = r0 * 0.38;
    const first = wood.P.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, r = r0 + (r1 - r0) * t;
      at(br, t, v);
      tan(br, t, dir);
      x.set(0.31, 0.2, 0.93).cross(dir).normalize();
      z.crossVectors(dir, x);
      for (let k = 0; k <= sp.sides; k++) {
        const w = (k / sp.sides) * Math.PI * 2;
        nor.set(0, 0, 0).addScaledVector(x, Math.cos(w)).addScaledVector(z, Math.sin(w));
        wood.P.push(v.x + nor.x * r, v.y + nor.y * r, v.z + nor.z * r);
        wood.N.push(nor.x, nor.y, nor.z);
        wood.U.push((k / sp.sides) * 0.35, t * L * 0.4);
        if (s && k) {
          const q = sp.sides + 1, o = first + s * q + k;
          wood.I.push(o - q - 1, o - q, o, o - q - 1, o, o - 1);
        }
      }
    }
    for (const t of [0.4, 0.7, 1]) {
      const nd = { p: at(br, t, new Vector3()), r: r0 + (r1 - r0) * t * 0.7, dir: tan(br, t, new Vector3()) };
      nodes.push(nd);
      offer(nd);
    }
  }
  // ---- sprigs: along the outer part of the branches, pointing on and outwards. In random order: any first part of them is a thinner crown
  const q = new Quaternion(), e = new Euler(), off = new Vector3(), out = new Vector3(), base = new Vector3();
  for (let s = 0; s < sp.sprigs; s++) {
    const tip = s < branches.length;
    const br = branches[tip ? s : Math.floor(rnd() * branches.length)];
    const t = tip ? 0.96 : 1 - Math.pow(rnd(), 1.3) * 0.72;
    at(br, t, base);
    tan(br, t, dir);
    out.subVectors(base, mid);
    const r = out.length() / reach;
    out.normalize();
    nor.copy(dir).multiplyScalar(0.55 + 0.35 * t).addScaledVector(out, 0.5).addScaledVector(Y, 0.18).addScaledVector(off.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), 1.7).normalize();
    q.setFromUnitVectors(Y, nor).multiply(new Quaternion().setFromEuler(e.set(0, rnd() * Math.PI * 2, 0)));
    const len = sp.size * (0.7 + rnd() * 0.6);
    const cell = Math.floor(rnd() * 4), u0 = (cell % 2) * 0.5, v0 = Math.floor(cell / 2) * 0.5;
    const shade = 0.4 + 0.6 * Math.min(1, Math.pow(r / 0.85, 1.4)), hue = rnd();
    for (let k = 0; k < 2; k++) {
      const b0 = leaf.P.length / 3, w = (k * Math.PI) / 2;
      for (const [cx, y, uu, vv] of [[-0.5, -0.03, 0, 1], [0.5, -0.03, 1, 1], [0.5, 0.97, 1, 0], [-0.5, 0.97, 0, 0]] as const) {
        v.set(Math.cos(w) * cx * len, y * len, Math.sin(w) * cx * len + 0.08 * len * (y > 0.5 ? 1 : 0)).applyQuaternion(q).add(base);
        leaf.P.push(v.x, v.y, v.z);
        leaf.B.push(base.x, base.y, base.z);
        nor.copy(v).sub(mid).normalize().addScaledVector(Y, 0.5).normalize();
        leaf.N.push(nor.x, nor.y, nor.z);
        leaf.U.push(u0 + uu * 0.5, v0 + vv * 0.5);
        const l = shade * (vv ? 0.8 : 1.06);
        leaf.C.push(l * (0.94 + hue * 0.16), l, l * (0.86 + hue * 0.2), 1);
      }
      leaf.I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    }
  }
  return { wood, leaf };
}

const floats = (a: number[], n: number): BufferAttribute => new BufferAttribute(new Float32Array(a), n);
function geometry(l: Leafage, toLocal: Matrix4): BufferGeometry {
  const g = new BufferGeometry();
  const b = floats(l.B, 3);
  b.applyMatrix4(toLocal);
  g.setAttribute('position', floats(l.P, 3));
  g.setAttribute('normal', floats(l.N, 3));
  g.setAttribute('uv', floats(l.U, 2));
  g.setAttribute('color', floats(l.C, 4));
  g.setIndex(l.I);
  g.applyMatrix4(toLocal);
  g.setAttribute('aBase', b);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** the modelled wood + the new branches, in the trunk's own space */
function graft(old: BufferGeometry, w: Wood, toLocal: Matrix4): BufferGeometry {
  const n0 = old.attributes.position.count, n1 = w.P.length / 3;
  const nm = new Matrix3().getNormalMatrix(toLocal), v = new Vector3();
  const g = new BufferGeometry();
  for (const [name, src] of Object.entries(old.attributes)) {
    const k = src.itemSize, out = new Float32Array((n0 + n1) * k);
    for (let i = 0; i < n0; i++) for (let c = 0; c < k; c++) out[i * k + c] = src.getComponent(i, c);
    for (let i = 0; i < n1; i++) {
      if (name === 'position') v.fromArray(w.P, i * 3).applyMatrix4(toLocal).toArray(out, (n0 + i) * 3);
      else if (name === 'normal') v.fromArray(w.N, i * 3).applyMatrix3(nm).normalize().toArray(out, (n0 + i) * 3);
      else if (name.startsWith('uv')) { out[(n0 + i) * k] = w.U[i * 2]; out[(n0 + i) * k + 1] = w.U[i * 2 + 1]; }
    }
    g.setAttribute(name, new BufferAttribute(out, k));
  }
  const ix: number[] = [];
  for (let i = 0; i < (old.index?.count ?? n0); i++) ix.push(old.index ? old.index.getX(i) : i);
  for (const i of w.I) ix.push(n0 + i);
  g.setIndex(ix);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** same vertices, only the first part of the triangles (trees in the fields) */
function thinner(g: BufferGeometry, k: number): BufferGeometry {
  const f = new BufferGeometry();
  for (const [n, a] of Object.entries(g.attributes)) f.setAttribute(n, a);
  f.setIndex(g.index);
  f.setDrawRange(0, Math.floor(((g.index?.count ?? 0) * k) / 12) * 12);
  f.boundingBox = g.boundingBox;
  f.boundingSphere = g.boundingSphere;
  return f;
}

// measured on the first tree, the largest: the others are 0.6–0.8 of it
const TREE: Spec = { clumps: 210, sprigs: 2100, size: 1.0, clear: 4.9, sides: 4, taper: 0.026, thick: 0.1 };
const BUSH: Spec = { clumps: 15, sprigs: 108, size: 0.46, clear: 0, sides: 3, taper: 0.012, thick: 0.016 };

/** local space of the mesh's first instance → world */
const world0 = (o: Object3D): Matrix4 => {
  const m = new Matrix4();
  if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).getMatrixAt(0, m);
  return m.premultiply(o.matrixWorld);
};

/** distance from a point to the walk of the camera near the ground (plan view) */
const WALK = cameraKeys.filter((k) => k.pos[1] < 4.2);
function toWalk(x: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i + 1 < cameraKeys.length; i++) {
    const a = cameraKeys[i], b = cameraKeys[i + 1];
    if (!WALK.includes(a) || !WALK.includes(b)) continue;
    const dx = b.pos[0] - a.pos[0], dz = b.pos[2] - a.pos[2], l = dx * dx + dz * dz;
    const t = l ? Math.max(0, Math.min(1, ((x - a.pos[0]) * dx + (z - a.pos[2]) * dz) / l)) : 0;
    d = Math.min(d, Math.hypot(x - a.pos[0] - t * dx, z - a.pos[2] - t * dz));
  }
  return d;
}

/** The gardener: bushes the camera would walk through go, those beside its way are kept low (they also hid the front of the house). */
function prune(im: InstancedMesh, foot: Vector3): void {
  const m = new Matrix4(), w = new Matrix4(), f = new Vector3(), inv = im.matrixWorld.clone().invert();
  const local = foot.clone().applyMatrix4(world0(im).invert());
  let n = 0;
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m);
    w.multiplyMatrices(im.matrixWorld, m);
    f.copy(local).applyMatrix4(w);
    const d = toWalk(f.x, f.z);
    if (d < 1.1) continue;
    const front = f.x > -3 && f.x < 11.5 && f.z > 7 && f.z < 16;
    const k = front ? 0.55 : d < 2.6 ? 0.6 : 1;
    if (k < 1) m.premultiply(im.matrixWorld).premultiply(new Matrix4().makeTranslation(f.x, f.y, f.z).scale(new Vector3(k, k, k)).multiply(new Matrix4().makeTranslation(-f.x, -f.y, -f.z))).premultiply(inv);
    im.setMatrixAt(n++, m);
  }
  im.count = n;
  im.instanceMatrix.needsUpdate = true;
}

/** Replants every instanced leaf mesh under `root` (before lighting patches, landscape and clay see it). */
export function replant(root: Object3D, weak: boolean): void {
  root.updateMatrixWorld(true);
  const atlas = sprigAtlas();
  const mats = new Set<MeshStandardMaterial>();
  const leafy: Mesh[] = [], barks: InstancedMesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const name = (o.material as Material).name;
    if (/leaves/i.test(name)) leafy.push(o);
    else if (/bark/i.test(name) && (o as unknown as InstancedMesh).isInstancedMesh) barks.push(o as unknown as InstancedMesh);
  });
  const origin = (m: Matrix4): Vector3 => new Vector3().setFromMatrixPosition(m);
  const points = (g: BufferGeometry, m: Matrix4): Vector3[] => {
    const pos = g.attributes.position, out: Vector3[] = [];
    for (let i = 0; i < pos.count; i += 2) out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    return out;
  };
  const centroids = (g: BufferGeometry, m: Matrix4): Vector3[] => {
    const pos = g.attributes.position, ix = g.index, out: Vector3[] = [], v = new Vector3(), n = ix ? ix.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const c = new Vector3();
      for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, ix ? ix.getX(i + k) : i + k));
      out.push(c.multiplyScalar(1 / 3).applyMatrix4(m));
    }
    return out;
  };
  let seed = 21;
  const k = isMinimal() ? 0.22 : weak ? 0.38 : 1; // alpha-tested cards are what a phone GPU likes least
  for (const o of leafy) {
    const inst = !!(o as unknown as InstancedMesh).isInstancedMesh;
    const w = world0(o);
    const bark = inst ? barks.find((b) => b.count === (o as unknown as InstancedMesh).count && origin(world0(b)).distanceTo(origin(w)) < 3) : undefined;
    const leaves = centroids(o.geometry, w);
    const wood = bark ? points(bark.geometry, world0(bark)) : [];
    const foot = (wood.length ? wood : leaves).reduce((a, p) => (p.y < a.y ? p : a)).clone();
    if (!wood.length) { foot.x = 0; foot.z = 0; for (const p of leaves) { foot.x += p.x / leaves.length; foot.z += p.z / leaves.length; } }
    for (const p of leaves) p.sub(foot);
    for (const p of wood) p.sub(foot);
    const fromPlant = new Matrix4().makeTranslation(foot.x, foot.y, foot.z);
    const sp = bark ? TREE : BUSH;
    const many = !bark && !inst ? 4 : 1; // one mesh with several bushes in it
    const r = grow({ leaves, wood }, { ...sp, taper: sp.taper * (weak ? 1.4 : 1.1), clumps: Math.round(sp.clumps * (weak && bark ? 0.55 : 1) * many), sprigs: Math.round(sp.sprigs * k * many) }, seed++);
    if (bark) {
      const bare = bark.geometry;
      bark.geometry = graft(bare, r.wood, world0(bark).invert().multiply(fromPlant));
      bark.userData.far = bare;
      bark.computeBoundingSphere();
    } else {
      // stems: in the same mesh, on a texel of twig, forced opaque through the vertex alpha
      const b0 = r.leaf.P.length / 3, n = r.wood.P.length / 3;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        r.leaf.P.push(r.wood.P[j], r.wood.P[j + 1], r.wood.P[j + 2]);
        r.leaf.B.push(0, r.wood.P[j + 1], 0);
        r.leaf.N.push(r.wood.N[j], r.wood.N[j + 1], r.wood.N[j + 2]);
        r.leaf.U.push(0.25, 0.4825);
        r.leaf.C.push(0.62, 0.42, 0.5, 30);
      }
      for (const i of r.wood.I) r.leaf.I.push(b0 + i);
    }
    o.geometry = geometry(r.leaf, w.clone().invert().multiply(fromPlant));
    if (bark) o.userData.far = thinner(o.geometry, 0.45);
    // the sun's pass draws part of the sprigs (they are in random order): half the triangles, the same dapple
    const g = o.geometry, cast = Math.floor((r.leaf.sprigs * (bark ? 0.6 : 0.4))) * 12;
    o.onBeforeShadow = () => { g.setDrawRange(0, cast); };
    o.onAfterShadow = () => { g.setDrawRange(0, Infinity); };
    if (inst) {
      const im = o as unknown as InstancedMesh;
      if (!bark) prune(im, foot);
      im.computeBoundingSphere();
    }
    mats.add(o.material as MeshStandardMaterial);
  }
  for (const mt of mats) {
    mt.map = atlas;
    mt.alphaTest = 0.42;
    mt.vertexColors = true;
    mt.roughness = 0.62;
    mt.needsUpdate = true;
  }
}
