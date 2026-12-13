/** In a browser there is no home-screen icon to change: the picker explains that. */
import icons from '../../app-icons.json';

export type AppIconId = string;
export const APP_ICONS = icons as { id: string; name: string; bg: string; top: string; bottom: string; cell: string }[];
export const canChangeIcon = () => false;
export const currentIcon = (): AppIconId => 'sky';
export async function setIcon(_id: AppIconId) { /* not available on the web */ }
