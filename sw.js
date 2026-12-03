// Life OS service worker: the app shell is cached so launches are instant and work offline.
// Bump VERSION whenever files change so installed copies pick up the update.
const VERSION = 'lifeos-v22';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'fonts/fustat.woff2',
  'fonts/geist-mono.woff2',
  'js/app.js',
  'js/store.js',
  'js/config.js',
  'js/account.js',
  'js/clips.js',
  'js/clips-math.js',
  'js/views/clips.js',
  'js/ui.js',
  'js/palette.js',
  'js/views/dashboard.js',
  'js/views/tasks.js',
  'js/views/nutrition.js',
  'js/views/habits.js',
  'js/views/business.js',
  'js/views/notes.js',
  'js/views/settings.js',
  'js/views/weight.js',
  'js/views/finances.js',
  'js/views/agent.js',
  'js/agent/engine.js',
  'js/agent/commands.js',
  'js/agent/remote.js',
  'js/sync/sync.js',
  'js/sync/replica.js',
  'js/sync/merge.js',
  'js/sync/crypto.js',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Stale-while-revalidate: answer from cache immediately, refresh the cache in the background.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const key = req.mode === 'navigate' ? './' : req;
      const hit = await cache.match(key, { ignoreSearch: true });
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => hit);
      if (hit) {
        e.waitUntil(fresh);
        return hit;
      }
      return fresh;
    })
  );
});
