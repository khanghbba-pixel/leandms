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
      ${mgr ? '<section class="card" style="margin-top:16px"><div class="card-head"><h2>Thu chi 6 tháng</h2><a class="btn sm" href="#/dong-tien">Báo cáo dòng tiền</a></div><div id="c6"></div></section>' : ''}`;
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

  // ================= Báo cáo dòng tiền: tồn đầu kỳ + thu - chi = tồn cuối kỳ, xem theo quỹ, theo tháng, theo nhóm / đối tác / người lập =================
  const CF_VIEW = { nhom: 'Nhóm thu chi', doi_tac: 'Đối tác', nguoi: 'Người lập' };
  function cashflow(v) {
    if (!D.isMgr()) return D.go('cong-no');
    D.nav = 'dong-tien';
    const st = D.filter('cf', { mode: 'thang', key: '', quy: '', goc: 'nhom' });
    const all = S.payments.filter(p => !st.quy || p.method === st.quy);
    const first = S.payments.reduce((m, p) => (p.pay_date < m ? p.pay_date : m), D.today());
    // Danh sách tháng từ phiếu đầu tiên tới nay (mới nhất trước)
    const ms = []; { let y = +first.slice(0, 4), m = +first.slice(5, 7); const t = new Date(); while (y < t.getFullYear() || (y === t.getFullYear() && m <= t.getMonth() + 1)) { ms.push({ y, m }); if (++m > 12) { m = 1; y++; } } ms.reverse(); }
    const mRange = ({ y, m }) => ({ key: `${y}-${String(m).padStart(2, '0')}`, label: `Tháng ${m}/${y}`, short: `T${m}/${String(y).slice(2)}`, from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) });
    const months = ms.map(mRange);
    const list = st.mode === 'thang' ? months
      : st.mode === 'quy' ? [...new Set(ms.map(x => `${x.y}-Q${Math.ceil(x.m / 3)}`))].map(q => { const y = +q.slice(0, 4), n = +q.slice(6); return { key: q, label: `Quý ${n}/${y}`, from: ymd(new Date(y, (n - 1) * 3, 1)), to: ymd(new Date(y, n * 3, 0)) }; })
      : st.mode === 'nam' ? [...new Set(ms.map(x => x.y))].map(y => ({ key: String(y), label: `Năm ${y}`, from: `${y}-01-01`, to: `${y}-12-31` }))
      : [{ key: 'tat', label: 'Từ đầu đến nay', from: first, to: D.today() > (months[0]?.to || '') ? D.today() : months[0].to }];
    const cur = list.find(p => p.key === st.key) || list[0];
    st.key = cur.key;
    // Số của một kỳ trên một tập phiếu
    const fig = (ps, from, to) => {
      const open = sum(ps.filter(p => p.pay_date < from), signed);
      const inP = ps.filter(p => p.pay_date >= from && p.pay_date <= to);
      const tin = sum(inP.filter(p => p.direction === 'thu'), 'amount'), tout = sum(inP.filter(p => p.direction === 'chi'), 'amount');
      return { open, tin, tout, close: open + tin - tout, n: inP.length };
    };
    const a = fig(all, cur.from, cur.to);
    const inP = all.filter(p => p.pay_date >= cur.from && p.pay_date <= cur.to);
    const funds = Object.entries(FUND).filter(([k]) => !st.quy || k === st.quy).map(([k, t]) => ({ k, t, ...fig(S.payments.filter(p => p.method === k), cur.from, cur.to) })).filter(f => f.open || f.tin || f.tout);
    // Theo tháng: các tháng nằm trong kỳ (kỳ là 1 tháng thì lấy 6 tháng gần nhất tính tới tháng đó để thấy xu hướng)
    let mrows = months.filter(m => m.from <= cur.to && m.to >= cur.from);
    if (st.mode === 'thang') { const i = months.findIndex(m => m.key === cur.key); mrows = months.slice(i, i + 6); }
    mrows = mrows.slice(0, 24).reverse().map(m => ({ ...m, ...fig(all, m.from, m.to) }));
    // Góc nhìn: gom thu / chi theo nhóm, đối tác, người lập
    const keyOf = p => (st.goc === 'nhom' ? D.CAT[p.direction]?.[p.category] || 'Chưa phân nhóm' : st.goc === 'doi_tac' ? p.partner_name || 'Không ghi đối tác' : D.nameOf(p.created_by) || 'Không rõ');
    const top = dir => {
      const g = {}; inP.filter(p => p.direction === dir).forEach(p => { const k = keyOf(p); (g[k] ||= { name: k, value: 0, n: 0 }); g[k].value += Number(p.amount); g[k].n++; });
      const rows = Object.values(g).sort((x, y) => y.value - x.value);
      const head = rows.slice(0, 8), rest = rows.slice(8);
      if (rest.length) head.push({ name: `Khác (${rest.length})`, value: sum(rest, 'value'), n: sum(rest, 'n'), color: 'var(--gray)' });
      const tot = sum(rows, 'value');
      return head.map(r => ({ ...r, sub: `${D.pct(r.value, tot)} · ${num(r.n)} phiếu` }));
    };
    const cell = (label, x, cls = '') => `<td class="r ${cls}" data-l="${label}">${money(x)}</td>`;
    const row = (name, f, cls = '', href = '') => `<tr class="${cls}"><td>${href ? `<a href="${href}">${esc(name)}</a>` : esc(name)}</td>${cell('Tồn đầu kỳ', f.open, f.open < 0 ? 'owe' : '')}${cell('Thu', f.tin, 'pos')}${cell('Chi', f.tout, 'neg')}${cell('Tồn cuối kỳ', f.close, f.close < 0 ? 'owe' : '')}</tr>`;
    const thead = h => `<thead><tr><th>${h}</th><th class="r">Tồn đầu kỳ</th><th class="r">Thu trong kỳ</th><th class="r">Chi trong kỳ</th><th class="r">Tồn cuối kỳ</th></tr></thead>`;
    const net = a.tin - a.tout;
    v.innerHTML = `<div class="page-head"><div><h1>Báo cáo dòng tiền</h1><p class="sub">Tồn đầu kỳ + thu trong kỳ - chi trong kỳ = tồn cuối kỳ. Số lấy từ phiếu thu chi theo ngày phiếu, tồn đầu kỳ cộng dồn từ phiếu đầu tiên.</p></div>
        <div class="acts"><button class="btn" id="xls">Xuất Excel</button><button class="btn" id="prn">In</button><a class="btn" href="#/so-quy${st.quy ? '?quy=' + st.quy : ''}">Mở sổ quỹ</a></div></div>
      <div class="filters">
        <div class="seg" id="mode">${[['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Năm'], ['tat', 'Tất cả']].map(([k, t]) => `<button type="button" data-m="${k}" aria-pressed="${st.mode === k}">${t}</button>`).join('')}</div>
        ${list.length > 1 ? `<select id="per" aria-label="Kỳ">${list.map(p => `<option value="${p.key}">${p.label}</option>`).join('')}</select>` : ''}
        <select id="quy" aria-label="Quỹ"><option value="">Mọi quỹ</option>${Object.entries(FUND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <span class="small">${fmtDate(cur.from)} đến ${fmtDate(cur.to)}</span>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="k">Tồn đầu kỳ</div><div class="v ${a.open < 0 ? 'owe' : ''}">${money(a.open)}</div><div class="d">đến hết ngày trước ${fmtDate(cur.from)}</div></div>
        <div class="kpi"><div class="k">Thu trong kỳ</div><div class="v pos">${money(a.tin)}</div><div class="d">${num(inP.filter(p => p.direction === 'thu').length)} phiếu thu</div></div>
        <div class="kpi"><div class="k">Chi trong kỳ</div><div class="v neg">${money(a.tout)}</div><div class="d">${num(inP.filter(p => p.direction === 'chi').length)} phiếu chi</div></div>
        <div class="kpi ${a.close >= 0 ? 'hero' : 'lossk'}"><div class="k">Tồn cuối kỳ</div><div class="v">${money(a.close)}</div><div class="d">${net >= 0 ? 'thu nhiều hơn chi' : 'chi nhiều hơn thu'} ${money(Math.abs(net))}</div></div>
      </div>
      ${a.close < 0 ? `<div class="banner warn"><span>Tồn cuối kỳ âm: tiền chi ra nhiều hơn tiền đã ghi thu. Thường do còn khoản thu chưa lập phiếu (vd tiền mặt nộp về chưa ghi khách). Kiểm tra lại ở sổ quỹ.</span></div>` : ''}
      <section class="card flush"><div class="card-head"><h2>Theo quỹ</h2><span class="small">${esc(cur.label)}</span></div>
        ${funds.length ? `<div class="tbl-scroll" style="margin:0"><table class="lines pl-tbl cf-tbl">${thead('Quỹ')}<tbody>${funds.map(f => row(f.t, f, '', '#/so-quy?quy=' + f.k)).join('')}${funds.length > 1 ? row('Tổng cộng', a, 'sub') : ''}</tbody></table></div>` : '<p class="muted" style="padding:16px">Chưa có phiếu thu chi nào tới hết kỳ này.</p>'}</section>
      <section class="card" style="margin-top:16px"><div class="card-head"><h2>Thu chi theo tháng</h2><span class="small">${st.mode === 'thang' ? '6 tháng tính tới ' + esc(cur.label.toLowerCase()) : esc(cur.label)}</span></div><div id="cfc"></div></section>
      <section class="card flush" style="margin-top:16px"><div class="card-head"><h2>Dòng tiền từng tháng</h2><span class="small">Tồn cuối tháng này là tồn đầu tháng sau</span></div>
        <div class="tbl-scroll" style="margin:0"><table class="lines pl-tbl cf-tbl">${thead('Tháng')}<tbody>${mrows.slice().reverse().map(m => row(m.label, m, m.key === cur.key ? 'sub' : '')).join('')}</tbody></table></div></section>
      <section class="card" style="margin-top:16px"><div class="card-head"><h2>Thu chi theo góc nhìn</h2>
        <div class="seg" id="goc">${Object.entries(CF_VIEW).map(([k, t]) => `<button type="button" data-g="${k}" aria-pressed="${st.goc === k}">${t}</button>`).join('')}</div></div>
        <div class="cf-two"><div><h3>Tiền thu vào: ${money(a.tin)}</h3>${D.chart.hbars(top('thu'), { color: 'var(--series-1)', empty: 'Kỳ này chưa có phiếu thu' })}</div>
          <div><h3>Tiền chi ra: ${money(a.tout)}</h3>${D.chart.hbars(top('chi'), { color: 'var(--series-2)', empty: 'Kỳ này chưa có phiếu chi' })}</div></div></section>`;
    if ($('#per', v)) { $('#per', v).value = cur.key; $('#per', v).onchange = e => { st.key = e.target.value; cashflow(v); }; }
    $('#quy', v).value = st.quy; $('#quy', v).onchange = e => { st.quy = e.target.value; cashflow(v); };
    v.querySelectorAll('#mode button').forEach(x => { x.onclick = () => { st.mode = x.dataset.m; st.key = ''; cashflow(v); }; });
    v.querySelectorAll('#goc button').forEach(x => { x.onclick = () => { st.goc = x.dataset.g; cashflow(v); }; });
    D.chart.bars($('#cfc', v), { data: mrows.map(m => ({ label: m.short, values: { tin: m.tin, tout: m.tout } })), series: [{ key: 'tin', label: 'Thu', color: 'var(--series-1)' }, { key: 'tout', label: 'Chi', color: 'var(--series-2)' }], height: 200 });
    $('#prn', v).onclick = () => D.printPage(`Báo cáo dòng tiền: ${cur.label}${st.quy ? ' · ' + FUND[st.quy] : ''}`);
    const R = f => ({ 'Tồn đầu kỳ': Math.round(f.open), 'Thu trong kỳ': Math.round(f.tin), 'Chi trong kỳ': Math.round(f.tout), 'Tồn cuối kỳ': Math.round(f.close) });
    $('#xls', v).onclick = () => D.writeBook(`dong-tien-${cur.key}`, [
      ['Tổng hợp', [{ 'Kỳ': cur.label, 'Quỹ': st.quy ? FUND[st.quy] : 'Mọi quỹ', ...R(a) }, ...funds.map(f => ({ 'Kỳ': cur.label, 'Quỹ': f.t, ...R(f) }))]],
      ['Theo tháng', mrows.map(m => ({ 'Tháng': m.label, ...R(m) }))],
      ['Chi tiết phiếu', inP.slice().sort((x, y) => x.pay_date.localeCompare(y.pay_date) || x.id - y.id).map(p => ({ 'Ngày': p.pay_date, 'Số phiếu': p.code, 'Quỹ': FUND[p.method] || p.method, 'Loại': p.direction === 'thu' ? 'Thu' : 'Chi', 'Nhóm': D.CAT[p.direction]?.[p.category] || '', 'Đối tác': p.partner_name || '', 'Thu': p.direction === 'thu' ? Number(p.amount) : 0, 'Chi': p.direction === 'chi' ? Number(p.amount) : 0, 'Ghi chú': p.note || '', 'Người lập': D.nameOf(p.created_by) }))]
    ]);
  }

  D.routes['ke-toan'] = (v, [b]) => (b === 'phan-tich' ? D.accountAnalysis(v) : overview(v));
  D.routes['so-quy'] = (v, parts, params) => cashbook(v, params);
  D.routes['dong-tien'] = v => cashflow(v);
})();
