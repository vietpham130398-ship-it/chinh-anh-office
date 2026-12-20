/* Lớp chữ / caption: vẽ chữ có viền, bóng, nền, nhiều dòng, đủ dấu tiếng Việt. */
(function () {
  'use strict';
  const FONTS = [
    ['Be Vietnam Pro', 800, 'Be Vietnam (đậm)'], ['Be Vietnam Pro', 400, 'Be Vietnam (thường)'],
    ['Montserrat', 800, 'Montserrat'], ['Oswald', 600, 'Oswald (cao)'],
    ['Playfair Display', 700, 'Playfair (sang)'], ['Dancing Script', 700, 'Dancing (viết tay)'],
    ['Lobster', 400, 'Lobster'], ['Pacifico', 400, 'Pacifico (dễ thương)']
  ];
  const TEMPLATES = [
    { label: 'Tiêu đề lớn', t: { text: 'TIÊU ĐỀ Ở ĐÂY', font: 0, size: 9, color: '#ffffff', stroke: 6, strokeColor: '#000000', shadow: true, y: 0.18, upper: true } },
    { label: 'Phụ đề', t: { text: 'Viết phụ đề của bạn', font: 1, size: 5, color: '#ffffff', stroke: 0, bg: '#000000', bgAlpha: 55, y: 0.82 } },
    { label: 'Trích dẫn', t: { text: '“Sống là để yêu thương”', font: 4, size: 6.5, color: '#ffffff', shadow: true, y: 0.5 } },
    { label: 'Viết tay', t: { text: 'Đà Lạt mộng mơ', font: 5, size: 9, color: '#fff3d6', shadow: true, y: 0.7 } },
    { label: 'Nhãn vàng', t: { text: 'SALE 50%', font: 2, size: 6, color: '#111111', bg: '#ffd60a', bgAlpha: 100, y: 0.12 } },
    { label: 'Neon', t: { text: 'Good vibes', font: 7, size: 8, color: '#ff4fd8', stroke: 3, strokeColor: '#ffffff', shadow: true, y: 0.5 } }
  ];

  function makeLayer(tpl) {
    return Object.assign({ text: 'Chữ mới', font: 0, size: 6, color: '#ffffff', stroke: 0, strokeColor: '#000000', shadow: false, bg: '#000000', bgAlpha: 0, align: 'center', upper: false, x: 0.5, y: 0.5 }, tpl || {});
  }

  // Vẽ mọi lớp chữ lên ctx kích thước w×h; lưu khung bao để kéo thả.
  function drawAll(ctx, w, h, layers, selected) {
    layers.forEach((L, idx) => {
      const f = FONTS[L.font] || FONTS[0];
      const px = Math.max(6, L.size / 100 * w);
      ctx.save();
      ctx.font = `${f[1]} ${px}px "${f[0]}"`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = L.align;
      const lines = (L.upper ? L.text.toUpperCase() : L.text).split('\n');
      const lh = px * 1.2, widths = lines.map(s => ctx.measureText(s).width), bw = Math.max(1, ...widths);
      const bh = lh * lines.length, pad = px * 0.3;
      let cx = L.x * w, cy = L.y * h;
      // giữ chữ luôn nằm trong khung ảnh
      const off = L.align === 'left' ? 0 : L.align === 'right' ? bw : bw / 2;
      const minL = pad, maxL = w - bw - pad;
      let left = cx - off;
      left = maxL < minL ? (w - bw) / 2 : Math.min(maxL, Math.max(minL, left));
      cx = left + off;
      cy = Math.min(h - bh / 2 - pad, Math.max(bh / 2 + pad, cy));
      const top = cy - bh / 2;
      L._box = { x: (left - pad) / w, y: (top - pad) / h, w: (bw + pad * 2) / w, h: (bh + pad * 2) / h };
      if (L.bgAlpha > 0) {
        ctx.fillStyle = L.bg; ctx.globalAlpha = L.bgAlpha / 100;
        const r = px * 0.25, x0 = left - pad, y0 = top - pad, ww = bw + pad * 2, hh = bh + pad * 2;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x0, y0, ww, hh, r); else ctx.rect(x0, y0, ww, hh);
        ctx.fill(); ctx.globalAlpha = 1;
      }
      lines.forEach((s, i) => {
        const y = top + lh * (i + 0.5);
        if (L.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.06; }
        if (L.stroke > 0) {
          ctx.lineJoin = 'round'; ctx.strokeStyle = L.strokeColor; ctx.lineWidth = L.stroke / 100 * px * 2.4;
          ctx.strokeText(s, cx, y); ctx.shadowColor = 'transparent';
        }
        ctx.fillStyle = L.color; ctx.fillText(s, cx, y);
      });
      ctx.restore();
      if (selected === idx) {
        ctx.save(); ctx.setLineDash([6, 4]); ctx.strokeStyle = '#ff4f8b'; ctx.lineWidth = Math.max(1.5, w / 600);
        ctx.strokeRect(L._box.x * w, L._box.y * h, L._box.w * w, L._box.h * h); ctx.restore();
      }
    });
  }

  function hit(layers, nx, ny) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const b = layers[i]._box;
      if (b && nx >= b.x && nx <= b.x + b.w && ny >= b.y && ny <= b.y + b.h) return i;
    }
    return -1;
  }

  window.TextLayers = { FONTS, TEMPLATES, makeLayer, drawAll, hit };
})();
