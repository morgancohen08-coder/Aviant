import { cellToLatLng, getResolution, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { crownTitle, distanceKm, gameConfig, regionBounds, regionCells, regionOutline, weekStart } from '../src/index.ts';

describe('regions', () => {
  const areas = gameConfig.regions.areas;
  it('splits the Calgary area into eight named sectors, keeping the old ids', () => {
    expect(areas.map((a) => a.id)).toEqual(['carstairs', 'beiseker', 'strathmore', 'blackie', 'okotoks', 'longview', 'bragg-creek', 'nw-practice']);
  });

  it('gives every hex in the ring to exactly one sector, its nearest seed, at the game resolution', () => {
    const p = gameConfig.regions.partition;
    const seen = new Set<string>();
    for (const r of areas) {
      const cells = regionCells(r);
      expect(cells.length).toBeGreaterThan(150);
      for (const c of cells) {
        expect(seen.has(c)).toBe(false); seen.add(c);
        expect(getResolution(c)).toBe(gameConfig.hex.resolution);
        const [lat, lon] = cellToLatLng(c);
        const d = distanceKm(p, { lat, lon });
        expect(d).toBeGreaterThan(p.innerKm - 3);
        expect(d).toBeLessThan(p.outerKm + 3);
        const nearest = [...areas].sort((a, b) => distanceKm(a, { lat, lon }) - distanceKm(b, { lat, lon }))[0]!;
        expect(nearest.id).toBe(r.id);
      }
    }
  });

  it('leaves CYYC and the city out of every region, and puts Springbank, Carstairs and Longview in their sectors', () => {
    const at = (lat: number, lon: number) => areas.find((r) => regionCells(r).includes(latLngToCell(lat, lon, gameConfig.hex.resolution)))?.id ?? null;
    expect(at(51.1315, -114.0103)).toBeNull(); // CYYC
    expect(at(51.045, -114.06)).toBeNull(); // downtown
    expect(at(51.565, -114.1)).toBe('carstairs');
    expect(at(50.53, -114.24)).toBe('longview');
    expect(at(51.06, -113.4)).toBe('strathmore');
    expect(['nw-practice', 'bragg-creek']).toContain(at(51.103, -114.374)); // CYBW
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
