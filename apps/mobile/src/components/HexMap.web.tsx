import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre runs its web worker from a separate file that the bundler can't
// inline; scripts/copy-map-worker.mjs copies it into public/.
import { Map as MlMap, setWorkerUrl, type ExpressionSpecification, type FilterSpecification, type GeoJSONSource } from 'maplibre-gl';

setWorkerUrl('/maplibre-gl-worker.mjs');
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { colors } from '../theme';
import { bounds, DASHED_FILTER, HEX_OPACITY, hexFill, HOME_VIEW, MAP_STYLE_LIGHT, mapStyle, overlayGeoJSON, SOLID_FILTER, type HexFeatures, type MapOverlay } from '../lib/hexes';

const expr = (e: unknown) => e as ExpressionSpecification;

/**
 * Web map: MapLibre GL JS. Hexes (yours solid-outlined, rivals' dashed), plus
 * the reveal's route, head and airports when given.
 */
export default function HexMap({ hexes, overlay, padding = 40 }: { hexes: HexFeatures; overlay?: MapOverlay; padding?: number | { top: number; bottom: number; left: number; right: number } }) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const fitted = useRef(false);
  const latest = useRef<() => void>(() => {});

  useEffect(() => {
    if (!el.current) return;
    const m = new MlMap({ container: el.current, style: mapStyle(), center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom, attributionControl: { compact: true } });
    map.current = m;
    let fellBack = false;
    m.on('error', (e) => {
      // The dark style is optional: if it can't load, use the light one.
      if (!ready.current && !fellBack && mapStyle() !== MAP_STYLE_LIGHT && /style/i.test(String(e?.error?.message ?? ''))) { fellBack = true; m.setStyle(MAP_STYLE_LIGHT); }
    });
    // Remember when the style is ready: isStyleLoaded() is false again while
    // tiles load after every move, and 'load' fires only once.
    m.on('load', () => { ready.current = true; latest.current(); });
    return () => m.remove();
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const apply = () => {
      const over = overlayGeoJSON(overlay ?? {}) as GeoJSON.FeatureCollection;
      const src = m.getSource('hexes') as GeoJSONSource | undefined;
      if (src) {
        src.setData(hexes as GeoJSON.FeatureCollection);
        (m.getSource('overlay') as GeoJSONSource).setData(over);
      } else {
        m.addSource('hexes', { type: 'geojson', data: hexes as GeoJSON.FeatureCollection });
        m.addLayer({ id: 'hex-fill', type: 'fill', source: 'hexes', paint: { 'fill-color': expr(hexFill()), 'fill-opacity': expr(HEX_OPACITY) } });
        m.addLayer({ id: 'hex-line', type: 'line', source: 'hexes', filter: SOLID_FILTER as unknown as FilterSpecification, paint: { 'line-color': expr(hexFill()), 'line-width': 2 } });
        m.addLayer({ id: 'hex-line-rival', type: 'line', source: 'hexes', filter: DASHED_FILTER as unknown as FilterSpecification, paint: { 'line-color': expr(hexFill()), 'line-width': 2, 'line-dasharray': [2, 1.5] } });
        m.addSource('overlay', { type: 'geojson', data: over });
        m.addLayer({ id: 'route', type: 'line', source: 'overlay', filter: ['==', ['get', 'role'], 'route'], paint: { 'line-color': colors.text, 'line-width': 3 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        m.addLayer({ id: 'airports', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'airport'], paint: { 'circle-radius': 8, 'circle-color': ['case', ['get', 'isNew'], colors.fresh, colors.card], 'circle-stroke-color': colors.text, 'circle-stroke-width': 2.5 } });
        m.addLayer({ id: 'head', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'head'], paint: { 'circle-radius': 7, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2.5 } });
      }
      if (overlay?.fitTo !== undefined) {
        if (!fitted.current && overlay.fitTo) { m.fitBounds(overlay.fitTo, { padding, maxZoom: 11, duration: 0 }); fitted.current = true; }
      } else {
        const b = bounds(hexes);
        if (b) m.fitBounds(b, { padding, maxZoom: 10, duration: 0 });
      }
    };
    latest.current = apply;
    if (ready.current) apply();
  }, [hexes, overlay, padding]);

  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <div ref={el} style={{ position: 'absolute', inset: 0 }} data-hex-count={hexes.features.length} />
    </View>
  );
}
