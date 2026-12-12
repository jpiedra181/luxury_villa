import { content, locale, locales, paths } from '../content';

/**
 * EN · ES switch: plain links to the other page (crawlable, work without JS state). When the tour is running,
 * the scroll progress is handed over in sessionStorage so the other language resumes at the same stop (app.ts).
 */
const KEY = 'vm:resume';
const NAMES: Record<string, string> = { en: 'English', es: 'Español' };

export function langLinks(progress?: () => number): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'lang';
  nav.setAttribute('aria-label', content.ui.lang);
  nav.innerHTML = locales
    .map((l) => `<a href="${paths[l]}${location.search}" hreflang="${l}" lang="${l}" aria-label="${l.toUpperCase()}, ${NAMES[l]}"${l === locale ? ' aria-current="true"' : ''}>${l.toUpperCase()}</a>`)
    .join('');
  nav.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a) return;
    if (a.getAttribute('aria-current')) { e.preventDefault(); return; }
    if (progress) sessionStorage.setItem(KEY, String(progress()));
  });
  return nav;
}

/** progress handed over by a language switch (read once), or null */
export function takeResume(): number | null {
  const v = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  const p = v === null ? NaN : parseFloat(v);
  return Number.isFinite(p) ? p : null;
}
