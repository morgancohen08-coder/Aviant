import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { airportClimbCheck, gameConfig, groundStops, isSuspicious, nearestAirport, processTrackFile, regionCells, type Airport } from '../src/index.ts';
import { AIRPORTS } from '../../../scripts/make-test-flights.ts';

// The cloud test flights (npm run test-flights): each must score like a real flight.
const DIR = join(import.meta.dirname, '..', '..', '..', 'samples', 'test-flights');
const NOW = Date.parse('2026-12-14T04:00:00Z');
const airports: Airport[] = Object.entries(AIRPORTS).map(([ident, a]) => ({ ident, name: ident, type: 'small_airport', lat: a.lat, lon: a.lon, elevationFt: a.elevFt, country: 'CA', region: '', municipality: '' }));
const expectedStops: Record<string, string[]> = {
  '01-cybw-local-cochrane.gpx': ['CYBW', 'CYBW'],
  '02-cybw-cea3-cybw.gpx': ['CYBW', 'CEA3', 'CYBW'],
  '03-cybw-local-south-loop.kml': ['CYBW', 'CYBW'],
  '04-cybw-cyqf.gpx': ['CYBW', 'CYQF'],
  '05-cyqf-cyrm-cybw.gpx': ['CYQF', 'CYRM', 'CYBW'],
  '06-cybw-local-drumheller.gpx': ['CYBW', 'CYBW'],
  '07-cybw-cyql.gpx': ['CYBW', 'CYQL'],
  '08-cyql-czpc-cybw.kml': ['CYQL', 'CZPC', 'CYBW'],
  '09-cybw-cyxh.gpx': ['CYBW', 'CYXH'],
  '10-cyxh-cyky-cybw.gpx': ['CYXH', 'CYKY', 'CYBW'],
  '11-cybw-cyxc.gpx': ['CYBW', 'CYXC'],
  '12-cybw-cex3.gpx': ['CYBW', 'CEX3'],
};

describe('cloud test flights', () => {
  const files = readdirSync(DIR).filter((f) => /\.(gpx|kml)$/.test(f)).sort();
  it('has all the flights', () => expect(files).toEqual(Object.keys(expectedStops)));

  for (const file of files) {
    it(`${file} scores cleanly with the right airports`, () => {
      const { track, cells } = processTrackFile(readFileSync(join(DIR, file)), { now: NOW });
      expect(isSuspicious(track.flags), track.flags.join()).toBe(false);
      expect(cells.length).toBeGreaterThan(20);
      expect(track.startTime).toBeGreaterThanOrEqual(Date.parse('2026-12-01T00:00:00Z'));
      const stops = groundStops(track);
      expect(stops.map((s) => nearestAirport(s, airports)?.ident)).toEqual(expectedStops[file]);
      const dep = stops[0]!, arr = stops[stops.length - 1]!;
      expect(airportClimbCheck(track, nearestAirport(dep, airports)!.elevationFt, nearestAirport(arr, airports)!.elevationFt)).toEqual({ departureOk: true, arrivalOk: true });
    });
  }

  it('crosses many regions between them', () => {
    const flown = new Set(files.flatMap((f) => processTrackFile(readFileSync(join(DIR, f)), { now: NOW }).cells.map((c) => c.cell)));
    const touched = gameConfig.regions.areas.filter((r) => regionCells(r).some((c) => flown.has(c)));
    expect(touched.length).toBeGreaterThan(15);
  });
});
