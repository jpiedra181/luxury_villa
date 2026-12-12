import { content } from '../content';
import { createEnquiry } from './enquiry';
import { langLinks } from './lang';

/**
 * Static version of the tour, for browsers without WebGL 2 or when the 3D fails to start: the same story as a
 * normal scrolling page (hero, the stops with their still, time, copy and figures, the
 * closing form). Stills are rendered from the tour (`public/stills/`, `SHEET` views of shot.mjs) and only load here.
 */
const still = (name: string, alt: string, eager = false): string =>
  `<img src="/stills/${name}.jpg" alt="${alt}" width="1280" height="720" decoding="async"${eager ? '' : ' loading="lazy"'} />`;

/** `message` null = chosen by the visitor (`?static`) */
export function showFallback(message: string | null): void {
  const { hero, stops, finale, brand, ui, colophon } = content;
  for (const id of ['loader', 'stage', 'overlay', 'track']) { const e = document.getElementById(id) as HTMLElement; e.hidden = true; if (id === 'overlay') e.replaceChildren(); }
  document.documentElement.toggleAttribute('data-static', true);

  const el = document.getElementById('nogl') as HTMLElement;
  el.setAttribute('role', 'main'); // the tour's <main> (#overlay) is hidden
  el.innerHTML = `
    ${message ? `<p class="st__note" role="status">${message}</p>` : `<p class="st__note"><a href="${location.pathname}">${ui.back3d}</a></p>`}
    <div class="st__hero">
      <p class="st__brand">${brand}</p>
      <h1>${hero.title}</h1>
      <p class="sub">${hero.sub}</p>
      <figure>${still('hero', hero.alt, true)}</figure>
    </div>
    ${stops.map((s) => `<section class="st__stop" aria-labelledby="st-${s.id}">
      <figure>${still(s.id, s.alt)}</figure>
      <div class="st__text">
        <p class="card__time"><time>${s.time}</time> <span>${s.name}</span></p>
        <h2 id="st-${s.id}">${s.title}</h2>
        <p>${s.body}</p>
        <dl>${s.kpis.map((k) => `<div><dt>${k.label}</dt><dd>${k.value}</dd></div>`).join('')}</dl>
      </div>
    </section>`).join('')}
    <section class="st__finale" id="finale">
      <div><h2>${finale.title}</h2><p>${finale.body}</p><small>${finale.legal}</small><p class="st__more"><a href="${colophon.more.href}">${colophon.more.label}</a></p></div>
      <div class="st__form"></div>
    </section>`;
  createEnquiry(el.querySelector('.st__form') as HTMLElement);
  (el.querySelector('.st__brand') as HTMLElement).after(langLinks());
  el.hidden = false;
  document.documentElement.toggleAttribute('data-ready', true);
}
