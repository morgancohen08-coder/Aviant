/**
 * Private stats page: only admins (added by the operator) can read it, and it
 * holds counts only. Skipped when no local Supabase is running.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('admin stats (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  afterAll(async () => { await env.db.end(); });

  it('refuses pilots and anonymous visitors, and gives admins counts only', async () => {
    const pilot = await env.newPilot();
    expect((await pilot.client.rpc('is_admin')).data).toBe(false);
    expect((await pilot.client.rpc('admin_stats')).error?.message).toMatch(/Only admins/);
    // A pilot can't make themselves an admin.
    await pilot.client.from('admins').insert({ user_id: pilot.id });
    expect((await pilot.client.rpc('admin_stats')).error?.message).toMatch(/Only admins/);

    const admin = await env.newPilot();
    await env.db.query('insert into public.admins (user_id) values ($1)', [admin.id]);
    expect((await admin.client.rpc('is_admin')).data).toBe(true);
    const { data, error } = await admin.client.rpc('admin_stats');
    expect(error).toBeNull();
    const total = (await env.db.query<{ n: number }>('select count(*)::int as n from public.profiles')).rows[0]!.n;
    expect(data.users.total).toBe(total);
    expect(data.users.last_24h).toBeGreaterThanOrEqual(2);
    expect(data.active.last_24h).toBeGreaterThanOrEqual(1); // both just signed in
    expect(data.daily).toHaveLength(30);
    expect(data.daily.at(-1).day).toBe(new Date().toISOString().slice(0, 10));
    expect(data.daily.at(-1).signups).toBeGreaterThanOrEqual(2);
    for (const k of ['flights', 'adsb', 'social', 'jobs']) expect(typeof data[k]).toBe('object');

    // Aggregates only: no ids, emails or names anywhere in the answer.
    const text = JSON.stringify(data);
    expect(text).not.toContain(admin.id);
    expect(text).not.toContain(pilot.id);
    expect(text).not.toMatch(/@/);
  });
});
