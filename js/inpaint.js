/* Xoá vật thể: lấp vùng bị xoá bằng các mảng ảnh xung quanh (PatchMatch nhiều tầng,
   giống "Content-Aware Fill"). Không cần model AI, chạy được trong Web Worker. */
(function (root) {
  'use strict';
  const P = 3; // nửa cạnh mảng: mảng 7×7

  function toFloat(img) {
    const n = img.width * img.height, f = new Float32Array(n * 4), d = img.data;
    for (let i = 0; i < n * 4; i++) f[i] = d[i];
    return f;
  }
  function down(L) {
    const w = Math.max(1, L.w >> 1), h = Math.max(1, L.h >> 1), I = new Float32Array(w * h * 4), M = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, al = 0, c = 0, hole = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = Math.min(L.w - 1, x * 2 + dx), sy = Math.min(L.h - 1, y * 2 + dy), s = sy * L.w + sx;
        if (L.M[s]) { hole = 1; continue; }
        r += L.I[s * 4]; g += L.I[s * 4 + 1]; b += L.I[s * 4 + 2]; al += L.I[s * 4 + 3]; c++;
      }
      const t = y * w + x;
      M[t] = hole;
      if (c) { I[t * 4] = r / c; I[t * 4 + 1] = g / c; I[t * 4 + 2] = b / c; I[t * 4 + 3] = al / c; }
    }
    return { w, h, I, M };
  }
  // Lấp tạm bằng cách loang dần màu từ mép vào trong (dùng cho tầng nhỏ nhất)
  function diffuseFill(L) {
    const { w, h, I } = L, known = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) known[i] = L.M[i] ? 0 : 1;
    let left = known.reduce((s, v) => s + (v ? 0 : 1), 0), guard = 0;
    while (left > 0 && guard++ < w + h) {
      const add = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (known[i]) continue;
        let r = 0, g = 0, b = 0, al = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx; if (!known[j]) continue;
          r += I[j * 4]; g += I[j * 4 + 1]; b += I[j * 4 + 2]; al += I[j * 4 + 3]; c++;
        }
        if (c) add.push(i, r / c, g / c, b / c, al / c);
      }
      if (!add.length) break;
      for (let k = 0; k < add.length; k += 5) { const i = add[k]; I[i * 4] = add[k + 1]; I[i * 4 + 1] = add[k + 2]; I[i * 4 + 2] = add[k + 3]; I[i * 4 + 3] = add[k + 4]; known[i] = 1; left--; }
    }
  }

  function solveLevel(L, nnfIn, iters, rand, hw) {
    const { w, h, I, M } = L;
    // nguồn hợp lệ: mảng 7×7 nằm trọn trong ảnh và không chạm vùng xoá
    const valid = new Uint8Array(w * h), srcList = [];
    const ii = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += M[y * w + x]; ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row; } }
    const holeIn = (x0, y0, x1, y1) => ii[(y1 + 1) * (w + 1) + x1 + 1] - ii[y0 * (w + 1) + x1 + 1] - ii[(y1 + 1) * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
    for (let y = P; y < h - P; y++) for (let x = P; x < w - P; x++) {
      if (!holeIn(x - P, y - P, x + P, y + P)) { valid[y * w + x] = 1; srcList.push(y * w + x); }
    }
    if (!srcList.length) return null;
    // điểm đích: mảng quanh nó có chạm vùng xoá
    const tgt = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - P), y0 = Math.max(0, y - P), x1 = Math.min(w - 1, x + P), y1 = Math.min(h - 1, y + P);
      if (holeIn(x0, y0, x1, y1)) tgt.push(y * w + x);
    }
    const nnf = nnfIn || new Int32Array(w * h).fill(-1), dist = new Float32Array(w * h);
    const pd = (p, q, best) => {
      const px = p % w, py = (p / w) | 0, qx = q % w, qy = (q / w) | 0;
      let s = 0, c = 0;
      // điểm đã biết được tin hơn điểm đang đoán trong vùng xoá
      for (let dy = -P; dy <= P; dy++) {
        const yy = py + dy; if (yy < 0 || yy >= h) continue;
        const prow = yy * w, qrow = (qy + dy) * w;
        for (let dx = -P; dx <= P; dx++) {
          const xx = px + dx; if (xx < 0 || xx >= w) continue;
          const a = (prow + xx) * 4, b = (qrow + qx + dx) * 4;
          const d0 = I[a] - I[b], d1 = I[a + 1] - I[b + 1], d2 = I[a + 2] - I[b + 2], d3 = I[a + 3] - I[b + 3];
          const wt = M[prow + xx] ? hw : 1;
          s += (d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3) * wt; c += wt;
        }
        if (c > 7 && s > best * c) return Infinity;
      }
      return s / c;
    };
    for (const p of tgt) {
      let q = nnf[p];
      if (q < 0 || !valid[q]) q = srcList[(rand() * srcList.length) | 0];
      nnf[p] = q; dist[p] = pd(p, q, Infinity);
    }
    const tryQ = (p, q) => {
      if (q < 0 || q >= w * h || !valid[q] || q === nnf[p]) return;
      const d = pd(p, q, dist[p]);
      if (d < dist[p]) { dist[p] = d; nnf[p] = q; }
    };
    const isT = new Uint8Array(w * h); for (const p of tgt) isT[p] = 1;
    const maxR = Math.max(w, h);
    for (let it = 0; it < iters; it++) {
      // 1) tìm mảng giống nhất (PatchMatch: lan truyền + tìm ngẫu nhiên)
      for (let pass = 0; pass < 2; pass++) {
        const fwd = pass % 2 === 0, n = tgt.length;
        for (let k = 0; k < n; k++) {
          const p = tgt[fwd ? k : n - 1 - k], px = p % w, py = (p / w) | 0, s = fwd ? 1 : -1;
          const nx = px - s, ny = py - s;
          if (nx >= 0 && nx < w && isT[py * w + nx]) { const q = nnf[py * w + nx]; const qx = q % w + s; if (qx >= 0 && qx < w) tryQ(p, q + s); }
          if (ny >= 0 && ny < h && isT[ny * w + px]) { tryQ(p, nnf[ny * w + px] + s * w); }
          const q0 = nnf[p], qx0 = q0 % w, qy0 = (q0 / w) | 0;
          for (let r = maxR; r >= 1; r >>= 1) {
            const qx = Math.round(qx0 + (rand() * 2 - 1) * r), qy = Math.round(qy0 + (rand() * 2 - 1) * r);
            if (qx < P || qy < P || qx >= w - P || qy >= h - P) continue;
            tryQ(p, qy * w + qx);
          }
        }
      }
      // 2) bỏ phiếu: mỗi điểm trong vùng xoá lấy trung bình màu từ các mảng phủ lên nó
      const acc = new Float32Array(w * h * 5);
      let sumD = 0; for (const p of tgt) sumD += dist[p];
      const sig = Math.max(1, sumD / tgt.length);
      for (const p of tgt) {
        const px = p % w, py = (p / w) | 0, q = nnf[p], qx = q % w, qy = (q / w) | 0;
        const wt = Math.exp(-dist[p] / (2 * sig));
        for (let dy = -P; dy <= P; dy++) {
          const yy = py + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -P; dx <= P; dx++) {
            const xx = px + dx; if (xx < 0 || xx >= w) continue;
            const t = yy * w + xx; if (!M[t]) continue;
            const sidx = ((qy + dy) * w + qx + dx) * 4;
            acc[t * 5] += I[sidx] * wt; acc[t * 5 + 1] += I[sidx + 1] * wt; acc[t * 5 + 2] += I[sidx + 2] * wt; acc[t * 5 + 3] += I[sidx + 3] * wt; acc[t * 5 + 4] += wt;
          }
        }
      }
      for (let t = 0; t < w * h; t++) {
        if (!M[t] || !acc[t * 5 + 4]) continue;
        const k = acc[t * 5 + 4];
        for (let c = 0; c < 4; c++) I[t * 4 + c] = acc[t * 5 + c] / k;
      }
      // cập nhật khoảng cách theo ảnh mới
      for (const p of tgt) dist[p] = pd(p, nnf[p], Infinity);
    }
    return nnf;
  }

  // img: ImageData, mask: Uint8Array (1 = cần xoá). Trả về ImageData mới.
  function inpaint(img, mask, onProgress) {
    let seed = 42;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const levels = [{ w: img.width, h: img.height, I: toFloat(img), M: mask }];
    while (Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) > 24) levels.push(down(levels[levels.length - 1]));
    const top = levels.length - 1;
    diffuseFill(levels[top]);
    let nnf = null;
    for (let l = top; l >= 0; l--) {
      const L = levels[l];
      if (l < top) {
        const C = levels[l + 1];
        // phóng ảnh tầng trước vào vùng xoá của tầng này
        for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
          const t = y * L.w + x; if (!L.M[t]) continue;
          const fx = Math.min(C.w - 1, Math.max(0, x / 2 - 0.25)), fy = Math.min(C.h - 1, Math.max(0, y / 2 - 0.25));
          const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(C.w - 1, x0 + 1), y1 = Math.min(C.h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
          for (let c = 0; c < 4; c++) {
            L.I[t * 4 + c] = (C.I[(y0 * C.w + x0) * 4 + c] * (1 - ax) + C.I[(y0 * C.w + x1) * 4 + c] * ax) * (1 - ay) +
              (C.I[(y1 * C.w + x0) * 4 + c] * (1 - ax) + C.I[(y1 * C.w + x1) * 4 + c] * ax) * ay;
          }
        }
        if (nnf) {
          const up = new Int32Array(L.w * L.h).fill(-1);
          for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
            const cx = Math.min(C.w - 1, x >> 1), cy = Math.min(C.h - 1, y >> 1), q = nnf[cy * C.w + cx];
            if (q < 0) continue;
            const qx = Math.min(L.w - 1, (q % C.w) * 2 + (x & 1)), qy = Math.min(L.h - 1, ((q / C.w) | 0) * 2 + (y & 1));
            up[y * L.w + x] = qy * L.w + qx;
          }
          nnf = up;
        }
      }
      const iters = l === 0 ? 5 : l === top ? 8 : 6;
      nnf = solveLevel(L, nnf, iters, rand, l === top ? 1 : 0.3);
      if (!nnf) break;
      if (onProgress) onProgress((top - l + 1) / (top + 1));
    }
    // bước cuối: lấy đúng điểm giữa của mảng giống nhất để giữ vân (cỏ, tường, vải) sắc nét
    const L0 = levels[0];
    if (nnf) {
      const copy = L0.I.slice();
      for (let t = 0; t < L0.w * L0.h; t++) if (mask[t] && nnf[t] >= 0) {
        const q = nnf[t];
        for (let c = 0; c < 4; c++) L0.I[t * 4 + c] = copy[q * 4 + c] * 0.7 + copy[t * 4 + c] * 0.3;
      }
    }
    const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
    for (let t = 0; t < L0.w * L0.h; t++) if (mask[t]) { for (let c = 0; c < 4; c++) out.data[t * 4 + c] = L0.I[t * 4 + c]; }
    return out;
  }


  /* ======================================================================================
     Xoá vật thể bằng AI (LaMa / MI-GAN, đầu vào cố định 512×512) — giữ độ nét ảnh gốc
       1. Mặt nạ vật ở độ phân giải gốc, khung bao chính xác.
       2. Crop thích ứng: hệ số 2–4 theo cỡ vật và độ phức tạp của nền (đường thẳng, hoa văn).
       3. Tách 2 mặt nạ: inpaintMask (nhị phân, nới 2–12 px, đưa vào AI) và
          compositeMask (100% trong vùng xoá, mép mềm hẹp ở biên, dùng để ghép).
       4. Vùng nhỏ: 1 ô 512 như cũ. Vùng lớn: chia nhiều ô 512 ở tỉ lệ gần ảnh gốc,
          chồng nhau 80 px, ghép bằng trọng số mượt (không resize cả vùng về 512).
       5. Ghép: khớp màu (độ sáng, tương phản, bão hoà, nhiệt màu, sáng cục bộ bằng
          Poisson/membrane), mép mềm theo distance transform, bù vân/nhiễu bằng PatchMatch.
       Điểm ảnh ngoài inpaintMask giữ nguyên 100% từ ảnh gốc.
     ====================================================================================== */
  const TILE = 512, OVERLAP = 80, HOLE_R = 112; // HOLE_R: nửa bề dày lỗ tối đa (px trong không gian AI) cho mỗi ô
  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  function mkCanvas(w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return new OffscreenCanvas(w, h);
  }
  const c2d = c => c.getContext('2d', { willReadFrequently: true });

  // Khoảng cách Euclid chính xác (Felzenszwalb) từ mỗi điểm tới điểm bin=1 gần nhất
  function edt(bin, w, h) {
    const INF = 1e20, n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const g = new Float64Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = bin[i] ? 0 : INF;
    const run = len => {
      let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < len; q++) {
        let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const t = q - v[k]; d[q] = t * t + f[v[k]]; }
    };
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; run(h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) f[x] = g[o + x]; run(w); for (let x = 0; x < w; x++) out[o + x] = Math.sqrt(d[x]); }
    return out;
  }

  // Mặt nạ vật (nhị phân) trên vùng [X,Y,W,H] của ảnh gốc, lấy từ canvas mặt nạ (độ phân giải xem trước)
  function maskRegion(maskC, sx, sy, X, Y, W, H) {
    const c = mkCanvas(W, H), x = c2d(c);
    x.imageSmoothingEnabled = true;
    x.drawImage(maskC, X / sx, Y / sy, W / sx, H / sy, 0, 0, W, H);
    const a = x.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) m[i] = a[i * 4 + 3] >= 64 ? 1 : 0; // ngưỡng thấp: phủ đủ mép vật
    return m;
  }
  function bboxOf(m, W, H) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return n ? { x0, y0, x1, y1, n } : null;
  }

  // Độ phức tạp của nền quanh vật: mật độ cạnh + độ "thẳng hàng" (structure tensor coherence)
  function analyzeBackground(res, maskC, sx, sy, X, Y, W, H) {
    const k = Math.min(1, 160 / Math.max(W, H)), w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k));
    const ic = mkCanvas(w, h), ix = c2d(ic); ix.imageSmoothingQuality = 'high'; ix.drawImage(res, X, Y, W, H, 0, 0, w, h);
    const id = ix.getImageData(0, 0, w, h).data;
    const mc = mkCanvas(w, h), mx = c2d(mc); mx.drawImage(maskC, X / sx, Y / sy, W / sx, H / sy, 0, 0, w, h);
    const md = mx.getImageData(0, 0, w, h).data;
    const N = w * h, gray = new Float32Array(N), bad = new Uint8Array(N);
    for (let i = 0; i < N; i++) { gray[i] = 0.299 * id[i * 4] + 0.587 * id[i * 4 + 1] + 0.114 * id[i * 4 + 2]; if (md[i * 4 + 3] > 0) bad[i] = 1; }
    const jxx = new Float32Array(N), jyy = new Float32Array(N), jxy = new Float32Array(N), ok = new Uint8Array(N);
    let valid = 0, strong = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let near = 0; for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < h && xx >= 0 && xx < w && bad[yy * w + xx]) { near = 1; break; } }
      if (near) continue;
      const gx = (gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1]) - (gray[i - w - 1] + 2 * gray[i - 1] + gray[i + w - 1]);
      const gy = (gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1]) - (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1]);
      jxx[i] = gx * gx; jyy[i] = gy * gy; jxy[i] = gx * gy; ok[i] = 1; valid++;
      if (gx * gx + gy * gy > 80 * 80) strong++;
    }
    let cs = 0, ew = 0;
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x; if (!ok[i]) continue;
      let a = 0, b = 0, c = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const j = i + dy * w + dx; if (!ok[j]) continue; a += jxx[j]; b += jyy[j]; c += jxy[j]; }
      const e = a + b; if (e < 400) continue;
      cs += Math.sqrt((a - b) * (a - b) + 4 * c * c); ew += e;
    }
    return { edge: valid ? strong / valid : 0, coh: ew ? cs / ew : 0 };
  }

  // Crop thích ứng: trả về vùng ngữ cảnh quanh vật (toạ độ ảnh gốc, số nguyên)
  function fitSpan(a0, a1, lim) { // [a0, a1) dời vào trong [0, lim) mà không thu nhỏ nếu còn chỗ
    if (a1 - a0 >= lim) return [0, lim];
    if (a0 < 0) { a1 -= a0; a0 = 0; }
    if (a1 > lim) { a0 -= a1 - lim; a1 = lim; }
    return [Math.max(0, a0), Math.min(lim, a1)];
  }
  function planCrop(W, H, b, bg, dil) {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, size = Math.max(bw, bh), r = size / Math.max(W, H);
    const base = r < 0.06 ? 2 : r < 0.15 ? 2.5 : 3;               // vật nhỏ không cần crop quá rộng, vật lớn cần nhiều nền
    const bonus = (bg.coh > 0.8 && bg.edge > 0.15) || (bg.coh > 0.7 && bg.edge > 0.3) ? 1 : (bg.coh > 0.7 || bg.edge > 0.25) ? 0.5 : 0; // đường thẳng / hoa văn / phối cảnh
    const factor = Math.min(4, base + bonus);
    const sz = Math.max(Math.sqrt(bw * bh), 0.5 * size);
    const m = Math.max(Math.round((factor - 1) / 2 * sz), 2 * dil + 16, 24);
    const [x0, x1] = fitSpan(b.x0 - m, b.x1 + 1 + m, W), [y0, y1] = fitSpan(b.y0 - m, b.y1 + 1 + m, H);
    return { X: x0, Y: y0, W: x1 - x0, H: y1 - y0, factor, margin: m };
  }
  function squarify(c, W, H) { // khung vuông (nếu ảnh đủ chỗ) để không phải độn nhiều khi đưa vào ô 512×512
    const S = Math.max(c.W, c.H);
    const [x0, x1] = fitSpan(Math.round(c.X + c.W / 2 - S / 2), Math.round(c.X + c.W / 2 - S / 2) + S, W);
    const [y0, y1] = fitSpan(Math.round(c.Y + c.H / 2 - S / 2), Math.round(c.Y + c.H / 2 - S / 2) + S, H);
    return { X: x0, Y: y0, W: x1 - x0, H: y1 - y0 };
  }
  function gridPos(len, ov) { // vị trí các ô 512 phủ đoạn dài len, chồng nhau >= ov
    if (len <= TILE) return [0];
    const n = Math.ceil((len - ov) / (TILE - ov)), out = [];
    for (let i = 0; i < n; i++) out.push(Math.round(i * (len - TILE) / (n - 1)));
    return out;
  }
  // Chọn tỉ lệ suy luận: 1 ô (như cũ) hay nhiều ô ở độ phân giải cao hơn
  function planInference(W, H, crop, hole, cw, hb, holeR, maxTiles) {
    const sq = squarify(crop, W, H), sc1 = TILE / Math.max(sq.W, sq.H);
    const one = { region: sq, sc: sc1, tiled: false };
    // vật nhỏ: nếu 1 ô 512 ở đúng độ phân giải gốc vẫn chứa đủ nền (>= 2.5 lần vật) thì ưu tiên giữ 100% độ nét
    if (sc1 < 1 && Math.max(hb.x1 - hb.x0 + 1, hb.y1 - hb.y0 + 1) * 2.5 <= TILE) {
      const cx = (hb.x0 + hb.x1 + 1) / 2, cy = (hb.y0 + hb.y1 + 1) / 2;
      const [x0, x1] = fitSpan(Math.round(cx - TILE / 2), Math.round(cx - TILE / 2) + TILE, W), [y0, y1] = fitSpan(Math.round(cy - TILE / 2), Math.round(cy - TILE / 2) + TILE, H);
      return { region: { X: x0, Y: y0, W: x1 - x0, H: y1 - y0 }, sc: TILE / Math.max(x1 - x0, y1 - y0), tiled: false };
    }
    if (sc1 >= 0.8 || maxTiles <= 1) return one;
    // ảnh tích phân của lỗ (toạ độ trong crop) để đếm ô có chạm lỗ
    const ch = hole.length / cw, ii = new Int32Array((cw + 1) * (ch + 1));
    for (let y = 0; y < ch; y++) { let row = 0; for (let x = 0; x < cw; x++) { row += hole[y * cw + x]; ii[(y + 1) * (cw + 1) + x + 1] = ii[y * (cw + 1) + x + 1] + row; } }
    const holeIn = (x0, y0, x1, y1) => { // toạ độ ảnh gốc, [x0,x1)
      x0 = clampN(x0 - crop.X, 0, cw); x1 = clampN(x1 - crop.X, 0, cw); y0 = clampN(y0 - crop.Y, 0, ch); y1 = clampN(y1 - crop.Y, 0, ch);
      if (x1 <= x0 || y1 <= y0) return 0;
      return ii[y1 * (cw + 1) + x1] - ii[y0 * (cw + 1) + x1] - ii[y1 * (cw + 1) + x0] + ii[y0 * (cw + 1) + x0];
    };
    let sc = Math.min(1, HOLE_R / Math.max(1, holeR));
    while (sc > sc1 * 1.2) {
      const ctx = clampN(crop.margin * sc, 96, 256) / sc, need = TILE / sc; // ngữ cảnh quanh lỗ (px ảnh gốc)
      let [x0, x1] = fitSpan(Math.floor(hb.x0 - ctx), Math.ceil(hb.x1 + 1 + ctx), W), [y0, y1] = fitSpan(Math.floor(hb.y0 - ctx), Math.ceil(hb.y1 + 1 + ctx), H);
      if (x1 - x0 < need) [x0, x1] = fitSpan(Math.round((x0 + x1 - need) / 2), Math.round((x0 + x1 + need) / 2), W);
      if (y1 - y0 < need) [y0, y1] = fitSpan(Math.round((y0 + y1 - need) / 2), Math.round((y0 + y1 + need) / 2), H);
      const reg = { X: x0, Y: y0, W: x1 - x0, H: y1 - y0 }, IW = Math.round(reg.W * sc), IH = Math.round(reg.H * sc);
      let n = 0;
      for (const ty of gridPos(IH, OVERLAP)) for (const tx of gridPos(IW, OVERLAP)) {
        if (holeIn(x0 + tx / sc, y0 + ty / sc, x0 + (tx + TILE) / sc, y0 + (ty + TILE) / sc)) n++;
      }
      if (n <= maxTiles) return { region: reg, sc, tiled: n > 1 };
      sc *= 0.85;
    }
    return one;
  }

  // Lấp vùng chưa biết bằng nghiệm Laplace (membrane) — dùng cho Poisson blending.
  // dom: 0 = ngoài miền, 1 = cần tìm, 2 = biết (biên). val: Float32 3 kênh.
  function membrane(w, h, dom, val) {
    const levels = [{ w, h, dom, val }];
    while (Math.max(levels[levels.length - 1].w, levels[levels.length - 1].h) > 24 && levels.length < 16) {
      const L = levels[levels.length - 1], w2 = (L.w + 1) >> 1, h2 = (L.h + 1) >> 1, d2 = new Uint8Array(w2 * h2), v2 = new Float32Array(w2 * h2 * 3);
      for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
        let kn = 0, any = 0, r = 0, g = 0, b = 0;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const xx = 2 * x + dx, yy = 2 * y + dy; if (xx >= L.w || yy >= L.h) continue;
          const j = yy * L.w + xx, dd = L.dom[j]; if (!dd) continue; any = 1;
          if (dd === 2) { kn++; r += L.val[j * 3]; g += L.val[j * 3 + 1]; b += L.val[j * 3 + 2]; }
        }
        const t = y * w2 + x;
        if (kn) { d2[t] = 2; v2[t * 3] = r / kn; v2[t * 3 + 1] = g / kn; v2[t * 3 + 2] = b / kn; } else d2[t] = any;
      }
      levels.push({ w: w2, h: h2, dom: d2, val: v2 });
    }
    const relax = (L, iters) => {
      const { w, h, dom, val } = L;
      for (let it = 0; it < iters; it++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (dom[i] !== 1) continue;
        let r = 0, g = 0, b = 0, c = 0;
        if (x > 0 && dom[i - 1]) { r += val[(i - 1) * 3]; g += val[(i - 1) * 3 + 1]; b += val[(i - 1) * 3 + 2]; c++; }
        if (x < w - 1 && dom[i + 1]) { r += val[(i + 1) * 3]; g += val[(i + 1) * 3 + 1]; b += val[(i + 1) * 3 + 2]; c++; }
        if (y > 0 && dom[i - w]) { r += val[(i - w) * 3]; g += val[(i - w) * 3 + 1]; b += val[(i - w) * 3 + 2]; c++; }
        if (y < h - 1 && dom[i + w]) { r += val[(i + w) * 3]; g += val[(i + w) * 3 + 1]; b += val[(i + w) * 3 + 2]; c++; }
        if (c) { val[i * 3] = r / c; val[i * 3 + 1] = g / c; val[i * 3 + 2] = b / c; }
      }
    };
    const top = levels[levels.length - 1];
    { let r = 0, g = 0, b = 0, c = 0; for (let i = 0; i < top.w * top.h; i++) if (top.dom[i] === 2) { r += top.val[i * 3]; g += top.val[i * 3 + 1]; b += top.val[i * 3 + 2]; c++; }
      if (c) for (let i = 0; i < top.w * top.h; i++) if (top.dom[i] === 1) { top.val[i * 3] = r / c; top.val[i * 3 + 1] = g / c; top.val[i * 3 + 2] = b / c; } }
    relax(top, 4 * (top.w + top.h));
    for (let l = levels.length - 2; l >= 0; l--) {
      const L = levels[l], C = levels[l + 1];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x; if (L.dom[i] !== 1) continue;
        // nội suy song tuyến từ tầng thô (chỉ lấy điểm thuộc miền)
        const fx = clampN((x - 0.5) / 2, 0, C.w - 1), fy = clampN((y - 0.5) / 2, 0, C.h - 1), x0 = fx | 0, y0 = fy | 0;
        let r = 0, g = 0, b = 0, ws = 0;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const xx = Math.min(C.w - 1, x0 + dx), yy = Math.min(C.h - 1, y0 + dy), j = yy * C.w + xx; if (!C.dom[j]) continue;
          const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dy ? fy - y0 : 1 - (fy - y0)) + 1e-6;
          r += C.val[j * 3] * wt; g += C.val[j * 3 + 1] * wt; b += C.val[j * 3 + 2] * wt; ws += wt;
        }
        if (ws) { L.val[i * 3] = r / ws; L.val[i * 3 + 1] = g / ws; L.val[i * 3 + 2] = b / ws; }
      }
      relax(L, l === 0 ? 12 : 8);
    }
    return val;
  }

  // Độ nhiễu (sigma, ước lượng MAD) của phần cao tần độ sáng trên tập điểm sel
  function sigmaOf(hf, sel, stride) {
    const a = [];
    for (let k = 0; k < sel.length; k += stride) a.push(Math.abs(hf[sel[k]]));
    if (a.length < 30) return 0;
    a.sort((p, q) => p - q);
    return 1.4826 * a[a.length >> 1];
  }
  function lumaHF(Y, w, h) { // Y − trung bình 3×3
    const out = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = Y[i] - (Y[i - w - 1] + Y[i - w] + Y[i - w + 1] + Y[i - 1] + Y[i] + Y[i + 1] + Y[i + w - 1] + Y[i + w] + Y[i + w + 1]) / 9;
    }
    return out;
  }
  // Thu nhỏ rồi phóng lại theo đúng tỉ lệ AI đã thấy — phần mất đi chính là vân chi tiết AI không vẽ được
  function lowpassAt(c, sc) {
    const w = c.width, h = c.height, sw = Math.max(1, Math.round(w * sc)), sh = Math.max(1, Math.round(h * sc));
    const a = mkCanvas(sw, sh), ax = c2d(a); ax.imageSmoothingQuality = 'high'; ax.drawImage(c, 0, 0, sw, sh);
    const b = mkCanvas(w, h), bx = c2d(b); bx.imageSmoothingQuality = 'high'; bx.drawImage(a, 0, 0, w, h);
    return bx.getImageData(0, 0, w, h).data;
  }

  // PatchMatch trên lưới thô: với mỗi ô trong vùng vá, tìm vùng nền thật giống nhất (theo ảnh mờ),
  // rồi lấy phần vân chi tiết (cao tần) của vùng đó. Trả về hf 3 kênh + độ tin cậy trung bình.
  function textureTransfer(G, Ohf, w, h, inside, srcOK, ks, seed) {
    const cw = Math.ceil(w / ks), ch = Math.ceil(h / ks), P = 2, NC = cw * ch;
    const F = new Float32Array(NC * 3), tgtC = new Uint8Array(NC), srcC = new Uint8Array(NC);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      let r = 0, g = 0, b = 0, n = 0, inn = 0, src = 1;
      for (let y = cy * ks; y < Math.min(h, cy * ks + ks); y++) for (let x = cx * ks; x < Math.min(w, cx * ks + ks); x++) {
        const i = y * w + x; r += G[i * 4]; g += G[i * 4 + 1]; b += G[i * 4 + 2]; n++; if (inside[i]) inn = 1; if (!srcOK[i]) src = 0;
      }
      const t = cy * cw + cx; F[t * 3] = r / n; F[t * 3 + 1] = g / n; F[t * 3 + 2] = b / n; tgtC[t] = inn; srcC[t] = src;
    }
    const valid = new Uint8Array(NC), srcList = [];
    for (let cy = P; cy < ch - P; cy++) for (let cx = P; cx < cw - P; cx++) {
      let ok = 1; for (let dy = -P; dy <= P && ok; dy++) for (let dx = -P; dx <= P; dx++) if (!srcC[(cy + dy) * cw + cx + dx]) { ok = 0; break; }
      if (ok) { valid[cy * cw + cx] = 1; srcList.push(cy * cw + cx); }
    }
    const tgts = []; for (let t = 0; t < NC; t++) if (tgtC[t]) tgts.push(t);
    if (srcList.length < 16 || !tgts.length) return null;
    let s = seed >>> 0; const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const pd = (p, q, best) => {
      const px = p % cw, py = (p / cw) | 0, qx = q % cw, qy = (q / cw) | 0; let sum = 0, c = 0;
      for (let dy = -P; dy <= P; dy++) {
        const yy = py + dy; if (yy < 0 || yy >= ch) continue;
        for (let dx = -P; dx <= P; dx++) {
          const xx = px + dx; if (xx < 0 || xx >= cw) continue;
          const a = (yy * cw + xx) * 3, b = ((qy + dy) * cw + qx + dx) * 3;
          const d0 = F[a] - F[b], d1 = F[a + 1] - F[b + 1], d2 = F[a + 2] - F[b + 2]; sum += d0 * d0 + d1 * d1 + d2 * d2; c++;
        }
        if (sum > best * 25 * 3) return Infinity;
      }
      return sum / (c * 3);
    };
    const nnf = new Int32Array(NC).fill(-1), dist = new Float32Array(NC).fill(Infinity);
    for (const p of tgts) { const q = srcList[(rand() * srcList.length) | 0]; nnf[p] = q; dist[p] = pd(p, q, Infinity); }
    const tryQ = (p, q) => { if (q < 0 || q >= NC || !valid[q] || q === nnf[p]) return; const d = pd(p, q, dist[p]); if (d < dist[p]) { dist[p] = d; nnf[p] = q; } };
    const maxR = Math.max(cw, ch);
    for (let it = 0; it < 5; it++) {
      const fwd = !(it & 1), st = fwd ? 1 : -1, n = tgts.length;
      for (let k = 0; k < n; k++) {
        const p = tgts[fwd ? k : n - 1 - k], px = p % cw, py = (p / cw) | 0;
        const lx = px - st, ly = py - st;
        if (lx >= 0 && lx < cw && nnf[py * cw + lx] >= 0) { const q = nnf[py * cw + lx], qx = q % cw + st; if (qx >= 0 && qx < cw) tryQ(p, q + st); }
        if (ly >= 0 && ly < ch && nnf[ly * cw + px] >= 0) tryQ(p, nnf[ly * cw + px] + st * cw);
        const q0 = nnf[p], qx0 = q0 % cw, qy0 = (q0 / cw) | 0;
        for (let r = maxR; r >= 1; r >>= 1) {
          const qx = Math.round(qx0 + (rand() * 2 - 1) * r), qy = Math.round(qy0 + (rand() * 2 - 1) * r);
          if (qx >= 0 && qy >= 0 && qx < cw && qy < ch) tryQ(p, qy * cw + qx);
        }
      }
    }
    // độ tin cậy theo độ giống (RMS trên thang 0–255): <= 8 tin hoàn toàn, >= 18 bỏ
    const qual = new Float32Array(NC); let qs = 0;
    for (const p of tgts) { const rms = Math.sqrt(dist[p]); qual[p] = clampN((18 - rms) / 10, 0, 1); qs += qual[p]; }
    const out = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!inside[i]) continue;
      const fx = clampN((x + 0.5) / ks - 0.5, 0, cw - 1), fy = clampN((y + 0.5) / ks - 0.5, 0, ch - 1), x0 = fx | 0, y0 = fy | 0;
      let r = 0, g = 0, b = 0, ws = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const cx = Math.min(cw - 1, x0 + dx), cy = Math.min(ch - 1, y0 + dy), t = cy * cw + cx, q = nnf[t];
        if (q < 0 || !qual[t]) continue;
        const sx = x + (q % cw - cx) * ks, sy = y + (((q / cw) | 0) - cy) * ks;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h || !srcOK[sy * w + sx]) continue;
        const wt = (dx ? fx - x0 : 1 - (fx - x0)) * (dy ? fy - y0 : 1 - (fy - y0)) * qual[t] + 1e-6, j = sy * w + sx;
        r += Ohf[j * 3] * wt; g += Ohf[j * 3 + 1] * wt; b += Ohf[j * 3 + 2] * wt; ws += wt;
      }
      if (ws) { const k = Math.min(1, ws * 1.0) / ws; out[i * 3] = r * k; out[i * 3 + 1] = g * k; out[i * 3 + 2] = b * k; }
    }
    return { hf: out, quality: qs / tgts.length };
  }

  /* Ghép phần AI vẽ (fill) vào ảnh gốc (orig) trên vùng w×h.
     dObj: khoảng cách tới vật; dil: độ nới; sc: tỉ lệ AI đã chạy; area: diện tích vật.
     Trả về số liệu để ghi log/kiểm thử. Sửa orig tại chỗ (chỉ các điểm có alpha > 0). */
  function composeFill(orig, fill, w, h, dObj, dil, sc, area, fillCanvas, origCanvas, info, skip) {
    skip = skip || {};
    const N = w * h, feather = clampN(Math.round(dil * 0.5), 1, 5);
    const inside = new Uint8Array(N), alpha = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const d = dObj[i]; if (d > dil) continue;
      inside[i] = 1; alpha[i] = d <= dil - feather ? 1 : clampN((dil - d) / feather, 0, 1);
      alpha[i] = alpha[i] * alpha[i] * (3 - 2 * alpha[i]);
    }
    const dIn = edt(inside.map(v => 1 - v), w, h); // khoảng cách từ điểm trong vùng vá tới nền gốc
    const rw = clampN(Math.round(Math.sqrt(area) * 0.25), 6, 48);
    const ringO = [], ringI = [], ringO2 = [], core = [];
    for (let i = 0; i < N; i++) {
      const d = dObj[i];
      if (inside[i]) { if (dIn[i] <= rw) ringI.push(i); if (dIn[i] > 2) core.push(i); }
      else { if (d <= dil + rw) ringO.push(i); if (d <= dil + 2 * rw) ringO2.push(i); }
    }
    const F = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { F[i * 3] = fill[i * 4]; F[i * 3 + 1] = fill[i * 4 + 1]; F[i * 3 + 2] = fill[i * 4 + 2]; }
    const ycc = (a, i) => { const r = a[i], g = a[i + 1], b = a[i + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b; return [Y, b - Y, r - Y]; };
    const stats = (arr, idx, stride) => {
      let n = 0, sy = 0, syy = 0, scb = 0, scr = 0, sch = 0;
      for (const i of idx) { const [Y, cb, cr] = ycc(arr, i * stride); n++; sy += Y; syy += Y * Y; scb += cb; scr += cr; sch += Math.hypot(cb, cr); }
      if (!n) return null;
      const m = sy / n; return { n, mY: m, sY: Math.sqrt(Math.max(0, syy / n - m * m)), cb: scb / n, cr: scr / n, chroma: sch / n };
    };
    // A. Khớp màu toàn cục: tương phản + bão hoà (độ sáng, nhiệt màu, sáng cục bộ do Poisson ở bước B lo)
    const so = stats(orig, ringO, 4), si = stats(F, ringI, 3);
    if (!skip.color && so && si && so.n > 50 && si.n > 50) {
      const gY = 1 + 0.6 * (clampN(so.sY / Math.max(1, si.sY), 0.8, 1.25) - 1);
      const gC = 1 + 0.6 * (clampN(so.chroma / Math.max(1, si.chroma), 0.8, 1.25) - 1);
      info.contrast = +gY.toFixed(3); info.saturation = +gC.toFixed(3);
      for (let i = 0; i < N; i++) {
        if (!inside[i]) continue;
        const [Y, cb, cr] = ycc(F, i * 3), Y2 = si.mY + (Y - si.mY) * gY, cb2 = cb * gC, cr2 = cr * gC;
        const r = Y2 + cr2, b = Y2 + cb2, g = (Y2 - 0.299 * r - 0.114 * b) / 0.587;
        F[i * 3] = r; F[i * 3 + 1] = g; F[i * 3 + 2] = b;
      }
    }
    // B. Poisson (membrane): bù chênh lệch màu/độ sáng ở biên rồi lan mượt vào trong, giữ nguyên vân AI vẽ
    if (!skip.poisson) {
      const dom = new Uint8Array(N), off = new Float32Array(N * 3);
      let nb = 0, sumAbs = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (inside[i]) { dom[i] = 1; continue; }
        const d = dObj[i]; if (d > dil + 1.5) continue;
        // điểm biên: trung bình 7×7 của nền gốc (ngoài) và của phần vá (trong) quanh nó
        let ro = 0, go = 0, bo = 0, no = 0, ri = 0, gi = 0, bi = 0, ni = 0, yy2 = 0;
        for (let dy = -3; dy <= 3; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -3; dx <= 3; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (inside[j]) { ri += F[j * 3]; gi += F[j * 3 + 1]; bi += F[j * 3 + 2]; ni++; }
            else { const r = orig[j * 4], g = orig[j * 4 + 1], b = orig[j * 4 + 2]; ro += r; go += g; bo += b; no++; yy2 += (0.299 * r + 0.587 * g + 0.114 * b) ** 2; } } }
        if (!ni || no < 4) continue;
        ro /= no; go /= no; bo /= no; ri /= ni; gi /= ni; bi /= ni;
        const ym = 0.299 * ro + 0.587 * go + 0.114 * bo, sd = Math.sqrt(Math.max(0, yy2 / no - ym * ym));
        const conf = 1 / (1 + (sd / 40) ** 2); // sát cạnh mạnh (mép bàn, mép tường) thì tin ít hơn
        dom[i] = 2; nb++;
        off[i * 3] = clampN((ro - ri) * conf, -30, 30); off[i * 3 + 1] = clampN((go - gi) * conf, -30, 30); off[i * 3 + 2] = clampN((bo - bi) * conf, -30, 30);
        sumAbs += Math.abs(off[i * 3]) + Math.abs(off[i * 3 + 1]) + Math.abs(off[i * 3 + 2]);
      }
      if (nb > 8) {
        // lệch chung (trung vị, bền với bóng đổ/cạnh lẻ) áp cho cả vùng; phần lệch cục bộ chỉ lan trong dải gần biên
        const med = [0, 1, 2].map(c => { const a = []; for (let i = 0; i < N; i++) if (dom[i] === 2) a.push(off[i * 3 + c]); a.sort((p, q) => p - q); return clampN(a[a.length >> 1], -20, 20); });
        for (let i = 0; i < N; i++) if (dom[i] === 2) for (let c = 0; c < 3; c++) off[i * 3 + c] = clampN(off[i * 3 + c] - med[c], -20, 20);
        membrane(w, h, dom, off);
        const band = clampN(Math.sqrt(area) * 0.12, 6, 32);
        for (let i = 0; i < N; i++) if (inside[i]) { const f = Math.exp(-dIn[i] / band); for (let c = 0; c < 3; c++) F[i * 3 + c] += med[c] + off[i * 3 + c] * f; }
        info.poissonMeanOffset = +(sumAbs / nb / 3).toFixed(2); info.poissonShift = med.map(v => +v.toFixed(1));
      }
    }
    // C. Vân và nhiễu: so độ nhiễu phần vá với nền xung quanh
    const Yo = new Float32Array(N), Yf = new Float32Array(N);
    for (let i = 0; i < N; i++) { Yo[i] = 0.299 * orig[i * 4] + 0.587 * orig[i * 4 + 1] + 0.114 * orig[i * 4 + 2]; Yf[i] = 0.299 * F[i * 3] + 0.587 * F[i * 3 + 1] + 0.114 * F[i * 3 + 2]; }
    const st = Math.max(1, Math.floor(Math.max(ringO2.length, core.length) / 60000));
    const sO = sigmaOf(lumaHF(Yo, w, h), ringO2, st);
    let sF = sigmaOf(lumaHF(Yf, w, h), core, st);
    info.noiseOrig = +sO.toFixed(2); info.noiseFillBefore = +sF.toFixed(2);
    if (!skip.texture && sO > 0.3 && sF < 0.85 * sO && core.length > 50) {
      // C1. AI chạy ở tỉ lệ < 1 thì vân mịn đã mất: lấy vân thật của nền xung quanh bằng PatchMatch
      if (sc < 0.9 && origCanvas) {
        const Olo = lowpassAt(origCanvas, Math.min(1, sc)), Ohf = new Float32Array(N * 3), G = new Float32Array(N * 4), srcOK = new Uint8Array(N);
        for (let i = 0; i < N; i++) {
          for (let c = 0; c < 3; c++) { Ohf[i * 3 + c] = orig[i * 4 + c] - Olo[i * 4 + c]; G[i * 4 + c] = inside[i] ? F[i * 3 + c] : Olo[i * 4 + c]; }
          srcOK[i] = dObj[i] > dil + 2 ? 1 : 0;
        }
        const ks = Math.max(2, Math.round(1 / sc), Math.ceil(Math.sqrt(core.length / 40000)));
        const T = textureTransfer(G, Ohf, w, h, inside, srcOK, ks, 1234);
        if (T && T.quality > 0.3) {
          const Yt = new Float32Array(N); for (let i = 0; i < N; i++) Yt[i] = 0.299 * T.hf[i * 3] + 0.587 * T.hf[i * 3 + 1] + 0.114 * T.hf[i * 3 + 2];
          const sT = sigmaOf(lumaHF(Yt, w, h), core, st), need = Math.sqrt(Math.max(0, sO * sO - sF * sF));
          const k = sT > 0.2 ? clampN(need / sT, 0, 1) : 0;
          for (let i = 0; i < N; i++) if (inside[i]) { F[i * 3] += k * T.hf[i * 3]; F[i * 3 + 1] += k * T.hf[i * 3 + 1]; F[i * 3 + 2] += k * T.hf[i * 3 + 2]; }
          info.textureTransfer = { quality: +T.quality.toFixed(2), gain: +k.toFixed(2), block: ks };
          for (let i = 0; i < N; i++) Yf[i] = 0.299 * F[i * 3] + 0.587 * F[i * 3 + 1] + 0.114 * F[i * 3 + 2];
          sF = sigmaOf(lumaHF(Yf, w, h), core, st);
        } else info.textureTransfer = { quality: T ? +T.quality.toFixed(2) : 0, gain: 0, skipped: true };
      }
      // C2. Còn thiếu thì thêm hạt nhiễu nhẹ (độ sáng). Nền có vân lớn (gạch, vải) không phải nhiễu cảm biến nên không rắc hạt
      if (sF < 0.85 * sO && sO <= 8) {
        const add = Math.min(3.5, Math.sqrt(sO * sO - sF * sF) / 0.94); // nhiễu trắng sau lọc 3×3 còn ~0.94σ
        let s = 987654321; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < N; i++) if (inside[i]) {
          const u = Math.max(1e-7, rnd()), v = rnd(), n = Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v) * add;
          F[i * 3] += n; F[i * 3 + 1] += n; F[i * 3 + 2] += n;
        }
        info.grain = +add.toFixed(2);
      }
    } else if (!skip.texture && sO > 1.5 && sF > 1.35 * sO) {
      // vùng vá sắc/gắt hơn nền: giảm bớt phần cao tần
      const k = sO * 1.1 / sF, Fo = F.slice();
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x; if (!inside[i]) continue;
        for (let c = 0; c < 3; c++) {
          let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m += Fo[((y + dy) * w + x + dx) * 3 + c];
          m /= 9; F[i * 3 + c] = m + (Fo[i * 3 + c] - m) * k;
        }
      }
      info.soften = +k.toFixed(2);
    }
    // D. Ghép: alpha = compositeMask (100% bên trong, mép mềm hẹp ở biên), ngoài vùng giữ nguyên
    let changed = 0;
    for (let i = 0; i < N; i++) {
      const a = alpha[i]; if (!a) continue; changed++;
      for (let c = 0; c < 3; c++) orig[i * 4 + c] = Math.round(orig[i * 4 + c] * (1 - a) + clampN(F[i * 3 + c], 0, 255) * a);
    }
    info.changedPixels = changed;
  }

  /* Xoá 1 cụm vật thể. res: canvas ảnh gốc (sửa tại chỗ); maskC: canvas mặt nạ (alpha);
     sx, sy: tỉ lệ ảnh gốc / mặt nạ; box: khung cụm trên mặt nạ {x0,y0,x1,y1}.
     o.runModel(ImageData 512, Uint8Array mask 512, label) -> ImageData 512 (null nếu không có AI)
     o.runPatch(ImageData, Uint8Array) -> ImageData (vá PatchMatch, dùng khi không có AI / ảnh trong suốt)
     o.maxTiles: số ô 512 tối đa; o.patchMax: cạnh tối đa cho PatchMatch; o.onStatus(text) */
  async function removeObject(res, maskC, sx, sy, box, o) {
    const W = res.width, H = res.height, info = { model: o.model };
    // 1. khung bao chính xác ở độ phân giải gốc
    let X0 = Math.max(0, Math.floor((box.x0 - 2) * sx)), Y0 = Math.max(0, Math.floor((box.y0 - 2) * sy));
    let X1 = Math.min(W, Math.ceil((box.x1 + 3) * sx)), Y1 = Math.min(H, Math.ceil((box.y1 + 3) * sy));
    const m0 = maskRegion(maskC, sx, sy, X0, Y0, X1 - X0, Y1 - Y0), bb0 = bboxOf(m0, X1 - X0, Y1 - Y0);
    if (!bb0) return null;
    const bb = { x0: bb0.x0 + X0, y0: bb0.y0 + Y0, x1: bb0.x1 + X0, y1: bb0.y1 + Y0, n: bb0.n };
    // 2. độ nới thích ứng 2–12 px theo cỡ ảnh và cỡ vật
    const dil = clampN(Math.round(1.5 + 0.0018 * Math.max(W, H) + 0.015 * Math.sqrt(bb.n)), 2, 12);
    const bg = analyzeBackground(res, maskC, sx, sy, ...(() => { const c = planCrop(W, H, bb, { coh: 0, edge: 0 }, dil); return [c.X, c.Y, c.W, c.H]; })());
    const crop = planCrop(W, H, bb, bg, dil);
    Object.assign(info, { bbox: [bb.x0, bb.y0, bb.x1 - bb.x0 + 1, bb.y1 - bb.y0 + 1], dilate: dil, factor: crop.factor, edge: +bg.edge.toFixed(3), coherence: +bg.coh.toFixed(3) });
    // 3. lỗ cần vá trong crop (để chọn cách suy luận)
    const cm = maskRegion(maskC, sx, sy, crop.X, crop.Y, crop.W, crop.H), cd = edt(cm, crop.W, crop.H), ch = new Uint8Array(crop.W * crop.H);
    for (let i = 0; i < ch.length; i++) ch[i] = cd[i] <= dil ? 1 : 0;
    const hb = bboxOf(ch, crop.W, crop.H), hdist = edt(ch.map(v => 1 - v), crop.W, crop.H);
    let holeR = 0; for (let i = 0; i < ch.length; i++) if (ch[i] && hdist[i] > holeR) holeR = hdist[i];
    const ai = !!o.runModel;
    let plan;
    if (ai) plan = planInference(W, H, crop, ch, crop.W, { x0: hb.x0 + crop.X, y0: hb.y0 + crop.Y, x1: hb.x1 + crop.X, y1: hb.y1 + crop.Y }, holeR, o.maxTiles || 1);
    else { const r = squarify(crop, W, H); plan = { region: r, sc: Math.min(1, (o.patchMax || 1000) / Math.max(r.W, r.H)), tiled: false }; }
    const R = plan.region, sc = plan.sc, IW = Math.max(8, Math.round(R.W * sc)), IH = Math.max(8, Math.round(R.H * sc));
    Object.assign(info, { region: [R.X, R.Y, R.W, R.H], scale: +sc.toFixed(3), infer: [IW, IH], holeRadius: Math.round(holeR) });
    // 4. mặt nạ trên vùng làm việc (toạ độ gốc) + ảnh vùng
    const obj = maskRegion(maskC, sx, sy, R.X, R.Y, R.W, R.H), dObj = edt(obj, R.W, R.H), NR = R.W * R.H;
    const hc = mkCanvas(R.W, R.H), hx = c2d(hc), hd = hx.createImageData(R.W, R.H);
    let area = 0; for (let i = 0; i < NR; i++) { if (obj[i]) area++; if (dObj[i] <= dil) hd.data[i * 4 + 3] = 255; }
    hx.putImageData(hd, 0, 0);
    // inpaintMask ở không gian AI: phủ mọi điểm có dính lỗ, nới thêm 2 px chống lem màu vật khi thu nhỏ
    const im = mkCanvas(IW, IH), imx = c2d(im); imx.imageSmoothingEnabled = true; imx.imageSmoothingQuality = 'high'; imx.drawImage(hc, 0, 0, IW, IH);
    const ima = imx.getImageData(0, 0, IW, IH).data, Hraw = new Uint8Array(IW * IH);
    for (let i = 0; i < IW * IH; i++) Hraw[i] = ima[i * 4 + 3] > 0 ? 1 : 0;
    const hD = edt(Hraw, IW, IH), Hm = new Uint8Array(IW * IH);
    for (let i = 0; i < IW * IH; i++) Hm[i] = hD[i] <= 2 ? 1 : 0;
    const ic = mkCanvas(IW, IH), icx = c2d(ic); icx.imageSmoothingQuality = 'high'; icx.drawImage(res, R.X, R.Y, R.W, R.H, 0, 0, IW, IH);
    const cur = icx.getImageData(0, 0, IW, IH);
    // 5. suy luận (1 ô hoặc nhiều ô chồng nhau)
    let outData;
    if (ai) {
      const N = IW * IH, acc = new Float32Array(N * 3), wsum = new Float32Array(N), fb = new Float32Array(N * 3), fbOK = new Uint8Array(N);
      const xs = gridPos(IW, OVERLAP), ys = gridPos(IH, OVERLAP), tiles = [];
      for (const ty of ys) for (const tx of xs) {
        const tw = Math.min(TILE, IW), th = Math.min(TILE, IH); let n = 0;
        for (let y = ty; y < ty + th && !n; y++) for (let x = tx; x < tx + tw; x++) if (Hm[y * IW + x]) { n = 1; break; }
        if (n) tiles.push({ tx, ty, tw, th, L: tx > 0, Rt: tx + tw < IW, T: ty > 0, B: ty + th < IH });
      }
      // Lượt thô: cả vùng trong 1 ô 512 (nhìn toàn cảnh) để các ô chi tiết nối đúng đường thẳng, mép, phối cảnh
      let coarse = null;
      if (tiles.length > 1) {
        const C = squarify(crop, W, H), s1 = TILE / Math.max(C.W, C.H), cw = Math.round(C.W * s1), chh = Math.round(C.H * s1);
        const cc = mkCanvas(cw, chh), ccx = c2d(cc); ccx.imageSmoothingQuality = 'high'; ccx.drawImage(res, C.X, C.Y, C.W, C.H, 0, 0, cw, chh);
        const ci = ccx.getImageData(0, 0, cw, chh), cmc = mkCanvas(cw, chh), cmx = c2d(cmc); cmx.imageSmoothingEnabled = true;
        cmx.drawImage(hc, (R.X - C.X) * s1, (R.Y - C.Y) * s1, R.W * s1, R.H * s1);
        const cma = cmx.getImageData(0, 0, cw, chh).data, cmr = new Uint8Array(cw * chh);
        for (let i = 0; i < cw * chh; i++) cmr[i] = cma[i * 4 + 3] > 0 ? 1 : 0;
        const cmd = edt(cmr, cw, chh), inp = new ImageData(TILE, TILE), msk = new Uint8Array(TILE * TILE);
        for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
          const sx2 = Math.min(x, cw - 1), sy2 = Math.min(y, chh - 1), j = sy2 * cw + sx2, k = y * TILE + x; // độn bằng cách lặp mép
          for (let c = 0; c < 3; c++) inp.data[k * 4 + c] = ci.data[j * 4 + c]; inp.data[k * 4 + 3] = 255; msk[k] = cmd[j] <= 2 ? 1 : 0;
        }
        if (o.onStatus) o.onStatus(`phần 1/${tiles.length + 1}`);
        const co = await o.runModel(inp, msk), coc = mkCanvas(TILE, TILE); coc.getContext('2d').putImageData(co, 0, 0);
        const up2 = mkCanvas(IW, IH), u2 = c2d(up2); u2.imageSmoothingQuality = 'high';
        u2.drawImage(coc, 0, 0, cw, chh, (C.X - R.X) * sc, (C.Y - R.Y) * sc, C.W * sc, C.H * sc);
        coarse = u2.getImageData(0, 0, IW, IH).data;
        info.coarse = [C.X, C.Y, C.W, C.H, +s1.toFixed(3)];
      }
      const half = OVERLAP / 2, ramp = d => { const t = (d - half + 1) / half; return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };
      const wOf = (t, lx, ly) => (t.L ? ramp(lx) : 1) * (t.Rt ? ramp(t.tw - 1 - lx) : 1) * (t.T ? ramp(ly) : 1) * (t.B ? ramp(t.th - 1 - ly) : 1);
      const refl = (v, n) => { while (v < 0 || v >= n) v = v < 0 ? -v - 1 : 2 * n - v - 1; return v; };
      info.tiles = tiles.length;
      for (let done = 0; done < tiles.length; done++) {
        // ô có nhiều nền đã biết nhất làm trước, các ô sau dựa vào kết quả ô trước
        let best = -1, bestK = -1;
        tiles.forEach((t, k) => { if (t.done) return; let u = 0;
          for (let y = t.ty; y < t.ty + t.th; y += 2) for (let x = t.tx; x < t.tx + t.tw; x += 2) { const j = y * IW + x; if (Hm[j] && !wsum[j]) u++; }
          const kf = 1 - u * 4 / (t.tw * t.th); if (kf > best) { best = kf; bestK = k; } });
        const t = tiles[bestK]; t.done = true;
        const inp = new ImageData(TILE, TILE), msk = new Uint8Array(TILE * TILE), d = inp.data, cd2 = cur.data;
        for (let ly = 0; ly < TILE; ly++) for (let lx = 0; lx < TILE; lx++) {
          const rx = refl(lx, t.tw), ry = refl(ly, t.th), j = (t.ty + ry) * IW + t.tx + rx, k = ly * TILE + lx;
          const committed = wsum[j] > 0, w = wOf(t, rx, ry);
          // dải mép trong của ô (trọng số 0) làm ngữ cảnh: lấy phần ô trước đã vẽ, chưa có thì lấy lượt thô
          const ctxPx = Hm[j] && w === 0 && (committed || coarse);
          if (Hm[j] && committed) { d[k * 4] = acc[j * 3] / wsum[j]; d[k * 4 + 1] = acc[j * 3 + 1] / wsum[j]; d[k * 4 + 2] = acc[j * 3 + 2] / wsum[j]; }
          else if (ctxPx) { d[k * 4] = coarse[j * 4]; d[k * 4 + 1] = coarse[j * 4 + 1]; d[k * 4 + 2] = coarse[j * 4 + 2]; }
          else { d[k * 4] = cd2[j * 4]; d[k * 4 + 1] = cd2[j * 4 + 1]; d[k * 4 + 2] = cd2[j * 4 + 2]; }
          d[k * 4 + 3] = 255;
          msk[k] = Hm[j] && !ctxPx ? 1 : 0;
        }
        if (o.onStatus) o.onStatus(tiles.length > 1 ? `phần ${done + 2}/${tiles.length + 1}` : '');
        const out = await o.runModel(inp, msk);
        const od = out.data;
        for (let ly = 0; ly < t.th; ly++) for (let lx = 0; lx < t.tw; lx++) {
          const k = ly * TILE + lx; if (!msk[k]) continue;
          const j = (t.ty + ly) * IW + t.tx + lx, w = wOf(t, lx, ly);
          fb[j * 3] = od[k * 4]; fb[j * 3 + 1] = od[k * 4 + 1]; fb[j * 3 + 2] = od[k * 4 + 2]; fbOK[j] = 1;
          if (w > 0) { acc[j * 3] += w * od[k * 4]; acc[j * 3 + 1] += w * od[k * 4 + 1]; acc[j * 3 + 2] += w * od[k * 4 + 2]; wsum[j] += w; }
        }
      }
      outData = new ImageData(new Uint8ClampedArray(cur.data), IW, IH);
      const q = outData.data;
      for (let j = 0; j < N; j++) {
        if (!Hm[j]) continue;
        if (wsum[j] > 0) { q[j * 4] = acc[j * 3] / wsum[j]; q[j * 4 + 1] = acc[j * 3 + 1] / wsum[j]; q[j * 4 + 2] = acc[j * 3 + 2] / wsum[j]; }
        else if (fbOK[j]) { q[j * 4] = fb[j * 3]; q[j * 4 + 1] = fb[j * 3 + 1]; q[j * 4 + 2] = fb[j * 3 + 2]; }
      }
    } else {
      if (o.onStatus) o.onStatus('');
      outData = await o.runPatch(cur, Hm);
      info.tiles = 0;
    }
    // 6. phóng phần vá về đúng kích thước vùng gốc (cùng tỉ lệ 2 chiều, không méo) rồi ghép
    const oc = mkCanvas(IW, IH); oc.getContext('2d').putImageData(outData, 0, 0);
    // chỉ xử lý quanh lỗ (lỗ + vành tham chiếu), phần còn lại của vùng không bị đụng tới
    const holeR2 = new Uint8Array(NR); for (let i = 0; i < NR; i++) holeR2[i] = dObj[i] <= dil ? 1 : 0;
    const hb2 = bboxOf(holeR2, R.W, R.H);
    const pad = dil + 2 * clampN(Math.round(Math.sqrt(area) * 0.25), 6, 48) + 8;
    const wx0 = Math.max(0, hb2.x0 - pad), wy0 = Math.max(0, hb2.y0 - pad), wx1 = Math.min(R.W, hb2.x1 + 1 + pad), wy1 = Math.min(R.H, hb2.y1 + 1 + pad);
    const ww = wx1 - wx0, wh = wy1 - wy0;
    const up = mkCanvas(ww, wh), ux = c2d(up); ux.imageSmoothingEnabled = true; ux.imageSmoothingQuality = 'high';
    ux.drawImage(oc, wx0 * IW / R.W, wy0 * IH / R.H, ww * IW / R.W, wh * IH / R.H, 0, 0, ww, wh);
    const fill = ux.getImageData(0, 0, ww, wh).data;
    const rx = c2d(res), origImg = rx.getImageData(R.X + wx0, R.Y + wy0, ww, wh), orig = origImg.data;
    const dW = new Float32Array(ww * wh);
    for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) dW[y * ww + x] = dObj[(y + wy0) * R.W + x + wx0];
    if (ai) {
      const occ = mkCanvas(ww, wh); occ.getContext('2d').putImageData(origImg, 0, 0);
      composeFill(orig, fill, ww, wh, dW, dil, sc, area, up, occ, info, o.skip);
    } else {
      // vá PatchMatch (ảnh trong suốt / máy không chạy được AI): giữ cả kênh alpha, chỉ ghép mép mềm
      const feather = clampN(Math.round(dil * 0.5), 1, 5);
      for (let i = 0; i < ww * wh; i++) {
        const d = dW[i]; if (d > dil) continue;
        let a = d <= dil - feather ? 1 : clampN((dil - d) / feather, 0, 1); a = a * a * (3 - 2 * a);
        for (let c = 0; c < 4; c++) orig[i * 4 + c] = Math.round(orig[i * 4 + c] * (1 - a) + fill[i * 4 + c] * a);
      }
    }
    rx.putImageData(origImg, R.X + wx0, R.Y + wy0);
    return info;
  }

  root.Inpaint = { inpaint, removeObject, _t: { edt, planCrop, planInference, gridPos, membrane, fitSpan, squarify, sigmaOf, lumaHF, textureTransfer } };
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
