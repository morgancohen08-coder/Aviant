/*
 * Aviant's service worker, for the website installed with Add to Home Screen.
 * It only shows push notifications (new messages, follow requests) and opens
 * the right screen when one is tapped. It caches nothing, so every visit loads
 * the latest deploy. Web only: the native app never loads this file.
 *
 * A push carries { title, body, url, tag, badge } (built on the server by
 * public.push_payload, the same for every kind of device).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Aviant';
  const shown = self.registration.showNotification(title, {
    body: data.body || '',
    // One notification per conversation (or request): a newer one replaces it.
    tag: data.tag || undefined,
    renotify: !!data.tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: data.url || '/' },
  });
  const badge = typeof data.badge === 'number' && self.navigator.setAppBadge
    ? (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {})
    : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  // Only ever open Aviant's own pages.
  url = url.origin === self.location.origin ? url.href : new URL('/', self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) {
      if (new URL(c.url).origin !== self.location.origin) continue;
      await c.focus();
      // Ask the app to route there (keeps the session and history); fall back to a reload.
      c.postMessage({ type: 'aviant:open', url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
