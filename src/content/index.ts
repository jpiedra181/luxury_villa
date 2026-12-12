import { en, type Content } from './en';
import { es } from './es';

export type { Content, Stop, Kpi } from './en';

/**
 * One HTML per language (index.html = en, es/index.html = es: own <html lang>, title, meta, og image, so each is
 * indexable and shareable); the page's `lang` picks the copy. `paths` = where each locale lives (language switch).
 */
const all = { en, es } satisfies Record<string, Content>;
export type Locale = keyof typeof all;
export const locales = Object.keys(all) as Locale[];
export const paths: Record<Locale, string> = { en: '/', es: '/es/' };
export const locale: Locale = document.documentElement.lang.toLowerCase().startsWith('es') ? 'es' : 'en';
export const content: Content = all[locale];
