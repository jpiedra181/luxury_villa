export interface Kpi { label: string; value: string }
export interface Stop {
  id: string;
  time: string;
  /** what it is (navigation) */
  name: string;
  /** what it sells (headline) */
  title: string;
  body: string;
  kpis: Kpi[];
  /** alt text of the stop's still (static version: no WebGL / failed boot / by choice) */
  alt: string;
}
export interface Content {
  /** document title, meta description */
  title: string;
  description: string;
  brand: string;
  hero: { time: string; eyebrow: string; title: string; sub: string; cue: string; hint: string; alt: string };
  finale: { title: string; body: string; cta: string; legal: string; about: string };
  /** closing enquiry form: purely client-side, never sent — submitting opens the `demo` notice */
  enquiry: {
    eyebrow: string;
    name: string; email: string; light: string;
    submit: string; sending: string; sentence: string; hint: string;
    errors: { name: string; email: string };
  };
  /** notice shown on submit: fictional project, author credit + link. `link` = the button to the author's 3D page (landing.ts), here,
   *  in the colophon, in the signature and on the making-of page: it names who it is for */
  demo: { eyebrow: string; title: string; body: string; note: string; link: string; close: string };
  /** the author; every link to his site goes to his 3D page, built in landing.ts */
  author: { name: string };
  /** the signature always on screen in the visit (ui/header.ts): {author} = the name; its call is `demo.link` */
  sig: { by: string };
  ui: {
    stop: string; of: string; prev: string; next: string; loading: string; slow: string;
    /** logo link · list of rooms · viewing button · language switch · sound */
    home: string; rooms: string; visit: string; visitShort: string; lang: string; soundOn: string; soundOff: string;
    close: string; skips: string; skip: string; plain: string; back3d: string; keys: string;
    /** said after a link that opens a new tab (only to a screen reader: the ↗ shows it) */
    newTab: string;
    /** slow line: the visit waits at the front door for the furniture */
    door: string;
    /** sunset stop: the countdown to the sun going down ({t} = mm:ss) */
    left: string;
    /** static version notices: no WebGL 2 / the 3D failed to start */
    nogl: string; error: string; noscript: string;
  };
  /** the sundial (ui/sundial.ts) */
  dial: { group: string; label: string; hint: string; play: string; stop: string; back: string };
  /** photo of the view · phone as the sun · the word on the wall */
  keep: { button: string; title: string; note: string; save: string; share: string; copy: string; copied: string };
  phone: { button: string; title: string; body: string; waiting: string; joined: string };
  secret: { title: string; body: string };
  /** the living plan (ui/plan.ts): {t} = '5 h 50', spans = 'from 07:40 to 10:50 and …'; extra = rooms on the plan that are not stops */
  plan: { open: string; close: string; label: string; sun: string; none: string; span: string; join: string; when: string; go: string; here: string; pick: string; note: string; extra: Record<string, string> };
  /** materials by the hour (ui/finishes.ts): per family, option 0 = the house as it is. `verbs[i]` takes it to option i */
  finishes: {
    families: Record<Fam, string>; names: Record<Fam, string[]>; verbs: Record<Fam, string[]>; phrases: Record<Fam, string[]>;
    watch: Record<Fam, string>; tonight: string; enquiry: string; and: string;
  };
  /** how it is made, and what is true in it (ui/colophon.ts): opened from the end of the visit */
  colophon: { link: string; eyebrow: string; title: string; body: string; facts: Kpi[]; credits: string; /** the making-of page (content/making.*.ts; same address as its `path`) */ more: { label: string; href: string } };
  /** the page for an address that does not exist (404.html, written at build time: vite.config.ts) */
  lost: { title: string; body: string; back: string };
  stops: Stop[];
}
type Fam = 'wood' | 'stone' | 'floor';

// Figures: every number in the stops is measured in the model (blender/scripts/measure_facts.py, the living plan's rooms and sun) —
// only the price and the name are made up, and the colophon says so. Change a figure only with its measure.
// Voice: one person talking to another. Short sentences, concrete things, a wink, no adjectives a brochure would use. The idea that
// carries it all: what is for sale is a day; the house comes with it.
export const en: Content = {
  title: 'Villa Meridiana — For sale: one day',
  description: 'For sale: one day. The house comes with it. Walk through Villa Meridiana from first sun to last lamp, in 3D. A concept project by Javier Piedra.',
  brand: 'Villa Meridiana',
  hero: {
    time: '06:40',
    eyebrow: 'Villa Meridiana',
    title: 'For sale: one day.',
    sub: 'The house comes with it.',
    cue: 'Step inside',
    hint: 'or just scroll',
    alt: 'Dawn: an enormous sun rises behind the villa, a white model among bare trees on a Mediterranean hillside.',
  },
  finale: {
    title: 'That was one day. The rest come with it.',
    body: 'No brochure. No phone calls at lunchtime. One visit, at the hour you choose.',
    cta: 'Start the day again',
    legal: 'Concept project. Villa and price are fictional.',
    about: 'Version without 3D',
  },
  enquiry: {
    eyebrow: 'Come and see it',
    name: 'your name',
    email: 'your email',
    light: 'Hour of the visit',
    sentence: 'I’m {name}. I want to see the house at {hour}. Write to me at {email}.',
    hint: 'Pick the hour, or drag the sun.',
    submit: 'I want to see it at this hour',
    sending: 'Sending',
    errors: { name: 'Your name is missing.', email: 'That email won’t get there. Try it like this: anna@mail.com' },
  },
  demo: {
    eyebrow: 'Now, the truth',
    title: 'The house doesn’t exist.',
    body: 'And your email went nowhere. What does exist is {author}, who made all this to show how a house gets sold before the first brick is laid. If you sell houses, you know who to write to.',
    note: 'Nothing you typed was sent or stored.',
    link: 'Want this for your development?',
    close: 'Back to the villa',
  },
  author: { name: 'Javier Piedra' },
  sig: { by: 'Made by {author}' },
  ui: {
    stop: 'Room',
    of: 'of',
    prev: 'Previous room',
    next: 'Next room',
    loading: 'Sunrise',
    door: 'Opening the door',
    left: '{t} left',
    slow: 'Taking too long? See the house in photos',
    home: 'Villa Meridiana, back to the start',
    rooms: 'Rooms of the house',
    visit: 'Book a visit',
    visitShort: 'Visit',
    lang: 'Language',
    soundOn: 'Turn sound on',
    soundOff: 'Turn sound off',
    close: 'Close',
    skips: 'Shortcuts',
    skip: 'Skip to booking a visit',
    plain: 'Version without 3D (text and photos)',
    back3d: 'See it in 3D',
    keys: 'Arrow keys move between rooms; Home and End go to the first and the last.',
    newTab: '(opens in a new tab)',
    nogl: 'This browser can’t show the 3D visit (it needs WebGL 2), so here is the house in photos. A recent Chrome, Edge, Firefox or Safari shows it all.',
    error: 'The 3D visit could not start on this device, so here is the house in photos. Reloading the page may help.',
    noscript: 'The 3D visit needs JavaScript and WebGL 2.',
  },
  dial: { group: 'Hour of the day', label: 'Hour of the day: drag the sun', hint: 'Drag the sun to change the light', play: 'Watch the day go by', stop: 'Stop', back: 'Back to {hour}' },
  plan: {
    open: 'Open the plan', close: 'Close the plan', label: 'Plan of the house', sun: '{t} of sun', none: 'No direct sun', span: 'from {a} to {b}', join: ' and ',
    when: 'It comes in {spans}.', go: 'Take me there', here: 'Sun here', pick: 'Pick a room',
    note: 'Worked out by the shadows of the house, not by a salesman.', extra: { dining: 'Dining room', lounge: 'Lounge' },
  },
  finishes: {
    families: { wood: 'Wood', stone: 'Stone', floor: 'Floor' },
    names: { wood: ['natural', 'charred', 'weathered'], stone: ['limestone', 'slate', 'granite'], floor: ['oak', 'walnut', 'cream marble'] },
    verbs: { wood: ['Back to natural', 'Char it', 'Weather it'], stone: ['Back to limestone', 'Make it slate', 'Make it granite'], floor: ['Back to oak', 'Make it walnut', 'Make it marble'] },
    phrases: { wood: ['natural wood', 'charred wood', 'weathered wood'], stone: ['limestone', 'slate', 'granite'], floor: ['an oak floor', 'a walnut floor', 'a marble floor'] },
    watch: { wood: 'Watch it all day', stone: 'Watch it all day', floor: 'Watch it all day' },
    tonight: 'Tonight', enquiry: 'I’d like to see it with {list}.', and: ' and ',
  },
  colophon: {
    link: 'How it’s made', eyebrow: 'Colophon', title: 'Two things here are made up.',
    body: 'The name and the price. Everything else is measured: the metres come from the model, the hours of sun from its own shadows, and the light of each hour from a sun that really moves. It’s a concept by {author}, made to show how a house gets sold before the first brick is laid.',
    facts: [
      { label: 'Model', value: '1.8 million triangles' },
      { label: 'Light', value: '3 baked maps and a live sun' },
      { label: 'Plan', value: '79 instants of sun, ray-traced' },
      { label: 'Finishes', value: '9, none baked twice' },
      { label: 'Runs on', value: 'a phone, at 3 levels of quality' },
    ],
    credits: '3D model: a CGTrader asset, reworked. Textures: Poly Haven and ambientCG. Type: Fraunces, Inter Tight, IBM Plex Mono. Built with Three.js, GSAP and Lenis.',
    more: { label: 'Read how it’s made, step by step', href: '/making-of/' },
  },
  keep: { button: 'Take a photo', title: 'Your photo', note: 'The link opens the villa right here, in this very light.', save: 'Download', share: 'Share', copy: 'Copy link', copied: 'Link copied' },
  phone: {
    button: 'Hold the sun with your phone', title: 'Your phone is the sun',
    body: 'Scan this with your camera. Then move your thumb: the light of the house follows it.',
    waiting: 'Waiting for a phone…', joined: 'Connected. The sun is yours.',
  },
  secret: { title: 'The wall signs its name', body: 'One minute a day, at 09:26. You found it.' },
  lost: { title: 'This room isn’t in the house.', body: 'We looked on the plan. Twice.', back: 'Back to the front door' },
  stops: [
    {
      id: 'arrival', time: '07:12', name: 'Front', title: 'The sun gets here before you.',
      body: 'No columns. No stone lions. If you want to impress the neighbours, there are better houses. Oh, and at 09:26 the wall does something. For one minute. We’re not saying what.',
      kpis: [{ label: 'Floor area', value: '479 m²' }, { label: 'Plot', value: '2,900 m²' }, { label: 'Price', value: '€4.85 M' }],
      alt: 'The south facade in the first sun: two storeys under a flat roof, a long upper window, timber screens and a faceted timber pavilion in front.',
    },
    {
      id: 'living', time: '08:00', name: 'Living room', title: 'You’re going to be late.',
      body: 'Five minutes with the coffee, you’ll say. It will be forty. Two walls are glass, and the garden is in no hurry.',
      kpis: [{ label: 'Living', value: '37 m²' }, { label: 'Glass', value: '11.7 m' }],
      alt: 'The living room in morning light: a timber coffee table and a leather chair on a pale rug, with tall glazing to the terrace and the garden.',
    },
    {
      id: 'kitchen', time: '10:30', name: 'Kitchen', title: 'Nobody gets up.',
      body: 'Four metres of stone and eight seats. Whoever cooks doesn’t miss the conversation. Who washes up is between you.',
      kpis: [{ label: 'Island', value: '4.4 m' }, { label: 'Seats', value: '8' }],
      alt: 'The kitchen in mid-morning: a long stone island with a range cooker, dark blue cabinets and herringbone timber floor, glazing to the terrace on the right.',
    },
    {
      id: 'pool', time: '13:00', name: 'Pool', title: 'Twenty metres of excuse.',
      body: 'You’ll say it’s for the exercise. Day one, maybe. By day two you’ll know what floating is for.',
      kpis: [{ label: 'Length', value: '20 m' }, { label: 'Depth', value: '2 m' }],
      alt: 'The pool at noon: turquoise water in a pale stone surround, loungers and dining tables along the terrace, the timber pavilion at the far end.',
    },
    {
      id: 'terrace', time: '17:45', name: 'Terrace', title: '“One more and we go.”',
      body: 'The shade turns up at this hour and somebody says it. Nobody goes.',
      kpis: [{ label: 'Terrace', value: '95 m²' }, { label: 'Sun', value: '10 h 20' }],
      alt: 'The terrace in the afternoon: a dining table behind tall vertical timber fins, terracotta vases in the foreground.',
    },
    {
      id: 'golden', time: '19:20', name: 'Sunset', title: 'Twenty minutes.',
      body: 'That’s all it lasts. You can’t stretch it, repeat it or buy it on its own. That’s why it comes with a house.',
      kpis: [{ label: 'Sunset', value: '19:48' }, { label: 'View', value: 'West' }],
      alt: 'Sunset from the upstairs balcony: the low sun over the garden trees, the planted roofs and solar panels below, the pool in amber light.',
    },
    {
      id: 'night', time: '21:40', name: 'Night', title: 'From out here, it stings.',
      body: 'Good thing you’re the one with the keys. Sixteen zones of light. None of them in your eyes.',
      kpis: [{ label: 'Light', value: '67 lamps' }, { label: 'Zones', value: '16' }],
      alt: 'The villa at night seen from the garden: lit interiors and terraces, and the pool glowing blue.',
    },
    {
      id: 'bedroom', time: '22:30', name: 'Bedroom', title: 'And tomorrow, again.',
      body: 'One lamp. The garden. Your book, still on the same page. At 07:12 the sun is back, and it doesn’t charge.',
      kpis: [{ label: 'Bedroom', value: '26 m²' }, { label: 'Sunrise', value: '07:12' }],
      alt: 'The main bedroom at night: a wide bed with linen blankets under a warm drum lamp, a leather chair by the window and the garden lit outside.',
    },
  ],
};
