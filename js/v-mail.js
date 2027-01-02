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
    check: '<path d="m5 12.5 4.5 4.5L19 7.5" />',
    cart: '<path d="M3 4h2l2.2 10.5h10.6L20 7H6.3" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" />',
    chat: '<path d="M4 5h16v11H9.5L5 19.5V16H4z" /><path d="M8 9.5h8M8 12.5h5" />',
    money: '<rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6.5 9.5v5M17.5 9.5v5" />',
    bulb: '<path d="M9 17h6M10 20.5h4M12 3.5a5.5 5.5 0 0 0-3.2 10c.7.5 1.2 1.3 1.2 2.1V16h4v-.4c0-.8.5-1.6 1.2-2.1A5.5 5.5 0 0 0 12 3.5z" />',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" />'
  };
  const svg = (k, cls = '') => `<svg class="mi ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SV[k] || ''}</svg>`;
  D.mailIcon = svg;
  D.ACT = {
    todo: { label: 'Việc cần làm', days: 5, c: '#2563eb', bg: '#eff6ff' },
    call: { label: 'Gọi điện', days: 2, c: '#16a34a', bg: '#f0fdf4' },
    zalo: { label: 'Gửi Zalo', days: 1, c: '#0284c7', bg: '#e0f2fe' },
    email: { label: 'Gửi email', days: 2, c: '#7c3aed', bg: '#f5f3ff' },
    visit: { label: 'Đi thăm khách', days: 3, c: '#ea580c', bg: '#fff7ed' },
    meeting: { label: 'Gặp mặt', days: 3, c: '#db2777', bg: '#fdf2f8' },
    remind: { label: 'Nhắc nhở', days: 1, c: '#d97706', bg: '#fffbeb' },
    upload: { label: 'Tải chứng từ', days: 5, c: '#0d9488', bg: '#f0fdfa' }
  };
  D.MODELS = {
    order: { label: 'Đơn bán', href: 'ban-hang/' }, purchase: { label: 'Đơn mua', href: 'mua-hang/' },
    customer: { label: 'Khách hàng', href: 'khach-hang/' }, supplier: { label: 'Nhà cung cấp', href: 'nha-cung-cap/' },
    product: { label: 'Sản phẩm', href: 'san-pham/' }, warranty: { label: 'Bảo hành', href: 'bao-hanh/' }, picking: { label: 'Phiếu kho', href: 'kho/phieu/' }, count: { label: 'Kiểm kê', href: 'kho/kiem-ke/' }, ke_hoach_chot: { label: 'Kế hoạch năm', href: 'ke-hoach-hanh-dong?kh=' }, ke_hoach_tuan: { label: 'Kế hoạch tuần', href: 'ke-hoach-hanh-dong?tuan=' }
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
      body: `<div class="act-sec">1. Loại hoạt động</div>
        <div class="act-types" role="radiogroup" aria-label="Loại hoạt động">${Object.entries(D.ACT).map(([k, t]) => `<button type="button" role="radio" data-t="${k}" aria-checked="${k === type0}" style="--ic-c:${t.c};--ic-bg:${t.bg}">${svg(k)}<span>${t.label}</span></button>`).join('')}</div>
        <div class="act-sec">2. Nội dung &amp; Thời hạn</div>
        <div class="form-grid act-box">
          <label class="field wide"><span>Nội dung</span><input name="summary" value="${esc(a ? a.summary : summary)}" placeholder="Ví dụ: Gọi khách xác nhận giờ giao" ${canEdit ? '' : 'disabled'}></label>
          <label class="field"><span>Hạn</span><input name="due_date" type="date" value="${esc(a ? a.due_date : plus(D.ACT[type0].days))}" ${canEdit ? '' : 'disabled'}></label>
          <label class="field"><span>Giao cho</span><select name="user_id" ${canEdit ? '' : 'disabled'}>${users.map(u => `<option value="${esc(u.id)}" ${(a ? a.user_id : S.me.id) === u.id ? 'selected' : ''}>${esc(u.full_name)}${u.id === S.me.id ? ' (tôi)' : ''}</option>`).join('')}</select></label>
          <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" ${canEdit ? '' : 'disabled'}>${esc(a?.note || '')}</textarea></label>
          ${a ? `<div class="act-sec wide" style="margin-top:6px">3. Kết quả thực hiện</div>
            <label class="field wide"><span>Kết quả (ghi vào trao đổi khi đánh dấu xong)</span><textarea name="feedback" rows="2" placeholder="Ví dụ: Khách hẹn chiều mai"></textarea></label>
            <p class="small wide" style="margin:0">Giao bởi ${esc(D.nameOf(a.created_by))} · ${fmtDT(a.created_at)}</p>` : ''}
        </div>`,
      submit: a ? 'Lưu' : 'Lên lịch',
      danger: a && canEdit ? { label: 'Huỷ hoạt động', run: async () => { const ok = await D.attempt(() => D.Store.deleteActivity(a.id), 'Đã huỷ hoạt động'); if (ok) await after(onDone); return ok; } } : null,
      onOpen: form => {
        let type = type0, dueTouched = !!a;
        form.due_date.addEventListener('change', () => { dueTouched = true; });
        // GY_1226_877: Gửi Zalo thì bấm là mở Zalo theo số của khách. Việc chung thì chọn khách trước
        const khViec = m === 'customer' ? S.customers.find(c => c.id === rid) : m === 'order' ? S.customers.find(c => c.id === S.orders.find(o => o.id === rid)?.partner_id) : null;
        const soZalo = c => String(c?.phone || c?.contact_phone || '').replace(/[^\d+]/g, '').replace(/^\+?84/, '0').replace(/\D/g, '');
        const zalo = document.createElement('div'); zalo.className = 'wide act-zalo';
        zalo.innerHTML = `${m || targets ? '' : `<label class="field"><span>Khách nhận Zalo</span><input data-zkh list="act-zkh" placeholder="Gõ tên khách để chọn" autocomplete="off"><datalist id="act-zkh">${S.customers.map(c => `<option value="${esc(c.name)}"></option>`).join('')}</datalist></label>`}<div data-zlink></div>`;
        $('.act-box', form).append(zalo);
        const oKh = $('[data-zkh]', zalo);
        const khChon = () => khViec || (oKh ? S.customers.find(c => c.name === oKh.value.trim()) : null);
        const veZalo = () => {
          zalo.hidden = type !== 'zalo';
          const c = khChon(), so = soZalo(c);
          $('[data-zlink]', zalo).innerHTML = so ? `<a class="btn tint" href="https://zalo.me/${so}" target="_blank" rel="noopener noreferrer">Mở Zalo ${esc(so)}</a>` : c ? '<p class="small muted">Khách này chưa có số điện thoại.</p>' : '';
        };
        oKh?.addEventListener('input', veZalo); veZalo();
        form._khZalo = () => (!m && !targets && type === 'zalo' ? khChon() : null);
        $$('.act-types button', form).forEach(b => { b.onclick = () => {
          if (!canEdit) return;
          type = b.dataset.t; $$('.act-types button', form).forEach(x => x.setAttribute('aria-checked', String(x === b)));
          if (!dueTouched) form.due_date.value = plus(D.ACT[type].days);
          veZalo();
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
        const kz = form._khZalo?.(); if (kz) Object.assign(row, { model: 'customer', res_id: kz.id });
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
  // Chia sẻ cho D.chatter và Trao đổi trong Góp ý: đính kèm + xem trước mọi tệp
  const fmtFileSize = x => { const n = Number(x) || 0; return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; };
  const chatFileKind = f => {
    const t = (f.type || '').toLowerCase(), n = (f.name || '').toLowerCase();
    if (t.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/.test(n)) return 'image';
    if (t === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
    if (t.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(n)) return 'video';
    if (t.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(n)) return 'audio';
    if (/\.(xlsx?|csv)$/.test(n)) return 'sheet';
    if (t.startsWith('text/') || /\.(txt|json|xml|md|log|csv)$/.test(n)) return 'text';
    return 'other';
  };
  const readUrlBytes = async url => {
    if (url.startsWith('data:')) {
      const [head, raw] = url.split(',');
      if (/;base64/i.test(head)) { const b = atob(raw), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
      return new TextEncoder().encode(decodeURIComponent(raw)).buffer;
    }
    return fetch(url).then(r => r.arrayBuffer());
  };
  const previewChatFile = async f => {
    try {
      const url = await D.Store.chatFileUrl(f.path);
      const k = chatFileKind(f);
      let body = `<div class="chat-prev-empty"><p>Không xem trước trực tiếp được loại tệp này.</p></div>`;
      if (k === 'image') body = `<img class="chat-prev-img" src="${esc(url)}" alt="${esc(f.name)}">`;
      else if (k === 'pdf') body = `<iframe class="chat-prev-fr" src="${esc(url)}" title="${esc(f.name)}"></iframe>`;
      else if (k === 'video') body = `<video class="chat-prev-vid" controls src="${esc(url)}"></video>`;
      else if (k === 'audio') body = `<audio controls src="${esc(url)}" style="width:100%"></audio>`;
      else if (k === 'text') body = `<pre class="chat-prev-pre">${esc(new TextDecoder().decode(await readUrlBytes(url)).slice(0, 50000))}</pre>`;
      else if (k === 'sheet' && window.XLSX) {
        const wb = window.XLSX.read(await readUrlBytes(url), { type: 'array' });
        body = `<div class="tbl-wrap chat-prev-tbl">${window.XLSX.utils.sheet_to_html(wb.Sheets[wb.SheetNames[0]])}</div>`;
      }
      D.sheet({
        title: f.name || 'Xem tệp',
        sub: `${fmtFileSize(f.size || 0)} · ${f.type || 'Tệp đính kèm'}`,
        wide: true,
        submit: 'Đóng',
        body: `${body}<div class="chat-prev-acts"><a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener">Mở tab mới</a><a class="btn sm tint" href="${esc(url)}" download="${esc(f.name || 'tep')}">Tải về</a></div>`,
        onSubmit: () => true
      });
    } catch (e) { D.toast(e?.message || 'Không mở được tệp', 'bad'); }
  };
  D.chatFiles = {
    fmtSize: fmtFileSize,
    html: (files, keyPrefix) => !Array.isArray(files) || !files.length ? '' : `<div class="msg-files">${files.map((f, idx) => {
      const k = chatFileKind(f);
      return `<button type="button" class="msg-f ${k === 'image' ? 'is-img' : ''}" data-cf="${esc(keyPrefix)}:${idx}" title="Bấm để xem trước ${esc(f.name)}">
        ${k === 'image' ? `<img data-cpath="${esc(f.path)}" alt="${esc(f.name)}">` : `<span class="msg-fic">${k.toUpperCase()}</span>`}
        <span class="msg-fn">${esc(f.name)}</span><small>${fmtFileSize(f.size || 0)}</small></button>`;
    }).join('')}</div>`,
    bind: (root, getFile) => {
      $$('img[data-cpath]', root).forEach(img => { D.Store.chatFileUrl(img.dataset.cpath).then(u => { if (u) img.src = u; }).catch(() => {}); });
      $$('[data-cf]', root).forEach(btn => { btn.onclick = () => { const f = getFile(btn.dataset.cf); if (f) previewChatFile(f); }; });
    }
  };

  D.chatter = (host, model, res_id, res_name = '', opts = {}) => {
    // Bản 9.0: ô ghi chú nội bộ mở sẵn; bản 1.1.34: đính kèm mọi tệp và xem trước trực tiếp
    let mode = 'note', hist = null, pendingFiles = [];
    const fmtSize = fmtFileSize;
    const isDoc = model === 'order' || model === 'purchase';
    const hc = (D._histCache ||= new Map()), hk = `${model}:${res_id}`, cached = hc.get(hk);
    if (cached && cached.exp > Date.now()) hist = cached.data;
    const load = async () => { if (isDoc && hist === null) { try { hist = await D.Store.history(model, res_id); hc.set(hk, { data: hist, exp: Date.now() + 30e3 }); } catch (_) { hist = []; } } };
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
          const m = it.m, fHtml = D.chatFiles.html(m.values?.files, m.id);
          inner = m.kind === 'tracking' ? valsHtml(m.values)
            : m.kind === 'activity_done' ? `<div class="trk">${svg('check', 'ok')} Hoàn thành <b>${esc(D.ACT[m.values?.[0]?.label]?.label || 'hoạt động')}</b>: ${esc(m.values?.[0]?.new || '')}</div>${m.body ? `<div class="msg-b">${bodyHtml(m.body)}</div>` : ''}${fHtml}`
              : `${m.body ? `<div class="msg-b ${m.kind === 'note' ? 'note' : ''}">${bodyHtml(m.body)}</div>` : ''}${fHtml}`;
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
          <div class="cmp-wrap"><textarea rows="3" placeholder="Ghi lại thông tin nội bộ, vd khách hẹn tuần sau lấy thêm hàng (có thể dán hoặc kéo thả tệp)" aria-label="Ghi chú nội bộ"></textarea><div class="ment" hidden></div></div>
          <div class="cmp-files" hidden></div>
          <div class="cmp-foot"><span class="small">Chỉ lưu nội bộ, không gửi tin cho ai.</span><span class="cmp-btns"><label class="btn sm" title="Đính kèm tệp hoặc ảnh">${svg('clip') || '📎'} Đính kèm<input type="file" multiple hidden data-cfile></label><button type="button" class="btn sm primary" data-send>Lưu ghi chú</button></span></div></div>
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
        D.micAttach?.(ta);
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
        const cfBox = $('.cmp-files', host);
        const renderPending = () => {
          cfBox.hidden = !pendingFiles.length;
          cfBox.innerHTML = pendingFiles.map((f, i) => `<span class="cmp-chip"><span>${esc(f.name)}</span> <small>${fmtSize(f.size)}</small><button type="button" data-crm="${i}" aria-label="Bỏ tệp">×</button></span>`).join('');
          $$('[data-crm]', cfBox).forEach(b => { b.onclick = () => { pendingFiles.splice(Number(b.dataset.crm), 1); renderPending(); }; });
        };
        const addFiles = fs => {
          for (const f of fs || []) {
            if (f.size > 10 * 1024 * 1024) { D.toast(`${f.name}: tối đa 10 MB`, 'bad'); continue; }
            pendingFiles.push(f);
          }
          renderPending();
        };
        renderPending();
        $('[data-cfile]', host)?.addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
        const cmp = $('.composer', host);
        cmp.addEventListener('dragover', e => { e.preventDefault(); cmp.classList.add('drag'); });
        cmp.addEventListener('dragleave', () => cmp.classList.remove('drag'));
        cmp.addEventListener('drop', e => { e.preventDefault(); cmp.classList.remove('drag'); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
        ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) addFiles(fs); });
        ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('[data-send]', host).click(); } if (e.key === 'Escape') ment.hidden = true; });
        $('[data-send]', host).onclick = async e => {
          const body = ta.value.trim();
          if (!body && !pendingFiles.length) return D.toast('Nhập nội dung hoặc đính kèm tệp', 'bad');
          e.target.disabled = true;
          const ok = await D.attempt(async () => {
            const uploaded = [];
            for (const f of pendingFiles) uploaded.push(await D.Store.uploadChatFile(f));
            await D.Store.postMessage({ model, res_id, kind: mode, body, values: uploaded.length ? { files: uploaded } : undefined });
            pendingFiles = [];
          }, mode === 'note' ? 'Đã lưu ghi chú' : 'Đã gửi');
          e.target.disabled = false;
          if (ok) after(draw);
        };
      }
      // Tải thumbnail ảnh và gắn sự kiện xem trước cho mọi tệp
      D.chatFiles.bind(host, k => { const [mid, idx] = k.split(':'); return msgs.find(x => String(x.id) === mid)?.values?.files?.[Number(idx)]; });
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
    if (D.pushSync) D.pushSync();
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
      { k: 'no', n: Object.values(D.calc.ledger('customer')).filter(r => D.agingLate(r) > 0).length, t: 'khách nợ ' + D.agingLateTxt(), href: '#/cong-no', c: 'var(--bad)', act: 'Nhắc khách thanh toán công nợ' },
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
    // GY_1226_875: đầu danh sách gọn, lọc bằng phễu
    D.lvDau?.(v, {
      key: 'activities', ten: 'hoạt động', tieuDe: 'Hoạt động', tim: 'Tìm kiếm',
      xem: [['mine', 'Hoạt động của tôi'], ['', 'Tất cả hoạt động']],
      sap: [['', 'Hạn gần trước'], ['due:desc', 'Hạn xa trước'], ['user:asc', 'Theo người làm']],
      muc: [['#/viec', 'Việc cần làm']], tao: () => $('[data-newact]', v)?.click()
    });
    $('#lv', v).addEventListener('click', e => {
      const d = e.target.closest('[data-adone]'); if (d) { e.stopPropagation(); const a = S.activities.find(x => x.id === +d.dataset.adone); if (a) D.quickDone(a); }
      if (e.target.closest('[data-newact]')) D.activitySheet({});
    }, true);
  }

  // ---------- Thông báo (1.1.24): theo chủ đề, nhóm theo ngày, đẩy lên điện thoại ----------
  const TOPICS = {
    viec: { t: 'Việc của tôi', d: 'Giao việc cho bạn, nhắc tên bạn, duyệt giá, báo xong việc bạn giao', ic: 'check', c: '#c2410c' },
    don_hang: { t: 'Đơn hàng', d: 'Đơn của cả công ty: chốt đơn, xuất kho, đã giao, huỷ', ic: 'cart', c: '#0a84ff', mgr: true },
    gop_y: { t: 'Góp ý', d: 'Góp ý mới, đổi trạng thái, trả lời trong góp ý', ic: 'bulb', c: '#b8860b' },
    thu_chi: { t: 'Thu chi', d: 'Phiếu thu, phiếu chi mới', ic: 'money', c: '#1f9d55', mgr: true },
    theo_doi: { t: 'Chứng từ theo dõi', d: 'Tin nhắn, thay đổi trên chứng từ bạn tạo hoặc theo dõi', ic: 'chat', c: '#5b4fc9' },
    he_thong: { t: 'Hệ thống', d: '', ic: 'bell', c: '#6e6e73', hide: true }
  };
  D.NOTIF_TOPICS = TOPICS;
  D.MODELS.feedback = { label: 'Góp ý', href: 'gop-y/' };
  const topicOf = n => n.topic || (['activity', 'activity_done', 'note'].includes(n.kind) ? 'viec' : n.model === 'feedback' ? 'gop_y' : n.model === 'payment' ? 'thu_chi' : 'theo_doi');
  D.notifTopic = topicOf;
  const notifHref = n => (n.model === 'payment' ? '#/cong-no/phieu?loai=thu' : D.resHref(n.model, n.res_id) || '#/hop-thu');
  D.notifHref = notifHref;
  const prefDefault = () => true;
  const isDemo = () => D.Store?.mode === 'demo';
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const keyBytes = k => { const t = k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4); return Uint8Array.from(atob(t), c => c.charCodeAt(0)); };
  const deviceName = () => {
    const u = navigator.userAgent;
    const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || isIOS() ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Máy khác';
    const br = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '';
    return os + (standalone() ? ' · app' : br ? ' · ' + br : '');
  };
  const pushSub = async () => { if (!pushOk()) return null; const r = await navigator.serviceWorker.getRegistration(); return r ? r.pushManager.getSubscription() : null; };
  // Bật nhận trên máy này. Hỏi quyền ngay trong lúc bấm (iPhone đòi vậy), sau đó mới đăng ký.
  D.pushEnable = async () => {
    if (isDemo()) throw new Error('Bản chạy thử không gửi thông báo đẩy. Mở app thật để bật.');
    if (!pushOk()) throw new Error(isIOS() && !standalone() ? 'Trên iPhone, thêm LeanDMS vào Màn hình chính rồi mở từ biểu tượng đó để bật thông báo' : 'Trình duyệt này không hỗ trợ thông báo đẩy');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Bạn đã chặn thông báo. Mở Cài đặt của máy, chọn LeanDMS (hoặc trình duyệt), bật Thông báo rồi thử lại' : 'Chưa cho phép thông báo');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(window.DMS_CONFIG.vapidPublicKey) });
    await D.Store.pushSubscribe(sub.toJSON(), deviceName());
    return sub;
  };
  D.pushDisable = async () => { const sub = await pushSub(); if (!sub) return; await D.Store.pushUnsubscribe(sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); };
  // Mở app: máy đã cho phép thì gắn lại máy với người đang đăng nhập (đổi tài khoản trên cùng máy), và cập nhật số trên biểu tượng
  let synced = false;
  document.addEventListener('leandms:account', () => {
    if (!S.me) { synced = false; navigator.clearAppBadge?.().catch(() => {}); }
  });
  D.pushSync = async () => {
    const n = (S.notifications || []).filter(x => !x.read).length;
    if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
    if (synced || isDemo() || !S.me || !pushOk() || Notification.permission !== 'granted') return;
    synced = true;
    try { const sub = await pushSub(); if (sub) await D.Store.pushSubscribe(sub.toJSON(), deviceName()); } catch (_) { /* SQL 24 chưa chạy hoặc mất mạng: bỏ qua */ }
  };
  if ('serviceWorker' in navigator && !D._swNotif) {
    D._swNotif = true;
    navigator.serviceWorker.addEventListener('message', e => {
      const m = e.data || {};
      if (m.type === 'leandms-notif') D.loadAll().then(() => { D.systray(); D.pushSync(); if (D.nav === 'hop-thu') D.route(); }).catch(() => {});
      if (m.type === 'leandms-open') {
        const go = () => { location.hash = m.hash || '#/hop-thu'; };
        if (m.id) D.Store.markRead([m.id]).then(() => D.loadAll()).then(() => { D.systray(); D.pushSync(); go(); }, go); else go();
      }
    });
  }

  const dayLabel = d => { const n = dayDiff(d); return n === 0 ? 'Hôm nay' : n === -1 ? 'Hôm qua' : n > -7 ? 'Trong tuần' : 'Trước đó'; };
  let ntTab = sessionStorage.getItem('nt-tab') || 'unread', ntMore = 60;
  const itemHtml = n => {
    const tp = TOPICS[topicOf(n)] || TOPICS.theo_doi, who = n.author_id && n.author_id !== S.me?.id ? D.nameOf(n.author_id) : '';
    return `<a class="nt2 ${n.read ? '' : 'unread'}" href="${notifHref(n)}" data-nid="${n.id}">
      <span class="nt2-ic" style="--c:${tp.c}">${svg(tp.ic)}</span>
      <span class="nt2-c"><span class="nt2-h"><b>${esc(n.res_name || 'Việc chung')}</b><time>${ago(n.created_at)}</time></span>
        <span class="nt2-t">${who ? `<span class="nt2-who">${esc(who)}:</span> ` : ''}${esc(D.notifText(n))}</span>
        <span class="nt2-m">${esc(tp.t)}</span></span>
      ${n.read ? '' : '<i class="nt2-dot" aria-label="Chưa đọc"></i>'}</a>`;
  };
  function inbox(v) {
    D.nav = 'hop-thu';
    const all = (S.notifications || []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
    const unread = all.filter(n => !n.read);
    const tabs = [['unread', 'Chưa đọc', unread.length], ['all', 'Tất cả', 0],
      ...Object.entries(TOPICS).filter(([k, t]) => !t.hide && all.some(n => topicOf(n) === k)).map(([k, t]) => [k, t.t, unread.filter(n => topicOf(n) === k).length])];
    if (!tabs.some(t => t[0] === ntTab)) ntTab = 'unread';
    const rows = ntTab === 'unread' ? unread : ntTab === 'all' ? all : all.filter(n => topicOf(n) === ntTab);
    const shown = rows.slice(0, ntMore);
    let last = '', list = '';
    shown.forEach(n => { const g = dayLabel(n.created_at.slice(0, 10)); if (g !== last) { list += `<h3 class="nt2-day">${g}</h3>`; last = g; } list += itemHtml(n); });
    v.innerHTML = `<div class="nt2-dau"><h1>Thông báo</h1>
        <select class="nt2-loc" aria-label="Lọc thông báo">${tabs.map(([k, t, c]) => `<option value="${k}" ${k === ntTab ? 'selected' : ''}>${esc(t)}${c ? ` (${c})` : ''}</option>`).join('')}</select>
        ${unread.length ? '<button type="button" class="nt2-nut" data-allread aria-label="Đọc hết" title="Đọc hết"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2.500 13 4 4 8-9M11 16l1 1 9-10"/></svg></button>' : ''}<a class="nt2-nut" href="#/hop-thu/cai-dat" aria-label="Cài đặt thông báo" title="Cài đặt">${svg('remind')}</a></div>
      <div id="nt-push"></div>
      <section class="card nt2-list">${list || D.empty(ntTab === 'unread' ? 'Không có tin chưa đọc' : 'Chưa có thông báo', ntTab === 'unread' ? 'Bấm Tất cả để xem tin cũ.' : '')}
        ${rows.length > ntMore ? `<button type="button" class="btn nt2-more" data-more>Xem thêm ${Math.min(60, rows.length - ntMore)} tin</button>` : ''}</section>`;
    $$('.nt2-loc', v).forEach(b => { b.onchange = () => { ntTab = b.value; ntMore = 60; sessionStorage.setItem('nt-tab', ntTab); inbox(v); }; });
    const more = $('[data-more]', v); if (more) more.onclick = () => { ntMore += 60; inbox(v); };
    const ar = $('[data-allread]', v); if (ar) ar.onclick = async () => { if (await D.attempt(() => D.Store.markRead(null), 'Đã đánh dấu đọc hết')) after(() => { D.pushSync(); inbox(v); }); };
    $('.nt2-list', v).addEventListener('click', e => {
      const a = e.target.closest('a.nt2'); if (!a) return;
      e.preventDefault();
      const n = all.find(x => x.id === +a.dataset.nid), go = () => { const h = a.getAttribute('href'); if (location.hash === h) D.route(); else location.hash = h; };
      if (!n || n.read) return go();
      D.Store.markRead([n.id]).then(() => after(() => { D.pushSync(); go(); }), go);
    });
    pushBanner($('#nt-push', v));
  }
  // Nhắc bật thông báo đẩy ở đầu trang (ẩn khi đã bật, đã chặn, hoặc đã bấm "Để sau")
  async function pushBanner(host) {
    if (isDemo() || localStorage.getItem('nt-push-later') === '1') return;
    if (pushOk() && Notification.permission === 'denied') return;
    if (pushOk() && await pushSub()) return;
    if (!pushOk() && !isIOS()) return;
    const ios = !pushOk() && isIOS();
    host.innerHTML = `<div class="card nt2-ban"><span class="nt2-ic" style="--c:var(--accent)">${svg('phone')}</span><div><b>Nhận thông báo trên máy này</b>
      <p class="small">${ios ? 'Trên iPhone: bấm nút Chia sẻ, chọn "Thêm vào MH chính", rồi mở LeanDMS từ biểu tượng đó để bật.' : 'Có đơn, góp ý, việc mới là điện thoại báo ngay, không cần mở app.'}</p></div>
      <div class="nt2-ban-b">${ios ? '' : '<button type="button" class="btn primary" data-on>Bật</button>'}<button type="button" class="btn" data-later>Để sau</button></div></div>`;
    const on = $('[data-on]', host); if (on) on.onclick = async () => { try { await D.pushEnable(); D.toast('Đã bật thông báo trên máy này'); host.innerHTML = ''; } catch (e) { D.toast(e.message || String(e), 'bad'); } };
    $('[data-later]', host).onclick = () => { localStorage.setItem('nt-push-later', '1'); host.innerHTML = ''; };
  }

  async function settings(v) {
    D.nav = 'hop-thu';
    v.innerHTML = `<div class="bc"><a href="#/hop-thu">Thông báo</a><span>/</span><b>Cài đặt</b></div>
      <div class="page-head"><div><h1>Cài đặt thông báo</h1><p class="sub">Chọn chủ đề muốn nhận, trong app và trên điện thoại. Mỗi người tự chọn cho mình.</p></div></div>
      <section class="card" id="nt-dev"><div class="card-head"><h2>Trên máy này</h2></div><p class="small">Đang kiểm tra...</p></section>
      <section class="card" id="nt-top"><div class="card-head"><h2>Chủ đề</h2></div><p class="small">Đang tải...</p></section>`;
    device($('#nt-dev', v));
    const prefs = await D.Store.notifyPrefs();
    const box = $('#nt-top', v);
    if (!prefs) { box.innerHTML = '<div class="card-head"><h2>Chủ đề</h2></div><p class="small">Máy chủ chưa cập nhật (SQL 24). Liên hệ Quản lý.</p>'; return; }
    const get = (t, k) => { const r = prefs.find(x => x.topic === t); return r ? !!r[k] : prefDefault(t); };
    box.innerHTML = `<div class="card-head"><h2>Chủ đề</h2></div>
      <div class="nt2-prefs"><div class="nt2-ph"><span></span><span></span><span>Trong app</span><span>Điện thoại</span></div>
      ${Object.entries(TOPICS).filter(([, t]) => !t.hide && (!t.mgr || S.me?.role === 'quan_ly')).map(([k, t]) => `<div class="nt2-pr" data-topic="${k}">
        <span class="nt2-ic" style="--c:${t.c}">${svg(t.ic)}</span><span class="nt2-pt"><b>${esc(t.t)}</b><span class="small">${esc(t.d)}</span></span>
        <label class="nt2-sw"><input type="checkbox" data-k="in_app" ${get(k, 'in_app') ? 'checked' : ''} aria-label="${esc(t.t)}: nhận trong app"><i></i></label>
        <label class="nt2-sw"><input type="checkbox" data-k="push" ${get(k, 'in_app') && get(k, 'push') ? 'checked' : ''} ${get(k, 'in_app') ? '' : 'disabled'} aria-label="${esc(t.t)}: đẩy lên điện thoại"><i></i></label></div>`).join('')}</div>
      <p class="small" style="margin:10px 0 0">Tắt "Trong app" thì không nhận tin chủ đề đó nữa.${S.me?.role === 'quan_ly' ? ' Đơn hàng và Thu chi chỉ Quản lý nhận.' : ''}</p>`;
    box.addEventListener('change', async e => {
      const row = e.target.closest('[data-topic]'); if (!row) return;
      const a = $('[data-k="in_app"]', row), p = $('[data-k="push"]', row);
      if (e.target === a) { p.disabled = !a.checked; if (!a.checked) p.checked = false; else p.checked = true; }
      try { await D.Store.setNotifyPref(row.dataset.topic, a.checked, p.checked); prefs.splice(0, prefs.length, ...prefs.filter(x => x.topic !== row.dataset.topic), { topic: row.dataset.topic, in_app: a.checked, push: p.checked }); D.toast('Đã lưu'); }
      catch (x) { D.toast(x.message || String(x), 'bad'); }
    });
  }
  async function device(box) {
    const head = '<div class="card-head"><h2>Trên máy này</h2></div>';
    let st, btns = '';
    if (isDemo()) st = 'Bản chạy thử không gửi thông báo đẩy.';
    else if (!pushOk()) st = isIOS() && !standalone() ? 'Trên iPhone, thông báo đẩy chỉ chạy khi mở LeanDMS từ Màn hình chính. Bấm nút Chia sẻ của Safari, chọn "Thêm vào MH chính", mở app từ biểu tượng đó rồi quay lại trang này.' : 'Trình duyệt này không hỗ trợ thông báo đẩy. Dùng Chrome, Edge, Safari bản mới.';
    else if (Notification.permission === 'denied') st = 'Bạn đã chặn thông báo cho LeanDMS. Mở Cài đặt của máy (hoặc biểu tượng ổ khoá trên thanh địa chỉ), bật Thông báo rồi tải lại trang.';
    else if (await pushSub()) { st = `<b class="nt2-on">Đang nhận thông báo</b> trên ${esc(deviceName())}.`; btns = '<button type="button" class="btn" data-test>Gửi thử</button><button type="button" class="btn" data-off>Tắt trên máy này</button>'; }
    else { st = 'Máy này chưa nhận thông báo đẩy.'; btns = '<button type="button" class="btn primary" data-on>Bật thông báo trên máy này</button>'; }
    const devs = isDemo() ? [] : await D.Store.pushDevices();
    box.innerHTML = `${head}<p>${st}</p>${btns ? `<div class="nt2-ban-b" style="margin-top:10px">${btns}</div>` : ''}
      ${devs.length ? `<h3 class="nt2-day" style="margin-top:16px">Các máy của bạn đang nhận (${devs.length})</h3><ul class="nt2-devs">${devs.map(d => `<li>${svg('phone')}<span>${esc(d.device || 'Máy')}</span><span class="small">${d.last_ok_at ? 'Nhận lần cuối ' + ago(d.last_ok_at) : 'Bật ' + ago(d.created_at)}</span></li>`).join('')}</ul>` : ''}`;
    const on = $('[data-on]', box), off = $('[data-off]', box), test = $('[data-test]', box);
    if (on) on.onclick = async () => { on.disabled = true; try { await D.pushEnable(); D.toast('Đã bật thông báo trên máy này'); } catch (e) { D.toast(e.message || String(e), 'bad'); } device(box); };
    if (off) off.onclick = async () => { await D.pushDisable(); D.toast('Đã tắt trên máy này'); device(box); };
    if (test) test.onclick = async () => { test.disabled = true; if (await D.attempt(() => D.Store.pushTest(), 'Đã gửi, chờ vài giây')) setTimeout(() => { test.disabled = false; }, 3000); else test.disabled = false; };
  }

  D.routes.viec = v => todo(v);
  D.routes['hoat-dong'] = (v, parts, params) => (parts[0] === 'phan-tich' ? D.activityAnalysis(v) : activities(v, params));
  D.routes['hop-thu'] = (v, parts) => (parts[0] === 'cai-dat' ? settings(v) : inbox(v));
})();
