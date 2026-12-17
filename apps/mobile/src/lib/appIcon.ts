/**
 * The home-screen icon colour (expo-alternate-app-icons). Native only; needs a
 * development or store build (not in a browser). Untested on a device so far.
 */
import { getAppIconName, setAlternateAppIcon, supportsAlternateIcons } from 'expo-alternate-app-icons';
import icons from '../../app-icons.json';
import { t } from './i18n';

export type AppIconId = string;
export const APP_ICONS = icons as { id: string; name: string; bg: string; top: string; bottom: string; cell: string }[];
const nativeName = (id: string) => `Icon${id[0]!.toUpperCase()}${id.slice(1)}`;

export const canChangeIcon = () => { try { return supportsAlternateIcons; } catch { return false; } };
export function currentIcon(): AppIconId {
  try {
    const n = getAppIconName();
    return APP_ICONS.find((i) => nativeName(i.id) === n)?.id ?? 'sky';
  } catch { return 'sky'; }
}
export async function setIcon(id: AppIconId) {
  await setAlternateAppIcon(id === APP_ICONS[0]!.id ? null : nativeName(id));
}
/** Nothing to restore: the phone remembers the icon itself. */
export function restoreIcon() { /* native keeps it */ }
export const iconNote = (): string | null => (canChangeIcon() ? null : t('Works in the installed app only.'));
