import type { Texture, WebGLRenderer } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { pictures, take } from './net';
import { createPacks, unpackUVs } from './packs';

export interface Assets {
  loadGLTF(url: string): Promise<GLTF | null>;
  /** lightmap pack (null if missing); `whole` = not compressed, at once */
  loadMap(url: string, quad?: boolean, whole?: boolean): Promise<Texture | null>;
  /** a further pack of pictures (named by id, not by a GLB) */
  addPack(url: string): void;
  picture(id: string): Promise<Texture | null>;
}

export function createAssets(gl: WebGLRenderer): Assets {
  const packs = createPacks(gl);
  // in this order: the interior's pack leaves out what the exterior has
  void pictures.then((p) => { packs.add(p.int); packs.add(p.ext); /* the rooms' pack holds what both use and arrives first (net.ts) */ });
  // geometry is decoded off the main thread
  MeshoptDecoder.useWorkers?.(Math.min(4, Math.max(1, (navigator.hardwareConcurrency ?? 4) - 2)));
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((p) => packs.plugin(p));
  return {
    async loadGLTF(url) {
      const b = await take(url);
      const g = b && (await gltf.parseAsync(b, ''));
      if (g?.scene) unpackUVs(g.scene);
      return g;
    },
    loadMap: (url, quad, whole) => packs.map(url, quad, whole),
    addPack: (url) => packs.add(url),
    picture: (id) => packs.get(id),
  };
}
