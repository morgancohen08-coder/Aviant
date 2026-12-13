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

const partitionCache = new Map<number, Map<string, string[]>>();
/** Every hex in the ring, given to the nearest sector seed. */
function partition(resolution: number): Map<string, string[]> {
  const hit = partitionCache.get(resolution);
  if (hit) return hit;
  const p = gameConfig.regions.partition;
  const out = new Map<string, string[]>(gameConfig.regions.areas.map((a) => [a.id, []]));
  const inner = new Set(polygonToCells(circle(p.lat, p.lon, p.innerKm), resolution));
  for (const c of polygonToCells(circle(p.lat, p.lon, p.outerKm), resolution)) {
    if (inner.has(c)) continue;
    const [lat, lon] = cellToLatLng(c);
    let best = gameConfig.regions.areas[0]!, bestKm = Infinity;
    for (const a of gameConfig.regions.areas) {
      const d = distanceKm(a, { lat, lon });
      if (d < bestKm) { bestKm = d; best = a; }
    }
    out.get(best.id)!.push(c);
  }
  partitionCache.set(resolution, out);
  return out;
}

/** The hexes (H3 strings) of a region. Regions never overlap and leave the centre empty. */
export function regionCells(r: Region, resolution: number = gameConfig.hex.resolution): string[] {
  return partition(resolution).get(r.id) ?? [];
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
