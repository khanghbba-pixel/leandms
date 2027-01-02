// Chứng từ: Đơn bán và Đơn mua dùng chung danh sách, chi tiết, biểu mẫu
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, fmtDT, today, sum, S, parseMoney, parseQty, fmtMoneyInput, norm } = D;

  const subOf = cfg => (cfg.type === 'order' ? D.SUB.ban : D.SUB.mua);

  // ================= Danh sách (kiểu Odoo) =================
  function docList(v, cfg, params) {
    const thu = cfg.type === 'order', mgr = D.isMgr();
    const ps = o => D.calc.payState(cfg, o);
    // Bản 9.1: nợ quá hạn (NQH) của 1 đơn bán = số còn phải thu khi đơn đã quá số ngày được nợ (hồ sơ khách, nhóm, mặc định; chưa đặt thì 30 ngày)
    const nqh = o => {
      if (!thu || !cfg.counted.includes(o.status)) return 0;
      const l = ps(o)?.left || 0; if (l <= 0) return 0;
      const c = S.customers.find(x => x.id === o.partner_id), dd = (D.debtTerms ? D.debtTerms(c).days : null) ?? 30;
      return D.daysSince(o.order_date) > dd ? l : 0;
    };
    const payKey = o => { const p = ps(o); return !p ? 'Đã huỷ' : p.left <= 0 ? (thu ? 'Đã thu đủ' : 'Đã trả đủ') : p.paid > 0 ? (thu ? 'Thu một phần' : 'Trả một phần') : (thu ? 'Chưa thu' : 'Chưa trả'); };
    const listVal = o => sum(o.items, i => Number(i.qty) * Number(i.price));
    const discVal = o => Math.round(listVal(o) - o.subtotal + Number(o.discount));
    const columns = [
      { key: 'code', label: 'Mã', get: o => o.code, render: o => `<b>${esc(o.code)}</b>`, required: true },
      { key: 'date', label: thu ? 'Ngày đơn' : 'Ngày đặt', get: o => o.order_date, fmt: fmtDate },
      ...(!thu ? [{ key: 'expected', label: 'Dự kiến nhận', get: o => o.expected_date || '', fmt: fmtDate, optional: 'hide' }] : []),
      { key: 'partner', label: cfg.partnerLabel, get: o => o.partner_name, render: o => `<b>${esc(o.partner_name)}</b>` },
      { key: 'phone', label: 'Điện thoại', get: o => o.phone, optional: 'hide' },
      { key: 'products', label: 'Sản phẩm', get: o => o.items.map(i => i.product_name).join(', '), optional: 'hide', cls: 'clip' },
      { key: 'status', label: 'Trạng thái', get: o => cfg.STATUS[o.status]?.label, render: o => D.statusPill(cfg, o.status), optional: thu ? 'hide' : undefined },
      ...(thu ? [{ key: 'stage', label: 'Giai đoạn', get: o => D.STAGES[D.stageOf(o)].label, render: o => `${D.pill(D.STAGES[D.stageOf(o)].label, D.STAGES[D.stageOf(o)].c)}${D.isOverdue(o) ? ' <span class="kc-flag warn">quá hạn</span>' : ''}${o.help_reason ? ' <span class="kc-flag">cần hỗ trợ</span>' : ''}${D.datTruoc(o) ? ` <span class="kc-flag warn">${esc(D.datTruocChu(o))}</span>` : ''}` },
        { key: 'sdays', label: 'Ngày ở giai đoạn', get: o => (['thu_du', 'huy'].includes(D.stageOf(o)) ? null : D.stageDays(o)), align: 'r', fmt: x => (x == null ? '' : num(x)), optional: 'hide' },
        { key: 'lost', label: 'Lý do mất đơn', get: o => (o.status === 'huy' ? D.LOST[o.lost_reason] || 'Chưa ghi' : ''), optional: 'hide' }] : []),
      ...(thu ? [{ key: 'kenh', label: 'Nguồn đơn', get: o => D.KENH[o.kenh] || '', optional: 'hide' }] : []),
      { key: 'pay', label: 'Thanh toán', get: payKey, render: o => { const p = ps(o); return p ? D.pill(p.label, p.c) : '<span class="muted">-</span>'; } },
      { key: 'disc', label: 'Chiết khấu', get: discVal, align: 'r', sum: true, optional: 'hide' },
      { key: 'total', label: 'Tổng tiền', get: o => Number(o.total), align: 'r', sum: true, metaSum: true },
      { key: 'paid', label: cfg.paidLabel, get: o => ps(o)?.paid || 0, align: 'r', sum: true, optional: 'hide' },
      { key: 'left', label: cfg.leftLabel, get: o => ps(o)?.left || 0, align: 'r', sum: true, metaSum: !(thu && matchMedia('(max-width:640px)').matches), render: o => { const l = ps(o)?.left || 0; return l > 0 ? `<span class="owe">${money(l)}</span>` : '<span class="muted">0 ₫</span>'; } },
      ...(thu ? [{ key: 'nqh', label: 'Nợ quá hạn', get: nqh, align: 'r', sum: true, optional: 'hide', render: o => { const x = nqh(o); return x > 0 ? `<span class="owe">${money(x)}</span>` : ''; } }] : []),
      ...(thu && D.canSeeMargin() ? [{ key: 'gp', label: 'Lãi gộp', get: o => (o.status === 'huy' ? 0 : Math.round(o.total - D.calc.orderCost(o))), align: 'r', sum: true, optional: 'hide' }] : []),
      ...(thu && mgr ? [
        { key: 'comm', label: 'Hoa hồng', get: o => sum(D.commOf(o.id), l => D.commAmount(l, o)), align: 'r', sum: true, optional: 'hide' }
      ] : []),
      ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', get: o => D.nameOf(D.salesOf(o)), phoneAlways: true }] : []),
      { key: 'by', label: 'Người tạo', get: o => D.nameOf(o.created_by), cls: 'muted', optional: thu ? 'hide' : undefined },
      { key: 'note', label: 'Ghi chú', get: o => o.note, optional: 'hide', cls: 'clip' }
    ];
    const statusFilters = Object.entries(cfg.STATUS).map(([k, s]) => ({ key: 'st:' + k, group: 'Trạng thái', label: s.label, fn: o => o.status === k }));
    const payFilters = (thu ? ['Chưa thu', 'Thu một phần', 'Đã thu đủ'] : ['Chưa trả', 'Trả một phần', 'Đã trả đủ']).map(t => ({ key: 'pay:' + t, group: 'Thanh toán', label: t, fn: o => payKey(o) === t }));
    v.innerHTML = `${D.subnav(subOf(cfg), cfg.route)}
      <div class="page-head"><div><h1>${cfg.name}</h1><p class="sub">${thu ? 'Báo giá → Xác nhận → Xuất kho → Đã giao. Thu tiền ghi nhận riêng.' : 'Nháp → Đặt hàng → Nhận hàng vào kho. Trả tiền NCC ghi nhận riêng.'}</p></div></div>
      <div id="lv"${thu ? ' class="sales-list"' : ''}></div>`;
    D.listView($('#lv', v), {
      key: cfg.type, title: cfg.name,
      actions: `<a class="btn primary" href="#/${cfg.route}/moi">+ Tạo mới</a>`,
      rows: () => S[cfg.listKey],
      defaultOrder: (a, b) => b.order_date.localeCompare(a.order_date) || b.id - a.id,
      rowHref: o => `#/${cfg.route}/${o.id}`,
      model: cfg.type, resName: o => `${o.code} · ${o.partner_name}`,
      massEdit: (() => {
        const head = o => ({ id: o.id, expected_updated_at: o.updated_at || null, order_date: o.order_date, partner_id: o.partner_id, partner_name: o.partner_name, phone: o.phone, address: o.address, shipping_fee: o.shipping_fee, discount: o.discount, note: o.note, ...(thu ? { salesperson_id: D.salesOf(o) } : { expected_date: o.expected_date }) });
        const save = (o, patchH) => D.Store.saveDoc(cfg.type, { ...head(o), ...patchH }, o.items);
        const can = o => D.canEditDoc(cfg, o);
        return [
          ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', type: 'select', mgr: true, options: () => S.profiles.filter(p => p.active).map(p => [p.id, p.full_name]), only: o => o.status !== 'huy', none: 'Đơn đã huỷ bỏ qua.', apply: (o, x) => save(o, { salesperson_id: x }) }] : []),
          ...(!thu ? [{ key: 'exp', label: 'Ngày dự kiến nhận', type: 'date', only: o => ['nhap', 'da_dat'].includes(o.status) && can(o), none: 'Chỉ đơn nháp / đã đặt của bạn (hoặc Quản lý) mới đổi được.', apply: (o, x) => save(o, { expected_date: x || null }) }] : []),
          { key: 'note', label: 'Ghi chú', type: 'textarea', only: can, none: 'Chứng từ đã đóng hoặc của người khác bỏ qua.', apply: (o, x) => save(o, { note: x }) }
        ];
      })(),
      bulk: [
        ...(thu ? [
          { label: 'Xác nhận báo giá', mgr: true, only: o => o.status === 'moi' && !D.vuongNo(o), none: 'Chỉ báo giá không vướng công nợ mới xác nhận được. Đơn vướng nợ thì mở ra xử lý bước Công nợ trước', run: rs => D.bulkRun(rs, o => D.Store.setDocStatus('order', o.id, 'da_xac_nhan'), 'Đã xác nhận') },
          { label: 'Xuất kho', mgr: true, only: o => o.status === 'da_xac_nhan', none: 'Chỉ đơn bán đã xác nhận mới xuất kho được', confirm: rs => ['Xuất kho ' + rs.length + ' đơn?', 'Trừ tồn kho theo dòng hàng của từng đơn. Đơn thiếu hàng vẫn xuất (tồn có thể âm).', 'Xuất kho'], run: rs => D.bulkRun(rs, o => D.Store.setDocStatus('order', o.id, 'dang_giao'), 'Đã xuất kho') },
          { label: 'Đã giao xong', only: o => o.status === 'dang_giao' && D.duocGiao(o) && D.coPhieuKy(o.id), none: 'Chỉ đơn đang giao và đã có ảnh phiếu ký mới đánh dấu giao xong được', run: rs => D.bulkRun(rs, o => D.Store.setDocStatus('order', o.id, 'hoan_tat'), 'Đã giao xong') }
        ] : [
          { label: 'Đặt hàng', only: o => o.status === 'nhap', none: 'Chỉ đơn mua nháp mới đặt hàng được', run: rs => D.bulkRun(rs, o => D.Store.setDocStatus('purchase', o.id, 'da_dat'), 'Đã đặt hàng') },
          { label: 'Nhận hàng', only: o => o.status === 'da_dat', none: 'Chỉ đơn đã đặt mới nhận hàng được', confirm: rs => ['Nhận hàng ' + rs.length + ' đơn mua?', 'Cộng tồn kho và cập nhật giá vốn bình quân, phát sinh công nợ phải trả.', 'Nhận hàng'], run: rs => D.bulkRun(rs, o => D.Store.setDocStatus('purchase', o.id, 'da_nhan'), 'Đã nhận hàng') }
        ]),
        thu ? { label: 'Huỷ / mất đơn', danger: true, only: o => !cfg.final.includes(o.status), none: 'Các chứng từ đã chọn đều đã đóng', run: rs => { D.sheet({ title: `Huỷ ${rs.length} đơn`, sub: 'Chọn lý do mất đơn chung cho các đơn đã chọn. Hàng đã xuất (nếu có) tự hoàn kho.', body: `<label class="field"><span>Lý do</span><select name="reason">${Object.entries(D.LOST).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>`, submit: 'Huỷ đơn', onSubmit: async form => { await D.bulkRun(rs, async o => { await D.Store.setDocStatus('order', o.id, 'huy'); await D.Store.setLostReason(o.id, form.reason.value); }, 'Đã huỷ'); await D.refresh(true); D.route(); return true; } }); return 'keep'; } }
          : { label: 'Huỷ', danger: true, only: o => !cfg.final.includes(o.status), none: 'Các chứng từ đã chọn đều đã đóng', confirm: rs => ['Huỷ ' + rs.length + ' chứng từ?', 'Phần kho đã xuất / nhập (nếu có) được hoàn lại bằng phiếu trả.', 'Huỷ chứng từ'], run: rs => D.bulkRun(rs, o => D.Store.setDocStatus(cfg.type, o.id, 'huy'), 'Đã huỷ') },
        { label: 'Xoá', danger: true, mgr: true, only: o => !cfg.stockOn.includes(o.status), none: 'Chứng từ đã xuất / nhập kho phải Huỷ trước rồi mới xoá', confirm: rs => ['Xoá vĩnh viễn ' + rs.length + ' chứng từ?', 'Xoá hẳn chứng từ và dòng hàng, không khôi phục được.', 'Xoá vĩnh viễn'], run: rs => D.bulkRun(rs, o => D.Store.deleteDoc(cfg.type, o.id), 'Đã xoá') }
      ],
      columns,
      // Thẻ điện thoại: đơn quá hạn nợ thì hiện "QH <số tiền>" dưới tổng tiền (GY_1226_965)
      ...(thu ? { phoneSub: o => { const x = nqh(o); return x > 0 ? `<span class="owe">QH ${money(x)}</span>` : ''; } } : {}),
      staff: thu ? { of: o => D.salesOf(o), group: 'Nhân viên bán hàng' } : { of: o => o.created_by, group: 'Người tạo' },
      searchFields: [
        { key: 'code', label: 'Mã', get: o => o.code },
        { key: 'partner', label: cfg.partnerLabel, get: o => o.partner_name },
        { key: 'phone', label: 'Điện thoại', get: o => o.phone },
        { key: 'product', label: 'Sản phẩm', get: o => o.items.map(i => i.product_name) },
        ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', get: o => D.nameOf(D.salesOf(o)), phoneAlways: true }] : []),
        { key: 'by', label: 'Người tạo', get: o => D.nameOf(o.created_by) },
        { key: 'note', label: 'Ghi chú', get: o => o.note }
      ],
      filters: [
        ...statusFilters, ...payFilters,
        thu ? { key: 'mine', group: 'Nhân viên bán hàng', label: 'Đơn tôi bán', fn: o => D.salesOf(o) === S.me.id } : { key: 'mine', group: 'Người tạo', label: 'Đơn mua của tôi', fn: o => o.created_by === S.me.id },
        ...(thu ? Object.entries(D.KENH).map(([k, t]) => ({ key: 'kn:' + k, group: 'Nguồn đơn', label: t, fn: o => o.kenh === k })) : []),
        ...(thu ? [...D.STAGE_ORDER.concat('huy').map(k => ({ key: 'sg:' + k, group: 'Giai đoạn', label: D.STAGES[k].label, fn: o => D.stageOf(o) === k })),
          { key: 'late', group: 'Cần làm', label: 'Quá hạn giai đoạn', fn: D.isOverdue }, { key: 'help', group: 'Cần làm', label: 'Cần hỗ trợ', fn: o => !!o.help_reason }, { key: 'dat', group: 'Cần làm', label: 'Hàng đặt trước', fn: o => !!D.datTruoc(o) }, { key: 'apv', group: 'Cần làm', label: 'Chờ duyệt giá', fn: o => o.approval_state === 'can_duyet' },
          { key: 'disc', group: 'Chiết khấu', label: 'Có chiết khấu', fn: o => discVal(o) > 0 }] : [{ key: 'late', group: 'Trễ hẹn', label: 'Trễ hẹn nhận hàng', fn: o => o.status === 'da_dat' && o.expected_date && o.expected_date < today() }]),
        ...D.dateFilters(o => o.order_date)
      ],
      groupBys: [
        { key: 'status', label: 'Trạng thái', get: o => cfg.STATUS[o.status]?.label, sortKey: o => cfg.flow.indexOf(o.status) + (o.status === 'huy' ? 10 : 0) },
        { key: 'partner', label: cfg.partnerLabel, get: o => o.partner_name },
        ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', get: o => D.nameOf(D.salesOf(o)), phoneAlways: true }] : []),
        { key: 'by', label: 'Người tạo', get: o => D.nameOf(o.created_by) },
        ...(thu ? [{ key: 'kenh', label: 'Nguồn đơn', get: o => D.KENH[o.kenh] || 'Chưa ghi nguồn' }] : []),
        { key: 'pay', label: 'Thanh toán', get: payKey },
        ...(thu ? [{ key: 'stage', label: 'Giai đoạn', get: o => D.STAGES[D.stageOf(o)].label, sortKey: o => D.STAGE_ORDER.indexOf(D.stageOf(o)) + (D.stageOf(o) === 'huy' ? 20 : 0) }, { key: 'lost', label: 'Lý do mất đơn', get: o => (o.status === 'huy' ? D.LOST[o.lost_reason] || 'Chưa ghi' : 'Không huỷ') }] : []),
        ...D.dateGroups('date', thu ? 'Ngày đơn' : 'Ngày đặt', o => o.order_date)
      ],
      pivotRow: 'date:thang', pivotCol: 'status', pivotMeasure: 'total',
      init: st => {
        if (params.get('status') != null) { st.filters = params.get('status') ? ['st:' + params.get('status')] : []; }
        // Bản 1.1.82 (GY_1226_784): menu Đơn TikTok, Shopee... mở danh sách đã lọc theo nguồn
        const kn = thu && D.KENH[params.get('kenh')] ? params.get('kenh') : '';
        if (kn) st.filters = ['kn:' + kn]; else if (st.filters?.some(x => x.startsWith('kn:')) && st._kn) st.filters = st.filters.filter(x => !x.startsWith('kn:'));
        st._kn = !!kn;
        if (params.get('q')) st.facets = [{ field: 'code', values: [params.get('q')] }];
      },
      extraSheets: rows => [['Dòng hàng', itemRows(rows)]]
    });
    if (thu) D.lvDau?.(v, {
      key: cfg.type, ten: 'đơn hàng', tieuDe: 'Đơn hàng', quet: true,
      xem: [['', 'Tất cả đơn hàng'], ['st:moi', 'Báo giá'], ['st:da_xac_nhan', 'Đơn chờ xuất kho'], ['st:dang_giao', 'Đơn đang giao'], ['st:hoan_tat', 'Đơn đã giao'], ['pay:Chưa thu', 'Đơn chưa thu tiền'], ['mine', 'Đơn tôi bán'], ['late', 'Đơn quá hạn giai đoạn']],
      sap: [['', 'Ngày đơn mới trước'], ['date:asc', 'Ngày đơn cũ trước'], ['total:desc', 'Tổng tiền cao trước'], ['left:desc', 'Còn phải thu cao trước'], ['partner:asc', 'Khách hàng A đến Z']],
      muc: [['#/ban-hang/moi', 'Tạo đơn bán'], ['#/ban-hang/giai-doan', 'Đơn theo giai đoạn'], ['#/ban-hang/chi-tiet', 'Chi tiết đơn hàng']],
      so: () => { const t = sum(S.orders.filter(o => o.status !== 'huy'), o => ps(o)?.left || 0); return `Còn phải thu ${money(t)}`; }
    });
  }

  function docRows(cfg, list) {
    return list.map(o => {
      const ps = D.calc.payState(cfg, o);
      const row = {
        'Mã': o.code, 'Ngày': fmtDate(o.order_date), [cfg.partnerLabel]: o.partner_name, 'Số điện thoại': o.phone, 'Địa chỉ': o.address,
        'Trạng thái': cfg.STATUS[o.status]?.label || o.status, 'Tạm tính': +o.subtotal, 'Phí ship': +o.shipping_fee, 'Giảm giá': +o.discount,
        'Chiết khấu đơn': +o.discount, 'Tổng tiền': +o.total, [cfg.paidLabel]: ps?.paid || 0, [cfg.leftLabel]: ps?.left || 0
      };
      if (cfg.type === 'order' && D.canSeeMargin()) { const c = D.calc.orderCost(o); row['Giá vốn'] = Math.round(c); row['Lãi gộp'] = Math.round(o.total - c); }
      if (cfg.type === 'order' && D.isMgr()) row['Hoa hồng'] = sum(D.commOf(o.id), l => D.commAmount(l, o));
      if (cfg.type === 'order') row['Nhân viên bán hàng'] = D.nameOf(D.salesOf(o));
      Object.assign(row, { 'Ghi chú': o.note, 'Người tạo': D.nameOf(o.created_by), 'Tạo lúc': fmtDT(o.created_at), 'Sửa lúc': fmtDT(o.updated_at) });
      return row;
    });
  }
  function itemRows(list) {
    return list.flatMap(o => (o.items || []).map(i => ({ 'Mã': o.code, 'STT': i.line_no, 'Sản phẩm': i.product_name, 'Đơn vị': i.unit, 'Số lượng': +i.qty, 'Đơn giá': +i.price, 'CK %': Math.round((+i.discount || 0) * 100) / 100, 'Nguồn giá': i.price_rule || '', 'Thành tiền': D.lineAmt(i) })));
  }
  function exportDocs(cfg, list) {
    if (!list.length) return D.toast('Không có chứng từ để xuất', 'bad');
    D.writeBook(`${norm(cfg.name).replace(/\s+/g, '-')}-${today()}`, [[cfg.name, docRows(cfg, list)], ['Dòng hàng', itemRows(list)]]);
  }
  D.docRows = docRows; D.itemRows = itemRows;

  // ================= Bộ sửa hoa hồng ăn chia (dùng ở biểu mẫu đơn và bảng trượt) =================
  // getOrder(): trả về đơn tạm {total, shipping_fee, items} để ước tính tiền hoa hồng
  D.commEditor = (box, lines, getOrder, readOnly) => {
    const plans = S.commission_plans.filter(p => p.active);
    const people = `<optgroup label="Nhân viên">${S.profiles.filter(p => p.active).map(p => `<option value="u${esc(p.id)}">${esc(p.full_name)}</option>`).join('')}</optgroup>
      <optgroup label="Cộng tác viên">${S.agents.filter(a => a.active).map(a => `<option value="a${a.id}">${esc(a.name)}</option>`).join('')}</optgroup>`;
    box.innerHTML = `<div class="cm-head"><span>Người hưởng</span><span>Tính trên</span><span>Tỷ lệ %</span><span style="text-align:right">Ước tính</span><span></span></div>
      <div class="cm-rows"></div>
      ${readOnly ? '' : `<div class="actbar" style="margin-top:10px"><button type="button" class="btn tint sm cm-add">+ Thêm người hưởng</button>
        ${plans.length ? `<select class="cm-plan" aria-label="Thêm theo chính sách" style="width:auto"><option value="">Thêm theo chính sách...</option>${plans.map(p => `<option value="${p.id}">${esc(p.name)} · ${num(p.rate)}% ${D.COMM_BASE[p.base].toLowerCase()}</option>`).join('')}</select>` : ''}</div>`}
      <div class="cm-sum small"></div>`;
    const rows = $('.cm-rows', box);
    const add = l => {
      const r = document.createElement('div');
      r.className = 'cm-row';
      const paid = !!l.payment_id;
      r.dataset.paid = paid ? '1' : '';
      r.dataset.plan = l.plan_id || '';
      r.innerHTML = `<select class="who" aria-label="Người hưởng" ${readOnly || paid ? 'disabled' : ''}><option value="">Chọn người hưởng</option>${people}</select>
        <select class="base" aria-label="Tính trên" ${readOnly || paid ? 'disabled' : ''}><option value="doanh_thu">Doanh thu</option>${D.canSeeMargin() || l.base === 'lai_gop' ? '<option value="lai_gop">Lãi gộp</option>' : ''}</select>
        <input class="rate money qty" inputmode="decimal" aria-label="Tỷ lệ" value="${esc(String(l.rate ?? '').replace('.', ','))}" ${readOnly || paid ? 'disabled' : ''}>
        <div class="amt"></div>
        ${readOnly || paid ? `<span class="small">${paid ? 'đã chi' : ''}</span>` : '<button type="button" class="icon-btn" aria-label="Bỏ dòng">×</button>'}`;
      $('.who', r).value = l.recipient_type === 'ctv' ? 'a' + l.agent_id : l.profile_id ? 'u' + l.profile_id : '';
      $('.base', r).value = l.base || 'doanh_thu';
      if (paid) r.dataset.line = JSON.stringify(l);
      const del = $('.icon-btn', r); if (del) del.onclick = () => { r.remove(); calc(); };
      rows.append(r); calc();
    };
    const read = () => $$('.cm-row', rows).map(r => {
      if (r.dataset.paid) return JSON.parse(r.dataset.line);
      const w = $('.who', r).value;
      return { recipient_type: w.startsWith('a') ? 'ctv' : 'nhan_vien', agent_id: w.startsWith('a') ? Number(w.slice(1)) : null, profile_id: w.startsWith('u') ? w.slice(1) : null, base: $('.base', r).value, rate: D.parseQty($('.rate', r).value), plan_id: Number(r.dataset.plan) || null, _who: w };
    });
    function calc() {
      const o = getOrder();
      let tot = 0;
      $$('.cm-row', rows).forEach(r => {
        const l = r.dataset.paid ? JSON.parse(r.dataset.line) : { base: $('.base', r).value, rate: D.parseQty($('.rate', r).value) };
        const a = D.commAmount(l, o); tot += a;
        $('.amt', r).textContent = money(a);
      });
      const rev = D.commBase(o, 'doanh_thu');
      $('.cm-sum', box).innerHTML = rows.children.length ? `Tổng hoa hồng ước tính <b>${money(tot)}</b> · ${D.pct(tot, rev)} doanh thu hàng của đơn` : 'Đơn này chưa chia hoa hồng cho ai.';
    }
    box.addEventListener('input', calc); box.addEventListener('change', calc);
    const ab = $('.cm-add', box); if (ab) ab.onclick = () => add({ base: 'doanh_thu', rate: '' });
    const ps = $('.cm-plan', box);
    if (ps) ps.onchange = () => {
      const p = S.commission_plans.find(x => x.id === Number(ps.value)); ps.value = '';
      if (!p) return;
      add({ recipient_type: p.applies_to === 'ctv' ? 'ctv' : 'nhan_vien', profile_id: p.applies_to === 'ctv' ? null : S.me.id, agent_id: null, base: p.base, rate: p.rate, plan_id: p.id });
    };
    lines.forEach(add);
    calc();
    return { read, calc, validate: () => {
      const ls = read().filter(l => !l.payment_id);
      if (ls.some(l => !l._who)) return 'Có dòng hoa hồng chưa chọn người hưởng';
      if (ls.some(l => !(l.rate >= 0 && l.rate <= 100))) return 'Tỷ lệ hoa hồng phải từ 0 đến 100%';
      const k = ls.map(l => l._who); if (new Set(k).size !== k.length) return 'Một người hưởng chỉ nên có 1 dòng trên mỗi đơn';
      return '';
    } };
  };
  D.returnSheet = o => {
    D.sheet({
      title: `Khách trả hàng: ${o.code}`, wide: true,
      sub: 'Nhập số lượng khách trả trên từng dòng. Hàng trả được nhập lại kho (phiếu nhập "Khách trả"), doanh thu và công nợ giảm theo. Trả hết cả đơn thì đơn chuyển "Huỷ / mất đơn" với lý do Khách trả hàng.',
      body: `<table class="lines"><thead><tr><th>Sản phẩm</th><th class="r">Đã bán</th><th class="r">Khách trả</th></tr></thead><tbody>${o.items.map((i, k) => `<tr><td>${esc(i.product_name)}</td><td class="r">${num(i.qty)}</td><td class="r"><input class="money qty" name="r${k}" inputmode="decimal" placeholder="0" style="max-width:90px"></td></tr>`).join('')}</tbody></table>
        <label class="field" style="margin-top:12px"><span>Lý do trả (ghi vào trao đổi của đơn)</span><input name="why" placeholder="Hàng lỗi, giao nhầm mẫu..."></label>`,
      submit: 'Ghi nhận trả hàng',
      onSubmit: async form => {
        const back = o.items.map((i, k) => Math.min(Number(i.qty), D.parseQty(form['r' + k].value) || 0));
        if (!back.some(x => x > 0)) { D.toast('Nhập số lượng khách trả', 'bad'); return false; }
        const left = o.items.map((i, k) => ({ ...i, qty: Number(i.qty) - back[k] })).filter(i => i.qty > 0);
        const txt = o.items.map((i, k) => (back[k] ? `${num(back[k])} ${i.product_name}` : '')).filter(Boolean).join(', ');
        const ok = await D.attempt(async () => {
          if (!left.length) { await D.Store.setDocStatus('order', o.id, 'huy'); await D.Store.setLostReason(o.id, 'tra_hang'); }
          else await D.Store.saveDoc('order', { id: o.id, order_date: o.order_date, partner_id: o.partner_id, partner_name: o.partner_name, phone: o.phone, address: o.address, shipping_fee: o.shipping_fee, discount: o.discount, note: o.note, salesperson_id: D.salesOf(o), location_id: o.location_id || null }, left);
          await D.Store.postMessage({ model: 'order', res_id: o.id, kind: 'note', body: `Khách trả hàng: ${txt}${form.why.value.trim() ? '. Lý do: ' + form.why.value.trim() : ''}` });
        }, 'Đã ghi nhận trả hàng');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      }
    });
  };
  const defaultCommLines = () => {
    const p = S.commission_plans.find(x => x.active && x.is_default && x.applies_to !== 'ctv');
    return p ? [{ recipient_type: 'nhan_vien', profile_id: S.me.id, base: p.base, rate: p.rate, plan_id: p.id }] : [];
  };

  // ================= Form chứng từ (xem và sửa trên cùng 1 trang, như form view Odoo) =================
  function docPage(v, cfg, id, params) {
    const thu = cfg.type === 'order', mgr = D.isMgr();
    const isNew = !id;
    let o;
    if (!isNew) {
      o = S[cfg.listKey].find(d => d.id === id);
      if (!o) { v.innerHTML = `<a class="back" href="#/${cfg.route}">‹ ${cfg.name}</a><div class="card">${D.empty('Không tìm thấy chứng từ', 'Có thể đã bị xoá.')}</div>`; return; }
      o = JSON.parse(JSON.stringify(o));
    } else {
      o = { order_date: today(), expected_date: '', partner_id: null, partner_name: '', phone: '', address: '', shipping_fee: 0, discount: 0, note: '', items: [], status: cfg.flow[0] };
      const p = Number(params.get('doi_tac')) && S[cfg.partnersKey].find(x => x.id === Number(params.get('doi_tac')));
      if (p) Object.assign(o, { partner_id: p.id, partner_name: p.name, ...(thu ? D.custDeliver(p) : { phone: p.phone, address: p.address }) });
      const pr = Number(params.get('sp')) && S.products.find(x => x.id === Number(params.get('sp')));
      if (pr) o.items = [{ product_id: pr.id, product_name: pr.name, unit: pr.unit, qty: thu ? 1 : Math.max(pr.min_qty * 2 - D.calc.qty(pr.id), 1), price: cfg.priceOf(pr) }];
    }
    const live = !isNew ? S[cfg.listKey].find(d => d.id === id) : null;
    const canEdit = isNew || D.canEditDoc(cfg, live);
    const lockedDoc = !isNew && o.status !== (thu ? 'moi' : 'nhap') && D.isLocked(o.order_date);
    const editable = canEdit && !lockedDoc;
    const dis = editable ? '' : 'disabled';
    // Đơn mua đã đặt hàng: giá, chiết khấu, phí ship chỉ Quản lý sửa (ảnh hưởng giá vốn khi nhận hàng)
    const priceDis = !editable || (!thu && !mgr && !isNew && o.status !== 'nhap') ? 'disabled' : '';
    const unitPriceDis = !editable || (thu && !D.isAdmin()) || (!thu && !mgr && !isNew && o.status !== 'nhap') ? 'disabled' : '';
    // Đã thu (trả) thừa so với số phải thu, hoặc đơn huỷ còn tiền: có nút hoàn tiền
    const overPaid = isNew ? 0 : D.calc.docPaid(cfg.type, o.id) - (cfg.counted.includes(o.status) ? Number(o.total) : 0);
    const isFinal = cfg.final.includes(o.status);
    const cur = cfg.flow.indexOf(o.status);
    const next = cfg.next[o.status];
    const ps = isNew ? null : D.calc.payState(cfg, live);
    const pays = isNew ? [] : S.payments.filter(p => p[cfg.payFk] === id).sort((a, b) => a.pay_date.localeCompare(b.pay_date));
    const picks = isNew ? [] : S.pickings.filter(k => k.src_type === cfg.type && k.src_id === id && k.status !== 'huy');
    const pend = picks.find(k => k.status === 'san_sang');
    const comms = thu && !isNew ? D.commOf(id) : [];
    const commLines = thu ? (isNew ? defaultCommLines() : (mgr ? comms : comms.filter(l => l.profile_id === S.me.id))) : [];
    const partners = S[cfg.partnersKey];
    const maxDisc = D.maxStaffDiscount();
    const stockShortages = items => items.filter(i => i.product_id && D.calc.qty(i.product_id) < i.qty)
      .map(i => `${i.product_name} (tồn ${num(D.calc.qty(i.product_id))}, cần ${num(i.qty)})`);
    // GY_1226_1085: mọi cảnh báo của đơn gộp vào 1 nút "Cảnh báo", bấm mới hiện chi tiết
    const warning = ds => ds.length ? `<details class="order-warning ${ds.some(x => x[2] === 'bad') ? 'bad' : 'warn'}">
      <summary>${D.icon('alert')}<span>Cảnh báo${ds.length > 1 ? ` (${ds.length})` : ''}</span>${D.icon('down', 'chev')}</summary><div class="order-warning-text">${ds.map(([t, b]) => `<p><b>${t}</b>${b}</p>`).join('')}</div></details>` : '';
    const actionGroup = (label, contents, primary = false) => contents.trim() ? `<details class="doc-action-group">
      <summary class="btn${primary ? ' primary' : ''}">${label}${D.icon('down', 'chev')}</summary><div class="act-menu doc-action-menu">${contents}</div></details>` : '';
    const canCollect = ps && ps.left > 0 && o.status !== 'huy' && (mgr || (thu && (o.created_by === S.me.id || o.salesperson_id === S.me.id)));
    const collectAction = canCollect ? `<button type="button" class="btn" id="pay">${thu ? 'Lập phiếu thu' : cfg.payVerb}</button>` : '';
    const refundAction = mgr && overPaid > 0.5 ? `<button type="button" class="btn" id="refund" title="${o.status === 'huy' ? 'Đơn đã huỷ nhưng còn tiền đã ' + (thu ? 'thu' : 'trả') : 'Đã ' + (thu ? 'thu' : 'trả') + ' thừa'} ${money(overPaid)}">${thu ? 'Hoàn tiền khách' : 'NCC hoàn tiền'}</button>` : '';
    const canPropose = !isFinal && (canEdit || o.salesperson_id === S.me.id);
    // GY_1226_1286: chưa xử lý xong công nợ hoặc đề xuất thì chưa hiện bước ghi số
    const vuongNo = thu && !isNew && (D.vuongNo(live) || (live.status === 'moi' && !!live.help_reason));
    const draftActions = `${canPropose && !o.help_reason ? '<button type="button" class="btn" id="help">Đề xuất giá, công nợ</button>' : ''}
      ${o.help_reason && (mgr || o.help_to === S.me.id || o.help_by === S.me.id) ? '<button type="button" class="btn" id="helpok">Đã xử lý đề xuất</button>' : ''}
      ${collectAction}
      ${canEdit && o.status === 'moi' && o.approval_state !== 'can_duyet' && !vuongNo ? '<button type="button" class="btn" id="req_post">Đề nghị ghi số</button>' : ''}`;
    const awaitingApproval = o.approval_state === 'can_duyet';
    const recordingDeclined = o.approval_state === 'tu_choi' && /^(Yêu cầu sửa đơn|Từ chối ghi số): /.test(o.approval_note);
    // Bản 1.1.80 (GY_1226_792): chỉ Quản lý xác nhận đơn; nhân viên dùng Đề nghị ghi số
    const recordingActions = thu && mgr && o.status === 'moi' && canEdit && !recordingDeclined && !vuongNo ? `
      <button type="button" class="btn" ${awaitingApproval ? 'id="apv"' : 'data-to="da_xac_nhan"'}>Đồng ý ghi số</button>
      ${mgr && awaitingApproval ? '<button type="button" class="btn" id="rej">Từ chối ghi số</button><button type="button" class="btn" id="revise">Sửa lại đơn ghi số</button>' : ''}` : '';
    const lifecycleActions = `${canEdit && !isFinal && !(thu && D.khoaSl(live)) ? '<button class="btn danger" data-to="huy">Huỷ</button>' : ''}
      ${mgr && isFinal ? `<button class="btn" data-to="${cfg.flow[0]}">Mở lại</button>` : ''}`;
    const deleteAction = mgr ? `<button class="btn${thu ? ' danger' : ''}" id="del">Xoá</button>` : '';
    const printAction = '<button type="button" class="btn" id="print">In</button>';

    v.innerHTML = `${D.subnav(subOf(cfg), cfg.route)}
      <div class="bc">${thu && (isNew || o.status === 'moi') ? `<a href="#/${cfg.route}?status=moi">Báo giá</a>` : `<a href="#/${cfg.route}">${cfg.name}</a>`}<span>/</span><b>${isNew ? 'Mới' : esc(o.code)}</b><span class="bc-kh"></span>
        <span class="savebar" ${isNew ? '' : 'hidden'}><span class="sb-tot"><span class="small">Tổng tiền</span><b class="num"></b></span>${thu && (isNew || (o.status === 'moi' && canEdit && live.approval_state !== 'can_duyet')) ? '<button type="button" class="btn sm primary" id="lendon">Lên đơn</button>' : ''}<button type="button" class="btn sm ${thu && (isNew || o.status === 'moi') ? '' : 'primary'}" id="save">${thu && (isNew || o.status === 'moi') ? 'Lưu nháp' : 'Lưu'}</button><button type="button" class="btn sm" id="discard">${isNew ? 'Huỷ bỏ' : 'Bỏ thay đổi'}</button><span class="small muted">${isNew ? 'Chưa lưu' : 'Có thay đổi chưa lưu'}</span></span></div>
      ${D.trialRealNote?.(isNew ? null : o, thu ? 'đơn bán' : 'đơn mua') || ''}
      ${!isNew ? `<div class="doc-top">
        <div class="actbar${thu ? ' order-actions' : ''}">
          ${canEdit && next && !thu ? `<button class="btn primary" data-to="${next[0]}">${next[1]}</button>` : ''}
          ${thu ? `${awaitingApproval ? actionGroup('Duyệt đơn', recordingActions) : recordingActions ? `<span hidden>${recordingActions}</span>` : ''}
            ${actionGroup('Trạng thái', [['Đơn nháp', draftActions], ['Chứng từ', '<button type="button" class="btn" id="zalo">Copy Zalo</button><button type="button" class="btn" id="print">In đơn</button><button type="button" class="btn" id="pdf">Xuất file PDF</button>'], ['Quản lý đơn', refundAction + lifecycleActions]].map(([t, x]) => (x.trim() ? `<span class="act-h">${t}</span>${x}` : '')).join(''))}
            ${['dang_giao', 'hoan_tat'].includes(o.status) ? actionGroup('Sau bán', `${mgr && !lockedDoc ? '<button class="btn" id="ret">Khách trả hàng</button>' : ''}<a class="btn" href="#/bao-hanh/moi?don=${o.id}">Bảo hành</a>`) : ''}` : `${collectAction}${refundAction}${lifecycleActions}${printAction}${deleteAction}`}
        </div>
        <div class="statusbar">${o.status === 'huy' ? `<span class="cur cancel">Đã huỷ${live.lost_reason ? ' · ' + esc(D.LOST[live.lost_reason] || '') : ''}</span>` : thu
          ? (() => { const sk = D.stageOf(live), si = D.STAGE_ORDER.indexOf(sk); return D.STAGE_ORDER.filter(k => k !== 'cho_duyet' || sk === 'cho_duyet').map(k => { const i = D.STAGE_ORDER.indexOf(k); const dt = i === si ? D.datTruocChu(live) : ''; if (dt) return `<span class="cur dat">${esc(dt)}</span>`; return `<span class="${i < si ? 'done' : i === si ? 'cur' : ''} ${i === si && D.isOverdue(live) ? 'late' : ''}">${D.STAGES[k].label}${i === si && !['thu_du'].includes(k) ? ` · ${D.stageDays(live) < 1 ? 'hôm nay' : num(D.stageDays(live)) + ' ngày'}` : ''}</span>`; }).join(''); })()
          : cfg.flow.map((s, k) => `<span class="${k < cur ? 'done' : k === cur ? 'cur' : ''}">${cfg.STATUS[s].label}</span>`).join('')}</div>
        ${thu ? D.buocDon(live, { canEdit: canEdit && !(D.inTrial?.() && !o.is_trial), phieu: pend?.id, conThu: ps?.left || 0, thuDuoc: canCollect, tuChoi: recordingDeclined && o.status === 'moi' }) : ''}
      </div>` : ''}
      ${thu && !isNew && live.approval_state === 'can_duyet' ? `<div class="banner warn">${D.icon('alert')}<span><b>${live.approval_note === 'Đề nghị ghi số' ? 'Chờ Quản lý xác nhận đơn.' : 'Chờ Quản lý duyệt giá.'}</b> ${esc(live.approval_note || '')}. ${mgr ? 'Bấm Đồng ý ghi số, hoặc mở Duyệt đơn để từ chối.' : 'Chưa chốt đơn được cho tới khi được duyệt.'}</span></div>` : ''}
      ${thu && !isNew && live.approval_state === 'tu_choi' && live.status === 'moi' ? `<div class="banner warn">${D.icon('alert')}<span><b>Đơn cần xem lại.</b> ${esc(live.approval_note || '')} ${recordingDeclined ? 'Sau khi xử lý, gửi lại đề nghị ghi số.' : 'Sửa giá theo chính sách rồi lưu lại.'}</span></div>` : ''}
      ${thu && !isNew && live.approval_state === 'duyet' && live.status === 'moi' ? `<div class="banner ok">${D.icon('check')}<span>Giá đã được ${esc(D.nameOf(live.approval_by))} duyệt. Đổi giá sẽ phải duyệt lại.</span></div>` : ''}
      ${thu && !isNew && live.help_reason && live.help_note ? `<div class="banner bad">${D.icon('alert')}<span><b>Đề xuất: ${esc(D.HELP[live.help_reason] || '')}.</b> ${esc(live.help_note || '')} · nhờ ${esc(D.nameOf(live.help_to))} lúc ${D.fmtDT(live.help_at)}</span></div>` : ''}
      ${thu && !isNew && D.isOverdue(live) ? `<div class="banner warn qua-han" hidden>${D.icon('clock')}<span>Đơn đã ở giai đoạn "${D.STAGES[D.stageOf(live)].label}" ${num(D.stageDays(live))} ngày, quá hạn ${num(D.slaDays(D.stageOf(live)))} ngày.</span></div>` : ''}
      ${thu ? '<div class="order-warnings"><div id="canhbao"></div></div>' : ''}
      ${lockedDoc ? `<div class="banner warn">${D.icon('lock')}<span>Đơn thuộc kỳ đã chốt sổ (đến ${fmtDate(D.lockDate())}): chỉ xem, không sửa, huỷ hay mở lại được; vẫn xuất kho và giao hàng bình thường.</span></div>` : ''}
      ${!isNew && !canEdit ? `<p class="small" style="margin:0 0 12px">${isFinal ? 'Chứng từ đã đóng, chỉ Quản lý sửa được.' : 'Chứng từ của người khác, bạn chỉ xem.'}</p>` : ''}
      <form id="of" class="split ${editable ? '' : 'ro'}" novalidate>
        <div class="card split-l doc-sheet ${editable ? '' : 'ro'}">
          <div class="doc-title"><span class="small">${thu ? (o.status === 'moi' ? 'Báo giá' : 'Đơn bán') : 'Đơn mua'}${!isNew ? ' · ' + D.statusPill(cfg, o.status) + (ps ? ' ' + D.pill(ps.label, ps.c) : '') : ''}</span>
            ${thu && !isNew ? `<div class="order-code"><h1>${esc(o.code)}</h1>${D.barcodeSvg?.(D.recordCode(cfg.route, o.id, o.code), { height: 25, width: 116, noText: true }) || ''}</div>` : `<h1>${isNew ? 'Mới' : esc(o.code)}</h1>`}</div>
          ${!thu && !isNew && D.barcodeBlock ? D.barcodeBlock(cfg.route, o.id, o.code) : ''}
          ${!isNew ? `<div class="smart col">
            <div><span class="k">${cfg.paidLabel}</span><b>${money(ps?.paid || 0)}</b></div>
            <div><span class="k">${cfg.leftLabel}</span><b class="${ps?.left > 0 ? 'owe' : ''}">${money(ps?.left || 0)}</b></div>
            <a href="${pend ? `#/kho/phieu/${pend.id}` : picks.length ? `#/kho/phieu/${picks[picks.length - 1].id}` : `#/kho/phieu-${thu ? 'xuat' : 'nhap'}`}"><span class="k">${thu ? 'Phiếu xuất' : 'Phiếu nhập'}</span><b>${pend ? `${esc(pend.code)} · chờ` : picks.length ? `${picks.length} phiếu` : 'Chưa có'}</b></a>
            ${thu && D.canSeeMargin() && o.status !== 'huy' ? `<div><span class="k">Lãi gộp</span><b>${money(live.total - D.calc.orderCost(live))} <small>${D.pct(live.total - D.calc.orderCost(live), live.total)}</small></b></div>` : ''}
          </div>` : ''}
          <fieldset class="fs"><legend>${thu ? 'Khách hàng và đơn hàng' : 'Nhà cung cấp và đơn mua'}</legend>
            <label class="frow"><span>${cfg.partnerLabel}</span><span class="fval"><input name="partner_name" value="${esc(o.partner_name)}" placeholder="Gõ tên hoặc số điện thoại" ${dis}></span></label>
            ${thu && D.coDonVi() ? '<div class="frow frow-dv"><span>Thuộc CTY</span><span class="fval ro-val" id="don-vi" aria-live="polite"></span></div>' : ''}
            <label class="frow"><span>Điện thoại</span><span class="fval"><input name="phone" type="tel" inputmode="tel" value="${esc(o.phone)}" ${dis}></span></label>
            <details class="fs-more"><summary>Thông tin thêm <span class="small">${thu ? 'Ngày đơn, kho, người bán' : 'Địa chỉ, ngày đặt, kho, dự kiến nhận'}</span></summary>
            ${thu ? '' : `<label class="frow"><span>Địa chỉ</span><span class="fval"><input name="address" value="${esc(o.address)}" ${dis}></span></label>`}
            <label class="frow"><span>Ngày ${thu ? 'đơn' : 'đặt'}</span><span class="fval"><input name="order_date" type="date" value="${esc(o.order_date)}" ${dis}></span></label>
            ${thu ? `<label class="frow"><span>Nguồn đơn</span><span class="fval"><select name="kenh" ${dis}><option value="">Chưa ghi</option>${Object.entries(D.KENH).map(([k, t]) => `<option value="${k}" ${(o.kenh || (isNew ? params.get('kenh') : '')) === k ? 'selected' : ''}>${t}</option>`).join('')}</select></span></label>` : ''}
            ${(S.locations || []).filter(l => l.active !== false).length > 1 ? `<label class="frow"><span>${thu ? 'Xuất từ kho' : 'Nhập vào kho'}</span><span class="fval"><select name="location_id" ${dis}><option value="">Kho mặc định (${esc(D.locFull ? D.locFull(Number(S.settings?.default_location_id) || 1) : '')})</option>${S.locations.filter(l => l.active !== false || l.id === o.location_id).map(l => `<option value="${l.id}" ${o.location_id === l.id ? 'selected' : ''}>${esc(l.code)} · ${esc(l.name)}</option>`).join('')}</select></span></label>` : ''}
            ${!thu ? `<label class="frow"><span>Dự kiến nhận</span><span class="fval"><input name="expected_date" type="date" value="${esc(o.expected_date || '')}" ${dis}></span></label>` : ''}
            ${thu ? (mgr && editable
              ? `<label class="frow"><span>Nhân viên bán hàng</span><span class="fval"><select name="salesperson_id">${S.profiles.filter(p => p.active || p.id === D.salesOf(o)).map(p => `<option value="${esc(p.id)}">${esc(p.full_name)}</option>`).join('')}</select></span></label>`
              : `<div class="frow"><span>Nhân viên bán hàng</span><span class="fval ro-val">${esc(isNew ? S.me.full_name : D.nameOf(D.salesOf(o)))}</span></div>`) : ''}
            <div class="frow"><span>Người tạo</span><span class="fval ro-val">${isNew ? esc(S.me.full_name) : esc(D.nameOf(o.created_by))}</span></div>
            ${!isNew ? `<div class="frow"><span>Sửa lần cuối</span><span class="fval ro-val">${fmtDT(o.updated_at)}</span></div>` : ''}
            </details>
            <label class="frow"><span>Ghi chú</span><span class="fval"><textarea name="note" rows="2" ${dis} placeholder="${thu ? 'Giờ giao, yêu cầu riêng...' : 'Điều kiện giao, quy cách...'}">${esc(o.note)}</textarea></span></label>
            ${isNew && thu ? `<label class="frow"><span>Đặt cọc (tạo phiếu thu)</span><span class="fval"><input name="deposit" class="money" inputmode="numeric" placeholder="0"></span></label><label class="frow" id="htcoc" hidden><span>Hình thức cọc</span><span class="fval"><select name="dep_method">${Object.entries(D.METHOD).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></span></label>` : ''}
            ${editable ? '<button type="button" class="btn tint ph-next" id="phnext">Tiếp: thêm hàng ›</button>' : ''}
          </fieldset>
        </div>
        <div class="split-r">
          <nav class="ftabs" role="tablist">
            <button type="button" data-tab="lines">Dòng hàng</button>
            ${thu ? '<button type="button" data-tab="bill" hidden>Xuất hoá đơn</button><button type="button" data-tab="ship">Điểm giao</button>' : ''}
            ${thu && !isNew ? '<button type="button" data-tab="stg">Giai đoạn</button>' : ''}
            ${!isNew ? `<button type="button" data-tab="pays">${thu ? 'Phiếu thu' : 'Thanh toán'}<span class="c">${pays.length}</span></button><button type="button" data-tab="picks">Phiếu kho<span class="c">${picks.length}</span></button><button type="button" data-tab="hist">Trao đổi${(() => { const n = (S.messages || []).filter(m => m.model === cfg.type && m.res_id === id).length + (S.activities || []).filter(a => a.model === cfg.type && a.res_id === id).length; return n ? `<span class="c">${n}</span>` : ''; })()}</button>` : ''}
            ${thu ? '<button type="button" data-tab="comm">Hoa hồng</button>' : ''}
          </nav>
          <div class="card fpanel" data-panel="lines">
            <div class="li-head ck${thu ? ' sale-line' : ''}"><span>Sản phẩm</span><span>SL</span><span>${thu ? 'Đơn giá' : 'Giá nhập'}</span><span>% CK</span>${thu ? '<span>Ghi chú</span>' : ''}<span style="text-align:right">Thành tiền</span><span></span></div>
            <div id="lines"></div>
            ${editable ? '<button type="button" class="btn tint sm" id="addline" style="margin-top:10px">+ Thêm dòng</button>' : ''}
            <div class="doc-foot">
              <div class="form-grid" style="grid-template-columns:1fr 1fr;align-content:start">
                <label class="field"><span>Phí ship</span><input name="shipping_fee" class="money" inputmode="numeric" value="${fmtMoneyInput(o.shipping_fee)}" placeholder="0" ${priceDis}></label>
                ${!thu ? `<div class="field"><span>Thuế GTGT</span><div class="disc-row"><input name="vat_amount" class="money" inputmode="numeric" value="${fmtMoneyInput(o.vat_amount || 0)}" placeholder="0" aria-label="Tiền thuế GTGT" ${priceDis}><select name="vat_rate" aria-label="Thuế suất" ${priceDis}>${[0, 5, 8, 10].map(r => `<option value="${r}" ${Number(o.vat_rate || 0) === r ? 'selected' : ''}>${r}%</option>`).join('')}</select></div><small class="muted">Đổi thuế suất thì tự tính; sửa tay theo số trên hoá đơn được</small></div>` : ''}
                <div class="field"><span>Chiết khấu đơn</span><div class="disc-row"><input name="discount" class="money" inputmode="numeric" value="${fmtMoneyInput(o.discount)}" placeholder="0" aria-label="Chiết khấu đơn" ${priceDis}><select name="dunit" aria-label="Đơn vị chiết khấu" ${priceDis}><option value="vnd">₫</option><option value="pct">%</option></select></div><small class="muted" id="dhint"></small></div>
              </div>
              <div>
                <div class="totals" id="tot"></div>
                ${!isNew && o.status !== 'huy' ? `<div class="totals" style="margin-top:6px"><div class="owe ${ps.left > 0 ? '' : 'zero'}"><span>${cfg.leftLabel}</span><b>${money(ps.left)}</b></div></div>` : ''}
                <div id="dwarn"></div>
              </div>
            </div>
          </div>
          ${thu ? `<div class="card fpanel" data-panel="ship" hidden>
            <div class="card-head"><h2>Điểm giao, nhận hàng</h2></div>
            ${editable ? '<label class="frow"><span>Chọn điểm giao, nhận</span><span class="fval"><button type="button" class="chon-giao" data-ship></button></span></label>' : ''}
            <label class="frow"><span>Ghi chú</span><span class="fval"><textarea name="address" rows="3" ${dis} placeholder="Địa chỉ giao, người nhận, chành xe...">${esc(o.address)}</textarea></span></label>
            ${editable ? '<p class="small" style="margin:8px 0 0">Danh sách lấy từ hồ sơ khách và các đơn trước. Địa chỉ mới thêm ở đây sẽ có sẵn cho đơn sau của khách.</p>' : ''}
          </div>
          <div class="card fpanel" data-panel="bill" hidden>
            <div class="card-head"><h2>Xuất hoá đơn</h2>${editable ? '<button type="button" class="btn sm tint" id="billfill">Lấy từ hồ sơ khách</button>' : ''}</div>
            <label class="frow"><span>Cần xuất hoá đơn</span><span class="fval"><input type="checkbox" name="b_need" ${o.bill_info?.need ? 'checked' : ''} ${dis}></span></label>
            <label class="frow"><span>Tên đơn vị</span><span class="fval"><input name="b_name" value="${esc(o.bill_info?.name || '')}" ${dis}></span></label>
            <label class="frow"><span>Mã số thuế</span><span class="fval"><input name="b_tax_code" inputmode="numeric" value="${esc(o.bill_info?.tax_code || '')}" ${dis}></span></label>
            <label class="frow"><span>Địa chỉ trên hoá đơn</span><span class="fval"><input name="b_address" value="${esc(o.bill_info?.address || '')}" ${dis}></span></label>
            <label class="frow"><span>Email nhận hoá đơn</span><span class="fval"><input name="b_email" type="email" inputmode="email" value="${esc(o.bill_info?.email || '')}" ${dis}></span></label>
            <label class="frow"><span>Ghi chú</span><span class="fval"><input name="b_note" value="${esc(o.bill_info?.note || '')}" ${dis} placeholder="Gộp hoá đơn, xuất theo đợt..."></span></label>
          </div>` : ''}
          ${thu ? `<div class="card fpanel" data-panel="comm" hidden>
            <div class="card-head"><h2>Hoa hồng ăn chia</h2>${mgr ? '<a class="small" href="#/hoa-hong/chinh-sach">Chính sách</a>' : '<span class="small">Bạn chỉ thấy phần của mình</span>'}</div>
            ${!isNew && !mgr && !commLines.length ? '<p class="muted" style="margin:0">Bạn không có hoa hồng trên đơn này.</p>' : '<div id="comm"></div>'}
            ${!isNew && commLines.length ? `<div class="comm-st">${commLines.map(l => { const s2 = D.commStatus(l, live); return `<span>${esc(l.recipient_name)}: ${D.pill(D.COMM[s2].label, D.COMM[s2].c)}</span>`; }).join('')}</div>` : ''}
            <p class="small" style="margin:8px 0 0">Tạm tính khi đơn được xác nhận, đủ điều kiện chi khi khách trả đủ tiền.</p></div>` : ''}
          ${thu && !isNew ? `<div class="card fpanel" data-panel="stg" hidden><div class="card-head"><h2>Thời gian từng giai đoạn</h2><span class="small">Hệ thống tự ghi, không sửa được</span></div>
            <ol class="stg-tl">${D.stageTimeline(live).map(t => `<li style="--c:${D.STAGES[t.stage]?.c || 'var(--gray)'}"><b>${esc(D.STAGES[t.stage]?.label || t.stage)}</b><span class="small">${D.fmtDT(t.from)}${t.to ? '' : ' · đang ở đây'} · ${esc(D.nameOf(t.by) || '')}</span><span class="stg-d ${!t.to && D.isOverdue(live) ? 'owe' : ''}">${t.days < 1 ? Math.max(1, Math.round(t.days * 24)) + ' giờ' : (Math.round(t.days * 10) / 10).toString().replace('.', ',') + ' ngày'}</span></li>`).join('') || '<li>Chưa có nhật ký</li>'}</ol></div>` : ''}
          ${!isNew ? `<div class="card fpanel" data-panel="pays" hidden><div class="card-head"><h2>${thu ? 'Phiếu thu' : 'Phiếu chi'}</h2>${canCollect ? `<button type="button" class="btn sm tint" id="pay2">${thu ? 'Lập phiếu thu' : cfg.payVerb}</button>` : ''}</div>
            ${pays.length ? `<div class="list">${pays.map(p => `<div class="item static"><span class="main"><b>${esc(p.code)} · ${fmtDate(p.pay_date)}</b><span>${D.METHOD[p.method]}${p.note ? ' · ' + esc(p.note) : ''}</span></span><span class="side"><b>${money(p.amount)}</b></span></div>`).join('')}</div>` : '<p class="muted" style="margin:0">Chưa có phiếu nào.</p>'}</div>
          <div class="card fpanel" data-panel="picks" hidden><h2>Phiếu kho</h2>${picks.length ? `<div class="list">${picks.map(k => `<a class="item" href="#/kho/phieu/${k.id}"><span class="main"><b>${esc(k.code)} · ${D.REASON[k.reason].label}</b><span>${k.status === 'hoan_tat' ? 'Ghi sổ ' + fmtDT(k.done_at) : 'Dự kiến ' + fmtDate(k.pick_date)} · ${num(sum(k.items, 'qty'))} đơn vị</span></span><span class="side">${D.pill(D.PICK[k.status].label, D.PICK[k.status].c)}</span></a>`).join('')}</div>` : `<p class="muted" style="margin:0">${thu ? 'Xác nhận đơn sẽ tự sinh phiếu xuất kho.' : 'Xác nhận đặt hàng sẽ tự sinh phiếu nhập kho.'}</p>`}</div>
          <div class="card fpanel" data-panel="hist" hidden><div id="chat"></div></div>` : ''}
        </div>
      </form>`;
    // Tab bên phải
    const ft = D.filter('ftab-' + cfg.type, { t: 'lines' });
    const showTab = t => { if (!$(`[data-panel="${t}"]`, v)) t = 'lines'; ft.t = t; $$('.ftabs button', v).forEach(b => { b.setAttribute('aria-selected', String(b.dataset.tab === t)); if (b.dataset.tab === t) D.tabIntoView(b); }); $$('.fpanel', v).forEach(p => { p.hidden = p.dataset.panel !== t; }); };
    $$('.ftabs button', v).forEach(b => { b.onclick = () => showTab(b.dataset.tab); });
    showTab(ft.t);
    const pay2 = $('#pay2', v); if (pay2) pay2.onclick = () => $('#pay', v)?.click();

    const f = $('#of', v);
    let partnerId = o.partner_id;
    // Bản 9.1: cuộn xuống quá ô khách thì hiện thanh tên khách dính trên đầu, bấm vào để cuộn lại ô khách
    if (f.partner_name && 'IntersectionObserver' in window) {
      const pin = document.createElement('button');
      pin.type = 'button'; pin.className = 'cust-pin glass-solid'; pin.hidden = true;
      v.append(pin);
      const row = f.partner_name.closest('.frow') || f.partner_name;
      let out = false;
      const draw = () => {
        const nm = f.partner_name.value.trim(), ph = f.phone?.value.trim() || '';
        pin.innerHTML = `<span class="small">${esc(cfg.partnerLabel)}</span><b>${esc(nm || 'Chưa chọn')}</b>${ph ? `<span class="small">${esc(ph)}</span>` : ''}`;
        pin.classList.toggle('empty', !nm);
        const kh = $('.bc-kh', v); if (kh) kh.textContent = nm;
        const on = out && !(document.activeElement && row.contains(document.activeElement));
        pin.hidden = !on; document.body.classList.toggle('pin-on', on);
      };
      // Bản 9.6.3 (GY-1226-004): ô khách nằm dưới thanh Thao tác + hàng tab dính ở đầu (điện thoại) cũng tính là đã cuộn qua.
      // Đo phần bị che lúc thanh tên khách chưa hiện rồi giữ lại, vì khi hiện thì thanh Thao tác thôi dính (tránh nhấp nháy).
      let cover = 0;
      const measure = () => { let b = 0; document.querySelectorAll('.actbar, .ftabs').forEach(el => { const ps = getComputedStyle(el).position; if (ps !== 'sticky' && ps !== 'fixed') return; const r = el.getBoundingClientRect(); if (r.top < 120 && r.bottom > b && r.bottom < innerHeight / 2) b = r.bottom; }); return b; };
      const check = () => { if (!pin.isConnected) return; if (!document.body.classList.contains('pin-on')) cover = measure(); const r = row.getBoundingClientRect(); out = !row.offsetParent /* đang ở tab khác trên điện thoại */ || r.bottom < cover + 4 || r.bottom < 0; draw(); };
      let raf = 0; const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; check(); }); };
      const io = new IntersectionObserver(check, { threshold: [0, 1] });
      io.observe(row);
      window.addEventListener('scroll', onScroll, { passive: true });
      f.addEventListener('input', e => { if (e.target === f.partner_name || e.target === f.phone) draw(); });
      f.addEventListener('change', draw);
      pin.onclick = () => { row.scrollIntoView({ block: 'center' }); };
      const stop = new MutationObserver(() => { if (!pin.isConnected || !row.isConnected) { io.disconnect(); stop.disconnect(); window.removeEventListener('scroll', onScroll); pin.remove(); document.body.classList.remove('pin-on'); } });
      stop.observe(v, { childList: true });
      draw();
    }
    // Chính sách chiết khấu đơn chỉ tự gợi ý cho đơn mới; đơn đã lưu giữ đúng số đã chốt
    let discTouched = !isNew;
    let dirty = isNew;
    const savebar = $('.savebar', v);
    const markDirty = () => { if (!editable || dirty) return; dirty = true; savebar.hidden = false; };
    const lines = $('#lines', v);
    // Tick dòng để làm hàng loạt: đặt số lượng, chiết khấu, nhân bản, gộp, tách, xoá
    const lt = editable ? D.lineTools({
      head: $('.li-head', v), lines, disc: !priceDis, addLine: it => addLine(it), read: r => readRow(r),
      onQty: r => applyRule(r), onDiscount: (r, pct) => editLineCk(r, pct), onChange: () => { markDirty(); calc(); },
      mergeKey: (r, key, item) => {
        const withNote = JSON.stringify([key, item.note || '']);
        if (!r.dataset.group) return withNote;
        return r.dataset.offMode === 'dong' && Number(r.dataset.off) ? r : JSON.stringify([withNote, item.price_rule]);
      },
      onSplit: (r, q, x) => {
        if (r.dataset.offMode !== 'dong' || !Number(r.dataset.off)) return readRow(r);
        const amount = Number(r.dataset.off);
        const splitAmount = Math.round(amount * x / q);
        r.dataset.off = String(splitAmount);
        const item = readRow(r);
        r.dataset.off = String(amount - splitAmount);
        return item;
      }
    }) : null;
    const dealerGroup = () => thu && D.hangCk(S.customers.find(x => x.id === partnerId)?.cust_group);
    const dealerPolicy = group => D.mucCk(group, isNew ? null : o.created_at);   // đơn đã lập theo mức lúc lập
    // Lưu chính sách tại thời điểm bán trong nguồn giá. Giá và CK thực tế vẫn dùng công thức chuẩn của chứng từ.
    const dealerRule = /^([A-Z0-9]+) · CK1 (\d+(?:\.\d+)?)% · CK2 (\d+(?:\.\d+)?)% · Giảm (\d+)₫\/(đv|dòng) · Niêm yết (\d+)₫$/;
    const dealerPctText = pct => pct.toFixed(8).replace(/\.?0+$/, '');
    const ckText = pct => pct ? dealerPctText(D.pctRound(pct)).replace('.', ',') : '';
    function setDealer(r, group, listPrice, ck1 = dealerPolicy(group)[0]) {
      const data = r.dataset;
      data.group = group; data.ck1 = String(ck1); data.listPrice = String(listPrice); data.rule = '';
      $('.pr', r).value = fmtMoneyInput(Math.round(listPrice * (1 - ck1 / 100)));
    }
    function clearDealer(r) {
      ['group', 'ck1', 'listPrice', 'off', 'offMode'].forEach(key => delete r.dataset[key]);
    }
    function activateDealer(r) {
      const group = dealerGroup(), price = parseMoney($('.pr', r).value);
      if (!r.dataset.group && r.dataset.pid && !r.dataset.gift && dealerPolicy(group) && price > 0) {
        // Chỉnh một dòng cũ: giữ nguyên đơn giá sau CK1 đã lưu, khôi phục mức niêm yết tương ứng.
        const [ck1] = dealerPolicy(group);
        setDealer(r, group, Math.round(price / (1 - ck1 / 100)), ck1);
      }
    }
    function dealerLine(r) {
      const { group, ck1, listPrice, off, offMode } = r.dataset;
      if (!group) return null;
      const ck2 = ckOf(r), price = parseMoney($('.pr', r).value), qty = parseQty($('.qty', r).value);
      const amount = Number(off) || 0, perLine = offMode === 'dong';
      const offEach = perLine ? amount / (qty || 1) : amount;
      const extra = ck2 + (Number(listPrice) > 0 ? offEach / Number(listPrice) * (100 - ck2) : 0);
      const cap = dealerPolicy(group)?.[1] ?? 0;
      const net = (amount ? (Number(listPrice) - offEach) * (1 - Number(ck1) / 100) : price) * (1 - ck2 / 100);
      const discount = price ? D.pctRound(Math.min(100, Math.max(0, 100 - net / price * 100))) : 0;
      return { ck2, amount, perLine, cap, discount, invalid: !Number.isFinite(ck2) || ck2 < 0 || extra > cap + 1e-6 || (amount > 0 && !Number(listPrice)),
        rule: `${group} · CK1 ${ck1}% · CK2 ${dealerPctText(ck2)}% · Giảm ${amount}₫/${perLine ? 'dòng' : 'đv'} · Niêm yết ${listPrice}₫` };
    }
    function editLineCk(r, value) {
      activateDealer(r);
      if (value !== undefined) $('.ck', r).value = ckText(value);
      r.dataset.manual = '1'; r.dataset.rule = ''; r.dataset.ckx = ''; delete r.dataset.ckb;
    }
    const applyRule = r => {
      if (!thu || r.dataset.group || r.dataset.manual || !editable) return;
      // Bản 9.1: dòng chưa chọn sản phẩm thì chưa điền chiết khấu (tránh hiện sẵn 25% ở dòng trống)
      if (!Number(r.dataset.pid) && !$('.nm', r)?.value.trim()) { setCk(r, 0); r.dataset.rule = ''; return; }
      const rule = D.suggestLineDiscount(partnerId, Number(r.dataset.pid) || null, parseQty($('.qty', r).value), f.order_date.value || today());
      setCk(r, rule ? rule.percent : 0);
      r.dataset.rule = rule ? rule.name : '';
    };
    // Ô CK % hiện tối đa 2 chữ số; số chính xác (8 chữ số, từ bảng giá) giữ ở data-ckx để giá cố định / giảm tiền ra đúng tới đồng.
    // Người dùng gõ số khác thì lấy số đã gõ.
    function setCk(r, pct) { $('.ck', r).value = pct ? D.pctTxt(pct) : ''; r.dataset.ckx = pct ? String(pct) : ''; }
    function ckOf(r) {
      const txt = $('.ck', r).value.trim(), x = r.dataset.ckx;
      if (r.dataset.group) {
        if (!txt) return 0;
        if (!/^-?\d+(?:[.,]\d+)?$/.test(txt)) return NaN;
        const val = Number(txt.replace(',', '.'));
        return Number.isFinite(val) && Math.abs(val) <= 100 ? D.pctRound(val) : NaN;
      }
      const val = x && txt === D.pctTxt(Number(x)) ? Number(x) : parseQty(txt);
      return Math.min(100, Math.max(0, val || 0));
    }
    const GIFT = 'Hàng tặng · ';
    // Người phụ trách khách (còn hoạt động), dùng làm nhân viên bán mặc định của đơn
    const spOfCust = cid => { const sp = cid && S.customers.find(x => x.id === cid)?.salesperson_id; return sp && S.profiles.some(p => p.id === sp && p.active) ? sp : null; };
    // 1.1.19 (GY-1226-030, 037): Điểm giao chọn từ hồ sơ khách và các đơn trước, hoặc nhập mới
    function fillShip() {
      const nut = $('[data-ship]', v); if (!nut) return;
      const c = partnerId && S.customers.find(x => x.id === partnerId);
      const seen = new Set(), opts = [];
      const add = (a, from) => { a = String(a || '').trim(); if (a && !seen.has(a)) { seen.add(a); opts.push([a, from]); } };
      if (c) { add(D.custDeliver(c).address, 'hồ sơ khách'); add([c.address, c.ward, c.province].filter(Boolean).join(', '), 'địa chỉ khách'); }
      if (partnerId) S.orders.filter(d => d.partner_id === partnerId && d.id !== o.id).sort((a, b) => String(b.order_date).localeCompare(String(a.order_date))).forEach(d => add(d.address, 'đơn ' + d.code));
      const ten = () => { const x = f.address.value.trim(); nut.textContent = !partnerId ? 'Chọn khách trước' : opts.length ? `${x ? 'Đổi: ' : ''}${opts.length} địa chỉ có sẵn, thêm mới` : 'Thêm địa chỉ giao, nhận'; nut.classList.toggle('trong', !x); };
      ten(); f.address.oninput = ten;
      const ghi = x => { f.address.value = x; ten(); markDirty(); };
      nut.onclick = () => {
        if (!partnerId) return D.toast('Chọn khách trước', 'bad');
        const cu = f.address.value.trim();
        const sh = D.sheet({ title: 'Điểm giao, nhận hàng', sub: esc(c?.name || ''), submit: 'Dùng địa chỉ mới',
          body: `<div class="ds-giao">${opts.map(([a, from], i) => `<button type="button" data-dg="${i}" aria-pressed="${a === cu}"><b>${esc(a)}</b><small>${esc(from)}</small></button>`).join('') || '<p class="small muted">Khách chưa có địa chỉ nào.</p>'}</div>
            <div class="form-grid"><label class="field wide"><span>Thêm địa chỉ mới</span><textarea name="moi" rows="2" maxlength="400" placeholder="Số nhà, đường, phường xã, tỉnh"></textarea></label>
            <label class="field"><span>Người nhận</span><input name="nguoi" maxlength="80"></label><label class="field"><span>Điện thoại</span><input name="dt" type="tel" maxlength="20"></label></div>`,
          onSubmit: async g => { const d = g.moi.value.trim(); if (!d) { D.toast('Nhập địa chỉ mới, hoặc chạm một địa chỉ ở trên', 'bad'); return false; }
            ghi([d, g.nguoi.value.trim() && 'người nhận ' + g.nguoi.value.trim(), g.dt.value.trim()].filter(Boolean).join(' · ')); return true; } });
        $$('[data-dg]', sh.form).forEach(b => { b.onclick = () => { ghi(opts[+b.dataset.dg][0]); sh.close(); }; });
      };
    }
    // Xuất hoá đơn: lấy từ hồ sơ khách (ô đang trống, hoặc tất cả khi bấm nút)
    function fillBill(c, force) {
      if (!f.b_name) return;
      const v = { b_name: c.bill_name || c.name, b_tax_code: c.tax_code, b_address: c.bill_address || [c.address, c.ward, c.province].filter(Boolean).join(', '), b_email: c.bill_email || c.email };
      Object.entries(v).forEach(([k, x]) => { if (x && (force || !f[k].value.trim())) f[k].value = x; });
      if (c.tax_code && (force || !f.b_need.checked)) f.b_need.checked = true;
    }
    const readBill = () => ({ need: f.b_need.checked, name: f.b_name.value.trim(), tax_code: f.b_tax_code.value.trim(), address: f.b_address.value.trim(), email: f.b_email.value.trim(), note: f.b_note.value.trim() });
    const billKey = b => JSON.stringify(['need', 'name', 'tax_code', 'address', 'email', 'note'].map(k => k === 'need' ? !!b?.[k] : String(b?.[k] || '')));
    let capBill = false;
    if (thu) {
      fillShip();
      // Máy chủ chưa chạy SQL 22 thì ẩn tab Xuất hoá đơn (không cho nhập rồi mới báo lỗi)
      D.Store.hasCol('orders', 'bill_info').then(c => { capBill = c; const b = $('.ftabs [data-tab="bill"]', v); if (b) b.hidden = !c; if (!c && ft.t === 'bill') showTab('lines'); else if (c && ft.t === 'bill') showTab('bill'); });
      const bf = $('#billfill', v); if (bf) bf.onclick = () => { const c = partnerId && S.customers.find(x => x.id === partnerId); if (!c) { D.toast('Chọn khách trước', 'bad'); return; } fillBill(c, true); markDirty(); };
      if (isNew && partnerId) { const c = S.customers.find(x => x.id === partnerId); if (c) fillBill(c, false); }
    }
    // Bản 1.1.74 (GY_1226_725): đơn vị lấy từ hồ sơ khách, đơn trừ hàng ở kho của đơn vị đó. Đơn đã chốt giữ đơn vị lúc chốt.
    // GY_1226_1084: dòng "quá hạn" chỉ hiện khi bấm vào trạng thái của đơn
    const quaHan = $('.qua-han', v);
    if (quaHan) $$('.statusbar .cur, .doc-title .pill', v).forEach((e, i) => {
      if (i > 1) return;
      e.classList.add('xem-han'); e.setAttribute('role', 'button'); e.tabIndex = 0;
      const lat = () => { quaHan.hidden = !quaHan.hidden; if (!quaHan.hidden) quaHan.scrollIntoView({ block: 'nearest' }); };
      e.onclick = lat; e.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); lat(); } };
    });
    function showDonVi(pick) {
      const el = $('#don-vi', v); if (!el) return;
      const c = partnerId && S.customers.find(x => x.id === partnerId);
      const dv = !pick && !isNew && o.status !== 'moi' ? o.don_vi : c?.don_vi, kho = D.khoDonVi(dv);
      if (editable && f.location_id && (pick || (isNew && !o.location_id))) f.location_id.value = kho ? String(kho.id) : '';
      const chon = f.location_id ? Number(f.location_id.value) || null : pick || isNew ? kho?.id : o.location_id || kho?.id;
      el.innerHTML = !partnerId ? '<span class="muted">Chọn khách trước</span>'
        : !dv ? `<span class="muted">Khách chưa có đơn vị.</span>${c ? ` <a href="#/khach-hang/${c.id}">Mở hồ sơ khách</a>` : ''}`
          : `<b>${esc(dv)}</b>${chon ? '' : ` <span class="dv-thieu">chưa khai báo kho</span>`}`;
    }
    if (f.location_id) f.location_id.addEventListener('change', () => showDonVi());
    showDonVi();
    // Ô chọn khách / NCC kiểu Odoo: chọn, tạo nhanh, tạo và sửa
    D.m2oPartner(f.partner_name, thu ? 'customer' : 'supplier', {
      value: partnerId, allowFree: true,
      onPick: p => {
        const prev = partnerId;
        partnerId = p ? p.id : null;
        if (p) { const g = thu ? D.custDeliver(p) : { phone: p.phone, address: p.address }; if (g.phone) f.phone.value = g.phone; if (g.address) f.address.value = g.address; }
        if (thu) { fillShip(); if (p) fillBill(p, false); if (prev !== partnerId) showDonVi(true); }
        // Bản 8.9: đơn ghi cho người phụ trách khách
        const sp = thu && p && spOfCust(p.id);
        if (sp && f.salesperson_id && f.salesperson_id.value !== sp) { f.salesperson_id.value = sp; f.salesperson_id.dispatchEvent(new Event('change')); }
        markDirty();
        $$('.li', lines).forEach(r => {
          const product = r.dataset.pid && S.products.find(x => x.id === Number(r.dataset.pid));
          if (thu && prev !== partnerId && product && !r.dataset.gift) {
            const group = dealerGroup();
            if (dealerPolicy(group)) {
              if (!r.dataset.group) setCk(r, 0);
              setDealer(r, group, Number(cfg.priceOf(product)) || 0);
            } else if (r.dataset.group) {
              clearDealer(r); delete r.dataset.manual; setCk(r, 0);
              $('.pr', r).value = fmtMoneyInput(cfg.priceOf(product));
            }
          }
          applyRule(r);
        });
        calc();
        // Bản 9.1 (điện thoại): báo giá mới, chọn khách xong thì sang luôn phần Dòng hàng
        if (p && isNew && $('.split.ph.ph-info', v) && !readItems().some(i => i.product_name)) setTimeout(goLines, 250);
      }
    });
    function goLines() { $('.ftabs button[data-tab="lines"]', v)?.click(); window.scrollTo({ top: 0 }); }
    const phn = $('#phnext', v); if (phn) phn.onclick = goLines;
    f.order_date.addEventListener('change', () => { $$('.li', lines).forEach(applyRule); calc(); });
    const addLine = (it = {}) => {
      const row = document.createElement('div');
      row.className = 'li ck' + (thu ? ' sale-line' : '');
      row.dataset.pid = it.product_id || '';
      row.dataset.unit = it.unit || '';
      if (it.discount || !isNew || it.gift) row.dataset.manual = '1';
      // Nguồn giá đã lưu trên dòng: quy tắc bảng giá / chính sách, hoặc hàng tặng theo khuyến mãi
      const pr0 = String(it.price_rule || '');
      const savedDealer = thu && dealerRule.exec(pr0);
      if (it.gift || (pr0.startsWith(GIFT) && !Number(it.price))) row.dataset.gift = it.gift || pr0.slice(GIFT.length);
      else if (pr0) row.dataset.rule = pr0;
      if (it.discount && !savedDealer) row.dataset.ckx = String(it.discount);
      row.innerHTML = `<textarea class="nm" rows="1" placeholder="Tên sản phẩm" aria-label="Sản phẩm" ${dis}>${esc(it.product_name || '')}</textarea>
        <input class="qty money" inputmode="decimal" aria-label="Số lượng" value="${esc(it.qty != null ? String(it.qty).replace('.', ',') : '1')}" ${dis}>
        ${editable ? '<button type="button" class="qbtn qm" aria-label="Bớt 1"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10"/></svg></button><button type="button" class="qbtn qp" aria-label="Thêm 1"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10M10 5v10"/></svg></button>' : ''}
        <span class="cap cap-q">Số lượng</span><span class="cap cap-p">${thu ? 'Đơn giá' : 'Giá nhập'}</span><span class="cap cap-c">% CK</span>
        ${thu ? '<span class="cap cap-n">Ghi chú</span>' : ''}
        <input class="pr money" inputmode="numeric" aria-label="Đơn giá" value="${fmtMoneyInput(it.price)}" placeholder="0" ${unitPriceDis}>
        <div class="ck-entry"><input class="ck money qty" inputmode="decimal" aria-label="Chiết khấu phần trăm" value="${savedDealer ? esc(ckText(Number(savedDealer[3]))) : it.discount ? esc(D.pctTxt(it.discount)) : ''}" placeholder="% CK" ${priceDis}><span aria-hidden="true" hidden>%</span></div>
        ${thu ? `<input class="line-note" aria-label="Ghi chú dòng" placeholder="Ghi chú" maxlength="500" value="${esc(it.note || '')}" title="${esc(it.note || '')}" ${dis}>` : ''}
        <div class="amt">0 ₫</div>
        ${editable ? '<button type="button" class="icon-btn line-delete" aria-label="Xoá dòng">×</button>' : '<span></span>'}
        <div class="hint"></div>`;
      const nm = $('.nm', row), pr = $('.pr', row);
      // GY_1226_1126: cao theo chữ; Enter không xuống dòng
      const caoNm = () => { nm.style.height = 'auto'; if (nm.scrollHeight) nm.style.height = nm.scrollHeight + 2 + 'px'; };
      nm.addEventListener('input', caoNm); nm.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
      requestAnimationFrame(caoNm); setTimeout(caoNm, 300);
      let rongNm = 0; new ResizeObserver(es => { const w = Math.round(es[0].contentRect.width); if (w !== rongNm) { rongNm = w; requestAnimationFrame(caoNm); } }).observe(row);
      if (savedDealer) {
        const [, group, ck1, , off, mode, list] = savedDealer;
        // Nhân bản đơn cũ: đơn mới tính theo mức đang dùng
        setDealer(row, group, Number(list), isNew && /^DC/.test(group) && dealerPolicy(group) ? dealerPolicy(group)[0] : Number(ck1));
        row.dataset.off = off; row.dataset.offMode = mode === 'dòng' ? 'dong' : 'cai';
      } else if (isNew && !it.price_rule && !it.discount && !it.gift && it.product_id && dealerPolicy(dealerGroup())) {
        setDealer(row, dealerGroup(), Number(it.price) || 0);
      }
      D.m2oProduct(nm, {
        value: it.product_id, allowFree: true, price: cfg.priceOf,
        // Tìm thêm → tick nhiều sản phẩm → Chọn: sản phẩm đầu vào dòng này, các sản phẩm còn lại thành dòng mới
        onPickMany: editable ? ps => { let after = row; ps.forEach(p => { const nr = addLine({ product_id: p.id, product_name: p.name, unit: p.unit, price: cfg.priceOf(p), qty: 1 }); after.after(nr); after = nr; }); markDirty(); calc(); } : null,
        onPick: p => {
          // Bản 1.1.27 (GY-1226-507): dòng quà tặng kèm (data-gk) chọn sản phẩm xong vẫn là hàng tặng, giá 0
          if (p && row.dataset.gk) { row.dataset.pid = p.id; row.dataset.unit = p.unit; pr.value = fmtMoneyInput(0); }
          else if (p) {
            row.dataset.pid = p.id; row.dataset.unit = p.unit;
            const group = dealerGroup(), baseP = Number(cfg.priceOf(p)) || 0;
            clearDealer(row); setCk(row, 0); row.dataset.rule = '';
            if (dealerPolicy(group)) setDealer(row, group, baseP);
            else pr.value = fmtMoneyInput(baseP);
            delete row.dataset.manual; delete row.dataset.gift; delete row.dataset.ckb;
          }
          else { row.dataset.pid = ''; clearDealer(row); }
          markDirty(); applyRule(row); calc();
        }
      });
      $('.qty', row).addEventListener('input', () => applyRule(row));
      // Nút −/+ số lượng (hiện trên điện thoại): bước 1, không xuống dưới 1
      $$('.qbtn', row).forEach(b => { b.onclick = () => { const q = $('.qty', row); const n = Math.max(1, (parseQty(q.value) || 0) + (b.classList.contains('qp') ? 1 : -1)); q.value = String(n); q.dispatchEvent(new Event('input', { bubbles: true })); }; });
      $('.ck', row).addEventListener('input', () => editLineCk(row));
      pr.addEventListener('input', () => {
        if (row.dataset.group) row.dataset.listPrice = String(Math.round(parseMoney(pr.value) / (1 - Number(row.dataset.ck1) / 100)));
      });
      pr.addEventListener('blur', () => { pr.value = fmtMoneyInput(parseMoney(pr.value)); });
      const del = $('.icon-btn', row); if (del) del.onclick = () => { row.remove(); if (!lines.children.length) addLine(); markDirty(); calc(); };
      lt?.decorate(row);
      lines.append(row);
      if (isNew && !it.discount && !it.gift) applyRule(row);
      return row;
    };
    (o.items.length ? o.items : [{}]).forEach(addLine);
    if (editable) setTimeout(() => D.formUndo(f, { bar: savebar, containers: () => [lines], onRestore: () => { markDirty(); calc(); } }), 0);
    // Thêm dòng hàng tặng (giá 0) ngay dưới dòng được khuyến mãi
    lines.addEventListener('click', e => {
      const b = e.target.closest('[data-free]'); if (!b) return;
      const r = b.closest('.li'), p = S.products.find(x => x.id === Number(r.dataset.pid)); if (!p) return;
      // Dòng tặng: giá 0, không mang CK % của quy tắc giá, ghi rõ tặng theo khuyến mãi nào
      const nr = addLine({ product_id: p.id, product_name: p.name, unit: p.unit, qty: Number(b.dataset.free), price: 0, discount: 0, gift: b.dataset.promo || 'khuyến mãi' });
      r.after(nr); markDirty(); calc();
    });
    // Bản 1.1.27 (GY-1226-507): giảm tiền trên dòng (đổi ra CK % chính xác tới đồng, ghi nguồn "Giảm ... ₫/cái") và thêm quà tặng kèm (giá 0) ngay dưới dòng
    lines.addEventListener('click', e => {
      const bo = e.target.closest('[data-off]'), bg = e.target.closest('[data-gk]'); if (!bo && !bg) return;
      const r = (bo || bg).closest('.li');
      if (bg) {
        const nr = addLine({ qty: 1, price: 0, discount: 0, gift: 'tặng kèm' }); nr.dataset.gk = '1'; r.after(nr);
        markDirty(); calc(); setTimeout(() => $('.nm', nr).focus(), 30); return;
      }
      const price = parseMoney($('.pr', r).value), qty = parseQty($('.qty', r).value) || 1, unit = r.dataset.unit || 'cái';
      const group = r.dataset.group || dealerGroup();
      const policy = r.dataset.pid && dealerPolicy(group);
      const listPrice = Number(r.dataset.listPrice) || (policy ? Math.round(price / (1 - policy[0] / 100)) : price);
      const dealer = dealerLine(r);
      const km = ctkm?.choDong(r) || []; let ct = null;
      D.sheet({ title: 'Giảm tiền', sub: esc($('.nm', r).value.trim()) + ` · ${policy ? 'giá niêm yết' : 'đơn giá'} ${money(listPrice)} · SL ${num(qty)}`,
        body: `${km.length ? `<div class="gt-km" role="group" aria-label="Chương trình bán hàng"><p>Chương trình bán hàng</p>${km.map((x, i) => `<button type="button" data-ct="${i}" aria-pressed="false" class="${x.ok ? '' : 'chua'}"><span><b>${esc(x.ten)}</b><small>${esc(x.phu)}</small><em>${esc(x.chu)}</em></span>${x.ok ? `<strong class="num">-${money(x.mode === 'cai' ? x.amt * x.sl : x.amt)}</strong>` : ''}</button>`).join('')}</div>` : '<p class="small muted gt-trong">Chưa có chương trình bán hàng đang chạy cho sản phẩm này.</p>'}<label class="field"><span>Số tiền giảm</span><input name="amt" class="money" inputmode="numeric" placeholder="0" value="${dealer?.amount ? fmtMoneyInput(dealer.amount) : ''}"></label>
          <div class="field"><span>Giảm cho</span><select name="per"><option value="cai">Mỗi ${esc(unit)}</option><option value="dong" ${dealer?.perLine ? 'selected' : ''}>Cả dòng (${num(qty)} ${esc(unit)})</option></select></div>
          ${policy ? `<p class="muted small">Giảm trên giá niêm yết trước. Tổng mức giảm thêm và CK2 tối đa ${num(policy[1])}%. Nhập 0 để bỏ giảm tiền.</p>` : ''}`,
        submit: 'Áp dụng', onOpen: g => {
          D.moneyBlur?.(g); D.oChon(g.per);
          // GY_1226_1267: chọn chương trình thì số tiền tự nhảy; sửa tay thì thành giảm tay, không gắn chương trình
          const sang = () => $$('[data-ct]', g).forEach((b, i) => b.setAttribute('aria-pressed', String(km[i] === ct)));
          $$('[data-ct]', g).forEach((b, i) => { b.onclick = () => {
            const x = km[i]; if (!x.ok) return D.toast(x.chu, 'bad');
            ct = ct === x ? null : x; g.amt.value = ct ? fmtMoneyInput(ct.amt) : ''; if (ct) { g.per.value = ct.mode === 'dong' ? 'dong' : 'cai'; g.per._ve?.(); } sang();
          }; });
          const tay = () => { if (ct && (parseMoney(g.amt.value) !== ct.amt || g.per.value !== ct.mode)) { ct = null; sang(); } };
          g.amt.addEventListener('input', tay); g.per.addEventListener('change', tay);
        },
        onSubmit: async g => {
          const sl = ct?.sl || qty;
          const a = parseMoney(g.amt.value), off = g.per.value === 'dong' ? a / sl : a;
          if (ct && off > listPrice) { D.toast('Số tiền giảm lớn hơn đơn giá', 'bad'); return false; }
          const theoCt = () => { if (sl !== qty) $('.qty', r).value = String(sl).replace('.', ','); ctkm.apDong(r, ct); markDirty(); calc(); return true; };
          if (policy) {
            if (!g.amt.value.trim()) { D.toast('Nhập số tiền giảm', 'bad'); return false; }
            const ck2 = ckOf(r), extra = ck2 + (off / listPrice) * (100 - ck2);
            if (a && (!Number.isFinite(extra) || ck2 < 0 || extra > policy[1] + 1e-6)) { D.toast(`Giảm tiền và CK2 tối đa ${num(policy[1])}% cho nhóm ${group}`, 'bad'); return false; }
            if (ct) return theoCt();
            activateDealer(r);
            r.dataset.off = String(a);
            r.dataset.offMode = g.per.value;
            markDirty(); calc(); return true;
          }
          if (!(a > 0)) { D.toast('Nhập số tiền giảm', 'bad'); return false; }
          if (ct) return theoCt();
          if (off > price) { D.toast('Số tiền giảm lớn hơn đơn giá', 'bad'); return false; }
          // Bản 1.1.38 (GY_1226_519): Giảm giá trước, Chiết khấu đi sau: (price - off) * (1 - ck0 / 100)
          const ck0 = r.dataset.ckb ? Number(r.dataset.ckb) : ckOf(r), base = r.dataset.rule && !/^Giảm /.test(r.dataset.rule) ? r.dataset.rule.replace(/ \+ giảm .*$/, '') : '';
          setCk(r, Math.round((100 - (price - off) / price * (100 - ck0)) * 1e8) / 1e8); r.dataset.ckb = String(ck0);
          const lbl = g.per.value === 'dong' ? `giảm ${money(a)} cả dòng` : `giảm ${money(off)}/${unit}`;
          r.dataset.manual = '1'; r.dataset.rule = base ? `${base} + ${lbl}` : lbl[0].toUpperCase() + lbl.slice(1);
          markDirty(); calc(); return true;
        } });
    });
    const al = $('#addline', v); if (al) al.onclick = () => { $('.nm', addLine()).focus(); markDirty(); };

    const readRow = r => {
      const dealer = dealerLine(r);
      return {
        product_id: r.dataset.pid ? Number(r.dataset.pid) : null, product_name: $('.nm', r).value.trim(), unit: r.dataset.unit || '',
        qty: parseQty($('.qty', r).value), price: parseMoney($('.pr', r).value), discount: dealer?.discount ?? ckOf(r),
        price_rule: r.dataset.gift ? GIFT + r.dataset.gift : dealer?.rule || r.dataset.rule || '',
        ...(thu ? { note: $('.line-note', r).value.trim() } : {})
      };
    };
    const readItems = () => $$('.li', lines).map(readRow);
    const orderDiscount = s => (f.dunit.value === 'pct' ? Math.round(s * Math.min(100, parseQty(f.discount.value)) / 100) : parseMoney(f.discount.value));
    const draft = () => {
      const items = readItems().filter(i => i.product_name);
      const s = sum(items, i => D.lineAmt({ ...i, amount: null }));
      const ship = parseMoney(f.shipping_fee.value), disc = orderDiscount(s);
      const vat = !thu && f.vat_amount ? parseMoney(f.vat_amount.value) : 0;
      return { items: items.map(i => ({ ...i, amount: D.lineAmt({ ...i, amount: null }), unit_cost: (thu && ['dang_giao', 'hoan_tat'].includes(o.status) ? o.items.find(x => x.product_id === i.product_id)?.unit_cost : null) ?? (S.products.find(p => p.id === i.product_id)?.cost || 0) })), subtotal: s, shipping_fee: ship, discount: disc, vat_amount: vat, total: Math.max(s + ship - disc + vat, 0) };
    };
    let comm = null;
    let ctkm = null;
    // Lần gần nhất bán (mua) sản phẩm này cho đúng khách (NCC) đang chọn, không tính chính đơn này
    const lastPrice = pid => S[cfg.listKey].filter(x => x.id !== o.id && x.partner_id === partnerId && cfg.counted.includes(x.status))
      .flatMap(x => x.items.filter(i => i.product_id === pid && Number(i.qty) > 0).map(i => ({ o: x, i })))
      .sort((a, b) => b.o.order_date.localeCompare(a.o.order_date) || b.o.id - a.o.id)[0] || null;
    function setWarning(box, ds) {
      const html = warning(ds);
      if ((box._warningHtml || '') === html) return;
      const wasOpen = $('details', box)?.open;
      box.innerHTML = html;
      box._warningHtml = html;
      if (wasOpen && html) $('details', box).open = true;
    }
    // GY_1226_1315: ngày hẹn giao của hàng thiếu, sửa ở phiếu mở từ nút Đặt trước trên dòng hàng
    let hen = thu && !isNew ? D.docHen(id) : null;
    const conGiu = isNew || ['moi', 'da_xac_nhan'].includes(o.status), henDuoc = editable || (!isNew && D.canEditDoc(cfg, o));
    if (thu) lines.addEventListener('click', e => {
      if (!e.target.closest('[data-dat-truoc]')) return;
      const thieu = D.hangThieu(draft().items); if (!thieu.length) return;
      D.phieuDatTruoc({ thieu, hen, sua: henDuoc, xong: async h => {
        if (editable) { hen = h; markDirty(); calc(); return true; }
        const ok = await D.attempt(async () => { await D.luuHenGiao({ id }, h.ngay, thieu, o.salesperson_id, h.ghi); return true; }, 'Đã lưu ngày hẹn giao');
        if (ok) { hen = h; await D.refresh(true); } return !!ok;
      } });
    });
    function calc() {
      ctkm?.sync();
      let list = 0;
      const thieuDs = new Set(thu && conGiu ? D.hangThieu(draft().items).map(x => x.id) : []);
      $$('.li', lines).forEach(r => {
        const i = readRow(r), dealer = dealerLine(r);
        const ck = $('input.ck', r);
        $('.ck-entry > span', r).hidden = !ck.value.trim();
        ck.setAttribute('aria-invalid', String(!!dealer?.invalid));
        if (i.product_name) list += Math.round(i.qty * i.price);
        $('.amt', r).textContent = money(D.lineAmt(i));
        const pid = Number(r.dataset.pid);
        const p = pid && S.products.find(x => x.id === pid);
        const dealerTxt = dealer ? ` · <span class="pos">${esc(D.tenHang(r.dataset.group))} · CK1 ${num(r.dataset.ck1)}%${dealer.amount ? ' · Giảm ' + money(dealer.amount) + (dealer.perLine ? ' cả dòng' : '/' + esc(r.dataset.unit || 'cái')) : ''}</span>` : '';
        const ruleTxt = r.dataset.gift ? ` · <span class="pos">Hàng tặng theo "${esc(r.dataset.gift)}"</span>` : dealerTxt || (r.dataset.rule ? ` · <span class="pos">CK theo "${esc(r.dataset.rule)}"</span>` : '');
        const lp = p && partnerId ? lastPrice(pid) : null;
        const lastTxt = lp ? ` · lần trước ${thu ? 'bán khách này' : 'mua NCC này'} <b>${money(D.lineAmt(lp.i) / lp.i.qty)}</b> (${fmtDate(lp.o.order_date)}, ${esc(lp.o.code)})` : '';
        const promo = thu && p && partnerId && i.price > 0 ? D.promoFor(partnerId, pid, i.qty, f.order_date.value || today()) : null;
        const gotFree = promo ? sum($$('.li', lines).filter(x => Number(x.dataset.pid) === pid && parseMoney($('.pr', x).value) === 0), x => parseQty($('.qty', x).value)) : 0;
        const promoTxt = promo && promo.free > 0 ? ` · <span class="pos">${esc(promo.name)}: được tặng ${num(promo.free)}</span>${editable && gotFree < promo.free ? ` <button type="button" class="linkbtn" data-free="${promo.free - gotFree}" data-promo="${esc(promo.name)}">Thêm ${num(promo.free - gotFree)} hàng tặng</button>` : gotFree >= promo.free ? ' (đã thêm)' : ''}` : promo ? ` · <span class="muted">${esc(promo.name)}</span>` : '';
        $('.hint', r).innerHTML = p ? `${esc(p.sku)}${D.brandOf(p) ? ' · ' + esc(D.brandOf(p).name) : ''}${p.categ_id ? ' · ' + esc(D.categName(p)) : ''} · tồn ${num(D.calc.qty(pid))} ${esc(p.unit)}${thu && D.canSeeMargin() ? ` · giá vốn ${money(p.cost)}` : ''}${lastTxt}${thieuDs.has(pid) ? ` · <b class="owe">không đủ hàng</b>` : ''}${ruleTxt}${promoTxt}${thu && editable && !r.dataset.gift && i.price > 0 ? ' · <button type="button" class="linkbtn" data-off>Giảm tiền</button> · <button type="button" class="linkbtn" data-gk>Tặng kèm</button>' : ''}${thieuDs.has(pid) && (henDuoc || hen) ? `<span class="dt-dong">${D.nutDatTruoc(hen)}</span>` : ''}`
          : $('.nm', r).value.trim() ? 'Sản phẩm ngoài danh mục, không theo dõi tồn kho' + ruleTxt : '';
      });
      const d0 = draft();
      const or = thu && editable ? D.suggestOrderDiscount(d0.subtotal, f.order_date.value || today()) : null;
      // Chỉ chuyển sang % khi có chính sách chiết khấu đơn; không có thì giữ ₫ như đơn đã lưu (đơn lưu chiết khấu bằng tiền)
      if (thu && editable && !discTouched) { if (or) f.dunit.value = 'pct'; f.discount.value = or ? String(or.percent).replace('.', ',') : ''; }
      const d = draft();
      // Bản 9.1: khách vượt hạn mức hoặc có nợ quá hạn thì báo ngay khi lập báo giá
      const dbx = thu && $('#canhbao', v);
      if (dbx) {
        const debt = document.createElement('div');
        debt.innerHTML = (isNew || o.status === 'moi') && D.debtBanner ? D.debtBanner(S.customers.find(x => x.id === partnerId), d.total, o.id) : '';
        const banner = debt.firstElementChild;
        const shortages = (isNew || ['moi', 'da_xac_nhan'].includes(o.status)) ? stockShortages(d.items) : [];
        const no = banner && D.debtGon(S.customers.find(x => x.id === partnerId), d.total, o.id);
        setWarning(dbx, [...(no ? [['Công nợ', no, banner.classList.contains('bad') ? 'bad' : 'warn']] : []),
          ...(shortages.length ? [['Thiếu hàng', `${esc(shortages.join('; '))}. Vẫn lưu được. Chạm Đặt trước ở dòng hàng để hẹn ngày giao.`, 'warn']] : [])]);
      }
      $('#dhint', v).innerHTML = or && !discTouched ? `Theo "${esc(or.name)}"` : f.dunit.value === 'pct' && d.discount ? `= ${money(d.discount)}` : '';
      const lineDisc = Math.round(list - d.subtotal);
      $('#tot', v).innerHTML = `${lineDisc ? `<div><span class="muted">Tiền hàng theo giá bán</span><span>${money(list)}</span></div><div class="line-discount"><span>Chiết khấu dòng</span><span>-${money(lineDisc)}</span></div>` : ''}
        <div><span class="muted">Tạm tính</span><span>${money(d.subtotal)}</span></div>
        ${d.discount ? `<div><span class="muted">Chiết khấu đơn</span><span>-${money(d.discount)}</span></div>` : ''}
        ${d.shipping_fee ? `<div><span class="muted">Phí ship</span><span>${money(d.shipping_fee)}</span></div>` : ''}
        ${d.vat_amount ? `<div><span class="muted">Thuế GTGT</span><span>${money(d.vat_amount)}</span></div>` : ''}
        <div class="big"><span>Tổng tiền</span><span>${money(d.total)}</span></div>`;
      const sbt = $('.sb-tot b', v); if (sbt) sbt.textContent = money(d.total);
      // Hạn mức: cùng công thức với lúc lưu (chiết khấu theo bảng giá / chính sách không tính), nói rõ cái gì vượt
      const chk = D.discountCheck(partnerId, d.items, f.order_date.value || today(), d.discount, maxDisc);
      const ol = chk.overLines;
      const why = [ol.length ? `${ol.length === 1 ? `Dòng "${esc(ol[0].product_name)}"` : `${ol.length} dòng`} có chiết khấu ${ol.map(i => D.pctTxt(i.discount) + '%').join(', ')} vượt mức được phép ${ol.map(i => D.pctTxt(i.allow) + '%').filter((x, k, a) => a.indexOf(x) === k).join(', ')}` : '',
        chk.overTotal ? `Tổng chiết khấu cả đơn ${D.pctTxt(chk.totalPct)}% vượt mức được phép ${D.pctTxt(chk.allowedPct)}%` : ''].filter(Boolean).join('. ');
      // Đơn đã lưu và chưa sửa gì thì không nhắc lại (đã có khung "Chờ duyệt giá" / "Giá đã được duyệt" ở đầu trang)
      $('#dwarn', v).innerHTML = thu && editable && why && (isNew || dirty)
        ? `<div class="banner warn" style="margin:12px 0 0">${D.icon('alert')}<span>${why} (hạn mức nhân viên ${maxDisc}%, ngoài bảng giá và chính sách).${mgr ? ' Bạn là Quản lý nên vẫn lưu được.' : ' Lưu được, nhưng đơn sẽ chờ Quản lý duyệt giá trước khi chốt.'}</span></div>` : '';
      if (comm) comm.calc();
      ctkm?.refresh();
    }
    if (f.salesperson_id) {
      f.salesperson_id.value = isNew ? (spOfCust(o.partner_id) || S.me.id) : D.salesOf(o);
      // Đơn mới: đổi người bán thì dòng hoa hồng mặc định đổi theo
      let prevSp = f.salesperson_id.value;
      f.salesperson_id.addEventListener('change', () => {
        const w = isNew && [...v.querySelectorAll('#comm .cm-row select.who')].find(s => s.value === 'u' + prevSp);
        if (w) { w.value = 'u' + f.salesperson_id.value; w.dispatchEvent(new Event('change', { bubbles: true })); }
        prevSp = f.salesperson_id.value;
      });
    }
    // Thuế GTGT: đổi thuế suất thì tính lại theo tiền hàng sau chiết khấu + ship
    if (f.vat_rate) {
      let vatTouched = !isNew && Number(o.vat_amount || 0) > 0;
      const reVat = () => { if (vatTouched) return; const d0 = draft(); f.vat_amount.value = fmtMoneyInput(Math.round((d0.subtotal + d0.shipping_fee - d0.discount) * Number(f.vat_rate.value) / 100)); };
      f.vat_rate.addEventListener('change', () => { vatTouched = false; reVat(); calc(); });
      f.vat_amount.addEventListener('input', () => { vatTouched = true; });
      f.addEventListener('input', e => { if (e.target !== f.vat_amount) { reVat(); } });
    }
    // GY_1226_1289: chưa có tiền cọc thì không hỏi hình thức cọc
    if (f.deposit) { const an = () => { $('#htcoc', v).hidden = !(parseMoney(f.deposit.value) > 0); }; f.deposit.addEventListener('input', an); f.deposit.addEventListener('change', an); an(); }
    f.discount.addEventListener('input', () => { discTouched = true; });
    f.dunit.addEventListener('change', () => { discTouched = true; calc(); });
    f.addEventListener('input', () => { markDirty(); calc(); });
    f.addEventListener('change', markDirty);
    D.moneyBlur(f);
    // Bản 1.1.90: đơn bán nháp có khung "Chương trình áp được" (js/v-ctkm.js)
    if (thu && editable && (isNew || o.status === 'moi')) ctkm = D.ctkm?.mount({
      lines, addLine, ckOf, editLineCk, activateDealer, dealerPolicy, dealerGroup, setCk, applyRule,
      partnerId: () => partnerId, date: () => f.order_date.value || today(),
      changed: () => { markDirty(); calc(); f.dispatchEvent(new Event('change')); }
    });
    if (thu && $('#comm', v)) {
      const cbox = $('#comm', v);
      comm = D.commEditor(cbox, commLines, draft, !mgr || !editable);
      cbox.addEventListener('input', markDirty); cbox.addEventListener('change', markDirty);
      cbox.addEventListener('click', e => { if (e.target.closest('.cm-add,.icon-btn')) markDirty(); });
    }
    calc();

    // GY_1226_1062: đơn bán còn là nháp thì phải đủ liên hệ, địa chỉ giao, thông tin hoá đơn mới lưu được
    function thieuThongTin() {
      if (!thu || !(isNew || o.status === 'moi')) return false;
      const thieu = [
        !f.phone.value.trim() && ['Điện thoại liên hệ', f.phone, 'info'],
        f.address && !f.address.value.trim() && ['Địa chỉ giao hàng (hoặc chành xe)', f.address, 'ship'],
        capBill && f.b_name && !f.b_name.value.trim() && ['Tên xuất hoá đơn', f.b_name, 'bill'],
        capBill && f.b_address && !f.b_address.value.trim() && ['Địa chỉ xuất hoá đơn', f.b_address, 'bill']
      ].filter(Boolean);
      $$('.thieu-tt', v).forEach(x => x.classList.remove('thieu-tt'));
      if (!thieu.length) return false;
      thieu.forEach(([, el]) => el.classList.add('thieu-tt'));
      const [, dau, tab] = thieu[0];
      $(tab === 'info' ? '.ftabs .ph-info-btn' : `.ftabs button[data-tab="${tab}"]`, v)?.click();
      D.toast('Chưa lưu được, còn thiếu: ' + thieu.map(x => x[0]).join(', '), 'bad');
      setTimeout(() => { dau.scrollIntoView({ block: 'center' }); dau.focus({ preventScroll: true }); }, 120);
      return true;
    }
    // ----- Lưu -----
    async function save() {
      const name = f.partner_name.value.trim();
      if (!name) { D.toast(`Nhập tên ${cfg.partnerLabel.toLowerCase()}`, 'bad'); f.partner_name.focus(); return false; }
      if (!f.order_date.value) { D.toast('Chọn ngày', 'bad'); return false; }
      const items = readItems().filter(i => i.product_name || i.price);
      if (!items.length) { D.toast('Thêm ít nhất 1 dòng hàng', 'bad'); return false; }
      const bad = items.find(i => !i.product_name || !(i.qty > 0));
      if (bad) { D.toast(!bad.product_name ? 'Có dòng chưa nhập tên sản phẩm' : 'Số lượng phải lớn hơn 0', 'bad'); return false; }
      for (const r of $$('.li', lines)) {
        const dealer = dealerLine(r);
        if (!dealer || !$('.nm', r).value.trim()) continue;
        const ck = $('input.ck', r);
        if (dealer.invalid) {
          D.toast(`Giảm tiền và CK2 phải từ 0 đến tối đa ${num(dealer.cap)}% cho nhóm ${r.dataset.group}`, 'bad');
          ck.focus();
          return false;
        }
      }
      if (thu && id && D.khoaSl(live)) {
        const khoa = i => `${i.product_id ? 'p:' + i.product_id : 'n:' + String(i.product_name).trim()}|${Math.round(Number(i.price) || 0)}|${(Number(i.discount) || 0).toFixed(6)}`;
        const gom = ds => JSON.stringify([...ds.reduce((m, i) => m.set(khoa(i), (m.get(khoa(i)) || 0) + Number(i.qty)), new Map())].sort());
        if (gom(items) !== gom(live.items)) { D.toast('Hàng đã xuất kho, nhờ Quản lý sửa số lượng', 'bad'); return false; }
      }
      if (thieuThongTin()) return false;
      const d = draft();
      if (d.discount > d.subtotal) { D.toast('Chiết khấu đơn lớn hơn tiền hàng', 'bad'); return false; }
      const dep = f.deposit ? parseMoney(f.deposit.value) : 0;
      if (dep > d.total) { D.toast('Tiền cọc lớn hơn tổng tiền', 'bad'); return false; }
      if (comm && mgr && editable) { const err = comm.validate(); if (err) { D.toast(err, 'bad'); return false; } }
      try {
        if (!partnerId) {
          const phone = f.phone.value.trim();
          const dup = S[cfg.partnersKey].find(p => norm(p.name) === norm(name) && (p.phone || '') === phone);
          partnerId = dup ? dup.id : (await D.Store.saveRow(cfg.partnersKey, { name, phone, address: f.address.value.trim(), email: '', note: '', tax_code: '' })).id;
        }
        const head = { id: id || null, order_date: f.order_date.value, partner_id: partnerId || null, partner_name: name, phone: f.phone.value.trim(), address: f.address.value.trim(), shipping_fee: d.shipping_fee, discount: d.discount, note: f.note.value.trim() };
        // Bản 7.0: mốc lúc mở form, máy chủ báo nếu người khác đã lưu chen vào giữa
        if (id && o.updated_at) head.expected_updated_at = o.updated_at;
        if (!thu) head.expected_date = f.expected_date.value || null;
        if (f.salesperson_id) head.salesperson_id = f.salesperson_id.value;
        head.location_id = f.location_id ? (Number(f.location_id.value) || null) : (o.location_id || null);
        if (!thu) { head.vat_rate = Number(f.vat_rate.value) || 0; head.vat_amount = d.vat_amount; }
        if (comm && mgr) head.commissions = comm.read().map(({ _who, ...l }) => l);
        if (thu && items.some(i => i.note) && !(await D.Store.hasCol('order_items', 'note'))) {
          D.toast('Máy chủ chưa bật lưu ghi chú dòng. Bạn có thể giữ nội dung trên trang và thử lại sau.', 'bad');
          return false;
        }
        const saved = await D.Store.saveDoc(cfg.type, head, items);
        if (saved?.updated_at) o.updated_at = saved.updated_at;
        if (thu && saved?.id && f.kenh && f.kenh.value !== (o.kenh || '')) {
          try { await D.Store.setKenh(saved.id, f.kenh.value); o.kenh = f.kenh.value; o.updated_at = null; }
          catch (x) { D.toast('Đã lưu đơn nhưng chưa lưu được nguồn đơn: ' + D.Store.viErr(x), 'bad'); }
        }
        if (thu && capBill && saved?.id && billKey(readBill()) !== billKey(o.bill_info)) {
          try { const at = await D.Store.saveOrderInfo(saved.id, readBill()); if (at) o.updated_at = at; o.bill_info = readBill(); }
          catch (x) { D.toast('Đã lưu đơn nhưng chưa lưu được thông tin xuất hoá đơn: ' + D.Store.viErr(x), 'bad'); }
        }
        // GY_1226_1266: thiếu hàng thì đơn là hàng đặt trước, lưu ngày hẹn giao thành việc nhắc
        const thieu = thu && saved?.id && conGiu ? D.hangThieu(d.items) : [];
        if (thieu.length && !hen && isNew) D.toast('Đơn có hàng thiếu, chưa hẹn ngày giao');
        if (thieu.length && hen) {
          try { await D.luuHenGiao({ id: saved.id }, hen.ngay, thieu, head.salesperson_id || o.salesperson_id, hen.ghi); }
          catch (x) { D.toast('Đã lưu đơn nhưng chưa lưu được ngày hẹn giao: ' + D.Store.viErr(x), 'bad'); }
        }
        // Bản 1.1.27 (GY-1226-508): thông tin mới gõ trong đơn mà hồ sơ khách còn trống thì tự bổ sung vào hồ sơ (không ghi đè ô hồ sơ đã có)
        if (thu && partnerId) {
          const c = S[cfg.partnersKey].find(x => x.id === partnerId);
          if (c) {
            const add = {}, ten = [], put = (k, x, t) => { x = String(x || '').trim(); if (x && !String(c[k] || '').trim()) { add[k] = x; ten.push(t); } };
            put('phone', f.phone.value, 'điện thoại');
            if (!String(c.address || '').trim() && !String(c.ship_address || '').trim() && !/^Gửi chành /.test(f.address.value.trim())) put('ship_address', f.address.value, 'địa chỉ giao');
            if (f.b_name && f.b_need.checked) { const b = readBill(); if (b.name && b.name !== c.name) put('bill_name', b.name, 'tên xuất hoá đơn'); put('tax_code', b.tax_code, 'mã số thuế'); if (b.address !== [c.address, c.ward, c.province].filter(Boolean).join(', ')) put('bill_address', b.address, 'địa chỉ hoá đơn'); if (b.email !== c.email)  put('bill_email', b.email, 'email hoá đơn'); }
            if (ten.length) {
              try { await D.Store.saveRow(cfg.partnersKey, { id: c.id, ...add }); D.toast('Đã bổ sung vào hồ sơ khách: ' + ten.join(', '), 'good'); }
              catch (x) { D.toast('Đã lưu đơn, chưa bổ sung được hồ sơ khách: ' + D.Store.viErr(x), 'bad'); }
            }
          }
        }
        // Đơn đã lưu; phiếu cọc lỗi thì báo riêng, không để form ở trạng thái "Mới" (bấm Lưu lần nữa sẽ tạo đơn trùng)
        if (dep > 0) {
          try { await D.Store.saveRow('payments', { pay_date: today(), direction: 'thu', category: 'ban_hang', customer_id: partnerId || null, order_id: saved.id, partner_name: name, amount: dep, method: f.dep_method?.value || 'tien_mat', note: 'Đặt cọc' }); }
          catch (x) { D.toast('Đã lưu đơn nhưng chưa tạo được phiếu cọc: ' + D.Store.viErr(x) + '. Vào đơn bấm Thu tiền để thu lại.', 'bad'); }
        }
        dirty = false; D.formGuard = null;
        await D.refresh(true);
        return saved;
      } catch (x) { D.toast(D.Store.viErr(x), 'bad'); return false; }
    }
    D.formGuard = { dirty: () => dirty && editable && !isNew, save };
    $('#save', v).onclick = async e => {
      e.target.disabled = true;
      const saved = await save();
      e.target.disabled = false;
      if (!saved) return;
      D.toast(isNew ? `Đã tạo ${saved.code || ''}` : 'Đã lưu', 'good');
      if (isNew) D.go(`${cfg.route}/${saved.id}`); else D.route();
    };
    // Trả lời của Quản lý 31/12: đủ bước và lưu được thì đơn tự chuyển thành phiếu xuất cho kho.
    // Quản lý lên đơn là ghi số luôn; nhân viên lên đơn thì gửi đề nghị ghi số, Quản lý đồng ý là phiếu tự có
    const ld = $('#lendon', v); if (ld) ld.onclick = async () => {
      ld.disabled = true;
      try {
        const saved = await save(); if (!saved) return;
        const d = S.orders.find(x => x.id === saved.id), mo = () => (isNew ? D.go(`${cfg.route}/${d.id}`) : D.route());
        if (D.vuongNo(d) || d.help_reason) { mo(); return D.toast(d.help_reason ? 'Đã lưu. Còn đề xuất chưa xử lý xong nên chưa chuyển kho.' : 'Đã lưu. Khách vượt hạn nợ, xử lý bước Công nợ, bảo lãnh rồi mới chuyển kho.', 'bad'); }
        if (d.approval_state === 'can_duyet' && !mgr) { mo(); return D.toast('Đã lưu, đơn đang chờ Quản lý duyệt giá.'); }
        const ok = await D.attempt(() => (mgr ? (d.approval_state === 'can_duyet' ? D.Store.reviewOrderRecording(d.id, 'approve', 'Đồng ý ghi số') : D.Store.setDocStatus('order', d.id, 'da_xac_nhan')) : D.Store.reviewOrderRecording(d.id, 'request', 'Đề nghị ghi số')));
        await D.refresh(true); mo();
        if (ok !== false) { const k = S.pickings.find(x => x.src_type === 'order' && x.src_id === d.id && x.status === 'san_sang'); D.toast(mgr ? `Đã lên đơn${k ? `, chuyển phiếu xuất ${k.code} cho ${D.tenKho() || 'kho'}` : ''}` : 'Đã gửi Quản lý. Quản lý đồng ý là phiếu tự chuyển kho.', 'good'); }
      } finally { ld.disabled = false; }
    };
    $('#discard', v).onclick = () => { dirty = false; D.formGuard = null; if (isNew) D.go(cfg.route); else D.route(); };
    if (isNew) return;

    // ----- Hành động trạng thái (tự lưu trước nếu đang sửa) -----
    // Bản 1.1.82 (GY_1226_578): phiếu giao đã ký, đính vào đơn (lưu như tệp trong Trao đổi)
    if (thu && !isNew && ['da_xac_nhan', 'dang_giao', 'hoan_tat'].includes(o.status)) D.phieuKyCard(v, o);
    D.chatter($('#chat', v), cfg.type, id, `${o.code} · ${o.partner_name}`);
    const saveFirst = async () => { if (!dirty) return true; return !!(await save()); };
    const setStatus = async to => {
      if (to !== 'huy' && to !== cfg.flow[0] && thieuThongTin()) return;
      if (!(await saveFirst())) return;
      const L = S[cfg.listKey].find(x => x.id === id);
      const p2 = D.calc.payState(cfg, L);
      const lbl = cfg.STATUS[to].label;
      if (thu && to === 'huy') return D.lostSheet(L);
      if (to === 'huy' && !(await D.confirm(`Huỷ ${o.code}?`, cfg.stockOn.includes(L.status) ? 'Hàng đã xuất/nhập sẽ được hoàn lại kho tự động. Tiền đã thu/trả vẫn giữ, xử lý ở mục Công nợ.' : 'Chứng từ chuyển sang Đã huỷ. Sau đó chỉ Quản lý mở lại được.', 'Huỷ chứng từ'))) return D.route();
      if (thu && to === 'hoan_tat') return D.xongGiao(L);
      const stockWarn = thu && to === 'dang_giao' ? stockShortages(L.items) : [];
      if (stockWarn.length && !(await D.confirm('Xuất kho khi thiếu hàng?', 'Tồn kho sẽ âm: ' + stockWarn.join('; '), 'Vẫn xuất kho', false))) return D.route();
      if (thu && to === 'hoan_tat' && p2.left > 0 && !(await D.confirm('Đã giao xong?', `Đơn còn ${money(p2.left)} chưa thu, vẫn tính vào công nợ phải thu của khách cho đến khi thu đủ.`, 'Đã giao xong', false))) return D.route();
      if (!thu && to === 'da_nhan' && !(await D.confirm('Nhận hàng vào kho?', `Cộng ${num(sum(L.items, 'qty'))} đơn vị vào tồn kho và cập nhật giá vốn bình quân. Phát sinh công nợ phải trả ${money(L.total)}.`, 'Nhận hàng', false))) return D.route();
      if (mgr && cfg.final.includes(L.status) && to === cfg.flow[0] && !(await D.confirm('Mở lại chứng từ?', 'Chứng từ về bước đầu, phần kho đã xuất/nhập (nếu có) được hoàn lại.', 'Mở lại', false))) return D.route();
      if (await D.attempt(() => D.Store.setDocStatus(cfg.type, id, to), `${o.code}: ${lbl}`)) { if (thu && ['dang_giao', 'huy'].includes(to)) await D.xongHenGiao(id); await D.refresh(true); }
      D.route();
    };
    $$('[data-to]', v).forEach(b => { b.onclick = () => setStatus(b.dataset.to); });
    const curL = () => S[cfg.listKey].find(x => x.id === id);
    if (thu) setTimeout(() => D.ganBuoc(v, o, { saveFirst, coDon: curL }));
    // Dùng thử: chứng từ thật chỉ xem, gỡ các nút thao tác (máy chủ cũng chặn)
    if (D.inTrial?.() && !o.is_trial) {
      ['#apv', '#rej', '#revise', '#req_post', '#help', '#helpok', '#ret', '#refund', '#pay', '#pay2', '#del'].forEach(k => $(k, v)?.remove());
      $$('.doc-action-group', v).forEach(group => { if (!$('button,a', $('.doc-action-menu', group))) group.remove(); });
    }
    const review = async (action, label) => {
      if (!(await saveFirst())) return;
      if (!(await D.Store.hasCol('order_items', 'note'))) { D.toast('Máy chủ chưa bật quy trình ghi số. Thử lại sau khi cập nhật.', 'bad'); return; }
      if (action !== 'request' && curL().approval_state !== 'can_duyet') { D.route(); D.toast('Đơn đã thay đổi. Xem lại trước khi xác nhận.'); return; }
      const done = async note => {
        const ok = await D.attempt(() => D.Store.reviewOrderRecording(id, action, note), action === 'request' ? 'Đã gửi đề nghị ghi số tới Quản lý' : action === 'approve' ? 'Đã xác nhận đơn' : 'Đã gửi phản hồi cho người phụ trách');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      };
      if (action === 'request') return done('');
      const required = action !== 'approve';
      D.sheet({
        title: label + ' ' + o.code, sub: esc(curL().approval_note || ''),
        body: `<label class="field"><span>${action === 'revise' ? 'Nội dung cần sửa' : action === 'reject' ? 'Lý do từ chối' : 'Ghi chú (không bắt buộc)'}</span><textarea name="note" maxlength="500" rows="3" ${required ? 'required' : ''}></textarea></label>`,
        submit: label,
        onSubmit: form => {
          const note = form.note.value.trim();
          if (required && !note) { D.toast('Ghi lý do hoặc nội dung cần sửa', 'bad'); return false; }
          return done(note);
        }
      });
    };
    $('#req_post', v)?.addEventListener('click', () => review('request', 'Đề nghị ghi số'));
    $('#apv', v)?.addEventListener('click', () => review('approve', 'Đồng ý ghi số'));
    $('#rej', v)?.addEventListener('click', () => review('reject', 'Từ chối ghi số'));
    $('#revise', v)?.addEventListener('click', () => review('revise', 'Sửa lại đơn ghi số'));
    const hp = $('#help', v); if (hp) hp.onclick = async () => { if (await saveFirst()) D.helpSheet(curL(), { title: 'Đề xuất', sub: 'Gửi đề xuất về giá, công nợ hoặc vấn đề khác của đơn.', reason: 'Nội dung đề xuất', to: 'Gửi cho', submit: 'Gửi đề xuất' }); };
    const hok = $('#helpok', v); if (hok) hok.onclick = () => D.resolveHelpSheet(curL());
    const ret = $('#ret', v); if (ret) ret.onclick = async () => { if (await saveFirst()) D.returnSheet(curL()); };
    const rfb = $('#refund', v);
    if (rfb) rfb.onclick = () => D.paymentSheet({ direction: thu ? 'chi' : 'thu', category: thu ? 'hoan_khach' : 'ncc_hoan', partnerId: o.partner_id, partnerName: o.partner_name, docId: id, amount: overPaid });
    const pb = $('#pay', v);
    if (pb) pb.onclick = async () => { if (!(await saveFirst())) return; const L = S[cfg.listKey].find(x => x.id === id); D.paymentSheet({ direction: cfg.payDir, partnerId: L.partner_id, partnerName: L.partner_name, docId: id, amount: D.calc.payState(cfg, L).left }); };
    $('#print', v)?.addEventListener('click', () => thu ? D.printOrderToa(curL()) : D.printDoc(cfg, curL()));
    $('#pdf', v)?.addEventListener('click', () => D.printOrderToa(curL(), true));
    $('#zalo', v)?.addEventListener('click', async () => {
      const doc = live || o, c = S.customers.find(x => x.id === doc.partner_id) || {};
      const lines = (doc.items || []).map((i, k) => `${k + 1}. ${i.product_name} x ${num(i.qty)} = ${money(D.lineAmt(i))}`).join('\n');
      const bank = D.company?.().bank ? `\nSTK: ${D.company().bank}` : '';
      const msg = `${doc.status === 'moi' ? 'Báo giá' : 'Đơn hàng'} ${doc.code} - ${doc.partner_name}\n${lines}\nTổng cộng: ${money(doc.total)}${bank}`;
      try { await navigator.clipboard.writeText(msg); D.toast('Đã copy tin nhắn gửi Zalo', 'good'); } catch (_) { D.toast('Không copy được tự động', 'bad'); }
      const zl = String(doc.phone || c.phone || '').replace(/^\+?84/, '0').replace(/\D/g, '');
      if (zl) window.open('https://zalo.me/' + zl, '_blank', 'noopener');
    });
    const del = $('#del', v);
    if (del) del.onclick = async () => {
      if (!(await D.confirm(`Xoá ${o.code}?`, 'Xoá hẳn chứng từ và dòng hàng, không khôi phục được. Chứng từ đã xuất/nhập kho phải Huỷ trước. Nếu chỉ muốn dừng, dùng Huỷ.', 'Xoá vĩnh viễn'))) return;
      dirty = false; D.formGuard = null;
      if (await D.attempt(() => D.Store.deleteDoc(cfg.type, id), 'Đã xoá')) { await D.refresh(true); D.go(cfg.route); }
    };
  }

  // ================= Chi tiết đơn hàng: mỗi dòng hàng là 1 dòng (như menu dòng đơn hàng của Odoo) =================
  function lineList(v, cfg, opt = {}) {
    const thu = cfg.type === 'order', mgr = D.isMgr();
    D.nav = cfg.route + (opt.price ? '/gia' : opt.analysis ? '/phan-tich' : '/chi-tiet');
    const rows = () => S[cfg.listKey].flatMap(o => o.items.map(i => ({ o, i })));
    const amt = r => D.lineAmt(r.i);
    const listV = r => Number(r.i.qty) * Number(r.i.price);
    const cost = r => Number(r.i.qty) * Number(r.i.unit_cost || 0);
    const counted = r => cfg.counted.includes(r.o.status);
    const prod = r => (r.i.product_id ? S.products.find(p => p.id === r.i.product_id) : null);
    const analysis = opt.analysis ? {
      defaultView: 'graph', graphX: 'date:thang', graphMeasure: 'amount', graphType: 'bar',
      presets: [
        { label: thu ? 'Doanh số theo tháng' : 'Tiền mua theo tháng', view: 'graph', filters: ['counted'], gv: { x: 'date:thang', m: 'amount', type: 'bar' } },
        { label: 'Theo sản phẩm', view: 'graph', filters: ['counted'], gv: { x: 'product', m: 'amount', type: 'hbar' } },
        { label: 'Theo danh mục cha', view: 'graph', filters: ['counted'], gv: { x: 'cgr', m: 'amount', type: 'hbar' } },
        { label: 'Pivot: danh mục cha › danh mục × tháng', view: 'pivot', filters: ['counted'], pv: { rows: ['cgr', 'categ'], cols: ['date:thang'], m: 'amount' } },
        { label: thu ? 'Theo khách hàng' : 'Theo nhà cung cấp', view: 'graph', filters: ['counted'], gv: { x: 'partner', m: 'amount', type: 'hbar' } },
        { label: 'Theo nhân viên, từng tháng', view: 'graph', filters: ['counted'], gv: { x: 'date:thang', s: 'by', m: 'amount', type: 'stack' } },
        { label: 'Số lượng theo sản phẩm', view: 'graph', filters: ['counted'], gv: { x: 'product', m: 'qty', type: 'hbar' } },
        ...(thu && D.canSeeMargin() ? [{ label: 'Lãi gộp theo sản phẩm', view: 'graph', filters: ['counted'], gv: { x: 'product', m: 'gp', type: 'hbar' } }, { label: 'Lãi gộp theo tháng', view: 'graph', filters: ['counted'], gv: { x: 'date:thang', m: 'gp', type: 'bar' } }] : []),
        { label: 'Pivot: sản phẩm × tháng', view: 'pivot', filters: ['counted'], pv: { rows: ['product'], cols: ['date:thang'], m: 'amount' } },
        { label: 'Pivot: nhân viên › khách × tháng', view: 'pivot', filters: ['counted'], pv: { rows: ['by', 'partner'], cols: ['date:quy'], m: 'amount' } }
      ]
    } : {};
    // Phân tích giá: giá bình quân luôn = tiền / số lượng của đúng nhóm đang xem (không cộng giá từng dòng)
    const qtyOf = r => Number(r.i.qty) || 0;
    const netp = r => (qtyOf(r) ? amt(r) / qtyOf(r) : 0);
    const refOf = r => { const p = prod(r); return p ? Number(thu ? p.price : p.cost) || 0 : 0; };
    const wavg = (rs, f) => { const q = D.sum(rs, qtyOf); return q ? D.sum(rs, r => f(r) * qtyOf(r)) / q : 0; };
    const pctf = x => (x > 0.05 ? '+' : '') + D.num(Math.round(x * 10) / 10) + '%';
    const showRef = thu || D.canSeeMargin(); // giá vốn hiện tại: chỉ tài khoản có cờ Xem lợi nhuận (bản 9.2)
    const priceCols = [
      { key: 'listp', label: thu ? 'Đơn giá bình quân' : 'Giá nhập bình quân', get: r => Number(r.i.price), align: 'r', fmt: money, agg: rs => wavg(rs, r => Number(r.i.price)) },
      { key: 'dpct', label: 'CK bình quân', get: r => Number(r.i.discount || 0), align: 'r', fmt: x => (x ? D.num(Math.round(x * 10) / 10) + '%' : '-'), agg: rs => { const l = D.sum(rs, listV); return l ? (1 - D.sum(rs, amt) / l) * 100 : 0; } },
      { key: 'netp', label: 'Giá sau CK bình quân', get: netp, align: 'r', fmt: money, agg: rs => { const q = D.sum(rs, qtyOf); return q ? D.sum(rs, amt) / q : 0; }, render: r => `<b>${money(netp(r))}</b>` },
      { key: 'minp', label: 'Thấp nhất', get: netp, align: 'r', fmt: money, agg: rs => Math.min(...rs.filter(qtyOf).map(netp)) },
      { key: 'maxp', label: 'Cao nhất', get: netp, align: 'r', fmt: money, agg: rs => Math.max(...rs.filter(qtyOf).map(netp)) },
      { key: 'lastp', label: 'Gần nhất', get: netp, align: 'r', fmt: money, agg: rs => { const x = rs.filter(qtyOf).reduce((m, r) => (!m || r.o.order_date > m.o.order_date || (r.o.order_date === m.o.order_date && r.o.id > m.o.id) ? r : m), null); return x ? netp(x) : 0; } },
      ...(showRef ? [
        { key: 'refp', label: thu ? 'Giá niêm yết hiện tại' : 'Giá vốn hiện tại', get: refOf, align: 'r', fmt: money, agg: rs => wavg(rs, refOf), optional: 'hide' },
        { key: 'vsref', label: thu ? 'So với giá niêm yết' : 'So với giá vốn hiện tại', get: r => (refOf(r) ? (netp(r) / refOf(r) - 1) * 100 : 0), align: 'r', fmt: pctf,
          agg: rs => { const b = rs.filter(r => refOf(r) && qtyOf(r)); const base = D.sum(b, r => refOf(r) * qtyOf(r)); return base ? (D.sum(b, amt) / base - 1) * 100 : 0; },
          render: r => { if (!refOf(r)) return '<span class="muted">-</span>'; const x = (netp(r) / refOf(r) - 1) * 100; return `<span class="${thu ? (x < -0.05 ? 'owe' : '') : (x > 0.05 ? 'owe' : x < -0.05 ? 'pos' : '')}">${pctf(x)}</span>`; } }
      ] : [])
    ];
    const pricing = opt.price ? {
      defaultView: 'list',
      presets: [
        { label: 'Giá theo sản phẩm', view: 'list', filters: ['counted'], groups: ['product'] },
        { label: 'Giá theo danh mục › sản phẩm', view: 'list', filters: ['counted'], groups: ['categ', 'product'] },
        { label: thu ? 'Lịch sử giá từng lần bán (mới nhất trước)' : 'Lịch sử giá từng lần mua (mới nhất trước)', view: 'list', filters: ['counted'] },
        { label: thu ? 'Giá theo sản phẩm › khách hàng' : 'Giá theo sản phẩm › nhà cung cấp', view: 'list', filters: ['counted'], groups: ['product', 'partner'] },
        { label: 'Diễn biến giá theo tháng (Pivot)', view: 'pivot', filters: ['counted'], pv: { rows: ['product'], cols: ['date:thang'], m: 'netp' } },
        { label: thu ? 'So sánh giá giữa các khách (Pivot)' : 'So sánh giá giữa các NCC (Pivot)', view: 'pivot', filters: ['counted'], pv: { rows: ['product'], cols: ['partner'], m: 'netp' } },
        ...(thu ? [{ label: 'Giá theo nhân viên bán (Pivot)', view: 'pivot', filters: ['counted'], pv: { rows: ['product'], cols: ['by'], m: 'netp' } }] : []),
        { label: 'Biểu đồ giá bình quân theo sản phẩm', view: 'graph', filters: ['counted'], gv: { x: 'product', m: 'netp', type: 'hbar' } },
        ...(showRef ? [{ label: thu ? 'Bán lệch giá niêm yết theo sản phẩm' : 'Giá mua lệch giá vốn theo sản phẩm', view: 'graph', filters: ['counted'], gv: { x: 'product', m: 'vsref', type: 'hbar' } }] : []),
        { label: 'Giá bình quân theo tháng', view: 'graph', filters: ['counted'], gv: { x: 'date:thang', m: 'netp', type: 'bar' } }
      ]
    } : {};
    v.innerHTML = `<div class="page-head"><div><h1>${opt.price ? 'Phân tích giá ' + (thu ? 'bán' : 'mua') : opt.analysis ? 'Phân tích ' + (thu ? 'bán hàng' : 'mua hàng') : 'Chi tiết ' + (thu ? 'đơn bán' : 'đơn mua')}</h1><p class="sub">Mỗi dòng là 1 sản phẩm trên 1 ${thu ? 'báo giá / đơn bán' : 'đơn mua'}. Dùng để xem bán ${thu ? '' : '(mua) '}được bao nhiêu theo sản phẩm, khách, nhân viên, tháng. Bấm dòng để mở đơn.</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: (opt.price ? 'price-' : opt.analysis ? 'an-' : 'lines-') + cfg.type, title: opt.price ? 'Phân tích giá ' + (thu ? 'bán' : 'mua') : opt.analysis ? 'Phân tích ' + (thu ? 'bán hàng' : 'mua hàng') : 'Chi tiết ' + (thu ? 'đơn bán' : 'đơn mua'),
      ...analysis, ...pricing,
      thanhLoc: true,
      ...(opt.price ? { init: st => { if (!st._pg) { st.groups = ['product']; st._pg = 1; } } } : {}),
      rows,
      defaultFilters: ['counted'],
      defaultOrder: (a, b) => b.o.order_date.localeCompare(a.o.order_date) || b.o.id - a.o.id || a.i.line_no - b.i.line_no,
      rowHref: r => `#/${cfg.route}/${r.o.id}`,
      rowKey: r => r.o.id + '-' + r.i.id,
      columns: [
        { key: 'code', label: 'Đơn', get: r => r.o.code, render: r => `<b>${esc(r.o.code)}</b>`, required: true },
        { key: 'date', label: thu ? 'Ngày đơn' : 'Ngày đặt', get: r => r.o.order_date, fmt: fmtDate },
        { key: 'partner', label: cfg.partnerLabel, get: r => r.o.partner_name },
        { key: 'sku', label: 'Mã SP', get: r => prod(r)?.sku || '', optional: 'hide' },
        { key: 'product', label: 'Sản phẩm', get: r => r.i.product_name, render: r => `<b>${esc(r.i.product_name)}</b>`, cls: 'clip' },
        { key: 'categ', label: 'Danh mục', get: r => D.categName(prod(r)) || 'Chưa có danh mục', optional: 'hide', cls: 'clip' },
        { key: 'qty', label: 'Số lượng', get: r => Number(r.i.qty), align: 'r', fmt: num, sum: true },
        ...(opt.price ? priceCols : []),
        { key: 'unit', label: 'Đơn vị', get: r => r.i.unit || prod(r)?.unit || '', optional: 'hide' },
        { key: 'price', label: thu ? 'Đơn giá' : 'Giá nhập', get: r => Number(r.i.price), align: 'r', fmt: money },
        { key: 'disc', label: 'CK %', get: r => Number(r.i.discount || 0), align: 'r', fmt: x => (x ? D.num(x) + '%' : '') },
        { key: 'list', label: 'Tiền theo giá', get: listV, align: 'r', sum: true, optional: 'hide' },
        { key: 'amount', label: 'Thành tiền', get: amt, align: 'r', sum: true, metaSum: true },
        ...(thu && D.canSeeMargin() ? [
          { key: 'cost', label: 'Giá vốn', get: cost, align: 'r', sum: true, optional: 'hide' },
          { key: 'gp', label: 'Lãi gộp', get: r => amt(r) - cost(r), align: 'r', sum: true, render: r => { const g = amt(r) - cost(r); return `<span class="${g < 0 ? 'neg' : ''}">${money(g)}</span>`; } },
          { key: 'margin', label: 'Biên', get: r => (amt(r) ? (amt(r) - cost(r)) / amt(r) * 100 : 0), align: 'r', fmt: x => D.num(Math.round(x * 10) / 10) + '%', optional: 'hide' }
        ] : []),
        { key: 'status', label: 'Trạng thái', get: r => cfg.STATUS[r.o.status]?.label, render: r => D.statusPill(cfg, r.o.status) },
        ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', get: r => D.nameOf(D.salesOf(r.o)), phoneAlways: true }] : []),
        { key: 'by', label: 'Người tạo', get: r => D.nameOf(r.o.created_by), cls: 'muted', optional: thu ? 'hide' : undefined }
      ].filter(c => !opt.price || !['price', 'disc', 'list', 'cost', 'gp', 'margin', 'status'].includes(c.key)),
      staff: thu ? { of: r => D.salesOf(r.o), group: 'Nhân viên bán hàng' } : { of: r => r.o.created_by, group: 'Người tạo' },
      searchFields: [
        { key: 'product', label: 'Sản phẩm', get: r => [r.i.product_name, prod(r)?.sku || ''] },
        { key: 'categ', label: 'Danh mục', get: r => D.categName(prod(r)) },
        { key: 'partner', label: cfg.partnerLabel, get: r => r.o.partner_name },
        { key: 'code', label: 'Mã đơn', get: r => r.o.code },
        { key: 'by', label: 'Người tạo', get: r => D.nameOf(r.o.created_by) }
      ],
      filters: [
        { key: 'counted', group: 'Ghi nhận', label: thu ? 'Đã chốt bán (không tính báo giá, đơn huỷ)' : 'Đã nhận hàng', fn: counted },
        ...Object.entries(cfg.STATUS).map(([k, s2]) => ({ key: 'st:' + k, group: 'Trạng thái', label: s2.label, fn: r => r.o.status === k })),
        thu ? { key: 'mine', group: 'Nhân viên bán hàng', label: 'Đơn tôi bán', fn: r => D.salesOf(r.o) === S.me.id } : { key: 'mine', group: 'Người tạo', label: 'Đơn của tôi', fn: r => r.o.created_by === S.me.id },
        { key: 'disc', group: 'Chiết khấu', label: 'Có chiết khấu dòng', fn: r => Number(r.i.discount) > 0 },
        { key: 'free', group: 'Danh mục', label: 'Sản phẩm ngoài danh mục', fn: r => !r.i.product_id },
        ...D.dateFilters(r => r.o.order_date)
      ],
      groupBys: [
        { key: 'product', label: 'Sản phẩm', get: r => r.i.product_name },
        { key: 'cgr', label: 'Danh mục cha', get: r => D.categRootName(prod(r)) || 'Chưa có danh mục' },
        { key: 'categ', label: 'Danh mục', get: r => D.categName(prod(r)) || 'Chưa có danh mục' },
        { key: 'partner', label: cfg.partnerLabel, get: r => r.o.partner_name },
        { key: 'status', label: 'Trạng thái', get: r => cfg.STATUS[r.o.status]?.label },
        ...(thu ? [{ key: 'sp', label: 'Nhân viên bán hàng', get: r => D.nameOf(D.salesOf(r.o)), phoneAlways: true }] : []),
        { key: 'by', label: 'Người tạo', get: r => D.nameOf(r.o.created_by) },
        { key: 'code', label: 'Đơn', get: r => r.o.code, desc: true },
        ...D.dateGroups('date', thu ? 'Ngày đơn' : 'Ngày đặt', r => r.o.order_date)
      ],
      pivotRow: 'product', pivotCol: opt.price ? 'partner' : 'date:thang', pivotMeasure: opt.price ? 'netp' : 'amount'
    });
  }

  const router = cfg => (v, [b, c], params) => {
    if (b === 'chi-tiet') return lineList(v, cfg);
    if (b === 'phan-tich') return lineList(v, cfg, { analysis: true });
    if (b === 'pheu' && cfg.type === 'order') return D.salesFunnelPage(v);
    if (b === 'giai-doan' && cfg.type === 'order') return D.pipelinePage(v);
    if (b === 'diem-ket' && cfg.type === 'order') return D.stuckPage(v);
    if (b === 'bang-gia' && cfg.type === 'order') return c ? D.pricelistPage(v, c === 'moi' ? null : Number(c)) : D.pricelistsPage(v);
    if (b === 'gia') return lineList(v, cfg, { price: true });
    if (b === 'moi') return docPage(v, cfg, null, params);
    if (b && c === 'sua') return D.go(`${cfg.route}/${b}`);
    if (b) return docPage(v, cfg, Number(b), params);
    return docList(v, cfg, params);
  };
  document.addEventListener('click', e => {
    const group = e.target.closest('.doc-action-group');
    const action = e.target.closest('.doc-action-menu :is(button,a)');
    $$('.doc-action-group[open]').forEach(menu => { if (menu !== group || action) menu.open = false; });
    const trigger = e.target.closest('.doc-action-group > summary');
    if (trigger) group.classList.toggle('align-right', trigger.getBoundingClientRect().left + 208 > innerWidth);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const group = $('.doc-action-group[open]');
    if (group) { group.open = false; $('summary', group).focus(); }
  });
  D.routes['ban-hang'] = router(D.DOCS.order);
  D.routes['don-hang'] = router(D.DOCS.order); // địa chỉ cũ
  D.routes['mua-hang'] = router(D.DOCS.purchase);
})();
