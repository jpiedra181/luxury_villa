import { cameraKeys } from '../content/camera';
import { isMinimal } from '../core/device';
import {
  BufferAttribute, BufferGeometry, Color, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  Quaternion, Vector2, Vector3, type Material,
} from 'three';

/**
 * Surroundings of the plot (it used to float in the void): a large ground with a hole the exact size of the plot's
 * terrain, shaded as a dry Mediterranean patchwork of fields (procedural, world space), hedgerow trees along the
 * field borders reusing the plot's own tree meshes (instanced, varied in proportion and leaf tint) and rows of
 * procedural cypresses. Everything fades into the fog / sky-dome horizon.
 * The field grid (angle, size) is shared by the shader and the tree placement so trees sit on the borders.
 * Relief ("hillside"): polar grid whose ring 0 is the plot rectangle (exact fit, no overlap); flat next to the plot,
 * rolling hills outwards, rising to the north (behind the house), opening to the south. `groundHeight` is shared by
 * the mesh and the tree placement.
 */
const PLOT = { x: 25.1, z: 28.5, y: 0.195 };       // Terrain.004 bounds (three.js), top at 0.2
const GROUND_HALF = 620;                            // beyond camera.far (500): the edge is never seen
const FIELD = 38;                                   // m, field size
const ANGLE = (20 * Math.PI) / 180;                 // field grid rotation
const TREE_RING = [34, 190];                        // m from the plot centre
const TREES = { desktop: 46, weak: 10, minimal: 6 };
const CYPRESS_ROWS = { desktop: 9, weak: 3, minimal: 2 };       // rows of 4–7 cypresses along field borders
/** keep trees out of the intro flight (hero → descent → first stop), horizontal clearance in m */
const CLEAR = 16;
const FLIGHT = cameraKeys.slice(0, cameraKeys.findIndex((k) => k.at === 'arrival') + 1).map((k) => [k.pos[0], k.pos[2]] as const);
function nearFlight(x: number, z: number): boolean {
  for (let i = 0; i < FLIGHT.length - 1; i++) {
    const [ax, az] = FLIGHT[i], [bx, bz] = FLIGHT[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - ax - t * dx, z - az - t * dz) < CLEAR) return true;
  }
  return false;
}

const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash2 = (x: number, z: number): number => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
const fbm = (x: number, z: number): number => vnoise(x, z) * 0.6 + vnoise(x * 2.1 + 5, z * 2.1 + 3) * 0.3 + vnoise(x * 4.3 + 11, z * 4.3 + 7) * 0.1;
/** terrain height above the plot level (m): flat up to ~70 m, hills beyond, higher to the north (−z) */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const far = smooth(70, 420, r), near = smooth(45, 140, r);
  return far * (30 * (0.35 + 0.65 * fbm(x / 170, z / 170)) - z * 0.07) + near * 4 * (fbm(x / 45 + 20, z / 45 - 8) - 0.4);
}

const PARS_V = /* glsl */ `
varying vec2 vGround;
`;
const VERT = /* glsl */ `
	vGround = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;
`;
const PARS_F = /* glsl */ `
varying vec2 vGround;
uniform vec3 uDry; uniform vec3 uOlive; uniform vec3 uSoil; uniform vec3 uGreen;
float gHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float gNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( gHash( i ), gHash( i + vec2( 1, 0 ) ), f.x ), mix( gHash( i + vec2( 0, 1 ) ), gHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
`;
const MAP = /* glsl */ `
	{
		const float CA = ${Math.cos(ANGLE).toFixed(6)}, SA = ${Math.sin(ANGLE).toFixed(6)};
		vec2 w = vGround;
		vec2 g = vec2( CA * w.x + SA * w.y, -SA * w.x + CA * w.y ) / ${FIELD.toFixed(1)};
		g += ( vec2( gNoise( w * 0.05 ), gNoise( w * 0.05 + 9.1 ) ) - 0.5 ) * 0.12;   // wobbly borders
		vec2 cell = floor( g );
		float h = gHash( cell );
		vec3 c = h < 0.5 ? uDry : h < 0.8 ? uOlive : h < 0.93 ? uSoil : uGreen;
		// furrows in ploughed fields, rows in olive groves
		vec2 fl = fract( g );
		float rows = 0.5 + 0.5 * sin( fl.x * ${FIELD.toFixed(1)} * 1.6 );
		c *= h >= 0.8 && h < 0.93 ? 0.88 + 0.12 * rows : h >= 0.5 && h < 0.8 ? 0.9 + 0.1 * smoothstep( 0.3, 0.9, rows ) : 1.0;
		// field margins (dry verge)
		vec2 e = min( fl, 1.0 - fl );
		c = mix( uDry * 1.08, c, smoothstep( 0.0, 0.04, min( e.x, e.y ) ) );
		c *= 0.86 + 0.22 * gNoise( w * 0.09 + 3.0 );
		c *= 0.93 + 0.14 * gNoise( w * 0.7 );
		diffuseColor.rgb *= c;
	}
`;

/** Ground + hedgerow trees. `source` = loaded glTF scene (tree meshes are taken from it). */
export function createLandscape(source: Object3D | null, weak: boolean): Object3D {
  const root = new Object3D();
  root.name = 'landscape';

  // ground: polar grid from the plot rectangle (ring 0) out to GROUND_HALF, displaced by groundHeight
  const geo = groundGeometry();
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    uDry: { value: new Color('#b0a274') }, uOlive: { value: new Color('#7e7a4c') },
    uSoil: { value: new Color('#a48a66') }, uGreen: { value: new Color('#6f7a44') },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PARS_V)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS_F)
      .replace('#include <map_fragment>', MAP);
  };
  mat.customProgramCacheKey = () => 'villa-ground-v1';
  const ground = new Mesh(geo, mat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  root.add(ground);

  if (source) root.add(...hedgerows(source, isMinimal() ? TREES.minimal : weak ? TREES.weak : TREES.desktop));
  root.add(cypresses(isMinimal() ? CYPRESS_ROWS.minimal : weak ? CYPRESS_ROWS.weak : CYPRESS_ROWS.desktop));
  return root;
}

function groundGeometry(): BufferGeometry {
  const SEG = 192, RINGS = 48;
  // angles: uniform + the 4 plot corners, so ring 0 follows the rectangle exactly
  const ca = Math.atan2(PLOT.z, PLOT.x);
  const angles = [...Array.from({ length: SEG }, (_, i) => (i / SEG) * Math.PI * 2), ca, Math.PI - ca, Math.PI + ca, 2 * Math.PI - ca]
    .sort((x, y) => x - y);
  const n = angles.length;
  const pos = new Float32Array(n * (RINGS + 1) * 3);
  angles.forEach((a, i) => {
    const c = Math.cos(a), s = Math.sin(a);
    const r0 = Math.min(PLOT.x / Math.max(Math.abs(c), 1e-6), PLOT.z / Math.max(Math.abs(s), 1e-6));
    for (let k = 0; k <= RINGS; k++) {
      const r = r0 + (GROUND_HALF - r0) * Math.pow(k / RINGS, 2);   // dense near the plot
      const x = c * r, z = s * r;
      const o = (k * n + i) * 3;
      pos[o] = x; pos[o + 1] = PLOT.y + (k ? groundHeight(x, z) : 0); pos[o + 2] = z;
    }
  });
  const idx: number[] = [];
  for (let k = 0; k < RINGS; k++) for (let i = 0; i < n; i++) {
    const a = k * n + i, b = k * n + ((i + 1) % n), c = a + n, d = b + n;
    idx.push(a, b, c, b, d, c);   // normals up (angle grows counter-clockwise in x/z)
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Mediterranean cypresses: one low-poly flame-shaped lathe (unit height), instanced in rows along field borders. */
function cypresses(rows: number): InstancedMesh {
  const prof: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = t === 0 || t === 1 ? 0 : 0.11 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.8) * (1 - 0.35 * t);
    prof.push(new Vector2(r, t));
  }
  const geo = new LatheGeometry(prof, 9);
  // break the lathe symmetry: lumpy foliage
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.16 * Math.sin(a * 3 + y * 23) + 0.1 * Math.sin(a * 7 - y * 41);
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({ color: '#2c3a24', roughness: 1, metalness: 0 });
  mat.name = 'cypress';
  const rand = mulberry32(21);
  const ca = Math.cos(ANGLE), sa = Math.sin(ANGLE);
  const out: Matrix4[] = [];
  const q = new Quaternion(), up = new Vector3(0, 1, 0);
  let guard = 0;
  for (let row = 0; row < rows && guard++ < 400;) {
    // a field border in grid space: (i, j + u) or (i + u, j)
    const r = 55 + 170 * Math.pow(rand(), 1.3), a = rand() * Math.PI * 2;
    const wx = Math.cos(a) * r, wz = Math.sin(a) * r;
    const gi = Math.round((ca * wx + sa * wz) / FIELD), gj = Math.round((-sa * wx + ca * wz) / FIELD);
    const alongX = rand() < 0.5;
    const count = 4 + Math.floor(rand() * 4);
    const pts: [number, number][] = [];
    for (let c = 0; c < count; c++) {
      const u = 0.2 + c * (6 / FIELD);   // 6 m apart
      const gx = alongX ? gi + u : gi, gz = alongX ? gj : gj + u;
      pts.push([(ca * gx - sa * gz) * FIELD, (sa * gx + ca * gz) * FIELD]);
    }
    if (pts.some(([x, z]) => (Math.abs(x) < PLOT.x + 6 && Math.abs(z) < PLOT.z + 6) || nearFlight(x, z))) continue;
    for (const [x, z] of pts) {
      const h = 11 + rand() * 7;
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      const w = h * (0.9 + rand() * 0.25);
      out.push(new Matrix4().compose(new Vector3(x, PLOT.y + groundHeight(x, z) - 0.3, z), q, new Vector3(w, h, w)));
    }
    row++;
  }
  const im = new InstancedMesh(geo, mat, out.length);
  out.forEach((m, i) => im.setMatrixAt(i, m));
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  im.name = 'hedgerow-cypress';   // skipped by the water mirror like the other landscape trees
  return im;
}

/** leaf tints per hedgerow tree: as authored, darker holm-oak green, silvery olive, dry yellow-green */
const TINTS = [new Color(1, 1, 1), new Color(0.72, 0.8, 0.66), new Color(0.92, 1.0, 0.9), new Color(1.12, 1.04, 0.72)];

/** Trees along field borders: every InstancedMesh of the plot's tree (bark + leaves share instance transforms). */
function hedgerows(source: Object3D, count: number): InstancedMesh[] {
  const parts: InstancedMesh[] = [];
  source.traverse((o) => {
    if (o instanceof InstancedMesh && /bark/i.test((o.material as Material).name)) parts.push(o);
  });
  const bark = parts.sort((a, b) => b.count - a.count)[0];
  if (!bark) return [];
  const m0 = new Matrix4(), m1 = new Matrix4();
  bark.getMatrixAt(0, m0);
  const tree: InstancedMesh[] = [];
  source.traverse((o) => {
    if (!(o instanceof InstancedMesh) || o.count !== bark.count) return;
    o.getMatrixAt(0, m1);
    if (m1.equals(m0)) tree.push(o);   // bark + its leaves
  });
  // world transform of tree 0 (authored scale/orientation) -> placed copies in world space
  source.updateMatrixWorld(true);
  const wt0 = bark.matrixWorld.clone().multiply(m0);
  const pos = new Vector3(), q = new Quaternion(), sc = new Vector3();
  wt0.decompose(pos, q, sc);
  const rand = mulberry32(7);
  const ca = Math.cos(ANGLE), sa = Math.sin(ANGLE);
  const out: Matrix4[] = [];
  const tints: Color[] = [];
  let guard = 0;
  while (out.length < count && guard++ < 5000) {
    // a point on a field border: grid coords (i + u, j) or (i, j + u)
    const r = TREE_RING[0] + (TREE_RING[1] - TREE_RING[0]) * Math.pow(rand(), 1.6);
    const a = rand() * Math.PI * 2;
    const wx = Math.cos(a) * r, wz = Math.sin(a) * r;
    let gx = (ca * wx + sa * wz) / FIELD;
    let gz = (-sa * wx + ca * wz) / FIELD;
    if (rand() < 0.5) gx = Math.round(gx); else gz = Math.round(gz);
    const x = (ca * gx - sa * gz) * FIELD + (rand() - 0.5) * 2;
    const z = (sa * gx + ca * gz) * FIELD + (rand() - 0.5) * 2;
    if ((Math.abs(x) < PLOT.x + 5 && Math.abs(z) < PLOT.z + 5) || nearFlight(x, z)) continue;
    // variety from one model: size, proportion (tall/narrow ↔ low/wide, in world axes), slight lean, leaf tint
    const k = 0.7 + rand() * 0.45;
    const tall = 0.8 + rand() * 0.5, wide = 1.25 - (tall - 0.8) * 0.6 + (rand() - 0.5) * 0.15;
    const spin = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rand() * Math.PI * 2);
    const lean = new Quaternion().setFromAxisAngle(new Vector3(rand() - 0.5, 0, rand() - 0.5).normalize(), (rand() - 0.5) * 0.12);
    // T · lean · spin · S(world proportions) · Q(authored orientation) · S(authored scale · k)
    out.push(new Matrix4().makeTranslation(x, pos.y + groundHeight(x, z), z)
      .multiply(new Matrix4().makeRotationFromQuaternion(lean.multiply(spin)))
      .multiply(new Matrix4().makeScale(wide, tall, wide))
      .multiply(new Matrix4().makeRotationFromQuaternion(q))
      .multiply(new Matrix4().makeScale(sc.x * k, sc.y * k, sc.z * k)));
    tints.push(TINTS[Math.floor(rand() * TINTS.length)]);
  }
  const wt0Inv = wt0.clone().invert();
  return tree.map((src) => {
    // part offset relative to tree 0, in tree-0 space: worldPart0 = wt0 * rel
    src.getMatrixAt(0, m1);
    const wSrc = src.matrixWorld.clone();
    const rel = wt0Inv.clone().multiply(wSrc.clone().multiply(m1));
    const im = new InstancedMesh((src.userData.far as BufferGeometry | undefined) ?? src.geometry, src.material, out.length);
    im.matrix.copy(wSrc); im.matrixAutoUpdate = false;
    const inv = wSrc.clone().invert();
    out.forEach((m, i) => im.setMatrixAt(i, inv.clone().multiply(m).multiply(rel)));
    im.instanceMatrix.needsUpdate = true;
    if (!/bark/i.test((src.material as Material).name)) tints.forEach((c, i) => im.setColorAt(i, c));
    im.computeBoundingSphere();
    im.castShadow = false; im.receiveShadow = false;
    im.name = 'hedgerow-' + (src.material as Material).name;
    return im;
  });
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
