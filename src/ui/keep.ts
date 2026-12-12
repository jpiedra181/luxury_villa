import { content } from '../content';
import { hhmm } from '../time';

/**
 * "Take a photo": a shutter blink, then the frame on screen as a print (image + hour + coordinates) to download or share, and a link
 * that opens the villa at this very point of view and hour. Everything happens in the browser.
 */
export interface Keep { open(): void }

export interface KeepSource {
  /** draws the current frame and returns the canvas, valid in the same task */
  frame(): HTMLCanvasElement;
  minute(): number;
  progress(): number;
  place(): string;
  /** the finishes chosen (scene/finishes.ts): words for the print, code for the link; null = the model as it is */
  finish?(): { text: string; code: string } | null;
  lock(on: boolean): void;
}

const M = 84;

export function createKeep(src: KeepSource): Keep {
  const { keep, brand, ui } = content;
  const dlg = document.createElement('dialog');
  dlg.className = 'demo keep';
  dlg.setAttribute('aria-labelledby', 'keep-title');
  dlg.setAttribute('data-lenis-prevent', '');
  dlg.innerHTML = `<div class="demo__box"><p class="eyebrow">${keep.title}</p><h2 id="keep-title"></h2>
    <img class="keep__img" alt="" />
    <div class="demo__actions"><a class="btn btn--solid" href="/og.jpg" download><span>${keep.save}</span></a>
    <button type="button" class="btn keep__share" hidden><span>${keep.share}</span></button>
    <button type="button" class="btn keep__copy"><span>${keep.copy}</span></button>
    <button type="button" class="btn keep__close"><span>${ui.close}</span></button></div><p class="demo__note">${keep.note}</p></div>`;
  document.body.append(dlg);
  const img = dlg.querySelector('img') as HTMLImageElement;
  const save = dlg.querySelector('a') as HTMLAnchorElement;
  const copy = dlg.querySelector('.keep__copy') as HTMLButtonElement;
  const share = dlg.querySelector('.keep__share') as HTMLButtonElement;
  let file: File | null = null;
  share.addEventListener('click', () => { if (file) void navigator.share({ files: [file], title: brand, url: link() }).catch(() => {}); });
  const shutter = document.createElement('div');
  shutter.className = 'shutter';
  shutter.setAttribute('aria-hidden', 'true');
  document.body.append(shutter);
  let url = '';
  dlg.querySelector('.keep__close')?.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { src.lock(false); if (url) URL.revokeObjectURL(url); url = ''; });
  function link(): string { const f = src.finish?.(); return `${location.origin}${location.pathname}?light=${hhmm(src.minute()).replace(':', '')}&view=${src.progress().toFixed(4)}${f ? `&fin=${f.code}` : ''}`; }
  copy.addEventListener('click', async () => {
    const t = copy.querySelector('span') as HTMLElement;
    try { await navigator.clipboard.writeText(link()); t.textContent = keep.copied; } catch { t.textContent = link(); }
    setTimeout(() => { t.textContent = keep.copy; }, 2600);
  });

  return {
    open() {
      shutter.classList.remove('is-on');
      void shutter.offsetWidth;
      shutter.classList.add('is-on');
      const g = src.frame();
      // a print as tall or as wide as the screen it was taken on
      const tall = g.height > g.width, W = tall ? 1500 : 2000, IMG_H = tall ? 1760 : 1140, H = IMG_H + 340;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const c = cv.getContext('2d') as CanvasRenderingContext2D;
      c.fillStyle = '#f3eee5';
      c.fillRect(0, 0, W, H);
      // cover crop
      const iw = W - M * 2, ar = iw / IMG_H, sar = g.width / g.height;
      const sw = sar > ar ? g.height * ar : g.width, sh = sar > ar ? g.height : g.width / ar;
      c.drawImage(g, (g.width - sw) / 2, (g.height - sh) / 2, sw, sh, M, M, iw, IMG_H);
      const time = hhmm(src.minute());
      c.fillStyle = '#1b1a18';
      c.font = '300 118px Fraunces, Georgia, serif';
      c.textBaseline = 'alphabetic';
      c.fillText(time, M - 4, H - M - 12);
      c.textAlign = 'right';
      c.font = '400 46px Fraunces, Georgia, serif';
      c.fillText(brand, W - M, H - M - 62);
      c.font = '500 24px "IBM Plex Mono", monospace';
      c.fillStyle = '#6d655a';
      c.fillText(`${src.place()} · 38°N`.toUpperCase(), W - M, H - M - 18);
      const fin = src.finish?.();
      if (fin) c.fillText(fin.text.toUpperCase(), W - M, H - M - 128);
      c.fillStyle = '#e8a04a';
      c.beginPath(); c.arc(M + 400, H - M - 50, 22, 0, 7); c.fill();
      (dlg.querySelector('h2') as HTMLElement).textContent = `${src.place()}, ${time}`;
      img.width = W; img.height = H;
      img.alt = `${brand} — ${src.place()}, ${time}${fin ? ` · ${fin.text}` : ''}.`;
      cv.toBlob((b) => {
        if (!b) return;
        url = URL.createObjectURL(b);
        img.src = url;
        file = new File([b], `villa-meridiana-${time.replace(':', '')}.jpg`, { type: 'image/jpeg' });
        share.hidden = !navigator.canShare?.({ files: [file] });
        save.href = url;
        save.download = `villa-meridiana-${time.replace(':', '')}.jpg`;
        src.lock(true);
        dlg.showModal();
      }, 'image/jpeg', 0.93);
    },
  };
}
