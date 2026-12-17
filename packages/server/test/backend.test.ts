/**
 * End-to-end backend tests against a local Supabase (`npx supabase start`).
 * Skipped automatically when no local Supabase is running (e.g. in CI for now).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { gameConfig } from '@airspace/core';
import { FakeAdsb, localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
// Inside the November 2026 season the samples were flown in.
const NOW = () => Date.parse('2026-11-28T00:00:00Z');

describe.runIf(cfg)('backend (local Supabase)', () => {
  // Built only when a local Supabase is running; describe bodies run even when skipped.
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const adsb = new FakeAdsb({ 'C-GOOD': 'cybw-cyqf.gpx', 'C-WRNG': 'cybw-circuits.gpx', 'C-DOWN': 'error' });
  const deps: ProcessDeps = { db: env.db, storage: env.storage, adsb, now: NOW };
  const work = () => runUntilEmpty(deps);
  const flight = async (id: string) => (await env.db.query('select * from public.flights where id = $1', [id])).rows[0];

  beforeAll(async () => {
    // Start from an empty queue so other runs' leftovers don't interfere.
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
  });
  afterAll(async () => { await env.db.end(); });

  it('gives new pilots a private pseudonymous profile they can edit', async () => {
    const pilot = await env.newPilot();
    const { data } = await pilot.client.from('profiles').select('*').single();
    expect(data.display_name).toMatch(/^Pilot-/);
    expect(data.competitive_opt_in).toBe(false);
    const upd = await pilot.client.from('profiles').update({ display_name: 'Morgan', home_airport: 'CYBW' }).eq('id', pilot.id).select().single();
    expect(upd.data.home_airport).toBe('CYBW');
  });

  it('scores an upload and fills the personal map', async () => {
    const pilot = await env.newPilot();
    const { flightId } = await env.upload(pilot, 'cybw-circuits.gpx');
    await work();
    const { data: f } = await pilot.client.from('flights').select('*').eq('id', flightId).single();
    expect(f.status).toBe('scored');
    expect(f.hex_count).toBe(9);
    expect(f.new_hex_count).toBe(9);
    expect(f.config_version).toBeTruthy();
    const { count } = await pilot.client.from('personal_cells').select('*', { count: 'exact', head: true });
    expect(count).toBe(9);
    const { data: track } = await pilot.client.from('flight_tracks').select('flight_id').eq('flight_id', flightId);
    expect(track).toHaveLength(1);
  });

  it('counts only genuinely new hexes on a later flight', async () => {
    const pilot = await env.newPilot();
    await env.upload(pilot, 'cybw-circuits.gpx');
    await work();
    const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx');
    await work();
    const f = await flight(flightId);
    expect(f.hex_count).toBe(72);
    expect(f.new_hex_count).toBeLessThan(72);
    expect(f.new_hex_count).toBeGreaterThan(60);
  });

  it('counts the same file uploaded twice once', async () => {
    const pilot = await env.newPilot();
    await env.upload(pilot, 'cybw-cyqf.gpx');
    await work();
    const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx');
    await work();
    const f = await flight(flightId);
    expect(f.status).toBe('duplicate');
    expect(f.duplicate_of).toBeTruthy();
  });

  it('treats the KML export of an already uploaded GPX flight as a duplicate', async () => {
    const pilot = await env.newPilot();
    await env.upload(pilot, 'cybw-cyqf.gpx');
    await work();
    const { flightId } = await env.upload(pilot, 'cybw-cyqf.kml');
    await work();
    expect((await flight(flightId)).status).toBe('duplicate');
  });

  it('rejects ground travel with a message the pilot can read', async () => {
    const pilot = await env.newPilot();
    const { flightId } = await env.upload(pilot, 'driving-calgary-banff.gpx');
    await work();
    const { data: f } = await pilot.client.from('flights').select('status, rejection_code, rejection_message').eq('id', flightId).single();
    expect(f).toMatchObject({ status: 'rejected', rejection_code: 'GROUND_TRAVEL' });
    expect(f!.rejection_message).toMatch(/ground travel/);
  });

  it('holds a fabricated-looking track for review', async () => {
    const pilot = await env.newPilot();
    const { flightId } = await env.upload(pilot, 'fabricated-straight-line.gpx');
    await work();
    expect((await flight(flightId)).status).toBe('flagged');
  });

  describe('privacy', () => {
    it('hides one pilot’s flights, hexes and files from another', async () => {
      const a = await env.newPilot();
      const b = await env.newPilot();
      const { flightId, path } = await env.upload(a, 'cybw-circuits.gpx');
      await work();
      expect((await b.client.from('flights').select('id').eq('id', flightId)).data).toEqual([]);
      expect((await b.client.from('personal_cells').select('cell').eq('owner', a.id)).data).toEqual([]);
      expect((await b.client.from('flight_tracks').select('flight_id').eq('flight_id', flightId)).data).toEqual([]);
      expect((await b.client.storage.from('tracks').download(path)).error).toBeTruthy();
    });

    it('refuses uploads into another pilot’s folder', async () => {
      const a = await env.newPilot();
      const b = await env.newPilot();
      const up = await b.client.storage.from('tracks').upload(`${a.id}/sneaky.gpx`, 'x');
      expect(up.error).toBeTruthy();
      const rpc = await b.client.rpc('submit_flight', { p_file_path: `${a.id}/whatever.gpx` });
      expect(rpc.error).toBeTruthy();
    });

    it('does not let pilots write results or edit scored flights themselves', async () => {
      const a = await env.newPilot();
      const { flightId } = await env.upload(a, 'cybw-circuits.gpx');
      await work();
      const upd = await a.client.from('flights').update({ hex_count: 9999 }).eq('id', flightId).select();
      expect(upd.data ?? []).toEqual([]);
      expect((await flight(flightId)).hex_count).toBe(9);
      const ins = await a.client.from('personal_cells').insert({ owner: a.id, cell: 1, first_time: new Date().toISOString() });
      expect(ins.error).toBeTruthy();
      const jobs = await a.client.from('jobs').select('id');
      expect(jobs.data ?? []).toEqual([]);
    });
  });

  describe('ADS-B verification', () => {
    const latestCheck = async (flightId: string) =>
      (await env.db.query('select * from public.adsb_checks where flight_id = $1 order by checked_at desc limit 1', [flightId])).rows[0];

    it('passes when the claimed aircraft flew the uploaded route, and keeps only the result', async () => {
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'c-good');
      await work();
      const check = await latestCheck(flightId);
      expect(check).toMatchObject({ result: 'pass', registration: 'C-GOOD', provider: 'fake' });
      // Only summary numbers are stored: no positions from the provider anywhere.
      expect(Object.keys(check).sort()).toEqual(['checked_at', 'coverage_share', 'flight_id', 'id', 'match_share', 'provider', 'reason', 'registration', 'result']);
      const { data } = await pilot.client.from('adsb_checks').select('result').eq('flight_id', flightId);
      expect(data).toEqual([{ result: 'pass' }]);
    });

    it('fails when the claimed aircraft was flying somewhere else', async () => {
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'C-WRNG');
      await work();
      // Deleted (Morgan, 17 Dec): only the reason is kept, for the pilot's red X page.
      expect(await flight(flightId)).toBeUndefined();
      const rej = await env.db.query('select registration from public.adsb_rejections where flight_id = $1', [flightId]);
      expect(rej.rows).toEqual([{ registration: 'C-WRNG' }]);
    });

    it('records no data for an aircraft the provider doesn’t know', async () => {
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'C-NONE');
      await work();
      expect((await latestCheck(flightId)).result).toBe('no_data');
    });

    it('records an error and schedules a retry when the provider is down', async () => {
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'C-DOWN');
      await work();
      expect((await latestCheck(flightId)).result).toBe('error');
      const retry = await env.db.query(`select run_after > now() as later from public.jobs where kind = 'verify_adsb' and payload->>'flight_id' = $1`, [flightId]);
      expect(retry.rows[0]?.later).toBe(true);
    });

    it('stops retrying after a few failed lookups (a bad token or no credits must not loop)', async () => {
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'C-DOWN');
      await work();
      // Run the hourly retries now instead of waiting.
      for (let i = 0; i < 10; i++) {
        await env.db.query(`update public.jobs set run_after = now() where kind = 'verify_adsb' and status = 'pending' and payload->>'flight_id' = $1`, [flightId]);
        await work();
      }
      const errors = await env.db.query(`select count(*)::int as n from public.adsb_checks where flight_id = $1`, [flightId]);
      expect(errors.rows[0].n).toBe(gameConfig.adsb.maxAttempts);
      const pending = await env.db.query(`select count(*)::int as n from public.jobs where kind = 'verify_adsb' and status = 'pending' and payload->>'flight_id' = $1`, [flightId]);
      expect(pending.rows[0].n).toBe(0);
    });

    it('doesn’t look up flights older than the provider’s history', async () => {
      const short = new FakeAdsb({ 'C-GOOD': 'cybw-cyqf.gpx' }, 30);
      const later: ProcessDeps = { ...deps, adsb: short, now: () => Date.parse('2027-02-01T00:00:00Z') };
      const pilot = await env.newPilot();
      const { flightId } = await env.upload(pilot, 'cybw-cyqf.gpx', 'C-GOOD');
      await runUntilEmpty(later);
      expect(short.calls).toBe(0);
      expect(await latestCheck(flightId)).toMatchObject({ result: 'no_data', reason: expect.stringContaining('30 days') });
    });

    it('skips the check when no registration is given', async () => {
      const before = adsb.calls;
      const pilot = await env.newPilot();
      await env.upload(pilot, 'cybw-circuits.gpx');
      await work();
      expect(adsb.calls).toBe(before);
    });
  });

  describe('deletion', () => {
    it('deleting a flight removes its hexes from the personal map and its file', async () => {
      const pilot = await env.newPilot();
      const first = await env.upload(pilot, 'cybw-circuits.gpx');
      await work();
      const second = await env.upload(pilot, 'cybw-cyqf.gpx');
      await work();
      const del = await pilot.client.from('flights').delete().eq('id', second.flightId).select('id');
      expect(del.data).toHaveLength(1);
      await work();
      const { count } = await pilot.client.from('personal_cells').select('*', { count: 'exact', head: true });
      expect(count).toBe(9); // back to the circuits only
      const files = await env.storage.list(pilot.id);
      expect(files).toEqual([first.path]);
    });

    it('deleting the account removes the user, every row and every file', async () => {
      const pilot = await env.newPilot();
      await env.upload(pilot, 'cybw-circuits.gpx', 'C-GOOD');
      await work();
      const { error } = await pilot.client.rpc('delete_my_account');
      expect(error).toBeNull();
      await work();
      for (const [table, col] of [['profiles', 'id'], ['flights', 'owner'], ['personal_cells', 'owner']] as const) {
        const r = await env.db.query(`select count(*)::int as n from public.${table} where ${col} = $1`, [pilot.id]);
        expect(r.rows[0].n, table).toBe(0);
      }
      const user = await env.db.query('select count(*)::int as n from auth.users where id = $1', [pilot.id]);
      expect(user.rows[0].n).toBe(0);
      expect(await env.storage.list(pilot.id)).toEqual([]);
    });
  });
});
