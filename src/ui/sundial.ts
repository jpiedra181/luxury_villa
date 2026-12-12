import { gsap } from 'gsap';
import { content } from '../content';
import type { ScrollApi } from '../scroll/scroll';
import { hhmm, lightAt, minutesAt, toMin } from '../time';
import { stopP, tauOf } from '../tour';
import { dur, planIcon } from './plan';

/**
 * The sundial: one thing only, the hour of the day. The sun travels its arc as the tour advances; it can be taken by hand (drag, tap on
 * the arc, arrow keys) and the light of the villa follows, wherever the camera is; scrolling on, or "back to", returns it to the
 * tour. "Watch the day go by" runs dawn → night from the current point of view. Rooms are chosen elsewhere (ui/rooms.ts).
 */
export interface Sundial {
  /** minute of the day to show for the tour's own minute */
  resolve(min: number): number;
  update(p: number, s: number, min: number): void;
  /** somebody else moves the sun (phone, shared link) */
  hold(min: number): void;
  /** the hours of direct sun of the room the visitor is in ([from, to) minutes; null = none to show), along the horizon */
  room(spans: number[][] | null, minutes?: number): void;
  /** the hour found on the wall gets its own mark */
  found(min: number, label: string): void;
  held(): boolean;
  /** the sun beats once (it painted something: scene/finishes.ts) */
  pulse(): void;
  /** for a few seconds, "Watch the day go by" says what it will show */
  watch(label: string): void;
}

const FROM = toMin('05:40');
const TO = toMin('23:10');
/** film seconds of scroll after which a held sun goes back to the tour */
const RELEASE_AFTER = 1.2;
const HOURS = [9, 12, 15, 18, 21];

export function createSundial(scroll: ScrollApi, onChange: () => void, onKeep: () => void, magnet?: () => number | null, onPlan?: () => void): Sundial {
  const el = document.getElementById('dial') as HTMLElement;
  const { dial, keep, plan } = content;
  el.innerHTML = `
    <div class="dial__body">
      <svg class="dial__arc" aria-hidden="true"><path class="dial__track"/><path class="dial__done"/><line class="dial__horizon"/></svg>
      <div class="dial__sunny" aria-hidden="true"></div><p class="dial__here"><span>${plan.here}</span> <b></b></p>
      <div class="dial__ticks" aria-hidden="true">${HOURS.map((h) => `<span>${h}h</span>`).join('')}</div>
      <div class="dial__sun" role="slider" tabindex="0" aria-label="${dial.label}" aria-valuemin="${FROM}" aria-valuemax="${TO}"><i></i><b aria-hidden="true"></b></div>
      <p class="dial__hint" aria-hidden="true">${dial.hint}</p>
      <button type="button" class="dial__back" hidden></button>
    </div>
    <div class="dial__acts">
      <button type="button" class="ico dial__play" title="${dial.play}"><svg viewBox="0 0 12 14" aria-hidden="true"><path class="i-play" d="M2 1.5v11l9-5.5z"/><path class="i-stop" d="M2 2.5h8v9H2z"/></svg><span>${dial.play}</span></button>
      <button type="button" class="ico dial__plan" title="${plan.open}" aria-expanded="false" aria-controls="atlas">${planIcon()}<span>${plan.open}</span></button>
      <button type="button" class="ico dial__keep" title="${keep.button}"><svg viewBox="0 0 18 14" aria-hidden="true"><path d="M1 4h4l1.4-2.5h5.2L13 4h4v9H1z"/><circle cx="9" cy="8" r="2.8"/></svg><span>${keep.button}</span></button>
    </div>`;
  const q = <T extends Element>(s: string): T => el.querySelector(s) as T;
  const body = q<HTMLElement>('.dial__body'), sun = q<HTMLElement>('.dial__sun'), label = q<HTMLElement>('.dial__sun b');
  const svg = q<SVGSVGElement>('.dial__arc'), track = q<SVGPathElement>('.dial__track'), done = q<SVGPathElement>('.dial__done'), hz = q<SVGLineElement>('.dial__horizon');
  const ticks = [...el.querySelectorAll<HTMLElement>('.dial__ticks span')];
  const back = q<HTMLButtonElement>('.dial__back');
  const sunny = q<HTMLElement>('.dial__sunny'), here = q<HTMLElement>('.dial__here'), hereN = q<HTMLElement>('.dial__here b');
  let roomSpans: number[][] | null = null;
  const laySunny = (): void => {
    sunny.style.transform = `translateY(${base}px)`;
    here.style.top = `${base}px`;
    sunny.innerHTML = (roomSpans ?? []).map(([a, b]) => `<b style="left:${X(a).toFixed(1)}px;width:${Math.max(3, X(b) - X(a)).toFixed(1)}px"></b>`).join('');
  };
  const play = q<HTMLButtonElement>('.dial__play');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- geometry: x is time, height is the sun's: a sine over the day, sinking a little under the horizon at night
  let w = 0, h = 0, base = 0;
  const X = (m: number): number => ((m - FROM) / (TO - FROM)) * w;
  const RISE = toMin('06:25'), SET = toMin('20:05');
  const Y = (m: number): number => {
    const k = (m - RISE) / (SET - RISE);
    const e = k < 0 || k > 1 ? -0.16 * Math.sin(Math.min(1, (k < 0 ? -k : k - 1) * 4) * Math.PI * 0.5) : Math.sin(k * Math.PI);
    return base - e * (base - 12);
  };
  const N = 120;
  const layout = (): void => {
    w = body.clientWidth; h = body.clientHeight; base = h * 0.74;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let d = '';
    for (let i = 0; i <= N; i++) { const m = FROM + ((TO - FROM) * i) / N; d += `${i ? 'L' : 'M'}${X(m).toFixed(1)} ${Y(m).toFixed(1)}`; }
    track.setAttribute('d', d);
    done.setAttribute('d', d);
    hz.setAttribute('x1', '0'); hz.setAttribute('x2', String(w)); hz.setAttribute('y1', String(base)); hz.setAttribute('y2', String(base));
    ticks.forEach((t, i) => { t.style.transform = `translate(${X(HOURS[i] * 60)}px, ${base}px)`; });
    const sec = body.querySelector<HTMLElement>('.dial__secret');
    if (sec) sec.style.transform = `translate(${X(Number(sec.dataset.m))}px, ${Y(Number(sec.dataset.m))}px)`;
    laySunny();
    draw(shownMin);
  };
  let shownMin = toMin(content.hero.time);
  let lastText = '';
  function draw(min: number): void {
    const m = Math.min(TO, Math.max(FROM, min));
    sun.style.transform = `translate(${X(m)}px, ${Y(m)}px)`;
    const k = (m - FROM) / (TO - FROM);
    done.style.strokeDasharray = `${k * 100} 100`;
    sun.dataset.night = String(lightAt(m) > 0.86);
    const t = hhmm(m);
    ticks.forEach((e, i) => { const hide = Math.abs(HOURS[i] * 60 - m) < 50; if (e.hidden !== hide) e.hidden = hide; }); // under the sun
    if (t !== lastText) { label.textContent = t; sun.setAttribute('aria-valuenow', String(Math.round(m))); sun.setAttribute('aria-valuetext', t); lastText = t; }
  }
  done.setAttribute('pathLength', '100');

  // ---------- the hour: the tour's, or the hand's
  const st = { k: 0, held: 0 };
  let holding = false;
  let goal = 0; // where the hand is taking it (key presses add up even while it is still moving)
  let heldTau = 0;
  let tween: gsap.core.Tween | null = null;
  const mark = (): void => { document.documentElement.dataset.hour = st.k > 0.01 ? 'held' : 'live'; el.classList.toggle('is-held', st.k > 0.01); back.hidden = st.k < 1; if (st.k > 0.01) el.classList.add('was-held'); };
  const hold = (want: number): void => {
    // the hidden minute pulls the sun in gently when it is this close
    const mag = magnet?.() ?? null;
    const min = mag !== null && Math.abs(want - mag) < 5 ? mag : want;
    goal = Math.min(TO, Math.max(FROM, min));
    if (st.k === 0) st.held = shownMin;
    heldTau = tauOf(scroll.progress);
    gsap.to(st, { held: goal, duration: reduce ? 0 : 0.35, ease: 'power2.out', overwrite: 'auto', onUpdate: onChange });
    if (st.k < 1) { st.k = 1; mark(); }
  };
  const release = (d = 1.4): void => {
    tween?.kill();
    gsap.killTweensOf(st);
    tween = gsap.to(st, { k: 0, duration: reduce ? 0 : d, ease: 'power2.inOut', onUpdate: () => { mark(); onChange(); }, onComplete: () => { tween = null; mark(); onChange(); } });
    stopPlay();
  };

  // drag
  const minuteAt = (x: number): number => { const r = body.getBoundingClientRect(); return FROM + ((x - r.left) / r.width) * (TO - FROM); };
  sun.addEventListener('pointerdown', (e) => {
    holding = true;
    sun.setPointerCapture(e.pointerId);
    tween?.kill(); tween = null;
    stopPlay();
    el.classList.add('is-drag');
    hold(minuteAt(e.clientX));
    e.preventDefault();
  });
  sun.addEventListener('pointermove', (e) => { if (holding) hold(minuteAt(e.clientX)); });
  // a tap on the arc does the same as a drag (no dragging needed)
  body.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button, .dial__sun')) { stopPlay(); hold(minuteAt(e.clientX)); } });
  back.addEventListener('click', () => { release(); sun.focus({ preventScroll: true }); });
  const up = (): void => { holding = false; el.classList.remove('is-drag'); };
  sun.addEventListener('pointerup', up);
  sun.addEventListener('pointercancel', up);
  sun.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -15, ArrowDown: -15, ArrowRight: 15, ArrowUp: 15, PageDown: -60, PageUp: 60 }[e.key];
    if (step !== undefined) hold((st.k === 1 && !timeline ? goal : shownMin) + step);
    else if (e.key === 'Escape') release();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // let the day pass: dawn → night from here, then back to the tour's hour
  let timeline: gsap.core.Timeline | null = null;
  let watching = 0;
  function label2(t: string): void { (play.querySelector('span') as HTMLElement).textContent = t; play.title = t; }
  function stopPlay(): void {
    timeline?.kill();
    timeline = null;
    el.classList.remove('is-playing');
    label2(dial.play);
  }
  q<HTMLButtonElement>('.dial__keep').addEventListener('click', onKeep);
  q<HTMLButtonElement>('.dial__plan').addEventListener('click', () => onPlan?.());
  play.addEventListener('click', () => {
    if (timeline) { release(); return; }
    tween?.kill(); tween = null;
    gsap.killTweensOf(st);
    st.held = shownMin; st.k = 1; mark();
    heldTau = tauOf(scroll.progress);
    el.classList.add('is-playing');
    label2(dial.stop);
    timeline = gsap.timeline({ onUpdate: onChange, onComplete: () => release(2) })
      .to(st, { held: toMin('06:30'), duration: 2.2, ease: 'power2.inOut' })
      .to(st, { held: toMin('22:10'), duration: 15, ease: 'sine.inOut' }, '+=0.3')
      .to(st, { duration: 1.2 });
  });

  let tourMin = shownMin;

  layout();
  addEventListener('resize', layout);
  void document.fonts?.ready.then(layout);
  back.textContent = dial.back.replace('{hour}', hhmm(tourMin));
  mark();

  return {
    hold(min) { stopPlay(); hold(min); },
    held: () => st.k > 0.5,
    // (the halo of styles/main.css `.dial__sun::after`, by hand: no class to restart, no layout forced)
    pulse() { if (!reduce) sun.animate([{ opacity: 0.004 }, { opacity: 1, offset: 0.22 }, { opacity: 0.004 }], { duration: 950, easing: 'ease-out', pseudoElement: '::after' }); },
    watch(text) {
      if (timeline) return;
      label2(text);
      clearTimeout(watching);
      watching = window.setTimeout(() => { if (!timeline) label2(dial.play); }, 8000);
    },
    room(spans, minutes = 0) {
      if (spans === roomSpans) return;
      const on = !!spans && spans.length > 0;
      sunny.classList.toggle('is-on', on);
      here.classList.toggle('is-on', on);
      if (!on) { roomSpans = null; return; } // the band stays as it was while it fades
      roomSpans = spans;
      hereN.textContent = dur(minutes);
      laySunny();
    },
    found(min, label) {
      if (body.querySelector('.dial__secret')) return;
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'dial__secret';
      m.dataset.m = String(min);
      m.setAttribute('aria-label', `${label}: ${content.secret.title}`);
      m.innerHTML = `<i></i>`;
      m.style.transform = `translate(${X(min)}px, ${Y(min)}px)`;
      m.addEventListener('click', () => hold(min));
      body.append(m);
    },
    resolve(min) { return min + (st.held - min) * st.k; },
    update(p, s, min) {
      // scrolling on: the tour takes the sun back
      if (st.k === 1 && !holding && Math.abs(tauOf(p) - heldTau) > RELEASE_AFTER) release();
      const t = Math.round(minutesAt(s));
      if (t !== tourMin) { tourMin = t; back.textContent = dial.back.replace('{hour}', hhmm(t)); }
      shownMin = min;
      draw(min);
      el.classList.toggle('is-hero', p < stopP(0) * 0.35);
      document.documentElement.toggleAttribute('data-tour', true);
    },
  };
}
