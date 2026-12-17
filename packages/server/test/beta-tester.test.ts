/**
 * Beta testers: every pilot who signs up while game_settings.beta_open is true is marked, only the
 * server sets the mark, and the public profile carries it for the "Beta tester" tag.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('beta testers (local Supabase)', () => {
  let env: ReturnType<typeof makeEnv>;
  const setOpen = (open: boolean) =>
    env.db.query(`update public.game_settings set value = to_jsonb($1::boolean) where key = 'beta_open'`, [open]);

  beforeAll(() => { env = makeEnv(cfg!); });
  afterAll(async () => { await setOpen(true); await env.db.end(); });

  it('marks pilots who join during the beta, and not after it', async () => {
    const during = await env.newPilot();
    await setOpen(false);
    const after = await env.newPilot();
    await setOpen(true);
    const { rows } = await env.db.query(`select id, beta_tester from public.profiles where id = any($1)`, [[during.id, after.id]]);
    const mark = Object.fromEntries(rows.map((r) => [r.id, r.beta_tester]));
    expect(mark[during.id]).toBe(true);
    expect(mark[after.id]).toBe(false);
  });

  it("a pilot can't set or clear the mark themselves", async () => {
    const p = await env.newPilot();
    const { error } = await p.client.from('profiles').update({ beta_tester: false }).eq('id', p.id);
    expect(error).toBeTruthy();
    const { rows } = await env.db.query(`select beta_tester from public.profiles where id = $1`, [p.id]);
    expect(rows[0].beta_tester).toBe(true);
  });

  it('the public profile shows the tag', async () => {
    const p = await env.newPilot();
    const seed = (await env.db.query(`select md5($1::text) as s`, [p.id])).rows[0].s;
    const { data, error } = await p.client.rpc('pilot_profile', { p_seed: seed });
    expect(error).toBeNull();
    expect(data.beta_tester).toBe(true);
  });
});
