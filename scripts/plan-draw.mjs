// Living plan, step 2: the drawing. The ground floor cut at 1.3 m, straight from the scene's triangles (plan-geo.mjs): walls as
// filled sections, glazing as lines, the timber fins, furniture and planting as outlines seen from above, the pool, the floor above
// as a dashed outline. Output: plan.json (layers in metres, north = -z up) + a preview.
// Usage: node scripts/plan-draw.mjs [dir=../blender/exports/plan] [preview.png]
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { loadGeo, slice, grid, fillSections, footprint, trace, pathOf } from './plan-lib.mjs';

const [dir = '../blender/exports/plan', preview = '../blender/previews/h4/plan_draw.png'] = process.argv.slice(2);
export const VIEW = { x0: -20.5, z0: -20, x1: 19.5, z1: 13.5 };
const CUT = 1.3, CUT_UP = 4.6, FLOOR = 0.2;
const geo = loadGeo(dir);
const of = (re, where = /./) => geo.meshes.filter((m) => re.test(m.mat) && where.test(`${m.path}${m.name}`));
const G = grid(VIEW.x0, VIEW.z0, VIEW.x1, VIEW.z1, 0.025);

const sections = (meshes, y) => { const s = []; for (const m of meshes) slice(m.tri, y, s); return s; };
const solid = (meshes, y, tol = 0.5, min = 4) => trace(fillSections(sections(meshes, y), G), G, tol, min);
const lines = (meshes, y) => {
  // glazing is a sheet with two faces a few cm apart: keep one line per pane (merge segments that lie on each other)
  const s = sections(meshes, y), out = [];
  for (let i = 0; i < s.length; i += 4) { const l = Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]); if (l > 0.05) out.push([s[i], s[i + 1], s[i + 2], s[i + 3]].map((v) => +v.toFixed(3))); }
  return out;
};

const walls = solid(of(/^(Plaster|Painted drywall|Raw concrete)$/), CUT);
const fins = solid(of(/^Constructive wood$/, /Exterior_walls|door0/), CUT, 0.4, 2);
const frames = solid(of(/^Dark metal$/, /^Scene\/(?!interior)/), CUT, 0.4, 2);
const glass = lines(of(/^Glass$/), CUT);


// seen from above, under the cut: furniture (indoors and out), planting, rugs
const top = (meshes, y0, y1, tol = 0.7, min = 30) => { const m = new Uint8Array(G.w * G.h); for (const x of meshes) footprint(x.tri, G, y0, y1, m); return trace(m, G, tol, min); };
const SOFT = /fabric|leather|Rug|Material\.014|Old plaster|Dirt|cover/i;
const furnitureMeshes = geo.meshes.filter((m) => (/interior\//.test(m.path) || /Outdoor_chair|Clay_plate|Circle080|sunbed|chair/i.test(m.name)) && !/Glass|glass|Plaster|drywall|floor|Light$|Rug|canvas|Art|Tv|Paper|Book|Bottle|cap/i.test(m.mat));
const furniture = top(furnitureMeshes, FLOOR + 0.12, CUT);
const rugs = top(of(/^Rug$/), 0, 1);
const stairs = lines(of(/^(Wood floor|Marble floor|Constructive wood|Dark metal|Modern White wood)$/, /Stairs/), 1.0);
const water = top(of(/^(Pool water|water-surface)$/), -3, 1, 0.5, 400);
const paving = top(of(/^(Terrace tiles|Pool tiles)$/), -0.3, 0.6, 0.6, 200);
// what hangs over the cut: the floor above and the roofs, as the dashed outline of an architect's plan (it explains the shadows)
const above = top(geo.meshes.filter((m) => !/leaves|Bark|cypress|^$/.test(m.mat) && !/landscape/.test(m.path)), CUT_UP - 1.2, 12, 1.6, 6000);
const trunks = solid(of(/Bark/), CUT, 0.6, 20);
const canopy = top(of(/leaves|cypress/), 2, 30, 3, 4000);

const stops = geo.stops.filter((s) => s.s >= 0).map((s) => ({ s: s.s, x: +s.pos[0].toFixed(2), z: +s.pos[2].toFixed(2), y: +s.pos[1].toFixed(2), dx: +s.target[0].toFixed(3), dz: +s.target[2].toFixed(3) }));
const plan = { view: VIEW, cut: CUT, layers: { paving, water, canopy, trunks, rugs, furniture, stairs, glass, frames, fins, walls, above }, stops };
writeFileSync(`${dir}/plan.json`, JSON.stringify(plan));
const count = (l) => (Array.isArray(l[0]) && l[0].length === 4 && typeof l[0][0] === 'number' && l.length && l[0].length === 4 ? `${l.length} lines` : `${l.length} rings, ${l.reduce((a, r) => a + r.length / 2, 0)} pts`);
for (const [k, v] of Object.entries(plan.layers)) console.log(k.padEnd(10), v.length ? count(v) : 'empty');

// ---------- preview (the look is decided in the page; this is only to check the drawing)
const K = 36, W = (VIEW.x1 - VIEW.x0) * K, H = (VIEW.z1 - VIEW.z0) * K;
const seg = (l) => l.map((s) => `M${s[0]} ${s[1]}L${s[2]} ${s[3]}`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${VIEW.x0} ${VIEW.z0} ${VIEW.x1 - VIEW.x0} ${VIEW.z1 - VIEW.z0}">
<rect x="${VIEW.x0}" y="${VIEW.z0}" width="100%" height="100%" fill="#1b1a18"/>
<g fill="none" stroke="#f7f4ee" stroke-linejoin="round">
<path d="${pathOf(paving)}" stroke-width="0.02" opacity="0.28"/>
<path d="${pathOf(water)}" stroke-width="0.04" opacity="0.8" fill="#7fb7c933"/>
<path d="${pathOf(canopy)}" stroke-width="0.03" opacity="0.3" stroke-dasharray="0.12 0.18"/>
<path d="${pathOf(trunks)}" stroke-width="0.03" opacity="0.5"/>
<path d="${pathOf(rugs)}" stroke-width="0.02" opacity="0.4"/>
<path d="${pathOf(furniture)}" stroke-width="0.025" opacity="0.55"/>
<path d="${seg(stairs)}" stroke-width="0.02" opacity="0.5"/>
<path d="${seg(glass)}" stroke-width="0.05" stroke="#e8a04a"/>
<path d="${pathOf(frames)}" fill="#f7f4ee" stroke="none" opacity="0.8"/>
<path d="${pathOf(fins)}" fill="#f7f4ee" stroke="none" fill-rule="evenodd"/>
<path d="${pathOf(walls)}" fill="#f7f4ee" stroke="none" fill-rule="evenodd"/>
<path d="${pathOf(above)}" stroke-width="0.04" opacity="0.6" stroke-dasharray="0.3 0.2"/>
</g>
${stops.map((s) => `<circle cx="${s.x}" cy="${s.z}" r="0.25" fill="#e8a04a"/><path d="M${s.x} ${s.z}l${s.dx * 1.5} ${s.dz * 1.5}" stroke="#e8a04a" stroke-width="0.06"/><text x="${s.x + 0.4}" y="${s.z}" fill="#e8a04a" font-size="0.7">${s.s}</text>`).join('')}
</svg>`;
writeFileSync(`${dir}/plan_preview.svg`, svg);
await sharp(Buffer.from(svg)).png().toFile(preview);
console.log('preview', preview, `${(JSON.stringify(plan).length / 1024).toFixed(0)} KB json`);
