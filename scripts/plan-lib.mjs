// Shared by the living-plan tools: the dump of plan-geo.mjs, sections, a top-down rasteriser, contour tracing and a BVH for sun rays.
import { readFileSync } from 'node:fs';

export function loadGeo(dir = '../blender/exports/plan') {
  const meta = JSON.parse(readFileSync(`${dir}/geo.json`, 'utf8'));
  const buf = readFileSync(`${dir}/geo.bin`);
  const all = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  for (const m of meta.meshes) m.tri = all.subarray(m.offset / 4, m.offset / 4 + m.tris * 9);
  return meta;
}

/** segments [x0,z0,x1,z1,…] where the triangles cross the height y */
export function slice(tri, y, out = []) {
  for (let i = 0; i < tri.length; i += 9) {
    const ya = tri[i + 1], yb = tri[i + 4], yc = tri[i + 7];
    if ((ya > y) === (yb > y) && (yb > y) === (yc > y)) continue;
    const p = [];
    for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) {
      const y0 = tri[i + a + 1], y1 = tri[i + b + 1];
      if ((y0 > y) === (y1 > y)) continue;
      const k = (y - y0) / (y1 - y0);
      p.push(tri[i + a] + (tri[i + b] - tri[i + a]) * k, tri[i + a + 2] + (tri[i + b + 2] - tri[i + a + 2]) * k);
    }
    if (p.length === 4) out.push(p[0], p[1], p[2], p[3]);
  }
  return out;
}

/** a grid over the plot: x0,z0 = north-west corner, px = metres per cell */
export const grid = (x0, z0, x1, z1, px) => ({ x0, z0, px, w: Math.ceil((x1 - x0) / px), h: Math.ceil((z1 - z0) / px) });

/** even-odd fill of closed sections (walls cut by the plane) */
export function fillSections(seg, g, mask = new Uint8Array(g.w * g.h)) {
  const rows = Array.from({ length: g.h }, () => []);
  for (let i = 0; i < seg.length; i += 4) {
    let za = (seg[i + 1] - g.z0) / g.px, zb = (seg[i + 3] - g.z0) / g.px, xa = (seg[i] - g.x0) / g.px, xb = (seg[i + 2] - g.x0) / g.px;
    if (za === zb) continue;
    if (za > zb) { [za, zb] = [zb, za]; [xa, xb] = [xb, xa]; }
    for (let r = Math.max(0, Math.ceil(za - 0.5)); r <= Math.min(g.h - 1, Math.ceil(zb - 0.5) - 1); r++) rows[r].push(xa + ((r + 0.5 - za) / (zb - za)) * (xb - xa));
  }
  for (let r = 0; r < g.h; r++) {
    const xs = rows[r].sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let c = Math.max(0, Math.ceil(xs[k] - 0.5)); c <= Math.min(g.w - 1, Math.ceil(xs[k + 1] - 0.5) - 1); c++) mask[r * g.w + c] = 1;
  }
  return mask;
}

/** top-down footprint of the triangles (optionally only the part between two heights: the triangle is kept if it touches the band) */
export function footprint(tri, g, y0 = -1e9, y1 = 1e9, mask = new Uint8Array(g.w * g.h), height = null) {
  for (let i = 0; i < tri.length; i += 9) {
    const ya = tri[i + 1], yb = tri[i + 4], yc = tri[i + 7];
    if (Math.max(ya, yb, yc) < y0 || Math.min(ya, yb, yc) > y1) continue;
    const ax = (tri[i] - g.x0) / g.px, az = (tri[i + 2] - g.z0) / g.px, bx = (tri[i + 3] - g.x0) / g.px, bz = (tri[i + 5] - g.z0) / g.px, cx = (tri[i + 6] - g.x0) / g.px, cz = (tri[i + 8] - g.z0) / g.px;
    const r0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), r1 = Math.min(g.h - 1, Math.ceil(Math.max(az, bz, cz)));
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), c1 = Math.min(g.w - 1, Math.ceil(Math.max(ax, bx, cx)));
    const d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(d) < 1e-9) continue;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const px = c + 0.5, pz = r + 0.5;
      const u = ((px - ax) * (cz - az) - (pz - az) * (cx - ax)) / d, v = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / d;
      if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
      mask[r * g.w + c] = 1;
      if (height) { const y = ya + (yb - ya) * u + (yc - ya) * v; if (y > height[r * g.w + c] && y <= y1) height[r * g.w + c] = y; }
    }
  }
  return mask;
}

/** closed outlines of a mask (pixel edges walked with the filled side on the right), simplified, in metres: [[x,z,…], …] */
export function trace(mask, g, tol = 0.6, minArea = 6) {
  const { w, h } = g, at = (c, r) => (c >= 0 && r >= 0 && c < w && r < h ? mask[r * w + c] : 0);
  // directed edges on the pixel lattice: key = start vertex + direction
  const next = new Map();
  const add = (x0, y0, x1, y1) => { const k = y0 * (w + 1) + x0; (next.get(k) ?? next.set(k, []).get(k)).push([x1, y1]); };
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    if (!mask[r * w + c]) continue;
    if (!at(c, r - 1)) add(c, r, c + 1, r);
    if (!at(c + 1, r)) add(c + 1, r, c + 1, r + 1);
    if (!at(c, r + 1)) add(c + 1, r + 1, c, r + 1);
    if (!at(c - 1, r)) add(c, r + 1, c, r);
  }
  const loops = [];
  for (const [k0, list] of next) {
    while (list.length) {
      const loop = [];
      let x = k0 % (w + 1), y = Math.floor(k0 / (w + 1)), dx = 0, dy = 0;
      for (;;) {
        const l = next.get(y * (w + 1) + x);
        if (!l || !l.length) break;
        // prefer the right turn where two loops touch at a vertex
        let pick = 0;
        if (l.length > 1) { let best = -9; l.forEach(([nx, ny], i) => { const s = dx * (ny - y) - dy * (nx - x); if (s > best) { best = s; pick = i; } }); }
        const [nx, ny] = l.splice(pick, 1)[0];
        loop.push(x, y);
        dx = nx - x; dy = ny - y; x = nx; y = ny;
        if (y * (w + 1) + x === k0 && !(next.get(k0)?.length && false)) { if (x === loop[0] && y === loop[1]) break; }
      }
      if (loop.length >= 8) loops.push(loop);
    }
  }
  const out = [];
  for (const l of loops) {
    let a = 0;
    for (let i = 0; i < l.length; i += 2) { const j = (i + 2) % l.length; a += l[i] * l[j + 1] - l[j] * l[i + 1]; }
    if (Math.abs(a) / 2 < minArea) continue;
    const s = simplify(l, tol);
    if (s.length >= 6) out.push(s.map((v, i) => +(i % 2 ? g.z0 + v * g.px : g.x0 + v * g.px).toFixed(3)));
  }
  return out;
}

/** Douglas–Peucker on a closed ring (flat array, pixel units) */
export function simplify(l, tol) {
  const n = l.length / 2;
  // start from the two farthest-apart points so the ring splits into two open chains
  let far = 0, fd = -1;
  for (let i = 0; i < n; i++) { const d = (l[i * 2] - l[0]) ** 2 + (l[i * 2 + 1] - l[1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const rec = (a, b) => {
    const ax = l[a * 2], ay = l[a * 2 + 1], bx = l[(b % n) * 2], by = l[(b % n) * 2 + 1], len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1, wd = tol;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((l[i * 2] - ax) * (by - ay) - (l[i * 2 + 1] - ay) * (bx - ax)) / len; if (d > wd) { wd = d; worst = i; } }
    if (worst > 0) { keep[worst] = 1; rec(a, worst); rec(worst, b); }
  };
  rec(0, far); rec(far, n);
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(l[i * 2], l[i * 2 + 1]);
  return out;
}

export const pathOf = (rings, f = 2) => rings.map((r) => { let d = ''; for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${r[i].toFixed(f)} ${r[i + 1].toFixed(f)}`; return d + 'Z'; }).join('');

// ---------- rays: a flat BVH over triangles (median split), any-hit only
export function buildBVH(tris) {
  const n = tris.length / 9;
  const cen = new Float32Array(n * 3), bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const p = tris[i * 9 + a], q = tris[i * 9 + 3 + a], r = tris[i * 9 + 6 + a];
    bmin[i * 3 + a] = Math.min(p, q, r); bmax[i * 3 + a] = Math.max(p, q, r); cen[i * 3 + a] = (p + q + r) / 3;
  }
  const order = new Uint32Array(n).map((_, i) => i);
  const nodes = []; // [minx,miny,minz,maxx,maxy,maxz,left|start,right|count,leaf]
  const build = (s, e) => {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) { const t = order[i]; for (let a = 0; a < 3; a++) { if (bmin[t * 3 + a] < b[a]) b[a] = bmin[t * 3 + a]; if (bmax[t * 3 + a] > b[3 + a]) b[3 + a] = bmax[t * 3 + a]; } }
    const id = nodes.length;
    nodes.push(null);
    if (e - s <= 6) { nodes[id] = [...b, s, e - s, 1]; return id; }
    const ax = b[3] - b[0] > b[4] - b[1] ? (b[3] - b[0] > b[5] - b[2] ? 0 : 2) : (b[4] - b[1] > b[5] - b[2] ? 1 : 2);
    const sub = order.subarray(s, e);
    sub.sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
    const m = (s + e) >> 1;
    const L = build(s, m), R = build(m, e);
    nodes[id] = [...b, L, R, 0];
    return id;
  };
  build(0, n);
  const N = new Float32Array(nodes.length * 6), I = new Int32Array(nodes.length * 3);
  nodes.forEach((v, i) => { N.set(v.slice(0, 6), i * 6); I.set(v.slice(6), i * 3); });
  const stack = new Int32Array(128);
  /** is anything between the point and the sun (direction d, unit)? */
  const blocked = (ox, oy, oz, dx, dy, dz) => {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let sp = 0; stack[sp++] = 0;
    while (sp) {
      const k = stack[--sp], o = k * 6;
      let t0 = (N[o] - ox) * ix, t1 = (N[o + 3] - ox) * ix; if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      let u0 = (N[o + 1] - oy) * iy, u1 = (N[o + 4] - oy) * iy; if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
      u0 = (N[o + 2] - oz) * iz; u1 = (N[o + 5] - oz) * iz; if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
      if (t1 < 0 || t0 > t1) continue;
      if (!I[k * 3 + 2]) { stack[sp++] = I[k * 3]; stack[sp++] = I[k * 3 + 1]; continue; }
      for (let j = I[k * 3], e = j + I[k * 3 + 1]; j < e; j++) {
        const t = order[j] * 9;
        const e1x = tris[t + 3] - tris[t], e1y = tris[t + 4] - tris[t + 1], e1z = tris[t + 5] - tris[t + 2];
        const e2x = tris[t + 6] - tris[t], e2y = tris[t + 7] - tris[t + 1], e2z = tris[t + 8] - tris[t + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-9 && det < 1e-9) continue;
        const inv = 1 / det, tx = ox - tris[t], ty = oy - tris[t + 1], tz = oz - tris[t + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        if ((e2x * qx + e2y * qy + e2z * qz) * inv > 0.02) return true;
      }
    }
    return false;
  };
  return { blocked };
}
