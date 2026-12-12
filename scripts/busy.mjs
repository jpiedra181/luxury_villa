// Which functions run in the busiest moments of a ride: CPU profile while scrolling to and fro around a place, then the heaviest
// self times inside the N busiest 60 ms windows (a long frame whose time is script, not GPU: scripts/why.mjs tells which it is).
// Usage: node scripts/busy.mjs "[query, e.g. at=golden&tier=low]"   env: PORT=5180 (the dev server: readable names) RIDE=8 SPAN=28 CPU=4 TOUCH=1 TOP=3
import { chromium } from 'playwright-core';
const q = process.argv[2] ?? '';
const { PORT = '5180', RIDE = '8', TOUCH, CPU = '1', SPAN = '28', TOP = '3', WAIT = '4000', WIN = '60' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
await page.goto(`http://localhost:${PORT}/?timing&${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 180000 });
await page.waitForTimeout(+WAIT);
const swipe = async (dy, steps = 2) => {
  const pt = (y) => [{ x: 195, y, id: 1 }];
  const y0 = dy < 0 ? 660 : 240;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
  for (let k = 1; k <= steps; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + (dy * k) / steps) }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
const t0 = Date.now();
for (let i = 0; Date.now() - t0 < +RIDE * 1000; i++) {
  const dir = Math.floor(i / +SPAN) % 2 ? -1 : 1;
  if (TOUCH) { await swipe(-40 * dir); continue; }
  await page.mouse.wheel(0, 40 * dir);
  await page.waitForTimeout(30);
}
const { profile } = await cdp.send('Profiler.stop');
await b.close();

const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const idle = (n) => /^\((idle|program|garbage collector)\)$/.test(n.callFrame.functionName) && n.callFrame.functionName !== '(garbage collector)';
// time line of samples (µs), busy = not idle
let t = profile.startTime; const S = profile.samples.map((id, i) => { t += profile.timeDeltas[i]; return { t, id, dt: profile.timeDeltas[i + 1] ?? 0 }; });
const W = +WIN * 1000; const wins = [];
for (let a = 0, bI = 0, busy = 0; a < S.length; a++) {
  while (bI < S.length && S[bI].t < S[a].t + W) { if (!idle(byId.get(S[bI].id))) busy += S[bI].dt; bI++; }
  wins.push({ a, b: bI, busy });
  if (!idle(byId.get(S[a].id))) busy -= S[a].dt;
}
wins.sort((x, y) => y.busy - x.busy);
const picked = [];
for (const w of wins) { if (picked.length >= +TOP) break; if (picked.every((p) => w.a >= p.b || w.b <= p.a)) picked.push(w); }
const label = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`;
for (const w of picked) {
  const self = new Map(), incl = new Map();
  for (let i = w.a; i < w.b; i++) {
    const n = byId.get(S[i].id); if (idle(n)) continue;
    self.set(label(n), (self.get(label(n)) ?? 0) + S[i].dt);
    const seen = new Set();
    for (let id = S[i].id; id; id = parent.get(id)) { const l = label(byId.get(id)); if (!seen.has(l) && /\/src\//.test(byId.get(id).callFrame.url)) { seen.add(l); incl.set(l, (incl.get(l) ?? 0) + S[i].dt); } }
  }
  const top = (m, k) => [...m].sort((x, y) => y[1] - x[1]).slice(0, k).map(([l, v]) => `    ${(v / 1000).toFixed(1).padStart(6)} ms  ${l}`).join('\n');
  console.log(`window @${((S[w.a].t - profile.startTime) / 1000).toFixed(0)} ms · busy ${(w.busy / 1000).toFixed(0)} of ${WIN} ms\n  self\n${top(self, 9)}\n  ours (inclusive)\n${top(incl, 9)}`);
}
