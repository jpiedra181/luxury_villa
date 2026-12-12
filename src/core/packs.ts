import { BufferAttribute, ClampToEdgeWrapping, Mesh, MirroredRepeatWrapping, RepeatWrapping, type BufferGeometry, type Object3D, type Texture, type WebGLRenderer, type Wrapping } from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { take } from './net';
import { createGpuTex, type Kind } from './gpuTex';

/** A pack (tools/pack_textures.py): uint32 header length, JSON header, pictures one after another. */
interface Entry { id: string; w: number; h: number; k: Kind; o: number; n: number }
interface Pack { entries: Entry[]; blob(e: Entry): Blob }

async function open(url: string): Promise<Pack | null> {
  const b = await take(url);
  if (!b || b.byteLength < 8) return null;
  const n = new DataView(b).getUint32(0, true);
  const entries = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Entry[];
  return { entries, blob: (e) => new Blob([new Uint8Array(b, 4 + n + e.o, e.n)], { type: url.includes('_webp') ? 'image/webp' : 'image/avif' }) };
}
const decode = (b: Blob): Promise<ImageBitmap> => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

export interface Packs {
  /** makes a group of pictures available to the GLBs that name them */
  add(url: string): void;
  /** a lightmap (tiles; `quad` = four grey quadrants → four channels) */
  map(url: string, quad?: boolean, whole?: boolean): Promise<Texture | null>;
  plugin(parser: GLTFParser): GLTFLoaderPlugin;
  /** a picture of the packs by id (scene/finishes.ts); shared GPU texture: clone it for your own sampler */
  get(id: string): Promise<Texture | null>;
}

const WRAP: Record<number, Wrapping> = { 33071: ClampToEdgeWrapping, 33648: MirroredRepeatWrapping, 10497: RepeatWrapping };

export function createPacks(renderer: WebGLRenderer): Packs {
  const gpu = createGpuTex(renderer);
  // opened when a picture is first asked for, not when named: asking is what starts a download that core/net.ts has not started yet, and
  // both packs used to set off with the page, 4.3 MB sharing the line with the 2 MB of the first picture (I5: the visit opened ~4 s
  // later than it could on 4 Mbps)
  const groups: (() => Promise<Pack | null>)[] = [];
  const made = new Map<string, Promise<Texture | null>>();
  // Under the sunrise every picture is compressed as it arrives, all at once. Once the visit is open (a slow line: the garden's pictures get
  // there while the film moves) they go one at a time with a frame in between: thirty at once was a frame of 350 ms.
  let line: Promise<unknown> = Promise.resolve();
  const compress = (bmp: ImageBitmap, k: Kind, alpha: boolean): Promise<Texture> => {
    if (!document.documentElement.hasAttribute('data-ready')) return gpu.image(bmp, k, alpha);
    const t = line.then(() => new Promise((res) => requestAnimationFrame(res))).then(() => gpu.image(bmp, k, alpha));
    line = t.catch(() => {});
    return t;
  };
  const find = async (id: string): Promise<Texture | null> => {
    for (const g of groups) {
      const p = await g(), e = p?.entries.find((x) => x.id === id);
      if (p && e) {
        const b = p.blob(e);
        const bmp = await decode(b);
        return compress(bmp, e.k, (e as Entry & { a?: number }).a === 1);
      }
    }
    return null;
  };
  const picture = (id: string): Promise<Texture | null> => {
    let t = made.get(id);
    if (!t) made.set(id, (t = find(id)));
    return t;
  };
  return {
    add(url) { let p: Promise<Pack | null> | undefined; groups.push(() => (p ??= open(url))); },
    get: picture,
    async map(url, quad = false, whole = false) {
      const p = await open(url);
      return p && gpu.map(await Promise.all(p.entries.map((e) => decode(p.blob(e)))), quad, whole);
    },
    plugin(parser) {
      return {
        name: 'villa-packs',
        // `extras.img` on a texture names a picture of the packs
        loadTexture(index: number): Promise<Texture> | null {
          const def = parser.json.textures[index] as { extras?: { img?: string }; sampler?: number };
          const id = def.extras?.img;
          if (!id) return null;
          return picture(id).then((src) => {
            if (!src) throw new Error(`picture ${id} missing`);
            const t = src.clone(); // same GPU texture (shared source), its own sampler and colour space
            const s = (parser.json.samplers ?? [])[def.sampler ?? -1] ?? {};
            t.wrapS = WRAP[s.wrapS] ?? RepeatWrapping;
            t.wrapT = WRAP[s.wrapT] ?? RepeatWrapping;
            t.needsUpdate = true;
            parser.associations.set(t, { textures: index });
            return t;
          });
        },
      } as unknown as GLTFLoaderPlugin;
    },
  };
}

/** tiled UVs travel as int16 (scripts/slim.mjs): back to floats, once per geometry */
export function unpackUVs(root: Object3D): void {
  const done = new Set<BufferGeometry>();
  root.traverse((o) => {
    if (!(o instanceof Mesh) || done.has(o.geometry)) return;
    const g = o.geometry as BufferGeometry, k = (g.userData as { uv?: number }).uv, a = g.getAttribute('uv');
    done.add(g);
    if (!k || !a) return;
    const out = new Float32Array(a.count * 2);
    for (let i = 0; i < a.count; i++) { out[i * 2] = a.getX(i) * k; out[i * 2 + 1] = a.getY(i) * k; }
    g.setAttribute('uv', new BufferAttribute(out, 2));
  });
}
