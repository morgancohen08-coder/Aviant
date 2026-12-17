import { describe, expect, it } from 'vitest';
import { newPasswordProblem, parseAuthLink } from '../src/auth-link.ts';

describe('parseAuthLink', () => {
  it('reads a password reset link', () => {
    expect(parseAuthLink('#access_token=a.b.c&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery'))
      .toEqual({ kind: 'recovery', accessToken: 'a.b.c', refreshToken: 'r1' });
  });
  it('ignores ordinary pages and other link types', () => {
    expect(parseAuthLink('')).toBeNull();
    expect(parseAuthLink('#')).toBeNull();
    expect(parseAuthLink('#section')).toBeNull();
    expect(parseAuthLink('#access_token=a&refresh_token=r&type=signup')).toBeNull();
    expect(parseAuthLink('#type=recovery&access_token=a')).toBeNull();
  });
  it('turns an expired link into plain words', () => {
    const r = parseAuthLink('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    expect(r).toEqual({ kind: 'error', message: 'That link has expired or was already used. Ask for a new one.' });
    expect(parseAuthLink('#error=server_error')?.kind).toBe('error');
  });
});

describe('newPasswordProblem', () => {
  it('needs 8 characters typed twice the same', () => {
    expect(newPasswordProblem('short', 'short')).toMatch(/8 characters/);
    expect(newPasswordProblem('longenough', 'longenougH')).toMatch(/match/);
    expect(newPasswordProblem('longenough', 'longenough')).toBe('');
  });
});

describe('authenticator helpers', () => {
  it('keeps only the six digits', async () => {
    const { cleanCode } = await import('../src/auth-link.ts');
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('123-4567')).toBe('123456');
  });
  it('unwraps the QR code SVG', async () => {
    const { qrSvgMarkup } = await import('../src/auth-link.ts');
    expect(qrSvgMarkup('<svg a="1"></svg>')).toBe('<svg a="1"></svg>');
    expect(qrSvgMarkup('data:image/svg+xml;utf-8,<svg></svg>')).toBe('<svg></svg>');
    expect(qrSvgMarkup('data:image/svg+xml;utf-8,%3Csvg%3E%3C%2Fsvg%3E')).toBe('<svg></svg>');
  });
});
