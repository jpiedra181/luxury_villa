// The living plan in its three states, at one viewport: between two stops, at a stop (the sun band on the sundial), and open
// (the button by the sundial on wide screens; the rooms sheet on small ones). Prints what it finds on the way.
// Usage: node scripts/plan-check.mjs <outDir> [w=1440] [h=900] [dpr=1]
//   env: PORT=5179 · BASE=es · TOUCH=0 · Q='tier=low' · LEG=0.285 (a progress between two stops) · STOP=kitchen
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = '.', w = '1440', h = '900', dpr = '1'] = process.argv.slice(2);
const { PORT = '5179', BASE = '', TOUCH = '0', Q = '', LEG = '0.285', STOP = 'kitchen' } = process.env;
const touch = TOUCH !== '0';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, isMobile: touch, hasTouch: touch });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('ERR', String(e)));
p.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 200)));
await p.goto(`http://localhost:${PORT}/${BASE ? BASE + '/' : ''}?debug${Q ? '&' + Q : ''}`);
await p.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await p.evaluate(() => window.__ready);
await p.waitForFunction(() => performance.getEntriesByName('plan').length > 0, null, { timeout: 60000 }).catch(() => console.log('the sun of the plan never arrived'));
await p.evaluate(() => document.querySelector('.debug')?.remove());
const tag = `${w}x${h}`;
const shot = (n) => p.screenshot({ path: `${out}/${n}_${tag}.jpg`, type: 'jpeg', quality: 86 });
const at = async (q) => { await p.evaluate((q) => window.__progress(q - 0.004), q); await p.waitForTimeout(400); await p.evaluate((q) => window.__progress(q), q); await p.waitForTimeout(2600); };

await at(+LEG);
console.log('leg', await p.evaluate(() => { const e = document.getElementById('plan'), r = e.getBoundingClientRect(); return { on: e.classList.contains('is-on'), opacity: e.style.opacity, cap: e.querySelector('.plan__cap')?.textContent, box: [r.left, r.top, r.width, r.height].map(Math.round), sun: e.querySelector('.map')?.classList.contains('has-sun'), you: e.querySelector('.map__you')?.style.transform }; }));
await shot('leg');
await at(await p.evaluate((id) => window.__stopP(id), STOP));
console.log('stop', await p.evaluate(() => ({ plan: document.getElementById('plan').style.opacity, band: document.querySelectorAll('.dial__sunny b').length, bandOn: document.querySelector('.dial__sunny').classList.contains('is-on'), here: document.querySelector('.dial__here').textContent, hereShown: getComputedStyle(document.querySelector('.dial__here')).display !== 'none' })));
await shot('stop');
const wide = await p.evaluate(() => getComputedStyle(document.querySelector('.dial__plan')).display !== 'none');
if (wide) {
  await p.click('.dial__plan');
  await p.waitForTimeout(1200);
  await shot('open');
  const room = await p.$('.atlas .map__room[data-room="pool"]');
  await room?.hover();
  await p.waitForTimeout(500);
  console.log('open', await p.evaluate(() => ({ h: document.querySelector('.atlas h2').textContent, idx: document.querySelector('.atlas__idx').textContent, cursor: document.querySelector('.rooms__cursor').style.transform, map: (() => { const r = document.querySelector('.atlas .map').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })(), info: (() => { const r = document.querySelector('.atlas__info').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })(), bands: (() => { const r = document.querySelector('.rooms__list .rooms__sun').getBoundingClientRect(); return [r.left, r.width].map(Math.round); })() })));
  await shot('open_pool');
  await p.click('.atlas__go');
  await p.waitForTimeout(4500);
  console.log('went to', await p.evaluate(() => ({ p: +window.__p().toFixed(3), pool: +window.__stopP('pool').toFixed(3), open: !document.getElementById('atlas').hidden })));
} else {
  await p.click('.rooms__now');
  await p.waitForTimeout(1200);
  console.log('sheet', await p.evaluate(() => { const s = document.querySelector('.sheet'), r = s.getBoundingClientRect(), m = s.querySelector('.map')?.getBoundingClientRect(), d = document.querySelector('.dial__body').getBoundingClientRect(), o = s.querySelector('ol'); return { open: s.open, box: [r.left, r.top, r.width, r.height].map(Math.round), map: m && [m.width, m.height].map(Math.round), dialTop: Math.round(d.top), list: [o.clientHeight, o.scrollHeight] }; }));
  const lit = () => p.evaluate(() => { const c = document.querySelector('.sheet .map canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i]; return [c.width, Math.round(n / 255)]; });
  console.log('sun on the sheet [frame width, lit cells]', await lit());
  await shot('sheet');
  // the sun dragged with the sheet up: the plan follows
  const sun = await p.$('.dial__sun');
  const box = await sun.boundingBox();
  await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + 120, box.y, { steps: 6 }); await p.mouse.up();
  await p.waitForTimeout(900);
  console.log('… with the sun dragged', await lit(), await p.evaluate(() => document.querySelector('.dial__sun b').textContent));
  await shot('sheet_later');
  await p.click('.sheet .map__room[data-room="pool"]', { force: true });
  await p.waitForTimeout(4500);
  console.log('went to', await p.evaluate(() => ({ p: +window.__p().toFixed(3), pool: +window.__stopP('pool').toFixed(3), open: document.querySelector('.sheet').open })));
}
await b.close();
