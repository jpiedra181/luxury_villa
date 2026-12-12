import Lenis from 'lenis';
import { gsap } from 'gsap';
import { TRACK_VH, STOPS, stopP, position, tauOf } from '../tour';
import { onView, view } from '../core/viewport';

export interface ScrollApi {
  progress: number;
  stopCount: number;
  /** page progress of position i (-1 = intro / hero, stopCount = closing form) */
  stopProgress(i: number): number;
  /** -1 in the intro, nearest stop, stopCount at the closing form */
  position(p: number): number;
  scrollToProgress(p: number, immediate?: boolean): void;
  scrollToStop(i: number): void;
  /** true once after an immediate jump (language switch, skip link): nothing to animate */
  jumped(): boolean;
  /** freeze page scroll (modal open) */
  lock(on: boolean): void;
  /** the film goes no further than p for now (null = free again: a jump that was cut short then goes on to where it was going) */
  limit(p: number | null): void;
  /** remove Lenis + the listeners (failed boot → static fallback scrolls natively) */
  destroy(): void;
}

export function createScroll(): ScrollApi {
  // touch screens: the page itself does not scroll (see createTouchScroll)
  if (matchMedia('(pointer: coarse)').matches && !new URLSearchParams(location.search).has('nativescroll')) return createTouchScroll();
  const track = document.getElementById('track') as HTMLElement;
  const n = STOPS;
  // in px of the stage: a phone's address bar must not move the film
  const layout = (): void => { track.style.height = `${Math.round((view.h * (TRACK_VH + 100)) / 100)}px`; };
  layout();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lenis: Lenis | null = null;
  if (!reduced) {
    lenis = new Lenis({ lerp: 0.11, smoothWheel: true, wheelMultiplier: 0.9, touchMultiplier: 1.4 });
    gsap.ticker.add((t) => lenis?.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  let jump = false;
  let max = 1;
  let cap = 1;
  let wanted: number | null = null; // where a jump was going when the limit cut it short
  const measure = (): void => { max = Math.max(1, track.offsetHeight - view.h); };
  measure();
  const maxScroll = (): number => max;
  const api: ScrollApi = {
    progress: 0,
    stopCount: n,
    stopProgress: stopP,
    position,
    jumped() { const j = jump; jump = false; return j; },
    scrollToProgress(p, immediate = false) {
      wanted = p > cap ? p : null;
      const to = Math.min(cap, Math.max(0, p));
      const y = to * maxScroll();
      // a jump plays the film between the two points, eased at both ends, never faster than is pleasant to watch
      const duration = Math.min(7, Math.max(1.4, Math.abs(tauOf(to) - tauOf(api.progress)) * 0.62));
      if (immediate) jump = true;
      if (lenis) lenis.scrollTo(y, { immediate, force: true, duration, easing: (x) => 0.5 - 0.5 * Math.cos(Math.PI * x) });
      else scrollTo({ top: y, behavior: 'auto' }); // reduced motion: cut, do not fly
    },
    scrollToStop(i) {
      api.scrollToProgress(stopP(Math.min(n, Math.max(-1, i))));
    },
    lock(on) {
      if (lenis) { if (on) lenis.stop(); else lenis.start(); }
      document.documentElement.style.overflow = on ? 'hidden' : '';
    },
    limit(p) {
      const was = cap, go = wanted;
      cap = p ?? 1;
      wanted = null;
      if (p === null && go !== null && api.progress > was - 0.002) api.scrollToProgress(go);
      else read();
    },
    destroy() {
      removeEventListener('scroll', read);
      lenis?.destroy();
      lenis = null;
      document.documentElement.style.overflow = '';
      track.style.height = '';
    },
  };

  const read = (): void => {
    let y = scrollY;
    if (y > cap * max) {
      // (half a pixel of slack before pushing the page back, none in what the film reads: it must stand still at the limit)
      if (y > cap * max + 0.5) {
        if (lenis) lenis.scrollTo(cap * max, { immediate: true, force: true });
        else scrollTo({ top: cap * max, behavior: 'auto' });
      }
      y = cap * max;
    }
    api.progress = Math.min(1, Math.max(0, y / max));
  };
  addEventListener('scroll', read, { passive: true });
  // a rotation keeps the visitor at the same point of the film
  onView(() => {
    const p = api.progress;
    layout();
    measure();
    lenis?.resize();
    api.scrollToProgress(p, true);
  });
  read();
  return api;
}

/**
 * Touch screens. Scrolling the page made the browser hide and show its address bar: the whole picture and its controls moved with it (a small
 * vertical jump at every swipe), and the scroll itself was sampled late. Here the page stays still: the finger moves the film directly, with the
 * fling of a native scroll (exponential slow-down), and the browser never resizes anything. Pinch zoom stays available.
 */
function createTouchScroll(): ScrollApi {
  const root = document.documentElement;
  root.toggleAttribute('data-virtual', true);
  const n = STOPS;
  /** scroll length (px): the same as the page had */
  const length = (): number => (view.h * TRACK_VH) / 100;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GAIN = 1.15, TAU = 0.36;
  let pos = 0, v = 0, locked = false, jump = false;
  let cap = 1;
  let wanted: number | null = null;
  let tween: { from: number; to: number; t: number; d: number } | null = null;
  let touch: { y: number; moved: boolean; trail: [number, number][] } | null = null;
  const set = (px: number): void => {
    const L = length(), end = L * cap;
    pos = Math.min(end, Math.max(0, px));
    if (pos === 0 || pos === end) v = 0;
    api.progress = pos / L;
  };
  const tick = (_t: number, dtMs: number): void => {
    const dt = Math.min(dtMs, 50) / 1000;
    if (tween) {
      tween.t = Math.min(tween.d, tween.t + dt);
      const k = tween.t / tween.d;
      set(tween.from + (tween.to - tween.from) * (0.5 - 0.5 * Math.cos(Math.PI * k)));
      if (k >= 1) tween = null;
    } else if (!touch && v) {
      set(pos + v * dt);
      v *= Math.exp(-dt / TAU);
      if (Math.abs(v) < 12) v = 0;
    }
  };
  gsap.ticker.add(tick);
  // what keeps its own gestures: the sun of the dial, form fields, open dialogs
  const own = (t: EventTarget | null): boolean => !!(t as HTMLElement | null)?.closest?.('.dial__sun, input, select, textarea, dialog');
  const start = (e: TouchEvent): void => {
    if (locked || e.touches.length > 1 || own(e.target)) { touch = null; return; }
    tween = null;
    v = 0;
    touch = { y: e.touches[0].clientY, moved: false, trail: [[performance.now(), e.touches[0].clientY]] };
  };
  const move = (e: TouchEvent): void => {
    if (!touch || e.touches.length > 1) return;
    const y = e.touches[0].clientY, now = performance.now();
    if (!touch.moved && Math.abs(y - touch.trail[0][1]) < 6) return;
    touch.moved = true;
    set(pos + (touch.y - y) * GAIN);
    touch.y = y;
    touch.trail.push([now, y]);
    while (touch.trail.length > 2 && now - touch.trail[0][0] > 100) touch.trail.shift();
  };
  const end = (): void => {
    if (!touch) return;
    const tr = touch.trail, a = tr[0], b = tr[tr.length - 1];
    if (touch.moved && b[0] - a[0] > 8 && performance.now() - b[0] < 80) v = ((a[1] - b[1]) / (b[0] - a[0])) * 1000 * GAIN;
    touch = null;
  };
  const wheel = (e: WheelEvent): void => { if (!locked && !own(e.target)) { tween = null; v = 0; set(pos + e.deltaY); } };
  addEventListener('touchstart', start, { passive: true });
  addEventListener('touchmove', move, { passive: true });
  addEventListener('touchend', end, { passive: true });
  addEventListener('touchcancel', end, { passive: true });
  addEventListener('wheel', wheel, { passive: true });

  const api: ScrollApi = {
    progress: 0,
    stopCount: n,
    stopProgress: stopP,
    position,
    jumped() { const j = jump; jump = false; return j; },
    scrollToProgress(p, immediate = false) {
      wanted = p > cap ? p : null;
      const to = Math.min(cap, Math.max(0, p)) * length();
      v = 0;
      if (immediate || reduced) { tween = null; jump = immediate; set(to); return; }
      tween = { from: pos, to, t: 0, d: Math.min(7, Math.max(1.4, Math.abs(tauOf(to / length()) - tauOf(api.progress)) * 0.62)) };
    },
    scrollToStop(i) { api.scrollToProgress(stopP(Math.min(n, Math.max(-1, i)))); },
    lock(on) { locked = on; if (on) { v = 0; touch = null; } },
    limit(p) {
      const was = cap, go = wanted;
      cap = p ?? 1;
      wanted = null;
      if (p === null && go !== null && api.progress > was - 0.002) api.scrollToProgress(go);
      else set(pos);
    },
    destroy() {
      gsap.ticker.remove(tick);
      for (const [t, f] of [['touchstart', start], ['touchmove', move], ['touchend', end], ['touchcancel', end], ['wheel', wheel]] as const) removeEventListener(t, f as EventListener);
      root.toggleAttribute('data-virtual', false);
    },
  };
  onView(() => { const p = api.progress; set(p * length()); });
  return api;
}
