/* Bóp gọn (liquify): lưới dịch chuyển dùng cho bóp mặt, thon chân tay, to mắt.
   Toạ độ chuẩn hoá theo chiều rộng ảnh (X: 0..1, Y: 0..cao/rộng). */
(function () {
  'use strict';
  function Warp() { this.reset(1); }

  Warp.prototype.reset = function (aspectHW) {
    this.ah = aspectHW || 1;
    const long = 256;
    if (this.ah >= 1) { this.gh = long; this.gw = Math.max(8, Math.round(long / this.ah)); }
    else { this.gw = long; this.gh = Math.max(8, Math.round(long * this.ah)); }
    this.cx = 1 / (this.gw - 1); this.cy = this.ah / (this.gh - 1);
    this.dx = new Float32Array(this.gw * this.gh);
    this.dy = new Float32Array(this.gw * this.gh);
    this.used = false;
    this.history = [];
  };

  Warp.prototype.sample = function (X, Y, out, dx, dy) {
    dx = dx || this.dx; dy = dy || this.dy;
    let fx = X / this.cx, fy = Y / this.cy;
    const mx = this.gw - 1, my = this.gh - 1;
    if (fx < 0) fx = 0; else if (fx > mx) fx = mx;
    if (fy < 0) fy = 0; else if (fy > my) fy = my;
    const x0 = fx | 0, y0 = fy | 0, x1 = x0 < mx ? x0 + 1 : mx, y1 = y0 < my ? y0 + 1 : my;
    const ax = fx - x0, ay = fy - y0, w = this.gw;
    const i00 = y0 * w + x0, i10 = y0 * w + x1, i01 = y1 * w + x0, i11 = y1 * w + x1;
    out[0] = (dx[i00] * (1 - ax) + dx[i10] * ax) * (1 - ay) + (dx[i01] * (1 - ax) + dx[i11] * ax) * ay;
    out[1] = (dy[i00] * (1 - ax) + dy[i10] * ax) * (1 - ay) + (dy[i01] * (1 - ax) + dy[i11] * ax) * ay;
    return out;
  };

  Warp.prototype.snapshot = function () {
    this.history.push([this.dx.slice(), this.dy.slice()]);
    if (this.history.length > 30) this.history.shift();
  };
  Warp.prototype.undo = function () {
    const h = this.history.pop(); if (!h) return false;
    if (h[0].length !== this.dx.length) return false;
    this.dx = h[0]; this.dy = h[1];
    this.used = this.dx.some(v => v !== 0) || this.dy.some(v => v !== 0);
    return true;
  };

  // type: 'push' | 'shrink' | 'grow' | 'restore'
  // (px,py): tâm cọ, R: bán kính, (vx,vy): hướng kéo (chỉ dùng cho push)
  Warp.prototype.brush = function (type, px, py, R, strength, vx, vy) {
    const odx = this.dx.slice(), ody = this.dy.slice(), o = [0, 0];
    const i0 = Math.max(0, Math.floor((px - R) / this.cx)), i1 = Math.min(this.gw - 1, Math.ceil((px + R) / this.cx));
    const j0 = Math.max(0, Math.floor((py - R) / this.cy)), j1 = Math.min(this.gh - 1, Math.ceil((py + R) / this.cy));
    const R2 = R * R;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const X = i * this.cx, Y = j * this.cy, ex = X - px, ey = Y - py, d2 = (ex * ex + ey * ey) / R2;
      if (d2 >= 1) continue;
      const w = (1 - d2) * (1 - d2) * strength, k = j * this.gw + i;
      if (type === 'restore') { const f = Math.max(0, 1 - w * 1.6); this.dx[k] = odx[k] * f; this.dy[k] = ody[k] * f; continue; }
      let ddx, ddy;
      if (type === 'push') { ddx = -vx * w; ddy = -vy * w; }
      else { const s = (type === 'shrink' ? 0.06 : -0.06) * w; ddx = ex * s; ddy = ey * s; }
      this.sample(X + ddx, Y + ddy, o, odx, ody);
      this.dx[k] = o[0] + ddx; this.dy[k] = o[1] + ddy;
    }
    this.used = true;
  };

  // Xoay/lật lưới theo ảnh để không mất phần đã bóp. kind: 'cw' | 'ccw' | 'flip'
  Warp.prototype.transform = function (kind) {
    const old = { gw: this.gw, gh: this.gh, cx: this.cx, cy: this.cy, dx: this.dx, dy: this.dy, ah: this.ah, used: this.used };
    const a = old.ah, W = kind === 'flip' ? 1 : a; // chiều rộng mới, theo đơn vị chiều rộng cũ
    this.reset(kind === 'flip' ? a : 1 / a);
    this.history = [];
    if (!old.used) return;
    const o = [0, 0], tmp = { gw: old.gw, gh: old.gh, cx: old.cx, cy: old.cy };
    const sampleOld = (x, y) => Warp.prototype.sample.call(tmp, x, y, o, old.dx, old.dy);
    for (let j = 0; j < this.gh; j++) for (let i = 0; i < this.gw; i++) {
      const u = i * this.cx * W, v = j * this.cy * W;
      let x, y;
      if (kind === 'cw') { x = v; y = a - u; } else if (kind === 'ccw') { x = 1 - v; y = u; } else { x = 1 - u; y = v; }
      sampleOld(x, y);
      let nx, ny;
      if (kind === 'cw') { nx = -o[1]; ny = o[0]; } else if (kind === 'ccw') { nx = o[1]; ny = -o[0]; } else { nx = -o[0]; ny = o[1]; }
      const k = j * this.gw + i;
      this.dx[k] = nx / W; this.dy[k] = ny / W;
    }
    this.used = true;
  };

  // Bỏ hết nhưng vẫn hoàn tác được
  Warp.prototype.clear = function () {
    if (!this.used) return;
    this.snapshot(); this.dx.fill(0); this.dy.fill(0); this.used = false;
  };

  // Lấy mẫu ảnh nguồn đã bóp. src: ImageData của ảnh (đã xoay), vùng cắt (sx,sy,sw,sh) theo pixel của src.
  Warp.prototype.render = function (src, sx, sy, sw, sh, outW, outH) {
    const out = new ImageData(outW, outH), od = out.data, sd = src.data, SW = src.width, SH = src.height;
    const o = [0, 0], sxs = sw / outW, sys = sh / outH;
    for (let y = 0; y < outH; y++) {
      const Yp = sy + (y + 0.5) * sys;
      for (let x = 0; x < outW; x++) {
        const Xp = sx + (x + 0.5) * sxs;
        this.sample(Xp / SW, Yp / SW, o);
        let fx = Xp + o[0] * SW - 0.5, fy = Yp + o[1] * SW - 0.5;
        if (fx < 0) fx = 0; else if (fx > SW - 1) fx = SW - 1;
        if (fy < 0) fy = 0; else if (fy > SH - 1) fy = SH - 1;
        const x0 = fx | 0, y0 = fy | 0, x1 = x0 < SW - 1 ? x0 + 1 : x0, y1 = y0 < SH - 1 ? y0 + 1 : y0;
        const ax = fx - x0, ay = fy - y0;
        const a = (y0 * SW + x0) * 4, b = (y0 * SW + x1) * 4, c = (y1 * SW + x0) * 4, d = (y1 * SW + x1) * 4;
        const t = (y * outW + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          od[t + ch] = (sd[a + ch] * (1 - ax) + sd[b + ch] * ax) * (1 - ay) + (sd[c + ch] * (1 - ax) + sd[d + ch] * ax) * ay;
        }
        od[t + 3] = 255;
      }
    }
    return out;
  };

  window.Warp = Warp;
})();
