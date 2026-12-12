import { BufferAttribute, BufferGeometry, DoubleSide, MathUtils, Mesh, MeshBasicMaterial, Vector3 } from 'three';

/**
 * "The wall signs its name": for one minute of the morning the sun writes a word on the south facade. The word is cut into
 * hundreds of slats floating between the sun and the wall at different distances: each one is the word's own piece pushed
 * back along the sun ray of that minute, so their shadows meet into letters then, and only then. They cast shadows
 * but are never drawn, and only exist around that time (and near the facade), so nothing else in the day is touched.
 */
export const SECRET_MINUTE = 9 * 60 + 26;
/** minutes around it in which the slats exist */
const SPAN = 42;
const TEXT = 'MERIDIANA';
/** lower band of the south facade: left end, baseline, plane, width (m) */
const AT = { x: 0.35, y: 3.74, z: 9.73, w: 5.6, h: 0.42 };
const CELL = 0.022;

export interface ShadowWords {
  mesh: Mesh;
  /** → true when the shadow map has to be drawn again */
  update(minute: number, camera: Vector3): boolean;
  /** 0…1 how closely the letters meet at this minute */
  focus(minute: number): number;
}

export function createShadowWords(sun: Vector3): ShadowWords {
  const W = Math.round(AT.w / CELL), H = Math.round(AT.h / CELL);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d') as CanvasRenderingContext2D;
  c.font = `700 ${Math.round(H * 1.32)}px "Inter Tight", system-ui, sans-serif`;
  c.textBaseline = 'alphabetic';
  // letter-spaced to the full width
  const widths = [...TEXT].map((l) => c.measureText(l).width);
  const gap = (W - widths.reduce((a, b) => a + b, 0)) / (TEXT.length - 1);
  let x = 0;
  [...TEXT].forEach((l, i) => { c.fillText(l, x, H - 1); x += widths[i] + gap; });
  const px = c.getImageData(0, 0, W, H).data;
  const on = (i: number, j: number): boolean => i < W && px[(j * W + i) * 4 + 3] > 120;

  let seed = 11;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pos: number[] = [], idx: number[] = [];
  const s = sun.clone().normalize();
  for (let j = 0; j < H; j += 2) {
    for (let i = 0; i < W; i++) {
      if (!on(i, j) && !on(i, j + 1)) continue;
      let e = i;
      const max = i + 3 + Math.floor(rnd() * 5); // short slats: the word falls apart finely
      while (e < max && (on(e, j) || on(e, j + 1))) e++;
      const d = 0.5 + rnd() * rnd() * 3.6; // metres towards the sun
      const x0 = AT.x + i * CELL - 0.003, x1 = AT.x + e * CELL + 0.003;
      const y1 = AT.y + (H - j) * CELL + 0.003, y0 = y1 - 2 * CELL - 0.006;
      const k = pos.length / 3;
      for (const [qx, qy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) pos.push(qx + s.x * d, qy + s.y * d, AT.z + s.z * d);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      i = e - 1;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  const mesh = new Mesh(g, new MeshBasicMaterial({ name: 'shadow words', colorWrite: false, depthWrite: false, side: DoubleSide, shadowSide: DoubleSide }));
  mesh.castShadow = true;
  mesh.visible = false;
  const focus = (m: number): number => 1 - MathUtils.smoothstep(Math.abs(m - SECRET_MINUTE), 1.2, 9);
  return {
    mesh, focus,
    update(minute, camera) {
      const show = Math.abs(minute - SECRET_MINUTE) < SPAN && camera.z > 8 && camera.y < 14;
      if (show === mesh.visible) return false;
      mesh.visible = show;
      return true;
    },
  };
}
