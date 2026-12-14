import { cellToLatLng, cellsToMultiPolygon, polygonToCells } from 'h3-js';
import { gameConfig } from './config.ts';
import { distanceKm } from './geo.ts';

export type Region = (typeof gameConfig.regions.areas)[number];
export type TitleStyle = keyof typeof gameConfig.regions.titles;

function circle(lat: number, lon: number, km: number): [number, number][] {
  const ring: [number, number][] = [];
  const latKm = 111.32, lonKm = 111.32 * Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i < 72; i++) {
    const a = (2 * Math.PI * i) / 72;
    ring.push([lat + (km * Math.sin(a)) / latKm, lon + (km * Math.cos(a)) / lonKm]);
  }
  return ring;
}

const cellCache = new Map<number, Map<string, string[]>>();
/** Each region's hexes: inside its disc, outside every keep-out zone, nearer its own centre than any other. */
function allCells(resolution: number): Map<string, string[]> {
  const hit = cellCache.get(resolution);
  if (hit) return hit;
  const { areas, keepOut } = gameConfig.regions;
  const out = new Map<string, string[]>();
  for (const r of areas) {
    // Only nearby circles can matter: a centre 2 radii away is never nearer than r's own.
    const near = areas.filter((o) => o !== r && distanceKm(o, r) < 2 * r.km);
    const zones = keepOut.filter((k) => distanceKm(k, r) < k.km + r.km);
    const cells: string[] = [];
    for (const c of polygonToCells(circle(r.lat, r.lon, r.km), resolution)) {
      const [lat, lon] = cellToLatLng(c);
      const here = { lat, lon };
      if (zones.some((k) => distanceKm(k, here) <= k.km)) continue;
      const mine = distanceKm(r, here);
      if (near.some((o) => distanceKm(o, here) < mine)) continue;
      cells.push(c);
    }
    out.set(r.id, cells);
  }
  cellCache.set(resolution, out);
  return out;
}

/** The hexes (H3 strings) of a region. Regions never overlap; the space between them belongs to none. */
export function regionCells(r: Region, resolution: number = gameConfig.hex.resolution): string[] {
  return allCells(resolution).get(r.id) ?? [];
}

/** A region's border as GeoJSON MultiPolygon coordinates ([lon, lat]), for the map's separation lines. */
export function regionOutline(r: Region, resolution: number = gameConfig.hex.resolution): [number, number][][][] {
  return cellsToMultiPolygon(regionCells(r, resolution), true) as [number, number][][][];
}

/** Bounds [west, south, east, north] of a region, to zoom the map to it. */
export function regionBounds(r: Region): [number, number, number, number] {
  let w = 180, s = 90, e = -180, n = -90;
  for (const poly of regionOutline(r)) for (const ring of poly) for (const [lon, lat] of ring) {
    w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  return [w, s, e, n];
}

/** Title for a place (1-3) in the pilot's chosen form, or null. */
export function crownTitle(place: number, style: TitleStyle = 'neutral'): string | null {
  return gameConfig.regions.titles[style][place - 1] ?? null;
}

/** Monday 00:00Z of the week containing `ms` (weeks run Monday to Sunday, Zulu). */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}
