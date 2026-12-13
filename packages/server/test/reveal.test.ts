/**
 * The post-flight reveal call (my_flight_reveal) against a local Supabase:
 * route, hexes in order with new/known, takeovers with the previous holder's
 * name (only while they're opted in), airports and totals; owner only.
 * Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { gameConfig, parseOurAirports, planReveal, revealFrame } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES, uploadText } from './helpers.ts';

const cfg = localSupabase();

interface Reveal {
  flight: { id: string; status: string; hex_count: number; new_hex_count: number; new_airport_count: number };
  route: { type: string; coordinates: [number, number][][] } | null;
  cells: { cell: string; new: boolean; taken: boolean; taken_from: string | null }[];
  airports: { ident: string; name: string; lat: number; lon: number; new: boolean }[];
  totals: { hexes: number; airports: number };
}

describe.runIf(cfg)('post-flight reveal (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, now: () => Date.parse('2026-11-28T00:00:00Z') };
  const work = () => runUntilEmpty(deps);
  const APT = `R${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string): Promise<Pilot> => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, home_airport: APT, competitive_opt_in: true }).eq('id', p.id);
    return p;
  };
  const reveal = async (p: Pilot, flightId: string) => {
    const { data, error } = await p.client.rpc('my_flight_reveal', { p_flight: flightId });
    if (error) throw error;
    return data as Reveal | null;
  };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  it('returns the route, hexes, airports and totals for a first flight', async () => {
    const a = await pilot('Revealer');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    const r = (await reveal(a, flightId))!;
    expect(r.flight.status).toBe('scored');
    expect(r.route?.type).toBe('MultiLineString');
    expect(r.route!.coordinates.flat().length).toBeGreaterThan(100);
    expect(r.cells.length).toBe(r.flight.hex_count);
    expect(r.cells.every((c) => c.new)).toBe(true);
    expect(r.airports.map((x) => [x.ident, x.new])).toEqual([['CYBW', true], ['CYQF', true]]);
    expect(r.totals).toEqual({ hexes: r.flight.hex_count, airports: 2 });

    // The app's timeline accepts it as is and ends on these totals.
    const plan = planReveal({
      route: r.route!.coordinates,
      cells: r.cells.map((c) => ({ cell: BigInt(c.cell).toString(16), isNew: c.new, taken: c.taken, takenFrom: c.taken_from })),
      airports: r.airports.map((x) => ({ ...x, isNew: x.new })),
      totals: r.totals,
    }, gameConfig.hex.resolution);
    expect(revealFrame(plan, 0).counters.totalHexes).toBe(0);
    expect(revealFrame(plan, 1).counters).toMatchObject({ newHexes: r.flight.hex_count, newAirports: 2, totalHexes: r.flight.hex_count, totalAirports: 2 });

  });

  it('drops a stamp only for the upload that added the airport, even when an older flight comes in later', async () => {
    const a = await pilot('Stamp Collector');
    const text = readFileSync(join(SAMPLES, 'cybw-cyqf.gpx'), 'utf8');
    const later = await uploadText(a, text.replaceAll('2026-11-21T', '2026-11-25T'));
    await work();
    // An older flight over the same airports becomes their earliest visit, but they were already collected.
    const older = await uploadText(a, text.replaceAll('2026-11-21T', '2026-11-03T'));
    await work();
    const stamps = async (id: string) => (await reveal(a, id))!.airports.map((x) => [x.ident, x.new]);
    expect(await stamps(later)).toEqual([['CYBW', true], ['CYQF', true]]);
    expect(await stamps(older)).toEqual([['CYBW', false], ['CYQF', false]]);
    const { data: list } = await a.client.from('flights').select('id,new_airport_count').in('id', [later, older]);
    expect(Object.fromEntries(list!.map((f) => [f.id, f.new_airport_count]))).toEqual({ [later]: 2, [older]: 0 });

    // Deleting the flight that unlocked them doesn't hand the stamps to the other flight.
    expect((await a.client.from('flights').delete().eq('id', later)).error).toBeNull();
    await work();
    expect(await stamps(older)).toEqual([['CYBW', false], ['CYQF', false]]);
    expect((await reveal(a, older))!.totals.airports).toBe(2);
  });

  it('names the pilot a hex was taken from, only while they are opted in, and only to the owner', async () => {
    const first = await pilot('First Holder');
    const second = await pilot('Challenger');
    // Holders are global per season, so fly in a month no other test run uses.
    const year = 2100 + Math.floor(Math.random() * 800);
    const circuits = async (p: Pilot, day: number, hour = 17) => {
      const shifted = readFileSync(join(SAMPLES, 'cybw-circuits.gpx'), 'utf8').replaceAll('2026-11-14T17:', `${year}-03-${day}T${hour}:`);
      const path = `${p.id}/${crypto.randomUUID()}-circuits.gpx`;
      await p.client.storage.from('tracks').upload(path, new TextEncoder().encode(shifted));
      const { data, error } = await p.client.rpc('submit_flight', { p_file_path: path });
      if (error) throw error;
      await runUntilEmpty({ ...deps, now: () => Date.parse(`${year}-03-28T00:00:00Z`), allSeasonsOpen: true });
      return data as string;
    };
    await circuits(first, 14);
    const flightId = await circuits(second, 15); // the last pilot to fly a hex takes it
    const r = (await reveal(second, flightId))!;
    const taken = r.cells.filter((c) => c.taken);
    expect(taken.length).toBeGreaterThan(0);
    expect(taken.every((c) => c.taken_from === 'First Holder')).toBe(true);

    // Someone else can't read it.
    expect(await reveal(first, flightId)).toBeNull();

    // Once First Holder leaves the boards, the reveal stops naming them.
    await first.client.from('profiles').update({ competitive_opt_in: false }).eq('id', first.id);
    const after = (await reveal(second, flightId))!;
    expect(after.cells.filter((c) => c.taken).every((c) => c.taken_from === null)).toBe(true);
  });

  it('lets a pilot record that they accepted the welcome, and only that', async () => {
    const p = await env.newPilot();
    const ok = await p.client.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', p.id);
    expect(ok.error).toBeNull();
    const { data } = await p.client.from('profiles').select('onboarded_at').single();
    expect(data!.onboarded_at).not.toBeNull();
    const bad = await p.client.from('profiles').update({ created_at: '2000-01-01T00:00:00Z' }).eq('id', p.id);
    expect(bad.error).not.toBeNull();
  });
});
