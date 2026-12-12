// Living plan: packs the drawing (plan-draw.mjs), the sun (plan-sun.mjs) and the route (plan-route.mjs) for the proposal page
// docs/propuesta-planta/index.html: plan.js (window.PLAN) and the sun frames as white-with-alpha PNGs.
// Usage: node scripts/plan-proposal.mjs [dir=../blender/exports/plan] [out=../docs/propuesta-planta]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { pathOf } from './plan-lib.mjs';

const [dir = '../blender/exports/plan', out = '../docs/propuesta-planta'] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(`${dir}/plan.json`, 'utf8')), sun = JSON.parse(readFileSync(`${dir}/sun.json`, 'utf8')), route = JSON.parse(readFileSync(`${dir}/route.json`, 'utf8'));
const L = plan.layers, V = plan.view;
const seg = (l) => l.map((s) => `M${s[0].toFixed(2)} ${s[1].toFixed(2)}L${s[2].toFixed(2)} ${s[3].toFixed(2)}`).join('');
const NAMES = { arrival: ['Fachada', '07:12'], living: ['Salón', '08:00'], kitchen: ['Cocina', '10:30'], pool: ['Piscina', '13:00'], terrace: ['Terraza', '17:45'], golden: ['Atardecer', '19:20'], bedroom: ['Dormitorio', '22:30'], dining: ['Comedor', ''], lounge: ['Estar', ''] };
const rooms = Object.entries(sun.rooms).map(([id, r]) => ({ id, name: NAMES[id][0], time: NAMES[id][1], stop: r.stop, kind: r.kind, poly: r.poly, area: r.area, minutes: r.minutes, spans: r.spans, frac: r.frac }));
const data = {
  view: { x0: V.x0, z0: V.z0, w: V.x1 - V.x0, h: V.z1 - V.z0 },
  layers: {
    paving: pathOf(L.paving), water: pathOf(L.water), trunks: pathOf(L.trunks), rugs: pathOf(L.rugs), furn: pathOf(L.furniture), glass: seg(L.glass),
    frames: pathOf(L.frames), fins: pathOf(L.fins), walls: pathOf(L.walls), above: pathOf(L.above),
  },
  rooms, times: sun.times, sun: sun.sun,
  // the walk through the plot only (the hero's flight and the night's aerial view leave the sheet)
  route: route.map(([s, x, y, z, dx, dz]) => [s, x, z, +y.toFixed(1), dx, dz]),
  stops: plan.stops,
};
mkdirSync(`${out}/img/sun`, { recursive: true });
writeFileSync(`${out}/plan.js`, `window.PLAN = ${JSON.stringify(data)};\n`);
let bytes = 0;
for (const t of sun.times) {
  const src = `${dir}/sun/${String(t).padStart(4, '0')}.png`;
  const a = await sharp(src).resize(800).blur(0.6).raw().toBuffer({ resolveWithObject: true });
  const la = Buffer.alloc(a.info.width * a.info.height * 2);
  for (let i = 0; i < a.info.width * a.info.height; i++) { la[i * 2] = 255; la[i * 2 + 1] = a.data[i * a.info.channels]; }
  const f = `${out}/img/sun/${t}.png`;
  const info = await sharp(la, { raw: { width: a.info.width, height: a.info.height, channels: 2 } }).png({ compressionLevel: 9, palette: false }).toFile(f);
  bytes += info.size;
}
// how heavy would the real thing be? every frame at the size the open plan needs, one sheet
const cols = 10, fw = 400, fh = Math.round((fw * sun.size[1]) / sun.size[0]);
const sheet = sharp({ create: { width: cols * fw, height: Math.ceil(sun.times.length / cols) * fh, channels: 3, background: '#000' } })
  .composite(await Promise.all(sun.times.map(async (t, i) => ({ input: await sharp(`${dir}/sun/${String(t).padStart(4, '0')}.png`).resize(fw, fh).toBuffer(), left: (i % cols) * fw, top: Math.floor(i / cols) * fh })))).greyscale();
const avif = await sheet.clone().avif({ quality: 50 }).toBuffer(), webp = await sheet.clone().webp({ quality: 60 }).toBuffer();
console.log(`plan.js ${(JSON.stringify(data).length / 1024).toFixed(0)} KB · ${sun.times.length} frames ${(bytes / 1024).toFixed(0)} KB (800 px PNG) · one sheet of ${fw}×${fh}: AVIF ${(avif.length / 1024).toFixed(0)} KB, WebP ${(webp.length / 1024).toFixed(0)} KB`);
