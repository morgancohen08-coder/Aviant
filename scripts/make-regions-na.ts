/**
 * Generates the regions for the rest of Canada or for the United States
 * (Morgan, 14 Dec: "cover all of the US and Canada the same way you have for
 * all of western Canada"), with the keep-out circles they need:
 *   npm run regions:na -- CA|US --airports airports.csv --navaids navaids.csv \
 *     --countries ne_10m_admin_0_countries.geojson --parks ne_10m_parks_and_protected_lands_area.geojson \
 *     --places ne_10m_populated_places_simple.geojson
 * OurAirports (public domain) and Natural Earth (public domain) files.
 *
 * The same rules as Alberta and the west (make-regions.ts, make-regions-west.ts):
 * discs of 12 km at least 6 km apart, each named after one place the charts
 * show (towns that aerodromes serve, aerodromes named after a place of their
 * own, named radio beacons), towns with more facilities first. Regions
 * already in config stay exactly as they are and nothing new touches them.
 * A disc never reaches into another country, a national park or a military
 * range (north-america.ts, west.ts, alberta.ts and Natural Earth's US park
 * outlines). New keep-outs, cities over 50,000 people, airports with an airline code
 * south of 56°N and military airfields, are written beside the regions (never where they would
 * touch an existing region, so nothing already scored changes).
 * Writes packages/core/src/regions-canada.ts or regions-us.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvObjects } from '../packages/core/src/csv.ts';
import { distanceKm } from '../packages/core/src/geo.ts';
import { areaSlug, packAreas, packZones, type PackedArea } from '../packages/core/src/area-pack.ts';
import { BASE_KEEP_OUT, CALGARY_AREAS, NEIGHBOUR_AREAS } from '../packages/core/src/config.ts';
import { ALBERTA_AREAS } from '../packages/core/src/regions-alberta.ts';
import { WEST_AREAS } from '../packages/core/src/regions-west.ts';
import { ALBERTA, NO_REGIONS, insidePolygon } from '../packages/core/src/alberta.ts';
import { WEST_NO_REGIONS } from '../packages/core/src/west.ts';
import { CANADA_EAST_NO_REGIONS, US_NO_REGIONS } from '../packages/core/src/north-america.ts';

const args = process.argv.slice(2);
const country = args[0] as 'CA' | 'US';
const flag = (k: string) => { const i = args.indexOf(`--${k}`); return i > 0 ? args[i + 1] : undefined; };
const files = { airports: flag('airports'), navaids: flag('navaids'), countries: flag('countries'), parks: flag('parks'), places: flag('places') };
if ((country !== 'CA' && country !== 'US') || Object.values(files).some((f) => !f)) {
  console.error('Usage: npm run regions:na -- CA|US --airports <csv> --navaids <csv> --countries <geojson> --parks <geojson> --places <geojson>');
  process.exit(1);
}

const RADIUS_KM = 12;
const GAP_KM = 6;
type Zone = { name: string; lat: number; lon: number; km: number };
type Pt = { lat: number; lon: number };

// ── A coarse raster of who owns the ground: 0 sea or unknown, 1 Canada, 2 US,
// 3 any other country, 4 a US national park (no regions).
const RES = 0.02, LAT0 = 14, LAT1 = 84, LON0 = -180, LON1 = -50;
const ROWS = Math.round((LAT1 - LAT0) / RES), COLS = Math.round((LON1 - LON0) / RES);
const raster = new Uint8Array(ROWS * COLS);
type Ring = [number, number][];
function fill(polys: Ring[][], code: number) {
  for (const rings of polys) {
    const cross = new Map<number, number[]>();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i]!, [x2, y2] = ring[(i + 1) % ring.length]!;
        if (y1 === y2) continue;
        const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
        const r0 = Math.max(0, Math.ceil((lo - LAT0) / RES - 0.5)), r1 = Math.min(ROWS - 1, Math.floor((hi - LAT0) / RES - 0.5));
        for (let r = r0; r <= r1; r++) {
          const y = LAT0 + (r + 0.5) * RES;
          if (y < lo || y >= hi) continue;
          const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
          let c = cross.get(r);
          if (!c) cross.set(r, (c = []));
          c.push(x);
        }
      }
    }
    for (const [r, xs] of cross) {
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k]! - LON0) / RES - 0.5)), c1 = Math.min(COLS - 1, Math.floor((xs[k + 1]! - LON0) / RES - 0.5));
        for (let c = c0; c <= c1; c++) raster[r * COLS + c] = code;
      }
    }
  }
}
const polysOf = (g: { type: string; coordinates: unknown }): Ring[][] => (g.type === 'Polygon' ? [g.coordinates as Ring[]] : g.type === 'MultiPolygon' ? (g.coordinates as Ring[][]) : []);
const at = (p: Pt) => {
  const r = Math.floor((p.lat - LAT0) / RES), c = Math.floor((p.lon - LON0) / RES);
  return r < 0 || r >= ROWS || c < 0 || c >= COLS ? 0 : raster[r * COLS + c]!;
};

const countries = JSON.parse(readFileSync(files.countries!, 'utf8')) as { features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[] };
for (const f of countries.features) {
  const a3 = f.properties.ADM0_A3 ?? f.properties.ISO_A3;
  fill(polysOf(f.geometry), a3 === 'CAN' ? 1 : a3 === 'USA' ? 2 : 3);
}
const parks = JSON.parse(readFileSync(files.parks!, 'utf8')) as typeof countries;
for (const f of parks.features) if (/^National (Park|Preserve)/.test(f.properties.unit_type ?? '')) fill(polysOf(f.geometry), 4);
const OWN = country === 'CA' ? 1 : 2;

// ── Places the charts name.
const GOOD = /^\p{Lu}[\p{L}'.-]*( [\p{L}'.-]+)*$/u;
const NOT_A_TOWN = /\b(Farm|Farms|Ranch|Private|Estates?|Lodge|Camp|Mine|Mines|Hospital|Industrial|Regional|Municipal|International|County|District|Airpark|Aerodrome|Airport|Heliport|Inc|Ltd|Resort|Unknown|Township|Twp|Borough|Parish|Census|Area|Unorganized|Territory|Reservation|Nation|Base|Plant|Site)\b|\s[A-Z]$/;
const NOT_A_PLACE = /\b(Farm|Farms|Ranch|Field|Strip|Private|Estates?|Lodge|Lodges|Camp|Base|Plant|Site|Mine|Mines|Station|Hospital|Centre|Center|Medical|Industrial|Regional|Municipal|International|County|District|Airpark|Aerodrome|Airport|Heliport|Helipad|North|South|East|West|Air|Airways|Aviation|Tower|Forestry|Inc|Ltd|LLC|Resort|Outfitters|Unknown|Health|General|Memorial|First Nation|Nation|Park|Strait|Cabin|Airstrip|Airfield|Seaplane|Flying|Club|Aero|Ultralight|Gliderport|Skyranch|Skypark|Airways|Air Force|Army|Naval|Marine|Guard|Corporation|Company|Co|Dam|Landing|Landings|Acres|Hills Ranch|USFS|State|Crop|Service|Services|Dusting|Dusters|Aerial|Ag|Spray|Spraying|Soar|Glider|Helicopters?|Heliport|at|Seaplane|ConocoPhillips|Conoco|Exxon|ExxonMobil|Chevron|Shell|Arco|BP|Mobil|Amoco|Texaco|Boeing|Cessna)\b|\s[A-Z]$/;
// Names the app won't show, whatever the charts still call a place.
const OFFENSIVE = /\b(Squaw|Squa|Redskins?|Savage|Jap|Japs|Chink|Negro|Nigger|Coon|Darkey|Halfbreed|Half Breed|Wetback|Gook|Kike|Dago|Spic|Injun)\b/i;
// Counties, districts and outfitters the data lists as towns, and words that aren't places.
const SKIP = new Set(['Cabin', 'Bird', 'Nester One', 'Plummer Additional', 'Pourvoirie Mirage', 'Jamésie', 'Pontiac', 'Drummond', 'Cariboo', 'Kootenay', 'Okanagan', 'Unorganized', 'Hecate Strait', 'Exploits Valley', 'Imperial', 'Eldorado', 'Waco', 'Hudson', 'Squaw Rapids', 'Unknown', 'Various', 'None', 'Private', 'Test', 'Downtown', 'Windsoar', 'Le Golfe-du-Saint-Laurent', "Saint-Veronica's"]);
// French names join words with hyphens ("Saint-Hyacinthe", "Rivière-au-Tonnerre"); two
// names joined into one ("Florenceville-Bristol", "Fraser-Fort George") are left out.
const FRENCH_HEAD = /^(Saint|Sainte|St|Ste|Mont|Lac|Rivière|Riviere|Grande|Grand|Petit|Petite|Baie|Port|Pointe|Cap|Île|Ile|Notre|Val|Fort|Trois|Sept|Anse|Chute|Chutes|Côte|Havre|Isle|L'Isle|Ville|Fond|Pont|Lac-à|Rouyn)$/;
const CONNECTOR = /^(du|de|des|la|le|les|aux|au|sur|en|à|d'|dans|et)$/i;
const joinedNames = (n: string) => n.split(' ').some((w) => {
  const parts = w.split('-');
  return parts.length > 1 && !FRENCH_HEAD.test(parts[0]!) && !parts.slice(1).some((x) => CONNECTOR.test(x) || /^(d'|l')/i.test(x));
});
const title = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase());
const tidy = (raw: string) => {
  let n = raw.trim().replace(/\s+/g, ' ').replace(/ (Airstrip|Airfield|Dock|Water Aerodrome|Seaplane Base|Spb)$/i, '').replace(/ Is\.$/, ' Island');
  n = n.replace(/^(Ft\.?) /, 'Fort ').replace(/^(Mt\.?) /, 'Mount ').replace(/^St /, 'St. ');
  n = n.replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);
  if (n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = title(n);
  return n;
};
interface Place { name: string; lat: number; lon: number; rank: number }
const places = new Map<string, Place>();
const facilities = new Map<string, number>();
const add = (raw: string, lat: number, lon: number, rank: number, town: boolean) => {
  const name = tidy(raw);
  if (name.length < 3 || name.length > 28 || SKIP.has(name) || joinedNames(name) || / (Park|Provincial Park|Strait|Valley|Centre)$/.test(name) || /A[ée]rodrome/.test(name) || OFFENSIVE.test(name) || / and |&|,/.test(name) || !GOOD.test(name) || (town ? NOT_A_TOWN : NOT_A_PLACE).test(name)) return;
  const had = places.get(name);
  if (!had || had.rank > rank) places.set(name, { name, lat, lon, rank });
};

const keep: Zone[] = [];
const MILITARY = /Air Force Base|\bAFB\b|Naval Air Station|\bNAS\b|Naval Air Facility|Army Air ?field|\bAAF\b|Air National Guard|Marine Corps Air|\bMCAS\b|Air Reserve Base|Joint Base|\bCFB\b|Canadian Forces|Air Base/i;
for (const r of parseCsvObjects(readFileSync(files.airports!, 'utf8'))) {
  if (r.iso_country !== country) continue;
  const lat = Number(r.latitude_deg), lon = Number(r.longitude_deg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lon > LON1 || lon < LON0) continue;
  const open = ['small_airport', 'medium_airport', 'large_airport', 'seaplane_base'].includes(r.type!);
  const label = `${r.ident} ${r.name}`;
  if (r.type === 'large_airport') keep.push({ name: label, lat, lon, km: 15 });
  // Airline airports in the south have towers and busy circuits; the scheduled
  // strips of the far north are uncontrolled community airports, so they stay open.
  else if (r.type === 'medium_airport' && r.iata_code && lat < 56) keep.push({ name: label, lat, lon, km: 10 });
  else if (open && MILITARY.test(r.name ?? '')) keep.push({ name: label, lat, lon, km: 10 });
  if (r.municipality) {
    const m = r.municipality.replace(/,.*$/, '');
    facilities.set(tidy(m), (facilities.get(tidy(m)) ?? 0) + 1);
    add(m, lat, lon, open ? 0 : 1, true);
  }
  if (open && !MILITARY.test(r.name ?? '')) add(r.name!.replace(/ (Water )?(Airport|Aerodrome|Water Aerodrome|Heliport|Seaplane Base|Airfield|Airpark)$/i, '').replace(/^.* \/ /, ''), lat, lon, 2, false);
}
for (const r of parseCsvObjects(readFileSync(files.navaids!, 'utf8'))) {
  if (r.iso_country !== country || r.associated_airport) continue;
  const lat = Number(r.latitude_deg), lon = Number(r.longitude_deg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  add(title(r.name ?? ''), lat, lon, 3, false);
}
// A city's name never goes on a region out in the country around it.
const cityNames = new Set<string>();
const cities = JSON.parse(readFileSync(files.places!, 'utf8')) as { features: { properties: Record<string, string | number>; geometry: { coordinates: [number, number] } }[] };
for (const f of cities.features) {
  const p = f.properties;
  if (p.iso_a2 !== country || Number(p.pop_max) < 50000) continue;
  const [lon, lat] = f.geometry.coordinates;
  cityNames.add(tidy(String(p.name))); cityNames.add(tidy(String(p.nameascii ?? p.name)));
  keep.push({ name: String(p.name), lat, lon, km: Math.min(40, Math.round(8 + 4 * Math.sqrt(Number(p.pop_max) / 100000))) });
}

// ── What's already there stays exactly as it is.
const fixed: PackedArea[] = [...CALGARY_AREAS, ...ALBERTA_AREAS, ...NEIGHBOUR_AREAS, ...WEST_AREAS] as PackedArea[];
const baseKeep: Zone[] = [...BASE_KEEP_OUT];
if (country === 'US') {
  const { CANADA_AREAS, CANADA_KEEP_OUT } = await import('../packages/core/src/regions-canada.ts');
  fixed.push(...CANADA_AREAS);
  baseKeep.push(...CANADA_KEEP_OUT);
}
const round2 = (x: number) => Math.round(x * 100) / 100;
// New keep-outs: never where one would touch an existing region, and not inside a bigger one.
keep.sort((a, b) => b.km - a.km);
const newKeep: Zone[] = [];
for (const k0 of keep) {
  const k = { ...k0, lat: round2(k0.lat), lon: round2(k0.lon) };
  if (fixed.some((a) => distanceKm(a, k) < a.km + k.km)) continue;
  if ([...baseKeep, ...newKeep].some((o) => distanceKm(o, k) + k.km <= o.km)) continue;
  newKeep.push(k);
}
const keepOut = [...baseKeep, ...newKeep];
const noRegions = [...WEST_NO_REGIONS, ...CANADA_EAST_NO_REGIONS, ...US_NO_REGIONS];

// ── A quick lookup of what's near a point.
const B = 1;
const bucket = <T extends Pt>(items: T[]) => { const m = new Map<string, T[]>(); for (const it of items) { const k = `${Math.floor(it.lat / B)}:${Math.floor(it.lon / B)}`; (m.get(k) ?? m.set(k, []).get(k)!).push(it); } return m; };
const around = <T extends Pt>(m: Map<string, T[]>, p: Pt, span: number) => {
  const out: T[] = [];
  const i0 = Math.floor(p.lat / B), j0 = Math.floor(p.lon / B);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - span; j <= j0 + span; j++) out.push(...(m.get(`${i}:${j}`) ?? []));
  return out;
};
const lonSpan = (p: Pt) => (Math.abs(p.lat) > 70 ? 6 : Math.abs(p.lat) > 60 ? 3 : 2);
const fixedIdx = bucket(fixed);
const keepIdx = bucket(keepOut);
const placed: PackedArea[] = [];
const placedIdx = new Map<string, PackedArea[]>();
const BIG_KEEP = Math.max(...keepOut.map((k) => k.km));

const ring = (p: Pt, km: number, n: number): Pt[] => Array.from({ length: n }, (_, i) => {
  const a = (2 * Math.PI * i) / n;
  return { lat: p.lat + (km * Math.sin(a)) / 111.32, lon: p.lon + (km * Math.cos(a)) / (111.32 * Math.cos((p.lat * Math.PI) / 180)) };
});
const groundOk = (p: Pt) => {
  if (at(p) !== OWN) return false;
  for (const q of [...ring(p, RADIUS_KM, 16), ...ring(p, RADIUS_KM / 2, 8)]) { const v = at(q); if (v === 4 || (v !== 0 && v !== OWN)) return false; }
  return true;
};
const clear = (p: Pt) =>
  groundOk(p) &&
  around(fixedIdx, p, lonSpan(p)).every((o) => distanceKm(o, p) >= o.km + RADIUS_KM + GAP_KM) &&
  around(placedIdx, p, lonSpan(p)).every((o) => distanceKm(o, p) >= o.km + RADIUS_KM + GAP_KM) &&
  (BIG_KEEP > 60 ? keepOut : around(keepIdx, p, lonSpan(p))).every((k) => distanceKm(k, p) >= k.km + RADIUS_KM / 2) &&
  noRegions.every((z) => distanceKm(z, p) >= z.km + RADIUS_KM / 2) &&
  !NO_REGIONS.some((z) => insidePolygon(p, z.polygon)) && !insidePolygon(p, ALBERTA);

const taken = new Set(fixed.map((a) => a.name));
const takenIds = new Set(fixed.map((a) => a.id));
const town = (p: Place) => (p.rank < 2 ? 0 : 1);
const order = [...places.values()].sort((a, b) => town(a) - town(b) || (facilities.get(b.name) ?? 0) - (facilities.get(a.name) ?? 0) || a.rank - b.rank || b.lat - a.lat || a.lon - b.lon);
for (const p0 of order) {
  const id = areaSlug(p0.name);
  const p = { lat: round2(p0.lat), lon: round2(p0.lon) };
  if (!id || cityNames.has(p0.name) || taken.has(p0.name) || takenIds.has(id) || !clear(p)) continue;
  const a: PackedArea = { id, name: p0.name, lat: p.lat, lon: p.lon, km: RADIUS_KM };
  placed.push(a);
  const k = `${Math.floor(p.lat / B)}:${Math.floor(p.lon / B)}`;
  (placedIdx.get(k) ?? placedIdx.set(k, []).get(k)!).push(a);
  taken.add(a.name); takenIds.add(id);
}
placed.sort((a, b) => b.lat - a.lat || a.lon - b.lon);
newKeep.sort((a, b) => b.lat - a.lat || a.lon - b.lon);

const name = country === 'CA' ? 'CANADA' : 'US';
const file = country === 'CA' ? 'regions-canada.ts' : 'regions-us.ts';
const what = country === 'CA' ? 'the rest of Canada (outside Alberta and the west)' : 'the United States (outside the hand-placed neighbours of Montana and Idaho)';
const out = join(import.meta.dirname, '..', 'packages', 'core', 'src', file);
writeFileSync(out, `/**
 * Regions across ${what}, and the keep-out circles they need (cities over
 * 50,000 people, airline airports, military airfields), generated by
 * scripts/make-regions-na.ts from OurAirports and Natural Earth (both public
 * domain). Don't edit by hand: change the script or north-america.ts and run
 * it again. Packed as name|lat|lon[|id] and name|lat|lon|km (area-pack.ts).
 */
import { unpackAreas, unpackZones } from './area-pack.ts';

export const ${name}_AREAS = unpackAreas(\`
${packAreas(placed).replace(/`/g, "'")}
\`, ${RADIUS_KM});

export const ${name}_KEEP_OUT = unpackZones(\`
${packZones(newKeep).replace(/`/g, "'")}
\`);
`);
console.log(`${placed.length} regions and ${newKeep.length} keep-outs written to ${out}`);
