/**
 * Magnetic buttons (mouse / trackpad only, off with reduced motion): pill buttons lean a few px towards the pointer. One rAF loop
 * that sleeps once they have settled; it uses the CSS `translate` property, so it composes with any transform they already animate.
 * There is no drawn cursor: the native one is the one.
 */
const MAGNETIC = '.btn';

export function initPointer(): void {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let magnet: HTMLElement | null = null;
  let lastMagnet: HTMLElement | null = null; // released magnet, eased back to rest by the loop
  const pull = { x: 0, y: 0, tx: 0, ty: 0 };
  let raf = 0;

  const loop = (): void => {
    pull.x += (pull.tx - pull.x) * 0.18;
    pull.y += (pull.ty - pull.y) * 0.18;
    const el = magnet ?? lastMagnet;
    if (el) el.style.translate = `${pull.x.toFixed(2)}px ${pull.y.toFixed(2)}px`;
    const moving = Math.abs(pull.tx - pull.x) + Math.abs(pull.ty - pull.y) > 0.05;
    if (!magnet && lastMagnet && !moving) { lastMagnet.style.translate = ''; lastMagnet = null; }
    raf = moving ? requestAnimationFrame(loop) : 0;
  };
  const wake = (): void => { if (!raf) raf = requestAnimationFrame(loop); };

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const m = (e.target as HTMLElement).closest<HTMLElement>(MAGNETIC);
    if (!m && !magnet) return;
    if (m !== magnet) {
      if (magnet && m) magnet.style.translate = ''; // straight from one magnet to another: snap the old one back
      else if (magnet) lastMagnet = magnet;
      if (m) { lastMagnet?.style.removeProperty('translate'); lastMagnet = null; pull.x = pull.y = 0; }
      magnet = m;
      pull.tx = pull.ty = 0;
    }
    if (magnet) {
      // measured at rest: the lean must not feed back into itself
      const r = magnet.getBoundingClientRect();
      const dx = e.clientX - (r.left - pull.x + r.width / 2), dy = e.clientY - (r.top - pull.y + r.height / 2);
      pull.tx = Math.max(-6, Math.min(6, dx * 0.22));
      pull.ty = Math.max(-5, Math.min(5, dy * 0.3));
    }
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    if (magnet) { lastMagnet = magnet; magnet = null; pull.tx = pull.ty = 0; wake(); }
  });
}
