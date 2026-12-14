/**
 * Regions and crowns against a local Supabase. Skipped without one.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { gameConfig, parseOurAirports, regionCells } from '@airspace/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, syncRegions, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();
const SEASON = '2026-11';

describe.runIf(cfg)('regions and crowns (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, now: () => Date.parse('2026-11-28T00:00:00Z') };
  const work = () => runUntilEmpty(deps);
  const APT = `R${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string, title_style = 'neutral'): Promise<Pilot> => {
    const p = await env.newPilot();
    const { error } = await p.client.from('profiles').update({ display_name: name, home_airport: APT, competitive_opt_in: true, title_style }).eq('id', p.id);
    if (error) throw error;
    return p;
  };
  const standings = async (p: Pilot, kind: string, id: string, period: string, date: string) => {
    const { data, error } = await p.client.rpc('region_standings', { p_kind: kind, p_id: id, p_period: period, p_date: date });
    if (error) throw error;
    return data as { place: number; display_name: string; title_style: string; score: number; is_me: boolean }[];
  };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
    await syncRegions(env.db);
  });
  // Rankings are global, so only this test's pilots compete (test database only).
  beforeEach(async () => { await env.db.query('update public.profiles set competitive_opt_in = false'); });
  afterAll(async () => { await env.db.end(); });

  it('stores the configured regions and their hexes', async () => {
    const r = await env.db.query<{ id: string; n: number }>('select region_id as id, count(*)::int as n from public.region_cells group by 1 order by 1');
    expect(Object.fromEntries(r.rows.map((x) => [x.id, x.n]))).toEqual(
      Object.fromEntries(gameConfig.regions.areas.map((a) => [a.id, regionCells(a).length])));
  });

  it('crowns a region by points in its hexes, weekly and monthly, with the pilot’s chosen title form', async () => {
    const a = await pilot('Alpha', 'queen');
    const b = await pilot('Bravo', 'king');
    await env.upload(a, 'tailwind-trainer-cybw-cyqf.gpx'); // 23 Nov, trainer: 1 point per hex
    await env.upload(b, 'fast-piston-cybw-cyqf.gpx');      // 23 Nov, same route, high-performance: 0.5
    await work();
    const week = await standings(a, 'area', 'carstairs', 'week', '2026-11-23');
    // Alpha flew the route later that day, so holds the shared hexes; Bravo places
    // only if some hex was Bravo's alone, and then always behind.
    expect([week[0]!.place, week[0]!.display_name, week[0]!.title_style]).toEqual([1, 'Alpha', 'queen']);
    expect(week[0]!.is_me).toBe(true);
    if (week[1]) {
      expect([week[1].place, week[1].display_name, week[1].title_style]).toEqual([2, 'Bravo', 'king']);
      expect(Number(week[0]!.score)).toBeGreaterThan(Number(week[1].score));
    }
    // Every region's top three in one call matches the per-region standings.
    const { data: all, error } = await a.client.rpc('region_leaders', { p_period: 'week', p_date: '2026-11-23' });
    expect(error).toBeNull();
    const rows = all as { region_id: string; place: number; display_name: string; score: number }[];
    const regionsHeld = [...new Set(rows.map((r) => r.region_id))];
    expect(regionsHeld).toContain('carstairs');
    for (const id of regionsHeld) {
      const one = await standings(a, 'area', id, 'week', '2026-11-23');
      expect(rows.filter((r) => r.region_id === id).map((r) => [r.place, r.display_name, Number(r.score)]))
        .toEqual(one.slice(0, 3).map((r) => [r.place, r.display_name, Number(r.score)]));
    }
    const month = await standings(a, 'area', 'carstairs', 'month', '2026-11-01');
    expect(month[0]!.display_name).toBe('Alpha');
    // Nothing in Longview.
    expect(await standings(a, 'area', 'longview', 'week', '2026-11-23')).toEqual([]);
  });

  it('crowns an airport by days with a landing, so circuits add nothing', async () => {
    const lapper = await pilot('Lapper');
    const visitor = await pilot('Visitor');
    // Lapper flies circuits at Springbank on 14 Nov (many laps, one landing day).
    await env.upload(lapper, 'cybw-circuits.gpx');
    // Visitor departs Springbank twice (21 and 23 Nov): departures are not landings.
    await env.upload(visitor, 'cybw-cyqf.gpx');
    await env.upload(visitor, 'tailwind-trainer-cybw-cyqf.gpx');
    await work();
    const cybw = await standings(lapper, 'airport', 'CYBW', 'month', '2026-11-01');
    expect(cybw.map((r) => [r.display_name, Number(r.score)])).toEqual([['Lapper', 1]]);
    const cyqf = await standings(lapper, 'airport', 'CYQF', 'month', '2026-11-01');
    expect(cyqf.map((r) => [r.display_name, Number(r.score)])).toEqual([['Visitor', 2]]);
  });

  it('gives weekly crown bonuses only where at least two pilots competed', async () => {
    const a = await pilot('First');
    const b = await pilot('Second');
    const solo = await pilot('Solo');
    // Alone first: Solo is crowned at CYBW and in the Springbank-side sector, but nobody else
    // competed, so there's no bonus.
    await env.upload(solo, 'cybw-circuits.gpx'); // week of 9 Nov
    await work();
    expect((await standings(solo, 'airport', 'CYBW', 'week', '2026-11-14'))[0]!.display_name).toBe('Solo');
    const alone = (await a.client.rpc('leaderboard_crowns', { p_airport: APT, p_season: SEASON })).data as { display_name: string }[];
    expect(alone.find((r) => r.display_name === 'Solo')).toBeUndefined();

    await env.upload(a, 'tailwind-trainer-cybw-cyqf.gpx'); // week of 23 Nov: Carstairs, CYQF landing
    await env.upload(b, 'fast-piston-cybw-cyqf.gpx');      // week of 23 Nov: same route
    await work();
    const { data: board, error } = await a.client.rpc('leaderboard_crowns', { p_airport: APT, p_season: SEASON });
    expect(error).toBeNull();
    const by = Object.fromEntries(board.map((r: { display_name: string; bonus: number }) => [r.display_name, Number(r.bonus)]));
    const [b1, b2] = gameConfig.regions.weeklyBonus as number[];
    // CYQF is a one-day tie between the two, so it pays b1 and b2 between them. A region
    // pays only if both actually scored there (at least two contenders).
    expect(by['First']! + by['Second']!).toBeGreaterThanOrEqual(b1! + b2!);
    expect(by['First']!).toBeGreaterThan(0);
    expect(by['Second']!).toBeGreaterThan(0);
  });

  it('lets pilots choose how their title reads', async () => {
    const p = await pilot('Chooser');
    expect((await p.client.from('profiles').update({ title_style: 'queen' }).eq('id', p.id)).error).toBeNull();
    expect((await p.client.from('profiles').update({ title_style: 'emperor' }).eq('id', p.id)).error).not.toBeNull();
  });
});
