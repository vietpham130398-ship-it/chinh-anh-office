// Vá ảnh bằng AI (MI-GAN 512×512) chạy trong worker để giao diện không bị đứng
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
let sess = null;
self.onmessage = async e => {
  const { id, rgb, mask } = e.data; // rgb: Uint8ClampedArray 512*512*4, mask: Uint8Array 512*512 (1 = cần vá)
  try {
    if (!sess) {
      const r = await fetch(new URL('../models/migan_512.onnx', import.meta.url).href);
      if (!r.ok) throw new Error('model ' + r.status);
      const total = +r.headers.get('content-length') || 0; let buf;
      if (r.body && total) {
        const parts = [], rd = r.body.getReader(); let got = 0, last = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;
          if (Date.now() - last > 150) { last = Date.now(); self.postMessage({ id, progress: Math.min(1, got / total) }); } }
        buf = new Uint8Array(await new Blob(parts).arrayBuffer());
      } else buf = new Uint8Array(await r.arrayBuffer());
      sess = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
    }
    const N = 512 * 512, x = new Float32Array(4 * N);
    for (let i = 0; i < N; i++) {
      const m = mask[i] ? 1 : 0; x[i] = 0.5 - m;
      for (let c = 0; c < 3; c++) x[(c + 1) * N + i] = m ? 0 : rgb[i * 4 + c] / 127.5 - 1;
    }
    const r = await sess.run({ input: new ort.Tensor('float32', x, [1, 4, 512, 512]) });
    const y = r.output.data, out = new Uint8ClampedArray(N * 4);
    for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) out[i * 4 + c] = y[c * N + i] * 127.5 + 127.5; out[i * 4 + 3] = 255; }
    self.postMessage({ id, out }, [out.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
