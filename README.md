# Villa Meridiana web
`npm run dev` / `npm run build` / `npm run preview`. Debug: `?debug`, `?at=0.5`.
`src/core` renderer, post, assets · `src/scene` villa · `src/camera` rail · `src/scroll` Lenis+ScrollTrigger.
`src/content` copy (en, es — es.ts holds text only, structure from en.ts) and camera keyframes · one HTML per language (`index.html`, `es/index.html`: keep them in sync) · `src/ui` loader, nav, cards, hotspots · `src/styles` tokens + main.
`public/models/exterior.glb`, `public/hdri/sky.hdr` optional; placeholder scene is used if missing.
Screenshot + perf (dev server running): `node scripts/shot.mjs ../blender/previews/x.png 0,0.4` (system Chrome, real GPU).
Chunks: `main.ts` (entry: loader, copy, static fallback) → lazy `app.ts` (tour) + `three` / `vendor` chunks, modulepreloaded from the HTML (vite.config.ts).
Static version (no WebGL 2 / failed boot): `ui/fallback.ts` + stills in `public/stills/` (regenerate: `CLEAN=1 WAIT=9000 node scripts/shot.mjs public/stills/s.jpg "0;0.1667;0.3333;0.5;0.6667;0.8333;1"`, then rename to hero/arrival/…/night.jpg). Test: `?nogl`.
Load timeline of a production build at 20 Mbps: `npx vite preview --port 4180` + `node scripts/load.mjs 4180 20 3`.
Making-of (`/making-of/`, `/es/como-esta-hecho/`): plain pages written at build time, no script. Copy in `src/content/making.en.ts` / `making.es.ts`, template `src/making/page.ts`, styles `src/styles/making.css`, pictures and film in `public/making/` (regenerate: `python tools/making_assets.py`).
Launch: `SITE=https://… npm run build` (absolute canonical / og, sitemap, robots, 404.html) · audit `node scripts/launch.mjs` · weight and load times `node scripts/weight.mjs` · every text side by side `node scripts/copy-deck.mjs`. See `docs/lanzamiento/PUBLICAR.md`.
More debug: `?norefr` (water refraction off), `window.__r` (renderer, with `?debug`).
