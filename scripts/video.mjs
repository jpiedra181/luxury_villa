// The film of the site for submissions (Awwwards / FWA / CSSDA, case study): shots recorded in real time from the production preview
// (system Chrome, real GPU, CDP screencast), each one a few seconds of the visit with its gesture, then joined with short cross-fades.
// Usage: node scripts/video.mjs <out.mp4> [port=5179]   env: W=1920 H=1080 · BASE=es (Spanish page) · ONLY=3,5 (some shots, for tuning)
//   KEEP=1 keeps the frames (blender/previews/video/<shot>/). Needs ffmpeg on the PATH.
// Each shot: where the film is (stop id or progress), how long, and a timeline run inside the page (progress tweens, clicks).
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const [out = '../blender/previews/video/meridiana.mp4', port = '5179'] = process.argv.slice(2);
const W = +(process.env.W ?? 1920), H = +(process.env.H ?? 1080), FPS = 30, FADE = 0.45;
const DIR = out.replace(/[^/\\]+$/, '') + 'frames';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;

/** at: where the shot starts · dur: seconds · steps: [t (s), what] — what = {to: progress|stop, ease?, d?} | {click: selector} | {dial: [h, h, …]} */
const SHOTS = [
  { name: 'hero', at: 0, dur: 4.2, steps: [] },
  { name: 'descent', at: 0.02, dur: 5.2, steps: [[0, { to: 'arrival', d: 5.2, ease: 'inOut' }]] },
  { name: 'char', at: 'arrival', dur: 4.6, steps: [[0.9, { click: '.dial__fin' }]] },
  { name: 'walk', at: 'arrival+0.012', dur: 4.4, steps: [[0, { to: 'arrival+0.05', d: 4.4, ease: 'linear' }]] },
  { name: 'walnut', at: 'kitchen', dur: 4.2, steps: [[0.8, { click: '.dial__fin' }]] },
  { name: 'day', at: 'pool', dur: 5.0, steps: [[0.6, { dial: [14, 15, 16, 17, 18, 19, 19.6, 20.2] }]] },
  { name: 'plan', at: 'terrace', dur: 5.0, steps: [[0.5, { click: '.dial__plan' }], [1.6, { dial: [9, 10.5, 12, 13.5, 15, 16.5] }]] },
  { name: 'night', at: 'night', dur: 4.2, steps: [[0.9, { click: '.dial__fin' }]] },
  { name: 'end', at: 1, dur: 3.8, steps: [] },
];

const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: W, height: H } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:${port}/${process.env.BASE ? process.env.BASE + '/' : ''}?debug`, { waitUntil: 'load' });
await page.waitForSelector('#loader[hidden]', { state: 'attached', timeout: 120000 });
await page.addStyleTag({ content: '.debug { display: none !important; } * { cursor: none !important; }' });
await page.waitForFunction(() => window.__finReady?.(), null, { timeout: 120000 }).catch(() => errors.push('finishes never ready'));
await page.waitForTimeout(3000);
const cdp = await ctx.newCDPSession(page);

// in the page: a tiny timeline (progress tweens on rAF, clicks, sun taps on the dial's arc)
const P = (where) => page.evaluate((w) => {
  if (typeof w === 'number') return w;
  const [id, off] = String(w).split('+');
  return window.__stopP(id) + (off ? +off : 0);
}, where);
const run = (steps) => page.evaluate((steps) => new Promise((done) => {
  const t0 = performance.now();
  const ease = { linear: (x) => x, inOut: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2) };
  let last = 0;
  for (const [t, s] of steps) {
    last = Math.max(last, t + (s.d ?? 0) + (s.dial ? s.dial.length * 0.38 : 0));
    setTimeout(() => {
      if (s.click) document.querySelector(s.click)?.click();
      if (s.dial) {
        const body = document.querySelector('.dial__body'), r = body.getBoundingClientRect();
        const FROM = 5 * 60 + 40, TO = 23 * 60 + 10;
        s.dial.forEach((h, i) => setTimeout(() => {
          const x = r.left + ((h * 60 - FROM) / (TO - FROM)) * r.width;
          body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: r.top + r.height * 0.5 }));
        }, i * 380));
      }
      if (s.to !== undefined) {
        const a = window.__p(), b2 = s.toP, d = s.d * 1000, k = performance.now();
        const step = () => { const x = Math.min(1, (performance.now() - k) / d); window.__progress(a + (b2 - a) * ease[s.ease ?? 'inOut'](x)); if (x < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      }
    }, t * 1000);
  }
  setTimeout(done, Math.max(0, last) * 1000 + 50 - (performance.now() - t0));
}), steps);

mkdirSync(DIR, { recursive: true });
const clips = [];
for (const [i, shot] of SHOTS.entries()) {
  if (ONLY && !ONLY.includes(i)) continue;
  const dir = `${DIR}/${String(i).padStart(2, '0')}_${shot.name}`;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  // back to the tour's light and the finishes as the model is, then to the place of the shot, settled
  await page.evaluate(() => { for (const f of ['wood', 'stone', 'floor']) window.__fin(f, 0, false); document.querySelector('.dial__back:not([hidden])')?.click(); document.querySelector('#atlas [data-close], .atlas__close')?.click(); });
  await page.keyboard.press('Escape');
  const p0 = await P(shot.at);
  await page.evaluate((p) => window.__progress(p), p0);
  await page.waitForTimeout(2600);
  const steps = [];
  for (const [t, s] of shot.steps) steps.push([t, s.to !== undefined ? { ...s, toP: await P(s.to) } : s]);
  // record: the compositor's frames with their times, for exactly `dur` seconds
  const frames = [];
  const onFrame = async ({ data, metadata, sessionId }) => { frames.push({ t: metadata.timestamp, data }); await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  const ran = run(steps);
  await page.waitForTimeout(shot.dur * 1000);
  await ran;
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', onFrame);
  if (frames.length < 2) { errors.push(`${shot.name}: no frames`); continue; }
  // constant frame rate from the timed frames (ffconcat with durations), cut to the shot's length
  const t0 = frames[0].t;
  let list = 'ffconcat version 1.0\n';
  frames.forEach((f, k) => {
    const file = `${String(k).padStart(4, '0')}.jpg`;
    writeFileSync(`${dir}/${file}`, Buffer.from(f.data, 'base64'));
    const next = k + 1 < frames.length ? frames[k + 1].t : f.t + 1 / FPS;
    list += `file '${file}'\nduration ${(next - f.t).toFixed(4)}\n`;
  });
  writeFileSync(`${dir}/list.txt`, list);
  const clip = `${dir}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-t', String(shot.dur), '-vf', `fps=${FPS},scale=${W}:${H}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', clip]);
  clips.push({ clip, dur: shot.dur });
  console.log(`${i} ${shot.name}: ${frames.length} frames in ${((frames[frames.length - 1].t - t0)).toFixed(2)} s (${(frames.length / Math.max(0.01, frames[frames.length - 1].t - t0)).toFixed(0)} fps)`);
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
await b.close();

// join with cross-fades
if (clips.length) {
  const args = ['-y', '-loglevel', 'error'];
  clips.forEach((c) => args.push('-i', c.clip));
  let f = '', prev = '[0:v]', acc = clips[0].dur;
  for (let k = 1; k < clips.length; k++) {
    const o = k === clips.length - 1 ? '[v]' : `[x${k}]`;
    f += `${prev}[${k}:v]xfade=transition=fade:duration=${FADE}:offset=${(acc - FADE).toFixed(3)}${o};`;
    acc += clips[k].dur - FADE; prev = o;
  }
  if (clips.length === 1) args.push('-c', 'copy', out);
  else args.push('-filter_complex', f.replace(/;$/, ''), '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args);
  console.log('video', out, acc.toFixed(1), 's');
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].join('\n'));
if (!existsSync(out)) process.exitCode = 1;
