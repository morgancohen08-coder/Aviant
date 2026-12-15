/**
 * Push notifications for messages and follow requests: devices, the queue, what
 * a push says, and the web sender. The database part is skipped when no local
 * Supabase is running; the sender tests always run.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { generateVAPIDKeys, sendPush, topicFor, webPushSender, type PushDevice, type PushPayload, type PushSender, type PushSenders } from '../src/index.ts';
import { localSupabase, makeEnv } from './helpers.ts';

const cfg = localSupabase();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

/** A browser subscription with real P-256 keys, as PushManager.subscribe() gives. */
async function fakeSubscription(endpoint = `https://web.push.apple.com/${crypto.randomUUID()}`) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
  return { endpoint, keys: { p256dh: b64(raw), auth: b64(crypto.getRandomValues(new Uint8Array(16))) } };
}

describe('web push sender', () => {
  const payload: PushPayload = { kind: 'message', title: 'Ann', body: 'Wheels up at 10?', url: '/messages/x', tag: 'chat-x', badge: 2 };

  it('posts an encrypted, VAPID-signed push and reports gone subscriptions', async () => {
    const vapid = { ...generateVAPIDKeys(), subject: 'mailto:support@aviant.fly' };
    const sub = await fakeSubscription();
    const calls: { url: string; headers: Record<string, string>; body?: Uint8Array }[] = [];
    let status = 201;
    const sender = webPushSender(vapid, async (url, init) => { calls.push({ url, ...init }); return { status, text: async () => '' }; });
    const device: PushDevice = { id: 1, kind: 'web', token: sub.endpoint, keys: sub.keys };
    expect(await sender.send(device, payload)).toBe('sent');
    const [c] = calls;
    expect(c!.url).toBe(sub.endpoint);
    expect(c!.headers['Content-Encoding']).toBe('aes128gcm');
    expect(c!.headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(c!.headers.Urgency).toBe('high');
    // Encrypted: the text never travels in the clear.
    expect(Buffer.from(c!.body!).toString('latin1')).not.toContain('Wheels up');
    status = 410;
    expect(await sender.send(device, payload)).toBe('gone');
    status = 500;
    await expect(sender.send(device, payload)).rejects.toThrow('web push 500');
  });

  it('makes short URL-safe topics, different per chat', () => {
    const a = topicFor('chat-0b0e7d5c-4b0c-4a8e-9a63-3f3b1f1b2c11'), b = topicFor('chat-0b0e7d5c-4b0c-4a8e-9a63-3f3b1f1b2c12');
    expect(a).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(a).not.toBe(b);
  });
});

describe.runIf(cfg)('push notifications (local Supabase)', () => {
  const env = cfg ? makeEnv(cfg) : (null as unknown as ReturnType<typeof makeEnv>);
  if (!cfg) return;
  afterAll(async () => { await env.db.end(); });

  async function pilot() {
    const p = await env.newPilot();
    const name = `Pu${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const up = await p.client.from('profiles').update({ discoverable: true, display_name: name }).eq('id', p.id);
    if (up.error) throw up.error;
    return { ...p, seed: md5(p.id), name };
  }
  type Pilot = Awaited<ReturnType<typeof pilot>>;
  const rpc = async (c: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data;
  };
  const follow = async (a: Pilot, b: Pilot) => {
    if ((await rpc(a.client, 'follow_pilot', { p_seed: b.seed })) === 'requested') await rpc(b.client, 'answer_follow_request', { p_seed: a.seed, p_accept: true });
  };
  const register = async (p: Pilot, kind = 'web') => {
    const sub = await fakeSubscription();
    await rpc(p.client, 'register_push_device', { p_kind: kind, p_token: sub.endpoint, p_keys: sub.keys });
    return sub;
  };
  /** Push jobs queued for a pilot's notifications, oldest first. */
  const jobsFor = async (p: Pilot) => (await env.db.query<{ id: number; payload: { notification_id: string; at: string } }>(
    `select j.id, j.payload from public.jobs j join public.notifications n on n.id = (j.payload->>'notification_id')::bigint
     where j.kind = 'push' and n.pilot = $1 order by j.id`, [p.id])).rows;
  /** A sender that records what it was asked to send. */
  const recorder = () => {
    const sent: { device: PushDevice; payload: PushPayload }[] = [];
    const sender: PushSender = { send: async (device, payload) => { sent.push({ device, payload }); return 'sent'; } };
    return { sent, sender };
  };
  const run = async (senders: PushSenders, job: { payload: { notification_id: string; at: string } }) =>
    sendPush(env.db, senders, job.payload.notification_id, job.payload.at);

  it('queues nothing until the pilot has a device', async () => {
    const owner = await pilot(), fan = await pilot();
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });
    expect(await jobsFor(owner)).toEqual([]);
  });

  it('pushes a follow request, after a delay, to every device of the pilot', async () => {
    const owner = await pilot(), fan = await pilot();
    const sub = await register(owner);
    await register(owner, 'expo').catch(() => {});
    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });
    const jobs = await jobsFor(owner);
    expect(jobs).toHaveLength(1);
    const wait = (await env.db.query(`select extract(epoch from run_after - created_at)::int s from public.jobs where id = $1`, [jobs[0]!.id])).rows[0].s;
    expect(wait).toBeGreaterThanOrEqual(10);

    const web = recorder(), expo = recorder();
    // Only the web sender exists today: the expo device is skipped, not an error.
    expect(await run({ web: web.sender }, jobs[0]!)).toMatch(/pushed to 1.*1 without a sender/);
    expect(web.sent).toHaveLength(1);
    expect(web.sent[0]!.device.token).toBe(sub.endpoint);
    expect(web.sent[0]!.payload).toMatchObject({ kind: 'follow_request', title: 'Follow request', body: `${fan.name} wants to follow you`, url: '/notifications', badge: 1 });
    // The payload never carries account ids.
    expect(JSON.stringify(web.sent[0]!.payload)).not.toContain(fan.id);
    // A native sender slots in beside it with no other change.
    await run({ web: web.sender, expo: expo.sender }, jobs[0]!);
    expect(expo.sent).toHaveLength(1);
    expect(expo.sent[0]!.payload).toEqual(web.sent[1]!.payload);
  });

  it('sends one push for a burst of messages, nothing once read, and respects the switch', async () => {
    const a = await pilot(), b = await pilot();
    await follow(a, b); await follow(b, a);
    await register(b);
    const conv = await rpc(a.client, 'open_direct', { p_seed: b.seed });
    await rpc(a.client, 'send_message', { p_conv: conv, p_body: 'Wheels up at 10?' });
    await new Promise((r) => setTimeout(r, 20));
    await rpc(a.client, 'send_message', { p_conv: conv, p_body: 'Meet at the pumps' });
    const jobs = (await jobsFor(b)).filter((j) => j.payload.notification_id);
    const msgJobs = jobs.slice(-2);
    const rec = recorder();
    // The first job was superseded by the second message.
    expect(await run({ web: rec.sender }, msgJobs[0]!)).toBe('nothing to push');
    await run({ web: rec.sender }, msgJobs[1]!);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]!.payload).toMatchObject({ kind: 'message', title: a.name, body: 'Meet at the pumps', url: `/messages/${conv}`, tag: `chat-${conv}` });

    // Read in the app before the delay: nothing goes out.
    await rpc(a.client, 'send_message', { p_conv: conv, p_body: 'See you there' });
    const third = (await jobsFor(b)).at(-1)!;
    await rpc(b.client, 'conversation', { p_conv: conv, p_before: null });
    expect(await run({ web: rec.sender }, third)).toBe('nothing to push');

    // Messages turned off: no job at all.
    const off = await b.client.from('profiles').update({ push_messages: false }).eq('id', b.id);
    if (off.error) throw off.error;
    const before = (await jobsFor(b)).length;
    await rpc(a.client, 'send_message', { p_conv: conv, p_body: 'Still there?' });
    expect((await jobsFor(b)).length).toBe(before);
  });

  it('removes devices the push service says are gone, and lets pilots manage only their own', async () => {
    const owner = await pilot(), fan = await pilot(), other = await pilot();
    const sub = await register(owner);
    // Someone else can't remove it, and pilots can't read the table.
    await rpc(other.client, 'unregister_push_device', { p_token: sub.endpoint });
    expect((await env.db.query('select 1 from public.push_devices where token = $1', [sub.endpoint])).rowCount).toBe(1);
    const peek = await other.client.from('push_devices').select('*');
    expect(peek.data ?? []).toEqual([]);

    await rpc(fan.client, 'follow_pilot', { p_seed: owner.seed });
    const [job] = await jobsFor(owner);
    expect(await run({ web: { send: async () => 'gone' } }, job!)).toMatch(/1 removed/);
    expect((await env.db.query('select 1 from public.push_devices where token = $1', [sub.endpoint])).rowCount).toBe(0);

    // Bad subscriptions are refused; the owner can unregister.
    await expect(rpc(owner.client, 'register_push_device', { p_kind: 'web', p_token: 'http://nope.example/x', p_keys: {} })).rejects.toThrow('incomplete');
    const again = await register(owner);
    await rpc(owner.client, 'unregister_push_device', { p_token: again.endpoint });
    expect((await env.db.query('select 1 from public.push_devices where token = $1', [again.endpoint])).rowCount).toBe(0);
  });

  it('moves a device to whoever signs in on it, and gives the app the public key', async () => {
    const a = await pilot(), b = await pilot();
    const sub = await register(a);
    await rpc(b.client, 'register_push_device', { p_kind: 'web', p_token: sub.endpoint, p_keys: sub.keys });
    expect((await env.db.query('select pilot from public.push_devices where token = $1', [sub.endpoint])).rows[0].pilot).toBe(b.id);
    await env.db.query(`insert into public.game_settings (key, value) values ('web_push_public_key', '"BTestKey"') on conflict (key) do update set value = excluded.value`);
    expect(await rpc(a.client, 'push_public_key')).toBe('BTestKey');
  });
});
