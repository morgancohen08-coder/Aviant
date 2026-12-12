import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { airborneDistanceProfile, distancePoints, fatigueMultiplier, classWeight, gameConfig, inferClass, processTrackFile, scoringDay, seasonKey } from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const run = (name: string) => processTrackFile(readFileSync(join(SAMPLES, name)), { now: Date.parse('2026-12-12T00:00:00Z') }).track;

describe('aircraft classes', () => {
  it('weights faster classes lower', () => {
    expect(classWeight('trainer')).toBe(1);
    expect(classWeight('high_performance')).toBeLessThan(classWeight('trainer'));
    expect(classWeight('turboprop')).toBeLessThan(classWeight('high_performance'));
  });

  it('keeps a trainer flight in the trainer class', () => {
    expect(inferClass(run('cybw-circuits.gpx'))).toMatchObject({ cls: 'trainer', bumped: false });
    expect(inferClass(run('cybw-cyqf.gpx'))).toMatchObject({ cls: 'trainer', bumped: false });
  });

  it('moves a fast piston claimed as a trainer up to high-performance', () => {
    const r = inferClass(run('fast-piston-cybw-cyqf.gpx'), 'trainer');
    expect(r).toMatchObject({ cls: 'high_performance', bumped: true });
    expect(r.cruiseKt).toBeGreaterThan(gameConfig.aircraftClasses.trainer.maxCruiseKt);
  });

  it('moves a turboprop claimed as a trainer up to turboprop', () => {
    expect(inferClass(run('turboprop-cybw-cyqf.gpx'), 'trainer')).toMatchObject({ cls: 'turboprop', bumped: true });
  });

  it('never moves a flight down: a turboprop flown slowly stays a turboprop', () => {
    expect(inferClass(run('cybw-circuits.gpx'), 'turboprop')).toMatchObject({ cls: 'turboprop', bumped: false });
  });

  it('accepts turboprop flights rather than rejecting them as airliners', () => {
    expect(run('turboprop-cybw-cyqf.gpx').stats.airborneDistanceKm).toBeGreaterThan(100);
  });
});

describe('scoring days and seasons', () => {
  it('counts days in Springbank local time', () => {
    // 05:30 UTC on 14 Nov is still 13 Nov in Alberta (UTC-7).
    expect(scoringDay(Date.parse('2026-11-14T05:30:00Z'))).toBe('2026-11-13');
    expect(scoringDay(Date.parse('2026-11-14T08:30:00Z'))).toBe('2026-11-14');
  });

  it('puts a late-evening flight on the last day of the month in that month', () => {
    expect(seasonKey(Date.parse('2026-12-01T04:00:00Z'))).toBe('2026-11');
  });
});

describe('daily fatigue taper', () => {
  const h = 3600;
  it('gives full points up to 4 airborne hours, then tapers linearly to 0 at 5', () => {
    expect(gameConfig.scoring.fullPointsAirborneHours).toBe(4);
    expect(gameConfig.scoring.zeroPointsAirborneHours).toBe(5);
    expect(fatigueMultiplier(0)).toBe(1);
    expect(fatigueMultiplier(4 * h)).toBe(1);
    expect(fatigueMultiplier(4.25 * h)).toBeCloseTo(0.75);
    expect(fatigueMultiplier(4.5 * h)).toBeCloseTo(0.5);
    expect(fatigueMultiplier(5 * h)).toBe(0);
    expect(fatigueMultiplier(9 * h)).toBe(0);
  });
});

describe('distance points', () => {
  it('builds a per-minute profile that ends at the airborne distance', () => {
    const t = run('cybw-cyqf.gpx');
    const p = airborneDistanceProfile(t);
    expect(p.length - 1).toBeCloseTo(t.stats.airborneSec / 60, -1);
    expect(p.at(-1)!).toBeCloseTo(t.stats.airborneDistanceKm, 0);
    for (let i = 1; i < p.length; i++) expect(p[i]!).toBeGreaterThanOrEqual(p[i - 1]!);
  });
  it('weights by class and tapers after 4 hours flown that day', () => {
    const p = airborneDistanceProfile(run('cybw-cyqf.gpx'));
    const full = distancePoints(p, 'trainer', 0);
    expect(full).toBeCloseTo(p.at(-1)!, 3);
    expect(distancePoints(p, 'turboprop', 0)).toBeCloseTo(full * 0.25, 3);
    expect(distancePoints(p, 'trainer', 5 * 3600)).toBe(0);
    const late = distancePoints(p, 'trainer', 4 * 3600);
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(full);
  });
  it('does not let a turboprop out-earn a trainer on distance for the same hour', () => {
    const tp = run('turboprop-cybw-cyqf.gpx'), tr = run('cybw-cyqf.gpx');
    const perHour = (t: typeof tp, c: 'trainer' | 'turboprop') => distancePoints(airborneDistanceProfile(t), c, 0) / (t.stats.airborneSec / 3600);
    expect(perHour(tp, 'turboprop')).toBeLessThan(perHour(tr, 'trainer'));
  });
});
