'use strict';

// Change this cache name when publishing changes to the website interface.
const cacheName = 'guitar-songs-shell-v11';
const shell = ['index.html', 'style.css', 'app.js', 'account-service.js', 'local-accounts.js', 'accounts.js', 'appearance.js', 'chords.js', 'excel-import.js', 'song-import-template.xlsx', 'favicon.svg', 'community-service.js', 'community-ui.js', 'catalog-workbook.js'].map(path => new URL(path, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('guitar-songs-shell-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  const navigation = request.mode === 'navigate' && (url.pathname === scope.pathname || url.href === shell[0]);
  if (!navigation && !shell.includes(url.href)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(navigation ? shell[0] : url.href)) || Response.error();
  }));
});
