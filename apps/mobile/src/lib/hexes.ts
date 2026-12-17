import { cellsToGeoJSON, gridEdges, gameConfig, regionOfCell, regionOutline, type Region } from '@airspace/core';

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

import { colors, scheme } from '../theme';
import { t } from './i18n';

/**
 * Basemap style. Default: OpenFreeMap (free, no API key, commercial use
 * allowed, OpenStreetMap data; no SLA): Positron in light mode, its dark
 * style in dark mode. To switch provider (Stadia Maps, MapTiler, or
 * self-hosted Protomaps), set EXPO_PUBLIC_MAP_STYLE_URL (and
 * EXPO_PUBLIC_MAP_STYLE_URL_DARK) to that provider's MapLibre style URL.
 * If the dark style fails to load, the map falls back to the light one.
 */
export const MAP_STYLE_LIGHT = process.env.EXPO_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';
export const MAP_STYLE_DARK = process.env.EXPO_PUBLIC_MAP_STYLE_URL_DARK || 'https://tiles.openfreemap.org/styles/dark';
export const mapStyle = () => (scheme === 'dark' ? MAP_STYLE_DARK : MAP_STYLE_LIGHT);
/** Kept for older imports. */
export const MAP_STYLE = MAP_STYLE_LIGHT;
/** Springbank (CYBW), the launch area. */
export const HOME_VIEW = { lon: -114.369, lat: 51.104, zoom: 7 };

/** An element pinned to the map at [lon, lat]. */
export interface MapMarker { id: string; lngLat: [number, number]; node: import('react').ReactNode }

/** Extra things the reveal draws on top of the hexes. */
export interface MapOverlay {
  /** Route lines of [lon, lat]. */
  route?: [number, number][][];
  /** Where the drawn route has reached. */
  head?: [number, number] | null;
  airports?: { lon: number; lat: number; isNew: boolean }[];
  /** Fixed view; when set, the map doesn't refit as the hexes change. */
  fitTo?: [number, number, number, number] | null;
  /** Route colour; grey for a flight ADS-B didn't confirm (personal map only). */
  routeColor?: string;
}

/**
 * Hex colours by `kind`: new to you, taken from another pilot, already on your
 * map, yours (ranked/club) or someone else's. Never colour alone: rivals'
 * hexes also get a dashed outline (hexLineDash) and the maps carry a legend.
 */
export const hexFill = () => ['match', ['get', 'kind'],
  'new', colors.fresh, 'taken', colors.rival, 'known', colors.muted,
  'mine', colors.you, 'rival', colors.rival, colors.hex] as const;
/** Hexes outside every region (`inRegion` false): a light shade, so the ones in regions read darker. Unmarked hexes count as inside. */
const OUTSIDE = ['==', ['get', 'inRegion'], false] as const;
/**
 * Fill opacity: a feature's own `opacity` (club armor shows as depth), else
 * 0.38; darker inside a region, light outside one (Morgan: light blue, darker blue in regions).
 */
export const HEX_OPACITY = ['min', 0.85, ['*', ['coalesce', ['get', 'opacity'], 0.38], ['case', OUTSIDE, 0.55, 1.6]]] as const;
/** Outline in the hex's own colour, lighter outside regions. */
export const hexLine = () => hexFill();
export const HEX_LINE_WIDTH = ['case', OUTSIDE, 1.5, 2] as const;
export const HEX_LINE_OPACITY = ['case', OUTSIDE, 0.5, 1] as const;

/**
 * The background grid: every hex, barely visible, at every zoom (Morgan,
 * "Turn 1"), drawn into the basemap under its roads and names in the road
 * ink. It fades as you zoom out, where hexes are only a few pixels wide.
 */
export const GRID_MIN_ZOOM = 0;
export const GRID_OPACITY = ['interpolate', ['linear'], ['zoom'], 5, 0.05, 8, 0.11, 10, 0.2] as const;
export const GRID_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 0.4, 9, 0.7] as unknown as number;
/** Never draw more than this many hexes of grid at once. */
const GRID_MAX = 30000;
/** A resolution-7 hex covers about 5.16 km², each coarser resolution 7 times that. */
const HEX_KM2: Record<number, number> = { 7: 5.16, 6: 36.1 };
type Box = [number, number, number, number];
const EMPTY_GRID = { type: 'FeatureCollection' as const, features: [] as unknown[] };
const km2Of = (b: Box) => (b[3] - b[1]) * 111.32 * (b[2] - b[0]) * 111.32 * Math.cos((((b[3] + b[1]) / 2) * Math.PI) / 180);

/**
 * Keeps the grid for a box a bit bigger than the screen, so panning around
 * doesn't rebuild it; returns new data only when the view has left that box
 * (or the grid has to change), otherwise null (nothing to redraw).
 * The game's own hexes whenever they fit under GRID_MAX; zoomed far out,
 * where they would be a pixel or two wide, the next size up as a faint
 * texture instead, and nothing at all past that.
 */
export function gridKeeper() {
  let box: Box | null = null;
  let res = 0;
  let empty = true;
  const clear = () => {
    if (empty) return null;
    empty = true; box = null; res = 0;
    return EMPTY_GRID;
  };
  return (view: Box | null, _zoom: number) => {
    if (!view) return clear();
    const [w, s, e, n] = view;
    const dx = (e - w) / 6, dy = (n - s) / 6;
    const padded: Box = [w - dx, s - dy, e + dx, n + dy];
    let want: Box | null = null, r = 0;
    for (const [b, rr] of [[padded, 7], [padded, 6]] as const) {
      if (km2Of(b) / HEX_KM2[rr]! <= GRID_MAX) { want = b; r = rr; break; }
    }
    if (!want) return clear();
    if (box && r === res && w >= box[0] && s >= box[1] && e <= box[2] && n <= box[3]) return null;
    box = want; res = r; empty = false;
    return { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'MultiLineString' as const, coordinates: gridEdges(want, r) } }] };
  };
}
/** Region borders: a bold dashed line in the accent over a soft light edge, so they stand out (Morgan). */
export const REGION_LINE_OPACITY = 0.95;
export const REGION_LINE_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 1.6, 10, 2.6] as unknown as number;
export const REGION_CASING_OPACITY = 0.7;
export const REGION_CASING_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 3.4, 10, 5] as unknown as number;
/** Region names show only from this zoom (plus the selected one), so a zoomed-out map stays clear (Morgan). */
export const REGION_LABEL_MIN_ZOOM = 8.5;
/** Real region borders show from this zoom; further out each region is a small round dot, drawn everywhere. */
export const REGION_OUTLINE_MIN_ZOOM = 8;
/**
 * A dot's radius roughly matches the region's disc on screen (k = 1/cos(lat)
 * per feature, since the map's scale changes with latitude), never under 1.2 px.
 */
export const REGION_DOT_RADIUS = ['interpolate', ['exponential', 2], ['zoom'], 2, 1.2, 4, ['max', 1.2, ['*', 1.45, ['get', 'k']]], 8, ['*', 23.2, ['get', 'k']]] as unknown as number;
export const REGION_DOT_OPACITY = 0.14;
export const REGION_DOT_STROKE_OPACITY = ['interpolate', ['linear'], ['zoom'], 3, 0.45, 7, 0.9] as unknown as number;
/** Every region's centre as a point, for the zoomed-out dots (cheap: one point each). */
let dots: GeoJSON.FeatureCollection | null = null;
export function regionDotsGeoJSON(): GeoJSON.FeatureCollection {
  dots ??= {
    type: 'FeatureCollection',
    features: mapRegions().map((r) => ({ type: 'Feature', properties: { id: r.id, k: Math.round(100 / Math.cos((r.lat * Math.PI) / 180)) / 100 }, geometry: { type: 'Point', coordinates: [r.lon, r.lat] } })),
  };
  return dots;
}
/** Region names to draw at this zoom: none zoomed out except the selected one. */
export function namesInView(regions: readonly MapRegion[] | undefined, view: Box | null, zoom: number, selected?: string | null): string[] {
  if (zoom < REGION_LABEL_MIN_ZOOM) return selected && regions?.some((r) => r.id === selected) ? [selected] : [];
  return labelsInView(regions, view, selected);
}
/** Most region names drawn at once; the nearest to the centre of the view win. */
export const LABEL_MAX = 150;
/** Regions whose names are worth drawing: in the view or a quarter of it beyond, nearest the centre first, plus the selected one. */
export function labelsInView(regions: readonly MapRegion[] | undefined, view: Box | null, selected?: string | null, max = LABEL_MAX): string[] {
  if (!regions?.length || !view) return selected ? [selected] : [];
  const [w, s, e, n] = view;
  const dx = (e - w) / 4, dy = (n - s) / 4, cx = (w + e) / 2, cy = (s + n) / 2;
  const near = regions.filter((r) => r.lon > w - dx && r.lon < e + dx && r.lat > s - dy && r.lat < n + dy);
  near.sort((a, z) => ((a.lon - cx) ** 2 + (a.lat - cy) ** 2) - ((z.lon - cx) ** 2 + (z.lat - cy) ** 2));
  const ids = near.slice(0, max).map((r) => r.id);
  if (selected && !ids.includes(selected) && regions.some((r) => r.id === selected)) ids.push(selected);
  return ids;
}
/** Kept for older imports (light colours). */
export const HEX_FILL = ['match', ['get', 'kind'], 'new', '#FFB400', 'taken', '#E8452C', 'known', '#8A96A8', 'mine', '#1C5CFF', 'rival', '#E8452C', '#1C5CFF'] as const;
/** Solid outlines for everything except rivals' hexes. */
export const SOLID_FILTER = ['!=', ['get', 'kind'], 'rival'] as const;
export const DASHED_FILTER = ['==', ['get', 'kind'], 'rival'] as const;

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

/** A named region drawn on the map: where its label sits (its border is worked out when it comes into view). */
export interface MapRegion { id: string; name: string; lat: number; lon: number }

const outlines = new Map<string, [number, number][][][]>();
const byId = new Map<string, Region>();
/** A region's border, worked out the first time it's drawn and kept. */
function outlineOf(id: string): [number, number][][][] {
  let o = outlines.get(id);
  if (!o) {
    if (!byId.size) for (const r of gameConfig.regions.areas) byId.set(r.id, r);
    const r = byId.get(id);
    o = r ? regionOutline(r) : [];
    outlines.set(id, o);
  }
  return o;
}

/** Borders of the given regions (callers pass only the ones in or near the view). */
export function regionsGeoJSON(regions: readonly MapRegion[]) {
  return {
    type: 'FeatureCollection' as const,
    features: regions.map((r) => ({ type: 'Feature' as const, properties: { id: r.id }, geometry: { type: 'MultiPolygon' as const, coordinates: outlineOf(r.id) } })),
  };
}

/** Most region borders drawn at once (nearest the centre of the view first). */
export const OUTLINE_MAX = 500;
/** Borders for the regions in or near a view [west, south, east, north], plus the selected one. */
export function outlinesInView(regions: readonly MapRegion[] | undefined, view: Box | null, selected?: string | null, zoom = Infinity) {
  // Zoomed out the dots stand in for borders, so only the selected one is worked out.
  const ids = new Set(zoom < REGION_OUTLINE_MIN_ZOOM - 0.5 ? (selected ? [selected] : []) : labelsInView(regions, view, selected, OUTLINE_MAX));
  return { key: [...ids].sort().join(','), data: regionsGeoJSON((regions ?? []).filter((r) => ids.has(r.id))) };
}

let regionList: MapRegion[] | null = null;
/** Every region's name and centre. */
export function mapRegions(): MapRegion[] {
  regionList ??= gameConfig.regions.areas.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lon: r.lon }));
  return regionList;
}

/**
 * Mark which hexes lie in a region, so the map can dim the rest. The reveal's
 * highlights (new to you, taken from someone) stay bright everywhere.
 */
const inRegionMemo = new Map<string, boolean>();
const inRegion = (cell: string) => {
  let v = inRegionMemo.get(cell);
  if (v === undefined) inRegionMemo.set(cell, (v = regionOfCell(cell) !== null));
  return v;
};
export function markRegions(fc: HexFeatures): HexFeatures {
  return {
    ...fc,
    features: fc.features.map((f) => {
      const props = (f.properties ?? {}) as { cell?: string; kind?: string };
      if (props.kind === 'new' || props.kind === 'taken' || !props.cell) return f;
      return { ...f, properties: { ...props, inRegion: inRegion(props.cell) } };
    }),
  } as HexFeatures;
}
