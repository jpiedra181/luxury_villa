// The rooms of the living plan, in metres on the scene's ground plane (x east, z south). `y` = the level the sun is measured at
// (default: whatever is seen from above under the 1.3 m cut: floor and furniture). `stop` = the tour stop it leads to.
// Drawn over blender/previews/h4/plan_draw.png; areas check against the copy (living 34 m², bedroom 25 m², terrace 120 m²).
const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
export const ROOMS = [
  { id: 'arrival', stop: 0, kind: 'garden', poly: rect(-8.6, 10.7, 9.2, 13.3) },
  { id: 'living', stop: 1, kind: 'room', poly: rect(7.1, -11.7, 11.25, -2.9) },
  { id: 'kitchen', stop: 2, kind: 'room', poly: rect(-2.85, -2.65, 6.9, 3.3) },
  { id: 'pool', stop: 3, kind: 'water', poly: rect(-18.2, -16.1, 1.9, -7.25) },
  { id: 'terrace', stop: 4, kind: 'open', poly: [-9, -7, 3.7, -7, 3.7, -17.8, 6.9, -17.8, 6.9, -2.9, -2.8, -2.9, -2.8, -3.75, -9, -3.75] },
  { id: 'golden', stop: 5, kind: 'above', y: 3.3, poly: rect(-3.1, -2.65, 6.8, -1.0) },
  { id: 'bedroom', stop: 7, kind: 'room', poly: rect(11.45, -12.6, 15.1, -5.45) },
  // on the plan, not on the tour
  { id: 'dining', stop: null, kind: 'room', poly: rect(-8.7, 3.55, 9, 6.6) },
  { id: 'lounge', stop: null, kind: 'room', poly: rect(-8.2, -3.5, -2.95, 3.3) },
];
export const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
export const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
