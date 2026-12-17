/**
 * Put the scoring worker on Fly.io:   npm run deploy:worker
 *
 * 1. Checks the Fly command-line tool is installed and you're logged in.
 * 2. Creates the app the first time (named aviant-worker-xxxx; the name is kept in .fly-app).
 * 3. Asks for DATABASE_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY with hidden
 *    typing, checks each one against your Supabase project, and stores them as Fly
 *    secrets (`fly secrets import`, read from stdin, so they never appear on screen,
 *    in the shell history or in this repository). Later runs ask whether to change them.
 *    Optionally makes push keys and stores a Flightradar24 token (checked first) for ADS-B checks.
 * 4. Deploys with fly.toml (one machine, always on) and shows the worker's first log lines.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { projectUrl } from './lib/supabase-project.ts';

const ROOT = join(import.meta.dirname, '..');
const APP_FILE = join(ROOT, '.fly-app');
const say = (s: string) => console.log(`\n▸ ${s}`);
function stop(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

// 1. The Fly tool.
const candidates = ['fly', 'flyctl', join(homedir(), '.fly', 'bin', 'flyctl')];
const fly = candidates.find((c) => spawnSync(c, ['version'], { stdio: 'ignore' }).status === 0);
if (!fly) stop('The Fly tool isn\'t installed. Install it with ONE of these, then close and reopen Terminal:\n    brew install flyctl\n    curl -L https://fly.io/install.sh | sh');
const run = (args: string[], input?: string) => spawnSync(fly, args, { cwd: ROOT, encoding: 'utf8', input, stdio: [input === undefined ? 'inherit' : 'pipe', 'pipe', 'pipe'] });
const live = (args: string[]) => spawnSync(fly, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;

if (run(['auth', 'whoami']).status !== 0) {
  say('Log in to Fly.io (a browser window opens).');
  if (!live(['auth', 'login'])) stop('Couldn\'t log in to Fly.io. Run `fly auth login` and try again.');
}

// 2. The app.
let app = process.env.FLY_APP ?? (existsSync(APP_FILE) ? readFileSync(APP_FILE, 'utf8').trim() : '');
if (!app) {
  const list = run(['apps', 'list', '--json']);
  const mine = list.status === 0 ? (JSON.parse(list.stdout || '[]') as { Name?: string; name?: string }[]).map((a) => a.Name ?? a.name ?? '').find((n) => n.startsWith('aviant-worker')) : undefined;
  app = mine ?? `aviant-worker-${Math.random().toString(36).slice(2, 6)}`;
  if (!mine) {
    say(`Creating the Fly app ${app}…`);
    const made = run(['apps', 'create', app, '--org', 'personal']);
    if (made.status !== 0) stop(`Couldn't create the app: ${made.stderr.trim()}`);
  }
  writeFileSync(APP_FILE, `${app}\n`);
}
console.log(`  Fly app: ${app}`);

/** Check the key the same way the worker uses it, and say exactly what's wrong. */
async function checkKey(url: string, key: string) {
  if (/^sb_publishable_/.test(key)) stop('That\'s the publishable key, which goes in the app. The worker needs the Secret key (sb_secret_…).');
  if (/^eyJ/.test(key)) {
    try {
      const role = JSON.parse(Buffer.from(key.split('.')[1]!, 'base64url').toString()).role;
      if (role !== 'service_role') stop(`That's the "${role}" key. The worker needs the Secret key (sb_secret_…) from Project Settings > API Keys.`);
    } catch { /* not a readable JWT: let Supabase decide */ }
  }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const users = await client.auth.admin.listUsers({ page: 1, perPage: 1 }).catch((e: unknown) => ({ error: { message: String(e) } }));
  if (users.error) {
    if (/fetch failed|ENOTFOUND|ECONNREFUSED/i.test(users.error.message)) stop(`Couldn't reach ${url}. Check the database link is the one from this project.`);
    stop(`Supabase didn't accept that key (${users.error.message}). Copy the Secret key again from Project Settings > API Keys: click the copy button next to it.`);
  }
  const { error } = await client.storage.from('tracks').list('', { limit: 1 });
  if (error) {
    if (/not found/i.test(error.message)) stop('The key works, but the private "tracks" bucket is missing. Run  npx supabase db push --remote  and then this again.');
    stop(`The key works, but storage answered: ${error.message}`);
  }
  console.log('  ✓ Supabase accepted the key and found the private tracks bucket.');
}

// 3. Secrets.
const NAMES = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const;
const listed = run(['secrets', 'list', '--app', app, '--json']);
const have = new Set(listed.status === 0 ? (JSON.parse(listed.stdout || '[]') as { Name?: string; name?: string }[]).map((s) => s.Name ?? s.name) : []);

/** Ask without showing what's typed or pasted (raw terminal mode; nothing is echoed). */
function hidden(question: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(question);
  if (!stdin.isTTY) {
    return new Promise((ok) => { let buf = ''; stdin.on('data', function more(d) { buf += d; const i = buf.indexOf('\n'); if (i >= 0) { stdin.off('data', more); stdin.pause(); ok(buf.slice(0, i).trim()); } }); stdin.resume(); });
  }
  return new Promise((ok) => {
    let value = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.off('data', onData); stdin.pause();
          process.stdout.write(value ? '  (received)\n' : '\n');
          ok(value.trim());
          return;
        }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
    stdin.resume();
  });
}
async function yes(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(question);
  rl.close();
  return /^y/i.test(a.trim());
}

let ask = NAMES.some((n) => !have.has(n));
if (!ask) ask = await yes('\nThe Supabase secrets are already set on Fly. Change them? (y/N) ');
if (ask) {
  console.log(`
  Paste each value and press Enter (the project's web address is worked out from the database link). Nothing shows while you paste; that's on purpose.
  Where to find them in your Supabase project (supabase.com/dashboard):
   • DATABASE_URL: click "Connect" at the top of the project page, choose
     "Session pooler", copy the URI, and put your database password in
     place of [YOUR-PASSWORD] (forgot it? Project Settings > Database > Reset password).
   • SUPABASE_SERVICE_ROLE_KEY: Project Settings > API Keys, the "Secret key"
     (starts with sb_secret_; click the eye or copy button). Never put it in the app.`);
  const values: Record<string, string> = {};
  values.DATABASE_URL = await hidden('\nDATABASE_URL: ');
  if (!/^postgres(ql)?:\/\//.test(values.DATABASE_URL)) stop('That doesn\'t look like a connection string (it should start with postgresql://).');
  if (/\[YOUR-PASSWORD\]|YOUR-PASSWORD/i.test(values.DATABASE_URL)) stop('Put your database password in place of [YOUR-PASSWORD], then run this again.');
  try {
    const db = new pg.Pool({ connectionString: values.DATABASE_URL, connectionTimeoutMillis: 15000 });
    const r = await db.query<{ n: number }>("select count(*)::int as n from public.airports");
    await db.end();
    console.log(`  ✓ Database reached (${r.rows[0]!.n} airports).`);
  } catch (e) {
    stop(`Couldn't reach the database with that string (${e instanceof Error ? e.message : e}). Check the password and that you chose "Session pooler".`);
  }
  values.SUPABASE_URL = projectUrl(values.DATABASE_URL) ?? '';
  if (values.SUPABASE_URL) console.log(`  ✓ Project address: ${values.SUPABASE_URL}`);
  else {
    const pasted = await hidden('SUPABASE_URL (Project Settings > Data API, Project URL): ');
    values.SUPABASE_URL = projectUrl(pasted) ?? (() => { try { return new URL(pasted).origin; } catch { return stop('That isn\'t a web address. It looks like https://abcdefghijklmnopqrst.supabase.co'); } })();
  }
  values.SUPABASE_SERVICE_ROLE_KEY = await hidden('SUPABASE_SERVICE_ROLE_KEY: ');
  await checkKey(values.SUPABASE_URL, values.SUPABASE_SERVICE_ROLE_KEY);

  const set = run(['secrets', 'import', '--app', app, '--stage'], NAMES.map((n) => `${n}=${values[n]}`).join('\n') + '\n');
  if (set.status !== 0) stop(`Couldn't store the secrets on Fly: ${set.stderr.trim()}`);
  console.log('  ✓ Stored as Fly secrets.');
}
// 3b. Push notifications (messages and follow requests on the installed website):
// a VAPID key pair made here and stored only on Fly. The worker hands the public
// half to the app; the private half never leaves Fly. Changing keys later makes
// every phone subscribe again on its next open, so keep them once set.
if (!have.has('VAPID_PUBLIC_KEY') || !have.has('VAPID_PRIVATE_KEY')) {
  if (await yes('\nTurn on push notifications for messages and follow requests? This makes a key pair and stores it on Fly. (y/N) ')) {
    const { generateVAPIDKeys } = await import('../packages/server/src/push.ts');
    const k = generateVAPIDKeys();
    const set = run(['secrets', 'import', '--app', app, '--stage'], `VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:support@aviant.fly\n`);
    if (set.status !== 0) stop(`Couldn't store the push keys on Fly: ${set.stderr.trim()}`);
    console.log('  ✓ Push keys stored as Fly secrets.');
  }
}

// 3c. ADS-B checks (optional): a Flightradar24 API token, tested with one cheap
// lookup before it's stored. Without it flights score as usual, unchecked.
if (!have.has('FR24_API_TOKEN')) {
  if (await yes('\nTurn on ADS-B checks with a Flightradar24 API token? (y/N) ')) {
    console.log(`
  At fr24api.flightradar24.com, log in, open your account page and copy the API token
  (subscribe to a plan first; Explorer is enough for the beta).`);
    const token = await hidden('\nFR24_API_TOKEN: ');
    const { Fr24Provider } = await import('../packages/server/src/fr24.ts');
    try {
      await new Fr24Provider(token).checkToken();
      console.log('  ✓ Flightradar24 accepted the token.');
    } catch (e) {
      stop(`Flightradar24 refused the token (${e instanceof Error ? e.message : e}). Check you copied all of it and that the subscription is active.`);
    }
    const set = run(['secrets', 'import', '--app', app, '--stage'], `FR24_API_TOKEN=${token}\n`);
    if (set.status !== 0) stop(`Couldn't store the token on Fly: ${set.stderr.trim()}`);
    console.log('  ✓ Token stored as a Fly secret.');
  }
}

// 4. Deploy: one always-on machine, built on Fly's servers from the Dockerfile.
say('Deploying the worker (the first build takes a few minutes)…');
if (!live(['deploy', '--app', app, '--config', 'fly.toml', '--ha=false', '--yes'])) stop('The deploy failed. Scroll up for Fly\'s message, fix it and run `npm run deploy:worker` again.');
live(['scale', 'count', '1', '--app', app, '--yes']);

say('Checking the worker started…');
let started = false;
for (let i = 0; i < 12 && !started; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const logs = run(['logs', '--app', app, '--no-tail']);
  if (/Worker started/.test(logs.stdout)) started = true;
  else if (/Missing env|ECONNREFUSED|password authentication failed/.test(logs.stdout)) { console.log(logs.stdout.split('\n').slice(-15).join('\n')); break; }
}
console.log(started
  ? `\n✓ The worker is running on Fly.io (${app}). Upload a flight in the app; it should score within a few seconds.\n  Watch it work:  fly logs --app ${app}\n`
  : `\nThe worker didn't report "Worker started" yet. Look at its log:  fly logs --app ${app}\n`);
