import { Fog, HalfFloatType, MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderTarget } from 'three';
import { gsap } from 'gsap';
import { createRenderer, type Renderer } from './core/renderer';
import { createPost, type Post } from './core/post';
import { isWeakDevice } from './core/device';
import { onView, view } from './core/viewport';
import { createAssets } from './core/assets';
import { createVilla, type Villa } from './scene/villa';
import { createSky } from './scene/sky';
import { insideFactor } from './scene/inside';
import { CameraRail } from './camera/rail';
import { INTRO, activeStop, cardStop, stopP, tauAt, tauOf, travel } from './tour';
import { film } from './camera/path';
import { nearDoor } from './scene/doors';
import { hhmm, lightAt, minutesAt, minutesOfLight } from './time';
import { createScroll, type ScrollApi } from './scroll/scroll';
import type { Loader } from './ui/loader';
import { VEILED, createCards } from './ui/cards';
import { createHeader } from './ui/header';
import { createSundial, type Sundial } from './ui/sundial';
import { createRooms } from './ui/rooms';
import { createPlan, type Plan } from './ui/plan';
import { bindKeys } from './ui/keys';
import { takeResume } from './ui/lang';
import { develop, loadLateTextures, texturesOf } from './core/lateTextures';
import { MODELS, pictures } from './core/net';
import { createFinishes, FAMILIES, type Family } from './scene/finishes';
import { createFinishUi, type FinishUi } from './ui/finishes';
import { createSound } from './ui/sound';
import { createKeep } from './ui/keep';
import { createPhone } from './ui/phone';
import { SECRET_MINUTE } from './scene/shadowWords';
import { content } from './content';
import { initPointer } from './ui/pointer';
import { initDebug, debugOverrides } from './debug';

/**
 * The 3D tour (lazy chunk: three.js, postprocessing, GSAP, Lenis). main.ts shows the loader first, then imports this.
 * `stop()` tears down what a failed boot left running, so main.ts can fall back to the static version.
 */
let renderer: Renderer | undefined;
/** Indoor exposure, day / night. */
const EXP_IN_DAY = 2.7; // × the outdoor exposure of the hour
const EXP_IN_NIGHT = 2.5;
const BLOOM_IN = { intensity: 0.25, threshold: 2.5 };
const LOOK_IN = { power: 1.5, sat: 1.2 };
/** by day AgX alone is flat: a mild contrast / saturation push (0 at night outdoors, where it was graded without) */
const LOOK_DAY = { power: 1.2, sat: 1.16 };
let scroll: ScrollApi | undefined;

export function stop(): void {
  renderer?.stop();
  scroll?.destroy();
}

export async function start(loader: Loader): Promise<void> {
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, view.w / view.h, 0.1, 500);
  // the interface first: its first paint is the dearest one of the page, and the sun has hardly moved yet
  let villa!: Villa;
  let post!: Post;
  let minute = 0;
  let lastP = 0;
  let cards: ReturnType<typeof createCards> | undefined;
  let dial: Sundial | undefined;
  let rooms: ReturnType<typeof createRooms> | undefined;
  let plan: Plan | undefined;
  let finUi: FinishUi | undefined;
  const sc = (scroll = createScroll());
  createHeader(sc);
  const sound = createSound(document.querySelector('.top__end') as HTMLElement);
  sc.lock(true); // no scrolling under the loader: the reveal always lands on the hero
  // the last lamp goes out when the light is asked for, and comes back with the visitor
  const lamp = { k: 1 };
  cards = createCards(sc, (on) => { gsap.to(lamp, { k: on ? 1 : 0, duration: on ? 1.6 : 2.4, ease: 'power2.inOut', onUpdate: () => villa.dim(lamp.k) }); }, (min) => dial?.hold(min));
  const keep = createKeep({
    frame: () => { post.render(0); return (renderer as Renderer).gl.domElement; },
    minute: () => minute,
    progress: () => sc.progress,
    place: () => (lastP < INTRO * 0.5 ? content.brand : content.stops[Math.min(content.stops.length - 1, Math.max(0, activeStop(lastP)))].name),
    lock: (on) => sc.lock(on),
    finish: () => finUi?.words() ?? null,
  });
  const onWall = (): boolean => activeStop(lastP) === 0 && camera.position.z > 9;
  dial = createSundial(sc, () => apply(lastP), () => keep.open(), () => (onWall() ? SECRET_MINUTE : null), () => plan?.toggle());
  rooms = createRooms(sc, (el, on) => plan?.sheet(el, on));
  // with the plan open, the copy and the marks of the stop step aside (a class on each: nothing here restyles the page)
  const stepAside = [...document.querySelectorAll<HTMLElement>('#cards, #overlay > .grid, #overlay > .mer, #veil, #threshold')];
  if (!new URLSearchParams(location.search).has('noplan')) plan = createPlan(sc, { away: (on) => { for (const e of stepAside) e.classList.toggle('is-away', on); }, minute: () => minute, closeSheet: () => rooms?.closeSheet() }); // ?noplan: measuring
  void createPhone(document.querySelector('.finale__intro') as HTMLElement, (m) => dial?.hold(m), (on) => sc.lock(on));
  const secret = document.createElement('p');
  secret.className = 'secret';
  secret.setAttribute('role', 'status');
  (document.getElementById('overlay') as HTMLElement).append(secret);
  let staring = 0;
  let found = false;
  const later = [...document.querySelectorAll<HTMLElement>('.top__end, .sig, .hero__go, .dial, .rooms')];
  for (const e of later) e.inert = true; // until the reveal
  bindKeys(sc);
  initPointer();
  performance.mark('ui');
  await Promise.race([new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0))), new Promise((res) => setTimeout(res, 60))]); // let it be painted
  renderer = createRenderer(document.getElementById('gl') as HTMLCanvasElement, scene, camera);
  const weak = isWeakDevice();
  const q = new URLSearchParams(location.search);
  const expQ = parseFloat(q.get('exp') ?? ''); // debug: ?exp= fixed tone-mapping exposure (disables the adaptation)
  const dbgExp = Number.isFinite(expQ) ? expQ : null;
  const lampsQ = parseFloat(q.get('lamps') ?? ''); // debug: ?lamps= fixed lamps gain
  const dbgLamps = Number.isFinite(lampsQ) ? lampsQ : null;

  if (q.has('timing')) Object.assign(window, { __r: renderer, __scene: scene }); // scripts/why.mjs
  const assets = createAssets(renderer.gl);
  const r = renderer;
  const sky = createSky(renderer.gl, weak);
  const coming = createVilla(scene, assets, sky); // parsing and decoding go on in the workers…
  post = await createPost(r, scene, camera);
  // Slow whatever the resolution: what costs most and shows least goes first. The sun's shadow map at half size (a full video card:
  // I5, scene/villa.ts), then the contact shadows, then the pool's mirror (the scene drawn twice whenever the water is in view).
  // The last two come back, one at a time, after a long calm spell (another program had the GPU for a while). `?timing` shows each step.
  let eased = 0;
  const ease = (): void => {
    if (weak) return; // `mid` / `low` have none of the three
    if (eased === 0 && !villa.lightenShadow()) eased = 1;
    if (eased > 2) return;
    performance.mark(['eased-shadow', 'eased-contact', 'eased-mirror'][eased]);
    if (eased === 1) post.lighten(); else if (eased === 2) villa.water?.lighten();
    eased++;
  };
  const giveBack = (): boolean => {
    if (eased < 2) return false;
    eased--;
    performance.mark(['', 'back-contact', 'back-mirror'][eased]);
    if (eased === 1) post.restore(); else villa.water?.restore();
    return true;
  };
  r.onStruggle(ease);
  r.onRecover(giveBack);
  if (q.has('debug')) Object.assign(window, { __ease: ease, __giveBack: giveBack }); // scripts: force the steps
  performance.mark('post');
  villa = await coming;
  villa.lampsOverride = dbgLamps;
  // materials by the hour: patched now, so that their shader is the one compiled behind the loader (scene/finishes.ts)
  const fin = createFinishes(villa.root);
  // `mid` / `low` open only once the whole visit is ready (below): the first picture is half of their wait
  const stage = (k: number): void => loader.set(weak ? k * 0.5 : k);
  stage(0.4);
  performance.mark('villa');

  const rail = new CameraRail(camera);
  const dbg = debugOverrides();
  rail.override = dbg.cam;

  let movedAt = 0;
  let inside = 0;
  // night outdoors: lamps/fixtures are the only highlights -> wider, stronger bloom. Night indoors: whole lamp-lit walls
  // sit above that threshold (a milky veil over the picture: -17 % contrast, A2) -> only the fixtures bloom, and AgX gets
  // the contrast / saturation of the Filmic High Contrast view the rooms were lit in (core/agxLook.ts)
  const grade = (): void => {
    const n = villa.lampsOn.value;
    const k = n * inside;
    post.bloom.intensity = MathUtils.lerp(MathUtils.lerp(0.35, 0.85, n), BLOOM_IN.intensity, k);
    post.bloom.luminanceMaterial.threshold = MathUtils.lerp(MathUtils.lerp(0.9, 0.75, n), BLOOM_IN.threshold, k);
    const d = 1 - n;
    post.vignette.darkness = MathUtils.lerp(0.22, 0.4, n) - 0.23 * k; // the rooms are the picture: no dark frame around them
    post.indoors(inside);
    post.tone.setLook(1, 1 + (LOOK_IN.power - 1) * k + (LOOK_DAY.power - 1) * d, 1 + (LOOK_IN.sat - 1) * k + (LOOK_DAY.sat - 1) * d);
  };
  // film time at which the camera goes through the front door (z 3.79), landscape and portrait: the hour crosses the screen there (ui/cards.ts)
  const doorTau = [false, true].map((portrait) => {
    const pos = new Vector3(), dir = new Vector3();
    for (let tau = film.stops[1]; tau < film.stops[2]; tau += 0.05) { film.at(tau, portrait, pos, dir); if (pos.z < 3.79) return tau; }
    return -1;
  });
  // every other stop opens with its hour too: just before its copy (and before the sheet, where a room has one), once the copy of the stop
  // before is gone. [from, to] in film time per stop; the first one comes out of the hero, which is a scene of its own
  const hourSpan = content.stops.map((st, i): [number, number] => {
    const to = film.stops[i + 1] - (VEILED.test(st.id) ? 2.8 : 1.7);
    return i < 2 ? [0, -1] : [Math.max(film.stops[i] + 2.2, to - 2.6), to];
  });
  const hourAt = (tau: number, td: number): [number, number] => {
    if (td > 0 && tau > td - 2 && tau < td + 0.6) return [1, (tau - td + 2) / 2.6]; // whole at the door, gone a step inside
    for (let i = 2; i < hourSpan.length; i++) { const [a, b] = hourSpan[i]; if (tau > a && tau < b) return [i, (tau - a) / (b - a)]; }
    return [-1, -1];
  };
  // between two stops, once the copy of the one behind is gone and until the hour of the one ahead comes across: the plan of the walk
  // (ui/plan.ts). From the front lawn on (the first leg is the maquette turning into the house); none where the walk is too short for it
  const planSpan = content.stops.map((_, i): [number, number] => [film.stops[i] + 2.5, i === 1 ? 0 : hourSpan[i][0] - 0.8]);
  const ramp = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
  const planAt = (tau: number, td: number): [number, number] => {
    for (let i = 1; i < planSpan.length; i++) {
      const a = planSpan[i][0], b = i === 1 ? td - 2.8 : planSpan[i][1];
      // named a moment before it shows: the plan gets ready with the copy still up, not on the frame it comes in. And gone, layer and all,
      // well before the hour: each frame of those figures filling the screen is a full one on a phone, with no room for anything else
      if (b - a > 3 && tau > a - 1.4 && tau < b) return [i, ramp((tau - a) / 0.8) * ramp((b - tau) / 0.8)];
    }
    return [-1, 0];
  };
  let roomAt = -2;
  /** camera and light of a point of the film */
  const set = (p: number): { s: number; min: number } => {
    lastP = p;
    movedAt = performance.now();
    const s = travel(p);
    rail.update(tauOf(p));
    const min = dbg.tod !== null ? minutesOfLight(dbg.tod) : dial?.resolve(minutesAt(s)) ?? minutesAt(s);
    minute = min;
    villa.setTimeOfDay(dbg.tod ?? lightAt(min));
    // clay maquette at the hero; materials develop during the descent to Arrival (scroll-driven, reversible)
    if (villa.clay) villa.clay.reveal.value = dbg.clay ?? MathUtils.clamp((p - INTRO * 0.14) / (INTRO * 0.8), 0, 1);
    if (villa.clay) villa.clay.near.value = 2.2 + 3.6 * (1 - MathUtils.smoothstep(p, INTRO * 0.82, INTRO * 0.99));
    const rv = villa.clay?.reveal.value ?? 1;
    if (villa.clay?.leafShadows()) villa.sun.shadow.needsUpdate = true;
    (scene.fog as Fog).near = MathUtils.lerp(62, 90, rv);
    (scene.fog as Fog).far = MathUtils.lerp(230, 480, rv);
    grade();
    return { s, min };
  };
  const apply = (p: number): void => {
    const { s, min } = set(p);
    const at = cardStop(p), tau = tauOf(p), td = doorTau[camera.aspect < 1.2 ? 1 : 0];
    cards?.setActive(at);
    cards?.setEdges(p);
    cards?.setHour(hhmm(min));
    const near = activeStop(p);
    if (near >= 0) cards?.setPhase(near, tau - film.stops[near + 1], min);
    cards?.setThreshold(...(q.has('nohour') ? ([-1, -1] as [number, number]) : hourAt(tau, td))); // ?nohour: measuring
    dial?.update(p, s, min);
    rooms?.update(p);
    plan?.update(p, s, min, ...planAt(tau, td));
    finUi?.update(at, min);
    if (at !== roomAt) { roomAt = at; const here = at >= 0 ? plan?.room(at) : undefined; dial?.room(here?.spans ?? null, here?.minutes); } // the sun of the room, on the sundial
  };
  // the film does not jump with the wheel: the shown progress follows the scroll as a critically damped spring (smooth start
  // AND stop, frame-rate independent), then everything (camera, light, copy) reads that one value
  let shown = 0;
  let vel = 0;
  let warming = true; // the rooms are being drawn behind the loader, not visited
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const OMEGA = 7.5;
  const follow = (dt: number): void => {
    const goal = scroll?.progress ?? 0;
    if (shown === goal && vel === 0) return;
    if (still || scroll?.jumped()) { shown = goal; vel = 0; }
    else {
      const h = Math.min(dt, 0.05);
      const x = shown - goal, e = Math.exp(-OMEGA * h), a = vel + OMEGA * x;
      shown = goal + (x + a * h) * e;
      vel = (vel - OMEGA * a * h) * e;
      if (Math.abs(shown - goal) < 2e-6 && Math.abs(vel) < 2e-6) { shown = goal; vel = 0; }
    }
    apply(shown);
  };
  // a finish is chosen: the light paints it, the sun beats, a brush is heard; then the day button offers to show it at every hour
  const told = (): void => {
    const code = FAMILIES.map((f) => fin.state[f]).join('');
    sessionStorage.setItem('vm:fin', code);
    document.dispatchEvent(new CustomEvent('vm:finishes', { detail: FAMILIES.filter((f) => fin.state[f] > 0).map((f) => content.finishes.phrases[f][fin.state[f]]) }));
  };
  const pick = (f: Family, i: number, freeze?: number): Promise<void> => {
    const how = { freeze, camera, sun: villa.sun.position.clone().normalize(), sunColor: villa.sun.color, night: villa.lampsOn.value, exposure: r.gl.toneMappingExposure, inside };
    sound.brush();
    dial?.pulse();
    finUi?.painting(true);
    movedAt = performance.now();
    // reduced motion: the finish is simply there (the sun still beats)
    const done = fin.set(f, i, still && freeze === undefined ? null : how).then(() => { finUi?.painting(false); dial?.watch(content.finishes.watch[f]); told(); finUi?.refresh(); });
    finUi?.refresh();
    return done;
  };
  // once, by itself, the first time the button shows: the light brings the next finish part of the way in and takes it back
  const peek = (f: Family): void => {
    if (still) return;
    sound.brush();
    dial?.pulse();
    finUi?.painting(true);
    movedAt = performance.now();
    void fin.peek(f, { camera, sun: villa.sun.position.clone().normalize(), sunColor: villa.sun.color, night: villa.lampsOn.value, exposure: r.gl.toneMappingExposure, inside })
      .then(() => finUi?.painting(false));
  };
  finUi = createFinishUi(fin, (f, i) => void pick(f, i), peek);
  if (q.has('debug')) Object.assign(window, { __fin: (f: Family, i: number, anim = true, freeze?: number) => (anim ? pick(f, i, freeze) : fin.set(f, i, null)), __finReady: () => fin.ready }); // scripts
  apply(0);
  onView(() => rail.update(tauOf(lastP)));

  // exposure adaptation: an interior sits 2–3 EV under the garden (I1 spike) -> +1.1 EV indoors by day (× the outdoor exposure of the hour), less at night
  // (lamps are then the main light everywhere). Inside = scene/inside.ts; eased over ~0.6 s so crossing
  // the door reads like an eye / a camera adapting.
  const frame = (dt: number, t: number): void => {
    const still = performance.now() - movedAt > 350;
    sky.flush(t, still);
    if (still) villa.still();
    r.busy = performance.now() - movedAt < 1200 || !document.documentElement.hasAttribute('data-ready');
    if (!warming) follow(dt);
    rail.tick(dt);
    camera.updateMatrixWorld();
    villa.setDoors(camera.position);
    const c = camera.position;
    const k = insideFactor(c);
    inside += (k - inside) * (1 - Math.exp(-Math.min(dt, 0.1) / 0.6));
    if (Math.abs(k - inside) < 1e-3) inside = k;
    villa.setInside(inside);
    sound.update(minute, inside, MathUtils.smoothstep(26 - Math.hypot(c.x + 5, c.z + 13), 0, 18) * (c.y < 12 ? 1 : 0.3));
    grade();
    r.gl.toneMappingExposure = dbgExp ?? MathUtils.lerp(villa.exposure.value, MathUtils.lerp(EXP_IN_DAY * villa.exposure.value, EXP_IN_NIGHT, villa.lampsOn.value), inside);
    if (villa.clay) villa.clay.wind.value = t;
    // the word on the wall: in focus, by hand, for a moment
    const f = onWall() && dial?.held() ? villa.wordsFocus() : 0;
    staring = f > 0.85 ? staring + dt : 0;
    const show = staring > 0.9;
    if (secret.classList.contains('is-on') !== show) {
      secret.classList.toggle('is-on', show);
      if (show) secret.innerHTML = `<b>${content.secret.title}</b><span>${content.secret.body}</span>`;
    }
    if (show && !found) { found = true; dial?.found(SECRET_MINUTE, '09:26'); }
    villa.cullInterior(c, inside);
    villa.water?.update(r.gl, scene, camera, t);
  };
  r.onFrame(frame);
  let deferredDone: (v: unknown) => void = () => {};
  initDebug(r, sc, camera, villa.root);
  if (q.has('debug')) {
    // scripts/views.mjs: fixed camera / hour / clay without reloading the page (null = back to the rail)
    (window as unknown as { __view: (cam: typeof dbg.cam, tod: number | null, clay?: number | null) => void }).__view = (cam, tod, clay = null) => {
      rail.override = cam; dbg.tod = tod; dbg.clay = clay;
      apply(lastP);
    };
    // scripts/collide.mjs: camera (no parallax) and doors at a stop-space position
    (window as unknown as { __rail: (s: number) => number[][] }).__rail = (s) => {
      rail.override = null;
      rail.update(tauAt(s));
      villa.setDoors(camera.position);
      camera.updateMatrixWorld();
      return [camera.position.toArray(), camera.getWorldDirection(new Vector3()).toArray(), [camera.fov]];
    };
    // the late textures coming into focus, on demand and slowly (captures)
    (window as unknown as { __develop: (ms?: number) => void }).__develop = (ms = 4000) => develop(texturesOf(scene), r.gl, ms);
    (window as unknown as { __size: (w: number, h: number) => void }).__size = (w, h) => { r.gl.setPixelRatio(1); r.gl.setSize(w, h, false); post.resize(w, h); };
    // scripts/gpu.mjs: GPU time of a whole frame (n frames back to back, waiting for the GPU)
    (window as unknown as { __bench: (n: number) => number }).__bench = (n) => {
      const gl = r.gl.getContext(), px = new Uint8Array(4);
      const sync = (): void => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); r.gl.state.bindFramebuffer(gl.FRAMEBUFFER, null); };
      post.render(0.016); sync();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { villa.water?.update(r.gl, scene, camera, i); post.render(0.016); }
      sync();
      return (performance.now() - t0) / n;
    };
    (window as unknown as { __ready: Promise<unknown> }).__ready = new Promise((res) => { deferredDone = res; });
  }

  const px = new Uint8Array(4);
  const settle = (): void => { const gl = r.gl.getContext(); r.gl.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  // every shader of the scene is compiled off the main thread while the loader runs (7 s of frozen first frame otherwise), in the
  // variant that will be drawn: the composer's (half-float target, linear output) or, on phones, the canvas itself (tone-mapped)
  const warm = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  r.gl.setRenderTarget(post.enabled ? warm : null);
  const compiled = r.gl.compileAsync(scene, camera);
  r.gl.setRenderTarget(null);
  // meanwhile the post-processing ones, which do wait for each other: an empty frame
  const all = scene.children.map((o) => [o, o.visible] as const);
  for (const [o] of all) o.visible = false;
  post.render(0.016);
  for (const [o, v] of all) o.visible = v;
  settle();
  performance.mark('chain');
  loader.climb(); // nothing heavy for the GPU from here on: the sun can move
  await compiled;
  performance.mark('compiled');
  warm.dispose();
  stage(0.8);

  // the first picture, on the GPU and in the temporal history, before anything is announced
  const beat = (): Promise<unknown> => new Promise((res) => setTimeout(res, 0));
  const look = (p: number): void => { set(p); inside = insideFactor(camera.position); frame(0.016, performance.now() / 1000); inside = insideFactor(camera.position); post.render(0.016); };
  const resume = takeResume();
  const shared = parseFloat(q.get('view') ?? '');
  const back = resume !== null && resume > 0.01;
  const direct = back || Number.isFinite(shared) || (q.has('debug') && !q.has('rise'));
  apply(0);
  for (let i = 0; i < 3; i++) { look(0); await beat(); }
  settle();
  stage(1);
  performance.mark('first');

  // the rest of the house comes in while the sun climbs: textures, furniture, light at full size. What is left to upload or compile for
  // each room is paid for there too (one frame of every room), unless the line is so slow that the visit is already open.
  // `high` opens as soon as the first picture is ready and this goes on behind; `mid` / `low` wait for all of it (a phone that pays for it
  // while the film moves drops to a few frames per second), PRELOAD_CAP at most on a slow line.
  const PRELOAD_CAP = 30000;
  // A room is never walked into unfurnished. `high` opens with the furniture still on its way (a few seconds behind on a normal line, long
  // before anyone gets to the front door), and so do `mid` / `low` past PRELOAD_CAP: on a slow line the film goes as far as the point where
  // the first door would start to open and waits there, saying so, until the rooms are in. Nothing shows unless the visitor gets there first.
  const gate = ((): number => {
    const pos = new Vector3(), dir = new Vector3();
    for (let tau = film.stops[1]; tau < film.stops[2]; tau += 0.1) {
      for (const portrait of [false, true]) {
        film.at(tau, portrait, pos, dir);
        if (nearDoor(pos.x, pos.z) || insideFactor(pos) > 0) return Math.max(stopP(0), (tau - 0.6) / tauOf(1));
      }
    }
    return stopP(0);
  })();
  if (q.has('debug')) (window as unknown as { __gate: number }).__gate = gate; // scripts/slow.mjs
  let furnished = q.has('nointerior');
  let waitingSince = 0;
  /** the visitor is at the door, waiting: nothing to keep smooth, everything to hurry */
  const held = (): boolean => !furnished && waitingSince > 0 && sc.progress > gate - 0.0015;
  const door = document.createElement('p');
  door.className = 'wait';
  door.setAttribute('role', 'status');
  (document.getElementById('overlay') as HTMLElement).append(door);
  const furnish = (): void => {
    if (furnished) return;
    furnished = true;
    door.classList.remove('is-on');
    sc.limit(null);
    performance.mark('furnished');
  };
  // each frame while the rooms are missing: the notice shows only at the door; a line that has died does not hold the visitor there for ever
  r.onFrame(() => {
    if (furnished || !open) return;
    const at = sc.progress > gate - 0.0015;
    if (at && !waitingSince) { waitingSince = performance.now(); performance.mark('held'); }
    if (door.classList.contains('is-on') !== at) {
      door.classList.toggle('is-on', at);
      if (at) door.textContent = content.ui.door;
    }
    if (waitingSince && performance.now() - waitingSince > 40000) furnish();
  });
  const restAt = (k: number): void => { if (weak) loader.set(0.5 + 0.5 * k); };
  let open = false;
  // once the visit is open, each heavy step waits for a pause in the scrolling (a phone has no time to spare while the film moves)
  const quiet = (): Promise<void> => new Promise((res) => { const t0 = performance.now(); const c = (): void => { if (open && !held() && performance.now() - movedAt < 450 && performance.now() - t0 < 8000) setTimeout(c, 120); else res(); }; c(); });
  const rest = (async () => {
    // the rooms first (core/net.ts sends them first): they are what a visitor in a hurry on a slow line is kept waiting for
    if (weak) await quiet();
    if (!q.has('nointerior')) await villa.loadInterior(r.gl, camera); // debug: ?nointerior = exterior only (A/B checks)
    performance.mark('interior');
    furnish();
    restAt(0.3);
    if (weak) await quiet();
    await loadLateTextures(MODELS.tex, assets, r.gl, [villa.root, scene], () => open);
    performance.mark('textures');
    restAt(0.55);
    await quiet();
    await villa.lightmaps?.upgrade(r.gl);
    performance.mark('light');
    restAt(0.7);
    // phones: what the pool reflects (the house at six hours), taken now that textures and light are final
    if (weak) { await quiet(); villa.probeWater(r.gl, scene); look(lastP); performance.mark('probes'); }
    const visits = [0.5, ...content.stops.map((_, i) => i + 1)];
    for (const [i, k] of visits.entries()) {
      if (open) break;
      look(k < 1 ? INTRO * k : stopP(k - 1));
      restAt(0.7 + (0.3 * (i + 1)) / visits.length);
      await beat();
    }
    if (!open) { inside = 0; apply(0); look(0); }
    performance.mark('rest');
  })();
  rest.then(() => deferredDone(true), () => { furnish(); deferredDone(false); });
  if (direct) await rest;
  else if (weak) await Promise.race([rest, new Promise((res) => setTimeout(res, PRELOAD_CAP))]);
  performance.mark('open');
  // `?at=` (debug): the page may have been put somewhere meanwhile
  shown = sc.progress;
  const begin = (): void => {
    if (!warming) return;
    warming = false;
    open = true;
    inside = 0;
    apply(shown);
    r.start();
  };
  await loader.done({
    quick: direct,
    rest,
    rise: begin,
    reveal: () => {
      begin();
      for (const e of later) e.inert = false;
      if (!furnished) sc.limit(gate);
      sc.lock(false);
      if (Number.isFinite(shared)) sc.scrollToProgress(shared, true);
      else if (back) sc.scrollToProgress(resume, true);
      const lit = /^(\d\d)(\d\d)$/.exec(q.get('light') ?? '');
      if (lit) setTimeout(() => dial?.hold(Number(lit[1]) * 60 + Number(lit[2])), Number.isFinite(shared) ? 300 : 0);
    },
  });
  await rest;
  r.adaptive = true;
  // last of all: the other finishes (half a megabyte; a tenth of it on phones), with what a shared link or the other language had chosen.
  // Before the plan's sun: their button shows at the front of the house, the plan only on the way from it
  void quiet().then(async () => {
    await fin.load(assets, (await pictures).fin, r.gl, camera, () => quiet().then(() => new Promise<void>((res) => requestAnimationFrame(() => res()))));
    performance.mark('finishes');
    const code = /^[0-2]{3}$/.exec(q.get('fin') ?? sessionStorage.getItem('vm:fin') ?? '')?.[0];
    if (code) { await Promise.all(FAMILIES.map((f, k) => fin.set(f, Number(code[k]), null))); told(); finUi?.refresh(); }
    apply(lastP);
  })
    // and, off the main thread, the sun of the plan (it draws in line until it is there). A while later: its arrival costs a long frame on
    // a phone now and then (83 ms, `mid` × 4), and the house may be showing its finishes just then (the peek: 1.5 s + 2.6 s)
    .then(() => new Promise((res) => setTimeout(res, 4600))).then(() => quiet()).then(() => plan?.load()).then(() => performance.mark('plan'));
}
