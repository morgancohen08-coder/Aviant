import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareWithAdsb, processTrackFile, type TrackPoint } from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const NOW = Date.parse('2026-12-12T00:00:00Z');
const run = (name: string) => processTrackFile(readFileSync(join(SAMPLES, name)), { now: NOW }).track;

/** Simulated ADS-B: one fix every 5 s, offset ~100 m, from the airborne part only. */
function adsbFrom(points: TrackPoint[], keep: (p: TrackPoint, i: number) => boolean = () => true): TrackPoint[] {
  return points.filter((p, i) => i % 5 === 0 && keep(p, i)).map((p) => ({ ...p, lat: p.lat + 0.0009 }));
}
const airborne = (name: string) => run(name).segments.filter((s) => s.airborne).flatMap((s) => s.points);

describe('ADS-B comparison', () => {
  it('passes when the aircraft flew the uploaded route', () => {
    const r = compareWithAdsb(run('cybw-cyqf.gpx'), adsbFrom(airborne('cybw-cyqf.gpx')));
    expect(r.result).toBe('pass');
    expect(r.coverageShare).toBeGreaterThan(0.95);
    expect(r.matchShare).toBeGreaterThan(0.95);
  });

  it('passes with partial coverage (low-level gaps) as long as enough agrees', () => {
    const pts = airborne('cybw-cyqf.gpx');
    const mid = pts[Math.floor(pts.length / 2)]!.t;
    const r = compareWithAdsb(run('cybw-cyqf.gpx'), adsbFrom(pts, (p) => p.t > mid));
    expect(r.result).toBe('pass');
    expect(r.coverageShare).toBeLessThan(0.6);
  });

  it('fails when the claimed aircraft was somewhere else at that time', () => {
    const upload = run('cybw-cyqf.gpx');
    const elsewhere = adsbFrom(airborne('cybw-cyqf.gpx')).map((p) => ({ ...p, lat: p.lat + 0.5 }));
    expect(compareWithAdsb(upload, elsewhere).result).toBe('fail');
  });

  it('fails when the claimed aircraft flew a different flight at the same time', () => {
    const upload = run('cybw-cyqf.gpx');
    const t0 = upload.segments.find((s) => s.airborne)!.points[0]!.t;
    const circuits = airborne('cybw-circuits.gpx');
    const shift = t0 - circuits[0]!.t;
    const other = adsbFrom(circuits).map((p) => ({ ...p, t: p.t + shift }));
    expect(compareWithAdsb(upload, other).result).toBe('fail');
  });

  it('reports no data when the provider has nothing', () => {
    expect(compareWithAdsb(run('cybw-circuits.gpx'), null).result).toBe('no_data');
    expect(compareWithAdsb(run('cybw-circuits.gpx'), []).result).toBe('no_data');
  });

  it('reports no data when coverage is too thin to judge', () => {
    const pts = airborne('cybw-cyqf.gpx');
    const r = compareWithAdsb(run('cybw-cyqf.gpx'), adsbFrom(pts, (_, i) => i < 150));
    expect(r.result).toBe('no_data');
  });

  it('never passes ADS-B from a different day', () => {
    const shifted = adsbFrom(airborne('cybw-cyqf.gpx')).map((p) => ({ ...p, t: p.t + 86_400_000 }));
    expect(compareWithAdsb(run('cybw-cyqf.gpx'), shifted).result).toBe('no_data');
  });
});
