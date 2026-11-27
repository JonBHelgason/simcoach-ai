const CACHE_NAME = 'simcoach-static-v1';
const SHARE_CACHE = 'simcoach-shared-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(['./', './index.html', './manifest.webmanifest']).catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Handle Android Web Share Target POST (e.g., sharing a TrackMan Golf app screenshot or CSV)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const file = formData.get('media');
          if (file && file instanceof File) {
            const cache = await caches.open(SHARE_CACHE);
            const headers = new Headers({
              'Content-Type': file.type || 'application/octet-stream',
              'X-Shared-Filename': encodeURIComponent(file.name || 'shared-trackman'),
            });
            await cache.put('/_shared_file', new Response(file, { headers }));
          }
        } catch {
          // Ignore malformed share payloads and still open the app
        }
        return Response.redirect('./?shared=1#import', 303);
      })()
    );
    return;
  }

  // Network-first for HTML & app assets, never cache Gemini API calls
  if (
    event.request.method !== 'GET' ||
    url.hostname.includes('googleapis.com')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
