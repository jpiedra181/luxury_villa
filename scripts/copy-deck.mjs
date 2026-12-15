// Every text of the site, English and Spanish side by side, in one page to read and mark up (validating the copy without opening the code).
// Usage: node scripts/copy-deck.mjs [out=../docs/textos/index.html]
// Reads src/content/en.ts, es.ts and making.en.ts / making.es.ts (Node's own type stripping). The figures of the stops are measured (blender/scripts/measure_facts.py).
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = process.argv[2] ?? '../docs/textos/index.html';
const dir = mkdtempSync(join(tmpdir(), 'copy-'));
// Node strips the types itself (the content files only have erasable ones); the import between them needs its extension
for (const f of ['en', 'es', 'making.en', 'making.es']) writeFileSync(join(dir, `${f}.ts`), readFileSync(`src/content/${f}.ts`, 'utf8').replace(/from '\.\/(en|making\.en)'/g, "from './$1.ts'"));
const { en } = await import(pathToFileURL(join(dir, 'en.ts')).href);
const { es } = await import(pathToFileURL(join(dir, 'es.ts')).href);
const { makingEn } = await import(pathToFileURL(join(dir, 'making.en.ts')).href);
const { makingEs } = await import(pathToFileURL(join(dir, 'making.es.ts')).href);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rows = [];
const walk = (a, b, path) => {
  if (a && typeof a === 'object') { for (const k of Object.keys(a)) walk(a[k], b?.[k], path.concat(Array.isArray(a) ? (a[k]?.id ?? a[k]?.label ?? k) : k)); return; }
  if (typeof a !== 'string' && typeof a !== 'number') return;
  rows.push([path, a, b]);
};
walk(en, es, []);
// the making-of page (content/making.*.ts): its chapters go by their hour
const named = (m) => ({ ...m, chapters: Object.fromEntries(m.chapters.map((c) => [c.hour, { label: c.label, blocks: c.blocks }])) });
walk({ making: named(makingEn) }, { making: named(makingEs) }, []);
const GROUP = { title: 'Página', description: 'Página', brand: 'Página', hero: 'Portada', stops: 'Paradas', finale: 'Cierre', enquiry: 'Reserva', demo: 'Aviso tras la reserva', colophon: 'Colofón', author: 'Autor', sig: 'Firma',
  ui: 'Interfaz', dial: 'Reloj de sol', plan: 'Planta viva', finishes: 'Materiales por hora', keep: 'Foto', phone: 'Sol en el móvil', secret: 'El minuto del muro', lost: 'Página no encontrada (404)', making: 'Cómo está hecho (making-of)' };
const ORDER = ['Página', 'Portada', 'Paradas', 'Cierre', 'Reserva', 'Aviso tras la reserva', 'Colofón', 'Reloj de sol', 'Planta viva', 'Materiales por hora', 'Foto', 'Sol en el móvil', 'El minuto del muro', 'Interfaz', 'Autor', 'Página no encontrada (404)', 'Cómo está hecho (making-of)'];
const by = new Map();
for (const r of rows) { const g = GROUP[r[0][0]] ?? r[0][0]; if (!by.has(g)) by.set(g, []); by.get(g).push(r); }
const SKIP = /^(id|time|url|site|src|poster|path|hour)$/;
let html = '';
for (const g of ORDER) {
  const list = (by.get(g) ?? []).filter((r) => !SKIP.test(String(r[0][r[0].length - 1])));
  if (!list.length) continue;
  html += `<h2>${g}</h2><table><tr><th>Dónde</th><th>English</th><th>Español</th></tr>`;
  let last = '';
  for (const [path, a, b] of list) {
    const where = path.slice(1).join(' · ');
    const head = g === 'Paradas' ? String(path[1]) : '';
    if (head && head !== last) { html += `<tr class="sep"><td colspan="3">${esc(head)}</td></tr>`; last = head; }
    const same = String(a) === String(b);
    html += `<tr${same ? ' class="same"' : ''}><td class="k">${esc(g === 'Paradas' ? path.slice(2).join(' · ') : where)}</td><td>${esc(a)}</td><td>${b === undefined ? '<em>falta</em>' : esc(b)}</td></tr>`;
  }
  html += '</table>';
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Meridiana · textos EN / ES</title><style>
body { margin: 0; background: #f6f3ec; color: #1b1a18; font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 1280px; margin: 0 auto; padding: 32px 24px 80px; }
h1 { font: 300 2.2rem/1.1 Georgia, serif; margin: 0 0 0.3em; } h2 { font: 400 1.3rem Georgia, serif; margin: 2.4rem 0 0.6rem; }
p { max-width: 80ch; color: #4a463f; }
table { border-collapse: collapse; width: 100%; table-layout: fixed; } th, td { text-align: left; vertical-align: top; padding: 7px 14px 7px 0; border-top: 1px solid #1b1a1822; }
th { font: 600 0.72rem ui-monospace, monospace; letter-spacing: 0.06em; text-transform: uppercase; color: #94560f; } th:first-child, td.k { width: 17%; }
td.k { font: 0.78rem ui-monospace, monospace; color: #6d655a; word-break: break-word; }
tr.sep td { font: 600 0.8rem ui-monospace, monospace; letter-spacing: 0.06em; text-transform: uppercase; color: #94560f; padding-top: 1.2rem; border-top: 2px solid #1b1a1855; }
tr.same td { color: #8a8378; }
</style></head><body><main>
<h1>Todos los textos de la web</h1>
<p>Generado de <code>web/src/content/en.ts</code>, <code>es.ts</code> y <code>making.en.ts</code> / <code>making.es.ts</code> con <code>node scripts/copy-deck.mjs</code> (${rows.length} textos). Las cifras de las paradas están medidas en el modelo; solo el nombre y el precio son inventados. En gris, lo que es igual en los dos idiomas. Para cambiar algo: dime la fila y el texto nuevo.</p>
${html}</main></body></html>`);
console.log(out, rows.length, 'texts');
