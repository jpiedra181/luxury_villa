// Video memory of the page (Windows): dedicated and shared MB of this browser's GPU process once the whole visit is loaded, at a place.
// "Shared" above a few MB = the card is full and Windows has moved part of it to system memory: frames of 0.3–1 s whenever it is touched.
// Usage: node scripts/vram.mjs "[query, e.g. at=pool&tier=high]"   env: PORT=5179 VIEW=2560x1300 DPR=1.5 TOUCH=1 HEADED=1 RIDE=6 (s scrolling first)
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const q = process.argv[2] ?? '';
const { PORT = '5179', TOUCH, HEADED, VIEW = '1280x720', DPR = '1', RIDE = '6' } = process.env;
const [VW, VH] = VIEW.split('x').map(Number);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: !HEADED, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext(TOUCH ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: VW, height: VH }, deviceScaleFactor: +DPR });
const page = await ctx.newPage();
const gpuPid = (await (await b.newBrowserCDPSession()).send('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'GPU')?.id;
const mem = () => {
  const ps = `$s=(Get-Counter '\\GPU Process Memory(pid_${gpuPid}_*)\\Dedicated Usage','\\GPU Process Memory(pid_${gpuPid}_*)\\Shared Usage' -ErrorAction SilentlyContinue).CounterSamples; ($s | ForEach-Object { [math]::Round($_.CookedValue/1MB) }) -join ' '; (nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits)`;
  const [own, all] = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(/\r?\n/);
  const [ded, shared] = own.split(' ').map(Number);
  const [used, util] = all.split(',').map((x) => +x);
  return { ded, shared, used, util };
};
const before = mem();
await page.goto(`http://localhost:${PORT}/?timing&${q}`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.waitForFunction(() => performance.getEntriesByName('rest').length > 0, null, { timeout: 120000 });
const t0 = Date.now();
for (let i = 0; Date.now() - t0 < +RIDE * 1000; i++) { await page.mouse.wheel(0, 40 * (Math.floor(i / 28) % 2 ? -1 : 1)); await page.waitForTimeout(30); }
await page.waitForTimeout(1500);
const after = mem();
const info = await page.evaluate(() => { const r = window.__r; return `${document.querySelector('body > pre')?.textContent.split('\n')[0] ?? ''} · canvas ${r.gl.domElement.width}×${r.gl.domElement.height} · scale ${r.scale} · tex ${r.gl.info.memory.textures}`; });
console.log(`${q || '(default)'} ${TOUCH ? '390x844@3' : VIEW + '@' + DPR}: page ${after.ded - before.ded} MB dedicated, ${after.shared - before.shared} MB shared (browser alone ${before.ded}) · card ${before.used} → ${after.used} MB, GPU ${after.util} %`);
console.log('  ' + info);
await b.close();
