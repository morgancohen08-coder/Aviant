/**
 * Leaderboards: pilot and club boards by category and period.
 * Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, uploadText } from './helpers.ts';

const cfg = localSupabase();
const SAMPLES = join(import.meta.dirname, '../../../samples');
/** A sample's November 2026 flight moved to yesterday (Zulu), so it falls in the last 7 days. */
function yesterday(file: string): string {
  const d = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return readFileSync(join(SAMPLES, file), 'utf8').replace(/2026-11-\d\d/g, d);
}

describe.runIf(cfg)('leaderboards (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  const APT = `L${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const pilot = async (name: string, optIn = true) => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, home_airport: APT, competitive_opt_in: optIn }).eq('id', p.id);
    return p;
  };
  type Row = { rank: number; name: string; value: number; is_me: boolean; seed: string | null; members: number | null };

  let a: Awaited<ReturnType<typeof pilot>>, b: typeof a, shy: typeof a;
  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    a = await pilot('Board Alpha');
    b = await pilot('Board Bravo');
    shy = await pilot('Board Shy', false);
    await uploadText(a, yesterday('cybw-cyqf.gpx'));
    await uploadText(b, yesterday('cybw-circuits.gpx'));
    await uploadText(shy, yesterday('cybw-cyqf.gpx'));
    await runUntilEmpty(deps);
  });
  afterAll(async () => { await env.db.end(); });

  const board = async (category: string, period: string, who = a, boardKind = 'pilots', scope = 'home') => {
    const { data, error } = await who.client.rpc('leaderboard', { p_board: boardKind, p_category: category, p_period: period, p_scope: scope });
    if (error) throw new Error(error.message);
    return data as Row[];
  };

  it('ranks opted-in pilots at the home airport, highest first, and leaves out pilots who opted out', async () => {
    const rows = await board('new_hexes', '7d');
    expect(rows.map((r) => r.name)).toEqual(['Board Alpha', 'Board Bravo']); // the cross-country beats circuits
    expect(rows[0]!.value).toBeGreaterThan(rows[1]!.value);
    expect(rows[0]!.is_me).toBe(true);
    expect(rows[0]!.seed).toMatch(/^[0-9a-f]{32}$/);
    expect(rows.find((r) => r.name === 'Board Shy')).toBeUndefined();
  });

  it('counts days flown at most once per day, and all time includes the last 7 days', async () => {
    for (const r of await board('days_flown', '7d')) expect(r.value).toBe(1);
    const week = await board('distance', '7d');
    const all = await board('distance', 'all');
    for (const w of week) expect(all.find((x) => x.name === w.name)!.value).toBeGreaterThanOrEqual(w.value);
    expect((await board('airports', 'all')).find((r) => r.name === 'Board Alpha')!.value).toBeGreaterThanOrEqual(2);
  });

  it('adds up club members, and refuses periods or categories that do not exist', async () => {
    const name = `Board Club ${Math.random().toString(36).slice(2, 6)}`;
    expect((await a.client.rpc('create_team', { p_name: name })).error).toBeNull();
    const mine = (await board('new_hexes', 'all', a, 'clubs', 'all')).find((r) => r.name === name)!;
    const alpha = (await board('new_hexes', 'all')).find((r) => r.name === 'Board Alpha')!;
    expect(mine.value).toBe(alpha.value);
    expect(mine.members).toBe(1);
    expect(mine.is_me).toBe(true);
    await expect(board('crowns', '7d')).rejects.toThrow(/counted by month/);
    await expect(board('hours', 'all')).rejects.toThrow(/Unknown leaderboard category/);
    await expect(board('new_hexes', 'decade')).rejects.toThrow(/Unknown period/);
  });
});
