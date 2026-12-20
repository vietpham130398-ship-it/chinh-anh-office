/* Thư viện preset. Mỗi preset gốc sinh thêm 2 biến thể, tổng cộng hơn 100 mẫu.
   Muốn thêm preset: thêm một dòng vào BASES là xong. */
(function () {
  'use strict';
  const S = (hue, sat) => ({ hue, sat });
  const BASES = [
    // Phim
    ['Phim', 'Kodak Gold', { temp: 15, saturation: 10, contrast: 10, fade: 8, splitH: S(45, 25), splitS: S(200, 10), grain: 15 }],
    ['Phim', 'Portra', { temp: 8, saturation: -10, contrast: -5, fade: 10, highlights: -15, splitH: S(35, 15), grain: 10 }],
    ['Phim', 'Fuji Superia', { tint: -8, saturation: 10, contrast: 12, splitS: S(170, 25), splitH: S(60, 10), grain: 15 }],
    ['Phim', 'Fuji 400H', { temp: -5, tint: -5, saturation: -15, fade: 15, splitS: S(180, 20), exposure: 0.15 }],
    ['Phim', 'Cine 800T', { temp: -25, contrast: 15, splitH: S(20, 30), splitS: S(200, 30), grain: 20, vignette: 15 }],
    ['Phim', 'Agfa Vista', { temp: 10, tint: 5, saturation: 20, contrast: 15, splitH: S(15, 20) }],
    ['Phim', 'Lomo', { contrast: 35, saturation: 25, vignette: 45, splitS: S(220, 15) }],
    ['Phim', 'Polaroid', { fade: 25, saturation: -15, temp: 10, splitH: S(50, 25), splitS: S(190, 15), contrast: -10 }],
    // Hàn Quốc
    ['Hàn Quốc', 'Hàn trong trẻo', { exposure: 0.25, contrast: -10, saturation: -10, highlights: -10, shadows: 20, temp: -6, tint: 4, fade: 6 }],
    ['Hàn Quốc', 'Hồng đào', { exposure: 0.2, tint: 10, temp: 5, saturation: -5, splitH: S(350, 15), fade: 8 }],
    ['Hàn Quốc', 'Café sữa', { temp: 15, saturation: -20, fade: 15, splitH: S(40, 20), contrast: -5 }],
    ['Hàn Quốc', 'Seoul mát', { temp: -15, saturation: -10, splitS: S(190, 15), exposure: 0.15, fade: 10 }],
    // Hoài cổ
    ['Hoài cổ', 'Thập niên 90', { fade: 20, saturation: -20, temp: 12, contrast: -10, splitH: S(45, 30), grain: 25, vignette: 20 }],
    ['Hoài cổ', 'Sepia', { mono: 1, splitH: S(35, 45), splitS: S(30, 30), fade: 10 }],
    ['Hoài cổ', 'Máy ảnh cũ', { temp: 20, tint: 5, saturation: 10, splitS: S(20, 20), fade: 15, contrast: 10 }],
    ['Hoài cổ', 'Bạc màu', { saturation: -40, fade: 30, contrast: -20, temp: 8, grain: 20 }],
    // Điện ảnh
    ['Điện ảnh', 'Teal & Orange', { contrast: 15, splitS: S(190, 35), splitH: S(30, 35), saturation: 5, highlights: -10 }],
    ['Điện ảnh', 'Bom tấn', { contrast: 25, splitS: S(200, 25), splitH: S(35, 20), vignette: 25, shadows: -10 }],
    ['Điện ảnh', 'Phim Nhật', { exposure: 0.15, contrast: -15, saturation: -15, temp: -8, tint: -4, fade: 15, splitS: S(160, 12) }],
    ['Điện ảnh', 'Ma trận', { tint: -25, splitS: S(120, 25), contrast: 20, saturation: -20 }],
    ['Điện ảnh', 'Moody tối', { exposure: -0.25, contrast: 20, saturation: -25, shadows: -15, vignette: 35, splitS: S(210, 15) }],
    ['Điện ảnh', 'Hoàng hôn', { temp: 30, saturation: 15, splitH: S(35, 30), contrast: 10 }],
    // Đen trắng
    ['Đen trắng', 'Cổ điển', { mono: 1, contrast: 15 }],
    ['Đen trắng', 'Tương phản', { mono: 1, contrast: 45, vignette: 20 }],
    ['Đen trắng', 'Mềm mại', { mono: 1, contrast: -10, fade: 15 }],
    ['Đen trắng', 'Noir', { mono: 1, contrast: 55, exposure: -0.2, vignette: 45, grain: 20 }],
    ['Đen trắng', 'Selenium', { mono: 1, splitS: S(220, 20), splitH: S(40, 10), contrast: 10 }],
    // Ẩm thực
    ['Ẩm thực', 'Món ngon', { temp: 12, saturation: 20, vibrance: 20, contrast: 10, shadows: 15 }],
    ['Ẩm thực', 'Tươi mát', { exposure: 0.15, vibrance: 30, temp: -5, highlights: -10 }],
    // Phong cảnh
    ['Phong cảnh', 'Trời xanh', { vibrance: 35, temp: -8, highlights: -25, shadows: 20, contrast: 10 }],
    ['Phong cảnh', 'Rừng xanh', { tint: -10, vibrance: 25, splitS: S(150, 15), contrast: 10 }],
    ['Phong cảnh', 'Biển', { temp: -12, vibrance: 30, splitS: S(195, 20), highlights: -15 }],
    ['Phong cảnh', 'Mùa thu', { temp: 25, tint: 5, saturation: 15, splitH: S(30, 25) }],
    // Chân dung
    ['Chân dung', 'Da sáng', { exposure: 0.2, tint: 4, temp: 5, contrast: -8, highlights: -10, saturation: -5 }],
    ['Chân dung', 'Da nâu khoẻ', { temp: 15, saturation: 5, contrast: 10, splitH: S(30, 15) }],
    // Đêm & Neon
    ['Đêm & Neon', 'Cyberpunk', { tint: 25, temp: -20, contrast: 20, saturation: 25, splitS: S(260, 30), splitH: S(320, 25) }],
    ['Đêm & Neon', 'Phố đêm', { temp: -18, contrast: 15, splitS: S(220, 25), splitH: S(35, 15), vibrance: 15 }],
    // Pastel
    ['Pastel', 'Pastel mộng', { exposure: 0.2, contrast: -25, saturation: -20, fade: 20, splitH: S(330, 15), splitS: S(200, 15) }],
    ['Pastel', 'Kẹo ngọt', { exposure: 0.15, contrast: -10, vibrance: 20, tint: 8, fade: 10 }]
  ];

  const add = (a, k, v) => Object.assign({}, a, { [k]: (a[k] || 0) + v });
  const LIST = [];
  BASES.forEach(([cat, name, look], i) => {
    const id = 'p' + i;
    LIST.push({ id, cat, name, look });
    if (look.mono) {
      LIST.push({ id: id + 'c', cat, name: name + ' · Đậm', look: add(look, 'contrast', 25) });
      LIST.push({ id: id + 's', cat, name: name + ' · Nhẹ', look: add(add(look, 'contrast', -15), 'fade', 10) });
    } else {
      LIST.push({ id: id + 'w', cat, name: name + ' · Ấm', look: add(add(look, 'temp', 18), 'tint', 3) });
      LIST.push({ id: id + 'k', cat, name: name + ' · Lạnh', look: add(look, 'temp', -18) });
    }
  });

  // Preset người dùng tự lưu (copy màu, file .cube, chỉnh tay) nằm trong localStorage
  const KEY = 'chinhanh.presets.v1';
  // LUT lưu gọn: số 16-bit mã hoá base64 (~25 lần nhỏ hơn JSON)
  function packCube(c) {
    const u = new Uint16Array(c.data.length);
    for (let i = 0; i < u.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, c.data[i])) * 65535);
    const b = new Uint8Array(u.buffer); let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return { size: c.size, b64: btoa(s) };
  }
  function unpackCube(c) {
    if (c.b64) {
      const s = atob(c.b64), b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      const u = new Uint16Array(b.buffer), f = new Float32Array(u.length);
      for (let i = 0; i < u.length; i++) f[i] = u[i] / 65535;
      return { size: c.size, data: f };
    }
    return { size: c.size, data: new Float32Array(c.data) };
  }
  function fromPlain(arr) {
    if (!Array.isArray(arr)) throw new Error('bad');
    return arr.filter(p => p && p.look && p.name).map(p => {
      if (p.look.cube) p.look.cube = unpackCube(p.look.cube);
      return Object.assign(p, { cat: 'Của tôi', custom: true });
    });
  }
  function loadCustom() {
    try { return fromPlain(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { return []; }
  }
  function saveCustom(arr) {
    const plain = arr.map(p => {
      const look = Object.assign({}, p.look);
      if (look.cube) look.cube = packCube(look.cube);
      return Object.assign({}, p, { look });
    });
    try { localStorage.setItem(KEY, JSON.stringify(plain)); return true; } catch (e) { return false; }
  }

  window.Presets = { LIST, CATS: [...new Set(BASES.map(b => b[0]))], loadCustom, saveCustom, fromPlain, KEY };
})();
