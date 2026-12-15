// Responsive audit: loads the page once per viewport, visits a few points of the film, screenshots and measures the UI.
// Usage: node scripts/responsive.mjs <outDir> [port=5180] [only=name,name]
//   BASE=es audits the Spanish page.
//   Checks per view: horizontal overflow, controls outside the visible area, overlaps between UI blocks, tap targets < 44 px
//   (touch), smallest text. Prints one line per view; PNGs in outDir (<name>_<point>.png) + outDir/report.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [outDir = 'resp', port = '5180', only = ''] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// name, css w, css h, dpr, touch
const VIEWS = [
  ['se-320', 320, 568, 2, true],
  ['android-360', 360, 640, 3, true],
  ['iphone-390', 390, 844, 3, true],
  ['promax-430', 430, 932, 3, true],
  ['phone-land-844', 844, 390, 3, true],
  ['phone-land-667', 667, 375, 2, true],
  ['ipad-768', 768, 1024, 2, true],
  ['ipad-land-1024', 1024, 768, 2, true],
  ['ipadpro-1366', 1366, 1024, 2, true],
  ['laptop-1280', 1280, 720, 1, false],
  ['laptop-1366', 1366, 768, 1, false],
  ['laptop-1366-in', 1366, 657, 1, false], // the same screen inside a browser (tabs and address bar)
  ['mac-1440', 1440, 900, 2, false],
  ['fhd-1920', 1920, 1080, 1, false],
  ['qhd-2560', 2560, 1440, 1, false],
  ['ultrawide-3440', 3440, 1440, 1, false],
  ['4k-3840', 3840, 2160, 1, false],
].filter((v) => !only || only.split(',').includes(v[0]));

const POINTS = [['hero', 0], ['arrival', 'arrival'], ['pool', 'pool'], ['night', 'night'], ['finale', 1]];

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const report = [];
for (const [name, w, h, dpr, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: Math.min(dpr, 2), isMobile: touch, hasTouch: touch });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${port}/${process.env.BASE ? process.env.BASE + '/' : ''}?debug`, { waitUntil: 'load' });
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 }).catch(() => errors.push('loader never finished'));
  await page.waitForFunction(() => !window.__finReady || window.__finReady(), null, { timeout: 60000 }).catch(() => errors.push('finishes never ready')); // the finishes button (ui/finishes.ts) comes last
  await page.addStyleTag({ content: '.debug { display: none !important; }' });
  for (const [pt, at] of POINTS) {
    await page.evaluate((at) => window.__progress(typeof at === 'number' ? at : window.__stopP(at)), at).catch((e) => errors.push(String(e)));
    await page.waitForTimeout(3500);
    const m = await page.evaluate(({ touch }) => {
      const vw = innerWidth, vh = innerHeight;
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0) || !el.checkVisibility({ visibilityProperty: true })) return false;
        for (let e = el; e && e !== document.body; e = e.parentElement) if (+getComputedStyle(e).opacity < 0.05) return false;
        return true;
      };
      const out = { overflowX: document.documentElement.scrollWidth - vw, off: [], overlaps: [], small: [], minFont: 99 };
      // interactive controls that are shown
      const ctrls = [...document.querySelectorAll('#overlay a, #overlay button, #overlay input, #overlay select, .dial__sun')].filter(vis);
      for (const el of ctrls) {
        const r = el.getBoundingClientRect();
        const id = (el.getAttribute('class') || el.tagName) + (el.textContent?.trim() ? ':' + el.textContent.trim().slice(0, 14) : el.getAttribute('aria-label') ? ':' + el.getAttribute('aria-label').slice(0, 14) : '');
        if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) if (!el.closest('.dial__sun')) out.off.push(`${id} [${r.left | 0},${r.top | 0},${r.right | 0},${r.bottom | 0}]`);
        if (touch && (r.width < 40 || r.height < 40) && !el.matches('.dial__secret, .skip')) out.small.push(`${id} ${r.width | 0}×${r.height | 0}`);
      }
      // blocks that must not collide
      const blocks = {
        top: '.top', logo: '.logo', topEnd: '.top__end', sig: '.sig', hero: '.hero h1', heroSub: '.hero__sub', heroGo: '.hero__go',
        card: '.card.is-active', dial: '.dial__body', acts: '.dial__acts', roomsList: '.rooms__list', roomsBar: '.rooms__bar',
        finaleIntro: '.finale.is-visible .finale__intro', finaleForm: '.finale.is-visible .enq', secret: '.secret.is-on',
      };
      const rects = {};
      for (const [k, sel] of Object.entries(blocks)) {
        const el = document.querySelector(sel);
        if (!el || !vis(el)) continue;
        // a card: union of its visible children (the ::before shade is huge)
        let r = el.getBoundingClientRect();
        if (k === 'card' || k === 'finaleForm') {
          const kids = [...el.children].filter(vis).map((c) => c.getBoundingClientRect());
          if (kids.length) r = { left: Math.min(...kids.map((q) => q.left)), top: Math.min(...kids.map((q) => q.top)), right: Math.max(...kids.map((q) => q.right)), bottom: Math.max(...kids.map((q) => q.bottom)) };
        }
        rects[k] = { l: r.left | 0, t: r.top | 0, r: r.right | 0, b: r.bottom | 0 };
        if (r.top < -1 || r.bottom > vh + 1 || r.left < -1 || r.right > vw + 1) out.off.push(`${k} [${r.left | 0},${r.top | 0},${r.right | 0},${r.bottom | 0}]`);
      }
      const keys = Object.keys(rects);
      const nest = new Set(['top|logo', 'top|topEnd', 'top|sig', 'hero|heroSub', 'hero|heroGo', 'heroSub|heroGo', 'dial|acts']);
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        const a = rects[keys[i]], b = rects[keys[j]];
        if (nest.has(`${keys[i]}|${keys[j]}`) || nest.has(`${keys[j]}|${keys[i]}`)) continue;
        const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        if (ox > 4 && oy > 4) out.overlaps.push(`${keys[i]}×${keys[j]} ${ox}×${oy}`);
      }
      // smallest visible text in the overlay
      for (const el of document.querySelectorAll('#overlay *')) {
        if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        if (!vis(el) || el.closest('.sr-only, .rooms__item span[class*=sr]')) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < out.minFont) { out.minFont = fs; out.minFontEl = el.className || el.tagName; }
      }
      out.rects = rects;
      out.h1 = parseFloat(getComputedStyle(document.querySelector('.hero h1')).fontSize);
      out.body = parseFloat(getComputedStyle(document.body).fontSize);
      return out;
    }, { touch });
    const file = `${outDir}/${name}_${pt}.png`;
    await page.screenshot({ path: file });
    report.push({ name, w, h, pt, ...m });
    const flag = [m.overflowX > 0 && `overflowX ${m.overflowX}`, m.off.length && `OFF ${m.off.join('; ')}`, m.overlaps.length && `OVERLAP ${m.overlaps.join('; ')}`, m.small.length && `SMALL ${m.small.join('; ')}`].filter(Boolean).join(' | ');
    console.log(`${name.padEnd(15)} ${pt.padEnd(8)} min ${m.minFont}px(${m.minFontEl}) h1 ${m.h1} ${flag || 'ok'}`);
  }
  if (errors.length) console.log(`${name} ERRORS: ${[...new Set(errors)].join(' / ')}`);
  await ctx.close();
}
writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 1));
await browser.close();
