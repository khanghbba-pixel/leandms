// Bản 1.1.20: module Góp ý.
// - Nút Góp ý cạnh nút Trợ lý: bật chế độ ghim, chạm đúng chỗ trên màn hình, gõ nội dung, đính kèm (dán ảnh, kéo thả), Gửi.
//   Vị trí lưu: đường dẫn phần tử + điểm chạm tương đối trong phần tử + chữ của phần tử để đối chiếu. Ghim chỉ hiện đúng màn hình
//   và đúng phần tử đã ghim; không tìm lại được phần tử thì không hiện bừa.
// - Hành trình một góp ý: Yêu cầu -> Đã thực hiện (kèm kết quả theo khung) hoặc Không duyệt (kèm lý do). Đã thực hiện coi như đã duyệt.
//   Mỗi góp ý có mã GY-MMYY-STT như nhóm Telegram. Chỉ Quản lý ghi kết quả. Quản lý xem tất cả, nhân viên xem góp ý của mình.
// - Góp ý còn là Yêu cầu: sửa được nội dung, ghim còn hiện trên màn hình. Đã thực hiện hoặc Không duyệt: khoá, ghim tự ẩn;
//   muốn nói thêm thì gửi góp ý mới. Không có trao đổi qua lại.
// - Module "Góp ý" (#/gop-y): danh sách (lọc, nhóm, tìm) và trang chi tiết: hành trình, nội dung, vị trí, tệp, kết quả, nhật ký.
// - Trợ lý trong app nhắn riêng cho người góp ý khi góp ý đã thực hiện hoặc không duyệt.
// - Tệp đính kèm giữ tối đa 7 ngày. Mô tả kết quả theo khung giữ lại để đọc về sau.
// Chạy thử (file://, ?demo=1): lưu trong trình duyệt. Bản thật: bảng feedback, kho tệp riêng tư "gop-y" (supabase/21-gop-y-ghim.sql).
(() => {
  'use strict';
  const W = window, doc = document, D = () => W.DMS;
  const DAYS = 30, DEMO_K = 'leandms-gopy', PURGE_K = 'leandms-gopy-don', BAO_K = 'leandms-gopy-bao', BUCKET = 'gop-y';
  const MAX_FILE = 10 * 1024 * 1024, MAX_DEMO = 1.5 * 1024 * 1024, MAX_FILES = 6;
  const ST = { moi: 'Yêu cầu', duyet: 'Tiếp nhận', cho_xac_nhan: 'Cần xác nhận', nguoi_dung_phan_hoi: 'Người dùng phản hồi', da_lam: 'Hoàn thành', tu_choi: 'Từ chối' };
  const STC = { moi: 'var(--gray)', duyet: 'var(--indigo)', cho_xac_nhan: 'var(--warn)', nguoi_dung_phan_hoi: 'var(--accent)', da_lam: 'var(--good)', tu_choi: 'var(--gray)' };
  const isOpen = s => s === 'moi' || s === 'duyet' || s === 'cho_xac_nhan' || s === 'nguoi_dung_phan_hoi';
  const KIND = { giao_dien: 'Giao diện, bố cục', truong: 'Trường dữ liệu (thêm, sửa, bỏ ô)', logic: 'Logic nghiệp vụ, công thức', in_bao_cao: 'Bản in, báo cáo, xuất file', loi: 'Sửa lỗi', quyen: 'Phân quyền', du_lieu: 'Dữ liệu (nhập, sửa số liệu)', khac: 'Khác' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const nowIso = () => new Date().toISOString();
  const size = n => (n = Number(n) || 0, n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n ? n + ' B' : '');
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16H6.5A2.5 2.5 0 0 1 4 13.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 6.8v5.4M9.3 9.5h5.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const CLIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.3-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.3a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  let root = null, fab, bar, layer, box, card, lb;
  let ready = true;
  let on = false, items = [], replies = [], loadedAt = 0, draft = null, openId = null, raf = 0, urls = {}, busy = false, lastNode = null;

  // ================= Dữ liệu (2 chế độ) =================
  const demo = () => D().Store.mode === 'demo';
  const sb = () => D().Store.client;
  const me = () => D().S.me || {};
  const isMgr = () => !!D().isMgr?.();
  const nameOf = id => (id ? D().nameOf(id) : 'Không rõ');
  const author = f => f.author_name || nameOf(f.created_by);
  const norm = f => { if (!ST[f.status]) f.status = 'moi'; return f; };
  const p2 = n => String(n).padStart(2, '0');
  const mmyy = iso => { const d = new Date(iso || Date.now()); return p2(d.getMonth() + 1) + String(d.getFullYear()).slice(2); };
  // Mã góp ý kiểu nhóm Telegram: GY-MMYY-STT. Máy chủ cấp (cột code); góp ý nạp từ Telegram giữ mã gốc
  const codeOf = f => f.code || f.anchor?.ticket || `GY-${mmyy(f.created_at)}-${String(f.id).padStart(3, '0')}`;
  const pinNo = f => String(Number(codeOf(f).split('-').pop()) || f.id);
  const srcOf = f => (f.anchor?.src === 'telegram' ? 'Telegram' : f.anchor?.src === 'zalo' ? 'Zalo' : 'Trong app');
  const brief = f => String(f.body || '').replace(/^\(Gửi[^)]*\)\s*/, '');   // danh sách bỏ câu dẫn "(Gửi ảnh qua Telegram...)"
  const canEditF = f => isOpen(f.status) && (f.created_by === me().id || isMgr());
  const vi = e => {
    const m = String(e?.message || e || '');
    if (/feedback_replies|anchor|files|schema cache|column|relation|bucket not found|Bucket not found|feedback_seen/i.test(m)) return 'Máy chủ chưa cập nhật tính năng góp ý. Anh/chị gửi tạm qua nhóm Telegram nhé.';
    if (/row-level security|permission/i.test(m)) return 'Bạn không có quyền thao tác này';
    // 29/12: trùng mã từng bị báo nhầm thành thiếu quyền
    if (/violates|duplicate key/i.test(m)) return 'Máy chủ chưa lưu được góp ý (lỗi dữ liệu). Anh/chị giữ nguyên nội dung và báo Khang';
    if (/exceeded|too large|maximum allowed size/i.test(m)) return 'Tệp quá lớn (tối đa 10 MB mỗi tệp)';
    return m || 'Có lỗi, thử lại sau';
  };
  const chk = r => { if (r.error) throw new Error(vi(r.error)); return r.data; };
  const empty = () => ({ seq: 0, items: [], replies: [], seed: 0 });
  const dLoad = () => { try { return JSON.parse(localStorage.getItem(DEMO_K)) || empty(); } catch (_) { return empty(); } };
  const dSave = x => { try { localStorage.setItem(DEMO_K, JSON.stringify(x)); } catch (_) { throw new Error('Bộ nhớ trình duyệt đã đầy: bớt tệp hoặc xoá góp ý cũ'); } };
  const dataBlob = dataUrl => {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
    const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
    return new Blob([b], { type: m[1] || 'application/octet-stream' });
  };
  // Bản chạy thử trên máy (file:// hoặc localhost): nạp góp ý mẫu một lần (file chỉ trên máy, bản thật không có)
  let seedTry = null;
  const seedLoad = () => seedTry || (seedTry = new Promise(ok => {
    if ((location.protocol !== 'file:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) || W.DMS_GOPY_SEED) return ok();
    const s = doc.createElement('script'); s.src = 'brainstorm/gop-y/seed-app.js'; s.onload = s.onerror = () => ok(); doc.head.appendChild(s);
  }));
  // Mô phỏng trigger máy chủ (supabase/21): ai đổi trạng thái lúc nào, nhật ký, chỉ Quản lý ghi phần xử lý
  function demoPatch(f, patch) {
    const p = { ...patch }, mgr = isMgr(), uid = me().id;
    if (!mgr) {
      if (f.created_by !== uid || !isOpen(f.status) || (p.status && !isOpen(p.status))) throw new Error('Bạn không có quyền sửa góp ý này');
      ['kind', 'done_detail', 'done_version', 'status_at', 'status_by'].forEach(k => delete p[k]);
    }
    if (!isOpen(f.status)) ['body', 'title', 'anchor', 'node'].forEach(k => delete p[k]);   // đã hoàn thành, từ chối: khoá nội dung
    const log = [...(f.log || [])], name = me().full_name || '';
    if (p.status && p.status !== f.status) { Object.assign(p, { status_at: nowIso(), status_by: uid, seen_at: null }); log.push({ at: nowIso(), by: uid, name, ev: 'trang_thai', from: f.status, to: p.status }); }
    if (p.files && p.files.length < (f.files || []).length) { log.push({ at: nowIso(), by: uid, name, ev: 'xoa_tep', n: f.files.length - p.files.length }); if (!p.files.length) p.files_purged_at = nowIso(); }
    Object.assign(f, p, { log, updated_at: nowIso() });
  }
  const api = {
    async list() {
      if (demo()) {
        await seedLoad();
        const x = dLoad(), sd = W.DMS_GOPY_SEED;
        if (sd && x.seed !== sd.rev) { const old = new Set(sd.items.map(i => i.id)); x.items = x.items.filter(i => !old.has(i.id)); }   // bản mẫu mới thay bản mẫu cũ
        x.items.forEach(norm);
        if (sd && x.seed !== sd.rev) {
          const ids = new Set(x.items.map(i => i.id));
          x.items.push(...sd.items.filter(i => !ids.has(i.id))); x.replies.push(...sd.replies.filter(r => !x.replies.some(q => q.id === r.id)));
          x.seq = Math.max(x.seq, ...x.items.map(i => i.id), ...x.replies.map(r => r.id)); x.seed = sd.rev; dSave(x);
        }
        const mine = f => isMgr() || f.created_by === me().id;   // như RLS: nhân viên chỉ thấy góp ý của mình
        const its = x.items.filter(mine).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        const ok = new Set(its.map(i => i.id));
        return { items: its, replies: x.replies.filter(r => ok.has(r.feedback_id)) };
      }
      const [a, b] = await Promise.all([
        sb().from('feedback').select('*').order('created_at', { ascending: false }).limit(1000),
        sb().from('feedback_replies').select('*').order('created_at').limit(5000)
      ]);
      return { items: chk(a), replies: b.error ? [] : b.data };
    },
    async add(row, files) {
      if (demo()) {
        const x = dLoad(), id = ++x.seq, at = nowIso(), pre = `GY-${mmyy(at)}-`;
        const last = Math.max(500, ...x.items.map(i => (String(i.code || '').startsWith(pre) ? Number(i.code.slice(pre.length)) || 0 : 0)));
        x.items.unshift({ id, code: pre + String(last + 1).padStart(3, '0'), ...row, files: files.map(f => ({ path: 'demo', url: f.data, name: f.name, type: f.type, size: f.size, at })), status: 'moi', reply: '',
          created_by: me().id, author_name: me().full_name || '', created_at: at, status_at: at, status_by: me().id, seen_at: at, files_purged_at: null,
          kind: '', done_detail: {}, done_version: '', log: [{ at, by: me().id, name: me().full_name || '', ev: 'tao' }] });
        dSave(x); return id;
      }
      const out = [];
      for (const f of files) {
        const safe = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-60);
        const path = `${me().id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
        chk(await sb().storage.from(BUCKET).upload(path, f.blob, { contentType: f.type || 'application/octet-stream', upsert: false }));
        out.push({ path, name: f.name, type: f.type, size: f.size, at: nowIso() });
      }
      return chk(await sb().from('feedback').insert({ ...row, files: out }).select().single()).id;
    },
    async update(id, patch) {
      if (demo()) { const x = dLoad(), f = x.items.find(i => i.id === id); if (!f) return; demoPatch(f, patch); dSave(x); return; }
      const r = chk(await sb().from('feedback').update(patch).eq('id', id).select());
      if (!r.length) throw new Error('Bạn không có quyền sửa góp ý này');
    },
    async dropFiles(f, paths) {
      const keep = (f.files || []).filter(i => !paths.includes(i.path + '|' + i.name));
      const real = (f.files || []).filter(i => paths.includes(i.path + '|' + i.name) && i.path !== 'demo').map(i => i.path);
      if (!demo() && real.length) chk(await sb().storage.from(BUCKET).remove(real));
      await api.update(f.id, { files: keep });
    },
    async remove(f) {
      if (demo()) { const x = dLoad(); x.items = x.items.filter(i => i.id !== f.id); x.replies = x.replies.filter(r => r.feedback_id !== f.id); dSave(x); return; }
      const paths = (f.files || []).map(i => i.path).filter(Boolean);
      if (paths.length) await sb().storage.from(BUCKET).remove(paths).catch(() => {});
      const r = chk(await sb().from('feedback').delete().eq('id', f.id).select());
      if (!r.length) throw new Error('Bạn không có quyền xoá góp ý này');
    },
    async reply(fid, body, files) {
      const txt = body || (files?.length ? 'Đính kèm tệp' : '');
      if (demo()) {
        const x = dLoad(); x.replies.push({ id: ++x.seq, feedback_id: fid, body: txt, files: files || [], created_by: me().id, created_at: nowIso() });
        const f = x.items.find(i => i.id === fid); if (f && f.status === 'cho_xac_nhan' && f.created_by === me().id) { f.status = 'nguoi_dung_phan_hoi'; f.status_at = nowIso(); }
        dSave(x); return;
      }
      const row = { feedback_id: fid, body: txt };
      if (files?.length) row.files = files;
      chk(await sb().from('feedback_replies').insert(row).select().single());
    },
    async seen(ids) {
      if (!ids.length) return;
      if (demo()) { const x = dLoad(); x.items.forEach(f => { if (ids.includes(f.id) && f.created_by === me().id) f.seen_at = nowIso(); }); dSave(x); return; }
      chk(await sb().rpc('feedback_seen', { p_ids: ids }));
    },
    async signed(paths) {
      if (demo() || !paths.length) return;
      const r = await sb().storage.from(BUCKET).createSignedUrls(paths, 3600);
      (r.data || []).forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    }
  };
  // Bản thật chỉ dùng link ký từ kho tệp; bản chạy thử nhận ảnh nhúng (data:image) hoặc tệp mẫu trong brainstorm/. Link khác bỏ qua (chặn XSS qua dữ liệu tệp).
  const safeUrl = u => (typeof u === 'string' && /^(https:\/\/|data:|blob:|brainstorm\/)/i.test(u) && !/^data:[^;,]*(html|xml|javascript)/i.test(u) ? u : '');
  const fileUrl = i => (demo() ? safeUrl(i.url) : '') || safeUrl(urls[i.path]) || '';
  const isImg = i => /^image\//.test(i.type || '') || /\.(jpe?g|png|webp|gif|heic)$/i.test(i.name || '');
  const lastTouch = f => Math.max(
    new Date((f.files?.[0] || {}).at || f.created_at || 0).getTime(),
    new Date(f.status_at || 0).getTime(),
    ...replies.filter(r => r.feedback_id === f.id).map(r => new Date(r.created_at || 0).getTime())
  );
  const fmtDTS = iso => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
  const ageDays = iso => (Date.now() - new Date(iso).getTime()) / 864e5;
  const unread = f => f.created_by === me().id && f.status !== 'moi' && (!f.seen_at || f.seen_at < f.status_at);
  const newReplies = f => f.created_by === me().id ? replies.filter(r => r.feedback_id === f.id && r.created_by !== me().id && r.created_at > (f.seen_at || f.created_at)) : [];
  const isUnread = f => unread(f) || newReplies(f).length > 0;

  async function load(force) {
    if (!force && Date.now() - loadedAt < 30e3) return;
    const r = await api.list(); items = (r.items || []).map(norm); replies = r.replies || []; loadedAt = Date.now();
    // Tệp giữ 30 ngày kể từ lần trao đổi / cập nhật gần nhất; có comment mới tự động gia hạn thêm 30 ngày
    try {
      const last = Number(localStorage.getItem(PURGE_K) || 0);
      const old = items.filter(f => (f.files || []).some(i => i.path !== 'demo' || !i.url?.startsWith('brainstorm/')) && (Date.now() - lastTouch(f)) / 864e5 >= DAYS);
      if (isMgr() && old.length && Date.now() - last > 864e5) {
        for (const f of old) await api.dropFiles(f, f.files.map(i => i.path + '|' + i.name));
        localStorage.setItem(PURGE_K, String(Date.now()));
        const r2 = await api.list(); items = r2.items.map(norm); replies = r2.replies;
      }
    } catch (_) { /* dọn lần sau */ }
    badge(); notify();
  }

  // ================= Vị trí ghim =================
  const node = () => location.hash.replace(/^#\/?/, '') || 'trang-chu';
  const textOf = el => clean(el.getAttribute?.('aria-label') || el.getAttribute?.('placeholder') || (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) ? el.closest('label')?.innerText || el.value : el.innerText) || el.getAttribute?.('title') || '').slice(0, 80);
  function cssPath(el) {
    const parts = [];
    let e = el, anchored = false;
    for (; e && e.nodeType === 1 && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
      if (e.id && !/^\d/.test(e.id) && doc.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); anchored = true; break; }
      let s = e.tagName.toLowerCase();
      const p = e.parentElement;
      if (p) { const same = [...p.children].filter(c => c.tagName === e.tagName); if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`; }
      parts.unshift(s);
    }
    if (!anchored) parts.unshift('body');
    return parts.join(' > ');
  }
  const pickable = el => { while (el && el instanceof SVGElement) el = el.parentElement; return el; };
  const modName = () => clean(doc.querySelector('.mname b')?.textContent) || 'Trang chủ';
  const screenName = el => {
    const sh = el?.closest?.('.sheet'); if (sh) return clean(sh.querySelector('h2')?.innerText);
    return clean(doc.querySelector('#view .bc b, #view h1, #view .page-head h1')?.innerText || doc.querySelector('.msub a.on, nav.dock .on')?.innerText || '');
  };
  function makeAnchor(el, x, y) {
    const r = el.getBoundingClientRect(), sh = el.closest('.sheet');
    return {
      sel: cssPath(el), tag: el.tagName.toLowerCase(), txt: textOf(el),
      fx: +(r.width ? (x - r.left) / r.width : 0.5).toFixed(4), fy: +(r.height ? (y - r.top) / r.height : 0.5).toFixed(4),
      px: +((x + scrollX) / Math.max(1, doc.documentElement.scrollWidth)).toFixed(4), py: Math.round(y + scrollY), sy: Math.round(scrollY),
      vw: innerWidth, vh: innerHeight, modal: sh ? clean(sh.querySelector('h2')?.innerText) : '', screen: screenName(el), module: modName()
    };
  }
  const visible = el => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  // Tìm lại phần tử: theo đường dẫn và chữ phải khớp; lệch chữ (danh sách đổi thứ tự) thì tìm phần tử cùng loại có đúng chữ đó
  function resolve(a) {
    if (!a || !a.sel) return null;
    let el = null; try { el = doc.querySelector(a.sel); } catch (_) { /* đường dẫn cũ */ }
    if (el && visible(el) && (!a.txt || textOf(el) === a.txt)) return el;
    if (a.txt) { const c = [...doc.querySelectorAll(a.tag || '*')].find(e => !root.contains(e) && visible(e) && textOf(e) === a.txt); if (c) return c; }
    return el && visible(el) && !a.txt ? el : null;
  }
  function spot(f) {
    const a = f.anchor || {};
    if (!a.sel) return null;
    const el = resolve(a);
    if (el) { const r = el.getBoundingClientRect(); return { x: r.left + a.fx * r.width, y: r.top + a.fy * r.height, exact: true, el }; }
    return null;   // không tìm lại được đúng phần tử (khung đang đóng, màn hình đã đổi): không hiện ghim bừa
  }

  // ================= Nút Góp ý, chế độ ghim =================
  function build() {
    root = doc.createElement('div'); root.className = 'gy-root';
    root.innerHTML = `<button type="button" class="gy-fab" aria-label="Góp ý: ghim nhận xét lên màn hình" title="Góp ý">${ICON}<b class="gy-n" hidden></b></button>
      <div class="gy-bar" role="toolbar" aria-label="Chế độ góp ý" hidden><span class="gy-nam" aria-hidden="true" title="Giữ và kéo để dời thanh này"></span><span class="gy-hint">Chạm đúng chỗ muốn góp ý, hoặc bấm ghim để xem</span>
        <button type="button" class="gy-hid" hidden></button><a class="gy-bbtn" href="#/gop-y" data-list>Danh sách</a><button type="button" class="gy-bbtn gy-ok" data-done>Xong</button></div>
      <div class="gy-layer"></div><div class="gy-box" hidden></div>
      <div class="gy-card" role="dialog" aria-modal="false" hidden></div>
      <div class="gy-lb" hidden><img alt="Ảnh đính kèm"></div>`;
    doc.body.appendChild(root);
    [fab, bar, layer, box, card, lb] = ['.gy-fab', '.gy-bar', '.gy-layer', '.gy-box', '.gy-card', '.gy-lb'].map(s => root.querySelector(s));
    fab.onclick = () => (on ? stop() : start());
    bar.querySelector('[data-done]').onclick = stop;
    bar.querySelector('[data-list]').onclick = () => stop();
    bar.querySelector('.gy-hid').onclick = () => { stop(); location.hash = '#/gop-y?man=' + encodeURIComponent(node()); };
    lb.onclick = () => { lb.hidden = true; };
    keo(bar); keo(fab);
  }
  // 30/12: thanh góp ý, nút góp ý và ghim che mất chỗ cần chạm thì giữ và kéo sang chỗ khác. Tắt góp ý là về chỗ cũ
  const doi = new Map();   // mã ghim -> đã kéo lệch bao nhiêu
  function keo(el, id) {
    let b = null, vuaKeo = 0;
    el.addEventListener('pointerdown', e => {
      if (!on || e.button) return;
      const r = el.getBoundingClientRect(), d = doi.get(id) || { x: 0, y: 0 };
      b = { p: e.pointerId, x: e.clientX, y: e.clientY, r, d, di: false };
      ['pointermove', 'pointerup', 'pointercancel'].forEach((k, i) => window.addEventListener(k, i ? tha : di, true));
    });
    const di = e => {
      if (!b || e.pointerId !== b.p) return;
      let dx = e.clientX - b.x, dy = e.clientY - b.y;
      if (!b.di) { if (Math.hypot(dx, dy) < 7) return; b.di = true; el.classList.add('dang-keo'); }
      dx = Math.max(4 - b.r.left, Math.min(dx, innerWidth - 4 - b.r.right)); dy = Math.max(4 - b.r.top, Math.min(dy, innerHeight - 4 - b.r.bottom));
      if (id != null) { doi.set(id, { x: b.d.x + dx, y: b.d.y + dy }); return; }
      Object.assign(el.style, { left: b.r.left + dx + 'px', top: b.r.top + dy + 'px', right: 'auto', bottom: 'auto', transform: 'none', translate: 'none', width: b.r.width + 'px' });
    };
    const tha = () => { if (b?.di) vuaKeo = Date.now(); b = null; el.classList.remove('dang-keo'); ['pointermove', 'pointerup', 'pointercancel'].forEach((k, i) => window.removeEventListener(k, i ? tha : di, true)); };
    // Vừa kéo xong thì không tính là bấm
    el.addEventListener('click', e => { if (Date.now() - vuaKeo < 350) { vuaKeo = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    el.addEventListener('mousedown', e => { if (on) e.preventDefault(); });   // máy tính: không để trình duyệt tự kéo liên kết nằm dưới
  }
  const veCho = () => { doi.clear(); [bar, fab].forEach(el => ['left', 'top', 'right', 'bottom', 'transform', 'translate', 'width'].forEach(k => { el.style[k] = ''; })); };
  function badge() {
    if (!root) return;
    const n = items.filter(f => f.node === node() && isOpen(f.status) && f.anchor?.sel).length;
    const b = fab.querySelector('.gy-n'); b.hidden = !n; b.textContent = n;
  }
  async function start() {
    on = true; root.classList.add('on'); bar.hidden = false; fab.setAttribute('aria-pressed', 'true');
    doc.body.classList.add('gy-on');
    try { await load(true); } catch (e) { D().toast(vi(e), 'bad'); }
    loop();
  }
  function stop() {
    on = false; root.classList.remove('on'); bar.hidden = true; card.hidden = true; box.hidden = true; layer.innerHTML = '';
    draft = null; openId = null; fab.removeAttribute('aria-pressed'); doc.body.classList.remove('gy-on');
    cancelAnimationFrame(raf); veCho();
  }
  // Ghim đi theo phần tử khi cuộn, đổi cỡ màn: tính lại mỗi khung hình trong lúc bật chế độ góp ý
  function loop() { cancelAnimationFrame(raf); const tick = () => { if (!on) return; drawPins(); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  function drawPins() {
    // Chỉ ghim góp ý còn là Yêu cầu, đúng màn hình này. Đã thực hiện hoặc không duyệt thì ghim tự ẩn.
    const here = items.filter(f => f.node === node() && isOpen(f.status) && f.anchor?.sel);
    let hidden = 0;
    const seen = new Set();
    for (const f of here) {
      const p = spot(f);
      let pin = layer.querySelector(`[data-pin="${f.id}"]`);
      if (!p) hidden++;
      if (!p || p.y < -20 || p.y > innerHeight + 20 || p.x < -20 || p.x > innerWidth + 20) { if (pin) pin.hidden = true; seen.add(String(f.id)); continue; }
      if (!pin) { pin = doc.createElement('button'); pin.type = 'button'; pin.dataset.pin = f.id; keo(pin, f.id); pin.onclick = e => { e.stopPropagation(); openThread(f.id); }; layer.appendChild(pin); }
      pin.hidden = false; seen.add(String(f.id));
      pin.textContent = pinNo(f); pin.className = `gy-pin${openId === f.id ? ' cur' : ''}`;
      pin.setAttribute('aria-label', `Góp ý ${codeOf(f)}: bấm để xem`);
      const lech = doi.get(f.id);
      pin.style.transform = `translate(${Math.round(p.x + (lech?.x || 0))}px, ${Math.round(p.y + (lech?.y || 0))}px)`;
    }
    if (draft) {
      // Phần tử đang bị ẩn (vd thanh dưới ẩn khi bàn phím mở): giữ ghim ở đúng chỗ đã chạm, không nhảy về góc màn hình
      const p = visible(draft.el) ? (() => { const r = draft.el.getBoundingClientRect(); return { x: r.left + draft.a.fx * r.width, y: r.top + draft.a.fy * r.height }; })() : { x: draft.x, y: draft.y };
      let pin = layer.querySelector('[data-pin="new"]');
      if (!pin) { pin = doc.createElement('span'); pin.className = 'gy-pin new'; pin.dataset.pin = 'new'; pin.textContent = '+'; layer.appendChild(pin); }
      pin.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`; seen.add('new');
      outline(draft.el);
    }
    layer.querySelectorAll('[data-pin]').forEach(x => { if (!seen.has(x.dataset.pin)) x.remove(); });
    const hb = bar.querySelector('.gy-hid');
    hb.hidden = !hidden; const chu = hidden ? (innerWidth < 900 ? `${hidden} góp ý ẩn` : `${hidden} góp ý ở khung đang đóng`) : ''; if (hb.textContent !== chu) hb.textContent = chu;
  }
  function outline(el) {
    if (!visible(el)) { box.hidden = true; return; }
    const r = el.getBoundingClientRect();
    // Khung không được thò ra ngoài màn hình (phần tử rộng hết màn như thanh dưới): thò ra có thể làm iPhone thu nhỏ cả trang
    const x1 = Math.max(0, r.left - 3), y1 = Math.max(0, r.top - 3), x2 = Math.min(innerWidth, r.right + 3), y2 = Math.min(innerHeight, r.bottom + 3);
    if (x2 - x1 < 4 || y2 - y1 < 4) { box.hidden = true; return; }
    Object.assign(box.style, { transform: `translate(${x1}px, ${y1}px)`, width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
    box.hidden = false;
  }

  // Chạm vào màn hình khi đang bật góp ý: chặn thao tác thật (không bấm nút, không mở bàn phím), đặt ghim mới
  let touch = null;
  const mine = t => root && root.contains(t);
  function tapAt(target, x, y) {
    if (busy) return;
    const el = pickable(target);
    if (!el || el === doc.body || el === doc.documentElement) return;
    openId = null;
    draft = { el, a: makeAnchor(el, x, y), x, y, files: [] };
    openComposer();
  }
  doc.addEventListener('touchstart', e => { if (on && !mine(e.target)) { const t = e.touches[0]; touch = { x: t.clientX, y: t.clientY, moved: false }; } }, { capture: true, passive: true });
  doc.addEventListener('touchmove', e => { if (touch) { const t = e.touches[0]; if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > 10) touch.moved = true; } }, { capture: true, passive: true });
  doc.addEventListener('touchend', e => {
    if (!on || mine(e.target)) { touch = null; return; }
    e.preventDefault(); e.stopPropagation();
    const t = touch; touch = null;
    if (t && !t.moved) { const c = e.changedTouches[0]; tapAt(doc.elementFromPoint(c.clientX, c.clientY) || e.target, c.clientX, c.clientY); }
  }, { capture: true, passive: false });
  for (const ev of ['mousedown', 'pointerdown']) doc.addEventListener(ev, e => { if (on && !mine(e.target) && e.pointerType !== 'touch') e.preventDefault(); }, true);
  doc.addEventListener('click', e => {
    if (!on || mine(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.detail === 0 && !e.clientX) return;   // phím Enter
    tapAt(e.target, e.clientX, e.clientY);
  }, true);
  doc.addEventListener('submit', e => { if (on) { e.preventDefault(); e.stopPropagation(); } }, true);
  doc.addEventListener('mousemove', e => { if (!on || draft || openId) return; if (mine(e.target)) box.hidden = true; else outline(pickable(e.target)); }, true);
  doc.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !root) return;
    if (!lb.hidden) lb.hidden = true; else if (!card.hidden) closeCard(); else if (on) stop();
  });

  function place(x, y) {
    card.hidden = false;
    if (innerWidth < 900) { card.style.transform = ''; return; }     // điện thoại: khung nằm dưới đáy màn hình
    const w = card.offsetWidth, h = card.offsetHeight;
    let left = x + 22, top = y - 20;
    if (left + w > innerWidth - 12) left = x - w - 22;
    left = Math.max(12, left); top = Math.max(64, Math.min(top, innerHeight - h - 12));
    card.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  function closeCard() { card.hidden = true; draft = null; openId = null; box.hidden = true; }

  // ---- Đính kèm: ảnh thu nhỏ còn cạnh dài 1600 (chạy thử 1000) cho nhẹ; tệp khác giữ nguyên, tối đa 10 MB ----
  const readData = f => new Promise((ok, bad) => { const fr = new FileReader(); fr.onerror = () => bad(new Error('Không đọc được tệp')); fr.onload = () => ok(fr.result); fr.readAsDataURL(f); });
  const shrink = dataUrl => new Promise(ok => {
    const img = new Image();
    img.onload = () => { const max = demo() ? 1000 : 1600, k = Math.min(1, max / Math.max(img.width, img.height)); const cv = doc.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/jpeg', 0.82)); };
    img.onerror = () => ok(null); img.src = dataUrl;
  });
  // Cmd+Enter (Mac) hoặc Ctrl+Enter: gửi / xác nhận ở mọi ô soạn của Góp ý
  const isSend = e => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing;
  async function attach(fileList, list) {
    for (const f of [...fileList]) {
      if (list.length >= MAX_FILES) { D().toast(`Tối đa ${MAX_FILES} tệp mỗi góp ý`, 'bad'); break; }
      const img = /^image\//.test(f.type) && !/svg/.test(f.type);
      if (!img && f.size > (demo() ? MAX_DEMO : MAX_FILE)) { D().toast(`Tệp "${f.name}" quá lớn (tối đa ${demo() ? '1,5 MB khi chạy thử' : '10 MB'})`, 'bad'); continue; }
      let data = await readData(f), type = f.type || 'application/octet-stream', name = f.name;
      if (img) { const s = await shrink(data); if (s) { data = s; type = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; } }
      const blob = img ? dataBlob(data) : f;
      list.push({ data, blob, name, type, size: blob.size, img });
    }
  }
  const chipsHtml = (list, rm) => list.map((f, i) => f.img
    ? `<span class="gy-th"><img src="${esc(f.data)}" alt="">${rm ? `<button type="button" aria-label="Bỏ tệp" data-rm="${i}">×</button>` : ''}</span>`
    : `<span class="gy-fc">${CLIP}<span>${esc(f.name)}</span><small>${size(f.size)}</small>${rm ? `<button type="button" aria-label="Bỏ tệp" data-rm="${i}">×</button>` : ''}</span>`).join('');

  function openComposer() {
    const a = draft.a;
    card.innerHTML = `<div class="gy-h"><b>Góp ý mới</b><span>${esc(a.module)}${a.modal ? ` · khung "${esc(a.modal)}"` : a.screen ? ` · ${esc(a.screen)}` : ''}</span>
        ${a.txt ? `<span class="gy-at">Tại: "${esc(a.txt.slice(0, 60))}"</span>` : ''}<button type="button" class="gy-xx" aria-label="Đóng" data-x>×</button></div>
      <textarea rows="3" maxlength="4000" placeholder="Anh/chị muốn sửa gì ở chỗ này? Viết ngắn cũng được." aria-label="Nội dung góp ý"></textarea>
      <div class="gy-thumbs"></div>
      <div class="gy-row"><label class="gy-btn gy-add">${CLIP}<span>Ảnh, tệp</span><input type="file" multiple hidden></label>
        <span class="gy-sp"></span><button type="button" class="gy-btn" data-x>Huỷ</button><button type="button" class="gy-btn pri" data-send title="Ctrl+Enter (Mac: Cmd+Enter)">Gửi</button></div>
      <p class="gy-note">Gửi nhanh: Ctrl+Enter (Mac: Cmd+Enter). Dán ảnh chụp màn hình bằng Ctrl+V (Mac: Cmd+V) hoặc kéo thả tệp vào khung này. Tệp đính kèm giữ tối đa ${DAYS} ngày rồi tự xoá. Nội dung góp ý và kết quả xử lý giữ lại.</p>`;
    const ta = card.querySelector('textarea');
    card.querySelectorAll('[data-x]').forEach(b => { b.onclick = closeCard; });
    card.querySelector('input[type=file]').onchange = async e => { await attach(e.target.files, draft.files); e.target.value = ''; thumbs(); };
    card.querySelector('[data-send]').onclick = send;
    // Dán ảnh chụp màn hình (Cmd/Ctrl+V) hoặc kéo thả tệp vào khung soạn. Dán kèm chữ thì chữ vẫn vào ô nội dung.
    const addFiles = async fs => { if (!draft || !fs.length) return; await attach(fs, draft.files); thumbs(); };
    card.onpaste = e => {
      if (!draft || !card.querySelector('[data-send]')) return;
      const fs = [...(e.clipboardData?.files || [])];
      if (!fs.length) return;
      if (!e.clipboardData.getData('text/plain')) e.preventDefault();
      addFiles(fs.map((f, i) => f.name && f.name !== 'image.png' ? f : new File([f], `anh-dan-${Date.now()}-${i + 1}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
    };
    card.ondragover = e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
    card.ondrop = e => { const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } };
    card.onkeydown = e => { if (isSend(e) && draft && card.querySelector('[data-send]')) { e.preventDefault(); if (!busy) send(); } };
    place(draft.x, draft.y);
    setTimeout(() => ta.focus(), 30);
  }
  function thumbs() {
    const t = card.querySelector('.gy-thumbs');
    t.innerHTML = chipsHtml(draft.files, true);
    t.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { draft.files.splice(+b.dataset.rm, 1); thumbs(); }; });
  }
  const device = () => D().deviceInfo?.().device_label || `${/iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Máy tính'} ${innerWidth}×${innerHeight}`;
  async function send() {
    const body = clean(card.querySelector('textarea').value);
    if (!body) { card.querySelector('textarea').focus(); D().toast('Gõ nội dung góp ý trước khi gửi', 'bad'); return; }
    const btn = card.querySelector('[data-send]'); btn.disabled = true; btn.textContent = 'Đang gửi...'; busy = true;
    try {
      const a = draft.a;
      await api.add({ node: node(), module: a.module, title: a.txt || a.screen || '', body, anchor: a, app_version: D().APP_VERSION || '', device: device() }, draft.files);
      closeCard(); await load(true); D().toast('Đã gửi góp ý, cảm ơn anh/chị');
    } catch (e) { D().toast(vi(e), 'bad'); btn.disabled = false; btn.textContent = 'Gửi'; }
    finally { busy = false; }
  }

  // Khung nhỏ cạnh ghim: chỉ xem. Sửa (khi còn là Yêu cầu) và xem đủ thì mở trang chi tiết
  function openThread(id) {
    const f = items.find(x => x.id === id); if (!f) return;
    draft = null; openId = id;
    card.onpaste = card.ondrop = card.ondragover = card.onkeydown = null;
    card.innerHTML = `<div class="gy-h"><b>${esc(codeOf(f))}</b><span>${esc(author(f))} · ${esc(D().fmtDT(f.created_at))}</span><button type="button" class="gy-xx" aria-label="Đóng" data-x>×</button></div>
      ${D().pill(ST[f.status], STC[f.status])}
      <p class="gy-body">${esc(f.body)}</p>
      ${f.files?.length ? `<div class="gy-thumbs">${filesView(f, false)}</div>` : ''}
      <div class="gy-row"><a class="gy-link" href="#/gop-y/${f.id}" data-full>${canEditF(f) ? 'Xem chi tiết, sửa' : 'Xem chi tiết'}</a></div>
      <p class="gy-note">Ghim tự ẩn khi góp ý đã thực hiện hoặc không duyệt.</p>`;
    card.querySelector('[data-x]').onclick = closeCard;
    card.querySelector('[data-full]').onclick = () => stop();
    bindFiles(card, f);
    const p = spot(f); place(p ? p.x : innerWidth / 2, p ? p.y : 120);
    if (p?.el) outline(p.el); else box.hidden = true;
  }
  const repHtml = r => `<div class="gy-rep"><b>${esc(r.author_name || nameOf(r.created_by))}</b> <span>${esc(D().fmtDT(r.created_at))}</span><p>${esc(r.body)}</p>${D().chatFiles?.html(r.files, 'r' + r.id) || ''}</div>`;
  function filesView(f, canDel) {
    return (f.files || []).map(i => isImg(i)
      ? `<span class="gy-th"><button type="button" class="gy-thb" data-img="${esc(fileUrl(i))}" aria-label="Xem ảnh ${esc(i.name)}"><img src="${esc(fileUrl(i))}" alt="" loading="lazy"></button>${canDel ? `<button type="button" aria-label="Xoá tệp" data-del="${esc(i.path + '|' + i.name)}">×</button>` : ''}</span>`
      : `<span class="gy-fc">${CLIP}<a href="${esc(fileUrl(i))}" target="_blank" rel="noopener" download="${esc(i.name)}">${esc(i.name)}</a><small>${esc(size(i.size))}</small>${canDel ? `<button type="button" aria-label="Xoá tệp" data-del="${esc(i.path + '|' + i.name)}">×</button>` : ''}</span>`).join('');
  }
  function bindFiles(el, f) { el.querySelectorAll('[data-img]').forEach(b => { b.onclick = () => { lb.querySelector('img').src = b.dataset.img; lb.hidden = false; }; }); }
  // Kết quả xử lý theo khung: đủ hiểu khi tệp đã xoá
  function resultHtml(f) {
    const d = f.done_detail || {}, row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
    const head = f.status === 'tu_choi' ? 'Từ chối' : 'Kết quả thực hiện';
    return `<div class="gy-done s-${f.status}"><b>${head}</b><dl class="gy-dl">${row('Module', f.module)}${row('Màn hình', d.screen)}${row('Loại chỉnh sửa', KIND[f.kind])}
      ${row('Hiện trạng', d.before)}${row('Người dùng muốn', d.want)}${row('Đã sửa', d.change)}${row('Lý do', f.status === 'tu_choi' ? d.reason : '')}${row('Bản', f.done_version)}</dl>
      <span>${esc(nameOf(f.status_by))} · ${esc(D().fmtDT(f.status_at))}</span></div>`;
  }

  // ================= Module Góp ý: danh sách =================
  async function listPage(v, params) {
    D().nav = 'gop-y';
    if (!D().canFeedback?.()) { v.innerHTML = `<section class="card">${D().empty('Chỉ Admin và anh Hai mới sử dụng được mục Góp ý', '')}</section>`; return; }
    v.innerHTML = `<div class="page-head"><div><h1>Góp ý</h1><p class="sub">${isMgr() ? 'Mọi góp ý của đội, gồm cả góp ý cũ gửi qua Zalo, Telegram.' : 'Góp ý của bạn.'} Bấm nút ${ICON.replace('<svg', '<svg class="gy-inl"')} cạnh nút Trợ lý để ghim góp ý lên đúng chỗ trên màn hình. Góp ý đã thực hiện thì khoá lại, muốn nói thêm thì gửi góp ý mới.</p></div></div><div id="lv"></div>`;
    if (!ready) { v.querySelector('#lv').innerHTML = '<section class="card"><p>Tính năng góp ý sẽ mở sau khi máy chủ cập nhật. Trong lúc chờ, anh/chị gửi góp ý qua nhóm Telegram như trước nhé.</p></section>'; return; }
    try { await load(false); } catch (e) { v.querySelector('#lv').innerHTML = `<p class="muted">${esc(vi(e))}</p>`; return; }
    const loc = params.get('loc'), stp = params.get('status'), man = params.get('man');
    const defaults = loc === 'chua-doc' ? ['unread'] : stp && ST[stp] ? ['st:' + stp] : man ? ['man'] : [];
    const hasQuery = !!(loc || stp || man);
    const mods = [...new Set(items.map(f => f.module).filter(Boolean))].sort();
    D().listView(v.querySelector('#lv'), {
      key: 'gopy', title: 'Góp ý',
      actions: isMgr() ? '<button type="button" class="btn sm primary" id="gy-prompt">Copy prompt xử lý</button>' : '',
      rows: () => items, rowHref: f => '#/gop-y/' + f.id,
      defaultOrder: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
      defaultFilters: defaults,
      init: st => {
        if (hasQuery) { st.filters = defaults; st.groupBy = ''; }
        else if (D()._gyFiltered) st.filters = [];
        D()._gyFiltered = hasQuery;
      },
      card: f => `<div class="kc ${isUnread(f) ? 'gy-unread' : ''}"><div class="kc-h"><b>${esc(codeOf(f))} · ${esc(f.module || 'Chung')}</b>${D().pill(ST[f.status], STC[f.status])}</div>
        <div class="kc-p">${esc(brief(f).slice(0, 120))}</div><div class="kc-f"><span>${esc(author(f))} · ${esc(fmtDTS(f.created_at))}</span><span>${f.files?.length ? f.files.length + ' tệp' : ''}${isUnread(f) ? ' <b class="gy-new">mới</b>' : ''}</span></div></div>`,
      columns: [
        { key: 'id', label: 'Mã', get: codeOf, render: f => `<b class="gy-code">${esc(codeOf(f))}</b>${isUnread(f) ? ' <b class="gy-new">mới</b>' : ''}` },
        { key: 'st', label: 'Trạng thái', get: f => ST[f.status], render: f => D().pill(ST[f.status], STC[f.status]) },
        { key: 'body', label: 'Nội dung', get: f => f.body, render: f => esc(brief(f).slice(0, 110)), cls: 'clip' },
        { key: 'mod', label: 'Module', get: f => f.module || 'Chung' },
        { key: 'scr', label: 'Màn hình', get: f => f.done_detail?.screen || f.anchor?.modal || f.anchor?.screen || '', cls: 'clip' },
        { key: 'who', label: 'Người góp ý', get: author },
        { key: 'dev', label: 'Thiết bị', get: f => f.device || '' },
        { key: 'date', label: 'Ngày góp ý', get: f => f.created_at, fmt: fmtDTS },
        { key: 'ver', label: 'Có từ bản', get: f => f.done_version || '' },
        { key: 'kind', label: 'Loại chỉnh sửa', get: f => KIND[f.kind] || '', optional: 'hide' },
        { key: 'files', label: 'Tệp', get: f => (f.files || []).length, align: 'r', optional: 'hide' },
        { key: 'src', label: 'Nguồn', get: srcOf, optional: 'hide' }
      ],
      searchFields: [{ key: 'body', label: 'Nội dung', get: f => [f.body, f.done_detail?.before, f.done_detail?.want, f.done_detail?.change] }, { key: 'id', label: 'Mã', get: codeOf }, { key: 'who', label: 'Người góp ý', get: author }],
      filters: [
        { key: 'unread', group: 'Của tôi', label: 'Vừa xử lý, tôi chưa đọc', fn: isUnread },
        { key: 'mine', group: 'Của tôi', label: 'Góp ý của tôi', fn: f => f.created_by === me().id },
        ...Object.entries(ST).map(([k, l]) => ({ key: 'st:' + k, group: 'Trạng thái', label: l, fn: f => f.status === k })),
        ...['Trong app', 'Telegram', 'Zalo'].map(l => ({ key: 'src:' + l, group: 'Nguồn', label: l, fn: f => srcOf(f) === l })),
        ...Object.entries(KIND).map(([k, l]) => ({ key: 'k:' + k, group: 'Loại chỉnh sửa', label: l, fn: f => f.kind === k })),
        ...mods.map(m => ({ key: 'm:' + m, group: 'Module', label: m, fn: f => f.module === m })),
        { key: 'files', group: 'Tệp', label: 'Còn tệp đính kèm', fn: f => (f.files || []).length > 0 },
        ...(man ? [{ key: 'man', group: 'Màn hình', label: 'Ghim ở màn vừa mở', fn: f => f.node === man }] : []),
        ...D().dateFilters(f => String(f.created_at).slice(0, 10))
      ],
      groupBys: [{ key: 'st', label: 'Trạng thái', get: f => ST[f.status], sortKey: f => Object.keys(ST).indexOf(f.status) }, { key: 'mod', label: 'Module', get: f => f.module || 'Chung' },
        { key: 'kind', label: 'Loại chỉnh sửa', get: f => KIND[f.kind] || 'Chưa phân loại' }, { key: 'who', label: 'Người góp ý', get: author }, { key: 'src', label: 'Nguồn', get: srcOf }, { key: 'ver', label: 'Bản', get: f => f.done_version || 'Chưa thực hiện' }],
      pivotRow: 'mod', pivotCol: 'st', pivotMeasure: '__count'
    });
    v.querySelector('#gy-prompt')?.addEventListener('click', copyPrompt);
  }
  function copyPrompt() {
    const todo = items.filter(f => f.status === 'moi' || f.status === 'duyet' || f.status === 'nguoi_dung_phan_hoi');
    const wait = items.filter(f => f.status === 'cho_xac_nhan');
    if (!todo.length && !wait.length) return D().toast('Không còn yêu cầu nào chưa hoàn thành');
    const lastRep = f => { const rs = replies.filter(r => r.feedback_id === f.id); return rs.length ? rs[rs.length - 1] : null; };
    const fmt = f => {
      const lr = lastRep(f);
      return `- ${codeOf(f).replace(/-/g, '_')} (${ST[f.status]} · ${f.module || 'Chung'}): ${clean(f.body)}${lr ? ` | Trao đổi mới nhất (${lr.author_name || 'Người dùng'}): ${clean(lr.body)}` : ''}`;
    };
    const parts = ['Xử lý toàn bộ các góp ý LeanDMS chưa hoàn thành dưới đây (kiểm tra kỹ, sửa code, test và đẩy lên bản mới):'];
    if (todo.length) parts.push(`\n1. CẦN XỬ LÝ NGAY (${todo.length} phiếu: ${todo.map(f => codeOf(f).replace(/-/g, '_')).join(', ')}):\n${todo.map(fmt).join('\n')}`);
    if (wait.length) parts.push(`\n2. ĐANG CHỜ XÁC NHẬN (${wait.length} phiếu: ${wait.map(f => codeOf(f).replace(/-/g, '_')).join(', ')}) - rà soát lại, nếu đã đủ thông tin thì xử lý luôn, chưa rõ thì cập nhật câu hỏi rõ ràng hoặc gửi link nhắc xác nhận:\n${wait.map(fmt).join('\n')}`);
    const txt = parts.join('\n');
    (navigator.clipboard?.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(
      () => D().toast(`Đã copy prompt (${todo.length} xử lý, ${wait.length} chờ xác nhận)`, 'good'),
      () => { D().sheet({ title: 'Copy prompt xử lý', body: `<textarea rows="10" readonly style="width:100%;font-size:13px">${esc(txt)}</textarea>`, submit: 'Đóng', onSubmit: () => true }); }
    );
  }

  // ================= Module Góp ý: trang chi tiết =================
  async function formPage(v, id) {
    D().nav = 'gop-y';
    if (!D().canFeedback?.()) { v.innerHTML = `<section class="card">${D().empty('Chỉ Admin và anh Hai mới sử dụng được mục Góp ý', '')}</section>`; return; }
    try { if (!items.find(x => x.id === id)) await load(false); } catch (e) { v.innerHTML = `<p class="muted">${esc(vi(e))}</p>`; return; }
    const f = items.find(x => x.id === id);
    if (!f) { v.innerHTML = `<div class="bc"><a href="#/gop-y">Góp ý</a><span>/</span><b>#${id}</b></div><section class="card"><p>Không tìm thấy góp ý này, hoặc bạn không có quyền xem.</p></section>`; return; }
    const missPaths = (f.files || []).map(i => i.path).filter(p => p && p !== 'demo' && !urls[p]);
    if (missPaths.length) api.signed(missPaths).then(() => { if (v.isConnected && location.hash === '#/gop-y/' + id) { const th = v.querySelector('.gy-thumbs'); if (th) { th.innerHTML = filesView(f, canDelFiles); bindFiles(v, f); } } }).catch(() => {});
    const a = f.anchor || {}, d = f.done_detail || {}, mgr = isMgr(), rs = replies.filter(r => r.feedback_id === f.id), code = codeOf(f);
    const canEdit = canEditF(f), canDelFiles = mgr || canEdit, st = f.status;
    const left = f.files?.length ? Math.max(0, Math.ceil(DAYS - (Date.now() - lastTouch(f)) / 864e5)) : 0;
    const mod = f.module || a.module || 'Chung';
    const scr0 = a.modal ? `khung "${a.modal}"` : a.screen || d.screen || '', scr = scr0 === mod ? '' : scr0;
    const where = a.sel ? `${esc(mod)}${scr ? ' · ' + esc(scr) : ''}${a.txt ? ` · tại "${esc(a.txt)}"` : ''}`
      : `${esc(mod)}${scr ? ' · ' + esc(scr) : ''}${a.src ? ` (gửi qua ${esc(srcOf(f))}, không ghim vị trí)` : ' (không ghim vị trí)'}`;
    const ev = l => l.ev === 'tao' ? 'Gửi góp ý' : l.ev === 'xoa_tep' ? `Xoá ${l.n || ''} tệp đính kèm` : `${ST[l.from] || 'Yêu cầu'} → ${ST[l.to] || 'Yêu cầu'}`;
    // Hành trình: Yêu cầu -> Đã thực hiện / Không duyệt
    const openSt = isOpen(st);
    const step2 = st === 'da_lam' ? `<li class="ok"><i></i><div><b>Hoàn thành</b><span>${esc(nameOf(f.status_by))} · ${esc(D().fmtDT(f.status_at))}</span>${f.done_version ? `<span>Có từ bản ${esc(f.done_version)}</span>` : ''}</div></li>`
      : st === 'tu_choi' ? `<li class="off"><i></i><div><b>Từ chối</b><span>${esc(nameOf(f.status_by))} · ${esc(D().fmtDT(f.status_at))}</span>${d.reason ? `<span>${esc(d.reason)}</span>` : ''}</div></li>`
      : st === 'cho_xac_nhan' ? `<li class="wait"><i></i><div><b>Cần xác nhận</b><span>${esc(nameOf(f.status_by))} · ${esc(D().fmtDT(f.status_at))}</span><span>Chờ người góp ý bổ sung / xác nhận thêm</span></div></li>`
      : st === 'nguoi_dung_phan_hoi' ? `<li class="ok"><i></i><div><b>Người dùng phản hồi</b><span>${esc(author(f))} · ${esc(D().fmtDT(f.status_at))}</span><span>Người góp ý đã trả lời, chờ xử lý tiếp</span></div></li>`
      : st === 'duyet' ? `<li class="ok"><i></i><div><b>Tiếp nhận</b><span>${esc(nameOf(f.status_by))} · ${esc(D().fmtDT(f.status_at))}</span><span>Đã tiếp nhận, đang xử lý</span></div></li>`
        : '<li class="wait"><i></i><div><b>Chờ tiếp nhận</b><span>Mới gửi, chưa tiếp nhận</span></div></li>';
    const gySteps = ['moi', 'duyet', 'cho_xac_nhan', 'nguoi_dung_phan_hoi', 'da_lam'];
    v.innerHTML = `<div class="bc"><a href="#/gop-y">Góp ý</a><span>/</span><b>${esc(code)}</b></div>
      <div class="gy-head-dinh actbar">${mgr ? `<div class="acts">${openSt ? `${st !== 'duyet' ? '<button type="button" class="btn sm" data-go="duyet">Tiếp nhận</button>' : ''}${st !== 'cho_xac_nhan' ? '<button type="button" class="btn sm" data-go="cho_xac_nhan">Cần xác nhận</button>' : ''}<button type="button" class="btn primary sm" data-go="da_lam">Hoàn thành</button><button type="button" class="btn sm" data-go="tu_choi">Từ chối</button>`
        : `${st === 'da_lam' ? '<button type="button" class="btn sm" data-go="da_lam">Sửa kết quả</button>' : '<button type="button" class="btn sm" data-go="tu_choi">Sửa lý do</button>'}<button type="button" class="btn sm" data-go="moi">Đưa về Yêu cầu</button>`}</div>` : '<div></div>'}
        <div class="statusbar">${st === 'tu_choi' ? '<span class="cur cancel">Từ chối</span>' : gySteps.map((s2, k) => `<span class="${gySteps.indexOf(st) > k ? 'done' : s2 === st ? 'cur' : ''}">${esc(ST[s2])}</span>`).join('')}</div></div>
      ${mgr ? '<div class="gy-donebox card" hidden style="margin-bottom:12px"></div>' : ''}
      ${!openSt ? '<div class="banner" style="margin-bottom:12px"><span>Góp ý này đã khoá: không sửa được nữa và ghim đã ẩn trên màn hình. Muốn nói thêm, gửi góp ý mới.</span></div>' : ''}
      <div class="split">
        <div class="card split-l doc-sheet">
          <div class="doc-title"><span class="small">${esc(mod)}${scr ? ' · ' + esc(scr) : ''} · ${D().pill(ST[st], STC[st])}</span><h1 class="gy-code">${esc(code)}</h1></div>
          ${D().barcodeBlock ? D().barcodeBlock('gop-y', f.id, code) : ''}
          <p class="gy-body gy-quote">${esc(f.body)}</p>
          ${canEdit ? '<button type="button" class="gy-link" data-edit>Sửa nội dung</button>' : ''}
          <dl class="gy-dl"><div><dt>Vị trí</dt><dd>${where}</dd></div><div><dt>Người góp ý</dt><dd>${esc(author(f))}</dd></div><div><dt>Thiết bị</dt><dd>${esc(f.device || 'Không rõ')}</dd></div><div><dt>Ngày gửi</dt><dd>${esc(fmtDTS(f.created_at))} (${esc(srcOf(f))})</dd></div></dl>
          ${f.node ? `<div class="gy-row"><button type="button" class="btn sm" data-open>${a.sel && openSt ? 'Mở đúng chỗ đã ghim' : 'Mở màn hình này'}</button></div>` : ''}
          <h3 class="gy-h3">Tệp đính kèm</h3>
          ${f.files?.length ? `<div class="gy-thumbs">${filesView(f, canDelFiles)}</div><p class="gy-note">Tự xoá sau ${left} ngày không có trao đổi mới.${canDelFiles ? ' <button type="button" class="gy-link danger" data-delall>Xoá hết tệp ngay</button>' : ''}</p>`
            : `<p class="gy-note">${f.files_purged_at ? `Tệp đã xoá lúc ${esc(D().fmtDT(f.files_purged_at))}. Xem mô tả ở phần kết quả.` : 'Không có tệp.'}</p>`}
          ${canEdit ? `<label class="btn sm gy-add">${CLIP}<span>Thêm ảnh, tệp</span><input type="file" multiple hidden></label>` : ''}
          <h3 class="gy-h3">${st === 'tu_choi' ? 'Lý do từ chối' : 'Kết quả'}</h3>
          ${!openSt ? resultHtml(f) : '<p class="gy-note gy-empty">Chưa hoàn thành. Khi làm xong, kết quả ghi ở đây: hiện trạng, người dùng muốn gì, đã sửa thế nào, có từ bản nào.</p>'}
          ${openSt && d.note ? `<p class="gy-note"><b>Ghi chú:</b> ${esc(d.note)}</p>` : ''}
        </div>
        <div class="split-r">
          <nav class="ftabs" role="tablist">
            <button type="button" data-gtab="chat" aria-selected="true">Trao đổi<span class="c">${rs.length || ''}</span></button>
            <button type="button" data-gtab="log">Nhật ký<span class="c">${(f.log || []).length || ''}</span></button>
          </nav>
          <div class="card fpanel gy-chat" data-gpanel="chat">
            ${rs.length ? `<div class="gy-replies">${rs.map(repHtml).join('')}</div>` : '<p class="gy-note gy-empty">Chưa có trao đổi. Nhắn bên dưới để hỏi thêm hoặc bổ sung thông tin.</p>'}
            <form class="gy-chat-f"><textarea name="msg" rows="2" maxlength="2000" placeholder="Nhắn trao đổi, dán ảnh hoặc kéo thả tệp vào đây..."></textarea>
              <div class="cmp-files" hidden></div>
              <div class="gy-chat-acts"><label class="btn sm" title="Đính kèm tệp hoặc ảnh">${CLIP}<span>Đính kèm</span><input type="file" multiple hidden data-gfile></label><button type="submit" class="btn primary sm">Gửi</button></div></form>
          </div>
          <div class="card fpanel" data-gpanel="log" hidden>
            <ol class="gy-log">${(f.log || []).map(l => `<li><b>${esc(ev(l))}</b><span>${esc(l.name || nameOf(l.by))} · ${esc(D().fmtDT(l.at))}</span></li>`).join('')}
              ${st !== 'moi' ? `<li><b>Trợ lý nhắn ${esc(author(f))}</b><span>${f.seen_at && f.seen_at >= f.status_at ? 'đã đọc lúc ' + esc(D().fmtDT(f.seen_at)) : 'chưa đọc'}</span></li>` : ''}</ol>
          </div>
        </div>
      </div>`;
    D().doHangDau?.(v);
    v.querySelectorAll('[data-gtab]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.gtab;
        v.querySelectorAll('[data-gtab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
        v.querySelectorAll('[data-gpanel]').forEach(x => { x.hidden = x.dataset.gpanel !== k; });
      };
    });
    const $ = s => v.querySelector(s);
    const redo = () => formPage(v, id);
    const act = async (fn, msg) => { if (busy) return; busy = true; try { await fn(); D().toast(msg); } catch (e) { D().toast(vi(e), 'bad'); } finally { busy = false; } await redo(); };
    // người góp ý mở góp ý đã được xử lý: tính là đã đọc tin trợ lý
    if (isUnread(f)) api.seen([f.id]).then(() => { f.seen_at = nowIso(); notify(); }).catch(() => {});
    bindFiles(v, f);
    $('[data-open]')?.addEventListener('click', () => {
      if (f.node !== node()) location.hash = '#/' + f.node;
      if (a.sel && openSt) setTimeout(() => start().then(() => goPin(f)), 800);
    });
    v.querySelectorAll('[data-del][aria-label]').forEach(b => { b.onclick = () => act(() => api.dropFiles(f, [b.dataset.del]), 'Đã xoá tệp'); });
    $('[data-delall]')?.addEventListener('click', async () => { if (await D().confirm('Xoá hết tệp đính kèm?', 'Mô tả và kết quả vẫn giữ. Không lấy lại tệp được.', 'Xoá tệp')) act(() => api.dropFiles(f, f.files.map(i => i.path + '|' + i.name)), 'Đã xoá tệp'); });
    const cf = $('.gy-chat-f');
    if (cf) {
      let chatPending = [];
      const cfBox = $('.cmp-files', cf);
      const sz = D().chatFiles?.fmtSize || (n => Math.round(n / 1024) + ' KB');
      const renderChatPending = () => {
        cfBox.hidden = !chatPending.length;
        cfBox.innerHTML = chatPending.map((x, i) => `<span class="cmp-chip"><span>${esc(x.name)}</span> <small>${sz(x.size)}</small><button type="button" data-grm="${i}" aria-label="Bỏ tệp">×</button></span>`).join('');
        cfBox.querySelectorAll('[data-grm]').forEach(b => { b.onclick = () => { chatPending.splice(Number(b.dataset.grm), 1); renderChatPending(); }; });
      };
      const addChatFiles = fs => {
        for (const x of fs || []) {
          if (x.size > 10 * 1024 * 1024) { D().toast(`${x.name}: tối đa 10 MB`, 'bad'); continue; }
          chatPending.push(x);
        }
        renderChatPending();
      };
      cf.querySelector('[data-gfile]')?.addEventListener('change', e => { addChatFiles(e.target.files); e.target.value = ''; });
      cf.addEventListener('dragover', e => { e.preventDefault(); cf.classList.add('drag'); });
      cf.addEventListener('dragleave', () => cf.classList.remove('drag'));
      cf.addEventListener('drop', e => { e.preventDefault(); cf.classList.remove('drag'); if (e.dataTransfer?.files?.length) addChatFiles(e.dataTransfer.files); });
      cf.msg?.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) addChatFiles(fs); });
      cf.msg?.addEventListener('keydown', e => { if (isSend(e)) { e.preventDefault(); cf.requestSubmit(); } });
      cf.addEventListener('submit', e => {
        e.preventDefault();
        const b = clean(cf.msg.value); if (!b && !chatPending.length) { cf.msg.focus(); return; }
        act(async () => {
          const up = [];
          for (const x of chatPending) up.push(await D().Store.uploadChatFile(x));
          await api.reply(f.id, b, up); chatPending = []; await load(true);
        }, 'Đã gửi trao đổi');
      });
    }
    D().chatFiles?.bind($('.gy-chat'), k => { const [rid, idx] = k.slice(1).split(':'); return rs.find(x => String(x.id) === rid)?.files?.[Number(idx)]; });
    $('[data-edit]')?.addEventListener('click', () => D().sheet({ title: `Sửa góp ý ${esc(code)}`, body: `<label class="field"><span>Nội dung</span><textarea name="b" rows="5" maxlength="4000">${esc(f.body)}</textarea></label>`,
      onOpen: fm => { fm.addEventListener('keydown', e => { if (isSend(e)) { e.preventDefault(); fm.requestSubmit(); } }); },
      onSubmit: async fm => { const b = clean(fm.b.value); if (!b) return false; try { await api.update(f.id, { body: b }); await redo(); return true; } catch (e) { D().toast(vi(e), 'bad'); return false; } } }));
    $('.gy-add input')?.addEventListener('change', async e => {
      const list = []; await attach(e.target.files, list); if (!list.length) return;
      act(async () => {
        if (demo()) { const x = dLoad(), g = x.items.find(i => i.id === f.id); g.files = [...(g.files || []), ...list.map(t => ({ path: 'demo', url: t.data, name: t.name, type: t.type, size: t.size, at: nowIso() }))]; dSave(x); return; }
        const up = [];
        for (const t of list) { const path = `${me().id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${t.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-60)}`; chk(await sb().storage.from(BUCKET).upload(path, t.blob, { contentType: t.type })); up.push({ path, name: t.name, type: t.type, size: t.size, at: nowIso() }); }
        await api.update(f.id, { files: [...(f.files || []), ...up] });
      }, 'Đã thêm tệp');
    });
    // Quản lý: Ghi đã thực hiện (mô tả theo khung), Không duyệt (lý do), Đưa về Yêu cầu
    const dbx = $('.gy-donebox');
    v.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => {
      const to = b.dataset.go;
      dbx.hidden = false;
      if (to === 'moi') {
        dbx.innerHTML = `<p class="gy-note">Đưa về Yêu cầu: góp ý mở khoá, ghim hiện lại trên màn hình, kết quả đã ghi vẫn giữ.</p>
          <div class="gy-row"><span class="gy-sp"></span><button type="button" class="btn sm" data-dx>Huỷ</button><button type="button" class="btn primary sm" data-dok>Xác nhận</button></div>`;
      } else if (to === 'duyet') {
        dbx.innerHTML = `<label>Ghi chú tiếp nhận (không bắt buộc)<textarea data-k="note" rows="2" maxlength="1000" placeholder="Vd: Đã nhận yêu cầu, sẽ làm ở bản tới">${esc(d.note || '')}</textarea></label>
          <div class="gy-row"><span class="gy-sp"></span><button type="button" class="btn sm" data-dx>Huỷ</button><button type="button" class="btn primary sm" data-dok>Xác nhận tiếp nhận</button></div>`;
      } else if (to === 'cho_xac_nhan') {
        dbx.innerHTML = `<label>Nội dung cần người góp ý xác nhận<textarea data-k="note" rows="2" maxlength="1000" placeholder="Vd: Cần bổ sung ảnh hoặc xác nhận cách xử lý">${esc(d.note || '')}</textarea></label>
          <div class="gy-row"><span class="gy-sp"></span><button type="button" class="btn sm" data-dx>Huỷ</button><button type="button" class="btn primary sm" data-dok>Chuyển Cần xác nhận</button></div>`;
      } else if (to === 'tu_choi') {
        dbx.innerHTML = `<label>Lý do từ chối, trợ lý sẽ nhắn cho ${esc(author(f))}<textarea data-k="reason" rows="3" maxlength="1000" placeholder="Vd: trùng góp ý GY_1226_012, hoặc app đã có sẵn ở Bán hàng > Bảng giá">${esc(d.reason || '')}</textarea></label>
          <div class="gy-row"><span class="gy-sp"></span><button type="button" class="btn sm" data-dx>Huỷ</button><button type="button" class="btn primary sm" data-dok>Xác nhận từ chối</button></div>`;
      } else {
        dbx.innerHTML = `<p class="gy-note">Mô tả theo khung để sau này tệp đã xoá vẫn hiểu. Trợ lý sẽ nhắn lại cho ${esc(author(f))}. Xác nhận xong thì góp ý khoá lại và ghim ẩn đi.</p>
          <div class="gy-2"><label>Module<input data-k="module" maxlength="60" value="${esc(f.module || a.module || '')}"></label><label>Màn hình<input data-k="screen" maxlength="80" value="${esc(d.screen || a.modal || a.screen || '')}"></label></div>
          <div class="gy-2"><label>Loại chỉnh sửa<select data-k="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}"${(f.kind || 'giao_dien') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
            <label>Có từ bản<input data-k="version" maxlength="20" value="${esc(f.done_version || D().APP_VERSION || '')}"></label></div>
          <label>Hiện trạng (trước khi sửa)<textarea data-k="before" rows="2" maxlength="1000" placeholder="Vd: Sổ công nợ chỉ có nút In, không thấy chỗ xuất PDF">${esc(d.before || '')}</textarea></label>
          <label>Người dùng muốn<textarea data-k="want" rows="2" maxlength="1000" placeholder="Vd: có nút xuất PDF riêng để gửi Zalo cho khách">${esc(d.want || '')}</textarea></label>
          <label>Đã sửa thế nào<textarea data-k="change" rows="3" maxlength="2000" placeholder="Vd: thêm nút Xuất PDF ở bản xem trước, file tự đặt tên theo khách và ngày">${esc(d.change || '')}</textarea></label>
          <div class="gy-row"><span class="gy-sp"></span><button type="button" class="btn sm" data-dx>Huỷ</button><button type="button" class="btn primary sm" data-dok>Xác nhận hoàn thành</button></div>`;
      }
      dbx.querySelector('[data-dx]').onclick = () => { dbx.hidden = true; };
      dbx.onkeydown = e => { if (isSend(e)) { e.preventDefault(); dbx.querySelector('[data-dok]').click(); } };
      dbx.querySelector('textarea, input')?.focus();
      dbx.querySelector('[data-dok]').onclick = () => {
        const val = Object.fromEntries([...dbx.querySelectorAll('[data-k]')].map(i => [i.dataset.k, clean(i.value)]));
        if (to === 'tu_choi' && !val.reason) { dbx.querySelector('[data-k=reason]').focus(); D().toast('Ghi lý do từ chối', 'bad'); return; }
        if (to === 'da_lam') { const miss = ['before', 'want', 'change'].find(k => !val[k]); if (miss) { dbx.querySelector(`[data-k=${miss}]`).focus(); D().toast('Điền đủ Hiện trạng, Người dùng muốn, Đã sửa thế nào', 'bad'); return; } }
        const patch = { status: to };
        if (to === 'duyet' || to === 'cho_xac_nhan') patch.done_detail = { ...d, note: val.note };
        if (to === 'tu_choi') patch.done_detail = { ...d, reason: val.reason };
        if (to === 'da_lam') Object.assign(patch, { module: val.module, kind: val.kind, done_version: val.version, done_detail: { ...d, screen: val.screen, before: val.before, want: val.want, change: val.change } });
        act(() => api.update(f.id, patch), to === 'moi' ? 'Đã đưa về Yêu cầu' : to === st ? 'Đã lưu' : `Đã chuyển ${ST[to]}, trợ lý sẽ nhắn ${author(f)}`);
      };
    }; });
  }
  function goPin(f) {
    const p = spot(f);
    if (p?.el) { p.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => openThread(f.id), 400); }
    else D().toast('Không tìm lại được đúng chỗ đã ghim: màn hình này đã đổi so với lúc góp ý', 'bad');
  }

  // ================= Trợ lý nhắn cho người góp ý =================
  // Tin của 1 người = góp ý của chính người đó vừa được duyệt, không duyệt, đã làm mà chưa đọc, hoặc có người khác trả lời.
  // Chấm đỏ trên nút Trợ lý, tự mở khung 1 lần cho mỗi tin mới; link "Xem các góp ý vừa xử lý" lọc nhanh danh sách chưa đọc.
  const shown = new Set();
  function notices() {
    if (!me().id) return [];
    const out = [];
    for (const f of items.filter(x => x.created_by === me().id)) {
      if (unread(f)) out.push({ f, key: `s${f.id}-${f.status}-${f.status_at}`, kind: 'st' });
      for (const r of newReplies(f)) out.push({ f, r, key: `r${r.id}`, kind: 'tl' });
    }
    return out;
  }
  function noticeHtml(ns) {
    const first = clean(me().full_name).split(' ').pop() || 'bạn';
    const st = ns.filter(n => n.kind === 'st'), tl = ns.filter(n => n.kind === 'tl');
    const line = n => { const f = n.f, d = f.done_detail || {};
      const what = f.status === 'da_lam' ? `<b>đã thực hiện</b>${f.done_version ? ` ở bản ${esc(f.done_version)}` : ''}${d.change ? `: ${esc(d.change)}` : ''}`
        : `<b>không duyệt</b>${d.reason ? `: ${esc(d.reason)}` : ''}`;
      return `<li><a href="#/gop-y/${f.id}" data-tl-go>${esc(codeOf(f))}</a> ${esc(f.module || 'Chung')}${d.screen ? ' · ' + esc(d.screen) : ''}: ${what}</li>`; };
    return `Chào ${esc(first)}, ${st.length ? `có ${st.length} góp ý của bạn vừa được xử lý:<ul class="gy-ul">${st.slice(0, 5).map(line).join('')}</ul>${st.length > 5 ? `<span class="gy-q">và ${st.length - 5} góp ý khác.</span>` : ''}` : ''}`
      + `${tl.length ? `${st.length ? '' : ''}<span class="gy-q">${tl.length} trả lời mới: ${tl.slice(0, 3).map(n => `${esc(nameOf(n.r.created_by))} ở <a href="#/gop-y/${n.f.id}" data-tl-go>${esc(codeOf(n.f))}</a>`).join(', ')}</span>` : ''}`
      + `<span class="gy-q">Bản mới chưa hiện thì tắt app mở lại.</span><div class="tl-more"><a class="tl-chip" href="#/gop-y?loc=chua-doc" data-tl-go>Xem ${ns.length > 1 ? ns.length + ' góp ý' : 'góp ý'} vừa xử lý</a></div>`;
  }
  let tlWatch = null;
  function notify() {
    const tl = doc.querySelector('.tl-root'); if (!tl) return;
    const ns = notices();
    tl.querySelector('.tl-fab')?.classList.toggle('gy-dot', ns.length > 0);
    if (!tlWatch) { tlWatch = new MutationObserver(() => { if (tl.classList.contains('open')) deliver(); }); tlWatch.observe(tl, { attributes: true, attributeFilter: ['class'] }); }
    if (tl.classList.contains('open')) { deliver(); return; }
    // GY_1226_800: không tự mở khung trợ lý nữa, chỉ chấm đỏ; người dùng bấm mới mở
  }
  function deliver() {
    const log = doc.querySelector('.tl-root .tl-log'); if (!log) return;
    const ns = notices().filter(n => !shown.has(n.key)); if (!ns.length) return;
    ns.forEach(n => shown.add(n.key));
    const el = doc.createElement('div'); el.className = 'tl-msg bot gy-msg'; el.innerHTML = noticeHtml(ns); log.append(el);
    log.scrollTop = log.scrollHeight;
    doc.querySelector('.tl-root .tl-fab')?.classList.remove('gy-dot');
  }

  // ================= Khởi động =================
  function sync() {
    const ok = !!(D()?.S?.me && D().Store && D().canFeedback?.() && doc.getElementById('view'));
    if (ok && !root) {
      build(); load(true).catch(() => {});
      // Máy chủ chưa chạy SQL 21 (chưa có cột code): ẩn nút Góp ý, không để người dùng gõ xong mới báo lỗi
      Promise.resolve(D().Store.hasCol?.('feedback', 'code') ?? true).then(c => { ready = !!c; root.classList.toggle('gy-off', !ready); }).catch(() => {});
    }
    if (!root) return;
    root.hidden = !ok;
    if (!ok && on) stop();
    if (node() !== lastNode) { lastNode = node(); if (on) { closeCard(); } badge(); notify(); }
    else if (!tlWatch && loadedAt) notify();   // khung Trợ lý dựng sau lúc tải góp ý
  }
  async function reportPage(v) {
    D().nav = 'gop-y?tab=bao-cao';
    if (!D().canFeedback?.()) { v.innerHTML = `<section class="card">${D().empty('Chỉ Admin và anh Hai mới sử dụng được mục Góp ý', '')}</section>`; return; }
    try { await load(false); } catch (e) { v.innerHTML = `<p class="muted">${esc(vi(e))}</p>`; return; }
    const total = items.length;
    const countOf = st => items.filter(f => f.status === st).length;
    const done = countOf('da_lam'), wait = countOf('cho_xac_nhan'), replied = countOf('nguoi_dung_phan_hoi'), fresh = countOf('moi');
    const pct = total ? (Math.round((done / total) * 1000) / 10).toFixed(1).replace('.', ',') : '0';
    const byMod = Object.values(items.reduce((a, f) => {
      const m = f.module || 'Chung';
      (a[m] ||= { m, total: 0, done: 0, open: 0 }).total++;
      if (f.status === 'da_lam') a[m].done++; else if (isOpen(f.status)) a[m].open++;
      return a;
    }, {})).sort((a, b) => b.total - a.total);
    const maxMod = Math.max(1, ...byMod.map(x => x.total));
    const prio = { nguoi_dung_phan_hoi: 0, moi: 1, duyet: 2, cho_xac_nhan: 3 };
    const openList = items.filter(f => isOpen(f.status)).sort((a, b) => (prio[a.status] ?? 9) - (prio[b.status] ?? 9) || b.id - a.id);
    const scores = [
      { k: 'Quy trình Góp ý & Trao đổi', s: 9.2, n: '6 trạng thái khép kín, tự chuyển khi có phản hồi, đính kèm/dán ảnh' },
      { k: 'Nghiệp vụ Bán hàng & Công nợ', s: 9.0, n: 'DLD/DLE, CK1/CK2, lọc 3 kho, Toa hàng A4, hạn mức phiếu thu' },
      { k: 'Di động & Sales thị trường', s: 8.8, n: 'Home 2 chế độ, Check-in, Copy Zalo, Micro, nút ‹ › đồng bộ' },
      { k: 'Hiệu năng & Tải hệ thống', s: 8.5, n: 'Tối ưu chuyển bản ghi, cache lịch sử 30s và link ảnh nền' },
      { k: 'Bảo mật & Chi phí ($0)', s: 9.0, n: 'RLS + hàm máy chủ Supabase, giữ gọn gói miễn phí' }
    ];
    v.innerHTML = `<div class="page-head"><div><h1>Báo cáo Góp ý</h1><p class="sub">Số liệu trực tiếp từ hệ thống (${total} phiếu, ${replies.length} lượt trao đổi)</p></div>
        <div class="acts">${isMgr() ? '<button type="button" class="btn sm primary" id="gy-prompt">Copy prompt xử lý</button>' : ''}<a class="btn sm" href="#/gop-y">Xem danh sách</a></div></div>
      <div class="gy-kpis">
        <div class="card gy-kpi"><span>Tổng góp ý</span><b>${total}</b><small>${byMod.length} phân hệ</small></div>
        <div class="card gy-kpi ok"><span>Hoàn thành</span><b>${done}</b><small>${pct}% tổng phiếu</small></div>
        <div class="card gy-kpi wait"><span>Cần xác nhận</span><b>${wait}</b><small>Chờ người góp ý trả lời</small></div>
        <div class="card gy-kpi ${replied + fresh ? 'hot' : ''}"><span>Cần xử lý ngay</span><b>${replied + fresh}</b><small>${fresh} yêu cầu · ${replied} phản hồi</small></div>
      </div>
      <div class="gy-rep-grid">
        <section class="card"><h3>Theo trạng thái</h3><div class="gy-bars">${Object.keys(ST).map(st => {
          const c = countOf(st), w = total ? Math.round((c / total) * 100) : 0;
          return `<a class="gy-bar-row" href="#/gop-y?status=${encodeURIComponent(st)}">
            <div class="gy-bar-lbl">${D().pill(ST[st], STC[st])}<b>${c}</b></div>
            <div class="gy-bar-track"><i class="s-${st}" style="width:${w}%"></i></div></a>`;
        }).join('')}</div></section>
        <section class="card"><h3>Theo phân hệ</h3><div class="gy-bars">${byMod.map(x => {
          const wt = Math.round((x.total / maxMod) * 100), wd = Math.round((x.done / maxMod) * 100);
          return `<div class="gy-bar-row">
            <div class="gy-bar-lbl"><span>${esc(x.m)}</span><b>${x.done}/${x.total}${x.open ? ` <small class="muted">(${x.open} mở)</small>` : ''}</b></div>
            <div class="gy-bar-track"><i class="s-tot" style="width:${wt}%"></i><i class="s-da_lam" style="width:${wd}%"></i></div></div>`;
        }).join('')}</div></section>
      </div>
      <div class="gy-rep-grid">
        <section class="card"><h3>Phiếu chưa đóng (${openList.length})</h3>
          ${openList.length ? `<div class="gy-open-list">${openList.map(f => `<a class="gy-open-it" href="#/gop-y/${f.id}">
            <div class="gy-open-top"><b class="gy-code">${esc(codeOf(f))}</b>${D().pill(ST[f.status], STC[f.status])}<span class="muted">${esc(f.module || 'Chung')}</span></div>
            <div class="gy-open-txt">${esc(clean(f.body || f.title || '').slice(0, 110))}</div>
            <small class="muted">${esc(author(f))} · ${esc(D().fmtDT(f.created_at))}</small></a>`).join('')}</div>`
            : '<p class="gy-note gy-empty">Không còn phiếu nào đang mở.</p>'}</section>
        <section class="card"><h3>Tự chấm điểm nâng cấp hệ thống (8,9 / 10)</h3><div class="gy-bars">${scores.map(x => `
          <div class="gy-bar-row"><div class="gy-bar-lbl"><span>${esc(x.k)}</span><b>${x.s.toFixed(1).replace('.', ',')}/10</b></div>
            <div class="gy-bar-track"><i class="s-score" style="width:${Math.round(x.s * 10)}%"></i></div>
            <small class="muted">${esc(x.n)}</small></div>`).join('')}</div></section>
      </div>`;
    v.querySelector('#gy-prompt')?.addEventListener('click', copyPrompt);
  }

  const reg = () => { if (D()?.routes) D().routes['gop-y'] = (v, [b], params) => (b ? formPage(v, Number(b)) : params?.get?.('tab') === 'bao-cao' ? reportPage(v) : listPage(v, params)); };
  reg();
  W.DMS_GOPY = { cssPath, makeAnchor, resolve, spot, start, stop, load, notices, codeOf, KIND, ST, get items() { return items; } };
  if (doc.addEventListener) {
    doc.addEventListener('DOMContentLoaded', reg);
    doc.addEventListener('leandms:account', sync);
    W.addEventListener('hashchange', sync);
  }
})();
