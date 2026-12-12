import { classWeight, distancePoints, fatigueMultiplier, gameConfig, scoringDay, seasonKey, type AircraftClass } from '@airspace/core';
import type pg from 'pg';

const S = gameConfig.scoring;

/** Scoring days touched by a time range, in the scoring time zone. */
export function daysBetween(fromMs: number, toMs: number): string[] {
  const out = new Set<string>();
  for (let t = fromMs; t <= toMs; t += 3_600_000) out.add(scoringDay(t));
  out.add(scoringDay(toMs));
  return [...out];
}

/** A season is closed once the late-upload grace period after it has passed. */
export function seasonClosed(season: string, nowMs: number): boolean {
  return seasonKey(nowMs - S.lateUploadGraceDays * 86_400_000) > season;
}

const ELIGIBLE = `f.status = 'scored' and f.aircraft_class is not null
  and coalesce((select c.result from public.adsb_checks c where c.flight_id = f.id order by c.checked_at desc limit 1), 'none')
      ${S.requireAdsbPass ? "= 'pass'" : "<> 'fail'"}`;

interface FlightRow {
  id: string;
  start_day: string;
  aircraft_class: AircraftClass;
  distance_profile: number[] | null;
  prior_sec: number;
}

interface CellRow {
  flight_id: string;
  cell: string;
  first_time: Date;
  airborne_offset_sec: number;
}

const prevDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Recompute one pilot's daily points and daily distance for the given days
 * from all their eligible flights. Deterministic and idempotent, so it is safe
 * to run after an upload, a deletion or an ADS-B result.
 *
 * A flight's "airborne time earlier that day" is the airborne time of the
 * pilot's eligible flights that started earlier on the same scoring day.
 * Per hex per day the pilot earns one scoring event worth
 *   class weight × fatigue multiplier (at the moment the hex was crossed)
 * taking the best occurrence that day. Distance is credited to the day the
 * flight started, minute by minute with the same weights.
 */
export async function rescoreDays(db: pg.Pool | pg.PoolClient, owner: string, days: string[], nowMs: number): Promise<void> {
  for (const day of days) {
    const season = day.slice(0, 7);
    if (seasonClosed(season, nowMs)) continue;
    // Flights that started that day or the day before (a flight can cross midnight).
    const flights = (await db.query<FlightRow>(
      `select f.id, to_char(f.started_at at time zone $2, 'YYYY-MM-DD') as start_day, f.aircraft_class, f.distance_profile,
              coalesce(sum(f.airborne_sec) over (partition by (f.started_at at time zone $2)::date order by f.started_at, f.id
                rows between unbounded preceding and 1 preceding), 0)::int as prior_sec
       from public.flights f
       where f.owner = $1 and ${ELIGIBLE}
         and (f.started_at at time zone $2)::date between $3::date and $4::date
       order by f.started_at`,
      [owner, S.timeZone, prevDay(day), day],
    )).rows;
    const byId = new Map(flights.map((f) => [f.id, f]));

    const cells = flights.length ? (await db.query<CellRow>(
      `select fc.flight_id, fc.cell::text as cell, fc.first_time, fc.airborne_offset_sec
       from public.flight_cells fc
       where fc.flight_id = any($1::uuid[]) and (fc.first_time at time zone $2)::date = $3::date
       order by fc.first_time`,
      [flights.map((f) => f.id), S.timeZone, day],
    )).rows : [];

    const best = new Map<string, { points: number; flight: string; at: Date }>();
    for (const r of cells) {
      const f = byId.get(r.flight_id)!;
      const pts = S.pointsPerHexPerDay * classWeight(f.aircraft_class) * fatigueMultiplier(f.prior_sec + r.airborne_offset_sec);
      if (pts <= 0) continue;
      const cur = best.get(r.cell);
      if (!cur || pts > cur.points || (pts === cur.points && r.first_time < cur.at)) best.set(r.cell, { points: pts, flight: r.flight_id, at: r.first_time });
    }
    await db.query('delete from public.daily_points where owner = $1 and day = $2', [owner, day]);
    if (best.size) {
      const entries = [...best.entries()];
      await db.query(
        `insert into public.daily_points (season, owner, cell, day, points, flight_id, earned_at)
         select $1, $2, unnest($3::bigint[]), $4, unnest($5::numeric[]), unnest($6::uuid[]), unnest($7::timestamptz[])`,
        [season, owner, entries.map(([c]) => c), day, entries.map(([, v]) => v.points), entries.map(([, v]) => v.flight), entries.map(([, v]) => v.at)],
      );
    }

    let distance = 0;
    for (const f of flights) {
      if (f.start_day === day && f.distance_profile) distance += distancePoints(f.distance_profile, f.aircraft_class, f.prior_sec);
    }
    await db.query('delete from public.daily_distance where owner = $1 and day = $2', [owner, day]);
    if (distance >= 0.001) {
      await db.query('insert into public.daily_distance (season, owner, day, points) values ($1, $2, $3, $4)', [season, owner, day, distance]);
    }
  }
}

/** Holder of each given hex in a season (opted-in pilots only). */
export async function holdersOf(db: pg.Pool | pg.PoolClient, season: string, cells: string[]): Promise<Map<string, string>> {
  const { rows } = await db.query<{ cell: string; holder: string }>(
    `select cell::text, holder from public.season_holders where season = $1 and cell = any($2::bigint[])`,
    [season, cells],
  );
  return new Map(rows.map((r) => [r.cell, r.holder]));
}

/**
 * Score a flight's days and record the hexes it took from other pilots.
 */
export async function scoreFlightCompetitive(db: pg.Pool, flightId: string, nowMs: number): Promise<number> {
  const { rows } = await db.query<{ owner: string; started_at: Date | null; ended_at: Date | null }>(
    'select owner, started_at, ended_at from public.flights where id = $1', [flightId]);
  const f = rows[0];
  if (!f?.started_at || !f.ended_at) return 0;
  const days = daysBetween(f.started_at.getTime(), f.ended_at.getTime());
  const cells = (await db.query<{ cell: string; first_time: Date }>(
    'select cell::text, first_time from public.flight_cells where flight_id = $1', [flightId])).rows;
  const seasons = [...new Set(days.map((d) => d.slice(0, 7)))];

  const client = await db.connect();
  try {
    await client.query('begin');
    // Serialise scoring per season so concurrent uploads see consistent holders.
    for (const s of seasons) await client.query('select pg_advisory_xact_lock(hashtext($1))', [`season:${s}`]);
    const before = new Map<string, Map<string, string>>();
    for (const s of seasons) before.set(s, await holdersOf(client, s, cells.map((c) => c.cell)));
    await rescoreDays(client, f.owner, days, nowMs);
    let taken = 0;
    await client.query('delete from public.flight_takeovers where flight_id = $1', [flightId]);
    for (const s of seasons) {
      const after = await holdersOf(client, s, cells.map((c) => c.cell));
      for (const c of cells) {
        if (seasonKey(c.first_time.getTime()) !== s) continue;
        const prev = before.get(s)!.get(c.cell);
        if (after.get(c.cell) === f.owner && prev && prev !== f.owner) {
          await client.query(
            'insert into public.flight_takeovers (flight_id, cell, previous_holder) values ($1, $2, $3) on conflict do nothing',
            [flightId, c.cell, prev]);
          taken++;
        }
      }
    }
    await client.query('commit');
    return taken;
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
