// Where the start-up time goes: long main-thread tasks and milestones until the hero opens. Usage: node scripts/load_t.mjs [query]   env: PORT
import { chromium } from 'playwright-core';
const { PORT = '5179' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
await page.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); });
await page.goto(`http://localhost:${PORT}/?${process.argv[2] ?? ''}`);
const marks = []; let last = '';
const t0 = Date.now();
for (;;) { const s = await page.evaluate(() => [Math.round(performance.now()), document.querySelector('.ld__pct b')?.textContent, document.documentElement.hasAttribute('data-ready')]); if (s[1] !== last) { marks.push(s[0] + 'ms ' + s[1] + '%'); last = s[1]; } if (s[2] || Date.now() - t0 > 60000) { console.log('ready at', s[0], 'ms'); break; } await page.waitForTimeout(60); }
console.log(marks.filter((_, i) => i % 12 === 0).join(' · ')); console.log('long tasks', JSON.stringify(await page.evaluate(() => window.__lt.filter((x) => x[1] > 80))));
await page.waitForTimeout(6000);
console.log('all long tasks > 60 ms after ready', JSON.stringify(await page.evaluate(() => window.__lt.filter((x) => x[1] > 60).slice(-8))));
await b.close();
