import { isWeakDevice } from './device';

/**
 * Downloads. Everything the hero needs starts in the entry chunk, in parallel with the code (it used to go one file after another,
 * once three.js had run), and later modules collect the same promises. Geometry and volumes travel gzipped by us
 * (`*.z`, scripts/pack.mjs: 4.4 → 1.7 MB), whatever the host does with compression; without DecompressionStream, the plain file.
 */
const last = new Map<string, number>();
const jobs = new Map<string, Promise<ArrayBuffer | null>>();
/** every file ever asked for (a job is forgotten once taken) */
const asked = new Set<string>();
const PACKED = typeof DecompressionStream === 'function';
const packable = (url: string): boolean => PACKED && /\.(glb|bin)$/.test(url);

async function read(url: string, name: string): Promise<ArrayBuffer | null> {
  const r = await fetch(url);
  // SPA fallbacks answer with a page for missing files
  if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return null;
  const total = Number(r.headers.get('content-length') ?? 0);
  const gz = url.endsWith('.z');
  if (!r.body) return gz ? null : r.arrayBuffer();
  let got = 0;
  const counted = r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) { got += chunk.byteLength; if (total) last.set(name, Math.min(1, got / total)); c.enqueue(chunk); },
  }));
  const body = gz ? counted.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : counted;
  const b = await new Response(body).arrayBuffer();
  last.set(name, 1);
  return b;
}

/** the file's bytes (null if missing); a second call for the same file gets the same promise */
export function bytes(url: string): Promise<ArrayBuffer | null> {
  let j = jobs.get(url);
  asked.add(url);
  if (!j) {
    j = (async () => {
      if (packable(url)) { const b = await read(url + '.z', url).catch(() => null); if (b) return b; }
      return read(url, url).catch(() => null);
    })();
    jobs.set(url, j);
  }
  return j;
}

/** same, and forgets it: the buffer can be collected once used */
export async function take(url: string): Promise<ArrayBuffer | null> {
  const b = await bytes(url);
  jobs.delete(url);
  return b;
}

export async function json<T>(url: string): Promise<T | null> {
  const b = await take(url);
  try { return b && (JSON.parse(new TextDecoder().decode(b)) as T); } catch { return null; }
}

export const MODELS = { geo: '/models/exterior_geo.glb', tex: '/models/exterior_mat.glb', interior: '/models/interior.glb' };

// Pictures travel as AVIF (as WebP where the browser cannot read it): one 1 × 1 px picture tells.
const PROBE = 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAGQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAIW1kYXQSAAoFGAAGBCAyDhgACiiihAAAngWai7hA';
export const avif: Promise<boolean> = createImageBitmap(new Blob([Uint8Array.from(atob(PROBE), (c) => c.charCodeAt(0))], { type: 'image/avif' })).then((b) => { b.close(); return true; }, () => false);
export interface Pictures { ext: string; int: string; sky1k: string; sky: string | null; lamps: string; sun: string; fin: string }
/** which set depends on the tier, measured once the first paint is out (main.ts calls `tierKnown`) */
let tierKnown: () => void = () => {};
const measured = new Promise<void>((r) => { tierKnown = r; });
export { tierKnown };
export const pictures: Promise<Pictures> = Promise.all([avif, measured]).then(([ok]) => {
  const weak = isWeakDevice(), m = weak ? '_m' : '';
  const e = (ok ? '' : '_webp') + '.pack', t = '/textures/lm_';
  return { ext: `/models/tex_ext${m}${e}`, int: `/models/tex_int${m}${e}`, sky1k: `${t}sky_1k${e}`, sky: weak ? null : `${t}sky${e}`, lamps: `${t}lamps${weak ? '_1k' : ''}${e}`, sun: `${t}sun${weak ? '_1k' : ''}${e}`, fin: `/models/tex_fin${m}${e}` };
});

/** on its way before anyone needs it; a file already taken is not fetched again */
const ahead = (url: string): Promise<unknown> => jobs.get(url) ?? (asked.has(url) ? Promise.resolve() : bytes(url));

/** what the first frame needs */
const BOOT = [MODELS.geo, '/textures/lightmaps.json', '/textures/skyvis.json', '/textures/skyvis.bin', '/textures/pooldepth.json', '/textures/pooldepth.bin'];
/** size on the wire (MB), for the progress of the first wait */
const MB: Record<string, number> = { [MODELS.geo]: 1.41, '/textures/skyvis.bin': 0.23 };
export function startBoot(): void {
  const boot = BOOT.map(bytes); // the same on every tier: on the way while the GPU is measured
  void pictures.then((p) => {
    MB[p.sky1k] = 0.19;
    const first = [...boot, bytes(p.sky1k)];
    // …and the rest of the house right behind, one group after another so that a slow line gives each its whole width: the rooms (a film
    // that gets to the front door before them has to wait there: app.ts `gate`; their pack also holds the pictures both use,
    // tools/pack_textures.py), then the pictures of the garden (the house is a clay model until the descent anyway), then the full-size light.
    // On a line that is not slow the order shows nowhere.
    void Promise.all(first).then(() => {
      const rooms = [MODELS.interior, p.int, '/textures/lampvol.json', '/textures/lampvol.bin'].map(ahead);
      void Promise.all(rooms).then(() => {
        const garden = [MODELS.tex, p.ext].map(ahead);
        void Promise.all(garden).then(() => { for (const u of [p.sky, p.lamps, p.sun]) if (u) void ahead(u); });
      });
    });
  });
}
/** 0..1 of what the first frame needs */
export function bootRatio(): number {
  let s = 0, all = 0;
  for (const u in MB) { s += MB[u] * (last.get(u) ?? 0); all += MB[u]; }
  return s / all;
}
