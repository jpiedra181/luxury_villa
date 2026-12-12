import { cameraKeys } from './camera';

/**
 * The sun of the first frame. The opening screen (ui/sunrise.ts) and the sky of the tour (scene/sky.ts, scene/villa.ts) draw the same
 * sun in the same place, so the villa appears around it without a cut.
 */
export const HERO_SUN = {
  /** degrees; azimuth from south, towards east */
  elev: 7, azim: 73,
  /** apparent radius (the real one is 0.27°: this is a telephoto sun) */
  radius: 7.6,
};

const RAD = Math.PI / 180;
/** Keys are framed for landscape; below aspect 1.2 the vertical fov opens (camera/rail.ts). */
export function portraitFov(fov: number, aspect: number): number {
  if (aspect >= 1.2) return fov;
  return (2 * Math.atan(Math.tan((fov * RAD) / 2) * Math.sqrt(1.2 / aspect))) / RAD;
}

type V = [number, number, number];
const norm = (v: V): V => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** where the hero camera sees it: centre, radius and horizon in px of a w × h screen (y downwards) */
export function heroSun(w: number, h: number): { x: number; y: number; r: number; horizon: number } {
  const k = cameraKeys[0], aspect = w / h, portrait = aspect < 1.2;
  const pos = (portrait && k.portrait?.pos) || k.pos, tgt = (portrait && k.portrait?.target) || k.target;
  const fov = portraitFov((portrait && k.portrait?.fov) || k.fov, aspect);
  const f = norm([tgt[0] - pos[0], tgt[1] - pos[1], tgt[2] - pos[2]]), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const el = HERO_SUN.elev * RAD, az = HERO_SUN.azim * RAD;
  const s: V = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  const px = h / 2 / Math.tan((fov * RAD) / 2);
  const z = dot(s, f);
  const flat = norm([f[0], 0, f[2]]);
  return {
    x: w / 2 + (dot(s, r) / z) * px, y: h / 2 - (dot(s, u) / z) * px, r: Math.tan(HERO_SUN.radius * RAD) * px,
    horizon: h / 2 - (dot(flat, u) / dot(flat, f)) * px,
  };
}
