/**
 * Writes samples/airports/ourairports-alberta.csv: the real OurAirports rows
 * (public domain) within 200 km of Springbank, for tests, and with a
 * runways.csv also samples/airports/ourairports-runways-alberta.csv (their runways).
 *   npx tsx scripts/make-airport-fixture.ts path/to/airports.csv [path/to/runways.csv]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { distanceKm, parseCsv } from '../packages/core/src/index.ts';

const src = process.argv[2];
if (!src) throw new Error('usage: make-airport-fixture.ts airports.csv');
const rows = parseCsv(readFileSync(src, 'utf8'));
const header = rows[0]!;
const lat = header.indexOf('latitude_deg'), lon = header.indexOf('longitude_deg');
const CYBW = { lat: 51.103982, lon: -114.369378 };
const keep = rows.slice(1).filter((r) => distanceKm(CYBW, { lat: Number(r[lat]), lon: Number(r[lon]) }) <= 200);
const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const out = [header, ...keep].map((r) => r.map(q).join(',')).join('\n') + '\n';
writeFileSync(join(import.meta.dirname, '..', 'samples', 'airports', 'ourairports-alberta.csv'), out);
console.log(`Wrote ${keep.length} airports`);

const runwaysSrc = process.argv[3];
if (runwaysSrc) {
  const idents = new Set(keep.map((r) => r[header.indexOf('ident')]!));
  const rw = parseCsv(readFileSync(runwaysSrc, 'utf8'));
  const at = rw[0]!.indexOf('airport_ident');
  const rows = rw.slice(1).filter((r) => idents.has(r[at]!));
  writeFileSync(join(import.meta.dirname, '..', 'samples', 'airports', 'ourairports-runways-alberta.csv'), [rw[0]!, ...rows].map((r) => r.map(q).join(',')).join('\n') + '\n');
  console.log(`Wrote ${rows.length} runways`);
}
