import { MathUtils, type Vector3 } from 'three';

/**
 * How far inside the house a point is, for the exposure adaptation: 0 outdoors … 1 a step past the threshold. Union of the
 * rooms the camera goes through (metres, world; they overlap by more than the ramp so that going from room to room is flat).
 * Replaces the baked inside mask, which read the dining room (glass on two sides) as outdoors and stepped at shut doors.
 */
const ROOMS: [number, number, number, number, number][] = [ // x0, x1, z0, z1, ceiling
  [7.0, 11.4, -11.7, -2.0, 3.2],   // living room
  [7.0, 15.1, -4.5, 3.0, 3.2],     // hall
  [12.5, 14.1, 0.6, 3.8, 3.4],     // front door
  [-8.2, 9.0, -2.72, 5.2, 4.5],    // kitchen, second living room
  [-8.6, 9.0, 1.2, 6.75, 6.2],     // dining room (double height)
  [9.6, 15.15, -12.2, -4.2, 3.2],  // bedroom
  [-3.3, 3.3, 3.3, 9.6, 6.4],      // upstairs: bridge and lounge
  [-3.2, 1.6, -0.9, 3.5, 6.4],     // upstairs: west bedroom (the balcony is outdoors)
];
/** ramp (m) across a threshold: from outside to inside */
const OUT = -1.3;
const IN = 0.8;

export function insideFactor(p: Vector3): number {
  let d = -Infinity;
  for (const [x0, x1, z0, z1, top] of ROOMS) d = Math.max(d, Math.min(p.x - x0, x1 - p.x, p.z - z0, z1 - p.z, (top - p.y) * 2));
  return MathUtils.smoothstep(d, OUT, IN);
}
