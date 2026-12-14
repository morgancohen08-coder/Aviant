/**
 * Use the app with your real Supabase project (not the local test database):
 *
 *   npm run cloud:app
 *
 * Asks once for the project's address and its publishable key (both public:
 * they go in every copy of the app; never the secret key), checks them, builds
 * the web app and serves it on this computer and the Wi-Fi with a QR code for
 * the phone. Scoring is done by the worker on Fly, so nothing else runs here.
 * The two values are kept in .cloud-app.json (not committed).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { lanAddress } from './lib/lan.ts';
import { terminalQr } from './lib/qr.ts';
import { serveDist } from './lib/serve-dist.ts';
import { projectUrl } from './lib/supabase-project.ts';

const ROOT = join(import.meta.dirname, '..');
const APP = join(ROOT, 'apps', 'mobile');
const DIST = join(APP, 'dist');
const SAVED = join(ROOT, '.cloud-app.json');
const PORT = Number(process.env.PORT ?? 8098);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const say = (s: string) => console.log(`\n▸ ${s}`);
function stop(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

// 1. The project's address and publishable key.
let saved: { url?: string; key?: string } = {};
try { saved = JSON.parse(readFileSync(SAVED, 'utf8')); } catch { /* first run */ }
const fresh = process.argv.includes('--change') || !saved.url || !saved.key;
let { url, key } = saved;
if (fresh) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log(`
  Two values from your Supabase project (supabase.com/dashboard). Both are public.
   • Project address: copy the link from your browser's address bar while the
     project is open (or Project Settings > Data API > Project URL).
   • Publishable key: Project Settings > API Keys, "Publishable key"
     (starts with sb_publishable_). Never the Secret key.`);
  const pasted = (await rl.question('\nProject address: ')).trim();
  url = projectUrl(pasted) ?? (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(pasted) ? new URL(pasted).origin : null) ?? stop('Couldn\'t find a Supabase project in that link. Copy it again from the browser while the project is open.');
  key = (await rl.question('Publishable key: ')).trim();
  rl.close();
}
if (!url || !key) stop('Missing the project address or key. Run `npm run cloud:app -- --change`.');
if (/^sb_secret_/.test(key) || /service_role/.test(key.split('.')[1] ? Buffer.from(key.split('.')[1]!, 'base64url').toString() : '')) {
  stop('That\'s the Secret key. It must never go in the app. Use the Publishable key (sb_publishable_…).');
}

// 2. Check them, and whether new accounts need an email confirmation.
const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } }).catch(() => null);
if (!settings) stop(`Couldn't reach ${url}. Check this computer is online.`);
if (!settings.ok) stop(`Supabase refused that key (HTTP ${settings.status}). Copy the Publishable key again and run \`npm run cloud:app -- --change\`.`);
const auth = await settings.json() as { mailer_autoconfirm?: boolean };
writeFileSync(SAVED, JSON.stringify({ url, key }, null, 2) + '\n');
console.log(`  ✓ ${url} accepted the key.`);
if (auth.mailer_autoconfirm === false) {
  console.log(`
  Heads up: your project asks new accounts to confirm their email, and the
  link in that email has nowhere to go yet. For testing, turn it off:
  Authentication > Sign In / Providers > Email > switch off "Confirm email" > Save.`);
}

// 3. Build the app for this project.
const stampFile = join(DIST, '.cloud-stamp');
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() || 'unknown';
const stamp = JSON.stringify({ head, url, key });
if (process.argv.includes('--rebuild') || !existsSync(stampFile) || readFileSync(stampFile, 'utf8') !== stamp) {
  say('Building the app for your project (about a minute)…');
  rmSync(join(DIST, '.try-stamp'), { force: true }); // `npm run try` rebuilds its own version next time
  const built = spawnSync(npm, ['run', 'export:web'], {
    cwd: APP, stdio: 'inherit', shell: process.platform === 'win32',
    env: { ...process.env, EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', EXPO_PUBLIC_SUPABASE_URL: url, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key },
  });
  if (built.status !== 0) stop('The app didn\'t build. Run `npm install` in this folder and try again.');
  writeFileSync(stampFile, stamp);
}

// 4. Serve it on this computer and the Wi-Fi.
const server = await serveDist(DIST, PORT, '0.0.0.0').catch(() => stop(`Port ${PORT} is busy. Close the other window running this, or run: PORT=8097 npm run cloud:app`));
const local = `http://127.0.0.1:${PORT}/`;
const lan = lanAddress();
const phone = lan ? `http://${lan}:${PORT}/` : null;
try { const p = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [local], { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch { /* the link below still works */ }
const line = '────────────────────────────────────────────────────────';
console.log(`
${line}
  The app, connected to YOUR Supabase project:
      On this computer:  ${local}
${phone ? `
  On your phone (same Wi-Fi): scan with the Camera, or type the address.

${terminalQr(phone)}
      ${phone}
` : ''}
  Accounts and flights here are real data in your project.
  Flights are scored by the worker on Fly.io.
  Leave this window open while you use it. Ctrl+C stops it.
${line}
`);
process.on('SIGINT', () => { server.close(); process.exit(0); });
