/**
 * Checks a Supabase project is ready for Aviant: every migration applied,
 * private track storage, reference data loaded, settings right for production.
 * Read-only: it changes nothing.
 *
 *   DATABASE_URL=<the project's connection string> npm run cloud:check
 *
 * With no DATABASE_URL it checks the local database (npm run db:start).
 */
import { execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import pg from 'pg';

const local = () => execSync('npx supabase status -o env', { env: { ...process.env, DO_NOT_TRACK: '1' }, stdio: ['ignore', 'pipe', 'ignore'] })
  .toString().match(/^DB_URL="?([^"\n]+)"?$/m)?.[1];
const url = process.env.DATABASE_URL ?? local();
if (!url) throw new Error('Set DATABASE_URL, or start the local database (npm run db:start).');
const db = new pg.Pool({ connectionString: url, max: 1 });

type Row = { ok: boolean | 'warn'; what: string; detail: string };
const rows: Row[] = [];
const check = (ok: Row['ok'], what: string, detail: string) => rows.push({ ok, what, detail });
const one = async <T>(sql: string, params: unknown[] = []): Promise<T | undefined> => (await db.query(sql, params)).rows[0] as T | undefined;

try {
  const files = readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).map((f) => f.split('_')[0]!).sort();
  const applied = new Set((await db.query<{ version: string }>('select version from supabase_migrations.schema_migrations')).rows.map((r) => r.version));
  const missing = files.filter((v) => !applied.has(v));
  check(missing.length === 0, 'Migrations', missing.length ? `${missing.length} not applied (run: npx supabase db push). First: ${missing[0]}` : `all ${files.length} applied`);

  const bucket = await one<{ public: boolean }>(`select public from storage.buckets where id = 'tracks'`);
  check(!!bucket && !bucket.public, 'Track storage', !bucket ? 'bucket "tracks" missing' : bucket.public ? 'bucket "tracks" is PUBLIC: make it private' : 'private bucket "tracks"');

  const photos = await one<{ public: boolean }>(`select public from storage.buckets where id = 'post-photos'`);
  check(!!photos && !photos.public, 'Post photo storage', !photos ? 'bucket "post-photos" missing' : photos.public ? 'bucket "post-photos" is PUBLIC: make it private' : 'private bucket "post-photos"');

  const airports = await one<{ n: number }>('select count(*)::int as n from public.airports');
  check((airports?.n ?? 0) > 10_000, 'Airports', `${airports?.n ?? 0} loaded${(airports?.n ?? 0) > 10_000 ? '' : ' (run: npm run airports)'}`);

  const faa = await one<{ n: number }>(`select count(*)::int as n from public.registry_aircraft where country = 'US'`).catch(() => undefined);
  const tc = await one<{ n: number }>(`select count(*)::int as n from public.registry_aircraft where country = 'CA'`).catch(() => undefined);
  check(faa && tc && faa.n > 0 && tc.n > 0 ? true : 'warn', 'Aircraft types', `FAA ${faa?.n ?? '?'}, Transport Canada ${tc?.n ?? '?'} (optional; npm run registry:faa / registry:tc)`);

  const regions = await one<{ n: number }>('select count(*)::int as n from public.regions');
  check((regions?.n ?? 0) > 0 ? true : 'warn', 'Regions', `${regions?.n ?? 0} (the worker syncs them from config when it starts)`);

  // game_settings is key/value; the worker writes these when it starts.
  const setting = async (key: string) => (await one<{ v: unknown }>('select value as v from public.game_settings where key = $1', [key]).catch(() => undefined))?.v;
  const joinNextWeek = await setting('club_join_next_week');
  check(joinNextWeek !== false, 'Club timing', joinNextWeek === false
    ? 'clubs count at once (try mode). Production should count from next Monday: start the worker without testing mode'
    : 'clubs count from the next Monday');
  const anyWeek = await setting('challenges_any_week');
  check(anyWeek !== true, 'Challenges', anyWeek === true
    ? 'old flights count toward this week (try mode). Production must not: start the worker without testing mode'
    : 'only this week\'s flights count');

  const reviewers = await one<{ n: number }>('select count(*)::int as n from public.reviewers');
  check((reviewers?.n ?? 0) > 0 ? true : 'warn', 'Reviewers', `${reviewers?.n ?? 0} (add with: npm run reviewer -- add <email>)`);

  const rls = await db.query<{ relname: string }>(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  check(rls.rows.length === 0, 'Row-level security', rls.rows.length ? `OFF on: ${rls.rows.map((r) => r.relname).join(', ')}` : 'on for every table');

  check(process.env.FR24_API_TOKEN ? true : 'warn', 'Flightradar24', process.env.FR24_API_TOKEN ? 'token set in this shell (set it on the worker host too)' : 'no FR24_API_TOKEN: ADS-B checks are off until it is set on the worker');
} finally {
  await db.end();
}

for (const r of rows) console.log(`${r.ok === true ? 'OK  ' : r.ok === 'warn' ? 'WARN' : 'FAIL'}  ${r.what.padEnd(20)} ${r.detail}`);
const failed = rows.filter((r) => r.ok === false).length;
console.log(failed ? `\n${failed} problem(s) to fix.` : '\nReady.');
process.exit(failed ? 1 : 0);
