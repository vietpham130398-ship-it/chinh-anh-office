/* Chạy xoá vật thể ở luồng riêng để app không bị đứng. */
importScripts('inpaint.js');
self.onmessage = e => {
  const { id, img, mask } = e.data;
  try {
    const out = self.Inpaint.inpaint(img, mask, p => self.postMessage({ id, progress: p }));
    self.postMessage({ id, out }, [out.data.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
