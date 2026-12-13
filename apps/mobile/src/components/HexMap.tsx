import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { View } from 'react-native';
import { colors } from '../brand';
import { bounds, HEX_FILL, HEX_OPACITY, HOME_VIEW, MAP_STYLE, overlayGeoJSON, type HexFeatures, type MapOverlay } from '../lib/hexes';

/**
 * Native map: MapLibre React Native (needs a development build, not Expo Go).
 * Not yet run on a device; the web version is the one under test.
 */
export default function HexMap({ hexes, overlay }: { hexes: HexFeatures; overlay?: MapOverlay }) {
  const b = overlay?.fitTo !== undefined ? overlay.fitTo : bounds(hexes);
  const pad = { top: 40, right: 40, bottom: 40, left: 40 };
  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <Map style={{ flex: 1 }} mapStyle={MAP_STYLE}>
        <Camera initialViewState={b ? { bounds: b, padding: pad } : { center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom }} />
        <GeoJSONSource id="hexes" data={hexes as GeoJSON.FeatureCollection}>
          <Layer type="fill" id="hex-fill" paint={{ 'fill-color': HEX_FILL as never, 'fill-opacity': HEX_OPACITY as never }} />
          <Layer type="line" id="hex-line" paint={{ 'line-color': HEX_FILL as never, 'line-width': 1 }} />
        </GeoJSONSource>
        {overlay ? (
          <GeoJSONSource id="overlay" data={overlayGeoJSON(overlay) as GeoJSON.FeatureCollection}>
            <Layer type="line" id="route" filter={['==', ['get', 'role'], 'route'] as never} paint={{ 'line-color': colors.text, 'line-width': 2.5 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
            <Layer type="circle" id="airports" filter={['==', ['get', 'role'], 'airport'] as never} paint={{ 'circle-radius': 7, 'circle-color': ['case', ['get', 'isNew'], '#F2B705', colors.card] as never, 'circle-stroke-color': colors.text, 'circle-stroke-width': 2 }} />
            <Layer type="circle" id="head" filter={['==', ['get', 'role'], 'head'] as never} paint={{ 'circle-radius': 6, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2 }} />
          </GeoJSONSource>
        ) : null}
      </Map>
    </View>
  );
}
