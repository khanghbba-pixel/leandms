// LeanDMS 8.4: giao theo lần, đề nghị xuất hoá đơn theo lần giao, gắn hoá đơn điện tử (HĐĐT), đối soát cộng tác viên.
// Máy chủ: supabase/06-giao-hoa-don-ctv.sql. Bot Telegram nhận file HĐĐT kế toán gửi vào group Việc và tự gắn vào đúng đơn.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S } = D;

  const INV = { cho_xuat: { label: 'Chờ xuất', c: 'var(--orange)' }, da_xuat: { label: 'Đã xuất', c: 'var(--good)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' } };
  D.INV = INV;
  const invPill = r => D.pill(INV[r.status]?.label || r.status, INV[r.status]?.c || 'var(--gray)');
  const invs = () => S.invoices || [];
  const orderOf = r => S.orders.find(o => o.id === r.order_id);
  const pickOf = r => S.pickings.find(p => p.id === r.picking_id);
  const canReq = o => o && (D.isMgr() || o.created_by === S.me.id || o.salesperson_id === S.me.id);
  const day = s => String(s || '').slice(0, 10);

  // ---------- Đọc file XML hoá đơn điện tử (mẫu Thông tư 78) ----------
  D.parseEInvoiceXml = text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    const first = (root, tag) => root.getElementsByTagNameNS('*', tag)[0] || root.getElementsByTagName(tag)[0];
    const val = (root, tag) => (root && first(root, tag)?.textContent || '').trim();
    const buyer = first(doc, 'NMua');
    const out = {
      inv_series: val(doc, 'KHMSHDon') + val(doc, 'KHHDon'), inv_no: val(doc, 'SHDon'), inv_date: day(val(doc, 'NLap')),
      tax_code: val(buyer, 'MST'), buyer: val(buyer, 'Ten'),
      untaxed: Number(val(doc, 'TgTCThue')) || null, vat: Number(val(doc, 'TgTThue')) || null, total: Number(val(doc, 'TgTTTBSo')) || null
    };
    return out.inv_no || out.total ? out : null;
  };

  // ---------- Giao theo lần (nút trên phiếu xuất của đơn bán) ----------
  D.deliverSheet = p => {
    const o = S.orders.find(x => x.id === p.src_id);
    const items = (p.items || []).filter(i => i.product_id);
    const lan = S.pickings.filter(x => x.src_type === 'order' && x.src_id === p.src_id && x.reason === 'ban' && x.status === 'hoan_tat').length + 1;
    D.sheet({
      title: `Giao lần ${lan}: ${p.code}`,
      sub: `${esc(o?.code || p.src_code)} · ${esc(p.partner_name)}. Nhập số THỰC GIAO. Giao thiếu thì phần còn lại tự thành phiếu chờ giao lần sau, đơn vẫn mở tới khi giao đủ.`,
      submit: 'Xác nhận đã giao',
      body: `<div class="tbl-scroll"><table class="lines dl-tbl"><thead><tr><th>Sản phẩm</th><th class="r">Cần giao</th><th class="r">Tồn</th><th class="r">Thực giao</th></tr></thead><tbody>
        ${items.map(i => `<tr data-pid="${i.product_id}" data-need="${i.qty}"><td>${esc(i.product_name)}<small>${esc(i.unit || '')}</small></td><td class="r">${num(i.qty)}</td>
          <td class="r muted">${num(D.calc.qty(i.product_id))}</td>
          <td class="r"><input class="money dq" inputmode="decimal" aria-label="Thực giao ${esc(i.product_name)}" value="${esc(String(i.qty).replace('.', ','))}" style="width:90px;text-align:right"></td></tr>`).join('')}
        </tbody></table></div><p class="small muted" id="dlsum" style="margin-top:8px"></p>`,
      onOpen: f => {
        const upd = () => {
          const left = $$('tr[data-pid]', f).reduce((s, r) => s + Math.max(0, Number(r.dataset.need) - D.parseQty($('.dq', r).value)), 0);
          $('#dlsum', f).textContent = left > 0 ? `Còn ${num(left)} đơn vị chờ giao lần sau.` : 'Giao đủ: đơn chuyển sang "Đang giao".';
        };
        f.addEventListener('input', upd); upd();
      },
      onSubmit: async f => {
        const lines = $$('tr[data-pid]', f).map(r => ({ product_id: +r.dataset.pid, qty: D.parseQty($('.dq', r).value) }));
        if (lines.some(l => !(l.qty >= 0))) { D.toast('Số lượng không hợp lệ', 'bad'); return false; }
        const r = await D.attempt(() => D.Store.deliverPartial(p.id, lines));
        if (!r) return false;
        D.toast(r.full ? `${p.code}: đã giao đủ, ${o?.code || ''} sang Đang giao` : `Đã ghi giao lần ${r.lan}. Phần còn lại ở phiếu chờ mới.`);
        await D.refresh(true);
        D.route();
        return true;
      }
    });
  };

  // Nút thêm trên màn phiếu kho (v-stock gọi)
  D.pickExtraBtns = p => {
    if (p.src_type !== 'order' || p.reason !== 'ban') return '';
    const o = S.orders.find(x => x.id === p.src_id);
    const out = [];
    if (p.status === 'san_sang' && o?.status === 'da_xac_nhan' && D.canEditDoc(D.DOCS.order, o)) out.push('<button type="button" class="btn" id="dlpart">Giao một phần</button>');
    if (p.status === 'hoan_tat') {
      const r = invs().find(x => x.picking_id === p.id && x.status !== 'huy');
      if (r) out.push(`<a class="btn tint" href="#/hoa-don/${r.id}">Hoá đơn ${esc(r.code)} · ${esc(INV[r.status].label)}</a>`);
      else if (canReq(o) && o.status !== 'huy') out.push('<button type="button" class="btn" id="reqinv">Đề nghị xuất hoá đơn</button>');
    }
    return out.join('');
  };
  D.pickExtraBind = (v, p) => {
    const a = $('#dlpart', v); if (a) a.onclick = () => D.deliverSheet(p);
    const b = $('#reqinv', v); if (b) b.onclick = () => requestSheet(p);
  };

  function requestSheet(p) {
    const o = S.orders.find(x => x.id === p.src_id);
    const c = S.customers.find(x => x.id === o?.partner_id) || {};
    D.sheet({
      title: `Đề nghị xuất hoá đơn: ${p.code}`,
      sub: `${esc(o?.code || '')} · ${esc(p.partner_name)}. Hoá đơn theo lần giao này. Kế toán nhận đề nghị trong group Việc trên Telegram.`,
      submit: 'Gửi đề nghị',
      body: `${!c.tax_code ? `<div class="banner warn"><span>Khách chưa có mã số thuế. Bổ sung ở hồ sơ khách để kế toán xuất đúng và bot tự khớp hoá đơn.</span></div>` : `<p class="small">MST khách: <b>${esc(c.tax_code)}</b></p>`}
        <label class="field wide"><span>Ghi chú cho kế toán</span><input name="note" placeholder="Xuất gấp, tên đơn vị trên hoá đơn khác tên khách..."></label>`,
      onSubmit: async f => {
        const r = await D.attempt(() => D.Store.requestInvoice(p.id, f.note.value.trim()), 'Đã gửi đề nghị xuất hoá đơn');
        if (!r) return false;
        await D.refresh(true);
        D.go('hoa-don/' + r.id);
        return true;
      }
    });
  }

  // ---------- Danh sách đề nghị xuất hoá đơn ----------
  function list(v) {
    D.nav = 'hoa-don';
    const st = D.filter('inv', { s: 'cho_xuat', q: '' });
    const nz = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const q = nz(st.q).trim();
    const has = r => !q || nz([r.code, r.partner_name, r.tax_code, r.inv_no, orderOf(r)?.code].join(' ')).includes(q);
    const all = invs().slice().sort((a, b) => b.id - a.id);
    const rows = all.filter(r => (st.s === 'all' || r.status === st.s) && has(r));
    const wait = all.filter(r => r.status === 'cho_xuat');
    // Chỉ nhắc lần giao 30 ngày gần đây (lịch sử trước khi dùng tính năng không cần đề nghị lại)
    const since = D.ymd(new Date(Date.now() - 30 * 864e5));
    const notReq = S.pickings.filter(p => p.src_type === 'order' && p.reason === 'ban' && p.status === 'hoan_tat' && day(p.done_at || p.pick_date) >= since && !all.some(r => r.picking_id === p.id && r.status !== 'huy')
      && S.orders.find(o => o.id === p.src_id && o.status !== 'huy'));
    v.innerHTML = `<div class="page-head"><div><h1>Đề nghị xuất hoá đơn</h1><p class="sub">Hoá đơn theo từng lần giao. Sales đề nghị trên phiếu xuất đã giao; kế toán xuất hoá đơn rồi gửi file XML vào group Việc, bot tự gắn vào đúng đơn. Tải file lên tay ở đây cũng được.</p></div>
        <div class="acts"><button class="btn" id="xls">Xuất Excel</button></div></div>
      <div class="kpis">
        <div class="kpi"><div class="k">Chờ xuất</div><div class="v">${num(wait.length)}</div><div class="d">${money(wait.reduce((s, r) => s + Number(r.total), 0))}</div></div>
        <div class="kpi"><div class="k">Đã xuất tháng này</div><div class="v">${num(all.filter(r => r.status === 'da_xuat' && day(r.done_at).slice(0, 7) === D.today().slice(0, 7)).length)}</div><div class="d">theo ngày gắn hoá đơn</div></div>
        <div class="kpi"><div class="k">Lần giao chưa đề nghị</div><div class="v">${num(notReq.length)}</div><div class="d">phiếu xuất bán 30 ngày qua</div></div>
      </div>
      <div class="filters">
        <div class="seg" id="st">${[['cho_xuat', 'Chờ xuất'], ['da_xuat', 'Đã xuất'], ['huy', 'Đã huỷ'], ['all', 'Tất cả']].map(([k, t]) => `<button type="button" data-s="${k}" aria-pressed="${st.s === k}">${t}</button>`).join('')}</div>
        <input type="search" id="q" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Tìm mã, khách, MST, số HĐ" value="${esc(st.q)}" aria-label="Tìm">
        ${D.isMgr() ? `<label class="check small"><input type="checkbox" id="incl" ${S.settings.price_incl_vat === true ? 'checked' : ''}> Giá trên đơn bán đã gồm thuế GTGT</label>` : ''}
      </div>
      <section class="card flush">${rows.length ? `<div class="tbl-scroll" style="margin:0"><table class="lines inv-tbl"><thead><tr><th>Mã</th><th>Ngày</th><th>Đơn · lần giao</th><th>Khách</th><th>MST</th><th class="r">Tổng</th><th>Trạng thái</th><th>Số HĐ</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="click" data-id="${r.id}"><td><a href="#/hoa-don/${r.id}"><b>${esc(r.code)}</b></a></td><td>${fmtDate(day(r.requested_at))}</td>
          <td>${esc(orderOf(r)?.code || '')}${pickOf(r) ? ' · ' + esc(pickOf(r).code) : ''}</td><td>${esc(r.partner_name)}</td><td>${esc(r.tax_code || '')}</td>
          <td class="r">${money(r.total)}</td><td>${invPill(r)}</td><td>${esc([r.inv_series, r.inv_no].filter(Boolean).join(' '))}</td></tr>`).join('')}
        </tbody></table></div>` : `<div style="padding:16px">${D.empty(st.s === 'cho_xuat' ? 'Không có đề nghị nào đang chờ xuất' : 'Không có đề nghị nào')}</div>`}</section>
      ${notReq.length && st.s === 'cho_xuat' ? `<section class="card flush" style="margin-top:16px"><div class="card-head"><h2>Lần giao chưa đề nghị xuất hoá đơn</h2><span class="small">Bấm để mở phiếu, rồi "Đề nghị xuất hoá đơn"</span></div>
        <div class="tbl-scroll" style="margin:0"><table class="lines"><thead><tr><th>Phiếu xuất</th><th>Ngày giao</th><th>Đơn</th><th>Khách</th><th class="r">Số lượng</th></tr></thead><tbody>
        ${notReq.slice(0, 30).map(p => `<tr class="click" data-pk="${p.id}"><td><a href="#/kho/phieu/${p.id}">${esc(p.code)}</a></td><td>${fmtDate(day(p.done_at || p.pick_date))}</td><td>${esc(p.src_code)}</td><td>${esc(p.partner_name)}</td><td class="r">${num((p.items || []).reduce((s, i) => s + Number(i.qty), 0))}</td></tr>`).join('')}
        </tbody></table></div></section>` : ''}`;
    $$('#st button', v).forEach(b => { b.onclick = () => { st.s = b.dataset.s; list(v); }; });
    const inc = $('#incl', v);
    if (inc) inc.onchange = async () => { if (await D.attempt(() => D.Store.saveSetting('price_incl_vat', inc.checked), inc.checked ? 'Đề nghị mới: tách thuế từ giá đã gồm thuế' : 'Đề nghị mới: cộng thuế vào giá chưa thuế')) { await D.refresh(true); list(v); } else inc.checked = !inc.checked; };
    const qi = $('#q', v); qi.oninput = D.debounce(() => { st.q = qi.value; list(v); const x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 300);
    $$('tr[data-id]', v).forEach(tr => { tr.onclick = e => { if (!e.target.closest('a')) D.go('hoa-don/' + tr.dataset.id); }; });
    $$('tr[data-pk]', v).forEach(tr => { tr.onclick = e => { if (!e.target.closest('a')) D.go('kho/phieu/' + tr.dataset.pk); }; });
    $('#xls', v).onclick = () => D.writeBook('de-nghi-xuat-hoa-don', [
      ['Đề nghị', rows.map(r => ({ 'Mã': r.code, 'Ngày đề nghị': day(r.requested_at), 'Đơn': orderOf(r)?.code || '', 'Phiếu xuất': pickOf(r)?.code || '', 'Khách': r.partner_name, 'MST': r.tax_code, 'Địa chỉ': r.address,
        'Tiền hàng': Number(r.amount_untaxed), 'Thuế GTGT': Number(r.vat_amount), 'Tổng': Number(r.total), 'Trạng thái': INV[r.status]?.label, 'Ký hiệu HĐ': r.inv_series, 'Số HĐ': r.inv_no, 'Ngày HĐ': r.inv_date || '', 'Người đề nghị': D.nameOf(r.requested_by), 'Ghi chú': r.note }))],
      ['Dòng hàng', rows.flatMap(r => (r.lines || []).map(l => ({ 'Mã': r.code, 'Khách': r.partner_name, 'Sản phẩm': l.product_name, 'ĐVT': l.unit, 'Số lượng': Number(l.qty), 'Đơn giá': Number(l.price), 'Thành tiền': Number(l.amount), 'Thuế suất %': Number(l.vat_rate), 'Tiền thuế': Number(l.vat) })))]
    ]);
  }

  // ---------- Chi tiết 1 đề nghị ----------
  function detail(v, id) {
    D.nav = 'hoa-don';
    const r = invs().find(x => x.id === id);
    if (!r) { v.innerHTML = `<div class="card">${D.empty('Không tìm thấy đề nghị')}</div>`; return; }
    const o = orderOf(r), pk = pickOf(r);
    const canCancel = r.status !== 'huy' && (D.isMgr() || (r.requested_by === S.me.id && r.status === 'cho_xuat'));
    const lech = r.status === 'da_xuat' && r.inv_total != null && Math.abs(Number(r.inv_total) - Number(r.total)) > 1;
    v.innerHTML = `<div class="bc"><a href="#/hoa-don">Đề nghị xuất hoá đơn</a><span>/</span><b>${esc(r.code)}</b></div>
      <div class="doc-top"><div class="actbar">
        ${r.status !== 'huy' ? `<button class="btn ${r.status === 'cho_xuat' ? 'primary' : ''}" id="att">${r.status === 'cho_xuat' ? 'Gắn hoá đơn đã xuất' : 'Bổ sung file / số HĐ'}</button>` : ''}
        ${o ? `<a class="btn tint" href="#/ban-hang/${o.id}">Mở ${esc(o.code)}</a>` : ''}${pk ? `<a class="btn" href="#/kho/phieu/${pk.id}">Phiếu ${esc(pk.code)}</a>` : ''}
        <button class="btn" id="prn">In đề nghị</button>
        ${canCancel ? '<button class="btn danger" id="cancel">Huỷ đề nghị</button>' : ''}
      </div><div class="statusbar">${r.status === 'huy' ? '<span class="cur cancel">Đã huỷ</span>' : `<span class="${r.status === 'da_xuat' ? 'done' : 'cur'}">Chờ xuất</span><span class="${r.status === 'da_xuat' ? 'cur' : ''}">Đã xuất</span>`}</div></div>
      ${lech && !r.match_note ? `<div class="banner warn"><span>Tổng trên hoá đơn ${money(r.inv_total)} khác đề nghị ${money(r.total)}. Kiểm tra lại với kế toán.</span></div>` : ''}
      ${r.match_note ? `<div class="banner warn"><span>Lệch khi gắn hoá đơn: ${esc(r.match_note)}. Kiểm tra lại với kế toán.</span></div>` : ''}
      <div class="split">
        <div class="card split-l doc-sheet ro">
          <div class="doc-title"><span class="small">Đề nghị xuất hoá đơn · ${invPill(r)}</span><h1>${esc(r.code)}</h1></div>
          <div class="smart col"><div><span class="k">Tiền hàng</span><b>${money(r.amount_untaxed)}</b></div><div><span class="k">Thuế GTGT</span><b>${money(r.vat_amount)}</b></div><div class="cc"><span class="k">Tổng</span><b>${money(r.total)}</b></div></div>
          <fieldset class="fs"><legend>Người mua</legend>
            <div class="frow"><span>Khách</span><span class="fval ro-val">${esc(r.partner_name)}</span></div>
            <div class="frow"><span>Mã số thuế</span><span class="fval ro-val">${esc(r.tax_code || 'Chưa có')}</span></div>
            <div class="frow"><span>Địa chỉ</span><span class="fval ro-val">${esc(r.address || '')}</span></div>
            <div class="frow"><span>Người đề nghị</span><span class="fval ro-val">${esc(D.nameOf(r.requested_by))} · ${D.fmtDT(r.requested_at)}</span></div>
            ${r.note ? `<div class="frow"><span>Ghi chú</span><span class="fval ro-val">${esc(r.note)}</span></div>` : ''}
          </fieldset>
          <fieldset class="fs"><legend>Hoá đơn đã xuất</legend>
            <div class="frow"><span>Ký hiệu · số</span><span class="fval ro-val">${esc([r.inv_series, r.inv_no].filter(Boolean).join(' · ') || 'Chưa có')}</span></div>
            <div class="frow"><span>Ngày hoá đơn</span><span class="fval ro-val">${r.inv_date ? fmtDate(r.inv_date) : ''}</span></div>
            ${r.inv_total != null ? `<div class="frow"><span>Tổng trên HĐ</span><span class="fval ro-val">${money(r.inv_total)}</span></div>` : ''}
            <div class="frow"><span>File</span><span class="fval ro-val">${r.xml_path ? '<button type="button" class="btn sm" data-f="xml">Tải XML</button> ' : ''}${r.pdf_path ? '<button type="button" class="btn sm" data-f="pdf">Xem PDF</button>' : ''}${!r.xml_path && !r.pdf_path ? 'Chưa có' : ''}</span></div>
            ${r.attached_via ? `<div class="frow"><span>Gắn bởi</span><span class="fval ro-val">${r.attached_via === 'bot' ? 'Bot Telegram' : 'Tải lên trong app'}${r.done_at ? ' · ' + D.fmtDT(r.done_at) : ''}</span></div>` : ''}
          </fieldset>
        </div>
        <div class="split-r"><div class="card"><div class="tbl-scroll"><table class="lines"><thead><tr><th>Hàng hoá, dịch vụ</th><th class="r">SL</th><th class="r">Đơn giá</th><th class="r">Thành tiền</th><th class="r">Thuế</th></tr></thead><tbody>
          ${(r.lines || []).map(l => `<tr><td>${esc(l.product_name)}<small>${esc(l.unit || '')}</small></td><td class="r">${num(l.qty)}</td><td class="r">${money(l.price)}</td><td class="r">${money(l.amount)}</td><td class="r">${num(l.vat_rate)}%</td></tr>`).join('')}
          <tr class="sub"><td colspan="3" class="r">Cộng tiền hàng</td><td class="r">${money(r.amount_untaxed)}</td><td class="r">${money(r.vat_amount)}</td></tr>
        </tbody></table></div><p class="small muted" style="margin-top:8px">Đơn giá = giá trên đơn sau chiết khấu, ${S.settings.price_incl_vat === true ? 'đã tách thuế GTGT (cài đặt: giá trên đơn đã gồm thuế)' : 'chưa gồm thuế GTGT'}. Thuế suất theo ngày giao (8% tới hết 2026, 10% từ 2027; đổi bằng cài đặt "vat_out_rate").</p></div></div>
      </div>`;
    $$('[data-f]', v).forEach(b => { b.onclick = async () => {
      const path = r[b.dataset.f + '_path'];
      const url = await D.attempt(() => D.Store.invoiceFileUrl(path));
      if (!url) return;
      if (url.startsWith('data:')) { const a = document.createElement('a'); a.href = url; a.download = `${r.code}-${r.inv_no || 'hoa-don'}.${b.dataset.f}`; document.body.append(a); a.click(); a.remove(); }
      else window.open(url, '_blank', 'noopener');
    }; });
    const at = $('#att', v); if (at) at.onclick = () => attachSheet(r);
    $('#prn', v).onclick = () => D.printInvoiceRequest(r);
    const cn = $('#cancel', v);
    if (cn) cn.onclick = async () => {
      if (!(await D.confirm(`Huỷ ${r.code}?`, r.status === 'da_xuat' ? 'Đề nghị đã có hoá đơn. Huỷ ở đây không huỷ hoá đơn trên hệ thống hoá đơn điện tử: kế toán phải lập hoá đơn điều chỉnh/thay thế.' : 'Kế toán nhận tin huỷ trong group Việc.', 'Huỷ đề nghị'))) return;
      if (await D.attempt(() => D.Store.cancelInvoice(r.id, ''), 'Đã huỷ đề nghị')) { await D.refresh(true); D.route(); }
    };
  }

  function attachSheet(r) {
    D.sheet({
      title: `Gắn hoá đơn cho ${r.code}`,
      sub: 'Chọn file XML hoá đơn điện tử: số, ngày, MST, số tiền tự điền và được so với đề nghị. Kèm file PDF để xem nhanh.',
      submit: 'Gắn hoá đơn',
      body: `<div class="form-grid">
        <label class="field wide"><span>File XML hoá đơn</span><input type="file" name="xml" accept=".xml,text/xml,application/xml"></label>
        <label class="field wide"><span>File PDF (không bắt buộc)</span><input type="file" name="pdf" accept=".pdf,application/pdf"></label>
        <label class="field"><span>Ký hiệu</span><input name="inv_series" value="${esc(r.inv_series || '')}" placeholder="1C26TNT"></label>
        <label class="field"><span>Số hoá đơn</span><input name="inv_no" value="${esc(r.inv_no || '')}" inputmode="numeric"></label>
        <label class="field"><span>Ngày hoá đơn</span><input name="inv_date" type="date" value="${esc(r.inv_date || D.today())}"></label>
        <label class="field"><span>Tổng trên hoá đơn</span><input name="total" class="money" inputmode="numeric" value="${r.inv_total != null ? D.fmtMoneyInput(r.inv_total) : ''}" placeholder="${D.fmtMoneyInput(r.total)}"></label>
      </div><div id="xmlinfo" class="small" style="margin-top:8px"></div>`,
      onOpen: f => {
        f.xml.onchange = async () => {
          const file = f.xml.files[0]; if (!file) return;
          const x = D.parseEInvoiceXml(await file.text());
          const box = $('#xmlinfo', f);
          if (!x) { box.innerHTML = '<span class="neg">Không đọc được file XML hoá đơn. Vẫn gắn được, nhập số hoá đơn tay.</span>'; return; }
          f._x = x;
          if (x.inv_series) f.inv_series.value = x.inv_series; if (x.inv_no) f.inv_no.value = x.inv_no; if (x.inv_date) f.inv_date.value = x.inv_date; if (x.total) f.total.value = D.fmtMoneyInput(x.total);
          const w = [];
          const dg = s => String(s || '').replace(/\D/g, '');
          if (x.tax_code && dg(r.tax_code) && dg(x.tax_code) !== dg(r.tax_code)) w.push(`MST người mua ${x.tax_code} khác MST khách ${r.tax_code}`);
          if (x.untaxed != null && Math.abs(x.untaxed - Number(r.amount_untaxed)) > 1) w.push(`Tiền hàng ${money(x.untaxed)} khác đề nghị ${money(r.amount_untaxed)}`);
          if (x.total != null && Math.abs(x.total - Number(r.total)) > 1) w.push(`Tổng ${money(x.total)} khác đề nghị ${money(r.total)}`);
          box.innerHTML = w.length ? `<div class="banner warn"><span>${esc(w.join('. '))}. Vẫn gắn được; ghi chú sẽ lưu lại chỗ lệch.</span></div>` : '<span class="pos">Khớp MST và số tiền với đề nghị.</span>';
          f._warn = w.join('. ');
        };
      },
      onSubmit: async f => {
        const x = f._x || {};
        const files = { xml: f.xml.files[0] || null, pdf: f.pdf.files[0] || null };
        const meta = { inv_series: f.inv_series.value.trim(), inv_no: f.inv_no.value.trim(), inv_date: f.inv_date.value || null, total: f.total.value ? D.parseMoney(f.total.value) : (x.total ?? null),
          untaxed: x.untaxed ?? null, vat: x.vat ?? null, tax_code: x.tax_code || '', note: f._warn || '' };
        if (!meta.inv_no && !files.xml && !files.pdf) { D.toast('Nhập số hoá đơn hoặc chọn file', 'bad'); return false; }
        for (const k of ['xml', 'pdf']) if (files[k] && files[k].size > 10 * 1024 * 1024) { D.toast('File quá 10 MB', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.attachInvoice(r.id, meta, files), 'Đã gắn hoá đơn');
        if (!ok) return false;
        await D.refresh(true); D.route();
        return true;
      }
    });
  }

  // ---------- Đối soát cộng tác viên ----------
  // Khang chốt 05/12/2026: khách trả tiền cho NTK, NTK chi lại CTV. Giá giao CTV theo bảng giá CTV do NTK duyệt.
  // Phần CTV = chênh lệch (giá bán cho khách - giá giao CTV); thuế GTGT trên chênh lệch trừ vào phần CTV; khấu trừ thuế TNCN 10%.
  function settle(v) {
    if (!D.isMgr()) return D.go('hoa-hong');
    D.nav = 'doi-soat-ctv';
    const agents = (S.agents || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const st = D.filter('dsctv', { a: '', m: D.today().slice(0, 7) });
    if (!st.a && agents.length) st.a = String(agents[0].id);
    const ag = agents.find(a => String(a.id) === String(st.a));
    const pl = ag?.pricelist_id ? (S.pricelists || []).find(p => p.id === ag.pricelist_id) : null;
    const months = [...new Set(S.orders.map(o => String(o.order_date || '').slice(0, 7)).filter(Boolean).concat(D.today().slice(0, 7)))].sort().reverse();
    const ords = !ag ? [] : S.orders.filter(o => ['dang_giao', 'hoan_tat'].includes(o.status) && String(o.order_date || '').slice(0, 7) === st.m
      && (S.commissions || []).some(c => c.doc_id === o.id && c.recipient_type === 'ctv' && Number(c.agent_id) === ag.id)).sort((a, b) => String(a.order_date || '').localeCompare(String(b.order_date || '')));
    const rate = o => (S.settings.vat_out_rate != null && S.settings.vat_out_rate !== '' ? Number(S.settings.vat_out_rate) : String(o.order_date || D.today()) < '2027-01-01' ? 8 : 10);
    const rows = [];
    ords.forEach(o => {
      const k = Number(o.subtotal) > 0 ? Math.max(Number(o.subtotal) - Number(o.discount || 0), 0) / Number(o.subtotal) : 1;
      const paid = D.calc.payState(D.DOCS.order, o).left <= 0.5;
      o.items.filter(i => i.product_id && !D.isService(S.products.find(p => p.id === i.product_id) || {})).forEach(i => {
        const p = S.products.find(x => x.id === i.product_id);
        const sale = Math.round(D.lineAmt({ ...i, amount: null }) / Number(i.qty) * k);
        const rule = pl ? D.priceRuleIn(pl, i.product_id, i.qty, o.order_date) : null;
        const ctv = rule ? rule.net : Number(p?.price || 0);
        const diff = (sale - ctv) * Number(i.qty);
        // Giá đã gồm thuế: thuế nằm sẵn trong chênh lệch, tách ra; giá chưa thuế: thuế = chênh lệch × thuế suất
        const vat = diff > 0 ? Math.round(S.settings.price_incl_vat === true ? diff * rate(o) / (100 + rate(o)) : diff * rate(o) / 100) : 0;
        const after = diff - vat;
        const pit = after > 0 ? Math.round(after * 0.1) : 0;
        rows.push({ o, i, paid, sale, ctv, ruled: !!rule, diff, rateV: rate(o), vat, after, pit, net: after - pit });
      });
    });
    const T = k => rows.reduce((s, r) => s + r[k], 0);
    const ok = rows.filter(r => r.paid);
    const T2 = k => ok.reduce((s, r) => s + r[k], 0);
    v.innerHTML = `<div class="page-head"><div><h1>Đối soát cộng tác viên</h1><p class="sub">Khách trả tiền cho công ty, công ty chi lại cộng tác viên phần chênh lệch giữa giá bán và giá giao CTV, trừ thuế GTGT trên chênh lệch và khấu trừ thuế TNCN 10%. Chỉ đơn đã xuất kho có gắn CTV ở tab Hoa hồng của đơn.</p></div>
        <div class="acts"><button class="btn" id="xls">Xuất Excel</button><button class="btn" id="prn">In bảng đối soát</button></div></div>
      <div class="filters">
        <select id="ag" aria-label="Cộng tác viên">${agents.map(a => `<option value="${a.id}">${esc(a.name)}${a.active === false ? ' (ngừng)' : ''}</option>`).join('')}</select>
        <select id="mo" aria-label="Tháng">${months.map(m => `<option value="${m}">Tháng ${+m.slice(5)}/${m.slice(0, 4)}</option>`).join('')}</select>
        ${ag ? `<button type="button" class="btn sm" id="editag">${pl ? 'Bảng giá giao: ' + esc(pl.name) : 'Chọn bảng giá giao CTV'}</button>` : ''}
      </div>
      ${!agents.length ? `<div class="card">${D.empty('Chưa có cộng tác viên. Thêm ở Bán hàng › Cấu hình › Cộng tác viên.')}</div>` : `
      ${ag && !pl ? '<div class="banner warn"><span>Cộng tác viên này chưa có bảng giá giao CTV nên đang lấy giá niêm yết làm giá giao. Bấm "Chọn bảng giá giao CTV" để gán bảng giá NTK đã duyệt.</span></div>' : ''}
      <div class="kpis">
        <div class="kpi"><div class="k">Chênh lệch</div><div class="v">${money(T('diff'))}</div><div class="d">${num(ords.length)} đơn, ${num(rows.length)} dòng</div></div>
        <div class="kpi"><div class="k">Thuế GTGT trên chênh lệch</div><div class="v neg">${money(T('vat'))}</div><div class="d">trừ vào phần CTV</div></div>
        <div class="kpi"><div class="k">Khấu trừ TNCN 10%</div><div class="v neg">${money(T('pit'))}</div><div class="d">công ty nộp thay</div></div>
        <div class="kpi hero"><div class="k">Thực chi CTV</div><div class="v">${money(T2('net'))}</div><div class="d">đơn khách đã trả đủ${T('net') !== T2('net') ? ` · chờ thu: ${money(T('net') - T2('net'))}` : ''}</div></div>
      </div>
      <section class="card flush"><div class="card-head"><h2>Chi tiết theo dòng hàng</h2><span class="small">${esc(ag?.name || '')} · tháng ${+st.m.slice(5)}/${st.m.slice(0, 4)}</span></div>
        ${rows.length ? `<div class="tbl-scroll" style="margin:0"><table class="lines ds-tbl"><thead><tr><th>Đơn</th><th>Sản phẩm</th><th class="r">SL</th><th class="r">Giá bán</th><th class="r">Giá giao CTV</th><th class="r">Chênh lệch</th><th class="r">Thuế GTGT</th><th class="r">TNCN</th><th class="r">Thực nhận</th><th>Khách trả</th></tr></thead><tbody>
          ${rows.map(r => `<tr><td><a href="#/ban-hang/${r.o.id}">${esc(r.o.code)}</a><small>${fmtDate(r.o.order_date)} · ${esc(r.o.partner_name)}</small></td><td>${esc(r.i.product_name)}</td><td class="r">${num(r.i.qty)}</td>
            <td class="r">${money(r.sale)}</td><td class="r">${money(r.ctv)}${r.ruled ? '' : '<small>niêm yết</small>'}</td><td class="r ${r.diff < 0 ? 'neg' : ''}">${money(r.diff)}</td><td class="r">${money(r.vat)}<small>${num(r.rateV)}%</small></td><td class="r">${money(r.pit)}</td><td class="r"><b>${money(r.net)}</b></td>
            <td>${r.paid ? D.pill('Đã trả đủ', 'var(--good)') : D.pill('Chưa đủ', 'var(--orange)')}</td></tr>`).join('')}
          <tr class="sub"><td colspan="5" class="r">Tổng</td><td class="r">${money(T('diff'))}</td><td class="r">${money(T('vat'))}</td><td class="r">${money(T('pit'))}</td><td class="r">${money(T('net'))}</td><td></td></tr>
        </tbody></table></div>` : `<div style="padding:16px">${D.empty('Tháng này chưa có đơn đã xuất kho nào gắn cộng tác viên này')}</div>`}</section>
      ${ag ? `<p class="small muted" style="margin-top:10px">Tài khoản nhận tiền: ${esc(ag.bank_info || 'chưa có')}. Chi tiền: lập phiếu chi "Hoa hồng" ở Hoa hồng › Theo người hưởng hoặc Phiếu thu chi.</p>` : ''}`}`;
    if ($('#ag', v)) { $('#ag', v).value = st.a; $('#ag', v).onchange = e => { st.a = e.target.value; settle(v); }; }
    if ($('#mo', v)) { $('#mo', v).value = st.m; $('#mo', v).onchange = e => { st.m = e.target.value; settle(v); }; }
    const ea = $('#editag', v); if (ea) ea.onclick = () => D.editAgent(ag);
    $('#prn', v).onclick = () => D.printPage(`Bảng đối soát cộng tác viên: ${ag?.name || ''} · tháng ${+st.m.slice(5)}/${st.m.slice(0, 4)}`);
    $('#xls', v).onclick = () => D.writeBook(`doi-soat-ctv-${st.m}`, [['Đối soát', rows.map(r => ({ 'Cộng tác viên': ag?.name || '', 'Đơn': r.o.code, 'Ngày': r.o.order_date, 'Khách': r.o.partner_name, 'Sản phẩm': r.i.product_name, 'Số lượng': Number(r.i.qty),
      'Giá bán': r.sale, 'Giá giao CTV': r.ctv, 'Nguồn giá giao': r.ruled ? (pl?.name || '') : 'Giá niêm yết', 'Chênh lệch': r.diff, 'Thuế suất %': r.rateV, 'Thuế GTGT': r.vat, 'Khấu trừ TNCN': r.pit, 'Thực nhận': r.net, 'Khách đã trả đủ': r.paid ? 'Có' : 'Chưa' }))]]);
  }

  D.routes['hoa-don'] = (v, [b]) => (b ? detail(v, Number(b)) : list(v));
  D.routes['doi-soat-ctv'] = v => settle(v);
})();
