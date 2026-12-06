// Tài chính (Quản lý): lời lỗ theo kỳ, chi phí, chốt sổ kỳ (khoá kỳ như "lock date" của Odoo)
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, fmtDT, S, sum, ymd } = D;

  const data = () => ({ orders: S.orders, moves: S.moves, payments: S.payments, commissions: S.commissions });
  const pnl = (from, to) => D.pnlOf(data(), from, to);
  const firstDate = () => [...S.orders.map(o => o.order_date), ...S.payments.map(p => p.pay_date), ...S.moves.map(m => m.move_date.slice(0, 10))].reduce((m, d) => (d < m ? d : m), D.today());
  const monthRange = key => { const y = +key.slice(0, 4), m = +key.slice(5, 7) - 1; return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)), label: `Tháng ${m + 1}/${y}`, key }; };
  const monthsSince = () => {
    const out = []; const s = firstDate(); let y = +s.slice(0, 4), m = +s.slice(5, 7);
    const t = new Date(); const ey = t.getFullYear(), em = t.getMonth() + 1;
    while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
    return out.reverse();
  };
  // Kỳ theo chế độ tháng / quý / năm
  function periods(mode) {
    const ms = monthsSince();
    if (mode === 'thang') return ms.map(monthRange);
    if (mode === 'quy') {
      const qs = [...new Set(ms.map(k => `${k.slice(0, 4)}-Q${Math.ceil(+k.slice(5, 7) / 3)}`))];
      return qs.map(q => { const y = +q.slice(0, 4), n = +q.slice(6); return { key: q, label: `Quý ${n}/${y}`, from: ymd(new Date(y, (n - 1) * 3, 1)), to: ymd(new Date(y, n * 3, 0)) }; });
    }
    return [...new Set(ms.map(k => k.slice(0, 4)))].map(y => ({ key: y, label: `Năm ${y}`, from: `${y}-01-01`, to: `${y}-12-31` }));
  }
  const prevOf = (mode, p) => {
    const y = +p.from.slice(0, 4), m = +p.from.slice(5, 7) - 1;
    if (mode === 'thang') return monthRange(ymd(new Date(y, m - 1, 1)).slice(0, 7));
    if (mode === 'quy') return { from: ymd(new Date(y, m - 3, 1)), to: ymd(new Date(y, m, 0)), label: 'Quý trước' };
    return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Năm ${y - 1}` };
  };
  const closingOf = p => S.closings.find(c => c.from_date === p.from && c.to_date === p.to);

  // ================= Lời lỗ theo kỳ =================
  function profitLoss(v) {
    if (!D.canSeeMargin()) return D.go(D.isMgr() ? 'ke-toan' : 'ban-hang');   // bản 9.2: chỉ tài khoản có cờ Xem lợi nhuận
    const st = D.filter('pl', { mode: 'thang', key: '' });
    const list = periods(st.mode);
    const cur = list.find(p => p.key === st.key) || list[0];
    st.key = cur.key;
    const prev = prevOf(st.mode, cur);
    const a = pnl(cur.from, cur.to), b = pnl(prev.from, prev.to);
    const closing = closingOf(cur);
    const pct = (x, base) => (base ? D.pct(Math.abs(x), Math.abs(base)) : '');
    const chg = (x, y) => { if (!y) return x ? '<span class="muted">mới</span>' : ''; const r = (x - y) / Math.abs(y); return `<span class="${r >= 0 ? 'pos' : 'neg'}">${r >= 0 ? '+' : ''}${(Math.round(r * 1000) / 10).toString().replace('.', ',')}%</span>`; };
    const line = (label, x, y, o = {}) => `<tr class="${o.cls || ''}"><td>${o.indent ? '<span class="ind"></span>' : ''}${esc(label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</td><td class="r">${money(x)}${o.pctBase != null ? `<small>${pct(x, o.pctBase)}</small>` : ''}</td><td class="r muted">${money(y)}</td><td class="r">${o.noChg ? '' : chg(x, y)}</td></tr>`;
    const cats = [...new Set([...Object.keys(a.expenses), ...Object.keys(b.expenses)])];
    const outs = [...new Set([...Object.keys(a.stockOut), ...Object.keys(b.stockOut)])];
    // 12 tháng gần nhất
    const ms = monthsSince().slice(0, 12).reverse().map(monthRange);
    const monthly = ms.map(m => ({ m, r: pnl(m.from, m.to) }));
    const canClose = false; // 8.3.3: không dùng chốt sổ tay (không có kế toán)
    v.innerHTML = `${D.subnav(D.SUB.tc, 'lai-lo')}
      <div class="page-head"><div><h1>Lời lỗ theo kỳ</h1><p class="sub">Doanh thu tính theo ngày đơn đã xác nhận, giá vốn theo giá vốn bình quân lúc bán, chi phí theo ngày phiếu chi, hao hụt theo ngày ghi sổ kho.</p></div>
        <div class="acts"><button class="btn" id="xls">Xuất Excel</button><button class="btn" id="prn">In</button>${canClose ? `<button class="btn primary" id="close">${D.icon('lock')} Chốt sổ ${esc(cur.label.toLowerCase())}</button>` : ''}</div></div>
      <div class="filters">
        <div class="seg" id="mode">${[['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Năm']].map(([k, t]) => `<button type="button" data-m="${k}" aria-pressed="${st.mode === k}">${t}</button>`).join('')}</div>
        <select id="per" aria-label="Kỳ">${list.map(p => `<option value="${p.key}">${p.label}${closingOf(p) ? ' · đã chốt' : ''}</option>`).join('')}</select>
        <span class="small">${fmtDate(cur.from)} đến ${fmtDate(cur.to)}</span>
      </div>
      ${closing ? `<div class="banner ok">${D.icon('lock')}<span>Kỳ đã chốt sổ ${fmtDT(closing.closed_at)} bởi ${esc(D.nameOf(closing.closed_by))}. Lợi nhuận ghi nhận khi chốt: <b>${money(closing.figures?.net)}</b>${Math.round(closing.figures?.net) !== Math.round(a.net) ? ` <span class="owe">(số hiện tại ${money(a.net)} khác số đã chốt, kiểm tra lại)</span>` : ''}.</span></div>` : cur.to >= D.today() ? '<div class="banner">Kỳ đang diễn ra, số liệu còn thay đổi.</div>' : ''}
      <div class="kpis">
        <div class="kpi"><div class="k">Doanh thu thuần</div><div class="v">${money(a.revenue)}</div><div class="d">${a.orders} đơn · kỳ trước ${D.short(b.revenue)}</div></div>
        <div class="kpi"><div class="k">Lãi gộp</div><div class="v">${money(a.gross)}</div><div class="d">biên ${D.pct(a.gross, a.revenue)} · kỳ trước ${D.short(b.gross)}</div></div>
        <div class="kpi"><div class="k">Hoa hồng, chi phí, hao hụt</div><div class="v">${money(a.commission + a.opex + a.outCost - a.countDiff)}</div><div class="d">hoa hồng ${D.short(a.commission)} · chi phí ${D.short(a.opex)} · hao hụt ${D.short(a.outCost - a.countDiff)}</div></div>
        <div class="kpi ${a.net >= 0 ? 'hero' : 'lossk'}"><div class="k">${a.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng'}</div><div class="v">${money(a.net)}</div><div class="d">biên ${D.pct(a.net, a.revenue)} · kỳ trước ${D.short(b.net)}</div></div>
      </div>
      <div class="card flush pl"><div class="tbl-scroll" style="margin:0"><table class="lines pl-tbl">
        <thead><tr><th>Khoản mục</th><th class="r">${esc(cur.label)}</th><th class="r">${esc(prev.label)}</th><th class="r">Thay đổi</th></tr></thead><tbody>
        ${line('Tiền hàng theo giá bán', a.listGoods, b.listGoods, { indent: 1 })}
        ${line('Chiết khấu dòng hàng', -a.lineDisc, -b.lineDisc, { indent: 1, hint: 'theo chính sách chiết khấu hoặc nhập tay' })}
        ${line('Chiết khấu đơn hàng', -a.disc, -b.disc, { indent: 1 })}
        ${line('Phí ship thu khách', a.ship, b.ship, { indent: 1 })}
        ${line('Doanh thu thuần', a.revenue, b.revenue, { cls: 'sub' })}
        ${line('Giá vốn hàng bán', -a.cogs, -b.cogs, { hint: 'giá vốn bình quân lúc bán', pctBase: a.revenue })}
        ${line('Lãi gộp', a.gross, b.gross, { cls: 'sub', pctBase: a.revenue })}
        ${line('Chi phí hoa hồng', -a.commission, -b.commission, { hint: 'nhân viên và cộng tác viên, tính theo đơn', pctBase: a.revenue })}
        ${cats.map(c => line(D.CAT.chi[c] || c, -(a.expenses[c] || 0), -(b.expenses[c] || 0), { indent: 1 })).join('') || line('Chi phí hoạt động', 0, 0, { indent: 1, noChg: 1 })}
        ${line('Tổng chi phí hoạt động', -a.opex, -b.opex, { cls: 'sub2', pctBase: a.revenue })}
        ${outs.map(k => line(D.REASON[k].label, -(a.stockOut[k] || 0), -(b.stockOut[k] || 0), { indent: 1, hint: 'hàng xuất khác, theo giá vốn' })).join('')}
        ${line('Chênh lệch kiểm kê', a.countDiff, b.countDiff, { indent: 1, hint: 'thừa (+) / thiếu (-)' })}
        ${line('Thu nhập khác', a.otherIncome, b.otherIncome, { indent: 1 })}
        ${line(a.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng', a.net, b.net, { cls: 'total', pctBase: a.revenue })}
      </tbody></table></div></div>
      <div class="card" style="margin-top:16px"><div class="card-head"><h2>12 tháng gần nhất</h2><span class="small">Cột dưới đường 0 là tháng lỗ</span></div><div id="c12"></div></div>
      <div class="card flush" style="margin-top:16px"><div class="tbl-scroll" style="margin:0"><table class="lines pl-tbl months">
        <thead><tr><th>Tháng</th><th class="r">Doanh thu</th><th class="r">Giá vốn</th><th class="r">Lãi gộp</th><th class="r">Chi phí</th><th class="r">Hao hụt, xuất khác</th><th class="r">Lợi nhuận</th><th>Sổ</th></tr></thead><tbody>
        ${monthly.slice().reverse().map(({ m, r }) => `<tr><td><button type="button" class="linkbtn" data-k="${m.key}">${m.label}</button></td><td class="r">${money(r.revenue)}</td><td class="r muted">${money(r.cogs)}</td><td class="r">${money(r.gross)}</td><td class="r muted">${money(r.opex)}</td><td class="r muted">${money(r.outCost - r.countDiff)}</td><td class="r"><b class="${r.net < 0 ? 'neg' : ''}">${money(r.net)}</b></td><td>${closingOf(m) ? D.pill('Đã chốt', 'var(--s-ht)') : m.to < D.today() ? D.pill('Chưa chốt', 'var(--gray)') : D.pill('Đang chạy', 'var(--s-moi)')}</td></tr>`).join('')}
      </tbody></table></div></div>`;
    $('#per', v).value = cur.key;
    $('#per', v).onchange = e => { st.key = e.target.value; profitLoss(v); };
    $$('#mode button', v).forEach(x => { x.onclick = () => { st.mode = x.dataset.m; st.key = ''; profitLoss(v); }; });
    $$('[data-k]', v).forEach(x => { x.onclick = () => { st.mode = 'thang'; st.key = x.dataset.k; profitLoss(v); window.scrollTo({ top: 0, behavior: 'smooth' }); }; });
    D.chart.bars($('#c12', v), { data: monthly.map(({ m, r }) => ({ label: `T${+m.key.slice(5)}/${m.key.slice(2, 4)}`, values: { gp: r.gross, net: r.net }, extra: `Doanh thu ${D.money(r.revenue)}` })), series: [{ key: 'gp', label: 'Lãi gộp', color: 'var(--series-1)' }, { key: 'net', label: 'Lợi nhuận ròng', color: 'var(--series-3)' }], height: 200 });
    $('#prn', v).onclick = () => D.printPage(`Lời lỗ ${cur.label.toLowerCase()}`);
    $('#xls', v).onclick = () => D.writeBook(`loi-lo-${cur.key}`, [
      ['Lời lỗ ' + cur.label, [
        ['Tiền hàng theo giá bán', a.listGoods, b.listGoods], ['Chiết khấu dòng hàng', -a.lineDisc, -b.lineDisc], ['Chiết khấu đơn hàng', -a.disc, -b.disc], ['Phí ship thu khách', a.ship, b.ship], ['Doanh thu thuần', a.revenue, b.revenue],
        ['Giá vốn hàng bán', -a.cogs, -b.cogs], ['Lãi gộp', a.gross, b.gross], ['Chi phí hoa hồng', -a.commission, -b.commission],
        ...cats.map(c => [D.CAT.chi[c] || c, -(a.expenses[c] || 0), -(b.expenses[c] || 0)]), ['Tổng chi phí hoạt động', -a.opex, -b.opex],
        ...outs.map(k => [D.REASON[k].label, -(a.stockOut[k] || 0), -(b.stockOut[k] || 0)]), ['Chênh lệch kiểm kê', a.countDiff, b.countDiff],
        ['Thu nhập khác', a.otherIncome, b.otherIncome], ['Lợi nhuận ròng', a.net, b.net]
      ].map(([k, x, y]) => ({ 'Khoản mục': k, [cur.label]: Math.round(x), [prev.label]: Math.round(y) }))],
      ['12 tháng', monthly.map(({ m, r }) => ({ 'Tháng': m.label, 'Doanh thu': r.revenue, 'Giá vốn': r.cogs, 'Lãi gộp': r.gross, 'Chi phí': r.opex, 'Hoa hồng': r.commission, 'Hao hụt, xuất khác': r.outCost - r.countDiff, 'Thu khác': r.otherIncome, 'Lợi nhuận': r.net, 'Sổ': closingOf(m) ? 'Đã chốt' : 'Chưa chốt' }))]
    ]);
    const cl = $('#close', v); if (cl) cl.onclick = () => closeSheet(cur);
  }

  // ================= Chốt sổ =================
  function closeSheet(p) {
    const lock = D.lockDate();
    const gap = lock && D.ymd(new Date(new Date(lock + 'T00:00:00').getTime() + 864e5)) < p.from;
    const quotes = S.orders.filter(o => o.status === 'moi' && o.order_date >= p.from && o.order_date <= p.to);
    const waitPk = S.pickings.filter(k => k.status === 'san_sang' && k.pick_date <= p.to);
    const f = pnl(p.from, p.to);
    D.sheet({
      title: `Chốt sổ ${p.label.toLowerCase()}?`,
      sub: 'Ghi lại số liệu lời lỗ của kỳ và khoá kỳ: không ai sửa, huỷ, xác nhận đơn bán hay lập, sửa phiếu thu chi có ngày trong kỳ nữa. Quản lý mở lại được nếu cần.',
      body: `<div class="totals" style="margin:0 0 12px">
          <div><span class="muted">Doanh thu thuần</span><span>${money(f.revenue)}</span></div>
          ${D.canSeeMargin() ? `<div><span class="muted">Lãi gộp</span><span>${money(f.gross)}</span></div>
          <div><span class="muted">Chi phí, hao hụt, thu khác</span><span>${money(f.net - f.gross)}</span></div>
          <div class="big"><span>${f.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng'}</span><span>${money(f.net)}</span></div>` : ''}</div>
        ${gap ? `<div class="banner warn">${D.icon('alert')}<span>Giữa kỳ đã chốt gần nhất (đến ${fmtDate(lock)}) và kỳ này còn tháng chưa chốt; chốt kỳ này sẽ khoá luôn các ngày trước đó.</span></div>` : ''}
        ${quotes.length ? `<div class="banner warn">${D.icon('alert')}<span>${quotes.length} báo giá trong kỳ chưa xác nhận (${esc(quotes.slice(0, 4).map(o => o.code).join(', '))}${quotes.length > 4 ? '...' : ''}). Sau khi chốt, muốn xác nhận phải đổi ngày đơn sang kỳ mở.</span></div>` : ''}
        ${waitPk.length ? `<p class="small">${waitPk.length} phiếu kho còn chờ xử lý: vẫn xác nhận được sau khi chốt (ghi sổ theo ngày xác nhận).</p>` : ''}
        <label class="field"><span>Ghi chú</span><input name="note" placeholder="Đã đối chiếu tiền mặt, ngân hàng..."></label>`,
      submit: 'Chốt sổ',
      onSubmit: async form => {
        const ok = await D.attempt(() => D.Store.closePeriod({ period_key: p.key, label: p.label, from_date: p.from, to_date: p.to, figures: f, note: form.note.value.trim() }), `Đã chốt sổ ${p.label.toLowerCase()}`);
        if (!ok) return false;
        await D.refresh(true); D.route();
        return true;
      }
    });
  }

  function closings(v) {
    if (!D.isMgr()) return D.go('ban-hang');
    const gm = D.canSeeMargin();
    const lock = D.lockDate();
    const ms = monthsSince().map(monthRange).filter(m => m.to < D.today() && !(lock && m.from <= lock)).reverse();
    const next = ms[0];
    const latest = S.closings.reduce((m, c) => (!m || c.to_date > m.to_date ? c : m), null);
    v.innerHTML = `${D.subnav(D.SUB.tc, 'chot-so')}
      <div class="page-head"><div><h1>Chốt sổ kỳ</h1><p class="sub">Cuối mỗi tháng: đối chiếu tiền, kiểm kê kho, rồi chốt sổ. Số liệu lời lỗ được lưu lại và kỳ bị khoá chống sửa lùi. ${lock ? `Đang khoá đến hết ngày <b>${fmtDate(lock)}</b>.` : 'Chưa chốt kỳ nào.'}</p></div></div>
      <div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'closings', title: 'Chốt sổ kỳ',
      actions: next ? `<button type="button" class="btn primary" data-next>${D.icon('lock')} Chốt sổ ${esc(next.label.toLowerCase())}</button>` : '',
      above: `<div class="card"><h2>Trước khi chốt</h2><ul class="perm">
        <li>Xác nhận hoặc huỷ các báo giá trong tháng.</li>
        <li>Lập đủ phiếu thu, phiếu chi (kể cả chi phí mặt bằng, lương...) có ngày trong tháng.</li>
        <li>Kiểm kê và áp dụng để hao hụt được ghi vào đúng tháng.</li>
        ${gm ? '<li>Xem lại <a href="#/lai-lo">Lời lỗ theo kỳ</a>.</li>' : ''}</ul></div>`,
      rows: () => S.closings,
      defaultOrder: (a, b) => b.to_date.localeCompare(a.to_date),
      onRow: c => { if (!gm) return; const pl = D.filter('pl', { mode: 'thang', key: '' }); pl.mode = 'thang'; pl.key = c.from_date.slice(0, 7); D.go('lai-lo'); },
      columns: [
        { key: 'label', label: 'Kỳ', get: c => c.label, render: c => `<b>${esc(c.label)}</b>`, required: true },
        { key: 'from', label: 'Từ ngày', get: c => c.from_date, fmt: fmtDate },
        { key: 'to', label: 'Đến ngày', get: c => c.to_date, fmt: fmtDate },
        { key: 'rev', label: 'Doanh thu', get: c => Number(c.figures?.revenue || 0), align: 'r', sum: true },
        ...(gm ? [{ key: 'gross', label: 'Lãi gộp', get: c => Number(c.figures?.gross || 0), align: 'r', sum: true }] : []),
        { key: 'opex', label: 'Chi phí', get: c => Number(c.figures?.opex || 0), align: 'r', sum: true, optional: 'hide' },
        ...(gm ? [{ key: 'net', label: 'Lợi nhuận', get: c => Number(c.figures?.net || 0), align: 'r', sum: true, metaSum: true, render: c => `<b class="${c.figures?.net < 0 ? 'neg' : ''}">${money(c.figures?.net)}</b>` }] : []),
        { key: 'by', label: 'Chốt bởi', get: c => D.nameOf(c.closed_by), cls: 'muted' },
        { key: 'at', label: 'Lúc chốt', get: c => c.closed_at, fmt: x => fmtDT(x), optional: 'hide' },
        { key: 'act', label: '', get: () => '', render: c => (latest && c.id === latest.id ? `<button type="button" class="btn sm" data-reopen="${c.id}">Mở lại</button>` : '') }
      ],
      searchFields: [{ key: 'label', label: 'Kỳ', get: c => c.label }],
      filters: gm ? [{ key: 'loss', group: 'Kết quả', label: 'Kỳ lỗ', fn: c => c.figures?.net < 0 }, { key: 'profit', group: 'Kết quả', label: 'Kỳ lãi', fn: c => c.figures?.net >= 0 }] : [],
      groupBys: [{ key: 'year', label: 'Năm', get: c => c.to_date.slice(0, 4), desc: true }, ...(gm ? [{ key: 'res', label: 'Kết quả', get: c => (c.figures?.net < 0 ? 'Lỗ' : 'Lãi') }] : [])],
      pivotRow: 'year', pivotMeasure: gm ? 'net' : 'rev'
    });
    $('#lv', v).addEventListener('click', async e => {
      if (e.target.closest('[data-next]')) { closeSheet(next); return; }
      const b = e.target.closest('[data-reopen]');
      if (!b) return;
      e.stopPropagation();
      const c = S.closings.find(x => x.id === +b.dataset.reopen);
      if (!(await D.confirm(`Mở lại ${c.label.toLowerCase()}?`, 'Kỳ hết bị khoá, chứng từ trong kỳ sửa được trở lại. Số liệu đã chốt bị xoá, chốt lại sau khi sửa xong.', 'Mở lại'))) return;
      if (await D.attempt(() => D.Store.reopenPeriod(c.id), 'Đã mở lại kỳ')) { await D.refresh(true); D.route(); }
    }, true);
  }

  // ================= Chi phí =================
  function expenses(v) {
    if (!D.isMgr()) return D.go('ban-hang');
    const isCost = p => D.isExpense(p) || (p.direction === 'thu' && p.category === 'thu_khac');
    const catOf = p => (p.direction === 'thu' ? 'Thu nhập khác' : D.CAT.chi[p.category] || p.category);
    v.innerHTML = `${D.subnav(D.SUB.tc, 'chi-phi')}
      <div class="page-head"><div><h1>Chi phí</h1><p class="sub">Chi phí hoạt động không phải tiền hàng: mặt bằng, lương, vận chuyển, quảng cáo... Mỗi khoản là 1 phiếu chi, tính vào lời lỗ theo ngày phiếu.</p></div></div>
      <div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'expenses', title: 'Chi phí',
      actions: '<button type="button" class="btn primary" data-add>Khoản chi phí</button><button type="button" class="btn" data-thu>Thu nhập khác</button>',
      above: '<div class="kpis" data-k></div><div class="card"><h2>Theo nhóm</h2><div data-c></div></div>',
      rows: () => S.payments.filter(isCost),
      defaultFilters: ['d:30'],
      defaultOrder: (a, b) => b.pay_date.localeCompare(a.pay_date) || b.id - a.id,
      onRow: p => D.paymentSheet({ edit: p }),
      bulk: [{ label: 'Xoá', danger: true, only: p => !D.isLocked(p.pay_date), none: 'Phiếu thuộc kỳ đã chốt sổ, không xoá được', confirm: rs => [`Xoá ${rs.length} phiếu?`, 'Lời lỗ của kỳ thay đổi tương ứng. Không khôi phục được.', 'Xoá phiếu'], run: rs => D.bulkRun(rs, p => D.Store.deleteRow('payments', p.id), 'Đã xoá') }],
      // KPI và biểu đồ tính theo đúng các dòng đang lọc
      onRender: (rows, host) => {
        const out = rows.filter(p => p.direction === 'chi'), total = sum(out, 'amount'), other = sum(rows.filter(p => p.direction === 'thu'), 'amount');
        const dates = rows.map(p => p.pay_date).sort();
        const r = dates.length ? pnl(dates[0], dates[dates.length - 1]) : { revenue: 0, gross: 0 };
        $('[data-k]', host).innerHTML = `<div class="kpi hero"><div class="k">Tổng chi phí (theo bộ lọc)</div><div class="v">${money(total)}</div><div class="d">${out.length} phiếu chi${other ? ` · thu khác ${D.short(other)}` : ''}</div></div>
          <div class="kpi"><div class="k">So với doanh thu</div><div class="v">${D.pct(total, r.revenue)}</div><div class="d">doanh thu ${D.short(r.revenue)} cùng khoảng ngày</div></div>
          ${D.canSeeMargin() ? `<div class="kpi"><div class="k">So với lãi gộp</div><div class="v">${D.pct(total, r.gross)}</div><div class="d">lãi gộp ${D.short(r.gross)}</div></div>` : ''}`;
        const by = {}; out.forEach(p => { by[catOf(p)] = (by[catOf(p)] || 0) + Number(p.amount); });
        $('[data-c]', host).innerHTML = D.chart.hbars(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value, sub: D.pct(value, total), color: 'var(--series-2)' })), { empty: 'Không có chi phí trong khoảng đang lọc' });
      },
      columns: [
        { key: 'code', label: 'Mã phiếu', get: p => p.code, render: p => `<b>${esc(p.code)}</b>`, required: true },
        { key: 'date', label: 'Ngày', get: p => p.pay_date, fmt: fmtDate },
        { key: 'note', label: 'Nội dung', get: p => p.note || catOf(p), cls: 'clip' },
        { key: 'cat', label: 'Nhóm', get: catOf },
        { key: 'partner', label: 'Người nhận / nộp', get: p => p.partner_name, optional: 'hide' },
        { key: 'method', label: 'Hình thức', get: p => D.METHOD[p.method] },
        { key: 'amount', label: 'Số tiền', get: p => (p.direction === 'chi' ? Number(p.amount) : -Number(p.amount)), align: 'r', sum: true, metaSum: true, render: p => (p.direction === 'chi' ? `<span class="neg">${money(p.amount)}</span>` : `<span class="pos">+${money(p.amount)}</span>`) },
        { key: 'lock', label: 'Sổ', get: p => (D.isLocked(p.pay_date) ? 'Đã chốt' : ''), render: p => (D.isLocked(p.pay_date) ? D.icon('lock') : ''), optional: 'hide' },
        { key: 'by', label: 'Người lập', get: p => D.nameOf(p.created_by), cls: 'muted' }
      ],
      searchFields: [{ key: 'note', label: 'Nội dung', get: p => p.note }, { key: 'code', label: 'Mã phiếu', get: p => p.code }, { key: 'partner', label: 'Người nhận', get: p => p.partner_name }],
      filters: [
        ...Object.entries(D.CAT.chi).filter(([k]) => !['mua_hang', 'hoa_hong'].includes(k)).map(([k, t]) => ({ key: 'c:' + k, group: 'Nhóm', label: t, fn: p => p.direction === 'chi' && p.category === k })),
        { key: 'c:thu_khac', group: 'Nhóm', label: 'Thu nhập khác', fn: p => p.direction === 'thu' },
        ...D.dateFilters(p => p.pay_date)
      ],
      groupBys: [{ key: 'cat', label: 'Nhóm', get: catOf }, { key: 'method', label: 'Hình thức', get: p => D.METHOD[p.method] }, ...D.dateGroups('date', 'Ngày', p => p.pay_date)],
      pivotRow: 'date:thang', pivotCol: 'cat', pivotMeasure: 'amount'
    });
    $('#lv', v).addEventListener('click', e => {
      if (e.target.closest('[data-add]')) D.paymentSheet({ direction: 'chi', category: 'mat_bang' });
      if (e.target.closest('[data-thu]')) D.paymentSheet({ direction: 'thu', category: 'thu_khac' });
    }, true);
  }

  D.routes['lai-lo'] = v => profitLoss(v);
  D.routes['chot-so'] = v => closings(v);
  D.routes['chi-phi'] = v => expenses(v);
})();
