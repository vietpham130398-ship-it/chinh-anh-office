/* Service worker: lưu toàn bộ app vào máy để chạy khi không có mạng. File này do tools/build-sw.py tạo. */
const VERSION = 'chinhanh-db4be0ef';
const FILES = [
  "./",
  "css/fonts.css",
  "css/style.css",
  "fonts/BeVietnamPro-400-latin-ext.woff2",
  "fonts/BeVietnamPro-400-latin.woff2",
  "fonts/BeVietnamPro-400-vietnamese.woff2",
  "fonts/BeVietnamPro-700-latin-ext.woff2",
  "fonts/BeVietnamPro-700-latin.woff2",
  "fonts/BeVietnamPro-700-vietnamese.woff2",
  "fonts/BeVietnamPro-800-latin-ext.woff2",
  "fonts/BeVietnamPro-800-latin.woff2",
  "fonts/BeVietnamPro-800-vietnamese.woff2",
  "fonts/DancingScript-700-latin-ext.woff2",
  "fonts/DancingScript-700-latin.woff2",
  "fonts/DancingScript-700-vietnamese.woff2",
  "fonts/Lobster-400-latin-ext.woff2",
  "fonts/Lobster-400-latin.woff2",
  "fonts/Lobster-400-vietnamese.woff2",
  "fonts/Montserrat-800-latin-ext.woff2",
  "fonts/Montserrat-800-latin.woff2",
  "fonts/Montserrat-800-vietnamese.woff2",
  "fonts/Oswald-600-latin-ext.woff2",
  "fonts/Oswald-600-latin.woff2",
  "fonts/Oswald-600-vietnamese.woff2",
  "fonts/Pacifico-400-latin-ext.woff2",
  "fonts/Pacifico-400-latin.woff2",
  "fonts/Pacifico-400-vietnamese.woff2",
  "fonts/PlayfairDisplay-700-latin-ext.woff2",
  "fonts/PlayfairDisplay-700-latin.woff2",
  "fonts/PlayfairDisplay-700-vietnamese.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "js/app.js",
  "js/engine.js",
  "js/presets.js",
  "js/text.js",
  "js/warp.js",
  "js/zip.js",
  "manifest.webmanifest"
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).catch(() => caches.match('index.html'))));
});
