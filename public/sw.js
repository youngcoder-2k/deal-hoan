const CACHE_NAME = 'deal-hoan-v5';
const PRECACHE_ASSETS = [
  '/manifest.webmanifest',
  '/brand/deal-hoan-mark.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/favicon.ico',
];

function isLocalHostname(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.endsWith('.local')
  );
}

// Lắng nghe lệnh skipWaiting từ client
self.addEventListener('message', (event) => {
  if (event.data && (event.data.type === 'SKIP_WAITING' || event.data.action === 'skipWaiting')) {
    self.skipWaiting();
  }
});

// 1. Cài đặt Service Worker và lưu cache các tài nguyên tĩnh ban đầu
self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (isLocalHostname(self.location.hostname)) {
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Precache asset error (non-fatal):', err);
      });
    })
  );
});

// 2. Kích hoạt và dọn dẹp TOÀN BỘ cache cũ của các phiên bản trước
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (isLocalHostname(self.location.hostname) || cache !== CACHE_NAME) {
            console.log('[SW] Purging outdated cache:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 3. Xử lý fetch request: Network first, fallback cache cho static assets
self.addEventListener('fetch', (event) => {
  // Tuyệt đối không cache trên localhost để tránh giữ chunk Turbopack/dev cũ gây lỗi hydration
  if (isLocalHostname(self.location.hostname)) return;

  const request = event.request;

  // Bỏ qua các request không phải GET hoặc chrome-extension, API
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Không cache API / Supabase / Auth / External requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;

  // Với trang HTML / điều hướng: Network First (luôn ưu tiên lấy dữ liệu mới nhất), nếu mất mạng thì lấy cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedResponse = await caches.match(request);
          if (cachedResponse) return cachedResponse;
          const rootCached = await caches.match('/');
          if (rootCached) return rootCached;
          return new Response('Mất kết nối mạng. Vui lòng kiểm tra lại đường truyền!', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Immutable content-hashed Next.js chunks: Cache-First (zero network wait on repeat navigations)
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Brand/icon/art/theme static images: Stale-While-Revalidate (instant paint + background refresh)
  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/brand/') ||
    url.pathname.startsWith('/hero/') ||
    url.pathname.startsWith('/home-art/') ||
    url.pathname.startsWith('/themes/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.webp') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.ico')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return networkResponse;
          })
          .catch(() => cached || Response.error());
        return cached || networkPromise;
      })
    );
  }
});
