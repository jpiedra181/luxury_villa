import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { cameraKeys, type CamKey } from '../content/camera';

/**
 * The camera move as ONE film: the keys are turned into a continuous, evenly paced move measured in "film seconds" τ, and
 * the page scroll is a scrub bar over it (scroll length ∝ τ). What makes it read as smooth:
 *  - position and heading are both continuous in speed (dense resampling + Gaussian smoothing over time), never per-key;
 *  - the pace is set by whatever is felt most, metres or degrees: speed ≤ vmax(where) and turning ≤ TURN_RATE;
 *  - stops are slow zones (the move eases to SLOW of its pace), never a frozen stretch of scroll.
 */
export interface Film {
  /** τ of the hero and of every stop, in order */
  stops: number[];
  total: number;
  /** writes the state at τ */
  at(tau: number, portrait: boolean, pos: Vector3, dir: Vector3): { fov: number; par: number };
}

/** m/s: indoors, outdoors near the ground, in the air */
const V_IN = 2.3;
const V_OUT = 7;
const V_AIR = 17;
/** rad/s */
const TURN_RATE = MathUtils.degToRad(26);
/** pace at a stop (fraction) and the width (s) of its slow zone */
const SLOW = 0.3;
const SLOW_W = 1.5;
/** smoothing (s) of position / heading / lens */
const S_POS = 0.28;
const S_DIR = 0.75;
const HZ = 30;

interface Raw { pos: Vector3[]; yaw: number[]; pitch: number[]; fov: number[]; par: number[]; stopAt: number[] }

/** dense samples along the keys (SUB per key interval) */
const SUB = 60;
function sample(keys: CamKey[], portrait: boolean): Raw {
  const pick = (k: CamKey) => ({ pos: (portrait && k.portrait?.pos) || k.pos, target: (portrait && k.portrait?.target) || k.target, fov: (portrait && k.portrait?.fov) || k.fov });
  const P = keys.map((k) => new Vector3(...pick(k).pos));
  const curve = new CatmullRomCurve3(P, false, 'centripetal');
  const yaw: number[] = [], pitch: number[] = [];
  keys.forEach((k, i) => {
    const d = new Vector3(...pick(k).target).sub(P[i]).normalize();
    let y = Math.atan2(d.x, -d.z);
    if (i) y = yaw[i - 1] + (MathUtils.euclideanModulo(y - yaw[i - 1] + Math.PI, 2 * Math.PI) - Math.PI); // shortest way round
    yaw.push(y);
    pitch.push(Math.asin(MathUtils.clamp(d.y, -1, 1)));
  });
  const n = keys.length - 1;
  const out: Raw = { pos: [], yaw: [], pitch: [], fov: [], par: [], stopAt: [] };
  keys.forEach((k, i) => { if (k.at) out.stopAt.push(i * SUB); });
  for (let i = 0; i <= n * SUB; i++) {
    const u = i / SUB, a = Math.min(n - 1, Math.floor(u)), f = u - a;
    out.pos.push(curve.getPoint(i / (n * SUB)));
    const mix = (v: number[]): number => MathUtils.lerp(v[a], v[a + 1], f);
    out.yaw.push(mix(yaw));
    out.pitch.push(mix(pitch));
    out.fov.push(MathUtils.lerp(pick(keys[a]).fov, pick(keys[a + 1]).fov, f));
    out.par.push(MathUtils.lerp(keys[a].par ?? 1, keys[a + 1].par ?? 1, f));
  }
  return out;
}

const vmax = (p: Vector3, par: number): number => {
  const ground = MathUtils.lerp(V_IN, V_OUT, MathUtils.smoothstep(par, 0.15, 0.9));
  return MathUtils.lerp(ground, V_AIR, MathUtils.smoothstep(p.y, 5, 16));
};

function gauss(a: Float32Array, sigma: number): Float32Array {
  const s = sigma * HZ, r = Math.ceil(s * 3), k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp(-0.5 * (i / s) ** 2); k.push(w); sum += w; }
  const n = a.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    // odd reflection at the ends: keeps the first / last values where they are
    for (let j = -r; j <= r; j++) {
      const q = i + j;
      const x = q < 0 ? 2 * a[0] - a[Math.min(n - 1, -q)] : q >= n ? 2 * a[n - 1] - a[Math.max(0, 2 * (n - 1) - q)] : a[q];
      v += x * k[j + r];
    }
    out[i] = v / sum;
  }
  return out;
}

export function buildFilm(keys: CamKey[]): Film {
  const raw = sample(keys, false);
  const rawP = sample(keys, true);
  const m = raw.pos.length;
  // 1. time per sample: metres or degrees, whichever asks for more
  const base: number[] = [0];
  for (let i = 1; i < m; i++) {
    const ds = raw.pos[i].distanceTo(raw.pos[i - 1]);
    const turn = Math.hypot((raw.yaw[i] - raw.yaw[i - 1]) * Math.cos(raw.pitch[i]), raw.pitch[i] - raw.pitch[i - 1]);
    const c = Math.hypot(ds / vmax(raw.pos[i], raw.par[i]), turn / TURN_RATE);
    base.push(base[i - 1] + c);
  }
  // 2. slow zones
  const marks = raw.stopAt.map((i) => base[i]);
  const tau: number[] = [0];
  for (let i = 1; i < m; i++) {
    const mid = (base[i] + base[i - 1]) / 2;
    let near = 0;
    marks.forEach((t, j) => { near = Math.max(near, Math.exp(-(((mid - t) / SLOW_W) ** 2)) * (j ? 1 : 0.6)); });
    tau.push(tau[i - 1] + (base[i] - base[i - 1]) / MathUtils.lerp(1, SLOW, near));
  }
  const total = tau[m - 1];
  // 3. uniform in time, then smoothed over time: speed and turning rate have no corners left
  const N = Math.ceil(total * HZ) + 1;
  const tracks = (r: Raw): Record<string, Float32Array> => {
    const t: Record<string, Float32Array> = {};
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'fov', 'par']) t[k] = new Float32Array(N);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const T = Math.min(total, i / HZ);
      while (j < m - 2 && tau[j + 1] < T) j++;
      const f = MathUtils.clamp((T - tau[j]) / Math.max(1e-6, tau[j + 1] - tau[j]), 0, 1);
      const L = (a: number, b: number): number => a + (b - a) * f;
      t.x[i] = L(r.pos[j].x, r.pos[j + 1].x); t.y[i] = L(r.pos[j].y, r.pos[j + 1].y); t.z[i] = L(r.pos[j].z, r.pos[j + 1].z);
      t.yaw[i] = L(r.yaw[j], r.yaw[j + 1]); t.pitch[i] = L(r.pitch[j], r.pitch[j + 1]);
      t.fov[i] = L(r.fov[j], r.fov[j + 1]); t.par[i] = L(r.par[j], r.par[j + 1]);
    }
    for (const k of ['x', 'y', 'z']) t[k] = gauss(t[k], S_POS);
    for (const k of ['yaw', 'pitch', 'fov']) t[k] = gauss(t[k], S_DIR);
    return t;
  };
  const land = tracks(raw), port = tracks(rawP);
  const heroEnd = tau[raw.stopAt[1]];
  return {
    stops: raw.stopAt.map((i) => tau[i]),
    total,
    at(T, portrait, pos, dir) {
      const t = portrait ? port : land;
      const x = MathUtils.clamp(T, 0, total) * HZ;
      const i = Math.min(N - 2, Math.floor(x)), f = x - i;
      const L = (a: Float32Array): number => a[i] + (a[i + 1] - a[i]) * f;
      pos.set(L(t.x), L(t.y), L(t.z));
      // portrait: the copy takes the lower half of the screen, so past the hero the lens looks a little lower and the subject moves up
      const low = portrait ? 0.12 * MathUtils.smoothstep(T, heroEnd * 0.4, heroEnd) : 0;
      const y = L(t.yaw), p = L(t.pitch) - low, c = Math.cos(p);
      dir.set(Math.sin(y) * c, Math.sin(p), -Math.cos(y) * c);
      return { fov: L(t.fov), par: L(t.par) };
    },
  };
}

export const film = buildFilm(cameraKeys);
