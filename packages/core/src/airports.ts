import { gameConfig } from './config.ts';
import { parseCsvObjects } from './csv.ts';
import { distanceKm, FT_PER_M, KM_PER_NM } from './geo.ts';
import type { ValidatedTrack } from './types.ts';

export interface Airport {
  ident: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  elevationFt: number | null;
  country: string;
  region: string;
  municipality: string;
}

/**
 * Airports from the OurAirports airports.csv (public domain,
 * https://ourairports.com/data/), filtered to the configured countries and types.
 */
export function parseOurAirports(csv: string, opts: { countries?: readonly string[]; types?: readonly string[] } = {}): Airport[] {
  const countries = new Set(opts.countries ?? gameConfig.airports.countries);
  const types = new Set(opts.types ?? gameConfig.airports.types);
  const out: Airport[] = [];
  for (const r of parseCsvObjects(csv)) {
    if (!countries.has(r.iso_country!) || !types.has(r.type!)) continue;
    const lat = Number(r.latitude_deg), lon = Number(r.longitude_deg);
    if (!r.ident || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      ident: r.ident,
      name: r.name ?? r.ident,
      type: r.type!,
      lat, lon,
      elevationFt: r.elevation_ft ? Number(r.elevation_ft) : null,
      country: r.iso_country!,
      region: r.iso_region ?? '',
      municipality: r.municipality ?? '',
    });
  }
  return out;
}

export interface GroundStop {
  lat: number;
  lon: number;
  /** Time the aircraft was on the ground there (ms): touchdown side for a landing, departure side for the start. */
  t: number;
  kind: 'departure' | 'landing' | 'stop';
}

/**
 * Places the aircraft was on the ground: one per ground segment (the median
 * fix), labelled by whether it comes before the first airborne segment, after
 * the last, or between two. Touch-and-goes and low passes are not ground
 * stops, so they never count as airport visits (principle 1: no reward for
 * flying low).
 */
export function groundStops(track: ValidatedTrack): GroundStop[] {
  const segs = track.segments;
  const firstAir = segs.findIndex((s) => s.airborne);
  if (firstAir < 0) return [];
  let lastAir = firstAir;
  segs.forEach((s, i) => { if (s.airborne) lastAir = i; });
  const out: GroundStop[] = [];
  segs.forEach((s, i) => {
    if (s.airborne || s.points.length === 0) return;
    const mid = s.points[Math.floor(s.points.length / 2)]!;
    const kind = i < firstAir ? 'departure' : i > lastAir ? 'landing' : 'stop';
    const t = kind === 'departure' ? s.points[s.points.length - 1]!.t : s.points[0]!.t;
    out.push({ lat: mid.lat, lon: mid.lon, t, kind });
  });
  return out;
}

/** Nearest airport within the visit radius of a point, or null. */
export function nearestAirport(p: { lat: number; lon: number }, airports: Airport[], radiusNm: number = gameConfig.airports.visitRadiusNm): Airport | null {
  let best: Airport | null = null, bestKm = radiusNm * KM_PER_NM;
  for (const a of airports) {
    const d = distanceKm(p, a);
    if (d <= bestKm) { best = a; bestKm = d; }
  }
  return best;
}

/**
 * Did the track climb away from (and descend into) the airports at its ends
 * like an aeroplane? Each result is null when that end's airport isn't known.
 * Altitudes are GPS altitudes; the margin is generous for GPS error.
 */
export function airportClimbCheck(track: ValidatedTrack, departureElevFt: number | null, arrivalElevFt: number | null): { departureOk: boolean | null; arrivalOk: boolean | null } {
  const cfg = gameConfig.airports;
  const air = track.segments.filter((s) => s.airborne);
  if (air.length === 0) return { departureOk: null, arrivalOk: null };
  const pts = air.flatMap((s) => s.points);
  const t0 = pts[0]!.t, t1 = pts[pts.length - 1]!.t;
  const maxFt = (from: number, to: number) => {
    let m = -Infinity;
    for (const p of pts) if (p.t >= from && p.t <= to && p.altM !== null) m = Math.max(m, p.altM * FT_PER_M);
    return m;
  };
  const w = cfg.climbWindowSec * 1000;
  return {
    departureOk: departureElevFt == null ? null : maxFt(t0, t0 + w) >= departureElevFt + cfg.climbAboveFieldFt,
    arrivalOk: arrivalElevFt == null ? null : maxFt(t1 - w, t1) >= arrivalElevFt + cfg.climbAboveFieldFt,
  };
}
