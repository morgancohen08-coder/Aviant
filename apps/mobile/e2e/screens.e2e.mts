/**
 * Screenshots for review: phone (light and dark) and iPad, with one scored
 * flight. Not a test: it saves images to SHOTS_DIR.
 *
 *   SHOTS_DIR=/tmp/shots npx tsx e2e/screens.e2e.mts   (needs db:start and a web export)
 */
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';
import { parseOurAirports } from '@airspace/core';
import { importAirports, runUntilEmpty, supabaseStorage, syncRegions } from '@airspace/server';
import { localSupabase, makeEnv } from '../../../packages/server/test/helpers.ts';
import { serveDist } from '../../../scripts/lib/serve-dist.ts';

const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
const ROOT = join(import.meta.dirname, '..', '..', '..');
const DIST = join(import.meta.dirname, '..', 'dist');
const OUT = process.env.SHOTS_DIR ?? '/tmp/shots';
const PORT = 8098;
const cfg = localSupabase();
if (!cfg) throw new Error('Local Supabase is not running');
await mkdir(OUT, { recursive: true });
const server = await serveDist(DIST, PORT);
const db = new pg.Pool({ connectionString: cfg.dbUrl });
await importAirports(db, parseOurAirports(await readFile(join(ROOT, 'samples/airports/ourairports-alberta.csv'), 'utf8')));
await syncRegions(db);
const deps = { db, storage: supabaseStorage(cfg.url, cfg.serviceKey), allSeasonsOpen: true };

// One pilot with a flight, opted in, in a club, with a rival who took some hexes.
const env = makeEnv(cfg);
const me = await env.newPilot();
const email = (await db.query<{ email: string }>('select email from auth.users where id = $1', [me.id])).rows[0]!.email;
await me.client.from('profiles').update({ display_name: 'Morgan C', home_airport: 'CYBW', competitive_opt_in: true, onboarded_at: new Date().toISOString(),
  emblem: { shape: 'shield', color: '#8A3FFC', glyph: 'plane' } }).eq('id', me.id);
await env.upload(me, 'cybw-cyqf.gpx');
await runUntilEmpty(deps);
const rival = await env.newPilot();
await rival.client.from('profiles').update({ display_name: 'Riley K', home_airport: 'CYBW', competitive_opt_in: true, emblem: { shape: 'hex', color: '#E8452C', glyph: 'bolt' } }).eq('id', rival.id);
await env.upload(rival, 'cybw-circuits.gpx');
await runUntilEmpty(deps);
await me.client.rpc('create_team', { p_name: `Springbank Flyers ${Date.now() % 1000}` });
await db.query(`update public.team_members set effective_from = '-infinity' where member = $1`, [me.id]);
await db.query(`insert into public.jobs (kind, payload) values ('recompute_season', '{"season":"2026-11"}')`);
await runUntilEmpty(deps);
await db.query(`update public.profiles set competitive_opt_in = false where competitive_opt_in and id not in ($1, $2) and id in (select id from auth.users where email like '%@example.test')`, [me.id, rival.id]);
await runUntilEmpty(deps);

const browser = await chromium.launch();
const stub = JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6ec' } }] });
async function session(name: string, opts: { width: number; height: number; dark?: boolean }) {
  const page = await browser.newPage({ viewport: { width: opts.width, height: opts.height }, deviceScaleFactor: 2, colorScheme: opts.dark ? 'dark' : 'light' });
  await page.route(/tiles\.openfreemap\.org|style\.json/, (r) => r.fulfill({ contentType: 'application/json', body: stub.replace('#dfe6ec', opts.dark ? '#1a2033' : '#dfe6ec') }));
  const shot = async (n: string) => { await page.waitForTimeout(900); await page.screenshot({ path: join(OUT, `${name}-${n}.png`) }); };
  const tab = (t: string) => page.getByRole('tab', { name: t }).or(page.getByRole('link', { name: t })).first().click();
  const toMonth = async () => {
    for (let i = 0; i < 24 && (await page.getByTestId('map-season').textContent()) !== '2026-11'; i++) {
      await page.getByRole('button', { name: 'Previous month', exact: true }).click();
      await page.waitForTimeout(150);
    }
  };
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await shot('0-sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('test-password-123');
  await page.getByTestId('sign-in').click();
  await page.getByTestId('hex-total').waitFor({ timeout: 20000 });
  await shot('1-map-personal');
  await page.getByTestId('map-mode').getByRole('button', { name: 'Ranked', exact: true }).click();
  await toMonth();
  await shot('2-map-ranked');
  await page.getByTestId('map-mode').getByRole('button', { name: 'Club', exact: true }).click();
  await shot('3-map-club');
  // The tab bubble in motion: frames 0, 60, 120 and 400 ms after a tap, plus the glass CSS in use.
  if (name === 'phone') {
    const bar = page.getByTestId('tab-bubble-track');
    const box = (await bar.boundingBox())!;
    const clip = { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 };
    await page.getByRole('tab', { name: 'Profile' }).click();
    for (const ms of [0, 60, 120, 400]) {
      await page.screenshot({ path: join(OUT, `${name}-tabbar-${ms}ms.png`), clip });
      await page.waitForTimeout(ms === 0 ? 60 : ms === 60 ? 60 : 280);
    }
    const css = await page.evaluate(() => {
      const el = [...document.querySelectorAll('div')].find((d) => getComputedStyle(d).backdropFilter.includes('blur'));
      return el ? getComputedStyle(el).backdropFilter : 'none';
    });
    console.log('tab bar backdrop-filter:', css);
    await page.getByRole('tab', { name: 'My map' }).click();
  }
  await page.getByTestId('map-mode').getByRole('button', { name: 'Personal', exact: true }).click();
  await tab('Flights');
  await page.getByTestId('watch-flight').first().waitFor();
  await shot('4-flights');
  await page.getByTestId('watch-flight').first().click();
  await page.getByTestId('reveal-skip').click();
  await page.getByTestId('reveal-done').waitFor();
  await shot('5-reveal');
  await page.getByTestId('reveal-share').click();
  await page.getByTestId('story-card').waitFor();
  await shot('6-story-flight');
  // The exported image itself, as it would go to Instagram.
  const png = await page.evaluate(async () => {
    const svg = document.querySelector('[data-testid="story-card"] svg') as SVGSVGElement;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('width', '1080'); clone.setAttribute('height', '1920'); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    await img.decode();
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(OUT, `${name}-6b-story-export.png`), Buffer.from(png.split(',')[1]!, 'base64'));
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('reveal-done').click();
  await tab('Leaders');
  await page.getByRole('button', { name: 'All time', exact: true }).click();
  await page.getByRole('button', { name: 'New hexes', exact: true }).click();
  await page.getByTestId('board-row').first().waitFor();
  await shot('8-boards');
  await tab('Profile');
  await page.getByTestId('milestones').waitFor();
  await shot('9-profile');
  await page.getByTestId('open-passport').click();
  await page.getByTestId('stamp').first().waitFor();
  await shot('7-airports');
  await page.goBack();
  await page.getByTestId('milestones').waitFor();
  // Every aircraft in the editor, as if bought (test data only), to see them all.
  await db.query(`insert into public.pilot_items (pilot, item) select $1, id from public.shop_items where kind = 'glyph' on conflict do nothing`, [me.id]);
  await page.getByTestId('edit-emblem').click();
  await page.getByTestId('emblem-preview').waitFor();
  await shot('10-emblem');
  await page.getByText('Aircraft', { exact: true }).scrollIntoViewIfNeeded();
  await shot('10b-aircraft');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await tab('Challenges');
  await page.getByTestId('coin-balance').waitFor();
  await shot('13-challenges');
  await page.getByTestId('challenge-view').getByRole('button', { name: 'Daily rewards', exact: true }).click();
  await page.waitForTimeout(500);
  await shot('15-daily-rewards');
  await tab('Shop');
  await page.getByTestId('shop-item').first().waitFor();
  await shot('14-shop');
  await page.getByTestId('coin-packs').scrollIntoViewIfNeeded();
  await shot('14b-coin-packs');
  await tab('Profile');
  await page.getByTestId('open-settings').filter({ visible: true }).first().click();
  await page.getByTestId('icon-sky').waitFor();
  await shot('12-settings');
  await page.goto(`http://127.0.0.1:${PORT}/pilots`);
  await page.getByTestId('pilot-search').waitFor({ timeout: 15000 });
  await shot('16-find-pilots');
  await page.goto(`http://127.0.0.1:${PORT}/get-flights-in`);
  await page.getByTestId('guide-foreflight').waitFor({ timeout: 15000 });
  await shot('11-get-flights-in');
  await page.close();
}

try {
  await session('phone', { width: 393, height: 852 });
  await session('phone-dark', { width: 393, height: 852, dark: true });
  await session('ipad', { width: 1024, height: 1366 });
  console.log(`Screenshots in ${OUT}`);
} finally {
  await browser.close();
  server.close();
  await env.db.end();
  await db.end();
}
