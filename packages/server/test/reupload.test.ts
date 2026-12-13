/**
 * Deleting a flight and uploading it again must not gain anything: every
 * count, board, challenge and the ranked map end up exactly where they were.
 * Skipped without a local Supabase.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { isolatedSeason, localSupabase, makeEnv, uploadText } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('delete and upload again (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  const work = () => runUntilEmpty(deps);
  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('restores the same totals instead of adding to them', async () => {
    // A month no other test uses, so their flights over the same hexes can't change ours mid-test.
    const m = isolatedSeason();
    const me = await env.newPilot();
    const rival = await env.newPilot();
    for (const p of [me, rival]) await p.client.from('profiles').update({ competitive_opt_in: true }).eq('id', p.id);
    await uploadText(rival, m.move('cybw-cyqf.gpx'));
    await work();
    const first = { flightId: await uploadText(me, m.move('tailwind-trainer-cybw-cyqf.gpx')) };
    await uploadText(me, m.move('cybw-circuits.gpx'));
    await work();

    const snapshot = async () => {
      const progress = (await me.client.rpc('my_progress')).data as Record<string, unknown>;
      const q = async (sql: string) => (await env.db.query(sql, [me.id])).rows;
      return {
        progress,
        personal: await q('select count(*)::int as n from public.personal_cells where owner = $1'),
        airports: await q('select count(*)::int as n from public.personal_airports where owner = $1'),
        challenge: await q(`select public.challenge_progress($1, k, '${m.season}-23') as v from unnest(array['new_hexes','new_airports','flights','days','distance_nm']) k`),
        ranked: await q('select count(*)::int as n from (select distinct on (season, cell) holder from public.ranked_changes order by season, cell, at desc, seq desc) x where holder = $1'),
        takeovers: await q('select count(*)::int as n from public.flight_takeovers t join public.flights f on f.id = t.flight_id where f.owner = $1'),
        coins: await q('select coalesce(sum(amount), 0)::int as n from public.coin_ledger where pilot = $1'),
      };
    };
    const before = await snapshot();
    expect(Number((before.personal[0] as { n: number }).n)).toBeGreaterThan(0);

    expect((await me.client.from('flights').delete().eq('id', first.flightId)).error).toBeNull();
    await work();
    await uploadText(me, m.move('tailwind-trainer-cybw-cyqf.gpx'));
    await work();
    expect(await snapshot()).toEqual(before);
    // And a fresh replay of the month agrees (same-second ties resolve the same way).
    await env.db.query(`insert into public.jobs (kind, payload) values ('recompute_season', jsonb_build_object('season', $1::text))`, [m.season]);
    await work();
    expect(await snapshot()).toEqual(before);
  });
});
