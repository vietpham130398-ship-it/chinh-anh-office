// Đồng bộ preset riêng vào Google Drive của chính người dùng (thư mục ẩn của app).
// Không có máy chủ: trình duyệt nói chuyện thẳng với Google, tác giả app không tốn phí và không xem được dữ liệu.
(function () {
  const CID = (window.CHINHANH_CONFIG || {}).googleClientId || '';
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
  const FILE = 'chinh-anh-presets.json', DEL_KEY = 'chinhanh.deleted.v1', ON_KEY = 'chinhanh.cloud.on';
  let token = null, tokenExp = 0, client = null, fileId = null, email = '', waiters = [];
  const listeners = [];
  const emit = (s, msg) => listeners.forEach(f => f(s, msg));

  function loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok; s.onerror = () => bad(new Error('offline')); document.head.appendChild(s);
    });
  }
  async function getToken(interactive) {
    if (token && Date.now() < tokenExp - 60000) return token;
    await loadGis();
    if (!client) client = google.accounts.oauth2.initTokenClient({
      client_id: CID, scope: SCOPE,
      callback: r => { const w = waiters; waiters = []; if (r.error) w.forEach(x => x[1](new Error(r.error))); else { token = r.access_token; tokenExp = Date.now() + r.expires_in * 1000; w.forEach(x => x[0](token)); } },
      error_callback: e => { const w = waiters; waiters = []; w.forEach(x => x[1](new Error(e.type || 'popup'))); }
    });
    return new Promise((ok, bad) => { waiters.push([ok, bad]); client.requestAccessToken({ prompt: interactive ? 'consent' : '', hint: email || undefined }); });
  }
  async function api(url, opt = {}) {
    const t = await getToken(false);
    const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + t }, opt.headers || {}) }));
    if (r.status === 401) { token = null; return api(url, opt); }
    if (!r.ok) throw new Error('drive ' + r.status);
    return r;
  }
  async function findFile() {
    if (fileId) return fileId;
    const q = encodeURIComponent("name='" + FILE + "'");
    const j = await (await api('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id)&q=' + q)).json();
    return (fileId = j.files && j.files[0] ? j.files[0].id : null);
  }
  async function download() {
    const id = await findFile(); if (!id) return null;
    return (await api('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media')).json();
  }
  async function upload(obj) {
    const body = JSON.stringify(obj), id = await findFile();
    if (id) { await api('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return; }
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify({ name: FILE, parents: ['appDataFolder'] })], { type: 'application/json' }));
    fd.append('file', new Blob([body], { type: 'application/json' }));
    const j = await (await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: fd })).json();
    fileId = j.id;
  }
  const deleted = () => { try { return JSON.parse(localStorage.getItem(DEL_KEY) || '[]'); } catch (e) { return []; } };

  let getLocal = null, setLocal = null, timer = null, busy = Promise.resolve();
  // Gộp 2 phía: giữ preset có ở một trong hai, bỏ những preset đã bị xoá ở bất kỳ máy nào
  async function sync() {
    const remote = (await download()) || { presets: [], deleted: [] };
    const del = [...new Set([...deleted(), ...(remote.deleted || [])])].slice(-500);
    localStorage.setItem(DEL_KEY, JSON.stringify(del));
    const local = getLocal(), seen = new Set(), merged = [];
    [...local, ...(remote.presets || [])].forEach(p => { if (p && p.id && !seen.has(p.id) && !del.includes(p.id)) { seen.add(p.id); merged.push(p); } });
    await upload({ app: 'chinh-anh', v: 1, presets: merged, deleted: del, at: new Date().toISOString() });
    const changed = merged.length !== local.length || merged.some((p, i) => !local[i] || local[i].id !== p.id);
    if (changed) setLocal(merged);
    return merged.length;
  }
  function run(msg) {
    busy = busy.then(async () => {
      emit('syncing');
      try { const n = await sync(); emit('ok', msg ? msg(n) : ''); }
      catch (e) { emit('error', e.message === 'offline' ? 'Đang offline: preset vẫn lưu trên máy, sẽ đồng bộ khi có mạng.' : 'Chưa đồng bộ được với Google Drive, sẽ thử lại sau.'); }
    });
    return busy;
  }

  window.Cloud = {
    enabled: !!CID,
    get email() { return email; },
    get on() { return localStorage.getItem(ON_KEY) === '1'; },
    onStatus(f) { listeners.push(f); },
    init(get, set) {
      getLocal = get; setLocal = set; email = localStorage.getItem(ON_KEY + '.email') || '';
      if (CID && this.on && navigator.onLine) run(); // tự đồng bộ khi mở app (không bật cửa sổ nếu đã cấp quyền)
      addEventListener('online', () => { if (this.on) run(); });
    },
    async signIn() {
      await getToken(true);
      try { const u = await (await api('https://www.googleapis.com/oauth2/v3/userinfo')).json(); email = u.email || ''; } catch (e) {}
      localStorage.setItem(ON_KEY, '1'); localStorage.setItem(ON_KEY + '.email', email);
      return run(n => 'Đã đồng bộ ' + n + ' preset với Google Drive của bạn');
    },
    signOut() {
      if (token && window.google) google.accounts.oauth2.revoke(token, () => {});
      token = null; fileId = null; email = '';
      localStorage.removeItem(ON_KEY); localStorage.removeItem(ON_KEY + '.email'); emit('off');
    },
    markDeleted(id) { const d = deleted(); d.push(id); localStorage.setItem(DEL_KEY, JSON.stringify(d.slice(-500))); },
    changed() { if (!this.on) return; clearTimeout(timer); timer = setTimeout(() => run(), 1500); }
  };
})();
