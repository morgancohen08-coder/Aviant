/**
 * The website's Home Screen icon colour. iOS takes the Apple touch icon once,
 * when the site is added to the Home Screen, and a web app can't change it
 * afterwards (nor offer dark or tinted versions). So the colour is picked in
 * Safari before adding: it swaps the page's manifest and apple-touch-icon links, and is kept
 * for later visits. Inside the installed app the picker shows how to redo it.
 * The store app switches icons in place (appIcon.ts).
 */
import icons from '../../app-icons.json';
import { t } from './i18n';

export type AppIconId = string;
export const APP_ICONS = icons as { id: string; name: string; bg: string; top: string; bottom: string; cell: string }[];

const KEY = 'aviant.webIcon';
const installed = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true);

function stored(): AppIconId {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v && APP_ICONS.some((i) => i.id === v) ? v : APP_ICONS[0]!.id;
  } catch { return APP_ICONS[0]!.id; }
}

function setLink(rel: string, href: string) {
  let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) { link = document.createElement('link'); link.rel = rel; document.head.appendChild(link); }
  if (link.getAttribute('href') !== href) link.href = href;
}

/**
 * Points both places Safari may take the Home Screen icon from at the chosen
 * colour: the manifest (preferred since iOS 17.4 when one is linked) and the
 * Apple touch icon.
 */
function apply(id: AppIconId) {
  if (typeof document === 'undefined') return;
  const first = id === APP_ICONS[0]!.id;
  setLink('manifest', first ? '/manifest.webmanifest' : `/manifest-${id}.webmanifest`);
  setLink('apple-touch-icon', first ? '/icons/apple-touch-icon.png' : `/icons/apple-touch-icon-${id}.png`);
}

/** In a browser tab the pick sets the icon Add to Home Screen will use; once installed it can't change. */
export const canChangeIcon = () => !installed();
export const currentIcon = (): AppIconId => stored();
export async function setIcon(id: AppIconId) {
  try { globalThis.localStorage?.setItem(KEY, id); } catch { /* blocked storage: applies this visit only */ }
  apply(id);
}
/** On start-up: put back the colour picked on an earlier visit. */
export function restoreIcon() { if (!installed()) apply(stored()); }
export const iconNote = (): string | null => installed()
  ? t('To change it, remove Aviant from the Home Screen, pick a colour here in Safari, then add it again.')
  : t('Used when you add Aviant to the Home Screen.');
