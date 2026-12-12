// Film times of the stops (seconds), the gaps between them and the page progress of each: for timing what happens on the way in.
// Usage: node scripts/film.mjs   env: PORT=5180 (dev server: it imports the source modules)
import { chromium } from 'playwright-core';
const { PORT = '5180' } = process.env;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const p = await b.newPage();
await p.goto(`http://localhost:${PORT}/?static`);
const r = await p.evaluate(async () => {
  const path = await import('/src/camera/path.ts'), tour = await import('/src/tour.ts'), c = await import('/src/content/en.ts');
  const st = [...path.film.stops];
  return { length: path.film.length ?? path.LENGTH, stops: st.map((t, i) => ({ id: i ? c.default?.stops?.[i - 1]?.id ?? c.en?.stops?.[i - 1]?.id ?? i : 'hero', tau: +t.toFixed(2), gap: i ? +(t - st[i - 1]).toFixed(2) : 0, p: i ? +tour.stopP(i - 1).toFixed(4) : 0 })) };
});
console.log('length', r.length); for (const s of r.stops) console.log(String(s.id).padEnd(9), 'tau', String(s.tau).padStart(7), 'gap', String(s.gap).padStart(6), 'p', s.p);
await b.close();
