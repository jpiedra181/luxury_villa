// Renders every frame of a proposal page to JPEGs (checking the mock-ups).
// Usage: node scripts/proposal-shots.mjs [page=../docs/propuesta-grafica/index.html] [out=../blender/previews/h2] [selector='figure .f, .phones']
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
const [src = '../docs/propuesta-grafica/index.html', out = '../blender/previews/h2', sel = 'figure .f, .phones'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
p.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text()));
p.on('pageerror', (e) => console.log('ERR', String(e)));
await p.goto(pathToFileURL(src).href);
await p.waitForTimeout(1500);
const figs = await p.$$(sel);
let i = 0;
for (const f of figs) {
  await f.screenshot({ path: `${out}/pp_${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 84 });
  i++;
}
console.log(i, 'frames');
await b.close();
