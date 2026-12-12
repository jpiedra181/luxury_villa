import { LinearFilter, Mesh, NearestFilter, Texture, type Material, type MeshStandardMaterial, type Object3D, type WebGLRenderer } from 'three';
import type { Assets } from './assets';

/**
 * The villa arrives without its textures (tools/split_textures.py: 1×1 placeholders of the average colour, enough for the clay
 * maquette of the hero); they come right after the first frame and are swapped in place. Every map slot already exists, so
 * no shader is compiled again, and the uploads are spread over frames, so nothing hitches.
 */
const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'specularColorMap', 'specularIntensityMap', 'sheenColorMap', 'sheenRoughnessMap'] as const;

/** uploads a few ms at a time */
export async function upload(textures: Iterable<Texture>, gl: WebGLRenderer): Promise<void> {
  const queue = [...textures];
  await new Promise<void>((res) => {
    const step = (): void => {
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < 3) gl.initTexture(queue.pop() as Texture);
      if (queue.length) setTimeout(step, 8); else res();
    };
    step();
  });
}
/** every picture the materials under `root` use */
export function texturesOf(root: Object3D): Set<Texture> {
  const out = new Set<Texture>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as unknown as Record<string, Texture | null>[]) for (const s of SLOTS) if (m[s]) out.add(m[s] as Texture);
  });
  return out;
}

/**
 * On a slow line the pictures land with the visit already open: swapped in one frame, the flat facade jumped to its materials. They
 * come into focus instead: each texture starts at its smallest mip level (one texel, the colour of the placeholder it replaces) and
 * the floor of its level of detail comes down to 0 in `ms`. A sampler parameter per texture: no shader, no second texture, no cost.
 */
export function develop(textures: Iterable<Texture>, gl: WebGLRenderer, ms = 1100): void {
  const c = gl.getContext() as WebGL2RenderingContext;
  const list: { raw: WebGLTexture; top: number }[] = [];
  for (const t of textures) {
    const raw = (gl.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
    const im = t.image as { width?: number; height?: number } | null;
    const top = Math.log2(Math.max(im?.width ?? 1, im?.height ?? 1));
    if (raw && top >= 1 && t.minFilter !== LinearFilter && t.minFilter !== NearestFilter) list.push({ raw, top });
  }
  if (!list.length) return;
  const set = (k: number): void => {
    for (const { raw, top } of list) {
      gl.state.bindTexture(c.TEXTURE_2D, raw);
      c.texParameterf(c.TEXTURE_2D, c.TEXTURE_MIN_LOD, top * k);
    }
  };
  set(1);
  const t0 = performance.now();
  const step = (): void => {
    const x = Math.min(1, (performance.now() - t0) / ms);
    set((1 - x) ** 2); // fast out of the blur, slow into the last sharpness
    if (x < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** `seen` = the visit is open: the pictures come into focus (develop) instead of jumping in */
export async function loadLateTextures(url: string, assets: Assets, gl: WebGLRenderer, roots: Object3D[], seen: () => boolean = () => false): Promise<boolean> {
  const gltf = await assets.loadGLTF(url);
  if (!gltf) return false;
  const fresh = new Map<string, MeshStandardMaterial>();
  for (const m of (await gltf.parser.getDependencies('material')) as MeshStandardMaterial[]) fresh.set(m.name, m);
  const mats = new Set<MeshStandardMaterial>();
  for (const r of roots) r.traverse((o) => { if (o instanceof Mesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) mats.add(m as MeshStandardMaterial); });
  const up = new Set<Texture>();
  const jobs: (() => void)[] = [];
  for (const m of mats) {
    const f = fresh.get(m.name);
    if (!f || /leaves/i.test(m.name)) continue; // the crowns have their own atlas (scene/foliage.ts)
    for (const s of SLOTS) {
      const t = (f as unknown as Record<string, Texture | null>)[s], old = (m as unknown as Record<string, Texture | null>)[s];
      if (!t || !old) continue;
      t.channel = old.channel; t.wrapS = old.wrapS; t.wrapT = old.wrapT; t.repeat.copy(old.repeat); t.offset.copy(old.offset); t.rotation = old.rotation;
      up.add(t);
      jobs.push(() => { (m as unknown as Record<string, Texture>)[s] = t; });
    }
  }
  await upload(up, gl);
  jobs.forEach((j) => j());
  if (seen()) develop(up, gl);
  return true;
}
