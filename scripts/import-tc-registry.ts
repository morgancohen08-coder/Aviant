/**
 * Load Canadian aircraft types from Transport Canada's Canadian Civil Aircraft
 * Register bulk download (https://wwwapps.tc.gc.ca/Saf-Sec-Sur/2/CCARCS-RIACC/DDZip.aspx).
 * Pass carscurr.txt only: the owner file (carsownr.txt) is never read.
 * Contains data provided by the Government of Canada (Open Government Licence).
 *   DATABASE_URL=... npx tsx scripts/import-tc-registry.ts path/to/carscurr.txt
 *   npx tsx scripts/import-tc-registry.ts path/to/carscurr.txt --check
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import pg from 'pg';
import { parseCcar } from '../packages/core/src/index.ts';
import { importRegistry } from '../packages/server/src/index.ts';

const file = process.argv[2];
if (!file) throw new Error('usage: import-tc-registry.ts <carscurr.txt> [--check]');
if (/ownr/i.test(basename(file))) throw new Error('That is the owner file. Pass carscurr.txt (aircraft details) only.');
const rows = parseCcar(new TextDecoder('latin1').decode(readFileSync(file)));
const byClass: Record<string, number> = {};
for (const r of rows) byClass[r.aircraftClass ?? 'unknown'] = (byClass[r.aircraftClass ?? 'unknown'] ?? 0) + 1;
console.log(JSON.stringify({ aeroplanes: rows.length, byClass }));
if (rows.length === 0) throw new Error('Nothing parsed; has the Transport Canada layout changed?');
if (process.argv.includes('--check')) process.exit(0);
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL');
const db = new pg.Pool({ connectionString: url });
await importRegistry(db, rows);
await db.end();
console.log(`Imported ${rows.length} Canadian registrations`);
