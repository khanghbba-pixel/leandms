// Tổng quan (Quản lý), chia theo chủ đề như Odoo Dashboards: Tổng hợp, Bán hàng, Mua hàng, Kho vận, Công nợ, Tài chính
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  const TOPICS = [['tong-hop', 'Tổng hợp'], ['ban-hang', 'Bán hàng'], ['mua-hang', 'Mua hàng'], ['kho', 'Kho vận'], ['cong-no', 'Công nợ'], ['tai-chinh', 'Tài chính']];
  const kpi = (k, val, d = '', cls = '') => `<div class="kpi ${cls}"><div class="k">${k}</div><div class="v">${val}</div><div class="d">${d}</div></div>`;
  const card = (title, body, o = {}) => `<div class="card ${o.cls || ''}"><div class="card-head"><h2>${title}</h2>${o.link ? `<a class="small" href="${o.link}">${o.linkText || 'Chi tiết'}</a>` : o.note ? `<span class="small">${o.note}</span>` : ''}</div>${body}</div>`;

  function ctx() {
    const { from, to, unit } = D.chart.periodRange(S.period);
    const inP = d => d && String(d).slice(0, 10) >= from && String(d).slice(0, 10) <= to;
    const bs = D.chart.buckets(from, to, unit);
    const idx = D.chart.bucketIndex(bs, unit);
    const series = (keys, extra) => bs.map(b => ({ label: b.label, values: Object.fromEntries(keys.map(k => [k, 0])), ...(extra || {}) }));
    return { from, to, unit, inP, bs, idx, series, unitLabel: unit === 'day' ? 'ngày' : unit === 'week' ? 'tuần' : 'tháng' };
  }


  // ================= Doanh số theo nhân viên bán hàng + phễu bán hàng (dùng chung Tổng quan và Báo cáo) =================
  // Phễu tính trên báo giá lập trong kỳ (theo ngày đơn): Báo giá > Đã chốt > Đã xuất kho > Đã giao > Đã giao và thu đủ
  D.salesFunnel = (inP, sp) => {
    const O = D.DOCS.order;
    const all = S.orders.filter(o => inP(o.order_date) && (!sp || D.salesOf(o) === sp));
    const st = (label, l, href) => ({ label, n: l.length, v: sum(l, 'total'), href });
    const won = all.filter(o => O.counted.includes(o.status));
    const out = won.filter(o => O.stockOn.includes(o.status));
    const done = won.filter(o => o.status === 'hoan_tat');
    const paid = done.filter(o => D.calc.payState(O, o).left <= 0.5);
    return {
      stages: [st('Báo giá đã lập', all, '#/ban-hang'), st('Đã chốt thành đơn bán', won, '#/ban-hang?status=da_xac_nhan'), st('Đã xuất kho', out, '#/ban-hang?status=dang_giao'), st('Đã giao', done, '#/ban-hang?status=hoan_tat'), st('Đã giao và thu đủ tiền', paid, '#/cong-no')],
      lost: all.filter(o => o.status === 'huy'), open: all.filter(o => o.status === 'moi')
    };
  };
  // seg: 'dai_ly' / 'du_an' chỉ tính đơn của khách thuộc nhóm đó (mã nhóm khách DL... / DA...), trống là mọi khách
  const segOk = (o, seg) => !seg || (D.custSeg ? D.custSeg(S.customers.find(c => c.id === o.partner_id)) === seg : false);
  D.salesByPerson = (inP, seg) => {
    const O = D.DOCS.order;
    const rows = {};
    S.orders.filter(o => inP(o.order_date) && segOk(o, seg)).forEach(o => {
      const id = D.salesOf(o);
      const r = (rows[id] ||= { id, name: D.nameOf(id) || 'Không rõ', quotes: 0, won: 0, lost: 0, rev: 0, gp: 0, paid: 0 });
      r.quotes++;
      if (o.status === 'huy') r.lost++;
      if (O.counted.includes(o.status)) { r.won++; r.rev += Number(o.total); r.gp += Number(o.total) - D.calc.orderCost(o); r.paid += Math.min(D.calc.docPaid('order', o.id), Number(o.total)); }
    });
    return Object.values(rows).map(r => ({ ...r, close: r.won + r.lost ? r.won / (r.won + r.lost) * 100 : 0, avg: r.won ? r.rev / r.won : 0, collect: r.rev ? r.paid / r.rev * 100 : 0 })).sort((a, b) => b.rev - a.rev);
  };
  const pctF = x => (Math.round(x * 10) / 10).toString().replace('.', ',') + '%';
  // Các mặt so sánh trên radar; lãi gộp chỉ Quản lý thấy
  const RADAR_AXES = () => [
    { key: 'rev', label: 'Doanh số', fmt: money }, { key: 'won', label: 'Đơn chốt', fmt: x => num(x) + ' đơn' },
    { key: 'close', label: 'Tỷ lệ chốt', fmt: pctF }, ...(D.canSeeMargin() ? [{ key: 'gp', label: 'Lãi gộp', fmt: money }] : []),
    { key: 'avg', label: 'TB mỗi đơn', fmt: money }, { key: 'collect', label: 'Thu tiền', fmt: pctF }
  ];
  // Radar chỉ có nghĩa khi có từ 2 nhân viên bán; ít hơn thì ghi rõ lý do thay vì vẽ 1 hình đơn lẻ
  D.radarBox = (el, people, meId) => {
    const act = people.filter(p => p.quotes);
    if (act.length < 2) {
      el.innerHTML = `<p class="muted">${act.length === 1 ? `Toàn bộ đơn trong kỳ đang ghi cho ${esc(act[0].name)}, chưa có người khác để so sánh.` : 'Chưa có đơn trong kỳ.'}</p><p class="small">Gán nhân viên bán cho từng đơn (Đơn bán > chọn nhiều dòng > Cập nhật > Nhân viên bán hàng) để so sánh doanh số, tỷ lệ chốt, thu tiền giữa các nhân viên.</p>`;
      return;
    }
    D.chart.radar(el, { axes: RADAR_AXES(), series: D.radarSeries(people, meId) });
  };
  const SERIES_C = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
  // Quản lý: 4 người doanh số cao nhất. Nhân viên: chính mình so với trung bình nhóm
  D.radarSeries = (people, meId) => {
    if (meId) {
      const me = people.find(p => p.id === meId);
      const others = people.filter(p => p.won || p.quotes);
      if (!me || !others.length) return [];
      const avg = {}; RADAR_AXES().forEach(a => { avg[a.key] = sum(others, a.key) / others.length; });
      return [{ label: 'Bạn', color: SERIES_C[0], values: me }, { label: 'Trung bình nhóm', color: SERIES_C[1], values: avg }];
    }
    return people.filter(p => p.quotes).slice(0, 4).map((p, i) => ({ label: p.name, color: SERIES_C[i], values: p }));
  };
  const spTable = (people, mgr) => people.length ? `<div class="sp-wrap"><table class="lines sp-tbl">
      <thead><tr><th>Nhân viên bán hàng</th><th class="r">Báo giá</th><th class="r">Đơn chốt</th><th class="r">Tỷ lệ chốt</th><th class="r">Doanh số</th>${mgr ? '<th class="r">Lãi gộp</th>' : ''}<th class="r">Đã thu</th><th class="r">Tỷ lệ thu</th></tr></thead>
      <tbody>${people.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="r">${num(p.quotes)}</td><td class="r">${num(p.won)}</td><td class="r">${pctF(p.close)}</td><td class="r">${money(p.rev)}</td>${mgr ? `<td class="r">${money(p.gp)}</td>` : ''}<td class="r">${money(p.paid)}</td><td class="r">${pctF(p.collect)}</td></tr>`).join('')}</tbody>
      ${people.length > 1 ? `<tfoot><tr><td>Tổng</td><td class="r">${num(sum(people, 'quotes'))}</td><td class="r">${num(sum(people, 'won'))}</td><td class="r">${pctF(sum(people, 'won') + sum(people, 'lost') ? sum(people, 'won') / (sum(people, 'won') + sum(people, 'lost')) * 100 : 0)}</td><td class="r">${money(sum(people, 'rev'))}</td>${mgr ? `<td class="r">${money(sum(people, 'gp'))}</td>` : ''}<td class="r">${money(sum(people, 'paid'))}</td><td class="r">${pctF(sum(people, 'rev') ? sum(people, 'paid') / sum(people, 'rev') * 100 : 0)}</td></tr></tfoot>` : ''}
    </table></div>` : '<p class="muted">Chưa có đơn trong kỳ</p>';
  // Bản 1.1.11 (GY-1226-020): bảng doanh số theo nhân viên tách nhóm Đại lý / Dự án như Kế hoạch & Hành động
  const SP_SEG = [['dai_ly', 'Đại lý'], ['du_an', 'Dự án'], ['', 'Tất cả khách']];
  const spSegBox = (el, inP, only) => {
    if (!el) return;
    S.spSeg ??= 'dai_ly';
    const people = D.salesByPerson(inP, S.spSeg).filter(p => !only || p.id === only);
    const gr = [...new Set(S.customers.filter(c => S.spSeg && D.custSeg?.(c) === S.spSeg).map(c => c.cust_group))].sort((a, b) => a.localeCompare(b, 'vi'));
    el.innerHTML = `<div class="sp-segbar"><div class="seg" role="group" aria-label="Nhóm khách">${SP_SEG.map(([k, l]) => `<button type="button" data-spseg="${k}" aria-pressed="${S.spSeg === k}">${l}</button>`).join('')}</div>`
      + `<span class="small muted">${S.spSeg ? (gr.length ? 'Nhóm ' + esc(gr.join(', ')) : `Chưa có khách nhóm ${S.spSeg === 'dai_ly' ? 'DL...' : 'DA...'}`) : 'Mọi khách, kể cả khách lẻ'}</span></div>`
      + (people.length ? spTable(people, D.canSeeMargin()) : `<p class="muted">Chưa có đơn ${S.spSeg ? 'của khách nhóm ' + (S.spSeg === 'dai_ly' ? 'Đại lý' : 'Dự án') + ' ' : ''}trong kỳ</p>`);
    $$('[data-spseg]', el).forEach(b => { b.onclick = () => { S.spSeg = b.dataset.spseg; spSegBox(el, inP, only); }; });
  };
  const funnelNote = f => `Đang mở ${num(f.open.length)} báo giá (${D.short(sum(f.open, 'total'))}), đã huỷ ${num(f.lost.length)} đơn (${D.short(sum(f.lost, 'total'))}).`;

  // Báo cáo Bán hàng > Phễu và doanh số theo nhân viên
  D.salesFunnelPage = v => {
    D.nav = 'ban-hang/pheu';
    const mgr = D.isMgr();
    S.funnelP ||= '30'; S.funnelM ||= 'n';
    if (!mgr) S.funnelSp = S.me.id;
    const { from, to } = D.chart.periodRange(S.funnelP);
    const inP = d => d && d >= from && d <= to;
    const people = D.salesByPerson(inP);
    const f = D.salesFunnel(inP, S.funnelSp || null);
    v.innerHTML = `<div class="page-head"><div><h1>Phễu bán hàng</h1><p class="sub">${fmtDate(from)} đến ${fmtDate(to)} · tính trên báo giá lập trong kỳ, theo nhân viên bán hàng của đơn${mgr ? '' : ' (bạn chỉ xem số của mình)'}</p></div></div>
      <div class="sp-tools" style="margin-bottom:14px">
        <div class="seg" role="group" aria-label="Khoảng thời gian">${D.PERIODS.map(([k, x]) => `<button type="button" data-p="${k}" aria-pressed="${S.funnelP === k}">${x}</button>`).join('')}</div>
        ${mgr ? `<select id="fsp" aria-label="Nhân viên bán hàng"><option value="">Tất cả nhân viên</option>${S.profiles.map(p => `<option value="${esc(p.id)}" ${S.funnelSp === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` : ''}
        <div class="seg" role="group" aria-label="Đo theo">${[['n', 'Số đơn'], ['v', 'Giá trị']].map(([k, x]) => `<button type="button" data-m="${k}" aria-pressed="${S.funnelM === k}">${x}</button>`).join('')}</div>
      </div>
      <div class="grid g2">
        ${card('Phễu bán hàng' + (S.funnelSp && mgr ? ' · ' + esc(D.nameOf(S.funnelSp)) : ''), '<div id="fn1"></div>')}
        ${mgr ? card('So sánh nhân viên bán hàng', '<div id="rd1"></div>') : ''}
      </div>
      ${card('Doanh số theo nhân viên bán hàng', '<div id="spseg"></div>', { cls: 'mt16', note: 'Đơn huỷ không tính doanh số' })}`;
    spSegBox($('#spseg', v), inP, mgr ? null : S.me.id);
    D.chart.funnel($('#fn1', v), { stages: f.stages, metric: S.funnelM, note: funnelNote(f) });
    if (mgr) D.radarBox($('#rd1', v), people, null);
    $$('[data-p]', v).forEach(b => { b.onclick = () => { S.funnelP = b.dataset.p; D.salesFunnelPage(v); }; });
    $$('[data-m]', v).forEach(b => { b.onclick = () => { S.funnelM = b.dataset.m; D.salesFunnelPage(v); }; });
    const fs = $('#fsp', v); if (fs) fs.onchange = () => { S.funnelSp = fs.value || null; D.salesFunnelPage(v); };
  };

  // ---------- Tổng hợp ----------
  function overview(c) {
    const O = D.DOCS.order, gm = D.canSeeMargin();
    const sales = S.orders.filter(o => O.counted.includes(o.status) && c.inP(o.order_date));
    const p = D.pnlOf({ orders: S.orders, moves: S.moves, payments: S.payments, commissions: S.commissions }, c.from, c.to);
    const recv = Object.values(D.calc.ledger('customer')).filter(r => r.balance > 0), pay = Object.values(D.calc.ledger('supplier')).filter(r => r.balance > 0);
    const pays = S.payments.filter(x => c.inP(x.pay_date));
    const ss = c.series(['cost', 'gp']);
    sales.forEach(o => { const i = c.idx(o.order_date); if (i != null) { const k = D.calc.orderCost(o); ss[i].values.cost += k; ss[i].values.gp += o.total - k; } });
    const cash = c.series(['thu', 'chi']);
    pays.forEach(x => { const i = c.idx(x.pay_date); if (i != null) cash[i].values[x.direction] += Number(x.amount); });
    const todo = [
      [S.orders.filter(o => o.status === 'moi').length, 'báo giá chờ xác nhận', '#/ban-hang?status=moi'],
      [S.pickings.filter(k => k.type === 'xuat' && k.status === 'san_sang').length, 'phiếu xuất chờ giao', '#/kho/phieu-xuat?st=cho'],
      [S.pickings.filter(k => k.type === 'nhap' && k.status === 'san_sang').length, 'phiếu nhập chờ nhận', '#/kho/phieu-nhap?st=cho'],
      [S.products.filter(x => x.active && D.isGoods(x) && D.calc.qty(x.id) >= 0 && D.calc.qty(x.id) < x.min_qty).length, 'mặt hàng dưới tồn tối thiểu', '#/kho', true],
      [S.counts.filter(k => k.status === 'nhap').length, 'phiếu kiểm kê chờ áp dụng', '#/kho/kiem-ke'],
      [S.products.filter(x => D.isGoods(x) && D.calc.qty(x.id) < 0).length, 'mặt hàng tồn âm (xuất nhiều hơn nhập)', '#/kho/ton-kho', true],
      [S.customers.filter(x => ['nguy_co', 'ngu_dong'].includes(D.lifecycleOf(x))).length, 'khách cần chăm sóc lại', '#/khach-hang/vong-doi', true],
      [S.orders.filter(o => o.help_reason).length, 'đơn nhân viên cần hỗ trợ', '#/ban-hang/diem-ket', true],
      [S.orders.filter(o => o.approval_state === 'can_duyet').length, 'đơn chờ duyệt giá', '#/ban-hang/giai-doan', true],
      [(S.warranty_claims || []).filter(x => !['da_tra', 'tu_choi', 'huy'].includes(x.status)).length, 'phiếu bảo hành đang xử lý', '#/bao-hanh'],
      [sum(recv, r => r.aging[3]), 'nợ khách ' + D.agingBadTxt(), '#/cong-no', true, true]
    ].filter(x => Number(x[0]) > 0);
    // Dữ liệu thật: chỉ 1 người bán, chưa có phiếu thu chi... thì thay biểu đồ trống bằng góc nhìn có số liệu
    const people = D.salesByPerson(c.inP).filter(x => x.quotes);
    const hasCash = pays.length > 0;
    const top = {}, byBrand = {}, byProv = {}, byProvOld = {}, byCateg = {};
    sales.forEach(o => {
      const cu = S.customers.find(x => x.id === o.partner_id);
      const tk = o.partner_id || o.partner_name;
      (top[tk] ||= { name: o.partner_name, v: 0, n: 0, href: o.partner_id ? '#/khach-hang/' + o.partner_id : '' }).v += Number(o.total);
      top[tk].n++;
      const pv = cu?.province || 'Chưa rõ tỉnh'; byProv[pv] = (byProv[pv] || 0) + Number(o.total);
      const po = cu?.province_old || cu?.province || 'Chưa rõ tỉnh'; byProvOld[po] = (byProvOld[po] || 0) + Number(o.total);
      (o.items || []).forEach(i => { const b = D.brandOf(S.products.find(x => x.id === i.product_id))?.name || 'Khác'; byBrand[b] = (byBrand[b] || 0) + D.lineAmt(i); const cg = D.categLabel(i.product_id); byCateg[cg] = (byCateg[cg] || 0) + D.lineAmt(i); });
    });
    const life = Object.entries(D.LIFE).map(([k, x]) => ({ name: x.label, value: S.customers.filter(cu => D.lifecycleOf(cu) === k).length, color: x.c, href: '#/khach-hang?vd=' + k })).filter(x => x.value);
    const agingRows = D.AGING.map((n, i) => ({ name: n, value: sum(recv, r => r.aging[i]), color: i === 3 ? 'var(--bad)' : i === 2 ? 'var(--orange)' : 'var(--series-1)', href: '#/cong-no' }));
    const hb = (o, n = 6) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, value]) => ({ name, value }));
    return `${todo.length ? `<div class="todo">${todo.map(([n, t, h, w, m]) => `<a href="${h}" class="${w ? 'warn' : ''}"><b>${m ? D.short(n) : num(n)}</b><span>${t}</span></a>`).join('')}</div>` : ''}
      <div class="kpis k6">
        ${kpi('Doanh số', money(p.revenue), `${num(p.orders)} đơn bán`, 'hero')}
        ${gm ? kpi('Lãi gộp', money(p.gross), `biên ${D.pct(p.gross, p.revenue)}`) : ''}
        ${gm ? kpi(p.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng', money(p.net), `sau chi phí ${D.short(p.opex)}`, p.net < 0 ? 'warnk' : '') : ''}
        ${kpi('Phải thu khách', money(sum(recv, 'balance')), `${recv.length} khách còn nợ`, 'warnk')}
        ${kpi('Phải trả NCC', money(sum(pay, 'balance')), `${pay.length} nhà cung cấp`)}
        ${gm ? kpi('Giá trị tồn kho', money(D.calc.stockValue()), `${S.products.filter(x => x.active && D.isGoods(x)).length} mặt hàng`) : ''}
      </div>
      ${card(`Doanh số theo ${c.unitLabel}`, '<div id="ch1"></div>', { note: gm ? 'Cột = doanh số, chia giá vốn và lãi gộp' : 'Cột = doanh số' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Khách mua nhiều nhất', D.chart.hbars(Object.values(top).sort((a, b) => b.v - a.v).slice(0, 8).map(x => ({ name: x.name, value: x.v, sub: num(x.n) + ' đơn', href: x.href })), { empty: 'Chưa có đơn trong kỳ' }), { link: '#/khach-hang', linkText: 'Khách hàng' })}
        ${card('Doanh số theo danh mục / brand', `<div class="seg" role="group" aria-label="Chia theo" style="margin-bottom:10px"><button type="button" data-dsw="cg" aria-pressed="true">Danh mục</button><button type="button" data-dsw="br" aria-pressed="false">Brand</button></div><div data-dsp="cg">${D.chart.hbars(hb(byCateg).map(x => ({ ...x, color: 'var(--series-3)' })), { empty: 'Chưa có đơn trong kỳ' })}</div><div data-dsp="br" hidden>${D.chart.hbars(hb(byBrand).map(x => ({ ...x, color: 'var(--indigo)' })), { empty: 'Chưa có đơn trong kỳ' })}</div>`, { link: '#/ban-hang/phan-tich', linkText: 'Phân tích bán hàng' })}
      </div>
      <div class="grid g2" style="margin-top:16px">
        ${card('Khách theo vòng đời', D.chart.hbars(life, { fmt: x => num(x) + ' khách', empty: 'Chưa có khách' }), { link: '#/khach-hang/vong-doi', linkText: 'Bảng vòng đời' })}
        ${(() => { /* Bản 9.1: chọn xem theo tỉnh mới (sau sáp nhập 01/07/2025) hoặc tỉnh cũ; nhớ lựa chọn */
          const pk = D.filter('dash-prov', { k: 'moi' });
          const ch = m => D.chart.hbars(hb(m, 8).map(x => ({ ...x, color: 'var(--series-3)' })), { empty: 'Chưa có đơn trong kỳ' });
          return card('Doanh số theo tỉnh / thành', `<select class="mt-sel dprov-sel" data-dprov aria-label="Chạy theo tỉnh mới hoặc tỉnh cũ"><option value="moi" ${pk.k !== 'cu' ? 'selected' : ''}>Theo tỉnh mới</option><option value="cu" ${pk.k === 'cu' ? 'selected' : ''}>Theo tỉnh cũ</option></select><div data-dprovp="moi" ${pk.k === 'cu' ? 'hidden' : ''}>${ch(byProv)}</div><div data-dprovp="cu" ${pk.k !== 'cu' ? 'hidden' : ''}>${ch(byProvOld)}</div>`);
        })()}
      </div>
      <div class="grid g2" style="margin-top:16px">
        ${card('Phễu bán hàng', '<div id="fn1"></div>', { link: '#/ban-hang/pheu', linkText: 'Báo cáo phễu' })}
        ${people.length > 1 ? card('Nhân viên bán hàng nhìn đa chiều', '<div id="rd1"></div>', { link: '#/ban-hang/pheu', linkText: 'Doanh số theo nhân viên' })
          : card('Tuổi nợ phải thu', D.chart.hbars(agingRows) + `<p class="small muted" style="margin-top:8px">${people.length === 1 ? `Toàn bộ đơn trong kỳ đang ghi cho ${esc(people[0].name)}, chưa so sánh nhân viên được. Gán nhân viên bán cho đơn (Cập nhật hàng loạt) để xem radar.` : 'Chưa có đơn trong kỳ.'}</p>`, { link: '#/cong-no', linkText: 'Công nợ' })}
      </div>
      <div class="grid g2" style="margin-top:16px">
        ${hasCash ? card('Dòng tiền', '<div id="ch2"></div>', { note: 'Thu vào, chi ra (gồm chi phí)' }) : card('Dòng tiền', `<p class="muted">Chưa có phiếu thu, phiếu chi trong kỳ.</p><p class="small">Đang phải thu <b>${money(sum(recv, 'balance'))}</b> của ${num(recv.length)} khách, phải trả <b>${money(sum(pay, 'balance'))}</b>. Ghi phiếu thu cho các đơn đã thu để công nợ và dòng tiền đúng.</p><div class="acts" style="margin-top:10px"><a class="btn sm" href="#/cong-no">Ghi phiếu thu</a></div>`)}
        ${!gm ? card('Hoa hồng, chi phí kỳ này', `<table class="lines mini"><tbody><tr><td>Doanh số</td><td class="r">${money(p.revenue)}</td></tr><tr><td>Chi phí hoạt động</td><td class="r">${money(p.opex)}</td></tr>${p.commission ? `<tr><td>Chi phí hoa hồng</td><td class="r">${money(p.commission)}</td></tr>` : ''}</tbody></table>`) : card('Lời lỗ kỳ này', `<table class="lines mini"><tbody>
          <tr><td>Doanh thu thuần</td><td class="r">${money(p.revenue)}</td></tr><tr><td>Giá vốn</td><td class="r">-${money(p.cogs)}</td></tr>
          <tr class="sub"><td>Lãi gộp</td><td class="r">${money(p.gross)}</td></tr><tr><td>Chi phí hoạt động</td><td class="r">-${money(p.opex)}</td></tr>
          ${p.commission ? `<tr><td>Chi phí hoa hồng</td><td class="r">-${money(p.commission)}</td></tr>` : ''}
          <tr><td>Hao hụt, xuất khác, thu khác</td><td class="r">${money(p.countDiff + p.otherIncome - p.outCost)}</td></tr>
          <tr class="total"><td>${p.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng'}</td><td class="r">${money(p.net)}</td></tr></tbody></table>`, { link: '#/lai-lo', linkText: 'Báo cáo lời lỗ' })}
      </div>` + charts(() => {
        document.querySelectorAll('[data-dprov]').forEach(sel => { sel.onchange = () => { D.filter('dash-prov', { k: 'moi' }).k = sel.value; document.querySelectorAll('[data-dprovp]').forEach(x => { x.hidden = x.dataset.dprovp !== sel.value; }); }; });
        document.querySelectorAll('[data-dsw]').forEach(b => { b.onclick = () => { document.querySelectorAll('[data-dsw]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); document.querySelectorAll('[data-dsp]').forEach(x => { x.hidden = x.dataset.dsp !== b.dataset.dsw; }); }; });
        if (gm) D.chart.bars($('#ch1'), { data: ss, stacked: true, series: [{ key: 'cost', label: 'Giá vốn', color: 'var(--series-2)' }, { key: 'gp', label: 'Lãi gộp', color: 'var(--series-1)' }] });
        else D.chart.bars($('#ch1'), { data: ss.map(x => ({ ...x, values: { v: x.values.cost + x.values.gp } })), series: [{ key: 'v', label: 'Doanh số', color: 'var(--series-1)' }] });
        if (hasCash) D.chart.bars($('#ch2'), { data: cash, series: [{ key: 'thu', label: 'Thu', color: 'var(--series-1)' }, { key: 'chi', label: 'Chi', color: 'var(--series-2)' }], height: 180 });
        const f = D.salesFunnel(c.inP);
        D.chart.funnel($('#fn1'), { stages: f.stages, note: funnelNote(f) });
        if (people.length > 1) D.chart.radar($('#rd1'), { axes: RADAR_AXES(), series: D.radarSeries(D.salesByPerson(c.inP)) });
      });
  }

  // ---------- Bán hàng (như Odoo Sales) ----------
  function sales(c) {
    const O = D.DOCS.order;
    const created = S.orders.filter(o => c.inP(o.order_date));
    const won = created.filter(o => O.counted.includes(o.status));
    const lost = created.filter(o => o.status === 'huy');
    const open = created.filter(o => o.status === 'moi');
    const rev = sum(won, 'total');
    const ss = c.series(['v']);
    won.forEach(o => { const i = c.idx(o.order_date); if (i != null) { ss[i].values.v += Number(o.total); ss[i].n = (ss[i].n || 0) + 1; } });
    ss.forEach(x => { x.extra = `${x.n || 0} đơn`; });
    const prod = {};
    won.forEach(o => o.items.forEach(i => { const k = i.product_id || i.product_name; const a = (prod[k] ||= { name: i.product_name, id: i.product_id, v: 0, q: 0, gp: 0 }); a.v += D.lineAmt(i); a.q += +i.qty; a.gp += D.lineAmt(i) - i.qty * i.unit_cost; }));
    const cust = {};
    won.forEach(o => { const k = o.partner_id || o.partner_name; const a = (cust[k] ||= { name: o.partner_name, id: o.partner_id, v: 0, n: 0 }); a.v += +o.total; a.n++; });
    const people = D.salesByPerson(c.inP);
    const fnl = D.salesFunnel(c.inP);
    return `<div class="kpis k6">
        ${kpi('Doanh số', money(rev), `${won.length} đơn đã xác nhận`, 'hero')}
        ${kpi('Giá trị trung bình / đơn', money(won.length ? rev / won.length : 0), 'đơn đã xác nhận')}
        ${kpi('Tỷ lệ chốt báo giá', D.pct(won.length, won.length + lost.length), `${won.length} chốt · ${lost.length} huỷ · ${open.length} đang mở`)}
        ${kpi('Báo giá đang mở', num(S.orders.filter(o => o.status === 'moi').length), `trị giá ${D.short(sum(S.orders.filter(o => o.status === 'moi'), 'total'))}`)}
        ${kpi('Chiết khấu đã cho', money(sum(won, o => sum(o.items, i => i.qty * i.price) - o.subtotal + Number(o.discount))), D.pct(sum(won, o => sum(o.items, i => i.qty * i.price) - o.subtotal + Number(o.discount)), sum(won, o => sum(o.items, i => i.qty * i.price))) + ' giá bán')}
        ${kpi('Hoa hồng phát sinh', money(sum(won, o => sum(D.commOf(o.id), l => D.commAmount(l, o)))), `${Object.keys(cust).length} khách · ${Object.values(cust).filter(x => x.n > 1).length} mua lại`)}
      </div>
      ${card(`Doanh số theo ${c.unitLabel}`, '<div id="ch1"></div>', { link: '#/ban-hang', linkText: 'Đơn bán' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Phễu bán hàng', '<div id="fn1"></div>', { link: '#/ban-hang/pheu', linkText: 'Báo cáo phễu' })}
        ${card('So sánh nhân viên bán hàng', '<div id="rd1"></div>')}
      </div>
      ${card('Doanh số theo nhân viên bán hàng', '<div id="spseg"></div>', { cls: 'mt16', link: '#/ban-hang/pheu', linkText: 'Chi tiết' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Sản phẩm bán chạy', D.chart.hbars(Object.values(prod).sort((a, b) => b.v - a.v).slice(0, 8).map(x => ({ name: x.name, value: x.v, sub: D.canSeeMargin() ? `${num(x.q)} · lãi ${D.short(x.gp)}` : num(x.q), href: x.id ? `#/san-pham/${x.id}` : '' })), { empty: 'Chưa bán trong kỳ' }))}
        ${card('Khách mua nhiều', D.chart.hbars(Object.values(cust).sort((a, b) => b.v - a.v).slice(0, 8).map(x => ({ name: x.name, value: x.v, sub: `${x.n} đơn`, href: x.id ? `#/khach-hang/${x.id}` : '', color: 'var(--indigo)' })), { empty: 'Chưa bán trong kỳ' }))}
        ${card('Đơn theo trạng thái', D.chart.hbars(Object.keys(O.STATUS).map(s => ({ s, l: created.filter(o => o.status === s) })).map(x => ({ name: O.STATUS[x.s].label, html: D.statusPill(O, x.s), value: x.l.length, sub: money(sum(x.l, 'total')), href: `#/ban-hang?status=${x.s}`, color: O.STATUS[x.s].c })), { fmt: n => num(n) + ' đơn' }))}
      </div>` + charts(() => {
        D.chart.bars($('#ch1'), { data: ss, series: [{ key: 'v', label: 'Doanh số', color: 'var(--series-1)' }] });
        D.chart.funnel($('#fn1'), { stages: fnl.stages, note: funnelNote(fnl) });
        D.radarBox($('#rd1'), people);
        spSegBox($('#spseg'), c.inP);
      });
  }

  // ---------- Mua hàng (như Odoo Purchase) ----------
  function purchase(c) {
    const P = D.DOCS.purchase;
    const pos = S.purchases.filter(o => o.status !== 'huy' && o.status !== 'nhap' && c.inP(o.order_date));
    const val = sum(pos, 'total');
    const waiting = S.purchases.filter(o => o.status === 'da_dat');
    const late = waiting.filter(o => o.expected_date && o.expected_date < D.today());
    const lead = [];
    const sup = {};
    S.purchases.filter(o => o.status === 'da_nhan' && c.inP(o.order_date)).forEach(o => {
      const pk = S.pickings.find(k => k.src_type === 'purchase' && k.src_id === o.id && k.status === 'hoan_tat' && k.reason === 'mua');
      if (!pk) return;
      const days = Math.max(0, Math.round((new Date(pk.done_at.slice(0, 10)) - new Date(o.order_date)) / 864e5));
      lead.push(days);
      const a = (sup[o.partner_id || o.partner_name] ||= { name: o.partner_name, id: o.partner_id, n: 0, ontime: 0, days: 0 });
      a.n++; a.days += days; if (!o.expected_date || pk.done_at.slice(0, 10) <= o.expected_date) a.ontime++;
    });
    const ss = c.series(['v']);
    pos.forEach(o => { const i = c.idx(o.order_date); if (i != null) ss[i].values.v += Number(o.total); });
    const bySup = {};
    pos.forEach(o => { const a = (bySup[o.partner_id || o.partner_name] ||= { name: o.partner_name, id: o.partner_id, v: 0, n: 0 }); a.v += +o.total; a.n++; });
    const prod = {};
    pos.forEach(o => o.items.forEach(i => { const a = (prod[i.product_id || i.product_name] ||= { name: i.product_name, id: i.product_id, v: 0, q: 0 }); a.v += D.lineAmt(i); a.q += +i.qty; }));
    return `<div class="kpis k6">
        ${kpi('Giá trị mua', money(val), `${pos.length} đơn đã đặt`, 'hero')}
        ${kpi('Chờ nhận hàng', num(waiting.length), `trị giá ${D.short(sum(waiting, 'total'))}`)}
        ${kpi('Trễ hẹn', num(late.length), late.length ? esc(late.slice(0, 3).map(o => o.code).join(', ')) : 'Không có đơn trễ', late.length ? 'warnk' : '')}
        ${kpi('Thời gian giao trung bình', `${lead.length ? (Math.round(sum(lead, x => x) / lead.length * 10) / 10).toString().replace('.', ',') : 0} ngày`, 'từ ngày đặt đến ngày nhập kho')}
        ${kpi('Đơn nháp', num(S.purchases.filter(o => o.status === 'nhap').length), 'chưa gửi nhà cung cấp')}
        ${kpi('Phải trả NCC', money(sum(Object.values(D.calc.ledger('supplier')).filter(r => r.balance > 0), 'balance')), 'hàng đã nhận chưa trả')}
      </div>
      ${card(`Giá trị mua theo ${c.unitLabel}`, '<div id="ch1"></div>', { link: '#/mua-hang', linkText: 'Đơn mua' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Theo nhà cung cấp', D.chart.hbars(Object.values(bySup).sort((a, b) => b.v - a.v).map(x => ({ name: x.name, value: x.v, sub: `${x.n} đơn`, href: x.id ? `#/nha-cung-cap/${x.id}` : '', color: 'var(--series-3)' })), { empty: 'Chưa mua trong kỳ' }))}
        ${card('Nhập nhiều nhất', D.chart.hbars(Object.values(prod).sort((a, b) => b.v - a.v).slice(0, 8).map(x => ({ name: x.name, value: x.v, sub: `${num(x.q)} đơn vị`, href: x.id ? `#/san-pham/${x.id}` : '', color: 'var(--series-3)' })), { empty: 'Chưa mua trong kỳ' }))}
        ${card('Giao đúng hẹn', D.chart.hbars(Object.values(sup).map(x => ({ name: x.name, value: x.ontime / x.n * 100, sub: `${x.ontime}/${x.n} đơn · TB ${Math.round(x.days / x.n)} ngày`, href: x.id ? `#/nha-cung-cap/${x.id}` : '' })), { fmt: n => Math.round(n) + '%', empty: 'Chưa nhận đơn nào trong kỳ' }), { note: 'nhận hàng trước hoặc đúng ngày dự kiến' })}
        ${card('Đơn chờ nhận', waiting.length ? `<div class="list">${waiting.map(o => `<a class="item" href="#/mua-hang/${o.id}"><span class="main"><b>${esc(o.code)} · ${esc(o.partner_name)}</b><span>hẹn ${fmtDate(o.expected_date) || 'chưa hẹn'}</span></span><span class="side"><b>${money(o.total)}</b>${o.expected_date && o.expected_date < D.today() ? '<small class="owe">trễ hẹn</small>' : ''}</span></a>`).join('')}</div>` : '<p class="muted">Không có đơn chờ.</p>')}
      </div>` + charts(() => D.chart.bars($('#ch1'), { data: ss, series: [{ key: 'v', label: 'Giá trị mua', color: 'var(--series-3)' }] }));
  }

  // ---------- Kho vận (như Odoo Inventory) ----------
  function stock(c) {
    const prods = S.products.filter(p => p.active && D.isGoods(p));
    const ms = S.moves.filter(m => c.inP(m.move_date));
    const ss = c.series(['in', 'out']);
    ms.filter(m => m.kind !== 'kiem_ke').forEach(m => { const i = c.idx(m.move_date); if (i != null) ss[i].values[m.qty > 0 ? 'in' : 'out'] += Math.abs(m.qty); });
    const lastSale = {};
    S.moves.filter(m => m.kind === 'ban').forEach(m => { if (!lastSale[m.product_id] || m.move_date > lastSale[m.product_id]) lastSale[m.product_id] = m.move_date; });
    const slow = prods.filter(p => D.calc.qty(p.id) > 0 && (!lastSale[p.id] || D.daysSince(lastSale[p.id]) > 21)).map(p => ({ p, d: lastSale[p.id] ? D.daysSince(lastSale[p.id]) : null }));
    const loss = {};
    ms.filter(m => D.REASON[m.kind]?.pnl || m.kind === 'kiem_ke').forEach(m => { loss[m.kind] = (loss[m.kind] || 0) + m.qty * m.unit_cost; });
    const sold = {};
    ms.filter(m => m.kind === 'ban' || m.kind === 'tra_ban').forEach(m => { sold[m.product_id] = (sold[m.product_id] || 0) - m.qty; });
    const turnover = prods.map(p => ({ p, q: sold[p.id] || 0 })).filter(x => x.q > 0).sort((a, b) => b.q - a.q);
    return `<div class="kpis k6">
        ${D.canSeeMargin() ? kpi('Giá trị tồn kho', money(D.calc.stockValue()), `${prods.length} mặt hàng`, 'hero') : ''}
        ${kpi('Phiếu xuất chờ', num(S.pickings.filter(k => k.type === 'xuat' && k.status === 'san_sang').length), 'đơn đã xác nhận chưa giao')}
        ${kpi('Phiếu nhập chờ', num(S.pickings.filter(k => k.type === 'nhap' && k.status === 'san_sang').length), 'đơn mua chưa về')}
        ${kpi('Dưới tồn tối thiểu', num(prods.filter(p => D.calc.qty(p.id) < p.min_qty).length), 'nên đặt thêm', prods.some(p => D.calc.qty(p.id) < p.min_qty) ? 'warnk' : '')}
        ${kpi('Bán chậm', num(slow.length), 'còn hàng, 3 tuần không bán')}
        ${kpi('Hao hụt, xuất khác', money(-sum(Object.values(loss), x => x)), 'trong kỳ, theo giá vốn')}
      </div>
      ${card(`Nhập và xuất theo ${c.unitLabel} (số lượng)`, '<div id="ch1"></div>', { link: '#/kho/nhap-xuat', linkText: 'Sổ nhập xuất' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Giá trị tồn theo sản phẩm', D.chart.hbars(prods.map(p => ({ name: p.name, value: D.calc.value(p, D.calc.qty(p.id)), sub: `${num(D.calc.qty(p.id))} ${p.unit}`, href: `#/san-pham/${p.id}` })).sort((a, b) => b.value - a.value).slice(0, 8)))}
        ${card('Xuất bán nhiều (số lượng)', D.chart.hbars(turnover.slice(0, 8).map(x => ({ name: x.p.name, value: x.q, sub: `tồn ${num(D.calc.qty(x.p.id))}`, href: `#/san-pham/${x.p.id}`, color: 'var(--series-3)' })), { fmt: n => num(n), empty: 'Chưa xuất bán trong kỳ' }))}
        ${card('Hàng bán chậm', slow.length ? `<div class="list">${slow.map(x => `<a class="item" href="#/san-pham/${x.p.id}"><span class="main"><b>${esc(x.p.name)}</b><span>tồn ${num(D.calc.qty(x.p.id))} ${esc(x.p.unit)} · giá trị ${money(D.calc.qty(x.p.id) * x.p.cost)}</span></span><span class="side"><small>${x.d == null ? 'chưa bán lần nào' : `${x.d} ngày chưa bán`}</small></span></a>`).join('')}</div>` : '<p class="muted">Không có hàng tồn đọng.</p>')}
        ${card('Hao hụt và xuất khác', D.chart.hbars(Object.entries(loss).map(([k, v]) => ({ name: D.MOVE[k], value: -v, color: 'var(--age-4)' })), { empty: 'Không có trong kỳ' }), { link: '#/kho/kiem-ke', linkText: 'Kiểm kê' })}
      </div>` + charts(() => D.chart.bars($('#ch1'), { data: ss, series: [{ key: 'in', label: 'Nhập', color: 'var(--series-1)' }, { key: 'out', label: 'Xuất', color: 'var(--series-2)' }], fmt: n => num(n), axisFmt: n => num(n) }));
  }

  // ---------- Công nợ (như Odoo Invoicing) ----------
  function debt(c) {
    const recv = Object.values(D.calc.ledger('customer')).filter(r => r.balance > 0);
    const payb = Object.values(D.calc.ledger('supplier')).filter(r => r.balance > 0);
    const rt = sum(recv, 'balance'), aging = [0, 1, 2, 3].map(i => sum(recv, r => r.aging[i]));
    const pays = S.payments.filter(x => c.inP(x.pay_date));
    const tin = sum(pays.filter(x => x.direction === 'thu'), 'amount'), tout = sum(pays.filter(x => x.direction === 'chi'), 'amount');
    const cash = c.series(['thu', 'chi']);
    pays.forEach(x => { const i = c.idx(x.pay_date); if (i != null) cash[i].values[x.direction] += Number(x.amount); });
    const billed = sum(S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && c.inP(o.order_date)), 'total');
    const collected = sum(pays.filter(x => x.direction === 'thu' && x.category !== 'thu_khac'), 'amount');
    return `<div class="kpis k6">
        ${kpi('Phải thu khách', money(rt), `${recv.length} khách còn nợ`, 'hero')}
        ${kpi('Nợ ' + D.agingLateTxt(), money(aging[2] + aging[3]), D.pct(aging[2] + aging[3], rt) + ' tổng nợ', aging[2] + aging[3] ? 'warnk' : '')}
        ${kpi('Tỷ lệ thu tiền', D.pct(collected, billed), `thu ${D.short(collected)} / bán ${D.short(billed)} trong kỳ`)}
        ${kpi('Phải trả NCC', money(sum(payb, 'balance')), `${payb.length} nhà cung cấp`)}
        ${kpi('Tiền thu vào', money(tin), `${pays.filter(x => x.direction === 'thu').length} phiếu thu`)}
        ${kpi('Tiền chi ra', money(tout), `ròng ${D.short(tin - tout)}`)}
      </div>
      ${card('Dòng tiền', '<div id="ch1"></div>', { link: '#/cong-no/phieu', linkText: 'Phiếu thu chi' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Tuổi nợ phải thu', D.chart.hbars(D.AGING.map((t, i) => ({ name: t, value: aging[i], sub: D.pct(aging[i], rt), color: `var(--age-${i + 1})` })), { empty: 'Không còn công nợ' }), { link: '#/cong-no' })}
        ${card('Khách nợ nhiều nhất', D.chart.hbars(recv.slice().sort((a, b) => b.balance - a.balance).slice(0, 8).map(r => ({ name: S.customers.find(x => x.id === r.id)?.name || '', value: r.balance, sub: r.aging[3] ? `${D.agingBadTxt()} ${D.short(r.aging[3])}` : r.aging[2] ? `${D.agingLateTxt()} ${D.short(r.aging[2])}` : 'trong hạn', href: `#/khach-hang/${r.id}`, color: 'var(--age-3)' })), { empty: 'Không có' }))}
        ${card('Phải trả theo nhà cung cấp', D.chart.hbars(payb.sort((a, b) => b.balance - a.balance).map(r => ({ name: S.suppliers.find(x => x.id === r.id)?.name || '', value: r.balance, href: `#/nha-cung-cap/${r.id}`, color: 'var(--series-3)' })), { empty: 'Không nợ nhà cung cấp' }), { link: '#/cong-no/phai-tra' })}
        ${card('Thu chi theo nhóm', D.chart.hbars(Object.entries(pays.reduce((a, x) => { const k = x.direction + ':' + (x.category || ''); a[k] = (a[k] || 0) + Number(x.amount); return a; }, {})).map(([k, v]) => { const [d, cat] = k.split(':'); return { name: (d === 'thu' ? 'Thu: ' : 'Chi: ') + (D.CAT[d][cat] || cat), value: v, color: d === 'thu' ? 'var(--series-1)' : 'var(--series-2)' }; }).sort((a, b) => b.value - a.value), { empty: 'Không có phiếu trong kỳ' }))}
      </div>` + charts(() => D.chart.bars($('#ch1'), { data: cash, series: [{ key: 'thu', label: 'Thu', color: 'var(--series-1)' }, { key: 'chi', label: 'Chi', color: 'var(--series-2)' }] }));
  }

  // ---------- Tài chính ----------
  function finance(c) {
    if (!D.canSeeMargin()) return `<div class="card">${D.empty('Chỉ tài khoản được cấp quyền Xem lợi nhuận mới xem được mục này', 'Thu chi xem ở Kế toán > Báo cáo dòng tiền.')}</div>`;
    // GY_1226_858: xem riêng TK hoặc TPT. Chi phí, hao hụt dùng chung hai công ty nên chỉ tính ở Tất cả
    const dv = D.filter('tc-dv', { dv: '' }).dv;
    const data = { orders: dv ? S.orders.filter(o => D.dvOf(o) === dv) : S.orders, moves: S.moves, payments: S.payments, commissions: S.commissions };
    const p = D.pnlOf(data, c.from, c.to);
    const chonDv = `<div class="seg tc-dv" role="group" aria-label="Công ty">${[['', 'Tất cả'], ['TK', 'TK'], ['TPT', 'TPT']].map(([k, t]) => `<button type="button" data-tcdv="${k}" aria-pressed="${dv === k}">${t}</button>`).join('')}</div>`;
    if (dv) return `${chonDv}<div class="kpis k6">${kpi('Doanh thu thuần', money(p.revenue), `${p.orders} đơn`)}${kpi('Giá vốn', money(p.cogs), D.pct(p.cogs, p.revenue) + ' doanh thu')}${kpi('Lãi gộp', money(p.gross), `biên ${D.pct(p.gross, p.revenue)}`, 'hero')}${kpi('Chi hoa hồng', money(p.commission), D.pct(p.commission, p.revenue) + ' doanh thu')}</div><p class="small muted">Chi phí hoạt động và hao hụt dùng chung hai công ty, xem ở mục Tất cả.</p>`;
    const t = new Date();
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1); const f = D.ymd(d), e = D.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); return { label: `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`, r: D.pnlOf(data, f, e) }; }).filter(x => x.r.revenue || x.r.opex || x.r.net);
    const exp = Object.entries(p.expenses).map(([k, v]) => ({ name: D.CAT.chi[k] || k, value: v, sub: D.pct(v, p.opex), color: 'var(--series-2)' })).sort((a, b) => b.value - a.value);
    return `${chonDv}<div class="kpis k6">
        ${kpi('Doanh thu thuần', money(p.revenue), `${p.orders} đơn`)}
        ${kpi('Lãi gộp', money(p.gross), `biên ${D.pct(p.gross, p.revenue)}`)}
        ${kpi('Chi phí hoạt động', money(p.opex), D.pct(p.opex, p.revenue) + ' doanh thu')}
        ${kpi('Hao hụt, xuất khác', money(p.outCost - p.countDiff), 'hàng hỏng, quà tặng, kiểm kê')}
        ${kpi(p.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng', money(p.net), `biên ${D.pct(p.net, p.revenue)}`, p.net >= 0 ? 'hero' : 'lossk')}
        ${kpi('Chi hoa hồng', money(p.commission), D.pct(p.commission, p.revenue) + ' doanh thu')}
      </div>
      ${card('Lãi gộp và lợi nhuận ròng theo tháng', '<div id="ch1"></div>', { link: '#/lai-lo', linkText: 'Báo cáo lời lỗ' })}
      <div class="grid g2" style="margin-top:16px">
        ${card('Chi phí theo nhóm', D.chart.hbars(exp, { empty: 'Chưa có chi phí trong kỳ' }), { link: '#/chi-phi' })}
        ${card('Từ doanh thu đến lợi nhuận', D.chart.hbars([
          { name: 'Doanh thu thuần', value: p.revenue }, { name: 'Giá vốn', value: p.cogs, color: 'var(--series-2)' }, { name: 'Lãi gộp', value: p.gross },
          { name: 'Chi phí hoạt động', value: p.opex, color: 'var(--series-2)' }, ...(p.commission ? [{ name: 'Chi phí hoa hồng', value: p.commission, color: 'var(--series-2)' }] : []),
          ...((x => (x >= 0 ? [{ name: 'Hao hụt, xuất khác (đã trừ thu khác)', value: x, color: 'var(--series-2)' }] : [{ name: 'Thu khác, thừa kiểm kê', value: -x }]))(p.outCost - p.countDiff - p.otherIncome)),
          { name: p.net >= 0 ? 'Lợi nhuận ròng' : 'Lỗ ròng', value: p.net, color: p.net >= 0 ? 'var(--series-3)' : 'var(--age-4)' }
        ]))}
      </div>` + charts(() => D.chart.bars($('#ch1'), { data: months.map(m => ({ label: m.label, values: { gp: m.r.gross, net: m.r.net }, extra: `Doanh thu ${D.money(m.r.revenue)}` })), series: [{ key: 'gp', label: 'Lãi gộp', color: 'var(--series-1)' }, { key: 'net', label: 'Lợi nhuận ròng', color: 'var(--series-3)' }] }));
  }

  // Vẽ biểu đồ sau khi HTML đã gắn vào trang
  let pending = null;
  const charts = fn => { pending = fn; return ''; };
  const VIEWS = { 'tong-hop': overview, 'ban-hang': sales, 'mua-hang': purchase, kho: stock, 'cong-no': debt, 'tai-chinh': finance };

  function dashboard(v, topic) {
    if (!D.isMgr()) return D.go('ban-hang');
    const t = VIEWS[topic] ? topic : 'tong-hop';
    D.nav = t === 'tong-hop' ? 'tong-quan' : 'tong-quan/' + t;
    // Lần đầu mở: đơn thưa (dưới 30 đơn trong 30 ngày) thì xem theo tháng cả năm cho biểu đồ có ý nghĩa
    if (!S.periodPicked) {
      S.periodPicked = true;
      const r30 = D.chart.periodRange('30');
      const n30 = S.orders.filter(o => o.order_date >= r30.from && o.order_date <= r30.to && o.status !== 'huy').length;
      if (n30 < 30 && S.period === '30') {
        const rY = D.chart.periodRange('nam');
        S.period = S.orders.some(o => o.order_date >= rY.from && o.status !== 'huy') ? 'nam' : 'tat-ca';
      }
    }
    const c = ctx();
    pending = null;
    const body = VIEWS[t](c);
    v.innerHTML = `
      <div class="page-head"><div><h1>Tổng quan</h1><p class="sub">${fmtDate(c.from)} đến ${fmtDate(c.to)}${t === 'ban-hang' || t === 'tong-hop' ? ' · doanh số tính đơn đã xác nhận (không gồm báo giá, đơn huỷ)' : ''}</p></div>
        <div class="seg dash-per-seg" role="group" aria-label="Khoảng thời gian">${D.PERIODS.map(([k, x]) => `<button type="button" data-p="${k}" aria-pressed="${S.period === k}">${x}</button>`).join('')}</div>
        <select class="mt-sel dash-per-sel" data-dper aria-label="Khoảng thời gian">${D.PERIODS.map(([k, x]) => `<option value="${k}" ${S.period === k ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <nav class="topics" aria-label="Chủ đề">${TOPICS.map(([k, x]) => `<a href="#/tong-quan/${k}" aria-current="${k === t ? 'page' : 'false'}">${x}</a>`).join('')}</nav>
      <div class="dash">${body}</div>`;
    if (pending) pending();
    $$('[data-tcdv]', v).forEach(b => { b.onclick = () => { D.filter('tc-dv', { dv: '' }).dv = b.dataset.tcdv; dashboard(v, t); }; });
    $$('[data-p]', v).forEach(b => { b.onclick = () => { S.period = b.dataset.p; S.periodPicked = true; dashboard(v, t); }; });
    /* Bản 9.1: điện thoại chọn kỳ bằng ô thả xuống như Trang chủ */
    const dp = $('[data-dper]', v); if (dp) dp.onchange = () => { S.period = dp.value; S.periodPicked = true; dashboard(v, t); $('[data-dper]', v)?.focus(); };
  }

  D.routes['tong-quan'] = (v, [topic]) => dashboard(v, topic);
})();
