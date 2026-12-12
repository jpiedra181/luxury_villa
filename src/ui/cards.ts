import { content, locale } from '../content';
import type { Stop } from '../content/en';
import type { ScrollApi } from '../scroll/scroll';
import { hhmm, toMin } from '../time';
import { FINALE, INTRO } from '../tour';
import { createEnquiry } from './enquiry';
import { createColophon } from './colophon';

export interface Cards {
  /** -1 = none (intro) */
  setActive(i: number): void;
  setEdges(p: number): void;
  /** hour in the closing sentence */
  setHour(text: string): void;
  /** nearest stop · film seconds from it (the gesture of the stop whose copy is up builds on the way in and is whole at the stop) · minute of the day */
  setPhase(i: number, d: number, min: number): void;
  /** the hour of stop i across the whole screen, on the way in to it (at the front door for the living room): 0 … 1, −1 = none */
  setThreshold(i: number, k: number): void;
}

/**
 * KPI count-up: the leading number of a value ("2,400 m²", "1,5 m", "9 h 40") counts up when its card arrives,
 * formatted for the page language; times ("19:48") and words ("S–SE") stay as they are.
 * Screen readers get the final text (sr-only copy); the animated one is aria-hidden.
 */
const NUM = /^(\d[\d.,]*)(.*)$/;
const counted = (v: string): string => {
  const m = !v.includes(':') && v.match(NUM);
  return m ? `<span aria-hidden="true" data-count="${m[1]}" data-unit="${m[2]}">${v}</span>` : v;
};
const kpiValue = (v: string): string => (counted(v) === v ? v : `<span class="sr-only">${v}</span>${counted(v)}`);
function parseNum(raw: string): { value: number; decimals: number } {
  const dec = locale === 'es' ? ',' : '.';
  const clean = raw.split(dec === ',' ? '.' : ',').join(''); // drop thousands separators
  const [int, frac = ''] = clean.split(dec);
  return { value: parseFloat(`${int}.${frac}`), decimals: frac.length };
}

/** letters in masks, words kept whole: the title rises letter by letter (screen readers get the sentence) */
const split = (t: string): string => {
  let i = 0;
  return `<span class="sr-only">${t}</span><span aria-hidden="true">${t.split(' ').map((w) => `<u>${[...w].map((c) => `<i style="--i:${i++}"><b>${c}</b></i>`).join('')}</u>`).join(' ')}</span>`;
};

/**
 * One gesture per stop (docs/propuesta-grafica), drawn from its own sentence or figure, all of them decoration: the figures stay in the
 * <dl> for screen readers (hidden from sight where the gesture already shows them, `card--g`).
 */
const SUNSET_SPAN = 20; // "Twenty minutes."
const times = (n: number, html: string): string => Array.from({ length: n }, () => html).join('');
function gesture(s: Stop): string {
  const [a, b] = s.kpis;
  const g = (cls: string, html: string): string => `<div class="g g-${cls}" aria-hidden="true" style="--k:4">${html}</div>`;
  switch (s.id) {
    case 'arrival': return `<span class="g g-hour" aria-hidden="true" style="--k:1">${s.time}<i></i></span>`;
    case 'kitchen': return g('dim', `<span>${counted(a.value)}</span><i></i><em>${times(parseInt(b.value, 10) || 8, '<b></b>')}<small>${b.value} ${b.label.toLowerCase()}</small></em>`);
    case 'pool': return g('ruler', `<i></i><span>0</span><span>${a.value} · ${b.label} ${b.value}</span>`);
    case 'terrace': return /^[“"]/.test(s.title) ? `<span class="g g-quote" aria-hidden="true" style="--k:1">${s.title[0]}</span>` : '';
    case 'golden': return g('count', `<strong></strong><i></i><span>${hhmm(toMin(a.value) - SUNSET_SPAN)}</span><span>${a.label} ${a.value} · ${b.label} ${b.value}</span>`);
    case 'night': return g('lamps', `${times(parseInt(b.value, 10) || 12, '<b></b>')}<small><span>0</span> / ${b.value} ${b.label.toLowerCase()} · ${a.value}</small>`);
    case 'bedroom': return g('loop', `<span>${s.time}</span><i></i><span>${b.value} ↺</span>`);
    default: return '';
  }
}
const SHOWN_BY_GESTURE = /^(kitchen|pool|golden|night|bedroom)$/;
/** the rooms you walk into open through a dark sheet with their title cut out of it: the letters are windows (outdoors there is no wall to cut) */
export const VEILED = /^(living|kitchen|bedroom)$/;
/** where the sheet's title stands: away from the copy that follows it (the kitchen's copy is on the left, and its garden window on the right) */
const VEIL_SIDE: Record<string, 'middle' | 'end'> = { kitchen: 'end', bedroom: 'middle' };
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createCards(scroll: ScrollApi, lights: (on: boolean) => void, pickHour: (min: number) => void): Cards {
  const root = document.getElementById('cards') as HTMLElement;
  const hero = document.getElementById('hero') as HTMLElement;
  const finale = document.getElementById('finale') as HTMLElement;
  const veil = document.getElementById('veil') as unknown as SVGSVGElement | null;
  const marks = [...document.querySelectorAll<HTMLElement>('#overlay > .grid, #overlay > .mer')];
  const thr = document.getElementById('threshold');
  const { finale: f, stops } = content;

  // the hero's copy is in the page (src/page.html)
  hero.querySelector('.cue')?.addEventListener('click', () => scroll.scrollToStop(0));
  finale.innerHTML = `<div class="finale__head"><h2>${f.title}</h2><p>${f.body}</p></div>
    <div class="finale__form"></div>
    <div class="finale__intro"><button type="button" class="link" id="to-top">${f.cta}</button><button type="button" class="link" id="colophon">${content.colophon.link}</button><a class="link" href="?static">${f.about}</a><small>${f.legal}</small></div>`;
  finale.querySelector('#to-top')?.addEventListener('click', () => scroll.scrollToStop(-1));
  const colophon = createColophon((on) => scroll.lock(on));
  finale.querySelector('#colophon')?.addEventListener('click', () => colophon.open());
  const enquiry = createEnquiry(finale.querySelector('.finale__form') as HTMLElement, (on) => scroll.lock(on), { lights, pickHour });
  finale.inert = true;

  const of = String(stops.length).padStart(2, '0');
  root.innerHTML = stops
    .map(
      (s, i) => `<article class="card${SHOWN_BY_GESTURE.test(s.id) ? ' card--g' : ''}${VEILED.test(s.id) ? ' card--v' : ''}" data-id="${s.id}" aria-hidden="true">
        <p class="card__time" style="--k:0"><b aria-hidden="true">${String(i + 1).padStart(2, '0')}</b><i aria-hidden="true"> / ${of}</i> <time>${s.time}</time> <span>${s.name}</span></p>
        <h2>${split(s.title)}</h2><p style="--k:3">${s.body}</p>
        <dl style="--k:4">${s.kpis.map((k) => `<div><dt>${k.label}</dt><dd>${kpiValue(k.value)}</dd></div>`).join('')}</dl>
        ${gesture(s)}
      </article>`,
    )
    .join('');
  const cards = [...root.querySelectorAll<HTMLElement>('.card')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const lang = locale === 'es' ? 'es-ES' : 'en-GB'; // es-ES leaves 4-digit figures ungrouped (2400), as the copy does
  let current = -1;
  let raf = 0;

  // --- the rooms: the letters are windows. A dark sheet over the picture with the title cut out of it (an SVG mask: plain alpha, no
  // blend mode over the canvas). Laid out by hand: SVG text does not wrap. One sheet, set again for each room on the way to it.
  const living = stops.findIndex((s) => s.id === 'living');
  let veilI = -1;
  const layVeil = (i = veilI): void => {
    if (!veil || i < 0) return;
    veilI = i;
    const W = innerWidth, H = (document.getElementById('overlay') as HTMLElement).clientHeight || innerHeight;
    const pad = Math.max(16, Math.min(32, W * 0.04)), room = W - pad * 2 - (W > 1000 ? 224 : 0);
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    const words = stops[i].title.split(' ');
    let fs = Math.min(W * (W > 760 ? 0.124 : 0.2), H * 0.24), lines: string[] = []; // a phone has three lines to fill its width with
    // two lines (three on a phone), split where they come out most even; the size gives way until the widest fits
    const n = Math.min(words.length, W > 760 ? 2 : 3);
    for (let pass = 0; pass < 5; pass++) {
      ctx.font = `400 ${fs}px Fraunces, Georgia, serif`;
      const wide = (t: string): number => ctx.measureText(t).width * 0.975; // letter-spacing −0.025em
      let best = Infinity;
      for (let a = 1; a <= words.length - (n - 1); a++) for (let b = n > 2 ? a + 1 : words.length; b <= words.length - (n > 2 ? 1 : 0); b++) {
        const cut = [words.slice(0, a), words.slice(a, b), words.slice(b)].filter((l) => l.length).map((l) => l.join(' '));
        const w = Math.max(...cut.map(wide));
        if (w < best) { best = w; lines = cut; }
      }
      if (best <= room) break;
      fs *= Math.min(0.92, room / best);
    }
    const y0 = H * (W > 760 ? 0.45 : 0.34) - ((lines.length - 1) * fs * 0.98) / 2;
    const side = VEIL_SIDE[stops[i].id], x = side === 'middle' ? pad + room / 2 : side === 'end' ? pad + room : pad;
    const text = lines.map((l, n) => `<text x="${x.toFixed(1)}"${side ? ` text-anchor="${side}"` : ''} y="${(y0 + n * fs * 0.98 + fs * 0.32).toFixed(1)}">${l}</text>`).join('');
    veil.setAttribute('viewBox', `0 0 ${W} ${H}`);
    veil.innerHTML = `<defs><mask id="veil-m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><g fill="#000">${text}</g></mask></defs>
      <rect width="${W}" height="${H}" fill="#0c0a08" fill-opacity="0.84" mask="url(#veil-m)"/><g fill="#f7f4ee" fill-opacity="0.16" stroke="#f7f4ee" stroke-opacity="0.55">${text}</g>`; // a breath on the panes: the sentence reads over dark furniture too
    veil.style.fontSize = `${fs.toFixed(1)}px`;
  };
  layVeil(living);
  void document.fonts?.ready.then(() => layVeil());
  addEventListener('resize', () => layVeil());
  let veilK = 0;
  const setVeil = (i: number, k: number): void => {
    if (!veil) return;
    if (k > 0 && i !== veilI) { cards[veilI]?.style.removeProperty('--v'); layVeil(i); veilK = -1; }
    if ((Math.abs(k - veilK) < 0.02 && k !== 0 && k !== 1) || k === veilK) return;
    veilK = k;
    veil.style.opacity = k.toFixed(3);
    cards[veilI]?.style.setProperty('--v', k.toFixed(2));
  };

  // --- the hour of the stop ahead, across the whole screen: in outline first, filled from the middle as you get there
  // (at the front door, for the living room: filled only inside the opening)
  if (thr) thr.innerHTML = '<b></b><b></b>';
  let thrK = -1, thrI = -1;

  // the figures of each card and how each is written, read once, here, behind the loader: the first number format a page builds costs a
  // long frame (12 ms on a desktop, 50–70 on a phone), and it used to be built when the first card with figures came up, film moving
  const formats = new Map<number, Intl.NumberFormat>();
  const format = (decimals: number): Intl.NumberFormat => {
    let f = formats.get(decimals);
    if (!f) { f = new Intl.NumberFormat(lang, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); f.format(0); formats.set(decimals, f); }
    return f;
  };
  const figures = cards.map((card) => [...card.querySelectorAll<HTMLElement>('[data-count]')].map((el) => {
    const { value, decimals } = parseNum(el.dataset.count as string);
    return { el, value, f: format(decimals), unit: el.dataset.unit ?? '' };
  }));
  const countUp = (i: number): void => {
    cancelAnimationFrame(raf);
    const els = figures[i];
    if (!els.length) return;
    const write = (k: number) => els.forEach((n) => { n.el.textContent = n.f.format(n.value * k) + n.unit; });
    if (reduce.matches) { write(1); return; }
    const t0 = performance.now() + 380; // after the card's stagger reaches the figures
    write(0);
    const step = (now: number): void => {
      const x = Math.min(1, Math.max(0, (now - t0) / 1100));
      write(1 - Math.pow(1 - x, 4));
      if (x < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  // per stop: what the phase moves
  const lamps = [...root.querySelectorAll<HTMLElement>('.g-lamps b')], lampsN = root.querySelector<HTMLElement>('.g-lamps small span');
  const count = root.querySelector<HTMLElement>('.g-count strong'), countBox = root.querySelector<HTMLElement>('.g-count');
  const golden = stops.find((s) => s.id === 'golden');
  const sunset = golden ? toMin(golden.kpis[0].value) : 0;
  const gestures = cards.map((c) => c.querySelector<HTMLElement>('.g'));
  let lit = -1, lastD = NaN, lastM = NaN, lastLeft = '', lastB = '';

  return {
    setHour: (t) => enquiry.hour(t),
    setActive(i) {
      if (i === current) return;
      // direction-aware: going forward, the old card leaves upwards and the new one rises from below (and back)
      const fwd = i > current;
      const old = cards[current];
      if (old) {
        old.style.setProperty('--from', fwd ? '-1rem' : '1.5rem');
        old.classList.remove('is-active');
        old.setAttribute('aria-hidden', 'true');
      }
      const next = cards[i];
      if (next) {
        next.classList.add('no-tr');
        next.style.setProperty('--from', fwd ? '1.5rem' : '-1rem');
        void next.offsetWidth; // commit the start position before transitioning
        next.classList.remove('no-tr');
        next.classList.add('is-active');
        next.setAttribute('aria-hidden', 'false');
        countUp(i);
      }
      current = i;
      lastB = '';
      // the grid, the noon line and the composition of the page follow the stop (styles/main.css)
      for (const el of marks) { if (next) el.dataset.stop = stops[i].id; else delete el.dataset.stop; }
      lastD = NaN;
    },
    setPhase(i, d, min) {
      const q = Math.round(d * 40) / 40 + i * 1000, m = Math.round(min * 12) / 12;
      if (q === lastD && m === lastM) return;
      lastD = q; lastM = m;
      // the sheet comes over the room before its copy does, and is gone a moment before the stop
      setVeil(i, VEILED.test(stops[i].id) && !reduce.matches ? smooth(-2.9, -2.1, d) * (1 - smooth(-1.1, -0.15, d)) : 0);
      const card = cards[current];
      if (!card || i !== current) return;
      // 0 → 1 on the way in, whole a moment before the stop and from there on
      // (written on the gesture alone and only when it changes: on the card it restyled every letter of the title, every frame of a scroll)
      const build = reduce.matches ? 1 : smooth(-1.45, -0.15, d), bs = build.toFixed(2);
      if (bs !== lastB) { lastB = bs; gestures[current]?.style.setProperty('--b', bs); }
      const id = stops[current].id;
      if (id === 'night' && lamps.length) {
        const n = Math.round(build * lamps.length);
        if (n !== lit) { lit = n; lamps.forEach((l, k) => l.classList.toggle('on', k < n)); if (lampsN) lampsN.textContent = String(n); }
      } else if (id === 'golden' && count && countBox) {
        // the twenty minutes before the sun is gone, counted on the clock of the visit (scroll or the sundial)
        const left = Math.min(SUNSET_SPAN, Math.max(0, sunset - min));
        const text = content.ui.left.replace('{t}', `${String(Math.floor(left)).padStart(2, '0')}:${String(Math.floor((left % 1) * 60)).padStart(2, '0')}`);
        if (text !== lastLeft) { lastLeft = text; count.textContent = text; countBox.style.setProperty('--f', (1 - left / SUNSET_SPAN).toFixed(3)); }
      }
    },
    setThreshold(i, k) {
      if (!thr || (k < 0 && thrK < 0)) return;
      if (reduce.matches) k = -1; // a screen-wide flash is exactly what that setting asks not to see
      const q = k < 0 ? -1 : Math.round(k * 200) / 200;
      if (q >= 0 && i !== thrI) {
        thrI = i;
        for (const b of thr.children) b.textContent = stops[i].time;
        thr.classList.toggle('is-door', i === living);
        thrK = NaN;
      }
      if (q === thrK) return;
      thrK = q;
      thr.style.opacity = q < 0 ? '0' : (smooth(0, 0.2, q) * (1 - smooth(0.74, 1, q))).toFixed(3);
      if (q >= 0) thr.style.setProperty('--x', `${(50 * (1 - smooth(0.1, 0.62, q))).toFixed(2)}%`);
    },
    setEdges(p) {
      // hero lives in the intro hold; it leaves as soon as the camera starts its descent
      const heroOff = p > INTRO * 0.16;
      hero.classList.toggle('is-hidden', heroOff);
      hero.inert = heroOff;
      finale.classList.toggle('is-visible', p > FINALE);
      // off-screen finale: keep its form and buttons out of the tab order
      finale.inert = p <= FINALE;
      document.documentElement.toggleAttribute('data-finale', p > FINALE);
      root.classList.toggle('is-hidden', p > FINALE);
    },
  };
}
