import { content, locale } from '../content';
import { landingAttrs } from '../landing';

/**
 * The colophon: what is true in a house that does not exist. Two things are made up (the name and the price) and it says so; the rest
 * is measured in the model, and the figures of how it is made are the project's real content. Same sheet as the photo and the notice after
 * the form (`.demo`). `lock` freezes the page scroll while it is open.
 */
export function createColophon(lock: (on: boolean) => void = () => {}): { open(): void } {
  const { colophon: c, author, demo, ui } = content;
  const dialog = document.createElement('dialog');
  dialog.className = 'demo colo';
  dialog.setAttribute('aria-labelledby', 'colo-title');
  dialog.setAttribute('data-lenis-prevent', '');
  const to = landingAttrs(locale, 'colofon'); // the author's 3D page (landing.ts)
  const newTab = `<span class="sr-only"> ${ui.newTab}</span>`;
  const who = `<a ${to} target="_blank" rel="noopener">${author.name}${newTab}</a>`;
  dialog.innerHTML = `<div class="demo__box"><p class="eyebrow">${c.eyebrow}</p>
    <h2 id="colo-title">${c.title}</h2>
    <p>${c.body.replace('{author}', who)}</p>
    <dl class="colo__facts">${c.facts.map((f) => `<div><dt>${f.label}</dt><dd>${f.value}</dd></div>`).join('')}</dl>
    <p class="demo__note">${c.credits}</p>
    <p class="colo__more"><a href="${c.more.href}" target="_blank" rel="noopener">${c.more.label} <span aria-hidden="true">&nearr;</span>${newTab}</a></p>
    <div class="demo__actions">
      <a class="btn btn--solid" ${to} target="_blank" rel="noopener">${demo.link} <span aria-hidden="true">&nearr;</span>${newTab}</a>
      <button type="button" class="btn" data-close>${demo.close}</button>
    </div></div>`;
  document.body.append(dialog);
  // backdrop = a press that starts and ends outside the box (as in ui/enquiry.ts)
  const outside = (e: MouseEvent): boolean => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let downOutside = false;
  dialog.addEventListener('pointerdown', (e) => { downOutside = e.target === dialog && outside(e); });
  dialog.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-close]') || (downOutside && e.target === dialog && outside(e))) dialog.close();
    downOutside = false;
  });
  dialog.addEventListener('close', () => lock(false));
  return { open() { lock(true); dialog.showModal(); } };
}
