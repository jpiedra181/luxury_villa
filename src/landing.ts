/**
 * Where the demo sends whoever wants one: the author's 3D services page, at its contact form, in the visitor's language, tagged with
 * the place of the link (`utm_content`) so the visit can be told apart in the author's statistics. Every link to jpiedra.com is built
 * here (the visit, its colophon and closing notice, the making-of pages). Pure: also imported at build time (vite.config.ts).
 * Clicks on these links are counted by the `data-landing` attribute (analytics.ts).
 */
export type LandingLang = 'en' | 'es';
/** where the link sits: the signature always on screen, the notice after the booking, the colophon, the making-of page */
export type LandingSpot = 'firma' | 'revelacion' | 'colofon' | 'making-of';

const PAGE: Record<LandingLang, string> = {
  es: 'https://jpiedra.com/experiencias-3d/',
  en: 'https://jpiedra.com/en/3d-experiences/',
};
const CAMPAIGN = { utm_source: 'demo', utm_medium: 'referral', utm_campaign: 'luxury-villa' };
const FORM = '#contact';

export function landingUrl(lang: LandingLang, spot: LandingSpot): string {
  return `${PAGE[lang]}?${new URLSearchParams({ ...CAMPAIGN, utm_content: spot })}${FORM}`;
}

/** `href` (escaped for an HTML attribute) and the spot it is counted under, for a link written as a string */
export function landingAttrs(lang: LandingLang, spot: LandingSpot): string {
  return `href="${landingUrl(lang, spot).replace(/&/g, '&amp;')}" data-landing="${spot}"`;
}
