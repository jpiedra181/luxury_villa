import { content } from '../content';
import type { ScrollApi } from '../scroll/scroll';
import { langLinks } from './lang';

/** Top bar (its logo is in the page already, src/page.html): logo = back to the start · language · the one thing to do, book a visit. */
export function createHeader(scroll: ScrollApi): void {
  const el = document.getElementById('top') as HTMLElement;
  el.querySelector('.logo')?.addEventListener('click', (e) => { e.preventDefault(); scroll.scrollToStop(-1); });
  const end = el.querySelector('.top__end') as HTMLElement;
  const { ui } = content;
  const visit = document.createElement('button');
  visit.type = 'button';
  visit.className = 'btn top__visit';
  visit.innerHTML = `<span class="lg">${ui.visit}</span><span class="sm">${ui.visitShort}</span>`;
  visit.addEventListener('click', () => scroll.scrollToStop(scroll.stopCount));
  end.append(langLinks(() => scroll.progress), visit);
}
