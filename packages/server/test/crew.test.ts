/**
 * Shared flights (option A) against a local Supabase: the uploader's code,
 * the crew member's full credit, the one-crew limit, no being in two aircraft
 * at once, leaving, deleting, and the same flight not counting twice.
 * Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('shared flights (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, now: () => Date.parse('2026-11-28T00:00:00Z') };
  const work = () => runUntilEmpty(deps);
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string): Promise<Pilot> => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, competitive_opt_in: true }).eq('id', p.id);
    return p;
  };
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[]) => (await env.db.query(sql, args)).rows as T[];
  const cells = async (p: Pilot) => Number((await q<{ n: string }>('select count(*) n from public.personal_cells where owner = $1', [p.id]))[0]!.n);
  const stamps = async (p: Pilot) => (await q<{ a: string }>('select airport_ident a from public.personal_airports where owner = $1 order by 1', [p.id])).map((r) => r.a);
  const points = async (p: Pilot) => Number((await q<{ s: string | null }>('select sum(points) s from public.daily_points where owner = $1', [p.id]))[0]!.s ?? 0);
  const code = async (p: Pilot, flightId: string) => {
    const { data, error } = await p.client.rpc('create_crew_invite', { p_flight: flightId });
    if (error) throw error;
    return data as string;
  };
  const accept = async (p: Pilot, c: string) => p.client.rpc('accept_crew_invite', { p_code: c });

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  it('gives the crew member the hexes, stamps and full points once they enter the code', async () => {
    const pic = await pilot('Instructor');
    const student = await pilot('Student');
    const { flightId } = await env.upload(pic, 'cybw-cyqf.gpx');
    await work();
    const c = await code(pic, flightId);
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    // A typo, or the uploader's own code, is refused in plain words.
    expect((await accept(student, 'ZZZZZZ')).error?.message).toMatch(/isn't valid or has expired/);
    expect((await accept(pic, c)).error?.message).toMatch(/You uploaded this flight/);

    const ok = await accept(student, ` ${c.toLowerCase()} `);
    expect(ok.error).toBeNull();
    expect(ok.data).toBe(flightId);
    await work();
    expect(await cells(student)).toBe(await cells(pic));
    expect(await stamps(student)).toEqual(['CYBW', 'CYQF']);
    expect(await points(student)).toBe(await points(pic));
    expect(await points(student)).toBeGreaterThan(0);

    // Each side sees the other by display name only, and the crew member gets the reveal.
    expect((await pic.client.rpc('my_flight_crew')).data).toEqual([{ flight_id: flightId, crew_name: 'Student' }]);
    expect(((await student.client.rpc('my_crew_flights')).data as { uploader_name: string }[])[0]!.uploader_name).toBe('Instructor');
    const reveal = (await student.client.rpc('my_flight_reveal', { p_flight: flightId })).data as { cells: { new: boolean }[]; totals: { airports: number } };
    expect(reveal.cells.every((x) => x.new)).toBe(true);
    expect(reveal.totals.airports).toBe(2);
    // The crew member can't see the uploader's flight row or file directly.
    expect((await student.client.from('flights').select('id').eq('id', flightId)).data).toEqual([]);
  });

  it('allows one crew member per flight (two scoring pilots per aircraft)', async () => {
    const pic = await pilot('Owner2');
    const first = await pilot('Crew2');
    const third = await pilot('Third');
    const { flightId } = await env.upload(pic, 'cybw-circuits.gpx');
    await work();
    const c = await code(pic, flightId);
    expect((await accept(first, c)).error).toBeNull();
    expect((await accept(third, c)).error?.message).toMatch(/isn't valid|already has/);
    const again = await pic.client.rpc('create_crew_invite', { p_flight: flightId });
    expect(again.error?.message).toMatch(/already has its crew member/);
  });

  it("won't put a pilot in two aircraft at once", async () => {
    const a = await pilot('PlaneA');
    const b = await pilot('PlaneB');
    const { flightId } = await env.upload(a, 'fast-piston-cybw-cyqf.gpx');
    await env.upload(b, 'tailwind-trainer-cybw-cyqf.gpx'); // B flew their own aircraft at the same time
    await work();
    const r = await accept(b, await code(a, flightId));
    expect(r.error?.message).toMatch(/already have a flight at that time/);
  });

  it('counts the flight once if the crew member also uploads their own copy', async () => {
    const a = await pilot('Uploader4');
    const b = await pilot('Crew4');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    expect((await accept(b, await code(a, flightId))).error).toBeNull();
    await work();
    const before = await points(b);
    const own = await env.upload(b, 'cybw-cyqf.kml'); // the same flight, exported again
    await work();
    expect((await q<{ status: string }>('select status from public.flights where id = $1', [own.flightId]))[0]!.status).toBe('duplicate');
    expect(await points(b)).toBe(before);
  });

  it('takes the flight off the crew member when they leave or the uploader deletes it', async () => {
    const a = await pilot('Uploader5');
    const b = await pilot('Crew5');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    expect((await accept(b, await code(a, flightId))).error).toBeNull();
    await work();
    expect(await cells(b)).toBeGreaterThan(0);

    // Leaving.
    expect((await b.client.rpc('remove_crew', { p_flight: flightId })).error).toBeNull();
    await work();
    expect(await cells(b)).toBe(0);
    expect(await stamps(b)).toEqual([]);
    expect(await points(b)).toBe(0);

    // Back on, then the uploader deletes the flight.
    expect((await accept(b, await code(a, flightId))).error).toBeNull();
    await work();
    expect(await cells(b)).toBeGreaterThan(0);
    await a.client.from('flights').delete().eq('id', flightId);
    await work();
    expect(await cells(b)).toBe(0);
    expect(await points(b)).toBe(0);
  });
});
