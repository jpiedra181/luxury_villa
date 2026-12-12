/**
 * Size of the picture. On phones the address bar comes and goes while scrolling and each time the window "resizes": reacting to
 * that meant reallocating every buffer in mid-scroll. The stage is as tall as the largest viewport (100lvh), and on touch
 * screens only a change of width (rotation, split screen) counts.
 */
export const view = { w: innerWidth, h: innerHeight };
const touch = matchMedia('(pointer: coarse)').matches;
const subs: (() => void)[] = [];

function measure(): boolean {
  const el = document.getElementById('stage');
  const w = el?.clientWidth || innerWidth, h = el?.clientHeight || innerHeight;
  const changed = w !== view.w || (touch ? Math.abs(h - view.h) > 160 : h !== view.h);
  if (changed) { view.w = w; view.h = h; }
  return changed;
}

let timer = 0;
addEventListener('resize', () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => { if (measure()) subs.forEach((f) => f()); }, 100);
});
export const onView = (fn: () => void): void => { subs.push(fn); };
/** first measure, once the styles are in */
export const measureView = (): void => void measure();
