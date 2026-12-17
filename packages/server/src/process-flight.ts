import {
  AIRCRAFT_CLASSES,
  groundStops,
  airportClimbCheck,
  normalizeRegistration,
  airborneSecondsBefore, airborneDistanceProfile,
  compareWithAdsb,
  inferClass,
  type AircraftClass,
  fileHash,
  gameConfig,
  isSuspicious,
  processTrackFile,
  TrackError,
  trackFingerprint,
  type AdsbProvider,
  type ValidatedTrack,
} from '@airspace/core';
import type pg from 'pg';
import type { PushSenders } from './push.ts';
import { scoreFlightCompetitive } from './competitive.ts';
import type { Storage } from './storage.ts';

async function reject(db: pg.Pool, flightId: string, e: TrackError, sha: string): Promise<string> {
  await db.query(
    `update public.flights set status = 'rejected', rejection_code = $2, rejection_message = $3,
       file_sha256 = $4, config_version = $5, processed_at = now() where id = $1`,
    [flightId, e.code, e.message, sha, gameConfig.version],
  );
  return 'rejected';
}

/** Nearest airport within the visit radius, from the airports table. */
export async function nearestAirportInDb(db: pg.Pool | pg.PoolClient, lat: number, lon: number): Promise<{ ident: string; elevation_ft: number | null } | null> {
  const { rows } = await db.query<{ ident: string; elevation_ft: number | null }>(
    `select a.ident, a.elevation_ft from public.airports a
     where extensions.st_dwithin(a.geog, extensions.st_setsrid(extensions.st_makepoint($2, $1), 4326)::extensions.geography, $3)
     order by a.geog operator(extensions.<->) extensions.st_setsrid(extensions.st_makepoint($2, $1), 4326)::extensions.geography
     limit 1`,
    [lat, lon, gameConfig.airports.visitRadiusNm * 1852],
  );
  return rows[0] ?? null;
}

/** Class from the national register for this registration, if we have it. */
export async function lookupRegistryClass(db: pg.Pool | pg.PoolClient, registration: string): Promise<AircraftClass | null> {
  const { rows } = await db.query<{ class: AircraftClass | null }>(
    'select class from public.registry_aircraft where registration = $1', [normalizeRegistration(registration)]);
  return rows[0]?.class ?? null;
}

export interface ProcessDeps {
  db: pg.Pool;
  storage: Storage;
  adsb?: AdsbProvider;
  /** Push senders by device kind (worker.ts; tests pass fakes). None: push jobs send nothing. */
  push?: PushSenders;
  now?: () => number;
  /**
   * Local testing only (`npm run try`): never close a season, so older flights
   * still score on that month's boards. Production never sets this.
   */
  allSeasonsOpen?: boolean;
}

/** H3 index (hex string) to the bigint form stored in Postgres. */
export const cellToBigint = (cell: string) => BigInt(`0x${cell}`).toString();

/**
 * Process one uploaded flight: parse, validate, hex, store, update the
 * personal map, then (if a registration was given) check it against ADS-B.
 * Idempotent: re-running a flight replaces its previous results.
 */
export async function processFlight(deps: ProcessDeps, flightId: string): Promise<string> {
  const { db, storage } = deps;
  const { rows } = await db.query<{ owner: string; file_path: string; registration: string | null; status: string; claimed_class: AircraftClass }>(
    `update public.flights set status = 'processing' where id = $1
     returning owner, file_path, registration, status, claimed_class`,
    [flightId],
  );
  const flight = rows[0];
  if (!flight) return 'missing'; // deleted before we got to it

  const bytes = await storage.download(flight.file_path);
  const sha = await fileHash(bytes);

  // Same file already uploaded by this pilot?
  const dup = await db.query<{ id: string }>(
    `select id from public.flights where owner = $1 and file_sha256 = $2 and id <> $3 and status <> 'duplicate' limit 1`,
    [flight.owner, sha, flightId],
  );
  if (dup.rows[0]) return markDuplicate(db, flightId, dup.rows[0].id);

  let result;
  try {
    result = processTrackFile(bytes, { now: deps.now?.() });
  } catch (e) {
    if (!(e instanceof TrackError)) throw e;
    return reject(db, flightId, e, sha);
  }
  const { track, cells } = result;

  // Same flight in another file (e.g. GPX and KML exports)? A pilot can't fly
  // two flights at once, so more than half the time overlapping means duplicate.
  const overlap = await db.query<{ id: string }>(
    `select id from public.flights
     where id in (select fp.flight_id from public.flight_pilots fp where fp.pilot = $1) and id <> $2 and status in ('scored', 'flagged')
       and tstzrange(started_at, ended_at) && tstzrange(to_timestamp($3 / 1000.0), to_timestamp($4 / 1000.0))
       and extract(epoch from (least(ended_at, to_timestamp($4 / 1000.0)) - greatest(started_at, to_timestamp($3 / 1000.0))))
           > 0.5 * least(extract(epoch from (ended_at - started_at)), ($4 - $3) / 1000.0)
     limit 1`,
    [flight.owner, flightId, track.startTime, track.endTime],
  );
  if (overlap.rows[0]) return markDuplicate(db, flightId, overlap.rows[0].id, sha);

  // Airports at the ground stops, and the climb check against their elevations.
  const stops = groundStops(track);
  const stopAirports = await Promise.all(stops.map((st) => nearestAirportInDb(db, st.lat, st.lon)));
  const depAirport = stopAirports[stops.findIndex((st) => st.kind === 'departure')] ?? null;
  const arrAirport = stopAirports[stops.findIndex((st) => st.kind === 'landing')] ?? null;
  const climb = airportClimbCheck(track, depAirport?.elevation_ft ?? null, arrAirport?.elevation_ft ?? null);
  if (climb.departureOk === false && climb.arrivalOk === false) {
    return reject(db, flightId, new TrackError('GROUND_TRAVEL', 'This looks like ground travel, not a flight: it left and arrived at airports without climbing or descending like an aircraft. If it was a flight, start recording before take-off and stop after landing.'), sha);
  }
  if (climb.departureOk === false || climb.arrivalOk === false) track.flags.push('WEAK_CLIMB');

  // ADS-B before anything is written: a flight that doesn't match is deleted
  // outright (Morgan), leaving only the reason for the pilot.
  const check = flight.registration && deps.adsb ? await checkAdsb(deps, flightId, flight.registration, track) : null;
  if (check?.result === 'fail' && gameConfig.adsb.deleteOnFail) {
    await deleteUnverified(db, flightId, flight.registration!, check.reason, track.startTime);
    return 'deleted';
  }

  const status = isSuspicious(track.flags) ? 'flagged' : 'scored';
  // The class is never lower than the pilot's claim, the register's type, or the track's speed.
  const registryClass = flight.registration ? await lookupRegistryClass(db, flight.registration) : null;
  const floor = registryClass && AIRCRAFT_CLASSES.indexOf(registryClass) > AIRCRAFT_CLASSES.indexOf(flight.claimed_class) ? registryClass : flight.claimed_class;
  const inferred = inferClass(track, floor);
  const cls = { ...inferred, bumped: AIRCRAFT_CLASSES.indexOf(inferred.cls) > AIRCRAFT_CLASSES.indexOf(flight.claimed_class) };
  const fingerprint = await trackFingerprint(track.points);
  const client = await db.connect();
  let newHexes = 0;
  try {
    await client.query('begin');
    await client.query('delete from public.flight_cells where flight_id = $1', [flightId]);
    await client.query('delete from public.flight_tracks where flight_id = $1', [flightId]);

    if (cells.length) {
      await client.query(
        `insert into public.flight_cells (flight_id, cell, first_time, airborne_offset_sec, last_time, last_offset_sec)
         select $1, unnest($2::bigint[]), to_timestamp(unnest($3::float8[]) / 1000.0), unnest($4::int[]),
                to_timestamp(unnest($5::float8[]) / 1000.0), unnest($6::int[])`,
        [flightId, cells.map((c) => cellToBigint(c.cell)), cells.map((c) => c.firstTime),
          cells.map((c) => Math.round(airborneSecondsBefore(track, c.firstTime))),
          cells.map((c) => c.lastTime), cells.map((c) => Math.round(airborneSecondsBefore(track, c.lastTime)))],
      );
    }
    await client.query(
      `insert into public.flight_tracks (flight_id, path)
       values ($1, extensions.st_setsrid(extensions.st_geomfromgeojson($2), 4326))`,
      [flightId, JSON.stringify(airbornePath(track))],
    );
    // A hex's first time is the earliest flight over it, whatever order the files
    // arrive in: an older flight uploaded later moves it back (so uploading in a
    // different order, or deleting and uploading again, never makes old hexes
    // count as new this week). New hexes are the ones that weren't on the map.
    const ins = await client.query<{ inserted: boolean }>(
      `insert into public.personal_cells (owner, cell, first_flight_id, first_time)
       select $1, cell, flight_id, first_time from public.flight_cells where flight_id = $2
       on conflict (owner, cell) do update set first_time = excluded.first_time, first_flight_id = excluded.first_flight_id
         where excluded.first_time < public.personal_cells.first_time
       returning (xmax = 0) as inserted`,
      [flight.owner, flightId],
    );
    newHexes = ins.rows.filter((r) => r.inserted).length;

    // Airports: each ground stop within the visit radius of an airport is a visit.
    await client.query('delete from public.flight_visits where flight_id = $1', [flightId]);
    for (const [i, stop] of stops.entries()) {
      const apt = stopAirports[i];
      if (!apt) continue;
      await client.query(
        `insert into public.flight_visits (flight_id, airport_ident, kind, visited_at)
         values ($1, $2, $3, to_timestamp($4 / 1000.0)) on conflict do nothing`,
        [flightId, apt.ident, stop.kind, stop.t],
      );
    }
    const newAirports = (await client.query<{ inserted: boolean }>(
      `insert into public.personal_airports (owner, airport_ident, first_flight_id, first_time)
       select distinct on (airport_ident) $1, airport_ident, flight_id, visited_at from public.flight_visits
       where flight_id = $2 order by airport_ident, visited_at
       on conflict (owner, airport_ident) do update set first_time = excluded.first_time, first_flight_id = excluded.first_flight_id
         where excluded.first_time < public.personal_airports.first_time
       returning (xmax = 0) as inserted`,
      [flight.owner, flightId],
    )).rows.filter((r) => r.inserted).length;

    await client.query(
      `update public.flights set new_airport_count = $2, registry_class = $3 where id = $1`,
      [flightId, newAirports, registryClass],
    );
    await client.query(
      `update public.flights set status = $2, file_sha256 = $3, fingerprint = $4,
         started_at = to_timestamp($5 / 1000.0), ended_at = to_timestamp($6 / 1000.0),
         airborne_sec = $7, airborne_km = $8, hex_count = $9, new_hex_count = $10,
         flags = $11, config_version = $12, rejection_code = null, rejection_message = null, processed_at = now(),
         aircraft_class = $13, class_bumped = $14, cruise_kt = $15, distance_profile = $16
       where id = $1`,
      [flightId, status, sha, fingerprint, track.startTime, track.endTime, Math.round(track.stats.airborneSec),
        track.stats.airborneDistanceKm, cells.length, newHexes, track.flags, gameConfig.version,
        cls.cls, cls.bumped, Math.round(cls.cruiseKt), airborneDistanceProfile(track)],
    );
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }

  // ADS-B first: a failed check keeps the flight out of competitive scoring; a pass can clear a hold.
  let final: string = status;
  if (check) {
    await recordCheck(db, flightId, deps.adsb!.name, flight.registration!, check);
    if (status === 'flagged' && await clearHoldIfAdsbPassed(db, flightId)) final = 'scored';
  }
  if (final === 'scored') await scoreFlightCompetitive(db, flightId, seasonClock(deps));
  return final;
}

/** Re-run only the ADS-B check (after a provider error). Re-reads the stored upload. */
export async function retryAdsb(deps: ProcessDeps, flightId: string): Promise<string> {
  const { rows } = await deps.db.query<{ file_path: string; registration: string | null; status: string }>(
    `select file_path, registration, status from public.flights where id = $1`, [flightId]);
  const f = rows[0];
  if (!f || !f.registration || !deps.adsb || !['scored', 'flagged'].includes(f.status)) return 'skipped';
  const { track } = processTrackFile(await deps.storage.download(f.file_path), { now: deps.now?.() });
  const check = await checkAdsb(deps, flightId, f.registration, track);
  if (check.result === 'fail' && gameConfig.adsb.deleteOnFail) {
    await deleteUnverified(deps.db, flightId, f.registration, check.reason, track.startTime);
    return 'deleted';
  }
  await recordCheck(deps.db, flightId, deps.adsb.name, f.registration, check);
  const cleared = f.status === 'flagged' && await clearHoldIfAdsbPassed(deps.db, flightId);
  if (f.status === 'scored' || cleared) await scoreFlightCompetitive(deps.db, flightId, seasonClock(deps));
  return cleared ? 'checked, hold cleared' : 'checked';
}

/** A held flight whose latest ADS-B check passed scores like any other (config holds.clearOnAdsbPass). */
async function clearHoldIfAdsbPassed(db: pg.Pool, flightId: string): Promise<boolean> {
  if (!gameConfig.holds.clearOnAdsbPass) return false;
  const r = await db.query(
    `update public.flights f set status = 'scored', hold_cleared_by = 'adsb'
     where f.id = $1 and f.status = 'flagged'
       and (select c.result from public.adsb_checks c where c.flight_id = f.id order by c.checked_at desc, c.id desc limit 1) = 'pass'`,
    [flightId]);
  return (r.rowCount ?? 0) > 0;
}

async function markDuplicate(db: pg.Pool, flightId: string, of: string, sha?: string): Promise<string> {
  await db.query(
    `update public.flights set status = 'duplicate', duplicate_of = $2, file_sha256 = coalesce($3, file_sha256),
       rejection_message = 'This flight is already on your account (uploaded by you, or you joined it as crew), so it counts once.', processed_at = now()
     where id = $1`,
    [flightId, of, sha ?? null],
  );
  return 'duplicate';
}

interface AdsbOutcome { result: string; reason: string; match: number | null; coverage: number | null }

/** Fetch and compare in memory. The ADS-B track is never written anywhere. */
async function checkAdsb(deps: ProcessDeps, flightId: string, registration: string, track: ValidatedTrack): Promise<AdsbOutcome> {
  const provider = deps.adsb!;
  const ageDays = ((deps.now?.() ?? Date.now()) - track.endTime) / 86_400_000;
  if (provider.historyDays !== undefined && ageDays > provider.historyDays) {
    // Past the provider's history: nothing to find, so don't spend a lookup on it.
    return { result: 'no_data', reason: `ADS-B history goes back ${provider.historyDays} days, so this older flight can't be checked.`, match: null, coverage: null };
  }
  try {
    const margin = 10 * 60_000;
    const positions = await provider.fetchTrack(registration, track.startTime - margin, track.endTime + margin);
    const cmp = compareWithAdsb(track, positions);
    return { result: cmp.result, reason: cmp.reason, match: cmp.matchShare, coverage: cmp.coverageShare };
  } catch (e) {
    console.error(`ADS-B check failed for flight ${flightId}:`, e instanceof Error ? e.message : e);
    // Retry hourly, but not forever: a bad token or an empty credit balance would otherwise loop.
    const { rows } = await deps.db.query<{ n: number }>(
      `select count(*)::int as n from public.adsb_checks where flight_id = $1 and result = 'error'`, [flightId]);
    if ((rows[0]?.n ?? 0) + 1 < gameConfig.adsb.maxAttempts) {
      await deps.db.query(
        `insert into public.jobs (kind, payload, run_after) values ('verify_adsb', jsonb_build_object('flight_id', $1::text), now() + interval '1 hour')`,
        [flightId],
      );
      return { result: 'error', reason: 'The ADS-B check could not be completed. We will try again later.', match: null, coverage: null };
    }
    return { result: 'error', reason: 'The ADS-B check could not be completed.', match: null, coverage: null };
  }
}

/** Store only the outcome. */
async function recordCheck(db: pg.Pool, flightId: string, provider: string, registration: string, c: AdsbOutcome) {
  await db.query(
    `insert into public.adsb_checks (flight_id, provider, registration, result, reason, match_share, coverage_share)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [flightId, provider, registration, c.result, c.reason, c.match, c.coverage],
  );
}

/**
 * ADS-B shows the aircraft somewhere else: delete the flight (its hexes,
 * airports and file go with it, as when a pilot deletes one) and keep only
 * when, which registration and why, for the pilot's red X page.
 */
async function deleteUnverified(db: pg.Pool, flightId: string, registration: string, reason: string, startMs: number) {
  await db.query(
    `insert into public.adsb_rejections (flight_id, owner, registration, reason, started_at)
     select f.id, f.owner, $2, $3, to_timestamp($4 / 1000.0) from public.flights f where f.id = $1
     on conflict (flight_id) do nothing`,
    [flightId, normalizeRegistration(registration), reason, startMs],
  );
  await db.query(`delete from public.flights where id = $1`, [flightId]);
}

function airbornePath(track: ValidatedTrack) {
  // About one point every 5 s is plenty for the map and replay.
  const lines = track.segments
    .filter((s) => s.airborne)
    .map((s) => {
      const out: [number, number][] = [];
      let lastT = -Infinity;
      s.points.forEach((p, i) => {
        if (p.t - lastT >= 5000 || i === s.points.length - 1) { out.push([p.lon, p.lat]); lastT = p.t; }
      });
      return out.length >= 2 ? out : [...out, ...out];
    });
  return { type: 'MultiLineString', coordinates: lines };
}

/** The time used to close seasons, or null when every season stays open (local testing). */
export function seasonClock(deps: ProcessDeps): number | null {
  return deps.allSeasonsOpen ? null : deps.now?.() ?? Date.now();
}
