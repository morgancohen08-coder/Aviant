import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { distanceKm, gameConfig, identHeading, inMapCoverage, packRunways, parseOurAirports, parseRunways, runwaysGeoJSON, runwaysInBox, runwaySurface, unpackRunways } from '../src/index.ts';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'samples');
const text = (p: string) => readFileSync(join(SAMPLES, p), 'utf8');
const airports = new Map(parseOurAirports(text('airports/ourairports-alberta.csv')).map((a) => [a.ident, a]));
const runways = parseRunways(text('airports/ourairports-runways-alberta.csv'), airports);
const at = (ident: string) => runways.filter((r) => r.airport === ident);
const toPt = ([lon, lat]: [number, number]) => ({ lat, lon });
const bearing = (a: [number, number], b: [number, number]) => {
  const y = Math.sin(((b[0] - a[0]) * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180);
  const x = Math.cos((a[1] * Math.PI) / 180) * Math.sin((b[1] * Math.PI) / 180) - Math.sin((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.cos(((b[0] - a[0]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

describe('Runways for the map', () => {
  it('uses surveyed ends as they are (Springbank 08/26 and 17/35)', () => {
    const cybw = at('CYBW');
    expect(cybw).toHaveLength(2);
    expect(cybw.every((r) => r.surface === 'paved' && !r.approx)).toBe(true);
    const r1735 = cybw.find((r) => Math.abs(r.ends[0][1] - 51.11217) < 1e-4)!;
    expect(distanceKm(toPt(r1735.ends[0]), toPt(r1735.ends[1])) * 3280.84).toBeGreaterThan(4900);
  });

  it('leaves out closed runways, helipads and water lanes', () => {
    expect(at('CYYC')).toHaveLength(3); // 08/26 is closed
    expect(runways.every((r) => r.airport.length > 0)).toBe(true);
    const csv = 'id,airport_ref,airport_ident,length_ft,width_ft,surface,lighted,closed,le_ident,le_latitude_deg,le_longitude_deg,le_elevation_ft,le_heading_degT,le_displaced_threshold_ft,he_ident,he_latitude_deg,he_longitude_deg\n'
      + '1,1,CYBW,60,60,ASP,0,0,H1,,,,,,,,\n2,1,CYBW,3000,100,WATER,0,0,09,,,,,,27,,\n';
    expect(parseRunways(csv, airports)).toHaveLength(0);
  });

  it('places runways without surveyed ends on the airport point, turned from magnetic to true', () => {
    const r = at('CA-0497').find((x) => Math.abs(bearing(x.ends[0], x.ends[1]) - 30) < 25)!;
    expect(r.approx).toBe(true);
    // 03/21 magnetic is about 13-16 degrees east of that in true around Calgary.
    expect(bearing(r.ends[0], r.ends[1])).toBeGreaterThan(38);
    expect(bearing(r.ends[0], r.ends[1])).toBeLessThan(50);
    expect(distanceKm(toPt(r.ends[0]), toPt(r.ends[1])) * 3280.84).toBeCloseTo(3187, -1);
  });

  it('reads free-text surfaces', () => {
    expect(['ASP', 'ASPH-G', 'CONC', 'Hard Surfaced', 'ASPH-TURF'].map(runwaySurface)).toEqual(['paved', 'paved', 'paved', 'paved', 'paved']);
    expect(['TURF', 'Turf', 'GRS', 'Turf/Gravel', 'GRE'].map(runwaySurface)).toEqual(['grass', 'grass', 'grass', 'grass', 'grass']);
    expect(['GRVL', 'GRAVEL', 'DIRT', 'CLAY', 'UNK', ''].map(runwaySurface)).toEqual(['gravel', 'gravel', 'gravel', 'gravel', 'gravel', 'gravel']);
    expect(runwaySurface('WATER')).toBeNull();
  });

  it('reads headings from runway names', () => {
    expect([identHeading('16'), identHeading('09L'), identHeading('36'), identHeading('NW'), identHeading('H1'), identHeading('40')]).toEqual([160, 90, 0, 315, null, null]);
  });

  it('covers the map area and follows regions beyond it', () => {
    const { reach } = gameConfig.regions;
    expect(inMapCoverage({ lat: 51.1, lon: -114.37 }, reach, [])).toBe(true);
    expect(inMapCoverage({ lat: 49.2, lon: -123.2 }, reach, [])).toBe(false); // Vancouver, outside 300 NM today
    expect(inMapCoverage({ lat: 49.2, lon: -123.2 }, reach, [{ lat: 49.25, lon: -123.1 }])).toBe(true);
  });

  it('writes one short line per runway and its name just inside each end', () => {
    const fc = runwaysGeoJSON(at('CYBW'));
    const lines = fc.features.filter((f) => f.geometry.type === 'LineString');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ properties: { a: 'CYBW', s: 'paved', w: 1 } });
    const num = (n: string) => fc.features.find((f) => f.properties.n === n)!;
    // 17 is landed on heading south, so it sits at the north end; 35 at the south end; 08 at the west end of 08/26.
    const lat = (n: string) => (num(n).geometry.coordinates as [number, number])[1];
    expect(lat('17')).toBeGreaterThan(lat('35'));
    expect(lat('17')).toBeLessThan(51.11217); // inside the runway, not past its end
    const lon = (n: string) => (num(n).geometry.coordinates as [number, number])[0];
    expect(lon('08')).toBeLessThan(lon('26'));
  });

  it('names a runway end only when the data has a name for it', () => {
    const r = { ...at('CYBW')[0]!, idents: ['', 'S'] as [string, string] };
    expect(runwaysGeoJSON([r]).features.filter((f) => f.geometry.type === 'Point').map((f) => f.properties.n)).toEqual(['S']);
  });

  it('ships a map file for the whole coverage', () => {
    const packed = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'apps', 'mobile', 'public', 'runways.json'), 'utf8')).rows as string;
    const all = unpackRunways(packed);
    const shipped = runwaysGeoJSON(all);
    // Packing keeps every end to about a metre.
    const cybw = all.filter((r) => r.airport === 'CYBW');
    expect(cybw.length).toBeGreaterThan(0);
    expect(runwaysInBox(all, [-114.4, 51.09, -114.35, 51.12]).some((r) => r.airport === 'CYBW')).toBe(true);
    expect(runwaysInBox(all, [-114.4, 51.09, -114.35, 51.12]).some((r) => r.airport === 'CYYC')).toBe(false);
    expect(unpackRunways(packRunways(cybw))).toEqual(cybw);
    const idents = new Set(shipped.features.map((f: { properties: { a: string } }) => f.properties.a));
    for (const a of ['CYBW', 'CYYC', 'CEN3', 'CYQF', 'CYXC', 'KGTF', 'CYOW', 'CYHZ', 'KOSH', 'KAPA', 'PAMR', 'PHOG']) expect(idents.has(a)).toBe(true);
    const lines = shipped.features.filter((f: { geometry: { type: string } }) => f.geometry.type === 'LineString');
    expect(lines.length).toBeGreaterThan(400);
    expect(shipped.features.filter((f: { properties: { n?: string } }) => f.properties.n).length).toBeGreaterThan(lines.length); // most runways have two named ends
  });
});
