import { DoubleSide, FloatType, Mesh, Raycaster, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector3, WebGLRenderTarget, type Camera, type MeshStandardMaterial, type Object3D, type Scene } from 'three';
import type { Renderer } from './core/renderer';
import type { ScrollApi } from './scroll/scroll';
import { stopIndex, stopP } from './tour';
import type { CamKey } from './content/camera';

/** URL overrides for authoring: `?cam=x,y,z,tx,ty,tz[,fov]` fixes the camera, `?tod=0..1` fixes the time of day,
 *  `?door=s` fixes the doors (stop space), `?clay=0..1` fixes the clay → materials reveal (0 = maquette). */
export function debugOverrides(): { cam: Pick<CamKey, 'pos' | 'target' | 'fov'> | null; tod: number | null; clay: number | null; door: number | null } {
  const q = new URLSearchParams(location.search);
  const c = q.get('cam')?.split(',').map(Number);
  const cam = c && c.length >= 6 && c.every(Number.isFinite)
    ? { pos: [c[0], c[1], c[2]] as [number, number, number], target: [c[3], c[4], c[5]] as [number, number, number], fov: c[6] ?? 40 }
    : null;
  const t = q.has('tod') ? parseFloat(q.get('tod') as string) : NaN;
  const k = q.has('clay') ? parseFloat(q.get('clay') as string) : NaN;
  return { cam, tod: Number.isFinite(t) ? t : null, clay: Number.isFinite(k) ? k : null, door: q.has('door') ? parseFloat(q.get('door') as string) : null };
}

/** `?debug`: `window.__pick(px, py)` → world point under a screen pixel (authoring hotspot anchors, scripts/pick.mjs). */
function installPick(camera: Camera, root: Object3D): void {
  const ray = new Raycaster();
  const ndc = new Vector2();
  (window as unknown as { __pick: (x: number, y: number) => number[] | null }).__pick = (x, y) => {
    ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(root, true)[0];
    return hit ? [hit.point.x, hit.point.y, hit.point.z].map((v) => Math.round(v * 100) / 100).concat(Math.round(hit.distance * 10) / 10) : null;
  };
  // material name under a pixel (debugging material patches)
  (window as unknown as { __pickMat: (x: number, y: number) => string | null }).__pickMat = (x, y) => {
    ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(root, true)[0];
    const m = hit && (hit.object as unknown as { material: { name: string; type: string } | { name: string; type: string }[] }).material;
    const mm = m && (Array.isArray(m) ? m[hit.face?.materialIndex ?? 0] : m) as unknown as { name: string; transparent: boolean; opacity: number };
    return mm ? `${mm.name}:${hit.object.name} transparent=${mm.transparent} opacity=${mm.opacity}` : null;
  };
}

/** `?debug`: `__collideInit()` / `__collide(s, prev, near)` → what the rail camera touches at stop space `s` (scripts/collide.mjs). */
function installCollide(root: Object3D): void {
  const w = window as unknown as Record<string, unknown>;
  const ray = new Raycaster();
  const all: Mesh[] = [];
  w.__collideInit = () => {
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as { name: string; side: number };
      if (/water|caustic|leaves|grass blades/i.test(m.name)) return; // leaves fold away from the lens
      m.side = DoubleSide; // the raycaster honours the side: hit surfaces from behind too
      o.visible = true;
      all.push(o);
    });
  };
  const dirs: Vector3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push(new Vector3(x, y, z).normalize());
  const cast = (o: Vector3, d: Vector3, far: number): string | null => {
    ray.set(o, d);
    ray.far = far;
    // bounding spheres first (three does it per mesh); the joined meshes are large, so this is brute force on purpose
    const h = ray.intersectObjects(all, false)[0];
    return h ? `${(h.object as unknown as { material: { name: string } }).material.name}@${h.distance.toFixed(2)}` : null;
  };
  w.__collide = (s: number, prev: number[] | null, near: number) => {
    const [pos] = (w.__rail as (s: number) => number[][])(s);
    const o = new Vector3(...pos as [number, number, number]);
    let hit: string | null = null;
    if (prev) {
      const a = new Vector3(...prev as [number, number, number]);
      const d = o.clone().sub(a);
      const len = d.length();
      if (len > 1e-4) hit = cast(a, d.normalize(), len);
    }
    let best: string | null = null;
    let min = near;
    for (const d of dirs) {
      const h = cast(o, d, min);
      if (h) { min = parseFloat(h.split('@')[1]); best = `${h} dir ${d.toArray().map((v) => Math.sign(Math.round(v * 2))).join(',')}`; }
    }
    return { pos, hit, near: best };
  };
}

export function initDebug(r: Renderer, scroll: ScrollApi, camera?: Camera, root?: Object3D): void {
  const q = new URLSearchParams(location.search);
  if (!q.has('debug') && !q.has('at')) return;

  const at = q.get('at');
  if (at !== null) {
    const p = stopIndex(at) >= 0 ? stopP(stopIndex(at)) : parseFloat(at); // `?at=0.4` or `?at=kitchen`
    if (!Number.isNaN(p)) requestAnimationFrame(() => scroll.scrollToProgress(p, true));
  }
  if (!q.has('debug')) return;
  if (camera && root) installPick(camera, root);
  if (root) installCollide(root);
  (window as unknown as { __cam?: Camera }).__cam = camera;
  (window as unknown as { __r: Renderer }).__r = r; // perf probes from scripts (programs, scale)
  (window as unknown as { __progress: (p: number) => void }).__progress = (p) => scroll.scrollToProgress(p, true); // also on touch screens
  (window as unknown as { __p: () => number }).__p = () => scroll.progress; // scripts/slow.mjs
  (window as unknown as { __stopP: (id: string) => number }).__stopP = (id) => stopP(stopIndex(id)); // scripts/responsive.mjs
  if (root) (window as unknown as { __scene: Object3D }).__scene = root; // material probes from scripts

  // material tests (scripts/matswap.mjs): every material called `name` gets the pictures at `urls`, one tile = `metres` of the model;
  // `tint` multiplies the colour. Returns the tile size of the picture it replaced (metres) and how many materials it touched.
  if (root) (window as unknown as { __matSwap: unknown }).__matSwap = async (name: string, urls: { diff: string; nor?: string; rough?: string }, metres: number, tint?: [number, number, number], rough?: number) => {
    const load = (u: string, srgb: boolean): Promise<Texture> => new TextureLoader().loadAsync(u).then((t) => {
      t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = SRGBColorSpace; return t;
    });
    const mats = new Set<MeshStandardMaterial>();
    let g = 0, uvA = 0;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      if (m.name !== name) return;
      mats.add(m);
      const geo = o.geometry, pos = geo.attributes.position, uv = geo.attributes.uv, idx = geo.index;
      if (!pos || !uv) return;
      const s = Math.cbrt(Math.abs(o.matrixWorld.determinant()));
      const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = idx ? idx.count : pos.count;
      for (let i = 0; i + 2 < n && i < 300000; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1).sub(a); c.fromBufferAttribute(pos, i2).sub(a);
        const wa = b.cross(c).length() * 0.5 * s * s;
        const ua = Math.abs((uv.getX(i1) - uv.getX(i0)) * (uv.getY(i2) - uv.getY(i0)) - (uv.getX(i2) - uv.getX(i0)) * (uv.getY(i1) - uv.getY(i0))) * 0.5;
        if (ua > 0 && wa > 0) { g += wa; uvA += ua; }
      }
    });
    if (!mats.size) return { touched: 0 };
    const perUv = Math.sqrt(g / uvA); // metres per unit of the raw UV
    const first = [...mats][0];
    const was = first.map ? perUv / first.map.repeat.x : (first.normalMap ? perUv / first.normalMap.repeat.x : NaN);
    const [d, nn, rr] = await Promise.all([load(urls.diff, true), urls.nor ? load(urls.nor, false) : null, urls.rough ? load(urls.rough, false) : null]);
    for (const t of [d, nn, rr]) if (t) t.repeat.set(perUv / metres, perUv / metres);
    for (const m of mats) {
      const ch = (m.map ?? m.normalMap)?.channel ?? 0;
      for (const t of [d, nn, rr]) if (t) t.channel = ch;
      const shared = m.metalnessMap && m.metalnessMap === m.roughnessMap;
      m.map = d; if (nn) m.normalMap = nn; if (rr) { m.roughnessMap = rr; if (shared) m.metalnessMap = null; }
      m.color.setRGB(...(tint ?? [1, 1, 1]));
      if (rough !== undefined) m.roughness = rough;
      m.needsUpdate = true;
    }
    return { touched: mats.size, perUv: +perUv.toFixed(3), wasTile: +was.toFixed(2), metalness: first.metalness, roughness: first.roughness };
  };

  // linear HDR frame (scene only, no post): scripts/linear.mjs compares it with Cycles EXRs
  (window as unknown as { __linear: (w: number, h: number) => string }).__linear = (w, h) => {
    const rt = new WebGLRenderTarget(w, h, { type: FloatType });
    const prev = r.gl.getRenderTarget();
    let top: Object3D = root as Object3D;
    while (top.parent) top = top.parent;
    r.gl.setRenderTarget(rt);
    r.gl.render(top as Scene, camera as Camera);
    const px = new Float32Array(w * h * 4);
    r.gl.readRenderTargetPixels(rt, 0, 0, w, h, px);
    r.gl.setRenderTarget(prev);
    rt.dispose();
    const b = new Uint8Array(px.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return btoa(s);
  };

  const el = document.createElement('pre');
  el.className = 'debug';
  document.body.appendChild(el);
  let frames = 0;
  let t0 = performance.now();
  r.onFrame(() => {
    frames++;
    const now = performance.now();
    if (now - t0 < 500) return;
    el.textContent = `${Math.round((frames * 1000) / (now - t0))} fps\ncalls ${r.stats.calls}\ntris ${r.stats.tris}\nscale ${r.scale.toFixed(2)}\np ${scroll.progress.toFixed(3)}\nexp ${r.gl.toneMappingExposure.toFixed(2)}`;
    frames = 0;
    t0 = now;
  });
}
