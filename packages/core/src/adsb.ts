import { gameConfig } from './config.ts';
import { distanceKm } from './geo.ts';
import type { TrackPoint, ValidatedTrack } from './types.ts';

/**
 * A source of ADS-B positions for one aircraft. Implementations must not
 * persist what they fetch: the server compares in memory and keeps only the
 * result (provider terms limit storage, and it keeps us private by default).
 */
export interface AdsbProvider {
  readonly name: string;
  /** How far back the provider keeps history (days); older flights aren't looked up. Unlimited when absent. */
  readonly historyDays?: number;
  /** Positions for the aircraft between two times, or null if the provider has none. */
  fetchTrack(registration: string, fromMs: number, toMs: number): Promise<TrackPoint[] | null>;
}

export type AdsbResult = 'pass' | 'fail' | 'no_data';

export interface AdsbComparison {
  result: AdsbResult;
  /** Plain-language reason, shown to the pilot. */
  reason: string;
  /** Share of the upload's airborne minutes that had an ADS-B fix nearby in time. */
  coverageShare: number;
  /** Of those, the share where both were within matchKm of each other. */
  matchShare: number;
}

/**
 * Does the ADS-B track of the claimed aircraft agree with the pilot's upload?
 * Compared minute by minute over the airborne part of the upload only.
 * A pass shows the claimed aircraft flew this route at this time; it does not
 * prove who was flying it.
 */
export function compareWithAdsb(upload: ValidatedTrack, adsb: TrackPoint[] | null): AdsbComparison {
  const c = gameConfig.adsb;
  const minutes: TrackPoint[] = [];
  for (const seg of upload.segments) {
    if (!seg.airborne) continue;
    let lastMinute = -1;
    for (const p of seg.points) {
      const m = Math.floor(p.t / 60_000);
      if (m !== lastMinute) { minutes.push(p); lastMinute = m; }
    }
  }
  const none = (reason: string): AdsbComparison => ({ result: 'no_data', reason, coverageShare: 0, matchShare: 0 });
  if (!adsb || adsb.length === 0) return none('No ADS-B data was found for this aircraft at this time.');
  if (minutes.length === 0) return none('The upload has no airborne part to compare.');

  const sorted = [...adsb].sort((a, b) => a.t - b.t);
  let paired = 0, matched = 0;
  for (const p of minutes) {
    const q = nearestInTime(sorted, p.t);
    if (!q || Math.abs(q.t - p.t) > c.pairWindowSec * 1000) continue;
    paired++;
    if (distanceKm(p, q) <= c.matchKm) matched++;
  }
  const coverageShare = paired / minutes.length;
  const matchShare = paired ? matched / paired : 0;
  const pct = (x: number) => `${Math.round(x * 100)}%`;

  if (coverageShare < c.minCoverageShare) {
    return { result: 'no_data', reason: `ADS-B saw this aircraft for only ${pct(coverageShare)} of the flight, too little to check.`, coverageShare, matchShare };
  }
  if (matchShare < c.passMatchShare) {
    return { result: 'fail', reason: `The aircraft's ADS-B track doesn't match this upload (${pct(matchShare)} of positions agree).`, coverageShare, matchShare };
  }
  if (coverageShare < c.passCoverageShare) {
    return { result: 'no_data', reason: `ADS-B agrees where it saw the aircraft, but covered only ${pct(coverageShare)} of the flight.`, coverageShare, matchShare };
  }
  return { result: 'pass', reason: `ADS-B confirms this aircraft flew this route (${pct(matchShare)} of ${pct(coverageShare)} coverage agree).`, coverageShare, matchShare };
}

function nearestInTime(sorted: TrackPoint[], t: number): TrackPoint | undefined {
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.t < t) lo = mid + 1; else hi = mid;
  }
  const a = sorted[lo], b = sorted[lo - 1];
  if (!a) return b;
  if (!b) return a;
  return Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b;
}
