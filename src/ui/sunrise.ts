import { heroSun } from '../content/heroView';
import { isMinimal, isWeakDevice } from '../core/device';
import { SunriseGL, type SunState } from './sunriseGL';

/** The opening sun: worker + OffscreenCanvas where available, else on the page; without either, the CSS sun of #loader stays. */
export interface Sunrise {
  /** 0 = under the hills … 1 = up; `omega` = how eagerly (1/s) */
  aim(goal: number, omega: number): void;
  /** resolves when it is up, or after `ms` */
  up(ms: number): Promise<void>;
  /** centre and radius on screen once it is up (css px) */
  rect(): DOMRect;
  stop(): void;
}

export function createSunrise(canvas: HTMLCanvasElement): Sunrise {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const state = (): SunState => {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    return { w, h, dpr: Math.min(devicePixelRatio || 1, isWeakDevice() ? 1.25 : 1.5, Math.sqrt((isMinimal() ? 0.35e6 : isWeakDevice() ? 0.55e6 : 2.1e6) / (w * h))), ...heroSun(w, h) };
  };
  const show = (): void => canvas.classList.add('is-on');
  let isUp = (): void => {};
  const risen = new Promise<void>((r) => { isUp = r; });
  let api: { size(s: SunState): void; aim(g: number, w: number): void; stop(): void } = { size() {}, aim(g) { if (g === 1) isUp(); }, stop() {} };
  try {
    if (!still && typeof Worker === 'function' && 'transferControlToOffscreen' in canvas) {
      const w = new Worker(new URL('./sunrise.worker.ts', import.meta.url), { type: 'module' });
      const off = canvas.transferControlToOffscreen();
      w.postMessage({ canvas: off }, [off]);
      w.onmessage = (e: MessageEvent<string>) => { if (e.data === 'up') isUp(); else if (e.data === 'drawn') show(); else { canvas.hidden = true; isUp(); } };
      api = { size: (s) => w.postMessage({ size: s }), aim: (g, o) => w.postMessage({ aim: [g, o] }), stop: () => w.postMessage({ stop: true }) };
    } else {
      const gl = new SunriseGL(canvas, still, show);
      gl.onUp(isUp);
      api = { size: (s) => gl.resize(s), aim: (g, o) => { gl.aim(g, o); if (still && g === 1) isUp(); }, stop: () => gl.stop() };
    }
  } catch {
    canvas.hidden = true;
  }
  api.size(state());
  const onResize = (): void => api.size(state());
  addEventListener('resize', onResize);
  return {
    aim: (g, o) => api.aim(g, o),
    // a background tab draws no frames: never wait for long
    up: (ms) => Promise.race([risen, new Promise<void>((res) => setTimeout(res, ms))]),
    rect() { const s = state(); return new DOMRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); },
    stop() { removeEventListener('resize', onResize); api.stop(); canvas.remove(); },
  };
}
