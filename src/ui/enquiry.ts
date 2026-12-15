import { content, locale } from '../content';
import { landingAttrs } from '../landing';

/**
 * Closing enquiry, written as one sentence ("My name is … I would like to see the villa at 19:20 …"). In the tour the hour is
 * a list and the sundial at once: picking one moves the sun (and the light of the room), dragging the sun changes the sentence; asking
 * for it puts the last lamp out. It behaves like a real form (validation, sending state), but nothing leaves the page: submitting opens a native <dialog>
 * explaining the project is fictional, with the author's credit and the link to his 3D page (landing.ts, `revelacion`).
 * `lock` freezes the page scroll while the dialog is open; `lights(false)` dims the room.
 */
/** hours offered for the visit: first sun to last lamp */
const VISITS = Array.from({ length: 16 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`);
export interface EnquiryApi { hour(text: string): void }
export function createEnquiry(host: HTMLElement, lock: (on: boolean) => void = () => {}, live?: { lights(on: boolean): void; pickHour(min: number): void }): EnquiryApi {
  const { enquiry: q, demo, author, ui } = content;
  const field = (name: string, type: string, label: string, ac: string): string =>
    `<span class="enq__f"><input name="${name}" type="${type}" autocomplete="${ac}" required placeholder="${label}" aria-label="${label[0].toUpperCase() + label.slice(1)}" aria-describedby="enq-err-${name}" size="${label.length}" /></span>`;
  const when = `<select name="light" aria-label="${q.light}">${VISITS.map((t) => `<option${t === '19:00' ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  const say = q.sentence.replace('{name}', field('name', 'text', q.name, 'name')).replace('{email}', field('email', 'email', q.email, 'email')).replace('{hour}', when);

  host.innerHTML = `<form class="enq" novalidate>
    <p class="eyebrow">${q.eyebrow}</p>
    <p class="enq__say">${say}</p>
    <p class="enq__fin" hidden></p>
    <p class="enq__errs"><em id="enq-err-name" class="enq__err" role="alert"></em><em id="enq-err-email" class="enq__err" role="alert"></em></p>
    <div class="enq__end"><button type="submit" class="btn btn--solid enq__submit"><span>${q.submit}</span></button>${live ? `<small>${q.hint}</small>` : ''}</div>
  </form>`;
  // the blanks grow with what is written
  host.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => { i.size = Math.max(i.placeholder.length, i.value.length + 1); }));

  const dialog = document.createElement('dialog');
  dialog.className = 'demo';
  dialog.setAttribute('aria-labelledby', 'demo-title');
  dialog.setAttribute('data-lenis-prevent', '');
  const to = landingAttrs(locale, 'revelacion');
  const newTab = `<span class="sr-only"> ${ui.newTab}</span>`;
  const authorLink = `<a ${to} target="_blank" rel="noopener">${author.name}${newTab}</a>`;
  dialog.innerHTML = `<div class="demo__box"><p class="eyebrow">${demo.eyebrow}</p>
    <h2 id="demo-title">${demo.title}</h2>
    <p>${demo.body.replace('{author}', authorLink)}</p>
    <p class="demo__note">${demo.note}</p>
    <div class="demo__actions">
      <a class="btn btn--solid" ${to} target="_blank" rel="noopener">${demo.link} <span aria-hidden="true">&nearr;</span>${newTab}</a>
      <button type="button" class="btn" data-close>${demo.close}</button>
    </div></div>`;
  document.body.append(dialog);

  const form = host.querySelector('form') as HTMLFormElement;
  const finLine = form.querySelector('.enq__fin') as HTMLElement;
  document.addEventListener('vm:finishes', (e) => {
    const list = (e as CustomEvent<string[]>).detail;
    finLine.hidden = !list.length;
    finLine.textContent = list.length ? content.finishes.enquiry.replace('{list}', list.length > 1 ? list.slice(0, -1).join(', ') + content.finishes.and + list[list.length - 1] : list[0]) : '';
  });
  const submit = form.querySelector('.enq__submit') as HTMLButtonElement;
  const label = submit.querySelector('span') as HTMLElement;
  const fields: [HTMLInputElement, string][] = [
    [form.elements.namedItem('name') as HTMLInputElement, q.errors.name],
    [form.elements.namedItem('email') as HTMLInputElement, q.errors.email],
  ];

  const check = (input: HTMLInputElement, msg: string): boolean => {
    const ok = input.value.trim() !== '' && input.checkValidity();
    // aria-invalid="" would mean false for assistive tech: set an explicit "true", remove when valid
    if (ok) input.removeAttribute('aria-invalid');
    else input.setAttribute('aria-invalid', 'true');
    (form.querySelector(`#enq-err-${input.name}`) as HTMLElement).textContent = ok ? '' : msg;
    return ok;
  };
  // once a field has been flagged, re-check it as the user types
  fields.forEach(([input, msg]) => input.addEventListener('input', () => input.hasAttribute('aria-invalid') && check(input, msg)));

  let busy = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    const bad = fields.filter(([input, msg]) => !check(input, msg));
    if (bad.length) { bad[0][0].focus(); return; }
    busy = true;
    submit.classList.add('is-sending');
    label.textContent = q.sending;
    // a short "sending" beat, as a real form would have, then the reveal
    setTimeout(() => {
      live?.lights(false);
      setTimeout(() => { lock(true); dialog.showModal(); }, live ? 2600 : 0);
    }, 900);
  });

  // backdrop = a press that starts AND ends outside the box (a text selection released outside, or the dialog's
  // own scrollbar, also target the <dialog> element itself)
  const outside = (e: MouseEvent): boolean => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let downOutside = false;
  dialog.addEventListener('pointerdown', (e) => { downOutside = e.target === dialog && outside(e); });
  dialog.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-close]') || (downOutside && e.target === dialog && outside(e))) dialog.close();
    downOutside = false;
  });
  dialog.addEventListener('close', () => {
    lock(false);
    live?.lights(true);
    form.reset();
    busy = false;
    submit.classList.remove('is-sending');
    label.textContent = q.submit;
  });
  // the sundial's hour is one more option of the list, in its place, while it is not one of the round ones
  const list = form.elements.namedItem('light') as HTMLSelectElement;
  const own = document.createElement('option');
  list.addEventListener('change', () => { const [h, m] = list.value.split(':').map(Number); live?.pickHour(h * 60 + m); });
  form.addEventListener('reset', () => setTimeout(() => { if (shown) set(shown); }, 0));
  let shown = '';
  const set = (text: string): void => {
    if (VISITS.includes(text)) { own.remove(); list.value = text; return; }
    own.textContent = own.value = text;
    list.add(own, VISITS.findIndex((t) => t > text) >= 0 ? [...list.options].find((o) => o !== own && o.value > text) ?? null : null);
    list.value = text;
  };
  return { hour(text) { if (text !== shown) { shown = text; set(text); } } };
}
