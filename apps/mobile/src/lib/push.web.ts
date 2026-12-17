/**
 * Web Push for the website, mainly once it's added to the Home Screen (an iPhone
 * allows web push only there, iOS 16.4+). The service worker (public/sw.js)
 * shows each push and opens the right screen when it's tapped. The browser's
 * subscription is stored with register_push_device('web', …); the worker sends
 * with its VAPID keys, whose public half comes from push_public_key().
 *
 * Same functions as push.ts, which the native app uses.
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { supabase } from './supabase';
import { t } from './i18n';

export type PushState = 'unsupported' | 'install-first' | 'off' | 'denied' | 'on';

const DISMISSED = 'aviant.pushPromptDismissed';

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia?.('(display-mode: standalone)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const canPush = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let keyCache: Promise<string | null> | null = null;
function publicKey(): Promise<string | null> {
  keyCache ??= Promise.resolve(supabase.rpc('push_public_key')).then(({ data }) => (typeof data === 'string' && data ? data : null), () => null)
    .then((k) => { if (!k) keyCache = null; return k; });
  return keyCache;
}

function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready);
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) =>
  !!a && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);

async function save(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  const { error } = await supabase.rpc('register_push_device', { p_kind: 'web', p_token: sub.endpoint, p_keys: json.keys ?? {} });
  if (error) throw new Error(error.message);
}

/** The browser's subscription for the current key, made if needed (needs permission already). */
async function subscription(key: string): Promise<PushSubscription> {
  const reg = await registration();
  const want = keyBytes(key);
  let sub = await reg.pushManager.getSubscription();
  // The worker's keys changed: the old subscription can't receive anything.
  if (sub && !sameKey(sub.options.applicationServerKey, want)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
}

export async function pushState(): Promise<PushState> {
  if (!canPush()) return isApple() && !installed() ? 'install-first' : 'unsupported';
  if (isApple() && !installed()) return 'install-first';
  if (!(await publicKey())) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const sub = await (await registration()).pushManager.getSubscription().catch(() => null);
  return sub ? 'on' : 'off';
}

/** Asks permission (must follow a tap: iOS refuses otherwise) and registers this device. */
export async function enablePush(): Promise<PushState> {
  const before = await pushState();
  if (before === 'unsupported' || before === 'install-first' || before === 'denied') return before;
  const key = (await publicKey())!;
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  await save(await subscription(key));
  dismissPrompt();
  return 'on';
}

/** Stops pushes to this device for this account (sign-out does this too). */
export async function disablePush(): Promise<void> {
  if (!canPush()) return;
  const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await supabase.rpc('unregister_push_device', { p_token: sub.endpoint });
  await sub.unsubscribe().catch(() => {});
}

/**
 * On every app open: register the service worker, refresh this device's
 * subscription (browsers rotate them), and open the screen a tapped
 * notification points to.
 */
export function useSyncPush(): void {
  useEffect(() => {
    if (!canPush()) return;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== 'aviant:open' || !d.url) return;
      const u = new URL(d.url, location.origin);
      if (u.origin === location.origin) router.push(`${u.pathname}${u.search}` as never);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    (async () => {
      try {
        await registration();
        if (Notification.permission !== 'granted' || (isApple() && !installed())) return;
        const key = await publicKey();
        if (key) await save(await subscription(key));
      } catch { /* tried again next open */ }
    })();
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
}

/** The unread count on the Home Screen icon (needs notification permission on iOS). */
export function showBadge(count: number): void {
  const n = navigator as Navigator & { setAppBadge?: (c: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (!n.setAppBadge || !('Notification' in window) || Notification.permission !== 'granted') return;
  (count > 0 ? n.setAppBadge(count) : n.clearAppBadge!()).catch(() => {});
}

export function promptDismissed(): boolean {
  try { return globalThis.localStorage?.getItem(DISMISSED) === '1'; } catch { return false; }
}
export function dismissPrompt(): void {
  try { globalThis.localStorage?.setItem(DISMISSED, '1'); } catch { /* blocked storage */ }
}
