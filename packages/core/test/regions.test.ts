import { cellToLatLng, getResolution, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { cellsInBox, gridEdges, distanceKm, gameConfig, regionBounds, regionCells, regionOutline, weekStart } from '../src/index.ts';
import { ALBERTA, NO_REGIONS, insidePolygon } from '../src/alberta.ts';
import { WEST_AREAS } from '../src/regions-west.ts';
import { WEST_NO_REGIONS, WEST_OF_LON } from '../src/west.ts';

describe('regions', () => {
  const areas = gameConfig.regions.areas;
  it('keeps the eight original ids around Calgary, each region named after one chart place', () => {
    expect(areas.slice(0, 8).map((a) => a.id)).toEqual(['carstairs', 'beiseker', 'strathmore', 'blackie', 'okotoks', 'longview', 'bragg-creek', 'nw-practice']);
    expect(areas.find((a) => a.id === 'bragg-creek')!.name).toBe('Elbow Springs');
    expect(new Set(areas.map((a) => a.id)).size).toBe(areas.length);
    expect(new Set(areas.map((a) => a.name)).size).toBe(areas.length);
    for (const a of areas) {
      // One place: capitalised words ("Fort Macleod", "Lac La Biche", "St. Paul", "Fort McPherson"), never two names joined.
      expect(a.name).toMatch(/^(Mc)?[A-Z][a-z]*\.?( (Mc)?[A-Z][a-z]+\.?)*$/);
      expect(a.name).not.toMatch(/[-/&,]| and /);
    }
  });

  it('covers Alberta at the Calgary density, 300 NM around Springbank next door, and Canada west of Winnipeg', () => {
    const { reach } = gameConfig.regions;
    expect(reach.nm).toBe(300);
    expect(areas.length).toBeGreaterThan(500);
    const west = new Set<string>(WEST_AREAS.map((a) => a.id));
    for (const a of areas) {
      if (west.has(a.id)) {
        // West of Winnipeg, in Canada: clear of the 49th parallel except off Vancouver Island.
        expect(a.lon, a.name).toBeLessThan(WEST_OF_LON);
        expect(a.lon < -123.25 || a.lat - a.km / 111 >= 49, a.name).toBe(true);
        for (const z of WEST_NO_REGIONS) expect(distanceKm(a, z), `${a.name} in ${z.name}`).toBeGreaterThan(z.km);
      } else if (!insidePolygon(a, ALBERTA)) expect(distanceKm(reach, a) + a.km, a.name).toBeLessThanOrEqual(reach.nm * 1.852);
      for (const o of areas) if (o !== a) expect(distanceKm(a, o) - a.km - o.km, `${a.name} / ${o.name}`).toBeGreaterThan(3);
      for (const z of NO_REGIONS) expect(insidePolygon(a, z.polygon), `${a.name} in ${z.name}`).toBe(false);
    }
    // From the border to the Northwest Territories.
    for (let lat = 49; lat < 59; lat++) {
      expect(areas.some((a) => insidePolygon(a, ALBERTA) && a.lat >= lat && a.lat < lat + 1), `${lat}°N`).toBe(true);
    }
    // Every province and territory west of Winnipeg has regions, from the border to the Arctic coast.
    for (const [name, lon0, lon1] of [['BC', -139, -114], ['Saskatchewan', -110, -102], ['Manitoba west of Winnipeg', -102, -97.3]] as const) {
      for (let lat = 49; lat < 55; lat++) expect(WEST_AREAS.some((a) => a.lon >= lon0 && a.lon < lon1 && a.lat >= lat && a.lat < lat + 1), `${name} ${lat}°N`).toBe(true);
    }
    expect(WEST_AREAS.some((a) => a.lat > 60 && a.lon < -124)).toBe(true); // Yukon
    expect(WEST_AREAS.some((a) => a.lat > 68)).toBe(true); // Arctic coast
  });

  it('keeps each region a disc around its centre at the game resolution, never overlapping another', () => {
    const seen = new Set<string>();
    for (const r of areas) {
      const cells = regionCells(r);
      expect(cells.length).toBeGreaterThan(50);
      for (const c of cells) {
        expect(seen.has(c)).toBe(false); seen.add(c);
        expect(getResolution(c)).toBe(gameConfig.hex.resolution);
        const [lat, lon] = cellToLatLng(c);
        expect(distanceKm(r, { lat, lon })).toBeLessThanOrEqual(r.km + 0.01);
      }
    }
  });

  it('leaves gaps: busy airspace and the space between regions belong to nobody', () => {
    const at = (lat: number, lon: number) => areas.find((r) => regionCells(r).includes(latLngToCell(lat, lon, gameConfig.hex.resolution)))?.id ?? null;
    expect(at(51.1315, -114.0103)).toBeNull(); // CYYC
    expect(at(51.045, -114.06)).toBeNull(); // downtown
    expect(at(51.103, -114.374)).toBeNull(); // CYBW
    expect(at(50.7353, -113.9336)).toBeNull(); // CFX2 Okotoks Air Park
    expect(at(51.4, -113.8)).toBeNull(); // between Crossfield and Beiseker
    expect(at(50.66, -114.15)).toBeNull(); // between Okotoks and Longview
    expect(at(51.43, -114.03)).toBe('carstairs'); // Crossfield
    expect(at(50.55, -114.25)).toBe('longview');
    expect(at(51.06, -113.4)).toBe('strathmore');
    expect(at(52.43, -114.9)).toBe('rocky-mountain-house');
    expect(at(51.27, -114.56)).toBe('nw-practice');
    for (const k of gameConfig.regions.keepOut) {
      for (const r of areas.filter((a) => distanceKm(a, k) < a.km + k.km)) for (const c of regionCells(r)) {
        const [lat, lon] = cellToLatLng(c);
        expect(distanceKm(k, { lat, lon })).toBeGreaterThan(k.km);
      }
    }
  });

  it('draws each region border as a closed outline with bounds around its seed', () => {
    for (const r of areas) {
      const outline = regionOutline(r);
      expect(outline.length).toBeGreaterThan(0);
      const ring = outline[0]![0]!;
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      const [w, s, e, n] = regionBounds(r);
      expect(w).toBeLessThan(r.lon); expect(e).toBeGreaterThan(r.lon);
      expect(s).toBeLessThan(r.lat); expect(n).toBeGreaterThan(r.lat);
    }
  });
});

describe('background grid', () => {
  it('lists every hex in a box at the game resolution, about one per 5 km²', () => {
    const cells = cellsInBox([-114.6, 51.0, -114.2, 51.2]);
    const km2 = 0.2 * 111.32 * 0.4 * 111.32 * Math.cos((51.1 * Math.PI) / 180);
    expect(cells.length).toBeGreaterThan(km2 / 5.16 * 0.85);
    expect(cells.length).toBeLessThan(km2 / 5.16 * 1.15);
    expect(cells.every((c) => getResolution(c) === gameConfig.hex.resolution)).toBe(true);
    expect(cells).toContain(latLngToCell(51.1, -114.4, gameConfig.hex.resolution));
  });

  it('draws each shared edge once, not twice', () => {
    const b: [number, number, number, number] = [-114.6, 51.0, -114.2, 51.2];
    const n = cellsInBox(b).length;
    const edges = gridEdges(b);
    expect(edges.length).toBeGreaterThan(n * 3);
    expect(edges.length).toBeLessThan(n * 5); // outlining every hex would be 6 per hex
    expect(edges.every((e) => e.length === 2)).toBe(true);
  });

  it('builds a full-screen grid quickly', () => {
    const t = performance.now();
    gridEdges([-116.0, 50.5, -112.8, 51.7]); // about 6,000 hexes, more than the map ever draws
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('crowns', () => {
  it('starts weeks on Monday 00:00Z', () => {
    expect(new Date(weekStart(Date.parse('2026-11-14T17:00:00Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z'); // Saturday
    expect(new Date(weekStart(Date.parse('2026-11-09T00:00:00Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z');
    expect(new Date(weekStart(Date.parse('2026-11-15T23:59:59Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z'); // Sunday
  });
});
