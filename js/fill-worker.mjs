// Vá ảnh bằng AI chạy trong worker để giao diện không bị đứng.
//  - 'lama': LaMa (Apache 2.0) — đẹp nhất, model ~104 MB (chia 2 phần vì GitHub giới hạn 100 MB/file)
//  - 'migan': MI-GAN (MIT) — nhẹ (~27 MB), nhanh, dùng cho điện thoại
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
const FILES = { lama: ['lama512.part0', 'lama512.part1'], migan: ['migan_512.onnx'] };
const sess = {};
async function load(model, id) {
  const urls = FILES[model].map(f => new URL('../models/' + f, import.meta.url).href);
  const parts = []; let got = 0, total = 0, last = 0;
  const res = await Promise.all(urls.map(u => fetch(u)));
  res.forEach(r => { if (!r.ok) throw new Error('model ' + r.status); total += +r.headers.get('content-length') || 0; });
  for (const r of res) {
    const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;
      if (total && Date.now() - last > 150) { last = Date.now(); self.postMessage({ id, progress: Math.min(1, got / total) }); } }
  }
  return ort.InferenceSession.create(new Uint8Array(await new Blob(parts).arrayBuffer()), { executionProviders: ['wasm'] });
}
self.onmessage = async e => {
  const { id, rgb, mask, model } = e.data; // rgb: RGBA 512×512, mask: Uint8Array 512×512 (1 = cần vá)
  try {
    if (!sess[model]) sess[model] = await load(model, id);
    self.postMessage({ id, stage: 'run' });
    const N = 512 * 512, y = new Uint8ClampedArray(N * 4);
    let out;
    if (model === 'lama') {
      const img = new Float32Array(3 * N), m = new Float32Array(N);
      // đúng quy ước lúc huấn luyện LaMa: mask 1 = cần vá, điểm ảnh trong vùng vá = 0 (không để lộ vật cũ cho AI)
      for (let i = 0; i < N; i++) { const mm = mask[i] ? 1 : 0; m[i] = mm; for (let c = 0; c < 3; c++) img[c * N + i] = mm ? 0 : rgb[i * 4 + c] / 255; }
      const r = await sess[model].run({ image: new ort.Tensor('float32', img, [1, 3, 512, 512]), mask: new ort.Tensor('float32', m, [1, 1, 512, 512]) });
      out = r.output.data; for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) y[i * 4 + c] = out[c * N + i] * 255; y[i * 4 + 3] = 255; }
    } else {
      // MI-GAN: kênh 0 = 0.5 − mask (−0.5 ở vùng vá), RGB [−1, 1], vùng vá = 0
      const x = new Float32Array(4 * N);
      for (let i = 0; i < N; i++) { const mm = mask[i] ? 1 : 0; x[i] = 0.5 - mm; for (let c = 0; c < 3; c++) x[(c + 1) * N + i] = mm ? 0 : rgb[i * 4 + c] / 127.5 - 1; }
      const r = await sess[model].run({ input: new ort.Tensor('float32', x, [1, 4, 512, 512]) });
      out = r.output.data; for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) y[i * 4 + c] = out[c * N + i] * 127.5 + 127.5; y[i * 4 + 3] = 255; }
    }
    self.postMessage({ id, out: y }, [y.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
