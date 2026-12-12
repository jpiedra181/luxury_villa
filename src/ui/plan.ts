import { content } from '../content';
import { PLAN, type PlanRoom } from '../content/plan';
import { avif } from '../core/net';
import { isWeakDevice } from '../core/device';
import type { ScrollApi } from '../scroll/scroll';
import { hhmm } from '../time';
import { tauOf } from '../tour';

/**
 * The living plan. The house is the gnomon of its own sundial: the plan, cut from the 3D model at 1.3 m (scripts/plan-*.mjs), shows
 * where its shadow falls at the hour of the visit, where you are and how many hours of sun each room gets — rays against the scene's
 * own shadow casters, nothing drawn by hand.
 *   · between two stops it comes up by itself (a map is for when you are moving, and that is when the hour moves)
 *   · open (the button by the sundial; on small screens, the rooms sheet) it takes the place of the copy on the dark sheet of the rooms
 *   · at a stop, the sundial carries the hours of sun of that room (ui/sundial.ts)
 * The rooms list stays the navigation for keyboards and screen readers; the drawing is its picture.
 */
export interface Plan {
  /** each frame of the film: page progress · stop space · minute shown · leg under way (its destination stop; named a moment before the plan shows, −1 = none) and how much of the plan is up, 0…1 */
  update(p: number, s: number, min: number, leg: number, k: number): void;
  /** fetch and unpack the sun of the day (after everything else: the plan works without it, in line only) */
  load(): Promise<void>;
  toggle(): void;
  close(): void;
  /** the rooms sheet of small screens carries the plan */
  sheet(el: HTMLElement, open: boolean): void;
  /** hours of sun of a stop's room */
  room(stop: number): PlanRoom | undefined;
}

const [VX, VZ, VW, VH] = PLAN.view;
const SUN = PLAN.sun;
const END = SUN.from + SUN.count * SUN.step;
export const dur = (m: number): string => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
/** where a room's name stands when the middle of its outline is no place for it */
const LABEL: Record<string, [number, number]> = { terrace: [0.6, -5.3], golden: [2.2, -2.05], arrival: [0.3, 12.2] };

interface Sheet {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  rooms: Map<string, SVGPathElement>;
  you: HTMLElement;
  route: SVGPathElement | null;
  w: number; h: number;
  painted: number;
  img: ImageData | null;
}

export function createPlan(scroll: ScrollApi, hooks: { away(on: boolean): void; minute(): number; closeSheet(): void }): Plan {
  const { stops, plan: t } = content;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const name = (r: PlanRoom): string => (r.stop !== null ? stops[r.stop].name : t.extra[r.id] ?? r.id);
  const byStop = new Map(PLAN.rooms.filter((r) => r.stop !== null).map((r) => [r.stop as number, r]));
  const byId = new Map(PLAN.rooms.map((r) => [r.id, r]));
  const outline = (p: number[]): string => { let d = ''; for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]}`; return `${d}Z`; };
  const middle = (r: PlanRoom): [number, number] => { if (LABEL[r.id]) return LABEL[r.id]; let x = 0, z = 0; for (let i = 0; i < r.poly.length; i += 2) { x += r.poly[i]; z += r.poly[i + 1]; } return [x / (r.poly.length / 2), z / (r.poly.length / 2)]; };
  const spans = (r: PlanRoom): string => r.spans.filter(([a, b]) => b - a >= 30).map(([a, b]) => t.span.replace('{a}', hhmm(a)).replace('{b}', hhmm(b))).join(t.join);

  // ---------- one sheet: the sun underneath (a canvas the size of a sun frame), the drawing over it, the walker on top
  const sheets: Sheet[] = [];
  function draw(size: 's' | 'l'): Sheet {
    const el = document.createElement('div');
    el.className = `map map--${size}`;
    const big = size === 'l';
    const more = big ? `<path class="map__faint" d="${PLAN.paving}"/><path class="map__trunks" d="${PLAN.trunks}"/><path class="map__faint" d="${PLAN.rugs}"/><path class="map__furn" d="${PLAN.furniture}"/>` : '';
    const rooms = PLAN.rooms.filter((r) => big || r.stop !== null).map((r) => `<path class="map__room" data-room="${r.id}" d="${outline(r.poly)}"/>`).join('');
    const names = big ? PLAN.rooms.map((r) => { const [x, z] = middle(r); return `<text x="${x}" y="${z + 0.2}">${name(r)}</text>`; }).join('') : '';
    const nx = VX + VW - 1.6, nz = VZ + 2.6;
    el.innerHTML = `<canvas width="2" height="2"></canvas>
      <svg viewBox="${VX} ${VZ} ${VW} ${VH}" aria-hidden="true">${more}<path class="map__water" d="${PLAN.water}"/>${rooms}
        <path class="map__glass" d="${PLAN.glass}"/>${big ? `<path class="map__solid map__frames" d="${PLAN.frames}"/>` : ''}<path class="map__solid" d="${PLAN.fins}"/><path class="map__solid" d="${PLAN.walls}"/>
        <path class="map__above" d="${PLAN.above}"/><path class="map__route" d=""/>${names}
        ${big ? `<path class="map__north" d="M${nx} ${nz}v-1.7m-0.35 0.5l0.35 -0.5l0.35 0.5"/><text x="${nx}" y="${nz + 0.8}">N</text>` : ''}
      </svg><i class="map__you"></i>`;
    const s: Sheet = {
      el, canvas: el.querySelector('canvas') as HTMLCanvasElement, you: el.querySelector('.map__you') as HTMLElement, route: el.querySelector('.map__route'),
      rooms: new Map([...el.querySelectorAll<SVGPathElement>('.map__room')].map((p) => [p.dataset.room as string, p])), w: 0, h: 0, painted: -1, img: null,
    };
    if (frames) el.classList.add('has-sun');
    // the walker is placed in pixels: again whenever the sheet gets its size (the film may be standing still)
    new ResizeObserver(() => { s.w = el.clientWidth; s.h = el.clientHeight; if (!s.w) return; if (s === large) { if (isOpen) refresh(true); } else { place(s, stopNow); sShown = stopNow; } }).observe(el);
    sheets.push(s);
    return s;
  }

  // ---------- the sun: two neighbouring frames of the day mixed cell by cell into the alpha of one amber picture
  let frames: Uint8Array | null = null, fw = 0, fh = 0;
  function paint(s: Sheet, min: number): void {
    if (!frames) return;
    const q = Math.round(min * 2) / 2;
    if (q === s.painted) return;
    s.painted = q;
    const ctx = s.canvas.getContext('2d');
    if (!ctx) return;
    if (!s.img) {
      s.canvas.width = fw; s.canvas.height = fh;
      s.img = ctx.createImageData(fw, fh);
      const d = s.img.data;
      for (let i = 0; i < d.length; i += 4) { d[i] = 240; d[i + 1] = 168; d[i + 2] = 80; }
    }
    const d = s.img.data, n = fw * fh;
    // before first light and after sunset there is none; the last frame fades into the night over one step
    const x = (q - SUN.from) / SUN.step, i = Math.floor(x), k = x - i;
    if (x < 0 || i >= SUN.count) { for (let j = 0; j < n; j++) d[j * 4 + 3] = 0; }
    else {
      const a = i * n, b = i + 1 < SUN.count ? (i + 1) * n : -1;
      if (b < 0) for (let j = 0; j < n; j++) d[j * 4 + 3] = frames[a + j] * (1 - k);
      else for (let j = 0; j < n; j++) { const u = frames[a + j]; d[j * 4 + 3] = u + (frames[b + j] - u) * k; }
    }
    ctx.putImageData(s.img, 0, 0);
  }

  // ---------- the walker: where the film's camera stands, and where it looks
  const route = PLAN.route;
  let placed = NaN;
  function place(s: Sheet, stop: number): void {
    let lo = 0, hi = route.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (route[m][0] <= stop) lo = m; else hi = m; }
    const a = route[lo], b = route[hi], k = Math.min(1, Math.max(0, (stop - a[0]) / (b[0] - a[0] || 1)));
    const x = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k;
    let da = b[3] - a[3]; if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
    const u = (x - VX) / VW, v = (z - VZ) / VH, on = u > 0.01 && u < 0.99 && v > 0.01 && v < 0.99;
    s.you.style.opacity = on ? '1' : '0';
    if (on) s.you.style.transform = `translate(${(u * s.w).toFixed(1)}px, ${(v * s.h).toFixed(1)}px) rotate(${(a[3] + da * k).toFixed(2)}rad)`;
  }
  const legPath = (to: number): string => { let d = ''; for (const r of route) if (r[0] >= to - 1 - 1e-6 && r[0] <= to + 1e-6) d += `${d ? 'L' : 'M'}${r[1]} ${r[2]}`; return d; };

  // ---------- between two stops: the plan of the walk
  const box = document.getElementById('plan') as HTMLElement;
  const cap = document.createElement('p');
  cap.className = 'plan__cap';
  const small = draw('s');
  box.append(cap, small.el);
  let legShown = -1, kShown = 0, sShown = NaN, minShown = NaN, armed = false, ready = false;
  const two = (n: number): string => String(n).padStart(2, '0');
  const setLeg = (to: number): void => {
    legShown = to;
    cap.textContent = `${two(to)} → ${two(to + 1)} · ${stops[to - 1].name} → ${stops[to].name}`;
    small.route?.setAttribute('d', legPath(to));
    for (const [id, p] of small.rooms) p.classList.toggle('is-on', byId.get(id)?.stop === to);
  };
  box.addEventListener('click', (e) => {
    const r = byId.get((e.target as HTMLElement).dataset?.room ?? '');
    if (r && r.stop !== null) scroll.scrollToStop(r.stop); else open();
  });

  // ---------- open: the plan in the place of the copy
  const atlas = document.getElementById('atlas') as HTMLElement;
  const wide = matchMedia('(min-width: 1001px) and (min-height: 561px)');
  let large: Sheet | null = null;
  let isOpen = false, inSheet = false, picked: PlanRoom | null = null, openTau = 0;
  const info = { idx: atlas.querySelector('.atlas__idx') as HTMLElement, h: atlas.querySelector('h2') as HTMLElement, txt: atlas.querySelector('.atlas__txt') as HTMLElement, go: atlas.querySelector('.atlas__go') as HTMLButtonElement };
  const toggles = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.dial__plan')];
  const big = (): Sheet => {
    if (large) return large;
    large = draw('l');
    large.el.addEventListener('pointerover', (e) => { const r = byId.get((e.target as HTMLElement).dataset?.room ?? ''); if (r && !inSheet) pick(r); });
    large.el.addEventListener('click', (e) => {
      const r = byId.get((e.target as HTMLElement).dataset?.room ?? '');
      if (!r) return;
      if (r.stop !== null && (inSheet || picked === r)) go(r); else pick(r);
    });
    return large;
  };
  function pick(r: PlanRoom | null): void {
    picked = r;
    for (const [id, p] of large?.rooms ?? []) p.classList.toggle('is-on', id === r?.id);
    for (const row of bands) row.el.classList.toggle('is-on', r !== null && row.stop === r.stop);
    info.idx.textContent = r ? `${r.stop !== null ? `${two(r.stop + 1)} / ${two(stops.length)} · ${stops[r.stop].time} · ` : ''}${name(r)}` : t.label;
    info.h.textContent = r ? (r.minutes ? t.sun.replace('{t}', dur(r.minutes)) : t.none) : t.pick;
    info.txt.textContent = r ? `${r.minutes ? `${t.when.replace('{spans}', spans(r))} ` : ''}${t.note}` : t.note;
    info.go.hidden = !r || r.stop === null;
  }
  function go(r: PlanRoom): void {
    if (inSheet) hooks.closeSheet(); else close();
    if (r.stop !== null) scroll.scrollToStop(r.stop);
  }
  info.go.addEventListener('click', () => { if (picked) go(picked); });
  atlas.querySelector('.atlas__close')?.addEventListener('click', () => close());
  atlas.addEventListener('click', (e) => { if (e.target === atlas) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen && !inSheet) { close(); toggles()[0]?.focus({ preventScroll: true }); } });

  // the rooms list (and the sheet of small screens): each room's sun through the day on one axis, and the hour as a line across them all
  interface Band { el: HTMLElement; stop: number }
  const bands: Band[] = [];
  const dayX = (m: number): number => ((m - SUN.from) / (END - SUN.from)) * 100;
  const bandHtml = (r: PlanRoom | undefined): string => (r
    ? `<span class="rooms__sun"><small>${dur(r.minutes)}</small><i>${r.spans.map(([a, b]) => `<b style="left:${dayX(a).toFixed(1)}%;width:${Math.max(1.2, dayX(b) - dayX(a)).toFixed(1)}%"></b>`).join('')}</i></span><span class="sr-only">, ${t.sun.replace('{t}', dur(r.minutes))}</span>`
    : '<span class="rooms__sun rooms__sun--none"><small></small><i></i></span>');
  const decorate = (root: ParentNode): void => {
    for (const item of root.querySelectorAll<HTMLElement>('.rooms__item[data-i]')) {
      const i = Number(item.dataset.i);
      if (i >= stops.length || item.querySelector('.rooms__sun')) continue;
      item.insertAdjacentHTML('beforeend', bandHtml(byStop.get(i)));
      bands.push({ el: item, stop: i });
      if (byStop.has(i)) item.addEventListener('pointerenter', () => { if (isOpen && !inSheet) pick(byStop.get(i) as PlanRoom); });
      if (byStop.has(i)) item.addEventListener('focus', () => { if (isOpen && !inSheet) pick(byStop.get(i) as PlanRoom); });
    }
  };
  const list = document.querySelector('.rooms__list') as HTMLElement | null;
  const nav = document.getElementById('rooms') as HTMLElement;
  const cursor = document.createElement('i');
  cursor.className = 'rooms__cursor';
  if (list) { decorate(list); list.append(cursor); list.addEventListener('click', () => close()); }
  let axis: [number, number] = [0, 0];
  const measure = (): void => {
    const b = list?.querySelector<HTMLElement>('.rooms__sun i');
    if (!b || !list) return;
    const r = b.getBoundingClientRect(), l = list.getBoundingClientRect();
    axis = [r.left - l.left, r.width];
  };
  const setCursor = (min: number): void => {
    const k = (Math.min(END, Math.max(SUN.from, min)) - SUN.from) / (END - SUN.from);
    cursor.style.transform = `translateX(${(axis[0] + axis[1] * k).toFixed(1)}px)`;
    cursor.style.opacity = min < SUN.from - 1 || min > END + 1 ? '0.35' : '1';
  };

  function open(): void {
    if (isOpen) return;
    if (!wide.matches) { document.querySelector<HTMLButtonElement>('.rooms__now')?.click(); return; } // small screens: the rooms sheet is the plan
    isOpen = true; inSheet = false;
    const s = big();
    (atlas.querySelector('.atlas__map') as HTMLElement).append(s.el);
    atlas.hidden = false;
    void atlas.offsetWidth;
    atlas.classList.add('is-on');
    nav.classList.add('is-plan');
    box.classList.add('is-away'); // the plan of the walk, if it was up: this one is the same sheet, larger
    hooks.away(true);
    for (const b of toggles()) { b.setAttribute('aria-expanded', 'true'); (b.querySelector('span') as HTMLElement).textContent = t.close; }
    openTau = tauOf(scroll.progress);
    pick(byStop.get(scroll.position(scroll.progress)) ?? null);
    requestAnimationFrame(() => { measure(); refresh(true); });
  }
  function close(): void {
    if (!isOpen || inSheet) return;
    isOpen = false;
    atlas.classList.remove('is-on');
    nav.classList.remove('is-plan');
    box.classList.remove('is-away');
    hooks.away(false);
    for (const b of toggles()) { b.setAttribute('aria-expanded', 'false'); (b.querySelector('span') as HTMLElement).textContent = t.open; }
    setTimeout(() => { if (!isOpen) atlas.hidden = true; }, reduce ? 0 : 500);
  }
  addEventListener('resize', () => { if (isOpen && !inSheet) { if (!wide.matches) close(); else requestAnimationFrame(() => { measure(); refresh(true); }); } });

  /** the open plan follows the hour and the place */
  let stopNow = -1;
  function refresh(force = false): void {
    if (!large) return;
    const min = hooks.minute();
    paint(large, min);
    if (force) placed = NaN;
    if (stopNow !== placed) { placed = stopNow; place(large, stopNow); }
    if (!inSheet) setCursor(min);
  }

  return {
    room: (stop) => byStop.get(stop),
    toggle() { if (isOpen && !inSheet) close(); else open(); },
    close,
    sheet(el, on) {
      inSheet = on; isOpen = on;
      hooks.away(on); // on a tablet the sheet is narrower than the screen: no copy peeping out at its sides
      if (!on) return;
      decorate(el);
      let slot = el.querySelector<HTMLElement>('.sheet__map');
      if (!slot) { slot = document.createElement('div'); slot.className = 'sheet__map'; el.prepend(slot); }
      slot.append(big().el);
      pick(null);
      for (const [id, p] of big().rooms) p.classList.toggle('is-on', byId.get(id)?.stop === scroll.position(scroll.progress));
      requestAnimationFrame(() => refresh(true));
    },
    update(p, s, min, leg, k) {
      stopNow = s;
      // between stops
      const q = reduce ? (k > 0.5 ? 1 : 0) : Math.round(k * 50) / 50;
      // made ready over two frames while the copy of the stop is still up (its leg, its layer, its sun), so coming in costs nothing
      if ((leg > 0) !== armed) {
        armed = leg > 0; ready = false;
        if (armed && leg !== legShown) setLeg(leg);
        box.classList.toggle('is-on', armed);
        box.style.opacity = armed ? '0.001' : '0';
      } else if (armed && !ready) { ready = true; if (leg !== legShown) setLeg(leg); minShown = min; paint(small, min); sShown = s; place(small, s); }
      if (q !== kShown) {
        if ((q > 0.5) !== (kShown > 0.5)) box.classList.toggle('is-up', q > 0.5);
        kShown = q;
        box.style.opacity = Math.max(armed ? 0.001 : 0, q).toFixed(3);
        box.style.transform = q < 1 ? `translateY(${((1 - q) * 14).toFixed(1)}px)` : '';
      }
      if (q > 0) {
        if (!(Math.abs(min - minShown) < 0.5)) { minShown = min; paint(small, min); } // (also the first time: NaN)
        if (s !== sShown) { sShown = s; place(small, s); }
      }
      // open: scrolling on takes the film back
      if (isOpen) {
        if (!inSheet && Math.abs(tauOf(p) - openTau) > 0.9) close();
        else refresh();
      }
    },
    load() {
      const [w, h] = SUN.sizes[isWeakDevice() ? 1 : 0];
      return avif.then((ok) => new Promise<void>((res) => {
        const done = (px: Uint8Array | null): void => {
          if (px) { frames = px; fw = w; fh = h; for (const s of sheets) { s.painted = -1; s.el.classList.add('has-sun'); } minShown = NaN; if (isOpen) refresh(true); }
          res();
        };
        try {
          const wk = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module' });
          wk.onmessage = (e: MessageEvent<Uint8Array | null>) => done(e.data);
          wk.onerror = () => done(null);
          wk.postMessage({ url: new URL(`/plan/sun_${w}.${ok ? 'avif' : 'webp'}`, location.href).href, w, h, cols: SUN.cols, count: SUN.count });
        } catch { done(null); }
      }));
    },
  };
}

/** the house as the button's mark: its real walls */
export const planIcon = (): string => `<svg viewBox="-9.6 -13.4 25.6 25.6" aria-hidden="true"><path d="${PLAN.walls}"/></svg>`;
