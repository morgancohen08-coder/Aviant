/**
 * Moderation for the operator: reports, renames, suspensions and the name filter.
 * Nobody can do any of this from the app.
 *
 *   npm run moderate -- reports                    open reports, oldest first
 *   npm run moderate -- close <report id> [note]   mark a report handled
 *   npm run moderate -- rename-pilot <report id>   reset the reported pilot's name to Pilot-xxxxxx
 *   npm run moderate -- rename-club <report id> <new name>
 *   npm run moderate -- suspend <report id>        take the pilot off the boards (their own map stays)
 *   npm run moderate -- unsuspend <email>
 *   npm run moderate -- add-term <word> [anywhere] add a word to the name filter
 *   npm run moderate -- remove-post <report id>    delete the reported post and its photos
 *   npm run moderate -- restore-post <report id>   show a post that reports hid, and close the report
 *   npm run moderate -- remove-message <report id> replace the reported message with "Message removed"
 *   npm run moderate -- remove-comment <report id> delete the reported comment (three reporters already take it down)
 *
 * Uses DATABASE_URL, or the local database when it isn't set.
 */
import { execSync } from 'node:child_process';
import pg from 'pg';

const local = () => execSync('npx supabase status -o env', { env: { ...process.env, DO_NOT_TRACK: '1' }, stdio: ['ignore', 'pipe', 'ignore'] })
  .toString().match(/^DB_URL="?([^"\n]+)"?$/m)?.[1];
const url = process.env.DATABASE_URL ?? local();
if (!url) throw new Error('Set DATABASE_URL, or start the local database (npm run db:start).');
const [cmd, arg, ...rest] = process.argv.slice(2);
const db = new pg.Pool({ connectionString: url, max: 1 });

type Report = { id: string; target_post: string | null; target_message: string | null; target_comment?: string | null; reason: string; note: string | null; shown_name: string; created_at: Date; target_pilot: string | null; target_team: string | null; current: string | null; reports_on_target: number };
async function report(id: string | undefined): Promise<Report> {
  if (!id) throw new Error('Give the report id (see: npm run moderate -- reports).');
  const r = (await db.query<Report>(`select r.*, coalesce(p.display_name, t.name) as current from public.reports r
    left join public.profiles p on p.id = r.target_pilot left join public.teams t on t.id = r.target_team where r.id = $1`, [id])).rows[0];
  if (!r) throw new Error(`No report ${id}.`);
  return r;
}
const close = (id: string, outcome: string) => db.query('update public.reports set closed_at = now(), outcome = $2 where id = $1', [id, outcome]);

try {
  if (cmd === 'reports') {
    const { rows } = await db.query<Report>(`select r.id, r.target_post, r.target_message, r.reason, r.note, r.shown_name, r.created_at, r.target_pilot, r.target_team,
        coalesce(p.display_name, t.name) as current,
        (select count(*)::int from public.reports x where x.closed_at is null
          and (x.target_pilot = r.target_pilot or x.target_team = r.target_team)) as reports_on_target
      from public.reports r left join public.profiles p on p.id = r.target_pilot left join public.teams t on t.id = r.target_team
      where r.closed_at is null order by r.created_at`);
    if (!rows.length) console.log('No open reports.');
    for (const r of rows) {
      console.log(`#${r.id}  ${r.created_at.toISOString().slice(0, 16)}Z  ${r.target_team ? 'club' : r.target_post ? 'post by' : r.target_message ? 'message' : r.reason === 'comment' ? 'comment' : 'pilot'} "${r.shown_name}"${r.current !== r.shown_name && !r.target_post && !r.target_message ? ` (now "${r.current}")` : ''}  reason: ${r.reason}  (${r.reports_on_target} open on this ${r.target_team ? 'club' : 'pilot'})${r.note ? `\n      "${r.note}"` : ''}`);
    }
  } else if (cmd === 'close') {
    await report(arg); await close(arg!, rest.join(' ') || 'reviewed'); console.log(`Closed #${arg}.`);
  } else if (cmd === 'rename-pilot') {
    const r = await report(arg);
    if (!r.target_pilot) throw new Error('That report is about a club: use rename-club.');
    const name = `Pilot-${Math.random().toString(16).slice(2, 8)}`;
    await db.query('update public.profiles set display_name = $2 where id = $1', [r.target_pilot, name]);
    await close(arg!, `name reset to ${name}`); console.log(`"${r.current}" is now "${name}". Closed #${arg}.`);
  } else if (cmd === 'rename-club') {
    const r = await report(arg); const name = rest.join(' ').trim();
    if (!r.target_team) throw new Error('That report is about a pilot: use rename-pilot.');
    if (!name) throw new Error('Give the new club name.');
    await db.query('update public.teams set name = $2 where id = $1', [r.target_team, name]);
    await close(arg!, `club renamed to ${name}`); console.log(`Club "${r.current}" is now "${name}". Closed #${arg}.`);
  } else if (cmd === 'suspend') {
    const r = await report(arg);
    if (!r.target_pilot) throw new Error('Suspensions are for pilots. Rename the club instead.');
    await db.query('update public.profiles set suspended_at = now() where id = $1', [r.target_pilot]);
    await close(arg!, 'pilot suspended from the boards'); console.log(`"${r.current}" is off the competitive map and boards. Closed #${arg}.`);
  } else if (cmd === 'unsuspend' && arg) {
    const res = await db.query(`update public.profiles set suspended_at = null where id = (select id from auth.users where lower(email) = lower($1))`, [arg]);
    console.log(res.rowCount ? `${arg} can opt back in to the boards.` : `No account with the email ${arg}.`);
  } else if (cmd === 'remove-post' || cmd === 'restore-post') {
    const r = await report(arg);
    if (!r.target_post) throw new Error('That report is not about a post.');
    if (cmd === 'remove-post') {
      // The worker deletes the photos (queued by the posts table's delete trigger).
      await db.query(`update public.reports set closed_at = now(), outcome = 'post removed' where target_post = $1 and closed_at is null`, [r.target_post]);
      await db.query('delete from public.posts where id = $1', [r.target_post]);
      console.log('Post removed (its photos are queued for deletion) and its open reports closed.');
    } else {
      await db.query('update public.posts set hidden_at = null where id = $1', [r.target_post]);
      await db.query(`update public.reports set closed_at = now(), outcome = 'post kept' where target_post = $1 and closed_at is null`, [r.target_post]);
      console.log(`Post shown again; its open reports are closed.`);
    }
  } else if (cmd === 'remove-message') {
    const r = await report(arg);
    if (!r.target_message) throw new Error('That report is not about a message.');
    await db.query('update public.messages set removed_at = now() where id = $1', [r.target_message]);
    await db.query(`update public.reports set closed_at = now(), outcome = 'message removed' where target_message = $1 and closed_at is null`, [r.target_message]);
    console.log('Message removed (both pilots now see "Message removed") and its open reports closed.');
  } else if (cmd === 'remove-comment') {
    const r = await report(arg);
    if (r.reason !== 'comment') throw new Error('That report is not about a comment.');
    if (r.target_comment) await db.query('delete from public.post_comments where id = $1', [r.target_comment]);
    await db.query(`update public.reports set closed_at = now(), outcome = 'comment removed' where id = $1 or (target_comment is not null and target_comment = $2)`, [arg, r.target_comment ?? null]);
    console.log('Comment removed and its open reports closed (the report keeps its text).');
  } else if (cmd === 'add-term' && arg) {
    await db.query('insert into public.blocked_terms (term, whole_word) values (lower($1), $2) on conflict (term) do update set whole_word = excluded.whole_word',
      [arg, rest[0] !== 'anywhere']);
    console.log(`Names with "${arg.toLowerCase()}"${rest[0] === 'anywhere' ? ' anywhere in them' : ' as a word'} are now refused (existing names aren't changed).`);
  } else {
    console.log('Usage: npm run moderate -- reports | close <id> [note] | rename-pilot <id> | rename-club <id> <name> | suspend <id> | unsuspend <email> | add-term <word> [anywhere] | remove-post <id> | restore-post <id> | remove-message <id> | remove-comment <id>');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
