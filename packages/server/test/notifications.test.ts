/**
 * The notification bell (follow requests, approvals, new followers, messages)
 * and follower, following and mutual counts on profiles. In the app only:
 * nothing is pushed. Skipped when no local Supabase is running.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');
interface Note { id: number; kind: string; seed: string; display_name: string; read: boolean; preview: string | null; following: boolean }

describe.runIf(cfg)('notifications and mutuals (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  afterAll(async () => { await env.db.end(); });

  async function pilot(opts: { private?: boolean } = {}) {
    const p = await env.newPilot();
    const name = `Nt${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const up = await p.client.from('profiles').update({ discoverable: true, display_name: name, ...(opts.private === false ? { private_account: false } : {}) }).eq('id', p.id);
    if (up.error) throw up.error;
    return { ...p, seed: md5(p.id), name };
  }
  type Pilot = Awaited<ReturnType<typeof pilot>>;
  const rpc = async (c: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data;
  };

  const say = async (x: { client: SupabaseClient }, y: { seed: string }, body: string) =>
    rpc(x.client, 'send_message', { p_conv: await rpc(x.client, 'open_direct', { p_seed: y.seed }), p_body: body });
  const view = async (x: { client: SupabaseClient }, y: { seed: string }, before?: number) =>
    rpc(x.client, 'conversation', { p_conv: await rpc(x.client, 'open_direct', { p_seed: y.seed }), p_before: before ?? null });
  const notes = async (p: Pilot) => (await rpc(p.client, 'my_notifications')) as Note[];
  const unread = async (p: Pilot) => (await rpc(p.client, 'unread_notifications')) as number;
  const follow = async (a: Pilot, b: Pilot) => {
    if ((await rpc(a.client, 'follow_pilot', { p_seed: b.seed })) === 'requested') await rpc(b.client, 'answer_follow_request', { p_seed: a.seed, p_accept: true });
  };

  it('tells a private pilot about requests, and the asker about approval', async () => {
    const owner = await pilot();
    const fan = await pilot();
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });
    expect(await unread(owner)).toBe(1);
    const [req] = await notes(owner);
    expect(req).toMatchObject({ kind: 'follow_request', seed: fan.seed, display_name: fan.name, read: false });
    expect(JSON.stringify(req)).not.toContain(fan.id);

    // Cancelling the request takes it away; asking again brings it back.
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed, p_follow: false });
    expect(await notes(owner)).toEqual([]);
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });

    await rpc(owner.client, 'answer_follow_request', { p_seed: fan.seed, p_accept: true });
    // The request is gone; the owner approved it, so no "new follower" for them.
    expect(await notes(owner)).toEqual([]);
    const [ok] = await notes(fan);
    expect(ok).toMatchObject({ kind: 'follow_accepted', seed: owner.seed, read: false, following: true });

    // Opening the bell reads it.
    await rpc(fan.client, 'read_notifications');
    expect(await unread(fan)).toBe(0);
    expect((await notes(fan))[0]!.read).toBe(true);
  });

  it('tells a public pilot about new followers, and forgets an unfollow', async () => {
    const pub = await pilot({ private: false });
    const fan = await pilot();
    await rpc(fan.client, 'follow_pilot', { p_seed: pub.seed });
    expect(await notes(pub)).toMatchObject([{ kind: 'new_follower', seed: fan.seed, following: false }]);
    await rpc(fan.client, 'follow_pilot', { p_seed: pub.seed, p_follow: false });
    expect(await notes(pub)).toEqual([]);
  });

  it('keeps one message notification per conversation, read when the conversation is opened', async () => {
    const a = await pilot();
    const b = await pilot();
    await follow(a, b); await follow(b, a);
    await rpc(b.client, 'read_notifications');
    await say(a, b, 'Flying Saturday?');
    await say(a, b, 'Wheels up 16Z');
    const msgs = (await notes(b)).filter((n) => n.kind === 'message');
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ seed: a.seed, preview: 'Wheels up 16Z', read: false });
    expect(await unread(b)).toBe(1);
    // The bell doesn't read messages; the conversation does.
    await rpc(b.client, 'read_notifications');
    expect(await unread(b)).toBe(1);
    await view(b, a);
    expect(await unread(b)).toBe(0);
    // A reply notifies the other side, and a new message brings it back unread.
    await say(b, a, 'Yes!');
    expect((await notes(a)).find((n) => n.kind === 'message')).toMatchObject({ seed: b.seed, preview: 'Yes!', read: false });
    await say(a, b, 'See you there');
    expect(await unread(b)).toBe(1);

    // A block clears both sides.
    await rpc(b.client, 'block_pilot', { p_seed: a.seed, p_block: true });
    expect(await notes(a)).toEqual([]);
    expect(await notes(b)).toEqual([]);
  });

  it('shows follower, following and mutual counts, with names only of pilots I can see', async () => {
    const me = await pilot();
    const target = await pilot();
    const friend1 = await pilot();
    const friend2 = await pilot();
    const friend3 = await pilot();
    for (const f of [friend1, friend2, friend3]) { await follow(me, f); await follow(f, target); }
    await follow(target, me);
    // friend3 stops being findable: still counted, never named.
    await friend3.client.from('profiles').update({ discoverable: false }).eq('id', friend3.id);

    const p = (await rpc(me.client, 'pilot_profile', { p_seed: target.seed })) as Record<string, unknown>;
    expect(p.followers).toBe(3);
    expect(p.following_count).toBe(1);
    expect(p.mutuals).toBe(3);
    expect((p.mutual_names as string[]).sort()).toEqual([friend1.name, friend2.name].sort());

    const own = (await rpc(me.client, 'pilot_profile', { p_seed: me.seed })) as Record<string, unknown>;
    expect(own.mutuals).toBe(0);
    expect(await rpc(me.client, 'my_follow_counts')).toEqual({ followers: 1, following: 3, requests: 0 });
  });
});
