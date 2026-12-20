/* Service worker: lưu toàn bộ app vào máy để chạy khi không có mạng. File này do tools/build-sw.py tạo. */
const VERSION = 'chinhanh-6e941ef0';
const AI_CACHE = 'chinhanh-ai-v1'; // model AI giữ lại qua các lần cập nhật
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
  "js/ai.js",
  "js/app.js",
  "js/cloud.js",
  "js/config.js",
  "js/engine.js",
  "js/inpaint-worker.js",
  "js/inpaint.js",
  "js/migan-worker.mjs",
  "js/presets.js",
  "js/sam-worker.mjs",
  "js/text.js",
  "js/warp.js",
  "js/zip.js",
  "manifest.webmanifest"
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== AI_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
    // model AI và thư viện: tải lần đầu rồi lưu lại để dùng offline
    if (res.ok && /\/(vendor|models)\//.test(url.pathname)) { const copy = res.clone(); caches.open(AI_CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match('index.html'))));
});
