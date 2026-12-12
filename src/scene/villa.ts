import {
  Scene, Group, Mesh, BoxGeometry, PlaneGeometry, MeshStandardMaterial, type MeshPhysicalMaterial, DirectionalLight, Color, Fog,
  MathUtils, Vector3, DoubleSide, Box3, type Material, type Object3D, type Camera, type WebGLRenderer, WebGLRenderTarget, HalfFloatType,
  DepthTexture, DepthFormat, UnsignedShortType, RedFormat, LessEqualCompare, LinearFilter, NearestFilter,
} from 'three';
import type { Assets } from '../core/assets';
import { MODELS } from '../core/net';
import { applyLightmaps, type LightmapRig } from './lightmaps';
import { createPropLight, type PropLight } from './skyvis';
import { fresnelGlass } from './glass';
import { patchHueSat } from './hueSat';
import { loadRooms, patchRooms, roomUniforms } from './rooms';
import type { Sky } from './sky';
import { HERO_SUN } from '../content/heroView';
import { createLandscape } from './landscape';
import { createWater, type Water } from './water';
import { isMinimal, isWeakDevice } from '../core/device';
import { texturesOf, upload } from '../core/lateTextures';
import { applyClay, type Clay } from './clay';
import { createDoors, type Doors } from './doors';
import { addDetail } from './detail';
import { replant } from './foliage';
import { createGrass, type Grass } from './grass';
import { createShadowWords, SECRET_MINUTE, type ShadowWords } from './shadowWords';
import { lightAt, minutesOfLight } from '../time';

export interface Villa {
  root: Group;
  sun: DirectionalLight;
  /** 0 = day, 1 = night (drives UI theme). */
  uDayNight: { value: number };
  /** Baked sky/lamps lightmaps (null when /textures/lightmaps.json is missing). */
  lightmaps: LightmapRig | null;
  /** 0..1 lamps / emissives ramp (after sunset), drives bloom. */
  lampsOn: { value: number };
  /** tone-mapping exposure outdoors at the current hour */
  exposure: { value: number };
  /** pool water (null without the baked depth map: glTF water + fresnelGlass) */
  water: Water | null;
  /** clay maquette → materials reveal (signature effect, scene/clay.ts) */
  clay: Clay | null;
  /** `t` = light space (src/time.ts) */
  setTimeOfDay(t: number): void;
  /** lamps of the house by hand: 1 = as the hour says … 0 = out */
  dim(k: number): void;
  /** 0…1: how well the shadow word on the south wall is in focus at this minute (scene/shadowWords.ts) */
  wordsFocus(): number;
  /** doors on the camera's way open as it comes near (scene/doors.ts) */
  setDoors(camera: Vector3): void;
  /** Deferred (after the hero): interior furniture (models/interior.glb, tools/export_interior.sh) + lamps irradiance
   *  volume and inside mask (lampvol_bake.py). Compiled before it is added (no hitch). */
  loadInterior(gl: WebGLRenderer, camera: Camera): Promise<boolean>;
  /** Indoor factor (smoothed by the caller): lamps on at a low level indoors by day, like an interiors photo. */
  setInside(k: number): void;
  /** Per frame, before rendering: what of the interior is worth drawing from `p` (inside factor `k`). */
  cullInterior(p: Vector3, k: number): void;
  /** the picture stands still: what phones put off while it moves */
  still(): void;
  /** phones: the pool's reflection probes (scene/water.ts), one per hour. Draws on the canvas: redraw the frame afterwards */
  probeWater(gl: WebGLRenderer, scene: Scene): void;
  /** frames are slow whatever the resolution: the sun's shadow map at half its size (a quarter of the memory); false = it already is */
  lightenShadow(): boolean;
  /** debug `?lamps=`: fixed lamps gain (null = automatic). */
  lampsOverride: number | null;
}

interface Sample { t: number; color: Color; intensity: number; env: number; sky: Color; zen: Color; elev: number; azim: number; amb: number; exp: number }

// Light space t (src/time.ts): 0 = 07:12 · 0.2 = 10:30 · 0.4 = 13:00 · 0.6 = 17:45 · 0.8 = 19:20 · 1 = 21:40, plus the
// hero (t = -0.2) at 06:40 first light: sun just over the horizon, peach haze.
// Orientation: north = -z, so south = +z, east = +x, west = -x. Azimuth in degrees from south, positive towards east (+x).
// sky = horizon colour (dome horizon + fog), zen = zenith colour (dome); env = environment level (reflections/props);
// amb = sky radiance level feeding the baked sky lightmap (its tint comes from `sky`); exp = exposure outdoors (the light
// levels match Cycles with the same sun and sky, blender/scripts/day_ref_render.py: what sets the picture is the exposure).
const S = (t: number, sun: string, intensity: number, env: number, sky: string, zen: string, elev: number, azim: number, amb: number, exp: number): Sample =>
  ({ t, color: new Color(sun), intensity, env, sky: new Color(sky), zen: new Color(zen), elev, azim, amb, exp });
const samples: Sample[] = [
  S(-0.2, '#ff7a35', 7.5, 0.55, '#c8683a', '#1f2350', HERO_SUN.elev, HERO_SUN.azim, 0.16, 1.25),
  S(0.0, '#ffcf9e', 2.0, 0.75, '#d6dde3', '#8eaacb', 14, 66, 0.28, 3.3),
  S(0.2, '#fff1dc', 3.2, 0.95, '#b3cde6', '#6c98cf', 45, 52, 0.30, 2.7),
  S(0.4, '#fff8ee', 3.8, 1.0, '#9fc3e8', '#5788c9', 60, -36, 0.34, 2.5),
  S(0.6, '#ffdcae', 3.0, 0.9, '#b8c6d8', '#7194c4', 30, -75, 0.28, 2.5),
  S(0.8, '#ff9d4a', 2.0, 0.6, '#e8a77a', '#8197c4', 7, -100, 0.16, 2.6),
  S(1.0, '#5b7bb8', 0.25, 0.12, '#0E1726', '#060b16', -6, -120, 0.035, 1),
];

const tmp = new Color();
const tint = new Color();
const WHITE = new Color(1, 1, 1);
/** Sun bounce approximation: fraction of sun irradiance re-injected as uniform sky radiance (until the baked bounce loads). */
const BOUNCE = 0.05;
/** Lamps lightmap gain at full night (Blender NIGHT file renders these lamps at +4 EV). */
const LAMPS_GAIN = 16;
/** Emissive level of the lamp fixtures (material "Light") at full night, linear HDR (bloom threshold ≈ 0.9). */
const FIXTURE_EMIT = 7;
const FIXTURE_COLOR = new Color(1, 0.69, 0.42); // Blender emission colour of "Light"
/** Lamps gain indoors by day (≈3 % of night): ceilings and walls read without a new bake (I1 spike, ?lamps=0.5). */
const DAY_LAMPS = 1.4;
/** same, seen from the garden (the rooms behind the glazing were black holes next to sunlit walls) */
const DAY_LAMPS_OUT = 1.4;
/** …white-balanced for daylight by this much (they stand in for the bounced light) */
const DAY_LAMPS_WB = 0.55;
/** …and their fixtures glow at this fraction of the night level */
const DAY_FIXTURES = 0.2;
/** Sun movement that re-renders the shadow map (rad). Desktop: any (in steps, the shadows of the branches crept in jerks over the
 *  furniture). Weak devices: coarse outdoors and, indoors, only if the sun is moved by hand: a still shadow reads better than one at 5 Hz. */
const SHADOW_STEP = 1e-5;
/** phones: the shadow map waits until the picture stands still (redrawn every few frames while moving, it was felt as a stutter) */
const SHADOW_STEP_WEAK = 0.002;
/** Interior materials of objects under ~40 cm: not drawn from the garden (1–2 px behind the glazing). */
const SMALL = /^(antracite metal|bottle cap|(oil|beer|wine|bottle) glass.*|wine glass body|paper|shc old book material|dirt|glossy yellow|glossy black|shc art 2|white wood|light)$/i;
/** Exterior surfaces the mirror camera (below the water plane, looking up) only sees from behind, and tiny props. */
const NOT_IN_MIRROR = /^(terrace tiles|grass|cobblestone|pool tiles|marble floor|wood floor|raw concrete|solar panel|dirt|paper|shc old book material|frosted glass|glossy white|dark blue fabric|material.014)$/i;
/** Distance (m) from the interior box within which the small objects are drawn, and height above which nothing is. */
const SMALL_DIST = 5;
const ROOF_VIEW = 14;

/** Phones: base colour only. Every map is a variant of the shader and the Mali-G71 measured took 8.7 s to compile them, before the
 *  first frame; at 360 px wide relief and roughness maps hardly show. Physical extras (sheen, specular maps) go too. */
function simplifyForPhone(root: Object3D): void {
  const seen = new Set<Material>();
  // glTF's ior / specular / sheen make physical materials: a second, longer variant of each shader for no visible gain on a phone
  const standard = new Map<Material, MeshStandardMaterial>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const swap = (m: Material): Material => {
      if (!(m as MeshPhysicalMaterial).isMeshPhysicalMaterial) return m;
      let s = standard.get(m);
      if (!s) { s = new MeshStandardMaterial(); MeshStandardMaterial.prototype.copy.call(s, m); s.type = 'MeshStandardMaterial'; standard.set(m, s); }
      return s;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as (MeshStandardMaterial & Record<string, unknown>)[]) {
      if (seen.has(m) || !m.isMeshStandardMaterial) continue;
      seen.add(m);
      for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap', 'specularIntensityMap', 'specularColorMap', 'sheenColorMap', 'sheenRoughnessMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'iridescenceMap', 'iridescenceThicknessMap', 'thicknessMap', 'transmissionMap', 'anisotropyMap'])
        if (m[k]) m[k] = null;
      if ('sheen' in m) Object.assign(m, { sheen: 0, clearcoat: 0, iridescence: 0, transmission: 0, anisotropy: 0 });
      // the maps carried most of the roughness: without them, a middle value
      if (m.roughness > 0.9) m.roughness = 0.75;
      m.needsUpdate = true;
    }
  });
}

/** Shadows + foliage cards (BLEND → alpha clip) + glass/water not casting sun shadows. */
function prepMeshes(root: Object3D): void {
  root.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return;
    o.castShadow = true; o.receiveShadow = true;
    // Foliage/cards exported as BLEND: use alpha clipping instead (no sorting artifacts).
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as MeshStandardMaterial[]) {
      if (m.transparent && m.map && !/glass|water/i.test(m.name)) {
        m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; m.side = DoubleSide; m.needsUpdate = true;
      }
      // glass and water must not block the sun (interiors / pool floor were fully shadowed)
      if (/glass|water|cristal/i.test(m.name) || (m.transparent && m.opacity < 0.95)) o.castShadow = false;
      // phones: double-sided glass in one pass (two passes = two shader variants to compile)
      if (m.transparent && isWeakDevice()) m.forceSinglePass = true;
    }
  });
}

/** Lamp fixtures: the glTF exporter dropped their emission (Emission node, strength 0.5) -> collected, driven by the
 *  night ramp. Glass (and water without its depth map): full-strength reflections (scene/glass.ts). */
function prepMaterials(root: Object3D, fixtures: MeshStandardMaterial[], water: boolean): void {
  const weak = isWeakDevice();
  root.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as MeshStandardMaterial[]) {
      if (weak && 'isMeshPhysicalMaterial' in m) Object.assign(m, { sheen: 0, sheenColorMap: null, sheenRoughnessMap: null, specularColorMap: null, specularIntensityMap: null });
      if (/^light$/i.test(m.name) && !fixtures.includes(m)) { m.emissive.copy(FIXTURE_COLOR); m.emissiveIntensity = 0; fixtures.push(m); }
      // Glass BSDF in Blender: the exporter wrote glTF defaults (opaque white mirror: railings and stairs looked like sheet metal)
      if (/^frosted glass$/i.test(m.name) && !m.transparent) {
        // railings: seen up close on the stair and the bridge, 0.22 read as white boards
        // (the body barely lit: 0.6 of its white put a milky veil over the stair; a faint green cast, like the edge of real glass)
        m.metalness = 0; m.roughness = 0.1; m.transparent = true; m.color.setRGB(0.17, 0.2, 0.185); m.opacity = 0.09;
        m.depthWrite = false; m.forceSinglePass = true; m.needsUpdate = true;
      }
      if (/glass|cristal/i.test(m.name) || (!water && /water/i.test(m.name))) fresnelGlass(m);
    }
  });
}

export async function createVilla(scene: Scene, assets: Assets, sky: Sky): Promise<Villa> {
  scene.environment = sky.environment;
  scene.background = null;
  scene.add(sky.dome);
  // fog ends before camera.far (500): the ground melts into the dome horizon, the villa stays crisp from the aerial hero
  scene.fog = new Fog('#cfd8e0', 90, 480);

  const root = new Group();
  scene.add(root);

  const weak = isWeakDevice();
  const sun = new DirectionalLight('#fff3e2', 3);
  sun.castShadow = true;
  const shadowQ = parseInt(new URLSearchParams(location.search).get('shadow') ?? '', 10); // debug: ?shadow=2048
  const shadowPx = shadowQ || (isMinimal() ? 512 : weak ? 1024 : 4096);
  sun.shadow.mapSize.setScalar(shadowPx);
  // Our own target for the map. three.js would make an RGBA8 picture nobody reads + a 24-bit depth: 128 MB at 4096 px, redrawn whole with
  // every move of the sun. On a card that is full (other programs open) Windows keeps part of the page's memory in system RAM, and a target
  // that size going to and fro was the stutter by the pool: 5–9 fps while the film moved, 60 standing still (measured, I5). One byte of
  // colour + 16-bit depth = 48 MB, same size on the ground; 16 bits over the ~100 m the sun's camera spans are 1.5 mm steps, far under the bias.
  if (!new URLSearchParams(location.search).has('fatshadow')) { // debug: ?fatshadow = three.js' own
    const map = new WebGLRenderTarget(shadowPx, shadowPx, { format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
    const depth = new DepthTexture(shadowPx, shadowPx, UnsignedShortType);
    depth.format = DepthFormat;
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    depth.name = 'sun.shadowMap';
    map.depthTexture = depth;
    sun.shadow.map = map;
  }
  const sc = sun.shadow.camera;
  sc.left = -44; sc.right = 44; sc.top = 44; sc.bottom = -44; sc.near = 1; sc.far = 190; // plot + the long shadows of a low sun
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.autoUpdate = false; // static scene: re-rendered when the sun moves (setTimeOfDay) or a caster changes
  scene.add(sun, sun.target);

  let lightmaps: LightmapRig | null = null;
  const fixtures: MeshStandardMaterial[] = [];
  let landscape: Object3D | null = null;
  let water: Water | null = null;
  const mirrorHide: Object3D[] = [];
  // rooms of interior.glb (the mesh bounds are loose: joined, rotated quantization boxes)
  const interiorBox = new Box3(new Vector3(-9, 0, -13), new Vector3(15.5, 6.5, 10));
  let sunIsUp = true;
  let dimK = 1;
  let relight = (): void => {};
  let sunMix = 0; // 0 = approximated bounce … 1 = baked (fades in when the map arrives)
  let clay: Clay | null = null;
  let doors: Doors | null = null;
  let grass: Grass | null = null;
  let words: ShadowWords | null = null;
  let props: PropLight | null = null;
  // lamps gain: shared by the lamps lightmap, the lamps volume on props and the daytime indoor level
  let lampK = { value: 0 };
  let insideK = 0;
  let interior: Promise<boolean> | null = null;
  const gltf = await assets.loadGLTF(MODELS.geo);
  if (gltf) {
    if (weak) simplifyForPhone(gltf.scene);
    root.add(gltf.scene);
    if (!new URLSearchParams(location.search).has('oldtrees')) replant(gltf.scene, weak); // debug: ?oldtrees
    prepMeshes(gltf.scene);
    if (!new URLSearchParams(location.search).has('nolm')) lightmaps = await applyLightmaps(gltf.scene, assets);
    if (lightmaps) lampK = lightmaps.lamps;
    roomUniforms.uRpK = lampK;
    props = await createPropLight(lampK);
    props?.patch(gltf.scene);
    landscape = createLandscape(gltf.scene, weak);
    // pool: mirror + absorption + caustics (scene/water.ts); landscape trees are skipped in the mirror (cost)
    const hide = mirrorHide;
    landscape.traverse((o) => { if (/^hedgerow/.test(o.name)) hide.push(o); });
    gltf.scene.traverse((o) => { if (o instanceof Mesh && NOT_IN_MIRROR.test((o.material as Material).name)) hide.push(o); });
    water = await createWater(gltf.scene, { mirror: !weak && !new URLSearchParams(location.search).has('nomirror'), hide }); // debug: ?nomirror
    prepMaterials(gltf.scene, fixtures, !!water);
    patchHueSat(gltf.scene);
    patchRooms(gltf.scene, /water|pool/i); // after the prop patch (marks its materials) and before the clay
    if (!weak && !new URLSearchParams(location.search).has('nodetail')) addDetail(gltf.scene);
    doors = createDoors(gltf.scene);
    // before the prop patch would see it: its own light comes from the same sky volume
    grass = weak || new URLSearchParams(location.search).has('nograss') ? null : createGrass(gltf.scene);
    if (grass) {
      props?.patch(grass.group);
      gltf.scene.add(grass.group);
      mirrorHide.push(grass.group);
    }
    mirrorHide.push(...doors.leaves);
    // last: chained after every other material patch; the reveal grows from the villa's footprint centre
    const c = new Box3().setFromObject(gltf.scene).getCenter(new Vector3());
    if (!new URLSearchParams(location.search).has('noclay')) clay = applyClay([gltf.scene, landscape], c.setY(0));
  } else {
    root.add(buildPlaceholder());
  }
  scene.add(landscape ?? createLandscape(null, weak));

  const uDayNight = { value: 0 };
  const lampsOn = { value: 0 };
  const exposure = { value: 1 };
  const dir = new Vector3();
  const shadowDir = new Vector3();
  let interiorRoot: Object3D | null = null;
  const small: Object3D[] = [];
  let casting = !weak;
  const zen = new Color();
  let envIntensity = 1;
  let lastT = -1;

  /** direction towards the sun at light space t */
  const sunAt = (t: number, out: Vector3): Vector3 => {
    let i = 0;
    while (i < samples.length - 2 && t > samples[i + 1].t) i++;
    const a = samples[i], b = samples[i + 1], k = MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
    const el = MathUtils.degToRad(MathUtils.lerp(a.elev, b.elev, k)), az = MathUtils.degToRad(MathUtils.lerp(a.azim, b.azim, k));
    return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  };
  void document.fonts?.load('600 24px "Inter Tight"').finally(() => {
    words = createShadowWords(sunAt(lightAt(SECRET_MINUTE), new Vector3()));
    scene.add(words.mesh);
    mirrorHide.push(words.mesh);
  });
  // the map covers what casts (house + trees of the plot), as seen by the sun, and no more: a shadow falls inside the outline of its caster
  const casters = new Box3(new Vector3(-30, 0, -33), new Vector3(30, 17, 34));
  const corner = new Vector3(), sx = new Vector3(), sy = new Vector3();
  const fitShadow = (): void => {
    sx.set(0, 1, 0).cross(dir).normalize();
    sy.crossVectors(dir, sx);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? casters.max.x : casters.min.x, i & 2 ? casters.max.y : casters.min.y, i & 4 ? casters.max.z : casters.min.z);
      const x = corner.dot(sx), y = corner.dot(sy);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z1 = Math.max(z1, corner.dot(dir));
    }
    sc.left = x0; sc.right = x1; sc.bottom = y0; sc.top = y1;
    sc.near = 90 - z1 - 1;
    sc.updateProjectionMatrix();
  };
  const redrawShadow = (step: number): void => {
    if (dir.angleTo(shadowDir) <= step) return;
    shadowDir.copy(dir);
    fitShadow();
    sun.shadow.needsUpdate = true;
  };
  const setTimeOfDay = (t: number): void => {
    t = MathUtils.clamp(t, samples[0].t, 1);
    if (t === lastT) return; // scroll callbacks repeat the same value; avoids re-rendering the sky PMREM
    lastT = t;
    let i = 0;
    while (i < samples.length - 2 && t > samples[i + 1].t) i++;
    const a = samples[i], b = samples[i + 1];
    const k = MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);

    sun.color.copy(a.color).lerp(b.color, k);
    sun.intensity = MathUtils.lerp(a.intensity, b.intensity, k);
    envIntensity = MathUtils.lerp(a.env, b.env, k);
    scene.environmentIntensity = envIntensity;
    tmp.copy(a.sky).lerp(b.sky, k);
    zen.copy(a.zen).lerp(b.zen, k);
    (scene.fog as Fog).color.copy(tmp);

    const elev = MathUtils.degToRad(MathUtils.lerp(a.elev, b.elev, k));
    const azim = MathUtils.degToRad(MathUtils.lerp(a.azim, b.azim, k));
    dir.set(Math.sin(azim) * Math.cos(elev), Math.sin(elev), Math.cos(azim) * Math.cos(elev));
    sun.position.copy(dir).multiplyScalar(90);
    // below the horizon: keep the light in the scene (toggling `visible` changes the light count and recompiles every
    // material -> a visible hitch at dusk) but zero it and stop rendering its shadow map
    const sunUp = elev > MathUtils.degToRad(-1);
    sunIsUp = sunUp;
    if (!sunUp) sun.intensity = 0;
    if (sunUp) redrawShadow(weak ? 0.12 : SHADOW_STEP); // phones: only a big change while moving (a long scroll)
    // halo strongest with a low sun; fades out across the horizon
    const hero = 1 - MathUtils.smoothstep(t, -0.2, 0);
    const glow = (1 - 0.72 * hero) * sun.intensity * (0.4 + 0.6 * (1 - Math.max(0, Math.sin(elev)))) * MathUtils.smoothstep(elev, -0.035, 0.035);
    sky.set({ zenith: zen, horizon: tmp, sunDir: dir, sunColor: sun.color, glow, level: Math.pow(MathUtils.lerp(a.exp, b.exp, k), -0.62) * 1.25, night: MathUtils.smoothstep(t, 0.86, 1),
      disc: MathUtils.degToRad(MathUtils.lerp(HERO_SUN.radius, 1.5, MathUtils.smoothstep(t, -0.2, 0.06))), discK: (1 - 0.55 * MathUtils.smoothstep(t, -0.2, 0.1)) * MathUtils.smoothstep(elev, -0.06, 0.02) });
    (scene.fog as Fog).color.copy(tmp).multiplyScalar(Math.pow(MathUtils.lerp(a.exp, b.exp, k), -0.4));

    uDayNight.value = MathUtils.smoothstep(t, 0.78, 0.95);
    lampsOn.value = MathUtils.smoothstep(t, 0.72, 0.97);
    exposure.value = MathUtils.lerp(a.exp, b.exp, k);
    // caustics need a sun clearly above the horizon
    water?.setHour(t);
    water?.setLight(dir, sunUp ? MathUtils.clamp(sun.intensity / 3.2, 0, 1) * MathUtils.smoothstep(Math.sin(elev), 0.05, 0.3) : 0, lampsOn.value);
    const sky0 = new Color().copy(a.sky).lerp(b.sky, k);
    const amb = MathUtils.lerp(a.amb, b.amb, k);
    relight = () => {
      if (!lightmaps) return;
      // sky radiance: hour level x (half-saturated) sky tint, + sun bounce
      tint.copy(WHITE).lerp(sky0, 0.5);
      const lum = 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b;
      tint.multiplyScalar(amb / Math.max(lum, 1e-4));
      if (sunUp) tint.add(tmp.copy(sun.color).multiplyScalar(sun.intensity * BOUNCE * (1 - sunMix) * Math.max(0, Math.sin(elev))));
      lightmaps.setSun(t, tmp.copy(sun.color).multiplyScalar(sun.intensity), sunMix * MathUtils.smoothstep(elev, -0.02, 0.1));
      lightmaps.skyRadiance.copy(tint);
      roomUniforms.uRdK.value.set(tint.r, tint.g, tint.b).multiplyScalar(sunUp ? 1 : 0.4);
    };
    relight();
    applyLamps();
  };
  const applyLamps = (): void => {
    lampK.value = dimK * (villa.lampsOverride ?? Math.max(LAMPS_GAIN * lampsOn.value, MathUtils.lerp(DAY_LAMPS_OUT, DAY_LAMPS, insideK)));
    roomUniforms.uLampN.value = DAY_LAMPS_WB * (1 - lampsOn.value);
    for (const m of fixtures) m.emissiveIntensity = dimK * FIXTURE_EMIT * Math.max(lampsOn.value, DAY_FIXTURES * MathUtils.lerp(0.5, 1, insideK));
  };

  const villa: Villa = {
    root, sun, uDayNight, lightmaps, lampsOn, exposure, water, clay, setTimeOfDay, lampsOverride: null,
    dim(k) { dimK = k; applyLamps(); },
    wordsFocus: () => words?.focus(minutesOfLight(lastT)) ?? 0,
    still() { if (weak && sunIsUp) redrawShadow(SHADOW_STEP_WEAK); },
    probeWater(gl, scene) {
      if (!water?.probeHours.length) return;
      const t0 = lastT, e0 = gl.toneMappingExposure, rv = clay?.reveal.value ?? 1;
      const fog = scene.fog as Fog, n0 = fog.near, f0 = fog.far;
      if (clay) clay.reveal.value = 1; // the house, not its maquette
      fog.near = 90; fog.far = 480;
      for (const t of water.probeHours) {
        setTimeOfDay(t);
        if (sunIsUp) redrawShadow(-1);
        gl.toneMappingExposure = exposure.value;
        water.capture(gl, scene, t, exposure.value);
      }
      if (clay) clay.reveal.value = rv;
      fog.near = n0; fog.far = f0;
      gl.toneMappingExposure = e0;
      setTimeOfDay(t0);
      if (sunIsUp) redrawShadow(-1);
    },
    lightenShadow() {
      if (weak || sun.shadow.mapSize.x <= 2048) return false;
      sun.shadow.mapSize.setScalar(2048);
      sun.shadow.map?.setSize(2048, 2048); // now, not at the next move of the sun (at night that is never)
      sun.shadow.needsUpdate = sunIsUp;
      return true;
    },
    setDoors(p) { if (doors?.update(p) && !weak) sun.shadow.needsUpdate = sunIsUp; },
    setInside(k) {
      if (k === insideK) return;
      insideK = k;
      applyLamps();
    },
    cullInterior(p, k) {
      grass?.update(p, performance.now() / 1000);
      if (words?.update(minutesOfLight(lastT), p)) sun.shadow.needsUpdate = true;
      if (lightmaps?.sunReady && sunMix < 1) {
        sunMix = Math.min(1, sunMix + 0.02);
        relight();
      }
      if (!interiorRoot) return;
      // from above (hero, descent) the roof hides every room
      interiorRoot.visible = k > 0 || p.y < ROOF_VIEW;
      const near = k > 0 || interiorBox.distanceToPoint(p) < SMALL_DIST;
      if (small.length && small[0].visible !== near) for (const o of small) o.visible = near;
      // furniture shadows only matter from inside (sun patches): outside they only cost draw calls
      const cast = !weak && k > 0;
      if (cast !== casting) {
        casting = cast;
        interiorRoot.traverse((o) => { if (o.userData.caster) o.castShadow = cast; });
        sun.shadow.needsUpdate = sunIsUp;
      }
    },
    loadInterior(gl, camera) {
      interior ??= (async () => {
        if (!gltf) return false;
        const [int, lamps] = await Promise.all([assets.loadGLTF(MODELS.interior), props?.loadLamps() ?? false, weak ? false : loadRooms()]);
        if (!int) return lamps;
        const r = int.scene;
        if (weak) simplifyForPhone(r);
        prepMeshes(r);
        // furniture shadows in the sun patches: desktop only (the shadow pass doubles the interior's draw calls)
        r.name = 'interior';
        r.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.userData.caster = o.castShadow;
          o.castShadow = false; // see cullInterior
          if (SMALL.test((o.material as Material).name)) small.push(o);
        });
        casting = false;
        prepMaterials(r, fixtures, true);
        applyLamps();
        props?.patch(r, true);
        patchHueSat(r);
        patchRooms(r, /water/i);
        if (!weak && !new URLSearchParams(location.search).has('nodetail')) addDetail(r);
        clay?.add(r);
        // compile the variant the composer renders (into a render target: no tone mapping, linear output);
        // compiling for the canvas left 8 programs to compile synchronously on the first frame (1.1 s hitch)
        const warmRT = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
        const prevRT = gl.getRenderTarget();
        gl.setRenderTarget(weak ? null : warmRT); // phones draw straight to the canvas (core/post.ts)
        const ready = gl.compileAsync(r, camera, scene);
        gl.setRenderTarget(prevRT);
        await ready;
        warmRT.dispose();
        await upload(texturesOf(r), gl);
        gltf.scene.add(r);
        r.updateMatrixWorld(true);
        interiorRoot = r;
        mirrorHide.push(r); // furniture behind glass is invisible in the rippled pool
        return true;
      })();
      return interior;
    },
  };

  setTimeOfDay(0);
  return villa;
}

function buildPlaceholder(): Group {
  const g = new Group();
  const stone = new MeshStandardMaterial({ color: '#ECE6DC', roughness: 0.85 });
  const bone = new MeshStandardMaterial({ color: '#F7F4EE', roughness: 0.7 });
  const dark = new MeshStandardMaterial({ color: '#1B1A18', roughness: 0.5 });
  const glass = new MeshStandardMaterial({ color: '#7fa2b8', roughness: 0.05, metalness: 0.6 });
  const water = new MeshStandardMaterial({ color: '#4fb3c8', roughness: 0.02, metalness: 0.1 });
  const grass = new MeshStandardMaterial({ color: '#b9b79a', roughness: 1 });

  const add = (geo: BoxGeometry | PlaneGeometry, mat: MeshStandardMaterial, x: number, y: number, z: number, rx = 0): Mesh => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  add(new PlaneGeometry(200, 200), grass, 0, 0, 0, -Math.PI / 2).castShadow = false;
  add(new BoxGeometry(16, 3, 7), bone, -2, 1.5, -2);          // ground floor
  add(new BoxGeometry(10, 3, 6), stone, -4, 4.5, -2.5);       // upper floor
  add(new BoxGeometry(18, 0.3, 9), dark, -2, 3.15, -2);       // roof slab
  add(new BoxGeometry(11, 0.3, 7), dark, -4, 6.15, -2.5);     // upper roof
  add(new BoxGeometry(12, 2.2, 0.1), glass, -2, 1.4, 1.55);   // glazing
  add(new BoxGeometry(8, 0.2, 5), stone, -2, 0.1, 5);         // terrace deck
  add(new BoxGeometry(4, 0.2, 6), stone, 10, 0.1, 1);         // pool coping
  const pool = add(new PlaneGeometry(10, 4), water, 9, 0.22, 3, -Math.PI / 2);
  pool.castShadow = false;
  pool.scale.set(1, 1, 1);
  return g;
}
