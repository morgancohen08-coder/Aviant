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
