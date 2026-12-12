// Gzips the models and volumes next to themselves (public/**/*.glb|bin → *.z) when the source is newer. Runs before dev and build.
import { gzipSync } from 'node:zlib';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

for (const dir of ['public/models', 'public/textures']) {
  for (const f of readdirSync(dir)) {
    if (!/\.(glb|bin)$/.test(f)) continue;
    const p = `${dir}/${f}`, z = p + '.z';
    if (existsSync(z) && statSync(z).mtimeMs > statSync(p).mtimeMs) continue;
    const raw = readFileSync(p), out = gzipSync(raw, { level: 9 });
    writeFileSync(z, out);
    console.log(p, (raw.length / 1e6).toFixed(2), '→', (out.length / 1e6).toFixed(2), 'MB');
  }
}
