// Screenshot the running dev server with real GPU (system Chrome) and print debug overlay + console errors.
// Usage: node scripts/shot.mjs <out.png> [views] [port=5179] [w=1280] [h=720]
//   views: ';'-separated list; each is a progress number ("0.4") or a raw query ("cam=x,y,z,tx,ty,tz,fov&tod=0.3").
//   Several views → out_0.png, out_1.png, ...   SHEET=1 also writes out_sheet.png (labelled 2-column contact sheet).
//   WAIT=8000 waits longer before capturing (fps after the deferred lightmap upload).
//   CLICK='<css selector>' clicks it once the scene is ready (e.g. CLICK=".hours [data-i='3']"), then waits 2.5 s.
//   BASE=es captures another page (language; no slashes: Git Bash rewrites "/es/" into a Windows path); NODEBUG=1 hides the debug overlay (og images).
//   TOUCH=1 emulates a phone (touch, dpr 2). The tier is measured (core/device.ts): on this PC it is `high`; add `tier=mid|low` to the query for the phone profiles.
//   CLEAN=1 hides the UI (stills for the static version: out.jpg → JPEG, QUALITY=0..100, default 82).
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [out = 'shot.png', atArg = '0', port = '5179', w = '1280', h = '720'] = process.argv.slice(2);
const ats = atArg.split(';');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const page = await (await browser.newContext({ viewport: { width: +w, height: +h }, ...(process.env.TOUCH ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })).newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

const files = [];
for (let i = 0; i < ats.length; i++) {
  const q = ats[i].includes('=') ? ats[i] : `at=${ats[i]}`;
  await page.goto(`http://localhost:${port}/${process.env.BASE ? process.env.BASE.replace(/^\/|\/$/g, '') + '/' : ''}?debug&${q}`, { waitUntil: 'load' });
  await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 }).catch(() => errors.push('loader never finished'));
  await page.waitForTimeout(+(process.env.WAIT ?? 2500)); // let scroll settle + fps sample (WAIT=ms, e.g. 8000 after the deferred 4K lightmaps)
  if (process.env.CLICK) { await page.click(process.env.CLICK); await page.waitForTimeout(2500); }
  const dbg = await page.locator('pre.debug').textContent().catch(() => '(no debug)');
  if (process.env.NODEBUG) await page.addStyleTag({ content: '.debug { display: none !important; }' });
  if (process.env.CLEAN) await page.addStyleTag({ content: '#overlay, .debug, .skip { display: none !important; }' });
  const file = ats.length > 1 ? out.replace(/\.(png|jpe?g)$/, `_${i}.$1`) : out;
  const jpeg = /\.jpe?g$/.test(file);
  await page.screenshot({ path: file, ...(jpeg ? { quality: +(process.env.QUALITY ?? 82) } : {}) });
  files.push(file);
  const gpu = i === 0 ? await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
  }) : '';
  console.log(`${file} | ${dbg.replace(/\n/g, ' | ')}${gpu ? ` | GPU: ${gpu}` : ''}`);
}
if (process.env.SHEET && files.length > 1) {
  const cw = Math.round(+w / 2), ch = Math.round(+h / 2), cols = 2, rows = Math.ceil(files.length / cols);
  const imgs = files.map((f, i) => `<div style="position:relative"><img src="data:image/png;base64,${readFileSync(f).toString('base64')}" style="width:${cw}px;height:${ch}px;display:block"><b style="position:absolute;left:6px;top:4px;font:bold 22px sans-serif;color:#fff;text-shadow:0 0 4px #000">${i}</b></div>`).join('');
  const sp = await browser.newPage({ viewport: { width: cw * cols, height: ch * rows } });
  await sp.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${cw}px)">${imgs}</body>`);
  await sp.screenshot({ path: out.replace(/\.png$/, '_sheet.png') });
  console.log('sheet', out.replace(/\.png$/, '_sheet.png'));
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
await browser.close();
