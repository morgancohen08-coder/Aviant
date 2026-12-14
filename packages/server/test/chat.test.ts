/**
 * Chat upgrade: delivered and seen receipts, reactions, stickers, photos,
 * group chats and private nicknames. Skipped when no local Supabase is running.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { REACTIONS, STICKERS } from '@airspace/core';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');
// A tiny valid JPEG is not needed: the bucket checks the type label and size only.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

interface Member { seed: string; name: string; nickname: string | null; is_me: boolean; delivered_id: number; read_id: number }
interface Msg { id: number; kind: string; body: string | null; sticker: string | null; photo: { path: string } | null; mine: boolean; reactions: { emoji: string; mine: boolean }[] }
interface Conv { id: string; kind: string; title: string; can_message: boolean; members: Member[]; messages: Msg[] }

describe.runIf(cfg)('chat (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  afterAll(async () => { await env.db.end(); });

  async function pilot() {
    const p = await env.newPilot();
    const name = `Ch${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const up = await p.client.from('profiles').update({ discoverable: true, display_name: name, private_account: false }).eq('id', p.id);
    if (up.error) throw up.error;
    return { ...p, seed: md5(p.id), name };
  }
  type Pilot = Awaited<ReturnType<typeof pilot>>;
  const rpc = async (c: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data;
  };
  const friends = async (...ps: Pilot[]) => {
    for (const a of ps) for (const b of ps) if (a !== b) await rpc(a.client, 'follow_pilot', { p_seed: b.seed });
  };
  const direct = async (a: Pilot, b: Pilot) => await rpc(a.client, 'open_direct', { p_seed: b.seed }) as string;
  const send = (p: Pilot, conv: string, body: string, extra: Record<string, unknown> = {}) =>
    rpc(p.client, 'send_message', { p_conv: conv, p_body: body, ...extra }) as Promise<number>;
  const open = (p: Pilot, conv: string) => rpc(p.client, 'conversation', { p_conv: conv }) as Promise<Conv>;

  it('keeps stickers in step with the app', async () => {
    const { rows } = await env.db.query<{ ok: boolean }>('select public.valid_sticker(s) as ok from unnest($1::text[]) s', [STICKERS.map((s) => s.id)]);
    expect(rows.every((r) => r.ok)).toBe(true);
    const n = await env.db.query(`select count(*)::int as n from regexp_matches(pg_get_functiondef('public.valid_sticker(text)'::regprocedure), '''[a-z-]+''', 'g')`);
    expect(n.rows[0].n).toBe(STICKERS.length);
    const check = await env.db.query(`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'public.message_reactions'::regclass and contype = 'c'`);
    for (const e of REACTIONS) expect(check.rows[0].d).toContain(e);
    expect(check.rows[0].d.match(/'[^']+'/g)).toHaveLength(REACTIONS.length);
  });

  it('marks messages sent, delivered and seen', async () => {
    const ann = await pilot(), bob = await pilot();
    await friends(ann, bob);
    const c = await direct(ann, bob);
    expect(await direct(bob, ann)).toBe(c);
    const id = await send(ann, c, 'Wheels up at 16Z?');
    const them = async () => (await open(ann, c)).members.find((m) => !m.is_me)!;
    expect(await them()).toMatchObject({ delivered_id: 0, read_id: 0 });
    // Bob's app polls: delivered, not seen.
    await rpc(bob.client, 'messages_delivered');
    expect(await them()).toMatchObject({ delivered_id: id, read_id: 0 });
    expect(await rpc(bob.client, 'unread_messages')).toBe(1);
    await open(bob, c);
    expect(await them()).toMatchObject({ delivered_id: id, read_id: id });
    expect(await rpc(bob.client, 'unread_messages')).toBe(0);
  });

  it('sends stickers and reactions, and refuses odd ones', async () => {
    const ann = await pilot(), bob = await pilot();
    await friends(ann, bob);
    const c = await direct(ann, bob);
    const s = await send(ann, c, '', { p_kind: 'sticker', p_sticker: 'greaser' });
    expect((await ann.client.rpc('send_message', { p_conv: c, p_kind: 'sticker', p_sticker: 'smiley' })).error?.message).toMatch(/sticker/);
    expect((await ann.client.rpc('send_message', { p_conv: c, p_kind: 'video' })).error).not.toBeNull();
    await rpc(bob.client, 'react_message', { p_id: s, p_emoji: '🔥' });
    await rpc(bob.client, 'react_message', { p_id: s, p_emoji: '✈️' });
    expect((await bob.client.rpc('react_message', { p_id: s, p_emoji: '💩' })).error).not.toBeNull();
    const view = await open(ann, c);
    expect(view.messages[0]).toMatchObject({ kind: 'sticker', sticker: 'greaser', body: null, reactions: [{ emoji: '✈️', mine: false }] });
    await rpc(bob.client, 'react_message', { p_id: s, p_emoji: null });
    expect((await open(ann, c)).messages[0]!.reactions).toEqual([]);
    expect((await rpc(bob.client, 'my_conversations') as { last_body: string }[])[0]!.last_body).toBe('Sticker');
    // Someone outside can't react.
    const eve = await pilot();
    expect((await eve.client.rpc('react_message', { p_id: s, p_emoji: '👍' })).error).not.toBeNull();
  });

  it('shares photos only with the conversation, and removes the file with the message', async () => {
    const ann = await pilot(), bob = await pilot(), eve = await pilot();
    await friends(ann, bob);
    const c = await direct(ann, bob);
    const path = `${c}/${randomUUID()}.jpg`;
    // Not in this conversation: can't upload into it.
    expect((await eve.client.storage.from('message-photos').upload(path, JPEG, { contentType: 'image/jpeg' })).error).not.toBeNull();
    // Not uploaded: can't send it.
    expect((await ann.client.rpc('send_message', { p_conv: c, p_kind: 'photo', p_photo: path, p_w: 1440, p_h: 1080 })).error?.message).toMatch(/didn't upload/);
    expect((await ann.client.storage.from('message-photos').upload(path, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    // Bob can't send Ann's photo as his own.
    expect((await bob.client.rpc('send_message', { p_conv: c, p_kind: 'photo', p_photo: path })).error).not.toBeNull();
    const id = await send(ann, c, '', { p_kind: 'photo', p_photo: path, p_w: 1440, p_h: 1080 });
    expect((await open(bob, c)).messages[0]).toMatchObject({ kind: 'photo', photo: { path, w: 1440, h: 1080 } });
    expect((await bob.client.storage.from('message-photos').createSignedUrl(path, 60)).error).toBeNull();
    expect((await eve.client.storage.from('message-photos').createSignedUrl(path, 60)).error).not.toBeNull();
    expect((await rpc(bob.client, 'my_conversations') as { last_body: string }[])[0]!.last_body).toBe('Photo');
    // Operator removes it: the file is queued for deletion and hidden from both.
    await env.db.query('update public.messages set removed_at = now() where id = $1', [id]);
    expect((await open(bob, c)).messages[0]).toMatchObject({ removed: true, photo: null });
    const job = await env.db.query(`select payload from public.jobs where kind = 'delete_file' and payload->>'path' = $1`, [path]);
    expect(job.rows[0].payload).toMatchObject({ bucket: 'message-photos', path });
    expect((await bob.client.storage.from('message-photos').createSignedUrl(path, 60)).error).not.toBeNull();
  });

  it('runs group chats: friends only, adding, renaming, leaving, and per-member seen', async () => {
    const ann = await pilot(), bob = await pilot(), cat = await pilot(), dan = await pilot(), stranger = await pilot();
    await friends(ann, bob, cat);
    await friends(bob, dan);
    expect((await ann.client.rpc('create_group', { p_title: 'Olds fly-out', p_seeds: [bob.seed] })).error?.message).toMatch(/at least two/);
    expect((await ann.client.rpc('create_group', { p_title: 'Olds fly-out', p_seeds: [bob.seed, stranger.seed] })).error?.message).toMatch(/follow you/);
    expect((await ann.client.rpc('create_group', { p_title: ' ', p_seeds: [bob.seed, cat.seed] })).error?.message).toMatch(/name/);
    const g = await rpc(ann.client, 'create_group', { p_title: 'Olds fly-out', p_seeds: [bob.seed, cat.seed] }) as string;

    const m1 = await send(ann, g, 'Saturday 16Z?');
    expect(await rpc(bob.client, 'unread_messages')).toBe(1);
    const bobList = await rpc(bob.client, 'my_conversations') as { id: string; kind: string; title: string; members: number; last_sender: string }[];
    expect(bobList[0]).toMatchObject({ id: g, kind: 'group', title: 'Olds fly-out', members: 3, last_sender: ann.name });
    const bobNote = (await rpc(bob.client, 'my_notifications') as { kind: string; conversation: string; group: string; preview: string }[]).find((n) => n.kind === 'message');
    expect(bobNote).toMatchObject({ conversation: g, group: 'Olds fly-out', preview: 'Saturday 16Z?' });
    await open(bob, g);
    const seen = (await open(ann, g)).members.filter((m) => !m.is_me && m.read_id >= m1).map((m) => m.seed);
    expect(seen).toEqual([bob.seed]);

    // Bob adds his friend Dan (not Ann's friend); Dan sees only what comes after.
    await rpc(bob.client, 'add_group_members', { p_conv: g, p_seeds: [dan.seed] });
    expect((await ann.client.rpc('add_group_members', { p_conv: g, p_seeds: [stranger.seed] })).error).not.toBeNull();
    expect(await rpc(dan.client, 'unread_messages')).toBe(0);
    await send(dan, g, 'Count me in');
    expect((await open(ann, g)).messages.map((m) => m.body)).toEqual(['Saturday 16Z?', 'Count me in']);
    await rpc(cat.client, 'rename_group', { p_conv: g, p_title: 'Olds Saturday' });
    expect((await open(ann, g)).title).toBe('Olds Saturday');
    expect((await cat.client.rpc('rename_group', { p_conv: g, p_title: 'what a sh1t trip' })).error?.message).toMatch(/isn't allowed/);

    // Leaving: no more reading or writing, and the notification goes.
    await rpc(cat.client, 'leave_group', { p_conv: g });
    expect((await cat.client.rpc('conversation', { p_conv: g })).error?.message).toMatch(/couldn't find/);
    expect((await cat.client.rpc('send_message', { p_conv: g, p_body: 'hi' })).error?.message).toMatch(/not in this group/);
    expect(await rpc(cat.client, 'my_conversations')).toEqual([]);
    expect((await rpc(cat.client, 'my_notifications') as { kind: string }[]).filter((n) => n.kind === 'message')).toEqual([]);
    expect((await open(ann, g)).members.map((m) => m.seed).sort()).toEqual([ann.seed, bob.seed, dan.seed].sort());

    // Ann blocks Dan: his messages disappear for her, and he doesn't notify her.
    await rpc(ann.client, 'block_pilot', { p_seed: dan.seed });
    expect((await open(ann, g)).messages.map((m) => m.body)).toEqual(['Saturday 16Z?']);
    await send(dan, g, 'Still on?');
    expect(await rpc(ann.client, 'unread_messages')).toBe(0);
  });

  it('keeps nicknames private to the pilot who gave them', async () => {
    const ann = await pilot(), bob = await pilot(), cat = await pilot();
    await friends(ann, bob, cat);
    await rpc(ann.client, 'set_nickname', { p_seed: bob.seed, p_nickname: '  Captain Bob ' });
    expect((await ann.client.rpc('set_nickname', { p_seed: bob.seed, p_nickname: 'x'.repeat(31) })).error?.message).toMatch(/30/);
    expect((await ann.client.rpc('set_nickname', { p_seed: bob.seed, p_nickname: 'sh1t pilot' })).error?.message).toMatch(/isn't allowed/);
    const c = await direct(ann, bob);
    await send(bob, c, 'Hey');
    expect((await rpc(ann.client, 'my_conversations') as { display_name: string; title: string }[])[0]).toMatchObject({ title: 'Captain Bob', display_name: bob.name });
    expect((await open(ann, c)).members.find((m) => !m.is_me)).toMatchObject({ name: 'Captain Bob', nickname: 'Captain Bob' });
    expect(await rpc(ann.client, 'pilot_profile', { p_seed: bob.seed })).toMatchObject({ nickname: 'Captain Bob', display_name: bob.name });
    expect((await rpc(ann.client, 'messageable_pilots') as { seed: string; name: string }[]).find((p) => p.seed === bob.seed)?.name).toBe('Captain Bob');
    // Nobody else sees it.
    expect(await rpc(cat.client, 'pilot_profile', { p_seed: bob.seed })).toMatchObject({ nickname: null });
    expect((await open(bob, c)).members.find((m) => m.is_me)).toMatchObject({ name: bob.name, nickname: null });
    expect((await ann.client.from('pilot_nicknames').select('*')).data).toEqual([]);
    await rpc(ann.client, 'set_nickname', { p_seed: bob.seed, p_nickname: null });
    expect(await rpc(ann.client, 'pilot_profile', { p_seed: bob.seed })).toMatchObject({ nickname: null });
  });
});
