import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre runs its web worker from a separate file that the bundler can't
// inline; scripts/copy-map-worker.mjs copies it into public/.
import { Map as MlMap, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource } from 'maplibre-gl';

setWorkerUrl('/maplibre-gl-worker.mjs');
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { colors } from '../brand';
import { bounds, HEX_FILL, HEX_OPACITY, HOME_VIEW, MAP_STYLE, overlayGeoJSON, type HexFeatures, type MapOverlay } from '../lib/hexes';

/** Web map: MapLibre GL JS. Hexes, plus the reveal's route, head and airports when given. */
export default function HexMap({ hexes, overlay }: { hexes: HexFeatures; overlay?: MapOverlay }) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const m = new MlMap({ container: el.current, style: MAP_STYLE, center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom, attributionControl: { compact: true } });
    map.current = m;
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
        m.addLayer({ id: 'hex-fill', type: 'fill', source: 'hexes', paint: { 'fill-color': HEX_FILL as unknown as ExpressionSpecification, 'fill-opacity': HEX_OPACITY as unknown as ExpressionSpecification } });
        m.addLayer({ id: 'hex-line', type: 'line', source: 'hexes', paint: { 'line-color': HEX_FILL as unknown as ExpressionSpecification, 'line-width': 1 } });
        m.addSource('overlay', { type: 'geojson', data: over });
        m.addLayer({ id: 'route', type: 'line', source: 'overlay', filter: ['==', ['get', 'role'], 'route'], paint: { 'line-color': colors.text, 'line-width': 2.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        m.addLayer({ id: 'airports', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'airport'], paint: { 'circle-radius': 7, 'circle-color': ['case', ['get', 'isNew'], '#F2B705', colors.card], 'circle-stroke-color': colors.text, 'circle-stroke-width': 2 } });
        m.addLayer({ id: 'head', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'head'], paint: { 'circle-radius': 6, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2 } });
      }
      if (overlay?.fitTo !== undefined) {
        if (!fitted.current && overlay.fitTo) { m.fitBounds(overlay.fitTo, { padding: 40, maxZoom: 11, duration: 0 }); fitted.current = true; }
      } else {
        const b = bounds(hexes);
        if (b) m.fitBounds(b, { padding: 40, maxZoom: 10, duration: 0 });
      }
    };
    if (m.isStyleLoaded()) apply();
    else m.once('load', apply);
  }, [hexes, overlay]);

  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <div ref={el} style={{ position: 'absolute', inset: 0 }} data-hex-count={hexes.features.length} />
    </View>
  );
}
