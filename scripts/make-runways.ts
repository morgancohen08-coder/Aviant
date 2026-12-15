/**
 * Writes apps/mobile/public/runways.json: the runways the map draws as
 * cartoon airport diagrams, for every airport in the map's coverage
 * (`regions.reach` and near any region, see `inMapCoverage`). OurAirports
 * airports.csv and runways.csv are public domain: https://ourairports.com/data/
 *   npm run runways                                   # download today's files
 *   npm run runways -- --files airports.csv runways.csv
 * The deploy workflow runs it before each web build, so the diagrams follow
 * the map as regions are added; the committed file is the fallback.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gameConfig, inMapCoverage, packRunways, parseOurAirports, parseRunways } from '../packages/core/src/index.ts';

const BASE = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/';
const filesArg = process.argv.indexOf('--files');
const read = async (name: string, i: number) => {
  if (filesArg > 0) return readFileSync(process.argv[filesArg + 1 + i]!, 'utf8');
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.text();
};
const [airportsCsv, runwaysCsv] = await Promise.all([read('airports.csv', 0), read('runways.csv', 1)]);

const { reach, areas } = gameConfig.regions;
const airports = new Map(parseOurAirports(airportsCsv).filter((a) => inMapCoverage(a, reach, areas)).map((a) => [a.ident, a]));
const runways = parseRunways(runwaysCsv, airports);
// Sanity check: a layout change upstream must not ship an empty map.
if (airports.size < 100 || runways.length < 100 || !runways.some((r) => r.airport === 'CYBW')) {
  throw new Error(`Only ${airports.size} airports and ${runways.length} runways; has the OurAirports layout changed?`);
}
const out = join(import.meta.dirname, '..', 'apps', 'mobile', 'public', 'runways.json');
mkdirSync(join(out, '..'), { recursive: true });
// Packed (see packRunways): the app builds features only for the runways in view.
writeFileSync(out, JSON.stringify({ rows: packRunways(runways) }) + '\n');
const approx = runways.filter((r) => r.approx).length;
console.log(`Wrote ${runways.length} runways at ${new Set(runways.map((r) => r.airport)).size} airports (${approx} placed from heading and length) to ${out}`);
