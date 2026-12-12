/** `at` = the stop this key belongs to ('hero' or a stop id); keys without it are waypoints towards the next stop. */
export interface CamKey {
  at?: string;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  /** pointer parallax amplitude (1 = outdoors ±0.4 m; small indoors, 0 through doors) */
  par?: number;
  /** optional override for portrait screens (aspect < 1.2, see rail.ts); missing fields fall back to the key */
  portrait?: Partial<Pick<CamKey, 'pos' | 'target' | 'fov'>>;
}

// Authored against exterior.glb (three.js coords, recentered; plan: blender/scripts/interior_plan.py, sectioned).
// Orientation: north = -z, east = +x. Stops get the stop-space position of their id; waypoints are spaced between their
// stops by travelled distance + turned angle (rail.ts), so the speed stays even. Preview any key:
// `?debug&clay=1&cam=x,y,z,tx,ty,tz,fov&tod=t`. Collisions: scripts/collide.mjs.
// Tree trunks (x,z) to keep >= 3 m away: .110 (19.7,25.8) .111 (1.8,25.1) .112 (-11.7,12.8) .113 (-8.9,23) .114 (6.6,17)
// .115 (-11.8,-3) .116 (-21.5,3.8) .117 (-15.5,-17.6) .118 (20.7,-16.1) .119 (21.4,0.2) .120 (10.3,-18.5) .121 (-2.8,-25.7)
// .122 (22.7,-27) .123 (-22,-25.6) .124 (-23.2,-8.2) .125 (-22,25). West corridor between house and trees: x ≈ -16.5.
// Ways in and out (scene/doors.ts opens them): front pivot door x 12.6–13.6, z 3.8 · living glazing x 6.97, z -9.6…-7.7 ·
// kitchen glazing z -2.7, east panel x 4.6…6.3 (in), west panel x -2.1…-0.4 (out) · bedroom door x 11.4, z -6.7…-5.6.
// Upstairs (floor 3.2): stair x 5.5 → 1.0 along z 5.1…6.4 · bridge x -1.3…1.2 · west bedroom door x -1.2…-0.1, z 3.4 · folding glass to the
// balcony z -0.87 (panel x -0.65…1.31) · balcony rail z -2.8.
export const cameraKeys: CamKey[] = [
  // 06:40 hero — along the pool, against the light: the sun (content/heroView.ts) comes up behind the house, a white model
  { at: 'hero', pos: [-37, 7.5, -18], target: [0, 7.2, -8.6], fov: 36, portrait: { pos: [-37, 7.5, -18], target: [0, 6.2, -5] } },
  { pos: [-39, 11, -2], target: [-2, 4.2, -5], fov: 38 },            // out round the west side, over the fields
  { pos: [-36, 16.5, 18], target: [-1, 3, -1], fov: 40 },
  { pos: [-21, 18, 41], target: [0, 2.6, 1], fov: 41 },
  { pos: [-6.5, 10.5, 46], target: [0, 2.8, 4], fov: 42 },
  { pos: [-3, 3.6, 34], target: [0, 3, 5], fov: 43 },              // over the fence and in under the crowns of .111 and .113

  // 07:12 arrival — south elevation from the lawn, then along it to the front door
  { at: 'arrival', pos: [-3, 2.3, 21], target: [0, 3.3, 6], fov: 46, portrait: { target: [3.2, 3.5, 9.7], fov: 43 } },
  { pos: [1.6, 2.3, 17.4], target: [6, 2.6, 6], fov: 48 },
  { pos: [7.2, 2.75, 13.9], target: [12, 2.1, 5], fov: 51, par: 0.6 },
  { pos: [12.4, 1.85, 9.4], target: [13.3, 1.75, -0.5], fov: 55, par: 0.3 },
  { pos: [13.0, 1.66, 3.4], target: [12.4, 1.5, -3.5], fov: 60, par: 0 },      // through the pivot door
  { pos: [12.5, 1.64, 1.2], target: [10.4, 1.45, -5], fov: 62, par: 0.1 },     // hall
  { pos: [10.6, 1.62, -0.9], target: [10.8, 1.35, -8.5], fov: 60, par: 0.1 },  // between the bathroom and the powder room
  // east of the console wall, looking past its end at the room (aimed at the stop, the wall's end filled the left of the picture);
  // the turn to the coffee table comes with the room in view
  { pos: [10.72, 1.62, -4.0], target: [10.9, 1.3, -10.5], fov: 60, par: 0.1 },

  // 08:00 living — across the coffee table to the garden
  { at: 'living', pos: [9.9, 1.6, -6.6], target: [7.4, 1.0, -12.5], fov: 62, par: 0.25 },
  { pos: [8.9, 1.62, -7.9], target: [1.0, 1.5, -8.6], fov: 60, par: 0.1 },
  { pos: [6.95, 1.68, -8.3], target: [0.5, 1.6, -6.6], fov: 58, par: 0 },      // out through the sliding glass
  { pos: [5.5, 1.72, -6.4], target: [3.2, 1.55, 0.5], fov: 59, par: 0.1 },     // along the porch, behind the fins
  { pos: [4.95, 1.68, -3.0], target: [4.2, 1.45, 4.5], fov: 61, par: 0 },      // in through the kitchen's east panel
  { pos: [4.75, 1.63, -0.5], target: [0.2, 1.3, 2.4], fov: 62, par: 0.1 },

  // 10:30 kitchen — island on the right, counter on the left; turned 7° towards the glazing (2026-11-30): the fridge from a third of the
  // picture to an edge, and the garden through the window in its place
  { at: 'kitchen', pos: [3.6, 1.6, 0.4], target: [-4.7, 1.2, -2.62], fov: 62, par: 0.2 },
  { pos: [0.9, 1.62, 0.28], target: [-6, 1.3, -1.6], fov: 62, par: 0.1 },
  { pos: [-0.75, 1.62, -0.5], target: [-4, 1.35, -7.5], fov: 62, par: 0.1 },   // round the end of the island
  { pos: [-1.2, 1.68, -2.75], target: [-0.8, 1.45, -10], fov: 60, par: 0 },    // out through the west panel
  { pos: [-1.8, 1.95, -6], target: [1.5, 1.5, -14], fov: 58, par: 0.4 },
  { pos: [-4, 2.2, -12.8], target: [6, 1.6, -11], fov: 58 },                   // backwards over the water, the house coming round

  // 13:00 pool — the original author's angle. The only time the day crosses the water
  { at: 'pool', pos: [-8.4, 1.7, -19.2], target: [0.9, 1.4, -7.5], fov: 60 },
  { pos: [-4.2, 1.65, -17.4], target: [5, 1.2, -10.8], fov: 56 },

  // 17:45 terrace — table set under the porch
  { at: 'terrace', pos: [-1, 1.6, -14], target: [9, 1, -12], fov: 50 },
  { pos: [-1.8, 1.72, -7.6], target: [-1.1, 1.5, 0], fov: 56, par: 0.3 },     // back to the house
  { pos: [-1.25, 1.66, -2.75], target: [1, 1.5, 1.5], fov: 60, par: 0 },       // in through the kitchen's west panel
  // the kitchen aisle → the gap by the tall unit (x 4.05; the potted plant that stood at x 3.0 is out of the model since villa_v06) → the corridor → the opening to the dining room
  // (x 3.75…6.0, z 3.5). Rule for every threshold: the lens is already on what lies beyond before it gets there, it crosses in the
  // middle with both jambs as thin strips, on a longer lens (a 62° lens half a metre from a cabinet is half a screen of cabinet)
  { pos: [0.8, 1.62, 0.2], target: [5, 1.5, -0.3], fov: 60, par: 0 },           // along the aisle, the fridge (z 1.0) kept at the edge
  { pos: [2.3, 1.62, 0.3], target: [4.6, 1.5, 1.5], fov: 58, par: 0 },          // past it: the ovens, the tall unit, the dining room beyond
  { pos: [3.2, 1.62, 1.3], target: [4.0, 1.55, 3.5], fov: 54, par: 0 },         // the gap: the unit and the painting wall, a strip each side
  { pos: [3.75, 1.62, 2.05], target: [5.4, 1.8, 4.6], fov: 54, par: 0 },
  { pos: [4.5, 1.62, 3.0], target: [7.5, 2.2, 5.8], fov: 56, par: 0 },          // the opening: the double height, the plant by the east window
  { pos: [5.1, 1.62, 3.85], target: [8.2, 2.4, 6.0], fov: 58, par: 0 },
  { pos: [6.2, 1.66, 4.6], target: [3.4, 3.2, 5.9], fov: 60, par: 0 },          // at the foot of the stair, already looking up it
  { pos: [4.4, 2.5, 5.75], target: [0, 4.1, 5.7], fov: 62, par: 0 },           // up the steps
  { pos: [2.4, 3.95, 5.75], target: [-1.5, 4.7, 5.4], fov: 62, par: 0 },
  { pos: [0.75, 4.8, 5.6], target: [-1.2, 4.6, 1], fov: 60, par: 0 },          // the bridge over the dining room
  // the west bedroom's door: its leaf rests open at x -0.3 (z 2.25…3.33). Through the middle of what is left (x -0.75), looking
  // away from it, at the bed and the paintings; the turn to the balcony comes once the leaf is behind
  { pos: [-0.4, 4.8, 4.4], target: [-1.5, 4.45, 0], fov: 56, par: 0 },
  { pos: [-0.75, 4.8, 3.4], target: [-1.9, 4.35, -1], fov: 54, par: 0 },
  { pos: [-0.86, 4.8, 2.45], target: [-1.6, 4.4, -2], fov: 56, par: 0 },
  { pos: [-0.25, 4.8, 1.25], target: [0, 4.6, -4], fov: 60, par: 0 },          // over the foot of the bed
  { pos: [0.1, 4.82, -0.87], target: [-1, 4.7, -6], fov: 60, par: 0 },         // out through the folding glass

  // 19:20 golden — on the balcony, into the sun, the roofs below
  { at: 'golden', pos: [3.5, 4.85, -2.1], target: [-10, 4.2, -7.5], fov: 55, par: 0.3 },
  { pos: [-3.5, 6, -11], target: [-9, 2.4, -2], fov: 48 },           // over the rail and down to the water, turning to the lit house
  { pos: [-10, 3.5, -14], target: [0, 1.5, -8], fov: 48 },           // over the water, east of tree .117

  // 21:40 night — elevated pull-back
  { at: 'night', pos: [-12, 8, -27], target: [2, 1.5, -4], fov: 45 },
  { pos: [-5, 4.4, -17.5], target: [6, 1.5, -6.5], fov: 48 },
  { pos: [1.2, 2.2, -10], target: [8.5, 1.5, -6.8], fov: 54, par: 0.5 },
  { pos: [4.2, 1.85, -8.35], target: [11, 1.4, -6.8], fov: 58, par: 0.1 },     // gap between the fins
  { pos: [6.95, 1.7, -8.1], target: [12, 1.35, -5.9], fov: 60, par: 0 },       // in through the living glazing
  { pos: [9.6, 1.64, -6.5], target: [13.2, 1.3, -6.2], fov: 62, par: 0.1 },
  { pos: [11.4, 1.63, -6.2], target: [13.4, 1.1, -7.8], fov: 62, par: 0 },     // through the bedroom door

  // 22:30 bedroom — the last lamp; the closing form follows on this stop
  { at: 'bedroom', pos: [12.3, 1.65, -6.75], target: [13.2, 0.6, -9.8], fov: 62, par: 0.15 },
];
