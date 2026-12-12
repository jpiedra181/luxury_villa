// Several moments of the film in one load, as JPEGs (backdrops for a proposal, before/after sheets).
// Usage: node scripts/frames.mjs <outDir> <name=where,name=where,…> [w=1440] [h=900] [dpr=1]
//   where = stop id, a page progress, or `stop-0.012` (a progress offset from a stop)
//   env: PORT=5179 · BASE=es · TOUCH=0 · Q='tier=low' · WAIT=2600 · HIDE='.dial,.rooms' (selectors hidden before each shot) · CSS='…' (any style sheet)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = '.', list = '', w = '1440', h = '900', dpr = '1'] = process.argv.slice(2);
const { PORT = '5179', BASE = '', TOUCH = '0', Q = '', WAIT = '2600', HIDE = '', CSS = '' } = process.env;
const touch = TOUCH !== '0';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, isMobile: touch, hasTouch: touch });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('ERR', String(e)));
await p.goto(`http://localhost:${PORT}/${BASE ? BASE + '/' : ''}?debug${Q ? '&' + Q : ''}`);
await p.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await p.evaluate(() => window.__ready);
await p.waitForTimeout(6000);
await p.evaluate((hide) => { document.querySelector('.debug')?.remove(); if (hide) { const s = document.createElement('style'); s.textContent = `${hide} { visibility: hidden !important; }`; document.head.append(s); } }, HIDE);
if (CSS) await p.addStyleTag({ content: CSS });
for (const item of list.split(',').filter(Boolean)) {
  const [name, where] = item.split('=');
  const m = /^([a-z]+)([+-][\d.]+)?$/.exec(where);
  const prog = await p.evaluate(([id, off, raw]) => (id ? window.__stopP(id) + (off ? parseFloat(off) : 0) : parseFloat(raw)), [m?.[1] ?? null, m?.[2] ?? null, where]);
  // come from a little before, as the scroll would (the gestures build on the way in)
  await p.evaluate((q) => window.__progress(q), Math.max(0, prog - 0.004));
  await p.waitForTimeout(500);
  await p.evaluate((q) => window.__progress(q), prog);
  await p.waitForTimeout(+WAIT);
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86 });
  console.log(name, prog.toFixed(4));
}
await b.close();
