import { content } from '../content';

/**
 * Ambience synthesised in the browser (Web Audio, no files): wind, birds by day, crickets by night, water near the pool, and
 * a muffled room tone indoors. It follows the same two values the picture follows: the hour and where the camera is.
 * Off until the visitor turns it on (button in the top bar); the choice is remembered for the session.
 */
export interface Sound {
  /** minute of the day · 0 outside … 1 inside · 0 far … 1 at the pool */
  update(min: number, inside: number, pool: number): void;
  /** a soft brush stroke (a finish being painted: scene/finishes.ts) */
  brush(): void;
}

const KEY = 'vm:sound';
const ramp = (x: number, a: number, b: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

export function createSound(host: HTMLElement): Sound {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'snd';
  btn.setAttribute('aria-label', content.ui.soundOn);
  btn.title = content.ui.soundOn;
  btn.innerHTML = '<svg viewBox="0 0 20 18" aria-hidden="true"><path d="M1.5 6.5v5h3.3L9 15V3L4.8 6.5z"/><path class="w" d="M12 6.2a4 4 0 0 1 0 5.6M14.6 3.6a7.6 7.6 0 0 1 0 10.8"/><path class="x" d="m12.5 6.5 5 5m0-5-5 5"/></svg>';
  host.prepend(btn);

  let ctx: AudioContext | null = null;
  let on = false;
  let set: ((min: number, inside: number, pool: number) => void) | null = null;
  let last: [number, number, number] = [420, 0, 0];
  let master: GainNode;

  const build = (): void => {
    const c = (ctx = new AudioContext());
    master = c.createGain();
    master.gain.value = 0;
    // everything outdoors goes through one low-pass: closing the door takes the treble away
    const door = c.createBiquadFilter();
    door.type = 'lowpass';
    door.frequency.value = 18000;
    door.connect(master).connect(c.destination);
    const noise = c.createBuffer(1, c.sampleRate * 6, c.sampleRate);
    const d = noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.985 * b + 0.06 * (Math.random() * 2 - 1); d[i] = b * 2.2; }
    const loop = (type: BiquadFilterType, f: number, q: number, out: AudioNode): GainNode => {
      const s = c.createBufferSource();
      s.buffer = noise; s.loop = true; s.loopStart = Math.random() * 3;
      const fl = c.createBiquadFilter();
      fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(fl).connect(g).connect(out);
      s.start();
      return g;
    };
    const lfo = (target: AudioParam, hz: number, depth: number): void => {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = hz; g.gain.value = depth;
      o.connect(g).connect(target); o.start();
    };
    const wind = loop('lowpass', 520, 0.3, door);
    const leaves = loop('bandpass', 2600, 0.5, door);
    const water = loop('bandpass', 900, 0.9, door);
    const room = loop('lowpass', 150, 0.4, master);
    lfo(wind.gain, 0.07, 0.05); lfo(leaves.gain, 0.11, 0.012); lfo(water.gain, 0.31, 0.02);

    // crickets: two detuned pulsed tones
    const crickets = c.createGain();
    crickets.gain.value = 0;
    crickets.connect(door);
    for (const [f, rate] of [[4300, 17], [4720, 14.3]]) {
      const o = c.createOscillator(), a = c.createGain(), p = c.createOscillator(), pg = c.createGain(), s = c.createOscillator(), sg = c.createGain();
      o.frequency.value = f; a.gain.value = 0;
      p.type = 'square'; p.frequency.value = rate; pg.gain.value = 0.02;
      s.frequency.value = 0.6 + Math.random() * 0.5; sg.gain.value = 0.014;
      p.connect(pg).connect(a.gain); s.connect(sg).connect(a.gain);
      o.connect(a).connect(crickets);
      o.start(); p.start(); s.start();
    }
    // birds: short gliding chirps, a phrase now and then, somewhere left or right
    const birds = c.createGain();
    birds.gain.value = 0;
    birds.connect(door);
    const chirp = (t: number, f: number, pan: number, g0: number): void => {
      const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
      p.pan.value = pan;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (1.15 + Math.random() * 0.5), t + 0.05);
      o.frequency.exponentialRampToValueAtTime(f * (0.8 + Math.random() * 0.2), t + 0.12);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(g0, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g).connect(p).connect(birds);
      o.start(t); o.stop(t + 0.15);
    };
    let dayness = 0;
    const phrase = (): void => {
      if (on && dayness > 0.05 && c.state === 'running') {
        const n = 2 + Math.floor(Math.random() * 5), f = 2200 + Math.random() * 2600, pan = Math.random() * 1.6 - 0.8, g = 0.02 + Math.random() * 0.05;
        for (let i = 0; i < n; i++) chirp(c.currentTime + 0.03 + i * (0.09 + Math.random() * 0.09), f * (0.92 + Math.random() * 0.16), pan, g);
      }
      setTimeout(phrase, (700 + Math.random() * 3600) / Math.max(0.35, dayness));
    };
    phrase();
    const to = (p: AudioParam, v: number, tc = 0.5): void => { p.setTargetAtTime(v, c.currentTime, tc); };
    set = (min, inside, pool) => {
      const dawn = ramp(min, 360, 430) * (1 - ramp(min, 1120, 1200));
      dayness = dawn * (0.55 + 0.75 * (1 - ramp(min, 480, 720)));
      to(door.frequency, 18000 * Math.pow(0.035, inside), 0.35);
      to(wind.gain, 0.16 * (1 - 0.55 * inside));
      to(leaves.gain, 0.05 * (1 - 0.7 * inside) * (0.5 + 0.5 * dawn));
      to(water.gain, 0.16 * pool * (1 - 0.8 * inside));
      to(room.gain, 0.3 * inside);
      to(birds.gain, dayness * (1 - 0.6 * inside));
      to(crickets.gain, ramp(min, 1170, 1270) * (1 - 0.65 * inside) * 0.9);
    };
    set(...last);
  };
  const toggle = (v: boolean): void => {
    on = v;
    if (on && !ctx) build();
    if (!ctx) return;
    if (on) void ctx.resume();
    master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, on ? 0.9 : 0.25);
    btn.classList.toggle('is-on', on);
    btn.title = on ? content.ui.soundOff : content.ui.soundOn;
    btn.setAttribute('aria-label', btn.title);
    sessionStorage.setItem(KEY, on ? '1' : '0');
  };
  btn.addEventListener('click', () => toggle(!on));
  document.addEventListener('visibilitychange', () => { if (ctx && on) void (document.hidden ? ctx.suspend() : ctx.resume()); });
  // the choice survives a language switch (browsers need a gesture first)
  if (sessionStorage.getItem(KEY) === '1') addEventListener('pointerdown', () => toggle(true), { once: true });

  let tick = 0;
  let noise: AudioBuffer | null = null;
  return {
    brush() {
      if (!on || !ctx) return;
      const t = ctx.currentTime, n = Math.round(ctx.sampleRate * 1.2);
      if (!noise) { noise = ctx.createBuffer(1, n, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noise;
      bp.type = 'bandpass'; bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2600, t + 1.0);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.18); g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
      src.connect(bp).connect(g).connect(master);
      src.start(t); src.stop(t + 1.2);
    },
    update(min, inside, pool) {
      last = [min, inside, pool];
      const now = performance.now();
      if (!on || now - tick < 120) return;
      tick = now;
      set?.(min, inside, pool);
    },
  };
}
