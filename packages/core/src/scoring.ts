import { gameConfig } from './config.ts';
import { distanceKm, KM_PER_NM } from './geo.ts';
import type { ValidatedTrack } from './types.ts';

export type AircraftClass = keyof typeof gameConfig.aircraftClasses;
export const AIRCRAFT_CLASSES = Object.keys(gameConfig.aircraftClasses) as AircraftClass[];

export const classWeight = (c: AircraftClass): number => gameConfig.aircraftClasses[c].weight;

/** Highest ground speed held for classSustainSec anywhere in the airborne track (knots). */
export function sustainedCruiseKt(track: ValidatedTrack, sustainSec: number = gameConfig.classSustainSec): number {
  let best = 0;
  for (const seg of track.segments) {
    if (!seg.airborne) continue;
    const pts = seg.points;
    let j = 0;
    for (let i = 0; i < pts.length; i++) {
      // Average speed over the window starting at i: distance along the path / time.
      while (j < pts.length - 1 && pts[j]!.t - pts[i]!.t < sustainSec * 1000) j++;
      const dt = (pts[j]!.t - pts[i]!.t) / 1000;
      if (dt < sustainSec) break;
      let km = 0;
      for (let k = i + 1; k <= j; k++) km += distanceKm(pts[k - 1]!, pts[k]!);
      best = Math.max(best, km / KM_PER_NM / (dt / 3600));
      i += Math.max(0, Math.floor((j - i) / 10)); // step through windows, not every point
    }
  }
  return best;
}

/**
 * The class a flight scores in: the claimed class, or a higher one if the
 * track shows it was flown faster than the claimed class can go. Never lower
 * than claimed (a fast aircraft flown slowly stays in its class).
 */
export function inferClass(track: ValidatedTrack, claimed: AircraftClass = 'trainer'): { cls: AircraftClass; bumped: boolean; cruiseKt: number } {
  const cruiseKt = sustainedCruiseKt(track);
  const start = AIRCRAFT_CLASSES.indexOf(claimed);
  let idx = start;
  while (idx < AIRCRAFT_CLASSES.length - 1 && cruiseKt > gameConfig.aircraftClasses[AIRCRAFT_CLASSES[idx]!].maxCruiseKtas + gameConfig.classWindAllowanceKt) idx++;
  return { cls: AIRCRAFT_CLASSES[idx]!, bumped: idx > start, cruiseKt };
}

/** Calendar date (YYYY-MM-DD) of a moment in the scoring time zone. */
export function scoringDay(ms: number, timeZone: string = gameConfig.scoring.timeZone): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Season key (YYYY-MM) of a moment in the scoring time zone. */
export const seasonKey = (ms: number, timeZone?: string) => scoringDay(ms, timeZone).slice(0, 7);

/**
 * Where a monthly season stands: 'open' (this month), 'grace' (ended, late
 * uploads still count until lastUploadDay, Zulu), or 'final'. No countdowns:
 * the app shows a date, never a timer (principle 1).
 */
export function seasonStatus(season: string, nowMs: number): { state: 'open' | 'grace' | 'final' | 'future'; lastUploadDay: string } {
  const [y, m] = season.split('-').map(Number) as [number, number];
  const grace = gameConfig.scoring.lateUploadGraceDays;
  const lastUploadDay = new Date(Date.UTC(y, m, grace)).toISOString().slice(0, 10); // day `grace` of the next month
  const now = seasonKey(nowMs);
  if (season > now) return { state: 'future', lastUploadDay };
  if (season === now) return { state: 'open', lastUploadDay };
  return { state: seasonKey(nowMs - grace * 86_400_000) > season ? 'final' : 'grace', lastUploadDay };
}

/** Airborne seconds flown before time t within this track (gaps and ground time excluded). */
export function airborneSecondsBefore(track: ValidatedTrack, t: number): number {
  let sec = 0;
  for (const seg of track.segments) {
    if (!seg.airborne) continue;
    const a = seg.points[0]!.t, b = seg.points[seg.points.length - 1]!.t;
    if (t <= a) break;
    sec += (Math.min(t, b) - a) / 1000;
  }
  return sec;
}

/**
 * Multiplier for something flown after `airborneSecToday` seconds of the
 * pilot's airborne time in the rolling taper window: 1 up to the full-points threshold, then a straight
 * line down to 0 at the zero-points threshold.
 */
export function fatigueMultiplier(airborneSecToday: number): number {
  const s = gameConfig.scoring;
  const full = s.fullPointsAirborneHours * 3600, zero = s.zeroPointsAirborneHours * 3600;
  if (airborneSecToday <= full) return 1;
  if (airborneSecToday >= zero) return 0;
  return (zero - airborneSecToday) / (zero - full);
}

/**
 * Cumulative airborne distance (km) at each whole minute of airborne time in
 * the track: profile[m] is the distance flown in the first m airborne minutes.
 * Stored with the flight so daily distance can be re-scored without the file.
 */
export function airborneDistanceProfile(track: ValidatedTrack): number[] {
  const profile = [0];
  let sec = 0, km = 0;
  for (const seg of track.segments) {
    if (!seg.airborne) continue;
    for (let i = 1; i < seg.points.length; i++) {
      const a = seg.points[i - 1]!, b = seg.points[i]!;
      const dt = (b.t - a.t) / 1000, d = distanceKm(a, b);
      // Spread this leg's distance evenly over its seconds, closing minutes as we pass them.
      let left = dt;
      while (left > 0) {
        const toNext = 60 - (sec % 60);
        const step = Math.min(toNext, left);
        km += d * (step / dt);
        sec += step;
        left -= step;
        if (sec % 60 === 0) profile.push(km);
      }
    }
  }
  if (sec % 60 !== 0) profile.push(km);
  return profile.map((v) => Math.round(v * 1000) / 1000);
}

/** Class-weighted, taper-weighted distance from a profile, given airborne seconds flown earlier that day. */
export function distancePoints(profile: number[], cls: AircraftClass, priorSec: number): number {
  let pts = 0;
  for (let m = 1; m < profile.length; m++) {
    pts += (profile[m]! - profile[m - 1]!) * fatigueMultiplier(priorSec + (m - 1) * 60 + 30);
  }
  return pts * classWeight(cls);
}
