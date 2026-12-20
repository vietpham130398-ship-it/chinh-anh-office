#!/usr/bin/env python3
"""Tạo lại sw.js (danh sách file cần lưu offline). Chạy sau mỗi lần sửa code:  python3 tools/build-sw.py"""
import os, json, hashlib
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
os.chdir(root)
files = ['./', 'index.html', 'manifest.webmanifest']
for d in ('css', 'js', 'fonts', 'icons'):
    for r, _, fs in os.walk(d):
        files += [os.path.join(r, f).replace(os.sep, '/') for f in fs]
files.sort()
h = hashlib.sha1(b''.join(open(f, 'rb').read() for f in files if f != './')).hexdigest()[:8]
sw = f"""/* Service worker: lưu toàn bộ app vào máy để chạy khi không có mạng. File này do tools/build-sw.py tạo. */
const VERSION = 'chinhanh-{h}';
const FILES = {json.dumps(files, ensure_ascii=False, indent=2)};
self.addEventListener('install', e => {{
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
}});
self.addEventListener('activate', e => {{
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
}});
self.addEventListener('fetch', e => {{
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, {{ ignoreSearch: true }}).then(hit => hit || fetch(e.request).catch(() => caches.match('index.html'))));
}});
"""
open('sw.js', 'w', encoding='utf-8').write(sw)
print('sw.js:', len(files), 'files, version', h)
