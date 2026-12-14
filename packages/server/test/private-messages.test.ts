/**
 * Private accounts (follow requests) and messages between pilots who follow
 * each other, with report and block. Skipped when no local Supabase is running.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { runUntilEmpty, type ProcessDeps } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

describe.runIf(cfg)('private accounts and messages (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  const deps: ProcessDeps = { db: env.db, storage: env.storage, allSeasonsOpen: true };
  afterAll(async () => { await env.db.end(); });

  async function pilot(opts: { private?: boolean; name?: string } = {}) {
    const p = await env.newPilot();
    const name = opts.name ?? `Pm${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const up = await p.client.from('profiles').update({ discoverable: true, display_name: name, ...(opts.private === false ? { private_account: false } : {}) }).eq('id', p.id);
    if (up.error) throw up.error;
    return { ...p, seed: md5(p.id), name };
  }
  const rpc = async (c: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data;
  };

  const say = async (x: { client: SupabaseClient }, y: { seed: string }, body: string) =>
    rpc(x.client, 'send_message', { p_conv: await rpc(x.client, 'open_direct', { p_seed: y.seed }), p_body: body });
  const trySay = async (x: { client: SupabaseClient }, y: { seed: string }, body: string) => {
    const c = await x.client.rpc('open_direct', { p_seed: y.seed });
    if (c.error) return c.error;
    return (await x.client.rpc('send_message', { p_conv: c.data, p_body: body })).error;
  };
  const view = async (x: { client: SupabaseClient }, y: { seed: string }, before?: number) =>
    rpc(x.client, 'conversation', { p_conv: await rpc(x.client, 'open_direct', { p_seed: y.seed }), p_before: before ?? null });
  const followBoth = async (a: Awaited<ReturnType<typeof pilot>>, b: Awaited<ReturnType<typeof pilot>>) => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      if ((await rpc(x.client, 'follow_pilot', { p_seed: y.seed })) === 'requested') await rpc(y.client, 'answer_follow_request', { p_seed: x.seed, p_accept: true });
    }
  };

  it('is private by default: following asks first, and posts wait for approval', async () => {
    const priv = await pilot();
    const fan = await pilot();
    expect((await env.db.query('select private_account from public.profiles where id = $1', [priv.id])).rows[0].private_account).toBe(true);
    const { flightId } = await env.upload(priv, 'cybw-circuits.gpx');
    await runUntilEmpty(deps);
    const post = await rpc(priv.client, 'create_post', { p_flight: flightId, p_caption: 'Private circuits', p_show_map: true, p_photos: 0 });
    await rpc(priv.client, 'publish_post', { p_post: post });

    expect(await rpc(fan.client, 'follow_pilot', { p_seed: priv.seed })).toBe('requested');
    expect(await rpc(fan.client, 'pilot_profile', { p_seed: priv.seed })).toMatchObject({ private: true, following: false, requested: true, counts: { followers: 0 } });
    expect(await rpc(fan.client, 'feed', { p_seed: priv.seed })).toEqual([]);
    const reqs = await rpc(priv.client, 'my_follow_requests') as { seed: string; display_name: string }[];
    expect(reqs.map((r) => r.display_name)).toEqual([fan.name]);
    expect(JSON.stringify(reqs)).not.toContain(fan.id);

    // Cancel and ask again; then approve.
    expect(await rpc(fan.client, 'follow_pilot', { p_seed: priv.seed, p_follow: false })).toBe('unfollowed');
    expect(await rpc(priv.client, 'my_follow_requests')).toEqual([]);
    await rpc(fan.client, 'follow_pilot', { p_seed: priv.seed });
    await rpc(priv.client, 'answer_follow_request', { p_seed: fan.seed, p_accept: true });
    expect(await rpc(fan.client, 'pilot_profile', { p_seed: priv.seed })).toMatchObject({ following: true, requested: false, counts: { followers: 1 } });
    expect((await rpc(fan.client, 'feed', { p_seed: priv.seed }) as unknown[]).length).toBe(1);
    expect((await rpc(priv.client, 'my_followers') as { seed: string }[]).map((f) => f.seed)).toEqual([fan.seed]);

    // Remove a follower: the posts go with them.
    await rpc(priv.client, 'remove_follower', { p_seed: fan.seed });
    expect(await rpc(fan.client, 'feed', { p_seed: priv.seed })).toEqual([]);
    // A declined request leaves nothing behind.
    await rpc(fan.client, 'follow_pilot', { p_seed: priv.seed });
    await rpc(priv.client, 'answer_follow_request', { p_seed: fan.seed, p_accept: false });
    expect(await rpc(fan.client, 'pilot_profile', { p_seed: priv.seed })).toMatchObject({ following: false, requested: false });
    expect((await priv.client.rpc('answer_follow_request', { p_seed: fan.seed, p_accept: true })).error?.message).toMatch(/no longer there/);
  });

  it('follows a public account at once, and going public approves everyone waiting', async () => {
    const pub = await pilot({ private: false });
    const a = await pilot();
    expect(await rpc(a.client, 'follow_pilot', { p_seed: pub.seed })).toBe('following');
    const priv = await pilot();
    const b = await pilot(), c = await pilot();
    await rpc(b.client, 'follow_pilot', { p_seed: priv.seed });
    await rpc(c.client, 'follow_pilot', { p_seed: priv.seed });
    await priv.client.from('profiles').update({ private_account: false }).eq('id', priv.id);
    expect(await rpc(priv.client, 'my_follow_requests')).toEqual([]);
    expect((await rpc(priv.client, 'my_followers') as unknown[]).length).toBe(2);
    // Users can't write follows or requests directly.
    expect((await a.client.from('follow_requests').insert({ requester: a.id, target: priv.id })).error).not.toBeNull();
  });

  it('lets pilots who follow each other message, marks read, and stops when a follow ends', async () => {
    const ann = await pilot(), bob = await pilot();
    expect((await trySay(ann, bob, 'Hi'))?.message).toMatch(/follow you and whom you follow/);
    // One way isn't enough.
    await rpc(ann.client, 'follow_pilot', { p_seed: bob.seed });
    await rpc(bob.client, 'answer_follow_request', { p_seed: ann.seed, p_accept: true });
    expect((await trySay(ann, bob, 'Hi'))).not.toBeNull();
    await followBoth(ann, bob);
    expect(await rpc(ann.client, 'pilot_profile', { p_seed: bob.seed })).toMatchObject({ can_message: true, follows_you: true });

    await say(ann, bob, '  Flying to Olds Saturday?  ');
    await say(ann, bob, 'Weather looks good.');
    expect((await trySay(ann, bob, '   '))?.message).toMatch(/Write something/);
    expect((await trySay(ann, bob, 'x'.repeat(1001)))?.message).toMatch(/1,000/);
    expect((await trySay(ann, bob, 'what a sh1t crosswind'))?.message).toMatch(/message isn't allowed/);

    expect(await rpc(bob.client, 'unread_messages')).toBe(2);
    const list = await rpc(bob.client, 'my_conversations') as { seed: string; last_body: string; unread: number; last_mine: boolean }[];
    expect(list).toEqual([expect.objectContaining({ seed: ann.seed, last_body: 'Weather looks good.', unread: 2, last_mine: false })]);
    expect(JSON.stringify(list)).not.toContain(ann.id);
    const conv = await view(bob, ann) as { messages: { body: string; mine: boolean; id: number }[]; can_message: boolean };
    expect(conv.messages.map((m) => [m.body, m.mine])).toEqual([['Flying to Olds Saturday?', false], ['Weather looks good.', false]]);
    expect(await rpc(bob.client, 'unread_messages')).toBe(0);
    // The sender sees it was read.
    await say(bob, ann, 'Yes! Meet at the pumps.');
    const annView = await view(ann, bob) as { id: string; members: { seed: string; read_id: number; delivered_id: number }[]; messages: { id: number }[] };
    expect(annView.members.find((m) => m.seed === bob.seed)).toMatchObject({ read_id: annView.messages[2]!.id });
    // Paging: older than a given id.
    expect((await view(ann, bob, annView.messages[1]!.id) as { messages: unknown[] }).messages).toHaveLength(1);
    // Messages are closed to direct reads.
    expect((await ann.client.from('messages').select('*')).data).toEqual([]);
    expect((await ann.client.from('conversations').select('*')).data).toEqual([]);
    // Someone else can't read it.
    const eve = await pilot();
    expect((await eve.client.rpc('conversation', { p_conv: annView.id })).error?.message).toMatch(/couldn't find/);
    expect((await eve.client.rpc('open_direct', { p_seed: ann.seed })).error?.message).toMatch(/follow you and whom you follow/);

    // Unfollowing ends writing; the history stays readable.
    await rpc(bob.client, 'follow_pilot', { p_seed: ann.seed, p_follow: false });
    expect((await trySay(ann, bob, 'Still there?'))).not.toBeNull();
    expect((await rpc(ann.client, 'my_conversations') as { can_message: boolean }[])[0]!.can_message).toBe(false);
  });

  it('reports a message (keeping its text) and a block hides the conversation both ways', async () => {
    const ann = await pilot(), bob = await pilot();
    await followBoth(ann, bob);
    const id = await say(bob, ann, 'Buy cheap avgas here') as number;
    expect((await bob.client.rpc('report_content', { p_kind: 'message', p_ref: String(id), p_reason: 'message' })).error?.message).toMatch(/couldn't find/);
    const eve = await pilot();
    expect((await eve.client.rpc('report_content', { p_kind: 'message', p_ref: String(id), p_reason: 'message' })).error?.message).toMatch(/couldn't find/);
    await rpc(ann.client, 'report_content', { p_kind: 'message', p_ref: String(id), p_reason: 'message', p_note: 'spam' });
    const r = (await env.db.query('select reason, target_pilot, shown_name from public.reports where target_message = $1', [id])).rows[0];
    expect(r).toMatchObject({ reason: 'message', target_pilot: bob.id });
    expect(r.shown_name).toContain('Buy cheap avgas here');
    // The operator removes it: both see "removed", not the text.
    await env.db.query('update public.messages set removed_at = now() where id = $1', [id]);
    const after = await view(bob, ann) as { messages: { body: string | null; removed: boolean }[] };
    expect(after.messages[0]).toMatchObject({ body: null, removed: true });

    await rpc(ann.client, 'block_pilot', { p_seed: bob.seed });
    expect(await rpc(ann.client, 'my_conversations')).toEqual([]);
    expect(await rpc(bob.client, 'my_conversations')).toEqual([]);
    expect((await bob.client.rpc('open_direct', { p_seed: ann.seed })).error?.message).toMatch(/couldn't find/);
    expect((await trySay(bob, ann, 'hello?'))).not.toBeNull();
    // A block also clears follow requests.
    const carl = await pilot();
    await rpc(carl.client, 'follow_pilot', { p_seed: ann.seed });
    await rpc(ann.client, 'block_pilot', { p_seed: carl.seed });
    expect(await rpc(ann.client, 'my_follow_requests')).toEqual([]);
  });
});
