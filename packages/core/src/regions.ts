import { cellToLatLng, cellsToMultiPolygon, getResolution, polygonToCells } from 'h3-js';
import { gameConfig } from './config.ts';
import { distanceKm } from './geo.ts';

export type Region = (typeof gameConfig.regions.areas)[number];


function circle(lat: number, lon: number, km: number): [number, number][] {
  const ring: [number, number][] = [];
  const latKm = 111.32, lonKm = 111.32 * Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i < 72; i++) {
    const a = (2 * Math.PI * i) / 72;
    ring.push([lat + (km * Math.sin(a)) / latKm, lon + (km * Math.cos(a)) / lonKm]);
  }
  return ring;
}

/**
 * Regions are many (thousands across Canada and the US), so nothing here
 * works through all of them at once: a coarse grid of centres finds the few
 * near any point, and each region's hexes are worked out only when asked.
 */
const BUCKET_DEG = 0.5;
const bucketKey = (lat: number, lon: number) => `${Math.floor(lat / BUCKET_DEG)}:${Math.floor(lon / BUCKET_DEG)}`;
interface Index<T> { buckets: Map<string, T[]>; maxKm: number }
function buildIndex<T extends { lat: number; lon: number; km: number }>(items: readonly T[]): Index<T> {
  const buckets = new Map<string, T[]>();
  let maxKm = 0;
  for (const it of items) {
    const k = bucketKey(it.lat, it.lon);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(it);
    maxKm = Math.max(maxKm, it.km);
  }
  return { buckets, maxKm };
}
/** Items whose centre is within `km` of the point (a superset is fine: callers check distances). */
function nearby<T>(idx: Index<T>, p: { lat: number; lon: number }, km: number): T[] {
  const dLat = Math.ceil(km / 111 / BUCKET_DEG) + 1;
  const dLon = Math.ceil(km / (111 * Math.max(0.05, Math.cos((Math.min(Math.abs(p.lat) + 1, 89) * Math.PI) / 180))) / BUCKET_DEG) + 1;
  const bi = Math.floor(p.lat / BUCKET_DEG), bj = Math.floor(p.lon / BUCKET_DEG);
  const out: T[] = [];
  for (let i = bi - dLat; i <= bi + dLat; i++) for (let j = bj - dLon; j <= bj + dLon; j++) {
    const b = idx.buckets.get(`${i}:${j}`);
    if (b) out.push(...b);
  }
  return out;
}
let areaIndex: Index<Region> | null = null;
let keepIndex: Index<(typeof gameConfig.regions.keepOut)[number]> | null = null;
const areasNear = (p: { lat: number; lon: number }, km: number) => nearby((areaIndex ??= buildIndex(gameConfig.regions.areas)), p, km);
const keepOutsNear = (p: { lat: number; lon: number }, km: number) => {
  keepIndex ??= buildIndex(gameConfig.regions.keepOut);
  return nearby(keepIndex, p, km + keepIndex.maxKm);
};

const cellCache = new Map<number, Map<string, string[]>>();
/**
 * A region's hexes: inside its disc, outside every keep-out zone, nearer its
 * own centre than any other region's (only centres within two radii can be).
 */
function cellsOf(r: Region, resolution: number): string[] {
  let byId = cellCache.get(resolution);
  if (!byId) cellCache.set(resolution, (byId = new Map()));
  const hit = byId.get(r.id);
  if (hit) return hit;
  const near = areasNear(r, 2 * r.km).filter((o) => o !== r && distanceKm(o, r) < 2 * r.km);
  const zones = keepOutsNear(r, r.km).filter((k) => distanceKm(k, r) < k.km + r.km);
  const cells: string[] = [];
  for (const c of polygonToCells(circle(r.lat, r.lon, r.km), resolution)) {
    const [lat, lon] = cellToLatLng(c);
    const here = { lat, lon };
    if (zones.some((k) => distanceKm(k, here) <= k.km)) continue;
    const mine = distanceKm(r, here);
    if (near.some((o) => distanceKm(o, here) < mine)) continue;
    cells.push(c);
  }
  byId.set(r.id, cells);
  return cells;
}

/** The hexes (H3 strings) of a region. Regions never overlap; the space between them belongs to none. */
export function regionCells(r: Region, resolution: number = gameConfig.hex.resolution): string[] {
  return cellsOf(r, resolution);
}

/** The region a hex belongs to, if any, looking only at regions near it. */
export function regionOfCell(cell: string): Region | null {
  const [lat, lon] = cellToLatLng(cell);
  const p = { lat, lon };
  for (const r of areasNear(p, (areaIndex ??= buildIndex(gameConfig.regions.areas)).maxKm + 2)) {
    if (distanceKm(r, p) > r.km + 2) continue;
    if (cellsOf(r, getResolution(cell)).includes(cell)) return r;
  }
  return null;
}

/** Regions whose centre lies inside a box [west, south, east, north]. */
export function regionsInBox(b: [number, number, number, number]): Region[] {
  const [w, s, e, n] = b;
  const idx = (areaIndex ??= buildIndex(gameConfig.regions.areas));
  const out: Region[] = [];
  for (let i = Math.floor(s / BUCKET_DEG); i <= Math.floor(n / BUCKET_DEG); i++) for (let j = Math.floor(w / BUCKET_DEG); j <= Math.floor(e / BUCKET_DEG); j++) {
    for (const r of idx.buckets.get(`${i}:${j}`) ?? []) if (r.lat >= s && r.lat <= n && r.lon >= w && r.lon <= e) out.push(r);
  }
  return out;
}

/** Whether a point is within `km` of any region's centre. */
export function nearAnyRegion(p: { lat: number; lon: number }, km: number): boolean {
  return areasNear(p, km).some((r) => distanceKm(r, p) <= km);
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

/** Monday 00:00Z of the week containing `ms` (weeks run Monday to Sunday, Zulu). */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}
