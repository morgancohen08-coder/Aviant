import { Camera, type CameraRef, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { colors } from '../theme';
import { bounds, DASHED_FILTER, GRID_MIN_ZOOM, GRID_OPACITY, GRID_WIDTH, gridKeeper, HEX_LINE_OPACITY, REGION_CASING_OPACITY, REGION_CASING_WIDTH, REGION_LINE_OPACITY, REGION_LINE_WIDTH, REGION_DOT_OPACITY, REGION_DOT_RADIUS, REGION_DOT_STROKE_OPACITY, REGION_OUTLINE_MIN_ZOOM, namesInView, regionDotsGeoJSON, HEX_LINE_WIDTH, HEX_OPACITY, hexFill, hexLine, markRegions, HOME_VIEW, overlayGeoJSON, outlinesInView, SOLID_FILTER, type HexFeatures, type MapMarker, type MapOverlay, type MapRegion } from '../lib/hexes';
import { gridBeforeId, gridInk, useTunedStyle } from '../lib/basemap';
import RegionLabel from './RegionLabel';
import RunwayLayer from './RunwayLayer';

/**
 * Native map: MapLibre React Native (needs a development build, not Expo Go).
 * Not yet run on a device; the web version is the one under test.
 */
export default function HexMap({ hexes, overlay, padding = 40, headMarker, markers, regions, selectedRegion, onRegionPress, focus }: {
  hexes: HexFeatures; overlay?: MapOverlay; headMarker?: ReactNode;
  /** More elements pinned to the map (the login replay's aircraft). */
  markers?: MapMarker[];
  regions?: MapRegion[]; selectedRegion?: string | null; onRegionPress?: (id: string) => void;
  focus?: [number, number, number, number] | null;
  padding?: number | { top: number; bottom: number; left: number; right: number } }) {
  const b = overlay?.fitTo !== undefined ? overlay.fitTo : bounds(hexes);
  const pad = typeof padding === 'number' ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
  const camera = useRef<CameraRef>(null);
  // The basemap with bolder roads, towns and names (see lib/basemap.ts).
  const style = useTunedStyle();
  // The whole hex grid, barely there, under the basemap's roads and names; rebuilt only when the view leaves the area already drawn.
  const keeper = useRef(gridKeeper()).current;
  const [view, setView] = useState<[number, number, number, number] | null>(null);
  const [zoom, setZoom] = useState(0);
  const shown = new Set(namesInView(regions, view, zoom, selectedRegion));
  // Borders only for regions in or near the view.
  const outlines = useMemo(() => outlinesInView(regions, view, selectedRegion, zoom).data, [regions, view?.join(), selectedRegion, zoom >= 7.5]);
  const [grid, setGrid] = useState<object>({ type: 'FeatureCollection', features: [] });
  // Fly to a region when asked.
  useEffect(() => {
    if (focus) camera.current?.fitBounds(focus, { padding: pad, duration: 700 } as never);
  }, [focus?.[0], focus?.[1], focus?.[2], focus?.[3]]);
  return (
    <View style={{ flex: 1 }} testID="hex-map">
      {style === null ? null : <Map style={{ flex: 1 }} mapStyle={style as never}
        onRegionDidChange={(e) => { const d = keeper(e.nativeEvent.bounds, e.nativeEvent.zoom); if (d) setGrid(d); setView(e.nativeEvent.bounds as never); setZoom(e.nativeEvent.zoom); }}>
        <GeoJSONSource id="grid" data={grid as GeoJSON.FeatureCollection}>
          <Layer type="line" id="grid-line" beforeId={typeof style === 'object' ? gridBeforeId((style as { layers?: never[] }).layers) : undefined} minzoom={GRID_MIN_ZOOM} paint={{ 'line-color': gridInk(), 'line-opacity': GRID_OPACITY as never, 'line-width': GRID_WIDTH }} />
        </GeoJSONSource>
        <Camera ref={camera} initialViewState={b ? { bounds: b, padding: pad } : { center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom }} />
        {regions?.length ? (
          <GeoJSONSource id="regions" data={outlines as GeoJSON.FeatureCollection}>
            <Layer type="fill" id="region-fill" paint={{ 'fill-color': colors.accent, 'fill-opacity': ['case', ['==', ['get', 'id'], selectedRegion ?? ''], 0.08, 0] as never }} />
            <Layer type="line" id="region-casing" minzoom={REGION_OUTLINE_MIN_ZOOM} paint={{ 'line-color': colors.card, 'line-opacity': REGION_CASING_OPACITY, 'line-width': REGION_CASING_WIDTH as never }} />
            <Layer type="line" id="region-line" minzoom={REGION_OUTLINE_MIN_ZOOM} paint={{ 'line-color': colors.accent, 'line-opacity': REGION_LINE_OPACITY, 'line-width': REGION_LINE_WIDTH as never, 'line-dasharray': [3, 2] }} />
          </GeoJSONSource>
        ) : null}
        {/* Zoomed out every region is a small round dot instead of a tiny dashed ring. */}
        {regions?.length ? (
          <GeoJSONSource id="region-dots" data={regionDotsGeoJSON()}>
            <Layer type="circle" id="region-dot" maxzoom={REGION_OUTLINE_MIN_ZOOM} paint={{ 'circle-radius': REGION_DOT_RADIUS as never, 'circle-color': colors.accent, 'circle-opacity': REGION_DOT_OPACITY, 'circle-stroke-color': colors.accent, 'circle-stroke-width': 1, 'circle-stroke-opacity': REGION_DOT_STROKE_OPACITY as never, 'circle-pitch-alignment': 'map' }} />
          </GeoJSONSource>
        ) : null}
        <GeoJSONSource id="hexes" data={markRegions(hexes) as GeoJSON.FeatureCollection}>
          <Layer type="fill" id="hex-fill" paint={{ 'fill-color': hexFill() as never, 'fill-opacity': HEX_OPACITY as never }} />
          <Layer type="line" id="hex-line" filter={SOLID_FILTER as never} paint={{ 'line-color': hexLine() as never, 'line-width': HEX_LINE_WIDTH as never, 'line-opacity': HEX_LINE_OPACITY as never }} />
          <Layer type="line" id="hex-line-rival" filter={DASHED_FILTER as never} paint={{ 'line-color': hexLine() as never, 'line-width': HEX_LINE_WIDTH as never, 'line-opacity': HEX_LINE_OPACITY as never, 'line-dasharray': [2, 1.5] }} />
        </GeoJSONSource>
        <RunwayLayer view={view} zoom={zoom} />
        {overlay ? (
          <GeoJSONSource id="overlay" data={overlayGeoJSON(overlay) as GeoJSON.FeatureCollection}>
            <Layer type="line" id="route" filter={['==', ['get', 'role'], 'route'] as never} paint={{ 'line-color': overlay.routeColor ?? colors.text, 'line-width': 3 }} layout={{ 'line-cap': 'round', 'line-join': 'round' }} />
            <Layer type="circle" id="airports" filter={['==', ['get', 'role'], 'airport'] as never} paint={{ 'circle-radius': 8, 'circle-color': ['case', ['get', 'isNew'], colors.fresh, colors.card] as never, 'circle-stroke-color': colors.text, 'circle-stroke-width': 2.5 }} />
            <Layer type="circle" id="head" layout={{ visibility: headMarker ? 'none' : 'visible' }} filter={['==', ['get', 'role'], 'head'] as never} paint={{ 'circle-radius': 7, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2.5 }} />
          </GeoJSONSource>
        ) : null}
        {(regions ?? []).filter((r) => shown.has(r.id)).map((r) => (
          <Marker key={r.id} id={`region-${r.id}`} lngLat={[r.lon, r.lat]}>
            <RegionLabel name={r.name} selected={selectedRegion === r.id} onPress={onRegionPress ? () => onRegionPress(r.id) : undefined} />
          </Marker>
        ))}
        {(markers ?? []).map((x) => <Marker key={x.id} id={`pin-${x.id}`} lngLat={x.lngLat}>{x.node as never}</Marker>)}
        {headMarker && overlay?.head ? <Marker id="head-marker" lngLat={overlay.head}>{headMarker as never}</Marker> : null}
      </Map>}
    </View>
  );
}
