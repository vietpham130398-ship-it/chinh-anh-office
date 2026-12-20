/* AI chạy ngay trên máy (MediaPipe của Google, giấy phép Apache 2.0):
   - tách người khỏi nền (selfie_multiclass)
   - chạm vào vật thể để chọn (interactive_segmentation)
   Model chỉ tải về lần đầu dùng, sau đó được lưu lại để chạy offline. */
(function () {
  'use strict';
  const base = new URL('.', document.baseURI).href;
  let vision = null, fileset = null;
  const tasks = {};

  async function lib() {
    if (!vision) {
      vision = await import(base + 'vendor/mediapipe/vision_bundle.mjs');
      fileset = await vision.FilesetResolver.forVisionTasks(base + 'vendor/mediapipe/wasm');
    }
    return vision;
  }
  // Tải model có báo tiến độ (lần đầu ~16–30 MB; sau đó lấy từ bộ nhớ máy nên rất nhanh)
  const bufs = {};
  async function getModel(name, label) {
    if (bufs[name]) return bufs[name];
    const r = await fetch(base + 'models/' + name);
    if (!r.ok) throw new Error('không tải được model (' + r.status + ')');
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !total) return (bufs[name] = new Uint8Array(await r.arrayBuffer()));
    const parts = [], rd = r.body.getReader(); let got = 0, last = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      parts.push(value); got += value.length;
      const now = Date.now(); if (now - last > 150 && window.AI.onProgress) { last = now; window.AI.onProgress(label, Math.min(1, got / total)); }
    }
    return (bufs[name] = new Uint8Array(await new Blob(parts).arrayBuffer()));
  }
  async function create(kind) {
    if (tasks[kind]) return tasks[kind];
    const v = await lib();
    const buf = kind === 'person' ? await getModel('selfie_multiclass_256x256.tflite', 'Đang tải AI tách nền (chỉ lần đầu)')
      : await getModel('interactive_segmentation.task', 'Đang tải AI chọn vật thể (chỉ lần đầu)');
    const make = async delegate => {
      if (kind === 'person') {
        return v.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: buf.slice(), delegate },
          runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true
        });
      }
      return v.InteractiveSegmenter.createFromOptions(fileset, { // kind 'pick' hoặc 'pick-cpu'
        baseOptions: { modelAssetBuffer: buf.slice(), delegate }
      });
    };
    const dev = kind === 'pick-cpu' ? 'CPU' : 'GPU';
    try { tasks[kind] = await make(dev); } catch (e) { tasks[kind] = await make('CPU'); }
    return tasks[kind];
  }

  function shrink(c, max) {
    const k = Math.min(1, max / Math.max(c.width, c.height));
    if (k === 1) return c;
    const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
    o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o;
  }
  function copyMask(m) {
    let data;
    if (m.hasFloat32Array && !m.hasFloat32Array() && m.hasUint8Array && m.hasUint8Array()) {
      const u = m.getAsUint8Array(); data = new Float32Array(u.length); for (let i = 0; i < u.length; i++) data[i] = u[i] / 255;
    } else data = Float32Array.from(m.getAsFloat32Array());
    return { w: m.width, h: m.height, data };
  }
  let pickImg = null, gpuBad = false;

  // Trả về {w,h,data}: độ tin cậy là người (0..1)
  async function personMask(canvas) {
    const seg = await create('person'), img = shrink(canvas, 1024);
    let out = null;
    seg.segment(img, res => {
      const bg = res.confidenceMasks[0], m = copyMask(bg);
      for (let i = 0; i < m.data.length; i++) m.data[i] = 1 - m.data[i];
      out = m;
    });
    return out;
  }
  // (nx, ny): vị trí chạm, chuẩn hoá 0..1
  // ---- MobileSAM: chọn vật thể chính xác hơn nhiều so với bản cũ ----
  let sam = null, samImg = null, samDims = null, samBad = false;
  function samCall(msg, transfer) {
    if (!sam) { sam = new Worker(base + 'js/sam-worker.mjs', { type: 'module' }); }
    return new Promise((res, rej) => {
      const id = Math.random();
      const h = e => {
        if (e.data.id !== id) return;
        if (e.data.progress != null) { if (window.AI.onProgress) window.AI.onProgress('Đang tải AI chọn vật thể (chỉ lần đầu)', e.data.progress); return; }
        if (e.data.stage === 'embed') { if (window.AI.onStage) window.AI.onStage('AI đang xem ảnh (chỉ lần chạm đầu)…'); return; }
        sam.removeEventListener('message', h); sam.removeEventListener('error', er);
        if (e.data.error) rej(new Error(e.data.error)); else res(e.data);
      };
      const er = ev => { sam.removeEventListener('message', h); sam = null; rej(new Error(ev.message || 'worker')); };
      sam.addEventListener('message', h); sam.addEventListener('error', er, { once: true });
      sam.postMessage(Object.assign({ id }, msg), transfer || []);
    });
  }
  async function samPick(canvas, nx, ny) {
    if (samImg !== canvas) {
      const IW = 1024, IH = 682, k = Math.min(IW / canvas.width, IH / canvas.height);
      const w = Math.max(1, Math.round(canvas.width * k)), h = Math.max(1, Math.round(canvas.height * k));
      const c = document.createElement('canvas'); c.width = IW; c.height = IH;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, w, h);
      const rgb = x.getImageData(0, 0, IW, IH).data;
      samImg = null; await samCall({ type: 'embed', rgb }, [rgb.buffer]);
      samImg = canvas; samDims = { w, h };
    }
    const { w, h } = samDims;
    const r = await samCall({ type: 'point', points: [[nx * w, ny * h, 1]], w, h });
    return { w, h, data: r.mask };
  }
  async function pickMask(canvas, nx, ny) {
    if (!samBad) {
      try { return await samPick(canvas, nx, ny); }
      catch (e) { console.warn('sam', e); if (!navigator.onLine) throw e; samBad = true; samImg = null; }
    }
    return mpPick(canvas, nx, ny);
  }
  async function mpPick(canvas, nx, ny) {
    // GPU nhanh hơn nhiều; nếu GPU của máy trả về mặt nạ rỗng thì chuyển hẳn sang CPU
    const run = async kind => {
      const seg = await create(kind);
      if (!pickImg || pickImg.c !== canvas || pickImg.k !== kind) { seg.setImage(shrink(canvas, 1024)); pickImg = { c: canvas, k: kind }; }
      const m = seg.segment([{ brushMode: 1, point: [{ x: nx, y: ny }], isCompleted: true }]);
      const o = copyMask(m); if (m.close) m.close(); return o;
    };
    // kết quả hợp lệ: vùng chọn phải chứa đúng điểm vừa chạm (GPU lỗi hay trả về mặt nạ rác ở chỗ khác)
    const hits = o => {
      let mx = 0; for (let i = 0; i < o.data.length; i += 5) if (o.data[i] > mx) mx = o.data[i];
      if (!mx) return 0;
      const cx = Math.round(nx * (o.w - 1)), cy = Math.round(ny * (o.h - 1)); let at = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < o.w && y < o.h) at = Math.max(at, o.data[y * o.w + x] / mx);
      }
      if (at < 0.5) return 0;
      let n = 0; for (let i = 0; i < o.data.length; i += 3) if (o.data[i] > 0.4 * mx) n++; return n;
    };
    let out = null;
    if (!gpuBad) {
      // card đồ hoạ một số máy (Windows) báo "Segmentation failed": bỏ GPU, chạy bằng CPU
      try { out = await run('pick'); } catch (e) { console.warn('pick GPU', e); gpuBad = true; pickImg = null; }
      if (out && hits(out) < 10) { const c2 = await run('pick-cpu'); if (hits(c2) >= 10) { gpuBad = true; out = c2; } }
    }
    if (!out) {
      try { out = await run('pick-cpu'); }
      catch (e) { // thử lại một lần với bộ chọn mới
        console.warn('pick CPU', e); try { tasks['pick-cpu'].close(); } catch (_) {} delete tasks['pick-cpu']; pickImg = null;
        out = await run('pick-cpu');
      }
    }
    // một số bản trả về 0/1, số khác trả về 0..255
    let mx = 0; for (let i = 0; i < out.data.length; i += 7) if (out.data[i] > mx) mx = out.data[i];
    if (mx > 1.5) for (let i = 0; i < out.data.length; i++) out.data[i] /= mx;
    // ngưỡng tự động (Otsu): có ảnh model trả mặt nạ "mờ" phủ cả nền, chỉ lấy phần chắc chắn
    const H = new Float64Array(64), n = out.data.length;
    for (let i = 0; i < n; i++) H[Math.min(63, Math.max(0, (out.data[i] * 64) | 0))]++;
    let sumAll = 0; for (let i = 0; i < 64; i++) sumAll += i * H[i];
    let wB = 0, sB = 0, best = 0, th = 32;
    for (let i = 0; i < 64; i++) {
      wB += H[i]; if (!wB || wB === n) continue;
      sB += i * H[i];
      const mB = sB / wB, mF = (sumAll - sB) / (n - wB), v = wB * (n - wB) * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = i + 1; }
    }
    const t = Math.min(0.95, Math.max(0.35, th / 64));
    for (let i = 0; i < n; i++) { const x = Math.min(1, Math.max(0, (out.data[i] - t + 0.05) / 0.1)); out.data[i] = x * x * (3 - 2 * x); }
    return out;
  }

  // Làm mịn viền mặt nạ theo ảnh (guided filter) để tóc, viền áo tự nhiên.
  // img: ImageData cùng cỡ với mặt nạ đích; mask: Float32Array cùng cỡ.
  function guided(img, mask, r, eps) {
    const w = img.width, h = img.height, n = w * h, d = img.data;
    const I = new Float32Array(n);
    for (let i = 0; i < n; i++) I[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
    const box = src => {
      const tmp = new Float32Array(n), out = new Float32Array(n), win = 2 * r + 1;
      for (let y = 0; y < h; y++) {
        let acc = 0; const row = y * w;
        for (let k = -r; k <= r; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))];
        for (let x = 0; x < w; x++) { tmp[row + x] = acc / win; acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; }
      }
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
        for (let y = 0; y < h; y++) { out[y * w + x] = acc / win; acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
      }
      return out;
    };
    const mI = box(I), mP = box(mask), II = new Float32Array(n), IP = new Float32Array(n);
    for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; IP[i] = I[i] * mask[i]; }
    const mII = box(II), mIP = box(IP), a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = mII[i] - mI[i] * mI[i], cov = mIP[i] - mI[i] * mP[i];
      a[i] = cov / (v + eps); b[i] = mP[i] - a[i] * mI[i];
    }
    const ma = box(a), mb = box(b), q = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = ma[i] * I[i] + mb[i]; q[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
    return q;
  }

  // Phóng mặt nạ nhỏ lên cỡ w×h (nội suy song tuyến)
  function resizeMask(m, w, h) {
    const out = new Float32Array(w * h), sx = m.w / w, sy = m.h / h;
    for (let y = 0; y < h; y++) {
      const fy = Math.min(m.h - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = fy | 0, y1 = Math.min(m.h - 1, y0 + 1), ay = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(m.w - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = fx | 0, x1 = Math.min(m.w - 1, x0 + 1), ax = fx - x0;
        out[y * w + x] = (m.data[y0 * m.w + x0] * (1 - ax) + m.data[y0 * m.w + x1] * ax) * (1 - ay) + (m.data[y1 * m.w + x0] * (1 - ax) + m.data[y1 * m.w + x1] * ax) * ay;
      }
    }
    return out;
  }

  window.AI = { personMask, pickMask, guided, resizeMask, warm: kind => create(kind) };
})();
