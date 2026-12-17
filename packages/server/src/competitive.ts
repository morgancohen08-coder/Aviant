import { classWeight, clubReplay, distancePoints, fatigueMultiplier, gameConfig, rankedReplay, scoringDay, seasonKey, type AircraftClass, type Touch } from '@airspace/core';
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

/**
 * Only ADS-B-verified flights count competitively (Morgan, 17 Dec), but only
 * while a provider is configured: the worker switches this on at start-up when
 * it has one, so local runs and tests without a provider still score.
 */
export const adsbRule = { required: false };

const eligible = () => `f.status = 'scored' and f.aircraft_class is not null
  and coalesce((select c.result from public.adsb_checks c where c.flight_id = f.id order by c.checked_at desc limit 1), 'none')
      ${adsbRule.required ? "= 'pass'" : "<> 'fail'"}`;

interface FlightRow {
  id: string;
  started_at: Date;
  ended_at: Date;
  airborne_sec: number;
  aircraft_class: AircraftClass;
  distance_profile: number[] | null;
}

const H = 3_600_000;

/**
 * Airborne seconds the pilot flew before `f` took off, from their other
 * eligible flights that landed within the taper window (12 h) before this
 * take-off. The window runs from each landing: a flight's whole airborne time
 * stays on the clock until 12 hours after it landed, then drops off at once.
 */
export function priorAirborneSec(f: { started_at: Date }, others: Pick<FlightRow, 'started_at' | 'ended_at' | 'airborne_sec'>[], windowMs = S.taperWindowHours * H): number {
  const to = f.started_at.getTime(), from = to - windowMs;
  let sec = 0;
  for (const g of others) {
    if (g.started_at.getTime() >= to || g.ended_at.getTime() <= from) continue;
    sec += g.airborne_sec;
  }
  return sec;
}

interface CellRow {
  flight_id: string;
  cell: string;
  first_time: Date;
  airborne_offset_sec: number;
  last_time: Date | null;
  last_offset_sec: number | null;
}


/**
 * Recompute one pilot's daily points and daily distance for the given days
 * from all their eligible flights. Deterministic and idempotent, so it is safe
 * to run after an upload, a deletion or an ADS-B result.
 *
 * Days are Zulu dates. The taper counts, at each take-off, the airborne time of
 * the pilot's eligible flights that landed in the previous taperWindowHours (12 h), plus
 * time already flown in this flight when the hex was crossed.
 * Per hex per day the pilot earns one scoring event worth
 *   class weight × fatigue multiplier (at the moment the hex was crossed)
 * taking the best occurrence that day. Distance is credited to the day the
 * flight started, minute by minute with the same weights.
 */
export async function rescoreDays(db: pg.Pool | pg.PoolClient, owner: string, days: string[], nowMs: number | null): Promise<void> {
  for (const day of days) {
    const season = day.slice(0, 7);
    if (nowMs !== null && seasonClosed(season, nowMs)) continue;
    const dayStart = Date.parse(`${day}T00:00:00Z`);
    // Flights that could cross a hex that day (started up to a day earlier),
    // and the flights that landed in the taper window before those (a long one
    // may have taken off a day before that).
    const all = (await db.query<FlightRow>(
      `select f.id, f.started_at, f.ended_at, f.airborne_sec, f.aircraft_class, f.distance_profile
       from public.flights f
       where f.id in (select fp.flight_id from public.flight_pilots fp where fp.pilot = $1) and ${eligible()}
         and f.started_at >= to_timestamp($2 / 1000.0) and f.started_at < to_timestamp($3 / 1000.0)
       order by f.started_at, f.id`,
      [owner, dayStart - 48 * H - S.taperWindowHours * H, dayStart + 24 * H],
    )).rows;
    const flights = all
      .filter((f) => f.started_at.getTime() >= dayStart - 24 * H)
      .map((f) => ({ ...f, prior_sec: priorAirborneSec(f, all.filter((g) => g.id !== f.id && g.started_at < f.started_at)), start_day: scoringDay(f.started_at.getTime()) }));
    const byId = new Map(flights.map((f) => [f.id, f]));

    const cells = flights.length ? (await db.query<CellRow>(
      `select fc.flight_id, fc.cell::text as cell, fc.first_time, fc.airborne_offset_sec, fc.last_time, fc.last_offset_sec
       from public.flight_cells fc
       where fc.flight_id = any($1::uuid[]) and (fc.first_time at time zone $2)::date = $3::date
       order by fc.first_time`,
      [flights.map((f) => f.id), S.timeZone, day],
    )).rows : [];

    // One entry per hex per day: the best points (still used for crowns and
    // distance weighting) and the latest moment the pilot was there while still
    // allowed to claim (the ranked map goes by the last pilot to fly a hex).
    const best = new Map<string, { points: number; flight: string; at: Date }>();
    for (const r of cells) {
      const f = byId.get(r.flight_id)!;
      const w = S.pointsPerHexPerDay * classWeight(f.aircraft_class);
      const pts = w * fatigueMultiplier(f.prior_sec + r.airborne_offset_sec);
      if (pts <= 0) continue;
      const lastOk = r.last_time && r.last_offset_sec != null && (r.last_time.toISOString().slice(0, 10) === day)
        && fatigueMultiplier(f.prior_sec + r.last_offset_sec) > 0;
      const touch = lastOk ? r.last_time! : r.first_time;
      const cur = best.get(r.cell);
      if (!cur) best.set(r.cell, { points: pts, flight: r.flight_id, at: touch });
      else best.set(r.cell, { points: Math.max(cur.points, pts), flight: touch > cur.at ? r.flight_id : cur.flight, at: touch > cur.at ? touch : cur.at });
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
export async function scoreFlightCompetitive(db: pg.Pool, flightId: string, nowMs: number | null): Promise<number> {
  const { rows } = await db.query<{ owner: string; started_at: Date | null; ended_at: Date | null }>(
    'select owner, started_at, ended_at from public.flights where id = $1', [flightId]);
  const f = rows[0];
  if (!f?.started_at || !f.ended_at) return 0;
  // Later flights within the taper window are affected too.
  const days = daysBetween(f.started_at.getTime(), f.ended_at.getTime() + S.taperWindowHours * 3_600_000);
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
    // Everyone who flew it: the uploader and any crew member (shared flights).
    const pilots = (await client.query<{ pilot: string }>('select pilot from public.flight_pilots where flight_id = $1', [flightId])).rows.map((r) => r.pilot);
    // Only the hexes these pilots hold points in on these days can change hands
    // (before or after rescoring), and each hex replays on its own, so replaying
    // just those keeps the cost flat however busy the month gets.
    const touchedSql = `select distinct season, cell::text as cell from public.daily_points
      where season = any($3::text[]) and owner = any($1::uuid[]) and day = any($2::date[])`;
    const touched = (await client.query<{ season: string; cell: string }>(touchedSql, [pilots, days, seasons])).rows;
    for (const p of pilots) await rescoreDays(client, p, days, nowMs);
    touched.push(...(await client.query<{ season: string; cell: string }>(touchedSql, [pilots, days, seasons])).rows);
    for (const s of seasons) {
      if (nowMs !== null && seasonClosed(s, nowMs)) continue;
      const replay = new Set([...cells.map((c) => c.cell), ...touched.filter((t) => t.season === s).map((t) => t.cell)]);
      await recomputeSeason(client, s, [...replay]);
    }
    let taken = 0;
    await client.query('delete from public.flight_takeovers where flight_id = $1', [flightId]);
    for (const s of seasons) {
      const after = await holdersOf(client, s, cells.map((c) => c.cell));
      for (const c of cells) {
        if (seasonKey(c.first_time.getTime()) !== s) continue;
        const prev = before.get(s)!.get(c.cell);
        const now = after.get(c.cell);
        if (now && pilots.includes(now) && prev && !pilots.includes(prev)) {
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

/**
 * Replay a month's ranked and club maps from daily_points, in the order the
 * hexes were flown. Only opted-in pilots count; clubs count a pilot from the
 * Monday after they joined until they leave. With `onlyCells`, just those
 * hexes are replayed (each hex replays on its own, so the result is the same).
 */
export async function recomputeSeason(db: pg.Pool | pg.PoolClient, season: string, onlyCells?: string[]): Promise<void> {
  if (onlyCells && onlyCells.length === 0) return;
  const only = onlyCells ? ' and dp.cell = any($2::bigint[])' : '';
  const params: unknown[] = onlyCells ? [season, onlyCells] : [season];
  const rows = (await db.query<{ owner: string; cell: string; at: Date; flight_id: string; team: string | null }>(
    `select dp.owner, dp.cell::text as cell, dp.earned_at as at, dp.flight_id,
            (select tm.team_id::text from public.team_members tm
             where tm.member = dp.owner and tm.effective_from <= dp.earned_at
               and (tm.left_at is null or dp.earned_at < tm.left_at)
             order by tm.effective_from desc limit 1) as team
     from public.daily_points dp
     join public.profiles p on p.id = dp.owner and p.competitive_opt_in
     where dp.season = $1${only}`, params)).rows;
  const touches: Touch[] = rows.map((r) => ({ pilot: r.owner, cell: r.cell, at: r.at.getTime(), flight: r.flight_id, team: r.team }));
  const changes = rankedReplay(touches);
  const clubs = clubReplay(touches);
  await db.query(`delete from public.ranked_changes where season = $1${onlyCells ? ' and cell = any($2::bigint[])' : ''}`, params);
  await db.query(`delete from public.club_cells where season = $1${onlyCells ? ' and cell = any($2::bigint[])' : ''}`, params);
  if (changes.length) {
    await db.query(
      `insert into public.ranked_changes (season, cell, holder, at, seq)
       select $1, unnest($2::bigint[]), unnest($3::uuid[]), to_timestamp(unnest($4::float8[]) / 1000.0), unnest($5::int[])`,
      // seq: the replay's own order, so same-second ties resolve the way the replay did.
      [season, changes.map((c) => c.cell), changes.map((c) => c.holder), changes.map((c) => c.at), changes.map((_, i) => i)]);
  }
  if (clubs.length) {
    await db.query(
      `insert into public.club_cells (season, cell, team_id, armor, at)
       select $1, unnest($2::bigint[]), unnest($3::uuid[]), unnest($4::int[]), to_timestamp(unnest($5::float8[]) / 1000.0)`,
      [season, clubs.map((c) => c.cell), clubs.map((c) => c.team), clubs.map((c) => c.armor), clubs.map((c) => c.at)]);
  }
}

/**
 * Switch "verified flights only" on when the worker has an ADS-B provider (off
 * otherwise), tell the database (the boards read `require_adsb_pass`), and when
 * the rule changes, rescore every pilot's flights from the last two months so
 * ranked, club and boards follow it.
 */
export async function publishAdsbRule(db: pg.Pool, providerConfigured: boolean): Promise<void> {
  const on = providerConfigured && S.requireAdsbPass;
  adsbRule.required = on;
  const { rows } = await db.query<{ v: boolean | null }>(
    `select (select (value #>> '{}')::boolean from public.game_settings where key = 'require_adsb_pass') as v`);
  if ((rows[0]?.v ?? false) === on) return;
  await db.query(
    `insert into public.game_settings (key, value) values ('require_adsb_pass', to_jsonb($1::boolean))
     on conflict (key) do update set value = excluded.value`, [on]);
  await db.query(
    `insert into public.jobs (kind, payload)
     select 'rescore_days', jsonb_build_object('owner', fp.pilot, 'from', f.started_at, 'to', f.ended_at)
     from public.flights f join public.flight_pilots fp on fp.flight_id = f.id
     where f.status = 'scored' and f.started_at >= date_trunc('month', now()) - interval '1 month'`);
}
