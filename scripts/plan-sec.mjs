// Debug: the section of every material at a height, coloured by material (which meshes are walls, glazing, fins?).
// Usage: node scripts/plan-sec.mjs <height m> <out.png>
import { loadGeo, slice } from './plan-lib.mjs';
import sharp from 'sharp';
const g = loadGeo();
const [y, out] = [+process.argv[2], process.argv[3]];
const X0=-20,Z0=-20,W=46,H=44,K=32;
const hue = {}; let hi=0;
let svg='';
const skip=/leaves|Bark|Grass blades|cypress|shadow words|^$/;
const counts={};
for (const m of g.meshes) { if (skip.test(m.mat)||m.mat==='') continue; const s = slice(m.tri, y); if(!s.length) continue; counts[m.mat]=(counts[m.mat]||0)+s.length/4;
  const c = hue[m.mat] ??= `hsl(${(hi++*47)%360} 80% ${/Glass|glass/.test(m.mat)?70:45}%)`;
  let d=''; for(let i=0;i<s.length;i+=4) d+=`M${((s[i]-X0)*K).toFixed(1)} ${((s[i+1]-Z0)*K).toFixed(1)}L${((s[i+2]-X0)*K).toFixed(1)} ${((s[i+3]-Z0)*K).toFixed(1)}`;
  svg+=`<path d="${d}" stroke="${c}" fill="none" stroke-width="1"/>`; }
let leg=''; Object.keys(hue).forEach((k,i)=>{leg+=`<text x="6" y="${14+i*13}" fill="${hue[k]}" font-size="12" font-family="sans-serif">${k} ${counts[k]}</text>`});
let gr=''; for(let x=X0;x<=X0+W;x+=5) gr+=`<line x1="${(x-X0)*K}" x2="${(x-X0)*K}" y1="0" y2="${H*K}" stroke="#333"/><text x="${(x-X0)*K+2}" y="${H*K-4}" fill="#888" font-size="12">${x}</text>`;
for(let z=Z0;z<=Z0+H;z+=5) gr+=`<line y1="${(z-Z0)*K}" y2="${(z-Z0)*K}" x1="0" x2="${W*K}" stroke="#333"/><text x="${W*K-24}" y="${(z-Z0)*K-2}" fill="#888" font-size="12">${z}</text>`;
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W*K}" height="${H*K}"><rect width="100%" height="100%" fill="#111"/>${gr}${svg}${leg}</svg>`)).png().toFile(out);
console.log(out);
