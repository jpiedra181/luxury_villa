// Finishes in the real page: at each view, waits for the finishes to be ready, then paints one family and photographs the gesture
// half-way and at the end. Usage: node scripts/fin.mjs <outdir> "<query>|<family>|<option>;..." [port=5179] [w=1440] [h=900]
//   TOUCH=1 phone (dpr 2). BASE=es. MID=ms (default 560) = when the half-way shot is taken. DPR=1.5 desktop pixel ratio.
//   PERF=1: no shots; frame times during the gesture (2.2 s): longest, and how many over 25 ms. CPU=4 throttles the processor (phones).
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
const [out = 'fin', list = 'at=arrival|wood|1', port = '5179', w = '1440', h = '900'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await b.newContext({ viewport: { width: +w, height: +h }, ...(process.env.TOUCH ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : process.env.DPR ? { deviceScaleFactor: +process.env.DPR } : {}) })).newPage();
if (process.env.CPU) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
let n = 0;
for (const v of list.split(';')) {
  const [q, f, i] = v.split('|');
  await page.goto(`http://localhost:${port}/${process.env.BASE ? process.env.BASE + '/' : ''}?debug&${q}`, { waitUntil: 'load' });
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
  await page.addStyleTag({ content: '.debug { display: none !important; }' });
  await page.waitForFunction(() => window.__finReady?.(), null, { timeout: 90000 }).catch(() => errors.push('finishes never ready'));
  await page.waitForTimeout(2500);
  if (process.env.PERF) {
    const r = await page.evaluate(([f, i]) => new Promise((res) => {
      const d = []; let last = performance.now(), on = true;
      const tick = (t) => { d.push(t - last); last = t; if (on) requestAnimationFrame(tick); };
      requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick); window.__fin(f, +i); });
      setTimeout(() => { on = false; d.sort((a, b) => b - a); res({ n: d.length, max: d.slice(0, 4).map((x) => x.toFixed(1)).join(' '), over25: d.filter((x) => x > 25).length, over50: d.filter((x) => x > 50).length }); }, 2200);
    }), [f, i]);
    console.log(v, JSON.stringify(r));
    n++; continue;
  }
  await page.screenshot({ path: `${out}/${n}_a.jpg`, type: 'jpeg', quality: 84 });
  const t0 = Date.now();
  if (process.env.FREEZE) { // the front stopped half-way: FREEZE=0.5
    await page.evaluate(([f, i, x]) => window.__fin(f, +i, true, x), [f, i, +process.env.FREEZE]);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${n}_f.jpg`, type: 'jpeg', quality: 88 });
    n++; continue;
  }
  void page.evaluate(([f, i]) => window.__fin(f, +i), [f, i]);
  if (process.env.SEQ) { // a strip of the gesture: one shot every SEQ ms
    for (let k = 0; k < 12; k++) { await page.screenshot({ path: `${out}/${n}_s${String(k).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 70 }); await page.waitForTimeout(+process.env.SEQ); }
    await page.waitForTimeout(1500); n++; continue;
  }
  await page.waitForTimeout(+(process.env.MID ?? 560));
  await page.screenshot({ path: `${out}/${n}_b.jpg`, type: 'jpeg', quality: 84 });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${out}/${n}_c.jpg`, type: 'jpeg', quality: 84 });
  console.log(n, v, 'mid shot at', Date.now() - t0, 'ms');
  n++;
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
await b.close();
