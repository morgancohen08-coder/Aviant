import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { View } from 'react-native';
import { colors } from '../brand';
import { bounds, HOME_VIEW, MAP_STYLE, type HexFeatures } from '../lib/hexes';

/**
 * Native map: MapLibre React Native (needs a development build, not Expo Go).
 * Not yet run on a device; the web version is the one under test.
 */
export default function HexMap({ hexes }: { hexes: HexFeatures }) {
  const b = bounds(hexes);
  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <Map style={{ flex: 1 }} mapStyle={MAP_STYLE}>
        <Camera
          initialViewState={b ? { bounds: b, padding: { top: 40, right: 40, bottom: 40, left: 40 } } : { center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom }}
        />
        <GeoJSONSource id="hexes" data={hexes as GeoJSON.FeatureCollection}>
          <Layer type="fill" id="hex-fill" paint={{ 'fill-color': colors.hex, 'fill-opacity': 0.35 }} />
          <Layer type="line" id="hex-line" paint={{ 'line-color': colors.hex, 'line-width': 1 }} />
        </GeoJSONSource>
      </Map>
    </View>
  );
}
