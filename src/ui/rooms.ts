import { content } from '../content';
import type { ScrollApi } from '../scroll/scroll';
import { STOPS, position, stopP } from '../tour';

/**
 * Where am I, and where can I go: the rooms by name. A list on wide screens; on small ones a bar with the current room between
 * two arrows, whose name opens the same list in a sheet, under the plan of the house (ui/plan.ts). The sheet is not modal: the sundial
 * below it stays in reach, and the plan follows it. The hour of the day is another matter (ui/sundial.ts).
 */
export function createRooms(scroll: ScrollApi, onSheet?: (el: HTMLElement, open: boolean) => void): { update(p: number): void; closeSheet(): void } {
  const el = document.getElementById('rooms') as HTMLElement;
  const { stops, ui } = content;
  const items = (): string => stops.map((s, i) => `<li><button type="button" class="rooms__item" data-i="${i}"><span>${s.name}</span><time>${s.time}</time></button></li>`).join('')
    + `<li><button type="button" class="rooms__item rooms__item--visit" data-i="${STOPS}"><span>${ui.visit}</span></button></li>`;
  const chevron = (d: string): string => `<svg viewBox="0 0 12 14" aria-hidden="true"><path d="${d}" /></svg>`;
  el.innerHTML = `<ol class="rooms__list">${items()}</ol>
    <div class="rooms__bar">
      <button type="button" class="ico" data-dir="-1" aria-label="${ui.prev}">${chevron('M8.5 1.5 3 7l5.5 5.5')}</button>
      <button type="button" class="rooms__now" aria-haspopup="dialog" aria-expanded="false"><b></b><small></small></button>
      <button type="button" class="ico" data-dir="1" aria-label="${ui.next}">${chevron('M3.5 1.5 9 7l-5.5 5.5')}</button>
    </div>
    <span class="sr-only" role="status" id="room-name"></span>`;

  const sheet = document.createElement('dialog');
  sheet.className = 'sheet';
  sheet.setAttribute('aria-label', ui.rooms);
  sheet.setAttribute('data-lenis-prevent', '');
  sheet.innerHTML = `<div class="sheet__head"><span>${ui.rooms}</span><button type="button" class="link sheet__close">${ui.close}</button></div><ol>${items()}</ol>`;
  document.body.append(sheet);
  const shut = (): void => { if (sheet.open) sheet.close(); };
  sheet.addEventListener('close', () => { scroll.lock(false); now.setAttribute('aria-expanded', 'false'); onSheet?.(sheet, false); });
  sheet.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.sheet__close')) { shut(); now.focus({ preventScroll: true }); } });
  addEventListener('pointerdown', (e) => { if (sheet.open && !(e.target as HTMLElement).closest?.('.sheet, .dial, .rooms__bar')) shut(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.open) { shut(); now.focus({ preventScroll: true }); } });

  const go = (e: Event): void => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!b) return;
    if (sheet.open) { scroll.lock(false); sheet.close(); } // unlocked first: unlocking later would cancel the flight
    scroll.scrollToStop(Number(b.dataset.i));
  };
  el.querySelector('.rooms__list')?.addEventListener('click', go);
  sheet.querySelector('ol')?.addEventListener('click', go);
  let pos = -1;
  el.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((b) => b.addEventListener('click', () => { shut(); scroll.scrollToStop(pos + Number(b.dataset.dir)); }));
  const now = el.querySelector('.rooms__now') as HTMLButtonElement;
  now.addEventListener('click', () => {
    if (sheet.open) { shut(); return; }
    scroll.lock(true);
    sheet.show();
    now.setAttribute('aria-expanded', 'true');
    onSheet?.(sheet, true);
    sheet.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  });
  const name = now.querySelector('b') as HTMLElement, count = now.querySelector('small') as HTMLElement;
  const status = el.querySelector('#room-name') as HTMLElement;
  const all = [...document.querySelectorAll<HTMLElement>('.rooms__item')];
  const [prev, next] = [...el.querySelectorAll<HTMLButtonElement>('[data-dir]')];

  let shown = -2;
  return {
    closeSheet: () => { if (sheet.open) { scroll.lock(false); sheet.close(); } },
    update(p) {
      const hero = p < stopP(0) * 0.35;
      el.classList.toggle('is-hero', hero);
      document.documentElement.toggleAttribute('data-hero', hero);
      pos = position(p);
      if (pos === shown) return;
      shown = pos;
      const s = stops[pos];
      for (const b of all) {
        if (Number(b.dataset.i) === pos) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      }
      name.textContent = s ? s.name : pos >= STOPS ? ui.visit : content.hero.title;
      count.textContent = s ? `${pos + 1} ${ui.of} ${STOPS}` : '';
      prev.disabled = pos < 0;
      next.disabled = pos >= STOPS;
      status.textContent = s ? `${ui.stop} ${pos + 1} ${ui.of} ${STOPS}: ${s.name}, ${s.time}` : '';
    },
  };
}
