// Weight and time to open of the PRODUCTION build as a real host would serve it: its own static server over dist/ with brotli for text
// (vite preview sends JS uncompressed, which overstates both), cold cache, throttled line, system Chrome + real GPU.
// Usage: node scripts/weight.mjs [query]   env: PROFILES=cable,4g,slow,3g · TOUCH=1 CPU=4 (phone) · BASE=es · RUNS=1 · PORT=5178 · LIST=1 (every file)
// Prints per line: first paint, visit open (html[data-ready]), bytes on the wire by then, bytes once everything has arrived, requests.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const { PROFILES = 'cable,4g,slow,3g', TOUCH, CPU = '1', BASE = '', RUNS = '1', PORT = '5178', LIST } = process.env;
const q = process.argv[2] ?? '';
const LINES = { cable: [50, 20], '4g': [10, 40], slow: [4, 80], '3g': [1.6, 150] }; // Mbps down, ms of latency
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.xml': 'application/xml',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.avif': 'image/avif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp4': 'video/mp4' };
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml']);
const cache = new Map();
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = join('dist', normalize(p));
  if (!f.startsWith('dist') || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
  const ext = extname(f);
  let body = cache.get(f);
  if (!body) { body = readFileSync(f); if (TEXT.has(ext)) body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }); cache.set(f, body); }
  res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': body.length, ...(TEXT.has(ext) ? { 'content-encoding': 'br' } : {}), 'cache-control': 'no-store' });
  res.end(body);
}).listen(+PORT);

const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const kind = (u) => (/\.(js|css|html)$|\/$/.test(u) ? 'code' : /\/fonts\//.test(u) ? 'fonts' : /\.glb(\.z)?$/.test(u) ? 'geometry' : /lm_|lampvol|skyvis|roomprobes|pooldepth/.test(u) ? 'light' : /tex_|finishes|\/plan\//.test(u) ? 'textures' : 'other');
for (const name of PROFILES.split(',')) {
  const [mbps, rtt] = LINES[name];
  for (let r = 0; r < +RUNS; r++) {
    const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: rtt, downloadThroughput: (mbps * 1e6) / 8, uploadThroughput: 1e6 / 8 });
    if (+CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +CPU });
    const urls = new Map(), done = [];
    let last = Date.now();
    cdp.on('Network.requestWillBeSent', (e) => { urls.set(e.requestId, e.request.url); last = Date.now(); });
    cdp.on('Network.loadingFinished', (e) => { done.push([Date.now(), e.encodedDataLength, new URL(urls.get(e.requestId) ?? 'http://x/?').pathname]); last = Date.now(); });
    const t0 = Date.now();
    await page.goto(`http://localhost:${PORT}/${BASE ? BASE + '/' : ''}?${q}`, { waitUntil: 'commit' });
    await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 240000 });
    const ready = Date.now();
    const fcp = await page.evaluate(() => Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0));
    while (Date.now() - last < +(process.env.QUIET ?? 5000) && Date.now() - ready < 180000) await page.waitForTimeout(500); // until the line has been quiet for 5 s
    const sum = (rows) => rows.reduce((a, x) => a + x[1], 0) / 1e6;
    const first = done.filter((x) => x[0] <= ready);
    const by = {};
    for (const [, n, u] of done) by[kind(u)] = (by[kind(u)] ?? 0) + n / 1e6;
    const marks = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime / 100) / 10])));
    console.log(`${name.padEnd(5)} ${String(mbps).padStart(4)} Mbps ${String(rtt).padStart(3)} ms${TOUCH ? ' phone' : ''}${+CPU > 1 ? ' cpu/' + CPU : ''} ${q}: first paint ${(fcp / 1000).toFixed(1)} s · open ${((ready - t0) / 1000).toFixed(1)} s with ${sum(first).toFixed(2)} MB · all in ${((last - t0) / 1000).toFixed(1)} s: ${sum(done).toFixed(2)} MB, ${done.length} requests`);
    console.log('      ' + Object.entries(by).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · ') + ' MB');
    if (r === 0 && name === PROFILES.split(',')[0]) console.log('      marks (s)', JSON.stringify(marks));
    if (LIST) for (const [t, n, u] of done) if (n > 0 && u.startsWith('/')) console.log(`      ${((t - t0) / 1000).toFixed(1).padStart(6)} s ${(n / 1e3).toFixed(0).padStart(6)} kB ${t <= ready ? ' ' : '+'} ${u}`);
    await ctx.close();
  }
}
await b.close();
server.close();
