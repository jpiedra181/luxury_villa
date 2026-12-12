import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  Sphere, Vector3, type Material,
} from 'three';

/**
 * Real blades on the lawn and on the grass strips of the paving, only around the camera: the "Grass" surfaces are sampled once
 * (clumps of four curved blades, DENSITY per m²), binned in CELL × CELL m chunks, and a chunk is drawn while it is within REACH.
 * Blades stand on the painted lawn and take its colours; they shrink into it towards REACH, so nothing pops.
 */
const DENSITY = 60;
const CELL = 7;
const REACH = 19;
const HEIGHT = 0.062;

function clump(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const SEG = 2;
  for (let b = 0; b < 4; b++) {
    const a = (b / 4) * Math.PI * 2 + b * 0.7, r = 0.035 + 0.02 * (b % 2);
    const bx = Math.cos(a * 1.7) * r, bz = Math.sin(a * 1.7) * r, dx = Math.cos(a), dz = Math.sin(a);
    const h = HEIGHT * (0.7 + 0.18 * b), lean = 0.02 + 0.012 * b, w = 0.0066;
    const base = pos.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, l = lean * t * t, ww = w * (1 - t * 0.85);
      for (const side of [-1, 1]) {
        pos.push(bx + dx * l - dz * ww * side, h * t, bz + dz * l + dx * ww * side);
        nor.push(dx * 0.25, 1, dz * 0.25);
        col.push(t, 0, 0);
      }
    }
    for (let s = 0; s < SEG; s++) { const k = base + s * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aTip', new BufferAttribute(new Float32Array(col.filter((_, i) => i % 3 === 0)), 1));
  g.setIndex(idx);
  return g;
}

export interface Grass { group: Group; material: MeshStandardMaterial; update(camera: Vector3, time: number): void }

export function createGrass(root: Object3D): Grass | null {
  const meshes: Mesh[] = [];
  root.traverse((o) => { if (o instanceof Mesh && /^grass$/i.test((o.material as Material).name)) meshes.push(o); });
  if (!meshes.length) return null;
  const uniforms = { uTime: { value: 0 }, uCam: { value: new Vector3() } };
  const mat = new MeshStandardMaterial({ name: 'Grass blades', color: '#ffffff', roughness: 0.85, metalness: 0, side: DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uGrassTime: uniforms.uTime, uGrassCam: uniforms.uCam });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTip;\nuniform float uGrassTime; uniform vec3 uGrassCam;\nvarying float vTip;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	{
		vTip = aTip;
		vec3 gw = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
		float gd = distance( gw, uGrassCam );
		transformed *= 1.0 - smoothstep( ${(REACH * 0.55).toFixed(1)}, ${(REACH * 0.97).toFixed(1)}, gd );
		// breeze: slow gusts travelling over the lawn
		float g = sin( gw.x * 0.7 + gw.z * 0.5 + uGrassTime * 1.3 ) * 0.6 + sin( gw.x * 2.3 - gw.z * 1.7 + uGrassTime * 2.9 ) * 0.4;
		transformed.x += aTip * aTip * g * 0.012;
	}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTip;')
      // lit like the lawn it stands on, whichever face is seen (a flipped normal turned half the blades black)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n	normal = normalize( vNormal );\n	nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n	diffuseColor.rgb *= mix( 0.72, 1.3, vTip );');
  };
  mat.customProgramCacheKey = () => 'grass-blades-2';

  // area-weighted samples of every upward triangle
  const bins = new Map<string, { m: Matrix4[]; c: Color[] }>();
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), p = new Vector3(), e1 = new Vector3(), e2 = new Vector3();
  const tint = new Color(), dummy = new Object3D();
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  root.updateMatrixWorld(true);
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, ix = g.index;
    const count = ix ? ix.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const at = (v: Vector3, k: number): Vector3 => v.fromBufferAttribute(pos, ix ? ix.getX(k) : k).applyMatrix4(m.matrixWorld);
      at(a, i); at(b, i + 1); at(c, i + 2);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      const area = n.length() / 2;
      if (area < 1e-5 || n.y / (2 * area) < 0.6 || a.y > 2.5) continue; // the green roofs stay painted
      let k = area * DENSITY;
      k = Math.floor(k) + (rnd() < k % 1 ? 1 : 0);
      for (let j = 0; j < k; j++) {
        let u = rnd(), v = rnd();
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        p.copy(a).addScaledVector(e1, u).addScaledVector(e2, v);
        dummy.position.copy(p);
        dummy.rotation.set((rnd() - 0.5) * 0.35, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.35);
        dummy.scale.setScalar(0.75 + rnd() * 0.6);
        dummy.updateMatrix();
        const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
        let bin = bins.get(key);
        if (!bin) bins.set(key, (bin = { m: [], c: [] }));
        bin.m.push(dummy.matrix.clone());
        // patches of the lawn: warmer / drier here and there
        const dry = 0.5 + 0.5 * Math.sin(p.x * 0.55 + Math.sin(p.z * 0.4) * 2) * Math.sin(p.z * 0.6 + 1.3);
        bin.c.push(tint.setRGB(0.19 + 0.09 * dry + rnd() * 0.04, 0.245 + 0.04 * dry + rnd() * 0.05, 0.045 + rnd() * 0.015).clone());
      }
    }
  }
  const geo = clump();
  const group = new Group();
  group.name = 'grass-blades';
  const chunks: { mesh: InstancedMesh; x: number; z: number }[] = [];
  for (const [key, bin] of bins) {
    const [cx, cz] = key.split(',').map((v) => (Number(v) + 0.5) * CELL);
    const im = new InstancedMesh(geo, mat, bin.m.length);
    bin.m.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.instanceColor = new InstancedBufferAttribute(new Float32Array(bin.c.flatMap((q) => [q.r, q.g, q.b])), 3);
    im.boundingSphere = new Sphere(new Vector3(cx, 0.3, cz), CELL);
    im.castShadow = false;
    im.receiveShadow = true;
    im.visible = false;
    group.add(im);
    chunks.push({ mesh: im, x: cx, z: cz });
  }
  let warm = 3; // first frames (under the loader): every chunk drawn once, so its buffers are on the GPU before it is needed
  return {
    group, material: mat,
    update(camera, time) {
      uniforms.uTime.value = time;
      uniforms.uCam.value.copy(camera);
      if (warm > 0) { warm--; for (const ch of chunks) { ch.mesh.visible = true; ch.mesh.frustumCulled = warm === 0; } return; }
      for (const ch of chunks) ch.mesh.visible = camera.y < REACH && Math.hypot(ch.x - camera.x, ch.z - camera.z, camera.y) < REACH + CELL * 0.5;
    },
  };
}
