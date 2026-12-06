// Chiết khấu (chính sách như bảng giá Odoo) và Hoa hồng ăn chia (như Odoo Commissions): đủ thêm, xem, sửa, xoá
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, fmtDT, S, sum, today } = D;

  const ruleState = r => (!r.active ? { k: 'tat', label: 'Đã tắt', c: 'var(--gray)' }
    : r.to_date && r.to_date < today() ? { k: 'het', label: 'Hết hạn', c: 'var(--gray)' }
    : r.from_date && r.from_date > today() ? { k: 'sap', label: 'Sắp áp dụng', c: 'var(--s-xn)' }
    : { k: 'on', label: 'Đang hiệu lực', c: 'var(--s-ht)' });
  const ruleScope = r => {
    const cu = S.customers.find(c => c.id === r.customer_id), pr = S.products.find(p => p.id === r.product_id);
    if (r.kind === 'khach') return `Khách: ${cu ? cu.name : 'không còn'}`;
    if (r.kind === 'san_pham') return `Sản phẩm: ${pr ? pr.name : 'không còn'}`;
    if (r.kind === 'so_luong') return `${pr ? pr.name : 'Mọi sản phẩm'} từ ${num(r.min_qty)} ${pr ? pr.unit : 'đơn vị'}`;
    return `Đơn từ ${money(r.min_amount)}`;
  };
  const monthStart = () => D.ymd(new Date(Date.now() - 29 * 864e5)); // 30 ngày gần nhất

  // ================= Chiết khấu =================
  function discounts(v) {
    D.nav = 'chiet-khau';
    const mgr = D.isMgr();
    const os = S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && o.order_date >= monthStart());
    const list = sum(os, o => sum(o.items, i => i.qty * i.price));
    const lineDisc = list - sum(os, 'subtotal'), ordDisc = sum(os, 'discount');
    const byCust = {};
    os.forEach(o => { const d = sum(o.items, i => i.qty * i.price) - o.subtotal + Number(o.discount); if (d > 0) { const a = (byCust[o.partner_id || o.partner_name] ||= { name: o.partner_name, id: o.partner_id, v: 0, n: 0 }); a.v += d; a.n++; } });
    v.innerHTML = `${D.subnav(D.SUB.ban, 'chiet-khau')}
      <div class="page-head"><div><h1>Chính sách chiết khấu</h1><p class="sub">Chính sách chiết khấu tự gợi ý khi lập báo giá (lấy mức cao nhất khớp khách, sản phẩm, số lượng; chiết khấu đơn theo giá trị đơn). Vẫn sửa tay được trên từng đơn. Sửa tay ô CK % thì hệ thống không tự đổi dòng đó nữa.</p></div>
        <div class="acts"><span class="small">Hạn mức nhân viên tự cho: <b>${num(D.maxStaffDiscount())}%</b></span>${mgr ? '<button type="button" class="btn sm" id="limit">Sửa hạn mức</button>' : ''}</div></div>
      <div id="lv"></div>
      <div class="kpis" style="margin-top:16px">
        <div class="kpi hero"><div class="k">Chiết khấu đã cho 30 ngày qua</div><div class="v">${money(lineDisc + ordDisc)}</div><div class="d">${D.pct(lineDisc + ordDisc, list)} giá trị hàng theo giá bán</div></div>
        <div class="kpi"><div class="k">Chiết khấu dòng hàng</div><div class="v">${money(lineDisc)}</div><div class="d">${os.filter(o => o.items.some(i => i.discount > 0)).length} đơn</div></div>
        <div class="kpi"><div class="k">Chiết khấu đơn hàng</div><div class="v">${money(ordDisc)}</div><div class="d">${os.filter(o => o.discount > 0).length} đơn</div></div>
      </div>
      <div class="card"><h2>Khách được chiết khấu nhiều</h2>${D.chart.hbars(Object.values(byCust).sort((a, b) => b.v - a.v).slice(0, 6).map(x => ({ name: x.name, value: x.v, sub: `${x.n} đơn`, href: x.id ? `#/khach-hang/${x.id}` : '', color: 'var(--series-2)' })), { empty: '30 ngày qua chưa có chiết khấu' })}</div>`;
    const cu = r => S.customers.find(c => c.id === r.customer_id)?.name || '';
    const pr = r => S.products.find(x => x.id === r.product_id)?.name || '';
    const cond = r => (r.kind === 'so_luong' ? `Từ ${num(r.min_qty)}` : r.kind === 'don_hang' ? `Đơn từ ${money(r.min_amount)}` : '');
    D.listView($('#lv', v), {
      key: 'disc-rules', title: 'Chính sách chiết khấu',
      massEdit: [
        { key: 'percent', label: 'Chiết khấu %', type: 'number', mgr: true, apply: (r, x) => { if (x > 100) throw new Error('Chiết khấu tối đa 100%'); return D.Store.saveRow('discount_rules', { id: r.id, percent: x }); } },
        { key: 'to_date', label: 'Đến ngày', type: 'date', mgr: true, apply: (r, x) => D.Store.saveRow('discount_rules', { id: r.id, to_date: x || null }) },
        { key: 'active', label: 'Đang dùng', type: 'check', mgr: true, apply: (r, x) => D.Store.saveRow('discount_rules', { id: r.id, active: x }) }
      ],
      bulk: [
        { label: 'Ngừng dùng', mgr: true, only: r => r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('discount_rules', { id: r.id, active: false }), 'Đã ngừng dùng') },
        { label: 'Dùng lại', mgr: true, only: r => !r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('discount_rules', { id: r.id, active: true }), 'Đã dùng lại') },
        { label: 'Xoá', mgr: true, danger: true, confirm: rs => [`Xoá ${rs.length} chính sách?`, 'Đơn đã lập giữ nguyên chiết khấu đã áp. Muốn tạm ngưng thì chọn "Ngừng dùng".', 'Xoá'], run: rs => D.bulkRun(rs, r => D.Store.deleteRow('discount_rules', r.id), 'Đã xoá') }
      ],
      actions: mgr ? '<button type="button" class="btn primary" data-new>+ Tạo mới</button>' : '',
      rows: () => S.discount_rules,
      defaultOrder: (a, b) => b.percent - a.percent,
      defaultFilters: ['st:on'],
      ...(mgr ? { onRow: r => editRule(r) } : {}),
      columns: [
        { key: 'name', label: 'Tên', get: r => r.name, render: r => `<b>${esc(r.name)}</b>`, required: true },
        { key: 'kind', label: 'Loại', get: r => D.DISC_KIND[r.kind] },
        { key: 'scope', label: 'Áp cho', get: r => (r.kind === 'khach' ? cu(r) : ['san_pham', 'so_luong'].includes(r.kind) ? (pr(r) || 'Mọi sản phẩm') : 'Mọi đơn'), cls: 'clip' },
        { key: 'cond', label: 'Điều kiện', get: cond },
        { key: 'pct', label: 'Chiết khấu %', get: r => Number(r.percent), align: 'r', fmt: x => num(x) + '%' },
        { key: 'from', label: 'Từ ngày', get: r => r.from_date || '', fmt: fmtDate },
        { key: 'to', label: 'Đến ngày', get: r => r.to_date || '', fmt: fmtDate },
        { key: 'state', label: 'Trạng thái', get: r => ruleState(r).label, render: r => { const st = ruleState(r); return D.pill(st.label, st.c); } },
        { key: 'active', label: 'Đang dùng', get: r => (r.active ? 'Có' : 'Không'), optional: 'hide' },
        { key: 'note', label: 'Ghi chú', get: r => r.note, optional: 'hide', cls: 'clip' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: r => r.name }, { key: 'scope', label: 'Áp cho', get: r => cu(r) + ' ' + pr(r) }, { key: 'note', label: 'Ghi chú', get: r => r.note }],
      filters: [
        { key: 'st:on', group: 'Trạng thái', label: 'Đang hiệu lực', fn: r => ruleState(r).k === 'on' },
        { key: 'st:sap', group: 'Trạng thái', label: 'Sắp áp dụng', fn: r => ruleState(r).k === 'sap' },
        { key: 'st:het', group: 'Trạng thái', label: 'Hết hạn hoặc đã tắt', fn: r => ['het', 'tat'].includes(ruleState(r).k) },
        { key: 'act:1', group: 'Đang dùng', label: 'Đang dùng', fn: r => r.active },
        { key: 'act:0', group: 'Đang dùng', label: 'Ngừng dùng', fn: r => !r.active },
        ...Object.entries(D.DISC_KIND).map(([k, t]) => ({ key: 'k:' + k, group: 'Loại', label: t, fn: r => r.kind === k }))
      ],
      groupBys: [{ key: 'kind', label: 'Loại', get: r => D.DISC_KIND[r.kind] }, { key: 'state', label: 'Trạng thái', get: r => ruleState(r).label }, { key: 'active', label: 'Đang dùng', get: r => (r.active ? 'Đang dùng' : 'Ngừng dùng') }],
      pivotRow: 'kind', pivotMeasure: '__count'
    });
    const nb = $('[data-new]', v); if (nb) nb.onclick = () => editRule(null);
    const lm = $('#limit', v); if (lm) lm.onclick = () => D.sheet({
      title: 'Hạn mức chiết khấu nhân viên',
      sub: 'Tổng chiết khấu (dòng + đơn) trên giá bán mà nhân viên được tự cho. Vượt mức thì chỉ Quản lý lưu được đơn.',
      body: `<label class="field"><span>Hạn mức (%)</span><input name="pct" class="money qty" inputmode="decimal" value="${String(D.maxStaffDiscount()).replace('.', ',')}"></label>`,
      onSubmit: async form => {
        const x = D.parseQty(form.pct.value);
        if (!(x >= 0 && x <= 100)) { D.toast('Nhập từ 0 đến 100', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.saveSetting('staff_max_discount', x), 'Đã lưu hạn mức');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  function editRule(r) {
    const isNew = !r;
    r = r || { name: '', kind: 'khach', customer_id: null, product_id: null, min_qty: 0, min_amount: 0, percent: 5, from_date: null, to_date: null, active: true, note: '' };
    D.sheet({
      title: isNew ? 'Thêm chính sách chiết khấu' : 'Sửa chính sách chiết khấu',
      body: `<div class="form-grid">
        <label class="field wide"><span>Tên chính sách</span><input name="name" required value="${esc(r.name)}" placeholder="Khách sỉ, khuyến mãi tháng 12..."></label>
        <label class="field"><span>Loại</span><select name="kind">${Object.entries(D.DISC_KIND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label class="field"><span>Chiết khấu (%)</span><input name="percent" class="money qty" inputmode="decimal" value="${String(r.percent).replace('.', ',')}"></label>
        <label class="field wide k-khach"><span>Khách hàng</span><input type="hidden" name="customer_id"><input name="customer_txt" placeholder="Gõ tên hoặc số điện thoại"></label>
        <label class="field wide k-sp"><span>Sản phẩm <small class="k-sp-opt">(để trống = mọi sản phẩm)</small></span><input type="hidden" name="product_id"><input name="product_txt" placeholder="Gõ tên hoặc mã sản phẩm"></label>
        <label class="field k-sl"><span>Mua từ (số lượng)</span><input name="min_qty" class="money qty" inputmode="decimal" value="${String(r.min_qty || '').replace('.', ',')}"></label>
        <label class="field k-don"><span>Đơn từ (₫)</span><input name="min_amount" class="money" inputmode="numeric" value="${D.fmtMoneyInput(r.min_amount)}"></label>
        <label class="field"><span>Từ ngày (để trống = ngay)</span><input name="from_date" type="date" value="${esc(r.from_date || '')}"></label>
        <label class="field"><span>Đến ngày (để trống = không hạn)</span><input name="to_date" type="date" value="${esc(r.to_date || '')}"></label>
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(r.note)}"></label>
        <label class="check wide"><input type="checkbox" name="active" ${r.active ? 'checked' : ''}> Đang dùng</label></div>`,
      danger: !isNew ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá "${r.name}"?`, 'Đơn đã lập giữ nguyên chiết khấu đã áp. Muốn tạm ngưng thì bỏ chọn "Đang dùng".', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('discount_rules', r.id), 'Đã xoá chính sách');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } } : null,
      onOpen: form => {
        D.moneyBlur(form);
        form.kind.value = r.kind; form.customer_id.value = r.customer_id || ''; form.product_id.value = r.product_id || '';
        D.m2oPartner(form.customer_txt, 'customer', { value: r.customer_id, onPick: c => { form.customer_id.value = c ? c.id : ''; } });
        D.m2oProduct(form.product_txt, { value: r.product_id, onPick: p => { form.product_id.value = p ? p.id : ''; } });
        const sync = () => {
          const k = form.kind.value;
          $('.k-khach', form).hidden = k !== 'khach';
          $('.k-sp', form).hidden = !['san_pham', 'so_luong'].includes(k);
          $('.k-sp-opt', form).hidden = k !== 'so_luong';
          $('.k-sl', form).hidden = k !== 'so_luong';
          $('.k-don', form).hidden = k !== 'don_hang';
        };
        form.kind.onchange = sync; sync();
      },
      onSubmit: async form => {
        const k = form.kind.value;
        const row = {
          id: r.id, name: form.name.value.trim(), kind: k, percent: D.parseQty(form.percent.value),
          customer_id: k === 'khach' ? Number(form.customer_id.value) || null : null,
          product_id: ['san_pham', 'so_luong'].includes(k) ? Number(form.product_id.value) || null : null,
          min_qty: k === 'so_luong' ? D.parseQty(form.min_qty.value) : 0, min_amount: k === 'don_hang' ? D.parseMoney(form.min_amount.value) : 0,
          from_date: form.from_date.value || null, to_date: form.to_date.value || null, active: form.active.checked, note: form.note.value.trim()
        };
        if (!row.name) { D.toast('Nhập tên chính sách', 'bad'); return false; }
        if (!(row.percent > 0 && row.percent <= 100)) { D.toast('Chiết khấu phải từ trên 0 đến 100%', 'bad'); return false; }
        if (k === 'khach' && !row.customer_id) { D.toast('Chọn khách hàng', 'bad'); return false; }
        if (k === 'san_pham' && !row.product_id) { D.toast('Chọn sản phẩm', 'bad'); return false; }
        if (k === 'so_luong' && !(row.min_qty > 0)) { D.toast('Nhập số lượng tối thiểu', 'bad'); return false; }
        if (k === 'don_hang' && !(row.min_amount > 0)) { D.toast('Nhập giá trị đơn tối thiểu', 'bad'); return false; }
        if (row.from_date && row.to_date && row.to_date < row.from_date) { D.toast('Ngày kết thúc trước ngày bắt đầu', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.saveRow('discount_rules', row), isNew ? 'Đã thêm chính sách' : 'Đã lưu');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  // ================= Hoa hồng =================
  const allLines = () => S.commissions.map(l => { const o = S.orders.find(x => x.id === l.doc_id); return { l, o, st: D.commStatus(l, o), amt: o ? D.commAmount(l, o) : Number(l.paid_amount || 0) }; })
    .filter(x => x.o && (D.isMgr() || x.l.profile_id === S.me.id));
  const head = (title, sub, acts = '') => `${D.subnav(D.SUB.ban, 'hoa-hong')}
    <div class="page-head"><div><h1>${title}</h1><p class="sub">${sub}</p></div>${acts ? `<div class="acts">${acts}</div>` : ''}</div><div id="lv"></div>`;

  function summary(v) {
    D.nav = 'hoa-hong';
    const mgr = D.isMgr();
    const ls = allLines().filter(x => x.st !== 'huy' || x.l.payment_id);
    const people = {};
    ls.forEach(x => {
      const k = D.recipientKey(x.l);
      const p = (people[k] ||= { id: k, k, name: x.l.recipient_name, type: x.l.recipient_type, agent_id: x.l.agent_id, profile_id: x.l.profile_id, n: 0, tam: 0, du: 0, chi: 0, ids: [] });
      if (x.st === 'bao_gia') return;
      p.n++;
      if (x.st === 'tam_tinh') p.tam += x.amt;
      if (x.st === 'du_dieu_kien') { p.du += x.amt; p.ids.push(x.l.id); }
      if (x.st === 'da_chi') p.chi += x.amt;
    });
    const rows = Object.values(people).filter(p => p.n);
    const T = k => sum(rows, k);
    const month = ls.filter(x => x.o.order_date >= monthStart() && ['tam_tinh', 'du_dieu_kien', 'da_chi'].includes(x.st));
    v.innerHTML = `${head('Hoa hồng theo người hưởng', mgr ? 'Hoa hồng chia theo từng đơn cho nhân viên và cộng tác viên. Tạm tính khi đơn được xác nhận, đủ điều kiện chi khi khách trả đủ tiền, chi xong thì ghi phiếu chi.' : 'Hoa hồng của bạn trên các đơn. Quản lý chi hoa hồng khi khách đã trả đủ tiền.')}
      <div class="kpis" style="margin-top:16px">
        <div class="kpi hero"><div class="k">Đủ điều kiện, chưa chi</div><div class="v">${money(T('du'))}</div><div class="d">${rows.filter(p => p.du).length} người đang chờ</div></div>
        <div class="kpi"><div class="k">Tạm tính (khách chưa trả đủ)</div><div class="v">${money(T('tam'))}</div><div class="d">chờ thu tiền</div></div>
        <div class="kpi"><div class="k">Đã chi</div><div class="v">${money(T('chi'))}</div><div class="d">từ trước tới nay</div></div>
        <div class="kpi"><div class="k">Phát sinh 30 ngày qua</div><div class="v">${money(sum(month, 'amt'))}</div><div class="d">${month.length} dòng hoa hồng</div></div>
      </div>`;
    const host = $('#lv', v);
    D.listView(host, {
      key: 'comm-sum', title: 'Hoa hồng theo người hưởng',
      rowKey: p => p.k,
      bulk: [{ label: 'Chi hoa hồng', mgr: true, only: p => p.du > 0, none: 'Người được chọn chưa có hoa hồng đủ điều kiện chi',
        run: rs => { if (rs.length > 1) { D.toast('Mỗi phiếu chi chỉ cho 1 người hưởng: chọn 1 người rồi bấm lại', 'bad'); return 'keep'; } payout(rs[0]); return 'keep'; } }],
      rows: () => rows,
      defaultOrder: (a, b) => (b.du + b.tam) - (a.du + a.tam),
      rowHref: p => `#/hoa-hong/chi-tiet`,
      columns: [
        { key: 'name', label: 'Người hưởng', get: p => p.name, render: p => `<b>${esc(p.name)}</b>`, required: true },
        { key: 'type', label: 'Loại', get: p => (p.type === 'ctv' ? 'Cộng tác viên' : 'Nhân viên') },
        { key: 'n', label: 'Số đơn', get: p => p.n, align: 'r', fmt: num },
        { key: 'tam', label: 'Tạm tính', get: p => p.tam, align: 'r', sum: true },
        { key: 'du', label: 'Đủ điều kiện', get: p => p.du, align: 'r', sum: true, metaSum: true, render: p => `<b class="${p.du ? 'owe' : ''}">${money(p.du)}</b>` },
        { key: 'chi', label: 'Đã chi', get: p => p.chi, align: 'r', sum: true },
        ...(mgr ? [{ key: 'pay', label: '', get: () => '', render: p => (p.du > 0 ? `<button type="button" class="btn sm primary" data-pay="${esc(p.k)}">Chi ${D.short(p.du)}</button>` : '') }] : [])
      ],
      searchFields: [{ key: 'name', label: 'Người hưởng', get: p => p.name }],
      filters: [
        { key: 'du', group: 'Tình trạng', label: 'Có tiền chờ chi', fn: p => p.du > 0 },
        { key: 'tam', group: 'Tình trạng', label: 'Có tạm tính', fn: p => p.tam > 0 },
        { key: 't:nv', group: 'Loại', label: 'Nhân viên', fn: p => p.type !== 'ctv' },
        { key: 't:ctv', group: 'Loại', label: 'Cộng tác viên', fn: p => p.type === 'ctv' }
      ],
      groupBys: [{ key: 'type', label: 'Loại', get: p => (p.type === 'ctv' ? 'Cộng tác viên' : 'Nhân viên') }],
      pivotRow: 'type', pivotMeasure: 'du'
    });
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-pay]');
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      payout(people[b.dataset.pay]);
    }, true);
  }

  function payout(p, onlyIds) {
    const items = allLines().filter(x => D.recipientKey(x.l) === p.k && x.st === 'du_dieu_kien').sort((a, b) => a.o.order_date.localeCompare(b.o.order_date));
    D.sheet({
      title: `Chi hoa hồng cho ${p.name}`, wide: true,
      sub: 'Chọn các đơn đủ điều kiện (khách đã trả đủ). Hệ thống tạo 1 phiếu chi "Chi hoa hồng" và đánh dấu các dòng đã chi.',
      body: `<div class="count-list">${items.map(x => `<label class="count-row"><span><input type="checkbox" value="${x.l.id}" data-amt="${x.amt}" ${!onlyIds || onlyIds.includes(x.l.id) ? 'checked' : ''}> <b>${esc(x.o.code)}</b> · ${fmtDate(x.o.order_date)} · ${esc(x.o.partner_name)}<small>${num(x.l.rate)}% ${D.COMM_BASE[x.l.base].toLowerCase()}</small></span><b class="num">${money(x.amt)}</b></label>`).join('')}</div>
        <div class="totals" style="margin-top:12px"><div class="big"><span>Tổng chi</span><span id="ptot"></span></div></div>
        <div class="form-grid" style="margin-top:12px">
          <label class="field"><span>Ngày chi</span><input name="pay_date" type="date" value="${today()}"></label>
          <label class="field"><span>Hình thức</span><select name="method">${Object.entries(D.METHOD).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <label class="field wide"><span>Ghi chú</span><input name="note" value="Chi hoa hồng ${esc(p.name)}"></label></div>
        ${p.type === 'ctv' ? `<p class="small">${esc(S.agents.find(a => a.id === p.agent_id)?.bank_info || '')}</p>` : ''}`,
      submit: 'Lập phiếu chi',
      onOpen: form => {
        const t = () => { $('#ptot', form).textContent = money(sum($$('input[type=checkbox]:checked', form), i => +i.dataset.amt)); };
        form.addEventListener('change', t); t();
        form.method.value = 'chuyen_khoan';
      },
      onSubmit: async form => {
        const ids = $$('input[type=checkbox]:checked', form).map(i => +i.value);
        if (!ids.length) { D.toast('Chọn ít nhất 1 đơn', 'bad'); return false; }
        if (D.isLocked(form.pay_date.value)) { D.toast('Ngày chi thuộc kỳ đã chốt sổ', 'bad'); return false; }
        const pay = await D.attempt(() => D.Store.payCommissions(ids, { pay_date: form.pay_date.value, method: form.method.value, note: form.note.value.trim() }));
        if (!pay) return false;
        D.toast(`Đã lập ${pay.code} ${money(pay.amount)}`, 'good');
        await D.refresh(true); D.route();
        return true;
      }
    });
  }

  function details(v) {
    D.nav = 'hoa-hong/chi-tiet';
    const mgr = D.isMgr();
    const ls = allLines().map((x, i) => ({ ...x, id: x.l.id || i }));
    v.innerHTML = head('Hoa hồng chi tiết từng đơn', 'Mỗi dòng là phần hoa hồng của 1 người trên 1 đơn. Sửa tỷ lệ, thêm bớt người hưởng ở tab Hoa hồng của đơn.');
    D.listView($('#lv', v), {
      key: 'comm-lines', title: 'Hoa hồng chi tiết',
      ...(mgr ? { bulk: [{ label: 'Chi hoa hồng', mgr: true, only: x => x.st === 'du_dieu_kien', none: 'Chỉ chi được dòng "Đủ điều kiện" (khách đã trả đủ)',
        run: rs => {
          const keys = [...new Set(rs.map(x => D.recipientKey(x.l)))];
          if (keys.length > 1) { D.toast('Các dòng chọn thuộc nhiều người hưởng. Mỗi phiếu chi chỉ cho 1 người: nhóm theo Người hưởng rồi chọn dòng của 1 người.', 'bad'); return 'keep'; }
          const l = rs[0].l;
          payout({ k: keys[0], name: l.recipient_name, type: l.recipient_type, agent_id: l.agent_id }, rs.map(x => x.l.id));
          return 'keep';
        } }] } : {}),
      rows: () => ls,
      defaultOrder: (a, b) => b.o.order_date.localeCompare(a.o.order_date) || b.o.id - a.o.id,
      rowHref: x => `#/ban-hang/${x.o.id}`,
      columns: [
        { key: 'code', label: 'Đơn', get: x => x.o.code, render: x => `<b>${esc(x.o.code)}</b>`, required: true },
        { key: 'date', label: 'Ngày', get: x => x.o.order_date, fmt: fmtDate },
        { key: 'cust', label: 'Khách', get: x => x.o.partner_name },
        { key: 'total', label: 'Tổng đơn', get: x => Number(x.o.total), align: 'r', fmt: money, optional: 'hide' },
        { key: 'who', label: 'Người hưởng', get: x => x.l.recipient_name },
        { key: 'type', label: 'Loại', get: x => (x.l.recipient_type === 'ctv' ? 'Cộng tác viên' : 'Nhân viên'), optional: 'hide' },
        { key: 'base', label: 'Cơ sở', get: x => D.COMM_BASE[x.l.base] },
        { key: 'rate', label: 'Tỷ lệ', get: x => Number(x.l.rate), align: 'r', fmt: r => num(r) + '%' },
        { key: 'amt', label: 'Tiền hoa hồng', get: x => (['huy', 'bao_gia'].includes(x.st) ? 0 : x.amt), align: 'r', sum: true, metaSum: true },
        { key: 'st', label: 'Tình trạng', get: x => D.COMM[x.st].label, render: x => D.pill(D.COMM[x.st].label, D.COMM[x.st].c) },
        { key: 'pay', label: 'Phiếu chi', get: x => S.payments.find(p => p.id === x.l.payment_id)?.code || '', render: x => { const p = S.payments.find(y => y.id === x.l.payment_id); return p ? esc(p.code) : '<span class="muted">-</span>'; } },
        { key: 'paid', label: 'Ngày chi', get: x => (x.l.paid_at || '').slice(0, 10), fmt: fmtDate, optional: 'hide' }
      ],
      searchFields: [{ key: 'code', label: 'Đơn', get: x => x.o.code }, { key: 'cust', label: 'Khách', get: x => x.o.partner_name }, { key: 'who', label: 'Người hưởng', get: x => x.l.recipient_name }],
      filters: [
        ...Object.entries(D.COMM).map(([k, c]) => ({ key: 'st:' + k, group: 'Tình trạng', label: c.label, fn: x => x.st === k })),
        ...(mgr ? [{ key: 'mine', group: 'Người hưởng', label: 'Của tôi', fn: x => x.l.profile_id === S.me.id }] : []),
        ...D.dateFilters(x => x.o.order_date)
      ],
      groupBys: [
        { key: 'who', label: 'Người hưởng', get: x => x.l.recipient_name },
        { key: 'st', label: 'Tình trạng', get: x => D.COMM[x.st].label },
        { key: 'base', label: 'Cơ sở', get: x => D.COMM_BASE[x.l.base] },
        ...D.dateGroups('date', 'Ngày đơn', x => x.o.order_date)
      ],
      pivotRow: 'who', pivotCol: 'st', pivotMeasure: 'amt'
    });
  }

  function plans(v) {
    if (!D.isMgr()) return D.go('hoa-hong');
    D.nav = 'hoa-hong/chinh-sach';
    v.innerHTML = head('Chính sách hoa hồng', 'Mẫu tỷ lệ hoa hồng. Chính sách "mặc định" tự áp cho người lập đơn; các chính sách khác chọn nhanh khi thêm người hưởng trên đơn. Đổi chính sách không làm đổi đơn cũ.');
    const used = p => S.commissions.filter(l => l.plan_id === p.id).length;
    D.listView($('#lv', v), {
      key: 'comm-plans', title: 'Chính sách hoa hồng',
      bulk: [
        { label: 'Ngừng dùng', mgr: true, only: r => r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('commission_plans', { id: r.id, active: false }), 'Đã ngừng dùng') },
        { label: 'Dùng lại', mgr: true, only: r => !r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('commission_plans', { id: r.id, active: true }), 'Đã dùng lại') },
        { label: 'Xoá', mgr: true, danger: true, confirm: rs => [`Xoá ${rs.length} chính sách hoa hồng?`, 'Dòng hoa hồng đã tính trên đơn giữ nguyên tỷ lệ, chỉ bỏ liên kết tới chính sách.', 'Xoá'], run: rs => D.bulkRun(rs, p => D.Store.deleteRow('commission_plans', p.id), 'Đã xoá') }
      ],
      actions: '<button type="button" class="btn primary" data-new>+ Tạo mới</button>',
      rows: () => S.commission_plans,
      defaultOrder: (a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name, 'vi'),
      onRow: p => editPlan(p),
      columns: [
        { key: 'name', label: 'Tên', get: p => p.name, render: p => `<b>${esc(p.name)}</b>${p.is_default ? ' <span class="tag accent">Mặc định</span>' : ''}`, required: true },
        { key: 'apply', label: 'Áp cho', get: p => D.COMM_APPLY[p.applies_to] },
        { key: 'base', label: 'Tính trên', get: p => D.COMM_BASE[p.base] },
        { key: 'rate', label: 'Tỷ lệ', get: p => Number(p.rate), align: 'r', fmt: r => num(r) + '%' },
        { key: 'used', label: 'Dòng đã dùng', get: used, align: 'r', fmt: num },
        { key: 'active', label: 'Đang dùng', get: p => (p.active ? 'Đang dùng' : 'Đã tắt'), render: p => (p.active ? D.pill('Đang dùng', 'var(--s-ht)') : D.pill('Đã tắt', 'var(--gray)')) },
        { key: 'note', label: 'Ghi chú', get: p => p.note, cls: 'clip' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: p => p.name }, { key: 'note', label: 'Ghi chú', get: p => p.note }],
      filters: [
        { key: 'a:1', group: 'Đang dùng', label: 'Đang dùng', fn: p => p.active },
        { key: 'a:0', group: 'Đang dùng', label: 'Đã tắt', fn: p => !p.active },
        ...Object.entries(D.COMM_APPLY).map(([k, t]) => ({ key: 'ap:' + k, group: 'Áp cho', label: t, fn: p => p.applies_to === k }))
      ],
      groupBys: [{ key: 'apply', label: 'Áp cho', get: p => D.COMM_APPLY[p.applies_to] }, { key: 'base', label: 'Tính trên', get: p => D.COMM_BASE[p.base] }],
      pivotRow: 'apply', pivotMeasure: '__count'
    });
    $('[data-new]', v).onclick = () => editPlan(null);
  }
  function editPlan(p) {
    const isNew = !p;
    p = p || { name: '', applies_to: 'nhan_vien', base: 'doanh_thu', rate: 3, is_default: false, active: true, note: '' };
    D.sheet({
      title: isNew ? 'Thêm chính sách hoa hồng' : 'Sửa chính sách hoa hồng',
      body: `<div class="form-grid">
        <label class="field wide"><span>Tên</span><input name="name" value="${esc(p.name)}" placeholder="Nhân viên bán hàng, CTV giới thiệu..."></label>
        <label class="field"><span>Áp cho</span><select name="applies_to">${Object.entries(D.COMM_APPLY).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label class="field"><span>Tính trên</span><select name="base"><option value="doanh_thu">Doanh thu hàng (sau chiết khấu, không gồm ship)</option>${D.canSeeMargin() || p.base === 'lai_gop' ? '<option value="lai_gop">Lãi gộp</option>' : ''}</select></label>
        <label class="field"><span>Tỷ lệ (%)</span><input name="rate" class="money qty" inputmode="decimal" value="${String(p.rate).replace('.', ',')}"></label>
        <label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" name="is_default" ${p.is_default ? 'checked' : ''}> Mặc định cho người lập đơn</label>
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(p.note)}"></label>
        <label class="check wide"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Đang dùng</label></div>`,
      danger: !isNew ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá "${p.name}"?`, 'Các đơn đã chia hoa hồng theo chính sách này giữ nguyên tỷ lệ.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('commission_plans', p.id), 'Đã xoá');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } } : null,
      onOpen: form => { form.applies_to.value = p.applies_to; form.base.value = p.base; },
      onSubmit: async form => {
        const row = { id: p.id, name: form.name.value.trim(), applies_to: form.applies_to.value, base: form.base.value, rate: D.parseQty(form.rate.value), is_default: form.is_default.checked, active: form.active.checked, note: form.note.value.trim() };
        if (!row.name) { D.toast('Nhập tên', 'bad'); return false; }
        if (!(row.rate >= 0 && row.rate <= 100)) { D.toast('Tỷ lệ từ 0 đến 100%', 'bad'); return false; }
        if (row.is_default && row.applies_to === 'ctv') { D.toast('Chính sách mặc định phải áp cho nhân viên', 'bad'); return false; }
        if (row.is_default) for (const x of S.commission_plans.filter(x => x.is_default && x.id !== p.id)) await D.Store.saveRow('commission_plans', { ...x, is_default: false });
        const ok = await D.attempt(() => D.Store.saveRow('commission_plans', row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  function agents(v) {
    if (!D.isMgr()) return D.go('hoa-hong');
    D.nav = 'hoa-hong/ctv';
    const ls = allLines();
    const st = a => { const x = ls.filter(y => y.l.agent_id === a.id); return { n: x.filter(y => !['huy', 'bao_gia'].includes(y.st)).length, du: sum(x.filter(y => y.st === 'du_dieu_kien'), 'amt'), tam: sum(x.filter(y => y.st === 'tam_tinh'), 'amt'), chi: sum(x.filter(y => y.st === 'da_chi'), 'amt') }; };
    v.innerHTML = head('Cộng tác viên', 'Cộng tác viên, đối tác giới thiệu khách. Gắn họ vào đơn ở tab Hoa hồng của đơn để chia hoa hồng.');
    D.listView($('#lv', v), {
      key: 'agents', title: 'Cộng tác viên',
      massEdit: [
        { key: 'note', label: 'Ghi chú', type: 'textarea', mgr: true, apply: (r, x) => D.Store.saveRow('agents', { id: r.id, note: x }) },
        { key: 'active', label: 'Đang hợp tác', type: 'check', mgr: true, apply: (r, x) => D.Store.saveRow('agents', { id: r.id, active: x }) }
      ],
      bulk: [
        { label: 'Ngừng hợp tác', mgr: true, only: r => r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('agents', { id: r.id, active: false }), 'Đã ngừng hợp tác') },
        { label: 'Hợp tác lại', mgr: true, only: r => !r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('agents', { id: r.id, active: true }), 'Đã hợp tác lại') },
        { label: 'Xoá', mgr: true, danger: true, confirm: rs => [`Xoá ${rs.length} cộng tác viên?`, 'Cộng tác viên đã có hoa hồng trên đơn sẽ không xoá được (bỏ qua và báo lỗi). Nên chọn "Ngừng hợp tác".', 'Xoá'], run: rs => D.bulkRun(rs, a => D.Store.deleteRow('agents', a.id), 'Đã xoá') }
      ],
      actions: '<button type="button" class="btn primary" data-new>+ Tạo mới</button>',
      rows: () => S.agents,
      defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      onRow: a => editAgent(a),
      columns: [
        { key: 'name', label: 'Họ tên', get: a => a.name, render: a => `<b>${esc(a.name)}</b>`, required: true },
        { key: 'phone', label: 'Điện thoại', get: a => a.phone },
        { key: 'email', label: 'Email', get: a => a.email, optional: 'hide' },
        { key: 'bank', label: 'Tài khoản nhận tiền', get: a => a.bank_info, cls: 'clip' },
        { key: 'n', label: 'Số đơn', get: a => st(a).n, align: 'r', fmt: num },
        { key: 'tam', label: 'Tạm tính', get: a => st(a).tam, align: 'r', sum: true },
        { key: 'du', label: 'Chờ chi', get: a => st(a).du, align: 'r', sum: true },
        { key: 'chi', label: 'Đã chi', get: a => st(a).chi, align: 'r', sum: true },
        { key: 'active', label: 'Tình trạng', get: a => (a.active ? 'Đang hợp tác' : 'Ngừng hợp tác'), render: a => (a.active ? D.pill('Đang hợp tác', 'var(--s-ht)') : D.pill('Ngừng hợp tác', 'var(--gray)')) },
        { key: 'note', label: 'Ghi chú', get: a => a.note, optional: 'hide', cls: 'clip' }
      ],
      searchFields: [{ key: 'name', label: 'Họ tên', get: a => a.name }, { key: 'phone', label: 'Điện thoại', get: a => a.phone }],
      filters: [
        { key: 'a:1', group: 'Tình trạng', label: 'Đang hợp tác', fn: a => a.active },
        { key: 'a:0', group: 'Tình trạng', label: 'Ngừng hợp tác', fn: a => !a.active },
        { key: 'du', group: 'Hoa hồng', label: 'Có tiền chờ chi', fn: a => st(a).du > 0 }
      ],
      groupBys: [{ key: 'active', label: 'Tình trạng', get: a => (a.active ? 'Đang hợp tác' : 'Ngừng hợp tác') }],
      pivotRow: 'active', pivotMeasure: 'du'
    });
    $('[data-new]', v).onclick = () => editAgent(null);
  }
  function editAgent(a) {
    const isNew = !a;
    a = a || { name: '', phone: '', email: '', bank_info: '', note: '', active: true };
    D.sheet({
      title: isNew ? 'Thêm cộng tác viên' : 'Sửa cộng tác viên',
      body: `<div class="form-grid">
        <label class="field wide"><span>Họ tên</span><input name="name" value="${esc(a.name)}"></label>
        <label class="field"><span>Số điện thoại</span><input name="phone" type="tel" inputmode="tel" value="${esc(a.phone)}"></label>
        <label class="field"><span>Email</span><input name="email" type="email" value="${esc(a.email)}"></label>
        <label class="field wide"><span>Tài khoản nhận tiền</span><input name="bank_info" value="${esc(a.bank_info)}" placeholder="Ngân hàng, số tài khoản"></label>
        <label class="field wide"><span>Bảng giá giao CTV</span><select name="pricelist_id"><option value="">Chưa chọn (lấy giá niêm yết)</option>${(S.pricelists || []).filter(x => x.active !== false || x.id === a.pricelist_id).map(x => `<option value="${x.id}" ${x.id === a.pricelist_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(a.note)}"></label>
        <label class="check wide"><input type="checkbox" name="active" ${a.active ? 'checked' : ''}> Đang hợp tác</label></div>`,
      danger: !isNew ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá ${a.name}?`, 'Chỉ xoá được khi chưa có hoa hồng trên đơn nào; nếu đã có, bỏ chọn "Đang hợp tác".', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('agents', a.id), 'Đã xoá');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } } : null,
      onSubmit: async form => {
        const row = { id: a.id, name: form.name.value.trim(), phone: form.phone.value.trim(), email: form.email.value.trim(), bank_info: form.bank_info.value.trim(), note: form.note.value.trim(), active: form.active.checked, pricelist_id: Number(form.pricelist_id.value) || null };
        if (!row.name) { D.toast('Nhập họ tên', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.saveRow('agents', row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  D.editAgent = a => editAgent(a);
  D.routes['chiet-khau'] = v => discounts(v);
  D.routes['hoa-hong'] = (v, [b]) => (b === 'chi-tiet' ? details(v) : b === 'chinh-sach' ? plans(v) : b === 'ctv' ? agents(v) : summary(v));
})();
