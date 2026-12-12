import { SunriseGL, type SunState } from './sunriseGL';

/** the opening sun, off the main thread */
type Msg = { canvas: OffscreenCanvas } | { size: SunState } | { aim: [number, number] } | { stop: true };
let sun: SunriseGL | null = null;
self.onmessage = (e: MessageEvent<Msg>): void => {
  const m = e.data;
  if ('canvas' in m) { try { sun = new SunriseGL(m.canvas, false, () => self.postMessage('drawn')); sun.onUp(() => self.postMessage('up')); } catch { self.postMessage('fail'); } }
  else if ('size' in m) sun?.resize(m.size);
  else if ('aim' in m) sun?.aim(...m.aim);
  else { sun?.stop(); self.close(); }
};
