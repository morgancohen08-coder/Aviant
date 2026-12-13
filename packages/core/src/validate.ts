import { gameConfig } from './config.ts';
import { distanceKm, FT_PER_M, KM_PER_NM, speedKt } from './geo.ts';
import { TrackError, type ParsedTrack, type Segment, type TrackFlag, type TrackPoint, type ValidatedTrack } from './types.ts';

const cfg = gameConfig.validation;

export interface ValidateOptions {
  /** Current time, injectable for tests. */
  now?: number;
}

/**
 * Clean and check a parsed track. Throws TrackError for tracks that can't be a
 * GA flight; returns flags for tracks that look fabricated (scored, but held
 * for review by the server).
 */
export function validateTrack(track: ParsedTrack, opts: ValidateOptions = {}): ValidatedTrack {
  const now = opts.now ?? Date.now();

  // 1. Sort by time and drop repeated timestamps.
  const sorted = [...track.points].sort((a, b) => a.t - b.t);
  const pts: TrackPoint[] = [];
  for (const p of sorted) if (pts.length === 0 || p.t > pts[pts.length - 1]!.t) pts.push(p);

  if (pts.length < gameConfig.upload.minPoints) {
    throw new TrackError('TOO_FEW_POINTS', `The track has only ${pts.length} usable points. It needs at least ${gameConfig.upload.minPoints}.`);
  }
  if (pts[pts.length - 1]!.t > now + cfg.futureToleranceSec * 1000) {
    throw new TrackError('TIMES_IN_FUTURE', 'The track has times in the future. Check the device clock and export again.');
  }
  const withAlt = pts.filter((p) => p.altM !== null && Number.isFinite(p.altM)).length;
  if (withAlt < pts.length / 2) {
    throw new TrackError('NO_ALTITUDE', 'The track has no altitude, so we can’t tell a flight from a drive. Export a track log that includes altitude.');
  }

  // 2. Drop isolated GPS spikes: a fix that is impossible to reach AND impossible to leave.
  const clean: TrackPoint[] = [];
  let dropped = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const prev = clean[clean.length - 1];
    const next = pts[i + 1];
    const badIn = prev ? speedKt(prev, p) > cfg.maxPlausibleSpeedKt : false;
    const badOut = next ? speedKt(p, next) > cfg.maxPlausibleSpeedKt : false;
    // Middle fix: bad both ways. First fix: bad out while the next two agree. Last fix: bad in.
    const spike = prev && next ? badIn && badOut : prev ? badIn : badOut && nextTwoAgree(pts, i);
    if (spike) { dropped++; continue; }
    clean.push(p);
  }
  if (dropped / pts.length > cfg.maxBadPointShare) {
    throw new TrackError('TOO_MANY_BAD_POINTS', `${Math.round((dropped / pts.length) * 100)}% of the points jump impossibly far. The GPS signal was too poor to score this flight.`);
  }

  // 3. Split at long gaps and at jumps that can't be flown.
  const pieces: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (const p of clean) {
    const prev = cur[cur.length - 1];
    if (prev && (p.t - prev.t > cfg.maxGapSec * 1000 || speedKt(prev, p) > cfg.maxPlausibleSpeedKt)) {
      pieces.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) pieces.push(cur);

  // 4. Classify each piece into ground and airborne segments.
  const groundRefM = groundReference(clean);
  const segments: Segment[] = [];
  pieces.forEach((piece, i) => segments.push(...classify(piece, groundRefM, i > 0, i < pieces.length - 1)));

  const airborne = segments.filter((s) => s.airborne);
  if (airborne.length === 0) {
    throw new TrackError('GROUND_TRAVEL', 'This looks like ground travel, not a flight: it never climbed well above the ground at flying speed. If it was a flight, start recording before take-off and stop after landing.');
  }
  for (const seg of airborne) {
    if (sustainedAbove(seg.points, cfg.airlinerSpeedKt, cfg.airlinerSustainSec)) {
      throw new TrackError('AIRLINER', 'This looks like an airline flight: it held airliner speeds for a long time. If you fly a fast turbine aircraft, contact us.');
    }
  }

  const speeds = airborne.flatMap((s) => pointSpeeds(s.points));
  return {
    points: clean,
    segments,
    droppedPoints: dropped,
    flags: fabricationFlags(airborne),
    startTime: clean[0]!.t,
    endTime: clean[clean.length - 1]!.t,
    stats: {
      airborneSec: airborne.reduce((s, seg) => s + (last(seg.points).t - seg.points[0]!.t) / 1000, 0),
      airborneDistanceKm: airborne.reduce((s, seg) => s + pathKm(seg.points), 0),
      maxGroundSpeedKt: speeds.length ? Math.max(...speeds) : 0,
    },
  };
}

function nextTwoAgree(pts: TrackPoint[], i: number): boolean {
  const a = pts[i + 1], b = pts[i + 2];
  return !!a && !!b && speedKt(a, b) <= cfg.maxPlausibleSpeedKt;
}

const last = <T>(a: T[]): T => a[a.length - 1]!;

function pathKm(points: TrackPoint[]): number {
  let km = 0;
  for (let i = 1; i < points.length; i++) km += distanceKm(points[i - 1]!, points[i]!);
  return km;
}

/** Ground speed at each point, measured over about 30 seconds to smooth GPS jitter. */
function windowSpeeds(points: TrackPoint[], windowMs = 30_000): number[] {
  const out: number[] = [];
  let lo = 0, hi = 0;
  for (let i = 0; i < points.length; i++) {
    const t = points[i]!.t;
    while (points[lo]!.t < t - windowMs / 2) lo++;
    while (hi + 1 < points.length && points[hi + 1]!.t <= t + windowMs / 2) hi++;
    const a = points[lo === hi && lo > 0 ? lo - 1 : lo]!;
    const b = points[lo === hi && hi + 1 < points.length ? hi + 1 : hi]!;
    out.push(a === b ? 0 : (distanceKm(a, b) / KM_PER_NM) / ((b.t - a.t) / 3_600_000));
  }
  return out;
}

/**
 * Speed for telling flying from stopped. Over 30 seconds, to smooth GPS jitter
 * on the ground; but well above the ground, also over 10 seconds, so a steep
 * turn (a 360 in under 40 s barely moves the aircraft over 30 s) never looks
 * like a stop in mid-air. Near the ground only the 30-second measure counts,
 * so take-off and landing are judged exactly as before.
 */
function movingSpeeds(points: TrackPoint[], groundRefM: number | null): number[] {
  const long = windowSpeeds(points);
  if (groundRefM === null) return long;
  const short = windowSpeeds(points, 10_000);
  const high = groundRefM + cfg.minClimbFt / FT_PER_M;
  return long.map((v, i) => (points[i]!.altM !== null && points[i]!.altM! > high ? Math.max(v, short[i]!) : v));
}

function pointSpeeds(points: TrackPoint[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < points.length; i++) out.push(speedKt(points[i - 1]!, points[i]!));
  return out;
}

/**
 * Split a continuous piece into runs above and below flying speed. A fast run
 * counts as airborne only if it lasts long enough AND spends most of its time
 * well above both its start and end altitude. Cars follow the terrain between
 * their endpoints; aircraft climb above it.
 */
function classify(piece: TrackPoint[], groundRefM: number | null, cutBefore: boolean, cutAfter: boolean): Segment[] {
  const v = movingSpeeds(piece, groundRefM);
  const runs: { from: number; to: number; fast: boolean }[] = [];
  for (let i = 0; i < piece.length; i++) {
    const fast = v[i]! >= cfg.minAirborneSpeedKt;
    const r = runs[runs.length - 1];
    if (r && r.fast === fast) r.to = i;
    else runs.push({ from: i, to: i, fast });
  }
  // A short slow dip between two fast runs is a tight turn or a GPS blip, not a stop.
  for (let k = runs.length - 2; k >= 1; k--) {
    const r = runs[k]!;
    if (r.fast || !runs[k - 1]!.fast || !runs[k + 1]!.fast) continue;
    if ((piece[r.to + 1]!.t - piece[r.from - 1]!.t) / 1000 >= cfg.minStopSec) continue;
    runs[k - 1]!.to = runs[k + 1]!.to;
    runs.splice(k, 2);
  }
  const segs: Segment[] = runs.map((r) => {
    const points = piece.slice(r.from, r.to + 1);
    // A run cut off by a gap didn't start or end on the ground, so its altitude
    // there says nothing about the terrain: use the ground reference instead.
    // The file's own first and last fixes are treated as on the ground, so a
    // recording must start before take-off and end after landing.
    const startCut = cutBefore && r.from === 0;
    const endCut = cutAfter && r.to === piece.length - 1;
    return { points, airborne: r.fast && isAirborneRun(points, startCut, endCut, groundRefM) };
  });
  // Merge neighbours with the same classification, sharing the boundary point
  // so no hex is skipped between a ground and an airborne segment.
  const merged: Segment[] = [];
  for (const s of segs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.airborne === s.airborne) prev.points.push(...s.points);
    else {
      if (prev) s.points.unshift(last(prev.points));
      merged.push(s);
    }
  }
  return merged;
}

function isAirborneRun(points: TrackPoint[], startCut: boolean, endCut: boolean, groundRefM: number | null): boolean {
  if ((last(points).t - points[0]!.t) / 1000 < cfg.minAirborneSec) return false;
  const alts = points.map((p) => p.altM).filter((a): a is number => a !== null);
  if (alts.length < 2) return false;
  const edges: number[] = [];
  if (!startCut) edges.push(alts[0]!);
  if (!endCut) edges.push(alts[alts.length - 1]!);
  if (startCut || endCut) {
    if (groundRefM !== null) edges.push(groundRefM);
    else if (edges.length === 0) edges.push(Math.min(...alts));
  }
  const edge = Math.max(...edges);
  const threshold = edge + cfg.minClimbFt / FT_PER_M;
  // Time-weighted share of the run spent above the threshold.
  let above = 0, total = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = points[i]!.t - points[i - 1]!.t;
    total += dt;
    const a = points[i]!.altM;
    if (a !== null && a >= threshold) above += dt;
  }
  return total > 0 && above / total >= 0.5;
}

/** Median altitude of the slow (taxi or parked) fixes, or null if there are none. */
function groundReference(points: TrackPoint[]): number | null {
  const v = windowSpeeds(points);
  const alts = points.filter((p, i) => v[i]! < cfg.minAirborneSpeedKt && p.altM !== null).map((p) => p.altM!).sort((a, b) => a - b);
  return alts.length ? alts[Math.floor(alts.length / 2)]! : null;
}

function sustainedAbove(points: TrackPoint[], kt: number, sec: number): boolean {
  const v = windowSpeeds(points, 60_000);
  let start: number | null = null;
  for (let i = 0; i < points.length; i++) {
    if (v[i]! > kt) {
      start ??= points[i]!.t;
      if ((points[i]!.t - start) / 1000 >= sec) return true;
    } else start = null;
  }
  return false;
}

function fabricationFlags(airborne: Segment[]): TrackFlag[] {
  const flags: TrackFlag[] = [];
  const f = gameConfig.fabrication;

  const speeds = airborne.flatMap((s) => pointSpeeds(s.points)).filter((s) => s > cfg.minAirborneSpeedKt);
  if (speeds.length > 50) {
    const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / speeds.length);
    if (sd / mean < f.minSpeedVariation) flags.push('CONSTANT_SPEED');
  }

  // Real GPS wanders sideways; generated straight lines are exactly collinear.
  let triples = 0, collinear = 0;
  for (const seg of airborne) {
    for (let i = 2; i < seg.points.length; i++) {
      const a = seg.points[i - 2]!, b = seg.points[i - 1]!, c = seg.points[i]!;
      const ux = b.lon - a.lon, uy = b.lat - a.lat, vx = c.lon - a.lon, vy = c.lat - a.lat;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (len === 0) continue;
      triples++;
      // Sine of the angle at a; real fixes a few seconds apart wobble far more than 0.001.
      if (Math.abs(ux * vy - uy * vx) / len < 1e-3) collinear++;
    }
  }
  if (triples > 50 && collinear / triples > 0.9) flags.push('NO_GPS_NOISE');
  return flags;
}

/** Flags that should hold a flight's competitive points for review. */
export const isSuspicious = (flags: TrackFlag[]) => flags.includes('CONSTANT_SPEED') || flags.includes('NO_GPS_NOISE');
