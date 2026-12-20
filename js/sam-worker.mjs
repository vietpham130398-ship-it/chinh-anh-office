// Chạm chọn vật thể bằng MobileSAM (Apache 2.0) chạy trong worker.
// Bước 1 (chậm, 1 lần mỗi ảnh): mã hoá ảnh. Bước 2 (nhanh, mỗi lần chạm): giải mã vùng quanh điểm chạm.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
const IW = 1024, IH = 682;
let enc = null, dec = null, emb = null;
async function load(name, id, from, span) {
  const r = await fetch(new URL('../models/' + name, import.meta.url).href);
  if (!r.ok) throw new Error('model ' + r.status);
  const total = +r.headers.get('content-length') || 0, parts = [], rd = r.body.getReader(); let got = 0, last = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;
    if (total && Date.now() - last > 150) { last = Date.now(); self.postMessage({ id, progress: from + span * Math.min(1, got / total) }); } }
  return ort.InferenceSession.create(new Uint8Array(await new Blob(parts).arrayBuffer()), { executionProviders: ['wasm'] });
}
self.onmessage = async e => {
  const { id, type } = e.data;
  try {
    if (!enc) enc = await load('mobilesam_encoder.onnx', id, 0, 0.62);
    if (!dec) dec = await load('sam_decoder.onnx', id, 0.62, 0.38);
    if (type === 'embed') {
      const { rgb } = e.data, x = new Float32Array(IW * IH * 3); // ảnh IW×IH, RGBA
      for (let i = 0, j = 0; i < IW * IH; i++) { x[j++] = rgb[i * 4]; x[j++] = rgb[i * 4 + 1]; x[j++] = rgb[i * 4 + 2]; }
      self.postMessage({ id, stage: 'embed' });
      const r = await enc.run({ input_image: new ort.Tensor('float32', x, [IH, IW, 3]) });
      emb = r.image_embeddings; self.postMessage({ id, done: true }); return;
    }
    // type 'point': points [[x, y, nhãn]] theo toạ độ ảnh IW×IH; w,h = phần ảnh thật
    const { points, w, h } = e.data, n = points.length + 1;
    const pc = new Float32Array(n * 2), pl = new Float32Array(n);
    points.forEach((p, i) => { pc[i * 2] = p[0]; pc[i * 2 + 1] = p[1]; pl[i] = p[2]; }); pl[n - 1] = -1;
    const r = await dec.run({
      image_embeddings: emb, point_coords: new ort.Tensor('float32', pc, [1, n, 2]), point_labels: new ort.Tensor('float32', pl, [1, n]),
      mask_input: new ort.Tensor('float32', new Float32Array(256 * 256), [1, 1, 256, 256]), has_mask_input: new ort.Tensor('float32', new Float32Array(1), [1]),
      orig_im_size: new ort.Tensor('float32', new Float32Array([IH, IW]), [2])
    });
    const m = r.masks.data, out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = 1 / (1 + Math.exp(-m[y * IW + x]));
    self.postMessage({ id, mask: out, iou: r.iou_predictions.data[0] }, [out.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
