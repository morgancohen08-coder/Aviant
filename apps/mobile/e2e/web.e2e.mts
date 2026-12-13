/**
 * End-to-end check of the web build against a local Supabase:
 * sign up, set profile, upload a flight, let the worker score it, then see the
 * flight, the personal map, the airport stamps and the boards.
 *
 *   npm run e2e:web    (needs `npm run db:start` and a web export in apps/mobile/dist)
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';
import { parseOurAirports } from '@airspace/core';
import { importAirports, runUntilEmpty, supabaseStorage, syncRegions } from '@airspace/server';
import { localSupabase } from '../../../packages/server/test/helpers.ts';

// Playwright is provided by the environment (CI installs it); load it the CommonJS way so a global install resolves.
const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DIST = process.env.WEB_DIST ?? join(import.meta.dirname, '..', 'dist');
const SHOTS = process.env.SHOTS_DIR;
const PORT = 8099;

const cfg = localSupabase();
if (!cfg) throw new Error('Local Supabase is not running (npm run db:start)');
if (!existsSync(join(DIST, 'index.html'))) throw new Error(`No web export at ${DIST}`);

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || path.endsWith('/')) file = join(DIST, 'index.html'); // single-page fallback
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
  res.end(await readFile(file));
}).listen(PORT);

const db = new pg.Pool({ connectionString: cfg.dbUrl });
await importAirports(db, parseOurAirports(await readFile(join(ROOT, 'samples/airports/ourairports-alberta.csv'), 'utf8')));
await syncRegions(db);
const deps = { db, storage: supabaseStorage(cfg.url, cfg.serviceKey), now: () => Date.parse('2026-11-28T00:00:00Z') };
await db.query(`update public.jobs set status = 'done' where status = 'pending'`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 400, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1 });
// Map tiles come from the internet, which this test doesn't depend on: serve a plain background style instead.
await page.route(/tiles\.openfreemap\.org|style\.json/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8eef3' } }] }) }));
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
if (process.env.DEBUG_MAP) page.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 300)));
const shot = async (name: string) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
const step = (s: string) => console.log(`✓ ${s}`);
const tab = (name: string) => page.getByRole('tab', { name }).or(page.getByRole('link', { name })).first().click();

try {
  await page.goto(`http://localhost:${PORT}/`);
  const email = `e2e${Date.now()}@example.test`;
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await shot('1-sign-in');
  await page.getByTestId('sign-up').click();
  await page.getByText('No hexes yet').waitFor({ timeout: 20000 });
  step('signed up and landed on an empty personal map');

  await tab('Profile');
  await page.getByLabel('Display name (shown on boards)').fill('E2E Pilot');
  const apt = `E${Date.now() % 100000}`;
  await page.getByLabel('Home airport (e.g. CYBW)').fill(apt);
  await page.getByRole('switch').click();
  await page.getByTestId('save-profile').click();
  await page.getByText('Saved.').waitFor();
  step('profile saved and opted in');

  await tab('Flights');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('upload').click();
  await (await chooser).setFiles(join(ROOT, 'samples/cybw-cyqf.gpx'));
  await page.getByText('Uploaded.').waitFor({ timeout: 20000 });
  step('uploaded a track');
  await runUntilEmpty(deps);
  // The flight opens by itself once it's scored: the post-flight reveal.
  await page.getByTestId('reveal-skip').waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot('2a-reveal-playing');
  await page.getByTestId('reveal-skip').click();
  await page.getByTestId('reveal-done').waitFor();
  await page.getByText('Your map: 72 hexes · 2 airports').waitFor();
  await page.getByText('★ New stamp: CYQF Red Deer Regional Airport').waitFor();
  await shot('2b-reveal-done');
  if ((await page.getByTestId('reveal-new').textContent()) !== '72') throw new Error('expected 72 new hexes on the reveal');
  if ((await page.getByTestId('reveal-airports').textContent()) !== '2') throw new Error('expected 2 new airports on the reveal');
  if (Number(await page.locator('[data-hex-count]').last().getAttribute('data-hex-count')) !== 72) throw new Error('reveal map should end with 72 hexes');
  await shot('2b-reveal-done');
  step('post-flight reveal opened by itself: route, 72 new hexes, 2 new stamps, skip works');
  await page.getByTestId('reveal-done').click();
  await page.getByTestId('flight-status').filter({ hasText: 'Scored' }).first().waitFor({ timeout: 10000 });
  await page.getByText(/72 hexes, \d+ new · 2 new airports/).waitFor();
  await shot('2-flights');
  step('the worker scored it: 72 hexes, 2 new airports');
  // Replaying from the list plays through to the end without skipping.
  await page.getByTestId('watch-flight').first().click();
  await page.getByTestId('reveal-skip').waitFor();
  await page.getByTestId('reveal-done').waitFor({ timeout: 20000 });
  await page.getByText('Your map: 72 hexes · 2 airports').waitFor();
  await page.getByTestId('reveal-done').click();
  await page.getByTestId('watch-flight').first().waitFor();
  step('replay from the flights list plays to the end');

  await tab('My map');
  await page.getByText('72 hexes flown').waitFor();
  await page.waitForTimeout(1500);
  if (process.env.DEBUG_MAP) console.log(await page.evaluate(() => { const d = document.querySelector('[data-hex-count]') as HTMLElement; const c = d?.querySelector('canvas'); return JSON.stringify({ count: d?.dataset.hexCount, w: d?.clientWidth, h: d?.clientHeight, cw: c?.width, ch: c?.height }); }));
  await shot('3-map');
  step('personal map shows 72 hexes');

  await tab('Airports');
  await page.getByText('2 airports collected').waitFor();
  await page.getByText('Red Deer Regional Airport').waitFor();
  await shot('4-airports');
  step('airport stamps: CYBW and CYQF');

  await tab('Boards');
  // The sample flight is from November 2026: step back to that season.
  for (let i = 0; i < 24 && !(await page.getByText(/· 2026-11$/).isVisible()); i++) {
    await page.getByRole('button', { name: '‹ Previous month' }).click();
    await page.waitForTimeout(300);
  }
  // The new-hexes board depends only on this pilot (hexes held can go to an
  // earlier pilot on a reused local database, where ties go to whoever was first).
  await page.getByRole('button', { name: 'New hexes' }).click();
  await page.getByText('E2E Pilot (you)').waitFor({ timeout: 10000 });
  await shot('5-boards');
  step('on the new-hexes board for the home airport');

  if (errors.length) throw new Error(`Page errors:\n${errors.join('\n')}`);
  console.log('Web end-to-end check passed');
} finally {
  await browser.close();
  server.close();
  await db.end();
}
