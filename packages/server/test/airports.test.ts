/**
 * Airports, stamps, the airports board and register-based classes, against a
 * local Supabase. Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseFaaAcftRef, parseFaaMaster, parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, importRegistry, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { FakeAdsb, localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();
const SEASON = '2026-11';
const text = (p: string) => readFileSync(join(SAMPLES, p), 'utf8');

describe.runIf(cfg)('airports and aircraft types (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, adsb: new FakeAdsb({ 'C-WRNG': 'cybw-circuits.gpx' }), now: () => Date.parse('2026-11-28T00:00:00Z') };
  const work = () => runUntilEmpty(deps);
  const APT = `A${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  type Pilot = { id: string; client: SupabaseClient };
  const pilot = async (name: string, home = APT): Promise<Pilot> => {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ display_name: name, home_airport: home, competitive_opt_in: true }).eq('id', p.id);
    return p;
  };
  const flight = async (id: string) => (await env.db.query('select * from public.flights where id = $1', [id])).rows[0];
  const stamps = async (p: Pilot) => ((await p.client.from('personal_airports').select('airport_ident')).data ?? []).map((r) => r.airport_ident).sort();

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(text('airports/ourairports-alberta.csv')));
    const refs = parseFaaAcftRef(text('registry/faa/ACFTREF.txt'));
    await importRegistry(env.db, parseFaaMaster(text('registry/faa/MASTER.txt'), refs));
  });
  afterAll(async () => { await env.db.end(); });

  it('records the departure and landing airports and collects them as stamps', async () => {
    const a = await pilot('Stamper');
    const { flightId } = await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    const visits = (await a.client.from('flight_visits').select('airport_ident, kind').eq('flight_id', flightId).order('visited_at')).data;
    expect(visits).toEqual([{ airport_ident: 'CYBW', kind: 'departure' }, { airport_ident: 'CYQF', kind: 'landing' }]);
    expect(await stamps(a)).toEqual(['CYBW', 'CYQF']);
    expect((await flight(flightId)).new_airport_count).toBe(2);
    // Circuits at Springbank afterwards: nothing new.
    const second = await env.upload(a, 'cybw-circuits.gpx');
    await work();
    expect((await flight(second.flightId)).new_airport_count).toBe(0);
  });

  it('rejects a mountain drive between two airports, using their elevations', async () => {
    const a = await pilot('Driver');
    const { flightId } = await env.upload(a, 'mountain-drive-cybw-cyba.gpx');
    await work();
    const f = await flight(flightId);
    expect(f.status).toBe('rejected');
    expect(f.rejection_code).toBe('GROUND_TRAVEL');
    expect(await stamps(a)).toEqual([]);
  });

  it('lets pilots read airport data but not each other’s stamps', async () => {
    const a = await pilot('Private');
    await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    const b = await pilot('Nosy');
    const { data } = await b.client.from('airports').select('name').eq('ident', 'CYBW').single();
    expect(data!.name).toMatch(/Springbank/);
    expect(await stamps(b)).toEqual([]);
    const peek = await b.client.from('flight_visits').select('*');
    expect(peek.data).toEqual([]);
  });

  it('rebuilds the collection when a flight is deleted', async () => {
    const a = await pilot('Deleter');
    await env.upload(a, 'cybw-circuits.gpx');
    const xc = await env.upload(a, 'cybw-cyqf.gpx');
    await work();
    expect(await stamps(a)).toEqual(['CYBW', 'CYQF']);
    await a.client.from('flights').delete().eq('id', xc.flightId);
    await work();
    expect(await stamps(a)).toEqual(['CYBW']);
  });

  it('ranks new airports this season, and leaves out flights that failed ADS-B', async () => {
    const BOARD = `${APT}B`;
    const far = await pilot('Explorer', BOARD);
    const home = await pilot('Local', BOARD);
    const cheat = await pilot('Wrongtail', BOARD);
    await env.upload(far, 'cybw-cyqf.gpx');
    await env.upload(home, 'cybw-circuits.gpx');
    await env.upload(cheat, 'cybw-cyqf.gpx', 'C-WRNG');
    await work();
    const { data: board } = await far.client.rpc('leaderboard_airports', { p_airport: BOARD, p_season: SEASON });
    const by = Object.fromEntries(board.map((r: { display_name: string; new_airports: number }) => [r.display_name, r.new_airports]));
    expect(by).toEqual({ Explorer: 2, Local: 1 });
    // The failed flight still fills Wrongtail's own collection.
    expect(await stamps(cheat)).toEqual(['CYBW', 'CYQF']);
  });

  it('scores in the class the register gives the aircraft, even if the pilot claimed lower', async () => {
    const a = await pilot('Registered');
    const { flightId } = await env.upload(a, 'cybw-circuits.gpx', 'N12PCT', 'trainer');
    await work();
    const f = await flight(flightId);
    expect(f.registry_class).toBe('turboprop');
    expect(f.aircraft_class).toBe('turboprop');
    expect(f.class_bumped).toBe(true);
  });

  it('keeps the claimed class when the register agrees or has no class', async () => {
    const a = await pilot('Honest');
    const c172 = await env.upload(a, 'cybw-circuits.gpx', 'n172ts', 'trainer');
    await work();
    expect(await flight(c172.flightId)).toMatchObject({ registry_class: 'trainer', aircraft_class: 'trainer', class_bumped: false });
    const sr22t = await env.upload(a, 'cybw-cyqf.gpx', 'N22TST', 'high_performance');
    await work();
    expect(await flight(sr22t.flightId)).toMatchObject({ registry_class: 'high_performance', aircraft_class: 'high_performance', class_bumped: false });
    const jet = await env.upload(a, 'tailwind-trainer-cybw-cyqf.gpx', 'N525JT', 'trainer');
    await work();
    expect(await flight(jet.flightId)).toMatchObject({ registry_class: null, aircraft_class: 'trainer', class_bumped: false });
  });

  it('looks up Canadian registrations from the Transport Canada register', async () => {
    const { parseCcar } = await import('@airspace/core');
    await importRegistry(env.db, parseCcar(readFileSync(join(SAMPLES, 'registry/tc/carscurr.txt'), 'latin1')));
    const a = await pilot('Canuck');
    const { flightId } = await env.upload(a, 'cybw-circuits.gpx', 'C-GPCX', 'trainer');
    await work();
    expect(await flight(flightId)).toMatchObject({ registry_class: 'turboprop', aircraft_class: 'turboprop', class_bumped: true });
  });
});
