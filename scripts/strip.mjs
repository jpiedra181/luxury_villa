// Contact sheet of the film between two page progresses, in ONE page load (authoring the camera path: what does each frame show?).
// Usage: node scripts/strip.mjs <out.png> [from=0.58] [to=0.73] [n=16]
//   env: PORT=5179 · COLS=4 · W=1280 H=720 (frame) · CELL=0.33 (scale in the sheet) · Q='tier=low' (extra query) · UI=1 keeps the overlay
//   TOUCH=1 phone (390×844 unless W/H given) · SETTLE=700 ms per frame
// Prints p, camera position and heading per frame.
import { chromium } from 'playwright-core';

const [out = 'strip.png', from = '0.58', to = '0.73', n = '16'] = process.argv.slice(2);
const { PORT = '5179', COLS = '4', CELL = '0.33', Q = '', SETTLE = '700' } = process.env;
const touch = !!process.env.TOUCH;
const W = +(process.env.W ?? (touch ? 390 : 1280)), H = +(process.env.H ?? (touch ? 844 : 720));
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await b.newContext({ viewport: { width: W, height: H }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })).newPage();
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto(`http://localhost:${PORT}/?debug${Q ? '&' + Q : ''}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.addStyleTag({ content: `.debug${process.env.UI ? '' : ', #overlay, .skip'} { display: none !important; }` });
const shots = [];
for (let i = 0; i < +n; i++) {
  const p = +from + ((+to - +from) * i) / Math.max(1, +n - 1);
  await page.evaluate((p) => window.__progress(p), p);
  await page.waitForTimeout(+SETTLE);
  const cam = await page.evaluate(() => {
    const c = window.__cam, d = c.getWorldDirection(c.position.clone().set(0, 0, 0));
    return `pos ${c.position.toArray().map((v) => v.toFixed(2)).join(',')} dir ${d.toArray().map((v) => v.toFixed(2)).join(',')} fov ${c.fov.toFixed(0)}`;
  });
  console.log(p.toFixed(4), cam);
  shots.push({ p, png: (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64') });
}
const cw = Math.round(W * +CELL), ch = Math.round(H * +CELL), cols = +COLS, rows = Math.ceil(shots.length / cols);
const sp = await b.newPage({ viewport: { width: cw * cols, height: ch * rows } });
await sp.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${cw}px);background:#000">${shots.map((s) => `<div style="position:relative"><img src="data:image/jpeg;base64,${s.png}" style="width:${cw}px;height:${ch}px;display:block"><b style="position:absolute;left:5px;top:3px;font:bold 15px sans-serif;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000">${s.p.toFixed(3)}</b></div>`).join('')}</body>`);
await sp.screenshot({ path: out });
console.log('sheet', out);
await b.close();
