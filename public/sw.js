// public/sw.js — Service Worker mínimo y seguro para ImgWii
// Cachea solo fuentes/iconos estáticos del mismo origen; NUNCA intercepta /api/*, Firebase ni media.wiihope.com

const CACHE_NAME = 'imgwii-static-v1';
const PRECACHE = ['/favicon.ico', '/google/fonts.css', '/fontawesome/fa.min.css'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Nunca tocar otros orígenes (media.wiihope.com, Firebase, Google) ni API privada
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const esFuenteOIcono = /\.(woff2?|ttf|ico)$/i.test(url.pathname) || url.pathname === '/google/fonts.css' || url.pathname === '/fontawesome/fa.min.css';
  if (!esFuenteOIcono) return;

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
      }
      return res;
    }))
  );
});
