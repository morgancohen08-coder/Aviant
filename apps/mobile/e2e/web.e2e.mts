/**
 * End-to-end check of the web build against a local Supabase:
 * sign up, set profile, upload a flight, let the worker score it, then see the
 * flight, the personal map, the airport stamps and the boards.
 *
 *   npm run e2e:web    (needs `npm run db:start` and a web export in apps/mobile/dist)
 */
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import pg from 'pg';
import { EMBLEM_GLYPHS, gameConfig, parseOurAirports, SHOP_ITEMS } from '@airspace/core';
import { importAirports, runUntilEmpty, supabaseStorage, syncRegions } from '@airspace/server';
import { localSupabase, makeEnv } from '../../../packages/server/test/helpers.ts';
import { serveDist } from '../../../scripts/lib/serve-dist.ts';

// Playwright is provided by the environment (CI installs it); load it the CommonJS way so a global install resolves.
const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DIST = process.env.WEB_DIST ?? join(import.meta.dirname, '..', 'dist');
const SHOTS = process.env.SHOTS_DIR;
const PORT = 8099;

const cfg = localSupabase();
if (!cfg) throw new Error('Local Supabase is not running (npm run db:start)');
if (!existsSync(join(DIST, 'index.html'))) throw new Error(`No web export at ${DIST}`);

const server = await serveDist(DIST, PORT);

const db = new pg.Pool({ connectionString: cfg.dbUrl });
await importAirports(db, parseOurAirports(await readFile(join(ROOT, 'samples/airports/ourairports-alberta.csv'), 'utf8')));
await syncRegions(db);
const deps = { db, storage: supabaseStorage(cfg.url, cfg.serviceKey), now: () => Date.parse('2026-11-28T00:00:00Z') };
await db.query(`update public.jobs set status = 'done' where status = 'pending'`);
// Test pilots (backend tests, or a run that failed part-way) can hold the same
// sample hexes later in the month; take them off the competitive map so ownership is ours.
// Only @example.test accounts: real testers' pilots on a `npm run try` database stay.
await db.query(`update public.profiles set competitive_opt_in = false, discoverable = false
                where (competitive_opt_in or discoverable) and id in (select id from auth.users where email like '%@example.test')`);
await runUntilEmpty(deps);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 400, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1 });
// Map tiles come from the internet, which this test doesn't depend on: serve a plain background style instead.
await page.route(/tiles\.openfreemap\.org|style\.json/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8eef3' } }] }) }));
// Like Safari, Firefox and Windows browsers, report no file type for .gpx/.kml:
// the upload must not depend on it (storage refuses an empty Content-Type).
// (Photos keep their image type, as browsers give it.)
await page.addInitScript({ content: "const blobType = Object.getOwnPropertyDescriptor(Blob.prototype, 'type').get; Object.defineProperty(File.prototype, 'type', { get() { return /\\.(gpx|kml)$/i.test(this.name) ? '' : blobType.call(this); } });" });
const errors: string[] = [];
page.on('pageerror', (e) => { errors.push(String(e)); if (process.env.FAIL_SHOT) console.log('pageerror:', String(e).slice(0, 300)); });
if (process.env.DEBUG_MAP) page.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 300)));
// Screen readers: every visible control on a screen we photograph must have a name.
// (A string, so the bundler adds no helpers inside the page.)
const UNNAMED = `(() => [...document.querySelectorAll('[role="button"], button, a[href], [role="tab"], [role="switch"], [role="checkbox"], input, textarea')]
  .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; })
  .filter((el) => !(el.getAttribute('aria-label') || el.innerText || el.placeholder || el.getAttribute('aria-labelledby') || '').trim())
  .map((el) => (el.getAttribute('data-testid') || el.tagName.toLowerCase()) + ' ' + el.outerHTML.slice(0, 100)))()`;
const checkNames = async (where: string) => {
  const bad = (await page.evaluate(UNNAMED)) as string[];
  if (bad.length) throw new Error(`unnamed controls on ${where}:\n  ${bad.join('\n  ')}`);
};
const shot = async (name: string) => { await checkNames(name); if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
const step = (s: string) => console.log(`✓ ${s}`);
// A tab in the glass bar; from a pushed screen (Settings, Find pilots…) go back to the tabs first.
// Pages from the map's menu (Challenges, Shop, Passport, Pilots) are cards on a blur; close any that are open
// and wait until each has faded out.
const SHEETS = page.locator('[data-testid="challenges-sheet"], [data-testid="shop-sheet"], [data-testid="passport-sheet"], [data-testid="pilots-sheet"], [data-testid="info-sheet"]');
const closeSheets = async () => {
  // On the web each page change also moves the browser history, which settles a
  // moment later; closing a page in that moment can bring it back. Let it settle
  // first (no person taps that fast), then check again after closing.
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(350);
    if ((await SHEETS.count()) === 0) return;
    await page.getByTestId('sheet-close').last().click({ timeout: 5000 }).catch(() => {});
    await SHEETS.last().waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  }
  if ((await SHEETS.count()) > 0) throw new Error('a page from the map menu would not close');
};
// The menu button on My map. A press while the map is still sliding in can be
// lost (the press is measured against where the button was), so press again if the fan isn't out.
const openMenu = async () => {
  for (let i = 0; ; i++) {
    await page.getByTestId('map-menu').click();
    try { await page.getByTestId('menu-shop').waitFor({ timeout: 3000 }); return; } catch (e) { if (i === 2) throw e; }
  }
};
// Challenges and Shop are in the menu on My map, not in the bar.
const MENU: Record<string, string> = { Challenges: 'menu-challenges', Shop: 'menu-shop' };
const tab = async (name: string): Promise<void> => {
  if (MENU[name]) {
    // The map can still be settling after the tab switch (CI has missed the
    // first tap on the menu): open it again until its items are up.
    await tab('My map');
    await openMenu();
    await page.getByTestId(MENU[name]).click();
    return;
  }
  const t = page.getByRole('tab', { name }).or(page.getByRole('link', { name })).filter({ visible: true }).first();
  // Pages from the map's menu sit over the bar on a blur: close them first.
  await closeSheets();
  for (let i = 0; i < 3 && !(await t.isVisible()); i++) {
    await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
    await page.waitForTimeout(300);
  }
  await t.click();
  // Let the screen finish sliding in, so the next tap lands where the button ends up.
  await page.waitForTimeout(400);
};
// Leaders filters: tap the pill, then the option in its sheet.
const pickFilter = async (pill: 'board-category' | 'board-time' | 'board-scope', option: string) => {
  await page.getByTestId(pill).filter({ visible: true }).first().click();
  await page.getByTestId(`${pill}-sheet`).getByRole('button', { name: option, exact: true }).click();
  await page.getByTestId(`${pill}-sheet`).waitFor({ state: 'detached' });
};
// Settings opens from the gear on Profile.
// Waits until the profile has loaded (Save reads "Save", not "Loading…"); reopens once if it's slow.
const openSettings = async () => {
  for (let attempt = 0; ; attempt++) {
    await tab('Profile');
    await page.getByTestId('open-settings').filter({ visible: true }).first().click();
    try {
      await page.getByTestId('save-profile').filter({ hasText: /^Save$/ }).waitFor({ timeout: 12000 });
      return;
    } catch (e) {
      if (attempt >= 1) throw e;
    }
  }
};

try {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const email = `e2e${Date.now()}@example.test`;
  // Forgot password swaps the password field for a reset button, and back.
  await page.getByTestId('forgot-password').click();
  await page.getByTestId('send-reset').waitFor();
  await shot('1a-forgot-password');
  await page.getByTestId('back-to-sign-in').click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('e2e-password-123');
  await shot('1-sign-in');
  await page.getByTestId('sign-up').click();
  await page.getByText('is not for navigation or flight planning, and it is not an official logbook').waitFor({ timeout: 20000 });
  await page.getByText('You can change all of these later: your name on Profile, the rest in Settings.').waitFor();
  const NAME_RE = /^[A-Z][a-z]+[A-Z][a-z]+\d{4}$/;
  const firstName = await page.getByTestId('welcome-name').inputValue();
  if (!NAME_RE.test(firstName)) throw new Error(`welcome should suggest a name: ${firstName}`);
  await page.getByTestId('welcome-random-name').click();
  if ((await page.getByTestId('welcome-name').inputValue()) === firstName) await page.getByTestId('welcome-random-name').click();
  const pickedName = await page.getByTestId('welcome-name').inputValue();
  if (!NAME_RE.test(pickedName) || pickedName === firstName) throw new Error(`the dice should make a new name: ${pickedName}`);
  if (!(await page.getByTestId('welcome-accept').isDisabled())) throw new Error('home airport is required');
  await shot('1b-welcome');
  // Setup on the welcome screen: the home airport is picked from a list
  // (nothing for a made-up code; bigger, nearer airports first), then saved;
  // both public switches stay off (private by default).
  await page.getByTestId('welcome-home-input').fill('ZZZZ9');
  await page.waitForTimeout(800);
  if (await page.getByTestId('welcome-home-results').count()) throw new Error('a made-up code should match nothing');
  if (!(await page.getByTestId('welcome-accept').isDisabled())) throw new Error('typed text alone is not a home airport');
  await page.getByTestId('welcome-home-input').fill('c');
  await page.getByTestId('welcome-home-option-CYYC').waitFor({ timeout: 10000 });
  const firstOption = await page.getByTestId('welcome-home-results').locator('[data-testid^="welcome-home-option-"]').first().getAttribute('data-testid');
  if (firstOption !== 'welcome-home-option-CYYC') throw new Error(`"C" should list Calgary International first, got ${firstOption}`);
  await page.getByTestId('welcome-home-input').fill('cyb');
  await page.getByTestId('welcome-home-option-CYBW').waitFor();
  await shot('1c-welcome-airport');
  await page.getByTestId('welcome-home-option-CYBW').click();
  await page.getByTestId('welcome-home-picked').filter({ hasText: 'CYBW' }).waitFor();
  if (!(await page.getByTestId('welcome-accept').isDisabled())) throw new Error('agreeing to the terms is required');
  await page.getByTestId('welcome-agree').click();
  await page.getByTestId('welcome-accept').click();
  await page.getByText('No hexes yet').waitFor({ timeout: 20000 });
  {
    const { rows: [p] } = await db.query("select p.home_airport, p.competitive_opt_in, p.discoverable, p.display_name, p.terms_accepted_at from public.profiles p join auth.users u on u.id = p.id where u.email = $1", [email]);
    if (p?.home_airport !== 'CYBW' || p.competitive_opt_in || p.discoverable || p.display_name !== pickedName || !p.terms_accepted_at) throw new Error(`welcome setup saved ${JSON.stringify(p)}`);
  }
  step(`signed up: random name ${pickedName}, home airport picked from the list (C lists CYYC first; made-up codes match nothing), still private; landed on an empty personal map`);

  // Before opting in, the ranked map says why it's empty and offers the switch.
  await page.getByTestId('map-mode').getByRole('button', { name: 'Ranked', exact: true }).click();
  await page.getByTestId('opt-in-prompt').waitFor({ timeout: 10000 });
  await page.getByTestId('join-maps').click();
  await page.getByTestId('opt-in-prompt').waitFor({ state: 'detached', timeout: 10000 });
  await page.getByTestId('map-mode').getByRole('button', { name: 'Personal', exact: true }).click();
  step('ranked map explains it needs the opt-in, and opting in from there works');
  // The welcome is shown once per account.
  await page.reload();
  await page.getByText('No hexes yet').waitFor({ timeout: 20000 });

  await openSettings();
  await page.getByLabel('Display name', { exact: true }).fill('E2E Pilot');
  // A home airport only this run uses, so the home boards show only us.
  const apt = `E${Date.now() % 100000}`;
  await db.query(`insert into public.airports (ident, name, type, country, lat, lon) values ($1, 'E2E Field', 'small_airport', 'CA', 51.1, -114.37) on conflict (ident) do nothing`, [apt]);
  await page.getByTestId('settings-home-picked').filter({ hasText: 'CYBW' }).waitFor({ timeout: 10000 });
  await page.getByTestId('settings-home-clear').click();
  await page.getByTestId('settings-home-input').fill(apt);
  await page.getByTestId(`settings-home-option-${apt}`).click();
  // Already on from the map: Profile shows it (and Save keeps it).
  if (!(await page.getByRole('switch', { name: 'Show me on the competitive map and boards' }).isChecked())) throw new Error('opt-in from the map not shown in Settings');
  await page.getByTestId('save-profile').click();
  await page.getByText('Saved.').waitFor();
  step('profile saved and opted in');

  await tab('Flights');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('upload').click();
  await (await chooser).setFiles(join(ROOT, 'samples/cybw-cyqf.gpx'));
  await page.getByText('Uploaded.').waitFor({ timeout: 20000 });
  step('uploaded a track');
  // The take-off screen: blurred app behind, the pilot's aircraft rolling down the runway.
  await page.getByTestId('takeoff-aircraft').waitFor({ timeout: 8000 });
  await page.waitForTimeout(1500);
  await shot('2-upload-takeoff');
  await runUntilEmpty(deps);
  // The flight opens by itself once it's scored: the post-flight reveal.
  await page.getByTestId('reveal-skip').waitFor({ timeout: 20000 });
  await page.getByTestId('head-marker').waitFor({ timeout: 8000 });
  await page.getByTestId('reveal-avatar').waitFor({ timeout: 8000 });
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
  step('post-flight reveal opened by itself: your aircraft leads the route, 72 new hexes, 2 new stamps, skip works');
  // Share card: five styles; Clear exports with a see-through background, inside the safe area.
  await page.getByTestId('reveal-share').click();
  await page.getByTestId('story-card').waitFor();
  // The flight card leads with the route (a switch hides it) and puts distance up top.
  if ((await page.locator('[data-testid="story-card"] polyline').count()) < 1) throw new Error('flight card should draw the route');
  // …big, like a run on Strava: the route fills most of the card's height (the card is 480 px tall here).
  const routeBox = await page.locator('[data-testid="story-card"] polyline').last().boundingBox();
  if (!routeBox || routeBox.height < 120) throw new Error(`route should be drawn large on the card: ${JSON.stringify(routeBox)}`);
  if (!/NM/.test((await page.getByTestId('story-card').textContent()) ?? '')) throw new Error('flight card headline should be the distance');
  await shot('2c2-story-route');
  await page.getByTestId('story-route').click();
  await page.waitForTimeout(300);
  if ((await page.locator('[data-testid="story-card"] polyline').count()) !== 0) throw new Error('Show route off should hide the route');
  await page.getByTestId('story-route').click();
  const cornerAlpha = () => page.evaluate(async () => {
    const svg = document.querySelector('[data-testid="story-card"] svg') as SVGSVGElement;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('width', '1080'); clone.setAttribute('height', '1920'); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    await img.decode();
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    return g.getImageData(8, 8, 1, 1).data[3];
  });
  if ((await cornerAlpha()) !== 255) throw new Error('sky card should be opaque');
  await page.getByTestId('story-style-clear').click();
  await page.waitForTimeout(300);
  if ((await cornerAlpha()) !== 0) throw new Error('clear card should have a transparent background');
  await shot('2d-story-clear');
  await page.getByTestId('story-style-paper').click();
  await page.waitForTimeout(300);
  await shot('2e-story-paper');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  step('share card: five styles; Clear exports see-through');
  await page.getByTestId('reveal-done').click();
  await page.getByTestId('stamp-collect').waitFor();
  await page.waitForTimeout(1400);
  if ((await page.getByTestId('collected-stamp').count()) !== 2) throw new Error('expected 2 stamps dropping into the collection');
  await shot('2c-stamps-collected');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  step('leaving the reveal drops the 2 new stamps into the collection');
  await page.getByTestId('flight-status').filter({ hasText: 'Scored' }).first().waitFor({ timeout: 10000 });
  if ((await page.getByTestId('flight-hexes').first().textContent()) !== '72' || (await page.getByTestId('flight-new-airports').first().textContent()) !== '2') throw new Error('flight card should show 72 hexes and 2 new airports');
  await shot('2-flights');
  step('the worker scored it: 72 hexes, 2 new airports');
  // Replaying from the list plays through to the end without skipping.
  await page.getByTestId('watch-flight').first().click();
  await page.getByTestId('reveal-skip').waitFor();
  await page.getByTestId('stamp-drop').waitFor({ timeout: 15000 });
  // The stamp's shadow must follow the round stamp, never draw a square box around it.
  const stampBox = await page.getByTestId('stamp-drop').evaluate((el: Element) => { const s = getComputedStyle(el.firstElementChild as Element); return { r: parseFloat(s.borderRadius), bg: s.backgroundColor }; });
  if (!(stampBox.r >= 80) || stampBox.bg !== 'rgba(0, 0, 0, 0)') throw new Error(`stamp drop should be round with no box: ${JSON.stringify(stampBox)}`);
  await page.getByTestId('reveal-done').waitFor({ timeout: 20000 });
  await page.getByText('Your map: 72 hexes · 2 airports').waitFor();
  await page.getByTestId('reveal-done').click();
  await page.getByTestId('watch-flight').first().waitFor();
  if (await page.getByTestId('stamp-collect').count()) throw new Error('a replay should not collect the stamps again');
  step('replay from the flights list plays to the end, with a stamp drop at each new airport');

  await tab('My map');
  // Just the map on My map: the explorer level moved to Profile.
  await page.locator('[data-hex-count="72"]').first().waitFor({ state: 'attached' });
  if (await page.getByTestId('hex-total').count()) throw new Error('no card on the personal map once it has hexes');
  await page.waitForTimeout(1500);
  if (process.env.DEBUG_MAP) console.log(await page.evaluate(() => { const d = document.querySelector('[data-hex-count]') as HTMLElement; const c = d?.querySelector('canvas'); return JSON.stringify({ count: d?.dataset.hexCount, w: d?.clientWidth, h: d?.clientHeight, cw: c?.width, ch: c?.height }); }));
  await shot('3-map');
  step('personal map shows 72 hexes');
  // Opened at about zoom 7: regions are round dots and names wait until you zoom in.
  if (await page.getByTestId('region-label').count()) throw new Error('region names should wait until the map is zoomed in');
  for (let i = 0; i < 4; i++) { await page.mouse.move(200, 420); await page.mouse.wheel(0, -500); await page.waitForTimeout(250); }
  // Zooming in pushes Crossfield down towards the menu button, so drag the map up a little.
  await page.mouse.move(200, 520); await page.mouse.down(); await page.mouse.move(200, 420, { steps: 8 }); await page.mouse.move(200, 320, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(1500);
  await shot('3a-names');
  const labels = await page.getByTestId('region-label').count();
  const zoomNow = Number(await page.locator('[data-zoom]').first().getAttribute('data-zoom'));
  if (!(zoomNow >= 8.5)) throw new Error(`zoomed in for names, at ${zoomNow}`);
  // Only regions in or near the view get a name, so hundreds of regions stay quick.
  if (labels < 1 || labels > 151 || labels >= gameConfig.regions.areas.length) throw new Error(`expected some region labels near the view, not all ${gameConfig.regions.areas.length}: ${labels}`);
  await page.getByRole('button', { name: 'Crossfield region', exact: true }).click();
  await page.getByTestId('region-name').filter({ hasText: 'Crossfield' }).waitFor();
  const mineText = (await page.getByTestId('region-mine').textContent()) ?? '';
  const m = /You've flown (\d+) of its (\d+) hexes/.exec(mineText);
  if (!m || Number(m[1]) < 1 || Number(m[2]) < 60) throw new Error(`region card: ${mineText}`);
  await page.waitForTimeout(1000);
  await shot('3b-region');
  await page.getByRole('button', { name: 'Close region', exact: true }).click();
  await page.getByTestId('region-card').waitFor({ state: 'detached' });
  // Zoomed in, the faint hex grid fades in under the flown hexes.
  for (let i = 0; i < 4; i++) { await page.mouse.move(200, 420); await page.mouse.wheel(0, -500); await page.waitForTimeout(250); }
  await page.waitForTimeout(1500);
  await shot('3c-grid');
  // Zoomed out, regions are small round dots and no names show (Morgan: names cluttered fast).
  for (let i = 0; i < 9; i++) { await page.mouse.move(200, 420); await page.mouse.wheel(0, 600); await page.waitForTimeout(250); }
  await page.waitForTimeout(1500);
  const farLabels = await page.getByTestId('region-label').count();
  if (farLabels) throw new Error(`no region names zoomed out, saw ${farLabels}`);
  await shot('3d-zoomed-out');
  step(`regions: ${labels} separate areas with borders; tapped Crossfield: flown ${m[1]} of its ${m[2]} hexes`);

  await tab('Profile');
  await page.getByTestId('lifetime-stats').getByText('72', { exact: true }).waitFor();
  await page.getByTestId('explorer-level').getByText('18 new hexes to level 4').waitFor();
  // A short bio, filtered like names.
  await page.getByTestId('bio').click();
  await page.getByTestId('bio-input').fill('Sh1t landings only');
  await page.getByTestId('bio-save').click();
  await page.getByText(/bio isn't allowed/).waitFor({ timeout: 10000 });
  await page.getByTestId('bio-input').fill('Weekend flyer out of Springbank.');
  await page.getByTestId('bio-save').click();
  await page.getByTestId('bio').filter({ hasText: 'Weekend flyer out of Springbank.' }).waitFor();
  // The name is edited right here too, without going to Settings.
  await page.getByTestId('profile-name').click();
  await page.getByTestId('name-input').fill('E2E Captain');
  await page.getByTestId('name-save').click();
  await page.getByTestId('profile-name').filter({ hasText: 'E2E Captain' }).waitFor();
  await page.getByTestId('profile-name').click();
  await page.getByTestId('name-input').fill('E2E Pilot');
  await page.getByTestId('name-save').click();
  await page.getByTestId('profile-name').filter({ hasText: 'E2E Pilot' }).waitFor();
  await page.getByTestId('lifetime-stats').getByText('day flown').waitFor();
  await page.getByTestId('milestones-count').waitFor();
  // Titles come with explorer levels, a new one every 5: at level 3 even the first is still locked.
  await page.getByTestId('next-title').filter({ hasText: 'Aviator at level 5' }).waitFor();
  await page.getByTestId('title-aviator').waitFor();
  for (const t of ['aviator', 'captain']) if (!(await page.getByTestId(`title-${t}`).getAttribute('aria-disabled'))) throw new Error(`${t} should be locked at level 3`);
  // The banner is edited in its own pop-up: a preview on top, designs and colours under it, saved together.
  await page.getByTestId('edit-banner').click();
  await page.getByTestId('banner-editor').waitFor();
  await page.getByTestId('banner-design-bronze-wings').click();
  await page.getByTestId('banner-colour-colour-sunrise').click();
  if (!(await page.getByTestId('banner-colour-colour-royal').getAttribute('aria-disabled'))) throw new Error('Royal should be locked after one flight');
  if (!(await page.getByTestId('banner-design-gold-wings').getAttribute('aria-disabled'))) throw new Error('Gold wings should be locked after one flight');
  await page.waitForTimeout(500);
  await shot('4a0-banner-editor');
  // Under one colour, the three wings still differ (metal, feathers, a star on gold).
  await page.getByTestId('banner-design-silver-wings').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('4a1-banner-wings');
  await page.getByTestId('banner-save').click();
  await page.getByTestId('banner-editor').waitFor({ state: 'detached' });
  await page.getByTestId('edit-banner').click();
  for (const id of ['banner-design-bronze-wings', 'banner-colour-colour-sunrise']) {
    await page.locator(`[data-testid="${id}"][aria-selected="true"]`).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`${id} should be worn`); });
  }
  await page.getByTestId('banner-editor-close').click();
  await page.getByTestId('banner-editor').waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  await page.getByTestId('profile-banner').scrollIntoViewIfNeeded();
  await shot('4a-profile');
  await page.getByTestId('milestones').scrollIntoViewIfNeeded();
  await shot('4b-milestones');
  // Every earned achievement has its own share button; locked ones don't.
  const shares = await page.getByTestId('milestone-share').count();
  if (shares < 1) throw new Error('earned achievements should each have a share button');
  await page.getByTestId('milestone-share').first().click();
  await page.getByTestId('story-card').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).filter({ visible: true }).first().click();
  step(`profile: bio (filtered), lifetime totals, milestones (${shares} shareable), titles locked until level 5; banner editor wore Bronze wings in Sunrise`);
  await page.getByTestId('open-passport').click();
  await page.getByText('2 airports collected').waitFor();
  if ((await page.getByTestId('stamp').count()) !== 2) throw new Error('passport should show 2 stamps');
  await page.getByText('Red Deer Regional Airport').last().waitFor();
  await shot('4-airports');
  await page.getByTestId('sheet-veil').click({ position: { x: 200, y: 20 } }); // tapping the blur goes back
  await SHEETS.first().waitFor({ state: 'detached' });
  await page.getByTestId('lifetime-stats').waitFor();
  step('airport stamps (passport, from Profile): CYBW and CYQF');

  // Coins: daily rewards, weekly challenges, the shop and wearing what you bought.
  await db.query(`insert into public.game_settings (key, value) values ('challenges_any_week', 'true') on conflict (key) do update set value = 'true'`);
  const meId = (await db.query<{ id: string }>('select id from auth.users where email = $1', [email])).rows[0]!.id;
  await tab('My map');
  await page.getByTestId('map-menu-dot').waitFor();
  await openMenu();
  await page.waitForTimeout(600);
  await shot('12c-map-menu');
  await page.getByTestId('menu-challenges').click();
  await page.getByTestId('challenge').nth(2).waitFor();
  await page.getByTestId('challenge-view').getByRole('button', { name: 'Daily rewards', exact: true }).click();
  await page.getByTestId('open-gift').click();
  await page.getByTestId('gift-opened').waitFor();
  await page.getByTestId('map-menu-dot').waitFor({ state: 'detached' });
  if ((await page.getByTestId('coin-amount').textContent()) !== '5') throw new Error(`gift should pay 5 coins: ${await page.getByTestId('coin-amount').textContent()}`);
  await page.waitForTimeout(500);
  await shot('13-gift-box');
  step('daily rewards: a dot on the map menu button until collected; day 1 paid 5 coins; once a day');

  await db.query(`update public.pilot_challenges set template = case slot when 1 then 'flights-1' when 2 then 'airports-2' else 'crew-1' end where pilot = $1`, [meId]);
  await page.getByTestId('challenge-view').getByRole('button', { name: 'Weekly', exact: true }).click();
  await page.getByTestId('collect-1').click();
  await page.getByTestId('coin-amount').filter({ hasText: /^25$/ }).waitFor();
  await page.getByTestId('collect-2').click();
  await page.getByTestId('coin-amount').filter({ hasText: /^55$/ }).waitFor();
  await page.getByTestId('swap-3').click();
  await page.getByRole('button', { name: 'Swap (40 coins)', exact: true }).waitFor();
  await page.waitForTimeout(400);
  await shot('14-challenges');
  step('challenges: collected two (20 + 30 coins), first swap free, the next costs 40');

  await db.query(`insert into public.coin_ledger (pilot, amount, reason, ref) values ($1, 1000, 'gift', 'e2e-topup')`, [meId]);
  // While we test (the default for now), coins are off: a one-time notice,
  // then every item free, and the emblem editor has nothing locked.
  const shopTesting = (on: boolean) => db.query(`insert into public.game_settings (key, value) values ('shop_open_for_testing', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(on)]);
  await shopTesting(true);
  await tab('Shop');
  await page.getByTestId('shop-testing-notice').waitFor({ timeout: 10000 });
  await shot('15a-shop-testing-notice');
  await page.getByTestId('shop-testing-ok').click();
  await page.getByTestId('shop-testing-notice').waitFor({ state: 'detached' });
  await page.getByTestId('shop-free').nth(SHOP_ITEMS.length - 1).waitFor();
  if (await page.getByTestId('coin-packs').count()) throw new Error('no coin packs while coins are off');
  await shot('15b-shop-testing');
  await page.getByTestId('shop-wear').click();
  await page.getByTestId('emblem-save').waitFor();
  // Every aircraft, shop ones included, is a choice (and none is locked).
  await page.waitForFunction(`document.querySelectorAll('[aria-label$=" symbol"]').length >= ${EMBLEM_GLYPHS.length + SHOP_ITEMS.filter((i) => i.kind === 'glyph').length}`, undefined, { timeout: 10000 });
  if (await page.locator('[data-testid^="locked-"]').count()) throw new Error('nothing should be locked while we test');
  await page.getByTestId('emblem-save').click();
  await page.getByTestId('emblem-save').waitFor({ state: 'detached' });
  await tab('Challenges');
  await tab('Shop');
  await page.getByTestId('shop-free').first().waitFor();
  if (await page.getByTestId('shop-testing-notice').count()) throw new Error('the testing notice shows once');
  step('shop while testing: notice once with OK, every item free, nothing locked in the emblem editor');

  // With the switch off, the coin shop is back.
  await shopTesting(false);
  await tab('Challenges');
  await tab('Shop');
  await page.getByTestId('shop-item').nth(5).waitFor();
  await page.getByTestId('coin-packs').waitFor();
  if ((await page.getByTestId('coin-pack').count()) !== 3) throw new Error('shop should offer coin packs');
  await page.getByTestId('coin-amount').filter({ hasText: /^1,?055$/, visible: true }).first().waitFor();
  const buyId = (await page.locator('[data-testid^="buy-glyph-"]').first().getAttribute('data-testid'))!.slice(4);
  const bought = SHOP_ITEMS.find((i) => i.id === buyId)!;
  await page.waitForTimeout(400);
  await shot('15-shop');
  await page.getByTestId(`buy-${buyId}`).click();
  await page.getByTestId('shop-bought').waitFor();
  if ((await page.getByTestId('shop-owned').count()) < 1) throw new Error('bought item should show as owned');
  await page.getByTestId('shop-wear').click();
  // Aircraft not owned yet show as a preview with their price; the bought one has moved up into the choices.
  await page.getByTestId('locked-aircraft').waitFor();
  if (await page.getByTestId(`locked-${bought.value}`).count()) throw new Error('a bought aircraft should no longer show as locked');
  if ((await page.locator('[data-testid^="locked-"]').count()) < 10) throw new Error('the editor should preview the shop aircraft');
  await page.getByRole('button', { name: `${bought.label} symbol`, exact: true }).click();
  await page.getByTestId('emblem-save').click();
  await page.getByTestId('lifetime-stats').or(page.getByTestId('coin-balance')).first().waitFor();
  // The page behind the editor can already show coin-balance, so wait for the save itself.
  let worn = { glyph: '' } as { glyph: string };
  for (let i = 0; i < 40 && worn.glyph !== bought.value; i++) {
    worn = (await db.query<{ emblem: { glyph: string } }>('select emblem from public.profiles where id = $1', [meId])).rows[0]!.emblem ?? worn;
    if (worn.glyph !== bought.value) await page.waitForTimeout(250);
  }
  if (worn.glyph !== bought.value) throw new Error(`emblem should now use ${bought.value}: ${JSON.stringify(worn)}`);
  step(`shop tab: six items today and coin packs; bought the ${bought.label} for ${bought.price} coins and wore it`);

  // Coming back from the emblem screen, the app can still be settling (CI has
  // shown it back on My map): retry until the Leaderboards screen is up.
  for (let i = 0; ; i++) {
    await tab('Leaders');
    if (await page.getByTestId('board-kind').filter({ visible: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)) break;
    if (i === 2) throw new Error('Leaderboards tab did not open');
  }
  // The sample flight is from November 2026, so it shows on the all-time boards.
  await pickFilter('board-time', 'All time');
  // The new-hexes board depends only on this pilot (hexes held can go to an
  // earlier pilot on a reused local database, where ties go to whoever was first).
  await pickFilter('board-category', 'New hexes');
  await page.getByText('E2E Pilot (you)').first().waitFor({ timeout: 20000 }).catch(async (e) => {
    // Say what the board showed instead, so a CI failure can be read from the log.
    console.log('board showed:', (await page.locator('body').innerText()).slice(0, 1500));
    throw e;
  });
  await shot('5-boards');
  step('on the all-time new-hexes board for the home airport');

  // Ranked is won by hex-days held (by flight time); clubs have their own board; no hours board.
  await pickFilter('board-category', 'Hex-days held');
  await page.getByText('E2E Pilot (you)').first().waitFor({ timeout: 10000 });
  await pickFilter('board-category', 'Days flown');
  await page.getByTestId('board-period').waitFor();
  await page.getByText('E2E Pilot (you)').first().waitFor({ timeout: 10000 });
  await page.getByTestId('board-category').click();
  await page.getByTestId('board-category-sheet').waitFor();
  await page.waitForTimeout(500);
  await shot('5b-board-sheet');
  if (await page.getByTestId('board-category-sheet').getByRole('button', { name: /hours/i }).count()) throw new Error('there must be no hours board');
  await page.getByTestId('board-category-sheet').getByRole('button', { name: 'Days flown', exact: true }).click();
  await page.getByTestId('board-category-sheet').waitFor({ state: 'detached' });
  // A wide window (tablet, desktop web): the same pills and sheet.
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForTimeout(500);
  await shot('5c-boards-wide');
  await pickFilter('board-time', 'This month');
  await page.getByTestId('board-time').filter({ hasText: 'This month' }).waitFor();
  await page.setViewportSize({ width: 400, height: 820 });
  await page.waitForTimeout(500);
  await page.getByTestId('board-kind').getByRole('button', { name: 'Club', exact: true }).click();
  await pickFilter('board-category', 'Hexes held');
  await page.getByTestId('board-category').filter({ hasText: 'Hexes held' }).waitFor();
  step('hex-days and days-flown boards list us; club boards open; no hours board');

  // Three maps: the ranked map shows this month's owners.
  await tab('My map');
  await page.getByTestId('map-mode').getByRole('button', { name: 'Ranked', exact: true }).click();
  for (let i = 0; i < 24 && (await page.getByTestId('map-season').textContent()) !== '2026-11'; i++) {
    await page.getByRole('button', { name: 'Previous month', exact: true }).click();
    await page.waitForTimeout(200);
  }
  await page.getByText(/You own 72 of \d+ hexes/).waitFor({ timeout: 10000 });
  await shot('5b-ranked-map');
  await page.getByTestId('map-mode').getByRole('button', { name: 'Club', exact: true }).click();
  await page.getByText(/club hexes|No club hexes/).first().waitFor();
  await page.getByTestId('map-mode').getByRole('button', { name: 'Personal', exact: true }).click();
  await page.getByTestId('hex-total').waitFor({ state: 'detached' });
  step('map toggle: ranked shows our 72 hexes owned, club and personal switch');

  // My hexes (from Profile): this month is empty; November holds the 72 from the flight.
  await tab('Profile');
  await page.getByTestId('open-my-hexes').click();
  await page.getByTestId('stat-held').waitFor({ timeout: 10000 });
  await page.getByTestId('month-prev').click();
  await page.getByTestId('month-name').filter({ hasText: 'November 2026' }).waitFor();
  await page.getByTestId('stat-held').filter({ hasText: '72' }).waitFor({ timeout: 10000 });
  await page.getByTestId('stat-place').filter({ hasText: '#' }).waitFor();
  if (!(await page.getByTestId('recent-gained').count())) throw new Error('My hexes should list hexes gained');
  await page.getByRole('button', { name: /^Nov \d+: [1-9]/ }).first().click();
  await page.getByTestId('day-readout').filter({ hasText: /hex-days, \d+ held at day end/ }).waitFor();
  await shot('11b-my-hexes');
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('lifetime-stats').filter({ visible: true }).first().waitFor();
  step('my hexes: 72 held in November, place on the board, gains listed, tap a day to read it');

  // Start a club: we get a code, and membership counts from next Monday.
  await tab('Profile');
  const clubName = `E2E Club ${Date.now() % 100000}`;
  // The tab can still be settling when it opens; type again until the app has the name.
  const clubField = page.getByLabel('Or start a club: name');
  for (let i = 0; i < 5 && !(await page.getByTestId('create-club').isEnabled()); i++) {
    await page.waitForTimeout(500);
    await clubField.fill('');
    await clubField.pressSequentially(clubName);
  }
  await page.getByTestId('create-club').click();
  await page.getByTestId('club-name').getByText(clubName).waitFor({ timeout: 10000 });
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test((await page.getByTestId('club-code').textContent()) ?? '')) throw new Error('no club code shown');
  await page.getByText(/counts from \d{4}-\d{2}-\d{2}/).waitFor();
  await shot('5c-club');
  await tab('My map');
  await page.getByTestId('map-mode').getByRole('button', { name: 'Club', exact: true }).click();
  await page.getByTestId('map-hint').getByText(/membership counts from \d{4}-\d{2}-\d{2}/).waitFor({ timeout: 10000 });
  await page.getByTestId('map-mode').getByRole('button', { name: 'Personal', exact: true }).click();
  step('started a club: code shown, membership counts from next Monday');

  // Shared flight: another pilot uploaded circuits and gives us the crew code.
  const other = makeEnv(cfg);
  const bee = await other.newPilot();
  await bee.client.from('profiles').update({ display_name: 'Bee Instructor' }).eq('id', bee.id);
  const beeFlight = await other.upload(bee, 'cybw-circuits.gpx');
  await runUntilEmpty(deps);
  const { data: crewCode, error: codeErr } = await bee.client.rpc('create_crew_invite', { p_flight: beeFlight.flightId });
  if (codeErr) throw codeErr;
  await tab('Flights');
  await page.getByTestId('watch-flight').first().waitFor();
  await page.waitForTimeout(500);
  // Typed like a person would (lower case and all); the app tidies it.
  await page.getByLabel('Crew code').pressSequentially(String(crewCode).toLowerCase());
  await page.getByTestId('join-crew').click();
  await page.getByTestId('reveal-skip').waitFor({ timeout: 20000 });
  await page.getByTestId('reveal-skip').click();
  await page.getByText(/Your map: 79 hexes/).waitFor();
  // Only what wasn't on our map already counts as new: 7 hexes, and CYBW was already stamped.
  if ((await page.getByTestId('reveal-new').textContent()) !== '7') throw new Error(`crew reveal new hexes: ${await page.getByTestId('reveal-new').textContent()}`);
  if ((await page.getByTestId('reveal-airports').textContent()) !== '0') throw new Error('crew reveal should have no new airports');
  await shot('6-crew-reveal');
  await page.getByTestId('reveal-done').click();
  await page.getByText("Crew on Bee Instructor's flight", { exact: false }).waitFor();
  await runUntilEmpty(deps);
  // Our own flight offers a code to give a crew member.
  await page.getByTestId('add-crew').first().click();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test((await page.getByTestId('crew-code').textContent()) ?? '')) throw new Error('no crew code shown');
  await shot('7-flights-crew');
  await other.db.end();
  step('shared flight: joined with a crew code, reveal played, both flights listed, own flight offers a code');

  // Safety (App Store 1.2): offensive names are refused; another pilot can be reported and blocked.
  await openSettings();
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'E2E Pilot'));
  await page.waitForTimeout(500); // let the other profile requests land before typing
  await page.getByLabel('Display name', { exact: true }).fill('Sh1t Pilot');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText(/isn't allowed on Aviant/).waitFor({ timeout: 10000 });
  await page.getByLabel('Display name', { exact: true }).fill('E2E Pilot');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await db.query('update public.profiles set competitive_opt_in = true, home_airport = $2 where id = $1', [bee.id, apt]);
  await runUntilEmpty(deps);
  await tab('Leaders');
  await page.getByTestId('board-kind').getByRole('button', { name: 'Ranked', exact: true }).click();
  await pickFilter('board-time', 'All time');
  await pickFilter('board-category', 'New hexes');
  await page.getByText('Bee Instructor', { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Bee Instructor: report or block' }).click();
  await page.getByTestId('report-name').click();
  await page.getByTestId('pilot-actions-done').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const reported = (await db.query<{ n: number }>(`select count(*)::int as n from public.reports where target_pilot = $1 and reason = 'name'`, [bee.id])).rows[0]!.n;
  if (reported !== 1) throw new Error(`report not stored: ${reported}`);
  await page.getByRole('button', { name: 'Bee Instructor: report or block' }).click();
  await page.getByTestId('block-pilot').click();
  await page.getByTestId('pilot-actions-done').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByText('Bee Instructor', { exact: true }).waitFor({ state: 'detached', timeout: 10000 });
  await openSettings();
  await page.getByTestId('blocked-pilots').getByText('Bee Instructor').waitFor({ timeout: 10000 });
  await page.getByTestId('blocked-pilots').getByRole('button', { name: 'Unblock', exact: true }).click();
  await page.getByTestId('blocked-pilots').waitFor({ state: 'detached', timeout: 10000 });
  await tab('Flights'); // leave Profile so it reloads next time
  step('safety: offensive name refused; reported and blocked another pilot, then unblocked');

  // Find pilots: private until they opt in; then search, profile, follow, Following board.
  await tab('Leaders');
  await page.getByTestId('find-pilots').click();
  await page.getByTestId('pilot-search').fill('Bee Instr');
  await page.getByText(/No pilots found/).waitFor({ timeout: 10000 });
  await db.query('update public.profiles set discoverable = true where id = $1', [bee.id]);
  await page.getByTestId('pilot-search').fill('Bee Instru');
  await page.getByRole('button', { name: 'Bee Instructor profile', exact: true }).click();
  await page.getByTestId('public-name').filter({ hasText: 'Bee Instructor' }).waitFor();
  // Bee's account is private (the default): following asks first, and Bee approves.
  await page.getByTestId('follow').filter({ hasText: 'Ask to follow' }).click();
  await page.getByTestId('cancel-request').waitFor();
  await page.getByTestId('private-posts').waitFor();
  const meSeed = createHash('md5').update(meId).digest('hex');
  // The button changes at once and the server catches up: wait for the stored request.
  for (let i = 0; i < 50 && !(await db.query('select 1 from public.follow_requests where requester = $1 and target = $2', [meId, bee.id])).rowCount; i++) await page.waitForTimeout(100);
  const approved = await bee.client.rpc('answer_follow_request', { p_seed: meSeed, p_accept: true });
  if (approved.error) throw approved.error;
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Bee Instructor profile', exact: true }).first().click();
  await page.getByTestId('count-followers').filter({ hasText: '1follower' }).waitFor();
  await page.getByTestId('mutuals').filter({ hasText: 'No mutual followers' }).waitFor();
  await page.getByTestId('unfollow').waitFor();
  const pub = await page.getByTestId('public-totals').textContent();
  if (/C-G|CYBW|CYQF/.test(pub ?? '')) throw new Error(`public profile leaked private details: ${pub}`);
  await shot('16-public-profile');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByTestId('following').getByText('Bee Instructor').waitFor();
  await shot('17-find-pilots');
  await closeSheets();
  await pickFilter('board-scope', 'Following');
  await page.getByText('Bee Instructor', { exact: true }).waitFor({ timeout: 10000 });
  step('find pilots: hidden until they opt in; searched, opened the public profile (no private details), followed; Following board');

  // Flight posts: Bee posts a flight with a photo; we follow Bee, so it shows in our feed; we report it.
  // Then we post our own flight with a photo picked in the browser (shrunk to JPEG on the way), open it and delete it.
  const skyJpeg = async (w: number, h: number, hue: number) => Buffer.from(await page.evaluate(([w, h, hue]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!; const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, `hsl(${hue},80%,55%)`); grad.addColorStop(0.7, `hsl(${hue + 20},70%,80%)`); grad.addColorStop(1, '#7a8f5a');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(w * 0.3, h * 0.3, w * 0.12, h * 0.05, 0, 0, 7); g.fill();
    g.fillStyle = '#4b5a3a'; g.beginPath(); g.moveTo(0, h * 0.78); g.lineTo(w * 0.35, h * 0.55); g.lineTo(w * 0.6, h * 0.72); g.lineTo(w * 0.85, h * 0.5); g.lineTo(w, h * 0.7); g.lineTo(w, h); g.lineTo(0, h); g.fill();
    return c.toDataURL('image/jpeg', 0.85).split(',')[1]!;
  }, [w, h, hue] as const), 'base64');
  const beePost = (await bee.client.rpc('create_post', { p_flight: beeFlight.flightId, p_caption: 'Circuits at Springbank before the snow. Crosswind practice paid off.', p_show_map: true, p_photos: 1 })).data as string;
  if (!beePost) throw new Error('Bee could not create a post');
  const beeUp = await bee.client.storage.from('post-photos').upload(`${beePost}/0.jpg`, await skyJpeg(1440, 1080, 205), { contentType: 'image/jpeg' });
  if (beeUp.error) throw beeUp.error;
  const beePub = await bee.client.rpc('publish_post', { p_post: beePost, p_sizes: [{ w: 1440, h: 1080 }] });
  if (beePub.error) throw beePub.error;
  await tab('Feed');
  await page.getByTestId('post-caption').filter({ hasText: 'Crosswind practice' }).waitFor({ timeout: 15000 });
  await page.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.src.includes('/post-photos/') && i.naturalWidth > 0), null, { timeout: 15000 });
  await page.getByTestId('post-route').filter({ hasText: 'CYBW' }).first().waitFor();
  await page.waitForTimeout(400);
  await shot('18-feed');
  await page.getByTestId('post-menu').first().click();
  await page.getByTestId('report-post').click();
  await page.getByTestId('post-actions-done').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const postReports = (await db.query<{ n: number }>(`select count(*)::int as n from public.reports where target_post = $1 and reason = 'post'`, [beePost])).rows[0]!.n;
  if (postReports !== 1) throw new Error(`post report not stored: ${postReports}`);
  // Like (at once), then comment from the post's comment section, then the share sheet.
  await page.getByTestId('post-like').first().click();
  await page.getByTestId('post-likes').filter({ hasText: '1' }).first().waitFor({ timeout: 5000 });
  for (let i = 0; i < 20 && !(await db.query('select 1 from public.post_likes where post_id = $1', [beePost])).rowCount; i++) await page.waitForTimeout(250);
  if (!(await db.query('select 1 from public.post_likes where post_id = $1', [beePost])).rowCount) throw new Error('like not stored');
  await page.getByTestId('post-comment').first().click();
  await page.getByTestId('comments').waitFor({ timeout: 15000 });
  await page.getByTestId('comment-input').fill('Lovely light on the foothills.');
  await page.getByTestId('comment-send').click();
  await page.getByTestId('comment-body').filter({ hasText: 'Lovely light' }).waitFor({ timeout: 10000 });
  await page.getByTestId('post-comments').filter({ hasText: '1', visible: true }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await shot('20b-comments');
  await page.getByTestId('post-share-button').filter({ visible: true }).first().click();
  await page.getByTestId('post-share').waitFor();
  await page.getByTestId('share-out').waitFor();
  await page.waitForTimeout(500);
  await shot('20c-share');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();

  // Our own post is written in the reveal (Morgan): Add photos and Add caption above Share, then Post and finish.
  await tab('Flights');
  await page.getByTestId('watch-flight').first().click();
  await page.getByTestId('reveal-skip').click();
  await page.getByTestId('reveal-done').waitFor({ timeout: 20000 });
  const photoChooser = page.waitForEvent('filechooser');
  await page.getByTestId('reveal-add-photos').click();
  await (await photoChooser).setFiles([{ name: 'downwind.jpg', mimeType: 'image/jpeg', buffer: await skyJpeg(3000, 2000, 30) }, { name: 'ramp.jpg', mimeType: 'image/jpeg', buffer: await skyJpeg(1200, 1600, 260) }]);
  await page.getByTestId('compose-photo').nth(1).waitFor({ timeout: 15000 });
  await page.getByTestId('reveal-add-caption').click();
  await page.getByLabel('Caption').fill('First cross-country to Red Deer. Smooth air the whole way.');
  if (await page.getByTestId('reveal-done').count()) throw new Error('with a caption or photos, Done should become Post');
  await shot('19-reveal-post');
  await page.getByTestId('reveal-post').click();
  await page.getByTestId('watch-flight').first().waitFor({ timeout: 20000 });
  // Watching it again offers no second post.
  await page.getByTestId('watch-flight').first().click();
  await page.getByTestId('reveal-skip').click();
  await page.getByTestId('reveal-done').waitFor({ timeout: 20000 });
  if (await page.getByTestId('reveal-add-caption').count()) throw new Error('a flight with a post should not offer another');
  await page.getByTestId('reveal-done').click();
  // Feed filters: Mine shows only ours; Near me (home CYBW) shows routes near Springbank.
  await tab('Feed');
  await page.getByTestId('feed-filter').getByText('Mine', { exact: true }).click();
  await page.getByTestId('post-caption').filter({ hasText: 'First cross-country', visible: true }).first().waitFor({ timeout: 15000 });
  if (await page.getByTestId('post-caption').filter({ hasText: 'Crosswind practice', visible: true }).count()) throw new Error('Mine should show only our posts');
  await page.getByTestId('feed-filter').getByText('Near me', { exact: true }).click();
  await page.getByTestId('post-caption').filter({ hasText: 'Crosswind practice', visible: true }).first().waitFor({ timeout: 15000 });
  await shot('19b-feed-near');
  await page.getByTestId('feed-filter').getByText('Mine', { exact: true }).click();
  await page.getByRole('button', { name: 'Open post', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('post-map').waitFor({ timeout: 20000 });
  await page.getByTestId('post-caption').filter({ hasText: 'First cross-country', visible: true }).first().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('img')].filter((i) => i.src.includes('/post-photos/') && i.naturalWidth > 0).length >= 1, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  await shot('20-post');
  const myPost = new URL(page.url()).pathname.split('/').pop()!;
  // Shrunk on the phone: long side 1440 px, well under the 1 MB cap.
  const stored = (await db.query<{ name: string; size: number }>(`select name, (metadata->>'size')::int as size from storage.objects where bucket_id = 'post-photos' and name like $1 || '/%' order by name`, [myPost])).rows;
  if (stored.length !== 2 || stored.some((o) => o.size > 1_000_000)) throw new Error(`post photos not stored small: ${JSON.stringify(stored)}`);
  const sizes = (await db.query<{ s: { w: number; h: number }[] }>(`select photo_sizes as s from public.posts where id = $1`, [myPost])).rows[0]!.s;
  if (sizes[0]!.w !== 1440 || sizes[0]!.h !== 960 || sizes[1]!.h !== 1440) throw new Error(`photos not resized: ${JSON.stringify(sizes)}`);
  await page.getByTestId('post-menu').filter({ visible: true }).first().click();
  await page.getByTestId('delete-post').click();
  await page.getByTestId('confirm-delete-post').click();
  await page.getByTestId('feed').or(page.getByTestId('upload')).first().waitFor({ timeout: 10000 });
  await runUntilEmpty(deps);
  const leftFiles = (await db.query<{ n: number }>(`select count(*)::int as n from storage.objects where bucket_id = 'post-photos' and name like any ($1)`, [stored.map((o) => o.name)])).rows[0]!.n;
  if (leftFiles !== 0) throw new Error(`deleted post left ${leftFiles} photos`);
  step('posts: a followed pilot\'s post with photo in the feed, reported, liked and commented on, share sheet; posted our own flight with 2 photos (shrunk to 1440 px JPEG), opened it, deleted it and its photos');

  // Private account: Bee asks to follow us; we approve from the Feed. Now we follow each other, so we can message.
  await db.query('update public.profiles set discoverable = true where id = $1', [meId]);
  const asked = await bee.client.rpc('follow_pilot', { p_seed: meSeed });
  if (asked.data !== 'requested') throw new Error(`our account should be private by default: ${JSON.stringify(asked)}`);
  // The bell: a count on the Feed (and a dot on its tab), then the request approved right in Notifications.
  await tab('Flights');
  await tab('Feed');
  // Two: Bee approved our request earlier, and now asks to follow us.
  await page.getByTestId('bell-count').filter({ hasText: '2' }).first().waitFor({ timeout: 15000 });
  await page.getByTestId('open-notifications').click();
  await page.getByTestId('notification-follow_request').filter({ hasText: 'Bee Instructor' }).waitFor({ timeout: 10000 });
  await page.getByTestId('notification-follow_accepted').filter({ hasText: 'approved your follow request' }).waitFor();
  await shot('21-notifications');
  await page.getByTestId('notification-approve').click();
  await page.getByTestId('notification-done').filter({ hasText: 'Approved' }).waitFor({ timeout: 10000 });
  const beeFollows = async () => (await db.query<{ n: number }>('select count(*)::int as n from public.follows where follower = $1 and followee = $2', [bee.id, meId])).rows[0]!.n;
  for (let i = 0; i < 50 && (await beeFollows()) !== 1; i++) await page.waitForTimeout(100);
  if ((await beeFollows()) !== 1) throw new Error('approving from the bell should add the follow');
  if (await page.getByTestId('bell-count').count()) throw new Error('opening the bell should read it');
  // Bee shows their map on their profile; we follow Bee, so we see it.
  await db.query('update public.profiles set share_map = true where id = $1', [bee.id]);
  await page.getByRole('button', { name: 'Bee Instructor asked to follow you.', exact: true }).click();
  await page.getByTestId('count-following').filter({ hasText: '1following' }).waitFor({ timeout: 10000 });
  await page.getByTestId('pilot-map').waitFor({ timeout: 15000 });
  await page.getByTestId('pilot-map-count').filter({ hasText: /\d+ hexes · 1 airport/ }).waitFor();
  await page.getByTestId('pilot-map').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await shot('26-profile-map');
  await page.getByTestId('message-pilot').click();
  await page.getByTestId('message-input').fill('Nice crosswind work! Flying to Olds on Saturday?');
  await page.getByTestId('send-message').click();
  await page.getByTestId('my-message').filter({ hasText: 'Olds on Saturday' }).waitFor({ timeout: 10000 });
  // Opened by seed, the chat moves to its id.
  await page.waitForURL(/\/messages\/[0-9a-f-]{36}/, { timeout: 10000 });
  const beeConv = (await bee.client.rpc('open_direct', { p_seed: meSeed })).data as string;
  const beeSay = async (args: Record<string, unknown>) => { const r = await bee.client.rpc('send_message', { p_conv: beeConv, ...args }); if (r.error) throw r.error; return r.data as number; };
  // Receipts: Sent, Delivered once Bee's app has it, Seen once Bee opens the chat.
  await page.getByTestId('receipt').filter({ hasText: 'Sent' }).waitFor({ timeout: 10000 });
  await bee.client.rpc('messages_delivered');
  await page.getByTestId('receipt').filter({ hasText: 'Delivered' }).waitFor({ timeout: 15000 });
  await bee.client.rpc('conversation', { p_conv: beeConv });
  await page.getByTestId('receipt').filter({ hasText: 'Seen' }).waitFor({ timeout: 15000 });
  await beeSay({ p_body: 'Thanks! Yes, wheels up around 16Z if the ceiling lifts.' });
  // New messages arrive by polling every few seconds.
  await page.getByTestId('their-message').filter({ hasText: 'wheels up around 16Z' }).waitFor({ timeout: 15000 });
  await beeSay({ p_kind: 'sticker', p_sticker: 'see-you-there' });
  await page.getByRole('button', { name: /See you there sticker|: Sticker,/ }).first().waitFor({ timeout: 15000 });
  // React to Bee's message (hold on a phone, tap on the web).
  await page.getByTestId('their-message').filter({ hasText: 'wheels up around 16Z' }).click();
  await page.getByTestId('react-5').click();
  await page.getByTestId('reactions').filter({ hasText: '✈️' }).waitFor({ timeout: 10000 });
  // The reaction shows at once and the server catches up, so give the write a moment.
  const storedReaction = async () => (await db.query<{ e: string }>(`select r.emoji as e from public.message_reactions r join public.messages m on m.id = r.message_id where m.sender = $1 and r.pilot = $2`, [bee.id, meId])).rows[0]?.e;
  for (let i = 0; i < 50 && (await storedReaction()) !== '✈️'; i++) await page.waitForTimeout(100);
  if ((await storedReaction()) !== '✈️') throw new Error('reaction not stored');
  // A sticker and emoji from us.
  await page.getByTestId('chat-attach').click();
  await page.getByTestId('attach-sticker').click();
  await page.getByTestId('sticker-panel').waitFor();
  await shot('22b-stickers');
  await page.getByTestId('sticker-greaser').click();
  await page.getByTestId('my-message').filter({ has: page.locator('svg') }).last().waitFor({ timeout: 10000 });
  await page.getByTestId('chat-emoji').click();
  await page.getByRole('button', { name: 'Add 🛩️', exact: true }).click();
  await page.getByRole('button', { name: 'Add 🔥', exact: true }).click();
  await page.getByTestId('send-message').click();
  await page.getByTestId('my-message').filter({ hasText: '🛩️🔥' }).waitFor({ timeout: 10000 });
  // A photo: shrunk on the phone like post photos, stored under the chat's id.
  await page.getByTestId('chat-attach').click();
  const chatChooser = page.waitForEvent('filechooser');
  await page.getByTestId('attach-photo').click();
  await (await chatChooser).setFiles([{ name: 'ramp.jpg', mimeType: 'image/jpeg', buffer: await skyJpeg(2400, 1800, 190) }]);
  await page.getByTestId('chat-photo').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.src.includes('/message-photos/') && i.naturalWidth > 0), null, { timeout: 15000 });
  const chatPhoto = (await db.query<{ name: string; size: number }>(`select name, (metadata->>'size')::int as size from storage.objects where bucket_id = 'message-photos' and name like $1 || '/%'`, [beeConv])).rows;
  if (chatPhoto.length !== 1 || chatPhoto[0]!.size > 1_000_000) throw new Error(`chat photo not stored small: ${JSON.stringify(chatPhoto)}`);
  if ((await db.query<{ w: number }>(`select photo_w as w from public.messages where photo_path = $1`, [chatPhoto[0]!.name])).rows[0]!.w !== 1440) throw new Error('chat photo not resized');
  // Bee shares their post into the chat: it shows as a card, and opens the post.
  const shared = await bee.client.rpc('share_post', { p_conv: beeConv, p_post: beePost });
  if (shared.error) throw shared.error;
  await page.getByTestId('shared-post').waitFor({ timeout: 15000 });
  await page.getByTestId('shared-post').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot('22-conversation');
  await page.getByTestId('chat-photo').click();
  await page.getByTestId('photo-viewer').click();
  // Report one of Bee's messages.
  await page.getByTestId('their-message').filter({ hasText: 'wheels up around 16Z' }).click();
  await page.getByTestId('report-message-start').click();
  await page.getByTestId('report-message').click();
  await page.getByTestId('message-reported').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const msgReports = (await db.query<{ n: number }>(`select count(*)::int as n from public.reports r join public.messages m on m.id = r.target_message where r.reason = 'message' and m.sender = $1`, [bee.id])).rows[0]!.n;
  if (msgReports !== 1) throw new Error(`message report not stored: ${msgReports}`);
  // A nickname for Bee, only for us: it names the chat.
  await page.getByTestId('chat-info').click();
  await page.getByTestId('edit-nickname').click();
  await page.getByTestId('nickname-input').fill('Captain Bee');
  await page.getByTestId('save-nickname').click();
  await page.getByTestId('member').filter({ hasText: 'Captain Bee' }).waitFor({ timeout: 10000 });
  await shot('24-chat-info');
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('chat-title').filter({ hasText: 'Captain Bee' }).waitFor({ timeout: 10000 });
  if ((await bee.client.rpc('pilot_profile', { p_seed: meSeed })).data?.nickname) throw new Error('nicknames are private');
  // A second message from Bee shows as unread on the Feed's Messages button and in the list.
  await beeSay({ p_body: 'See you at the pumps.' });
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  await tab('Feed');
  await page.getByTestId('messages-dot').waitFor({ timeout: 15000 });
  // The bell has it too, until the conversation is opened.
  await page.getByTestId('open-notifications').click();
  await page.getByTestId('notification-message').filter({ hasText: 'See you at the pumps.' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  // Messages are on the map wheel too, with the unread dot.
  await tab('My map');
  await page.getByTestId('map-menu-dot').waitFor({ timeout: 15000 });
  await openMenu();
  await page.getByTestId('menu-messages').waitFor();
  const wheelLabel = await page.getByTestId('menu-messages').getAttribute('aria-label');
  if (!/unread/.test(wheelLabel ?? '')) throw new Error(`Messages on the wheel should show unread: ${wheelLabel}`);
  await page.getByTestId('menu-messages').click();
  await page.getByTestId('conversation').filter({ hasText: 'See you at the pumps.' }).getByTestId('unread-badge').waitFor({ timeout: 10000 });
  await page.getByTestId('conversation').filter({ hasText: 'Captain Bee' }).waitFor();
  await page.getByTestId('conversation').first().click();
  await page.getByTestId('their-message').filter({ hasText: 'See you at the pumps.' }).waitFor();
  if (await bee.client.rpc('unread_messages').then((r) => r.data) !== 0) throw new Error('Bee read everything we sent');
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();

  // A group chat with Bee and Cam (both friends: we follow each other).
  const cam = await other.newPilot();
  await cam.client.from('profiles').update({ display_name: 'Cam Mechanic', private_account: false }).eq('id', cam.id);
  await db.query('insert into public.follows (follower, followee) values ($1, $2), ($2, $1), ($3, $2), ($2, $3) on conflict do nothing', [meId, cam.id, bee.id]);
  await page.getByTestId('new-group').click();
  await page.getByTestId('group-title').fill('Olds fly-out');
  await page.getByTestId('group-friend').filter({ hasText: 'Captain Bee' }).click();
  await page.getByTestId('group-friend').filter({ hasText: 'Cam Mechanic' }).click();
  await page.getByTestId('create-group').click();
  await page.getByTestId('chat-title').filter({ hasText: 'Olds fly-out' }).waitFor({ timeout: 10000 });
  await page.getByTestId('message-input').fill('Saturday 16Z at the pumps?');
  await page.getByTestId('send-message').click();
  await page.getByTestId('my-message').filter({ hasText: 'Saturday 16Z' }).waitFor({ timeout: 10000 });
  const group = (await db.query<{ id: string }>(`select id from public.conversations where kind = 'group' and title = 'Olds fly-out' and created_by = $1`, [meId])).rows[0]!.id;
  await cam.client.rpc('conversation', { p_conv: group });
  await page.getByTestId('receipt').filter({ hasText: 'Seen by 1' }).waitFor({ timeout: 15000 });
  const camSay = await cam.client.rpc('send_message', { p_conv: group, p_body: 'In! I\'ll top up the tanks.' });
  if (camSay.error) throw camSay.error;
  await page.getByTestId('their-message').filter({ hasText: 'top up the tanks' }).waitFor({ timeout: 15000 });
  await shot('25-group');
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('conversation').filter({ hasText: 'Olds fly-out' }).waitFor({ timeout: 10000 });
  await shot('23-messages');
  // Bee unfollows: the direct chat stays, but nobody can write.
  await bee.client.rpc('follow_pilot', { p_seed: meSeed, p_follow: false });
  await page.getByTestId('conversation').filter({ hasText: 'Captain Bee' }).click();
  await page.getByTestId('cannot-message').filter({ hasText: 'Captain Bee needs to follow you back' }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  // Message shows on every profile; before you follow each other the chat says what's missing (Morgan).
  await db.query('update public.profiles set discoverable = true where id = $1', [cam.id]);
  await cam.client.rpc('follow_pilot', { p_seed: meSeed, p_follow: false });
  await db.query('delete from public.follows where follower = $1 and followee = $2', [meId, cam.id]);
  const camSeed = createHash('md5').update(cam.id).digest('hex');
  // The Back above can still be navigating in the app, which aborts a page load: wait, and try again if it does.
  await page.getByTestId('conversation').first().waitFor({ timeout: 10000 });
  for (let i = 0; ; i++) {
    try { await page.goto(`http://127.0.0.1:${PORT}/pilot/${camSeed}`); break; } catch (e) { if (i === 2) throw e; await page.waitForTimeout(500); }
  }
  await page.getByTestId('follow').waitFor({ timeout: 20000 });
  await page.getByTestId('message-pilot').click();
  await page.getByTestId('cannot-message').filter({ hasText: 'Follow Cam Mechanic, and once you follow each other' }).waitFor({ timeout: 15000 });
  if (await page.getByTestId('message-input').count()) throw new Error('no writing before a mutual follow');
  await page.getByRole('button', { name: 'Back', exact: true }).filter({ visible: true }).first().click();
  step('private accounts and chat: request approved from the bell; sent, delivered and seen; reaction, stickers, emoji, a shrunk photo; reported a message; a private nickname; unread dot; a group chat with seen by; Messages on the map wheel; a followed pilot\'s map on their profile; Message on every profile says which follow is missing; unfollowing stops writing');

  // Settings (from Profile): Auto follows the sun at the home airport; Dark applies at once and stays on Settings;
  // the app icon picker sets the icon used for Add to Home Screen.
  await db.query(`insert into public.airports (ident, name, type, country, lat, lon) values ($1, 'E2E Field', 'small_airport', 'CA', 51.1, -114.37) on conflict (ident) do nothing`, [apt]);
  await openSettings();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByTestId('auto-note').filter({ hasText: `at ${apt}` }).waitFor({ timeout: 10000 });
  await page.getByTestId('icon-note').waitFor();
  if ((await page.locator('[data-testid^="icon-"]').count()) < 8) throw new Error('app icon choices missing');
  // In a browser tab the pick sets the icon Add to Home Screen will use.
  await page.getByTestId('icon-sunset').click();
  const touch = await page.evaluate(() => document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'));
  if (touch !== '/icons/apple-touch-icon-sunset.png') throw new Error(`touch icon not switched: ${touch}`);
  // Safari takes a Home Screen web app's icon from the manifest when one is linked, so that switches too.
  const manifestHref = await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute('href'));
  if (manifestHref !== '/manifest-sunset.webmanifest') throw new Error(`manifest not switched: ${manifestHref}`);
  await page.getByTestId('icon-sky').click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.waitForTimeout(700);
  if (!page.url().includes('/settings')) throw new Error(`appearance change left Settings: ${page.url()}`);
  await shot('12b-settings-dark');
  const saved = await page.evaluate(() => localStorage.getItem('aviant.settings.v1') ?? '');
  if (!saved.includes('"appearance":"dark"')) throw new Error(`dark not saved: ${saved}`);
  await page.getByTestId('appearance').getByRole('button', { name: 'Auto', exact: true }).click();
  await page.waitForTimeout(500);
  // Language: French and Spanish switch the whole app in place; Auto follows the browser (English here).
  await page.getByTestId('language').getByRole('button', { name: 'Français', exact: true }).click();
  await page.getByText('Apparence', { exact: true }).waitFor({ timeout: 5000 });
  if (!page.url().includes('/settings')) throw new Error(`language change left Settings: ${page.url()}`);
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'fr-CA') throw new Error('html lang not fr-CA');
  await shot('12c-settings-french');
  await page.getByTestId('language').getByRole('button', { name: 'Español', exact: true }).click();
  await page.getByText('Apariencia', { exact: true }).waitFor({ timeout: 5000 });
  await page.locator('[role="tab"][aria-label="Vuelos"]').first().waitFor({ state: 'attached', timeout: 5000 });
  await shot('12d-settings-spanish');
  await page.getByTestId('language').getByRole('button', { name: 'Auto', exact: true }).click();
  await page.getByText('Appearance', { exact: true }).waitFor({ timeout: 5000 });
  if (!(await page.evaluate(() => localStorage.getItem('aviant.settings.v1') ?? '')).includes('"language":"system"')) throw new Error('language not saved');
  await tab('Flights');
  await page.locator('[role="tab"][aria-selected="true"]', { hasText: 'Flights' }).waitFor({ timeout: 5000 }).catch(() => { throw new Error('Flights tab should be selected in the glass bar'); });
  // Each flight has its own small share button.
  await page.getByTestId('flight-share').first().click();
  await page.getByTestId('story-card').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Close', exact: true }).filter({ visible: true }).first().click();
  step('settings from Profile: Auto follows the sun at the home airport, Dark applies in place, French and Spanish switch in place, app icon picker; glass tab bar marks the tab; each flight shares');

  // Reviewing held flights: the operator makes us a reviewer; we clear another pilot's held flight.
  const env2 = makeEnv(cfg);
  const heldPilot = await env2.newPilot();
  const held = await env2.upload(heldPilot, 'fabricated-straight-line.gpx');
  await runUntilEmpty(deps);
  await db.query('insert into public.reviewers (user_id) values ($1) on conflict do nothing', [meId]);
  await openSettings();
  await page.getByTestId('open-review').click({ timeout: 10000 });
  await page.getByTestId('review-count').getByText(/held flight/).waitFor({ timeout: 10000 });
  // Oldest first: decide until ours is cleared (a reused local database may hold older test flights).
  for (let i = 0; i < 50; i++) {
    const st = (await db.query<{ status: string }>('select status from public.flights where id = $1', [held.flightId])).rows[0]!.status;
    if (st === 'scored') break;
    const before = await page.getByTestId('review-count').textContent();
    await shot('8-review');
    await page.getByTestId('review-clear').click();
    await page.waitForFunction((b) => document.querySelector('[data-testid="review-count"]')?.textContent !== b, before);
  }
  await runUntilEmpty(deps);
  const cleared = (await db.query('select status, hold_cleared_by from public.flights where id = $1', [held.flightId])).rows[0];
  if (cleared.status !== 'scored' || cleared.hold_cleared_by !== 'review') throw new Error(`review didn't clear the flight: ${JSON.stringify(cleared)}`);
  await page.getByRole('button', { name: 'Close' }).click();
  await env2.db.end();
  step('reviewer cleared a held flight; it scores');

  // Deleting the account removes the pilot, their flights and their files.
  const uid = (await db.query<{ id: string }>('select id from auth.users where email = $1', [email])).rows[0]!.id;
  await openSettings();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Yes, delete my account and every flight' }).click();
  await page.getByTestId('sign-in').waitFor({ timeout: 20000 });
  await runUntilEmpty(deps);
  const left = (await db.query<{ users: number; flights: number; files: number }>(
    `select (select count(*)::int from auth.users where id = $1) as users,
            (select count(*)::int from public.flights where owner = $1) as flights,
            (select count(*)::int from storage.objects where bucket_id = 'tracks' and name like $2) as files`, [uid, `${uid}/%`])).rows[0]!;
  if (left.users || left.flights || left.files) throw new Error(`account not fully deleted: ${JSON.stringify(left)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('e2e-password-123');
  await page.getByTestId('sign-in').click();
  await page.getByText(/invalid/i).waitFor({ timeout: 10000 });
  step('deleted the account: pilot, flights and track files gone; can no longer sign in');

  if (errors.length) throw new Error(`Page errors:\n${errors.join('\n')}`);
  console.log('Web end-to-end check passed');
} catch (e) {
  if (process.env.FAIL_SHOT) await page.screenshot({ path: process.env.FAIL_SHOT }).catch(() => {});
  throw e;
} finally {
  await db.query(`delete from public.game_settings where key = 'challenges_any_week'`).catch(() => {});
  await db.query(`update public.game_settings set value = 'true' where key = 'shop_open_for_testing'`).catch(() => {});
  await browser.close();
  server.close();
  await db.end();
}
