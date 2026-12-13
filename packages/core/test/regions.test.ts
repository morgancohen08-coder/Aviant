import { cellToLatLng, getResolution, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { crownTitle, distanceKm, gameConfig, regionBounds, regionCells, regionOutline, weekStart } from '../src/index.ts';

describe('regions', () => {
  const areas = gameConfig.regions.areas;
  it('names eight separate areas around Calgary with one word each, keeping the old ids', () => {
    expect(areas.map((a) => a.id)).toEqual(['carstairs', 'beiseker', 'strathmore', 'blackie', 'okotoks', 'longview', 'bragg-creek', 'nw-practice']);
    for (const a of areas) expect(a.name).toMatch(/^[A-Z][a-z]+$/);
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
    expect(at(50.7353, -113.9336)).toBeNull(); // CFX8 Okotoks
    expect(at(51.4, -113.8)).toBeNull(); // between Crossfield and Beiseker
    expect(at(50.66, -114.15)).toBeNull(); // between Okotoks and Longview
    expect(at(51.43, -114.03)).toBe('carstairs'); // Crossfield
    expect(at(50.55, -114.25)).toBe('longview');
    expect(at(51.06, -113.4)).toBe('strathmore');
    expect(at(51.27, -114.56)).toBe('nw-practice');
    for (const k of gameConfig.regions.keepOut) {
      for (const r of areas) for (const c of regionCells(r)) {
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

describe('crowns', () => {
  it('has titles in three forms for each place', () => {
    expect([1, 2, 3].map((p) => crownTitle(p, 'king'))).toEqual(['King', 'Prince', 'Duke']);
    expect([1, 2, 3].map((p) => crownTitle(p, 'queen'))).toEqual(['Queen', 'Princess', 'Duchess']);
    expect([1, 2, 3].map((p) => crownTitle(p, 'neutral'))).toEqual(['Monarch', 'Heir', 'Noble']);
    expect(crownTitle(4, 'king')).toBeNull();
  });

  it('starts weeks on Monday 00:00Z', () => {
    expect(new Date(weekStart(Date.parse('2026-11-14T17:00:00Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z'); // Saturday
    expect(new Date(weekStart(Date.parse('2026-11-09T00:00:00Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z');
    expect(new Date(weekStart(Date.parse('2026-11-15T23:59:59Z'))).toISOString()).toBe('2026-11-09T00:00:00.000Z'); // Sunday
  });
});
