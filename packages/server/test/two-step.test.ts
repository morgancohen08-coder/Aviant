/**
 * Two-step sign-in: once a pilot has a verified authenticator, a session that has only passed the
 * password (aal1) is refused by the Data API and storage until the code is entered (aal2).
 * Pilots without one are unaffected, and turning it off opens aal1 sessions again.
 */
import { createHmac } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

/** RFC 6238 code (SHA-1, 30 s, 6 digits) for a base32 secret, like an authenticator app. */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

describe.runIf(cfg)('two-step sign-in (local Supabase)', () => {
  let env: ReturnType<typeof makeEnv>;
  beforeAll(() => { env = makeEnv(cfg!); });
  afterAll(async () => { await env.db.end(); });

  const freshClient = () => createClient(cfg!.url, cfg!.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const canRead = async (c: SupabaseClient, id: string) => {
    const { data, error } = await c.from('profiles').select('id').eq('id', id);
    return !error && data?.length === 1;
  };
  const canUpload = async (c: SupabaseClient, id: string) =>
    !(await c.storage.from('tracks').upload(`${id}/${crypto.randomUUID()}-x.gpx`, new Blob(['<gpx/>']), { contentType: 'application/gpx+xml' })).error;

  it('closes data and storage to password-only sessions once an authenticator is added', async () => {
    const pilot = await env.newPilot();
    const { data: me } = await pilot.client.auth.getUser();
    const email = me.user!.email!;
    expect(await canRead(pilot.client, pilot.id)).toBe(true);

    const { data: enrolled, error } = await pilot.client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Aviant', friendlyName: 'Aviant' });
    expect(error).toBeNull();
    // An unconfirmed setup changes nothing.
    expect(await canRead(pilot.client, pilot.id)).toBe(true);
    const verified = await pilot.client.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code: totp(enrolled!.totp.secret) });
    expect(verified.error).toBeNull();
    expect(await canRead(pilot.client, pilot.id)).toBe(true);

    // A new sign-in with only the password.
    const c = freshClient();
    expect((await c.auth.signInWithPassword({ email, password: 'test-password-123' })).error).toBeNull();
    const aal = await c.auth.mfa.getAuthenticatorAssuranceLevel();
    expect(aal.data).toMatchObject({ currentLevel: 'aal1', nextLevel: 'aal2' });
    const refused = await c.from('profiles').select('id').eq('id', pilot.id);
    expect(refused.error?.message).toMatch(/authenticator/);
    expect((await c.rpc('bell_status')).error).not.toBeNull();
    expect(await canUpload(c, pilot.id)).toBe(false);

    // A wrong code is refused, the right one opens everything.
    expect((await c.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code: '000000' === totp(enrolled!.totp.secret) ? '111111' : '000000' })).error).not.toBeNull();
    // Each code works once; wait for the next window if the setup used this one.
    let code = totp(enrolled!.totp.secret);
    let ok = await c.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code });
    if (ok.error) {
      await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 500));
      code = totp(enrolled!.totp.secret);
      ok = await c.auth.mfa.challengeAndVerify({ factorId: enrolled!.id, code });
    }
    expect(ok.error).toBeNull();
    expect(await canRead(c, pilot.id)).toBe(true);
    expect(await canUpload(c, pilot.id)).toBe(true);

    // Turning it off opens password-only sessions again.
    expect((await c.auth.mfa.unenroll({ factorId: enrolled!.id })).error).toBeNull();
    const again = freshClient();
    await again.auth.signInWithPassword({ email, password: 'test-password-123' });
    expect(await canRead(again, pilot.id)).toBe(true);
  }, 60_000);

  it('leaves pilots without an authenticator, anonymous visitors and the worker alone', async () => {
    const pilot = await env.newPilot();
    expect(await canRead(pilot.client, pilot.id)).toBe(true);
    expect(await canUpload(pilot.client, pilot.id)).toBe(true);
    expect((await freshClient().rpc('push_public_key')).error?.hint).not.toBe('mfa_required');
    const { error } = await env.storage.client.from('profiles').select('id').limit(1);
    expect(error).toBeNull();
  });
});
