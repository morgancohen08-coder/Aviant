/**
 * The app's name and look in one place. The name lives in brand.json (also
 * read by app.config.ts), so renaming is a one-file change.
 * "Aerohex" is a working name, not final.
 */
import brand from '../brand.json';

export const APP_NAME = brand.name;
export const APP_SLUG = brand.slug;
export const APP_SCHEME = brand.scheme;

export const colors = {
  bg: '#F6F7F9',
  card: '#FFFFFF',
  text: '#14181F',
  muted: '#5B6573',
  line: '#E2E6EB',
  accent: '#1F6FEB',
  accentText: '#FFFFFF',
  hex: '#1F6FEB',
  danger: '#C4314B',
  ok: '#1A7F37',
  warn: '#9A6700',
};
