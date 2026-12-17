/**
 * Likes and comments on your posts land on the bell and, when you opted in,
 * as a push: one row per liker (a re-like refreshes it, an unlike takes it
 * away), one per comment (deleting it takes it away), never for your own
 * likes and comments or from a pilot either side blocked. Skipped when no
 * local Supabase is running.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

describe.runIf(cfg)('notifications for post likes and comments (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  const ok = async <T>(q: PromiseLike<{ data: T; error: unknown }>) => { const r = await q; if (r.error) throw r.error; return r.data; };
  async function pilot() {
    const p = await env.newPilot();
    const name = `Pn${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    await ok(p.client.from('profiles').update({ discoverable: true, private_account: false, display_name: name }).eq('id', p.id));
    return { ...p, seed: md5(p.id), name };
  }
  type Pilot = Awaited<ReturnType<typeof pilot>>;
  async function postBy(p: Pilot) {
    const { flightId } = await env.upload(p, 'cybw-cyqf.gpx', 'C-GNOT');
    await runUntilEmpty(deps);
    const id = await ok(p.client.rpc('create_post', { p_flight: flightId, p_caption: 'Foothills', p_show_map: true, p_photos: 0 })) as string;
    await ok(p.client.rpc('publish_post', { p_post: id, p_sizes: [] }));
    return id;
  }
  type Row = { id: number; kind: string; seed: string; read: boolean; preview: string | null; post: string | null };
  const bell = async (p: Pilot) => (await ok(p.client.rpc('my_notifications', { p_before: null })) as Row[])
    .filter((n) => n.kind === 'post_like' || n.kind === 'post_comment');
  const register = async (p: Pilot) => ok(p.client.rpc('register_push_device', {
    p_kind: 'web', p_token: `https://web.push.apple.com/${crypto.randomUUID()}`, p_keys: { p256dh: 'BPx', auth: 'x' },
  }));
  const pushJobs = async (p: Pilot) => (await env.db.query<{ id: number; nid: string; at: string }>(
    `select j.id, j.payload->>'notification_id' nid, j.payload->>'at' "at" from public.jobs j
     join public.notifications n on n.id = (j.payload->>'notification_id')::bigint
     where j.kind = 'push' and n.pilot = $1 order by j.id`, [p.id])).rows;
  const payload = async (nid: string, at: string) =>
    (await env.db.query('select public.push_payload($1, $2) p', [nid, at])).rows[0].p as { kind: string; title: string; body: string; url: string; tag: string } | null;

  it('puts likes on the bell once per liker and takes them away on unlike', async () => {
    const ann = await pilot(), fan = await pilot();
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));
    const id = await postBy(ann);

    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true }));
    await ok(ann.client.rpc('like_post', { p_post: id, p_like: true })); // own like: nothing
    let rows = await bell(ann);
    expect(rows).toEqual([expect.objectContaining({ kind: 'post_like', seed: fan.seed, post: id, read: false })]);

    await ok(ann.client.rpc('read_notifications'));
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: false }));
    expect(await bell(ann)).toEqual([]);
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true }));
    rows = await bell(ann);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.read).toBe(false);
    // The liker's own bell stays empty.
    expect(await bell(fan)).toEqual([]);
  });

  it('puts each comment on the bell with its text and removes it when deleted', async () => {
    const ann = await pilot(), fan = await pilot();
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));
    const id = await postBy(ann);

    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: 'Smooth landing!' }));
    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: 'Again?' }));
    await ok(ann.client.rpc('add_comment', { p_post: id, p_body: 'Thanks' })); // own comment: nothing
    const rows = await bell(ann);
    expect(rows.map((r) => r.preview).sort()).toEqual(['Again?', 'Smooth landing!']);
    expect(rows.every((r) => r.kind === 'post_comment' && r.post === id && r.seed === fan.seed)).toBe(true);

    const comments = await ok(ann.client.rpc('post_comments', { p_post: id })) as { id: number; body: string }[];
    await ok(fan.client.rpc('delete_comment', { p_id: comments.find((c) => c.body === 'Again?')!.id }));
    expect((await bell(ann)).map((r) => r.preview)).toEqual(['Smooth landing!']);
  });

  it('sends nothing from blocked pilots and hides their old rows', async () => {
    const ann = await pilot(), fan = await pilot();
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));
    const id = await postBy(ann);
    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: 'Hello' }));
    expect(await bell(ann)).toHaveLength(1);
    await ok(ann.client.rpc('block_pilot', { p_seed: fan.seed, p_block: true }));
    expect(await bell(ann)).toEqual([]);
  });

  it('pushes likes and comments only when opted in, opening the post', async () => {
    const ann = await pilot(), fan = await pilot();
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));
    const id = await postBy(ann);

    // No device: nothing queued.
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true }));
    expect(await pushJobs(ann)).toEqual([]);

    await register(ann);
    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: 'Great views over the ridge' }));
    let jobs = await pushJobs(ann);
    expect(jobs).toHaveLength(1);
    const p = await payload(jobs[0]!.nid, jobs[0]!.at);
    expect(p).toMatchObject({ kind: 'post_comment', title: fan.name, body: 'commented: Great views over the ridge', url: `/post/${id}?comment=1` });

    await ok(fan.client.rpc('like_post', { p_post: id, p_like: false }));
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true }));
    jobs = await pushJobs(ann);
    expect(jobs).toHaveLength(2);
    expect(await payload(jobs[1]!.nid, jobs[1]!.at)).toMatchObject({ kind: 'post_like', title: fan.name, body: 'liked your post', url: `/post/${id}` });

    // Switched off: nothing more queued.
    await ok(ann.client.from('profiles').update({ push_post_activity: false }).eq('id', ann.id));
    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: 'One more' }));
    expect(await pushJobs(ann)).toHaveLength(2);
  });
});

