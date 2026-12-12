/**
 * Load airports (Canada and US) from OurAirports into the database.
 * OurAirports data is public domain: https://ourairports.com/data/
 *   DATABASE_URL=... npx tsx scripts/import-airports.ts            # download today's file
 *   DATABASE_URL=... npx tsx scripts/import-airports.ts --file airports.csv
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { parseOurAirports } from '../packages/core/src/index.ts';
import { importAirports } from '../packages/server/src/index.ts';

const SOURCE = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv';
const fileArg = process.argv.indexOf('--file');
const csv = fileArg > 0 ? readFileSync(process.argv[fileArg + 1]!, 'utf8') : await (await fetch(SOURCE)).text();
const airports = parseOurAirports(csv);
if (airports.length === 0) throw new Error('No airports parsed; has the OurAirports layout changed?');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL');
const db = new pg.Pool({ connectionString: url });
await importAirports(db, airports);
await db.end();
console.log(`Imported ${airports.length} airports`);
