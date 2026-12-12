/**
 * The making-of page (/making-of/, /es/como-esta-hecho/): a plain document page written at build time (src/making/page.ts, vite.config.ts).
 * Its copy lives here and in making.es.ts and never reaches the tour's bundle. `**…**` marks strong text. Pictures are names in
 * public/making/ (AVIF + JPEG); the ones that show the interface have a Spanish twin (`-es`).
 * Figures: the ones of the site (measured in the model) and the load times of docs/lanzamiento/PUBLICAR.md. Change one only with its measure.
 */
export interface Fig { src: string; alt: string; cap?: string }
export type Block =
  | { h2: string } | { h3: string } | { lead: string } | { p: string } | { say: string }
  | { fig: Fig } | { pair: [Fig, Fig]; cap: string } | { phones: Fig[]; cap: string }
  | { list: string[] }
  /** the sum of the light: [term, what it is multiplied by] per line */
  | { sum: [string, string][] }
  | { table: { caption: string; head: string[]; rows: [string, string, string, string][] } };
export interface Chapter { hour: string; label: string; blocks: Block[] }
export interface Making {
  /** where the page lives, and the home of its language */
  path: string; home: string;
  title: string; description: string;
  eyebrow: string; h1: string; sub: string;
  nav: { home: string; lang: string; see: string };
  film: { src: string; poster: string; label: string; cap: string };
  facts: { label: string; value: string; note: string }[];
  chapters: Chapter[];
  end: { title: string; go: string; by: string };
}

export const makingEn: Making = {
  path: '/making-of/', home: '/',
  title: 'How it’s made — Villa Meridiana',
  description: 'The making of Villa Meridiana: a house you visit from first sun to last lamp, in a browser. One live sun, three baked maps and nothing drawn by hand.',
  eyebrow: 'Villa Meridiana · How it’s made',
  h1: 'How to sell a day.',
  sub: 'One house, one sun, and nothing drawn by hand.',
  nav: { home: 'Villa Meridiana, back to the house', lang: 'Language', see: 'See the house' },
  film: {
    src: 'film', poster: 'poster', label: 'The film of the site, 37 seconds, no sound',
    cap: '37 seconds, recorded in real time from the site itself. No sound, no render farm: this is what the browser draws.',
  },
  facts: [
    { label: 'Model', value: '1.8 M', note: 'triangles, one house' },
    { label: 'Light', value: '3 + 1', note: 'baked maps and a live sun' },
    { label: 'Plan', value: '79', note: 'instants of sun, ray-traced' },
    { label: 'Finishes', value: '9', note: 'none of them baked twice' },
    { label: 'Weight', value: '5.6 MB', note: 'on a phone · 11.6 MB on a desktop' },
  ],
  chapters: [
    {
      hour: '06:40', label: 'The idea',
      blocks: [
        { h2: 'Property sites sell square metres. Nobody lives in a square metre.' },
        { lead: 'What you live in is the light. So that is what’s for sale here: one day, from first sun to last lamp. The house comes with it.' },
        { p: 'Villa Meridiana is a guided walk through a house, one day pressed into one scroll. Every stop is an hour: 07:12 at the front door, 13:00 by the pool, 22:30 in the bedroom. And the hour is the only control that matters. There is a sundial at the foot of the screen. Take the sun in your hand and the whole house relights, wherever you are standing.' },
        { p: 'It is a concept, made to show developers and agencies how a house gets sold before the first brick is laid.' },
        { fig: { src: 'hero', alt: 'The cover: an enormous sun rising behind a white model of the villa, with the line “For sale: one day. The house comes with it.”', cap: 'The cover. The house starts as a clay model at dawn and takes its materials as you walk down to it.' } },
      ],
    },
    {
      hour: '13:00', label: 'Three things you can only do here',
      blocks: [
        { h2: 'The sun is a button.' },
        { p: 'The sundial is the navigation, the clock and the light switch, in one gesture. It also answers what a buyer actually asks: the amber band on its horizon is the hours of direct sun in the room you are in. Measured, not promised.' },
        {
          pair: [
            { src: 'sun-a', alt: 'The pool at 14:56: blue sky, hard shadows, turquoise water.' },
            { src: 'sun-b', alt: 'The same view at 20:11: pink dusk, the lamps coming on, the pool glowing.' },
          ],
          cap: 'Same place, same point of the scroll. 14:56 and 20:11. Any minute in between exists too.',
        },
        { h3: 'A plan that draws itself, and tells the truth.' },
        { p: 'Between two stops a floor plan appears in the corner, with the walk ahead in dots and the shadow of the house at the hour on the dial. Open it and each room says how many hours of sun it gets.' },
        { p: 'Nobody drew it. The plan is cut from the 3D scene at 1.30 m, and the shadows are **79 instants of the day ray-traced against the same geometry you are looking at**: one ray per 5 cm of floor, glass lets the light through, leaves let half of it.' },
        { say: '“Worked out by the shadows of the house, not by a salesman.”' },
        { fig: { src: 'plan', alt: 'The plan open at the terrace: the house in white lines, the shadow of a tree across the pool at 16:30, and “10 h 20 of sun”.', cap: 'The plan at 16:30, dragged there with the sun. The bars on the right are the hours of direct sun of each room.' } },
        { h3: 'Materials, painted by the light.' },
        { p: 'Wood, stone and floor each come in three finishes. You don’t pick them from a menu: the new finish arrives from the side the sun is on, as a sheet of light that sweeps the floor and runs down the walls facing it. At night it opens in a circle from the nearest garden lamp.' },
        { p: 'Then the button offers the obvious next thing: **watch it all day.** Charred wood at 07:12 and at 21:40 is the same click.' },
        { fig: { src: 'char', alt: 'The front at 07:12, with the timber fins half natural, half charred: the change is crossing them from the left.', cap: 'Halfway through the gesture: the wood of the front charring from the side the sun is on. About one second.' } },
        { fig: { src: 'walnut', alt: 'The kitchen at 10:30: the oak floor turning to walnut along a line of light.', cap: 'The kitchen floor, from oak to walnut. The line is the light coming in through the glass.' } },
        { p: 'The first time the button shows up, the house does the gesture once by itself: the light brings the next finish part of the way in and takes it back. Nothing changes. You have seen what the button does before having to guess.' },
      ],
    },
    {
      hour: '17:45', label: 'What is true',
      blocks: [
        { h2: 'Two things here are made up.' },
        { lead: 'The name and the price. Everything else is measured.' },
        { p: 'The metres come from the model: the plot from its fences, the island from its counter, the pool from its water. The hours of sun come from its own shadows. Sunrise and sunset, from the sun of the place. When a figure in the copy did not match the model, **the copy changed, not the model.**' },
        {
          table: {
            caption: 'What the tape measure corrected', head: ['Figure', 'We had written', 'Measured', 'From'],
            rows: [
              ['Plot', '2,400 m²', '2,900 m²', 'the fences: 50.6 × 57.3 m'],
              ['Floor area', '540 m²', '479 m²', 'both floors: 288.4 + 190.2 m²'],
              ['Terrace', '120 m²', '95 m²', 'its floor: 94.5 m²'],
              ['Zones of light', '12', '16', '67 lamps, counted'],
              ['Pool depth', '1.5 m', '2 m', 'its water: 1.8 to 2.2 m'],
            ],
          },
        },
        { p: 'The colophon at the end of the visit says it in one line. A house that does not exist should at least not lie.' },
      ],
    },
    {
      hour: '19:20', label: 'How the light works',
      blocks: [
        { h2: 'The bake knows the light. Not the colour.' },
        { p: 'The house is a 1.8 million triangle model, reworked in Blender. Its architecture carries a second set of UVs and two 4K lightmaps baked in Cycles, the sky and the lamps, each stored as **irradiance without colour**: the light that reaches a surface, not the surface.' },
        { sum: [['pixel', '= material × ('], ['sky map', '× the sky, now'], ['+ lamp map', '× the lamps, now'], ['+ bounce map', '× the sun, now'], ['+ live sun', '× its shadow )']] },
        { fig: { src: 'lm-sky', alt: 'A strip of the sky lightmap: grey patches of walls, floors and stairs unwrapped side by side, with soft shadows and no colour.', cap: 'A strip of the sky lightmap. Every patch is a wall or a floor. Grey on purpose: the colour is added in the browser.' } },
        { p: 'Two things fall out of that choice.' },
        {
          list: [
            '**Any hour exists.** Not eight renders: the sun is a real light with a real shadow and moves continuously. Its bounce is a third baked map, four sun positions blended by the hour.',
            '**Materials change without baking anything again.** A new texture is lit exactly as the old one was. Nine finishes cost half a megabyte of pictures, not a render farm.',
          ],
        },
        { p: 'The finishes are a patch on three shaders: a second set of textures and a front, a plane along the light or a sphere from a lamp. Where the front travels is chosen from what is on screen: a few thousand points of the surface, weighted by how much of the picture each one covers. The sweep happens where you are looking, not behind the kitchen island. The shader is compiled behind the loader with everything else. Nothing compiles when you click.' },
        { fig: { src: 'night', alt: 'The villa at night from above: lit rooms, the pool glowing blue, the garden lamps on.', cap: '21:40. Sixteen zones of light, one baked map. The sun is off duty.' } },
      ],
    },
    {
      hour: '21:40', label: 'The film',
      blocks: [
        { h2: 'Scroll does not move the camera. It asks.' },
        { p: 'The position you see follows the scroll as a critically damped spring, and camera, light and copy all read that one value. Nothing jumps and nothing drifts apart.' },
        { p: 'The path was rebuilt three times to take out every U-turn. Each threshold is crossed through the middle of the door, with the lens already on what lies beyond. Doors open as you arrive. Leaves fold away from the lens. On a slow line the film waits at the front door until the furniture is in: you never walk into an empty room.' },
      ],
    },
    {
      hour: '22:30', label: 'On a phone',
      blocks: [
        { h2: 'Built to run in a pocket.' },
        {
          phones: [
            { src: 'phone-0', alt: 'The pool stop on a phone: the copy in the centre, the sundial and four round buttons at the foot.' },
            { src: 'phone-1', alt: 'The terrace stop on a phone.' },
            { src: 'phone-2', alt: 'The night stop on a phone.' },
          ],
          cap: 'The phone profile: no post-processing chain, tone mapping inside the material, 1K maps. Same sun.',
        },
        {
          list: [
            '**Quality by measured GPU, not by guessing the device.** A half-second test picks one of three levels. Weak devices wait a little longer under the loader and then run smooth; if frames get slow, a governor drops the costliest effects one by one and gives them back after a calm spell.',
            '**First paint in under a second.** The headline is plain HTML. Measured on the production build: a desktop opens the visit in 6.2 s on a 50 Mbps line and in 9.5 s on a 4 Mbps one; an emulated mid-range phone, in 7.3 s on 10 Mbps. The rooms keep arriving behind the walk.',
            '**Geometry with Meshopt, pictures as AVIF** turned into BC7 or ASTC on the GPU as they arrive, a few milliseconds per frame. A 292 MB Blender file ends up as 5.6 MB on a phone.',
            '**Every feature is measured before it ships:** frame times on an emulated phone (CPU slowed ×4) and on a desktop at 2560 × 1300. The finishes gesture: no frame over 25 ms on any profile.',
            '**Accessible by construction.** Real buttons and a real slider, the sun moves with the arrow keys, reduced motion is respected, contrast is checked against the actual 3D picture behind each line, and the layout is audited at 16 sizes from 320 px to 4K. Without WebGL you get the same story in photos.',
          ],
        },
        { p: 'No framework: Vite, TypeScript, Three.js, GSAP with ScrollTrigger, Lenis and postprocessing. One page per language, English and Spanish.' },
      ],
    },
  ],
  end: { title: 'That was the making of. The day is next door.', go: 'Step inside', by: 'Concept, design and development: {author}.' },
};
