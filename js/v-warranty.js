// Bảo hành: hạn bảo hành theo sản phẩm (tháng) tính từ ngày xuất kho bán; phiếu bảo hành (BH) đi qua các trạng thái
// Tiếp nhận > Kiểm tra > (Gửi hãng) > Đang xử lý > Chờ trả khách > Đã trả khách, hoặc Từ chối / Huỷ.
// Cách xử lý: Sửa, Đổi máy mới (xuất kho lý do bảo hành), Hoàn tiền (phiếu chi hoàn tiền khách), Từ chối.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  D.WST = {
    tiep_nhan: { label: 'Tiếp nhận', c: 'var(--s-moi)' }, kiem_tra: { label: 'Đang kiểm tra', c: 'var(--indigo)' },
    gui_hang: { label: 'Gửi hãng / NCC', c: 'var(--orange)' }, dang_xu_ly: { label: 'Đang xử lý', c: 'var(--s-giao)' },
    cho_tra: { label: 'Chờ trả khách', c: 'var(--series-3)' }, da_tra: { label: 'Đã trả khách', c: 'var(--s-ht)' },
    tu_choi: { label: 'Từ chối', c: 'var(--bad)' }, huy: { label: 'Huỷ', c: 'var(--s-huy)' }
  };
  const FLOW = ['tiep_nhan', 'kiem_tra', 'gui_hang', 'dang_xu_ly', 'cho_tra', 'da_tra'];
  const DONE = ['da_tra', 'tu_choi', 'huy'];
  D.WRES = { sua: 'Sửa chữa', doi_moi: 'Đổi máy mới', tra_tien: 'Hoàn tiền', tu_choi: 'Từ chối bảo hành' };
  const slaDays = () => Number(S.settings?.warranty_sla ?? 7);
  const addMonths = (ymd, m) => { const d = new Date(ymd + 'T12:00:00'); d.setMonth(d.getMonth() + Number(m)); return D.ymd(d); };

  // Hạn bảo hành của 1 sản phẩm trên 1 đơn: tính từ ngày xuất kho (không có thì ngày đơn)
  D.warrantyOf = (orderId, productId) => {
    const o = S.orders.find(x => x.id === orderId), p = S.products.find(x => x.id === productId);
    if (!o || !p || D.isService(p)) return null;
    const months = Number(p.warranty_months || 0);
    const out = (S.order_stages || []).find(x => x.doc_id === o.id && x.stage === 'xuat_kho')?.at?.slice(0, 10) || o.order_date;
    if (!months) return { start: out, end: '', months: 0, state: 'khong', label: 'Chưa khai thời hạn bảo hành', left: null };
    const end = addMonths(out, months), left = Math.floor((new Date(end) - new Date(D.today())) / 864e5);
    return { start: out, end, months, left, state: left >= 0 ? 'con' : 'het', label: left >= 0 ? `Còn hạn đến ${fmtDate(end)} (${num(left)} ngày)` : `Hết hạn từ ${fmtDate(end)}` };
  };
  const age = c => (DONE.includes(c.status) ? 0 : Math.max(0, Math.floor((Date.now() - new Date(c.received_date + 'T12:00:00')) / 864e5)));
  D.claimOverdue = c => !DONE.includes(c.status) && slaDays() > 0 && age(c) > slaDays();

  // ================= Danh sách phiếu bảo hành =================
  function claims(v, params) {
    D.nav = 'bao-hanh';
    v.innerHTML = '<div class="page-head"><div><h1>Phiếu bảo hành</h1><p class="sub">Tiếp nhận máy khách mang tới, app tự kiểm còn hạn hay hết hạn theo ngày bán. Quá hạn xử lý (theo cài đặt) thì phiếu đỏ và app nhắc người phụ trách.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'claims', title: 'Phiếu bảo hành',
      actions: '<a class="btn primary" href="#/bao-hanh/moi">+ Tạo mới</a>',
      rows: () => S.warranty_claims, rowHref: c => '#/bao-hanh/' + c.id,
      defaultOrder: (a, b) => (b.received_date || '').localeCompare(a.received_date || '') || b.id - a.id,
      defaultFilters: ['open'],
      card: c => `<div class="kc ${D.claimOverdue(c) ? 'late' : ''}"><div class="kc-h"><b>${esc(c.code)}</b>${c.in_warranty ? D.pill('Còn hạn', 'var(--good)') : D.pill('Ngoài hạn', 'var(--orange)')}</div>
        <div class="kc-p">${esc(c.product_name)}</div><div class="kc-f"><span>${esc(c.partner_name)}</span><span class="kc-days ${D.claimOverdue(c) ? 'bad' : ''}">${DONE.includes(c.status) ? fmtDate(c.done_date || c.received_date) : num(age(c)) + ' ngày'}</span></div></div>`,
      columns: [
        { key: 'code', label: 'Mã', get: c => c.code, render: c => `<b>${esc(c.code)}</b>` },
        { key: 'date', label: 'Ngày nhận', get: c => c.received_date, fmt: fmtDate },
        { key: 'cust', label: 'Khách hàng', get: c => c.partner_name },
        { key: 'prod', label: 'Sản phẩm', get: c => c.product_name, cls: 'clip' },
        { key: 'serial', label: 'Số serial', get: c => c.serial || '', optional: 'hide' },
        { key: 'st', label: 'Trạng thái', get: c => D.WST[c.status]?.label, render: c => `${D.pill(D.WST[c.status]?.label || c.status, D.WST[c.status]?.c)}${D.claimOverdue(c) ? ' <span class="kc-flag">quá hạn</span>' : ''}` },
        { key: 'cover', label: 'Bảo hành', get: c => (c.in_warranty ? 'Còn hạn' : 'Ngoài hạn'), render: c => (c.in_warranty ? D.pill('Còn hạn', 'var(--good)') : D.pill('Ngoài hạn', 'var(--orange)')) },
        { key: 'res', label: 'Cách xử lý', get: c => D.WRES[c.resolution] || '' },
        { key: 'who', label: 'Phụ trách', get: c => D.nameOf(c.assigned_to) || '' },
        { key: 'age', label: 'Số ngày', get: age, align: 'r', fmt: num },
        { key: 'cost', label: 'Chi phí', get: c => Number(c.cost || 0), align: 'r', sum: true, optional: 'hide' }
      ],
      searchFields: [{ key: 'code', label: 'Mã', get: c => c.code }, { key: 'cust', label: 'Khách', get: c => [c.partner_name, c.phone] }, { key: 'prod', label: 'Sản phẩm', get: c => c.product_name }, { key: 'serial', label: 'Số serial', get: c => c.serial }],
      filters: [
        { key: 'open', group: 'Tình trạng', label: 'Đang xử lý (chưa xong)', fn: c => !DONE.includes(c.status) },
        { key: 'late', group: 'Tình trạng', label: 'Quá hạn xử lý', fn: D.claimOverdue },
        ...Object.entries(D.WST).map(([k, x]) => ({ key: 'st:' + k, group: 'Trạng thái', label: x.label, fn: c => c.status === k })),
        { key: 'in', group: 'Bảo hành', label: 'Còn hạn', fn: c => !!c.in_warranty }, { key: 'out', group: 'Bảo hành', label: 'Ngoài hạn', fn: c => !c.in_warranty },
        { key: 'mine', group: 'Phụ trách', label: 'Tôi phụ trách', fn: c => c.assigned_to === S.me.id },
        ...D.dateFilters(c => c.received_date)
      ],
      groupBys: [{ key: 'st', label: 'Trạng thái', get: c => D.WST[c.status]?.label, sortKey: c => Object.keys(D.WST).indexOf(c.status) }, { key: 'prod', label: 'Sản phẩm', get: c => c.product_name }, { key: 'cust', label: 'Khách hàng', get: c => c.partner_name }, { key: 'res', label: 'Cách xử lý', get: c => D.WRES[c.resolution] || 'Chưa xử lý' }, ...D.dateGroups('date', 'Ngày nhận', c => c.received_date)],
      pivotRow: 'prod', pivotCol: 'st', pivotMeasure: '__count',
      init: st => { if (params.get('view') === 'kanban') { st.view = 'kanban'; st.groups = ['st']; } }
    });
  }

  // ================= Bảng trạng thái (Kanban kéo thả) =================
  function board(v) {
    D.nav = 'bao-hanh/kanban';
    const open = S.warranty_claims.filter(c => !['huy'].includes(c.status) && (!DONE.includes(c.status) || D.daysSince(c.done_date || c.received_date) < 30));
    v.innerHTML = `<div class="page-head"><div><h1>Bảo hành theo trạng thái</h1><p class="sub">Kéo thẻ để chuyển trạng thái. Phiếu đã xong chỉ hiện 30 ngày gần nhất. Hạn xử lý ${num(slaDays())} ngày kể từ ngày nhận.</p></div><div class="acts"><a class="btn primary" href="#/bao-hanh/moi">Tiếp nhận máy</a></div></div><div id="board"></div>`;
    D.board($('#board', v), {
      cols: ['tiep_nhan', 'kiem_tra', 'gui_hang', 'dang_xu_ly', 'cho_tra', 'da_tra', 'tu_choi'].map(k => ({ k, label: D.WST[k].label, c: D.WST[k].c })),
      items: open, key: c => c.id, colOf: c => c.status, open: c => D.go('bao-hanh/' + c.id),
      canDrag: c => !DONE.includes(c.status),
      onMove: (c, to) => setStatus(c, to),
      card: c => `<div class="kc ${D.claimOverdue(c) ? 'late' : ''}"><div class="kc-h"><b>${esc(c.code)}</b>${c.in_warranty ? D.pill('Còn hạn', 'var(--good)') : D.pill('Ngoài hạn', 'var(--orange)')}</div>
        <div class="kc-p">${esc(c.product_name)}</div><div class="kc-f"><span>${esc(c.partner_name)}</span>${c.assigned_to ? `<span class="avatar xs" title="${esc(D.nameOf(c.assigned_to))}">${esc(D.initials(D.nameOf(c.assigned_to)))}</span>` : ''}<span class="kc-days ${D.claimOverdue(c) ? 'bad' : ''}">${DONE.includes(c.status) ? fmtDate(c.done_date || c.received_date) : num(age(c)) + ' ngày'}</span></div></div>`
    });
  }

  // ================= Chuyển trạng thái (có xử lý kho, tiền khi chốt cách xử lý) =================
  async function setStatus(c, to, extra = {}) {
    if (c.status === to) return;
    if (DONE.includes(c.status) && !D.isMgr()) return D.toast('Phiếu đã đóng, chỉ Quản lý mở lại được', 'bad');
    if (to === 'cho_tra' && !c.resolution && !extra.resolution) return resolveSheet(c);
    if (to === 'tu_choi') return resolveSheet(c, 'tu_choi');
    const row = { id: c.id, status: to, ...extra };
    if (DONE.includes(to)) row.done_date = D.today();
    if (to === 'da_tra') row.returned_date = D.today();
    if (await D.attempt(async () => {
      await D.Store.saveRow('warranty_claims', row);
      await D.Store.postMessage({ model: 'warranty', res_id: c.id, kind: 'note', body: `Chuyển trạng thái: ${D.WST[c.status]?.label} → ${D.WST[to].label}${extra.resolution ? ' · ' + D.WRES[extra.resolution] : ''}` });
    }, `${c.code}: ${D.WST[to].label}`)) { await D.refresh(true); D.route(); }
  }
  // Chốt cách xử lý: đổi máy mới thì lập phiếu xuất bảo hành; hoàn tiền thì lập phiếu chi hoàn tiền; chi phí thì ghi phiếu chi bảo hành
  function resolveSheet(c, preset) {
    const mgr = D.isMgr();
    D.sheet({
      title: `Cách xử lý ${c.code}`,
      sub: `${esc(c.product_name)} · ${esc(c.partner_name)} · ${c.in_warranty ? 'còn hạn bảo hành' : 'ngoài hạn bảo hành'}`,
      body: `<div class="form-grid">
        <label class="field wide"><span>Cách xử lý</span><select name="res">${Object.entries(D.WRES).map(([k, t]) => `<option value="${k}" ${(preset || c.resolution) === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field"><span>Chi phí bảo hành (nếu có)</span><input name="cost" class="money" inputmode="numeric" value="${D.fmtMoneyInput(c.cost || 0)}" placeholder="0"></label>
        <label class="field"><span>Hoàn tiền khách (nếu hoàn)</span><input name="refund" class="money" inputmode="numeric" placeholder="0"></label>
        <label class="field wide"><span>Ghi chú xử lý</span><textarea name="note" rows="2">${esc(c.note || '')}</textarea></label>
        <p class="small wide" style="margin:0">Đổi máy mới: app lập phiếu xuất kho lý do "Xuất bảo hành" (Quản lý chốt thì trừ tồn ngay, nhân viên chốt thì chờ Quản lý xác nhận phiếu). Hoàn tiền: lập phiếu chi "Hoàn tiền khách". Chi phí: lập phiếu chi "Chi phí bảo hành" (vào lời lỗ)${mgr ? '' : '; phiếu chi do Quản lý lập'}.</p></div>`,
      submit: 'Lưu cách xử lý',
      onOpen: f => D.moneyBlur(f),
      onSubmit: async f => {
        const res = f.res.value, cost = D.parseMoney(f.cost.value), refund = D.parseMoney(f.refund.value);
        if (res === 'tra_tien' && !(refund > 0)) { D.toast('Nhập số tiền hoàn cho khách', 'bad'); return false; }
        if ((cost > 0 || refund > 0) && !mgr) { D.toast('Phiếu chi do Quản lý lập. Ghi chi phí vào ghi chú, nhờ Quản lý xử lý.', 'bad'); return false; }
        const to = res === 'tu_choi' ? 'tu_choi' : 'cho_tra';
        const ok = await D.attempt(async () => {
          const row = { id: c.id, resolution: res, status: to, cost, note: f.note.value.trim() };
          if (to === 'tu_choi') row.done_date = D.today();
          if (res === 'doi_moi' && c.product_id && !c.picking_id) {
            const pk = await D.Store.savePicking({ type: 'xuat', reason: 'bao_hanh', partner_name: c.partner_name, pick_date: D.today(), note: `Đổi máy mới theo phiếu ${c.code}${c.serial ? ' (serial cũ ' + c.serial + ')' : ''}` }, [{ product_id: c.product_id, product_name: c.product_name, qty: Number(c.qty || 1) }]);
            row.picking_id = pk?.id || null;
            // Quản lý chốt thì xác nhận luôn phiếu xuất (trừ tồn); nhân viên chốt thì phiếu chờ Quản lý xác nhận
            if (pk?.id && mgr) await D.Store.pickingAction(pk.id, 'validate');
          }
          if (refund > 0) {
            const p = await D.Store.saveRow('payments', { pay_date: D.today(), direction: 'chi', category: 'hoan_khach', customer_id: c.customer_id || null, order_id: c.order_id || null, partner_name: c.partner_name, amount: refund, method: 'tien_mat', note: `Hoàn tiền bảo hành ${c.code}` });
            row.payment_id = p?.id || null;
          }
          if (cost > 0 && !c.cost) await D.Store.saveRow('payments', { pay_date: D.today(), direction: 'chi', category: 'bao_hanh', partner_name: c.partner_name, amount: cost, method: 'tien_mat', note: `Chi phí bảo hành ${c.code}` });
          await D.Store.saveRow('warranty_claims', row);
          await D.Store.postMessage({ model: 'warranty', res_id: c.id, kind: 'note', body: `Cách xử lý: ${D.WRES[res]}${cost ? ' · chi phí ' + money(cost) : ''}${refund ? ' · hoàn ' + money(refund) : ''}${f.note.value.trim() ? ' · ' + f.note.value.trim() : ''}` });
        }, 'Đã lưu cách xử lý');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  // ================= Form phiếu bảo hành =================
  function claimPage(v, id, params) {
    D.nav = 'bao-hanh';
    const isNew = !id, mgr = D.isMgr();
    let c = isNew ? { received_date: D.today(), status: 'tiep_nhan', qty: 1, assigned_to: S.me.id } : S.warranty_claims.find(x => x.id === id);
    if (!c) { v.innerHTML = D.empty('Không tìm thấy phiếu bảo hành'); return; }
    c = { ...c };
    const fromOrder = isNew && Number(params.get('don')) ? S.orders.find(o => o.id === Number(params.get('don'))) : null;
    if (fromOrder) Object.assign(c, { order_id: fromOrder.id, customer_id: fromOrder.partner_id, partner_name: fromOrder.partner_name, phone: fromOrder.phone, product_id: fromOrder.items.find(i => i.product_id)?.product_id, product_name: fromOrder.items.find(i => i.product_id)?.product_name });
    const closed = DONE.includes(c.status) && !mgr;
    const dis = closed ? 'disabled' : '';
    const ordersOf = cid => S.orders.filter(o => o.partner_id === cid && ['dang_giao', 'hoan_tat'].includes(o.status)).sort((a, b) => b.order_date.localeCompare(a.order_date));
    v.innerHTML = `<div class="bc"><a href="#/bao-hanh">Phiếu bảo hành</a><span>/</span><b>${isNew ? 'Mới' : esc(c.code)}</b></div>
      ${!isNew ? `<div class="doc-top"><div class="actbar">
          ${!DONE.includes(c.status) ? (() => { const i = FLOW.indexOf(c.status); const nx = FLOW.slice(i + 1).filter(k => k !== 'gui_hang' || c.status === 'kiem_tra'); return nx.slice(0, 2).map((k, j) => `<button class="btn ${j === 0 ? 'primary' : ''}" data-ws="${k}">${D.WST[k].label}</button>`).join(''); })() : ''}
          ${!DONE.includes(c.status) ? '<button class="btn" id="wres">Cách xử lý</button><button class="btn danger" data-ws="huy">Huỷ phiếu</button>' : ''}
          ${mgr && DONE.includes(c.status) ? '<button class="btn" data-ws="dang_xu_ly">Mở lại</button>' : ''}
          ${c.picking_id ? `<a class="btn" href="#/kho/phieu/${c.picking_id}">Phiếu xuất đổi máy</a>` : ''}
        </div>
        <div class="statusbar">${['huy', 'tu_choi'].includes(c.status) ? `<span class="cur cancel">${D.WST[c.status].label}</span>` : FLOW.filter(k => k !== 'gui_hang' || c.status === 'gui_hang').map(k => { const a = FLOW.indexOf(c.status), b = FLOW.indexOf(k); return `<span class="${b < a ? 'done' : b === a ? 'cur' : ''} ${b === a && D.claimOverdue(c) ? 'late' : ''}">${D.WST[k].label}${b === a && !DONE.includes(k) ? ' · ' + num(age(c)) + ' ngày' : ''}</span>`; }).join('')}</div></div>` : ''}
      <div id="wcov"></div>
      <form id="wf" class="split" novalidate>
        <div class="card split-l doc-sheet">
          <div class="doc-title"><span class="small">Phiếu bảo hành${!isNew ? ' · ' + D.pill(D.WST[c.status].label, D.WST[c.status].c) : ''}</span><h1>${isNew ? 'Tiếp nhận máy' : esc(c.code)}</h1></div>
          <fieldset class="fs"><legend>Khách và sản phẩm</legend>
            <label class="frow"><span>Khách hàng</span><span class="fval"><input name="partner_name" value="${esc(c.partner_name || '')}" placeholder="Gõ tên hoặc số điện thoại" ${dis}></span></label>
            <label class="frow"><span>Điện thoại</span><span class="fval"><input name="phone" type="tel" value="${esc(c.phone || '')}" ${dis}></span></label>
            <label class="frow"><span>Đơn đã mua</span><span class="fval"><select name="order_id" ${dis}></select></span></label>
            <label class="frow"><span>Sản phẩm</span><span class="fval"><select name="product_id" ${dis}></select></span></label>
            <label class="frow"><span>Số serial / lô</span><span class="fval"><input name="serial" value="${esc(c.serial || '')}" placeholder="In trên tem máy" ${dis}></span></label>
            <label class="frow"><span>Số lượng</span><span class="fval"><input name="qty" class="money qty" inputmode="decimal" value="${esc(String(c.qty || 1))}" ${dis}></span></label>
          </fieldset>
          <fieldset class="fs"><legend>Tiếp nhận</legend>
            <label class="frow"><span>Ngày nhận</span><span class="fval"><input name="received_date" type="date" value="${esc(c.received_date || D.today())}" ${dis}></span></label>
            <label class="frow"><span>Tình trạng máy, lỗi</span><span class="fval"><textarea name="issue" rows="3" placeholder="Máy không lên nguồn, khách báo rơi..." ${dis}>${esc(c.issue || '')}</textarea></span></label>
            <label class="frow"><span>Người phụ trách</span><span class="fval"><select name="assigned_to" ${dis}>${S.profiles.filter(p => p.active || p.id === c.assigned_to).map(p => `<option value="${esc(p.id)}" ${c.assigned_to === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></span></label>
            <label class="frow"><span>Gửi hãng / NCC</span><span class="fval"><select name="supplier_id" ${dis}><option value="">Không gửi</option>${S.suppliers.map(s => `<option value="${s.id}" ${c.supplier_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></span></label>
            ${!isNew ? `<div class="frow"><span>Cách xử lý</span><span class="fval ro-val">${esc(D.WRES[c.resolution] || 'Chưa chốt')}${c.cost ? ' · chi phí ' + money(c.cost) : ''}</span></div>` : ''}
            <label class="frow"><span>Ghi chú</span><span class="fval"><textarea name="note" rows="2" ${dis}>${esc(c.note || '')}</textarea></span></label>
          </fieldset>
          ${closed ? '' : `<div class="actbar" style="margin-top:12px"><button type="submit" class="btn primary">${isNew ? 'Tạo phiếu bảo hành' : 'Lưu'}</button></div>`}
        </div>
        <div class="split-r">${!isNew ? '<nav class="ftabs" role="tablist"><button type="button" aria-selected="true">Trao đổi</button></nav><div class="card fpanel"><div id="chat"></div></div>' : '<div class="card"><h2>Cách tiếp nhận</h2><ol class="steps"><li>Chọn khách (gõ tên hoặc số điện thoại), app liệt kê các đơn khách đã nhận hàng.</li><li>Chọn đơn và sản phẩm: app báo ngay còn hạn hay hết hạn bảo hành.</li><li>Ghi số serial trên tem máy và tình trạng lỗi, chọn người phụ trách.</li><li>Tạo phiếu: người phụ trách nhận việc, phiếu chạy qua Kiểm tra, Đang xử lý, Chờ trả khách, Đã trả khách.</li></ol><p class="small">Khách mua ngoài danh sách đơn (đơn cũ chưa nhập)? Bỏ trống ô đơn, chọn sản phẩm; phiếu được tính ngoài hạn trừ khi Quản lý xác nhận.</p></div>'}</div>
      </form>`;
    const f = $('#wf', v);
    let custId = c.customer_id || null;
    const fillOrders = () => {
      const os = custId ? ordersOf(custId) : [];
      f.order_id.innerHTML = `<option value="">Không gắn đơn (mua ngoài hệ thống)</option>${os.map(o => `<option value="${o.id}" ${c.order_id === o.id ? 'selected' : ''}>${esc(o.code)} · ${fmtDate(o.order_date)} · ${esc(o.items.map(i => i.product_name).join(', ').slice(0, 60))}</option>`).join('')}`;
      fillProducts();
    };
    const fillProducts = () => {
      const o = S.orders.find(x => x.id === Number(f.order_id.value));
      const ps = (o ? o.items.filter(i => i.product_id).map(i => S.products.find(p => p.id === i.product_id)).filter(Boolean) : S.products.filter(p => p.active !== false)).filter(D.isGoods);
      f.product_id.innerHTML = `<option value="">Chọn sản phẩm</option>${ps.map(p => `<option value="${p.id}" ${c.product_id === p.id ? 'selected' : ''}>[${esc(p.sku)}] ${esc(p.name)}</option>`).join('')}`;
      showCover();
    };
    const showCover = () => {
      const w = f.order_id.value && f.product_id.value ? D.warrantyOf(Number(f.order_id.value), Number(f.product_id.value)) : null;
      $('#wcov', v).innerHTML = !f.product_id.value ? '' : !w ? `<div class="banner warn">${D.icon('alert')}<span>Không gắn đơn bán: không xác định được ngày mua, phiếu tính ngoài hạn bảo hành.</span></div>`
        : `<div class="banner ${w.state === 'con' ? 'ok' : 'warn'}">${D.icon(w.state === 'con' ? 'check' : 'alert')}<span><b>${esc(w.label)}.</b> ${w.months ? `Bảo hành ${num(w.months)} tháng tính từ ngày xuất kho ${fmtDate(w.start)}.` : 'Khai thời hạn bảo hành ở sản phẩm (Kho vận > Sản phẩm, hoặc Cập nhật hàng loạt).'}</span></div>`;
    };
    D.m2oPartner(f.partner_name, 'customer', { value: custId, allowFree: true, onPick: p => { custId = p ? p.id : null; if (p?.phone) f.phone.value = p.phone; fillOrders(); } });
    f.order_id.onchange = fillProducts; f.product_id.onchange = showCover;
    fillOrders();
    D.moneyBlur(f);
    if (!isNew) D.chatter($('#chat', v), 'warranty', id, `${c.code} · ${c.partner_name}`);
    f.onsubmit = async e => {
      e.preventDefault();
      const name = f.partner_name.value.trim();
      if (!name) return D.toast('Nhập khách hàng', 'bad');
      const pid = Number(f.product_id.value) || null, p = S.products.find(x => x.id === pid);
      if (!pid) return D.toast('Chọn sản phẩm', 'bad');
      const oid = Number(f.order_id.value) || null, w = oid ? D.warrantyOf(oid, pid) : null;
      const row = { id: c.id, customer_id: custId, partner_name: name, phone: f.phone.value.trim(), order_id: oid, product_id: pid, product_name: p.name, serial: f.serial.value.trim(), qty: D.parseQty(f.qty.value) || 1,
        received_date: f.received_date.value || D.today(), issue: f.issue.value.trim(), assigned_to: f.assigned_to.value, supplier_id: Number(f.supplier_id.value) || null, note: f.note.value.trim(),
        in_warranty: !!(w && w.state === 'con'), warranty_end: w?.end || null, ...(isNew ? { status: 'tiep_nhan' } : {}) };
      const saved = await D.attempt(async () => {
        const sv = await D.Store.saveRow('warranty_claims', row);
        if (isNew && row.assigned_to) await D.Store.saveActivity({ model: 'warranty', res_id: sv.id, type: 'todo', summary: `Xử lý bảo hành ${sv.code || ''}: ${p.name}`, note: row.issue, due_date: D.ymd(new Date(Date.now() + slaDays() * 864e5)), user_id: row.assigned_to });
        return sv;
      }, isNew ? 'Đã tạo phiếu bảo hành' : 'Đã lưu');
      if (saved) { await D.refresh(true); isNew ? D.go('bao-hanh/' + saved.id) : D.route(); }
    };
    $$('[data-ws]', v).forEach(b => { b.onclick = () => setStatus(S.warranty_claims.find(x => x.id === id), b.dataset.ws); });
    const wr = $('#wres', v); if (wr) wr.onclick = () => resolveSheet(S.warranty_claims.find(x => x.id === id));
  }

  // ================= Tra cứu bảo hành: mọi sản phẩm đã bán và hạn bảo hành =================
  function lookup(v) {
    D.nav = 'bao-hanh/tra-cuu';
    const rows = S.orders.filter(o => ['dang_giao', 'hoan_tat'].includes(o.status)).flatMap(o => o.items.filter(i => i.product_id && D.isGoods(i.product_id)).map(i => ({ o, i, w: D.warrantyOf(o.id, i.product_id), key: o.id + '-' + i.id })));
    v.innerHTML = '<div class="page-head"><div><h1>Tra cứu bảo hành</h1><p class="sub">Mọi sản phẩm đã giao cho khách và hạn bảo hành. Gõ tên khách, số điện thoại hoặc mã sản phẩm để tìm, bấm dòng để tiếp nhận bảo hành.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'wlookup', title: 'Tra cứu bảo hành', rows: () => rows, rowKey: r => r.key,
      defaultOrder: (a, b) => b.o.order_date.localeCompare(a.o.order_date),
      onRow: r => D.go(`bao-hanh/moi?don=${r.o.id}`),
      columns: [
        { key: 'cust', label: 'Khách hàng', get: r => r.o.partner_name, render: r => `<b>${esc(r.o.partner_name)}</b>` },
        { key: 'prod', label: 'Sản phẩm', get: r => r.i.product_name, cls: 'clip' },
        { key: 'qty', label: 'SL', get: r => Number(r.i.qty), align: 'r', fmt: num, sum: true },
        { key: 'order', label: 'Đơn', get: r => r.o.code },
        { key: 'start', label: 'Ngày giao', get: r => r.w?.start || '', fmt: fmtDate },
        { key: 'end', label: 'Hết hạn', get: r => r.w?.end || '', fmt: x => (x ? fmtDate(x) : '') },
        { key: 'st', label: 'Bảo hành', get: r => (r.w?.state === 'con' ? 'Còn hạn' : r.w?.state === 'het' ? 'Hết hạn' : 'Chưa khai'), render: r => (r.w?.state === 'con' ? D.pill(`Còn ${num(r.w.left)} ngày`, 'var(--good)') : r.w?.state === 'het' ? D.pill('Hết hạn', 'var(--gray)') : '<span class="muted">Chưa khai thời hạn</span>') },
        { key: 'claims', label: 'Đã bảo hành', get: r => S.warranty_claims.filter(c => c.order_id === r.o.id && c.product_id === r.i.product_id).length, align: 'r', fmt: x => (x ? num(x) + ' lần' : '') }
      ],
      searchFields: [{ key: 'cust', label: 'Khách', get: r => [r.o.partner_name, r.o.phone] }, { key: 'prod', label: 'Sản phẩm', get: r => [r.i.product_name, S.products.find(p => p.id === r.i.product_id)?.sku || ''] }, { key: 'order', label: 'Mã đơn', get: r => r.o.code }],
      filters: [{ key: 'con', group: 'Bảo hành', label: 'Còn hạn', fn: r => r.w?.state === 'con' }, { key: 'sap', group: 'Bảo hành', label: 'Sắp hết hạn (30 ngày)', fn: r => r.w?.state === 'con' && r.w.left <= 30 }, { key: 'het', group: 'Bảo hành', label: 'Hết hạn', fn: r => r.w?.state === 'het' }, { key: 'khong', group: 'Bảo hành', label: 'Chưa khai thời hạn', fn: r => r.w?.state === 'khong' }],
      groupBys: [{ key: 'cust', label: 'Khách hàng', get: r => r.o.partner_name }, { key: 'prod', label: 'Sản phẩm', get: r => r.i.product_name }, { key: 'st', label: 'Bảo hành', get: r => (r.w?.state === 'con' ? 'Còn hạn' : r.w?.state === 'het' ? 'Hết hạn' : 'Chưa khai') }]
    });
  }

  // ================= Phân tích bảo hành =================
  function report(v) {
    D.nav = 'bao-hanh/phan-tich';
    const cs = S.warranty_claims.filter(c => c.status !== 'huy');
    const sold = {}; S.orders.filter(o => D.DOCS.order.counted.includes(o.status)).forEach(o => o.items.forEach(i => { if (i.product_id) sold[i.product_id] = (sold[i.product_id] || 0) + Number(i.qty); }));
    const byP = {}; cs.forEach(c => { const a = (byP[c.product_id || c.product_name] ||= { name: c.product_name, id: c.product_id, n: 0 }); a.n += Number(c.qty || 1); });
    const byC = {}; cs.forEach(c => { const k = D.categLabel(c.product_id); byC[k] = (byC[k] || 0) + 1; });
    const byB = {}; cs.forEach(c => { const b = D.brandOf(S.products.find(p => p.id === c.product_id)); const k = b ? b.name : 'Chưa gắn brand'; byB[k] = (byB[k] || 0) + 1; });
    const done = cs.filter(c => c.status === 'da_tra' && c.returned_date);
    const avgDays = done.length ? sum(done, c => (new Date(c.returned_date) - new Date(c.received_date)) / 864e5) / done.length : 0;
    const byRes = {}; cs.filter(c => c.resolution).forEach(c => { byRes[c.resolution] = (byRes[c.resolution] || 0) + 1; });
    const kpi = (k, val, d = '') => `<div class="kpi"><div class="k">${k}</div><div class="v">${val}</div><div class="d">${d}</div></div>`;
    v.innerHTML = `<div class="page-head"><div><h1>Phân tích bảo hành</h1><p class="sub">Sản phẩm hay lỗi, tỷ lệ bảo hành trên số đã bán, thời gian xử lý, chi phí.</p></div></div>
      <div class="kpis k6">${kpi('Phiếu bảo hành', num(cs.length), `${num(cs.filter(c => !DONE.includes(c.status)).length)} đang xử lý`)}${kpi('Quá hạn xử lý', num(cs.filter(D.claimOverdue).length), `hạn ${num(slaDays())} ngày`)}
        ${kpi('Thời gian xử lý TB', `${(Math.round(avgDays * 10) / 10).toString().replace('.', ',')} ngày`, `${num(done.length)} phiếu đã trả khách`)}${kpi('Còn hạn / ngoài hạn', `${num(cs.filter(c => c.in_warranty).length)} / ${num(cs.filter(c => !c.in_warranty).length)}`, 'số phiếu')}
        ${kpi('Chi phí bảo hành', money(sum(cs, c => Number(c.cost || 0))), 'đã ghi trên phiếu')}${kpi('Đổi máy mới', num(byRes.doi_moi || 0), `${num(byRes.tra_tien || 0)} hoàn tiền`)}</div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-head"><h2>Sản phẩm hay bảo hành</h2><span class="small">tỷ lệ trên số đã bán</span></div>${D.chart.hbars(Object.values(byP).sort((a, b) => b.n - a.n).slice(0, 10).map(x => ({ name: x.name, value: x.n, sub: sold[x.id] ? D.pct(x.n, sold[x.id]) + ' số đã bán' : '', href: x.id ? '#/san-pham/' + x.id : '' })), { fmt: n => num(n) + ' cái', empty: 'Chưa có phiếu bảo hành' })}</div>
        <div class="card"><div class="card-head"><h2>Theo danh mục</h2></div>${D.chart.hbars(Object.entries(byC).sort((a, b) => b[1] - a[1]).map(([n, x]) => ({ name: n, value: x, color: 'var(--series-3)' })), { fmt: n => num(n) + ' phiếu', empty: 'Chưa có phiếu bảo hành' })}
          <h3 style="margin-top:14px">Theo brand</h3>${D.chart.hbars(Object.entries(byB).sort((a, b) => b[1] - a[1]).map(([n, x]) => ({ name: n, value: x, color: 'var(--indigo)' })), { fmt: n => num(n) + ' phiếu', empty: 'Chưa có phiếu bảo hành' })}</div>
        <div class="card"><div class="card-head"><h2>Cách xử lý</h2></div>${D.chart.hbars(Object.entries(byRes).map(([k, n]) => ({ name: D.WRES[k], value: n, color: 'var(--series-3)' })), { fmt: n => num(n) + ' phiếu', empty: 'Chưa chốt cách xử lý' })}</div>
        <div class="card"><div class="card-head"><h2>Theo trạng thái</h2></div>${D.chart.hbars(Object.entries(D.WST).map(([k, x]) => ({ name: x.label, html: D.pill(x.label, x.c), value: cs.filter(c => c.status === k).length, color: x.c })).filter(x => x.value), { fmt: n => num(n) + ' phiếu', empty: 'Chưa có phiếu' })}</div>
      </div>`;
  }

  // Cài đặt hạn xử lý bảo hành
  D.warrantySlaSheet = () => D.sheet({
    title: 'Hạn xử lý bảo hành', sub: 'Số ngày tối đa từ lúc nhận máy tới lúc trả khách. Quá hạn: phiếu đỏ, app tự nhắc người phụ trách.',
    body: `<label class="field"><span>Số ngày</span><input name="d" inputmode="numeric" value="${slaDays()}"></label>`,
    onSubmit: async f => { const n = Number(f.d.value); if (!(n >= 0 && n <= 365)) { D.toast('Từ 0 đến 365 ngày', 'bad'); return false; } const ok = await D.attempt(() => D.Store.saveSetting('warranty_sla', n), 'Đã lưu'); if (ok) { await D.refresh(true); D.route(); } return ok; }
  });
  // Tự nhắc phiếu bảo hành quá hạn (gọi cùng autoSweep)
  D.warrantySweep = async () => {
    let n = 0;
    for (const c of S.warranty_claims || []) {
      if (!D.claimOverdue(c) || !(D.isMgr() || c.assigned_to === S.me.id)) continue;
      if ((S.activities || []).some(a => a.model === 'warranty' && a.res_id === c.id && String(a.summary).startsWith('Quá hạn bảo hành'))) continue;
      await D.Store.saveActivity({ model: 'warranty', res_id: c.id, type: 'call', summary: `Quá hạn bảo hành ${c.code}`, note: `Nhận máy ${fmtDate(c.received_date)}, đã ${age(c)} ngày`, due_date: D.today(), user_id: c.assigned_to || S.me.id });
      n++;
    }
    return n;
  };

  D.routes['bao-hanh'] = (v, [b], params) => (b === 'moi' ? claimPage(v, null, params) : b === 'kanban' ? board(v) : b === 'tra-cuu' ? lookup(v) : b === 'phan-tich' ? report(v) : b ? claimPage(v, Number(b), params) : claims(v, params));
})();
