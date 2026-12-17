/**
 * Reads what a Supabase email link puts after `#` when it sends the pilot back
 * to the website (implicit flow): a session for a password reset, or an error
 * such as an expired link. Anything else (an ordinary page) gives null.
 */
export type AuthLink =
  | { kind: 'recovery'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string };

export const MIN_PASSWORD_LENGTH = 8;

export function parseAuthLink(hash: string): AuthLink | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  const p = new URLSearchParams(raw);
  const error = p.get('error_description') ?? p.get('error');
  if (error) {
    const code = p.get('error_code');
    // Pilots see their own words, not the server's.
    const message = code === 'otp_expired'
      ? 'That link has expired or was already used. Ask for a new one.'
      : 'That link didn\'t work. Ask for a new one.';
    return { kind: 'error', message };
  }
  if (p.get('type') !== 'recovery') return null;
  const accessToken = p.get('access_token');
  const refreshToken = p.get('refresh_token');
  if (!accessToken || !refreshToken) return null;
  return { kind: 'recovery', accessToken, refreshToken };
}

/** Empty string when the new password can be saved, otherwise what to fix. */
export function newPasswordProblem(password: string, again: string): string {
  if (password.length < MIN_PASSWORD_LENGTH) return `Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== again) return 'The passwords don\'t match.';
  return '';
}

/** The six digits of an authenticator code, whatever spaces or dashes were typed or pasted with them. */
export function cleanCode(typed: string): string {
  return typed.replace(/\D/g, '').slice(0, 6);
}

/** Supabase gives the authenticator QR code as SVG, sometimes behind a data-URI prefix and sometimes URL-encoded; this returns the bare `<svg>` markup. */
export function qrSvgMarkup(qr: string): string {
  let s = qr.trim();
  if (s.startsWith('data:')) s = s.slice(s.indexOf(',') + 1);
  if (!s.startsWith('<') && /%3C/i.test(s)) s = decodeURIComponent(s);
  return s;
}
