/**
 * Aviant's look: bold, map-first, readable in sunlight, with a dark mode.
 *
 * Ownership is never shown by colour alone: yours is solid with a heavy
 * outline, someone else's is lighter with a dashed outline, and maps carry a
 * legend with words. Colours are checked for contrast on both backgrounds.
 *
 * `colors` is one object that is swapped in place when the phone switches
 * between light and dark (the root layout re-renders everything on change),
 * so screens can keep importing it directly.
 */
export type Scheme = 'light' | 'dark';

/**
 * Colour themes. Each is triadic: three hues a third of the colour wheel apart
 * (primary, second = primary + 120 deg, third = primary - 120 deg), so the screen
 * stays balanced. Primary is the accent and "yours"; second marks other pilots;
 * third marks what's new to you and clubs. Shades are tuned for contrast on
 * white and on the dark background.
 */
export type ThemeId = 'sky' | 'violet' | 'teal' | 'ember';
interface Triad { name: string; light: [string, string, string]; dark: [string, string, string]; soft: string; softDark: string }
export const THEMES: Record<ThemeId, Triad> = {
  // Blue 222, rose 342, green 102: the default, white and blue.
  sky: { name: 'Sky', light: ['#1A5CFF', '#E0336B', '#4E9A1C'], dark: ['#6E9BFF', '#FF6F9B', '#8BD35A'], soft: '#E8EFFF', softDark: '#1C2A4F' },
  // Violet 250, coral 10, green 130.
  violet: { name: 'Violet', light: ['#5B3FF0', '#E5532D', '#2C9A4B'], dark: ['#9C89FF', '#FF8763', '#62D483'], soft: '#EEEAFF', softDark: '#271F4F' },
  // Teal 187, magenta 307, gold 67.
  teal: { name: 'Lagoon', light: ['#0A8796', '#B4359F', '#A88A00'], dark: ['#3CC6D6', '#E87AD5', '#E5C53A'], soft: '#E2F5F7', softDark: '#123A40' },
  // Ember 18, green 138, indigo 258.
  ember: { name: 'Ember', light: ['#E0561F', '#21915A', '#4F46D9'], dark: ['#FF8A57', '#55D18F', '#8F88FF'], soft: '#FDEDE5', softDark: '#45251A' },
};

/**
 * Hairlines and borders are see-through, so they blend into whatever they sit
 * on (cards, raised tiles, glass over the map) instead of one solid grey that
 * looks pasted on. On the plain background they match the old solid colours
 * (#E4E8F1 light, #262F4A dark).
 */
export const LINE = { light: 'rgba(28, 56, 130, 0.12)', dark: 'rgba(150, 170, 230, 0.2)' };

function palette(s: Scheme, t: ThemeId) {
  const th = THEMES[t] ?? THEMES.sky;
  const [p, second, third] = s === 'dark' ? th.dark : th.light;
  return s === 'dark' ? {
    bg: '#0B1020', card: '#141A2C', raised: '#1A2135', text: '#F2F4FA', muted: '#A3ACC2', line: LINE.dark, faint: '#56607C',
    accent: p, accentText: '#0B1020', accentSoft: th.softDark, hex: p, you: p, rival: second, fresh: third, club: third,
    danger: '#FF6B81', ok: '#4CD07D', warn: '#FFB347', shadow: 'rgba(0, 0, 0, 0.45)',
  } : {
    bg: '#FFFFFF', card: '#FFFFFF', raised: '#F5F7FC', text: '#0E1526', muted: '#5A6378', line: LINE.light, faint: '#B9C0CE',
    accent: p, accentText: '#FFFFFF', accentSoft: th.soft, hex: p, you: p, rival: second, fresh: third, club: third,
    danger: '#C4314B', ok: '#138A43', warn: '#A86200', shadow: 'rgba(14, 21, 38, 0.08)',
  };
}

export const palettes = { light: palette('light', 'sky'), dark: palette('dark', 'sky') };
export const colors: ReturnType<typeof palette> = { ...palettes.light };
export let scheme: Scheme = 'light';
export let themeId: ThemeId = 'sky';

export function applyScheme(s: Scheme | null | undefined, t: ThemeId = themeId) {
  scheme = s === 'dark' ? 'dark' : 'light';
  themeId = THEMES[t] ? t : 'sky';
  Object.assign(colors, palette(scheme, themeId));
}

/** The three theme hues, for swatches. */
export const triad = (t: ThemeId, s: Scheme = scheme) => (THEMES[t] ?? THEMES.sky)[s];

/** Hero and story-card gradient: deep to bright shades of the theme's primary. */
export function heroGradient(t: ThemeId = themeId): string[] {
  const p = THEMES[t]?.light[0] ?? THEMES.sky.light[0];
  return [shade(p, -0.55), shade(p, -0.25), p, shade(p, 0.35)];
}
/** @deprecated kept for older imports; follows the theme. */
export const dusk = heroGradient('sky');

/** Lighten (amt > 0) or darken (amt < 0) a #RRGGBB colour. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase()}`;
}

/** Spacing scale: one place to keep screens breathable. */
export const space = { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, xxl: 40 };

export const type = {
  hero: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '800' as const, letterSpacing: -0.2 },
  h: { fontSize: 17, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 24 },
  small: { fontSize: 13, lineHeight: 19 },
  number: { fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
};

export const radius = { card: 22, pill: 999, button: 16 };

/** Phones get one column; iPads and wide windows get side navigation and wider cards. */
export const WIDE = 768;
