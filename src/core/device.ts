import { gpuName, stageContext } from './webgl';

/**
 * Three ways of drawing the same villa, chosen by what the GPU can do (measured), not by the kind of device:
 * - `high`: the film-like chain (temporal antialiasing, contact shadows, bloom, water mirror), full-size textures. Desktops and the phones /
 *   tablets that can carry it.
 * - `mid`: straight to the screen with hardware antialiasing, lighter shadows and reflections, half-size textures.
 * - `low`: `mid` with less of everything that costs per pixel or per leaf, and a steady 30 fps (GPUs of 2016–2018).
 * `mid` and `low` load the whole visit behind the sunrise before it opens: a longer wait, then nothing left to do while the film moves.
 * `?tier=high|mid|low` forces one (testing); `?timing` shows the measure.
 */
export type Tier = 'high' | 'mid' | 'low';

/** GPU speed, Mpx·passes of the probe shader per ms (null: not measured). RTX 4060 Ti ≈ SCORE_REF */
export let gpuScore: number | null = null;
/** ms the measure took (shader compile included) */
export let benchMs = 0;
/** each run: draws, ms (diagnostics: `?timing`) */
export const benchLog: string[] = [];
// Thresholds as fractions of a desktop RTX 4060 Ti (≈ 22 TFLOPS; 6.4–7.3 with this probe, warm; 4.2 on a cold start), placed by the GPUs' FP32 ratios
// (estimate, to confirm with `?timing` on real devices): `high` from ~1.8 TFLOPS on a desktop / laptop (Iris Xe, any discrete GPU) and from
// ~2.7 on a touch screen (A17 Pro, M-series iPads, Adreno 740: a phone pays the film chain on a small, dense screen and heats up);
// below LOW_AT (~0.55 TFLOPS): Mali-G71 / G72, Adreno 5xx / 618, Apple A12 and older.
const SCORE_REF = 6.8;
const HIGH_AT = SCORE_REF / 12;
const HIGH_AT_TOUCH = SCORE_REF / 8;
const LOW_AT = SCORE_REF / 40;

/**
 * Arithmetic-heavy fragment shader over a 1024² target, in runs of n passes.
 * - Every pass is added to the last (blending): a tiler (Mali, Apple) skips work that a later opaque pass hides, and the first version of this
 *   probe, drawing pass over pass, measured a Mali-G71 at 1/12 of an RTX 4060 Ti (its 1, 2, 4 and 8 passes all took 16 ms).
 * - The rate is the slope between a run of n/2 and one of n passes: what every run pays whatever its size (waiting for the GPU, a vsync on
 *   Android) cancels out. Two slopes that agree make the score; a stall (the browser's own start-up work, clocks still low) makes a pair
 *   disagree and it measures again. Without agreement in 0.6 s, the best plain rate n / t of any run long enough to time (≥ 3 ms): a stall
 *   or a fixed cost only lowers it, and with blending a tiler cannot raise it. ~0.25 s.
 * - The clock of all this starts once the probe's own shader is compiled: on a cold start that alone took 0.2–0.4 s of the 0.4 s there were to
 *   grow the runs, n stayed at 1 and an RTX 4060 Ti scored 0.2 (`mid`), one start in eight. And a run that looks long enough is made twice
 *   (the shorter counts): a single stalled run used to stop the growth at a size too small to time.
 */
function benchmark(gl: WebGL2RenderingContext): number | null {
  const t0 = performance.now();
  const S = 1024;
  const sh = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }');
  const fs = sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; uniform float k; out vec4 o;
void main() {
  vec3 a = vec3(gl_FragCoord.xy * 0.0123, k);
  for (int i = 0; i < 48; i++) a = fract(a.yzx * 1.618 + a * a * 0.371 + sin(a.z * 3.1) * 0.05 + 0.123);
  o = vec4(a, 1.0);
}`);
  const prog = gl.createProgram();
  const tex = gl.createTexture();
  const fb = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  let score: number | null = null;
  try {
    if (!vs || !fs || !prog || !tex || !fb || !vao) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, S, S);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    const k = gl.getUniformLocation(prog, 'k');
    const px = new Uint8Array(4);
    const run = (n: number): number => {
      const s = performance.now();
      for (let i = 0; i < n; i++) { gl.uniform1f(k, i * 0.013); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the GPU
      return performance.now() - s;
    };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    benchLog.push(`c:${run(1).toFixed(1)}`); // compile, first use
    const t1 = performance.now();
    const MPX = (S * S) / 1e6;
    let n = 1;
    let t = run(n);
    let plain = 0; // best n / t of any run ≥ 3 ms
    const note = (k: number, ms: number): void => { if (ms >= 3) plain = Math.max(plain, (k * MPX) / ms); };
    benchLog.push(`${n}:${t.toFixed(1)}`);
    note(n, t);
    // grow until a run is long enough to time well
    while ((t < 25 || n < 2) && performance.now() - t1 < 350) {
      n *= 2;
      t = run(n);
      note(n, t);
      if (t >= 25) { const again = run(n); note(n, again); t = Math.min(t, again); }
      benchLog.push(`${n}:${t.toFixed(1)}`);
    }
    n = Math.max(2, n);
    let last = 0;
    while (performance.now() - t1 < 550) {
      const half = run(n / 2), full = run(n);
      note(n / 2, half);
      note(n, full);
      benchLog.push(`${n / 2}/${n}:${half.toFixed(1)}/${full.toFixed(1)}`);
      if (full < half * 1.3) continue; // a stall in one of them
      const rate = ((n / 2) * MPX) / (full - half);
      if (last && Math.abs(rate - last) < 0.2 * Math.max(rate, last)) { score = (rate + last) / 2; break; }
      last = rate;
    }
    score ??= plain || null;
  } catch {
    score = null;
  } finally {
    gl.disable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ZERO);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.deleteVertexArray(vao);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    benchMs = performance.now() - t0;
  }
  return score;
}

function pick(): Tier {
  const forced = new URLSearchParams(location.search).get('tier');
  if (forced === 'high' || forced === 'mid' || forced === 'low') return forced;
  const nav = navigator as Navigator & { deviceMemory?: number };
  // software rendering: nothing to measure
  if (/SwiftShader|llvmpipe|Basic Render/i.test(gpuName()) || (nav.hardwareConcurrency ?? 8) <= 2) return 'low';
  const gl = stageContext();
  gpuScore = gl ? benchmark(gl) : null;
  // a stall can only lower a measure: the best one this browser has made of this GPU stands (a bad first visit is not repeated)
  try {
    const key = 'meridiana.gpu2', name = gpuName(); // .gpu (first probe, fooled by tilers): forgotten
    const was = JSON.parse(localStorage.getItem(key) ?? 'null') as { name: string; score: number } | null;
    if (was?.name === name && Number.isFinite(was.score)) gpuScore = Math.max(gpuScore ?? 0, was.score) || null;
    if (gpuScore !== null) localStorage.setItem(key, JSON.stringify({ name, score: gpuScore }));
  } catch { /* storage blocked: this measure alone */ }
  if (gpuScore === null) return matchMedia('(pointer: coarse)').matches ? 'mid' : 'high'; // no measure: the old rule
  const t: Tier = gpuScore >= (matchMedia('(pointer: coarse)').matches ? HIGH_AT_TOUCH : HIGH_AT) ? 'high' : gpuScore >= LOW_AT ? 'mid' : 'low';
  // little memory: the full-size textures and the film chain's targets do not fit
  return t === 'high' && (nav.deviceMemory ?? 8) < 4 ? 'mid' : t;
}

let tier: Tier | null = null;
/** first call measures (~0.1 s, blocking): main.ts makes it once the first paint is out */
export const getTier = (): Tier => (tier ??= pick());
/** `mid` or `low`: the light drawing, half-size textures, the visit loaded whole before it opens */
export const isWeakDevice = (): boolean => getTier() !== 'high';
/** `low`: the oldest GPUs, even less per pixel and per leaf */
export const isMinimal = (): boolean => getTier() === 'low';
