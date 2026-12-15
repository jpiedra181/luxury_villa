// Icons, social images and the hero still of the version without 3D, from the running preview. Usage: node scripts/brand.mjs [port=5190]
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const port = process.argv[2] ?? '5190';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const svg = readFileSync('public/favicon.svg', 'utf8');
for (const [f, s] of [['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${s}" height="${s}" style="display:block" `).replace('rx="14"', s === 180 ? 'rx="0"' : 'rx="14"')}</body>`);
  await p.screenshot({ path: `public/${f}`, omitBackground: true });
  await p.close();
}
for (const [f, path, w, h, hide] of [['og.jpg', '', 1200, 630, '.dial, .top__end, .sig, .hero__go'], ['og-es.jpg', 'es/', 1200, 630, '.dial, .top__end, .sig, .hero__go'], ['stills/hero.jpg', '', 1280, 720, '#overlay']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto(`http://localhost:${port}/${path}`);
  await p.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 60000 });
  await p.addStyleTag({ content: `${hide} { display: none !important; } .hero { padding-bottom: 4rem !important; }` });
  await p.waitForTimeout(6000);
  await p.screenshot({ path: `public/${f}`, quality: 84 });
  await p.close();
}
await b.close();
