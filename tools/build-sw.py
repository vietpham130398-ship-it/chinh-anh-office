#!/usr/bin/env python3
"""Tạo lại sw.js (danh sách file cần lưu offline). Chạy sau mỗi lần sửa code:  python3 tools/build-sw.py"""
import os, json, hashlib
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
os.chdir(root)
files = ['./', 'index.html', 'manifest.webmanifest']
for d in ('css', 'js', 'fonts', 'icons'):  # vendor/ và models/ (AI, ~36 MB) được lưu khi dùng lần đầu
    for r, _, fs in os.walk(d):
        files += [os.path.join(r, f).replace(os.sep, '/') for f in fs]
files.sort()
h = hashlib.sha1(b''.join(open(f, 'rb').read() for f in files if f != './')).hexdigest()[:8]
sw = rf"""/* Service worker: lưu toàn bộ app vào máy để chạy khi không có mạng. File này do tools/build-sw.py tạo. */
const VERSION = 'chinhanh-{h}';
const AI_CACHE = 'chinhanh-ai-v1'; // model AI giữ lại qua các lần cập nhật
const FILES = {json.dumps(files, ensure_ascii=False, indent=2)};
self.addEventListener('install', e => {{
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
}});
self.addEventListener('activate', e => {{
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== AI_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
}});
self.addEventListener('fetch', e => {{
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, {{ ignoreSearch: true }}).then(hit => hit || fetch(e.request).then(res => {{
    // model AI và thư viện: tải lần đầu rồi lưu lại để dùng offline
    if (res.ok && /\/(vendor|models)\//.test(url.pathname)) {{ const copy = res.clone(); caches.open(AI_CACHE).then(c => c.put(e.request, copy)); }}
    return res;
  }}).catch(() => caches.match('index.html'))));
}});
"""
open('sw.js', 'w', encoding='utf-8').write(sw)
print('sw.js:', len(files), 'files, version', h)
