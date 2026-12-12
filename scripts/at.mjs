// One stop at one viewport, as a visitor's device would lay it out (what does a 360 px phone really show?).
// Usage: node scripts/at.mjs <out.png> <stop|progress> [w=360] [h=612] [dpr=2]
//   env: PORT=5179 · BASE=es · TOUCH=0 (desktop pointer) · Q='tier=low' (extra query) · WAIT=4000
// Prints the layout width the page sees, the root font size and the smallest text and control on screen.
import { chromium } from 'playwright-core';

const [out = 'at.png', at = 'kitchen', w = '360', h = '612', dpr = '2'] = process.argv.slice(2);
const { PORT = '5179', BASE = '', TOUCH = '1', Q = '', WAIT = '4000' } = process.env;
const touch = TOUCH !== '0';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, isMobile: touch, hasTouch: touch });
const p = await ctx.newPage();
const where = /^[\d.]+$/.test(at) ? `p=${at}` : `at=${at}`;
await p.goto(`http://localhost:${PORT}/${BASE ? BASE + '/' : ''}?debug&${where}${Q ? '&' + Q : ''}`);
await p.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 60000 });
await p.waitForTimeout(+WAIT);
const info = await p.evaluate(() => {
  document.querySelector('.debug')?.remove();
  const seen = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) return null; for (let q = e; q; q = q.parentElement) { const c = getComputedStyle(q); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05 || (c.overflow !== 'visible' && q.offsetWidth <= 2)) return null; } return r; };
  let minFont = 99, minEl = '';
  const tw = document.createTreeWalker(document.getElementById('overlay'), NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) { const e = tw.currentNode.parentElement; if (!tw.currentNode.textContent.trim() || !seen(e)) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < minFont) { minFont = f; minEl = `${e.tagName}.${e.className} "${tw.currentNode.textContent.trim().slice(0, 18)}"`; } }
  const taps = [...document.querySelectorAll('#overlay a, #overlay button')].map((e) => [e, seen(e)]).filter(([, r]) => r).map(([e, r]) => `${Math.round(r.width)}×${Math.round(r.height)} ${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 14)}`);
  return { innerWidth, innerHeight, dpr: devicePixelRatio, rem: getComputedStyle(document.documentElement).fontSize, body: getComputedStyle(document.querySelector('.card.is-active > p') ?? document.body).fontSize, minFont: `${minFont}px ${minEl}`, taps };
});
await p.screenshot({ path: out });
console.log(JSON.stringify(info));
await b.close();
