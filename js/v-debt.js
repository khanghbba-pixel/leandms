// Công nợ: phải thu khách hàng (tuổi nợ), phải trả NCC, phiếu thu chi, bảng trượt lập phiếu
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  // ================= Phải thu / phải trả (danh sách kiểu Odoo + tuổi nợ) =================
  function aging(v, kind) {
    const cust = kind === 'customer';
    const cfg = cust ? D.DOCS.order : D.DOCS.purchase;
    const partners = S[cust ? 'customers' : 'suppliers'];
    const led = D.calc.ledger(kind);
    const R = p => led[p.id] || { debit: 0, credit: 0, balance: 0, aging: [0, 0, 0, 0], docs: [], pays: [] };
    const live = Object.values(led).filter(r => r.balance > 0);
    const total = sum(live, 'balance');
    const buckets = [0, 1, 2, 3].map(i => sum(live, r => r.aging[i]));
    const overdue = buckets[1] + buckets[2] + buckets[3];
    const prepaid = -sum(Object.values(led).filter(r => r.balance < 0), 'balance');
    const canPay = cust || D.isMgr();
    const ageOf = p => { const a = R(p).aging; return R(p).balance <= 0 ? 'Hết nợ' : a[3] ? 'Trên 90 ngày' : a[2] ? '61 - 90 ngày' : a[1] ? '31 - 60 ngày' : 'Trong hạn (0 - 30)'; };
    v.innerHTML = `${D.subnav(D.SUB.no, cust ? 'cong-no' : 'cong-no/phai-tra')}
      <div class="page-head"><div><h1>${cust ? 'Phải thu khách hàng' : 'Phải trả nhà cung cấp'}</h1><p class="sub">${cust ? 'Nợ phát sinh khi báo giá được xác nhận thành đơn bán, giảm khi lập phiếu thu. Tuổi nợ tính từ ngày đơn, tiền thu trừ vào đơn cũ nhất trước.' : 'Nợ phát sinh khi nhận hàng vào kho, giảm khi lập phiếu chi.'}</p></div></div>
      <div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'aging-' + kind, title: cust ? 'Phải thu' : 'Phải trả',
      actions: canPay ? `<button type="button" class="btn primary" data-newpay>${cust ? 'Phiếu thu' : 'Phiếu chi'}</button>` : '',
      above: `<div class="kpis">
          <div class="kpi hero"><div class="k">${cust ? 'Tổng phải thu' : 'Tổng phải trả'}</div><div class="v">${money(total)}</div><div class="d">${live.length} ${cust ? 'khách' : 'nhà cung cấp'} còn nợ</div></div>
          <div class="kpi ${overdue > 0 ? 'warnk' : ''}"><div class="k">Quá 30 ngày</div><div class="v">${money(overdue)}</div><div class="d">${D.pct(overdue, total)} tổng nợ</div></div>
          <div class="kpi"><div class="k">Trên 90 ngày</div><div class="v">${money(buckets[3])}</div><div class="d">${buckets[3] ? 'Nên nhắc nợ ngay' : 'Không có'}</div></div>
          <div class="kpi"><div class="k">${cust ? 'Khách trả trước' : 'Đã ứng trước NCC'}</div><div class="v">${money(prepaid)}</div><div class="d">trừ vào đơn sau</div></div>
        </div>
        <div class="card"><h2>Tuổi nợ</h2>${D.chart.hbars(D.AGING.map((t, i) => ({ name: t, value: buckets[i], sub: D.pct(buckets[i], total), color: `var(--age-${i + 1})` })), { empty: 'Không còn công nợ' })}</div>`,
      rows: () => partners,
      defaultFilters: ['owe'],
      defaultOrder: (a, b) => R(b).balance - R(a).balance,
      rowHref: p => `#/${cfg.partnerRoute}/${p.id}`,
      model: kind,
      bulk: [{ label: 'Nhắc nợ (lên lịch gọi)', only: p => R(p).balance > 0, none: 'Các đối tác đã chọn không còn nợ', run: rs => { D.activitySheet({ targets: rs.map(p => ({ model: kind, res_id: p.id, res_name: p.name })), summary: cust ? 'Gọi nhắc khách thanh toán công nợ' : 'Thu xếp trả nợ nhà cung cấp', onDone: () => D.route() }); return 'keep'; } }],
      columns: [
        { key: 'name', label: cust ? 'Khách hàng' : 'Nhà cung cấp', get: p => p.name, render: p => `<b>${esc(p.name)}</b>`, required: true },
        { key: 'phone', label: 'Điện thoại', get: p => p.phone },
        { key: 'debit', label: 'Phát sinh', get: p => R(p).debit, align: 'r', sum: true, optional: 'hide' },
        { key: 'credit', label: cust ? 'Đã thu' : 'Đã trả', get: p => R(p).credit, align: 'r', sum: true, optional: 'hide' },
        ...D.AGING.map((t, i) => ({ key: 'a' + i, label: t, get: p => R(p).aging[i], align: 'r', sum: true, render: p => { const x = R(p).aging[i]; return x ? `<span class="${i ? 'owe' : ''}">${money(x)}</span>` : '<span class="muted">-</span>'; } })),
        { key: 'balance', label: 'Còn nợ', get: p => R(p).balance, align: 'r', sum: true, metaSum: true, render: p => { const b = R(p).balance; return b > 0 ? `<b>${money(b)}</b>` : b < 0 ? `<span class="pos">${money(b)}</span>` : '<span class="muted">0 ₫</span>'; } },
        { key: 'pay', label: '', get: () => '', render: p => (canPay && R(p).balance > 0 ? `<button type="button" class="btn sm tint" data-pay="${p.id}">${cust ? 'Thu' : 'Trả'}</button>` : '') }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: p => p.name }, { key: 'phone', label: 'Điện thoại', get: p => p.phone }],
      filters: [
        { key: 'owe', group: 'Công nợ', label: 'Còn nợ', fn: p => R(p).balance > 0 },
        { key: 'over', group: 'Công nợ', label: 'Quá 30 ngày', fn: p => R(p).aging[1] + R(p).aging[2] + R(p).aging[3] > 0 },
        { key: 'o90', group: 'Công nợ', label: 'Trên 90 ngày', fn: p => R(p).aging[3] > 0 },
        { key: 'pre', group: 'Công nợ', label: cust ? 'Trả trước' : 'Đã ứng trước', fn: p => R(p).balance < 0 }
      ],
      groupBys: [{ key: 'age', label: 'Tuổi nợ lâu nhất', get: ageOf }, { key: 'by', label: 'Người tạo', get: p => D.nameOf(p.created_by) }],
      pivotRow: 'age', pivotMeasure: 'balance',
      extraSheets: rows => [[cust ? 'Phải thu' : 'Phải trả', rows.map(p => ({ [cust ? 'Khách hàng' : 'Nhà cung cấp']: p.name, 'SĐT': p.phone, 'Phát sinh': R(p).debit, [cust ? 'Đã thu' : 'Đã trả']: R(p).credit, '0 - 30 ngày': R(p).aging[0], '31 - 60 ngày': R(p).aging[1], '61 - 90 ngày': R(p).aging[2], 'Trên 90 ngày': R(p).aging[3], 'Còn nợ': R(p).balance }))]]
    });
    $('#lv', v).addEventListener('click', e => {
      const b = e.target.closest('[data-pay]');
      if (b) { e.stopPropagation(); e.preventDefault(); const p = partners.find(x => x.id === +b.dataset.pay); D.paymentSheet({ direction: cfg.payDir, partnerId: p.id, partnerName: p.name, amount: R(p).balance }); return; }
      if (e.target.closest('[data-newpay]')) D.paymentSheet({ direction: cfg.payDir });
    }, true);
  }

  // ================= Phiếu thu chi (danh sách kiểu Odoo) =================
  function payments(v, params) {
    const mgr = D.isMgr();
    const loai = params?.get('loai');
    D.nav = 'cong-no/phieu' + (loai ? '?loai=' + loai : '');
    const docOf = p => (p.order_id ? S.orders.find(o => o.id === p.order_id) : p.purchase_id ? S.purchases.find(o => o.id === p.purchase_id) : null);
    const catOf = p => D.CAT[p.direction]?.[p.category] || '';
    v.innerHTML = `${D.subnav(D.SUB.no, 'cong-no/phieu')}
      <div class="page-head"><div><h1>Phiếu thu chi</h1><p class="sub">Phiếu thu: tiền khách trả, thu khác. Phiếu chi: trả nhà cung cấp, chi phí, hoa hồng. ${mgr ? 'Bấm vào phiếu để sửa hoặc xoá.' : 'Nhân viên lập được phiếu thu; sửa, xoá phiếu và lập phiếu chi là việc của Quản lý.'}</p></div></div>
      <div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'payments', title: 'Phiếu thu chi',
      init: st => { st.filters = st.filters.filter(k => k !== 'thu' && k !== 'chi'); if (loai) st.filters.push(loai); },
      actions: `<button type="button" class="btn primary" data-thu>Phiếu thu</button>${mgr ? '<button type="button" class="btn" data-chi>Phiếu chi</button>' : ''}`,
      rows: () => (D.isMgr() ? S.payments : S.payments.filter(p => p.direction === 'thu' && (p.category || 'ban_hang') === 'ban_hang')),
      defaultOrder: (a, b) => b.pay_date.localeCompare(a.pay_date) || b.id - a.id,
      ...(mgr ? { onRow: p => D.paymentSheet({ edit: p }) } : {}),
      bulk: [{ label: 'Xoá', danger: true, mgr: true, only: p => !D.isLocked(p.pay_date), none: 'Phiếu thuộc kỳ đã chốt sổ, không xoá được', confirm: rs => [`Xoá ${rs.length} phiếu?`, 'Công nợ và lời lỗ thay đổi tương ứng. Không khôi phục được.', 'Xoá phiếu'], run: rs => D.bulkRun(rs, p => D.Store.deleteRow('payments', p.id), 'Đã xoá') }],
      columns: [
        { key: 'code', label: 'Mã phiếu', get: p => p.code, render: p => `<b>${esc(p.code)}</b>`, required: true },
        { key: 'date', label: 'Ngày', get: p => p.pay_date, fmt: fmtDate },
        { key: 'dir', label: 'Loại', get: p => (p.direction === 'thu' ? 'Phiếu thu' : 'Phiếu chi'), render: p => D.pill(p.direction === 'thu' ? 'Thu' : 'Chi', p.direction === 'thu' ? 'var(--good)' : 'var(--warn)') },
        { key: 'cat', label: 'Nhóm', get: catOf },
        { key: 'partner', label: 'Đối tác / nội dung', get: p => p.partner_name || catOf(p), render: p => `<b>${esc(p.partner_name || catOf(p))}</b>`, cls: 'clip' },
        { key: 'doc', label: 'Chứng từ', get: p => docOf(p)?.code || '', render: p => { const d = docOf(p); return d ? `<a href="#/${p.order_id ? 'ban-hang' : 'mua-hang'}/${d.id}">${esc(d.code)}</a>` : '<span class="muted">Không gắn</span>'; } },
        { key: 'method', label: 'Hình thức', get: p => D.METHOD[p.method] },
        { key: 'in', label: 'Thu', get: p => (p.direction === 'thu' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, render: p => (p.direction === 'thu' ? `<span class="pos">${money(p.amount)}</span>` : '') },
        { key: 'out', label: 'Chi', get: p => (p.direction === 'chi' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, render: p => (p.direction === 'chi' ? `<span class="neg">${money(p.amount)}</span>` : '') },
        { key: 'note', label: 'Ghi chú', get: p => p.note, cls: 'clip', optional: 'hide' },
        { key: 'by', label: 'Người lập', get: p => D.nameOf(p.created_by), cls: 'muted' }
      ],
      searchFields: [
        { key: 'code', label: 'Mã phiếu', get: p => p.code }, { key: 'partner', label: 'Đối tác', get: p => p.partner_name },
        { key: 'doc', label: 'Chứng từ', get: p => docOf(p)?.code || '' }, { key: 'note', label: 'Ghi chú', get: p => p.note }
      ],
      filters: [
        { key: 'thu', group: 'Loại', label: 'Phiếu thu', fn: p => p.direction === 'thu' },
        { key: 'chi', group: 'Loại', label: 'Phiếu chi', fn: p => p.direction === 'chi' },
        ...Object.entries(D.METHOD).map(([k, t]) => ({ key: 'm:' + k, group: 'Hình thức', label: t, fn: p => p.method === k })),
        { key: 'nodoc', group: 'Gắn chứng từ', label: 'Không gắn chứng từ', fn: p => !docOf(p) },
        { key: 'mine', group: 'Người lập', label: 'Phiếu tôi lập', fn: p => p.created_by === S.me.id },
        ...D.dateFilters(p => p.pay_date)
      ],
      groupBys: [
        { key: 'dir', label: 'Loại', get: p => (p.direction === 'thu' ? 'Phiếu thu' : 'Phiếu chi') }, { key: 'cat', label: 'Nhóm', get: catOf },
        { key: 'method', label: 'Hình thức', get: p => D.METHOD[p.method] }, { key: 'by', label: 'Người lập', get: p => D.nameOf(p.created_by) },
        ...D.dateGroups('date', 'Ngày', p => p.pay_date)
      ],
      pivotRow: 'date:thang', pivotCol: 'dir', pivotMeasure: 'in'
    });
    $('#lv', v).addEventListener('click', e => {
      if (e.target.closest('[data-thu]')) D.paymentSheet({ direction: 'thu' });
      if (e.target.closest('[data-chi]')) D.paymentSheet({ direction: 'chi' });
    }, true);
  }

  // opts: {direction, category, partnerId, partnerName, docId, amount} hoặc {edit: payment}
  // Loại phiếu: thu bán hàng / NCC hoàn tiền (gắn đối tác, chỉ tác động công nợ), thu khác (vào lời lỗ);
  // chi trả NCC / hoàn tiền khách (gắn đối tác), chi phí hoạt động (mặt bằng, lương...)
  D.paymentSheet = (opts = {}) => {
    const e = opts.edit;
    const dir = e ? e.direction : opts.direction || 'thu';
    const thu = dir === 'thu';
    const cats = Object.entries(D.CAT[dir]).filter(([k]) => (D.isMgr() || k === 'ban_hang') && (k !== 'hoa_hong' || e?.category === 'hoa_hong'));
    const commPay = e?.category === 'hoa_hong';
    const catInit = e ? (e.category || (thu ? 'ban_hang' : 'mua_hang')) : opts.category || cats[0][0];
    const kindOf = c => D.PARTNER_CAT[c] || null; // 'customer' | 'supplier' | null
    const cfgOf = c => (kindOf(c) === 'customer' ? D.DOCS.order : D.DOCS.purchase);
    const refund = c => c === 'hoan_khach' || c === 'ncc_hoan';
    const pidInit = e ? (e.customer_id || e.supplier_id) : opts.partnerId;
    const docInit = e ? (e.order_id || e.purchase_id) : opts.docId;
    // Chứng từ gắn được: phiếu thường thì đơn còn nợ; phiếu hoàn tiền thì đơn đang thu (trả) thừa hoặc đã huỷ còn tiền
    const docsOf = (c, pid) => {
      const cfg = cfgOf(c), paid = id => D.calc.docPaid(cfg.type, id);
      return S[cfg.listKey].filter(d => d.partner_id === pid).map(d => {
        const due = cfg.counted.includes(d.status) ? Number(d.total) : 0;
        return { d, left: refund(c) ? paid(d.id) - due : (d.status === 'huy' ? 0 : Number(d.total) - paid(d.id)) };
      }).filter(x => x.left > 0.5 || x.d.id === docInit);
    };
    D.sheet({
      title: e ? `Sửa ${e.code}` : thu ? 'Phiếu thu' : 'Phiếu chi',
      sub: thu ? 'Khách trả tiền: gắn vào đơn để theo dõi đơn đã thu đủ chưa. NCC hoàn tiền: giảm khoản đã ứng NCC. Thu khác (thanh lý...) tính vào lời lỗ.'
        : 'Trả NCC giảm công nợ phải trả. Hoàn tiền khách: trả lại tiền khách đã trả thừa hoặc của đơn huỷ. Chi phí hoạt động (mặt bằng, lương...) tính vào lời lỗ.',
      body: `<div class="form-grid">
        <label class="field wide"><span>Loại</span><select name="category">${cats.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label class="field wide pf pf-customer"><span>Khách hàng</span><input type="hidden" name="p_customer" value=""><input name="p_customer_txt" placeholder="Gõ tên hoặc số điện thoại"></label>
        <label class="field wide pf pf-supplier"><span>Nhà cung cấp</span><input type="hidden" name="p_supplier" value=""><input name="p_supplier_txt" placeholder="Gõ tên hoặc số điện thoại"></label>
        <label class="field wide pf"><span>Gắn vào chứng từ</span><select name="doc"></select></label>
        <label class="field wide nf"><span>${thu ? 'Người nộp / nguồn thu' : 'Người nhận / đơn vị'} (không bắt buộc)</span><input name="pname" value="${esc(e && !kindOf(catInit) ? e.partner_name : '')}"></label>
        <label class="field"><span>Số tiền</span><input name="amount" class="money" inputmode="numeric" required value="${D.fmtMoneyInput(e ? e.amount : opts.amount)}"></label>
        <label class="field"><span>Ngày</span><input name="pay_date" type="date" required value="${esc(e ? e.pay_date : D.today())}"></label>
        <label class="field"><span>Hình thức</span><select name="method">${Object.entries(D.METHOD).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label class="field"><span>Ghi chú</span><input name="note" value="${esc(e ? e.note : '')}"></label>
        <div class="wide small" id="bal"></div>${e ? '<div class="wide"><button type="button" class="btn sm" id="prn">In phiếu</button></div>' : ''}</div>`,
      submit: e ? 'Lưu' : thu ? 'Lập phiếu thu' : 'Lập phiếu chi',
      danger: e && D.isMgr() ? { label: 'Xoá phiếu', run: async () => {
        if (!(await D.confirm(`Xoá ${e.code}?`, kindOf(e.category || (thu ? 'ban_hang' : 'mua_hang')) ? 'Công nợ sẽ thay đổi lại đúng số tiền này. Không khôi phục được.' : 'Lời lỗ của kỳ sẽ thay đổi tương ứng. Không khôi phục được.', 'Xoá phiếu'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('payments', e.id), 'Đã xoá phiếu');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } } : null,
      onOpen: form => {
        D.moneyBlur(form);
        form.querySelector('#prn')?.addEventListener('click', () => D.printPayment(e));
        form.category.value = catInit;
        if (e) form.method.value = e.method;
        const pidEl = () => form['p_' + (kindOf(form.category.value) || 'customer')];
        const fillDocs = keepAmount => {
          const c = form.category.value, kind = kindOf(c), pid = +pidEl().value;
          const docs = pid ? docsOf(c, pid) : [];
          form.doc.innerHTML = `<option value="">${refund(c) ? 'Không gắn (hoàn từ số trả trước)' : 'Không gắn (tự trừ vào đơn cũ nhất còn nợ)'}</option>` + docs.map(x => `<option value="${x.d.id}">${esc(x.d.code)} · ${fmtDate(x.d.order_date)} · ${refund(c) ? 'có thể hoàn' : 'còn'} ${money(x.left)}${cfgOf(c).counted.includes(x.d.status) ? '' : ' · ' + cfgOf(c).STATUS[x.d.status].label}</option>`).join('');
          if (docInit && docs.some(x => x.d.id === docInit)) form.doc.value = docInit;
          const bal = pid ? D.calc.balanceOf(kind, pid) : 0;
          const cus = kind === 'customer';
          $('#bal', form).textContent = !pid ? '' : bal > 0 ? `Công nợ hiện tại: ${money(bal)}` : bal < 0 ? `${cus ? 'Khách đang trả trước' : 'Đã ứng trước NCC'} ${money(-bal)}` : 'Không còn công nợ';
          if (!keepAmount && !e && pid) form.amount.value = D.fmtMoneyInput(refund(c) ? Math.max(-bal, 0) : Math.max(bal, 0));
        };
        const syncCat = () => {
          const c = form.category.value, kind = kindOf(c);
          $$('.pf', form).forEach(x => { x.hidden = !kind || (x.classList.contains('pf-customer') && kind !== 'customer') || (x.classList.contains('pf-supplier') && kind !== 'supplier'); });
          $$('.nf', form).forEach(x => { x.hidden = !!kind; });
          if (!kind) $('#bal', form).textContent = D.isLocked(form.pay_date.value) ? '' : 'Khoản này tính vào lời lỗ của kỳ theo ngày phiếu.';
          else fillDocs(true);
        };
        ['customer', 'supplier'].forEach(kind => {
          const init = kindOf(catInit) === kind ? pidInit : null;
          form['p_' + kind].value = init || '';
          D.m2oPartner(form['p_' + kind + '_txt'], kind, {
            value: init,
            sub: p => { const b = D.calc.balanceOf(kind, p.id); return [p.phone, b > 0 ? `nợ ${money(b)}` : b < 0 ? `trả trước ${money(-b)}` : ''].filter(Boolean).join(' · '); },
            onPick: p => { form['p_' + kind].value = p ? p.id : ''; fillDocs(false); }
          });
        });
        form.category.onchange = syncCat;
        syncCat();
        form.doc.onchange = () => { const c = form.category.value; const x = docsOf(c, +pidEl().value).find(y => y.d.id === +form.doc.value); if (x && !e) form.amount.value = D.fmtMoneyInput(x.left); };
      },
      onSubmit: async form => {
        const cat = form.category.value, kind = kindOf(cat);
        const pid = kind ? +form['p_' + kind].value : 0, amt = D.parseMoney(form.amount.value);
        if (commPay && (amt !== Number(e.amount) || cat !== 'hoa_hong')) { D.toast('Phiếu chi hoa hồng không sửa số tiền, loại. Muốn chi lại thì xoá phiếu (các dòng hoa hồng quay về "Đủ điều kiện") rồi chi lại ở trang Hoa hồng.', 'bad'); return false; }
        if (kind && !pid) { D.toast(`Chọn ${kind === 'customer' ? 'khách hàng' : 'nhà cung cấp'}`, 'bad'); return false; }
        if (!(amt > 0)) { D.toast('Nhập số tiền', 'bad'); return false; }
        if (D.isLocked(form.pay_date.value)) { D.toast(`Ngày ${fmtDate(form.pay_date.value)} thuộc kỳ đã chốt sổ`, 'bad'); return false; }
        // Thu (trả) vượt số còn nợ, hoặc hoàn vượt số trả trước: hỏi lại
        if (kind && !e) {
          const bal = D.calc.balanceOf(kind, pid), cap = refund(cat) ? -bal : bal;
          if (amt > Math.max(cap, 0) + 0.5 && !(await D.confirm(refund(cat) ? 'Hoàn nhiều hơn số đang trả trước?' : 'Số tiền lớn hơn công nợ hiện tại?', refund(cat) ? `Đối tác đang trả trước ${money(Math.max(cap, 0))}. Hoàn ${money(amt)} sẽ làm phát sinh công nợ ${money(amt - Math.max(cap, 0))}.` : `Công nợ hiện tại ${money(Math.max(cap, 0))}. Phần thừa ${money(amt - Math.max(cap, 0))} thành tiền trả trước.`, 'Vẫn lập phiếu'))) return false;
        }
        const p = kind ? S[kind === 'customer' ? 'customers' : 'suppliers'].find(x => x.id === pid) : null;
        const docId = kind ? (+form.doc.value || null) : null;
        const row = {
          id: e?.id, pay_date: form.pay_date.value || D.today(), direction: dir, category: cat, partner_name: kind ? p.name : form.pname.value.trim(), amount: amt, method: form.method.value, note: form.note.value.trim(),
          customer_id: kind === 'customer' ? pid : null, supplier_id: kind === 'supplier' ? pid : null,
          order_id: kind === 'customer' ? docId : null, purchase_id: kind === 'supplier' ? docId : null
        };
        const saved = await D.attempt(() => D.Store.saveRow('payments', row), e ? 'Đã lưu phiếu' : `Đã lập ${thu ? 'phiếu thu' : 'phiếu chi'} ${money(amt)}`);
        if (!saved) return false;
        await D.refresh(true); D.route();
        return true;
      }
    });
  };

  D.routes['cong-no'] = (v, [b], params) => (b === 'phai-tra' ? aging(v, 'supplier') : b === 'phieu' ? payments(v, params) : aging(v, 'customer'));
})();
