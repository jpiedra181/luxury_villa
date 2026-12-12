import { content } from '../content';
import { FAMILIES, OPTIONS, type Family, type Finishes } from '../scene/finishes';

/**
 * The finishes button (PLAN §H.4): with the other buttons of the light, above "Open the plan"; in the phone's bar, a disc before ▶.
 * It says what the next touch does, as a verb ("Char it"), with a round sample of that finish lit from the side of the dial's sun.
 * Above it, the way the label "Sun here" is written: what there is now ("Wood · natural"). Each stop offers the family seen best from it;
 * at night, the whole house as chosen. Only at a stop, never while the hour crosses the screen.
 */
export interface FinishUi {
  /** stop whose copy is up (-1 = none), minute of the day */
  update(at: number, min: number): void;
  /** the gesture is under way / over (phones: the copy steps aside so the surface can be seen) */
  painting(on: boolean): void;
  /** the state changed elsewhere (a shared link, a script) */
  refresh(): void;
  /** the words for what is chosen (null = the house as it is) */
  words(): { text: string; code: string } | null;
}

/** the family each stop offers (night: the wood, with the whole house in the label) */
const AT: Record<string, Family> = { arrival: 'wood', living: 'floor', kitchen: 'floor', pool: 'wood', terrace: 'stone', golden: 'wood', night: 'wood', bedroom: 'floor' };
const SW: Record<Family, string[]> = { wood: ['nat', 'que', 'gri'], stone: ['cal', 'piz', 'gra'], floor: ['rob', 'nog', 'mar'] };

/** `peek` = the house shows the gesture once by itself, the first time the button comes up in a visit (the light brings the next finish
 *  part of the way in and takes it back): what the button does is seen before anybody has to guess it. Not in `?debug` captures
 *  (unless `?peek`), nor once a finish has been chosen or the button touched. */
export function createFinishUi(fin: Finishes, pick: (f: Family, i: number) => void, peek?: (f: Family) => void): FinishUi {
  const t = content.finishes;
  const acts = document.querySelector('.dial__acts') as HTMLElement;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ico dial__fin is-off';
  btn.inert = true;
  btn.innerHTML = '<em class="fin__now" aria-hidden="true"></em><i class="fin__disc" aria-hidden="true"><img alt="" decoding="async" /></i><span class="fin__verb"></span><b class="fin__dots" aria-hidden="true">' + '<i></i>'.repeat(OPTIONS) + '</b>';
  acts.prepend(btn);
  // the sample is an <img> decoded off the main thread: as a CSS background its first decode was a frame of 83 ms on a slow phone
  const now = btn.querySelector('.fin__now') as HTMLElement, disc = btn.querySelector('.fin__disc img') as HTMLImageElement;
  const verb = btn.querySelector('.fin__verb') as HTMLElement, dots = [...btn.querySelectorAll<HTMLElement>('.fin__dots i')];
  const cards = document.getElementById('cards');
  // the samples are tiny: all of them at once, the first time the button can show
  let preloaded = false;
  const preload = (): void => { if (preloaded) return; preloaded = true; for (const f of FAMILIES) for (const s of SW[f]) { const im = new Image(); im.decoding = 'async'; im.src = `/finishes/sw_${s}.jpg`; } };

  let fam: Family | null = null, stop = -1, shownKey = '', toldAt = -1, toldTimer = 0;
  // painted from the start with what the first stop offers (see `.dial__fin.is-off`): nothing is left to paint when it shows
  verb.textContent = t.verbs.wood[1];
  now.textContent = `${t.families.wood} · ${t.names.wood[0]}`;
  disc.src = `/finishes/sw_${SW.wood[1]}.jpg`;
  // the first time it shows, it asks to be touched (until it is, in this visit)
  const ASKED = 'vm:fin-asked';
  if (!sessionStorage.getItem(ASKED)) btn.classList.add('is-asking');
  const PEEKED = 'vm:fin-peeked';
  const q = new URLSearchParams(location.search);
  let peekTimer = 0;
  let canPeek = !!peek && !sessionStorage.getItem(PEEKED) && !sessionStorage.getItem(ASKED) && (!q.has('debug') || q.has('peek'));
  /** a moment after the button first shows (the stop's copy is in by then), if the visitor is still there and has touched nothing */
  const planPeek = (): void => {
    if (!canPeek || peekTimer) return;
    const at = stop;
    peekTimer = window.setTimeout(() => {
      peekTimer = 0;
      if (!canPeek || !fam || stop !== at || btn.classList.contains('is-off') || FAMILIES.some((f) => fin.state[f] > 0)) return;
      canPeek = false;
      sessionStorage.setItem(PEEKED, '1');
      peek?.(fam);
    }, 1500);
  };
  const list = (): string => {
    const ws = FAMILIES.map((f) => t.phrases[f][fin.state[f]]);
    return ws.slice(0, -1).join(', ') + t.and + ws[ws.length - 1];
  };
  const tell = (ms = 2600): void => { btn.classList.add('is-told'); clearTimeout(toldTimer); toldTimer = window.setTimeout(() => btn.classList.remove('is-told'), ms); };
  const render = (): void => {
    if (!fam) return;
    const cur = fin.state[fam], next = (cur + 1) % OPTIONS;
    const night = content.stops[stop]?.id === 'night';
    const key = `${fam}${cur}${night}`;
    if (key === shownKey) return;
    shownKey = key;
    now.textContent = night ? `${t.tonight} · ${list()}` : `${t.families[fam]} · ${t.names[fam][cur]}`;
    verb.textContent = t.verbs[fam][next];
    disc.src = `/finishes/sw_${SW[fam][next]}.jpg`;
    dots.forEach((d, i) => d.classList.toggle('on', i === cur));
    btn.setAttribute('aria-label', `${t.families[fam]}: ${t.names[fam][cur]}. ${t.verbs[fam][next]}`);
    btn.title = t.verbs[fam][next];
  };
  btn.addEventListener('click', () => {
    if (!fam) return;
    const f = fam, next = (fin.state[f] + 1) % OPTIONS;
    btn.classList.remove('is-asking');
    sessionStorage.setItem(ASKED, '1');
    canPeek = false;
    pick(f, next);
    render();
    tell(2200); // phones: the name of what was put
  });

  let lastLight = '';
  return {
    update(at, min) {
      const f = at >= 0 && fin.ready ? AT[content.stops[at]?.id] ?? null : null;
      const on = !!f && fin.has(f);
      if (on) preload();
      if (on !== !btn.classList.contains('is-off') || f !== fam || at !== stop) {
        btn.classList.toggle('is-off', !on);
        btn.inert = !on;
        if (on) { fam = f; stop = at; if (toldAt !== at) { toldAt = at; tell(); } planPeek(); }
        else { stop = at; clearTimeout(peekTimer); peekTimer = 0; }
      }
      if (on) render();
      // the sample is lit from the side the sun is on (east in the morning, west in the evening), dark at night
      const k = Math.min(1, Math.max(0, (min - 400) / (1260 - 400)));
      const light = `${(78 - 56 * k).toFixed(0)}|${min > 1290 || min < 390}`;
      if (light !== lastLight) {
        lastLight = light;
        btn.style.setProperty('--lx', `${(78 - 56 * k).toFixed(0)}%`);
        btn.classList.toggle('is-night', min > 1290 || min < 390);
      }
    },
    refresh: () => render(),
    painting(on) { cards?.classList.toggle('is-painting', on); },
    words() {
      if (FAMILIES.every((f) => fin.state[f] === 0)) return null;
      return { text: FAMILIES.filter((f) => fin.state[f] > 0).map((f) => t.phrases[f][fin.state[f]]).join(' · '), code: FAMILIES.map((f) => fin.state[f]).join('') };
    },
  };
}
