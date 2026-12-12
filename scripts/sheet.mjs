// Contact sheet of existing images. Usage: node scripts/sheet.mjs <out.png> <cols> <cellW> <cellH> <img> [img...]
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [out, cols, w, h, ...files] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage({ viewport: { width: +cols * +w, height: Math.ceil(files.length / +cols) * +h } });
const img = (f) => '<img style="width:' + w + 'px;height:' + h + 'px;object-fit:contain;background:#000" src="data:image/' + (f.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + readFileSync(f).toString('base64') + '">';
await p.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat(' + cols + ',' + w + 'px)">' + files.map(img).join('') + '</body>');
await p.screenshot({ path: out });
await b.close();
