// Contrast of every visible text against the real picture behind it (axe cannot see a canvas). Text is made transparent, the frame captured,
// and each text box compared with the 90th percentile of luminance behind it (worst case for light text).
// Text that is hidden from sight (clipped to a pixel, for screen readers) and outline type (transparent fill: a drawing) are not measured.
// The logotype is reported apart and not counted (WCAG 1.4.3 exempts logotypes; it is set without a plate on purpose, STATUS §Logo nuevo).
// Usage: node scripts/contrast.mjs [desktop|mobile]   env: PORT=5190 BASE=es ONLY=pool,golden OUT=dir (saves <dir>/<mode>_<stop>.png) VIEW=1440x900
import { chromium } from 'playwright-core';
const { PORT = '5190', BASE = 'es', ONLY = '', OUT = '', VIEW = '1440x900' } = process.env; const [vw, vh] = VIEW.split('x').map(Number); const mobile = process.argv[2] === 'mobile';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: vw, height: vh } });
let bad = 0;
for (const at of ['0', 'arrival', 'living', 'pool', 'kitchen', 'terrace', 'golden', 'night', 'bedroom', '1'].filter((a) => !ONLY || ONLY.split(',').includes(a))) {
  const p = await ctx.newPage();
  await p.goto(`http://localhost:${PORT}/${BASE}/?debug&at=${at}`);
  await p.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 60000 });
  await p.waitForFunction(() => !window.__finReady || window.__finReady(), null, { timeout: 60000 }).catch(() => {}); // the finishes button comes last
  await p.waitForTimeout(at === '0' ? 4500 : 4000);
  await p.evaluate(() => document.querySelector('.debug')?.remove());
  if (OUT) await p.screenshot({ path: `${OUT}/${mobile ? 'm' : 'd'}_${at}.png` });
  const boxes = await p.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.getElementById('overlay'), NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode, e = n.parentElement;
      if (!n.textContent.trim() || e.closest('.sr-only, [hidden]')) continue;
      const cs = getComputedStyle(e); let op = 1; for (let q = e; q; q = q.parentElement) { const c = getComputedStyle(q); op *= +c.opacity; if (c.visibility === 'hidden' || c.display === 'none' || (c.overflow !== 'visible' && (q.offsetWidth <= 2 || q.offsetHeight <= 2))) op = 0; }
      if (op < 0.05 || /,\s*0\)$/.test(cs.color)) continue;
      const r = document.createRange(); r.selectNodeContents(n); const g = r.getBoundingClientRect();
      if (g.width < 4 || g.height < 4 || g.right < 0 || g.left > innerWidth) continue;
      out.push({ t: n.textContent.trim().slice(0, 30), x: g.x, y: g.y, w: g.width, h: g.height, c: cs.color, op, size: parseFloat(cs.fontSize), bold: +cs.fontWeight >= 600, cls: e.className || e.tagName, logo: !!e.closest('.logo') });
    }
    const st = document.createElement('style'); st.textContent = '#overlay * { color: transparent !important; text-shadow: none !important; } .fly-sun, .cursor { display: none }'; document.head.append(st);
    return out;
  });
  await p.waitForTimeout(400);
  const png = (await p.screenshot()).toString('base64');
  const res = await p.evaluate(async ([png, boxes]) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
    const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const c = cv.getContext('2d'); c.drawImage(im, 0, 0);
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return boxes.map((o) => {
      const d = c.getImageData(Math.max(0, o.x), Math.max(0, o.y), Math.max(1, o.w), Math.max(1, o.h)).data, ls = []; for (let i = 0; i < d.length; i += 16) ls.push(L(d[i], d[i + 1], d[i + 2])); ls.sort((a, b) => a - b);
      const m = o.c.match(/[\d.]+/g).map(Number), bgHi = ls[Math.floor(ls.length * 0.9)], bgLo = ls[Math.floor(ls.length * 0.1)], a = (m[3] ?? 1) * o.op;
      const lt = L(m[0], m[1], m[2]); const bg = lt > 0.4 ? bgHi : bgLo, t = lt * a + bg * (1 - a);
      return { ...o, r: (Math.max(t, bg) + 0.05) / (Math.min(t, bg) + 0.05), need: o.size >= 24 || (o.size >= 18.66 && o.bold) ? 3 : 4.5 };
    });
  }, [png, boxes]);
  const f = res.filter((o) => o.r < o.need && !o.logo && !/^·|↓/.test(o.t)); bad += f.length; const lg = res.find((o) => o.logo);
  console.log(at.padEnd(9), res.length, 'texts', f.length ? 'LOW: ' + f.map((o) => `${o.t} (${o.cls}) ${o.r.toFixed(1)}`).join(' | ') : 'ok', lg ? `· logo ${lg.r.toFixed(1)}` : '');
  await p.close();
}
console.log('below AA:', bad);
await b.close();
