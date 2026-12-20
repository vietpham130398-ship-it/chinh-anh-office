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

  root.Inpaint = { inpaint };
})(typeof self !== 'undefined' ? self : window);
