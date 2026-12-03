// Kế toán (gom Công nợ + Tài chính, bố cục như module Kế toán của Odoo):
// Tổng quan theo sổ (Bán hàng, Mua hàng, Tiền mặt, Ngân hàng, Lời lỗ, Khoá sổ) và Sổ quỹ (thu chi theo quỹ, có số dư luỹ kế)
(() => {
  'use strict';
  const D = window.DMS;
  const { $, esc, money, num, fmtDate, S, sum, ymd } = D;

  const FUND = { tien_mat: 'Tiền mặt', chuyen_khoan: 'Ngân hàng', khac: 'Khác' };
  D.FUND = FUND;
  const signed = p => (p.direction === 'thu' ? 1 : -1) * Number(p.amount);
  const monthOf = (off = 0) => { const t = new Date(); return { from: ymd(new Date(t.getFullYear(), t.getMonth() + off, 1)), to: ymd(new Date(t.getFullYear(), t.getMonth() + off + 1, 0)) }; };
  const pnl = (from, to) => D.pnlOf({ orders: S.orders, moves: S.moves, payments: S.payments, commissions: S.commissions }, from, to);

  // ================= Tổng quan kế toán =================
  function overview(v) {
    D.nav = 'ke-toan';
    const mgr = D.isMgr();
    const cl = D.calc.ledger('customer'), sl = D.calc.ledger('supplier');
    const recv = sum(Object.values(cl).filter(r => r.balance > 0), 'balance');
    const recvOver = sum(Object.values(cl), r => (r.balance > 0 ? r.aging[1] + r.aging[2] + r.aging[3] : 0));
    const pay = sum(Object.values(sl).filter(r => r.balance > 0), 'balance');
    const unpaidOrders = S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && D.calc.payState(D.DOCS.order, o).left > 0);
    const unpaidPurch = S.purchases.filter(o => D.DOCS.purchase.counted.includes(o.status) && D.calc.payState(D.DOCS.purchase, o).left > 0);
    const m0 = monthOf(0);
    const fund = k => { const ps = S.payments.filter(p => p.method === k); const inM = ps.filter(p => p.pay_date >= m0.from); return { bal: sum(ps, signed), tin: sum(inM.filter(p => p.direction === 'thu'), 'amount'), tout: sum(inM.filter(p => p.direction === 'chi'), 'amount'), n: inM.length }; };
    const cash = fund('tien_mat'), bank = fund('chuyen_khoan');
    const lock = D.lockDate();
    const prevEnd = monthOf(-1).to;
    const months = [-5, -4, -3, -2, -1, 0].map(o => { const m = monthOf(o); const ps = S.payments.filter(p => p.pay_date >= m.from && p.pay_date <= m.to); return { label: `T${+m.from.slice(5, 7)}/${m.from.slice(2, 4)}`, values: { tin: sum(ps.filter(p => p.direction === 'thu'), 'amount'), tout: sum(ps.filter(p => p.direction === 'chi'), 'amount') } }; });
    const r0 = mgr ? pnl(m0.from, m0.to) : null;
    const card = (title, color, main, lines, btns) => `<section class="card jr" style="--jc:${color}"><div class="jr-h"><h2>${title}</h2></div>
      <div class="jr-b"><div class="jr-acts">${btns}</div><div class="jr-l">${lines.map(([k, x, cls, href]) => `<div class="${cls || ''}">${href ? `<a href="${href}">${esc(k)}</a>` : `<span>${esc(k)}</span>`}<b>${x}</b></div>`).join('')}</div></div>${main || ''}</section>`;
    v.innerHTML = `<div class="page-head"><div><h1>Tổng quan kế toán</h1><p class="sub">Theo dõi tiền phải thu, phải trả, tiền mặt và ngân hàng, lời lỗ tháng này và khoá sổ. Bấm vào từng dòng để mở chi tiết.</p></div></div>
      <div class="jr-grid">
        ${card('Bán hàng (phải thu)', 'var(--series-1)', '', [
          ['Phải thu khách hàng', money(recv), '', '#/cong-no'],
          ['Quá hạn trên 30 ngày', money(recvOver), recvOver ? 'owe' : '', '#/cong-no'],
          [`${num(unpaidOrders.length)} đơn bán chưa thu đủ`, money(sum(unpaidOrders, o => D.calc.payState(D.DOCS.order, o).left)), '', '#/ban-hang']
        ], '<button type="button" class="btn sm primary" data-pay="thu">Phiếu thu</button><a class="btn sm" href="#/cong-no/phieu?loai=thu">Xem phiếu thu</a>')}
        ${card('Mua hàng (phải trả)', 'var(--warn)', '', [
          ['Phải trả nhà cung cấp', money(pay), '', '#/cong-no/phai-tra'],
          [`${num(unpaidPurch.length)} đơn mua chưa trả đủ`, money(sum(unpaidPurch, o => D.calc.payState(D.DOCS.purchase, o).left)), '', '#/mua-hang']
        ], mgr ? '<button type="button" class="btn sm primary" data-pay="chi">Phiếu chi</button><a class="btn sm" href="#/cong-no/phieu?loai=chi">Xem phiếu chi</a>' : '')}
        ${mgr ? card('Tiền mặt', 'var(--good)', '', [
          ['Số dư sổ quỹ', money(cash.bal), cash.bal < 0 ? 'owe' : '', '#/so-quy?quy=tien_mat'],
          ['Thu tháng này', money(cash.tin)], ['Chi tháng này', money(cash.tout)]
        ], '<a class="btn sm" href="#/so-quy?quy=tien_mat">Sổ quỹ tiền mặt</a>') : ''}
        ${mgr ? card('Ngân hàng', 'var(--indigo)', '', [
          ['Số dư theo sổ', money(bank.bal), bank.bal < 0 ? 'owe' : '', '#/so-quy?quy=chuyen_khoan'],
          ['Thu tháng này', money(bank.tin)], ['Chi tháng này', money(bank.tout)]
        ], '<a class="btn sm" href="#/so-quy?quy=chuyen_khoan">Sổ ngân hàng</a>') : ''}
        ${mgr ? card('Lời lỗ tháng này', r0.net >= 0 ? 'var(--good)' : 'var(--bad)', '', [
          ['Doanh thu thuần', money(r0.revenue)], ['Lãi gộp', money(r0.gross)],
          ['Chi phí hoạt động', money(r0.opex), '', '#/chi-phi'], [r0.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng', money(r0.net), r0.net < 0 ? 'owe' : 'sum', '#/lai-lo']
        ], '<a class="btn sm" href="#/lai-lo">Lời lỗ theo kỳ</a><button type="button" class="btn sm" data-exp>Khoản chi phí</button>') : ''}
        ${mgr ? card('Khoá sổ', 'var(--gray)', '', [
          ['Đã khoá đến', lock ? fmtDate(lock) : 'Chưa khoá'],
          ['Tháng trước', !lock || lock < prevEnd ? 'Chưa chốt' : 'Đã chốt', !lock || lock < prevEnd ? 'owe' : '', '#/chot-so']
        ], '<a class="btn sm" href="#/chot-so">Chốt sổ kỳ</a>') : ''}
      </div>
      ${mgr ? '<section class="card" style="margin-top:16px"><div class="card-head"><h2>Thu chi 6 tháng</h2><span class="small">Mọi quỹ</span></div><div id="c6"></div></section>' : ''}`;
    $('[data-pay="thu"]', v)?.addEventListener('click', () => D.paymentSheet({ direction: 'thu' }));
    $('[data-pay="chi"]', v)?.addEventListener('click', () => D.paymentSheet({ direction: 'chi' }));
    $('[data-exp]', v)?.addEventListener('click', () => D.paymentSheet({ direction: 'chi', category: 'mat_bang' }));
    if (mgr) D.chart.bars($('#c6', v), { data: months, series: [{ key: 'tin', label: 'Thu', color: 'var(--series-1)' }, { key: 'tout', label: 'Chi', color: 'var(--series-2)' }], height: 200 });
  }

  // ================= Sổ quỹ: tiền mặt / ngân hàng, số dư luỹ kế từng quỹ =================
  function cashbook(v, params) {
    if (!D.isMgr()) return D.go('cong-no');
    D.nav = 'so-quy';
    const quy = params.get('quy');
    // Số dư sau mỗi phiếu, tính theo từng quỹ, thứ tự ngày rồi mã
    const bal = {};
    const run = {};
    S.payments.slice().sort((a, b) => a.pay_date.localeCompare(b.pay_date) || a.id - b.id).forEach(p => { run[p.method] = (run[p.method] || 0) + signed(p); bal[p.id] = run[p.method]; });
    const docOf = p => (p.order_id ? S.orders.find(o => o.id === p.order_id) : p.purchase_id ? S.purchases.find(o => o.id === p.purchase_id) : null);
    v.innerHTML = `<div class="page-head"><div><h1>Sổ quỹ</h1><p class="sub">Mọi phiếu thu chi theo quỹ (tiền mặt, ngân hàng). Cột "Tồn quỹ" là số dư của đúng quỹ đó sau phiếu, tính từ phiếu đầu tiên. Lọc theo một quỹ để đối chiếu với tiền thực có hoặc sao kê ngân hàng.</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'cashbook', title: 'Sổ quỹ',
      actions: '<button type="button" class="btn primary" data-thu>Phiếu thu</button><button type="button" class="btn" data-chi>Phiếu chi</button>',
      above: `<div class="kpis">${Object.entries(FUND).map(([k, t]) => `<div class="kpi ${k === quy ? 'hero' : ''}"><div class="k">Tồn ${t.toLowerCase()}</div><div class="v">${money(run[k] || 0)}</div><div class="d">${num(S.payments.filter(p => p.method === k).length)} phiếu</div></div>`).join('')}</div>`,
      rows: () => S.payments,
      init: st => { if (quy) st.filters = ['f:' + quy]; },
      defaultOrder: (a, b) => b.pay_date.localeCompare(a.pay_date) || b.id - a.id,
      onRow: p => D.paymentSheet({ edit: p }),
      columns: [
        { key: 'date', label: 'Ngày', get: p => p.pay_date, fmt: fmtDate, required: true },
        { key: 'code', label: 'Số phiếu', get: p => p.code, render: p => `<b>${esc(p.code)}</b>` },
        { key: 'fund', label: 'Quỹ', get: p => FUND[p.method] || p.method },
        { key: 'text', label: 'Diễn giải', get: p => [p.partner_name, D.CAT[p.direction]?.[p.category], p.note].filter(Boolean).join(' · '), cls: 'clip' },
        { key: 'doc', label: 'Chứng từ', get: p => docOf(p)?.code || '', optional: 'hide' },
        { key: 'in', label: 'Thu', get: p => (p.direction === 'thu' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, render: p => (p.direction === 'thu' ? `<span class="pos">${money(p.amount)}</span>` : '') },
        { key: 'out', label: 'Chi', get: p => (p.direction === 'chi' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, render: p => (p.direction === 'chi' ? `<span class="neg">${money(p.amount)}</span>` : '') },
        { key: 'bal', label: 'Tồn quỹ', get: p => bal[p.id], align: 'r', fmt: money, render: p => `<b class="${bal[p.id] < 0 ? 'owe' : ''}">${money(bal[p.id])}</b>` },
        { key: 'by', label: 'Người lập', get: p => D.nameOf(p.created_by), cls: 'muted', optional: 'hide' }
      ],
      searchFields: [{ key: 'text', label: 'Diễn giải', get: p => [p.partner_name, p.note, D.CAT[p.direction]?.[p.category]] }, { key: 'code', label: 'Số phiếu', get: p => p.code }],
      filters: [
        ...Object.entries(FUND).map(([k, t]) => ({ key: 'f:' + k, group: 'Quỹ', label: t, fn: p => p.method === k })),
        { key: 'thu', group: 'Loại', label: 'Thu', fn: p => p.direction === 'thu' }, { key: 'chi', group: 'Loại', label: 'Chi', fn: p => p.direction === 'chi' },
        ...D.dateFilters(p => p.pay_date)
      ],
      groupBys: [{ key: 'fund', label: 'Quỹ', get: p => FUND[p.method] || p.method }, { key: 'cat', label: 'Nhóm thu chi', get: p => D.CAT[p.direction]?.[p.category] || '' }, ...D.dateGroups('date', 'Ngày', p => p.pay_date)],
      pivotRow: 'date:thang', pivotCol: 'fund', pivotMeasure: 'in'
    });
    $('#lv', v).addEventListener('click', e => {
      if (e.target.closest('[data-thu]')) D.paymentSheet({ direction: 'thu', category: 'thu_khac' });
      if (e.target.closest('[data-chi]')) D.paymentSheet({ direction: 'chi', category: 'chi_khac' });
    }, true);
  }

  D.routes['ke-toan'] = (v, [b]) => (b === 'phan-tich' ? D.accountAnalysis(v) : overview(v));
  D.routes['so-quy'] = (v, parts, params) => cashbook(v, params);
})();
