/* Giao diện chính. Mọi xử lý diễn ra trong trình duyệt, không gửi ảnh đi đâu. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const E = window.Engine, P = window.Presets, TL = window.TextLayers;
  const isPhone = matchMedia('(max-width: 820px)').matches || (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 820);
  const PREVIEW = isPhone ? 1080 : 1400;
  const MAX_EXPORT = isPhone ? 4096 : 8000;

  const st = {
    name: 'anh', src: null, rot: 0, flip: false,
    aspect: 0, cropX: 0, cropY: 0, zoom: 1,
    presetId: null, strength: 1, adjust: { hsl: emptyBands() }, copy: null,
    texts: [], sel: -1, warp: new window.Warp(),
    custom: P.loadCustom(), cat: 'Phim', tab: 'preset', compare: false,
    tool: 'push', band: 0
  };
  const cache = {};
  function emptyBands() { return Array.from({ length: 8 }, () => ({ h: 0, s: 0, l: 0 })); }

  // ---------- Tiện ích ----------
  let toastT;
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function busy(on) { $('busy').hidden = !on; }
  const nextFrame = () => new Promise(r => setTimeout(r, 16));
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function ctx2d(c) { return c.getContext('2d', { willReadFrequently: true }); }

  async function loadImage(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* thử cách khác */ }
    }
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
      img.onerror = () => rej(new Error('Không đọc được ảnh này'));
      img.src = url;
    });
  }
  const dims = img => [img.naturalWidth || img.width, img.naturalHeight || img.height];

  // Ảnh nguồn sau khi xoay/lật, thu nhỏ sao cho cạnh dài <= maxLong
  function rotated(img, rot, flip, maxLong) {
    const [w0, h0] = dims(img);
    const k = Math.min(1, maxLong / Math.max(w0, h0));
    const w = Math.round(w0 * k), h = Math.round(h0 * k), sw = rot % 180 ? h : w, sh = rot % 180 ? w : h;
    const c = canvas(sw, sh), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.translate(sw / 2, sh / 2); if (flip) x.scale(-1, 1); x.rotate(rot * Math.PI / 180);
    x.drawImage(img, -w / 2, -h / 2, w, h);
    return c;
  }
  function cropRect(RW, RH, o) {
    o = o || st;
    const a = o.aspect || RW / RH;
    let cw, ch;
    if (RW / RH > a) { ch = RH; cw = RH * a; } else { cw = RW; ch = RW / a; }
    cw /= o.zoom; ch /= o.zoom;
    const sx = (RW - cw) / 2 * (1 + o.cropX), sy = (RH - ch) / 2 * (1 + o.cropY);
    return { sx, sy, cw, ch };
  }
  // Ảnh sau khi cắt khổ (+ bóp gọn nếu có), cạnh dài <= maxOut
  // size: số = cạnh dài tối đa (không phóng to); {fit:N} = vừa N px (cho xem trước, được phóng);
  // {width:N} = chiều rộng đúng N px (ảnh mạng xã hội 1080×1350, 1080×1920)
  function scaleFor(r, size) {
    if (!size) return 1;
    if (typeof size === 'number') return Math.min(1, size / Math.max(r.cw, r.ch));
    if (size.fit) return Math.min(4, size.fit / Math.max(r.cw, r.ch));
    if (size.width) return size.width / r.cw;
    return 1;
  }
  function geometry(srcC, size, warp, srcData, fast) {
    const r = cropRect(srcC.width, srcC.height);
    const k = scaleFor(r, size);
    const ow = Math.max(1, Math.round(r.cw * k)), oh = Math.max(1, Math.round(r.ch * k));
    if (warp && warp.used) {
      const data = srcData || ctx2d(srcC).getImageData(0, 0, srcC.width, srcC.height);
      // bóp ở độ phân giải vùng cắt rồi mới thu nhỏ để ảnh mịn (khi đang kéo cọ thì vẽ nhanh)
      const m = fast ? 1 : 1.5;
      const fw = Math.max(1, Math.round(Math.min(Math.max(r.cw, ow), ow * m))), fh = Math.max(1, Math.round(fw * r.ch / r.cw));
      const out = warp.render(data, r.sx, r.sy, r.cw, r.ch, fw, fh);
      const c1 = canvas(fw, fh); c1.getContext('2d').putImageData(out, 0, 0);
      if (fw === ow && fh === oh) return c1;
      const c2 = canvas(ow, oh), x2 = c2.getContext('2d'); x2.imageSmoothingQuality = 'high';
      x2.drawImage(c1, 0, 0, ow, oh); return c2;
    }
    const c = canvas(ow, oh), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(srcC, r.sx, r.sy, r.cw, r.ch, 0, 0, ow, oh);
    return c;
  }

  // ---------- Chuỗi màu ----------
  function presetLook(id) {
    id = id === undefined ? st.presetId : id;
    if (!id) return null;
    const p = P.LIST.find(x => x.id === id) || st.custom.find(x => x.id === id);
    return p ? p.look : null;
  }
  function colorFn(ctx, look, strength, withAdjust, copy) {
    const o = [0, 0, 0], adj = withAdjust ? st.adjust : null;
    const cp = copy === undefined ? st.copy : copy;
    const copyLook = cp ? { transferRef: cp.ref, transferAmt: cp.strength } : null;
    return function (r, g, b, out) {
      if (copyLook) { E.applyLook(copyLook, r, g, b, ctx, o); r = o[0]; g = o[1]; b = o[2]; }
      if (look) { E.applyLook(look, r, g, b, ctx, o); r += (o[0] - r) * strength; g += (o[1] - g) * strength; b += (o[2] - b) * strength; }
      if (adj) { E.applyLook(adj, r, g, b, ctx, o); r = o[0]; g = o[1]; b = o[2]; }
      out[0] = r; out[1] = g; out[2] = b; return out;
    };
  }
  function needStats(look) { return !!(st.copy || (look && look.transferRef)); }
  function statsOf(c) {
    const k = Math.min(1, 256 / Math.max(c.width, c.height)), s = canvas(c.width * k, c.height * k);
    s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
    return E.labStats(ctx2d(s).getImageData(0, 0, s.width, s.height));
  }
  // Xử lý màu + hiệu ứng lên một canvas (sửa trực tiếp)
  function processCanvas(c, statsSrc, N) {
    const look = presetLook();
    const ctx = needStats(look) ? { srcStats: statsSrc || statsOf(c) } : null;
    const lut = E.buildLUT(colorFn(ctx, look, st.strength, true), N || 33);
    const x = ctx2d(c), img = x.getImageData(0, 0, c.width, c.height);
    E.processImageData(img, lut, E.spatialOf(look, st.strength, st.adjust));
    x.putImageData(img, 0, 0);
    return c;
  }

  // ---------- Xem trước ----------
  const view = $('view'), vctx = ctx2d(view);
  function prevSource() {
    const key = st.rot + '|' + st.flip;
    if (!cache.prev || cache.prevKey !== key) {
      cache.prev = rotated(st.src, st.rot, st.flip, 2048); cache.prevKey = key; cache.prevData = null;
    }
    return cache.prev;
  }
  function prevData() {
    const c = prevSource();
    if (!cache.prevData) cache.prevData = ctx2d(c).getImageData(0, 0, c.width, c.height);
    return cache.prevData;
  }

  let pending = false, thumbsDirty = true;
  function render() {
    if (pending || !st.src) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const src = prevSource();
      const fast = !!(drag && drag.mode === 'warp');
      const g = geometry(src, { fit: fast ? Math.round(PREVIEW * 0.6) : PREVIEW }, st.compare ? null : st.warp, st.warp.used ? prevData() : null, fast);
      if (!st.compare) processCanvas(g);
      view.width = g.width; view.height = g.height;
      cache.base = g;
      drawOverlay();
      if (thumbsDirty) { thumbsDirty = false; scheduleThumbs(); }
    });
  }
  function drawOverlay() {
    if (!cache.base) return;
    vctx.drawImage(cache.base, 0, 0);
    if (!st.compare) TL.drawAll(vctx, view.width, view.height, st.texts, st.tab === 'text' ? st.sel : -1);
  }
  function geometryChanged() { thumbsDirty = true; render(); }

  async function openFile(file) {
    if (!file) return;
    busy(true);
    try {
      const img = await loadImage(file);
      setSource(img, (file.name || 'anh').replace(/\.[^.]+$/, ''));
    } catch (e) { toast(e.message || 'Không mở được ảnh'); }
    busy(false);
  }
  function setSource(img, name) {
    st.src = img; st.name = name; st.rot = 0; st.flip = false; st.cropX = st.cropY = 0; st.zoom = 1;
    $('cropX').value = 0; $('cropY').value = 0; $('cropZoom').value = 100; $('zoomOut').textContent = '100%';
    cache.prev = null; cache.full = null;
    const [w, h] = dims(img); st.warp.reset(h / w);
    $('empty').hidden = true; resetView();
    geometryChanged();
  }

  // Ảnh mẫu vẽ bằng code (không dùng ảnh có bản quyền)
  function sampleImage() {
    const c = canvas(1200, 1500), x = c.getContext('2d');
    let gr = x.createLinearGradient(0, 0, 0, 900);
    gr.addColorStop(0, '#5b8fd8'); gr.addColorStop(0.6, '#f3b37a'); gr.addColorStop(1, '#f7d9a8');
    x.fillStyle = gr; x.fillRect(0, 0, 1200, 1500);
    x.fillStyle = '#fff2c4'; x.beginPath(); x.arc(880, 560, 90, 0, 7); x.fill();
    x.fillStyle = '#3d6b4f'; x.beginPath(); x.moveTo(0, 900); x.lineTo(300, 640); x.lineTo(620, 880); x.lineTo(900, 700); x.lineTo(1200, 860); x.lineTo(1200, 1500); x.lineTo(0, 1500); x.fill();
    x.fillStyle = '#2a4a8a'; x.fillRect(0, 1180, 1200, 320);
    x.fillStyle = '#e8b896'; x.beginPath(); x.ellipse(600, 900, 190, 240, 0, 0, 7); x.fill();
    x.fillStyle = '#2b1d16'; x.beginPath(); x.ellipse(600, 760, 215, 170, 0, Math.PI, 0); x.fill();
    x.fillStyle = '#2b1d16'; x.beginPath(); x.arc(530, 880, 16, 0, 7); x.arc(670, 880, 16, 0, 7); x.fill();
    x.fillStyle = '#d9656b'; x.beginPath(); x.ellipse(600, 1010, 50, 18, 0, 0, 7); x.fill();
    x.fillStyle = '#c8414b'; x.fillRect(380, 1140, 440, 360);
    return c;
  }

  // ---------- Tabs ----------
  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.tab = b.dataset.tab;
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + st.tab));
    view.classList.toggle('brushing', st.tab === 'reshape');
    $('brushRing').hidden = true;
    drawOverlay();
  });

  // ---------- Preset ----------
  function allCats() { return ['Tất cả', ...P.CATS, 'Của tôi']; }
  function presetsIn(cat) {
    if (cat === 'Của tôi') return st.custom;
    if (cat === 'Tất cả') return P.LIST;
    return P.LIST.filter(p => p.cat === cat);
  }
  function buildCats() {
    $('presetCats').innerHTML = '';
    allCats().forEach(c => {
      const b = document.createElement('button'); b.textContent = c; b.className = c === st.cat ? 'on' : '';
      b.onclick = () => { st.cat = c; buildCats(); buildGrid(); };
      $('presetCats').appendChild(b);
    });
  }
  let thumbJob = 0;
  function buildGrid() {
    const grid = $('presetGrid'); grid.innerHTML = '';
    const items = [{ id: null, name: 'Gốc' }, ...presetsIn(st.cat)];
    if (st.cat === 'Của tôi' && !st.custom.length) {
      grid.innerHTML = '<p class="hint">Chưa có preset riêng. Hãy dùng Copy màu, nhập file .cube, hoặc chỉnh tay rồi bấm “Lưu thành preset của tôi”.</p>';
    }
    items.forEach(p => {
      const b = document.createElement('button'); b.className = 'thumb' + (st.presetId === p.id ? ' on' : '');
      b.dataset.id = p.id || '';
      const c = document.createElement('canvas'); c.width = 96; c.height = 96;
      const s = document.createElement('span'); s.textContent = p.name;
      b.append(c, s);
      b.onclick = () => { st.presetId = p.id; grid.querySelectorAll('.thumb').forEach(t => t.classList.toggle('on', t === b)); render(); };
      if (p.custom) {
        const del = document.createElement('i'); del.textContent = '×'; del.title = 'Xoá preset';
        del.onclick = ev => {
          ev.stopPropagation();
          if (!del.classList.contains('confirm')) { // chạm lần 2 mới xoá
            del.classList.add('confirm'); del.textContent = 'Xoá?';
            setTimeout(() => { del.classList.remove('confirm'); del.textContent = '×'; }, 2500); return;
          }
          st.custom = st.custom.filter(x => x !== p); P.saveCustom(st.custom); if (st.presetId === p.id) st.presetId = null; buildGrid(); render();
        };
        b.appendChild(del);
      }
      grid.appendChild(b);
    });
    scheduleThumbs();
  }
  function thumbSource() {
    const base = st.src ? geometry(prevSource(), 0, null) : sampleImage();
    const k = 96 / Math.min(base.width, base.height), c = canvas(96, 96), x = c.getContext('2d');
    x.drawImage(base, (96 - base.width * k) / 2, (96 - base.height * k) / 2, base.width * k, base.height * k);
    return c;
  }
  function scheduleThumbs() {
    const job = ++thumbJob;
    setTimeout(async () => {
      if (job !== thumbJob) return;
      const src = thumbSource(), srcImg = ctx2d(src).getImageData(0, 0, 96, 96), stats = E.labStats(srcImg);
      const nodes = [...$('presetGrid').querySelectorAll('.thumb')];
      for (let i = 0; i < nodes.length; i++) {
        if (job !== thumbJob) return;
        const id = nodes[i].dataset.id || null, look = presetLook(id);
        const img = new ImageData(new Uint8ClampedArray(srcImg.data), 96, 96);
        if (look) {
          const lut = E.buildLUT(colorFn({ srcStats: stats }, look, 1, false, null), 9);
          E.processImageData(img, lut, { vignette: look.vignette || 0, grain: 0, sharpen: 0 });
        }
        nodes[i].querySelector('canvas').getContext('2d').putImageData(img, 0, 0);
        if (i % 12 === 11) await nextFrame();
      }
    }, 60);
  }
  $('strength').oninput = e => { st.strength = e.target.value / 100; $('strengthOut').textContent = e.target.value; render(); };

  function storeCustom(okMsg) {
    if (P.saveCustom(st.custom)) { if (okMsg) toast(okMsg, 4000); return true; }
    toast('Bộ nhớ trình duyệt đầy: preset mới chỉ dùng được đến khi tải lại trang. Hãy xoá bớt preset cũ.', 5000);
    return false;
  }
  $('cubeOpen').onchange = async e => {
    let n = 0; const bad = [], dup = [];
    for (const f of e.target.files) {
      try {
        let cube = E.parseCube(await f.text());
        // LUT lớn được thu về 25 điểm cho nhẹ bộ nhớ (khác biệt không nhìn thấy được)
        if (cube.size > 25) { const big = cube; cube = E.buildLUT((r, g, b, o) => E.applyLook({ cube: big }, r, g, b, null, o), 25); }
        const name = f.name.replace(/\.cube$/i, '');
        const old = st.custom.find(x => x.name === name && x.look.cube);
        if (old) { old.look = { cube }; dup.push(name); } else st.custom.push({ id: 'c' + Date.now() + n, cat: 'Của tôi', name, custom: true, look: { cube } });
        n++;
      } catch (err) { bad.push(f.name); }
    }
    e.target.value = '';
    let msg = n ? 'Đã nhập ' + n + ' file .cube vào “Của tôi”' + (dup.length ? ' (cập nhật ' + dup.length + ' file trùng tên)' : '') : '';
    if (bad.length) msg += (msg ? '. ' : '') + 'Không đọc được: ' + bad.join(', ') + ' (cần LUT 3D dạng .cube)';
    if (n) { storeCustom(); st.cat = 'Của tôi'; buildCats(); buildGrid(); }
    toast(msg, bad.length ? 6000 : 3000);
  };
  function resetBaked() { // sau khi lưu preset: bỏ các phần đã gộp vào preset để không bị áp 2 lần
    st.adjust = { hsl: emptyBands() }; buildSliders(); buildBands();
    st.copy = null; $('refImg').hidden = true; $('refHint').hidden = false;
    st.strength = 1; $('strength').value = 100; $('strengthOut').textContent = 100;
  }
  $('btnSaveLook').onclick = () => {
    const look = presetLook();
    if (!look && !st.copy && Object.keys(st.adjust).length === 1 && !st.adjust.hsl.some(b => b.h || b.s || b.l)) { toast('Chưa có gì để lưu: hãy chọn preset hoặc chỉnh màu trước'); return; }
    const noCopy = colorFn(null, look, st.strength, true, null);
    const saved = { cube: E.buildLUT(noCopy, 17) };
    const sp = E.spatialOf(look, st.strength, st.adjust);
    Object.assign(saved, { vignette: sp.vignette, grain: sp.grain, sharpen: sp.sharpen, smooth: sp.smooth });
    if (st.copy) { saved.transferRef = st.copy.ref; saved.transferAmt = st.copy.strength; }
    const name = $('lookName').value.trim() || ('Preset của tôi ' + (st.custom.length + 1)); $('lookName').value = '';
    const item = { id: 'u' + Date.now(), cat: 'Của tôi', name, custom: true, look: saved };
    st.custom.push(item);
    storeCustom('Đã lưu “' + name + '” và chọn sẵn nó (các chỉnh tay đã gộp vào preset).');
    resetBaked(); st.presetId = item.id;
    st.cat = 'Của tôi'; buildCats(); buildGrid(); render();
  };

  // ---------- Copy màu ----------
  $('refOpen').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) await setReference(f);
  };
  async function setReference(f) {
    try {
      const img = await loadImage(f), [w, h] = dims(img);
      const k = Math.min(1, 512 / Math.max(w, h)), c = canvas(w * k, h * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      st.copy = { ref: E.labStats(ctx2d(c).getImageData(0, 0, c.width, c.height)), strength: $('copyStrength').value / 100 };
      $('refImg').src = c.toDataURL('image/jpeg', 0.8); $('refImg').hidden = false; $('refHint').hidden = true;
      if (!st.src) toast('Đã lấy màu mẫu. Giờ mở ảnh của bạn để xem kết quả.');
      render();
    } catch (err) { toast('Không đọc được ảnh mẫu'); }
  }
  const refDrop = $('refDrop');
  refDrop.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); });
  refDrop.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer.files[0]; if (f) setReference(f); });
  $('copyStrength').oninput = e => { $('copyOut').textContent = e.target.value; if (st.copy) { st.copy.strength = e.target.value / 100; render(); } };
  $('btnCopyClear').onclick = () => { st.copy = null; $('refImg').hidden = true; $('refHint').hidden = false; render(); };
  $('btnCopySave').onclick = () => {
    if (!st.copy) { toast('Chọn ảnh mẫu trước đã'); return; }
    const name = $('copyName').value.trim() || ('Màu copy ' + (st.custom.length + 1));
    const item = { id: 't' + Date.now(), cat: 'Của tôi', name, custom: true, look: { transferRef: st.copy.ref, transferAmt: st.copy.strength } };
    st.custom.push(item); $('copyName').value = '';
    storeCustom('Đã lưu “' + name + '” vào Preset › Của tôi và chọn sẵn nó');
    st.copy = null; $('refImg').hidden = true; $('refHint').hidden = false;
    st.presetId = item.id; st.strength = 1; $('strength').value = 100; $('strengthOut').textContent = 100;
    st.cat = 'Của tôi'; buildCats(); buildGrid(); render();
  };

  // ---------- Chỉnh tay ----------
  const SLIDERS = [
    ['Ánh sáng'],
    ['exposure', 'Phơi sáng', -100, 100, 50], ['contrast', 'Tương phản', -100, 100], ['highlights', 'Vùng sáng', -100, 100],
    ['shadows', 'Vùng tối', -100, 100], ['fade', 'Phai màu', 0, 100],
    ['Màu sắc'],
    ['temp', 'Nhiệt độ (ấm/lạnh)', -100, 100], ['tint', 'Tông (xanh/hồng)', -100, 100],
    ['saturation', 'Bão hoà', -100, 100], ['vibrance', 'Độ rực', -100, 100],
    ['Làm đẹp & hiệu ứng'],
    ['smooth', 'Mịn da', 0, 100], ['sharpen', 'Làm nét', 0, 100], ['vignette', 'Tối góc', -100, 100], ['grain', 'Hạt phim', 0, 100]
  ];
  function buildSliders() {
    const box = $('sliders'); box.innerHTML = '';
    SLIDERS.forEach(s => {
      if (s.length === 1) { const h = document.createElement('h3'); h.textContent = s[0]; box.appendChild(h); return; }
      const [key, label, min, max, div] = s;
      const row = document.createElement('div'); row.className = 'row';
      const cur = Math.round((st.adjust[key] || 0) * (div || 1));
      row.innerHTML = `<label title="Chạm 2 lần để về 0">${label} <output>${cur}</output></label><input type="range" min="${min}" max="${max}" value="${cur}">`;
      const inp = row.querySelector('input'), out = row.querySelector('output');
      const set = v => { out.textContent = v; st.adjust[key] = v / (div || 1); if (!+v) delete st.adjust[key]; render(); };
      inp.oninput = () => set(inp.value);
      row.querySelector('label').ondblclick = () => { inp.value = 0; set(0); };
      box.appendChild(row);
    });
  }
  function buildBands() {
    const box = $('bands'); box.innerHTML = '';
    E.BANDS.forEach((b, i) => {
      const d = document.createElement('button'); d.title = b.name; d.style.background = b.sw;
      d.className = i === st.band ? 'on' : '';
      const used = st.adjust.hsl[i]; if (used.h || used.s || used.l) d.classList.add('used');
      d.onclick = () => { st.band = i; buildBands(); };
      box.appendChild(d);
    });
    const bs = $('bandSliders'); bs.innerHTML = '';
    const band = st.adjust.hsl[st.band];
    [['h', 'Sắc độ'], ['s', 'Bão hoà'], ['l', 'Độ sáng']].forEach(([k, label]) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<label>${label} · ${E.BANDS[st.band].name} <output>${band[k]}</output></label><input type="range" min="-100" max="100" value="${band[k]}">`;
      const inp = row.querySelector('input'), out = row.querySelector('output');
      const set = v => { band[k] = +v; out.textContent = v; box.children[st.band].classList.toggle('used', !!(band.h || band.s || band.l)); render(); };
      inp.oninput = () => set(inp.value);
      row.querySelector('label').ondblclick = () => { inp.value = 0; set(0); };
      bs.appendChild(row);
    });
  }
  $('btnResetAdjust').onclick = () => { st.adjust = { hsl: emptyBands() }; buildSliders(); buildBands(); render(); };

  // ---------- Khổ ảnh ----------
  const ASPECTS = [['Gốc', 0], ['9:16', 9 / 16], ['4:5', 4 / 5], ['1:1', 1], ['3:4', 3 / 4], ['16:9', 16 / 9], ['4:3', 4 / 3]];
  function buildAspects() {
    $('aspects').innerHTML = '';
    ASPECTS.forEach(([l, a]) => {
      const b = document.createElement('button'); b.textContent = l; b.className = st.aspect === a ? 'on' : '';
      b.onclick = () => { st.aspect = a; buildAspects(); geometryChanged(); };
      $('aspects').appendChild(b);
    });
  }
  $('cropX').oninput = e => { st.cropX = e.target.value / 100; geometryChanged(); };
  $('cropY').oninput = e => { st.cropY = e.target.value / 100; geometryChanged(); };
  $('cropZoom').oninput = e => { st.zoom = e.target.value / 100; $('zoomOut').textContent = e.target.value + '%'; geometryChanged(); };
  function rotate(d) {
    st.rot = (st.rot + d + 360) % 360;
    if (st.src) st.warp.transform((d > 0) !== st.flip ? 'cw' : 'ccw');
    geometryChanged();
  }
  $('btnRotL').onclick = () => rotate(-90);
  $('btnRotR').onclick = () => rotate(90);
  $('btnFlip').onclick = () => { st.flip = !st.flip; if (st.src) st.warp.transform('flip'); geometryChanged(); };

  // ---------- Bóp gọn ----------
  $('warpTools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.tool = b.dataset.tool;
    $('warpTools').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('toolHint').textContent = TOOL_HINTS[st.tool];
  });
  const TOOL_HINTS = {
    push: 'Đẩy / kéo: chạm vào cạnh má, eo, bắp tay rồi kéo nhẹ vào trong.',
    shrink: 'Thu gọn: giữ cọ lên vùng muốn nhỏ lại (bắp tay, đùi, mũi).',
    grow: 'Phóng to: giữ cọ lên mắt hoặc vùng muốn to ra.',
    restore: 'Khôi phục: tô lên chỗ đã bóp để trả về như ảnh gốc. Muốn bỏ hết thì bấm “Bỏ hết bóp gọn”.'
  };
  $('brushSize').oninput = e => { $('brushOut').textContent = e.target.value; };
  $('brushForce').oninput = e => { $('forceOut').textContent = e.target.value; };
  $('btnWarpUndo').onclick = () => { if (st.warp.undo()) render(); else toast('Không còn gì để hoàn tác'); };
  $('btnWarpReset').onclick = () => { st.warp.clear(); render(); toast('Đã bỏ hết bóp gọn. Bấm “Hoàn tác” nếu lỡ tay.'); };

  function canvasPos(e) {
    const r = view.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, rect: r };
  }
  // vị trí trên ảnh xem trước -> toạ độ chuẩn hoá của ảnh nguồn đã xoay
  function toSource(p) {
    const src = prevSource(), r = cropRect(src.width, src.height);
    return { X: (r.sx + p.x * r.cw) / src.width, Y: (r.sy + p.y * r.ch) / src.width, R: $('brushSize').value / 100 * r.cw / src.width };
  }

  // ----- Phóng to / kéo khung nhìn (chỉ để xem, không cắt ảnh) -----
  const vw = { s: 1, x: 0, y: 0 };
  function applyView() {
    view.style.transform = vw.s === 1 && !vw.x && !vw.y ? '' : `translate(${vw.x}px, ${vw.y}px) scale(${vw.s})`;
    $('zoomLabel').textContent = Math.round(vw.s * 100) + '%';
  }
  function resetView() { vw.s = 1; vw.x = vw.y = 0; applyView(); }
  function layoutOrigin() { const r = $('stage').getBoundingClientRect(); return { x: r.left + view.offsetLeft, y: r.top + view.offsetTop }; }
  function zoomAt(cx, cy, ns) {
    ns = Math.min(8, Math.max(1, ns));
    const L = layoutOrigin(), qx = (cx - L.x - vw.x) / vw.s, qy = (cy - L.y - vw.y) / vw.s;
    vw.s = ns; vw.x = cx - L.x - ns * qx; vw.y = cy - L.y - ns * qy;
    if (ns === 1) vw.x = vw.y = 0;
    applyView();
  }
  function zoomCenter(f) { const r = $('stage').getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, vw.s * f); }
  $('zIn').onclick = () => zoomCenter(1.5);
  $('zOut').onclick = () => zoomCenter(1 / 1.5);
  $('zFit').onclick = resetView;
  $('stage').addEventListener('wheel', e => {
    if (!st.src) return;
    e.preventDefault(); zoomAt(e.clientX, e.clientY, vw.s * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  let drag = null, holdTimer = null, spaceDown = false;
  const pts = new Map();
  function showRing(e) {
    if (st.tab !== 'reshape' || !st.src) { $('brushRing').hidden = true; return; }
    const p = canvasPos(e), ring = $('brushRing'), stage = $('stage').getBoundingClientRect();
    const d = $('brushSize').value / 100 * p.rect.width * 2;
    ring.style.width = ring.style.height = d + 'px';
    ring.style.left = (e.clientX - stage.left - d / 2) + 'px'; ring.style.top = (e.clientY - stage.top - d / 2) + 'px';
    ring.hidden = false;
  }
  function brushAt(prev, cur) {
    const force = $('brushForce').value / 100;
    if (st.tool === 'push') {
      const vx = cur.X - prev.X, vy = cur.Y - prev.Y, dist = Math.hypot(vx, vy);
      if (!dist) return;
      const steps = Math.max(1, Math.ceil(dist / (cur.R * 0.25)));
      for (let i = 0; i < steps; i++) {
        st.warp.brush('push', prev.X + vx * i / steps, prev.Y + vy * i / steps, cur.R, force, vx / steps, vy / steps);
      }
    } else st.warp.brush(st.tool, cur.X, cur.Y, cur.R, st.tool === 'restore' ? Math.max(0.5, force) : force * 0.6);
    render();
  }
  function stopTool() { clearInterval(holdTimer); holdTimer = null; }
  const stageEl = $('stage');
  stageEl.addEventListener('pointerdown', e => {
    if (!st.src || e.target.closest('.zoombar')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stageEl.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (pts.size === 2) { // hai ngón: phóng to / kéo, huỷ nét cọ đang dở
      if (drag && drag.mode === 'warp' && drag.touched) { st.warp.undo(); render(); }
      stopTool();
      const [a, b] = [...pts.values()];
      drag = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: vw.s, x0: vw.x, y0: vw.y };
      return;
    }
    if (pts.size > 2) return;
    const onImg = e.target === view, p = canvasPos(e);
    const panKey = spaceDown || e.button === 1 || e.button === 2;
    if (st.tab === 'reshape' && onImg && !panKey) {
      st.warp.snapshot(); prevData();
      drag = { mode: 'warp', last: toSource(p), touched: false };
      if (st.tool !== 'push') {
        brushAt(drag.last, drag.last); drag.touched = true;
        holdTimer = setInterval(() => { if (drag && drag.mode === 'warp') brushAt(drag.last, drag.last); }, 90);
      }
      return;
    }
    const hitI = onImg && !panKey ? TL.hit(st.texts, p.x, p.y) : -1;
    if (hitI >= 0) {
      st.sel = hitI; drag = { mode: 'text', ox: p.x - st.texts[hitI].x, oy: p.y - st.texts[hitI].y };
      if (st.tab !== 'text') $('tabs').querySelector('[data-tab="text"]').click();
      buildLayers(); drawOverlay(); return;
    }
    if (vw.s > 1 || panKey) drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, x0: vw.x, y0: vw.y };
  });
  stageEl.addEventListener('pointermove', e => {
    if (e.target === view || (drag && drag.mode === 'warp')) showRing(e); else if (!drag) $('brushRing').hidden = true;
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    if (drag.mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = Math.min(8, Math.max(1, drag.s0 * d / Math.max(10, drag.d0)));
      const L = layoutOrigin(), qx = (drag.m0.x - L.x - drag.x0) / drag.s0, qy = (drag.m0.y - L.y - drag.y0) / drag.s0;
      vw.s = ns; vw.x = m.x - L.x - ns * qx; vw.y = m.y - L.y - ns * qy;
      if (ns === 1) vw.x = vw.y = 0;
      applyView();
    } else if (drag.mode === 'pan') {
      vw.x = drag.x0 + e.clientX - drag.sx; vw.y = drag.y0 + e.clientY - drag.sy; applyView();
    } else if (drag.mode === 'warp') {
      const cur = toSource(canvasPos(e));
      if (st.tool === 'push') { brushAt(drag.last, cur); drag.touched = true; }
      drag.last = cur;
    } else if (drag.mode === 'text') {
      const p = canvasPos(e), L = st.texts[st.sel];
      L.x = Math.min(1, Math.max(0, p.x - drag.ox)); L.y = Math.min(1, Math.max(0, p.y - drag.oy));
      drawOverlay();
    }
  });
  const endPtr = e => {
    pts.delete(e.pointerId);
    if (!drag) return;
    if (drag.mode === 'pinch') { if (pts.size === 0) drag = null; return; }
    const was = drag.mode === 'warp' && drag.touched;
    if (drag.mode === 'warp' && !drag.touched) st.warp.history.pop();
    drag = null; stopTool();
    if (was) render();
  };
  stageEl.addEventListener('pointerup', endPtr);
  stageEl.addEventListener('pointercancel', endPtr);
  stageEl.addEventListener('contextmenu', e => { if (st.src) e.preventDefault(); });
  view.addEventListener('pointerleave', () => { if (!drag) $('brushRing').hidden = true; });
  document.addEventListener('keydown', e => { if (e.code === 'Space' && e.target === document.body) { spaceDown = true; e.preventDefault(); } });
  document.addEventListener('keyup', e => { if (e.code === 'Space') spaceDown = false; });

  // ---------- Chữ ----------
  function buildTextUI() {
    $('textTemplates').innerHTML = '';
    TL.TEMPLATES.forEach(t => {
      const b = document.createElement('button'); b.textContent = '+ ' + t.label;
      b.onclick = () => {
        if (!st.src) { toast('Mở ảnh trước đã'); return; }
        st.texts.push(TL.makeLayer(JSON.parse(JSON.stringify(t.t)))); st.sel = st.texts.length - 1;
        buildLayers(); drawOverlay();
      };
      $('textTemplates').appendChild(b);
    });
    $('tFont').innerHTML = TL.FONTS.map((f, i) => `<option value="${i}" style="font-family:'${f[0]}';font-weight:${f[1]}">${f[2]}</option>`).join('');
  }
  function buildLayers() {
    const box = $('textLayers'); box.innerHTML = '';
    st.texts.forEach((L, i) => {
      const b = document.createElement('button'); b.className = i === st.sel ? 'on' : '';
      b.textContent = (L.text.split('\n')[0] || '(trống)').slice(0, 30);
      b.onclick = () => { st.sel = i; buildLayers(); drawOverlay(); };
      box.appendChild(b);
    });
    const L = st.texts[st.sel];
    $('textEditor').hidden = !L;
    if (!L) return;
    $('tText').value = L.text; $('tFont').value = L.font; $('tSize').value = L.size;
    $('tColor').value = L.color; $('tStrokeColor').value = L.strokeColor; $('tStroke').value = L.stroke;
    $('tBg').value = L.bg; $('tBgAlpha').value = L.bgAlpha; $('tShadow').checked = L.shadow;
    $('tUpper').checked = L.upper; $('tAlign').value = L.align;
  }
  function bindText(id, key, conv) {
    $(id).addEventListener('input', e => {
      const L = st.texts[st.sel]; if (!L) return;
      const el = e.target; L[key] = conv ? conv(el.type === 'checkbox' ? el.checked : el.value) : el.value;
      if (key === 'text') { const btn = $('textLayers').children[st.sel]; if (btn) btn.textContent = (L.text.split('\n')[0] || '(trống)').slice(0, 30); }
      drawOverlay();
    });
  }
  bindText('tText', 'text'); bindText('tFont', 'font', Number); bindText('tSize', 'size', Number);
  bindText('tColor', 'color'); bindText('tStrokeColor', 'strokeColor'); bindText('tStroke', 'stroke', Number);
  bindText('tBg', 'bg'); bindText('tBgAlpha', 'bgAlpha', Number); bindText('tShadow', 'shadow', Boolean);
  bindText('tUpper', 'upper', Boolean); bindText('tAlign', 'align');
  $('btnTextDel').onclick = () => { st.texts.splice(st.sel, 1); st.sel = st.texts.length - 1; buildLayers(); drawOverlay(); };

  // ---------- Xuất ảnh ----------
  function exportOpts() {
    const v = $('exSize').value;
    const size = v[0] === 'w' ? { width: +v.slice(1) } : (+v || MAX_EXPORT);
    return { type: $('exFormat').value, q: $('exQuality').value / 100, size, bg: $('exBg').value };
  }
  function batchSummary() {
    const f = $('exFormat'), z = $('exSize');
    $('batchSettings').textContent = `Lưu dạng ${f.options[f.selectedIndex].text}, chất lượng ${$('exQuality').value}, kích thước: ${z.options[z.selectedIndex].text}. Đổi ở tab Xuất.`;
  }
  ['exFormat', 'exSize', 'exQuality'].forEach(id => $(id).addEventListener('input', batchSummary));
  $('exQuality').oninput = e => { $('exQOut').textContent = e.target.value; };
  // JPG không có trong suốt: lót nền màu đã chọn (mặc định trắng)
  function finalize(c, o) {
    if (o.type === 'image/png' || o.type === 'image/webp') return c;
    const out = canvas(c.width, c.height), x = out.getContext('2d');
    x.fillStyle = o.bg || '#ffffff'; x.fillRect(0, 0, out.width, out.height); x.drawImage(c, 0, 0);
    return out;
  }
  const extOf = t => t === 'image/png' ? 'png' : t === 'image/webp' ? 'webp' : 'jpg';
  function toBlob(c, type, q) { return new Promise(res => c.toBlob(res, type, q)); }

  function download(blob, filename) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  // Trên điện thoại: hiện bảng "Lưu vào Ảnh". Phải bấm thêm 1 lần vì iPhone chỉ cho mở bảng Chia sẻ ngay sau một cú chạm.
  function saveBlob(blob, filename, isImage) {
    const file = typeof File === 'function' ? new File([blob], filename, { type: blob.type }) : null;
    const canShare = isPhone && file && navigator.canShare && navigator.canShare({ files: [file] });
    if (!canShare) { download(blob, filename); return; }
    const sheet = document.createElement('div'); sheet.className = 'sheet';
    const box = document.createElement('div'); sheet.appendChild(box);
    if (isImage) { const im = document.createElement('img'); im.src = URL.createObjectURL(blob); box.appendChild(im); }
    const b1 = document.createElement('button'); b1.className = 'btn primary'; b1.textContent = isImage ? 'Lưu vào Ảnh / Chia sẻ' : 'Chia sẻ / Lưu vào Tệp';
    const b2 = document.createElement('button'); b2.className = 'btn'; b2.textContent = 'Tải file xuống';
    const b3 = document.createElement('button'); b3.className = 'btn ghost'; b3.textContent = 'Đóng';
    const tip = document.createElement('p'); tip.textContent = isImage ? 'Trong bảng Chia sẻ, chọn “Lưu hình ảnh” để ảnh vào thư viện Ảnh.' : '';
    box.append(b1, b2, b3, tip);
    const close = () => sheet.remove();
    b1.onclick = async () => { try { await navigator.share({ files: [file] }); close(); } catch (e) { if (e.name !== 'AbortError') { download(blob, filename); close(); } } };
    b2.onclick = () => { download(blob, filename); close(); };
    b3.onclick = close; sheet.onclick = e => { if (e.target === sheet) close(); };
    document.body.appendChild(sheet);
  }

  async function renderFull(o) {
    if (!cache.full || cache.fullKey !== st.rot + '|' + st.flip) {
      cache.full = rotated(st.src, st.rot, st.flip, MAX_EXPORT); cache.fullKey = st.rot + '|' + st.flip;
    }
    const g = geometry(cache.full, o.size, st.warp, null);
    const stats = needStats(presetLook()) ? statsOf(g) : null;
    processCanvas(g, stats, 33);
    if (st.texts.length) TL.drawAll(g.getContext('2d'), g.width, g.height, st.texts, -1);
    return finalize(g, o);
  }
  async function exportImage() {
    if (!st.src) { toast('Mở ảnh trước đã'); return; }
    busy(true); await nextFrame();
    try {
      const o = exportOpts(), c = await renderFull(o);
      const blob = await toBlob(c, o.type, o.q);
      saveBlob(blob, st.name + '-chinhanh.' + extOf(o.type), true);
      toast('Đã xuất ảnh ' + c.width + '×' + c.height);
    } catch (e) { console.error(e); toast('Lỗi khi xuất: ảnh quá lớn so với bộ nhớ máy. Thử chọn kích thước nhỏ hơn.', 5000); }
    busy(false);
  }
  $('btnExport').onclick = exportImage;
  $('btnQuickSave').onclick = exportImage;
  $('btnExportCube').onclick = () => {
    const look = presetLook();
    const ctx = needStats(look) && cache.base ? { srcStats: statsOf(cache.base) } : null;
    const lut = E.buildLUT(colorFn(ctx, look, st.strength, true), 33);
    const p = P.LIST.find(x => x.id === st.presetId) || st.custom.find(x => x.id === st.presetId);
    const slug = (p ? p.name : 'mau-cua-toi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    saveBlob(new Blob([E.cubeToText(lut, p ? p.name : 'Chinh Anh Offline')], { type: 'text/plain' }), slug + '.cube');
  };

  // ---------- Hàng loạt ----------
  let batchFiles = [];
  function setBatch(files) {
    batchFiles = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|avif|gif|bmp)$/i.test(f.name));
    const list = $('batchList'); list.innerHTML = '';
    batchFiles.forEach(f => { const li = document.createElement('li'); li.textContent = f.name; list.appendChild(li); });
    $('btnBatchRun').disabled = !batchFiles.length;
    $('btnBatchRun').textContent = batchFiles.length ? `Xử lý ${batchFiles.length} ảnh và tải ZIP` : 'Xử lý và tải ZIP';
    batchSummary();
  }
  $('batchOpen').onchange = e => { setBatch([...e.target.files]); e.target.value = ''; };
  let batchStop = false;
  $('btnBatchStop').onclick = () => { batchStop = true; };
  $('btnBatchRun').onclick = async () => {
    const o = exportOpts(), zip = new window.ZipWriter(), prog = $('batchProg');
    const withText = $('batchText').checked, ownCopy = $('batchOwnCopy').checked;
    const sharedStats = !ownCopy && cache.base ? statsOf(cache.base) : null;
    $('batchRun').hidden = false; prog.max = batchFiles.length; prog.value = 0; batchStop = false;
    $('btnBatchRun').disabled = true;
    const used = new Set(); let ok = 0, done = 0;
    for (const f of batchFiles) {
      if (batchStop) break;
      $('batchCount').textContent = `${done + 1}/${batchFiles.length}`;
      await nextFrame();
      try {
        const img = await loadImage(f);
        // mỗi ảnh giữ hướng gốc của nó (không lấy góc xoay của ảnh đang mở)
        const src = rotated(img, 0, false, MAX_EXPORT);
        if (img.close) img.close();
        const g = geometry(src, o.size, null);
        processCanvas(g, sharedStats || (needStats(presetLook()) ? statsOf(g) : null), 33);
        if (withText && st.texts.length) TL.drawAll(g.getContext('2d'), g.width, g.height, st.texts, -1);
        const blob = await toBlob(finalize(g, o), o.type, o.q);
        let name = f.name.replace(/\.[^.]+$/, '') + '.' + extOf(o.type), n = 1;
        while (used.has(name)) name = f.name.replace(/\.[^.]+$/, '') + '-' + (n++) + '.' + extOf(o.type);
        used.add(name);
        zip.add(name, new Uint8Array(await blob.arrayBuffer()));
        ok++;
      } catch (e) { console.error(e); toast('Bỏ qua ' + f.name); }
      done++; prog.value = done;
    }
    if (ok) saveBlob(zip.blob(), 'chinhanh-' + ok + '-anh.zip', false);
    toast((batchStop ? 'Đã dừng. ' : '') + `Xong ${ok}/${batchFiles.length} ảnh` + (st.warp.used ? ' (bóp gọn chỉ áp cho ảnh đang mở)' : ''), 4500);
    $('batchRun').hidden = true; $('btnBatchRun').disabled = false;
  };

  // ---------- So sánh, mở ảnh, kéo thả ----------
  const cmp = $('btnCompare');
  const cmpOn = e => { e.preventDefault(); st.compare = true; render(); };
  const cmpOff = () => { if (st.compare) { st.compare = false; render(); } };
  cmp.addEventListener('pointerdown', cmpOn);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, cmpOff));

  $('fileOpen').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
  $('btnSample').onclick = () => setSource(sampleImage(), 'anh-mau');
  const stage = $('stage');
  ['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); stage.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, () => stage.classList.remove('drag')));
  document.addEventListener('drop', e => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/'));
    if (!files.length) return;
    if (st.tab === 'batch' || files.length > 1) {
      setBatch(files);
      if (st.tab !== 'batch') $('tabs').querySelector('[data-tab="batch"]').click();
      toast('Đã thêm ' + files.length + ' ảnh vào Hàng loạt');
    } else openFile(files[0]);
  });
  document.addEventListener('paste', e => {
    const it = [...(e.clipboardData || {}).items || []].find(x => x.type.startsWith('image/'));
    if (it) openFile(it.getAsFile());
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && st.tab === 'reshape') { e.preventDefault(); $('btnWarpUndo').click(); }
  });

  // ---------- Khởi động ----------
  buildCats(); buildGrid(); buildSliders(); batchSummary(); buildBands(); buildAspects(); buildTextUI();
  if (document.fonts) document.fonts.ready.then(drawOverlay);
  TL.FONTS.forEach(f => document.fonts && document.fonts.load(`${f[1]} 20px "${f[0]}"`).then(drawOverlay).catch(() => {}));
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.__app = st; // để kiểm thử
})();
