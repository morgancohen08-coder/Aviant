/**
 * The app's name and look in one place. The name lives in brand.json (also
 * read by app.config.ts), so renaming is a one-file change.
 * "Aviant" is a working name, not final.
 */
import brand from '../brand.json';

export const APP_NAME = brand.name;
export const APP_SLUG = brand.slug;
export const APP_SCHEME = brand.scheme;

// Colours, type and dark mode live in theme.ts.
export { colors } from './theme';
/** Filled in before launch (STORE.md). Empty means "not set yet": the app says so plainly. */
export const SUPPORT_EMAIL: string = brand.supportEmail;
export const PRIVACY_URL: string = brand.privacyPolicyUrl;
export const TERMS_URL: string = brand.termsUrl;
