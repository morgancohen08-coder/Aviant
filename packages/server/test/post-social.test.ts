/**
 * Likes, comments and sharing on flight posts: only pilots who may see a post
 * can like, comment on or share it; comments are filtered, reportable and
 * deletable by their writer or the post's author; a post shared into a chat
 * shows only to members who may see it. Skipped when no local Supabase is running.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOurAirports } from '@airspace/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importAirports, runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv, SAMPLES } from './helpers.ts';

const cfg = localSupabase();
const md5 = async (s: string) => (await import('node:crypto')).createHash('md5').update(s).digest('hex');

describe.runIf(cfg)('post likes, comments and sharing (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };

  beforeAll(async () => {
    await env.db.query(`update public.jobs set status = 'done' where status = 'pending'`);
    await importAirports(env.db, parseOurAirports(readFileSync(join(SAMPLES, 'airports/ourairports-alberta.csv'), 'utf8')));
  });
  afterAll(async () => { await env.db.end(); });

  async function pilot(isPrivate = false) {
    const p = await env.newPilot();
    await p.client.from('profiles').update({ discoverable: true, private_account: isPrivate }).eq('id', p.id);
    return { ...p, seed: await md5(p.id) };
  }
  async function postBy(p: { id: string; client: SupabaseClient }) {
    const { flightId } = await env.upload(p, 'cybw-cyqf.gpx', 'C-GSOC');
    await runUntilEmpty(deps);
    const made = await p.client.rpc('create_post', { p_flight: flightId, p_caption: 'Over the foothills', p_show_map: true, p_photos: 0 });
    if (made.error) throw made.error;
    const pub = await p.client.rpc('publish_post', { p_post: made.data, p_sizes: [] });
    if (pub.error) throw pub.error;
    return made.data as string;
  }
  const ok = async <T>(q: PromiseLike<{ data: T; error: unknown }>) => { const r = await q; if (r.error) throw r.error; return r.data; };
  const social = (c: SupabaseClient, id: string) => ok(c.rpc('post_social', { p_posts: [id] })) as Promise<{ post_id: string; likes: number; liked: boolean; comments: number }[]>;

  it('lets followers like and comment, and nobody else', async () => {
    const ann = await pilot();
    const fan = await pilot();
    const stranger = await pilot();
    const id = await postBy(ann);
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));

    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true }));
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: true })); // twice is still one
    await ok(ann.client.rpc('like_post', { p_post: id, p_like: true }));
    expect(await social(fan.client, id)).toEqual([{ post_id: id, likes: 2, liked: true, comments: 0 }]);

    // A stranger can't see it, so can't like, comment, read comments or count them.
    expect((await stranger.client.rpc('like_post', { p_post: id, p_like: true })).error?.message).toMatch(/isn't available/);
    expect((await stranger.client.rpc('add_comment', { p_post: id, p_body: 'Hi' })).error?.message).toMatch(/isn't available/);
    expect((await stranger.client.rpc('post_comments', { p_post: id })).error).toBeTruthy();
    expect(await social(stranger.client, id)).toEqual([]);

    await ok(fan.client.rpc('add_comment', { p_post: id, p_body: '  Nice landing!  ' }));
    const list = await ok(ann.client.rpc('post_comments', { p_post: id })) as { body: string; mine: boolean; can_delete: boolean; seed: string }[];
    expect(list).toEqual([expect.objectContaining({ body: 'Nice landing!', mine: false, can_delete: true, seed: fan.seed })]);
    expect((await social(ann.client, id))[0]).toMatchObject({ likes: 2, comments: 1 });

    // Unlike.
    await ok(fan.client.rpc('like_post', { p_post: id, p_like: false }));
    expect((await social(fan.client, id))[0]).toMatchObject({ likes: 1, liked: false });

    // Pilots can't write the tables directly.
    expect((await fan.client.from('post_comments').insert({ post_id: id, author: fan.id, body: 'sneaky' })).error).toBeTruthy();
    expect((await fan.client.from('post_likes').insert({ post_id: id, pilot: fan.id })).error).toBeTruthy();
  });

  it('filters words, deletes by writer or post author, and takes a comment down after three reports', async () => {
    const ann = await pilot();
    const fans = [await pilot(), await pilot(), await pilot(), await pilot()];
    const id = await postBy(ann);
    for (const f of fans) await ok(f.client.rpc('follow_pilot', { p_seed: ann.seed }));
    const term = `zzbad${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6)}`;
    await env.db.query('insert into public.blocked_terms (term, whole_word) values ($1, true) on conflict do nothing', [term]);
    expect((await fans[0]!.client.rpc('add_comment', { p_post: id, p_body: `you ${term}` })).error?.message).toMatch(/isn't allowed/);
    expect((await fans[0]!.client.rpc('add_comment', { p_post: id, p_body: '   ' })).error?.message).toMatch(/Write something/);

    const own = await ok(fans[0]!.client.rpc('add_comment', { p_post: id, p_body: 'Mine to delete' })) as number;
    const other = await ok(fans[1]!.client.rpc('add_comment', { p_post: id, p_body: 'Ann deletes this' })) as number;
    const rude = await ok(fans[1]!.client.rpc('add_comment', { p_post: id, p_body: 'Reported one' })) as number;
    // Someone else's comment on someone else's post: no.
    expect((await fans[2]!.client.rpc('delete_comment', { p_id: own })).error).toBeTruthy();
    await ok(fans[0]!.client.rpc('delete_comment', { p_id: own }));
    await ok(ann.client.rpc('delete_comment', { p_id: other }));
    expect((await fans[0]!.client.rpc('report_content', { p_kind: 'comment', p_ref: String(rude), p_reason: 'comment' })).error).toBeNull();
    expect((await fans[1]!.client.rpc('report_content', { p_kind: 'comment', p_ref: String(rude), p_reason: 'comment' })).error?.message).toMatch(/yourself/);
    await ok(fans[2]!.client.rpc('report_content', { p_kind: 'comment', p_ref: String(rude), p_reason: 'comment' }));
    expect((await ok(ann.client.rpc('post_comments', { p_post: id })) as unknown[]).length).toBe(1);
    await ok(fans[3]!.client.rpc('report_content', { p_kind: 'comment', p_ref: String(rude), p_reason: 'comment' }));
    expect(await ok(ann.client.rpc('post_comments', { p_post: id }))).toEqual([]);
    const { rows } = await env.db.query(`select shown_name from public.reports where reason = 'comment' and note is null order by id desc limit 1`);
    expect(rows[0]!.shown_name).toMatch(/Reported one/);
  });

  it('hides comments from pilots who blocked each other', async () => {
    const ann = await pilot();
    const fan = await pilot();
    const troll = await pilot();
    const id = await postBy(ann);
    await ok(fan.client.rpc('follow_pilot', { p_seed: ann.seed }));
    await ok(troll.client.rpc('follow_pilot', { p_seed: ann.seed }));
    await ok(troll.client.rpc('add_comment', { p_post: id, p_body: 'Hello there' }));
    await ok(fan.client.rpc('block_pilot', { p_seed: troll.seed, p_block: true }));
    expect(await ok(fan.client.rpc('post_comments', { p_post: id }))).toEqual([]);
    expect((await ok(ann.client.rpc('post_comments', { p_post: id })) as unknown[]).length).toBe(1);
  });

  it('shares a post into a chat, shown only to members who may see it', async () => {
    const ann = await pilot(true); // private: only approved followers see her posts
    const bob = await pilot();
    const cat = await pilot();
    const id = await postBy(ann);
    // Bob follows Ann (approved) and is friends with Cat (both ways), who doesn't follow Ann.
    await ok(bob.client.rpc('follow_pilot', { p_seed: ann.seed }));
    await ok(ann.client.rpc('answer_follow_request', { p_seed: bob.seed, p_accept: true }));
    await ok(bob.client.rpc('follow_pilot', { p_seed: cat.seed }));
    await ok(cat.client.rpc('follow_pilot', { p_seed: bob.seed }));
    const conv = await ok(bob.client.rpc('open_direct', { p_seed: cat.seed })) as string;

    // Cat can't share what she can't see.
    expect((await cat.client.rpc('share_post', { p_conv: conv, p_post: id })).error?.message).toMatch(/isn't available/);
    await ok(bob.client.rpc('share_post', { p_conv: conv, p_post: id }));

    type Msg = { kind: string; post: { id: string; caption: string } | null };
    const forBob = (await ok(bob.client.rpc('conversation', { p_conv: conv })) as { messages: Msg[] }).messages;
    expect(forBob.at(-1)).toMatchObject({ kind: 'post', post: { id, caption: 'Over the foothills' } });
    const forCat = (await ok(cat.client.rpc('conversation', { p_conv: conv })) as { messages: Msg[] }).messages;
    expect(forCat.at(-1)).toMatchObject({ kind: 'post', post: null });
    const list = await ok(cat.client.rpc('my_conversations')) as { id: string; last_body: string }[];
    expect(list.find((c) => c.id === conv)?.last_body).toBe('Shared a post');

    // Once Cat follows Ann (approved), the same message shows the post.
    await ok(cat.client.rpc('follow_pilot', { p_seed: ann.seed }));
    await ok(ann.client.rpc('answer_follow_request', { p_seed: cat.seed, p_accept: true }));
    const later = (await ok(cat.client.rpc('conversation', { p_conv: conv })) as { messages: Msg[] }).messages;
    expect(later.at(-1)?.post?.id).toBe(id);
  });
});
