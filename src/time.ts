import { content } from './content';
import { STOPS } from './tour';

/**
 * The hour of the day is the single driver of light and clock: stop space → minutes (times of the stops) → light space.
 * Light space = the authoring axis of the light samples (scene/villa.ts, `?tod=`): hero -0.2 … night 1, independent of
 * how many stops the tour has, so a stop can be added at any hour without touching the light.
 */
export const toMin = (t: string): number => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

type Pairs = readonly (readonly [number, number])[];
const interp = (keys: Pairs, x: number, a: 0 | 1, b: 0 | 1): number => {
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][a]) i++;
  const p = keys[i], q = keys[i + 1];
  const k = Math.min(1, Math.max(0, (x - p[a]) / (q[a] - p[a])));
  return p[b] + (q[b] - p[b]) * k;
};

const clock: Pairs = [[-1, toMin(content.hero.time)], ...content.stops.map((s, i) => [i, toMin(s.time)] as const)];
const light: Pairs = ([['06:40', -0.2], ['07:12', 0], ['10:30', 0.2], ['13:00', 0.4], ['17:45', 0.6], ['19:20', 0.8], ['21:40', 1]] as const)
  .map(([h, t]) => [toMin(h), t] as const);

/** minutes of the day at a stop-space position */
export const minutesAt = (s: number): number => interp(clock, Math.min(STOPS - 1, s), 0, 1);
/** light-space value of an hour (after 21:40 it stays night) */
export const lightAt = (min: number): number => interp(light, min, 0, 1);
/** inverse of lightAt (debug `?tod=`) */
export const minutesOfLight = (t: number): number => interp(light, t, 1, 0);
export const hhmm = (min: number): string => {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
