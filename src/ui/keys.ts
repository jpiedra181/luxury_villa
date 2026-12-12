import type { ScrollApi } from '../scroll/scroll';

/**
 * Keyboard tour: ↓ → PageDown Space = next stop, ↑ ← PageUp Shift+Space = previous, Home = hero, End = the closing
 * form (after the last stop). A stop is 180 vh of scroll, so native arrow steps would take dozens of presses.
 * Repeated presses chain from the stop being travelled to, not from where the camera is mid-flight.
 * Ignored while typing, inside the dialog, with modifiers, and for Space/Enter on a focused control.
 * Also adds the skip link (first in the tab order) to the closing form.
 */
export function bindKeys(scroll: ScrollApi): void {
  const last = scroll.stopCount; // the closing form
  let goal = -1;
  let goalAt = 0;

  const go = (i: number): void => {
    goal = Math.max(-1, Math.min(last, i));
    goalAt = performance.now();
    scroll.scrollToStop(goal);
  };
  const ready = (): boolean => document.documentElement.hasAttribute('data-ready'); // not under the loader
  const current = (): number => (performance.now() - goalAt < 1900 ? goal : scroll.position(scroll.progress));

  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !ready()) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [contenteditable], dialog, [role=slider]') || document.querySelector('dialog[open]')) return;
    const onControl = !!t.closest('button, a');
    let to: number | null = null;
    switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': case 'PageDown': to = current() + 1; break;
      case 'ArrowUp': case 'ArrowLeft': case 'PageUp': to = current() - 1; break;
      case ' ': if (!onControl) to = current() + (e.shiftKey ? -1 : 1); break;
      case 'Home': to = -1; break;
      case 'End': to = last; break;
    }
    if (to === null) return;
    e.preventDefault();
    go(to);
  });

  // skip link (src/page.html) → closing form, then focus the form's first field once the finale is interactive
  const skip = document.querySelector('.skip[href="#finale"]') as HTMLElement;
  skip.addEventListener('click', (e) => {
    e.preventDefault();
    if (!ready()) return;
    goal = last;
    goalAt = performance.now();
    scroll.scrollToProgress(1, true);
    const finale = document.getElementById('finale') as HTMLElement;
    const t0 = performance.now();
    const focus = (): void => {
      if (!finale.inert) (finale.querySelector('input') as HTMLInputElement | null)?.focus();
      else if (performance.now() - t0 < 1500) requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
  });
}
