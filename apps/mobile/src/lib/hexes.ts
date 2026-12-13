import { cellsToGeoJSON } from '@airspace/core';

/** Postgres stores H3 cells as bigint; we always select them as text (bigint overflows JS numbers). */
export const textToH3 = (t: string) => BigInt(t).toString(16);

export type HexFeatures = ReturnType<typeof cellsToGeoJSON>;

export function hexGeoJSON(cellsAsText: string[]): HexFeatures {
  return cellsToGeoJSON(cellsAsText.map(textToH3));
}

/** Bounds [west, south, east, north] of the features, or null if empty. */
export function bounds(fc: HexFeatures): [number, number, number, number] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const f of fc.features) for (const [lon, lat] of f.geometry.coordinates[0]!) {
    w = Math.min(w, lon!); e = Math.max(e, lon!); s = Math.min(s, lat!); n = Math.max(n, lat!);
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/**
 * Basemap style. Default: OpenFreeMap's Positron style (free, no API key,
 * commercial use allowed, OpenStreetMap data; no SLA). To switch provider
 * (Stadia Maps, MapTiler, or self-hosted Protomaps), set
 * EXPO_PUBLIC_MAP_STYLE_URL to that provider's MapLibre style URL.
 */
export const MAP_STYLE = process.env.EXPO_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';
/** Springbank (CYBW), the launch area. */
export const HOME_VIEW = { lon: -114.369, lat: 51.104, zoom: 7 };

/** Extra things the reveal draws on top of the hexes. */
export interface MapOverlay {
  /** Route lines of [lon, lat]. */
  route?: [number, number][][];
  /** Where the drawn route has reached. */
  head?: [number, number] | null;
  airports?: { lon: number; lat: number; isNew: boolean }[];
  /** Fixed view; when set, the map doesn't refit as the hexes change. */
  fitTo?: [number, number, number, number] | null;
}

/**
 * Hex fill colours by `kind` property: new to you, taken from another pilot,
 * or already on your map. Features without a kind use the plain hex colour.
 */
export const HEX_FILL = ['match', ['get', 'kind'], 'new', '#1F6FEB', 'taken', '#D9480F', 'known', '#8A96A8', 'mine', '#1F6FEB', 'rival', '#D9480F', '#1F6FEB'] as const;
/** Fill opacity: a feature's own `opacity` (club armor shows as depth), else 0.35. */
export const HEX_OPACITY = ['coalesce', ['get', 'opacity'], 0.35] as const;

/** Hexes coloured yours / someone else's, with an optional opacity each. */
export function ownedGeoJSON(rows: { cell: string; mine: boolean; opacity?: number }[]): HexFeatures {
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => cellsToGeoJSON([textToH3(r.cell)], { kind: r.mine ? 'mine' : 'rival', ...(r.opacity !== undefined ? { opacity: r.opacity } : {}) }).features[0]!),
  };
}

export function overlayGeoJSON(o: MapOverlay) {
  const features: GeoJSON.Feature[] = [];
  if (o.route?.length) features.push({ type: 'Feature', properties: { role: 'route' }, geometry: { type: 'MultiLineString', coordinates: o.route } });
  if (o.head) features.push({ type: 'Feature', properties: { role: 'head' }, geometry: { type: 'Point', coordinates: o.head } });
  for (const a of o.airports ?? []) features.push({ type: 'Feature', properties: { role: 'airport', isNew: a.isNew }, geometry: { type: 'Point', coordinates: [a.lon, a.lat] } });
  return { type: 'FeatureCollection' as const, features };
}

/** Bounds of route lines, padded a little. */
export function routeBounds(lines: [number, number][][]): [number, number, number, number] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const l of lines) for (const [lon, lat] of l) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); }
  if (!Number.isFinite(w)) return null;
  const pad = 0.03;
  return [w - pad, s - pad, e + pad, n + pad];
}
