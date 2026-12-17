/**
 * Add, remove or list the people who can open the private stats page (/admin).
 * Operator only; nobody can make themselves an admin from the app.
 *
 *   DATABASE_URL=... npm run admin -- add you@example.com
 *   DATABASE_URL=... npm run admin -- remove you@example.com
 *   DATABASE_URL=... npm run admin -- list
 *
 * With no DATABASE_URL it uses the local database from `npm run db:start` / `npm run try`.
 */
import { execSync } from 'node:child_process';
import pg from 'pg';

const local = () => execSync('npx supabase status -o env', { env: { ...process.env, DO_NOT_TRACK: '1' }, stdio: ['ignore', 'pipe', 'ignore'] })
  .toString().match(/^DB_URL="?([^"\n]+)"?$/m)?.[1];
const url = process.env.DATABASE_URL ?? local();
if (!url) throw new Error('Set DATABASE_URL, or start the local database (npm run db:start).');
const [cmd, email] = process.argv.slice(2);
const db = new pg.Pool({ connectionString: url });
try {
  if (cmd === 'list') {
    const { rows } = await db.query<{ email: string; added_at: Date }>(
      'select u.email, a.added_at from public.admins a join auth.users u on u.id = a.user_id order by a.added_at');
    console.log(rows.length ? rows.map((r) => `${r.email}  (since ${r.added_at.toISOString().slice(0, 10)})`).join('\n') : 'No admins yet.');
  } else if ((cmd === 'add' || cmd === 'remove') && email) {
    const user = (await db.query<{ id: string }>('select id from auth.users where lower(email) = lower($1)', [email])).rows[0];
    if (!user) throw new Error(`No account with the email ${email}. Sign up first.`);
    if (cmd === 'add') await db.query('insert into public.admins (user_id) values ($1) on conflict do nothing', [user.id]);
    else await db.query('delete from public.admins where user_id = $1', [user.id]);
    console.log(cmd === 'add' ? `${email} can now open /admin (also Settings > Stats).` : `${email} is no longer an admin.`);
  } else {
    console.log('Usage: npm run admin -- add <email> | remove <email> | list');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
