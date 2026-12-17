/**
 * The app's languages: English, French (Quebec) and Spanish (US).
 *
 * English is written in the code as it is shown, and is the key: `t('Save')`.
 * French and Spanish live in `i18n/fr.ts` and `i18n/es.ts`, keyed by that
 * English. A missing entry falls back to English, and the i18n test fails, so
 * nothing ships half translated. `{name}` in a string is filled from vars.
 *
 * The language is picked in Settings (Auto follows the phone). Changing it
 * re-renders the app from the root, like the appearance does.
 */
import { fr } from './i18n/fr';
import { es } from './i18n/es';

export type Lang = 'en' | 'fr' | 'es';
export type LangSetting = 'system' | Lang;
export const LANGS: Lang[] = ['en', 'fr', 'es'];
/** Each language's name in itself, so a pilot can always find their own. */
export const LANG_NAMES: Record<Lang, string> = { en: 'English', fr: 'Français', es: 'Español' };

const DICTS: Record<Lang, Record<string, string> | null> = { en: null, fr, es };
let lang: Lang = 'en';

/** The phone's (or browser's) first language we have, else English. */
export function deviceLanguage(): Lang {
  const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator;
  const wanted: string[] = [...(nav?.languages ?? []), nav?.language ?? ''];
  try { wanted.push(Intl.DateTimeFormat().resolvedOptions().locale); } catch { /* no Intl */ }
  for (const w of wanted) {
    const base = (w || '').toLowerCase().slice(0, 2);
    if (base === 'fr' || base === 'es' || base === 'en') return base;
  }
  return 'en';
}

export function resolveLanguage(setting: LangSetting): Lang {
  return setting === 'system' ? deviceLanguage() : setting;
}

/** Called from the root layout before the tree renders. */
export function applyLanguage(next: Lang) {
  lang = next;
  const doc = (globalThis as { document?: { documentElement?: { lang: string } } }).document;
  if (doc?.documentElement) doc.documentElement.lang = locale();
}

export const currentLanguage = () => lang;

/** For dates and numbers: English, Quebec French, US Spanish. */
export const locale = () => ({ en: 'en-US', fr: 'fr-CA', es: 'es-US' } as const)[lang];

type Vars = Record<string, string | number | null | undefined>;

function fill(s: string, vars?: Vars) {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m)) : s;
}

/** The text in the pilot's language. */
export function t(english: string, vars?: Vars): string {
  return fill(DICTS[lang]?.[english] ?? english, vars);
}

/**
 * Singular or plural by count. French treats 0 and 1 as singular; English and
 * Spanish only 1. `{n}` is the count.
 */
export function tn(n: number, one: string, other: string, vars?: Vars): string {
  const single = lang === 'fr' ? Math.abs(n) < 2 : n === 1;
  return t(single ? one : other, { n, ...vars });
}

/** A translation that may not exist (text from the server or core): English when we have none. */
export function tMaybe(english: string | null | undefined): string {
  return english ? DICTS[lang]?.[english] ?? english : '';
}

/**
 * Marks English kept in module-level data (lists, tables) for translation
 * without translating it yet: the language isn't known when modules load.
 * Show it with `t(value)` at render time. The i18n test collects these too.
 */
export const N_ = <S extends string>(english: S): S => english;
