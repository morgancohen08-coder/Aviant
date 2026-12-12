/**
 * Load US aircraft types from the FAA Releasable Aircraft Database.
 * Download and unzip https://registry.faa.gov/database/ReleasableAircraft.zip
 * first (refreshed daily). Only registration, make, model, engine and speed
 * are stored; owner names and addresses are never read into our tables.
 *   DATABASE_URL=... npx tsx scripts/import-faa-registry.ts path/to/unzipped   # writes to the database
 *   npx tsx scripts/import-faa-registry.ts path/to/unzipped --check            # parse and summarise only
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { parseFaaAcftRef, parseFaaMaster } from '../packages/core/src/index.ts';
import { importRegistry } from '../packages/server/src/index.ts';

const dir = process.argv[2];
if (!dir) throw new Error('usage: import-faa-registry.ts <dir with MASTER.txt and ACFTREF.txt> [--check]');
const refs = parseFaaAcftRef(readFileSync(join(dir, 'ACFTREF.txt'), 'utf8'));
const rows = parseFaaMaster(readFileSync(join(dir, 'MASTER.txt'), 'utf8'), refs);
const byClass: Record<string, number> = {};
for (const r of rows) byClass[r.aircraftClass ?? 'unknown'] = (byClass[r.aircraftClass ?? 'unknown'] ?? 0) + 1;
console.log(JSON.stringify({ models: refs.size, fixedWing: rows.length, byClass }));
if (refs.size === 0 || rows.length === 0) throw new Error('Nothing parsed; has the FAA layout changed?');
if (process.argv.includes('--check')) process.exit(0);
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL');
const db = new pg.Pool({ connectionString: url });
await importRegistry(db, rows);
await db.end();
console.log(`Imported ${rows.length} US registrations`);
