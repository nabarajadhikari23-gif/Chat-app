/* Service worker: shows push notifications when the app is closed or the phone
   is locked, and opens/focuses the app when one is tapped. It deliberately
   caches nothing, so a deploy is picked up on the next load. */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};

  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Chat', body: (event.data && event.data.text && event.data.text()) || '' };
  }

  const isCall = payload?.data?.type === 'call' || payload?.type === 'call';
  const title = payload.title || 'Chat';

  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || 'chat',
    renotify: true,
    requireInteraction: payload.requireInteraction === true,
    silent: false,
    timestamp: Date.now(),
    data: payload.data || { url: '/' },
    vibrate: isCall ? [400, 200, 400, 200, 400] : [90],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const mine = windows.find((client) => {
        try {
          return new URL(client.url).origin === self.location.origin;
        } catch {
          return false;
        }
      });

      if (mine) {
        await mine.focus();
        if ('navigate' in mine && target !== '/') {
          await mine.navigate(target).catch(() => {});
        }
        return;
      }

      await self.clients.openWindow(target);
    })()
  );
});
