import { cellToLatLng, getResolution } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { crownTitle, distanceKm, gameConfig, regionCells, weekStart } from '../src/index.ts';

describe('regions', () => {
  const areas = gameConfig.regions.areas;
  it('starts with the NW practice area, Carstairs and Longview', () => {
    expect(areas.map((a) => a.id)).toEqual(['nw-practice', 'carstairs', 'longview']);
  });

  it('covers each circle with hexes at the game resolution, all inside it', () => {
    for (const r of areas) {
      const cells = regionCells(r);
      expect(cells.length).toBeGreaterThan(20);
      for (const c of cells) {
        expect(getResolution(c)).toBe(gameConfig.hex.resolution);
        const [lat, lon] = cellToLatLng(c);
        expect(distanceKm(r, { lat, lon })).toBeLessThanOrEqual(r.radiusKm + 0.01);
      }
    }
  });

  it('keeps regions from overlapping, so each hex belongs to at most one', () => {
    const seen = new Set<string>();
    for (const r of areas) for (const c of regionCells(r)) { expect(seen.has(c)).toBe(false); seen.add(c); }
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
