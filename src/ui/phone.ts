import { content } from '../content';

/**
 * "Hold the sun with your phone": a QR pairs a phone (sun/index.html) with this page through a tiny relay (server/relay.mjs; in
 * development it runs inside Vite). The phone only ever sends one number, the minute of the day. The button exists only where
 * a relay answers, so a static deployment simply does not show it.
 */
interface Info { url: string; origin: string }

export async function createPhone(host: HTMLElement, hold: (min: number) => void, lock: (on: boolean) => void): Promise<void> {
  const base = (import.meta.env.VITE_RELAY as string | undefined) ?? '';
  let info: Info;
  try {
    const r = await fetch(`${base}/relay-info`);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
    info = (await r.json()) as Info;
  } catch { return; }

  const { phone } = content;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'link phone';
  btn.textContent = phone.button;
  host.append(btn);

  let ws: WebSocket | null = null;
  const dlg = document.createElement('dialog');
  dlg.className = 'demo phone__dlg';
  dlg.setAttribute('aria-labelledby', 'phone-title');
  dlg.innerHTML = `<div class="demo__box"><h2 id="phone-title">${phone.title}</h2><p>${phone.body}</p>
    <div class="phone__qr"></div><p class="demo__note phone__state" role="status">${phone.waiting}</p>
    <div class="demo__actions"><button type="button" class="btn"><span>${content.ui.close}</span></button></div></div>`;
  document.body.append(dlg);
  dlg.querySelector('button')?.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => lock(false));
  const state = dlg.querySelector('.phone__state') as HTMLElement;

  const connect = async (): Promise<void> => {
    const { default: qrcode } = await import('qrcode-generator');
    const room = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    const qr = qrcode(0, 'M');
    qr.addData(`${info.origin}/sun/?r=${room}&l=${document.documentElement.lang}`);
    qr.make();
    (dlg.querySelector('.phone__qr') as HTMLElement).innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    ws = new WebSocket(`${info.url}?room=${room}&role=host`);
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { m?: number; peer?: number };
      if (m.peer !== undefined) {
        btn.setAttribute('aria-pressed', String(m.peer > 0));
        state.textContent = m.peer > 0 ? phone.joined : phone.waiting;
        if (m.peer > 0) setTimeout(() => dlg.open && dlg.close(), 900);
      } else if (typeof m.m === 'number' && Number.isFinite(m.m)) hold(m.m);
    };
    ws.onclose = () => { btn.setAttribute('aria-pressed', 'false'); state.textContent = phone.waiting; ws = null; };
  };
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => {
    if (!ws) void connect();
    lock(true);
    dlg.showModal();
  });
}
