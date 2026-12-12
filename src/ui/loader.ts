import { content } from '../content';
import { bootRatio } from '../core/net';
import { isWeakDevice } from '../core/device';
import { createSunrise } from './sunrise';

/**
 * The wait IS the sunrise. The sun starts to come up at the first paint (in a worker: ui/sunrise.ts), slowly while the house arrives, and
 * makes for its place as soon as the first picture is ready; the rest of the house comes in behind it meanwhile. Its height is a spring, so
 * the pace changes without a jolt. Then the picture dissolves into the 3D scene, where the same sun hangs in the same place.
 */
export interface Loader {
  /** steps besides the download (parse, compile): 0..1 */
  set(ratio: number): void;
  /** the first picture is on its way: the sun makes for its place */
  climb(): void;
  /** first picture ready: the sun gets there (`quick` = straight in). `rise` runs when it is up (start drawing), `reveal` as the picture opens
   *  (resolves once the loader is gone); `rest` = work still under way: the sun hangs there for it, a moment at most */
  done(on: { quick?: boolean; rest?: Promise<unknown>; rise?: () => void; reveal?: () => void }): Promise<void>;
  /** abort (no WebGL / failed boot): stop the animation and remove the loader */
  stop(): void;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** a piece of the big sun comes down to the sundial: it is the same sun, and now it is yours */
function flySun(s: HTMLElement, from: DOMRect, to: DOMRect): void {
  const at = (r: DOMRect, k: number, dy = 0): string => `translate(${r.left + r.width / 2}px, ${r.top + r.height / 2 + dy}px) scale(${k})`;
  document.documentElement.toggleAttribute('data-flying', true);
  const mid = { left: (from.left + to.left) / 2, top: (from.top + to.top) / 2 + innerHeight * 0.06, width: to.width, height: to.height } as DOMRect;
  s.animate([{ transform: at(from, 3.4), opacity: 0 }, { transform: at(from, 3), opacity: 1, offset: 0.2 }, { transform: at(mid, 1.8), offset: 0.6 }, { transform: at(to, 1), opacity: 1 }], { duration: 2200, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'both' })
    .finished.finally(() => { s.remove(); document.documentElement.toggleAttribute('data-flying', false); });
}

const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) await Promise.race([new Promise((r) => requestAnimationFrame(r)), wait(60)]); };

export function createLoader(): Loader {
  const el = document.getElementById('loader') as HTMLElement;
  // drawn from now on, all but invisible: what appears at the reveal is then already painted (its first paint cost a fifth of a second)
  const fly = document.createElement('i');
  fly.className = 'fly-sun';
  document.body.append(fly);
  const bar = el.querySelector('.ld__bar') as HTMLElement;
  const pct = el.querySelector('.ld__pct') as HTMLElement;
  const slow = el.querySelector('.ld__slow') as HTMLElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sun = createSunrise(el.querySelector('canvas') as HTMLCanvasElement);
  let steps = 0;
  let shown = 0;
  let spoken = -1;
  let last = performance.now();
  let raf = 0;
  let ended = false;
  let climbing = false;
  // `mid` / `low` load the whole visit before it opens (app.ts): a longer wait, the sun climbs with it and the way out shows later
  const long = isWeakDevice();
  let aimed = 0;
  const slowTimer = setTimeout(() => { slow.hidden = false; }, long ? 16000 : 9000);

  const tick = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const target = ended ? 1 : Math.min(0.99, bootRatio() * 0.6 + steps * 0.39);
    shown += (target - shown) * (1 - Math.exp(-dt * (ended ? 16 : 5)));
    if (ended && shown > 0.997) shown = 1;
    if (!ended && !climbing) sun.aim(0.16, 0.9); // dawn: the sky lights up
    else if (!ended && long && !reduce) {
      const g = 0.3 + 0.6 * steps;
      if (g - aimed > 0.01) { aimed = g; sun.aim(g, 1.2); }
    }
    bar.style.transform = `scaleX(${shown.toFixed(4)})`;
    const p = Math.floor(shown * 100);
    pct.textContent = `${p} %`;
    if (p >= spoken + 10) { spoken = p; bar.parentElement?.setAttribute('aria-valuenow', String(p)); }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  bar.parentElement?.setAttribute('aria-label', content.ui.loading);

  const end = (): void => { cancelAnimationFrame(raf); clearTimeout(slowTimer); sun.stop(); el.hidden = true; };
  return {
    set(ratio) { steps = Math.max(steps, Math.min(1, ratio)); },
    climb() { climbing = true; if (!reduce && !long) sun.aim(0.9, 1.8); },
    async done({ quick = false, rest, rise, reveal }) {
      ended = true;
      clearTimeout(slowTimer);
      slow.hidden = true;
      if (!quick && !reduce) {
        sun.aim(1, long ? 4 : 2.4); // `long`: it has been climbing all along, only the last stretch is left
        setTimeout(() => el.classList.add('is-up'), 300);
        await sun.up(6500);
        await Promise.race([rest, wait(1500)]);
      }
      rise?.();
      await frames(3);
      el.classList.add('is-out');
      document.documentElement.toggleAttribute('data-ready', true);
      reveal?.();
      const to = document.querySelector('.dial__sun i')?.getBoundingClientRect();
      if (!reduce && !quick && to) flySun(fly, sun.rect(), to);
      else fly.remove();
      await wait(reduce ? 300 : 1900);
      end();
    },
    stop: end,
  };
}
