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
  if (st.custom.length) st.cat = 'Của tôi'; // có preset riêng thì mở sẵn mục đó
  // xin trình duyệt giữ dữ liệu lâu dài (không tự xoá khi máy thiếu dung lượng)
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  function emptyBands() { return Array.from({ length: 8 }, () => ({ h: 0, s: 0, l: 0 })); }

  // ---------- Tiện ích ----------
  let toastT;
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function busy(on, text) { $('busy').hidden = !on; $('busyText').textContent = on && text ? text : ''; }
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
      let gsrc = src;
      if (st.compare && st.srcHistory.length) { const h0 = st.srcHistory[0]; gsrc = rotated(h0.src, h0.rot, h0.flip, 2048); }
      const g = geometry(gsrc, { fit: fast ? Math.round(PREVIEW * 0.6) : PREVIEW }, st.compare ? null : st.warp, st.warp.used && !st.compare ? prevData() : null, fast);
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
    if (!st.compare && st.tab === 'erase' && eraseMask && eraseHas) {
      const src = prevSource(), r = cropRect(src.width, src.height);
      vctx.save(); vctx.globalAlpha = 0.4;
      vctx.drawImage(eraseMask, r.sx, r.sy, r.cw, r.ch, 0, 0, view.width, view.height);
      vctx.restore();
      // viền rõ quanh vùng đã chọn (trắng + đen để thấy được trên mọi nền)
      const W = view.width, H = view.height;
      const sil = (cache.sil && cache.sil.width === W && cache.sil.height === H) ? cache.sil : (cache.sil = canvas(W, H));
      const sx = sil.getContext('2d'); sx.clearRect(0, 0, W, H);
      sx.drawImage(eraseMask, r.sx, r.sy, r.cw, r.ch, 0, 0, W, H);
      sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, W, H); sx.globalCompositeOperation = 'source-over';
      const ring = (cache.ring && cache.ring.width === W && cache.ring.height === H) ? cache.ring : (cache.ring = canvas(W, H));
      const rx = ring.getContext('2d');
      const edge = (d, color) => {
        rx.clearRect(0, 0, W, H);
        for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]]) rx.drawImage(sil, dx, dy);
        rx.globalCompositeOperation = 'destination-out'; rx.drawImage(sil, 0, 0);
        rx.globalCompositeOperation = 'source-in'; rx.fillStyle = color; rx.fillRect(0, 0, W, H); rx.globalCompositeOperation = 'source-over';
        vctx.drawImage(ring, 0, 0);
      };
      edge(4, 'rgba(0,0,0,.75)'); edge(2, '#fff');
    }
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
    st.srcHistory = []; bgS = null; clearErase();
    if (autoPrev) { st.adjust = autoPrev.before; autoPrev = null; buildSliders(); buildBands(); setAutoBtn(); }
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
    view.classList.toggle('brushing', st.tab === 'reshape' || (st.tab === 'erase' && st.eraseTool !== 'pick'));
    if (st.tab === 'bg') { buildScenes(); AI.warm('person').catch(() => {}); }
    $('brushRing').hidden = true;
    drawOverlay();
  });

  // ---------- Preset ----------
  function allCats() { return ['Của tôi', 'Tất cả', ...P.CATS]; }
  function presetsIn(cat) {
    if (cat === 'Của tôi') return st.custom;
    if (cat === 'Tất cả') return [...st.custom, ...P.LIST];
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
      grid.innerHTML = '<p class="hint">Chưa có preset riêng. Hãy dùng Copy màu, nhập file .cube, hoặc chỉnh tay rồi bấm “Lưu màu hiện tại thành preset”.</p>';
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
          st.custom = st.custom.filter(x => x !== p); window.Cloud.markDeleted(p.id); storeCustom(); if (st.presetId === p.id) st.presetId = null; buildGrid(); render();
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
    if (P.saveCustom(st.custom)) { if (okMsg) toast(okMsg, 4000); window.Cloud.changed(); return true; }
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
  // ---------- Đăng nhập Google: preset riêng theo tài khoản (lưu trong Drive của người dùng) ----------
  const CL = window.Cloud;
  function cloudUI(state, msg) {
    $('cloudBox').hidden = !CL.enabled;
    $('btnCloud').textContent = CL.on ? 'Đăng xuất' : '☁ Đăng nhập Google để lưu preset lên Drive';
    $('btnCloud').className = 'btn small ' + (CL.on ? 'ghost' : 'primary');
    const label = { syncing: 'Đang đồng bộ…', ok: '✓ Đã đồng bộ', error: '⚠ Chưa đồng bộ' }[state] || '';
    $('cloudStatus').textContent = CL.on ? (CL.email ? CL.email + ' · ' : '') + label : 'Đăng nhập để preset theo bạn sang mọi máy.';
    if (msg) toast(msg, 4000);
  }
  CL.onStatus(cloudUI);
  CL.init(() => { P.saveCustom(st.custom); return JSON.parse(localStorage.getItem(P.KEY) || '[]'); }, arr => {
    const was = st.custom.length; localStorage.setItem(P.KEY, JSON.stringify(arr)); st.custom = P.loadCustom(); if (!was && st.custom.length) st.cat = 'Của tôi';
    if (st.presetId && !st.custom.some(x => x.id === st.presetId) && !P.LIST.some(x => x.id === st.presetId)) st.presetId = null;
    buildCats(); buildGrid(); render();
  });
  cloudUI();
  $('btnCloud').onclick = async () => {
    if (CL.on) { if (confirm('Đăng xuất? Preset vẫn còn trên máy này và trong Drive của bạn.')) CL.signOut(); return; }
    try { await CL.signIn(); cloudUI('ok'); }
    catch (e) { toast(e.message === 'offline' ? 'Cần có mạng để đăng nhập Google' : 'Chưa đăng nhập được (cửa sổ Google bị đóng hoặc bị chặn).', 5000); }
  };
  $('btnSaveLook2').onclick = () => { $('lookName').value = $('lookName2').value; $('lookName2').value = ''; $('btnSaveLook').onclick(); };
  // Sao lưu / khôi phục preset riêng bằng file (mang sang máy hoặc trình duyệt khác)
  $('btnBackup').onclick = () => {
    if (!st.custom.length) { toast('Chưa có preset riêng nào để sao lưu'); return; }
    P.saveCustom(st.custom);
    const blob = new Blob([JSON.stringify({ app: 'chinh-anh', v: 1, presets: JSON.parse(localStorage.getItem(P.KEY) || '[]') })], { type: 'application/json' });
    saveBlob(blob, 'preset-cua-toi-' + new Date().toISOString().slice(0, 10) + '.json', false);
    toast('Đã tạo file sao lưu ' + st.custom.length + ' preset');
  };
  $('backupOpen').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const j = JSON.parse(await f.text()), arr = P.fromPlain(Array.isArray(j) ? j : j.presets);
      let add = 0;
      arr.forEach(p => { if (!st.custom.some(x => x.id === p.id)) { st.custom.push(p); add++; } });
      storeCustom('Đã khôi phục ' + add + ' preset' + (arr.length > add ? ' (bỏ qua ' + (arr.length - add) + ' cái đã có)' : ''));
      st.cat = 'Của tôi'; buildCats(); buildGrid();
    } catch (err) { toast('File này không phải bản sao lưu preset'); }
  };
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
      const set = v => { out.textContent = v; st.adjust[key] = v / (div || 1); if (!+v) delete st.adjust[key]; if (autoPrev) { autoPrev = null; setAutoBtn(); } render(); };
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
    const er = st.tab === 'erase' && st.eraseTool !== 'pick';
    if ((st.tab !== 'reshape' && !er) || !st.src) { $('brushRing').hidden = true; return; }
    const p = canvasPos(e), ring = $('brushRing'), stage = $('stage').getBoundingClientRect();
    const d = (er ? $('eraseSize').value : $('brushSize').value) / 100 * p.rect.width * 2;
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
      if (drag && drag.mode === 'paint' && drag.snap) { const x = eraseMask.getContext('2d'); x.clearRect(0, 0, eraseMask.width, eraseMask.height); x.drawImage(drag.snap, 0, 0); eraseHas = drag.had; drawOverlay(); }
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
    if ((st.tab === 'erase' || (st.tab === 'bg' && st.bgPick)) && onImg && !panKey) {
      const cur = toSource(p);
      if (st.tab === 'bg' || st.eraseTool === 'pick') { drag = { mode: 'tap', cur, sx: e.clientX, sy: e.clientY }; return; } // chạy khi nhấc tay (để 2 ngón không chạm nhầm)
      const m = ensureMask(), snap = canvas(m.width, m.height); snap.getContext('2d').drawImage(m, 0, 0);
      drag = { mode: 'paint', last: cur, snap, had: eraseHas }; paintStroke(cur, cur); return;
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
    } else if (drag.mode === 'paint') {
      const cur = toSource(canvasPos(e)); paintStroke(drag.last, cur); drag.last = cur;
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
    if (drag.mode === 'tap') {
      const d = drag; drag = null;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 10) { if (st.tab === 'bg') pickProduct(d.cur); else pickAt(d.cur); }
      return;
    }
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
    const g = geometry(fullRot(), o.size, st.warp, null);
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

  // ---------- Sửa trên ảnh gốc (tách nền, xoá vật thể) có hoàn tác ----------
  st.srcHistory = [];
  function fullRot() {
    const key = st.rot + '|' + st.flip;
    if (!cache.full || cache.fullKey !== key || cache.fullSrc !== st.src) {
      cache.full = rotated(st.src, st.rot, st.flip, MAX_EXPORT); cache.fullKey = key; cache.fullSrc = st.src;
    }
    return cache.full;
  }
  function bake(c, keepHistory) {
    if (!keepHistory) { st.srcHistory.push({ src: st.src, rot: st.rot, flip: st.flip }); if (st.srcHistory.length > (isPhone ? 3 : 6)) st.srcHistory.shift(); }
    st.src = c; st.rot = 0; st.flip = false;
    cache.prev = null; cache.full = null; cache.prevData = null;
    geometryChanged();
  }
  function undoSourceQuiet() {
    const h = st.srcHistory.pop(); if (!h) return;
    st.src = h.src; st.rot = h.rot; st.flip = h.flip;
    cache.prev = null; cache.full = null; cache.prevData = null;
  }
  function undoSource() {
    const h = st.srcHistory.pop();
    if (!h) { toast('Không còn gì để hoàn tác'); return; }
    st.src = h.src; st.rot = h.rot; st.flip = h.flip; bgS = null; restoreFmt();
    toast('Đã hoàn tác' + (st.srcHistory.length ? ' (còn ' + st.srcHistory.length + ' bước)' : ''));
    cache.prev = null; cache.full = null; cache.prevData = null;
    document.querySelectorAll('#bgOpts button, #bgScenes button').forEach(b => b.classList.remove('on'));
    geometryChanged();
  }
  window.AI.onStage = t => { if (!$('busy').hidden) $('busyText').textContent = t; };
  window.AI.onProgress = (label, f) => { if (!$('busy').hidden) $('busyText').textContent = label + '… ' + Math.round(f * 100) + '%'; };
  function aiError(e) {
    console.error(e);
    if (e && e.user) { toast(e.message, 6000); return; }
    toast(navigator.onLine ? 'AI chưa chạy được trên máy này: ' + (e && e.message || e) : 'Lần đầu dùng AI cần có mạng để tải model. Hãy bật mạng rồi thử lại.', 6000);
  }
  function userErr(msg) { const e = new Error(msg); e.user = true; return e; }

  // ----- Tách nền -----
  let bgS = null;
  function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  // mặt nạ AI (nhỏ) -> ảnh alpha cỡ ảnh gốc, viền được làm mịn theo ảnh
  function buildAlpha(base, work, m, emptyMsg) {
    const wi = ctx2d(work).getImageData(0, 0, work.width, work.height);
    const up = AI.resizeMask(m, work.width, work.height);
    const ref = AI.guided(wi, up, Math.max(2, Math.round(Math.max(work.width, work.height) / 400)), 1e-4);
    const ac = canvas(work.width, work.height), ax = ac.getContext('2d'), ad = ax.createImageData(work.width, work.height);
    let any = 0;
    for (let i = 0; i < ref.length; i++) { const a = smoothstep(0.2, 0.8, ref[i] * 0.6 + up[i] * 0.4); ad.data[i * 4 + 3] = a * 255; if (a > 0.5) any++; }
    if (any < ref.length * 0.005) throw userErr(emptyMsg);
    ax.putImageData(ad, 0, 0);
    const alpha = canvas(base.width, base.height), alx = alpha.getContext('2d');
    alx.imageSmoothingQuality = 'high'; alx.drawImage(ac, 0, 0, base.width, base.height);
    return { base, alpha, small: ac, result: null, srcRef: st.src };
  }
  function workOf(base) {
    const k = Math.min(1, 1600 / Math.max(base.width, base.height)), work = canvas(base.width * k, base.height * k);
    work.getContext('2d').drawImage(base, 0, 0, work.width, work.height);
    return work;
  }
  async function bgSession() {
    if (bgS && (bgS.result === st.src || (bgS.result === null && bgS.srcRef === st.src))) return bgS;
    const base = fullRot(), work = workOf(base);
    const m = await AI.personMask(work);
    if (!m) throw new Error('không nhận được kết quả');
    bgS = buildAlpha(base, work, m, 'Không thấy người trong ảnh này. Với ảnh sản phẩm, hãy bấm “Chạm chọn vật cần giữ” rồi chạm vào sản phẩm.');
    return bgS;
  }
  // Ảnh sản phẩm: chạm vào vật cần giữ, AI tách vật đó khỏi nền
  async function pickProduct(cur) {
    if (bgBusy) return;
    // nếu đang xem kết quả thay nền thì tách lại từ ảnh trước khi thay
    if (bgS && bgS.result === st.src) undoSourceQuiet();
    const src = prevSource(), nx = cur.X, ny = cur.Y * src.width / src.height;
    if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return;
    bgBusy = true; busy(true, 'AI đang tách vật bạn chọn…'); await nextFrame();
    try {
      const base = fullRot(), work = workOf(base);
      const m = await AI.pickMask(work, nx, ny);
      if (!m) throw new Error('không nhận được kết quả');
      bgS = buildAlpha(base, work, m, 'Không tách được vật ở chỗ này, hãy chạm vào giữa sản phẩm.');
      st.bgPick = false; $('btnBgPick').classList.remove('on');
      bgBusy = false; busy(false);
      const cur = document.querySelector('#bgOpts button.on, #bgScenes button.on');
      if (cur && cur.dataset.bg) applyBg({ mode: cur.dataset.bg }, cur);
      else applyBg({ mode: 'color' }, $('bgOpts').querySelector('[data-bg=color]'));
      return;
    } catch (e) { aiError(e); }
    bgBusy = false; busy(false);
  }
  function cover(ctx, img, w, h) {
    const [iw, ih] = dims(img), k = Math.max(w / iw, h / ih);
    ctx.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  }
  // Nền mờ: làm mờ có trọng số để viền người không loang ra nền
  function blurredBackground(S, amount) {
    const W = S.base.width, H = S.base.height, k = Math.min(1, 480 / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const sc = canvas(w, h), sx = ctx2d(sc); sx.drawImage(S.base, 0, 0, w, h);
    const ac = canvas(w, h), axx = ctx2d(ac); axx.drawImage(S.small, 0, 0, w, h);
    const id = sx.getImageData(0, 0, w, h), al = axx.getImageData(0, 0, w, h).data, n = w * h;
    const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const wt = Math.max(0, 1 - al[i * 4 + 3] / 255 * 1.6); ch[3][i] = wt; for (let c = 0; c < 3; c++) ch[c][i] = id.data[i * 4 + c] * wt; }
    const r = Math.max(1, Math.round(amount / 100 * Math.max(w, h) / 6));
    const box = a => { const t = new Float32Array(n), o = new Float32Array(n), win = 2 * r + 1;
      for (let y = 0; y < h; y++) { let acc = 0; for (let q = -r; q <= r; q++) acc += a[y * w + Math.min(w - 1, Math.max(0, q))];
        for (let x = 0; x < w; x++) { t[y * w + x] = acc / win; acc += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
      for (let x = 0; x < w; x++) { let acc = 0; for (let q = -r; q <= r; q++) acc += t[Math.min(h - 1, Math.max(0, q)) * w + x];
        for (let y = 0; y < h; y++) { o[y * w + x] = acc / win; acc += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
      return o; };
    for (let pass = 0; pass < 3; pass++) for (let c = 0; c < 4; c++) ch[c] = box(ch[c]);
    for (let i = 0; i < n; i++) { const wt = Math.max(1e-4, ch[3][i]); for (let c = 0; c < 3; c++) id.data[i * 4 + c] = ch[c][i] / wt; id.data[i * 4 + 3] = 255; }
    sx.putImageData(id, 0, 0);
    return sc;
  }
  const SCENES = [
    ['Studio xám', ['#8b8f96', '#3c3f45'], 'radial'], ['Studio trắng', ['#ffffff', '#d9dbe0'], 'radial'],
    ['Hồng pastel', ['#ffd6e5', '#f7a8c4'], 'linear'], ['Kem', ['#fbf3e4', '#e8d5b5'], 'radial'],
    ['Hoàng hôn', ['#ff9a5a', '#7b4bb8'], 'sunset'], ['Trời xanh', ['#9fd3ff', '#3d8bdc'], 'sky'],
    ['Tím neon', ['#3a0ca3', '#f72585'], 'linear'], ['Bãi biển', ['#8fd3f4', '#f6e2b3'], 'beach'],
    ['Rừng xanh', ['#cfe8c4', '#2e5e3a'], 'forest'], ['Đêm sao', ['#0b1026', '#2b2f77'], 'night'],
    ['Xanh mint', ['#d4fff0', '#7fdcc0'], 'radial'], ['Vàng nắng', ['#fff1b8', '#ffb347'], 'radial']
  ];
  function drawScene(sc, w, h) {
    const c = canvas(w, h), x = c.getContext('2d'), [a, b] = sc[1];
    let g;
    if (sc[2] === 'radial') { g = x.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, Math.max(w, h) * 0.8); g.addColorStop(0, a); g.addColorStop(1, b); }
    else { g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a); g.addColorStop(1, b); }
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    const u = Math.min(w, h);
    if (sc[2] === 'sunset') { x.fillStyle = '#ffd27a'; x.globalAlpha = 0.9; x.beginPath(); x.arc(w * 0.5, h * 0.62, u * 0.16, 0, 7); x.fill(); x.globalAlpha = 1; x.fillStyle = '#3b2457'; x.fillRect(0, h * 0.68, w, h); }
    if (sc[2] === 'sky' || sc[2] === 'beach') { x.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 6; i++) { const cx = (i * 0.37 % 1) * w, cy = h * (0.1 + (i % 3) * 0.09); x.beginPath(); x.ellipse(cx, cy, u * 0.14, u * 0.045, 0, 0, 7); x.fill(); } }
    if (sc[2] === 'beach') { x.fillStyle = '#2f8fc6'; x.fillRect(0, h * 0.55, w, h * 0.12); x.fillStyle = '#f2dcaa'; x.fillRect(0, h * 0.67, w, h); }
    if (sc[2] === 'forest') { x.fillStyle = '#244a2e'; for (let i = 0; i < 9; i++) { const cx = i / 8 * w; x.beginPath(); x.moveTo(cx - u * 0.12, h); x.lineTo(cx, h * (0.25 + (i % 3) * 0.08)); x.lineTo(cx + u * 0.12, h); x.fill(); } }
    if (sc[2] === 'night') { x.fillStyle = '#fff'; let sd = 7; for (let i = 0; i < 160; i++) { sd = (sd * 9301 + 49297) % 233280; const px = sd / 233280 * w; sd = (sd * 9301 + 49297) % 233280; const py = sd / 233280 * h * 0.8; x.globalAlpha = 0.4 + (i % 5) / 8; x.fillRect(px, py, u / 400 + 1, u / 400 + 1); } x.globalAlpha = 1; }
    return c;
  }
  let scenesBuilt = false;
  function buildScenes() {
    if (scenesBuilt) return; scenesBuilt = true;
    SCENES.forEach((sc, i) => {
      const b = document.createElement('button'); b.dataset.scene = i;
      const c = drawScene(sc, 60, 80); b.appendChild(c);
      const t = document.createElement('span'); t.textContent = sc[0]; b.appendChild(t);
      b.onclick = () => applyBg({ mode: 'scene', scene: i }, b);
      $('bgScenes').appendChild(b);
    });
  }
  let bgUserImg = null, bgBusy = false, fmtBeforePng = null;
  function restoreFmt() { if (fmtBeforePng) { $('exFormat').value = fmtBeforePng; fmtBeforePng = null; batchSummary(); } }
  async function applyBg(opt, btn) {
    if (!st.src) { toast('Mở ảnh trước đã'); return; }
    if (bgBusy) return; bgBusy = true;
    busy(true, bgS && bgS.result === st.src ? 'Đang thay nền…' : 'AI đang tìm người trong ảnh…'); await nextFrame();
    try {
      const S = await bgSession(), W = S.base.width, H = S.base.height;
      const out = canvas(W, H), x = out.getContext('2d');
      if (opt.mode === 'color') { x.fillStyle = $('bgColor').value; x.fillRect(0, 0, W, H); }
      else if (opt.mode === 'scene') x.drawImage(drawScene(SCENES[opt.scene], W, H), 0, 0);
      else if (opt.mode === 'image' && bgUserImg) cover(x, bgUserImg, W, H);
      else if (opt.mode === 'blur') { x.imageSmoothingQuality = 'high'; x.drawImage(blurredBackground(S, +$('bgBlur').value), 0, 0, W, H); }
      // người: ảnh gốc cắt theo mặt nạ
      const fg = canvas(W, H), fx = fg.getContext('2d');
      fx.drawImage(S.alpha, 0, 0); fx.globalCompositeOperation = 'source-in'; fx.drawImage(S.base, 0, 0);
      x.drawImage(fg, 0, 0);
      const first = S.result === null || S.result !== st.src;
      bake(out, !first); S.result = st.src;
      document.querySelectorAll('#bgOpts button, #bgScenes button').forEach(b => b.classList.toggle('on', b === btn));
      if (opt.mode === 'transparent') {
        if ($('exFormat').value !== 'image/png') { fmtBeforePng = $('exFormat').value; $('exFormat').value = 'image/png'; batchSummary(); }
        toast('Đã cắt nền trong suốt. Ảnh sẽ lưu dạng PNG.', 4000);
      } else restoreFmt();
    } catch (e) { aiError(e); }
    busy(false); bgBusy = false;
  }
  $('bgOpts').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.bg === 'image') { $('bgImageOpen').click(); return; }
    applyBg({ mode: b.dataset.bg }, b);
  });
  $('bgImageOpen').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { bgUserImg = await loadImage(f); applyBg({ mode: 'image' }, $('bgOpts').querySelector('[data-bg=image]')); } catch (err) { toast('Không đọc được ảnh nền'); }
  };
  $('bgColor').addEventListener('change', () => { $('bgColorSw').style.background = $('bgColor').value; applyBg({ mode: 'color' }, $('bgOpts').querySelector('[data-bg=color]')); });
  $('bgBlur').addEventListener('change', () => { if (bgS && bgS.result === st.src) applyBg({ mode: 'blur' }, $('bgOpts').querySelector('[data-bg=blur]')); });
  $('btnBgUndo').onclick = undoSource;
  $('btnBgPick').onclick = () => {
    if (!st.src) { toast('Mở ảnh trước đã'); return; }
    st.bgPick = !st.bgPick; $('btnBgPick').classList.toggle('on', st.bgPick);
    if (st.bgPick) toast('Chạm vào sản phẩm/vật cần giữ lại trên ảnh');
  };

  // ----- Xoá vật thể -----
  st.eraseTool = 'pick';
  let eraseMask = null, eraseHas = false, worker = null;
  function clearErase() { eraseMask = null; eraseHas = false; }
  function ensureMask() {
    const src = prevSource();
    if (!eraseMask || eraseMask.width !== src.width || eraseMask.height !== src.height) { eraseMask = canvas(src.width, src.height); eraseHas = false; }
    return eraseMask;
  }
  function paintStroke(a, b) {
    const m = ensureMask(), x = m.getContext('2d'), W = m.width;
    x.save();
    x.globalCompositeOperation = st.eraseTool === 'unpaint' ? 'destination-out' : 'source-over';
    x.strokeStyle = x.fillStyle = '#ff2d6f'; x.lineCap = 'round'; x.lineJoin = 'round';
    const R = $('eraseSize').value / 100 * (cropRect(W, m.height).cw);
    x.lineWidth = R * 2;
    x.beginPath(); x.moveTo(a.X * W, a.Y * W); x.lineTo(b.X * W + 0.01, b.Y * W); x.stroke();
    x.restore();
    if (st.eraseTool !== 'unpaint') eraseHas = true;
    drawOverlay();
  }
  async function pickAt(cur) {
    const src = prevSource(), nx = cur.X, ny = cur.Y * src.width / src.height;
    if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return;
    busy(true, 'AI đang chọn vật thể…'); await nextFrame();
    try {
      const m = await AI.pickMask(src, nx, ny);
      if (!m) throw new Error('không nhận được kết quả');
      const sel = canvas(m.w, m.h), sx = sel.getContext('2d'), d = sx.createImageData(m.w, m.h);
      let cnt = 0;
      for (let i = 0; i < m.data.length; i++) if (m.data[i] > 0.4) { d.data[i * 4] = 255; d.data[i * 4 + 1] = 45; d.data[i * 4 + 2] = 111; d.data[i * 4 + 3] = 255; cnt++; }
      if (!cnt) { toast('Không chọn được vật ở chỗ này, thử chạm vào giữa vật hoặc dùng cọ Tô vùng'); }
      else {
        sx.putImageData(d, 0, 0);
        const mk = ensureMask(), mx = mk.getContext('2d');
        mx.drawImage(sel, 0, 0, mk.width, mk.height); // phần nới rộng 5–15 px làm lúc bấm Xoá
        eraseHas = true; drawOverlay();
        toast('Đã chọn. Chạm thêm vật khác hoặc bấm “Xoá vùng đã chọn”.');
      }
    } catch (e) { aiError(e); }
    busy(false);
  }
  function runWorker(img, mask, onProgress) {
    if (!worker) worker = new Worker('js/inpaint-worker.js');
    return new Promise((res, rej) => {
      const id = Math.random();
      const h = e => {
        if (e.data.id !== id) return;
        if (e.data.progress != null) { onProgress(e.data.progress); return; }
        worker.removeEventListener('message', h);
        if (e.data.error) rej(new Error(e.data.error)); else res(e.data.out);
      };
      worker.addEventListener('message', h);
      const m2 = mask.slice(); worker.postMessage({ id, img, mask: m2 }, [m2.buffer]);
    });
  }
  // AI vá ảnh — tự vẽ tiếp phần nền phía sau vật để trám vào chỗ bị xoá
  // LaMa: đẹp nhất (mặc định trên máy tính); MI-GAN: nhẹ, nhanh (mặc định trên điện thoại)
  let filler = null, useAI = typeof Worker === 'function', miganReady = false;
  st.fillModel = localStorage.getItem('chinhanh.fill') || (isPhone ? 'migan' : 'lama');
  const fillLoaded = {};
  function setFillUI() { $('fillModel').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === st.fillModel)); }
  $('fillModel').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.fillModel = b.dataset.m; localStorage.setItem('chinhanh.fill', st.fillModel); setFillUI(); });
  setFillUI();
  function runFill(img, mask, model) {
    if (!filler) { filler = new Worker('js/fill-worker.mjs', { type: 'module' }); }
    return new Promise((res, rej) => {
      const id = Math.random();
      const h = e => {
        if (e.data.id !== id) return;
        if (e.data.progress != null) { $('busyText').textContent = 'Đang tải AI vá ảnh (chỉ lần đầu)… ' + Math.round(e.data.progress * 100) + '%'; return; }
        if (e.data.stage) { $('busyText').textContent = model === 'lama' ? 'AI đang vẽ lại phần nền (khoảng 10–30 giây)…' : 'AI đang vá nền…'; return; }
        filler.removeEventListener('message', h);
        if (e.data.error) rej(new Error(e.data.error)); else { fillLoaded[model] = true; res(new ImageData(e.data.out, 512, 512)); }
      };
      filler.addEventListener('message', h);
      filler.addEventListener('error', ev => { filler.removeEventListener('message', h); filler = null; rej(new Error(ev.message || 'worker')); }, { once: true });
      const rgb = img.data.slice(), m2 = mask.slice();
      filler.postMessage({ id, rgb, mask: m2, model }, [rgb.buffer, m2.buffer]);
    });
  }
  async function runMigan(img, mask) {
    if (st.fillModel === 'lama') {
      try { return await runFill(img, mask, 'lama'); }
      catch (e) { console.warn('lama', e); if (!fillLoaded.lama) toast('Máy này chưa chạy được bản “Đẹp nhất”, chuyển sang bản nhẹ', 4000); }
    }
    return runFill(img, mask, 'migan');
  }
  // Tách vùng chọn thành từng cụm riêng để mỗi cụm được xử lý ở độ phân giải cao
  function components(md, W, H) {
    const lab = new Int32Array(W * H), out = [], stack = [];
    for (let i = 0; i < W * H; i++) {
      if (lab[i] || md[i * 4 + 3] <= 40) continue;
      const c = { x0: W, y0: H, x1: -1, y1: -1, n: 0 }; lab[i] = out.length + 1; stack.push(i);
      while (stack.length) {
        const j = stack.pop(), x = j % W, y = (j / W) | 0; c.n++;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (const k of [j - 1, j + 1, j - W, j + W]) {
          if (k < 0 || k >= W * H || lab[k] || md[k * 4 + 3] <= 40) continue;
          if ((k === j - 1 && x === 0) || (k === j + 1 && x === W - 1)) continue;
          lab[k] = out.length + 1; stack.push(k);
        }
      }
      out.push(c);
    }
    // gộp các cụm sát nhau
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length; j++) {
        const A = out[i], B = out[j], g = 12;
        if (A.x0 - g <= B.x1 && B.x0 - g <= A.x1 && A.y0 - g <= B.y1 && B.y0 - g <= A.y1) {
          A.x0 = Math.min(A.x0, B.x0); A.y0 = Math.min(A.y0, B.y0); A.x1 = Math.max(A.x1, B.x1); A.y1 = Math.max(A.y1, B.y1); A.n += B.n;
          out.splice(j, 1); merged = true; break;
        }
      }
    }
    return out;
  }
  async function eraseOne(res, mk, c, s, label, opaque) {
    const W = mk.width, H = mk.height;
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    // vùng làm việc hình vuông quanh vật (rộng gấp ~2.2 lần vật) để AI thấy đủ nền xung quanh
    const side = Math.min(Math.max(W, H), Math.max(Math.round(Math.max(bw, bh) * (st.fillModel === 'lama' ? 1.8 : 3)), Math.round(160 / s), 48));
    const cx = (c.x0 + c.x1 + 1) / 2, cy = (c.y0 + c.y1 + 1) / 2;
    const rw = Math.min(W, side), rh = Math.min(H, side);
    const rx0 = Math.round(Math.min(W - rw, Math.max(0, cx - rw / 2))), ry0 = Math.round(Math.min(H - rh, Math.max(0, cy - rh / 2)));
    const rx1 = rx0 + rw, ry1 = ry0 + rh;
    const FX = Math.floor(rx0 * s), FY = Math.floor(ry0 * s), FW = Math.min(res.width - FX, Math.ceil((rx1 - rx0) * s)), FH = Math.min(res.height - FY, Math.ceil((ry1 - ry0) * s));
    let ai = useAI, ww = 512, wh = 512;
    if (ai) { // ảnh có vùng trong suốt thì dùng cách vá cũ (giữ được độ trong)
      if (opaque === false) ai = false;
    }
    if (!ai) { const k = Math.min(1, (isPhone ? 720 : 1000) / Math.max(FW, FH)); ww = Math.max(8, Math.round(FW * k)); wh = Math.max(8, Math.round(FH * k)); }
    // B1–B2: mặt nạ ở độ phân giải gốc, rồi nới rộng 5–15 px (theo cỡ ảnh) để không sót viền/bóng
    const exp = Math.max(5, Math.min(15, Math.round(Math.max(res.width, res.height) * 0.005)));
    const m0c = canvas(FW, FH), m0x = ctx2d(m0c); m0x.drawImage(mk, rx0, ry0, rx1 - rx0, ry1 - ry0, 0, 0, FW, FH);
    const m0a = m0x.getImageData(0, 0, FW, FH).data, NP = FW * FH, dist = new Float32Array(NP);
    for (let i = 0; i < NP; i++) dist[i] = m0a[i * 4 + 3] > 30 ? 0 : 1e6;
    { // khoảng cách tới vật (chamfer 2 lượt)
      const D = 1.4142;
      for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const i = y * FW + x; let d = dist[i]; if (!d) continue;
        if (x > 0) d = Math.min(d, dist[i - 1] + 1); if (y > 0) { d = Math.min(d, dist[i - FW] + 1); if (x > 0) d = Math.min(d, dist[i - FW - 1] + D); if (x < FW - 1) d = Math.min(d, dist[i - FW + 1] + D); } dist[i] = d; }
      for (let y = FH - 1; y >= 0; y--) for (let x = FW - 1; x >= 0; x--) { const i = y * FW + x; let d = dist[i]; if (!d) continue;
        if (x < FW - 1) d = Math.min(d, dist[i + 1] + 1); if (y < FH - 1) { d = Math.min(d, dist[i + FW] + 1); if (x < FW - 1) d = Math.min(d, dist[i + FW + 1] + D); if (x > 0) d = Math.min(d, dist[i + FW - 1] + D); } dist[i] = d; }
    }
    // B5: độ phủ của phần vá — 100% trên vật và nửa trong của dải nới, mờ dần về 0 ở mép ngoài
    const alpha = new Float32Array(NP), ec = canvas(FW, FH), ex = ec.getContext('2d'), ed = ex.createImageData(FW, FH);
    for (let i = 0; i < NP; i++) {
      const d = dist[i]; if (d > exp) continue;
      alpha[i] = d <= exp / 2 ? 1 : 1 - (d - exp / 2) / (exp / 2); ed.data[i * 4 + 3] = 255;
    }
    ex.putImageData(ed, 0, 0);
    const build = (ww, wh) => {
      const wc = canvas(ww, wh), wx = ctx2d(wc); wx.imageSmoothingQuality = 'high';
      wx.drawImage(res, FX, FY, FW, FH, 0, 0, ww, wh);
      const img = wx.getImageData(0, 0, ww, wh);
      const mc = canvas(ww, wh), mx = ctx2d(mc); mx.drawImage(ec, 0, 0, ww, wh);
      const ma = mx.getImageData(0, 0, ww, wh).data, mask = new Uint8Array(ww * wh);
      for (let i = 0; i < ww * wh; i++) if (ma[i * 4 + 3] > 0) mask[i] = 1; // phủ kín cả dải nới
      return { img, mask };
    };
    let { img, mask } = build(ww, wh), out = null;
    if (ai) {
      try { $('busyText').textContent = label; out = await runMigan(img, mask); miganReady = true; }
      catch (e) { console.warn('migan', e); useAI = false; }
    }
    if (!out) out = await runWorker(img, mask, p => { $('busyText').textContent = label + Math.round(p * 100) + '%'; });
    const rc = canvas(ww, wh); rc.getContext('2d').putImageData(out, 0, 0);
    // B4: ghép vào ảnh gốc ở độ phân giải gốc; điểm ảnh ngoài vùng nới giữ nguyên 100%
    const up = canvas(FW, FH), ux = ctx2d(up); ux.imageSmoothingQuality = 'high'; ux.drawImage(rc, 0, 0, FW, FH);
    const fill = ux.getImageData(0, 0, FW, FH).data, rx = ctx2d(res), orig = rx.getImageData(FX, FY, FW, FH), od = orig.data;
    for (let i = 0; i < NP; i++) {
      const a = alpha[i]; if (!a) continue;
      for (let c = 0; c < 4; c++) od[i * 4 + c] = od[i * 4 + c] * (1 - a) + fill[i * 4 + c] * a;
    }
    rx.putImageData(orig, FX, FY);
  }
  $('btnEraseRun').onclick = async () => {
    if (!st.src) { toast('Mở ảnh trước đã'); return; }
    if (!eraseMask || !eraseHas) { toast('Hãy tô hoặc chạm chọn vật cần xoá trước'); return; }
    const mk = eraseMask, md = ctx2d(mk).getImageData(0, 0, mk.width, mk.height).data;
    const comps = components(md, mk.width, mk.height);
    if (!comps.length) { toast('Hãy tô hoặc chạm chọn vật cần xoá trước'); return; }
    busy(true, 'Đang xoá và lấp nền… 0%'); await nextFrame();
    try {
      const full = fullRot(), s = full.width / mk.width;
      const res = canvas(full.width, full.height); res.getContext('2d').drawImage(full, 0, 0);
      const t0 = performance.now();
      // ảnh có vùng trong suốt (PNG đã tách nền) thì giữ cách vá cũ để không mất độ trong
      let opaque = true; { const t = canvas(256, 256 * full.height / full.width | 0 || 1), tx = ctx2d(t); tx.drawImage(full, 0, 0, t.width, t.height);
        const td = tx.getImageData(0, 0, t.width, t.height).data; for (let i = 3; i < td.length; i += 4) if (td[i] < 250) { opaque = false; break; } }
      for (let i = 0; i < comps.length; i++) {
        await eraseOne(res, mk, comps[i], s, 'Đang xoá và lấp nền' + (comps.length > 1 ? ` (${i + 1}/${comps.length})` : '') + '… ', opaque);
      }
      console.log('inpaint ms', Math.round(performance.now() - t0), 'parts', comps.length);
      clearErase(); bgS = null;
      bake(res);
      toast('Đã xoá. Chưa ưng thì bấm Hoàn tác hoặc chọn thêm rồi xoá tiếp.');
    } catch (e) { console.error(e); toast('Lỗi khi xoá: ' + e.message, 5000); }
    busy(false);
  };
  $('eraseTools').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.eraseTool = b.dataset.tool;
    $('eraseTools').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    view.classList.toggle('brushing', st.eraseTool !== 'pick');
  });
  $('eraseSize').oninput = e => { $('eraseSizeOut').textContent = e.target.value; };
  $('btnEraseClear').onclick = () => { clearErase(); drawOverlay(); };
  $('btnEraseUndo').onclick = undoSource;

  // ----- Tự động chỉnh -----
  let autoPrev = null;
  function autoEnhance() {
    if (!st.src) { toast('Mở ảnh trước đã'); return; }
    if (autoPrev && autoPrev.applied === st.adjust) { st.adjust = autoPrev.before; autoPrev = null; buildSliders(); buildBands(); render(); setAutoBtn(); toast('Đã bỏ tự động chỉnh'); return; }
    const g = geometry(prevSource(), { fit: 256 }), d = ctx2d(g).getImageData(0, 0, g.width, g.height);
    const n = g.width * g.height, hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < n; i++) { const Y = Math.round(0.2126 * d.data[i * 4] + 0.7152 * d.data[i * 4 + 1] + 0.0722 * d.data[i * 4 + 2]); hist[Y]++; sum += Y; }
    const pct = q => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= q * n) return i / 255; } return 1; };
    const mean = sum / n / 255, p2 = pct(0.02), p10 = pct(0.1), p98 = pct(0.98);
    const lab = E.labStats(d);
    const a = { hsl: st.adjust.hsl };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    a.exposure = clamp(Math.log2(0.46 / Math.max(0.04, mean)) * 0.9, -0.8, 1.8);
    if (Math.abs(a.exposure) < 0.06) delete a.exposure;
    const spread = p98 - p2;
    if (spread < 0.8) a.contrast = Math.round(clamp((0.85 - spread) * 70, 0, 30));
    if (p10 < 0.1) a.shadows = Math.round(clamp((0.12 - p10) * 250, 0, 30));
    if (p98 > 0.96) a.highlights = -Math.round(clamp((p98 - 0.9) * 300, 0, 30));
    // cân bằng trắng kiểu "thế giới xám": đưa trung bình 3 kênh (tuyến tính) về gần nhau
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    let R = 0, G = 0, B = 0;
    for (let i = 0; i < n; i++) { R += lin(d.data[i * 4]); G += lin(d.data[i * 4 + 1]); B += lin(d.data[i * 4 + 2]); }
    const gray = (R + G + B) / 3, cast = Math.abs(lab.mb - 4) + Math.abs(lab.ma - 1);
    if (cast > 4) {
      const k = 0.75; // giữ lại chút không khí của ảnh
      const gain = c => clamp(Math.pow(gray / Math.max(1e-6, c), k), 0.6, 1.7);
      a.wb = [gain(R), gain(G), gain(B)];
      const nrm = (a.wb[0] * 0.2126 + a.wb[1] * 0.7152 + a.wb[2] * 0.0722); a.wb = a.wb.map(v => v / nrm);
    }
    a.vibrance = cast > 12 ? 0 : 18; a.sharpen = 15;
    Object.keys(a).forEach(k => { if (k !== 'hsl' && k !== 'wb' && !a[k]) delete a[k]; });
    autoPrev = { before: st.adjust, applied: a }; st.adjust = a;
    buildSliders(); buildBands(); render(); setAutoBtn();
    toast('✨ Đã tự chỉnh sáng, màu, tương phản. Bấm lần nữa để bỏ; vẫn chỉnh tiếp được ở tab Chỉnh.', 4000);
  }
  function setAutoBtn() { const on = !!(autoPrev && autoPrev.applied === st.adjust); $('btnAuto').classList.toggle('active', on); $('btnAuto2').classList.toggle('active', on); }
  $('btnAuto').onclick = autoEnhance;
  $('btnAuto2').onclick = autoEnhance;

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
