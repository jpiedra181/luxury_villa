import type { Content } from '../content/en';
import type { Block, Fig, Making } from '../content/making.en';
import { landingAttrs } from '../landing';

/**
 * The making-of page, as strings: it is written into making-of/index.html and es/como-esta-hecho/index.html when Vite reads them
 * (vite.config.ts, `pages`). A document page: no script of its own (only the statistics, src/analytics.ts), no 3D; the copy is content/making.*.ts, the look is styles/making.css.
 */
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** copy with `**strong**` marks */
const rich = (s: string): string => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

/** [width, height] of each picture of public/making (tools/making_assets.py); the Spanish twins (`-es`) have the same size */
const SIZES: Record<string, [number, number]> = { 'sun-a': [1100, 619], 'sun-b': [1100, 619], 'lm-sky': [1600, 586], 'phone-0': [640, 1385], 'phone-1': [640, 1385], 'phone-2': [640, 1385] };
const picture = (f: Fig): string => {
  const [w, h] = SIZES[f.src.replace(/-es$/, '')] ?? [1600, 900];
  return `<picture><source srcset="/making/${f.src}.avif" type="image/avif" /><img src="/making/${f.src}.jpg" alt="${esc(f.alt)}" width="${w}" height="${h}" loading="lazy" decoding="async" /></picture>`;
};

const block = (b: Block, id: string): string => {
  if ('h2' in b) return `<h2 id="${id}">${rich(b.h2)}</h2>`;
  if ('h3' in b) return `<h3>${rich(b.h3)}</h3>`;
  if ('lead' in b) return `<p class="lead">${rich(b.lead)}</p>`;
  if ('p' in b) return `<p>${rich(b.p)}</p>`;
  if ('say' in b) return `<p class="say">${rich(b.say)}</p>`;
  if ('fig' in b) return `<figure>${picture(b.fig)}${b.fig.cap ? `<figcaption>${rich(b.fig.cap)}</figcaption>` : ''}</figure>`;
  if ('pair' in b) return `<figure class="pair">${b.pair.map(picture).join('')}<figcaption>${rich(b.cap)}</figcaption></figure>`;
  if ('phones' in b) return `<figure class="phones">${b.phones.map(picture).join('')}<figcaption>${rich(b.cap)}</figcaption></figure>`;
  if ('list' in b) return `<ul>${b.list.map((li) => `<li>${rich(li)}</li>`).join('')}</ul>`;
  if ('sum' in b) return `<p class="sum">${b.sum.map(([term, rest], i) => `<span${i ? ' class="in"' : ''}><i>${esc(term)}</i> ${esc(rest)}</span>`).join('')}</p>`;
  const t = b.table;
  return `<table><caption class="mono">${esc(t.caption)}</caption><thead><tr>${t.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows
    .map(([what, was, now, how]) => `<tr><th scope="row">${esc(what)}</th><td class="was"><s>${esc(was)}</s></td><td class="now">${esc(now)}</td><td class="how">${esc(how)}</td></tr>`)
    .join('')}</tbody></table>`;
};

/** `other` = the same page in the other language; `site` = the copy of the visit in this language (brand, author, credits) */
export function makingHead(m: Making, other: Making, site: Content, lang: 'en' | 'es'): string {
  const [en, es] = lang === 'en' ? [m, other] : [other, m];
  return `<meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(m.title)}</title>
  <meta name="description" content="${esc(m.description)}" />
  <meta name="author" content="${esc(site.author.name)}" />
  <meta name="theme-color" content="#1b1a18" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="icon" href="/icon-512.png" type="image/png" sizes="512x512" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <!--site-->
  <link rel="alternate" hreflang="en" href="${en.path}" vite-ignore />
  <link rel="alternate" hreflang="es" href="${es.path}" vite-ignore />
  <link rel="alternate" hreflang="x-default" href="${en.path}" vite-ignore />
  <meta property="og:title" content="${esc(m.title)}" />
  <meta property="og:description" content="${esc(m.description)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="${esc(site.brand)}" />
  <meta property="og:locale" content="${lang === 'en' ? 'en_GB' : 'es_ES'}" />
  <meta property="og:locale:alternate" content="${lang === 'en' ? 'es_ES' : 'en_GB'}" />
  <meta property="og:image" content="/making/${m.film.poster}.jpg" />
  <meta property="og:image:width" content="1280" />
  <meta property="og:image:height" content="720" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin vite-ignore />
  <link rel="preload" href="/fonts/inter-tight.woff2" as="font" type="font/woff2" crossorigin vite-ignore />`;
}

export function makingBody(m: Making, other: Making, site: Content, lang: 'en' | 'es'): string {
  const langs = (['en', 'es'] as const).map((l) => {
    const href = l === lang ? m.path : other.path;
    return `<a href="${href}" hreflang="${l}" lang="${l}" aria-label="${l.toUpperCase()}, ${l === 'en' ? 'English' : 'Español'}"${l === lang ? ' aria-current="true"' : ''}>${l.toUpperCase()}</a>`;
  }).join('');
  const to = landingAttrs(lang, 'making-of'); // the author's 3D page (landing.ts); same tab, as every link of this page
  const who = `<a ${to} rel="noopener">${esc(site.author.name)}</a>`;
  return `<header class="top">
    <a class="logo" href="${m.home}" aria-label="${esc(m.nav.home)}">
      <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 21a7.5 7.5 0 0 1 15 0" /><path d="M2.5 21h27M16 5.5v4" /></svg><span>Meridiana</span>
    </a>
    <nav class="lang" aria-label="${esc(m.nav.lang)}">${langs}</nav>
    <a class="btn btn--solid top__go" href="${m.home}">${esc(m.nav.see)}</a>
  </header>
  <main>
    <section class="hero">
      <p class="mono">${esc(m.eyebrow)}</p>
      <h1>${esc(m.h1)}</h1>
      <p class="sub">${esc(m.sub)}</p>
    </section>
    <figure class="film">
      <video controls muted playsinline preload="none" poster="/making/${m.film.poster}.jpg" width="1280" height="720" aria-label="${esc(m.film.label)}"><source src="/making/${m.film.src}.mp4" type="video/mp4" /></video>
      <figcaption>${esc(m.film.cap)}</figcaption>
    </figure>
    <dl class="facts">${m.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}<small>${esc(f.note)}</small></dd></div>`).join('')}</dl>
    ${m.chapters.map((c, i) => `<section class="ch" aria-labelledby="c${i + 1}">
      <p class="ch__label mono"><b>${c.hour}</b>${esc(c.label)}</p>
      <div class="ch__body">${c.blocks.map((b) => block(b, `c${i + 1}`)).join('\n        ')}</div>
    </section>`).join('\n    ')}
  </main>
  <footer class="end">
    <div>
      <h2>${esc(m.end.title)}</h2>
      <p class="go"><a class="btn btn--solid" href="${m.home}">${esc(m.end.go)}</a><a class="btn" ${to} rel="noopener">${esc(site.demo.link)} <span aria-hidden="true">&nearr;</span></a></p>
    </div>
    <div>
      <small>${esc(m.end.by).replace('{author}', who)} ${esc(site.colophon.credits)}</small>
      <small>${esc(site.finale.legal)}</small>
    </div>
  </footer>`;
}
