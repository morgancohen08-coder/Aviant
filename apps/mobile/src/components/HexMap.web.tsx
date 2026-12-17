import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre runs its web worker from a separate file that the bundler can't
// inline; scripts/copy-map-worker.mjs copies it into public/.
import { Map as MlMap, Marker, setWorkerUrl, type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type LayerSpecification, type LngLatBoundsLike } from 'maplibre-gl';

setWorkerUrl('/maplibre-gl-worker.mjs');
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { View } from 'react-native';
import { colors } from '../theme';
import { bounds, DASHED_FILTER, GRID_MIN_ZOOM, GRID_OPACITY, GRID_WIDTH, gridKeeper, HEX_LINE_OPACITY, REGION_CASING_OPACITY, REGION_CASING_WIDTH, REGION_LINE_OPACITY, REGION_LINE_WIDTH, REGION_DOT_OPACITY, REGION_DOT_RADIUS, REGION_DOT_STROKE_OPACITY, REGION_OUTLINE_MIN_ZOOM, namesInView, regionDotsGeoJSON, HEX_LINE_WIDTH, HEX_OPACITY, hexFill, hexLine, markRegions, HOME_VIEW, MAP_STYLE_LIGHT, mapStyle, overlayGeoJSON, outlinesInView, SOLID_FILTER, type HexFeatures, type MapMarker, type MapOverlay, type MapRegion } from '../lib/hexes';
import { gridBeforeId, gridInk, tuneLiveMap } from '../lib/basemap';
import RegionLabel from './RegionLabel';
import { allRunways, runwayKeeper, runwayLayers } from '../lib/runways';
import type { Runway } from '@airspace/core';
import { t } from '../lib/i18n';

const expr = (e: unknown) => e as ExpressionSpecification;

/**
 * Web map: MapLibre GL JS. Hexes (yours solid-outlined, rivals' dashed), plus
 * the reveal's route, head and airports when given. `headMarker` replaces the
 * head dot with any element (the pilot's emblem on the reveal).
 */
const NO_DOTS: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const regionDots = (regions?: readonly MapRegion[]) => (regions?.length ? regionDotsGeoJSON() : NO_DOTS);

export default function HexMap({ hexes, overlay, padding = 40, headMarker, markers, regions, selectedRegion, onRegionPress, focus }: {
  hexes: HexFeatures; overlay?: MapOverlay; headMarker?: ReactNode;
  /** More elements pinned to the map (the login replay's aircraft). */
  markers?: MapMarker[];
  /** Region borders and tappable names (the map tab). */
  regions?: MapRegion[]; selectedRegion?: string | null; onRegionPress?: (id: string) => void;
  /** Fly here when it changes: [west, south, east, north]. */
  focus?: [number, number, number, number] | null;
  padding?: number | { top: number; bottom: number; left: number; right: number } }) {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);
  const ready = useRef(false);
  const fitted = useRef(false);
  const lastFit = useRef<{ b: LngLatBoundsLike; padding: number | { top: number; bottom: number; left: number; right: number }; maxZoom: number } | null>(null);
  const latest = useRef<() => void>(() => {});
  const drawnRegions = useRef<MapRegion[] | undefined>(undefined);
  const outlineKey = useRef('');
  const outlinesRef = useRef<(force?: boolean) => void>(() => {});
  const marker = useRef<Marker | null>(null);
  const [markerEl] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));

  useEffect(() => {
    if (!el.current) return;
    const m = new MlMap({ container: el.current, style: mapStyle(), center: [HOME_VIEW.lon, HOME_VIEW.lat], zoom: HOME_VIEW.zoom, attributionControl: { compact: true } });
    map.current = m;
    let fellBack = false;
    m.on('error', (e) => {
      // The dark style is optional: if it can't load, use the light one.
      if (!ready.current && !fellBack && mapStyle() !== MAP_STYLE_LIGHT && /style/i.test(String(e?.error?.message ?? ''))) { fellBack = true; m.setStyle(MAP_STYLE_LIGHT); }
    });
    // Roads, towns and names bolder against the hexes (dark ink, or bright in dark mode).
    m.on('style.load', () => tuneLiveMap(m as never));
    // Remember when the style is ready: isStyleLoaded() is false again while
    // tiles load after every move, and 'load' fires only once.
    m.on('load', () => { ready.current = true; latest.current(); });
    // When the map's box changes size (a panel below grows or shrinks), fit the
    // same area again, unless the pilot has panned or zoomed it themselves.
    const touched = (e: { originalEvent?: unknown }) => { if (e.originalEvent) lastFit.current = null; };
    m.on('dragstart', touched); m.on('zoomstart', touched);
    m.on('resize', () => { const f = lastFit.current; if (f) m.fitBounds(f.b, { padding: f.padding, maxZoom: f.maxZoom, duration: 0 }); });
    return () => m.remove();
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const fit = (b: LngLatBoundsLike, maxZoom: number) => { m.fitBounds(b, { padding, maxZoom, duration: 0 }); lastFit.current = { b, padding, maxZoom }; };
    const apply = () => {
      const over = overlayGeoJSON(overlay ?? {}) as GeoJSON.FeatureCollection;
      const src = m.getSource('hexes') as GeoJSONSource | undefined;
      // Region borders change rarely; the reveal changes hexes every frame.
      const regionsChanged = drawnRegions.current !== regions;
      drawnRegions.current = regions;
      // Borders only for regions in or near the view, redrawn when that set changes.
      const drawOutlines = (force = false) => {
        const b = m.getBounds();
        const { key, data } = outlinesInView(regions, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], selectedRef.current, m.getZoom());
        if (!force && key === outlineKey.current) return;
        outlineKey.current = key;
        (m.getSource('regions') as GeoJSONSource | undefined)?.setData(data as GeoJSON.FeatureCollection);
      };
      outlinesRef.current = drawOutlines;
      if (src) {
        src.setData(markRegions(hexes) as GeoJSON.FeatureCollection);
        (m.getSource('overlay') as GeoJSONSource).setData(over);
        m.setPaintProperty('route', 'line-color', overlay?.routeColor ?? colors.text);
        if (regionsChanged) { drawOutlines(true); (m.getSource('region-dots') as GeoJSONSource | undefined)?.setData(regionDots(regions)); }
      } else {
        // The whole hex grid, barely there, drawn into the basemap under its roads and
        // names: one line layer, rebuilt only when the view leaves the area already drawn.
        const view = (): [number, number, number, number] => { const v = m.getBounds(); return [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()]; };
        const grid = gridKeeper();
        m.addSource('grid', { type: 'geojson', data: (grid(view(), m.getZoom()) ?? { type: 'FeatureCollection', features: [] }) as GeoJSON.FeatureCollection, tolerance: 0, buffer: 0 });
        m.addLayer({ id: 'grid-line', type: 'line', source: 'grid', minzoom: GRID_MIN_ZOOM, paint: { 'line-color': gridInk(), 'line-opacity': expr(GRID_OPACITY), 'line-width': GRID_WIDTH } }, gridBeforeId(m.getStyle()?.layers as never));
        m.on('moveend', () => { const d = grid(view(), m.getZoom()); if (d) (m.getSource('grid') as GeoJSONSource | undefined)?.setData(d as GeoJSON.FeatureCollection); });
        // Region borders sit under the hexes: thin dashed separation lines.
        m.addSource('regions', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        drawOutlines(true);
        m.on('moveend', () => outlinesRef.current());
        m.addLayer({ id: 'region-fill', type: 'fill', source: 'regions', paint: { 'fill-color': colors.accent, 'fill-opacity': ['case', ['==', ['get', 'id'], selectedRef.current ?? ''], 0.08, 0] } });
        // A soft light edge under the dashes so borders stand out on any basemap (Morgan).
        m.addLayer({ id: 'region-casing', type: 'line', source: 'regions', minzoom: REGION_OUTLINE_MIN_ZOOM, paint: { 'line-color': colors.card, 'line-opacity': REGION_CASING_OPACITY, 'line-width': REGION_CASING_WIDTH } });
        m.addLayer({ id: 'region-line', type: 'line', source: 'regions', minzoom: REGION_OUTLINE_MIN_ZOOM, paint: { 'line-color': colors.accent, 'line-opacity': REGION_LINE_OPACITY, 'line-width': REGION_LINE_WIDTH, 'line-dasharray': [3, 2] } });
        // Zoomed out, small dashed rings turn into a pile of arrows (Morgan), so every
        // region is a small round dot there instead, everywhere on the map.
        m.addSource('region-dots', { type: 'geojson', data: regionDots(regions) });
        m.addLayer({ id: 'region-dot', type: 'circle', source: 'region-dots', maxzoom: REGION_OUTLINE_MIN_ZOOM, paint: { 'circle-radius': expr(REGION_DOT_RADIUS), 'circle-color': colors.accent, 'circle-opacity': REGION_DOT_OPACITY, 'circle-stroke-color': colors.accent, 'circle-stroke-width': 1, 'circle-stroke-opacity': expr(REGION_DOT_STROKE_OPACITY), 'circle-pitch-alignment': 'map' } });
        m.addSource('hexes', { type: 'geojson', data: markRegions(hexes) as GeoJSON.FeatureCollection });
        m.addLayer({ id: 'hex-fill', type: 'fill', source: 'hexes', paint: { 'fill-color': expr(hexFill()), 'fill-opacity': expr(HEX_OPACITY) } });
        m.addLayer({ id: 'hex-line', type: 'line', source: 'hexes', filter: SOLID_FILTER as unknown as FilterSpecification, paint: { 'line-color': expr(hexLine()), 'line-width': expr(HEX_LINE_WIDTH), 'line-opacity': expr(HEX_LINE_OPACITY) } });
        m.addLayer({ id: 'hex-line-rival', type: 'line', source: 'hexes', filter: DASHED_FILTER as unknown as FilterSpecification, paint: { 'line-color': expr(hexLine()), 'line-width': expr(HEX_LINE_WIDTH), 'line-opacity': expr(HEX_LINE_OPACITY), 'line-dasharray': [2, 1.5] } });
        // Cartoon airport diagrams: runways above the hexes, under the reveal's route.
        m.addSource('runways', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, maxzoom: 14 });
        // Only the runways near the view (thousands of airports across Canada and the US).
        const runways = runwayKeeper();
        const drawRunways = (all: Runway[]) => { const d = runways(all, view(), m.getZoom()); if (d) (m.getSource('runways') as GeoJSONSource | undefined)?.setData(d as GeoJSON.FeatureCollection); };
        allRunways().then((all) => { drawRunways(all); m.on('moveend', () => drawRunways(all)); });
        // Runway numbers need the basemap's fonts; a style without any (tests) gets the strips only.
        for (const l of runwayLayers()) if (l.type !== 'symbol' || m.getStyle().glyphs) m.addLayer({ ...l, source: 'runways' } as LayerSpecification);
        m.addSource('overlay', { type: 'geojson', data: over });
        m.addLayer({ id: 'route', type: 'line', source: 'overlay', filter: ['==', ['get', 'role'], 'route'], paint: { 'line-color': overlay?.routeColor ?? colors.text, 'line-width': 3 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
        m.addLayer({ id: 'airports', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'airport'], paint: { 'circle-radius': 8, 'circle-color': ['case', ['get', 'isNew'], colors.fresh, colors.card], 'circle-stroke-color': colors.text, 'circle-stroke-width': 2.5 } });
        m.addLayer({ id: 'head', type: 'circle', source: 'overlay', filter: ['==', ['get', 'role'], 'head'], layout: { visibility: headMarker ? 'none' : 'visible' }, paint: { 'circle-radius': 7, 'circle-color': colors.accent, 'circle-stroke-color': colors.card, 'circle-stroke-width': 2.5 } });
      }
      if (overlay?.fitTo !== undefined) {
        if (!fitted.current && overlay.fitTo) { fit(overlay.fitTo, 11); fitted.current = true; }
      } else {
        const b = bounds(hexes);
        if (b) fit(b, 10);
      }
    };
    latest.current = apply;
    if (ready.current) apply();
  }, [hexes, overlay, padding, regions]);

  // Highlight the selected region.
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedRegion ?? null;
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current || !m.getLayer('region-fill')) return;
    outlinesRef.current();
    m.setPaintProperty('region-fill', 'fill-opacity', ['case', ['==', ['get', 'id'], selectedRegion ?? ''], 0.08, 0]);
  }, [selectedRegion]);

  // Fly to a region when asked.
  useEffect(() => {
    const m = map.current;
    if (!m || !focus) return;
    const go = () => { m.fitBounds(focus, { padding, maxZoom: 10.5, duration: 700 }); lastFit.current = { b: focus, padding, maxZoom: 10.5 }; };
    if (ready.current) go(); else m.once('load', go);
  }, [focus?.[0], focus?.[1], focus?.[2], focus?.[3]]);

  // Region names as tappable labels (DOM markers, so no map fonts are needed).
  // Only regions in or near the view get a label, so hundreds of regions stay cheap.
  const [shown, setShown] = useState<string[]>([]);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const pick = () => {
      const b = m.getBounds();
      if (el.current) el.current.dataset.zoom = m.getZoom().toFixed(2);
      const ids = namesInView(regions, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], m.getZoom(), selectedRef.current);
      setShown((old) => (old.length === ids.length && old.every((id, i) => id === ids[i]) ? old : ids));
    };
    if (ready.current) pick(); else m.once('load', pick);
    m.on('moveend', pick); m.on('resize', pick);
    return () => { m.off('moveend', pick); m.off('resize', pick); m.off('load', pick); };
  }, [regions, selectedRegion]);
  const labelEls = useRef(new Map<string, { el: HTMLDivElement; marker: Marker }>());
  const [labelsReady, setLabelsReady] = useState(0);
  useEffect(() => {
    const m = map.current;
    if (!m || typeof document === 'undefined') return;
    const want = new Set(shown);
    for (const [id, x] of labelEls.current) if (!want.has(id)) { x.marker.remove(); labelEls.current.delete(id); }
    for (const r of regions ?? []) {
      if (!want.has(r.id) || labelEls.current.has(r.id)) continue;
      const el = document.createElement('div');
      labelEls.current.set(r.id, { el, marker: new Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(m) });
    }
    setLabelsReady((n) => n + 1);
  }, [regions, shown]);
  useEffect(() => () => { for (const x of labelEls.current.values()) x.marker.remove(); }, []);

  // Zoomed out, region names would sit on top of each other: show the first of
  // any that overlap (the selected one wins) and hide the rest until there's room.
  const orderRef = useRef<string[]>([]);
  orderRef.current = [...(selectedRegion ? [selectedRegion] : []), ...shown.filter((id) => id !== selectedRegion)];
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    let frame = 0;
    const declutter = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const kept: DOMRect[] = [];
        for (const id of orderRef.current) {
          const x = labelEls.current.get(id);
          const box = x?.el.firstElementChild?.getBoundingClientRect();
          if (!x || !box || box.width === 0) continue;
          const hit = kept.some((k) => box.left < k.right + 4 && box.right > k.left - 4 && box.top < k.bottom + 2 && box.bottom > k.top - 2);
          x.el.style.visibility = hit ? 'hidden' : 'visible';
          if (!hit) kept.push(box);
        }
      });
    };
    m.on('zoom', declutter); m.on('moveend', declutter); m.on('resize', declutter);
    const t = setTimeout(declutter, 50);
    return () => { m.off('zoom', declutter); m.off('moveend', declutter); m.off('resize', declutter); clearTimeout(t); cancelAnimationFrame(frame); };
  }, [labelsReady, selectedRegion]);

  // The custom head marker follows the route head; hidden when there's none.
  const head = headMarker && overlay?.head ? overlay.head : null;
  useEffect(() => {
    const m = map.current;
    if (!m || !markerEl) return;
    if (!head) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) marker.current = new Marker({ element: markerEl }).setLngLat(head).addTo(m);
    else marker.current.setLngLat(head);
  }, [head?.[0], head?.[1], markerEl]);
  useEffect(() => () => { marker.current?.remove(); }, []);

  // Extra pinned elements, by id: moved, added and removed as the list changes.
  const pins = useRef(new Map<string, { el: HTMLDivElement; marker: Marker }>());
  const [pinsReady, setPinsReady] = useState(0);
  useEffect(() => {
    const m = map.current;
    if (!m || typeof document === 'undefined') return;
    const want = new Map((markers ?? []).map((x) => [x.id, x]));
    let added = false;
    for (const [id, x] of pins.current) if (!want.has(id)) { x.marker.remove(); pins.current.delete(id); }
    for (const x of want.values()) {
      const have = pins.current.get(x.id);
      if (have) { have.marker.setLngLat(x.lngLat); continue; }
      const el = document.createElement('div');
      el.style.pointerEvents = 'none';
      pins.current.set(x.id, { el, marker: new Marker({ element: el }).setLngLat(x.lngLat).addTo(m) });
      added = true;
    }
    if (added) setPinsReady((n) => n + 1);
  }, [markers]);
  useEffect(() => () => { for (const x of pins.current.values()) x.marker.remove(); }, []);

  return (
    <View style={{ flex: 1 }} testID="hex-map">
      <div ref={el} style={{ position: 'absolute', inset: 0 }} data-hex-count={hexes.features.length} />
      {labelsReady >= 0 ? (regions ?? []).filter((r) => labelEls.current.has(r.id)).map((r) => {
        const x = labelEls.current.get(r.id);
        return x ? createPortal(<RegionLabel name={r.name} selected={selectedRegion === r.id} onPress={onRegionPress ? () => onRegionPress(r.id) : undefined} />, x.el, r.id) : null;
      }) : null}
      {pinsReady >= 0 ? (markers ?? []).map((x) => {
        const pin = pins.current.get(x.id);
        return pin ? createPortal(x.node, pin.el, x.id) : null;
      }) : null}
      {markerEl && headMarker ? createPortal(<div data-testid="head-marker" style={{ pointerEvents: 'none' }}>{headMarker}</div>, markerEl) : null}
    </View>
  );
}
