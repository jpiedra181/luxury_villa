// Full-page screenshot of a plain document page (a proposal in docs/, the case study): no 3D, no waiting for the tour.
// Usage: node scripts/pageshot.mjs <file.html | url> <out.jpg> [w=1440] [h=900]   env: TOUCH=1 (phone, dpr 2) · PART=1 (only the first screen)
// Prints sideways overflow, pictures that failed and console errors.
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
const [src, out = 'page.jpg', w = '1440', h = '900'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await (await b.newContext({ viewport: { width: +w, height: +h }, ...(process.env.TOUCH ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })).newPage();
const errs = []; page.on('console', (m) => m.type() === 'error' && errs.push(m.text())); page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(/^https?:/.test(src) ? src : pathToFileURL(src).href, { waitUntil: 'load' });
await page.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); await document.fonts.ready; });
// lazy pictures decoded off the main thread are only painted once they have been near the screen: walk the page once
await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300)); });
const s = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, h: document.documentElement.scrollHeight, bad: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')),
  wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.sum')).slice(0, 5).map((e) => e.tagName + '.' + e.className) }));
await page.screenshot({ path: out, fullPage: !process.env.PART, type: 'jpeg', quality: 80 });
console.log(out, `${w}×${h}`, 'height', s.h, '· sideways overflow', s.over, s.wide.join(' '), '· broken pictures', s.bad.length ? s.bad.join(' ') : 0, errs.length ? '· ERRORS ' + errs.join(' | ') : '');
await b.close();
