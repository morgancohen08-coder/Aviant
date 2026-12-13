/**
 * Run the real phone app (not the browser version) on a Mac, for free:
 *
 *   npm run try:ios            # in the iOS Simulator
 *   npm run try:ios -- --device  # on your own iPhone over USB, signed with a free Apple ID
 *
 * Needs `npm run try` running in another Terminal window (database and scoring).
 * Builds with Xcode on this Mac; no Expo or paid Apple account. An app signed
 * with a free Apple ID stops opening after 7 days: run this again to reinstall.
 */
import { execSync, spawnSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const APP = join(ROOT, 'apps', 'mobile');
const device = process.argv.includes('--device');
const stop = (m: string): never => { console.error(`\n✗ ${m}\n`); process.exit(1); };

if (process.platform !== 'darwin') stop('The iPhone app can only be built on a Mac (it needs Xcode).');
if (spawnSync('xcodebuild', ['-version'], { stdio: 'ignore' }).status !== 0) {
  stop('Xcode isn\'t installed or set up. Install Xcode from the Mac App Store, open it once, then in Xcode > Settings > Locations pick the Command Line Tools. Then run this again.');
}

let status = '';
try { status = execSync('npx supabase status -o env', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, DO_NOT_TRACK: '1' } }).toString(); } catch { /* handled below */ }
const get = (k: string) => status.match(new RegExp(`^${k}="?([^"\\n]+)"?$`, 'm'))?.[1];
const anon = get('ANON_KEY');
if (!anon) stop('The local game server isn\'t running. In another Terminal window, run `npm run try` and leave it open, then run this again.');

// The Simulator shares the Mac's network; a real iPhone reaches the Mac over Wi-Fi.
let host = '127.0.0.1';
if (device) {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  if (!lan) stop('Couldn\'t find this Mac\'s Wi-Fi address. Connect the Mac and the iPhone to the same Wi-Fi and try again.');
  host = lan!.address;
  console.log(`\nThe iPhone will talk to this Mac at ${host}. Keep both on the same Wi-Fi. If the Mac asks whether to accept incoming connections, choose Allow.`);
}

console.log(`\n▸ Building the app with Xcode (the first build takes 5 to 15 minutes)…\n`);
const r = spawnSync('npx', ['expo', 'run:ios', ...(device ? ['--device'] : [])], {
  cwd: APP, stdio: 'inherit',
  env: {
    ...process.env,
    EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_SUPABASE_URL: `http://${host}:54321`,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
    EXPO_PUBLIC_ALL_SEASONS_OPEN: '1',
    LOCAL_TEST_BUILD: '1',
  },
});
process.exit(r.status ?? 1);
