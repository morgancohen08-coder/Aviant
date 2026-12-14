/**
 * Try the game on this computer with one command:
 *
 *   npm run try
 *
 * Starts the local database (Docker), loads Canadian and US airports, builds
 * the web app, runs the scoring worker and opens the app in your browser.
 * Everything stays on this computer. Ctrl+C stops it; your test data is kept
 * until `npm run try:reset`.
 *
 * `npm run try:phone` does the same but also lets a phone on the same Wi-Fi
 * open the app in its browser (Safari on iPhone), with nothing to install: it
 * prints the computer's Wi-Fi address and a QR code for the phone's camera.
 *
 * `npm run try:tunnel` gives a public https link (Cloudflare Quick Tunnel, no
 * account) for when the phone can't reach the computer: a guest or office
 * Wi-Fi that keeps devices apart, a firewall, or a phone on mobile data.
 *
 * The app talks to the database through the same address (`/sb`, passed on by
 * serve-dist), so the phone needs only one link.
 *
 * Testing only: every month's boards stay open, so older flights still score
 * (in the real game a month closes three days after it ends).
 */
import { execSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { parseOurAirports } from '../packages/core/src/index.ts';
import { importAirports, runOnce, supabaseStorage, syncRegions, type ProcessDeps } from '../packages/server/src/index.ts';
import { serveDist } from './lib/serve-dist.ts';
import { lanAddress } from './lib/lan.ts';
import { terminalQr } from './lib/qr.ts';
import { openTunnel } from './lib/tunnel.ts';
import { API_PREFIX } from './lib/serve-dist.ts';

const ROOT = join(import.meta.dirname, '..');
const APP = join(ROOT, 'apps', 'mobile');
const DIST = join(APP, 'dist');
const PORT = Number(process.env.PORT ?? 8099);
const OURAIRPORTS = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv';

const say = (s: string) => console.log(`\n▸ ${s}`);
function stop(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// 1. What this computer needs.
if (Number(process.versions.node.split('.')[0]) < 22) {
  stop(`This needs Node.js 22 or newer (you have ${process.versions.node}). Install the LTS version from https://nodejs.org and run this again.`);
}
if (spawnSync('docker', ['info'], { stdio: 'ignore', shell: process.platform === 'win32' }).status !== 0) {
  stop('Docker isn\'t running. Open Docker Desktop, wait until it says "Engine running", then run this again.\n  (No Docker yet? Install Docker Desktop from https://www.docker.com/products/docker-desktop/)');
}

// 2. The database (first run downloads a few images and takes several minutes).
say('Starting the local database (the first time takes a few minutes)…');
const started = spawnSync(npm, ['run', 'db:start'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
if (started.status !== 0) stop('The local database didn\'t start. Check Docker Desktop is running and has at least 4 GB of memory, then run this again.');
// A database from an earlier run keeps its data but misses newer tables and
// functions: apply any migrations it hasn't had yet (nothing is wiped), then
// tell the API to reload its list of functions.
say('Updating the local database to this version…');
const migrated = spawnSync(npx, ['supabase', 'migration', 'up'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, DO_NOT_TRACK: '1' } });
if (migrated.status !== 0) stop('Couldn\'t update the local database. Run `npm run try:reset` (this wipes test flights) and try again.');
const env = Object.fromEntries(
  execSync(`${npx} supabase status -o env`, { cwd: ROOT, env: { ...process.env, DO_NOT_TRACK: '1' } }).toString()
    .split('\n').map((l) => l.match(/^([A-Z_]+)="?([^"]*)"?$/)).filter((m) => m).map((m) => [m![1]!, m![2]!]),
);
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL } = env as Record<string, string>;
if (!API_URL || !ANON_KEY || !SERVICE_ROLE_KEY || !DB_URL) stop('Couldn\'t read the local database settings. Try `npm run try:reset`.');
const db = new pg.Pool({ connectionString: DB_URL });
const tunnel = process.argv.includes('--tunnel');
const phone = process.argv.includes('--phone') && !tunnel;
const lan = phone ? lanAddress() : null;
if (phone && !lan) stop('Couldn\'t find this computer\'s Wi-Fi address. Connect to Wi-Fi and try again, or run `npm run try:tunnel`, which works on any network.');
// The app finds the database on whichever address served it (see serve-dist).
const APP_API = API_PREFIX;

// 3. Airports, once.
const n = (await db.query<{ n: number }>('select count(*)::int as n from public.airports')).rows[0]?.n ?? 0;
if (n < 1000) {
  say('Loading airports for Canada and the US from OurAirports…');
  try {
    const airports = parseOurAirports(await (await fetch(OURAIRPORTS)).text());
    if (airports.length < 1000) throw new Error('too few');
    await importAirports(db, airports);
    console.log(`  ${airports.length} airports loaded.`);
  } catch {
    const fallback = parseOurAirports(readFileSync(join(ROOT, 'samples', 'airports', 'ourairports-alberta.csv'), 'utf8'));
    await importAirports(db, fallback);
    console.log(`  Couldn't download the full list, so loaded ${fallback.length} Alberta airports for now. Run this again with internet to get the rest.`);
  }
}
await syncRegions(db, { testingMode: true });
await db.query("notify pgrst, 'reload schema'");

// 4. The web app, rebuilt when the code or settings change.
const head = (() => { try { return execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(); } catch { return 'unknown'; } })();
const stampFile = join(DIST, '.try-stamp');
const stamp = JSON.stringify({ head, APP_API, ANON_KEY, testing: 2 });
if (process.argv.includes('--rebuild') || !existsSync(join(DIST, 'index.html')) || !existsSync(stampFile) || readFileSync(stampFile, 'utf8') !== stamp) {
  say('Building the app (about a minute)…');
  const built = spawnSync(npm, ['run', 'export:web'], {
    cwd: APP, stdio: 'inherit', shell: process.platform === 'win32',
    env: { ...process.env, EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', EXPO_PUBLIC_SUPABASE_URL: APP_API, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ANON_KEY, EXPO_PUBLIC_ALL_SEASONS_OPEN: '1' },
  });
  if (built.status !== 0) stop('The app didn\'t build. Run `npm install` in this folder and try again.');
  writeFileSync(stampFile, stamp);
}

// 5. Serve it and open the browser.
const server = await serveDist(DIST, PORT, phone ? '0.0.0.0' : '127.0.0.1', API_URL).catch(() => stop(`Port ${PORT} is busy. Close the other window running this, or run: PORT=8100 npm run try`));
const url = `http://127.0.0.1:${PORT}/`;
const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
if (!process.argv.includes('--no-open') && !phone && !tunnel) {
  // If the browser can't be opened, the link printed below still works.
  try { const p = spawn(opener, [url], { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch { /* ignore */ }
}

// 6. The scoring worker.
const deps: ProcessDeps = { db, storage: supabaseStorage(API_URL, SERVICE_ROLE_KEY), allSeasonsOpen: true };
let phoneUrl: string | null = phone ? `http://${lan}:${PORT}/` : null;
let tunnelChild: { kill: () => void } | null = null;
if (tunnel) {
  say('Opening a public link through Cloudflare (no account needed)…');
  try {
    const t = await openTunnel(`http://127.0.0.1:${PORT}`);
    phoneUrl = `${t.url}/`; tunnelChild = t.child;
  } catch (e) {
    stop(`Couldn't open the Cloudflare link (${e instanceof Error ? e.message : e}). Check this computer is online, or use \`npm run try:phone\` on the same Wi-Fi.`);
  }
}
if (phoneUrl) {
  // Check the phone link answers from this computer before showing it.
  const ok = await fetch(phoneUrl).then((r) => r.ok).catch(() => false);
  if (!ok) console.log(`\n  Warning: ${phoneUrl} didn't answer from this computer.`);
}
const line = '────────────────────────────────────────────────────────';
console.log(phoneUrl ? `
${line}
  ON YOUR PHONE: point the Camera at this code and tap the link,
  or type the address into Safari exactly as shown.

${terminalQr(phoneUrl)}
      ${phoneUrl}

${tunnel ? `  This link works on any network (Wi-Fi or mobile data) while this
  window is open. Anyone with the link can open the app, so only
  share it with your testers. It changes every time you start.` : `  Your phone must be on the same Wi-Fi as this computer.
  If this computer asks to accept incoming connections, choose Allow.
  Not loading? Guest and office Wi-Fi often keep devices apart:
  press Ctrl+C and run  npm run try:tunnel  instead (works anywhere).`}
  Don't use 127.0.0.1 on the phone: that means "this phone".
  Tip: Share > Add to Home Screen gives you an app icon.

  On this computer:  ${url}
  • Sign up with any email and password. Make one account per pilot.
  • Upload a GPX or KML file on the Flights tab.
  • Testing mode: every month's boards stay open.

  Leave this window open while you play. Ctrl+C stops it; data is kept.
${line}
` : `
${line}
  The app is running at  ${url}
  (it should have opened in your browser)

  • Sign up with any email and password. Nothing is sent;
    it all stays on this computer. Make one account per
    pilot so each friend gets their own map.
  • Upload a GPX or KML file on the Flights tab.
  • Testing mode: every month's boards stay open, so
    older flights still score.
  • On your phone instead: Ctrl+C, then  npm run try:phone

  Leave this window open while you play.
  Press Ctrl+C here to stop. Your data is kept.
${line}
`);
const labels: Record<string, string> = { process_flight: 'Flight', verify_adsb: 'ADS-B check', rescore_days: 'Re-score', delete_file: 'File delete', delete_account: 'Account delete' };
let running = true;
const shutdown = async () => {
  if (!running) return;
  running = false;
  console.log('\nStopping. Your test data is kept; run `npm run try` to carry on, or `npm run try:reset` to start fresh.');
  server.close();
  tunnelChild?.kill();
  await db.end().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
while (running) {
  try {
    const r = await runOnce(deps);
    if (r) {
      let detail = r.outcome;
      if (r.job.kind === 'process_flight') {
        const f = (await db.query<{ status: string; hex_count: number | null; new_hex_count: number | null; rejection_message: string | null }>(
          'select status, hex_count, new_hex_count, rejection_message from public.flights where id = $1', [r.job.payload.flight_id])).rows[0];
        if (f?.rejection_message) detail = `${f.status}. ${f.rejection_message}`;
        else if (f?.hex_count != null) detail = `${f.status}, ${f.hex_count} hexes (${f.new_hex_count ?? 0} new)`;
      }
      console.log(`  ${new Date().toLocaleTimeString()}  ${labels[r.job.kind] ?? r.job.kind}: ${detail}`);
    }
    else await new Promise((res) => setTimeout(res, 1500));
  } catch (e) {
    if (!running) break;
    console.error(`  Worker hiccup: ${e instanceof Error ? e.message : e}. Retrying in 5 s.`);
    await new Promise((res) => setTimeout(res, 5000));
  }
}
