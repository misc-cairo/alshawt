/* الشوط التالت — service worker
   رقم الكاش بييجي من version.json نفسه، فكل إصدار جديد بيفتح كاش جديد ويمسح القديم
   من غير ما حد يفتكر يزوّد رقم بشكل يدوي */

const FALLBACK_CACHE = 'shawt-2026-12-25.115';
let ACTIVE_CACHE = FALLBACK_CACHE;

const SHELL = [
  './',
  'index.html',
  'styles.css',
  'fonts.css',
  'data.js',
  'app.js',
  'manifest.webmanifest',
  'fonts/cairo-400-arabic.woff2',
  'fonts/cairo-400-latin.woff2',
  'fonts/cairo-700-arabic.woff2',
  'fonts/cairo-700-latin.woff2',
  'fonts/almarai-700-arabic.woff2',
  'fonts/almarai-700-latin.woff2',
  'fonts/almarai-800-arabic.woff2',
  'fonts/almarai-800-latin.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/logo.png'
];

async function cacheName() {
  try {
    const res = await fetch('version.json?sw=' + Date.now(), { cache: 'no-store' });
    const json = await res.json();
    if (json && json.v) return 'shawt-' + json.v;
  } catch (e) { }
  return FALLBACK_CACHE;
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    ACTIVE_CACHE = await cacheName();
    const cache = await caches.open(ACTIVE_CACHE);
    await Promise.all(SHELL.map((u) => cache.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    ACTIVE_CACHE = await cacheName();
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== ACTIVE_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* التطبيق بيطلب من الـSW ياخد النسخة الجديدة فورًا */
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (e.data && e.data.type === 'CLEAR_CACHES') {
    e.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== ACTIVE_CACHE).map((k) => caches.delete(k)));
    })());
  }
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* ملف النسخة: دايماً من الشبكة ومن غير أي كاش */
  if (url.pathname.endsWith('/version.json')) {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => new Response('{"v":""}', {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      }))
    );
    return;
  }

  /* صفحات HTML: الشبكة الأول عشان أي تحديث يظهر، والكاش لو مفيش نت */
  const isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') > -1;
  if (isHTML) {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        const copy = res.clone();
        caches.open(ACTIVE_CACHE).then((c) => c.put('index.html', copy)).catch(() => {});
        return res;
      }).catch(() =>
        caches.match('index.html').then((hit) => hit || caches.match('./')).then((hit) =>
          hit || new Response('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px;text-align:center">محتاج نت مرة واحدة عشان التطبيق يفتح.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        )
      )
    );
    return;
  }

  /* الفيديو التعريفي: من الشبكة على طول — مينفعش يتخزّن في الكاش */
  if (/\.(mp4|webm|m4v)$/i.test(url.pathname)) {
    e.respondWith(fetch(req));
    return;
  }

  /* ملفات التطبيق الأساسية (الداتا والأكواد): الشبكة الأول عشان أي تحديث يظهر فورًا،
     والكاش لو مفيش نت */
  const CORE = /\/(data|app)\.js$|\/(styles|fonts)\.css$/;
  if (url.origin === location.origin && CORE.test(url.pathname)) {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        if (res && res.ok) caches.open(ACTIVE_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) =>
        hit || new Response('', { status: 504, statusText: 'offline' })
      ))
    );
    return;
  }

  /* باقي ملفات التطبيق: من الكاش فورًا وبيتحدّث في الخلفية */
  if (url.origin === location.origin) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req).then((res) => {
          if (res && res.ok) caches.open(ACTIVE_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    );
    return;
  }

  /* صور يوتيوب */
  if (/i\.ytimg\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        caches.open(ACTIVE_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
        return res;
      }).catch(() => hit))
    );
  }
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    if (clients.openWindow) return clients.openWindow('./#/matches');
  }));
});
