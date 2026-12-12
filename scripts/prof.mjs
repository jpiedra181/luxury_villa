// CPU profile of the start-up (until the loader opens): inclusive time of our functions and heaviest self times.
// Usage: npx vite build --minify false --outDir dist-prof && npx vite preview --outDir dist-prof --port 5191 &  then: node scripts/prof.mjs [query]   env: PORT=5191 MOBILE=1 CPU=1
import { chromium } from 'playwright-core';
const { PORT = '5191', MOBILE, CPU = '1' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(MOBILE ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
const c = await ctx.newCDPSession(page);
if (+CPU > 1) await c.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start');
const t0 = Date.now();
await page.goto(`http://localhost:${PORT}/?${process.argv[2] ?? ''}`, { waitUntil: 'commit' });
await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
const t1 = Date.now() - t0;
const { profile } = await c.send('Profiler.stop');
const byId = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map(); for (const n of profile.nodes) for (const k of n.children ?? []) parent.set(k, n.id);
const self = new Map(); profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + profile.timeDeltas[i] / 1000));
const inc = new Map(), own = new Map(); const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().replace(/-[\w-]+\.js/, '')}:${n.callFrame.lineNumber + 1}`;
for (const [id, ms] of self) { const seen = new Set(); own.set(name(byId.get(id)), (own.get(name(byId.get(id))) ?? 0) + ms); for (let k = id; k; k = parent.get(k)) { const f = name(byId.get(k)); if (!seen.has(f)) { seen.add(f); inc.set(f, (inc.get(f) ?? 0) + ms); } } }
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).filter(([k]) => !/\(root\)|\(idle\)|\(program\)/.test(k)).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(6)} ${k}`).join('\n');
console.log('ready', t1, 'ms\n-- inclusive\n' + top(inc, 46) + '\n-- self\n' + top(own, 16));
await b.close();
