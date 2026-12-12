// Floor plan cut from the real scene: looks straight down with the near plane at height `cut`, so everything above it is
// sliced off (authoring the camera path; starting point for the drawn plan). North (-z) is up, east (+x) to the right.
// Usage: node scripts/plan.mjs <out.png> [cx=3] [cz=1] [span=22 m across] [cut=2.0 m]
//   env: PORT=5179 · SIZE=1400 px · GRID=1 m · ROUTE='0.55,0.75' draws the camera path between two page progresses (dot every 0.005)
//        MARK='x,z;x,z' extra crosses · TOD=0.5
import { chromium } from 'playwright-core';
const [out = 'plan.png', cx = '3', cz = '1', span = '22', cut = '2.0'] = process.argv.slice(2);
const { PORT = '5179', SIZE = '1400', GRID = '1', ROUTE = '', MARK = '', TOD = '0.5' } = process.env;
const S = +SIZE;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: S, height: S } });
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto(`http://localhost:${PORT}/?debug&nopost&tod=${TOD}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.evaluate(() => window.__ready);
await page.waitForTimeout(1500);
// the film's positions first (the rail moves the real camera)
let path = [];
if (ROUTE) {
  const [p0, p1] = ROUTE.split(',').map(Number);
  for (let p = p0; p <= p1 + 1e-9; p += 0.005) {
    await page.evaluate((p) => window.__progress(p), p);
    await page.waitForTimeout(120);
    path.push(await page.evaluate(() => { const c = window.__cam, d = c.getWorldDirection(c.position.clone()); return [c.position.x, c.position.z, d.x, d.z, c.position.y]; }));
  }
}
const url = await page.evaluate(([cx, cz, span, cut]) => {
  const cam = window.__cam.clone(), H = 300;
  let top = window.__scene;
  while (top.parent) top = top.parent;
  top.traverse((o) => { if (o.children.length > 3 && !o.visible) o.visible = true; });
  cam.fov = (2 * Math.atan(span / 2 / (H - cut)) * 180) / Math.PI;
  cam.aspect = 1;
  cam.near = H - cut; cam.far = H + 2;
  cam.position.set(cx, H, cz + 0.001);
  cam.up.set(0, 0, -1);
  cam.lookAt(cx, 0, cz);
  cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  const gl = window.__r.gl;
  top.fog = null;
  gl.setRenderTarget(null);
  gl.render(top, cam);
  return gl.domElement.toDataURL('image/jpeg', 0.9);
}, [+cx, +cz, +span, +cut]);
// overlay: grid, labels, path
const k = S / +span, X = (x) => (x - +cx) * k + S / 2, Z = (z) => (z - +cz) * k + S / 2;
let svg = '';
for (let x = Math.ceil(+cx - +span / 2); x <= +cx + +span / 2; x += +GRID) svg += `<line x1="${X(x)}" x2="${X(x)}" y1="0" y2="${S}" stroke="${x % 5 ? '#fff3' : '#ff08'}"/><text x="${X(x) + 2}" y="12" fill="#ff0" font-size="12">${x}</text>`;
for (let z = Math.ceil(+cz - +span / 2); z <= +cz + +span / 2; z += +GRID) svg += `<line y1="${Z(z)}" y2="${Z(z)}" x1="0" x2="${S}" stroke="${z % 5 ? '#fff3' : '#ff08'}"/><text x="2" y="${Z(z) - 2}" fill="#ff0" font-size="12">${z}</text>`;
path.forEach(([x, z, dx, dz], i) => { svg += `<line x1="${X(x)}" y1="${Z(z)}" x2="${X(x + dx * 0.6)}" y2="${Z(z + dz * 0.6)}" stroke="#0ff" stroke-width="1"/><circle cx="${X(x)}" cy="${Z(z)}" r="${i % 2 ? 2 : 3.5}" fill="${i % 2 ? '#f0f' : '#f00'}"/>`; });
if (ROUTE) { const [p0] = ROUTE.split(',').map(Number); path.forEach(([x, z], i) => { if (i % 2 === 0) svg += `<text x="${X(x) + 5}" y="${Z(z) - 4}" fill="#fff" font-size="11" stroke="#000" stroke-width="2.5" paint-order="stroke">${(p0 + i * 0.005).toFixed(2).slice(1)}</text>`; }); }
for (const m of MARK ? MARK.split(';') : []) { const [x, z] = m.split(',').map(Number); svg += `<path d="M${X(x) - 6} ${Z(z)}h12M${X(x)} ${Z(z) - 6}v12" stroke="#0f0" stroke-width="2"/>`; }
const sp = await b.newPage({ viewport: { width: S, height: S } });
await sp.setContent(`<body style="margin:0"><img src="${url}" style="position:absolute;width:${S}px;height:${S}px"><svg width="${S}" height="${S}" style="position:absolute;font-family:sans-serif">${svg}</svg></body>`);
await sp.screenshot({ path: out });
console.log('plan', out, ROUTE ? `${path.length} path points` : '');
await b.close();
