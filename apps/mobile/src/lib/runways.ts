import { colors, scheme } from '../theme';

/**
 * Cartoon airport diagrams: every runway in the map's coverage as a thick
 * rounded stroke at its real place and heading, on a halo so it reads over
 * the hexes. One GeoJSON source (public/runways.json, written by
 * `npm run runways`), four style layers, no per-airport components, so
 * MapLibre tiles and draws them off the main thread. Hidden zoomed out.
 */
export const RUNWAY_MIN_ZOOM = 8.5;

/** Friendly surface colours (fill and a darker cartoon outline) that hold up on the light and dark basemaps. */
const SURFACE = {
  light: { paved: ['#7D8AA3', '#3E4960'], grass: ['#7CC66C', '#3B7D33'], gravel: ['#DDB57A', '#93703C'] },
  dark: { paved: ['#B9C4D9', '#5B6680'], grass: ['#86D376', '#3F7F37'], gravel: ['#E2BE86', '#8E6B39'] },
} as const;

/**
 * Pixel width of a 100 ft runway by zoom (`w` scales it 0.7 to 1.5).
 * Chunky, like a sticker: much wider than life zoomed out so a strip still
 * reads as a strip, a little fuller than life zoomed in.
 */
const UNIT: [number, number][] = [[8, 2.5], [10, 4.5], [12, 8.5], [13, 11], [14, 16], [16, 42], [18, 150]];
const byZoom = (k: number, pad = 0) => ['interpolate', ['exponential', 2], ['zoom'],
  ...UNIT.flatMap(([z, u]) => [z, ['+', ['*', ['get', 'w'], u * k], pad * Math.min(1, u / 6)]])] as unknown;
const fadeIn = ['interpolate', ['linear'], ['zoom'], RUNWAY_MIN_ZOOM, 0, RUNWAY_MIN_ZOOM + 1, 1] as unknown;
const bySurface = (i: 0 | 1, c: (typeof SURFACE)['light' | 'dark']) => ['match', ['get', 's'], 'paved', c.paved[i], 'grass', c.grass[i], c.gravel[i]] as unknown;

export interface RunwayLayer { id: string; type: 'line'; minzoom: number; filter?: unknown; layout: Record<string, unknown>; paint: Record<string, unknown> }

/** Layer specs (built when a map is made, so they follow light or dark mode). */
export function runwayLayers(): RunwayLayer[] {
  const c = SURFACE[scheme === 'dark' ? 'dark' : 'light'];
  const halo = scheme === 'dark' ? colors.bg : colors.card;
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  return [
    // A soft halo in the background colour lifts the runway off the hexes.
    { id: 'runway-halo', type: 'line', minzoom: RUNWAY_MIN_ZOOM, layout: round,
      paint: { 'line-color': halo, 'line-width': byZoom(1, 7), 'line-opacity': fadeIn } },
    // A darker outline, then the surface: the cartoon look.
    { id: 'runway-edge', type: 'line', minzoom: RUNWAY_MIN_ZOOM, layout: round,
      paint: { 'line-color': bySurface(1, c), 'line-width': byZoom(1, 3), 'line-opacity': fadeIn } },
    { id: 'runway', type: 'line', minzoom: RUNWAY_MIN_ZOOM, layout: round,
      paint: { 'line-color': bySurface(0, c), 'line-width': byZoom(1), 'line-opacity': fadeIn } },
    // Dashed centreline on paved runways once they're wide enough to carry one.
    { id: 'runway-centre', type: 'line', minzoom: 11.5, filter: ['==', ['get', 's'], 'paved'], layout: { 'line-cap': 'butt' },
      paint: { 'line-color': scheme === 'dark' ? c.paved[1] : '#FFFFFF', 'line-width': byZoom(0.1), 'line-dasharray': [4, 3], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.5, 0.95] } },
  ];
}
