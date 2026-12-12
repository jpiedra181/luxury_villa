import { BufferGeometry, Group, Sphere, Matrix4, Mesh, Vector3, Box3, MathUtils, type Object3D, type Material, type BufferAttribute } from 'three';

/**
 * Doors the camera goes through. In exterior.glb they are joined with the rest of the house (one mesh per material), so
 * the triangles that lie inside each leaf's box (bounds of the Blender objects) are moved at load time to their own mesh:
 * same attributes and material (lightmap, probes, clay…), only the index is split. They open as the camera comes near, and close behind it.
 */
interface DoorDef {
  /** leaf bounds (closed), metres: min x y z, max x y z */
  box: [number, number, number, number, number, number];
  /** pivot: turns `angle` rad about the vertical line at [x, z] · slide: moves by [dx, dz] */
  pivot?: { at: [number, number]; angle: number };
  slide?: [number, number];
  /** camera distance (m) at which it starts to open; fully open at 45 % of it */
  reach: number;
}

const defs: DoorDef[] = [
  // front pivot door: turns inwards on its pin
  { box: [12.6, 0.23, 3.69, 13.93, 3.47, 3.89], pivot: { at: [13.72, 3.79], angle: -1.5 }, reach: 8 },
  // living glazing: the panel slides over its southern neighbour (morning way out, night way in)
  { box: [6.94, 0.2, -9.66, 7.0, 2.7, -7.65], slide: [0.07, 2.0], reach: 7 },
  // kitchen glazing: east panel (in) and west panel (out)
  { box: [4.62, 0.2, -2.74, 6.3, 2.7, -2.68], slide: [-1.66, 0.07], reach: 6.5 },
  { box: [-2.1, 0.2, -2.74, -0.42, 2.7, -2.68], slide: [1.66, 0.07], reach: 6.5 },
  // bedroom door
  { box: [11.3, 0.2, -6.73, 11.48, 2.56, -5.62], pivot: { at: [11.39, -5.64], angle: -1.45 }, reach: 4.6 },
  // upstairs: the west bedroom's door (into the room) and the folding glass panel to the balcony. Hinges on the east jamb (the lever
  // and latch are at the west edge); it stops at ~80°, 1 cm short of the shelves on the east wall and of the throw hanging off the bed
  { box: [-1.22, 3.2, 3.31, -0.1, 5.56, 3.5], pivot: { at: [-0.11, 3.33], angle: -1.4 }, reach: 4.2 },
  { box: [-0.65, 3.2, -0.9, 1.31, 5.7, -0.84], slide: [-1.88, 0.07], reach: 5 },
];
/** is the camera close enough for a door to start opening? (app.ts: where the visit waits for the furniture) */
export const nearDoor = (x: number, z: number): boolean => defs.some(({ box: b, reach }) => Math.hypot(x - (b[0] + b[3]) / 2, z - (b[2] + b[5]) / 2) < reach);
const MATERIALS = /wood|metal|^glass$/i;
const TOL = 0.015;

export interface Doors {
  /** camera position → leaves; true when something moved (shadow map) */
  update(camera: Vector3): boolean;
  /** the leaves' groups (skipped by the pool mirror) */
  leaves: Object3D[];
}

export function createDoors(root: Object3D): Doors {
  root.updateMatrixWorld(true);
  const boxes = defs.map(({ box: b }) => new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5])).expandByScalar(TOL));
  const leaves = defs.map(() => new Group());
  const v = new Vector3();
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh && !(o as Mesh & { isInstancedMesh?: boolean }).isInstancedMesh && MATERIALS.test((o.material as Material).name)) meshes.push(o);
  });
  // whole ↔ split geometry of the affected meshes: with every door shut the house is drawn whole (no extra draw calls)
  const swaps: { m: Mesh; whole: BufferGeometry; split: BufferGeometry }[] = [];
  for (const m of meshes) {
    const g = m.geometry as BufferGeometry;
    const index = g.index;
    if (!index) continue;
    const world = new Box3().setFromObject(m);
    const cand = boxes.map((b, i) => (b.intersectsBox(world) ? i : -1)).filter((i) => i >= 0);
    if (!cand.length) continue;
    const pos = g.attributes.position as BufferAttribute;
    // per vertex: which box it is in
    const own = new Int8Array(pos.count).fill(-1);
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
      for (const c of cand) if (boxes[c].containsPoint(v)) { own[k] = c; break; }
    }
    const keep: number[] = [];
    const split = new Map<number, number[]>();
    for (let k = 0; k < index.count; k += 3) {
      const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2);
      const d = own[a];
      let out = keep;
      if (d >= 0 && own[b] === d && own[c] === d) {
        out = split.get(d) ?? [];
        split.set(d, out);
      }
      out.push(a, b, c);
    }
    if (!split.size) continue;
    const make = (idx: number[]): BufferGeometry => {
      const n = new BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) n.setAttribute(k, a);
      n.setIndex(idx);
      n.boundingBox = g.boundingBox;
      n.boundingSphere = g.boundingSphere;
      return n;
    };
    for (const [d, idx] of split) {
      const leaf = new Mesh(make(idx), m.material);
      leaf.name = `door${d}`;
      leaf.castShadow = m.castShadow;
      leaf.receiveShadow = m.receiveShadow;
      m.matrixWorld.decompose(leaf.position, leaf.quaternion, leaf.scale);
      // tight bounds: the shared attributes cover the whole house
      const b = new Box3();
      for (const i of new Set(idx)) b.expandByPoint(v.fromBufferAttribute(pos, i));
      leaf.geometry.boundingBox = b;
      leaf.geometry.boundingSphere = b.getBoundingSphere(new Sphere());
      leaves[d].add(leaf);
    }
    swaps.push({ m, whole: g, split: make(keep) });
  }
  for (const l of leaves) { l.matrixAutoUpdate = false; l.visible = false; root.add(l); }

  const t = new Matrix4();
  const last = defs.map(() => 0);
  const mid = boxes.map((b) => b.getCenter(new Vector3()));
  let open = false;
  return {
    leaves,
    update(x) {
      let moved = false;
      defs.forEach((d, i) => {
        const k = 1 - MathUtils.smootherstep(Math.hypot(x.x - mid[i].x, x.z - mid[i].z), d.reach * 0.45, d.reach);
        if (Math.abs(k - last[i]) < 1e-4) return;
        last[i] = k;
        moved = true;
        const m = leaves[i].matrix;
        if (d.pivot) {
          const [px, pz] = d.pivot.at;
          m.makeTranslation(px, 0, pz).multiply(t.makeRotationY(d.pivot.angle * k));
          m.multiply(t.makeTranslation(-px, 0, -pz));
        } else if (d.slide) {
          // off its track first, then along (the lateral step avoids z-fighting with the next panel)
          const [dx, dz] = d.slide;
          const off = Math.min(1, k * 8);
          const alongX = Math.abs(dx) > Math.abs(dz);
          m.makeTranslation(dx * (alongX ? k : off), 0, dz * (alongX ? off : k));
        }
        leaves[i].updateMatrixWorld(true);
      });
      const now = last.some((k) => k > 0);
      if (now !== open) {
        open = now;
        for (const w of swaps) w.m.geometry = now ? w.split : w.whole;
        for (const l of leaves) l.visible = now;
      }
      return moved;
    },
  };
}
