import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getResolution, gridDisk } from 'h3-js';
import { describe, expect, it } from 'vitest';
import {
  fileHash,
  gameConfig,
  isSuspicious,
  parseTrackFile,
  processTrackFile,
  sameFlightScore,
  TrackError,
  trackFingerprint,
  validateTrack,
  type ParsedTrack,
  type TrackErrorCode,
} from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const sample = (name: string) => readFileSync(join(SAMPLES, name));
const NOW = Date.parse('2026-12-12T00:00:00Z');
const run = (name: string) => processTrackFile(sample(name), { now: NOW });

function expectRejected(fn: () => unknown, code: TrackErrorCode) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TrackError);
    expect((e as TrackError).code).toBe(code);
    expect((e as TrackError).message.length).toBeGreaterThan(10);
    return;
  }
  throw new Error(`expected rejection ${code}`);
}

describe('parsing', () => {
  it('reads GPX track points with time and altitude', () => {
    const t = parseTrackFile(sample('cybw-cyqf.gpx'));
    expect(t.format).toBe('gpx');
    expect(t.name).toBe('CYBW to CYQF');
    expect(t.points.length).toBeGreaterThan(3000);
    const p = t.points[0]!;
    expect(p.lat).toBeCloseTo(51.107, 2);
    expect(p.altM).toBeCloseTo(3940 * 0.3048, -1);
    expect(p.t).toBe(Date.parse('2026-11-21T16:30:00Z'));
  });

  it('reads KML gx:Track and matches the GPX export of the same flight', () => {
    const gpx = parseTrackFile(sample('cybw-cyqf.gpx'));
    const kml = parseTrackFile(sample('cybw-cyqf.kml'));
    expect(kml.format).toBe('kml');
    expect(kml.points.length).toBe(gpx.points.length);
    expect(kml.points[100]!.t).toBe(gpx.points[100]!.t);
    expect(kml.points[100]!.lat).toBeCloseTo(gpx.points[100]!.lat, 6);
  });

  it('keeps steep turns at altitude airborne (a fast 360 is not a stop in mid-air)', () => {
    const v = validateTrack(parseTrackFile(sample('cybw-steep-turns.gpx')), { now: NOW });
    const airborne = v.segments.filter((s) => s.airborne);
    expect(airborne).toHaveLength(1);
    // The whole flight from lift-off to touchdown is one airborne piece, turns included.
    const mins = (airborne[0]!.points.at(-1)!.t - airborne[0]!.points[0]!.t) / 60_000;
    expect(mins).toBeGreaterThan(15);
  });

  it('treats a few slow seconds in mid-air (a hairpin turn) as part of the flight', () => {
    const v = validateTrack(parseTrackFile(sample('cybw-hairpin.gpx')), { now: NOW });
    expect(v.segments.filter((s) => s.airborne)).toHaveLength(1);
  });

  describe('odd but real-world exports of the same flight', () => {
    const gpx = () => parseTrackFile(sample('cybw-cyqf.gpx'));
    it('reads times written without a zone as UTC, whatever the computer\'s time zone', () => {
      const odd = parseTrackFile(sample('odd-local-times.gpx'));
      expect(odd.points.length).toBe(gpx().points.length);
      expect(odd.points[100]!.t).toBe(Math.floor(gpx().points[100]!.t / 1000) * 1000);
    });
    it('skips 0,0 and out-of-range fixes and treats unreadable heights as missing', () => {
      const odd = parseTrackFile(sample('odd-junk-points.gpx'));
      expect(odd.points.length).toBe(gpx().points.length);
      expect(odd.points.some((p) => p.lat === 0 || Math.abs(p.lat) > 90)).toBe(false);
      expect(odd.points.some((p) => p.altM !== null && !Number.isFinite(p.altM))).toBe(false);
      expect(odd.points.filter((p) => p.altM === null).length).toBeGreaterThan(10);
      const [a, b] = [validateTrack(odd, { now: NOW }), validateTrack(gpx(), { now: NOW })];
      expect(a.segments.filter((s) => s.airborne).length).toBe(b.segments.filter((s) => s.airborne).length);
    });
    it('reads KML coordinates separated by commas', () => {
      expect(parseTrackFile(sample('odd-comma-coords.kml')).points.length).toBe(gpx().points.length);
    });
    it('reads KML written as one Placemark per fix', () => {
      const odd = parseTrackFile(sample('odd-point-placemarks.kml'));
      expect(odd.points.length).toBe(gpx().points.length);
      expect(sameFlightScore(odd.points, gpx().points)).toBe(1);
    });
  });

  it('reads the ForeFlight track-log layout (Point markers, nanosecond times, accuracy arrays)', async () => {
    const gpx = parseTrackFile(sample('cybw-cyqf.gpx'));
    const ff = parseTrackFile(sample('cybw-cyqf-foreflight.kml'));
    expect(ff.format).toBe('kml');
    expect(ff.points.length).toBe(gpx.points.length); // start/end Points are not track points
    expect(ff.points.every((p) => p.altM !== -100000)).toBe(true);
    expect(ff.points[100]!.t).toBe(gpx.points[100]!.t); // nanoseconds are dropped, not misread
    const [a, b] = [validateTrack(ff, { now: NOW }), validateTrack(gpx, { now: NOW })];
    expect(a.segments.map((s) => [s.airborne, s.points.length])).toEqual(b.segments.map((s) => [s.airborne, s.points.length]));
    expect(a.flags).toEqual(b.flags);
    expect(sameFlightScore(ff.points, gpx.points)).toBe(1);
  });

  it('accepts bytes with a UTF-8 byte-order mark', () => {
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), sample('cybw-circuits.gpx')]);
    expect(parseTrackFile(withBom).points.length).toBeGreaterThan(1000);
  });

  it.each([
    ['empty.gpx', 'FILE_EMPTY'],
    ['not-a-track.gpx', 'UNKNOWN_FORMAT'],
    ['truncated.gpx', 'MALFORMED_XML'],
    ['route-only.gpx', 'ROUTE_NOT_TRACK'],
    ['no-timestamps.kml', 'NO_TIMESTAMPS'],
    ['zipped-track.kmz', 'ZIPPED_FILE'],
    ['glider-log.igc', 'UNSUPPORTED_FORMAT'],
    ['track-log.csv', 'UNSUPPORTED_FORMAT'],
  ] as const)('rejects %s with %s', (file, code) => {
    expectRejected(() => parseTrackFile(sample(file)), code);
  });

  it('rejects files over the size limit', () => {
    expectRejected(() => parseTrackFile(new Uint8Array(gameConfig.upload.maxFileBytes + 1)), 'FILE_TOO_LARGE');
  });

  it('rejects a GPX with a track element but no points', () => {
    expectRejected(() => parseTrackFile('<gpx><trk><trkseg></trkseg></trk></gpx>'), 'NO_TRACK');
  });
});

describe('validation', () => {
  it('accepts circuits and finds one airborne segment between taxi segments', () => {
    const { track } = run('cybw-circuits.gpx');
    expect(track.segments.map((s) => s.airborne)).toEqual([false, true, false]);
    expect(track.stats.airborneSec / 60).toBeGreaterThan(25);
    expect(track.flags).toEqual([]);
  });

  it('accepts a cross-country flight', () => {
    const { track } = run('cybw-cyqf.gpx');
    expect(track.stats.airborneDistanceKm).toBeGreaterThan(120);
    expect(isSuspicious(track.flags)).toBe(false);
  });

  it('removes isolated GPS spikes without rejecting the flight', () => {
    const clean = run('cybw-circuits.gpx');
    const spiked = run('cybw-circuits-spikes.gpx');
    expect(spiked.track.droppedPoints).toBe(3);
    expect(spiked.cells.map((c) => c.cell).sort()).toEqual(clean.cells.map((c) => c.cell).sort());
  });

  it('rejects a track where too many fixes are impossible jumps', () => {
    expectRejected(() => run('cybw-circuits-bad-signal.gpx'), 'TOO_MANY_BAD_POINTS');
  });

  it('rejects driving at highway speed', () => {
    expectRejected(() => run('driving-calgary-banff.gpx'), 'GROUND_TRAVEL');
  });

  it('rejects an airline flight', () => {
    expectRejected(() => run('airliner-yyc-yvr.gpx'), 'AIRLINER');
  });

  it('splits at a GPS gap', () => {
    const { track } = run('cybw-cyqf-gap.gpx');
    const air = track.segments.filter((s) => s.airborne);
    expect(air.length).toBe(2);
    const gapMs = air[1]!.points[0]!.t - air[0]!.points[air[0]!.points.length - 1]!.t;
    expect(gapMs).toBeGreaterThan(gameConfig.validation.maxGapSec * 1000);
  });

  it('flags a fabricated ruler-straight track for review', () => {
    const { track } = run('fabricated-straight-line.gpx');
    expect(track.flags).toContain('CONSTANT_SPEED');
    expect(track.flags).toContain('NO_GPS_NOISE');
    expect(isSuspicious(track.flags)).toBe(true);
  });

  it('rejects times in the future', () => {
    const parsed = parseTrackFile(sample('cybw-circuits.gpx'));
    expectRejected(() => validateTrack(parsed, { now: Date.parse('2026-11-01T00:00:00Z') }), 'TIMES_IN_FUTURE');
  });

  it('rejects tracks without altitude', () => {
    const parsed = parseTrackFile(sample('cybw-circuits.gpx'));
    const noAlt: ParsedTrack = { ...parsed, points: parsed.points.map((p) => ({ ...p, altM: null })) };
    expectRejected(() => validateTrack(noAlt, { now: NOW }), 'NO_ALTITUDE');
  });

  it('rejects tracks with too few points', () => {
    const parsed = parseTrackFile(sample('cybw-circuits.gpx'));
    expectRejected(() => validateTrack({ ...parsed, points: parsed.points.slice(0, 5) }, { now: NOW }), 'TOO_FEW_POINTS');
  });

  it('sorts out-of-order fixes and drops repeated timestamps', () => {
    const parsed = parseTrackFile(sample('cybw-circuits.gpx'));
    const shuffled: ParsedTrack = { ...parsed, points: [...parsed.points].reverse().concat(parsed.points.slice(0, 50)) };
    const a = validateTrack(parsed, { now: NOW });
    const b = validateTrack(shuffled, { now: NOW });
    expect(b.points.length).toBe(a.points.length);
  });
});

describe('hexes', () => {
  it('uses the configured H3 resolution', () => {
    const { cells } = run('cybw-circuits.gpx');
    expect(getResolution(cells[0]!.cell)).toBe(gameConfig.hex.resolution);
  });

  it('only counts airborne hexes, in the order first entered', () => {
    const { cells, track } = run('cybw-cyqf.gpx');
    for (let i = 1; i < cells.length; i++) expect(cells[i]!.firstTime).toBeGreaterThanOrEqual(cells[i - 1]!.firstTime);
    const firstAir = track.segments.find((s) => s.airborne)!.points[0]!.t;
    expect(cells[0]!.firstTime).toBeGreaterThanOrEqual(firstAir);
  });

  it('gives a plausible count for a cross-country (res 7 is about 2.4 km across)', () => {
    const { cells, track } = run('cybw-cyqf.gpx');
    const perKm = cells.length / track.stats.airborneDistanceKm;
    expect(perKm).toBeGreaterThan(0.3);
    expect(perKm).toBeLessThan(0.9);
  });

  it('leaves no holes along the line: every new hex touches one already crossed', () => {
    const { cells } = run('cybw-cyqf.gpx');
    const seen = new Set<string>([cells[0]!.cell]);
    for (const c of cells.slice(1)) {
      expect(gridDisk(c.cell, 1).some((n) => seen.has(n))).toBe(true);
      seen.add(c.cell);
    }
  });

  it('does not fill hexes across a GPS gap', () => {
    const full = run('cybw-cyqf.gpx').cells.length;
    const gap = run('cybw-cyqf-gap.gpx').cells.length;
    expect(gap).toBeLessThan(full - 15);
  });
});

describe('duplicates', () => {
  it('hashes the same file the same way and different files differently', async () => {
    expect(await fileHash(sample('cybw-cyqf.gpx'))).toBe(await fileHash(sample('cybw-cyqf.gpx')));
    expect(await fileHash(sample('cybw-cyqf.gpx'))).not.toBe(await fileHash(sample('cybw-cyqf.kml')));
  });

  it('recognises the GPX and KML exports of one flight as the same flight', async () => {
    const a = parseTrackFile(sample('cybw-cyqf.gpx')).points;
    const b = parseTrackFile(sample('cybw-cyqf.kml')).points;
    expect(await trackFingerprint(a)).toBe(await trackFingerprint(b));
    expect(sameFlightScore(a, b)).toBe(1);
  });

  it('scores different flights as different', () => {
    const a = parseTrackFile(sample('cybw-cyqf.gpx')).points;
    const b = parseTrackFile(sample('cybw-circuits.gpx')).points;
    expect(sameFlightScore(a, b)).toBe(0);
  });

  it('matches a partial copy of the same flight', () => {
    const a = parseTrackFile(sample('cybw-cyqf.gpx')).points;
    const b = parseTrackFile(sample('cybw-cyqf-gap.gpx')).points;
    expect(sameFlightScore(a, b)).toBeGreaterThan(0.95);
  });
});

describe('upload content type', () => {
  it('labels uploads by file name, never empty (browsers often give no type for .gpx)', async () => {
    const { trackContentType } = await import('../src/index.ts');
    expect(trackContentType('Flight.GPX')).toBe('application/gpx+xml');
    expect(trackContentType('track.kml')).toBe('application/vnd.google-earth.kml+xml');
    expect(trackContentType('track.kmz')).toBe('application/octet-stream');
    expect(trackContentType('no-extension')).toBe('application/octet-stream');
  });
});
