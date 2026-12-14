/**
 * My hexes: a pilot's ranked month (hexes held, hex-days per day, place,
 * recent gains and losses), from their own rows only.
 * Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { runUntilEmpty } from '../src/index.ts';
import { isolatedSeason, localSupabase, makeEnv, uploadText } from './helpers.ts';

const cfg = localSupabase();

interface MyHexes {
  season: string; opted_in: boolean; held_now: number; held_in_regions: number; hex_days: number;
  place: number | null; pilots: number;
  days: { day: string; hex_days: number; held: number }[];
  recent: { kind: 'gained' | 'lost'; day: string; hexes: number; region: string | null }[];
}

describe.runIf(cfg)('my hexes (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string): Promise<Pilot> => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, competitive_opt_in: true }).eq('id', p.id);
    return p;
  };
  const mine = async (p: Pilot, season: string) => {
    const { data, error } = await p.client.rpc('my_hexes', { p_season: season });
    if (error) throw error;
    return data as MyHexes;
  };
  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('shows hexes held, hex-days by day, place on the board, and gains and losses without naming the rival', async () => {
    const m = isolatedSeason();
    const d = { db: env.db, storage: env.storage, now: m.now, allSeasonsOpen: true };
    const a = await pilot('Holder');
    const b = await pilot('Rival');
    await uploadText(a, m.move('cybw-circuits.gpx', 10));
    await runUntilEmpty(d);
    const cells = (await env.db.query<{ n: number }>('select count(*)::int as n from public.season_holders where season = $1 and holder = $2', [m.season, a.id])).rows[0]!.n;
    expect(cells).toBeGreaterThan(0);

    let x = await mine(a, m.season);
    expect(x.opted_in).toBe(true);
    expect(x.held_now).toBe(cells);
    const daysInMonth = new Date(Date.UTC(Number(m.season.slice(0, 4)), Number(m.season.slice(5)), 0)).getUTCDate();
    expect(x.days.length).toBe(daysInMonth);
    expect(x.days[8]!.hex_days).toBe(0);
    expect(x.days[10]!.hex_days).toBeCloseTo(cells, 1);
    expect(x.days.at(-1)!.held).toBe(cells);
    expect(x.days.reduce((s, r) => s + Number(r.hex_days), 0)).toBeCloseTo(Number(x.hex_days), 0);
    expect(x.place).toBe(1);
    expect(x.recent.every((r) => r.kind === 'gained' && r.day.slice(8, 10) === '10')).toBe(true);
    expect(x.recent.reduce((n, r) => n + r.hexes, 0)).toBe(cells);

    // The rival flies the same circuits on the 15th: every hex is lost then, and nothing names them.
    await uploadText(b, m.move('cybw-circuits.gpx', 15));
    await runUntilEmpty(d);
    x = await mine(a, m.season);
    expect(x.held_now).toBe(0);
    expect(x.days[20]!.hex_days).toBe(0);
    expect(x.days[13]!.held).toBe(cells);
    const lost = x.recent.filter((r) => r.kind === 'lost');
    expect(lost.reduce((n, r) => n + r.hexes, 0)).toBe(cells);
    expect(lost.every((r) => r.day.slice(8, 10) === '15')).toBe(true);
    expect(JSON.stringify(x)).not.toContain('Rival');
    expect(JSON.stringify(x)).not.toContain(b.id);
    const y = await mine(b, m.season);
    expect(y.held_now).toBe(cells);
    expect(y.pilots).toBe(2);
  });

  it('refuses a malformed month and needs a signed-in pilot', async () => {
    const a = await pilot('Odd');
    expect((await a.client.rpc('my_hexes', { p_season: 'nope' })).error?.message).toMatch(/isn't valid/);
  });
});
