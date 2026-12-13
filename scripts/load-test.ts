/**
 * Load test on the local database: many pilots, many flights, clubs, then
 * timings for the worker and for every screen's main query.
 *
 *   npm run db:start
 *   npx tsx scripts/load-test.ts            # 40 pilots x 12 flights
 *   PILOTS=80 FLIGHTS=20 npx tsx scripts/load-test.ts
 *
 * Flights are simulated (GPS noise included) between real airports near
 * Springbank over the last four weeks, so the 7-day and monthly boards fill.
 * It adds test pilots to your local database (emails load…@example.test);
 * `npm run try:reset` clears them. Nothing leaves this computer.
 */
import pg from 'pg';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { recomputeSeason, runOnce, supabaseStorage, type ProcessDeps } from '../packages/server/src/index.ts';
import { localSupabase } from '../packages/server/test/helpers.ts';
import { departure, landing, off } from './lib/airfield.ts';
import { mulberry32, simulate, toGpx, type Leg } from './lib/simulate.ts';

const PILOTS = Number(process.env.PILOTS ?? 40);
const FLIGHTS = Number(process.env.FLIGHTS ?? 12);
const cfg = localSupabase();
if (!cfg) { console.error('Start the local database first: npm run db:start'); process.exit(1); }

const db = new pg.Pool({ connectionString: cfg.dbUrl, max: 8 });
const storage = supabaseStorage(cfg.url, cfg.serviceKey);
const deps: ProcessDeps = { db, storage, allSeasonsOpen: true };
const rnd = mulberry32(Number(process.env.SEED ?? 7));
const DAY = 86_400_000;
const today = Math.floor(Date.now() / DAY) * DAY;
const season = new Date(today).toISOString().slice(0, 7);
const ms = (t0: number) => `${(performance.now() - t0).toFixed(0)} ms`;

// Real airports within ~110 km of Springbank, away from Calgary International.
const CYBW = { lat: 51.103982, lon: -114.369378 };
const airports = (await db.query<{ ident: string; lat: number; lon: number; elevation_ft: number }>(
  `select ident, lat, lon, coalesce(elevation_ft, 3500) as elevation_ft from public.airports
    where type in ('small_airport', 'medium_airport') and ident <> 'CYYC'
      and st_dwithin(geog, st_setsrid(st_makepoint($2, $1), 4326)::geography, 110000)
    order by ident`, [CYBW.lat, CYBW.lon])).rows.map((a) => ({ ident: a.ident, lat: a.lat, lon: a.lon, elevFt: a.elevation_ft }));
if (airports.length < 5) { console.error('Too few airports loaded; run npm run airports or the test fixture first.'); process.exit(1); }
console.log(`Season ${season}: ${PILOTS} pilots x ${FLIGHTS} flights, ${airports.length} airports to pick from`);

const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;

function flight(daysAgo: number, hour: number) {
  const a = pick(airports), b = pick(airports);
  const dep = departure(a);
  const via = off(a, (rnd() - 0.5) * 60, (rnd() - 0.5) * 60);
  const cruise = Math.max(a.elevFt, b.elevFt) + 2500 + Math.round(rnd() * 3000);
  const legs: Leg[] = [
    ...dep.legs,
    { to: via, altFt: cruise, speedKt: 95 + rnd() * 25 },
    { to: off(b, 6, -6), altFt: b.elevFt + 1200, speedKt: 100 },
    ...landing(b),
  ];
  const start = new Date(today - daysAgo * DAY + hour * 3_600_000).toISOString();
  return toGpx(simulate({ start: dep.start, startTime: start, legs, seed: Math.floor(rnd() * 1e9) }), `${a.ident}-${b.ident}`);
}

// 1. Pilots, opted in to the competitive maps; a third join one of three clubs.
let t = performance.now();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pilots: { id: string; client: SupabaseClient<any> }[] = [];
for (let i = 0; i < PILOTS; i++) {
  const email = `load${Date.now()}${i}@example.test`;
  const { data, error } = await storage.client.auth.admin.createUser({ email, password: 'test-password-123', email_confirm: true });
  if (error) throw error;
  const client = createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await client.auth.signInWithPassword({ email, password: 'test-password-123' });
  if (s.error) throw s.error;
  await db.query(`update public.profiles set display_name = $2, competitive_opt_in = true, home_airport = 'CYBW' where id = $1`, [data.user.id, `Load ${i}`]);
  pilots.push({ id: data.user.id, client });
}
await db.query(`insert into public.game_settings (key, value) values ('club_join_next_week', 'false') on conflict (key) do update set value = 'false'`).catch(() => {});
const clubIds: string[] = [];
const tag = String(Date.now() % 100000);
for (let c = 0; c < 3; c++) {
  const owner = pilots[c]!;
  const { data, error } = await owner.client.rpc('create_team', { p_name: `Load club ${tag} ${c}` });
  if (error) { console.log('clubs skipped:', error.message); break; }
  clubIds.push(String(data));
}
if (clubIds.length) {
  const codes = (await db.query<{ code: string }>(`select code from public.teams where name like $1 order by name`, [`Load club ${tag}%`])).rows.map((r) => r.code);
  for (let i = 3; i < PILOTS; i += 3) await pilots[i]!.client.rpc('join_team', { p_code: codes[i % codes.length] });
}
console.log(`pilots and clubs: ${ms(t)}`);

// 2. Uploads, like the app: storage, then submit_flight.
t = performance.now();
let uploaded = 0;
for (const p of pilots) {
  const days = new Set<number>();
  while (days.size < FLIGHTS) days.add(1 + Math.floor(rnd() * 27)); // days ago
  for (const day of days) {
    const path = `${p.id}/${crypto.randomUUID()}-load.gpx`;
    const up = await p.client.storage.from('tracks').upload(path, new TextEncoder().encode(flight(day, 15 + Math.floor(rnd() * 4))), { contentType: 'application/gpx+xml' });
    if (up.error) throw up.error;
    const sub = await p.client.rpc('submit_flight', { p_file_path: path });
    if (sub.error) throw sub.error;
    uploaded++;
  }
}
console.log(`uploads: ${uploaded} in ${ms(t)}`);

// 3. The worker drains the queue.
t = performance.now();
let jobs = 0;
const each: number[] = [];
for (;;) { const t1 = performance.now(); const r = await runOnce(deps); if (!r) break; each.push(performance.now() - t1); jobs++; }
const total = performance.now() - t;
const tenth = Math.max(1, Math.floor(each.length / 10));
const avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(0);
console.log(`per job: first tenth ${avg(each.slice(0, tenth))} ms, last tenth ${avg(each.slice(-tenth))} ms, slowest ${Math.max(...each).toFixed(0)} ms`);
const st = (await db.query<{ status: string; n: string }>(
  `select status, count(*) n from public.flights where owner = any($1) group by status order by status`, [pilots.map((p) => p.id)])).rows;
console.log(`worker: ${jobs} jobs in ${(total / 1000).toFixed(1)} s (${(total / Math.max(1, uploaded)).toFixed(0)} ms per flight) · ${st.map((s) => `${s.status} ${s.n}`).join(', ')}`);

// 3b. The per-upload replay (only the touched hexes) must match a full replay of the month.
{
  const state = async () => [
    ...(await db.query(`select 'r' k, cell::text, holder::text who, extract(epoch from at)::text at from public.ranked_changes where season = $1`, [season])).rows,
    ...(await db.query(`select 'c' k, cell::text, team_id::text || ':' || armor who, extract(epoch from at)::text at from public.club_cells where season = $1`, [season])).rows,
  ].map((r) => `${r.k} ${r.cell} ${r.who} ${r.at}`);
  const partial = new Set(await state());
  const t2 = performance.now();
  await recomputeSeason(db, season);
  const full = new Set(await state());
  const onlyPartial = [...partial].filter((x) => !full.has(x)), onlyFull = [...full].filter((x) => !partial.has(x));
  console.log(`full replay of ${season}: ${ms(t2)}; matches the per-upload replays: ${onlyPartial.length + onlyFull.length === 0 ? 'yes' : `NO (${onlyPartial.length} rows only per-upload, ${onlyFull.length} only full)`}`);
  if (onlyPartial.length + onlyFull.length) console.log('  per-upload only:', onlyPartial.slice(0, 4), '\n  full only:', onlyFull.slice(0, 4));
}

// 4. What each screen asks for, as a signed-in pilot.
const me = pilots[PILOTS - 1]!.client;
const timed: [string, number][] = [];
async function time(name: string, f: () => PromiseLike<{ error: unknown }>) {
  const t0 = performance.now();
  const r = await f();
  const d = performance.now() - t0;
  timed.push([name, d]);
  if (r.error) console.log(`  ${name}: ERROR ${JSON.stringify(r.error)}`);
}
const someFlight = (await db.query<{ id: string }>(`select id from public.flights where owner = $1 and status = 'scored' limit 1`, [pilots[PILOTS - 1]!.id])).rows[0]?.id;
for (const board of ['pilots', 'clubs']) {
  for (const category of ['hex_days', 'new_hexes', 'airports', 'distance', 'days_flown']) {
    for (const period of ['7d', 'month', 'all']) {
      for (const scope of ['near', 'all']) await time(`board ${board}/${category}/${period}/${scope}`, () => me.rpc('leaderboard', { p_board: board, p_category: category, p_period: period, p_scope: scope }));
    }
  }
}
await time('personal map (my cells)', () => me.from('personal_cells').select('cell'));
await time('ranked map', () => me.rpc('competitive_map', { p_season: season }));
await time('club map', () => me.rpc('club_map', { p_season: season }));
const reg = (await db.query<{ id: string }>(`select id from public.regions order by id limit 1`)).rows[0]?.id;
if (reg) await time('region standings', () => me.rpc('region_standings', { p_kind: 'area', p_id: reg, p_period: 'week', p_date: new Date().toISOString().slice(0, 10) }));
await time('my team', () => me.rpc('my_team'));
await time('flights list', () => me.from('flights').select('*').order('started_at', { ascending: false }).limit(50));
if (someFlight) await time('reveal', () => me.rpc('my_flight_reveal', { p_flight: someFlight }));
await time('my progress', () => me.rpc('my_progress'));
timed.sort((a, b) => b[1] - a[1]);
console.log('slowest screen queries:');
for (const [n, d] of timed.slice(0, 12)) console.log(`  ${d.toFixed(0).padStart(6)} ms  ${n}`);
console.log(`median ${timed.map((x) => x[1]).sort((a, b) => a - b)[Math.floor(timed.length / 2)]!.toFixed(0)} ms over ${timed.length} queries`);
await db.end();
