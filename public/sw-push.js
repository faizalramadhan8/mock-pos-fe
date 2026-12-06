// Push notification service worker handler
self.addEventListener('push', function(event) {
  let data = { title: 'TBK Santi', body: 'Notifikasi baru', url: '/kasir/' };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    // Relatif terhadap lokasi SW (/kasir/). '/pwa-192x192.png' tidak ada,
    // dan akar alamat cabang dialihkan ke toko online.
    icon: 'main_logo.jpeg',
    badge: 'main_logo.jpeg',
    vibrate: [100, 50, 100],
    data: { url: data.url || '/kasir/' },
    actions: [
      { action: 'open', title: 'Open' },
      { action: 'close', title: 'Dismiss' },
    ],
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();

  if (event.action === 'close') return;

  const url = event.notification.data?.url || '/kasir/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});
