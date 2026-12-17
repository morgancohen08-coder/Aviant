/**
 * Competitive scoring against a local Supabase: class weights, the daily
 * taper, ties, takeovers, opt-in, leaderboards, ADS-B exclusion, deletion
 * and closed seasons. Skipped when no local Supabase is running.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gameConfig } from '@airspace/core';
import { adsbRule, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { FakeAdsb, isolatedSeason, localSupabase, makeEnv, uploadText } from './helpers.ts';

const cfg = localSupabase();
const IN_SEASON = () => Date.parse('2026-11-28T00:00:00Z');
const SEASON = '2026-11';

describe.runIf(cfg)('competitive scoring (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const adsb = new FakeAdsb({ 'C-GOOD': 'cybw-cyqf.gpx', 'C-WRNG': 'cybw-circuits.gpx' });
  const deps: ProcessDeps = { db: env.db, storage: env.storage, adsb, now: IN_SEASON };
  const work = (d: ProcessDeps = deps) => runUntilEmpty(d);
  // A home airport code unique to this run, so boards only show this run's pilots.
  const APT = `T${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  type Pilot = { id: string; client: SupabaseClient };

  async function pilot(name: string, optIn = true): Promise<Pilot> {
    const p = await env.newPilot();
    const { error } = await p.client.from('profiles')
      .update({ display_name: name, home_airport: APT, competitive_opt_in: optIn }).eq('id', p.id);
    if (error) throw error;
    return p;
  }
  const points = async (flightId: string) =>
    (await env.db.query<{ points: string }>('select points from public.daily_points where flight_id = $1', [flightId])).rows.map((r) => Number(r.points));
  const held = async (owner: string) =>
    (await env.db.query<{ n: number }>('select count(*)::int as n from public.season_holders where season = $1 and holder = $2', [SEASON, owner])).rows[0]!.n;
  const flight = async (id: string) => (await env.db.query('select * from public.flights where id = $1', [id])).rows[0];

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
  });
  // Holders are global, so start each test from an empty competitive map (test database only).
  beforeEach(async () => {
    await env.db.query('delete from public.daily_points');
    await env.db.query('delete from public.daily_distance');
  });
  afterAll(async () => { await env.db.end(); });

  it('gives one point per hex per day to a trainer flight and makes the pilot the holder', async () => {
    const m = isolatedSeason();
    const a = await pilot('Alpha');
    const flightId = await uploadText(a, m.move('cybw-circuits.gpx'));
    await work({ ...deps, now: m.now, allSeasonsOpen: true });
    const f = await flight(flightId);
    expect(f.aircraft_class).toBe('trainer');
    const pts = await points(flightId);
    expect(pts).toHaveLength(f.hex_count);
    expect(pts.every((p) => p === 1)).toBe(true);
    const heldIn = async (owner: string) => (await env.db.query<{ n: number }>('select count(*)::int as n from public.season_holders where season = $1 and holder = $2', [m.season, owner])).rows[0]!.n;
    expect(await heldIn(a.id)).toBe(f.hex_count);
    // The board ranks by hex-days held: from the 14th, about 17.3 days to the end of a 31-day month (16.3 for 30).
    const { data: board } = await a.client.rpc('leaderboard_held', { p_airport: APT, p_season: m.season });
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ rank: 1, display_name: 'Alpha', hexes_now: f.hex_count, is_me: true });
    const perHex = Number(board[0].hex_days) / f.hex_count;
    expect(perHex).toBeGreaterThan(13);
    expect(perHex).toBeLessThan(18);
  });

  it('counts a hex once per day even if crossed many times', async () => {
    const a = await pilot('Circuits');
    const { flightId } = await env.upload(a, 'cybw-circuits.gpx');
    await work();
    const r = await env.db.query('select cell, count(*)::int as n from public.daily_points where flight_id = $1 group by cell having count(*) > 1', [flightId]);
    expect(r.rows).toEqual([]);
  });

  it('scores a turboprop at its class weight, even when the pilot claimed trainer', async () => {
    const a = await pilot('Turbo');
    const { flightId } = await env.upload(a, 'turboprop-cybw-cyqf.gpx', undefined, 'trainer');
    await work();
    const f = await flight(flightId);
    expect(f.aircraft_class).toBe('turboprop');
    expect(f.class_bumped).toBe(true);
    const pts = await points(flightId);
    expect(pts.length).toBeGreaterThan(0);
    expect(pts.every((p) => p === 0.25)).toBe(true);
  });

  it('tapers points after 4 airborne hours in a day and gives none after 5', async () => {
    const a = await pilot('Longday');
    const { flightId } = await env.upload(a, 'long-day-cybw-loop.gpx');
    await work();
    const f = await flight(flightId);
    expect(f.airborne_sec / 3600).toBeGreaterThan(5.5);
    const rows = (await env.db.query<{ points: string; off: number }>(
      `select dp.points, fc.airborne_offset_sec as off from public.daily_points dp
       join public.flight_cells fc on fc.flight_id = dp.flight_id and fc.cell = dp.cell where dp.flight_id = $1`, [flightId])).rows;
    for (const r of rows) {
      if (r.off <= 4 * 3600) expect(Number(r.points)).toBe(1);
      else expect(Number(r.points)).toBeLessThan(1);
      expect(r.off).toBeLessThan(5 * 3600);
    }
    expect(rows.some((r) => Number(r.points) < 1)).toBe(true);
    // Hexes crossed after hour 5 stay on the personal map, they just earn nothing.
    expect(rows.length).toBeLessThan(f.hex_count);
    const { count } = await a.client.from('personal_cells').select('*', { count: 'exact', head: true });
    expect(count).toBe(f.hex_count);
    // Distance: full for 4 hours, half-weighted on average for the 5th, none after.
    const d = (await env.db.query<{ points: string }>('select points from public.daily_distance where owner = $1', [a.id])).rows;
    expect(d).toHaveLength(1);
    const share = Number(d[0]!.points) / f.airborne_km;
    const expected = 4.5 / (f.airborne_sec / 3600);
    expect(share).toBeGreaterThan(expected - 0.05);
    expect(share).toBeLessThan(expected + 0.05);
  });

  it('applies the taper over a rolling 12 hours, with no reset at midnight Zulu', async () => {
    const a = await pilot('Twoflights');
    // The long loop (15:00Z to about 21:00Z on 24 Nov, 5.9 airborne hours).
    const long = await env.upload(a, 'long-day-cybw-loop.gpx');
    await work();
    expect((await points(long.flightId)).length).toBeGreaterThan(0);
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { SAMPLES } = await import('./helpers.ts');
    // The circuits file moved to another time (a new file, so not a duplicate).
    const circuitsAt = async (hourPrefix: string) => {
      const shifted = readFileSync(join(SAMPLES, 'cybw-circuits.gpx'), 'utf8').replaceAll('2026-11-14T17:', hourPrefix);
      const path = `${a.id}/${crypto.randomUUID()}-moved.gpx`;
      await a.client.storage.from('tracks').upload(path, new TextEncoder().encode(shifted));
      const { data } = await a.client.rpc('submit_flight', { p_file_path: path });
      await work();
      expect((await flight(data)).status).toBe('scored');
      return data as string;
    };
    // Just after midnight Zulu: a new UTC day, but still inside the 12 hours, so nothing.
    expect(await points(await circuitsAt('2026-11-25T01:'))).toEqual([]);
    // About 13 hours after the loop landed (next morning in Calgary): full points again.
    expect(gameConfig.scoring.taperWindowHours).toBe(12);
    const fresh = await points(await circuitsAt('2026-11-25T10:'));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((p) => p === 1)).toBe(true);
  });

  it('gives a hex to the last pilot to fly it, by flight time, and records the takeover', async () => {
    const m = isolatedSeason();
    const d = { ...deps, now: m.now, allSeasonsOpen: true };
    const a = await pilot('First');
    const b = await pilot('Second');
    const holderOf = async (cell: string) =>
      (await env.db.query<{ holder: string }>('select holder from public.season_holders where season = $1 and cell = $2', [m.season, cell])).rows[0]?.holder;
    const aFlight = await uploadText(a, m.move('cybw-circuits.gpx', 14));
    await work(d);
    const cellsOf = async (id: string) => (await env.db.query<{ cell: string }>('select cell::text from public.flight_cells where flight_id = $1', [id])).rows.map((r) => r.cell);
    const shared = await cellsOf(aFlight);
    for (const c of shared) expect(await holderOf(c)).toBe(a.id);

    // Second flies the same circuits the next day: every hex changes hands, and the flight records it.
    const bFlight = await uploadText(b, m.move('cybw-circuits.gpx', 15));
    await work(d);
    for (const c of shared) expect(await holderOf(c)).toBe(b.id);
    const { data: taken } = await b.client.rpc('my_flight_takeovers', { p_flight: bFlight });
    expect(taken.length).toBe(shared.length);
    expect(taken.every((t: { previous_holder_name: string }) => t.previous_holder_name === 'First')).toBe(true);
    const { data: peek } = await a.client.rpc('my_flight_takeovers', { p_flight: bFlight });
    expect(peek).toEqual([]);

    // A flight uploaded late but flown earlier (the 13th) doesn't take anything back: order is by flight time.
    await uploadText(a, m.move('cybw-circuits.gpx', 13));
    await work(d);
    for (const c of shared) expect(await holderOf(c)).toBe(b.id);

    // First flies again on the 20th and takes them back; deleting that flight hands them to Second again.
    const again = await uploadText(a, m.move('cybw-circuits.gpx', 20));
    await work(d);
    for (const c of shared) expect(await holderOf(c)).toBe(a.id);
    await a.client.from('flights').delete().eq('id', again);
    await work(d);
    for (const c of shared) expect(await holderOf(c)).toBe(b.id);

    // Hex-days: First held from the 13th to the 15th, Second from the 15th on, so Second leads.
    const { data: board } = await a.client.rpc('leaderboard_held', { p_airport: APT, p_season: m.season });
    expect(board.map((r: { display_name: string }) => r.display_name)).toEqual(['Second', 'First']);
    expect(Number(board[1].hex_days)).toBeGreaterThan(0);
  });

  it('builds the club map with armor once membership counts, and replays it when pilots join', async () => {
    const m = isolatedSeason();
    const d = { ...deps, now: m.now, allSeasonsOpen: true };
    const a = await pilot('Club A1'), b = await pilot('Club A2'), rival = await pilot('Club B1');
    const tag = Math.random().toString(36).slice(2, 7);
    // Production rule (a local `npm run try` may have left testing mode on in this database).
    await env.db.query(`insert into public.game_settings (key, value) values ('club_join_next_week', 'true') on conflict (key) do update set value = excluded.value`);
    const { data: codeA, error: eA } = await a.client.rpc('create_team', { p_name: `Alpha ${tag}` });
    expect(eA).toBeNull();
    await uploadText(a, m.move('cybw-circuits.gpx', 10));
    await work(d);
    const clubMap = async (p: Pilot) => (await p.client.rpc('club_map', { p_season: m.season }).select('cell::text, team_name, armor, is_mine')).data as { cell: string; team_name: string; armor: number; is_mine: boolean }[];
    // Production rule: membership counts from the next Monday, so this past flight isn't on the club map.
    expect(await clubMap(a)).toEqual([]);

    // As in testing mode (`npm run try`), membership counting from the start: joining replays the month.
    const fromStart = async (p: Pilot) => {
      await env.db.query(`update public.team_members set effective_from = '-infinity' where member = $1 and left_at is null`, [p.id]);
      await env.db.query(`insert into public.jobs (kind, payload) values ('recompute_season', jsonb_build_object('season', $1::text))`, [m.season]);
    };
    await fromStart(a);
    await work(d);
    let map = await clubMap(a);
    expect(map.length).toBeGreaterThan(0);
    expect(map.every((c) => c.is_mine && c.armor === 1)).toBe(true);

    // A second member flies the same hexes later: armor 2. Joining queues the replay by itself.
    const { error: eJoin } = await b.client.rpc('join_team', { p_code: codeA });
    expect(eJoin).toBeNull();
    await fromStart(b);
    await uploadText(b, m.move('cybw-circuits.gpx', 11));
    await work(d);
    map = await clubMap(a);
    expect(map.every((c) => c.armor === 2)).toBe(true);

    // A rival club's pilot takes one layer off; the hexes stay Alpha's at 1.
    await rival.client.rpc('create_team', { p_name: `Bravo ${tag}` });
    await fromStart(rival);
    await uploadText(rival, m.move('cybw-circuits.gpx', 12));
    await work(d);
    map = await clubMap(a);
    expect(map.every((c) => c.is_mine && c.armor === 1)).toBe(true);
    // Twice more by the rival: the first empties the armor and the hex jumps straight to Bravo at 1.
    await uploadText(rival, m.move('cybw-circuits.gpx', 13));
    await work(d);
    map = await clubMap(rival);
    expect(map.every((c) => c.team_name === `Bravo ${tag}` && c.is_mine && c.armor === 1)).toBe(true);
  });

  it('replays only the touched hexes per upload and ends up exactly where a full replay of the month does', async () => {
    const m = isolatedSeason();
    const d = { ...deps, now: m.now, allSeasonsOpen: true };
    const [a, b, c] = [await pilot('Part A'), await pilot('Part B'), await pilot('Part C')];
    const tag = Math.random().toString(36).slice(2, 7);
    await env.db.query(`insert into public.game_settings (key, value) values ('club_join_next_week', 'true') on conflict (key) do update set value = excluded.value`);
    await a.client.rpc('create_team', { p_name: `Part ${tag}` });
    await env.db.query(`update public.team_members set effective_from = '-infinity' where member = $1 and left_at is null`, [a.id]);
    // Overlapping flights in mixed upload order, same day and different days.
    await uploadText(b, m.move('cybw-cyqf.gpx', 9));
    await uploadText(a, m.move('cybw-circuits.gpx', 10));
    await uploadText(c, m.move('tailwind-trainer-cybw-cyqf.gpx', 9, 18));
    await uploadText(a, m.move('cybw-cyqf.gpx', 8));
    await uploadText(b, m.move('cybw-circuits.gpx', 10, 20));
    await work(d);
    const state = async () => ({
      ranked: (await env.db.query(`select cell::text, holder, at from public.ranked_changes where season = $1 order by cell, at, holder`, [m.season])).rows,
      clubs: (await env.db.query(`select cell::text, team_id, armor, at from public.club_cells where season = $1 order by cell`, [m.season])).rows,
    });
    const partial = await state();
    expect(partial.ranked.length).toBeGreaterThan(0);
    expect(partial.clubs.length).toBeGreaterThan(0);
    await env.db.query(`insert into public.jobs (kind, payload) values ('recompute_season', jsonb_build_object('season', $1::text))`, [m.season]);
    await work(d);
    expect(await state()).toEqual(partial);
  });

  it('lets testing mode count club members from the start, and production from next Monday', async () => {
    const c = await env.db.connect();
    try {
      await c.query('begin');
      const setNextWeek = (on: boolean) => c.query(`insert into public.game_settings (key, value) values ('club_join_next_week', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(on)]);
      await setNextWeek(true);
      const next = new Date((await c.query<{ t: string }>(`select to_char(public.club_effective_from() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as t`)).rows[0]!.t);
      expect(next.getTime()).toBeGreaterThan(Date.now());
      expect(next.getUTCDay()).toBe(1);
      expect(next.getUTCHours()).toBe(0);
      await setNextWeek(false);
      expect((await c.query<{ t: string }>('select public.club_effective_from()::text as t')).rows[0]!.t).toBe('-infinity');
    } finally {
      await c.query('rollback');
      c.release();
    }
  });

  it('keeps pilots who have not opted in off the competitive map and boards', async () => {
    const m = isolatedSeason();
    const SEASON = m.season;
    const shy = await pilot('Shy', false);
    const flightId = await uploadText(shy, m.move('cybw-circuits.gpx'));
    await work({ ...deps, now: m.now, allSeasonsOpen: true });
    expect((await points(flightId)).length).toBeGreaterThan(0); // earned, so opting in later counts
    expect((await env.db.query<{ n: number }>('select count(*)::int as n from public.season_holders where season = $1 and holder = $2', [SEASON, shy.id])).rows[0]!.n).toBe(0);
    const { data: map } = await shy.client.rpc('competitive_map', { p_season: SEASON });
    expect(map).toEqual([]);
    const { data: board } = await shy.client.rpc('leaderboard_new', { p_airport: APT, p_season: SEASON });
    expect(board.find((r: { is_me: boolean }) => r.is_me)).toBeUndefined();
    // Opting in puts the hexes on the map with no re-upload.
    await shy.client.from('profiles').update({ competitive_opt_in: true }).eq('id', shy.id);
    await work({ ...deps, now: m.now, allSeasonsOpen: true });
    expect((await env.db.query<{ n: number }>('select count(*)::int as n from public.season_holders where season = $1 and holder = $2', [SEASON, shy.id])).rows[0]!.n).toBeGreaterThan(0);
  });

  it('deletes a flight whose ADS-B track is somewhere else, keeping only the reason (Morgan)', async () => {
    const a = await pilot('Wrongtail');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx', 'C-WRNG');
    await work();
    expect(await flight(flightId)).toBeUndefined();
    const { count } = await a.client.from('personal_cells').select('*', { count: 'exact', head: true });
    expect(count).toBe(0);
    const { data } = await a.client.from('adsb_rejections').select('registration, reason').eq('flight_id', flightId);
    expect(data).toEqual([{ registration: 'C-WRNG', reason: expect.stringContaining("doesn't match") }]);
  });

  it('with verified-only on, a flight ADS-B couldn\'t confirm stays on the personal map without points', async () => {
    adsbRule.required = true;
    try {
      const a = await pilot('Nodata');
      const { flightId } = await env.upload(a, 'cybw-cyqf.gpx', 'C-NONE');
      await work();
      const f = await flight(flightId);
      expect(f.status).toBe('scored');
      expect(await points(flightId)).toEqual([]);
      const { count } = await a.client.from('personal_cells').select('*', { count: 'exact', head: true });
      expect(count).toBe(f.hex_count);
    } finally { adsbRule.required = false; }
  });

  it('counts a flight that passed the ADS-B check', async () => {
    const a = await pilot('Goodtail');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx', 'C-GOOD');
    await work();
    expect((await points(flightId)).length).toBe((await flight(flightId)).hex_count);
  });

  it('ranks the new-hexes and distance boards', async () => {
    const a = await pilot('Farflier');
    const b = await pilot('Homebody');
    await env.upload(a, 'cybw-cyqf.gpx');
    await env.upload(b, 'cybw-circuits.gpx');
    await work();
    const { data: newBoard } = await a.client.rpc('leaderboard_new', { p_airport: APT, p_season: SEASON });
    const names = newBoard.map((r: { display_name: string }) => r.display_name);
    expect(names.indexOf('Farflier')).toBeLessThan(names.indexOf('Homebody'));
    const { data: dist } = await a.client.rpc('leaderboard_distance', { p_airport: APT, p_season: SEASON });
    expect(dist[0].display_name).toBe('Farflier');
    expect(Number(dist[0].distance_points)).toBeGreaterThan(100);
    expect(dist.find((r: { display_name: string }) => r.display_name === 'Homebody')).toBeTruthy();
  });

  it('does not score uploads for a season that closed (personal map only)', async () => {
    const a = await pilot('Late');
    const { flightId } = await env.upload(a, 'cybw-circuits.gpx');
    await work({ ...deps, now: () => Date.parse('2026-12-12T00:00:00Z') });
    const f = await flight(flightId);
    expect(f.status).toBe('scored');
    expect(await points(flightId)).toEqual([]);
    expect(f.new_hex_count).toBe(f.hex_count);
  });

  it('scores an old flight when the local testing switch keeps every season open', async () => {
    const a = await pilot('Tester');
    const { flightId } = await env.upload(a, 'cybw-circuits.gpx');
    await work({ ...deps, now: () => Date.parse('2026-12-12T00:00:00Z'), allSeasonsOpen: true });
    expect((await points(flightId)).length).toBeGreaterThan(0);
  });
});
