/* Bộ máy xử lý màu: mọi phép chỉnh màu được gộp thành một bảng LUT 3D,
   rồi áp lên từng điểm ảnh. Chạy hoàn toàn trên máy người dùng. */
(function () {
  'use strict';
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

  // ---------- Không gian màu ----------
  function s2l(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function l2s(c) { c = clamp01(c); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }

  const Xn = 0.95047, Zn = 1.08883;
  function fLab(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
  function fLabInv(t) { const t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; }

  function rgb2lab(r, g, b, out) {
    r = s2l(r); g = s2l(g); b = s2l(b);
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / Xn;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / Zn;
    const fx = fLab(x), fy = fLab(y), fz = fLab(z);
    out[0] = 116 * fy - 16; out[1] = 500 * (fx - fy); out[2] = 200 * (fy - fz);
    return out;
  }
  function lab2rgb(L, a, bb, out) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
    const x = fLabInv(fx) * Xn, y = fLabInv(fy), z = fLabInv(fz) * Zn;
    out[0] = l2s(3.2406 * x - 1.5372 * y - 0.4986 * z);
    out[1] = l2s(-0.9689 * x + 1.8758 * y + 0.0415 * z);
    out[2] = l2s(0.0557 * x - 0.2040 * y + 1.0570 * z);
    return out;
  }
  function hue2rgb(h) { // h: 0..360, sáng 0.5, bão hoà 1
    h = ((h % 360) + 360) % 360 / 60;
    const x = 1 - Math.abs((h % 2) - 1);
    let r = 0, g = 0, b = 0;
    if (h < 1) { r = 1; g = x; } else if (h < 2) { r = x; g = 1; } else if (h < 3) { g = 1; b = x; }
    else if (h < 4) { g = x; b = 1; } else if (h < 5) { r = x; b = 1; } else { r = 1; b = x; }
    return [r, g, b];
  }
  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

  // ---------- Chỉnh từng dải màu (giống HSL của CapCut / Lightroom) ----------
  const BANDS = [
    { name: 'Đỏ', hue: 0, sw: '#e5484d' }, { name: 'Cam', hue: 30, sw: '#f76b15' },
    { name: 'Vàng', hue: 58, sw: '#ffd60a' }, { name: 'Xanh lá', hue: 115, sw: '#30a46c' },
    { name: 'Xanh ngọc', hue: 178, sw: '#12a594' }, { name: 'Xanh dương', hue: 220, sw: '#0090ff' },
    { name: 'Tím', hue: 275, sw: '#8e4ec6' }, { name: 'Hồng', hue: 325, sw: '#e93d82' }
  ];
  function rgb2hsl(r, g, b, o) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d > 1e-6) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)); else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60;
    }
    o[0] = h; o[1] = s; o[2] = l; return o;
  }
  function hk(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
  function hsl2rgb(h, s, l, o) {
    if (s <= 0) { o[0] = o[1] = o[2] = l; return o; }
    h = (((h % 360) + 360) % 360) / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    o[0] = hk(p, q, h + 1 / 3); o[1] = hk(p, q, h); o[2] = hk(p, q, h - 1 / 3); return o;
  }
  const hslTmp = [0, 0, 0];
  // bands: mảng 8 phần tử {h, s, l} trong -100..100
  function hslBands(bands, r, g, b, out) {
    rgb2hsl(clamp01(r), clamp01(g), clamp01(b), hslTmp);
    let h = hslTmp[0], s = hslTmp[1], l = hslTmp[2];
    if (s < 1e-4) { out[0] = r; out[1] = g; out[2] = b; return out; }
    let dh = 0, ds = 0, dl = 0;
    for (let i = 0; i < 8; i++) {
      const bd = bands[i]; if (!bd || (!bd.h && !bd.s && !bd.l)) continue;
      let d = Math.abs(h - BANDS[i].hue); if (d > 180) d = 360 - d;
      const w = d >= 45 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / 45);
      if (!w) continue;
      dh += (bd.h || 0) * w; ds += (bd.s || 0) * w; dl += (bd.l || 0) * w;
    }
    const sw = Math.min(1, s * 2.5); // màu càng nhạt thì tác động càng ít
    h += dh / 100 * 30 * sw;
    s = clamp01(s * (1 + ds / 100 * sw));
    l = clamp01(l + dl / 100 * 0.25 * sw * (1 - Math.abs(2 * l - 1) * 0.5));
    return hsl2rgb(h, s, l, out);
  }

  // ---------- Một "look" là tập tham số ----------
  // exposure (-2..2 stop), contrast, highlights, shadows, temp, tint,
  // saturation, vibrance, fade (0..100), mono (0/1),
  // splitH/splitS: {hue, sat}, cube: {size, data}, transferRef: thống kê Lab ảnh mẫu
  // vignette, grain, sharpen: hiệu ứng theo vị trí (không nằm trong LUT)

  const tmpLab = [0, 0, 0], tmpRgb = [0, 0, 0];

  function sampleCube(cube, r, g, b, out) {
    const N = cube.size, d = cube.data, m = N - 1;
    const fr = clamp01(r) * m, fg = clamp01(g) * m, fb = clamp01(b) * m;
    const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
    const r1 = Math.min(r0 + 1, m), g1 = Math.min(g0 + 1, m), b1 = Math.min(b0 + 1, m);
    const dr = fr - r0, dg = fg - g0, db = fb - b0;
    for (let c = 0; c < 3; c++) {
      const v = (ri, gi, bi) => d[(ri + gi * N + bi * N * N) * 3 + c];
      const c00 = v(r0, g0, b0) * (1 - dr) + v(r1, g0, b0) * dr;
      const c10 = v(r0, g1, b0) * (1 - dr) + v(r1, g1, b0) * dr;
      const c01 = v(r0, g0, b1) * (1 - dr) + v(r1, g0, b1) * dr;
      const c11 = v(r0, g1, b1) * (1 - dr) + v(r1, g1, b1) * dr;
      out[c] = (c00 * (1 - dg) + c10 * dg) * (1 - db) + (c01 * (1 - dg) + c11 * dg) * db;
    }
    return out;
  }

  // Áp một look lên một màu (r,g,b trong 0..1). ctx.srcStats dùng cho copy màu.
  function applyLook(look, r, g, b, ctx, out) {
    if (look.transferRef && ctx && ctx.srcStats) {
      const s = ctx.srcStats, t = look.transferRef;
      rgb2lab(r, g, b, tmpLab);
      const k = (a, c) => Math.min(2, Math.max(0.5, a / Math.max(c, 1e-3)));
      const L = (tmpLab[0] - s.mL) * k(t.sL, s.sL) + t.mL;
      const A = (tmpLab[1] - s.ma) * k(t.sa, s.sa) + t.ma;
      const B = (tmpLab[2] - s.mb) * k(t.sb, s.sb) + t.mb;
      lab2rgb(L, A, B, tmpRgb);
      const amt = look.transferAmt == null ? 1 : look.transferAmt;
      r += (tmpRgb[0] - r) * amt; g += (tmpRgb[1] - g) * amt; b += (tmpRgb[2] - b) * amt;
    }

    if (look.cube) { sampleCube(look.cube, r, g, b, tmpRgb); r = tmpRgb[0]; g = tmpRgb[1]; b = tmpRgb[2]; }

    const exp = look.exposure || 0, temp = (look.temp || 0) / 100, tint = (look.tint || 0) / 100, wb = look.wb;
    if (exp || temp || tint || wb) {
      const m = Math.pow(2, exp);
      let lr = s2l(r) * m, lg = s2l(g) * m, lb = s2l(b) * m;
      if (wb) { lr *= wb[0]; lg *= wb[1]; lb *= wb[2]; } // cân bằng trắng tự động
      lr *= 1 + temp * 0.18; lb *= 1 - temp * 0.18; lg *= 1 - tint * 0.12;
      lr *= 1 + tint * 0.04; lb *= 1 + tint * 0.04;
      r = l2s(lr); g = l2s(lg); b = l2s(lb);
    }

    const con = (look.contrast || 0) / 100;
    if (con) {
      const f = x => {
        x = clamp01(x);
        if (con > 0) { const s = x * x * (3 - 2 * x); return x + (s - x) * con * 1.6; }
        return 0.5 + (x - 0.5) * (1 + con * 0.6);
      };
      r = f(r); g = f(g); b = f(b);
    }

    const hi = (look.highlights || 0) / 100, sh = (look.shadows || 0) / 100;
    if (hi || sh) {
      const Y = clamp01(luma(r, g, b));
      const d = sh * 0.35 * (1 - Y) * (1 - Y) + hi * 0.35 * Y * Y;
      r += d; g += d; b += d;
    }

    const sat = (look.saturation || 0) / 100, vib = (look.vibrance || 0) / 100;
    if (sat || vib) {
      const Y = luma(r, g, b);
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const f = (1 + sat) * (1 + vib * (1 - clamp01(mx - mn)) * 1.2);
      r = Y + (r - Y) * f; g = Y + (g - Y) * f; b = Y + (b - Y) * f;
    }

    if (look.hsl) { hslBands(look.hsl, r, g, b, tmpRgb); r = tmpRgb[0]; g = tmpRgb[1]; b = tmpRgb[2]; }

    if (look.mono) { const Y = luma(r, g, b); r = g = b = Y; }

    const fade = (look.fade || 0) / 100;
    if (fade) { const lift = fade * 0.16, cap = 1 - fade * 0.05; r = lift + r * (cap - lift); g = lift + g * (cap - lift); b = lift + b * (cap - lift); }

    if ((look.splitS && look.splitS.sat) || (look.splitH && look.splitH.sat)) {
      const Y = clamp01(luma(r, g, b));
      if (look.splitS && look.splitS.sat) {
        const c = hue2rgb(look.splitS.hue), w = (1 - Y) * (1 - Y) * look.splitS.sat / 100 * 0.3;
        r += (c[0] - 0.5) * w; g += (c[1] - 0.5) * w; b += (c[2] - 0.5) * w;
      }
      if (look.splitH && look.splitH.sat) {
        const c = hue2rgb(look.splitH.hue), w = Y * Y * look.splitH.sat / 100 * 0.3;
        r += (c[0] - 0.5) * w; g += (c[1] - 0.5) * w; b += (c[2] - 0.5) * w;
      }
    }
    out[0] = clamp01(r); out[1] = clamp01(g); out[2] = clamp01(b);
    return out;
  }

  // Gộp: preset (theo độ mạnh) -> chỉnh tay của người dùng
  function makeColorFn(preset, strength, adjust, ctx) {
    const o1 = [0, 0, 0], o2 = [0, 0, 0];
    return function (r, g, b, out) {
      if (preset) {
        applyLook(preset, r, g, b, ctx, o1);
        r += (o1[0] - r) * strength; g += (o1[1] - g) * strength; b += (o1[2] - b) * strength;
      }
      if (adjust) { applyLook(adjust, r, g, b, ctx, o2); r = o2[0]; g = o2[1]; b = o2[2]; }
      out[0] = r; out[1] = g; out[2] = b;
      return out;
    };
  }

  function buildLUT(fn, N) {
    N = N || 33;
    const data = new Float32Array(N * N * N * 3), o = [0, 0, 0];
    let i = 0;
    for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) {
      fn(ri / (N - 1), gi / (N - 1), bi / (N - 1), o);
      data[i++] = o[0]; data[i++] = o[1]; data[i++] = o[2];
    }
    return { size: N, data };
  }

  // Hiệu ứng theo vị trí gộp từ preset + chỉnh tay
  function spatialOf(preset, strength, adjust) {
    const p = preset || {}, a = adjust || {}, s = preset ? strength : 0;
    return {
      vignette: (p.vignette || 0) * s + (a.vignette || 0),
      grain: (p.grain || 0) * s + (a.grain || 0),
      sharpen: (p.sharpen || 0) * s + (a.sharpen || 0),
      smooth: (p.smooth || 0) * s + (a.smooth || 0)
    };
  }

  function sharpenInPlace(img, amount) {
    const { width: w, height: h, data: d } = img, src = new Uint8ClampedArray(d), k = amount / 100 * 1.2;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = src[i + c], blur = (src[i - 4 + c] + src[i + 4 + c] + src[i - w * 4 + c] + src[i + w * 4 + c]) / 4;
        d[i + c] = v + (v - blur) * k;
      }
    }
  }

  // Làm mờ hộp tách hai chiều (nhanh, dùng cho mịn da)
  function boxBlur(src, w, h, rad) {
    const tmp = new Uint8ClampedArray(w * h * 3), out = new Uint8ClampedArray(w * h * 3), win = rad * 2 + 1;
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let k = -rad; k <= rad; k++) acc += src[(y * w + Math.min(w - 1, Math.max(0, k))) * 4 + c];
      for (let x = 0; x < w; x++) {
        tmp[(y * w + x) * 3 + c] = acc / win;
        acc += src[(y * w + Math.min(w - 1, x + rad + 1)) * 4 + c] - src[(y * w + Math.max(0, x - rad)) * 4 + c];
      }
    }
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let k = -rad; k <= rad; k++) acc += tmp[(Math.min(h - 1, Math.max(0, k)) * w + x) * 3 + c];
      for (let y = 0; y < h; y++) {
        out[(y * w + x) * 3 + c] = acc / win;
        acc += tmp[(Math.min(h - 1, y + rad + 1) * w + x) * 3 + c] - tmp[(Math.max(0, y - rad) * w + x) * 3 + c];
      }
    }
    return out;
  }
  // Mịn da: chỉ làm mờ vùng có màu da và ít chi tiết, giữ nguyên mắt, tóc, viền
  function smoothSkinInPlace(img, amount) {
    const { width: w, height: h, data: d } = img;
    const rad = Math.max(2, Math.round(Math.max(w, h) / 110 * (0.5 + amount / 200)));
    // làm mờ 2 lần cho mịn như gaussian
    const b1 = boxBlur(d, w, h, rad), b4 = new Uint8ClampedArray(w * h * 4);
    for (let p = 0, n = w * h; p < n; p++) { b4[p * 4] = b1[p * 3]; b4[p * 4 + 1] = b1[p * 3 + 1]; b4[p * 4 + 2] = b1[p * 3 + 2]; }
    const bl = boxBlur(b4, w, h, rad), k = Math.min(1, amount / 85);
    for (let p = 0, n = w * h; p < n; p++) {
      const i = p * 4, j = p * 3, r = d[i], g = d[i + 1], b = d[i + 2];
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (!(cb > 77 && cb < 135 && cr > 130 && cr < 180 && r > 60)) continue;
      const skin = Math.min(1, Math.min(cb - 77, 135 - cb, cr - 130, 180 - cr) / 10);
      const diff = Math.abs(r - bl[j]) + Math.abs(g - bl[j + 1]) + Math.abs(b - bl[j + 2]);
      const m = skin * Math.max(0, 1 - diff / 160) * k;
      d[i] = r + (bl[j] - r) * m; d[i + 1] = g + (bl[j + 1] - g) * m; d[i + 2] = b + (bl[j + 2] - b) * m;
    }
  }

  // Áp LUT + hiệu ứng lên ImageData (sửa trực tiếp)
  function processImageData(img, lut, sp) {
    if (sp && sp.smooth > 0) smoothSkinInPlace(img, sp.smooth);
    if (sp && sp.sharpen > 0) sharpenInPlace(img, sp.sharpen);
    const { width: w, height: h, data: d } = img;
    const N = lut.size, L = lut.data, m = N - 1, NN = N * N;
    const vig = sp ? sp.vignette / 100 : 0, grain = sp ? sp.grain / 100 : 0;
    const cx = w / 2, cy = h / 2, inv = 1 / Math.sqrt(cx * cx + cy * cy);
    let seed = 1234567;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const fr = d[i] / 255 * m, fg = d[i + 1] / 255 * m, fb = d[i + 2] / 255 * m;
        const r0 = fr | 0, g0 = fg | 0, b0 = fb | 0;
        const r1 = r0 < m ? r0 + 1 : m, g1 = g0 < m ? g0 + 1 : m, b1 = b0 < m ? b0 + 1 : m;
        const dr = fr - r0, dg = fg - g0, db = fb - b0;
        const i000 = (r0 + g0 * N + b0 * NN) * 3, i100 = (r1 + g0 * N + b0 * NN) * 3;
        const i010 = (r0 + g1 * N + b0 * NN) * 3, i110 = (r1 + g1 * N + b0 * NN) * 3;
        const i001 = (r0 + g0 * N + b1 * NN) * 3, i101 = (r1 + g0 * N + b1 * NN) * 3;
        const i011 = (r0 + g1 * N + b1 * NN) * 3, i111 = (r1 + g1 * N + b1 * NN) * 3;
        let mul = 1, add = 0;
        if (vig) {
          const dx = (x - cx) * inv, dy = (y - cy) * inv, dd = (dx * dx + dy * dy);
          const v = dd * dd * 1.6;
          mul = vig > 0 ? 1 - vig * v : 1;
          add = vig < 0 ? -vig * v * 0.6 : 0;
        }
        if (grain) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; add += ((seed / 0x7fffffff) - 0.5) * grain * 0.22; }
        for (let c = 0; c < 3; c++) {
          const c00 = L[i000 + c] + (L[i100 + c] - L[i000 + c]) * dr;
          const c10 = L[i010 + c] + (L[i110 + c] - L[i010 + c]) * dr;
          const c01 = L[i001 + c] + (L[i101 + c] - L[i001 + c]) * dr;
          const c11 = L[i011 + c] + (L[i111 + c] - L[i011 + c]) * dr;
          const c0 = c00 + (c10 - c00) * dg, c1 = c01 + (c11 - c01) * dg;
          d[i + c] = ((c0 + (c1 - c0) * db) * mul + add) * 255;
        }
      }
    }
    return img;
  }

  // Thống kê màu Lab (dùng cho copy màu)
  function labStats(img) {
    const d = img.data, n = img.width * img.height, step = Math.max(1, Math.floor(n / 40000));
    let c = 0, sL = 0, sa = 0, sb = 0, qL = 0, qa = 0, qb = 0;
    const lab = [0, 0, 0];
    for (let p = 0; p < n; p += step) {
      const i = p * 4;
      rgb2lab(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, lab);
      sL += lab[0]; sa += lab[1]; sb += lab[2];
      qL += lab[0] * lab[0]; qa += lab[1] * lab[1]; qb += lab[2] * lab[2]; c++;
    }
    const mL = sL / c, ma = sa / c, mb = sb / c;
    return {
      mL, ma, mb,
      sL: Math.sqrt(Math.max(qL / c - mL * mL, 1e-6)),
      sa: Math.sqrt(Math.max(qa / c - ma * ma, 1e-6)),
      sb: Math.sqrt(Math.max(qb / c - mb * mb, 1e-6))
    };
  }

  // ---------- File .cube ----------
  function parseCube(text) {
    let size = 0; const vals = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      if (/^LUT_3D_SIZE/i.test(line)) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
      if (/^[A-Z_]/i.test(line)) continue;
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 3 && p.every(v => !isNaN(v))) vals.push(p[0], p[1], p[2]);
    }
    if (!size || vals.length < size * size * size * 3) throw new Error('File .cube không hợp lệ');
    return { size, data: new Float32Array(vals.slice(0, size * size * size * 3)) };
  }
  function cubeToText(lut, title) {
    const out = ['TITLE "' + (title || 'Chinh Anh Offline') + '"', 'LUT_3D_SIZE ' + lut.size, ''];
    for (let i = 0; i < lut.data.length; i += 3) out.push(lut.data[i].toFixed(6) + ' ' + lut.data[i + 1].toFixed(6) + ' ' + lut.data[i + 2].toFixed(6));
    return out.join('\n');
  }

  window.Engine = { BANDS, applyLook, makeColorFn, buildLUT, spatialOf, processImageData, labStats, parseCube, cubeToText };
})();
