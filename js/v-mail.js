// Hoạt động (như mail.activity của Odoo), Trao đổi trên chứng từ (mail.thread: tin nhắn, ghi chú, theo dõi thay đổi),
// thông báo cho người theo dõi, biểu tượng Hoạt động / Thông báo trên thanh trên cùng, trang Việc cần làm (onboarding + nhắc việc), Hộp thư
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, S, num, money, fmtDate, fmtDT } = D;

  // ---------- Danh mục ----------
  const SV = {
    todo: '<path d="M4 6.5 6 8.5 9.5 5M4 12.5l2 2 3.5-3.5M12 7h8M12 13h8M12 19h8M4.5 18.5h4" />',
    call: '<path d="M5 4h3l1.6 4-2 1.3a10 10 0 0 0 5.1 5.1L14 12.4l4 1.6v3a2 2 0 0 1-2 2A13 13 0 0 1 3 6a2 2 0 0 1 2-2z" />',
    email: '<rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" />',
    meeting: '<circle cx="9" cy="9" r="3" /><circle cx="17" cy="10" r="2.4" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14.5 18.5a4 4 0 0 1 6.5-2.5" />',
    remind: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" />',
    upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4" />',
    zalo: '<path d="M4 5h16v11H10l-4.5 3.5V16H4z" /><path d="M8 9h8M8 12.5h5" />',
    visit: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" />',
    clock: '<circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" />',
    people: '<circle cx="9" cy="9" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M15.5 6.5a3 3 0 0 1 0 5.5M17.5 14.5a5 5 0 0 1 3 4.5" />',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5" />'
  };
  const svg = (k, cls = '') => `<svg class="mi ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SV[k] || ''}</svg>`;
  D.mailIcon = svg;
  D.ACT = {
    todo: { label: 'Việc cần làm', days: 5 }, call: { label: 'Gọi điện', days: 2 }, zalo: { label: 'Gửi Zalo', days: 1 }, email: { label: 'Gửi email', days: 2 },
    visit: { label: 'Đi thăm khách', days: 3 },
    meeting: { label: 'Gặp mặt', days: 3 }, remind: { label: 'Nhắc nhở', days: 1 }, upload: { label: 'Tải chứng từ', days: 5 }
  };
  D.MODELS = {
    order: { label: 'Đơn bán', href: 'ban-hang/' }, purchase: { label: 'Đơn mua', href: 'mua-hang/' },
    customer: { label: 'Khách hàng', href: 'khach-hang/' }, supplier: { label: 'Nhà cung cấp', href: 'nha-cung-cap/' },
    product: { label: 'Sản phẩm', href: 'san-pham/' }, warranty: { label: 'Bảo hành', href: 'bao-hanh/' }, picking: { label: 'Phiếu kho', href: 'kho/phieu/' }, count: { label: 'Kiểm kê', href: 'kho/kiem-ke/' }
  };
  D.resHref = (m, id) => (m && D.MODELS[m] && id ? '#/' + D.MODELS[m].href + id : '');
  const dayDiff = d => Math.round((new Date(d + 'T00:00:00') - new Date(D.today() + 'T00:00:00')) / 864e5);
  D.actState = a => (a.due_date < D.today() ? 'overdue' : a.due_date === D.today() ? 'today' : 'planned');
  const STATE = { overdue: { label: 'Quá hạn', c: 'var(--bad)' }, today: { label: 'Hôm nay', c: 'var(--warn)' }, planned: { label: 'Sắp tới', c: 'var(--good)' } };
  D.ACT_STATE = STATE;
  D.dueText = a => { const n = dayDiff(a.due_date); return n < 0 ? `Trễ ${-n} ngày` : n === 0 ? 'Hôm nay' : n === 1 ? 'Ngày mai' : `Còn ${n} ngày`; };
  const ago = iso => {
    const s = (Date.now() - new Date(iso)) / 1000;
    return s < 60 ? 'vừa xong' : s < 3600 ? `${Math.floor(s / 60)} phút trước` : s < 86400 ? `${Math.floor(s / 3600)} giờ trước` : s < 7 * 86400 ? `${Math.floor(s / 86400)} ngày trước` : fmtDate(iso.slice(0, 10));
  };
  const avatar = pid => `<span class="avatar sm">${esc(D.initials(D.nameOf(pid) || '?'))}</span>`;
  // Sau khi ghi (gửi tin, xong hoạt động, theo dõi...): tải lại dữ liệu rồi vẽ lại phần liên quan (đã có thanh đồng bộ báo đang tải)
  const after = async (cb) => { await D.loadAll(); D.systray(); if (cb) cb(); else D.route(); };

  // Văn bản: xuống dòng, tô @nhắc tên
  const bodyHtml = t => {
    let h = esc(t || '').replace(/\n/g, '<br>');
    (S.profiles || []).filter(p => p.active).forEach(p => { const k = '@' + esc(p.full_name); h = h.split(k).join(`<span class="mention">${k}</span>`); });
    return h;
  };
  const fmtVal = (f, v) => {
    if (v === '' || v == null) return '(trống)';
    if (['total', 'price'].includes(f)) return money(v);
    if (['order_date', 'expected_date', 'due'].includes(f)) return fmtDate(String(v));
    if (f === 'active') return v === true || v === 'true' ? 'Có' : 'Không';
    if (f === 'tracking') return v === 'lot' ? 'Theo số lô' : 'Không theo lô';
    if (f === 'type') return D.ACT[v]?.label || v;
    if (f === 'status') return D.DOCS.order.STATUS[v]?.label || D.DOCS.purchase.STATUS[v]?.label || D.PICK?.[v]?.label || String(v);
    return String(v);
  };
  const valsHtml = vals => (vals || []).map(x => `<div class="trk">${esc(x.label)}: <span class="muted">${esc(fmtVal(x.f, x.old))}</span> → <b>${esc(fmtVal(x.f, x.new))}</b></div>`).join('');
  // Câu ngắn cho thông báo
  D.notifText = n => {
    if (n.kind === 'tracking') return (n.values || []).map(x => `${x.label}: ${fmtVal(x.f, x.old)} → ${fmtVal(x.f, x.new)}`).join('; ');
    if (n.kind === 'activity') { const t = n.values?.find(x => x.f === 'type')?.new, due = n.values?.find(x => x.f === 'due')?.new; return `Giao cho bạn: ${D.ACT[t]?.label || 'Hoạt động'}${n.body ? ' - ' + n.body : ''}${due ? ` (hạn ${fmtDate(due)})` : ''}`; }
    if (n.kind === 'activity_done') { const v = n.values?.[0]; return `Đã xong: ${D.ACT[v?.label]?.label || ''}${v?.new ? ' - ' + v.new : ''}${n.body ? ` (${n.body})` : ''}`; }
    if (n.kind === 'note') return 'Nhắc bạn: ' + n.body;
    return n.body;
  };
  const KIND = { comment: 'Tin nhắn', note: 'Ghi chú', tracking: 'Thay đổi', activity: 'Được giao việc', activity_done: 'Hoạt động xong' };
  D.NOTIF_KIND = KIND;

  // ---------- Bảng lên lịch / sửa hoạt động ----------
  D.activitySheet = ({ model = null, res_id = null, res_name = '', activity = null, summary = '', onDone, targets = null, type = null } = {}) => {
    const a = activity;
    const users = (S.profiles || []).filter(p => p.active);
    const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return D.ymd(d); };
    const type0 = a?.type || type || 'todo';
    const m = a ? a.model : model, rid = a ? a.res_id : res_id;
    const nm = a ? a.res_name : res_name;
    const canEdit = !a || D.isMgr() || a.user_id === S.me.id || a.created_by === S.me.id;
    D.sheet({
      title: a ? 'Hoạt động' : 'Lên lịch hoạt động',
      sub: targets ? `Tạo cho <b>${targets.length}</b> ${esc(D.MODELS[targets[0]?.model]?.label?.toLowerCase() || 'bản ghi')} đã chọn, mỗi bản ghi 1 hoạt động` : m ? `${esc(D.MODELS[m]?.label || '')}: <b>${esc(nm)}</b>` : 'Việc chung, không gắn chứng từ',
      body: `<div class="act-types" role="radiogroup" aria-label="Loại hoạt động">${Object.entries(D.ACT).map(([k, t]) => `<button type="button" role="radio" data-t="${k}" aria-checked="${k === type0}">${svg(k)}<span>${t.label}</span></button>`).join('')}</div>
        <div class="form-grid">
          <label class="field wide"><span>Nội dung</span><input name="summary" value="${esc(a ? a.summary : summary)}" placeholder="Ví dụ: Gọi khách xác nhận giờ giao" ${canEdit ? '' : 'disabled'}></label>
          <label class="field"><span>Hạn</span><input name="due_date" type="date" value="${esc(a ? a.due_date : plus(D.ACT[type0].days))}" ${canEdit ? '' : 'disabled'}></label>
          <label class="field"><span>Giao cho</span><select name="user_id" ${canEdit ? '' : 'disabled'}>${users.map(u => `<option value="${esc(u.id)}" ${(a ? a.user_id : S.me.id) === u.id ? 'selected' : ''}>${esc(u.full_name)}${u.id === S.me.id ? ' (tôi)' : ''}</option>`).join('')}</select></label>
          <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" ${canEdit ? '' : 'disabled'}>${esc(a?.note || '')}</textarea></label>
          ${a ? `<label class="field wide"><span>Kết quả (ghi vào trao đổi khi đánh dấu xong)</span><textarea name="feedback" rows="2" placeholder="Ví dụ: Khách hẹn chiều mai"></textarea></label>
            <p class="small wide" style="margin:0">Giao bởi ${esc(D.nameOf(a.created_by))} · ${fmtDT(a.created_at)}</p>` : ''}
        </div>`,
      submit: a ? 'Lưu' : 'Lên lịch',
      danger: a && canEdit ? { label: 'Huỷ hoạt động', run: async () => { const ok = await D.attempt(() => D.Store.deleteActivity(a.id), 'Đã huỷ hoạt động'); if (ok) await after(onDone); return ok; } } : null,
      onOpen: form => {
        let type = type0, dueTouched = !!a;
        form.due_date.addEventListener('change', () => { dueTouched = true; });
        $$('.act-types button', form).forEach(b => { b.onclick = () => {
          if (!canEdit) return;
          type = b.dataset.t; $$('.act-types button', form).forEach(x => x.setAttribute('aria-checked', String(x === b)));
          if (!dueTouched) form.due_date.value = plus(D.ACT[type].days);
        }; });
        form._type = () => type;
        if (a && canEdit) {
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'btn tint'; btn.innerHTML = `${svg('check')} Đánh dấu xong`;
          btn.onclick = async () => { const ok = await D.attempt(() => D.Store.doneActivity(a.id, form.feedback.value.trim()), 'Đã xong hoạt động'); if (ok) { $('#modal').innerHTML = ''; await after(onDone); } };
          $('.foot', form).insertBefore(btn, $('button[type=submit]', form));
        }
        if (!canEdit) $('button[type=submit]', form)?.remove();
      },
      onSubmit: async form => {
        const row = { id: a?.id, model: m, res_id: rid, type: form._type(), summary: form.summary.value.trim(), due_date: form.due_date.value, user_id: form.user_id.value, note: form.note.value.trim() };
        if (!row.summary) row.summary = D.ACT[row.type].label;
        if (targets) { await D.bulkRun(targets, t => D.Store.saveActivity({ ...row, model: t.model, res_id: t.res_id }), 'Đã lên lịch'); await after(onDone); return true; }
        const ok = await D.attempt(() => D.Store.saveActivity(row), a ? 'Đã lưu hoạt động' : `Đã lên lịch cho ${D.nameOf(row.user_id)}`);
        if (ok) await after(onDone);
        return !!ok;
      }
    });
  };
  // Đánh dấu xong nhanh (hỏi kết quả ngắn)
  D.quickDone = (a, onDone) => D.sheet({
    title: 'Đánh dấu xong', sub: `${esc(D.ACT[a.type]?.label || '')}: <b>${esc(a.summary)}</b>`,
    body: '<label class="field"><span>Kết quả (không bắt buộc)</span><textarea name="fb" rows="3" placeholder="Ví dụ: Khách đồng ý, giao thứ Bảy"></textarea></label>',
    submit: 'Xong',
    onSubmit: async form => { const ok = await D.attempt(() => D.Store.doneActivity(a.id, form.fb.value.trim()), 'Đã xong hoạt động'); if (ok) await after(onDone); return !!ok; }
  });

  const actRow = (a, opts = {}) => {
    const st = D.actState(a);
    return `<div class="act-row st-${st}" data-aid="${a.id}">
      <span class="act-ic" style="--c:${STATE[st].c}">${svg(a.type)}</span>
      <span class="act-main"><b>${esc(a.summary || D.ACT[a.type]?.label)}</b>
        <span class="small">${esc(D.ACT[a.type]?.label || '')} · <span style="color:${STATE[st].c};font-weight:600">${D.dueText(a)}</span>${opts.showRes && a.model ? ` · <a href="${D.resHref(a.model, a.res_id)}">${esc(a.res_name)}</a>` : opts.showRes ? ' · Việc chung' : ''}${opts.showUser !== false ? ` · ${esc(D.nameOf(a.user_id))}` : ''}</span>
        ${a.note ? `<span class="small act-note">${esc(a.note)}</span>` : ''}</span>
      <span class="act-btns"><button type="button" class="btn sm tint" data-adone="${a.id}">${svg('check')} Xong</button><button type="button" class="icon-btn" data-aedit="${a.id}" aria-label="Sửa">⋯</button></span></div>`;
  };
  const bindActs = (root, onDone) => {
    $$('[data-adone]', root).forEach(b => { b.onclick = e => { e.preventDefault(); e.stopPropagation(); const a = S.activities.find(x => x.id === +b.dataset.adone); if (a) D.quickDone(a, onDone); }; });
    $$('[data-aedit]', root).forEach(b => { b.onclick = e => { e.preventDefault(); e.stopPropagation(); const a = S.activities.find(x => x.id === +b.dataset.aedit); if (a) D.activitySheet({ activity: a, onDone }); }; });
  };

  // ---------- Bản 9.0: tab Hoạt động riêng: lên lịch nhanh theo loại, việc đang mở, timeline việc đã làm ----------
  D.activityTab = (host, model, res_id, res_name = '') => {
    const draw = () => {
      const open = (S.activities || []).filter(a => a.model === model && a.res_id === res_id).sort((a, b) => a.due_date.localeCompare(b.due_date));
      const done = (S.messages || []).filter(m => m.model === model && m.res_id === res_id && m.kind === 'activity_done').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const cnt = st => open.filter(a => D.actState(a) === st).length;
      let last = '';
      const dayLabel = d => (d === D.today() ? 'Hôm nay' : d === D.ymd(new Date(Date.now() - 864e5)) ? 'Hôm qua' : fmtDate(d));
      host.innerHTML = `<div class="act-tab">
        <div class="act-quick" role="group" aria-label="Lên lịch hoạt động">${Object.entries(D.ACT).map(([k, t]) => `<button type="button" class="btn sm" data-qt="${k}">${svg(k)} ${esc(t.label)}</button>`).join('')}</div>
        <h3>Đang mở <span class="c">${open.length}</span>${open.length ? ` <span class="small">${cnt('overdue') ? `<b style="color:var(--bad)">${cnt('overdue')} quá hạn</b> · ` : ''}${cnt('today')} hôm nay · ${cnt('planned')} sắp tới</span>` : ''}</h3>
        ${open.length ? `<div class="chat-acts">${open.map(a => actRow(a)).join('')}</div>` : '<p class="muted">Không có hoạt động đang mở. Bấm 1 loại ở trên để lên lịch.</p>'}
        <h3>Đã làm <span class="c">${done.length}</span></h3>
        <div class="chat-tl">${done.map(m => { const day = String(m.created_at).slice(0, 10), sep = day !== last ? `<div class="tl-day"><span>${dayLabel(day)}</span></div>` : ''; last = day; const v = m.values?.[0] || {};
          return `${sep}<div class="tl-it">${avatar(m.author_id)}<div class="tl-c"><div class="tl-h"><b>${esc(D.nameOf(m.author_id) || 'Hệ thống')}</b><span class="small">${fmtDT(m.created_at)}</span><span class="tag">${esc(D.ACT[v.label]?.label || 'Hoạt động')}</span></div><div class="trk">${svg('check', 'ok')} ${esc(v.new || '')}</div>${m.body ? `<div class="msg-b">${bodyHtml(m.body)}</div>` : ''}</div></div>`; }).join('') || '<p class="muted">Chưa có hoạt động nào xong.</p>'}</div></div>`;
      $$('[data-qt]', host).forEach(b => { b.onclick = () => D.activitySheet({ model, res_id, res_name, type: b.dataset.qt, onDone: draw }); });
      bindActs(host, draw);
    };
    draw();
    return draw;
  };

  // ---------- Trao đổi (chatter) ----------
  const HIST = { tao: 'Tạo chứng từ', sua: 'Cập nhật chứng từ' };
  D.chatter = (host, model, res_id, res_name = '', opts = {}) => {
    // Bản 9.0: ô ghi chú nội bộ mở sẵn; ghi chú chỉ lưu lại, không gửi tin cho ai
    let mode = 'note', hist = null;
    const isDoc = model === 'order' || model === 'purchase';
    const load = async () => { if (isDoc && hist === null) { try { hist = await D.Store.history(model, res_id); } catch (_) { hist = []; } } };
    const draw = async () => {
      // Lịch sử chứng từ lấy riêng từ máy chủ: không bắt khung chờ, vẽ ngay rồi vẽ lại khi có lịch sử
      if (isDoc && hist === null && !draw.wait) { draw.wait = true; load().then(() => { draw.wait = false; if (host.isConnected) draw(); }); }
      const acts = (S.activities || []).filter(a => a.model === model && a.res_id === res_id).sort((a, b) => a.due_date.localeCompare(b.due_date));
      const fol = (S.followers || []).filter(f => f.model === model && f.res_id === res_id).map(f => f.profile_id);
      const mine = fol.includes(S.me.id);
      const msgs = (S.messages || []).filter(m => m.model === model && m.res_id === res_id);
      const trkTimes = msgs.filter(m => m.kind === 'tracking').map(m => +new Date(m.created_at));
      const stTimes = msgs.filter(m => m.kind === 'tracking' && (m.values || []).some(x => x.f === 'status')).map(m => +new Date(m.created_at));
      const items = [
        ...msgs.map(m => ({ at: m.created_at, by: m.author_id, m })),
        ...(hist || []).filter(h => !((h.action === 'sua' && trkTimes.some(t => Math.abs(t - new Date(h.changed_at)) < 3000)) || (h.action === 'doi_trang_thai' && stTimes.some(t => Math.abs(t - new Date(h.changed_at)) < 3000)))).map(h => ({ at: h.changed_at, by: h.changed_by, h }))
      ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
      let lastDay = '';
      const dayLabel = d => (d === D.today() ? 'Hôm nay' : d === D.ymd(new Date(Date.now() - 864e5)) ? 'Hôm qua' : fmtDate(d));
      const DOC = D.DOCS[model];
      const line = it => {
        const day = String(it.at).slice(0, 10);
        const sep = day !== lastDay ? `<div class="tl-day"><span>${dayLabel(day)}</span></div>` : '';
        lastDay = day;
        let inner;
        if (it.m) {
          const m = it.m;
          inner = m.kind === 'tracking' ? valsHtml(m.values)
            : m.kind === 'activity_done' ? `<div class="trk">${svg('check', 'ok')} Hoàn thành <b>${esc(D.ACT[m.values?.[0]?.label]?.label || 'hoạt động')}</b>: ${esc(m.values?.[0]?.new || '')}</div>${m.body ? `<div class="msg-b">${bodyHtml(m.body)}</div>` : ''}`
              : `<div class="msg-b ${m.kind === 'note' ? 'note' : ''}">${bodyHtml(m.body)}</div>`;
        } else {
          const h = it.h;
          inner = h.action === 'doi_trang_thai' ? `<div class="trk">Trạng thái: <span class="muted">${esc(DOC?.STATUS[h.from_status]?.label || h.from_status || '')}</span> → <b>${esc(DOC?.STATUS[h.to_status]?.label || h.to_status)}</b></div>` : `<div class="trk">${HIST[h.action] || h.action}</div>`;
        }
        return `${sep}<div class="tl-it">${avatar(it.by)}<div class="tl-c"><div class="tl-h"><b>${esc(D.nameOf(it.by) || 'Hệ thống')}</b><span class="small">${fmtDT(it.at)}</span>${it.m?.kind === 'note' ? '<span class="tag">Ghi chú</span>' : ''}</div>${inner}</div></div>`;
      };
      const users = (S.profiles || []).filter(p => p.active);
      host.innerHTML = `<div class="chat">
        <div class="chat-bar">
          <b class="chat-t">Ghi chú nội bộ</b>
          ${opts.noActs ? '' : `<button type="button" class="btn sm" data-newact>${svg('clock')} Lên lịch hoạt động</button>`}
          <span class="chat-fol">
            <button type="button" class="btn sm ${mine ? 'tint' : ''}" data-fol title="${mine ? 'Bỏ theo dõi: không nhận thông báo thay đổi của chứng từ này' : 'Theo dõi: nhận thông báo khi chứng từ thay đổi'}">${mine ? 'Đang theo dõi' : 'Theo dõi'}</button>
            <button type="button" class="btn sm" data-fols aria-expanded="false" title="Người theo dõi">${svg('people')} ${fol.length}</button>
            <div class="fol-pop" hidden>
              <h4>Người theo dõi</h4>
              ${fol.map(pid => `<div class="fol-it">${avatar(pid)}<span>${esc(D.nameOf(pid))}</span>${D.isMgr() || pid === S.me.id ? `<button type="button" class="sp-x" data-unf="${esc(pid)}" aria-label="Bỏ ${esc(D.nameOf(pid))}">×</button>` : ''}</div>`).join('') || '<p class="small">Chưa có ai.</p>'}
              ${D.isMgr() ? `<select data-addf aria-label="Thêm người theo dõi"><option value="">+ Thêm người theo dõi</option>${users.filter(u => !fol.includes(u.id)).map(u => `<option value="${esc(u.id)}">${esc(u.full_name)}</option>`).join('')}</select>` : ''}
            </div>
          </span>
        </div>
        <div class="composer note">
          <div class="cmp-wrap"><textarea rows="3" placeholder="Ghi lại thông tin nội bộ, vd khách hẹn tuần sau lấy thêm hàng" aria-label="Ghi chú nội bộ"></textarea><div class="ment" hidden></div></div>
          <div class="cmp-foot"><span class="small">Chỉ lưu nội bộ, không gửi tin cho ai.</span><button type="button" class="btn sm primary" data-send>Lưu ghi chú</button></div></div>
        ${acts.length && !opts.noActs ? `<div class="chat-acts"><h4>Hoạt động đã lên lịch <span class="c">${acts.length}</span></h4>${acts.map(a => actRow(a)).join('')}</div>` : ''}
        <div class="chat-tl">${items.map(line).join('') || '<p class="muted">Chưa có trao đổi nào.</p>'}</div>
      </div>`;
      // Sự kiện
      const na = $('[data-newact]', host); if (na) na.onclick = () => D.activitySheet({ model, res_id, res_name: res_name || resNameOf(model, res_id), onDone: draw });
      $('[data-fol]', host).onclick = async () => { if (await D.attempt(() => D.Store.follow(model, res_id, !mine), mine ? 'Đã bỏ theo dõi' : 'Đã theo dõi')) after(draw); };
      const pop = $('.fol-pop', host), fb = $('[data-fols]', host);
      fb.onclick = e => {
        e.stopPropagation(); pop.hidden = !pop.hidden; fb.setAttribute('aria-expanded', String(!pop.hidden));
        // Góp ý anh Hai 06/12: trên điện thoại khung tràn mép trái. Mở ra mà lọt khỏi màn thì neo trái nút
        pop.style.left = pop.style.right = '';
        if (!pop.hidden && pop.getBoundingClientRect().left < 8) { pop.style.left = '0'; pop.style.right = 'auto'; }
      };
      pop.addEventListener('click', e => e.stopPropagation());
      $$('[data-unf]', host).forEach(b => { b.onclick = async () => { if (await D.attempt(() => D.Store.follow(model, res_id, false, b.dataset.unf))) after(draw); }; });
      const af = $('[data-addf]', host); if (af) af.onchange = async () => { if (af.value && await D.attempt(() => D.Store.follow(model, res_id, true, af.value), 'Đã thêm người theo dõi')) after(draw); };
      bindActs(host, draw);
      const ta = $('.composer textarea', host);
      if (ta) {
        const ment = $('.ment', host);
        const sugg = () => {
          const pre = ta.value.slice(0, ta.selectionStart), mt = pre.match(/@([^\s@]*)$/);
          if (!mt) { ment.hidden = true; return; }
          const list = users.filter(u => D.match(mt[1], u.full_name)).slice(0, 6);
          if (!list.length) { ment.hidden = true; return; }
          ment.innerHTML = list.map(u => `<button type="button" data-mn="${esc(u.full_name)}">${avatar(u.id)} ${esc(u.full_name)}</button>`).join('');
          ment.hidden = false;
          $$('[data-mn]', ment).forEach(b => { b.onmousedown = e => { e.preventDefault(); const pos = ta.selectionStart; const before = ta.value.slice(0, pos).replace(/@([^\s@]*)$/, '@' + b.dataset.mn + ' '); ta.value = before + ta.value.slice(pos); ta.setSelectionRange(before.length, before.length); ment.hidden = true; ta.focus(); }; });
        };
        ta.addEventListener('input', sugg);
        ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('[data-send]', host).click(); } if (e.key === 'Escape') ment.hidden = true; });
        $('[data-send]', host).onclick = async e => {
          const body = ta.value.trim(); if (!body) return D.toast('Nhập nội dung', 'bad');
          e.target.disabled = true;
          const ok = await D.attempt(() => D.Store.postMessage({ model, res_id, kind: mode, body }), mode === 'note' ? 'Đã lưu ghi chú' : 'Đã gửi');
          e.target.disabled = false;
          if (ok) after(draw);
        };
      }
    };
    if (!D._folClose) { document.addEventListener('click', () => $$('.fol-pop').forEach(p => { p.hidden = true; })); D._folClose = true; }
    // Gõ tin nhắn không tính là sửa form chứng từ bên ngoài
    ['input', 'change', 'keydown'].forEach(ev => host.addEventListener(ev, e => { if (ev !== 'keydown' || e.key === 'Enter') e.stopPropagation(); }));
    draw();
    return { refresh: draw };
  };
  const resNameOf = (m, id) => {
    const t = { order: 'orders', purchase: 'purchases', customer: 'customers', supplier: 'suppliers', product: 'products', picking: 'pickings', count: 'counts' }[m];
    const r = (S[t] || []).find(x => x.id === id);
    return !r ? '' : r.partner_name ? `${r.code} · ${r.partner_name}` : r.sku ? `[${r.sku}] ${r.name}` : r.code || r.name || '';
  };

  // ---------- Biểu tượng trên thanh trên cùng ----------
  D.systray = () => {
    const box = $('.systray'); if (!box || !S.me) return;
    const my = (S.activities || []).filter(a => a.user_id === S.me.id);
    const due = my.filter(a => D.actState(a) !== 'planned').length;
    const notifs = (S.notifications || []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
    const unread = notifs.filter(n => !n.read).length;
    const wasOpen = $('.st-w.open', box)?.dataset.k;
    box.innerHTML = `<div class="st-w" data-k="act"><button type="button" class="st-btn" aria-label="Hoạt động của tôi${due ? `: ${due} cần làm` : ''}" title="Hoạt động của tôi">${svg('clock')}${due ? `<span class="st-n">${due}</span>` : ''}</button><div class="st-pop"></div></div>
      <div class="st-w" data-k="bell"><button type="button" class="st-btn" aria-label="Thông báo${unread ? `: ${unread} chưa đọc` : ''}" title="Thông báo">${svg('bell')}${unread ? `<span class="st-n">${unread}</span>` : ''}</button><div class="st-pop"></div></div>`;
    const drawAct = pop => {
      const byModel = {};
      my.forEach(a => { const k = a.model || '_'; const st = D.actState(a); (byModel[k] ||= { overdue: 0, today: 0, planned: 0 })[st] += 1; });
      const top = my.slice().sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6);
      pop.innerHTML = `<div class="st-head"><b>Hoạt động của tôi</b><button type="button" class="btn sm tint" data-stnew>+ Mới</button></div>
        ${Object.keys(byModel).length ? `<div class="st-groups">${Object.entries(byModel).map(([k, c]) => `<a class="st-g" href="#/hoat-dong?model=${k}"><span>${esc(k === '_' ? 'Việc chung' : D.MODELS[k]?.label || k)}</span><span class="st-c">${c.overdue ? `<i style="--c:var(--bad)">${c.overdue} quá hạn</i>` : ''}${c.today ? `<i style="--c:var(--warn)">${c.today} hôm nay</i>` : ''}${c.planned ? `<i style="--c:var(--good)">${c.planned} sắp tới</i>` : ''}</span></a>`).join('')}</div>
          <div class="st-list">${top.map(a => actRow(a, { showRes: true, showUser: false })).join('')}</div>` : '<p class="st-empty">Không có hoạt động nào. Thảnh thơi!</p>'}
        <a class="st-foot" href="#/hoat-dong">Xem tất cả hoạt động</a>`;
      $('[data-stnew]', pop).onclick = () => { close(); D.activitySheet({}); };
      bindActs(pop, () => { D.systray(); if (location.hash.includes('hoat-dong') || location.hash.includes('viec')) D.route(); });
    };
    const drawBell = pop => {
      pop.innerHTML = `<div class="st-head"><b>Thông báo</b>${unread ? '<button type="button" class="linkbtn" data-allread>Đánh dấu đã đọc hết</button>' : ''}</div>
        <div class="st-notifs">${notifs.slice(0, 10).map(n => `<a class="nt ${n.read ? '' : 'unread'}" href="${D.resHref(n.model, n.res_id) || '#/hop-thu'}" data-nid="${n.id}">${avatar(n.author_id)}<span class="nt-c"><span class="nt-h"><b>${esc(n.res_name || 'Việc chung')}</b><span class="small">${ago(n.created_at)}</span></span><span class="nt-t">${esc(D.nameOf(n.author_id))}: ${esc(D.notifText(n))}</span></span></a>`).join('') || '<p class="st-empty">Chưa có thông báo.</p>'}</div>
        <a class="st-foot" href="#/hop-thu">Mở hộp thư</a>`;
      const ar = $('[data-allread]', pop); if (ar) ar.onclick = async e => { e.stopPropagation(); await D.Store.markRead(null); after(() => { D.systray(); }); };
      $$('[data-nid]', pop).forEach(x => { x.addEventListener('click', () => { const id = +x.dataset.nid; D.Store.markRead([id]).then(() => after(() => {})); }); });
    };
    const close = () => $$('.st-w', box).forEach(w => w.classList.remove('open'));
    $$('.st-w', box).forEach(w => {
      const pop = $('.st-pop', w);
      $('.st-btn', w).onclick = e => {
        e.stopPropagation();
        const open = !w.classList.contains('open');
        close(); $$('.dd.open').forEach(x => x.classList.remove('open'));
        if (open) { w.classList.add('open'); (w.dataset.k === 'act' ? drawAct : drawBell)(pop); }
      };
      pop.addEventListener('click', e => { if (!e.target.closest('a')) e.stopPropagation(); else close(); });
      if (wasOpen === w.dataset.k) { w.classList.add('open'); (w.dataset.k === 'act' ? drawAct : drawBell)(pop); }
    });
    if (!D._stClose) { document.addEventListener('click', () => $$('.systray .st-w').forEach(w => w.classList.remove('open'))); D._stClose = true; }
  };

  // ---------- Trang Việc cần làm: thiết lập ban đầu + nhắc việc + hoạt động của tôi + tin mới ----------
  const onbKey = () => 'leandms-onb-hide-' + S.me.id;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* bỏ qua */ } };
  D.onboardingSteps = () => {
    const mgr = D.isMgr();
    return [
      { k: 'sp', t: 'Thêm sản phẩm', d: 'Tên, mã, đơn vị, giá bán. Giá vốn tự tính khi nhập kho.', done: S.products.length > 0, href: '#/san-pham/moi', mgr: true },
      { k: 'vt', t: 'Khai báo vị trí kho', d: 'Khu, kệ, cửa hàng để biết hàng nằm ở đâu.', done: S.locations.length > 1, href: '#/kho/vi-tri', mgr: true },
      { k: 'ton', t: 'Nhập tồn đầu kỳ', d: 'Lập phiếu nhập khác cho số hàng đang có trước khi dùng app.', done: S.pickings.some(p => p.type === 'nhap' && !p.src_type && p.status === 'hoan_tat'), href: '#/kho/phieu/moi?type=nhap', mgr: true },
      { k: 'kh', t: 'Thêm khách hàng', d: 'Hoặc gõ tên khách ngay trong báo giá, app tự lưu.', done: S.customers.length > 0, href: '#/khach-hang/moi' },
      { k: 'ncc', t: 'Thêm nhà cung cấp', d: 'Để lập đơn mua và theo dõi công nợ phải trả.', done: S.suppliers.length > 0, href: '#/nha-cung-cap/moi' },
      { k: 'bg', t: 'Tạo báo giá đầu tiên', d: 'Xác nhận báo giá sẽ tự sinh phiếu xuất kho.', done: S.orders.some(o => o.created_by === S.me.id) || (mgr && S.orders.length > 0), href: '#/ban-hang/moi' },
      { k: 'ck', t: 'Đặt chính sách chiết khấu', d: 'Hạn mức nhân viên được tự giảm và các mức giảm theo khách, sản phẩm.', done: S.discount_rules.length > 0, href: '#/chiet-khau', mgr: true },
      { k: 'hh', t: 'Đặt chính sách hoa hồng', d: 'Tỷ lệ ăn chia cho nhân viên và cộng tác viên.', done: S.commission_plans.length > 0, href: '#/hoa-hong/chinh-sach', mgr: true },
      { k: 'tv', t: 'Mời thành viên', d: 'Tạo tài khoản cho anh em, chọn vai trò Quản lý hoặc Nhân viên.', done: S.profiles.length > 1, href: '#/thanh-vien', mgr: true },
      { k: 'act', t: 'Lên lịch hoạt động đầu tiên', d: 'Giao việc cho mình hoặc người khác, có hạn và nhắc tự động.', done: (S.activities || []).some(a => a.created_by === S.me.id) || (S.messages || []).some(m => m.kind === 'activity_done' && m.author_id === S.me.id), act: true },
    ].filter(s => mgr || !s.mgr);
  };
  // Nhắc việc tự tính từ dữ liệu (như các ô "To Confirm / To Deliver" của Odoo)
  D.reminders = () => {
    const mgr = D.isMgr();
    const t = new Date(); const prevEnd = D.ymd(new Date(t.getFullYear(), t.getMonth(), 0));
    const mineOr = o => mgr || o.created_by === S.me.id;
    const eligible = mgr ? (S.commissions || []).filter(l => { const o = S.orders.find(x => x.id === l.doc_id); return o && !l.payment_id && D.commStatus(l, o) === 'du_dieu_kien'; }) : [];
    return [
      { k: 'bg', n: S.orders.filter(o => o.status === 'moi' && mineOr(o)).length, t: 'báo giá chờ xác nhận', href: '#/ban-hang?status=moi', c: 'var(--series-1)', act: 'Gọi khách chốt báo giá' },
      { k: 'pk', n: S.pickings.filter(k => k.status === 'san_sang').length, t: 'phiếu kho chờ xử lý', href: '#/kho/phieu-xuat', c: 'var(--series-2)', act: 'Xử lý phiếu kho đang chờ' },
      { k: 'kk', n: S.counts.filter(c => c.status === 'nhap').length, t: 'phiếu kiểm kê chưa áp dụng', href: '#/kho/kiem-ke', c: 'var(--series-2)', act: 'Hoàn tất kiểm kê' },
      { k: 'mh', n: S.purchases.filter(o => o.status === 'da_dat' && o.expected_date && o.expected_date < D.today()).length, t: 'đơn mua trễ hẹn nhận hàng', href: '#/mua-hang', c: 'var(--warn)', act: 'Hỏi NCC lịch giao hàng' },
      { k: 'no', n: Object.values(D.calc.ledger('customer')).filter(r => r.aging[1] + r.aging[2] + r.aging[3] > 0).length, t: 'khách nợ quá 30 ngày', href: '#/cong-no', c: 'var(--bad)', act: 'Nhắc khách thanh toán công nợ' },
      { k: 'ton', n: S.products.filter(p => p.active && D.calc.qty(p.id) <= Number(p.min_qty || 0)).length, t: 'sản phẩm dưới tồn tối thiểu', href: '#/san-pham', c: 'var(--warn)', act: 'Đặt thêm hàng sắp hết' },
      ...(mgr ? [
        { k: 'hh', n: eligible.length, t: 'dòng hoa hồng đủ điều kiện chưa chi', href: '#/hoa-hong', c: 'var(--series-3)', act: 'Chi hoa hồng kỳ này' },
      ] : [])
    ];
  };

  function todo(v) {
    const steps = D.onboardingSteps(), doneN = steps.filter(s => s.done).length;
    const hide = lsGet(onbKey()) === '1';
    const my = (S.activities || []).filter(a => a.user_id === S.me.id).sort((a, b) => a.due_date.localeCompare(b.due_date));
    const groups = [['overdue', 'Quá hạn'], ['today', 'Hôm nay'], ['planned', 'Sắp tới']].map(([k, t]) => ({ k, t, l: my.filter(a => D.actState(a) === k) }));
    const rem = D.reminders().filter(r => r.n > 0);
    const notifs = (S.notifications || []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);
    const h = new Date().getHours();
    v.innerHTML = `<div class="page-head"><div><h1>${h < 11 ? 'Chào buổi sáng' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'}, ${esc(S.me.full_name)}</h1><p class="sub">${fmtDate(D.today())} · ${groups[0].l.length + groups[1].l.length} hoạt động cần làm hôm nay · ${rem.length} nhắc việc</p></div>
        <div class="acts"><button type="button" class="btn primary" id="newact">+ Hoạt động</button></div></div>
      ${hide ? '' : `<section class="card onb">
        <div class="onb-head"><div><h2>${doneN === steps.length ? 'Đã thiết lập xong LeanDMS' : 'Bắt đầu với LeanDMS'}</h2><p class="small">${doneN}/${steps.length} bước. Làm lần lượt để app chạy đúng số liệu từ ngày đầu.</p></div>
          <button type="button" class="btn sm" id="onbhide">Ẩn hướng dẫn</button></div>
        <div class="onb-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${doneN}"><i style="width:${Math.round(doneN / steps.length * 100)}%"></i></div>
        <ol class="onb-steps">${steps.map((s, i) => `<li class="${s.done ? 'done' : ''}"><span class="onb-n">${s.done ? svg('check') : i + 1}</span><span class="onb-t"><b>${esc(s.t)}</b><span class="small">${esc(s.d)}</span></span>
          ${s.done ? '<span class="small onb-ok">Đã xong</span>' : s.act ? '<button type="button" class="btn sm tint" data-onbact>Làm ngay</button>' : `<a class="btn sm tint" href="${s.href}">Làm ngay</a>`}</li>`).join('')}</ol>
      </section>`}
      <div class="todo-grid">
        <section class="card"><div class="card-head"><h2>Nhắc việc</h2><span class="small">Tự tính từ dữ liệu</span></div>
          ${rem.length ? `<div class="rem-list">${rem.map(r => `<div class="rem"><span class="rem-n" style="--c:${r.c}">${num(r.n)}</span><a href="${r.href}" class="rem-t">${esc(r.t)}</a><button type="button" class="btn sm" data-remact="${esc(r.act)}" title="Lên lịch hoạt động cho việc này">${svg('clock')} Giao việc</button></div>`).join('')}</div>` : D.empty('Không có việc tồn đọng', 'Mọi thứ đang gọn gàng.')}
        </section>
        <section class="card"><div class="card-head"><h2>Hoạt động của tôi</h2><a class="small" href="#/hoat-dong">Xem tất cả</a></div>
          ${my.length ? groups.filter(g => g.l.length).map(g => `<h4 class="act-gh" style="--c:${STATE[g.k].c}">${g.t} <span class="c">${g.l.length}</span></h4>${g.l.slice(0, 8).map(a => actRow(a, { showRes: true, showUser: false })).join('')}`).join('') : D.empty('Chưa có hoạt động', 'Bấm "+ Hoạt động" để giao việc.')}
        </section>
      </div>
      <section class="card" style="margin-top:16px"><div class="card-head"><h2>Tin mới cho bạn</h2><a class="small" href="#/hop-thu">Mở hộp thư</a></div>
        ${notifs.length ? `<div class="st-notifs flat">${notifs.map(n => `<a class="nt ${n.read ? '' : 'unread'}" href="${D.resHref(n.model, n.res_id) || '#/hop-thu'}" data-nid="${n.id}">${avatar(n.author_id)}<span class="nt-c"><span class="nt-h"><b>${esc(n.res_name || 'Việc chung')}</b><span class="small">${ago(n.created_at)}</span></span><span class="nt-t">${esc(D.nameOf(n.author_id))}: ${esc(D.notifText(n))}</span></span></a>`).join('')}</div>` : D.empty('Chưa có tin mới')}
      </section>`;
    $('#newact', v).onclick = () => D.activitySheet({});
    const oh = $('#onbhide', v); if (oh) oh.onclick = () => { lsSet(onbKey(), '1'); D.toast('Đã ẩn. Mở lại ở Cài đặt > Tài khoản hoặc cuối trang này.', 'good'); D.route(); };
    const oa = $('[data-onbact]', v); if (oa) oa.onclick = () => D.activitySheet({});
    $$('[data-remact]', v).forEach(b => { b.onclick = () => D.activitySheet({ summary: b.dataset.remact }); });
    $$('[data-nid]', v).forEach(x => { x.addEventListener('click', () => { D.Store.markRead([+x.dataset.nid]).then(() => after(() => {})); }); });
    bindActs(v);
    if (hide) v.insertAdjacentHTML('beforeend', '<p class="small" style="margin-top:14px"><button type="button" class="linkbtn" id="onbshow">Hiện lại hướng dẫn bắt đầu</button></p>');
    const os = $('#onbshow', v); if (os) os.onclick = () => { lsSet(onbKey(), null); D.route(); };
  }

  // ---------- Danh sách hoạt động ----------
  function activities(v, params) {
    D.nav = 'hoat-dong';
    v.innerHTML = '<div class="page-head"><div><h1>Hoạt động</h1><p class="sub">Việc được lên lịch trên chứng từ hoặc việc chung: có loại, hạn, người làm. Đánh dấu xong thì ghi vào trao đổi của chứng từ và báo người giao.</p></div></div><div id="lv"></div>';
    const mdl = params.get('model');
    const modelFilters = [...Object.entries(D.MODELS).map(([k, m]) => ({ key: 'm:' + k, group: 'Đối tượng', label: m.label, fn: a => a.model === k })), { key: 'm:_', group: 'Đối tượng', label: 'Việc chung', fn: a => !a.model }];
    D.listView($('#lv', v), {
      key: 'activities', title: 'Hoạt động',
      actions: '<button type="button" class="btn primary" data-newact>+ Tạo mới</button>',
      rows: () => S.activities || [],
      defaultOrder: (a, b) => a.due_date.localeCompare(b.due_date),
      defaultFilters: ['mine'],
      init: st => { if (mdl) { st.filters = ['mine', 'm:' + mdl]; } },
      onRow: a => D.activitySheet({ activity: a }),
      bulk: [
        { label: 'Đánh dấu xong', run: rs => D.bulkRun(rs, a => D.Store.doneActivity(a.id, ''), 'Đã xong') },
        { label: 'Dời hạn', run: rs => { D.sheet({ title: `Dời hạn ${rs.length} hoạt động`, body: `<label class="field"><span>Hạn mới</span><input name="d" type="date" value="${D.ymd(new Date(Date.now() + 864e5))}"></label>`, submit: 'Dời hạn',
          onSubmit: async f => { if (!f.d.value) return false; await D.bulkRun(rs, a => D.Store.saveActivity({ ...a, due_date: f.d.value }), 'Đã dời hạn'); await after(); return true; } }); return 'keep'; } },
        { label: 'Giao cho', run: rs => { D.sheet({ title: `Giao ${rs.length} hoạt động cho`, body: `<label class="field"><span>Người làm</span><select name="u">${(S.profiles || []).filter(p => p.active).map(p => `<option value="${esc(p.id)}">${esc(p.full_name)}</option>`).join('')}</select></label>`, submit: 'Giao việc',
          onSubmit: async f => { await D.bulkRun(rs, a => D.Store.saveActivity({ ...a, user_id: f.u.value }), 'Đã giao lại'); await after(); return true; } }); return 'keep'; } },
        { label: 'Huỷ', danger: true, confirm: rs => [`Huỷ ${rs.length} hoạt động?`, 'Hoạt động bị xoá, không ghi vào trao đổi.', 'Huỷ hoạt động'], run: rs => D.bulkRun(rs, a => D.Store.deleteActivity(a.id), 'Đã huỷ') }
      ],
      rowClass: a => 'st-' + D.actState(a),
      columns: [
        { key: 'due', label: 'Hạn', get: a => a.due_date, render: a => `<span class="due-cell" style="--c:${STATE[D.actState(a)].c}"><i></i>${fmtDate(a.due_date)} <small>${D.dueText(a)}</small></span>`, required: true },
        { key: 'type', label: 'Loại', get: a => D.ACT[a.type]?.label, render: a => `<span class="type-cell">${svg(a.type)} ${esc(D.ACT[a.type]?.label || '')}</span>` },
        { key: 'summary', label: 'Nội dung', get: a => a.summary, render: a => `<b>${esc(a.summary)}</b>`, cls: 'clip' },
        { key: 'res', label: 'Chứng từ', get: a => a.res_name || 'Việc chung', render: a => (a.model ? `<a href="${D.resHref(a.model, a.res_id)}">${esc(a.res_name)}</a>` : '<span class="muted">Việc chung</span>') },
        { key: 'model', label: 'Loại chứng từ', get: a => (a.model ? D.MODELS[a.model]?.label : 'Việc chung'), optional: 'hide' },
        { key: 'user', label: 'Người làm', get: a => D.nameOf(a.user_id) },
        { key: 'by', label: 'Người giao', get: a => D.nameOf(a.created_by), optional: 'hide' },
        { key: 'state', label: 'Tình trạng', get: a => STATE[D.actState(a)].label, render: a => D.pill(STATE[D.actState(a)].label, STATE[D.actState(a)].c) },
        { key: 'note', label: 'Ghi chú', get: a => a.note, optional: 'hide', cls: 'clip' },
        { key: 'done', label: '', get: () => '', render: a => `<button type="button" class="btn sm tint" data-adone="${a.id}">${svg('check')} Xong</button>` }
      ],
      staff: { of: a => a.user_id, group: 'Người' },
      searchFields: [{ key: 'summary', label: 'Nội dung', get: a => a.summary + ' ' + a.note }, { key: 'res', label: 'Chứng từ', get: a => a.res_name }, { key: 'user', label: 'Người làm', get: a => D.nameOf(a.user_id) }],
      filters: [
        { key: 'mine', group: 'Người', label: 'Hoạt động của tôi', fn: a => a.user_id === S.me.id },
        { key: 'gave', group: 'Người', label: 'Tôi giao cho người khác', fn: a => a.created_by === S.me.id && a.user_id !== S.me.id },
        { key: 'overdue', group: 'Hạn', label: 'Quá hạn', fn: a => D.actState(a) === 'overdue' },
        { key: 'today', group: 'Hạn', label: 'Hôm nay', fn: a => D.actState(a) === 'today' },
        { key: 'planned', group: 'Hạn', label: 'Sắp tới', fn: a => D.actState(a) === 'planned' },
        ...modelFilters
      ],
      groupBys: [
        { key: 'state', label: 'Tình trạng', get: a => STATE[D.actState(a)].label, sortKey: a => ['overdue', 'today', 'planned'].indexOf(D.actState(a)) },
        { key: 'type', label: 'Loại', get: a => D.ACT[a.type]?.label },
        { key: 'user', label: 'Người làm', get: a => D.nameOf(a.user_id) },
        { key: 'model', label: 'Loại chứng từ', get: a => (a.model ? D.MODELS[a.model]?.label : 'Việc chung') },
        ...D.dateGroups('due', 'Hạn', a => a.due_date)
      ],
      pivotRow: 'user', pivotCol: 'state'
    });
    $('#lv', v).addEventListener('click', e => {
      const d = e.target.closest('[data-adone]'); if (d) { e.stopPropagation(); const a = S.activities.find(x => x.id === +d.dataset.adone); if (a) D.quickDone(a); }
      if (e.target.closest('[data-newact]')) D.activitySheet({});
    }, true);
  }

  // ---------- Hộp thư ----------
  function inbox(v) {
    D.nav = 'hop-thu';
    v.innerHTML = '<div class="page-head"><div><h1>Hộp thư</h1><p class="sub">Thông báo khi chứng từ bạn theo dõi thay đổi, khi có người nhắc tên bạn, giao việc cho bạn hoặc báo xong việc bạn giao.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'inbox', title: 'Hộp thư',
      actions: '<button type="button" class="btn" data-allread>Đánh dấu đã đọc hết</button>',
      rows: () => S.notifications || [],
      defaultOrder: (a, b) => b.created_at.localeCompare(a.created_at),
      defaultFilters: ['unread'],
      rowClass: n => (n.read ? '' : 'unread'),
      onRow: n => { D.Store.markRead([n.id]).then(() => after(() => { const h = D.resHref(n.model, n.res_id); if (h) location.hash = h; else D.route(); })); },
      bulk: [{ label: 'Đánh dấu đã đọc', only: n => !n.read, none: 'Các tin đã chọn đều đã đọc', run: async rs => { await D.attempt(() => D.Store.markRead(rs.map(n => n.id)), `Đã đọc ${rs.length} tin`); } }],
      columns: [
        { key: 'at', label: 'Lúc', get: n => n.created_at, render: n => `${n.read ? '' : '<i class="dot-unread" aria-label="Chưa đọc"></i>'}${fmtDT(n.created_at)}`, required: true },
        { key: 'res', label: 'Chứng từ', get: n => n.res_name || 'Việc chung', render: n => `<b>${esc(n.res_name || 'Việc chung')}</b>` },
        { key: 'kind', label: 'Loại', get: n => KIND[n.kind] || n.kind },
        { key: 'from', label: 'Người gửi', get: n => D.nameOf(n.author_id) },
        { key: 'text', label: 'Nội dung', get: n => D.notifText(n), cls: 'clip wide-clip' },
        { key: 'read', label: 'Tình trạng', get: n => (n.read ? 'Đã đọc' : 'Chưa đọc'), optional: 'hide' }
      ],
      searchFields: [{ key: 'text', label: 'Nội dung', get: n => D.notifText(n) }, { key: 'res', label: 'Chứng từ', get: n => n.res_name }, { key: 'from', label: 'Người gửi', get: n => D.nameOf(n.author_id) }],
      filters: [
        { key: 'unread', group: 'Đọc', label: 'Chưa đọc', fn: n => !n.read },
        { key: 'read', group: 'Đọc', label: 'Đã đọc', fn: n => n.read },
        ...Object.entries(KIND).map(([k, t]) => ({ key: 'k:' + k, group: 'Loại', label: t, fn: n => n.kind === k })),
        ...D.dateFilters(n => n.created_at.slice(0, 10))
      ],
      groupBys: [
        { key: 'kind', label: 'Loại', get: n => KIND[n.kind] || n.kind },
        { key: 'model', label: 'Loại chứng từ', get: n => (n.model ? D.MODELS[n.model]?.label : 'Việc chung') },
        { key: 'from', label: 'Người gửi', get: n => D.nameOf(n.author_id) },
        ...D.dateGroups('at', 'Ngày', n => n.created_at.slice(0, 10))
      ],
      pivotRow: 'kind'
    });
    $('[data-allread]', v).onclick = async () => { if (await D.attempt(() => D.Store.markRead(null), 'Đã đánh dấu đọc hết')) after(); };
  }

  D.routes.viec = v => todo(v);
  D.routes['hoat-dong'] = (v, parts, params) => (parts[0] === 'phan-tich' ? D.activityAnalysis(v) : activities(v, params));
  D.routes['hop-thu'] = v => inbox(v);
})();
