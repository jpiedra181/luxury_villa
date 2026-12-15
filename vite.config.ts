import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { createRelay, lanAddress } from './server/relay.mjs';
import { en } from './src/content/en';
import { es } from './src/content/es';
import { makingEn } from './src/content/making.en';
import { makingEs } from './src/content/making.es';
import { makingBody, makingHead } from './src/making/page';
import { ANALYTICS_HEAD } from './src/analytics';

/** Both pages share src/head.html + src/page.html; the copy comes from src/content, so the first screen is real HTML.
 *  The making-of pages (making-of/, es/como-esta-hecho/) are written whole from src/making/page.ts and content/making.*.ts. */
function pages(): Plugin {
  return {
    name: 'pages',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const copy = /<html lang="es"/.test(html) ? es : en;
        // what a share card and a crawler need absolute (og:image, og:url, hreflang, canonical): `SITE=https://… npm run build`
        const absolute = (out: string, path: string): string => out
          .replace(/(<link rel="alternate" hreflang="[\w-]+" href=")\//g, `$1${SITE}/`)
          .replace(/(<meta property="og:image" content=")\//, `$1${SITE}/`)
          .replace('<!--site-->', `<link rel="canonical" href="${SITE}${path}" vite-ignore />` + (SITE ? `\n  <meta property="og:url" content="${SITE}${path}" />` : ''));
        if (html.includes('<!--making-->')) {
          const [m, other, lang] = copy === es ? [makingEs, makingEn, 'es' as const] : [makingEn, makingEs, 'en' as const];
          return absolute(html.replace('<!--making-head-->', () => makingHead(m, other, copy, lang)).replace('<!--making-->', () => makingBody(m, other, copy, lang)), m.path);
        }
        if (!html.includes('<!--page-->')) return html;
        const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const fill = (f: string): string => readFileSync(f, 'utf8').replace(/\{\{([\w.]+)\}\}/g, (_m, k: string) => esc(String(k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], copy))));
        const path = copy === es ? '/es/' : '/';
        const out = html.replace('<!--head-->', () => fill('src/head.html')).replace('<!--page-->', () => fill('src/page.html'));
        return absolute(out, path);
      },
    },
  };
}

/** the address the site is published at, without the last slash ('' = not known yet: the links stay relative) */
const SITE = (process.env.SITE ?? '').replace(/\/+$/, '');
for (const [c, m] of [[en, makingEn], [es, makingEs]] as const) if (c.colophon.more.href !== m.path) throw new Error(`colophon.more.href (${c.colophon.more.href}) is not the making-of page (${m.path})`);
/** the pages a search engine should know, each with its twin [English, Spanish] (the phone's remote, /sun/, is not one) */
const INDEXED: [string, string][] = [['/', '/es/'], [makingEn.path, makingEs.path]];

/** 404.html: one page for any address that does not exist, in both languages (the host cannot know which one was meant). No script,
 *  no 3D; the fonts and the look of the site. Static hosts without it answer the cover with a 200 for every wrong address. */
function lostPage(): string {
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const css = [
    "@font-face{font-family:'Fraunces';src:url('/fonts/fraunces.woff2') format('woff2');font-weight:300 400;font-display:swap}",
    "@font-face{font-family:'Inter Tight';src:url('/fonts/inter-tight.woff2') format('woff2');font-weight:400 600;font-display:swap}",
    "@font-face{font-family:'IBM Plex Mono';src:url('/fonts/plex-mono.woff2') format('woff2');font-weight:400 600;font-display:swap}",
    '*{box-sizing:border-box}html{background:#1b1a18;color:#f7f4ee}',
    "body{margin:0;min-height:100svh;display:grid;align-content:center;gap:clamp(2.5rem,7vh,5rem);padding:clamp(1.2rem,5vw,5rem);font:400 1.05rem/1.5 'Inter Tight',system-ui,sans-serif}",
    "p,h1,h2{margin:0}.n{font:500 .82rem 'IBM Plex Mono',ui-monospace,monospace;letter-spacing:.08em;color:#e8a04a}",
    "h1,h2{font:300 clamp(2.2rem,1.2rem + 5vw,5.6rem)/1 'Fraunces',Georgia,serif;letter-spacing:-.02em;max-width:14ch;margin:.6rem 0 .8rem}",
    'main+section{border-top:1px solid rgb(247 244 238/.16);padding-top:clamp(2rem,6vh,4rem)}main+section h2{font-size:clamp(1.6rem,1rem + 3vw,3.4rem)}',
    '.s{color:#ffd3a0;margin-bottom:1.4rem}a{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1.3rem;border-radius:999px;background:#e8a04a;color:#1b1208;font-weight:500;text-decoration:none}',
    'a:hover{background:#ffd3a0}a:focus-visible{outline:2px solid #e8a04a;outline-offset:3px}',
  ].join('');
  const part = (c: typeof en, lang: string, href: string, h: string): string =>
    `<section lang="${lang}"><p class="n">404 · ${esc(c.brand)}</p><${h}>${esc(c.lost.title)}</${h}><p class="s">${esc(c.lost.body)}</p><a href="${href}">${esc(c.lost.back)}</a></section>`;
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1" />\n<meta name="robots" content="noindex" />\n<title>404 — ${esc(en.brand)}</title>\n<meta name="theme-color" content="#1b1a18" />\n<link rel="icon" href="/favicon.svg" type="image/svg+xml" />\n<style>${css}</style>\n${ANALYTICS_HEAD}\n</head>\n<body>\n<main>${part(en, 'en', '/', 'h1')}</main>\n${part(es, 'es', '/es/', 'h2')}\n</body>\n</html>\n`;
}

/** Umami (src/analytics.ts) in the head of every page of the build: the visit in both languages, the making-of pages and the phone's
 *  remote (the 404 has it in its own string, lostPage). At the end of the head: the inline part still runs before any module. */
function analytics(): Plugin {
  return {
    name: 'analytics',
    transformIndexHtml: { order: 'post', handler: (html) => html.replace('</head>', () => `${ANALYTICS_HEAD}\n</head>`) },
  };
}

/** robots.txt and sitemap.xml: written at build time because the sitemap needs the absolute address */
function crawlers(): Plugin {
  return {
    name: 'crawlers',
    apply: 'build',
    generateBundle() {
      if (!SITE) this.warn('SITE is not set: og:image, og:url, hreflang and the sitemap need the public address (SITE=https://… npm run build)');
      const day = new Date().toISOString().slice(0, 10);
      const robots = ['User-agent: *', 'Allow: /', 'Disallow: /sun/', ...(SITE ? ['', `Sitemap: ${SITE}/sitemap.xml`] : []), ''];
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots.join('\n') });
      const urls = INDEXED.flatMap(([a, b]) => {
        const alt = `<xhtml:link rel="alternate" hreflang="en" href="${SITE}${a}"/><xhtml:link rel="alternate" hreflang="es" href="${SITE}${b}"/>`;
        return [a, b].map((p) => `<url><loc>${SITE}${p}</loc><lastmod>${day}</lastmod>${alt}</url>`);
      });
      const map = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">', ...urls, '</urlset>', ''];
      if (SITE) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: map.join('\n') });
      this.emitFile({ type: 'asset', fileName: '404.html', source: lostPage() });
    },
  };
}

/** `<link rel=modulepreload>` for the lazy tour chunks: they download alongside the entry instead of after it runs
 *  (no request waterfall → the GLB starts as early as with a single bundle). */
function preloadTour(names = ['app', 'three', 'vendor']): Plugin {
  return {
    name: 'preload-tour',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!/^\/(es\/)?index\.html$/.test(ctx.path)) return []; // only the visit: not the making-of pages nor the phone's remote
        const files = Object.values(ctx.bundle ?? {}).filter((c) => c.type === 'chunk' && !c.isEntry && names.includes(c.name)).map((c) => `/${c.fileName}`);
        // not for the version without 3D (`?static`): it is what a visitor on a slow line asks for, and the engine is 0.36 MB it never runs.
        // Hence a script and not three <link>s; it runs while the head is parsed, before the entry module is fetched.
        const add = `if(!/[?&]static\\b/.test(location.search))for(const h of ${JSON.stringify(files)}){const l=document.createElement("link");l.rel="modulepreload";l.crossOrigin="";l.href=h;document.head.append(l)}`;
        return files.length ? [{ tag: 'script', children: add, injectTo: 'head' as const }] : [];
      },
    },
  };
}

// Chunks: entry (loader + copy + static fallback, paints first) → lazy `app` (the tour) with its vendors split out,
// so a code change does not invalidate three.js in returning visitors' cache. The lazy chunks are modulepreloaded
// from the HTML (fetched in parallel with the entry); three alone is ~0.7 MB minified, hence the warning limit.
/** development: the phone relay (server/relay.mjs) lives inside the dev server, reachable from the local network */
function phoneRelay(): Plugin {
  return {
    name: 'phone-relay',
    apply: 'serve',
    configureServer(server) {
      const relay = createRelay();
      server.httpServer?.on('upgrade', (req, socket, head) => { relay.upgrade(req, socket, head); });
      server.middlewares.use('/relay-info', (_req, res) => {
        const a = server.httpServer?.address();
        const port = a && typeof a === 'object' ? a.port : server.config.server.port;
        const host = `${lanAddress()}:${port}`;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ origin: `http://${host}`, url: `ws://${host}/relay` }));
      });
    },
  };
}

export default defineConfig({
  plugins: [pages(), preloadTour(), phoneRelay(), crawlers(), analytics()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      // one page per language (same entry script; <html lang> picks the copy, see src/content/index.ts)
      input: { en: 'index.html', es: 'es/index.html', sun: 'sun/index.html', making: 'making-of/index.html', makingEs: 'es/como-esta-hecho/index.html' }, // relative to the project root (web/)
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\/]three[\/]/ },
            { name: 'vendor', test: /node_modules[\/](postprocessing|gsap|lenis)[\/]/ },
          ],
        },
      },
    },
  },
  // own port: 5173 is taken by another local project. On Windows `host: true` can bind the wildcard address while the other
  // one keeps ::1, so localhost:5173 silently opens the wrong site. strictPort = a clear error instead.
  server: { host: true, port: 5180, strictPort: true },
});
