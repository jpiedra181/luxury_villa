import { content, locale } from '../content';
import { landingAttrs } from '../landing';
import type { ScrollApi } from '../scroll/scroll';
import { langLinks } from './lang';

/** Top bar (its logo is in the page already, src/page.html): logo = back to the start · language · the one thing to do, book a visit.
 *  Between the logo and the controls, the signature: who made this and, for whoever sells houses, the way to have one (the author's
 *  3D page, landing.ts). In the bar on wide screens, under the logo on narrow ones (styles/main.css): read in the order it is seen. */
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
  const { sig, author, demo } = content;
  const by = sig.by.replace('{author}', `<b>${author.name}</b>`);
  end.insertAdjacentHTML('beforebegin', `<a class="sig" ${landingAttrs(locale, 'firma')} target="_blank" rel="noopener"><span class="sig__by">${by}</span> <span class="sig__go">${demo.link} <span aria-hidden="true">&nearr;</span></span><span class="sr-only"> ${ui.newTab}</span></a>`);
}
