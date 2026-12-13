import { Camera, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { colors } from '../theme';
import { bounds, DASHED_FILTER, HEX_OPACITY, hexFill, HOME_VIEW, mapStyle, overlayGeoJSON, SOLID_FILTER, type HexFeatures, type MapOverlay } from '../lib/hexes';

/**
 * Native map: MapLibre React Native (needs a development build, not Expo Go).
 * Not yet run on a device; the web version is the one under test.
 */
export default function HexMap({ hexes, overlay, padding = 40, headMarker }: { hexes: HexFeatures; overlay?: MapOverlay; headMarker?: ReactNode; padding?: number | { top: number; bottom: number; left: number; right: number } }) {
  const b = overlay?.fitTo !== undefined ? overlay.fitTo : bounds(hexes);
  const pad = typeof padding === 'number' ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <Map style={{ flex: 1 }} mapStyle={mapStyle()}>
        <Camera initialViewState={b ? { bounds: b, padding: pad } : { center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom }} />
        <GeoJSONSource id="hexes" data={hexes as GeoJSON.FeatureCollection}>
          <Layer type="fill" id="hex-fill" paint={{ 'fill-color': hexFill() as never, 'fill-opacity': HEX_OPACITY as never }} />
          <Layer type="line" id="hex-line" filter={SOLID_FILTER as never} paint={{ 'line-color': hexFill() as never, 'line-width': 2 }} />
          <Layer type="line" id="hex-line-rival" filter={DASHED_FILTER as never} paint={{ 'line-color': hexFill() as never, 'line-width': 2, 'line-dasharray': [2, 1.5] }} />
        </GeoJSONSource>
        {overlay ? (
          <GeoJSONSource id="overlay" data={overlayGeoJSON(overlay) as GeoJSON.FeatureCollection}>
            <Layer type="line" id="route" filter={['==', ['get', 'role'], 'route'] as never} paint={{ 'line-color': colors.text, 'line-width': 3 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
            <Layer type="circle" id="airports" filter={['==', ['get', 'role'], 'airport'] as never} paint={{ 'circle-radius': 8, 'circle-color': ['case', ['get', 'isNew'], colors.fresh, colors.card] as never, 'circle-stroke-color': colors.text, 'circle-stroke-width': 2.5 }} />
            <Layer type="circle" id="head" layout={{ visibility: headMarker ? 'none' : 'visible' }} filter={['==', ['get', 'role'], 'head'] as never} paint={{ 'circle-radius': 7, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2.5 }} />
          </GeoJSONSource>
        ) : null}
        {headMarker && overlay?.head ? <Marker id="head-marker" lngLat={overlay.head}>{headMarker as never}</Marker> : null}
      </Map>
    </View>
  );
}
