/**
 * Login replay: the ranked map as it was at my last visit, and the other
 * pilots' flights since then, hex by hex. Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapReplayFrame, planMapReplay, type MapReplayInput } from '@airspace/core';
import { runUntilEmpty } from '../src/index.ts';
import { isolatedSeason, localSupabase, makeEnv, uploadText } from './helpers.ts';

const cfg = localSupabase();
type Replay = MapReplayInput & { season: string; until: string };

describe.runIf(cfg)('login replay (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string, ranked = true): Promise<Pilot> => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, competitive_opt_in: ranked }).eq('id', p.id);
    return p;
  };
  const replay = async (p: Pilot, season: string) => {
    const { data, error } = await p.client.rpc('map_replay', { p_season: season });
    if (error) throw error;
    return data as Replay;
  };
  const seed = async (p: Pilot) => (await env.db.query<{ s: string }>('select md5(id::text) as s from public.profiles where id = $1', [p.id])).rows[0]!.s;
  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('starts from my last visit and flies the other pilots\' hexes since, ending on the map as it is now', async () => {
    const m = isolatedSeason();
    const d = { db: env.db, storage: env.storage, now: m.now, allSeasonsOpen: true };
    const me = await pilot('Watcher');
    const rival = await pilot('Rival');
    const blocked = await pilot('Blocked');
    const quiet = await pilot('Unranked', false);
    await uploadText(me, m.move('cybw-circuits.gpx', 10));
    await runUntilEmpty(d);

    // First visit: nothing to replay; looking sets the clock.
    let r = await replay(me, m.season);
    expect(r.legs).toEqual([]);
    expect((await me.client.rpc('mark_map_seen', { p_until: r.until })).error).toBeNull();
    const mine = (await env.db.query<{ cell: string }>('select cell::text from public.season_holders where season = $1 and holder = $2', [m.season, me.id])).rows.map((x) => x.cell);
    expect(mine.length).toBeGreaterThan(0);

    // Since then: a rival takes my circuits, a blocked pilot and an unranked pilot fly too, and so do I.
    await me.client.rpc('block_pilot', { p_seed: await seed(blocked) });
    await uploadText(rival, m.move('cybw-circuits.gpx', 15));
    await uploadText(blocked, m.move('cybw-cyqf.gpx', 16));
    await uploadText(quiet, m.move('cybw-cyqf.gpx', 17));
    await uploadText(me, m.move('cybw-steep-turns.gpx', 18));
    await runUntilEmpty(d);

    r = await replay(me, m.season);
    expect(r.pilots.map((p) => p.name)).toEqual(['Rival']);
    expect(r.pilots[0]!.seed).toBe(await seed(rival));
    expect(r.legs).toHaveLength(1);
    // Never ids, registrations or times of day; only the order.
    const text = JSON.stringify({ ...r, until: '' });
    for (const secret of [rival.id, me.id, blocked.id, 'Blocked', 'Unranked', 'T1', 'T2']) expect(text).not.toContain(secret);
    // Before: my hexes as I left them. The rival's leg takes every one of them.
    expect(r.before.length).toBe(mine.length);
    expect(r.before.every((b) => b.mine)).toBe(true);
    const takes = r.legs[0]!.cells.filter((x) => x.o !== null).map((x) => x.c);
    expect(new Set(takes)).toEqual(new Set(mine));

    // Played to the end, the replay lands on the map as it is now.
    const plan = planMapReplay(r);
    const start = mapReplayFrame(plan, 0);
    expect(start.cells.length).toBe(mine.length);
    expect(start.cells.every((x) => x.mine)).toBe(true);
    const end = mapReplayFrame(plan, plan.totalMs);
    const now = (await me.client.rpc('competitive_map', { p_season: m.season }).select('cell::text, is_me')).data as unknown as { cell: string; is_me: boolean }[];
    const nowMine = new Map(now.map((x) => [BigInt(x.cell).toString(16), x.is_me]));
    for (const c of end.cells) expect(nowMine.get(c.cell)).toBe(c.mine);

    // Watched: nothing left to replay.
    await me.client.rpc('mark_map_seen', { p_until: r.until });
    r = await replay(me, m.season);
    expect(r.legs).toEqual([]);
  });

  it('refuses a malformed month', async () => {
    const a = await pilot('Odd');
    expect((await a.client.rpc('map_replay', { p_season: 'nope' })).error?.message).toMatch(/isn't valid/);
  });
});
