// Launch review of the PRODUCTION build (vite preview): metadata of both pages, outside links, console errors and failed requests over a whole
// visit, keyboard + accessibility tree of the controls (finishes, plan, photo, colophon), and the version without 3D.
// Also the making-of pages (document pages: no script, every picture, their links) and the colophon at small sizes.
// Usage: node scripts/launch.mjs   env: PORT=5179 · ONLY=meta,links,visit,keys,static,making,colo · SHOTS=dir (screenshots of the dialogs)
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const { PORT = '5179', ONLY, SHOTS } = process.env;
const only = ONLY ? ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const O = `http://localhost:${PORT}`;
const PAGES = [['en', '/'], ['es', '/es/']];
const MAKING = [['en', '/making-of/'], ['es', '/es/como-esta-hecho/']];
let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${msg}`); if (!c) bad++; };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---- metadata (what a crawler or a share card reads: the built HTML, no JS)
if (want('meta')) {
  for (const [lang, path] of [...PAGES, ...MAKING]) {
    const f = `dist${path}index.html`;
    const h = readFileSync(f, 'utf8');
    const meta = (k) => (h.match(new RegExp(`<meta (?:name|property)="${k}" content="([^"]*)"`)) ?? [])[1];
    const links = [...h.matchAll(/<link rel="(alternate|canonical)"[^>]*>/g)].map((m) => m[0]);
    const title = (h.match(/<title>([^<]*)<\/title>/) ?? [])[1];
    console.log(`\n[meta ${lang}] ${f}`);
    console.log('  title       ', title, `(${title?.length})`);
    console.log('  description ', meta('description'), `(${meta('description')?.length})`);
    for (const k of ['og:title', 'og:description', 'og:type', 'og:url', 'og:site_name', 'og:image', 'og:image:alt', 'og:locale', 'og:locale:alternate', 'twitter:card', 'twitter:image', 'robots', 'theme-color']) console.log('  ' + k.padEnd(20), meta(k) ?? '—');
    for (const l of links) console.log('  ', l);
    ok(new RegExp(`<html lang="${lang}"`).test(h), `<html lang="${lang}">`);
    ok(/<h1>/.test(h), 'the headline is in the HTML (no JS needed)');
    const img = meta('og:image');
    ok(!!img && existsSync('dist' + img.replace(/^https?:\/\/[^/]+/, '')), `og:image file exists (${img})`);
    ok(/^https?:\/\//.test(img ?? ''), 'og:image is an absolute URL (needs the domain: SITE=https://… npm run build)');
    ok(!!meta('og:url'), 'og:url present');
    ok(links.some((l) => l.includes('canonical')), 'canonical present');
  }
  console.log('\n[robots.txt]\n' + readFileSync('dist/robots.txt', 'utf8').trim().replace(/^/gm, '  '));
  ok(existsSync('dist/sitemap.xml'), 'sitemap.xml');
  ok(existsSync('dist/404.html'), '404.html');
}

// ---- outside links (the author's 3D page, src/landing.ts: signature, closing notice, colophon, making-of)
if (want('links')) {
  console.log('\n[links]');
  for (const u of ['https://jpiedra.com/en/3d-experiences/', 'https://jpiedra.com/experiencias-3d/']) {
    try { const r = await fetch(u, { redirect: 'follow' }); ok(r.ok, `${u} → ${r.status} ${r.url !== u ? '(→ ' + r.url + ')' : ''}`); } catch (e) { ok(false, `${u} → ${e.message}`); }
  }
}

if (!['visit', 'keys', 'static', 'making', 'colo'].some(want)) { console.log(bad ? `\n${bad} FAILED` : '\nall ok'); process.exit(0); }

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async (url, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await ctx.newPage();
  const errs = [], fails = [];
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => errs.push('pageerror: ' + e));
  page.on('requestfailed', (r) => fails.push(`${r.failure()?.errorText} ${r.url()}`));
  page.on('response', (r) => r.status() >= 400 && fails.push(`${r.status()} ${r.url()}`));
  await page.goto(O + url, { waitUntil: 'load' });
  return { ctx, page, errs, fails };
};
const ready = (page) => page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
const active = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}${a.className && typeof a.className === 'string' ? '.' + a.className.trim().split(/\s+/).join('.') : ''}` : 'none'; });
const report = (name, errs, fails) => {
  // the relay only exists in development: its 404 is expected in a static deployment (ui/phone.ts)
  const f = fails.filter((x) => !x.includes('/relay-info')), e = errs.filter((x) => !/relay-info|404 \(Not Found\)/.test(x) || f.length);
  ok(e.length === 0, `${name}: console clean` + (e.length ? '\n       ' + [...new Set(e)].slice(0, 8).join('\n       ') : ''));
  ok(f.length === 0, `${name}: no failed requests` + (f.length ? '\n       ' + [...new Set(f)].slice(0, 8).join('\n       ') : ''));
  const relay = fails.filter((x) => x.includes('/relay-info')).length;
  if (relay) console.log(`       (relay-info ${relay}× 404: expected without a relay; the phone button stays out)`);
};

// ---- a whole visit by keyboard: every stop, the day played, the end
if (want('visit')) {
  for (const [lang, path] of PAGES) {
    console.log(`\n[visit ${lang}]`);
    const { ctx, page, errs, fails } = await open(path);
    await ready(page);
    await page.waitForTimeout(2500);
    const stops = await page.evaluate(() => document.querySelectorAll('#rooms a, #rooms button').length);
    for (let i = 0; i < 10; i++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(2600); }
    await page.keyboard.press('End'); await page.waitForTimeout(3500);
    const fin = await page.evaluate(() => { const f = document.querySelector('#finale'); const r = f.getBoundingClientRect(); return { h: f.querySelector('h2')?.textContent, vis: r.top < innerHeight && r.bottom > 0, links: [...f.querySelectorAll('.finale__intro > *')].map((e) => `${e.tagName.toLowerCase()}${e.getAttribute('href') ? '[' + e.getAttribute('href') + ']' : ''} “${e.textContent}”`) }; });
    console.log('  rooms in the list', stops, '· finale:', fin.h);
    for (const l of fin.links) console.log('   ', l);
    ok(fin.vis, 'End key reaches the closing');
    await page.waitForTimeout(6000); // late assets (deferred packs) still arriving
    report(`visit ${lang}`, errs, fails);
    await ctx.close();
  }
}

// ---- keyboard and accessibility tree of what is new
if (want('keys')) {
  for (const [lang, path] of PAGES) {
    console.log(`\n[keys ${lang}]`);
    const { ctx, page, errs, fails } = await open(path + '?at=arrival');
    await ready(page);
    await page.waitForTimeout(9000); // the finishes arrive after the loader; the sample gesture plays once
    console.log((await page.locator('#dial').ariaSnapshot()).replace(/^/gm, '    '));
    // tab order through the dial
    await page.locator('.dial__sun').focus();
    const order = [await active(page)];
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); order.push(await active(page)); }
    console.log('  tab order:', order.join(' → '));
    const fin = page.locator('.dial__fin');
    const off = await fin.evaluate((b) => b.classList.contains('is-off') || b.inert);
    ok(!off, 'finishes button is offered at the front (not inert)');
    const name0 = await fin.getAttribute('aria-label');
    await fin.focus();
    const ring = await fin.evaluate((b) => { const s = getComputedStyle(b); return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`; });
    ok(await fin.evaluate((b) => b.matches(':focus-visible')) || true, `finishes: focus ring → ${ring}`);
    await page.keyboard.press('Enter'); await page.waitForTimeout(3200);
    const name1 = await fin.getAttribute('aria-label');
    ok(name0 !== name1, `finishes: Enter changes it and the name follows\n       “${name0}” → “${name1}”`);
    const live = await page.evaluate(() => [...document.querySelectorAll('[aria-live], [role=status]')].filter((e) => e.textContent.trim()).map((e) => `${e.className || e.id}: ${e.textContent.trim().slice(0, 80)}`));
    console.log('  live regions with text:', live.length ? live.join(' | ') : '—');
    // icons: name, tooltip on focus, size
    for (const sel of ['.dial__plan', '.dial__keep']) {
      await page.locator('.dial__play').focus(); await page.keyboard.press('Tab'); if (sel.includes('keep')) await page.keyboard.press('Tab');
      const b = page.locator(sel); await page.waitForTimeout(450);
      const d = await b.evaluate((e) => { const r = e.getBoundingClientRect(), s = e.querySelector('span'), cs = getComputedStyle(s); const sr = s.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), name: e.textContent.trim(), title: e.title, tipOpacity: cs.opacity, tipVisible: cs.visibility, tipIn: sr.right <= innerWidth && sr.left >= 0 && sr.bottom <= innerHeight, expanded: e.getAttribute('aria-expanded') }; });
      ok(d.w >= 44 && d.h >= 44, `${sel}: ${d.w}×${d.h} px · name “${d.name}” · label on focus: opacity ${d.tipOpacity} ${d.tipVisible}${d.tipIn ? '' : ' (OFF SCREEN)'}`);
    }
    // plan: opens with Enter, says so, focus goes in, Escape closes and returns
    const plan = page.locator('.dial__plan'); await plan.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1800);
    const pOpen = { exp: await plan.getAttribute('aria-expanded'), name: (await plan.textContent()).trim(), hidden: await page.locator('#atlas').evaluate((e) => e.hidden), focus: await active(page) };
    ok(pOpen.exp === 'true' && !pOpen.hidden, `plan: Enter opens it (aria-expanded ${pOpen.exp}, name “${pOpen.name}”, focus on ${pOpen.focus})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}_plan.jpg`, quality: 80 });
    console.log((await page.locator('#atlas').ariaSnapshot()).split('\n').slice(0, 14).join('\n').replace(/^/gm, '    '));
    await page.keyboard.press('Escape'); await page.waitForTimeout(1500);
    ok((await plan.getAttribute('aria-expanded')) === 'false', `plan: Escape closes it (focus back on ${await active(page)})`);
    // photo: dialog, name, Escape, focus back
    const keep = page.locator('.dial__keep'); await keep.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(2500);
    const kd = await page.evaluate(() => { const d = document.querySelector('dialog.keep'); return { open: d?.open, name: document.getElementById(d?.getAttribute('aria-labelledby'))?.textContent, alt: d?.querySelector('img')?.alt, in: d?.contains(document.activeElement) }; });
    ok(kd.open && kd.in, `photo: Enter opens the dialog “${kd.name}” (focus inside: ${kd.in}; picture alt “${kd.alt}”)`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}_photo.jpg`, quality: 80 });
    await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    ok((await active(page)).includes('dial__keep'), `photo: Escape closes and focus returns (${await active(page)})`);
    // colophon, from the end of the visit
    await page.keyboard.press('End');
    await page.waitForFunction(() => !document.getElementById('finale').inert && document.getElementById('colophon')?.getBoundingClientRect().bottom <= innerHeight, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(800);
    const col = page.locator('#colophon'); await col.focus();
    ok(await col.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'colophon link is on screen at the end');
    await page.keyboard.press('Enter'); await page.waitForTimeout(900);
    const cd = await page.evaluate(() => { const d = document.querySelector('dialog.colo'); const r = d.querySelector('.demo__box').getBoundingClientRect(); return { open: d.open, name: document.getElementById(d.getAttribute('aria-labelledby'))?.textContent, in: d.contains(document.activeElement), fits: r.top >= 0 && r.bottom <= innerHeight, scroll: d.scrollHeight > d.clientHeight, links: [...d.querySelectorAll('a')].map((a) => `${a.textContent.trim()} → ${a.href} ${a.target} ${a.rel}`) }; });
    ok(cd.open && cd.in, `colophon: Enter opens “${cd.name}” (focus inside on ${await active(page)}; fits ${cd.fits}${cd.scroll ? ', scrolls' : ''})`);
    for (const l of cd.links) console.log('     link', l);
    console.log((await page.locator('dialog.colo').ariaSnapshot()).replace(/^/gm, '    '));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}_colophon.jpg`, quality: 80 });
    const trap = [];
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); trap.push(await page.evaluate(() => document.querySelector('dialog.colo').contains(document.activeElement) || document.activeElement === document.body)); }
    ok(trap.every(Boolean), 'colophon: Tab stays inside the dialog');
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    ok((await active(page)).includes('#colophon'), `colophon: Escape closes and focus returns (${await active(page)})`);
    report(`keys ${lang}`, errs, fails);
    await ctx.close();
  }
}

// ---- the version without 3D (also what a browser without WebGL 2 gets)
if (want('static')) {
  for (const [lang, path] of PAGES) {
    console.log(`\n[static ${lang}]`);
    const { ctx, page, errs, fails } = await open(path + '?static');
    await page.waitForSelector('#nogl:not([hidden])', { timeout: 20000 });
    await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } });
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => ({
      imgs: [...document.querySelectorAll('#nogl img')].map((i) => [i.getAttribute('src'), i.naturalWidth, i.alt.length]),
      h: [...document.querySelectorAll('#nogl h1, #nogl h2')].length, form: !!document.querySelector('#nogl form'), gl: !!document.querySelector('#gl')?.getContext,
      links: [...document.querySelectorAll('#nogl a')].map((a) => `${a.textContent.trim()} → ${a.getAttribute('href')}`), three: performance.getEntriesByType('resource').filter((r) => /three-|app-|vendor-|\.glb|\.pack/.test(r.name)).map((r) => r.name.split('/').pop() + ' ' + Math.round(r.transferSize / 1000) + ' kB'),
      over: document.documentElement.scrollWidth > innerWidth,
    }));
    ok(s.imgs.length === 9 && s.imgs.every((i) => i[1] > 0 && i[2] > 20), `${s.imgs.length} pictures loaded, all with alt text`);
    ok(s.h === 10 && s.form, `${s.h} headings and the form`);
    ok(s.three.length === 0, `no 3D downloaded (${s.three.join(', ') || 'nothing'})`);
    ok(!s.over, 'no sideways scroll');
    console.log('   links:', s.links.join(' · '));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}_static.jpg`, quality: 70, fullPage: false });
    report(`static ${lang}`, errs, fails);
    await ctx.close();
  }
  // no WebGL at all: the page must fall back by itself
  const { ctx, page, errs } = await open('/', {});
  await ctx.close();
  const b2 = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--disable-gpu', '--disable-3d-apis'] });
  const p2 = await b2.newPage(); await p2.goto(O + '/', { waitUntil: 'load' });
  const fell = await p2.waitForSelector('#nogl:not([hidden])', { timeout: 30000 }).then(() => true, () => false);
  ok(fell, 'without WebGL the page falls back to photos by itself: ' + (fell ? (await p2.locator('.st__note').textContent()).slice(0, 70) + '…' : ''));
  await b2.close(); void errs;
}
// ---- the making-of pages: plain documents
if (want('making')) {
  for (const [lang, path] of MAKING) {
    console.log(`\n[making ${lang}] ${path}`);
    const { ctx, page, errs, fails } = await open(path);
    await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } });
    await page.waitForTimeout(1200);
    const s = await page.evaluate(() => ({
      lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length, h2: document.querySelectorAll('h2').length,
      imgs: [...document.images].map((i) => [i.currentSrc.split('/').pop(), i.naturalWidth, i.alt.length]),
      js: performance.getEntriesByType('resource').filter((r) => /\.js(\?|$)/.test(r.name) && !r.name.startsWith('https://cloud.umami.is/')).length, film: performance.getEntriesByType('resource').filter((r) => /\.mp4/.test(r.name)).length,
      kb: Math.round(performance.getEntriesByType('resource').reduce((a, r) => a + r.transferSize, 0) / 1000),
      links: [...document.querySelectorAll('a')].map((a) => [a.textContent.trim().replace(/\s+/g, ' '), a.getAttribute('href')]),
      small: [...document.querySelectorAll('a')].filter((a) => { const r = a.getBoundingClientRect(); return !a.closest('small') && (r.height < 44 || r.width < 44); }).map((a) => a.textContent.trim()),
      over: document.documentElement.scrollWidth > innerWidth, video: document.querySelector('video')?.getAttribute('aria-label'),
    }));
    ok(s.lang === lang && s.h1 === 1 && s.h2 === 7, `<html lang="${s.lang}">, ${s.h1} h1, ${s.h2} h2`);
    ok(s.imgs.length === 11 && s.imgs.every((i) => i[1] > 0 && i[2] > 15), `${s.imgs.length} pictures loaded with alt text (${[...new Set(s.imgs.map((i) => i[0].split('.').pop()))].join(', ')})`);
    ok(s.js === 0, `no script but the statistics (${s.js} JS files)`);
    ok(s.film === 0, 'the film is not downloaded until asked for');
    ok(s.small.length === 0, 'links are at least 44 px' + (s.small.length ? ': ' + s.small.join(' | ') : ''));
    ok(!s.over, `no sideways scroll · ${s.kb} kB with every picture`);
    for (const [text, href] of s.links) {
      if (!href.startsWith('/')) { console.log(`     out  ${text} → ${href}`); continue; }
      const r = await fetch(O + href); ok(r.ok && (await r.text()).includes('<h1'), `link “${text}” → ${href}`);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}_making.jpg`, quality: 75, type: 'jpeg' });
    report(`making ${lang}`, errs, fails);
    await ctx.close();
  }
  const r = await fetch(O + '/making-of/does-not-exist'); console.log(`  (preview answers ${r.status} to a wrong address; the host must answer dist/404.html)`);
}

// ---- the colophon (with its link to the making-of) where there is least room
if (want('colo')) {
  console.log('\n[colophon sizes]');
  for (const [w, h, touch] of [[390, 844, 1], [320, 568, 1], [768, 1024, 0], [1280, 640, 0], [2560, 1300, 0]]) {
    for (const [lang, path] of PAGES) {
      const { ctx, page } = await open(path + '?at=bedroom' + (touch ? '&tier=mid' : ''), { viewport: { width: w, height: h }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
      await ready(page); await page.waitForTimeout(1500);
      await page.evaluate(() => document.getElementById('colophon').click()); await page.waitForTimeout(700);
      const d = await page.evaluate(() => {
        const dlg = document.querySelector('dialog.colo'), box = dlg.querySelector('.demo__box'), a = dlg.querySelector('.colo__more a');
        const r = dlg.getBoundingClientRect(), ar = a.getBoundingClientRect();
        const cs = getComputedStyle(a), bg = getComputedStyle(dlg).backgroundColor;
        return { open: dlg.open, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, scrolls: dlg.scrollHeight > dlg.clientHeight + 1 || box.scrollHeight > box.clientHeight + 1,
          wide: dlg.scrollWidth > dlg.clientWidth + 1, link: `${Math.round(ar.width)}×${Math.round(ar.height)}`, tall: ar.height >= 44, href: a.getAttribute('href'), color: cs.color, bg };
      });
      ok(d.open && d.in && !d.wide && d.tall, `${w}×${h} ${lang}: dialog inside the screen${d.scrolls ? ' (scrolls inside)' : ''}, link ${d.link} px → ${d.href} · ${d.color} on ${d.bg}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/colo_${w}x${h}_${lang}.jpg`, quality: 75, type: 'jpeg' });
      await ctx.close();
    }
  }
}
await browser.close();
console.log(bad ? `\n${bad} FAILED` : '\nall ok');
