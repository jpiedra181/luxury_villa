import './styles/phone.css';

/** The phone's side of ui/phone.ts: the whole screen is a sky, the thumb moves the sun across the day. Sends only the minute. */
const q = new URLSearchParams(location.search);
const es = (q.get('l') ?? '').startsWith('es');
document.documentElement.lang = es ? 'es' : 'en';
const T = es
  ? { wait: 'Conectando…', on: 'Tienes el sol', off: 'La villa ha cerrado la conexión', tip: 'Muévelo con el pulgar' }
  : { wait: 'Connecting…', on: 'You are holding the sun', off: 'The villa closed the connection', tip: 'Move it with your thumb' };
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const sky = $('sky'), sun = $('sun'), clock = $('clock'), state = $('state');
$('tip').textContent = T.tip;
state.textContent = T.wait;

const FROM = 5 * 60 + 40, TO = 23 * 60 + 10, RISE = 385, SET = 1205;
let min = 13 * 60;
let ws: WebSocket | null = null;
const stops: [number, string, string][] = [ // minute, zenith, horizon
  [340, '#0a1020', '#1a2138'], [385, '#4a5f8a', '#f0b48a'], [480, '#7fa6d9', '#f4e3cc'], [780, '#4f8bd0', '#cfe3f2'],
  [1065, '#6f95c8', '#f2d7b0'], [1160, '#7a6ea0', '#ff9d5a'], [1230, '#1c2444', '#3a2f4a'], [1390, '#070b16', '#0e1726'],
];
const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number): string => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(' ')})`; };

function draw(): void {
  const w = innerWidth, h = innerHeight;
  const x = ((min - FROM) / (TO - FROM)) * (w - 60) + 30;
  const k = (min - RISE) / (SET - RISE);
  const e = k < 0 || k > 1 ? -0.12 : Math.sin(k * Math.PI);
  sun.style.transform = `translate(${x}px, ${h * 0.72 - e * h * 0.45}px)`;
  sun.dataset.night = String(k < 0 || k > 1);
  let i = 0;
  while (i < stops.length - 2 && min > stops[i + 1][0]) i++;
  const f = Math.min(1, Math.max(0, (min - stops[i][0]) / (stops[i + 1][0] - stops[i][0])));
  sky.style.background = `linear-gradient(${mix(stops[i][1], stops[i + 1][1], f)}, ${mix(stops[i][2], stops[i + 1][2], f)} 72%, #171512 72.2%)`;
  const m = Math.round(min);
  clock.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
let sent = 0;
let timer = 0;
function send(): void {
  const now = performance.now();
  clearTimeout(timer);
  if (now - sent < 24) { timer = window.setTimeout(send, 26); return; }
  sent = now;
  if (ws?.readyState === 1) ws.send(JSON.stringify({ m: Math.round(min * 10) / 10 }));
}
let down: { x: number; m: number } | null = null;
sky.addEventListener('pointerdown', (e) => { down = { x: e.clientX, m: min }; sky.setPointerCapture(e.pointerId); sky.classList.add('is-drag'); navigator.vibrate?.(8); });
sky.addEventListener('pointermove', (e) => {
  if (!down) return;
  min = Math.min(TO, Math.max(FROM, down.m + ((e.clientX - down.x) / (innerWidth - 60)) * (TO - FROM)));
  draw();
  send();
});
const up = (): void => { down = null; sky.classList.remove('is-drag'); };
sky.addEventListener('pointerup', up);
sky.addEventListener('pointercancel', up);
addEventListener('resize', draw);
draw();

void (async () => {
  try {
    const base = (import.meta.env.VITE_RELAY as string | undefined) ?? '';
    const info = (await (await fetch(`${base}/relay-info`)).json()) as { url: string };
    ws = new WebSocket(`${info.url}?room=${q.get('r') ?? ''}&role=phone`);
    ws.onopen = () => { state.textContent = T.on; };
    ws.onclose = () => { state.textContent = T.off; };
  } catch { state.textContent = T.off; }
})();
