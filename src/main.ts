import './styles/tokens.css';
import './styles/main.css';
import { content } from './content';
import { startBoot, tierKnown } from './core/net';
import { gpuName, hasWebGL2 } from './core/webgl';
import { benchLog, benchMs, getTier, gpuScore } from './core/device';
import { measureView } from './core/viewport';
import { createLoader } from './ui/loader';
import { showFallback } from './ui/fallback';

/**
 * Entry chunk: the opening sun, the copy, the downloads and the version without 3D. Everything the hero needs starts downloading here,
 * next to the lazy chunk with the tour (app.ts + three / postprocessing / GSAP / Lenis).
 * No WebGL 2, or a boot that fails (network, transcoder, GPU) → version without 3D (ui/fallback.ts). `?static` = the same, by choice.
 */
async function boot(): Promise<void> {
  if (new URLSearchParams(location.search).has('static')) { showFallback(null); return; }
  if (!hasWebGL2()) { showFallback(content.ui.nogl); return; }
  history.scrollRestoration = 'manual'; // a reload starts the day again
  measureView();
  startBoot();
  // the GPU is measured (core/device.ts, ~0.1 s on the main thread) once the page is painted, before the sunrise takes the GPU; the
  // downloads common to every tier are already on their way
  await new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
  getTier();
  performance.mark('tier');
  tierKnown();
  const loader = createLoader();
  let app: typeof import('./app') | undefined;
  try {
    app = await import('./app');
    await app.start(loader);
  } catch (err) {
    console.error(err);
    app?.stop();
    loader.stop();
    showFallback(content.ui.error);
  }
}

/** `?timing`: what the loading costs on this very device, on screen (for a phone without developer tools) */
function timing(): void {
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;left:6px;top:64px;z-index:99;margin:0;padding:6px 8px;font:11px/1.35 monospace;color:#fff;background:rgb(0 0 0/.72);border-radius:6px;pointer-events:none;white-space:pre';
  document.body.append(el);
  let frames = 0, last = performance.now(), fps = 0, worst = 0;
  const f = (now: number): void => { frames++; worst = Math.max(worst, now - last); last = now; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  setInterval(() => {
    const marks = performance.getEntriesByType('mark').map((m) => `${m.name} ${(m.startTime / 1000).toFixed(1)}s`).join('\n');
    const r = (window as unknown as { __r?: { scale: number; stats: { calls: number; tris: number } } }).__r;
    fps = frames * 2; frames = 0;
    el.textContent = `${getTier()}${gpuScore !== null ? ` (${gpuScore.toFixed(1)} in ${Math.round(benchMs)} ms)` : ''} · ${gpuName().slice(0, 34)}\ndpr ${devicePixelRatio} · ${innerWidth}×${innerHeight}\nbench ${benchLog.join(' ')}\n${fps} fps (raf) · worst ${Math.round(worst)} ms${r ? ` · scale ${r.scale.toFixed(2)} · ${r.stats.calls} calls · ${(r.stats.tris / 1e6).toFixed(2)} M tris` : ''}\n${marks}`;
    worst = 0;
  }, 500);
}
if (new URLSearchParams(location.search).has('timing')) timing();

void boot();
