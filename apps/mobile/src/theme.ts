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

const light = {
  bg: '#F3F1EC', // warm paper: easier on the eyes outdoors than pure white
  card: '#FFFFFF',
  raised: '#FBFAF7',
  text: '#0F1626',
  muted: '#4D5668',
  line: '#DAD6CC',
  accent: '#1C5CFF',
  accentText: '#FFFFFF',
  accentSoft: '#E3EBFF',
  hex: '#1C5CFF',
  you: '#1C5CFF',
  rival: '#E8452C',
  fresh: '#FFB400', // new to you
  club: '#00A884',
  danger: '#C4314B',
  ok: '#138A43',
  warn: '#A86200',
  shadow: 'rgba(15, 22, 38, 0.10)',
};

const dark: typeof light = {
  bg: '#0B1020',
  card: '#151B2E',
  raised: '#1B2238',
  text: '#F2F4FA',
  muted: '#A3ACC2',
  line: '#273050',
  accent: '#6B97FF',
  accentText: '#0B1020',
  accentSoft: '#1E2A4D',
  hex: '#6B97FF',
  you: '#6B97FF',
  rival: '#FF6A4D',
  fresh: '#FFC83D',
  club: '#2ED3A8',
  danger: '#FF6B81',
  ok: '#4CD07D',
  warn: '#FFB347',
  shadow: 'rgba(0, 0, 0, 0.45)',
};

export const palettes = { light, dark };
export const colors: typeof light = { ...light };
export let scheme: Scheme = 'light';

export function applyScheme(s: Scheme | null | undefined) {
  scheme = s === 'dark' ? 'dark' : 'light';
  Object.assign(colors, palettes[scheme]);
}

/** The story-card and hero gradient: dusk over the prairie. */
export const dusk = ['#2A1B6B', '#6A3CFF', '#FF3D7F', '#FF8A3D'] as const;

export const type = {
  hero: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '800' as const, letterSpacing: -0.2 },
  h: { fontSize: 17, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  number: { fontVariant: ['tabular-nums'] as ('tabular-nums')[] },
};

export const radius = { card: 18, pill: 999, button: 14 };

/** Phones get one column; iPads and wide windows get side navigation and wider cards. */
export const WIDE = 768;
