import { cellToBoundary, latLngToCell, polygonToCells } from 'h3-js';
import { gameConfig } from './config.ts';
import { distanceKm, interpolate } from './geo.ts';
import type { ValidatedTrack } from './types.ts';

export interface CellCrossing {
  /** H3 cell index (hex string). */
  cell: string;
  /** Time the track first entered the cell (ms). */
  firstTime: number;
  /** Last time the track was in the cell (ms); the ranked map goes by the latest touch. */
  lastTime: number;
}

/**
 * Hexes crossed while airborne, in the order first entered. Segments are
 * densified so a fast leg between two distant fixes doesn't skip hexes.
 * Ground segments (taxi, run-up) and gaps never earn hexes.
 */
export function trackToCells(track: ValidatedTrack, resolution: number = gameConfig.hex.resolution): CellCrossing[] {
  const seen = new Map<string, number>();
  const last = new Map<string, number>();
  const spacing = gameConfig.hex.sampleSpacingKm;
  const add = (lat: number, lon: number, t: number) => {
    const cell = latLngToCell(lat, lon, resolution);
    if (!seen.has(cell)) seen.set(cell, t);
    last.set(cell, t);
  };
  for (const seg of track.segments) {
    if (!seg.airborne) continue;
    const pts = seg.points;
    add(pts[0]!.lat, pts[0]!.lon, pts[0]!.t);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      const steps = Math.ceil(distanceKm(a, b) / spacing);
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const p = interpolate(a, b, f);
        add(p.lat, p.lon, a.t + (b.t - a.t) * f);
      }
    }
  }
  return [...seen.entries()].map(([cell, firstTime]) => ({ cell, firstTime, lastTime: last.get(cell)! }));
}

/** GeoJSON polygons for cells, for map display. */
export function cellsToGeoJSON(cells: string[], properties: Record<string, unknown> = {}) {
  return {
    type: 'FeatureCollection' as const,
    features: cells.map((cell) => {
      const ring = cellToBoundary(cell, true); // [lng, lat]
      return {
        type: 'Feature' as const,
        properties: { cell, ...properties },
        geometry: { type: 'Polygon' as const, coordinates: [[...ring, ring[0]!]] },
      };
    }),
  };
}

/** Every hex whose centre lies in a box [west, south, east, north] (for the map's background grid). */
export function cellsInBox(b: [number, number, number, number], resolution: number = gameConfig.hex.resolution): string[] {
  const [w, s, e, n] = b;
  return polygonToCells([[s, w], [s, e], [n, e], [n, w]], resolution);
}

/**
 * The edges of every hex in a box as one list of two-point lines, each shared
 * edge once (half the drawing of outlining every hex), for the background grid.
 */
export function gridEdges(b: [number, number, number, number], resolution: number = gameConfig.hex.resolution): [number, number][][] {
  const seen = new Set<string>();
  const lines: [number, number][][] = [];
  const key = (p: number[]) => `${p[0]!.toFixed(6)},${p[1]!.toFixed(6)}`;
  for (const cell of cellsInBox(b, resolution)) {
    const ring = cellToBoundary(cell, true) as [number, number][];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, z = ring[(i + 1) % ring.length]!;
      const ka = key(a), kz = key(z);
      const k = ka < kz ? ka + '|' + kz : kz + '|' + ka;
      if (seen.has(k)) continue;
      seen.add(k);
      lines.push([a, z]);
    }
  }
  return lines;
}
