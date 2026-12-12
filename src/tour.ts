import { content } from './content';
import { film } from './camera/path';

/**
 * Tour layout. The page scroll scrubs the film (camera/path.ts): progress p ∈ [0, 1] ↔ film time τ, linear. After the last
 * stop the film rests for TAIL seconds while the closing form (finale) comes in.
 * Stop space `s` (doors, clock): hero −1, stop i at i, linear in τ in between.
 */
export const STOPS = content.stops.length;
const TAIL = 5;
const LENGTH = film.total + TAIL;
/** scroll length of one film second, vh */
export const VH_PER_SECOND = 12.5;
export const TRACK_VH = LENGTH * VH_PER_SECOND;
/** page progress where stop 0 is reached */
export const INTRO = film.stops[1] / LENGTH;
/** the closing form is on screen past this progress */
export const FINALE = (film.total + TAIL * 0.42) / LENGTH;

/** film time of a page progress */
export const tauOf = (p: number): number => Math.min(1, Math.max(0, p)) * LENGTH;
/** page progress of position i (-1 = intro, STOPS = closing form) */
export const stopP = (i: number): number => (i >= STOPS ? 1 : film.stops[Math.max(-1, i) + 1] / LENGTH);
/** stop space of a page progress */
export function travel(p: number): number {
  const t = tauOf(p), k = film.stops;
  if (t >= k[STOPS]) return STOPS - 1;
  let i = 0;
  while (i < STOPS - 1 && t > k[i + 1]) i++;
  return i + (t - k[i]) / (k[i + 1] - k[i]) - 1;
}
/** inverse of travel (authoring scripts) */
export function tauAt(s: number): number {
  const x = Math.min(STOPS, Math.max(0, s + 1)), i = Math.min(STOPS - 1, Math.floor(x));
  return film.stops[i] + (film.stops[i + 1] - film.stops[i]) * (x - i);
}
/** -1 while in the intro, else the nearest stop */
export const activeStop = (p: number): number => Math.round(travel(p));
/** navigation position: like activeStop, plus STOPS once the closing form is up */
export const position = (p: number): number => (p > FINALE ? STOPS : activeStop(p));
/** stop whose copy is on screen (-1 = none: travelling): within a few film seconds of it */
export function cardStop(p: number): number {
  const i = activeStop(p);
  if (i < 0 || p > FINALE) return -1;
  const d = tauOf(p) - film.stops[i + 1];
  return d > -1.7 && (d < 2.2 || i === STOPS - 1) ? i : -1;
}
/** stop space of a stop id (hero = -1) */
export const stopIndex = (id: string): number => (id === 'hero' ? -1 : content.stops.findIndex((s) => s.id === id));
