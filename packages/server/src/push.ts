/**
 * Push notifications (new messages, follow requests) to the pilot's devices.
 *
 * The database decides whether and what to push (`push_payload`), the same for
 * every device. Each kind of device has its own sender here: 'web' (the website
 * installed with Add to Home Screen) uses Web Push with VAPID keys. The store app
 * will add an 'expo' sender (Expo's push API) beside it; nothing else changes.
 * Devices whose kind has no sender yet are left alone.
 */
import type pg from 'pg';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';

export type PushKind = 'web' | 'expo';

/** What every device shows, from `public.push_payload`. */
export interface PushPayload {
  kind: 'message' | 'follow_request' | 'post_like' | 'post_comment';
  title: string;
  body: string;
  /** App route to open when tapped, e.g. /messages/<id>. */
  url: string;
  /** A newer push with the same tag replaces the older one. */
  tag: string;
  /** Unread count for the app icon. */
  badge: number;
}

export interface PushDevice {
  id: number;
  kind: PushKind;
  token: string;
  keys: Record<string, string>;
}

/** 'gone': the device unsubscribed or the token expired; it's removed. */
export type SendResult = 'sent' | 'gone';

export interface PushSender {
  send(device: PushDevice, payload: PushPayload): Promise<SendResult>;
}

export type PushSenders = Partial<Record<PushKind, PushSender>>;

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** mailto: or https: contact that push services can reach. */
  subject: string;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array }) => Promise<{ status: number; text(): Promise<string> }>;

/** Web Push (RFC 8030/8291/8292): encrypt for the browser's keys, sign with VAPID, POST to its push service. */
export function webPushSender(vapid: VapidKeys, fetchImpl: Fetch = fetch as unknown as Fetch): PushSender {
  return {
    async send(device, payload) {
      const req = generateRequestDetails(
        { endpoint: device.token, keys: { p256dh: device.keys.p256dh ?? '', auth: device.keys.auth ?? '' } },
        JSON.stringify(payload),
        // A day is plenty for a message; 'high' so phones show it promptly.
        { vapidDetails: vapid, TTL: 86_400, urgency: 'high', topic: topicFor(payload.tag) },
      );
      const res = await fetchImpl(req.endpoint, { method: req.method, headers: req.headers as Record<string, string>, body: req.body ? new Uint8Array(req.body) : undefined });
      if (res.status === 404 || res.status === 410) return 'gone';
      if (res.status < 200 || res.status >= 300) throw new Error(`web push ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return 'sent';
    },
  };
}

/**
 * Push services keep only the latest undelivered push per topic (a phone that's
 * off gets one per chat, not a pile). Topics are up to 32 URL-safe characters.
 */
export function topicFor(tag: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0x01000193) >>> 0;
  return `${tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 23)}-${h.toString(36)}`.slice(0, 32);
}

/** VAPID keys from the worker's environment, or null when web push isn't set up. */
export function vapidFromEnv(env: Record<string, string | undefined> = process.env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim(), privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.VAPID_SUBJECT?.trim() || 'mailto:support@aviant.fly' };
}

/** The senders this worker can use. Native ('expo') joins here when the store app exists. */
export function pushSendersFromEnv(env: Record<string, string | undefined> = process.env): PushSenders {
  const vapid = vapidFromEnv(env);
  return vapid ? { web: webPushSender(vapid) } : {};
}

/** Tell the app whether web push is on, and the key browsers subscribe with. */
export async function publishWebPushKey(db: pg.Pool, vapid: VapidKeys | null): Promise<void> {
  if (vapid) {
    await db.query(`insert into public.game_settings (key, value) values ('web_push_public_key', to_jsonb($1::text))
                    on conflict (key) do update set value = excluded.value`, [vapid.publicKey]);
  } else {
    await db.query(`delete from public.game_settings where key = 'web_push_public_key'`);
  }
}

/** Run one 'push' job: build the message now, send it to each of the pilot's devices. */
export async function sendPush(db: pg.Pool, senders: PushSenders, notificationId: string, at: string): Promise<string> {
  const payload = (await db.query<{ p: PushPayload | null }>('select public.push_payload($1, $2) as p', [notificationId, at])).rows[0]?.p;
  if (!payload) return 'nothing to push';
  const devices = (await db.query<PushDevice>(
    `select d.id, d.kind, d.token, d.keys from public.push_devices d
     join public.notifications n on n.pilot = d.pilot where n.id = $1`, [notificationId])).rows;
  let sent = 0, gone = 0, skipped = 0;
  const errors: string[] = [];
  for (const device of devices) {
    const sender = senders[device.kind];
    if (!sender) { skipped++; continue; }
    try {
      if ((await sender.send(device, payload)) === 'gone') {
        gone++;
        await db.query('delete from public.push_devices where id = $1', [device.id]);
      } else sent++;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  // Retry only when nothing got through (a retry would repeat it on the devices that did).
  if (errors.length && !sent) throw new Error(errors.join('; '));
  return `pushed to ${sent}${gone ? `, ${gone} removed` : ''}${skipped ? `, ${skipped} without a sender` : ''}${errors.length ? `, ${errors.length} failed` : ''}`;
}

export { generateVAPIDKeys };
