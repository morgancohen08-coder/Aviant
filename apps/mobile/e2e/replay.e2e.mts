/**
 * The login replay in the web build against a local Supabase: a pilot looks
 * at the map, two rivals fly over their hexes, and the next visit replays it.
 *
 *   npm run e2e:replay    (needs `npm run db:start` and a web export in apps/mobile/dist)
 */
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';
import { EMBLEM_COLORS, EMBLEM_SHAPES, parseOurAirports } from '@airspace/core';
import { importAirports, runUntilEmpty, supabaseStorage, syncRegions } from '@airspace/server';
import { localSupabase, makeEnv, uploadText } from '../../../packages/server/test/helpers.ts';
import { serveDist } from '../../../scripts/lib/serve-dist.ts';

const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DIST = process.env.WEB_DIST ?? join(import.meta.dirname, '..', 'dist');
const SHOTS = process.env.SHOTS_DIR;
const PORT = 8098;

const cfg = localSupabase();
if (!cfg) throw new Error('Local Supabase is not running (npm run db:start)');
if (!existsSync(join(DIST, 'index.html'))) throw new Error(`No web export at ${DIST}`);
const server = await serveDist(DIST, PORT);
const env = makeEnv(cfg);
const db = new pg.Pool({ connectionString: cfg.dbUrl });
await importAirports(db, parseOurAirports(await readFile(join(ROOT, 'samples/airports/ourairports-alberta.csv'), 'utf8')));
await syncRegions(db);
const deps = { db, storage: supabaseStorage(cfg.url, cfg.serviceKey), now: () => Date.now(), allSeasonsOpen: true };
await db.query(`update public.jobs set status = 'done' where status = 'pending'`);
// Earlier test pilots off the ranked map, so this month's hexes are ours.
await db.query(`update public.profiles set competitive_opt_in = false
                where competitive_opt_in and id in (select id from auth.users where email like '%@example.test')`);

// This month's dates for a November 2026 sample.
const season = new Date().toISOString().slice(0, 7);
const today = new Date().getUTCDate();
const move = async (file: string, day: number) => (await readFile(join(ROOT, 'samples', file), 'utf8'))
  .replace(/2026-11-\d\dT/g, `${season}-${String(day).padStart(2, '0')}T`);

const pilot = async (name: string, emblem?: object) => {
  const p = await env.newPilot();
  await db.query(`update public.profiles set display_name = $2, competitive_opt_in = true, home_airport = 'CYBW', onboarded_at = now(), emblem = $3 where id = $1`,
    [p.id, name, emblem ? JSON.stringify(emblem) : null]);
  return p;
};
const email = `replay${Date.now()}@example.test`;
const { data: u, error } = await deps.storage.client.auth.admin.createUser({ email, password: 'e2e-password-123', email_confirm: true });
if (error) throw error;
await db.query(`update public.profiles set display_name = 'Watcher', competitive_opt_in = true, home_airport = 'CYBW', onboarded_at = now() where id = $1`, [u.user.id]);
const me = { id: u.user.id, client: (await import('@supabase/supabase-js')).createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false } }) };
await me.client.auth.signInWithPassword({ email, password: 'e2e-password-123' });

await uploadText(me, await move('cybw-cyqf.gpx', Math.max(1, today - 3)));
await runUntilEmpty(deps);
// My last visit was after that flight.
await db.query('update public.profiles set map_seen_at = now() where id = $1', [me.id]);
const a = await pilot('SteadyAileron7283', { shape: EMBLEM_SHAPES[0], color: EMBLEM_COLORS[1], glyph: 'floatplane' });
const b = await pilot('QuietRudder1042', { shape: EMBLEM_SHAPES[1], color: EMBLEM_COLORS[3], glyph: 'helicopter' });
await uploadText(a, await move('cybw-cyqf.gpx', Math.max(1, today - 2)));
await uploadText(b, await move('cybw-circuits.gpx', Math.max(1, today - 1)));
await runUntilEmpty(deps);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 400, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1 });
await page.route(/tiles\.openfreemap\.org|style\.json/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8eef3' } }] }) }));
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = async (name: string) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
try {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('e2e-password-123');
  await page.getByTestId('sign-in').click();
  await page.getByTestId('map-replay').waitFor({ timeout: 20000 });
  console.log('✓ the replay starts on the first visit since the rivals flew');
  if (await page.getByTestId('map-mode').isVisible()) throw new Error('map controls should be out of the way during the replay');
  await page.waitForTimeout(300); await shot('replay-0-before');
  await page.waitForTimeout(1500); await shot('replay-1-flying');
  await page.waitForTimeout(1500); await shot('replay-2-flying');
  await page.getByTestId('map-replay').waitFor({ state: 'detached', timeout: 15000 });
  await page.getByTestId('map-mode').waitFor();
  await page.waitForTimeout(500); await shot('replay-3-after');
  console.log('✓ it ends by itself and the map comes back');
  const seen = (await db.query<{ t: Date }>('select map_seen_at as t from public.profiles where id = $1', [me.id])).rows[0]!.t;
  if (Date.now() - seen.getTime() > 60_000) throw new Error('watching should move the last-visit mark');
  // A reload is a new visit, with nothing new to replay.
  await page.reload();
  await page.getByTestId('map-mode').waitFor({ timeout: 20000 });
  await page.waitForTimeout(2000);
  if (await page.getByTestId('map-replay').count()) throw new Error('nothing new: no replay');
  console.log('✓ it plays once');
  // Skip: another rival flies, reload, skip at once.
  const c = await pilot('BrightFlap5521');
  await uploadText(c, await move('cybw-steep-turns.gpx', Math.max(1, today - 1)));
  await runUntilEmpty(deps);
  await page.reload();
  await page.getByTestId('skip-replay').click({ timeout: 20000 });
  await page.getByTestId('map-replay').waitFor({ state: 'detached', timeout: 3000 });
  console.log('✓ Skip ends it');
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
} finally {
  await browser.close();
  server.close();
  await db.end();
  await env.db.end();
}
