import { runwaysGeoJSON, runwaysInBox, unpackRunways, type Runway } from '@airspace/core';
import { colors, scheme } from '../theme';
import { loadRunwayRows } from './runwayData';
import { t } from './i18n';

/**
 * Cartoon airport diagrams: every runway in the map's coverage as a thick
 * rounded stroke at its real place and heading, on a halo so it reads over
 * the hexes. One GeoJSON source (from public/runways.json, written by
 * `npm run runways`, with only the runways near the view), seven style layers (six lines and the runway numbers), no per-airport components, so
 * MapLibre tiles and draws them off the main thread. Hidden zoomed out.
 */
export const RUNWAY_MIN_ZOOM = 7.5;

/** Friendly surface colours (fill and a darker cartoon outline) that hold up on the light and dark basemaps. */
const SURFACE = {
  light: { paved: ['#7D8AA3', '#3E4960'], grass: ['#7CC66C', '#3B7D33'], gravel: ['#DDB57A', '#93703C'] },
  dark: { paved: ['#B9C4D9', '#5B6680'], grass: ['#86D376', '#3F7F37'], gravel: ['#E2BE86', '#8E6B39'] },
} as const;

/**
 * Pixel width of a 100 ft runway by zoom (`w` scales it 0.7 to 1.5).
 * Chunky, like a sticker: much wider than life zoomed out so a strip still
 * reads as a strip from the regional view, a little fuller than life zoomed in.
 */
const UNIT: [number, number][] = [[7, 3], [8, 4], [10, 6.5], [12, 11], [13, 14], [14, 19], [16, 46], [18, 160]];
const byZoom = (k: number, pad = 0) => ['interpolate', ['exponential', 2], ['zoom'],
  ...UNIT.flatMap(([z, u]) => [z, ['+', ['*', ['get', 'w'], u * k], pad * Math.min(1, u / 6)]])] as unknown;
/** A zoom-only value that grows with the runway (for paint properties that can't read the feature). */
const zoomOnly = (k: number, min = 0) => ['interpolate', ['exponential', 2], ['zoom'], ...UNIT.flatMap(([z, u]) => [z, Math.max(min, u * k)])] as unknown;
const fadeIn = (to = 1) => ['interpolate', ['linear'], ['zoom'], RUNWAY_MIN_ZOOM, 0, RUNWAY_MIN_ZOOM + 0.8, to] as unknown;
const bySurface = (i: 0 | 1, c: (typeof SURFACE)['light' | 'dark']) => ['match', ['get', 's'], 'paved', c.paved[i], 'grass', c.grass[i], c.gravel[i]] as unknown;

export interface RunwayLayer { id: string; type: 'line' | 'symbol'; minzoom: number; filter?: unknown; layout: Record<string, unknown>; paint: Record<string, unknown> }

/**
 * Layer specs (built when a map is made, so they follow light or dark mode).
 * Lit like the pilot's aircraft: a soft shadow on the ground below and to the
 * right, a white rim, a darker outline, the surface, and a highlight along
 * the upper-left edge, so each strip reads as a raised 3D piece.
 */
export function runwayLayers(): RunwayLayer[] {
  const dark = scheme === 'dark';
  const c = SURFACE[dark ? 'dark' : 'light'];
  const halo = dark ? colors.bg : colors.card;
  // Square ends (Morgan: rounded ones looked like blobs zoomed out). A square
  // cap reaches half the line's width past each end, so every layer's rim
  // wraps the ends too.
  const square = { 'line-cap': 'square', 'line-join': 'miter' };
  const LINES = ['==', ['geometry-type'], 'LineString'];
  return [
    { id: 'runway-shadow', type: 'line', minzoom: RUNWAY_MIN_ZOOM, filter: LINES, layout: square,
      paint: { 'line-color': dark ? '#000000' : '#0E1526', 'line-width': byZoom(1, 5), 'line-opacity': fadeIn(dark ? 0.6 : 0.32),
        'line-translate': ['interpolate', ['exponential', 2], ['zoom'], ...UNIT.flatMap(([z, u]) => [z, ['literal', [Math.max(1.5, u * 0.4), Math.max(2, u * 0.6)]]])],
        'line-blur': zoomOnly(0.35, 1.5) } },
    { id: 'runway-halo', type: 'line', minzoom: RUNWAY_MIN_ZOOM, filter: LINES, layout: square,
      paint: { 'line-color': halo, 'line-width': byZoom(1, 5), 'line-opacity': fadeIn() } },
    { id: 'runway-edge', type: 'line', minzoom: RUNWAY_MIN_ZOOM, filter: LINES, layout: square,
      paint: { 'line-color': bySurface(1, c), 'line-width': byZoom(1, 2.5), 'line-opacity': fadeIn() } },
    { id: 'runway', type: 'line', minzoom: RUNWAY_MIN_ZOOM, filter: LINES, layout: square,
      paint: { 'line-color': bySurface(0, c), 'line-width': byZoom(1), 'line-opacity': fadeIn() } },
    // Light catching the upper-left edge.
    { id: 'runway-shine', type: 'line', minzoom: 9, filter: LINES, layout: square,
      paint: { 'line-color': '#FFFFFF', 'line-width': byZoom(0.28), 'line-blur': zoomOnly(0.12, 0.5),
        'line-translate': ['interpolate', ['exponential', 2], ['zoom'], ...UNIT.flatMap(([z, u]) => [z, ['literal', [-u * 0.16, -u * 0.2]]])],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0, 10, dark ? 0.3 : 0.4] } },
    // Dashed centreline on paved runways once they're wide enough to carry one.
    { id: 'runway-centre', type: 'line', minzoom: 11, filter: ['all', LINES, ['==', ['get', 's'], 'paved']], layout: { 'line-cap': 'butt' },
      paint: { 'line-color': dark ? c.paved[1] : '#FFFFFF', 'line-width': byZoom(0.09), 'line-dasharray': [4, 3], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 0.95] } },
    // Runway numbers near each end (the end's own name: 17 at the end you land
    // on heading 170), always upright on screen so they read at a glance.
    // Map font: the basemap's own glyphs (OpenFreeMap serves Noto Sans).
    { id: 'runway-number', type: 'symbol', minzoom: 12.5, filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['exponential', 2], ['zoom'], 12.5, 10, 14, 15, 16, 30],
        'text-rotation-alignment': 'viewport', 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-padding': 0 },
      // The halo is the runway's own colour, so the centreline dashes stop around the number.
      paint: { 'text-color': dark ? '#1A2132' : '#FFFFFF', 'text-halo-color': bySurface(0, c), 'text-halo-width': 3,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.2, 1] } },
  ];
}

let all: Promise<Runway[]> | null = null;
/** Every runway in the map's coverage, unpacked once (public/runways.json, see packRunways). */
export function allRunways(): Promise<Runway[]> {
  all ??= loadRunwayRows().then(unpackRunways).catch(() => []);
  return all;
}

type Box = [number, number, number, number];
const EMPTY = { type: 'FeatureCollection' as const, features: [] as unknown[] };
/**
 * Thousands of airports across Canada and the US: the map gets features only
 * for the runways in a box a little bigger than the view, rebuilt when the
 * view leaves it, and none while zoomed out past where runways show.
 * Returns new data, or null when nothing needs redrawing.
 */
export function runwayKeeper() {
  let box: Box | null = null;
  let shown = false;
  return (runways: readonly Runway[], view: Box | null, zoom: number) => {
    if (!view || zoom < RUNWAY_MIN_ZOOM - 0.5) {
      if (!shown) return null;
      shown = false; box = null;
      return EMPTY;
    }
    const [w, s, e, n] = view;
    if (box && w >= box[0] && s >= box[1] && e <= box[2] && n <= box[3]) return null;
    const dx = (e - w) / 2, dy = (n - s) / 2;
    box = [w - dx, s - dy, e + dx, n + dy];
    shown = true;
    return runwaysGeoJSON(runwaysInBox(runways, box));
  };
}
