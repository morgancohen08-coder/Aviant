/**
 * Makes the basemap's roads, city areas, borders and place names stand out
 * against the hexes (Morgan): near-black and a little bolder in light mode,
 * bright white in dark mode. Works on any OpenMapTiles-schema style (OpenFreeMap,
 * MapTiler, Stadia…) by the layers' source-layer, so a provider switch keeps it.
 */
import { useEffect, useState } from 'react';
import { mapStyle } from './hexes';
import { scheme } from '../theme';
import { t } from './i18n';

type Layer = { id: string; type: string; 'source-layer'?: string; paint?: Record<string, unknown>; layout?: Record<string, unknown>; filter?: unknown };

const INK = { light: { road: '#2A3040', area: '#CBD1DC', text: '#141824', halo: '#FFFFFF' }, dark: { road: '#E8EDF6', area: '#3B4459', text: '#F4F7FC', halo: '#0A0E18' } };

/** A line width a little wider, whatever form it is written in (number, stops, or a zoom curve). */
function wider(w: unknown, by: number): unknown {
  if (typeof w === 'number') return w * by;
  if (w && typeof w === 'object' && !Array.isArray(w) && Array.isArray((w as { stops?: unknown }).stops)) {
    const f = w as { stops: [number, number][] };
    return { ...f, stops: f.stops.map(([z, v]) => [z, typeof v === 'number' ? v * by : v]) };
  }
  if (Array.isArray(w) && (w[0] === 'interpolate' || w[0] === 'interpolate-hcl' || w[0] === 'interpolate-lab') && Array.isArray(w[2]) && w[2][0] === 'zoom') {
    return w.map((v, i) => (i >= 4 && i % 2 === 0 && typeof v === 'number' ? v * by : v));
  }
  return w;
}

/** The hex grid is drawn in the basemap's own road ink, so it reads as part of the map. */
export const gridInk = () => (scheme === 'dark' ? INK.dark.road : INK.light.road);

/**
 * Where the hex grid goes in the basemap: just under its first road, border
 * or label layer, so roads, towns and names draw over it, like the grid was
 * printed on the map. Undefined (on top of the basemap) if the style has none.
 */
export function gridBeforeId(layers: readonly Layer[] | undefined): string | undefined {
  return (layers ?? []).find((l) => l.type === 'symbol' || l['source-layer'] === 'transportation' || l['source-layer'] === 'boundary')?.id;
}

/** Paint changes for one layer (only what we change). */
export function tunePaint(layer: Layer, dark: boolean): Record<string, unknown> {
  const ink = dark ? INK.dark : INK.light;
  const src = layer['source-layer'];
  const p = layer.paint ?? {};
  if (layer.type === 'line' && src === 'transportation') {
    // Leave the light casings around roads and the dashes on railways as they are; the line itself goes dark (or bright).
    if (/casing|dashline/i.test(layer.id)) return {};
    return { 'line-color': ink.road, 'line-opacity': 0.85, ...(p['line-width'] !== undefined ? { 'line-width': wider(p['line-width'], 1.35) } : {}) };
  }
  if (layer.type === 'line' && src === 'boundary') return { 'line-color': ink.road, 'line-opacity': 0.55 };
  if (layer.type === 'fill' && (src === 'building' || (src === 'landuse' && /residential|suburb|neighbourhood|city/i.test(layer.id)))) {
    return { 'fill-color': ink.area, 'fill-opacity': 0.9 };
  }
  if (layer.type === 'symbol' && (src === 'place' || src === 'transportation_name')) {
    return { 'text-color': ink.text, 'text-halo-color': ink.halo, 'text-halo-width': 1.4 };
  }
  return {};
}

/** The whole style JSON with those changes (for the native map, which takes a style object). */
export function tuneStyle<T extends { layers?: Layer[] }>(style: T, dark: boolean): T {
  return { ...style, layers: (style.layers ?? []).map((l) => ({ ...l, paint: { ...(l.paint ?? {}), ...tunePaint(l, dark) } })) };
}

/** Web: change a loaded maplibre-gl map's layers in place. */
export function tuneLiveMap(m: { getStyle: () => { layers?: unknown[] } | undefined; setPaintProperty: (id: string, k: string, v: unknown) => void }) {
  const dark = scheme === 'dark';
  for (const l of (m.getStyle()?.layers ?? []) as Layer[]) {
    for (const [k, v] of Object.entries(tunePaint(l, dark))) {
      try { m.setPaintProperty(l.id, k, v); } catch { /* a style that rejects one change keeps the rest */ }
    }
  }
}

/**
 * Native: the tuned style object, or the plain URL if it can't be fetched in a
 * few seconds. Null while loading (draw nothing rather than flash the plain map).
 */
export function useTunedStyle(): string | object | null {
  const [style, setStyle] = useState<string | object | null>(null);
  useEffect(() => {
    const url = mapStyle();
    let done = false;
    const fallback = setTimeout(() => { if (!done) { done = true; setStyle(url); } }, 4000);
    fetch(url).then((r) => r.json()).then((json) => {
      if (done) return;
      done = true; clearTimeout(fallback);
      setStyle(tuneStyle(json, scheme === 'dark'));
    }).catch(() => { if (!done) { done = true; clearTimeout(fallback); setStyle(url); } });
    return () => { done = true; clearTimeout(fallback); };
  }, []);
  return style;
}
