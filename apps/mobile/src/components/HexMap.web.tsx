import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre runs its web worker from a separate file that the bundler can't
// inline; scripts/copy-map-worker.mjs copies it into public/.
import { Map as MlMap, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';

setWorkerUrl('/maplibre-gl-worker.mjs');
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { colors } from '../brand';
import { bounds, HOME_VIEW, MAP_STYLE, type HexFeatures } from '../lib/hexes';

/** Web map: MapLibre GL JS. */
export default function HexMap({ hexes }: { hexes: HexFeatures }) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);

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
      const src = m.getSource('hexes') as GeoJSONSource | undefined;
      if (src) src.setData(hexes as GeoJSON.FeatureCollection);
      else {
        m.addSource('hexes', { type: 'geojson', data: hexes as GeoJSON.FeatureCollection });
        m.addLayer({ id: 'hex-fill', type: 'fill', source: 'hexes', paint: { 'fill-color': colors.hex, 'fill-opacity': 0.35 } });
        m.addLayer({ id: 'hex-line', type: 'line', source: 'hexes', paint: { 'line-color': colors.hex, 'line-width': 1 } });
      }
      const b = bounds(hexes);
      if (b) m.fitBounds(b, { padding: 40, maxZoom: 10, duration: 0 });
    };
    if (m.isStyleLoaded()) apply();
    else m.once('load', apply);
  }, [hexes]);

  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <div ref={el} style={{ position: 'absolute', inset: 0 }} data-hex-count={hexes.features.length} />
    </View>
  );
}
