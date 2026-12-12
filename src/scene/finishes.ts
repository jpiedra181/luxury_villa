import { Box3, Color, Frustum, InstancedMesh, Matrix4, Mesh, RepeatWrapping, Vector3, type Camera, type Material, type MeshStandardMaterial, type Object3D, type Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { gsap } from 'gsap';
import type { Assets } from '../core/assets';
import { upload } from '../core/lateTextures';

/**
 * Materials by the hour (PLAN §H.4, docs/propuesta-materiales): wood, stone and floor can each take one of three finishes. The baked
 * lightmaps hold only the light that reaches a surface (irradiance, no colour), so a new picture is lit exactly as the old one was, at any
 * hour, with nothing baked again.
 *
 * The change is a signature, not a swap: the new finish comes in the way the light does. A front crosses the surface along the sun of the
 * hour (at night it opens in a circle from the nearest lamp), with a thin seam of the sun's colour, like the amber line of the clay that
 * opens the visit (scene/clay.ts). Each material gets a second set of pictures and the front as uniforms; the shader is compiled with the
 * rest behind the loader, and outside the gesture it reads nothing extra (`uFinOn` = 0). When the front has gone by, the new pictures take
 * the material's own slots and the second set is dropped.
 */
export type Family = 'wood' | 'stone' | 'floor';
export const FAMILIES: Family[] = ['wood', 'stone', 'floor'];
/** the pictures of an option (tools/pack_finishes.py: fin_<id>_c|n|d); null = the model as it is. `m` = metres one picture covers */
interface Option { id: string | null; m: number }
const SPEC: Record<Family, { mat: string; keep?: RegExp; options: Option[] }> = {
  // the terrace chairs and the crate of the living room share the cladding's material: they keep theirs
  wood: { mat: 'Constructive wood', keep: /chair|crate/i, options: [{ id: null, m: 0 }, { id: 'que', m: 1 }, { id: 'gri', m: 1 }] },
  stone: { mat: 'Terrace tiles', options: [{ id: null, m: 0 }, { id: 'piz', m: 2 }, { id: 'gra', m: 2 }] },
  floor: { mat: 'Wood floor', options: [{ id: null, m: 0 }, { id: 'nog', m: 2 }, { id: 'mar', m: 1.5 }] },
};
export const OPTIONS = 3;

const VERT_PARS = /* glsl */ `varying vec3 vFinW;`;
const VERT = /* glsl */ `
	{
		vec4 finW = vec4( transformed, 1.0 );
		#ifdef USE_INSTANCING
		finW = instanceMatrix * finW;
		#endif
		vFinW = ( modelMatrix * finW ).xyz;
	}`;
const FRAG_PARS = /* glsl */ `
varying vec3 vFinW;
uniform float uFinOn;
uniform float uFinMode;
uniform vec3 uFinP;
uniform float uFinFront;
uniform vec3 uFinSeam;
uniform float uFinScale;
uniform sampler2D uFinMap;
#ifdef FIN_DETAIL
uniform sampler2D uFinNor;
uniform sampler2D uFinRgh;
#endif`;
// where the new finish already is: s < front (s = distance along the light, or from the lamp), with a hand-drawn wobble
const FRAG_COLOR = /* glsl */ `
	float finD = 1.0;
	float finK = 0.0;
	vec2 finUv = vMapUv * uFinScale;
	if ( uFinOn > 0.5 ) {
		float finS = uFinMode < 0.5 ? dot( vFinW, uFinP ) : distance( vFinW, uFinP );
		finS += ( sin( vFinW.x * 2.3 + sin( vFinW.z * 1.7 ) ) + sin( vFinW.z * 3.1 + vFinW.y * 2.9 ) ) * 0.06;
		finD = finS - uFinFront;
		finK = 1.0 - smoothstep( - 0.015, 0.015, finD );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * texture2D( uFinMap, finUv ).rgb, finK );
	}`;
const FRAG_ROUGH = /* glsl */ `
	#ifdef FIN_DETAIL
	if ( uFinOn > 0.5 ) roughnessFactor = mix( roughnessFactor, roughness * texture2D( uFinRgh, finUv ).g, finK );
	#endif`;
const FRAG_NORMAL = /* glsl */ `
	#if defined( FIN_DETAIL ) && defined( USE_NORMALMAP_TANGENTSPACE )
	if ( uFinOn > 0.5 ) {
		vec3 finN = texture2D( uFinNor, finUv ).xyz * 2.0 - 1.0;
		finN.xy *= normalScale;
		normal = normalize( mix( normal, normalize( tbn * finN ), finK ) );
	}
	#endif`;
// the seam: a line of constant width on screen at the front, and a short glow on the side it has painted
const FRAG_SEAM = /* glsl */ `
	if ( uFinOn > 0.5 ) {
		float finW = max( fwidth( finD ), 1e-4 );
		float finLine = 1.0 - smoothstep( 1.0, 2.6, abs( finD ) / finW );
		float finGlow = step( finD, 0.0 ) * exp( finD * 2.2 );
		totalEmissiveRadiance += uFinSeam * ( finLine + 0.35 * finGlow );
	}`;

interface Slots { map: Texture | null; nor: Texture | null; rgh: Texture | null }
interface Fam {
  /** the first of `mats` (its pictures stand for all: the copies share them) */
  mat: MeshStandardMaterial | null;
  /** every material of the family that gets painted: scene/lightmaps.ts keeps one copy for the lightmapped architecture and the original
   *  for what has no lightmap (props, lit by the lamp volume: scene/skyvis.ts). Each keeps its own, and its own original pictures */
  mats: MeshStandardMaterial[];
  orig: Map<Material, Slots>;
  meshes: Mesh[];
  u: Record<string, { value: unknown }>;
  detail: boolean;
  /** metres of the model per unit of its UV (measured once the pictures are in) */
  perUv: number;
  pictures: (Slots | null)[];
  /** a few thousand points of the surface (world space): what of it is on screen sets the front's way */
  pts: Float32Array | null;
  at: number;
  tween: gsap.core.Animation | null;
}
export interface Paint {
  camera: Camera;
  /** towards the sun (scene/villa.ts) */
  sun: Vector3;
  sunColor: Color;
  /** 0 day … 1 the lamps are the light */
  night: number;
  /** tone-mapping exposure now: the seam is as bright on screen indoors as out */
  exposure: number;
  inside: number;
  /** debug: stop the front at this fraction of its way (scripts/fin.mjs) */
  freeze?: number;
}
export interface Finishes {
  /** chosen option per family (0 = the model as it is) */
  readonly state: Record<Family, number>;
  /** the pictures are in and the gesture can run */
  readonly ready: boolean;
  /** fetches the pack and readies the options (last of all: after the plan's sun sheets, or at the first touch) */
  /** `pause` = awaited between the heavier steps (the caller's quiet moment + a frame): none of them lands on a frame that is moving */
  load(assets: Assets, url: string, gl: WebGLRenderer, camera?: Camera, pause?: () => Promise<void>): Promise<void>;
  /** to option `i` of `f` with the gesture (`how` = null: at once, e.g. from a shared link) */
  set(f: Family, i: number, how: Paint | null): Promise<void>;
  /** the house shows once what it can do: the light brings the next finish part of the way in and takes it back (nothing changes) */
  peek(f: Family, how: Paint): Promise<void>;
  /** one family's material was found in the model (and patched) */
  has(f: Family): boolean;
}

const ownRoot = (o: Object3D, re: RegExp): boolean => { for (let p: Object3D | null = o; p; p = p.parent) if (re.test(p.name)) return true; return false; };

/** call before the scene is compiled: the patched shader is the one that gets compiled behind the loader */
export function createFinishes(root: Object3D): Finishes {
  const fams = {} as Record<Family, Fam>;
  for (const f of FAMILIES) {
    const sp = SPEC[f];
    const fam: Fam = { mat: null, mats: [], orig: new Map(), meshes: [], u: {}, detail: false, perUv: 1, pictures: sp.options.map(() => null), pts: null, at: 0, tween: null };
    fams[f] = fam;
    // which materials paint and which keep: the terrace chairs, the loungers and the crate share the cladding's material (the original,
    // lit as props); the architecture has its own lightmapped copy. A material used only by kept things is left alone; one used by both
    // gets a copy for the kept ones, with every patch already on it (same program)
    const use = new Map<MeshStandardMaterial, { paint: Mesh[]; keep: Mesh[] }>();
    root.traverse((o) => {
      if (!(o instanceof Mesh) || Array.isArray(o.material) || (o.material as Material).name !== sp.mat) return;
      const m = o.material as MeshStandardMaterial;
      if (!m.map) return;
      let e = use.get(m);
      if (!e) use.set(m, (e = { paint: [], keep: [] }));
      (sp.keep && ownRoot(o, sp.keep) ? e.keep : e.paint).push(o);
    });
    fam.u = {
      uFinOn: { value: 0 }, uFinMode: { value: 0 }, uFinP: { value: new Vector3() }, uFinFront: { value: 0 }, uFinSeam: { value: new Color() },
      uFinScale: { value: 1 }, uFinMap: { value: null }, uFinNor: { value: null }, uFinRgh: { value: null },
    };
    const u = fam.u;
    for (const [m, { paint, keep }] of use) {
      if (!paint.length) continue;
      if (keep.length && !m.lightMap) {
        const c = m.clone();
        c.onBeforeCompile = m.onBeforeCompile;
        c.customProgramCacheKey = m.customProgramCacheKey;
        for (const k of keep) k.material = c;
      }
      fam.meshes.push(...paint);
      fam.mats.push(m);
      fam.mat ??= m;
      const detail = !!(m.normalMap && m.roughnessMap);
      fam.detail ||= detail;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms, r: WebGLRenderer) => {
        prev.call(m, sh, r);
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
          .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT);
        let fs = sh.fragmentShader;
        for (const [hook, code] of [['#include <common>', FRAG_PARS], ['#include <map_fragment>', FRAG_COLOR], ['#include <roughnessmap_fragment>', FRAG_ROUGH],
          ['#include <normal_fragment_maps>', FRAG_NORMAL], ['#include <emissivemap_fragment>', FRAG_SEAM]]) {
          if (!fs.includes(hook)) throw new Error(`finishes.ts: ${hook} missing`);
          fs = fs.replace(hook, hook + '\n' + code);
        }
        sh.fragmentShader = (detail ? '#define FIN_DETAIL\n' : '') + fs;
      };
      const key = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => key() + '|fin2' + (detail ? 'd' : '');
      m.needsUpdate = true;
    }
  }

  /** metres per UV unit, from a sample of the triangles (the UVs were unpacked to model scale: core/packs.ts) */
  const measure = (fam: Fam): number => {
    let g = 0, uvA = 0;
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (const o of fam.meshes) {
      const geo = o.geometry, pos = geo.attributes.position, uv = geo.attributes.uv, idx = geo.index;
      if (!pos || !uv) continue;
      const s = Math.cbrt(Math.abs(o.matrixWorld.determinant()));
      const n = idx ? idx.count : pos.count, step = Math.max(3, Math.floor(n / 3 / 4000) * 3);
      for (let i = 0; i + 2 < n; i += step) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1).sub(a); c.fromBufferAttribute(pos, i2).sub(a);
        const wa = b.cross(c).length() * 0.5 * s * s;
        const ua = Math.abs((uv.getX(i1) - uv.getX(i0)) * (uv.getY(i2) - uv.getY(i0)) - (uv.getX(i2) - uv.getX(i0)) * (uv.getY(i1) - uv.getY(i0))) * 0.5;
        if (ua > 1e-9 && wa > 1e-6) { g += wa; uvA += ua; }
      }
    }
    return uvA > 0 ? Math.sqrt(g / uvA) : 1;
  };
  const sample = (fam: Fam): Float32Array => {
    const out: number[] = [], v = new Vector3(), im = new Matrix4(), w = new Matrix4();
    let total = 0;
    for (const o of fam.meshes) total += o.geometry.attributes.position.count * (o instanceof InstancedMesh ? o.count : 1);
    const step = Math.max(1, Math.floor(total / 4000));
    for (const o of fam.meshes) {
      const pos = o.geometry.attributes.position, n = o instanceof InstancedMesh ? o.count : 1;
      for (let j = 0; j < n; j++) {
        w.copy(o.matrixWorld);
        if (o instanceof InstancedMesh) { o.getMatrixAt(j, im); w.multiply(im); }
        for (let i = (j * 7) % step; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(w); out.push(v.x, v.y, v.z); }
      }
    }
    return new Float32Array(out);
  };
  /** the tiling of option i, as a repeat of the model's UV */
  const scaleOf = (f: Family, i: number): number => (i === 0 ? 1 : fams[f].perUv / SPEC[f].options[i].m);

  const box = new Map<Family, Box3>();
  const boxOf = (f: Family): Box3 => {
    let b = box.get(f);
    if (!b) { b = new Box3(); for (const o of fams[f].meshes) b.expandByObject(o); box.set(f, b); }
    return b;
  };
  let lamps: Vector3[] | null = null;
  const lampsNear = (): Vector3[] => {
    if (!lamps) {
      lamps = [];
      const im = new Matrix4();
      root.traverse((o) => {
        if (!(o instanceof Mesh) || (o.material as Material).name !== 'Light') return;
        o.geometry.computeBoundingSphere();
        const c = (o.geometry.boundingSphere as { center: Vector3 }).center;
        if (o instanceof InstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, im); lamps?.push(c.clone().applyMatrix4(im).applyMatrix4(o.matrixWorld)); }
        else lamps?.push(c.clone().applyMatrix4(o.matrixWorld));
      });
    }
    return lamps;
  };

  /** where the front starts and ends for what the camera sees, and how it is laid out */
  const frustum = new Frustum(), pm = new Matrix4(), q = new Vector3();
  // the points of the surface that are in view, and what each one weighs: kept in two arrays made once (the gesture starts on the frame
  // of the touch: on a slow phone, cloning and sorting six thousand points there was a frame of 33 ms)
  let vis = new Float32Array(0), wgt = new Float32Array(0), val = new Float32Array(0);
  const BINS = 96, hist = new Float32Array(BINS);
  /** [lo, hi] quantiles of `val[0..n)` weighted by what each point covers on screen (1 / distance²): what is near and big sets the way,
   *  the floor hidden behind the island far off hardly counts (no occlusion test: that would cost a frame on a phone). A histogram, no sort */
  const span = (n: number, lo: number, hi: number): [number, number] => {
    let mn = Infinity, mx = -Infinity, total = 0;
    for (let i = 0; i < n; i++) { const v = val[i]; if (v < mn) mn = v; if (v > mx) mx = v; total += wgt[i]; }
    if (!(mx > mn)) return [mn, mx];
    hist.fill(0);
    const k = (BINS - 1e-3) / (mx - mn);
    for (let i = 0; i < n; i++) hist[((val[i] - mn) * k) | 0] += wgt[i];
    let acc = 0, a = mn, b = mx, gotA = false;
    for (let j = 0; j < BINS; j++) {
      acc += hist[j];
      if (!gotA && acc >= lo * total) { a = mn + j / k; gotA = true; }
      if (acc >= hi * total) { b = mn + (j + 1) / k; break; }
    }
    return [a, b];
  };
  const lay = (f: Family, how: Paint): { mode: number; p: Vector3; a: number; b: number } => {
    const cam = how.camera, far = how.inside > 0.5 ? 12 : 40;
    cam.updateMatrixWorld();
    const o = new Vector3().setFromMatrixPosition(cam.matrixWorld);
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    let pts = fams[f].pts ?? new Float32Array(0);
    if (vis.length < pts.length) { vis = new Float32Array(pts.length); wgt = new Float32Array(pts.length / 3); val = new Float32Array(pts.length / 3); }
    let n = 0;
    const mid = new Vector3();
    for (let i = 0; i < pts.length; i += 3) {
      q.set(pts[i], pts[i + 1], pts[i + 2]);
      const d2 = q.distanceToSquared(o);
      if (d2 < far * far && frustum.containsPoint(q)) { vis[n * 3] = q.x; vis[n * 3 + 1] = q.y; vis[n * 3 + 2] = q.z; wgt[n] = 1 / Math.max(1, d2); mid.add(q); n++; }
    }
    if (!n) { // nothing of it in view: the whole of it
      const bb = boxOf(f);
      pts = new Float32Array([bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z]);
      if (vis.length < 6) { vis = new Float32Array(6); wgt = new Float32Array(2); val = new Float32Array(2); }
      vis.set(pts); wgt[0] = wgt[1] = 1; mid.set(bb.min.x + bb.max.x, bb.min.y + bb.max.y, bb.min.z + bb.max.z); n = 2;
    }
    mid.divideScalar(n);
    if (how.night > 0.5) {
      // from the lamp nearest to what of the surface is in view (the bollards of the garden), else from the nearest point of it
      let c: Vector3 | null = null, best = 9;
      for (const l of lampsNear()) { const d = l.distanceTo(mid); if (d < best && frustum.containsPoint(l)) { best = d; c = l; } }
      const p = new Vector3();
      if (c) p.copy(c);
      else { let dn = -1; for (let i = 0; i < n; i++) if (wgt[i] > dn) { dn = wgt[i]; p.set(vis[i * 3], vis[i * 3 + 1], vis[i * 3 + 2]); } }
      for (let i = 0; i < n; i++) val[i] = Math.hypot(vis[i * 3] - p.x, vis[i * 3 + 1] - p.y, vis[i * 3 + 2] - p.z);
      const [, b] = span(n, 0, 0.97);
      return { mode: 1, p, a: 0, b: b + 0.3 };
    }
    // the way the light travels: from the sun's side and a little downwards, a sheet of light that sweeps the floors along and the walls
    // facing it from the top (level only, a wall square to it would light up all at once)
    const t = new Vector3(-how.sun.x, 0, -how.sun.z);
    if (t.lengthSq() < 1e-4) t.set(0, 0, 1);
    t.normalize().setY(-0.55).normalize();
    for (let i = 0; i < n; i++) val[i] = vis[i * 3] * t.x + vis[i * 3 + 1] * t.y + vis[i * 3 + 2] * t.z;
    const [a, b] = span(n, 0.03, 0.97);
    return { mode: 0, p: t, a: a - 0.3, b: b + 0.3 };
  };

  const slot = (m: MeshStandardMaterial, s: Slots): void => {
    m.map = s.map;
    if (s.nor && m.normalMap) m.normalMap = s.nor;
    if (s.rgh && m.roughnessMap) { if (m.metalnessMap === m.roughnessMap) m.metalnessMap = s.rgh; m.roughnessMap = s.rgh; }
  };
  /** every material of the family to option i (0 = each back to its own pictures) */
  const put = (f: Family, i: number): void => {
    const fam = fams[f];
    for (const m of fam.mats) { const s = i === 0 ? fam.orig.get(m) : fam.pictures[i]; if (s) slot(m, s); }
  };

  /** readies the second set of pictures and the front for a gesture towards option i; returns the front's way */
  const arm = (f: Family, i: number, from: number, how: Paint): { a: number; b: number } => {
    const fam = fams[f], u = fam.u, s = fam.pictures[i] as Slots;
    const { mode, p, a, b } = lay(f, how);
    u.uFinMap.value = s.map; u.uFinNor.value = s.nor; u.uFinRgh.value = s.rgh;
    u.uFinScale.value = scaleOf(f, i) / scaleOf(f, from);
    u.uFinMode.value = mode; (u.uFinP.value as Vector3).copy(p);
    // the seam: the sun's own colour by day, the lamps' amber at night; as bright on screen indoors (exposure × 2.7) as out
    const seam = u.uFinSeam.value as Color;
    seam.copy(how.sunColor).lerp(new Color(1, 0.86, 0.66), 0.35).lerp(new Color(1, 0.55, 0.22), how.night).multiplyScalar(3 / Math.max(0.5, how.exposure));
    u.uFinFront.value = a; u.uFinOn.value = 1;
    return { a, b };
  };
  const disarm = (fam: Fam): void => {
    const u = fam.u;
    u.uFinOn.value = 0; u.uFinMap.value = u.uFinNor.value = u.uFinRgh.value = null; fam.tween = null;
  };

  let ready = false;
  let loading: Promise<void> | null = null;
  const state = { wood: 0, stone: 0, floor: 0 } as Record<Family, number>;
  return {
    state,
    get ready() { return ready; },
    has: (f) => !!fams[f].mat,
    load(assets, url, gl, camera, pause = () => Promise.resolve()) {
      loading ??= (async () => {
        assets.addPack(url);
        for (const f of FAMILIES) {
          const fam = fams[f], m = fam.mat;
          if (!m) continue;
          await pause();
          fam.perUv = measure(fam);
          await pause();
          fam.pts = sample(fam);
          // as it is (the late, full-size pictures by now)
          for (const mm of fam.mats) fam.orig.set(mm, { map: mm.map, nor: mm.normalMap, rgh: mm.roughnessMap });
          fam.pictures[0] = fam.orig.get(m) ?? null;
          for (let i = 1; i < SPEC[f].options.length; i++) {
            const id = SPEC[f].options[i].id as string, k = scaleOf(f, i);
            const own = async (s: string, like: Texture | null): Promise<Texture | null> => {
              if (!like) return null;
              const src = await assets.picture(`fin_${id}_${s}`);
              if (!src) return null;
              const tx = src.clone(); // same GPU picture, its own sampler and tiling
              tx.wrapS = tx.wrapT = RepeatWrapping;
              tx.colorSpace = like.colorSpace; tx.anisotropy = like.anisotropy; tx.channel = like.channel;
              tx.repeat.set(k, k);
              tx.needsUpdate = true;
              return tx;
            };
            // each picture is compressed on the GPU as it arrives (core/packs.ts): a long frame on a phone, so each waits for a still moment
            await pause();
            const map = await own('c', m.map);
            if (fam.detail) await pause();
            const [nor, rgh] = await Promise.all([fam.detail ? own('n', m.normalMap) : null, fam.detail ? own('d', m.roughnessMap) : null]);
            if (map) fam.pictures[i] = { map, nor, rgh };
          }
        }
        // on the GPU now, a few ms at a time: the first touch must not pay for it (a phone's frame of 33 ms, measured)
        await upload(FAMILIES.flatMap((f) => fams[f].pictures.slice(1).flatMap((s) => (s ? [s.map, s.nor, s.rgh].filter((x): x is Texture => !!x) : []))), gl);
        // the front's way is worked out on the frame of the touch: run it here a few times so that the first real one is not the first
        // (cold, on a slow phone, it was a frame of 33 ms at the start of the gesture)
        if (camera) {
          const dry: Paint = { camera, sun: new Vector3(0.6, 0.5, 0.6), sunColor: new Color(1, 1, 1), night: 0, exposure: 1, inside: 0 };
          for (let k = 0; k < 4; k++) for (const f of FAMILIES) if (fams[f].mat) { await pause(); dry.night = k & 1; lay(f, dry); }
        }
        ready = true;
      })();
      return loading;
    },
    async set(f, i, how) {
      const fam = fams[f], m = fam.mat, s = fam.pictures[i];
      if (!m || !s || !ready) return;
      fam.tween?.progress(1); // a gesture under way ends at once
      const from = fam.at;
      if (i === from) return;
      fam.at = i; state[f] = i;
      const u = fam.u;
      if (!how) { put(f, i); return; }
      const { a, b } = arm(f, i, from, how);
      const run = { x: a };
      if (how.freeze !== undefined) { u.uFinFront.value = a + (b - a) * how.freeze; return; }
      await new Promise<void>((res) => {
        fam.tween = gsap.to(run, {
          x: b, duration: 1.4, ease: 'sine.inOut',
          onUpdate: () => { u.uFinFront.value = run.x; },
          onComplete: () => { put(f, i); disarm(fam); res(); },
        });
      });
    },
    async peek(f, how) {
      const fam = fams[f], i = (fam.at + 1) % SPEC[f].options.length;
      if (!fam.mat || !fam.pictures[i] || !ready || fam.tween) return;
      const u = fam.u;
      const { a, b } = arm(f, i, fam.at, how);
      const run = { x: a }, far = a + (b - a) * 0.62;
      await new Promise<void>((res) => {
        fam.tween = gsap.timeline({ onUpdate: () => { u.uFinFront.value = run.x; }, onComplete: () => { disarm(fam); res(); } })
          .to(run, { x: far, duration: 1.15, ease: 'sine.inOut' })
          .to(run, { x: a, duration: 0.95, ease: 'sine.inOut' }, '+=0.5');
      });
    },
  };
}
