/**
 * Held flights (the track looks computer-made): an ADS-B pass clears the hold,
 * and reviewers decide the rest. Skipped when no local Supabase is running.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { FakeAdsb, localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();

describe.runIf(cfg)('held flights (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  // C-SAME: ADS-B saw this aircraft fly the uploaded line. C-ELSE: it flew somewhere else.
  const adsb = new FakeAdsb({ 'C-SAME': 'fabricated-straight-line.gpx', 'C-ELSE': 'cybw-circuits.gpx' });
  const deps: ProcessDeps = { db: env.db, storage: env.storage, adsb, allSeasonsOpen: true };
  const work = () => runUntilEmpty(deps);
  const flight = async (id: string) => (await env.db.query('select * from public.flights where id = $1', [id])).rows[0];
  const points = async (id: string) => (await env.db.query<{ n: number }>('select count(*)::int as n from public.daily_points where flight_id = $1', [id])).rows[0]!.n;

  beforeAll(async () => { await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`); });
  afterAll(async () => { await env.db.end(); });

  it('clears the hold when the flight passes the ADS-B check, and scores it', async () => {
    const pilot = await env.newPilot();
    const { flightId } = await env.upload(pilot, 'fabricated-straight-line.gpx', 'C-SAME');
    await work();
    const f = await flight(flightId);
    expect(f.status).toBe('scored');
    expect(f.hold_cleared_by).toBe('adsb');
    expect(f.flags).toContain('NO_GPS_NOISE'); // the record of why it was held stays
    expect(await points(flightId)).toBeGreaterThan(0);
  });

  it('deletes a held flight when ADS-B shows the aircraft somewhere else, and keeps the hold with no registration', async () => {
    const pilot = await env.newPilot();
    const { flightId: elsewhere } = await env.upload(pilot, 'fabricated-straight-line.gpx', 'C-ELSE');
    await work();
    expect(await flight(elsewhere)).toBeUndefined(); // adsb.deleteOnFail
    expect(await points(elsewhere)).toBe(0);
    const rejected = await env.db.query('select reason from public.adsb_rejections where flight_id = $1', [elsewhere]);
    expect(rejected.rows).toHaveLength(1);
    const other = await env.newPilot();
    const { flightId: noReg } = await env.upload(other, 'fabricated-straight-line.gpx');
    await work();
    expect((await flight(noReg)).status).toBe('flagged');
  });

  it('lets only reviewers see held flights, and clear or keep them', async () => {
    const pilot = await env.newPilot();
    await pilot.client.from('profiles').update({ display_name: 'Held Pilot' }).eq('id', pilot.id);
    const { flightId: a } = await env.upload(pilot, 'fabricated-straight-line.gpx');
    await work();
    const second = await env.newPilot();
    const { flightId: b } = await env.upload(second, 'fabricated-straight-line.gpx');
    await work();

    // Pilots can't see the queue or decide anything.
    expect((await pilot.client.rpc('review_queue')).error?.message).toMatch(/Only reviewers/);
    expect((await pilot.client.rpc('review_held_flight', { p_flight: a, p_decision: 'clear' })).error?.message).toMatch(/Only reviewers/);
    expect((await pilot.client.rpc('is_reviewer')).data).toBe(false);

    const reviewer = await env.newPilot();
    await env.db.query('insert into public.reviewers (user_id) values ($1)', [reviewer.id]);
    expect((await reviewer.client.rpc('is_reviewer')).data).toBe(true);
    const { data: queue, error } = await reviewer.client.rpc('review_queue');
    expect(error).toBeNull();
    const mine = (queue as { flight_id: string; pilot_name: string; path: { type: string }; flags: string[] }[]).find((r) => r.flight_id === a)!;
    expect(mine.pilot_name).toBe('Held Pilot');
    expect(mine.path.type).toBe('MultiLineString');
    expect(mine.flags).toContain('NO_GPS_NOISE');
    expect(Object.keys(mine)).not.toContain('registration');

    // Clear: it scores like any other flight.
    expect((await reviewer.client.rpc('review_held_flight', { p_flight: a, p_decision: 'clear', p_note: 'Matches the club logbook.' })).error).toBeNull();
    await work();
    const fa = await flight(a);
    expect(fa).toMatchObject({ status: 'scored', hold_cleared_by: 'review', held_review_note: 'Matches the club logbook.' });
    expect(await points(a)).toBeGreaterThan(0);

    // Keep: stays on the personal map only, and leaves the queue.
    expect((await reviewer.client.rpc('review_held_flight', { p_flight: b, p_decision: 'keep' })).error).toBeNull();
    await work();
    const fb = await flight(b);
    expect(fb.status).toBe('flagged');
    expect(fb.held_reviewed_at).not.toBeNull();
    expect(await points(b)).toBe(0);
    const after = (await reviewer.client.rpc('review_queue')).data as { flight_id: string }[];
    expect(after.map((r) => r.flight_id)).not.toContain(a);
    expect(after.map((r) => r.flight_id)).not.toContain(b);
    // A decided flight can't be cleared twice.
    expect((await reviewer.client.rpc('review_held_flight', { p_flight: a, p_decision: 'clear' })).error?.message).toMatch(/not held/);
  });
});
