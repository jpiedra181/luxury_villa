// Contact sheet of fixed candidate cameras in ONE page load (authoring camera keys before writing them into content/camera.ts).
// Usage: node scripts/cams.mjs <out.png> "<x,y,z,tx,ty,tz,fov;...>" [p=0.6 page progress: sets the hour and the exposure]
//   env: PORT=5179 · COLS=4 · CELL=0.33 · W H · Q='tier=low' · UI=1
import { chromium } from 'playwright-core';
const [out = 'cams.png', list = '', p = '0.6'] = process.argv.slice(2);
const { PORT = '5179', COLS = '4', CELL = '0.33', Q = '', W = '1280', H = '720' } = process.env;
const cams = list.split(';').filter(Boolean).map((c) => c.split(',').map(Number));
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: +W, height: +H } });
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto(`http://localhost:${PORT}/?debug${Q ? '&' + Q : ''}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.addStyleTag({ content: `.debug${process.env.UI ? '' : ', #overlay, .skip'} { display: none !important; }` });
await page.evaluate((p) => window.__progress(p), +p);
await page.waitForTimeout(1200);
const shots = [];
for (const c of cams) {
  await page.evaluate((c) => window.__view({ pos: c.slice(0, 3), target: c.slice(3, 6), fov: c[6] ?? 60 }, null), c);
  await page.waitForTimeout(900);
  shots.push({ name: c.join(','), png: (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64') });
}
const cw = Math.round(+W * +CELL), ch = Math.round(+H * +CELL), cols = +COLS, rows = Math.ceil(shots.length / cols);
const sp = await b.newPage({ viewport: { width: cw * cols, height: ch * rows } });
await sp.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${cw}px);background:#000">${shots.map((s, i) => `<div style="position:relative"><img src="data:image/jpeg;base64,${s.png}" style="width:${cw}px;height:${ch}px;display:block"><b style="position:absolute;left:5px;top:3px;font:bold 13px sans-serif;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000">${i}: ${s.name}</b></div>`).join('')}</body>`);
await sp.screenshot({ path: out });
console.log('sheet', out);
await b.close();
