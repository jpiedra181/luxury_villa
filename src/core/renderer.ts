import { isMinimal, isWeakDevice } from './device';
import { stageContext } from './webgl';
import { onView, view } from './viewport';
import { ShaderChunk, WebGLRenderer, AgXToneMapping, PCFShadowMap, SRGBColorSpace, type Scene, type PerspectiveCamera } from 'three';

export type FrameFn = (dt: number, time: number) => void;

export interface Renderer {
  gl: WebGLRenderer;
  scale: number;
  /** whole last frame: mirror + shadow map + scene + post */
  stats: { calls: number; tris: number };
  onFrame(fn: FrameFn): void;
  /** Replace default render call (e.g. with the post composer). */
  setRenderFn(fn: (dt: number) => void): void;
  onResize(fn: (w: number, h: number) => void): void;
  /** called when frames stay slow and fewer pixels are not the answer (a cut did not make them faster, there is nothing left to cut, or
   *  they are under ~24 fps and there is no time to find out), and again each time they still are after that */
  onStruggle(fn: () => void): void;
  /** called after a long calm spell at full resolution: give back one thing taken by the above (true = something was given back) */
  onRecover(fn: () => boolean): void;
  /** false = nothing is moving: phones then draw every other frame (heat, battery) */
  busy: boolean;
  /** false = keep the resolution as it is (the opening) */
  adaptive: boolean;
  start(): void;
  stop(): void;
}

// The sun mirrored in a polished metal / panel is thousands of times the scene: one sliver of it bloomed into a white-out of
// half the frame. Capped (before any material compiles): still the brightest thing on screen.
ShaderChunk.lights_fragment_end += `
	reflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 5.0 ) );
`;

// The haze takes the colour of the sun when you look towards it (lit materials: the sun is their directional light 0).
ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', `
	vec3 fogLit = fogColor;
	#if defined( STANDARD ) && NUM_DIR_LIGHTS > 0
	{
		float fogS = max( 0.0, - dot( normalize( vViewPosition ), directionalLights[ 0 ].direction ) );
		fogLit += directionalLights[ 0 ].color * ( 0.045 * pow( fogS, 5.0 ) + 0.10 * pow( fogS, 40.0 ) );
	}
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogLit, fogFactor );
`);

export function createRenderer(canvas: HTMLCanvasElement, scene: Scene, camera: PerspectiveCamera): Renderer {
  const weak = isWeakDevice();
  const minimal = isMinimal();
  const gl = new WebGLRenderer({ canvas, context: stageContext() ?? undefined, antialias: weak, powerPreference: 'high-performance', alpha: false });
  // production: no shader log (a third-party pass leaves an HLSL warning in every first visitor's console on Windows, and the check
  // makes the driver answer in the frame a program is first used). `?debug` keeps it.
  gl.debug.checkShaderErrors = new URLSearchParams(location.search).has('debug');
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = AgXToneMapping;
  gl.toneMappingExposure = 1;
  // sun shadow map: rendered on demand (villa.ts: only when the sun moved or a caster changed)
  gl.shadowMap.enabled = !new URLSearchParams(location.search).has('noshadow'); // debug: ?noshadow
  gl.shadowMap.type = PCFShadowMap;

  // pixel budget instead of the display's ratio: 8.3 Mpx of a 4K screen leave no headroom (and every hitch then shows), while
  // ~4 Mpx with temporal antialiasing look the same
  const BUDGET = minimal ? 0.5e6 : weak ? 0.7e6 : 4.2e6;
  const FLOOR = weak ? 0.6 : 0.55;
  const maxDpr = (): number => Math.min(devicePixelRatio || 1, 2, Math.sqrt(BUDGET / (view.w * view.h)));
  const frames: FrameFn[] = [];
  const resizers: Array<(w: number, h: number) => void> = [];
  gl.info.autoReset = false;
  let renderFn: (dt: number) => void = () => gl.render(scene, camera);
  let scale = weak ? 0.85 : 1; // phones start modest and earn the rest
  let acc = 0;
  let n = 0;
  let winAt = 0;
  let calm = 0;
  /** calm windows needed before trying a higher resolution; doubles each time a raise turns out too expensive */
  let patience = weak ? 4 : 2;
  let raisedFrom = 0;
  let sinceRaise = 0;
  /** slow windows with no resolution left to try (dire ones count as well) */
  let stuck = 0;
  /** calm windows in a row at full resolution, and how many it takes to give something back (doubles when that brought the slowness again) */
  let fine = 0, restoreAfter = 20, sinceRestore = 99;
  let struggle: () => void = () => {};
  let recover: () => boolean = () => false;
  const shed = (): void => {
    stuck = 0;
    if (sinceRestore <= 5) restoreAfter = Math.min(320, restoreAfter * 2);
    struggle();
  };

  const apply = () => {
    gl.setPixelRatio(maxDpr() * scale);
    gl.setSize(view.w, view.h, false);
    camera.aspect = view.w / view.h;
    camera.updateProjectionMatrix();
    resizers.forEach((f) => f(view.w, view.h));
  };

  // Frame pacing (phones). One that cannot hold 60 fps drew 40–60 with random gaps, felt as stutter: it is put on a steady 30 instead
  // (every other vsync) and tries 60 again later.
  // `low`: a steady 30 from the start, never 60 (it cannot hold it, and trying is what shows as stutter)
  let interval = minimal ? 33.3 : 0; // ms between drawn frames (0 = every vsync)
  let pacedAt = 0;
  // Resolution follows the frame time. A raise that brings slow frames back within 3 windows is undone and the next try waits longer; a cut
  // that did not make frames faster (the CPU is the limit, not the pixels) is undone too, and cuts stop for a while.
  let cutFrom = 0, cutAvg = 0, sinceCut = 0, noCutUntil = 0;
  const adapt = (dtMs: number, now: number) => {
    acc += dtMs;
    // window = 60 frames or 1 s, whichever comes first (60 frames of 500 ms stalls would take 30 s to react).
    // By the clock: the frame times come capped at 100 ms, and ten stalls of 400 ms used to make a 4 s window
    if (!winAt) winAt = now;
    if (++n < 60 && now - winAt < 1000) return;
    winAt = now;
    const avg = acc / n;
    acc = 0;
    n = 0;
    sinceRaise++;
    sinceCut++;
    sinceRestore++;
    const target = interval || 16.7;
    if (weak) {
      if (!interval && avg > 19.5 && now - pacedAt > 3000) { interval = 33.3; pacedAt = now; return; }
      if (!minimal && interval && avg < 34.5 && now - pacedAt > 12000 && scale >= 1) { interval = 0; pacedAt = now; return; }
    }
    let next = scale;
    const slow = avg > target * 1.2;
    if (!slow) stuck = 0;
    if (!(avg < target * 1.08 && scale >= 1)) fine = 0;
    if (cutFrom && sinceCut === 2) {
      // it did not help: the pixels are not what is slow, something else has to go
      if (avg > cutAvg * 0.9) { next = cutFrom; noCutUntil = now + 20000; shed(); }
      cutFrom = 0;
    } else if (slow) {
      if (raisedFrom && sinceRaise <= 3) {
        next = raisedFrom;
        patience = Math.min(32, patience * 2);
      } else if (now > noCutUntil && scale > FLOOR) { cutFrom = scale; cutAvg = avg; sinceCut = 0; next = Math.max(FLOOR, scale - 0.15); }
      else if (!cutFrom) stuck++; // (a cut still being judged is not counted)
      if (avg > target * 2.5) stuck++; // under ~24 fps: fewer pixels and fewer extras at once
      if (stuck >= 2) shed();
      raisedFrom = 0;
      calm = 0;
    } else if (avg < target * 1.08 && scale < 1 && ++calm >= patience) {
      raisedFrom = scale;
      sinceRaise = 0;
      calm = 0;
      next = Math.min(1, scale + 0.15);
    } else if (avg < target * 1.08 && scale >= 1 && ++fine >= restoreAfter) {
      fine = 0;
      if (recover()) sinceRestore = 0;
    }
    if (next !== scale) {
      scale = next;
      api.scale = scale;
      apply();
    }
  };

  let drawn = performance.now();
  const loop = (now: number) => {
    if (document.hidden) return;
    // a frame of a 30 fps rhythm is skipped until its time (a little early is fine: vsync decides)
    if (interval && now - drawn < interval - 4) return;
    if (weak && !api.busy && now - drawn < 33.3 - 4) return; // nothing moves: 30 fps (heat, battery)
    const dtMs = now - drawn;
    drawn = now;
    if (api.adaptive) adapt(Math.min(dtMs, 100), now);
    const dt = Math.min(dtMs, 100) / 1000;
    gl.info.reset(); // autoReset off: one frame = mirror + shadow map + scene + post
    frames.forEach((f) => f(dt, now / 1000));
    renderFn(dt);
    api.stats.calls = gl.info.render.calls;
    api.stats.tris = gl.info.render.triangles;
  };

  onView(apply);

  const api: Renderer = {
    gl,
    scale,
    stats: { calls: 0, tris: 0 },
    onFrame: (fn) => void frames.push(fn),
    setRenderFn: (fn) => void (renderFn = fn),
    onResize: (fn) => {
      resizers.push(fn);
      fn(view.w, view.h);
    },
    onStruggle: (fn) => void (struggle = fn),
    onRecover: (fn) => void (recover = fn),
    busy: true,
    adaptive: false,
    start: () => { drawn = performance.now(); gl.setAnimationLoop(loop); },
    stop: () => gl.setAnimationLoop(null),
  };
  apply();
  return api;
}

