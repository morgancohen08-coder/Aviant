/**
 * Generates the regions west of Winnipeg outside Alberta in
 * packages/core/src/regions-west.ts (Morgan, 14 Dec: "cover everything west of
 * Winnipeg"): British Columbia, Saskatchewan, Manitoba west of Winnipeg, the
 * Yukon, the Northwest Territories and western Nunavut.
 * Run: npm run regions:west -- <OurAirports airports.csv> [<OurAirports navaids.csv>]
 *
 * The same rules as Alberta (scripts/make-regions.ts): discs of 12 km at least
 * 6 km apart, each named after one place on the VFR charts. NAV CANADA's charts
 * aren't open data, so the places are the ones the charts also show: towns
 * that aerodromes, heliports and old strips serve, aerodromes named after a
 * place of their own, and named radio beacons (NDBs and VORs, OurAirports,
 * public domain). Towns with more facilities go first. Nothing in national
 * parks, military ranges (west.ts) or the keep-out circles in config; nothing
 * that would reach over the US border; where the charts name nothing, nothing.
 * Regions already in config (the Calgary eight, Alberta, the hand-placed
 * neighbours) stay exactly as they are.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvObjects } from '../packages/core/src/csv.ts';
import { distanceKm } from '../packages/core/src/geo.ts';
import { CALGARY_AREAS, NEIGHBOUR_AREAS, gameConfig } from '../packages/core/src/config.ts';
import { ALBERTA_AREAS } from '../packages/core/src/regions-alberta.ts';
import { ALBERTA, NO_REGIONS, insidePolygon } from '../packages/core/src/alberta.ts';
import { WEST_NO_REGIONS, WEST_OF_LON, WEST_PROVINCES } from '../packages/core/src/west.ts';

const [csvPath, navaidsPath] = process.argv.slice(2);
if (!csvPath) { console.error('Usage: npm run regions:west -- <airports.csv> [<navaids.csv>]'); process.exit(1); }

const RADIUS_KM = 12;
const GAP_KM = 6;
const CYBW = { lat: 51.103982, lon: -114.369378 };
const PROVINCES = new Set<string>(WEST_PROVINCES);

const GOOD = /^[A-Z][A-Za-z]*\.?( [A-Z][A-Za-z]*\.?)*$/;
const NOT_A_PLACE = /\b(Farm|Farms|Ranch|Field|Strip|Private|Estates?|Lodge|Lodges|Camp|Base|Plant|Site|Mine|Mines|Station|Hospital|Centre|Center|Industrial|Regional|Municipal|International|County|District|Airpark|Aerodrome|Airport|Heliport|Helipad|North|South|East|West|Air|Airways|Aviation|Tower|Forestry|Inc|Ltd|Resort|Outfitters|Mobil|Husky|Suncor|Imperial|Cameco|Teck|Diavik|Ekati|Unknown|Health|General|Memorial|Medical|First Nation|Nation|Park|Strait|Cabin)\b|\s[A-Z]$/;
// Districts, regional districts and cities inside keep-out circles.
const SKIP = new Set(['Vancouver', 'Victoria', 'Surrey', 'Burnaby', 'Richmond', 'Delta', 'Langley', 'Abbotsford', 'Chilliwack', 'Nanaimo', 'Kelowna', 'Kamloops', 'Prince George', 'Regina', 'Saskatoon', 'Winnipeg', 'Brandon', 'Whitehorse', 'Yellowknife', 'Moose Jaw', 'Prince Albert', 'Comox', 'Courtenay', 'Penticton', 'Cranbrook', 'Castlegar', 'Terrace', 'Prince Rupert', 'Thompson', 'Inuvik', 'Hay River', 'Fort Smith', 'Portage La Prairie', 'Portage la Prairie', 'Pitt Meadows', 'Saanich', 'Sidney', 'Kitimat Stikine', 'Peace River', 'Northern Rockies', 'Cariboo', 'Kootenay', 'Okanagan', 'Thompson Nicola', 'Fraser Valley', 'Bulkley Nechako', 'Skeena', 'Unorganized', 'Mackenzie County', 'Vancouver Island', 'Squaw Rapids']);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

interface Place { name: string; lat: number; lon: number; rank: number }
const places = new Map<string, Place>();
const facilities = new Map<string, number>();
// A few names as the charts write them.
const FIX: Record<string, string> = { Outlok: 'Outlook' };
const tidy = (raw: string) => {
  let n = raw.trim().replace(/\s+/g, ' ').replace(/ (Airstrip|Airfield|Dock|Water Aerodrome)$/, '').replace(/ Is\.$/, ' Island');
  n = n.replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);
  return FIX[n] ?? n;
};
const add = (raw: string, lat: number, lon: number, rank: number) => {
  const name = tidy(raw);
  if (!GOOD.test(name) || NOT_A_PLACE.test(name) || SKIP.has(name) || name.length < 3) return;
  const had = places.get(name);
  if (!had || had.rank > rank) places.set(name, { name, lat, lon, rank });
};

for (const r of parseCsvObjects(readFileSync(csvPath, 'utf8'))) {
  if (!PROVINCES.has(r.iso_region!)) continue;
  const lat = Number(r.latitude_deg), lon = Number(r.longitude_deg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const open = ['small_airport', 'medium_airport', 'large_airport', 'seaplane_base'].includes(r.type!);
  if (r.municipality) { facilities.set(r.municipality, (facilities.get(r.municipality) ?? 0) + 1); add(r.municipality, lat, lon, open ? 0 : 1); }
  if (open) add(r.name!.replace(/ (Water )?(Airport|Aerodrome|Water Aerodrome|Heliport)$/, '').replace(/^.* \/ /, ''), lat, lon, 2);
}
// Named beacons on the charts that aren't at an aerodrome ("Muddy Lake").
if (navaidsPath) {
  for (const r of parseCsvObjects(readFileSync(navaidsPath, 'utf8'))) {
    if (r.iso_country !== 'CA' || r.associated_airport) continue;
    const lat = Number(r.latitude_deg), lon = Number(r.longitude_deg);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    add(title(r.name ?? ''), lat, lon, 3);
  }
}

const { keepOut } = gameConfig.regions;
const fixed = [...CALGARY_AREAS, ...ALBERTA_AREAS, ...NEIGHBOUR_AREAS];
const taken = new Set(fixed.map((a) => a.name));
const takenIds = new Set(fixed.map((a) => a.id));
const placed: { id: string; name: string; lat: number; lon: number; km: number }[] = [];
// Over the 49th parallel the border runs on land, except along the Strait of
// Juan de Fuca, where Vancouver Island reaches south of it.
const clearOfBorder = (p: { lat: number; lon: number }) => p.lon < -123.25 || p.lat >= 49 + RADIUS_KM / 111;
const clear = (p: { lat: number; lon: number }) =>
  p.lon <= WEST_OF_LON - RADIUS_KM / (111 * Math.cos((p.lat * Math.PI) / 180)) && clearOfBorder(p) &&
  [...fixed, ...placed].every((o) => distanceKm(o, p) >= o.km + RADIUS_KM + GAP_KM) &&
  keepOut.every((k) => distanceKm(k, p) >= k.km + RADIUS_KM / 2) &&
  WEST_NO_REGIONS.every((z) => distanceKm(z, p) >= z.km + RADIUS_KM / 2) &&
  !NO_REGIONS.some((z) => insidePolygon(p, z.polygon)) && !insidePolygon(p, ALBERTA);

const town = (p: Place) => (p.rank < 2 ? 0 : 1);
const order = [...places.values()].sort((a, b) => town(a) - town(b) || (facilities.get(b.name) ?? 0) - (facilities.get(a.name) ?? 0) || a.rank - b.rank || distanceKm(CYBW, a) - distanceKm(CYBW, b));
for (const p0 of order) {
  const id = slug(p0.name);
  const p = { ...p0, lat: Math.round(p0.lat * 100) / 100, lon: Math.round(p0.lon * 100) / 100 };
  if (taken.has(p.name) || takenIds.has(id) || !clear(p)) continue;
  placed.push({ id, name: p.name, lat: p.lat, lon: p.lon, km: RADIUS_KM });
  taken.add(p.name); takenIds.add(id);
}
placed.sort((a, b) => b.lat - a.lat || a.lon - b.lon);

const out = join(import.meta.dirname, '..', 'packages', 'core', 'src', 'regions-west.ts');
writeFileSync(out, `/**
 * Regions west of Winnipeg outside Alberta, generated by
 * scripts/make-regions-west.ts from OurAirports (public domain). Don't edit by
 * hand: change the script, west.ts or the keep-out zones and run it again.
 * North to south.
 */
export const WEST_AREAS = [
${placed.map((a) => `  { id: '${a.id}', name: '${a.name.replace(/'/g, "\\'")}', lat: ${a.lat}, lon: ${a.lon}, km: ${a.km} },`).join('\n')}
] as const;
`);
console.log(`${placed.length} regions west of Winnipeg written to ${out}`);
