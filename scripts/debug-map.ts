/**
 * Writes debug/map.html showing tracks and their hexes. Plain on purpose:
 * this is a developer tool, not the app's map.
 * Usage: npm run debug-map -- samples/cybw-circuits.gpx samples/cybw-cyqf.gpx
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cellsToGeoJSON, processTrackFile, TrackError } from '../packages/core/src/index.ts';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: npm run debug-map -- <track files...>');
  process.exit(1);
}
const colours = ['#d7263d', '#1b998b', '#3f88c5', '#f49d37', '#7d5ba6', '#2e294e'];
const layers: { name: string; colour: string; hexes: unknown; air: unknown; ground: unknown; summary: string }[] = [];

files.forEach((file, i) => {
  const name = basename(file);
  try {
    const { track, cells } = processTrackFile(readFileSync(file));
    const line = (airborne: boolean) => ({
      type: 'FeatureCollection',
      features: track.segments.filter((s) => s.airborne === airborne).map((s) => ({
        type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: s.points.map((p) => [p.lon, p.lat]) },
      })),
    });
    layers.push({
      name, colour: colours[i % colours.length]!,
      hexes: cellsToGeoJSON(cells.map((c) => c.cell)),
      air: line(true), ground: line(false),
      summary: `${cells.length} hexes, ${Math.round(track.stats.airborneDistanceKm)} km airborne${track.flags.length ? `, flags: ${track.flags.join(', ')}` : ''}`,
    });
  } catch (e) {
    if (!(e instanceof TrackError)) throw e;
    console.log(`${name}: rejected (${e.code}) ${e.message}`);
  }
});

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Airspace debug map</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link href="maplibre-gl.css" rel="stylesheet">
<script src="maplibre-gl.js"></script>
<style>body{margin:0;font:14px system-ui}#map{position:absolute;inset:0}
#legend{position:absolute;top:10px;left:10px;background:#fff;padding:8px 12px;border-radius:6px;box-shadow:0 1px 4px #0003;max-width:360px}
#legend div{margin:4px 0}#legend span{display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:middle}</style>
</head><body><div id="map"></div><div id="legend"><b>Debug map</b> (solid line = airborne, dashed = ground; only airborne hexes count)</div>
<script>
const layers = ${JSON.stringify(layers)};
const map = new maplibregl.Map({
  container: 'map',
  style: { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256,
    attribution: '© OpenStreetMap contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] },
  center: [-114.37, 51.1], zoom: 8,
});
map.on('load', () => {
  const bounds = new maplibregl.LngLatBounds();
  layers.forEach((l, i) => {
    map.addSource('hex' + i, { type: 'geojson', data: l.hexes });
    map.addSource('air' + i, { type: 'geojson', data: l.air });
    map.addSource('ground' + i, { type: 'geojson', data: l.ground });
    map.addLayer({ id: 'hexfill' + i, type: 'fill', source: 'hex' + i, paint: { 'fill-color': l.colour, 'fill-opacity': 0.25 } });
    map.addLayer({ id: 'hexline' + i, type: 'line', source: 'hex' + i, paint: { 'line-color': l.colour, 'line-width': 1 } });
    map.addLayer({ id: 'ground' + i, type: 'line', source: 'ground' + i, paint: { 'line-color': '#333', 'line-width': 2, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'air' + i, type: 'line', source: 'air' + i, paint: { 'line-color': '#111', 'line-width': 2 } });
    l.air.features.forEach((f) => f.geometry.coordinates.forEach((c) => bounds.extend(c)));
    const row = document.createElement('div');
    row.innerHTML = '<span style="background:' + l.colour + '"></span><b>' + l.name + '</b><br>' + l.summary;
    document.getElementById('legend').appendChild(row);
  });
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 40 });
});
</script></body></html>`;

const dir = join(import.meta.dirname, '..', 'debug');
const out = join(dir, 'map.html');
mkdirSync(dir, { recursive: true });
const dist = join(import.meta.dirname, '..', 'node_modules', 'maplibre-gl', 'dist');
copyFileSync(join(dist, 'maplibre-gl.js'), join(dir, 'maplibre-gl.js'));
copyFileSync(join(dist, 'maplibre-gl.css'), join(dir, 'maplibre-gl.css'));
writeFileSync(out, html);
console.log(`Wrote ${out}`);
