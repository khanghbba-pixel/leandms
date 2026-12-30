// Bản 9.0: Đội bán hàng và Giao doanh số (supabase/11-ke-hoach-ban-hang.sql: sales_teams, sales_team_members, sales_goals)
// Giao doanh số: mỗi kỳ (năm, quý, tháng, tuần) là 1 dòng chỉ tiêu; chỉ tiêu năm chia xuống quý / tháng / tuần thành dòng con (parent_id).
// Thực đạt tính như Trang chủ và KPI lương: đơn bán đã chốt (đã xác nhận, đang giao, hoàn tất) theo ngày đơn, không tính phí ship.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  const PER = { nam: 'Năm', quy: 'Quý', thang: 'Tháng', tuan: 'Tuần' };
  const LV = ['nam', 'quy', 'thang', 'tuan'];
  const SCOPE = { cong_ty: 'Công ty', nhom: 'Đội', nhan_vien: 'Nhân viên' };
  // Bản 1.1.7 (GY-1226-007): nhóm khách của chỉ tiêu. Khách thuộc nhóm theo mã nhóm khách: DL... là Đại lý, DA... là Dự án
  const SEG = { dai_ly: 'Đại lý', du_an: 'Dự án' };
  const custSeg = c => { const g = String(c?.cust_group || '').trim().toUpperCase(); return g.startsWith('DL') ? 'dai_ly' : g.startsWith('DA') ? 'du_an' : ''; };
  D.custSeg = custSeg;
  const DIM = { tong: 'Tổng doanh số', brand: 'Theo brand', categ: 'Theo danh mục sản phẩm', product: 'Theo sản phẩm', tinh: 'Theo tỉnh / thành', khach: 'Theo khách hàng' };

  // ---------- Ngày ----------
  const dt = s => new Date(s + 'T12:00:00');
  const addDays = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return D.ymd(d); };
  const days = (a, b) => Math.round((dt(b) - dt(a)) / 864e5) + 1;
  const pad = n => String(n).padStart(2, '0');
  const monthEnd = (y, m) => D.ymd(new Date(y, m, 0, 12));
  const isoWeek = s => { const d = dt(s); const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const wd = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - wd); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y0) / 864e5 + 1) / 7); };
  const dm = s => `${Number(s.slice(8, 10))}/${Number(s.slice(5, 7))}`;
  const perLabel = g => {
    const y = g.date_from.slice(0, 4), m = Number(g.date_from.slice(5, 7));
    if (g.period_type === 'nam') return 'Năm ' + y;
    if (g.period_type === 'quy') return `Quý ${Math.floor((m - 1) / 3) + 1}/${y}`;
    if (g.period_type === 'thang') return `Tháng ${m}/${y}`;
    return `Tuần ${isoWeek(g.date_from)} · ${dm(g.date_from)}-${dm(g.date_to)}`;
  };
  // Các kỳ con cấp `lv` nằm trong [from, to] (tuần bắt đầu thứ Hai, cắt theo kỳ cha)
  const periodsIn = (lv, from, to) => {
    const out = [];
    if (lv === 'tuan') {
      let s = from; const wd = dt(s).getDay() || 7;
      let e = addDays(s, 7 - wd);
      while (s <= to) { out.push([s, e < to ? e : to]); s = addDays(e, 1); e = addDays(s, 6); }
      return out;
    }
    const step = lv === 'quy' ? 3 : lv === 'thang' ? 1 : 12;
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
    m = lv === 'quy' ? Math.floor((m - 1) / 3) * 3 + 1 : lv === 'nam' ? 1 : m;
    for (;;) {
      const s = `${y}-${pad(m)}-01`; if (s > to) break;
      let em = m + step - 1, ey = y; while (em > 12) { em -= 12; ey += 1; }
      const e = monthEnd(ey, em);
      if (e >= from) out.push([s < from ? from : s, e > to ? to : e]);
      m += step; while (m > 12) { m -= 12; y += 1; }
    }
    return out;
  };
  const periodOf = (lv, d) => periodsIn(lv, lv === 'tuan' ? addDays(d, -6) : d.slice(0, 4) + '-01-01', d.slice(0, 4) + '-12-31').find(([a, b]) => a <= d && d <= b);

  // ---------- Đội ----------
  const teamOf = pid => (S.sales_team_members || []).find(m => m.profile_id === pid)?.team_id || null;
  const membersOf = tid => (S.sales_team_members || []).filter(m => m.team_id === tid).map(m => m.profile_id);
  const teamName = id => (S.sales_teams || []).find(t => t.id === id)?.name || 'Đội đã xoá';

  // ---------- Thực đạt ----------
  const goodsAmt = o => Number(o.total || 0) - Number(o.shipping_fee || 0);
  const counted = () => D.DOCS.order.counted;
  const prodOf = id => S.products.find(p => p.id === id);
  const custOf = id => S.customers.find(c => c.id === id);
  D.custSeg = custSeg;
  // Đơn thuộc phạm vi (công ty / đội / nhân viên) trong khoảng ngày. Bản 1.1.82: chỉ tiêu công ty tính riêng CTY TK hoặc CTY TPT
  const ordersFor = (g, from, to) => {
    const team = g.scope === 'nhom' ? new Set(membersOf(g.team_id)) : null;
    return S.orders.filter(o => counted().includes(o.status) && o.order_date >= from && o.order_date <= to
      && (g.scope === 'cong_ty' ? g.dim === 'khach' || D.dvOf(o) === D.dvOf(g) : (g.scope === 'nhom' ? team.has(D.salesOf(o)) : D.salesOf(o) === g.profile_id)));
  };
  const lineHit = g => i => { const p = prodOf(i.product_id); return g.dim === 'product' ? i.product_id === g.product_id : g.dim === 'brand' ? p?.brand_id === g.brand_id : !!(p && D.inCateg(p, g.categ_id)); };
  // { rev, qty, orders, newc } của 1 chỉ tiêu trên khoảng ngày (mặc định đúng kỳ của nó)
  const actualOf = (g, from = g.date_from, to = g.date_to) => {
    let os = ordersFor(g, from, to);
    if (g.cust_seg) os = os.filter(o => custSeg(custOf(o.partner_id)) === g.cust_seg);
    let rev = 0, qty = 0;
    if (['brand', 'categ', 'product'].includes(g.dim)) {
      const hit = lineHit(g);
      os = os.filter(o => (o.items || []).some(hit));
      os.forEach(o => (o.items || []).filter(hit).forEach(i => { rev += D.lineAmt(i); qty += Number(i.qty || 0); }));
    } else {
      if (g.dim === 'tinh') os = os.filter(o => custOf(o.partner_id)?.province === g.province);
      if (g.dim === 'khach') os = os.filter(o => o.partner_id === g.customer_id);
      rev = sum(os, goodsAmt); qty = sum(os.flatMap(o => o.items || []), i => Number(i.qty || 0));
    }
    const who = g.scope === 'cong_ty' ? null : new Set(g.scope === 'nhom' ? membersOf(g.team_id) : [g.profile_id]);
    const newc = (S.customers || []).filter(c => { const d = String(c.created_at || '').slice(0, 10); return d >= from && d <= to && (who ? who.has(c.salesperson_id || c.created_by) : D.dvOf(c) === D.dvOf(g)); }).length;
    return { rev, qty, orders: os.length, newc };
  };

  // ---------- Tên chỉ tiêu ----------
  const whoText = g => (g.scope === 'cong_ty' ? 'CTY ' + D.dvOf(g.dim === 'khach' ? custOf(g.customer_id) : g) : g.scope === 'nhom' ? 'Đội ' + teamName(g.team_id) : D.nameOf(g.profile_id));
  const dimText = g => (g.cust_seg && SEG[g.cust_seg] ? `Nhóm ${SEG[g.cust_seg]}: ` : '') + dimText0(g);
  const dimText0 = g => {
    if (g.dim === 'tong') return 'Tổng doanh số';
    if (g.dim === 'brand') return 'Brand ' + ((S.brands || []).find(b => b.id === g.brand_id)?.name || '?');
    if (g.dim === 'categ') return 'Danh mục ' + (g.categ_id ? D.categFull(g.categ_id) : '?');
    if (g.dim === 'product') return 'Sản phẩm ' + (prodOf(g.product_id)?.name || '?');
    if (g.dim === 'tinh') return 'Tỉnh ' + g.province;
    return 'Khách ' + (custOf(g.customer_id)?.name || '?');
  };
  const pctOf = (a, t) => (t > 0 ? Math.round(a / t * 100) : null);
  const tone = (p, g) => { if (p == null) return ''; const t = D.today(); if (p >= 100) return 'ok'; if (g && g.date_to < t) return 'bad'; if (g && g.date_from <= t) { const exp = Math.min(100, days(g.date_from, t) / days(g.date_from, g.date_to) * 100); return p + 10 < exp ? 'warn' : ''; } return ''; };
  const bar = (p, cls) => `<span class="sp-bar ${cls}" role="img" aria-label="Đạt ${p == null ? 'chưa có chỉ tiêu' : p + '%'}"><i style="width:${Math.min(100, p || 0)}%"></i></span>`;
  // Nhân viên chỉ thấy chỉ tiêu công ty, đội mình, của mình
  const canSee = g => D.isMgr() || g.scope === 'cong_ty' || (g.scope === 'nhom' && (teamOf(S.me.id) === g.team_id || (S.sales_teams || []).find(t => t.id === g.team_id)?.leader_id === S.me.id)) || (g.scope === 'nhan_vien' && g.profile_id === S.me.id);

  // ================= Giao doanh số =================
  function goals(v) {
    D.nav = 'giao-doanh-so';
    const st = D.filter('sp-goals', { y: D.today().slice(0, 4), sc: '', open: null });
    const all = (S.sales_goals || []).filter(canSee);
    const years = [...new Set([...all.map(g => g.date_from.slice(0, 4)), String(Number(D.today().slice(0, 4)) - 1), D.today().slice(0, 4), String(Number(D.today().slice(0, 4)) + 1), String(Number(D.today().slice(0, 4)) + 2)])].sort();
    if (st.sc === 'cong_ty') st.sc = '';
    const [sc0, scDv] = String(st.sc).split(':');
    const inY = all.filter(g => g.date_from.slice(0, 4) === st.y && (!st.sc || (g.scope === sc0 && (!scDv || D.dvOf(g) === scDv))));
    const ids = new Set(inY.map(g => g.id));
    const kids = id => inY.filter(g => g.parent_id === id).sort((a, b) => a.date_from.localeCompare(b.date_from));
    const roots = inY.filter(g => !g.parent_id || !ids.has(g.parent_id)).sort((a, b) => LV.indexOf(a.period_type) - LV.indexOf(b.period_type) || Object.keys(SCOPE).indexOf(a.scope) - Object.keys(SCOPE).indexOf(b.scope) || whoText(a).localeCompare(whoText(b), 'vi') || a.date_from.localeCompare(b.date_from));
    if (!st.open) st.open = roots.filter(g => g.period_type === 'nam').map(g => g.id);
    const open = new Set(st.open);
    const t = D.today();
    const row = (g, depth) => {
      const a = actualOf(g), p = pctOf(a.rev, Number(g.revenue_target)), ch = kids(g.id), isOpen = open.has(g.id), cur = g.date_from <= t && t <= g.date_to;
      const extra = [g.qty_target ? `SL ${num(a.qty)} / ${num(g.qty_target)}` : '', g.orders_target ? `${num(a.orders)} / ${num(g.orders_target)} đơn` : '', g.new_customers ? `${num(a.newc)} / ${num(g.new_customers)} khách mới` : ''].filter(Boolean).join(' · ');
      const wkSug = g.period_type === 'thang' && Number(g.revenue_target) > 0 ? `Gợi ý chia tuần: ≈ ${D.short(Number(g.revenue_target) / Math.max(1, Math.round(days(g.date_from, g.date_to) / 7)))}/tuần` : '';
      const qSum = g.period_type === 'nam' && ch.length && ch[0].period_type === 'thang'
        ? [1, 2, 3, 4].map(q => { const ms = ch.filter(m => Math.floor((Number(m.date_from.slice(5, 7)) - 1) / 3) + 1 === q); return ms.length ? `Q${q}: ${D.short(sum(ms, x => Number(x.revenue_target)))}` : ''; }).filter(Boolean).join(' · ')
        : '';
      return `<div class="sp-row ${cur ? 'cur' : ''}" style="--d:${depth}" data-id="${g.id}">
        <div class="sp-name">${ch.length ? `<button type="button" class="sp-tg" data-tg="${g.id}" aria-expanded="${isOpen}" aria-label="${isOpen ? 'Thu gọn' : 'Mở'} ${esc(perLabel(g))}">${isOpen ? '▾' : '▸'}</button>` : '<span class="sp-tg0"></span>'}
          <div><b>${esc(perLabel(g))}</b>${cur ? ' <span class="sp-now">Kỳ này</span>' : ''}${depth === 0 || g.period_type === 'nam' ? `<div class="small">${esc(whoText(g))} · ${esc(dimText(g))}</div>` : ''}${extra ? `<div class="small muted">${esc(extra)}</div>` : ''}${qSum ? `<div class="small muted">Tổng hợp quý: ${esc(qSum)}</div>` : ''}${wkSug ? `<div class="small muted">${esc(wkSug)}</div>` : ''}${ch.length && !isOpen ? `<div class="small muted">${num(ch.length)} ${PER[ch[0].period_type].toLowerCase()}</div>` : ''}</div></div>
        <div class="sp-num"><span class="sp-l">Chỉ tiêu</span><b>${money(g.revenue_target)}</b></div>
        <div class="sp-num"><span class="sp-l">Thực đạt</span><b>${money(a.rev)}</b></div>
        <div class="sp-pct ${tone(p, g)}">${bar(p, tone(p, g))}<b>${p == null ? '-' : p + '%'}</b></div>
        ${D.isMgr() ? `<div class="sp-act"><button type="button" class="btn sm" data-split="${g.id}" ${g.period_type === 'tuan' ? 'hidden' : ''}>Chia xuống</button><button type="button" class="btn sm" data-edit="${g.id}">Sửa</button></div>` : ''}
      </div>${isOpen ? ch.map(c => row(c, depth + 1)).join('') : ''}`;
    };
    // Tóm tắt: chỉ tiêu năm của công ty (nếu có) và tháng này
    const dvs = scDv ? [scDv] : ['TPT', 'TK'];
    const coY = dvs.map(dv => inY.find(g => g.scope === 'cong_ty' && g.dim === 'tong' && g.period_type === 'nam' && D.dvOf(g) === dv)).filter(Boolean);
    const coM = dvs.map(dv => all.find(g => g.scope === 'cong_ty' && g.dim === 'tong' && g.period_type === 'thang' && g.date_from <= t && t <= g.date_to && D.dvOf(g) === dv)).filter(Boolean);
    const myM = all.find(g => g.scope === 'nhan_vien' && g.profile_id === S.me.id && g.dim === 'tong' && g.period_type === 'thang' && g.date_from <= t && t <= g.date_to);
    const kpi = (k, g) => { if (!g) return ''; const a = actualOf(g), p = pctOf(a.rev, Number(g.revenue_target)); return `<div class="kpi"><div class="k">${k}</div><div class="v">${p == null ? '-' : p + '%'}</div><div class="d">${D.short(a.rev)} / ${D.short(g.revenue_target)}${Number(g.revenue_target) > a.rev ? ` · còn thiếu ${D.short(Number(g.revenue_target) - a.rev)}` : ''}</div>${bar(p, tone(p, g))}</div>`; };
    const kp = [...coY.map(g => kpi(`CTY ${D.dvOf(g)}, năm ${st.y}`, g)), ...coM.map(g => kpi(`CTY ${D.dvOf(g)}, tháng này`, g)), kpi('Của tôi, tháng này', myM)].join('');
    v.innerHTML = `<div class="page-head"><div><h1>Giao doanh số</h1><p class="sub">Giao chỉ tiêu năm cho công ty, đội hoặc từng nhân viên, rồi chia xuống quý, tháng, tuần. Thực đạt tính theo đơn bán đã chốt, không tính phí ship. Chỉ tiêu tháng tổng của nhân viên tự chép sang trang KPI lương nếu tháng đó chưa chốt lương.</p></div>
        ${D.isMgr() ? '<div class="acts"><button type="button" class="btn primary" data-nhanh>Giao nhanh cả đội</button><button type="button" class="btn" data-new>+ Giao chỉ tiêu chi tiết</button></div>' : ''}</div>
      ${kp ? `<div class="kpis sp-kpis">${kp}</div>` : ''}
      <div class="sp-bar-top sp-bar-gon">
        <div class="seg" role="group" aria-label="Xem theo">${[['', 'Tất cả'], ['cong_ty:TPT', 'TPT'], ['cong_ty:TK', 'TK'], ['nhom', SCOPE.nhom], ['nhan_vien', SCOPE.nhan_vien]].map(([k, l]) => `<button type="button" data-sc="${k}" aria-pressed="${st.sc === k}">${l}</button>`).join('')}</div>
        <label class="sp-y sp-y-row"><span class="small">Năm</span><select data-y aria-label="Chọn năm">${years.map(y => `<option ${y === st.y ? 'selected' : ''}>${y}</option>`).join('')}</select></label></div>
      <div class="card sp-list ${D.isMgr() ? 'mgr' : ''}">${roots.length ? `<div class="sp-head" aria-hidden="true"><span>Kỳ</span><span>Chỉ tiêu</span><span>Thực đạt</span><span>Đạt</span>${D.isMgr() ? '<span></span>' : ''}</div>${roots.map(g => row(g, 0)).join('')}`
        : `<div class="empty">Năm ${esc(st.y)} chưa có chỉ tiêu${st.sc ? ' cho ' + (scDv ? 'CTY ' + scDv : SCOPE[sc0].toLowerCase()) : ''}.${D.isMgr() ? ' Bấm "+ Giao chỉ tiêu" để bắt đầu.' : ''}</div>`}</div>`;
    $('[data-y]', v).onchange = e => { st.y = e.target.value; st.open = null; goals(v); };
    $$('[data-sc]', v).forEach(b => { b.onclick = () => { st.sc = b.dataset.sc; goals(v); }; });
    $$('[data-tg]', v).forEach(b => { b.onclick = () => { const id = Number(b.dataset.tg); st.open = open.has(id) ? st.open.filter(x => x !== id) : [...st.open, id]; goals(v); }; });
    const nb = $('[data-new]', v); if (nb) nb.onclick = () => goalSheet(null, { y: st.y });
    $('[data-nhanh]', v)?.addEventListener('click', () => giaoNhanh('thang'));
    $$('[data-edit]', v).forEach(b => { b.onclick = () => goalSheet(S.sales_goals.find(g => g.id === Number(b.dataset.edit))); });
    $$('[data-split]', v).forEach(b => { b.onclick = () => splitSheet(S.sales_goals.find(g => g.id === Number(b.dataset.split))); });
  }

  // GY_1226_1040: giao nhanh cả đội: chọn kỳ, mỗi người một ô, có số kỳ trước và nút tăng 10%, lưu một lần
  function giaoNhanh(ky) {
    const t = D.today(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)), q = Math.floor((m - 1) / 3);
    const moc = (yy, mm) => new Date(yy, mm - 1, 1, 12);
    const khung = { thang: [moc(y, m), 1], sau: [moc(y, m + 1), 1], quy: [moc(y, q * 3 + 1), 3], nam: [moc(y, 1), 12] };
    const dau = ([d0, n], lui = 0) => { const d = moc(d0.getFullYear(), d0.getMonth() + 1 - lui * n); return [D.ymd(d), monthEnd(d.getFullYear(), d.getMonth() + n)]; };
    const [a, b] = dau(khung[ky]), [a0, b0] = dau(khung[ky], 1), pt = ky === 'nam' ? 'nam' : ky === 'quy' ? 'quy' : 'thang';
    const ds = [...['TK', 'TPT'].map(dv => ({ ten: 'CTY ' + dv, scope: 'cong_ty', don_vi: dv, profile_id: null })),
      ...S.profiles.filter(p => p.active && p.role !== 'admin').map(p => ({ ten: p.full_name, scope: 'nhan_vien', don_vi: '', profile_id: p.id }))]
      .map(x => {
        const g = (S.sales_goals || []).find(z => !z.cust_seg && z.dim === 'tong' && z.scope === x.scope && z.period_type === pt && z.date_from === a && (x.scope === 'cong_ty' ? D.dvOf(z) === x.don_vi : z.profile_id === x.profile_id));
        return { ...x, g, cu: actualOf({ ...x, dim: 'tong' }, a0, b0).rev };
      });
    D.sheet({
      title: 'Giao nhanh cả đội', sub: `${perLabel({ date_from: a, date_to: b, period_type: pt })}. Ô để trống thì không giao.`, submit: 'Lưu chỉ tiêu',
      body: `<div class="lk-nhom"><div>${[['thang', 'Tháng này'], ['sau', 'Tháng sau'], ['quy', 'Quý này'], ['nam', 'Cả năm']].map(([k, ten]) => `<button type="button" data-ky="${k}" aria-pressed="${k === ky}">${ten}</button>`).join('')}</div></div>
        <div class="gn-ds">${ds.map((x, i) => `<div class="gn-hang"><span><b>${esc(x.ten)}</b><small>Kỳ trước đạt ${D.short(x.cu)}</small></span>
          <input name="g${i}" class="money" inputmode="numeric" value="${x.g ? D.fmtMoneyInput(x.g.revenue_target) : ''}" placeholder="Chỉ tiêu" aria-label="Chỉ tiêu ${esc(x.ten)}">
          <button type="button" class="btn sm" data-tang="${i}" ${x.cu > 0 ? '' : 'disabled'}>+10%</button></div>`).join('')}</div>
        <p class="gn-tong" aria-live="polite"></p>`,
      onOpen: f => {
        const tong = () => { $('.gn-tong', f).textContent = `Tổng giao cho nhân viên: ${money(ds.reduce((s2, x, i) => s2 + (x.scope === 'nhan_vien' ? D.parseMoney(f['g' + i].value) : 0), 0))}`; };
        $$('[data-ky]', f).forEach(k => { k.onclick = () => { $('#modal').innerHTML = ''; giaoNhanh(k.dataset.ky); }; });
        $$('[data-tang]', f).forEach(n => { n.onclick = () => { f['g' + n.dataset.tang].value = D.fmtMoneyInput(Math.ceil(ds[+n.dataset.tang].cu * 1.1 / 1e5) * 1e5); tong(); }; });
        f.addEventListener('input', tong); D.moneyBlur(f); tong();
      },
      onSubmit: async f => {
        const doi = ds.map((x, i) => ({ x, so: D.parseMoney(f['g' + i].value) })).filter(({ x, so }) => so > 0 && so !== Number(x.g?.revenue_target || 0));
        if (!doi.length) { D.toast('Chưa nhập số mới nào', 'bad'); return false; }
        const ok = await D.attempt(async () => {
          for (const { x, so } of doi) await D.Store.saveRow('sales_goals', x.g ? { id: x.g.id, revenue_target: so }
            : { period_type: pt, date_from: a, date_to: b, scope: x.scope, don_vi: x.don_vi, team_id: null, profile_id: x.profile_id, dim: 'tong', brand_id: null, categ_id: null, product_id: null, province: '', customer_id: null, revenue_target: so, qty_target: null, orders_target: null, new_customers: null, note: '' });
          return true;
        }, `Đã giao ${num(doi.length)} chỉ tiêu`);
        if (ok) { const st = D.filter('sp-goals', {}); st.y = a.slice(0, 4); st.open = null; await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  // Bảng trượt: tạo / sửa 1 chỉ tiêu
  function goalSheet(g, { y, pre } = {}) {
    // Bản 1.1.16: máy chủ chưa chạy SQL 19 thì chưa chia được theo nhóm Đại lý / Dự án: ẩn ô Nhóm khách, giao cho Mọi khách
    if (D.cap19 === undefined && D.Store.hasCol) { D.Store.hasCol('sales_goals', 'cust_seg').then(v => { D.cap19 = v; goalSheet(g, { y, pre }); }).catch(() => { D.cap19 = true; goalSheet(g, { y, pre }); }); return; }
    if (D.cap19 === false && pre?.cust_seg) { pre = { ...pre, cust_seg: '' }; D.toast('Máy chủ chưa cập nhật nhóm Đại lý / Dự án (SQL 19): kế hoạch này giao cho Mọi khách', 'bad'); }
    const isNew = !g, child = g && g.parent_id;
    const r = g || { period_type: 'nam', scope: 'cong_ty', dim: 'tong', date_from: (y || D.today().slice(0, 4)) + '-01-01', province: '', cust_seg: '', ...(pre || {}) };
    const y0 = r.date_from.slice(0, 4), m0 = Number(r.date_from.slice(5, 7));
    const sel = (name, opts, v, dis) => `<select name="${name}" ${dis ? 'disabled' : ''}>${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const m2o = (key, label, rel, val) => `<label class="field" data-show="${key}"><span>${label}</span><input type="hidden" name="${key}" value="${esc(val ?? '')}" data-rel="${rel}"><input class="m2o-txt" data-m2o-for="${key}" aria-label="${esc(label)}"></label>`;
    const lock = !isNew;
    const body = `<div class="sp-form">
      <div class="g2f">
        <label class="field"><span>Kỳ</span>${sel('period_type', [['nam', 'Năm'], ['quy', 'Quý'], ['thang', 'Tháng'], ...(r.period_type === 'tuan' ? [['tuan', 'Tuần']] : [])], r.period_type, lock)}</label>
        <label class="field"><span>Năm</span><input name="year" inputmode="numeric" value="${esc(y0)}" ${lock ? 'disabled' : ''}></label>
        <label class="field" data-show="q"><span>Quý</span>${sel('q', [1, 2, 3, 4].map(q => [q, 'Quý ' + q]), Math.floor((m0 - 1) / 3) + 1, lock)}</label>
        <label class="field" data-show="m"><span>Tháng</span>${sel('m', Array.from({ length: 12 }, (_, i) => [i + 1, 'Tháng ' + (i + 1)]), m0, lock)}</label>
      </div>
      ${lock ? `<p class="small muted">${esc(perLabel(r))}${child ? ', là kỳ con nên không đổi kỳ, đối tượng, chiều' : ''}. Muốn đổi kỳ thì xoá rồi giao lại.</p>` : ''}
      <div class="g2f">
        <label class="field"><span>Giao cho</span>${sel('scope', Object.entries(SCOPE), r.scope, child)}</label>
        <label class="field" data-show="dv"><span>Công ty nào</span>${sel('don_vi', [['TK', 'TK (Thành Khang)'], ['TPT', 'TPT (Trường Phú Thành)']], D.dvOf(r), child)}</label>
        ${m2o('team_id', 'Đội', 'sales_teams', r.team_id)}${m2o('profile_id', 'Nhân viên', 'profiles', r.profile_id)}
      </div>
      <div class="g2f">
        <label class="field"><span>Chỉ tiêu cho</span>${sel('dim', Object.entries(DIM), r.dim, child)}</label>
        <label class="field" data-show="seg" ${D.cap19 === false ? 'hidden' : ''}><span>Nhóm khách</span>${sel('cust_seg', [['', 'Mọi khách'], ['dai_ly', 'Đại lý (DLA, DLB, DLC...)'], ['du_an', 'Dự án (DA1, DA2, DA3...)']], r.cust_seg || '', child)}</label>
        ${m2o('brand_id', 'Brand', 'brands', r.brand_id)}${m2o('categ_id', 'Danh mục sản phẩm', 'product_categories', r.categ_id)}${m2o('product_id', 'Sản phẩm', 'products', r.product_id)}${m2o('province', 'Tỉnh / thành', 'provinces', r.province)}${m2o('customer_id', 'Khách hàng', 'customers', r.customer_id)}
      </div>
      <div class="g2f">
        <label class="field"><span>Doanh số (đ)</span><input name="revenue_target" class="money" inputmode="numeric" value="${D.fmtMoneyInput(r.revenue_target || 0)}"></label>
        <label class="field"><span>Số lượng bán</span><input name="qty_target" inputmode="decimal" value="${r.qty_target ?? ''}" placeholder="Không bắt buộc"></label>
        <label class="field"><span>Số đơn</span><input name="orders_target" inputmode="numeric" value="${r.orders_target ?? ''}" placeholder="Không bắt buộc"></label>
        <label class="field"><span>Khách mới</span><input name="new_customers" inputmode="numeric" value="${r.new_customers ?? ''}" placeholder="Không bắt buộc"></label>
      </div>
      <label class="field"><span>Ghi chú</span><input name="note" value="${esc(r.note || '')}"></label></div>`;
    D.sheet({
      title: isNew ? 'Giao chỉ tiêu' : 'Sửa chỉ tiêu', wide: true,
      sub: isNew ? 'Giao chỉ tiêu năm trước, sau đó bấm "Chia xuống" để sinh quý, tháng, tuần.' : esc(`${whoText(r)} · ${dimText(r)}`),
      body,
      danger: isNew ? null : { label: 'Xoá', run: async () => { const n = (S.sales_goals || []).filter(x => x.parent_id === g.id).length; if (!(await D.confirm('Xoá chỉ tiêu?', `Xoá ${perLabel(g)}${n ? ' và các kỳ con bên dưới' : ''}. Không lấy lại được.`, 'Xoá'))) return false; const ok = await D.attempt(() => D.Store.deleteRow('sales_goals', g.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.route(); } return ok; } },
      onOpen: f => {
        $$('[data-m2o-for]', f).forEach(t => { const h = f[t.dataset.m2oFor]; D.m2oField(t, h, { rel: h.dataset.rel, noCreate: true }); });
        const sync = () => {
          const pt = f.period_type.value, sc = f.scope.value, dim = f.dim.value;
          const show = { q: pt === 'quy', m: pt === 'thang', dv: sc === 'cong_ty', team_id: sc === 'nhom', profile_id: sc === 'nhan_vien', brand_id: dim === 'brand', categ_id: dim === 'categ', product_id: dim === 'product', province: dim === 'tinh', customer_id: dim === 'khach', seg: dim !== 'khach' };
          if (D.cap19 === false) show.seg = false;   // bản 1.1.16: chưa chạy SQL 19 thì không chia nhóm khách
          $$('[data-show]', f).forEach(el => { el.hidden = !show[el.dataset.show]; });
          if (child || lock) { ['team_id', 'profile_id', 'brand_id', 'categ_id', 'product_id', 'province', 'customer_id'].forEach(k => { const t = $(`[data-m2o-for="${k}"]`, f); if (t) t.disabled = !!child; }); }
        };
        ['period_type', 'scope', 'dim'].forEach(k => f[k].addEventListener('change', sync)); sync();
        D.moneyBlur(f);
      },
      onSubmit: async f => {
        const row = { id: g?.id, note: f.note.value.trim(), revenue_target: D.parseMoney(f.revenue_target.value),
          qty_target: f.qty_target.value.trim() ? D.parseQty(f.qty_target.value) : null, orders_target: f.orders_target.value.trim() ? Number(f.orders_target.value) : null, new_customers: f.new_customers.value.trim() ? Number(f.new_customers.value) : null };
        if (isNew) {
          const yr = Number(f.year.value); if (!(yr >= 2000 && yr <= 2100)) { D.toast('Năm không hợp lệ', 'bad'); return false; }
          const pt = f.period_type.value;
          const [a, b] = pt === 'nam' ? [`${yr}-01-01`, `${yr}-12-31`] : pt === 'quy' ? [`${yr}-${pad((Number(f.q.value) - 1) * 3 + 1)}-01`, monthEnd(yr, Number(f.q.value) * 3)] : [`${yr}-${pad(f.m.value)}-01`, monthEnd(yr, Number(f.m.value))];
          Object.assign(row, { period_type: pt, date_from: a, date_to: b });
        }
        if (!child) {
          const sc = f.scope.value, dim = f.dim.value, v = k => f[k].value || null;
          Object.assign(row, { don_vi: sc === 'cong_ty' ? f.don_vi.value : '', scope: sc, team_id: sc === 'nhom' ? Number(v('team_id')) || null : null, profile_id: sc === 'nhan_vien' ? v('profile_id') : null,
            dim, brand_id: dim === 'brand' ? Number(v('brand_id')) || null : null, categ_id: dim === 'categ' ? Number(v('categ_id')) || null : null, product_id: dim === 'product' ? Number(v('product_id')) || null : null,
            province: dim === 'tinh' ? f.province.value : '', customer_id: dim === 'khach' ? Number(v('customer_id')) || null : null });
          // Chỉ gửi nhóm khách khi có chọn (hoặc đang sửa chỉ tiêu đã có nhóm), để máy chủ chưa chạy SQL 19 vẫn giao chỉ tiêu thường được
          const seg = dim === 'khach' ? '' : f.cust_seg.value;
          if (seg || g?.cust_seg) row.cust_seg = seg;
          if (sc === 'nhom' && !row.team_id) { D.toast('Chọn đội', 'bad'); return false; }
          if (sc === 'nhan_vien' && !row.profile_id) { D.toast('Chọn nhân viên', 'bad'); return false; }
          if (dim !== 'tong' && !row[{ brand: 'brand_id', categ: 'categ_id', product: 'product_id', tinh: 'province', khach: 'customer_id' }[dim]]) { D.toast('Chọn ' + DIM[dim].replace('Theo ', ''), 'bad'); return false; }
        }
        if (!(row.revenue_target > 0) && !row.qty_target && !row.orders_target && !row.new_customers) { D.toast('Nhập doanh số hoặc ít nhất 1 chỉ tiêu', 'bad'); return false; }
        if (isNew && (S.sales_goals || []).some(x => !x.parent_id && x.period_type === row.period_type && x.date_from === row.date_from && x.scope === row.scope && x.team_id === row.team_id && x.profile_id === row.profile_id && x.dim === row.dim && x.brand_id === row.brand_id && x.categ_id === row.categ_id && x.product_id === row.product_id && (x.province || '') === row.province && x.customer_id === row.customer_id && (x.cust_seg || '') === (row.cust_seg || '') && (x.scope !== 'cong_ty' || D.dvOf(x) === D.dvOf(row)))) { D.toast('Kỳ này đã giao chỉ tiêu giống vậy, bấm Sửa ở dòng đó', 'bad'); return false; }
        const ok = await D.attempt(async () => {
          await D.Store.saveRow('sales_goals', row);
          if (!isNew && row.scope === 'cong_ty' && D.dvOf(row) !== D.dvOf(g)) {
            const con = id => (S.sales_goals || []).filter(x => x.parent_id === id).flatMap(x => [x, ...con(x.id)]);
            for (const x of con(g.id)) await D.Store.saveRow('sales_goals', { ...x, don_vi: row.don_vi });
          }
        }, isNew ? 'Đã giao chỉ tiêu' : 'Đã lưu');
        if (ok) { if (isNew && !pre) { const st = D.filter('sp-goals', {}); st.y = row.date_from.slice(0, 4); st.open = null; } await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  // Bảng trượt: chia 1 chỉ tiêu xuống kỳ nhỏ hơn
  function splitSheet(g) {
    const lower = LV.slice(LV.indexOf(g.period_type) + 1);
    const exist = (S.sales_goals || []).filter(x => x.parent_id === g.id);
    D.sheet({
      title: 'Chia xuống kỳ nhỏ', sub: esc(`${perLabel(g)} · ${whoText(g)} · ${dimText(g)} · ${money(g.revenue_target)}`),
      submit: 'Chia',
      body: `<label class="field"><span>Chia thành</span><select name="lv">${lower.map(l => `<option value="${l}" ${l === (g.period_type === 'nam' ? 'thang' : lower[0]) ? 'selected' : ''}>${PER[l]}</option>`).join('')}</select></label>
        <fieldset class="field sp-how"><legend>Cách chia</legend>
          <label class="check"><input type="radio" name="how" value="deu" checked> Chia đều theo số ngày</label>
          <label class="check"><input type="radio" name="how" value="ly"> Theo tỷ lệ cùng kỳ năm trước</label>
          <label class="check"><input type="radio" name="how" value="tay"> Tự nhập % cho từng kỳ (đủ 100%)</label></fieldset>
        <div class="sp-tay" data-tay hidden></div>
        <div class="sp-prev small" data-prev></div>
        ${exist.length ? `<p class="banner warn small">${D.icon('alert')}<span>Đã có ${num(exist.length)} kỳ con. Chia lại sẽ xoá các kỳ con cũ (kể cả kỳ nhỏ hơn bên dưới) rồi tạo mới.</span></p>` : ''}`,
      onOpen: f => {
        // Tỷ trọng tự nhập: điền sẵn theo năm trước (chưa có thì theo số ngày), làm tròn 0,1%, kỳ cuối nhận phần dư cho đủ 100%
        const box = $('[data-tay]', f), tayW = () => $$('input', box).map(x => D.parseQty(x.value));
        const fill = () => {
          const { ps, w } = weights(g, f.lv.value, 'ly'), W = sum(w, x => x) || 1;
          const p = w.map(x => Math.round(x / W * 1000) / 10); p[p.length - 1] = Math.round((100 - sum(p.slice(0, -1), x => x)) * 10) / 10;
          box.innerHTML = `<div class="sp-tay-g">${ps.map(([a, b], i) => `<label><span>${esc(perLabel({ date_from: a, date_to: b, period_type: f.lv.value }))}</span><span class="sfx"><input class="money qty" inputmode="decimal" value="${D.pctTxt(p[i])}" aria-label="Tỷ trọng ${esc(perLabel({ date_from: a, date_to: b, period_type: f.lv.value }))}"><i>%</i></span></label>`).join('')}</div><p class="small sp-tay-t" data-tot></p>`;
          box.dataset.lv = f.lv.value;
        };
        const tot = () => Math.round(sum(tayW(), x => x) * 100) / 100;
        const prev = () => {
          const tay = f.how.value === 'tay'; box.hidden = !tay;
          if (tay && box.dataset.lv !== f.lv.value) fill();
          if (tay) { const t = tot(); $('[data-tot]', box).innerHTML = `Tổng: <b class="${Math.abs(t - 100) < 0.01 ? 'ok' : 'bad'}">${D.pctTxt(t)}%</b>${Math.abs(t - 100) < 0.01 ? '' : ' (cần đủ 100%)'}`; }
          if (tay && Math.abs(tot() - 100) >= 0.01) { $('[data-prev]', f).textContent = 'Điền đủ 100% để xem số chia cho từng kỳ.'; return; }
          const p = plan(g, f.lv.value, f.how.value, tay ? tayW() : null); $('[data-prev]', f).innerHTML = `${num(p.length)} ${PER[f.lv.value].toLowerCase()}: ${p.slice(0, 4).map(x => `${esc(perLabel({ ...x, period_type: f.lv.value }))} ${D.short(x.revenue_target)}`).join(', ')}${p.length > 4 ? '...' : ''}${f.how.value === 'ly' && p.fallback ? '<br>Năm trước chưa có doanh số, app chia đều theo số ngày.' : ''}`; };
        f.addEventListener('change', prev); f.addEventListener('input', e => { if (box.contains(e.target)) prev(); }); prev();
        f._tay = () => (f.how.value === 'tay' ? { w: tayW(), t: tot() } : null);
      },
      onSubmit: async f => {
        const lv = f.lv.value, tay = f._tay?.();
        if (tay && Math.abs(tay.t - 100) >= 0.01) { D.toast(`Tổng tỷ trọng phải bằng 100% (đang ${D.pctTxt(tay.t)}%)`, 'bad'); return false; }
        if (tay && tay.w.some(x => x < 0)) { D.toast('Tỷ trọng không được âm', 'bad'); return false; }
        const p = plan(g, lv, f.how.value, tay?.w);
        const ok = await D.attempt(async () => {
          for (const x of exist) await D.Store.deleteRow('sales_goals', x.id);
          for (const x of p) {
            await D.Store.saveRow('sales_goals', { period_type: lv, date_from: x.date_from, date_to: x.date_to, parent_id: g.id, scope: g.scope, team_id: g.team_id || null, profile_id: g.profile_id || null,
              dim: g.dim, brand_id: g.brand_id || null, categ_id: g.categ_id || null, product_id: g.product_id || null, province: g.province || '', customer_id: g.customer_id || null, ...(g.cust_seg ? { cust_seg: g.cust_seg } : {}), ...(g.don_vi ? { don_vi: g.don_vi } : {}),
              revenue_target: x.revenue_target, qty_target: x.qty_target, orders_target: x.orders_target, new_customers: x.new_customers, note: '' });
          }
        }, `Đã chia thành ${num(p.length)} ${PER[lv].toLowerCase()}`);
        if (ok) { const st = D.filter('sp-goals', {}); st.open = [...new Set([...(st.open || []), g.id])]; await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }
  // Chia số: làm tròn, kỳ cuối nhận phần dư để tổng khớp kỳ cha
  const spread = (total, w, step) => {
    if (total == null || total === '') return w.map(() => null);
    const T = Number(total), W = sum(w, x => x) || 1;
    const out = w.map(x => Math.floor(T * x / W / step) * step);
    out[out.length - 1] = Math.round((T - sum(out.slice(0, -1), x => x)) * 1000) / 1000;
    return out;
  };
  // Trọng số chia: theo số ngày, hoặc theo doanh số cùng kỳ năm trước (chưa có thì theo số ngày)
  function weights(g, lv, how) {
    const ps = periodsIn(lv, g.date_from, g.date_to);
    let w = ps.map(([a, b]) => days(a, b)), fallback = false;
    if (how === 'ly') {
      const back = s => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`.replace(/-02-29$/, '-02-28');
      const ly = ps.map(([a, b]) => actualOf(g, back(a), back(b)).rev);
      if (sum(ly, x => x) > 0) w = ly; else fallback = true;
    }
    return { ps, w, fallback };
  }
  // tayW: tỷ trọng % tự nhập (GY-1226-015), cùng thứ tự với các kỳ con
  function plan(g, lv, how, tayW) {
    let { ps, w, fallback } = weights(g, lv, how);
    if (how === 'tay' && tayW && tayW.length === ps.length && sum(tayW, x => x) > 0) w = tayW;
    const rv = spread(g.revenue_target, w, Number(g.revenue_target) >= 1e6 * ps.length ? 1000 : 1);
    const q = spread(g.qty_target, w, 1), o = spread(g.orders_target, w, 1), n = spread(g.new_customers, w, 1);
    const out = ps.map(([a, b], i) => ({ date_from: a, date_to: b, revenue_target: rv[i] ?? 0, qty_target: q[i], orders_target: o[i], new_customers: n[i] }));
    out.fallback = fallback;
    return out;
  }

  // ================= Đội bán hàng =================
  const curRange = k => { const t = D.today(); if (k === 'tr') { const d = dt(t); d.setDate(1); d.setMonth(d.getMonth() - 1); const s = D.ymd(d); return ['thang', s, monthEnd(d.getFullYear(), d.getMonth() + 1)]; } const lv = { th: 'thang', q: 'quy', n: 'nam' }[k]; const p = periodOf(lv, t); return [lv, p[0], p[1]]; };
  const goalFor = (scope, key, lv, from) => (S.sales_goals || []).find(g => g.scope === scope && g.dim === 'tong' && g.period_type === lv && g.date_from === from && (scope === 'nhom' ? g.team_id === key : g.profile_id === key));

  function teams(v) {
    D.nav = 'doi-ban-hang';
    const [lv, a, b] = curRange('th');
    const rev = t => actualOf({ scope: 'nhom', team_id: t.id, dim: 'tong' }, a, b).rev;
    const tgt = t => { const g = goalFor('nhom', t.id, lv, a); return g ? Number(g.revenue_target) : sum(membersOf(t.id), pid => Number(goalFor('nhan_vien', pid, lv, a)?.revenue_target || 0)); };
    const noTeam = (S.profiles || []).filter(p => p.active !== false && !teamOf(p.id)).length;
    v.innerHTML = `<div class="page-head"><div><h1>Đội bán hàng</h1><p class="sub">Gom nhân viên bán hàng thành đội, mỗi người thuộc 1 đội. Doanh số đội là tổng doanh số các thành viên.${noTeam ? ` Còn <b>${num(noTeam)}</b> người chưa vào đội nào.` : ''}</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'sales-teams', title: 'Đội bán hàng',
      actions: D.isMgr() ? '<a class="btn primary" href="#/doi-ban-hang/moi">+ Tạo đội</a>' : '',
      rows: () => S.sales_teams || [], rowHref: t => '#/doi-ban-hang/' + t.id,
      defaultOrder: (x, y) => x.name.localeCompare(y.name, 'vi'),
      defaultFilters: ['act'],
      columns: [
        { key: 'name', label: 'Tên đội', get: t => t.name, render: t => `<b>${esc(t.name)}</b>` },
        { key: 'lead', label: 'Trưởng nhóm', get: t => (t.leader_id ? D.nameOf(t.leader_id) : '') },
        { key: 'n', label: 'Thành viên', get: t => membersOf(t.id).length, align: 'r', fmt: num },
        { key: 'rev', label: 'Doanh số tháng này', get: rev, align: 'r', fmt: money, sum: true },
        { key: 'tgt', label: 'Chỉ tiêu tháng', get: tgt, align: 'r', fmt: x => (x ? money(x) : '-') },
        { key: 'pct', label: 'Đạt', get: t => pctOf(rev(t), tgt(t)) ?? -1, align: 'r', render: t => { const p = pctOf(rev(t), tgt(t)); return p == null ? '<span class="muted">-</span>' : `<b class="sp-t ${tone(p, { date_from: a, date_to: b })}">${p}%</b>`; } }
      ],
      searchFields: [{ key: 'name', label: 'Tên đội', get: t => t.name }, { key: 'mem', label: 'Thành viên', get: t => membersOf(t.id).map(D.nameOf) }],
      filters: [{ key: 'act', group: 'Trạng thái', label: 'Đang hoạt động', fn: t => t.active !== false }, { key: 'off', group: 'Trạng thái', label: 'Đã ngưng', fn: t => t.active === false }]
    });
  }

  function teamPage(v, id) {
    D.nav = 'doi-ban-hang';
    const t = id ? (S.sales_teams || []).find(x => x.id === id) : null;
    if (id && !t) { v.innerHTML = '<div class="empty">Không tìm thấy đội này. <a href="#/doi-ban-hang">Về danh sách đội</a></div>'; return; }
    const isNew = !t, mem = t ? membersOf(t.id) : [];
    D.recordForm(v, {
      crumbs: [['#/doi-ban-hang', 'Đội bán hàng']], titleKey: 'name', titleLabel: 'Tên đội', isNew, editable: D.isMgr(),
      record: t ? { ...t, members: mem } : { active: true, members: [] },
      actions: !isNew && D.isMgr() ? '<button type="button" class="btn" data-del>Xoá đội</button>' : '',
      fields: [
        { key: 'leader_id', label: 'Trưởng nhóm', type: 'm2o', rel: 'profiles', noCreate: true },
        { key: 'members', label: 'Thành viên', type: 'm2m', rel: 'profiles', wide: true },
        { key: 'active', label: 'Trạng thái', type: 'check', checkLabel: 'Đang hoạt động' },
        { key: 'note', label: 'Ghi chú', type: 'textarea', wide: true, placeholder: 'Khu vực phụ trách, nhóm khách...' }
      ],
      summary: D.isMgr() ? '<p class="small muted sp-hint">Mỗi nhân viên chỉ thuộc 1 đội. Thêm người đang ở đội khác thì người đó chuyển sang đội này.</p>' : '',
      tabs: [['ds', 'Doanh số theo kỳ']], tabKey: 'sales-team',
      renderTab: (k, el) => teamSales(el, t),
      onSave: async vals => D.attempt(async () => {
        const sv = await D.Store.saveRow('sales_teams', { id: t?.id, name: vals.name, leader_id: vals.leader_id || null, active: vals.active, note: vals.note });
        const want = new Set((vals.members || []).map(String)), have = (S.sales_team_members || []);
        for (const m of have.filter(m => m.team_id === sv.id && !want.has(String(m.profile_id)))) await D.Store.deleteRow('sales_team_members', m.id);
        for (const pid of want) {
          const cur = have.find(m => String(m.profile_id) === pid);
          if (cur && cur.team_id === sv.id) continue;
          if (cur) await D.Store.deleteRow('sales_team_members', cur.id);
          await D.Store.saveRow('sales_team_members', { team_id: sv.id, profile_id: pid });
        }
        await D.refresh(true);
        return sv;
      }),
      afterSave: sv => (isNew ? D.go('doi-ban-hang/' + sv.id) : D.route())
    });
    const del = $('[data-del]', v);
    if (del) del.onclick = async () => {
      if (!(await D.confirm('Xoá đội?', `Xoá đội ${t.name}, gỡ ${mem.length} thành viên khỏi đội và xoá chỉ tiêu đã giao cho đội. Doanh số của từng người vẫn giữ.`, 'Xoá'))) return;
      if (await D.attempt(() => D.Store.deleteRow('sales_teams', t.id), 'Đã xoá đội')) { await D.refresh(true); D.go('doi-ban-hang'); }
    };
  }

  function teamSales(el, t) {
    const st = D.filter('sp-team-per', { p: 'th' });
    const [lv, a, b] = curRange(st.p);
    const mem = membersOf(t.id);
    const tg = goalFor('nhom', t.id, lv, a);
    const rows = mem.map(pid => { const x = actualOf({ scope: 'nhan_vien', profile_id: pid, dim: 'tong' }, a, b); const g = goalFor('nhan_vien', pid, lv, a); return { pid, ...x, tgt: g ? Number(g.revenue_target) : 0 }; }).sort((x, y) => y.rev - x.rev);
    const tot = { rev: sum(rows, r => r.rev), orders: sum(rows, r => r.orders) };
    const ttgt = tg ? Number(tg.revenue_target) : sum(rows, r => r.tgt);
    const pc = (r, x) => { const p = pctOf(r, x); return p == null ? '' : `${bar(p, tone(p, { date_from: a, date_to: b }))}<b>${p}%</b>`; };
    el.innerHTML = `<div class="seg" role="group" aria-label="Kỳ">${[['th', 'Tháng này'], ['tr', 'Tháng trước'], ['q', 'Quý này'], ['n', 'Năm nay']].map(([k, l]) => `<button type="button" data-p="${k}" aria-pressed="${st.p === k}">${l}</button>`).join('')}</div>
      <p class="small muted" style="margin:8px 0 12px">${fmtDate(a)} đến ${fmtDate(b)}. Chỉ tiêu lấy từ trang <a href="#/giao-doanh-so">Giao doanh số</a>${tg ? '' : ttgt ? ' (đội chưa có chỉ tiêu riêng nên cộng chỉ tiêu từng người)' : ''}.</p>
      ${mem.length ? `<div class="sp-tt">
        <div class="sp-tr sp-th" aria-hidden="true"><span>Nhân viên</span><span>Đơn</span><span>Doanh số</span><span>Chỉ tiêu</span><span>Đạt</span></div>
        ${rows.map(r => `<div class="sp-tr"><span class="sp-who">${esc(D.nameOf(r.pid))}${r.pid === t.leader_id ? ' <span class="small muted">trưởng nhóm</span>' : ''}</span><span data-l="Đơn">${num(r.orders)}</span><span data-l="Doanh số">${money(r.rev)}</span><span data-l="Chỉ tiêu">${r.tgt ? money(r.tgt) : '-'}</span><span class="sp-pc" data-l="Đạt">${pc(r.rev, r.tgt)}</span></div>`).join('')}
        <div class="sp-tr sp-tot"><span class="sp-who">Cả đội</span><span data-l="Đơn">${num(tot.orders)}</span><span data-l="Doanh số">${money(tot.rev)}</span><span data-l="Chỉ tiêu">${ttgt ? money(ttgt) : '-'}</span><span class="sp-pc" data-l="Đạt">${pc(tot.rev, ttgt)}</span></div></div>`
        : '<div class="empty">Đội chưa có thành viên. Thêm ở ô Thành viên rồi bấm Lưu.</div>'}`;
    $$('[data-p]', el).forEach(x => { x.onclick = () => { st.p = x.dataset.p; teamSales(el, t); }; });
  }

  // ================= Kế hoạch & Hành động (bản 1.1.7, GY-1226-007) =================
  // Tách nhóm Đại lý (DLA, DLB, DLC) và nhóm Dự án (DA1, DA2, DA3): kế hoạch doanh số, khách mục tiêu, sản phẩm mục tiêu, tỉnh / thành mục tiêu.
  // Số liệu lấy từ Giao doanh số (chỉ tiêu có nhóm khách, hoặc chỉ tiêu theo khách thuộc nhóm). Mỗi dòng có nút hành động ngay.
  function planAction(v) {
    D.nav = 'giao-doanh-so';
    const st = D.filter('kh-hd', { seg: 'dai_ly', per: 'nam', dv: 'TK' });
    // GY_1226_1124: dv rỗng là mọi công ty, seg rỗng là mọi nhóm; chọn được đúng tháng, quý
    const dv = st.dv ?? 'TK', DVS = dv ? [dv] : ['TK', 'TPT'], hopDv = x => DVS.includes(D.dvOf(x));
    const t = D.today(), yNow = Number(t.slice(0, 4)), y = Number(st.y) || yNow, m = Number(st.th) || Number(t.slice(5, 7)), q = Number(st.quy) || Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1;
    const planYears = [yNow - 1, yNow, yNow + 1, yNow + 2];
    const [a, b] = st.per === 'thang' ? [`${y}-${pad(m)}-01`, monthEnd(y, m)] : st.per === 'quy' ? [`${y}-${pad((q - 1) * 3 + 1)}-01`, monthEnd(y, q * 3)] : [`${y}-01-01`, `${y}-12-31`];
    const perTxt = st.per === 'thang' ? `tháng ${m}/${y}` : st.per === 'quy' ? `quý ${q}/${y}` : `năm ${y}`;
    const segOf = g => (g.dim === 'khach' ? custSeg(custOf(g.customer_id)) : g.cust_seg || '');
    const gs = (S.sales_goals || []).filter(g => canSee(g) && g.period_type === st.per && g.date_from <= b && g.date_to >= a && (!st.seg || segOf(g) === st.seg)
      && (g.dim === 'khach' ? hopDv(custOf(g.customer_id)) : g.scope !== 'cong_ty' || hopDv(g)));
    const mgr = D.isMgr(), seg = st.seg, segName = SEG[seg] ? 'nhóm ' + SEG[seg] : 'mọi nhóm', hopSeg = c => !seg || custSeg(c) === seg;
    const groups = [...new Set([...(S.master_items || []).filter(x => x.kind === 'nhom_khach' && x.active !== false).map(x => x.name), ...S.customers.map(c => c.cust_group || '')])]
      .filter(n => (seg ? custSeg({ cust_group: n }) === seg : n && S.customers.some(c => c.cust_group === n && hopDv(c)))).sort((x, z) => x.localeCompare(z, 'vi'));
    const segCust = S.customers.filter(c => hopSeg(c) && hopDv(c));
    const donKy = (x, z) => DVS.flatMap(k => ordersFor({ scope: 'cong_ty', don_vi: k }, x, z)).filter(o => hopSeg(custOf(o.partner_id)));
    const os = donKy(a, b);
    const revSeg = sum(os, goodsAmt);
    const pctTxt = p => (p == null ? '-' : p + '%');
    const prog = (g, act) => { const p = pctOf(act, Number(g.revenue_target)); return `<div class="khd-p ${tone(p, g)}">${bar(p, tone(p, g))}<b>${pctTxt(p)}</b></div>`; };
    const who = g => (g.scope === 'cong_ty' ? '' : ` · ${esc(whoText(g))}`);
    const addBtn = (pre, label) => (mgr ? `<button type="button" class="btn sm" data-add='${esc(JSON.stringify(pre))}'>${label}</button>` : '');
    const card = (title, hint, inner, add) => `<section class="card khd-card"><div class="khd-h"><div><h2>${title}</h2><p class="small muted">${hint}</p></div>${add || ''}</div>${inner}</section>`;
    const empty = txt => `<div class="khd-empty small muted">${txt}</div>`;

    // 1. Kế hoạch doanh số: GY_1226_1034, 1041: một thẻ nói đạt bao nhiêu, nhanh hay chậm, mỗi tháng còn phải bán bao nhiêu
    const tatCaTg = gs.filter(g => g.dim === 'tong');
    // Mọi nhóm: mỗi công ty lấy chỉ tiêu chung; chưa có chỉ tiêu chung thì cộng Đại lý + Dự án, không cộng cả hai
    const tgCty = DVS.flatMap(k => { const x = tatCaTg.filter(g => g.scope === 'cong_ty' && D.dvOf(g) === k), chung = x.filter(g => !g.cust_seg); return chung.length ? chung : x; });
    const tg = seg ? tatCaTg : tgCty.length ? tgCty : tatCaTg.filter(g => !g.cust_seg);
    const byGroup = groups.map(n => { const o2 = os.filter(o => custOf(o.partner_id)?.cust_group === n); return { n, rev: sum(o2, goodsAmt), buy: new Set(o2.map(o => o.partner_id)).size, all: segCust.filter(c => c.cust_group === n).length }; });
    const moc = tg.reduce((x, g) => x + Number(g.revenue_target), 0), dat = tg.length ? tg.reduce((x, g) => x + actualOf(g).rev, 0) : revSeg;
    const qua = t < a ? 0 : Math.min(1, days(a, t) / days(a, b)), pc = pctOf(dat, moc), thieu = moc - dat;
    const thangCon = Math.max(1, (Number(b.slice(0, 4)) - Number(t.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Math.max(Number(t.slice(5, 7)), y === yNow ? Number(a.slice(5, 7)) : 0) + 1);
    // kỳ liền trước cùng độ dài, để gợi ý số giao
    const [a0, b0] = st.per === 'nam' ? [`${y - 1}-01-01`, `${y - 1}-12-31`] : (() => { const n = st.per === 'quy' ? 3 : 1, d0 = new Date(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1 - n, 1, 12); return [D.ymd(d0), monthEnd(d0.getFullYear(), d0.getMonth() + n)]; })();
    const truoc = sum(donKy(a0, b0), goodsAmt);
    const goiSo = truoc > 0 ? Math.ceil(truoc * 1.1 / 1e6) * 1e6 : 0;
    const nhip = !tg.length ? '' : thieu <= 0 ? ['ok', 'Đã đạt chỉ tiêu'] : t > b ? ['bad', `Hết kỳ, thiếu ${D.short(thieu)}`]
      : (pc || 0) + 10 >= qua * 100 ? ['ok', `Đúng nhịp. Còn thiếu ${D.short(thieu)}`] : ['bad', `Chậm nhịp: thời gian đã qua ${Math.round(qua * 100)}%. Còn thiếu ${D.short(thieu)}`];
    const maxNhom = Math.max(1, ...byGroup.map(x => x.rev));
    const sec1 = `<section class="card khd-tong">
      <div class="khd-so"><div><span>Thực đạt ${perTxt}</span><b class="num">${money(dat)}</b></div><div><span>Chỉ tiêu</span><b class="num${tg.length ? '' : ' muted'}">${tg.length ? money(moc) : 'Chưa giao'}</b></div></div>
      ${tg.length ? `<div class="khd-thanh"><i class="${nhip[0]}" style="width:${Math.min(100, pc || 0)}%"></i>${qua > 0 && qua < 1 ? `<em style="left:${Math.round(qua * 100)}%" title="Mốc thời gian hôm nay"></em>` : ''}</div>
        <p class="khd-nhip ${nhip[0]}"><b>${pctTxt(pc)}</b> ${esc(nhip[1])}${thieu > 0 && t <= b && st.per !== 'thang' ? `. Mỗi tháng cần ${D.short(thieu / thangCon)}` : ''}</p>`
        : mgr ? `<p class="khd-nhip">${goiSo ? `Kỳ trước đạt ${D.short(truoc)}. Gợi ý giao ${D.short(goiSo)} (tăng 10%).` : 'Kỳ trước chưa có doanh số để gợi ý.'}</p>
        <div class="khd-nut">${goiSo && dv ? `<button type="button" class="btn sm primary" data-add='${esc(JSON.stringify({ period_type: st.per, dim: 'tong', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK', revenue_target: goiSo }))}'>Giao theo gợi ý</button>` : ''}${addBtn({ period_type: st.per, dim: 'tong', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK' }, goiSo ? 'Tự nhập' : '+ Giao kế hoạch')}</div>` : ''}
      ${byGroup.length ? `<div class="khd-nhom">${byGroup.map(x => `<div><b>${esc(x.n)}</b><span class="khd-vach"><i style="width:${Math.round(x.rev / maxNhom * 100)}%"></i></span><span class="num">${D.short(x.rev)}</span><small>${num(x.buy)}/${num(x.all)} khách</small></div>`).join('')}</div>` : ''}</section>`;

    // 2. Khách mục tiêu: chậm nhất lên đầu, có nút Check-in / Tạo đơn
    const kg = gs.filter(g => g.dim === 'khach').map(g => ({ g, c: custOf(g.customer_id), act: actualOf(g).rev })).filter(x => x.c)
      .sort((x, z) => (pctOf(x.act, Number(x.g.revenue_target)) ?? 999) - (pctOf(z.act, Number(z.g.revenue_target)) ?? 999));
    const sec2 = card('Khách mục tiêu', `Khách ${segName} được giao doanh số ${perTxt}. Khách chậm nhất ở trên.`,
      kg.length ? `<div class="khd-list">${kg.map(({ g, c, act }) => `<div class="khd-row"><a class="khd-n" href="#/khach-hang/${c.id}"><b>${esc(c.name)}</b><span class="small muted">${esc([c.cust_group, c.province].filter(Boolean).join(' · '))}${who(g)}${act ? '' : ' · <span class="owe">chưa mua kỳ này</span>'}</span></a>
          <div class="khd-v"><span class="num">${D.short(act)} / ${D.short(g.revenue_target)}</span>${prog(g, act)}</div>
          <div class="khd-a">${D.checkInAt ? `<button type="button" class="btn sm" data-ci="${c.id}">${D.openVisit?.()?.customer_id === c.id ? 'Check-out' : 'Check-in'}</button>` : ''}<a class="btn sm tint" href="#/ban-hang/moi?doi_tac=${c.id}">Tạo đơn</a></div></div>`).join('')}</div>`
        : empty(`Chưa có khách mục tiêu ${segName} cho ${perTxt}.`),
      addBtn({ period_type: st.per, dim: 'khach' }, '+ Khách'));

    // 3. Sản phẩm mục tiêu (sản phẩm, brand, danh mục)
    const pg = gs.filter(g => ['product', 'brand', 'categ'].includes(g.dim));
    const sec3 = card('Sản phẩm mục tiêu', `Sản phẩm, brand, danh mục cần đẩy bán cho ${segName}.`,
      pg.length ? `<div class="khd-list">${pg.map(g => { const x = actualOf(g); return `<div class="khd-row"><div class="khd-n"><b>${esc(dimText0(g).replace(/^(Sản phẩm|Brand|Danh mục) /, ''))}</b><span class="small muted">${{ product: 'Sản phẩm', brand: 'Brand', categ: 'Danh mục' }[g.dim]}${who(g)}${g.qty_target ? ` · SL ${num(x.qty)} / ${num(g.qty_target)}` : ''}</span></div>
          <div class="khd-v"><span class="num">${D.short(x.rev)} / ${D.short(g.revenue_target)}</span>${prog(g, x.rev)}</div>
          <div class="khd-a">${g.dim === 'product' ? `<a class="btn sm" href="#/san-pham/${g.product_id}">Xem hàng</a>` : ''}</div></div>`; }).join('')}</div>`
        : empty(`Chưa có sản phẩm mục tiêu ${segName} cho ${perTxt}.`),
      addBtn({ period_type: st.per, dim: 'product', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK' }, '+ Sản phẩm'));

    // 4. Tỉnh / thành mục tiêu
    const tgv = gs.filter(g => g.dim === 'tinh');
    const sec4 = card('Tỉnh / thành mục tiêu', `Khu vực cần phủ cho ${segName}: doanh số và số khách đã mua trên số khách của nhóm ở tỉnh đó.`,
      tgv.length ? `<div class="khd-list">${tgv.map(g => { const x = actualOf(g), cs = segCust.filter(c => c.province === g.province), buy = new Set(os.filter(o => custOf(o.partner_id)?.province === g.province).map(o => o.partner_id)).size;
          return `<div class="khd-row"><div class="khd-n"><b>${esc(g.province)}</b><span class="small muted">${num(buy)}/${num(cs.length)} khách đã mua${who(g)}</span></div>
          <div class="khd-v"><span class="num">${D.short(x.rev)} / ${D.short(g.revenue_target)}</span>${prog(g, x.rev)}</div><div class="khd-a"></div></div>`; }).join('')}</div>`
        : empty(`Chưa có tỉnh / thành mục tiêu ${segName} cho ${perTxt}.`),
      addBtn({ period_type: st.per, dim: 'tinh', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK' }, '+ Tỉnh'));

    const muc = st.muc || 'khach';
    const MUC = [['khach', 'Khách', kg.length, sec2], ['sp', 'Sản phẩm', pg.length, sec3], ['tinh', 'Tỉnh', tgv.length, sec4]];
    const chonTxt = `${dv || 'Tất cả công ty'} · ${SEG[seg] || 'Tất cả nhóm'} · ${perTxt.replace(/^./, c => c.toUpperCase())}`;
    v.innerHTML = `<div class="page-head"><div><h1>Kế hoạch doanh thu thuần</h1></div>
        <div class="acts"><button type="button" class="btn" data-khhd>KH Hành động</button><a class="btn" href="#/giao-doanh-so">Giao doanh số</a></div></div>
      <button type="button" class="db-loc" data-loc aria-label="Chọn công ty, nhóm khách, kỳ"><span><b>${esc(chonTxt)}</b><small>${esc(groups.length ? groups.join(', ') : 'Chưa có nhóm khách')} · ${num(segCust.length)} khách</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button>
      ${sec1}
      <div class="seg khd-muc" role="group" aria-label="Mục tiêu theo">${MUC.map(([k, t2, n]) => `<button type="button" data-muc="${k}" aria-pressed="${muc === k}">${t2}${n ? ` <b>${num(n)}</b>` : ''}</button>`).join('')}</div>
      <div class="khd-mot">${(MUC.find(x => x[0] === muc) || MUC[0])[3]}</div>
      <details class="card khd-card khd-ds" ${st.ds ? 'open' : ''}><summary>Danh sách đã lập (${num(gs.length)})</summary>
        ${gs.length ? '<div id="khd-lv"></div>' : empty('Chưa nhập chỉ tiêu nào cho kỳ này.')}</details>`;
    $('[data-khhd]', v).onclick = () => D.campaignPick();
    $('[data-loc]', v).onclick = () => {
      const chon = { dv, seg, per: st.per, y, th: m, quy: q };
      const hang = (t2, k, ds) => `<div class="lk-nhom" data-hang="${k}"><span>${t2}</span><div>${ds.map(([x, ten]) => `<button type="button" data-k="${k}" data-x="${x}" aria-pressed="${String(chon[k]) === String(x)}">${ten}</button>`).join('')}</div></div>`;
      D.sheet({
        title: 'Xem kế hoạch nào', submit: 'Xem',
        body: hang('Công ty', 'dv', [['', 'Tất cả'], ['TPT', 'TPT'], ['TK', 'TK']]) + hang('Nhóm khách', 'seg', [['', 'Tất cả'], ...Object.entries(SEG)]) + hang('Kỳ', 'per', [['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Cả năm']]) + hang('Tháng', 'th', Array.from({ length: 12 }, (_, i) => [i + 1, 'T' + (i + 1)])) + hang('Quý', 'quy', [1, 2, 3, 4].map(x => [x, 'Quý ' + x])) + hang('Năm', 'y', planYears.map(x => [x, x])),
        onOpen: f => { const hien = () => { $('[data-hang="th"]', f).hidden = chon.per !== 'thang'; $('[data-hang="quy"]', f).hidden = chon.per !== 'quy'; }; hien(); $$('[data-k]', f).forEach(x => { x.onclick = () => { chon[x.dataset.k] = x.dataset.x; $$(`[data-k="${x.dataset.k}"]`, f).forEach(z => z.setAttribute('aria-pressed', String(z === x))); hien(); }; }); },
        onSubmit: () => { Object.assign(st, { dv: chon.dv, seg: chon.seg, per: chon.per, y: Number(chon.y), th: Number(chon.th), quy: Number(chon.quy) }); planAction(v); return true; }
      });
    };
    $$('[data-muc]', v).forEach(x => { x.onclick = () => { st.muc = x.dataset.muc; planAction(v); }; });
    $('.khd-ds', v).ontoggle = e => { st.ds = e.target.open; };
    if (gs.length) {
      const LOAI = { tong: 'Doanh số', khach: 'Khách hàng', product: 'Sản phẩm', brand: 'Brand', categ: 'Danh mục', tinh: 'Tỉnh / thành' };
      D.listView($('#khd-lv', v), {
        key: 'khd-ds', title: 'Danh sách đã lập', hideTitle: true, rows: () => gs,
        onRow: g => { if (mgr) goalSheet(g); },
        columns: [
          { key: 'ten', label: 'Đối tượng', get: g => (g.dim === 'tong' ? 'Tổng doanh số' : dimText0(g).replace(/^(Sản phẩm|Brand|Danh mục|Tỉnh|Khách) /, '')), required: true },
          { key: 'loai', label: 'Loại', get: g => LOAI[g.dim] },
          { key: 'ai', label: 'Người phụ trách', get: g => whoText(g) },
          { key: 'ct', label: 'Chỉ tiêu', get: g => Number(g.revenue_target), align: 'r', fmt: money, sum: true },
          { key: 'td', label: 'Thực đạt', get: g => actualOf(g).rev, align: 'r', fmt: money, sum: true },
          { key: 'pc', label: 'Đạt', get: g => pctOf(actualOf(g).rev, Number(g.revenue_target)), align: 'r', fmt: pctTxt },
          { key: 'gc', label: 'Ghi chú', get: g => g.note || '', optional: 'hide' }
        ],
        searchFields: [{ key: 'ten', label: 'Đối tượng', get: g => dimText0(g) }]
      });
    }
    $$('[data-add]', v).forEach(x => { x.onclick = () => { const pre = JSON.parse(x.dataset.add); const d0 = st.per === 'thang' ? `${y}-${pad(m)}-01` : st.per === 'quy' ? `${y}-${pad((q - 1) * 3 + 1)}-01` : `${y}-01-01`; goalSheet(null, { pre: { ...pre, date_from: d0 } }); }; });
    $$('[data-ci]', v).forEach(x => { x.onclick = () => { const c = custOf(Number(x.dataset.ci)); if (c) D.checkInAt(c); }; });
  }

  D.routes['doi-ban-hang'] = (v, [b]) => (b === 'moi' ? (D.isMgr() ? teamPage(v, null) : teams(v)) : b ? teamPage(v, Number(b)) : teams(v));
  D.routes['giao-doanh-so'] = v => goals(v);
  D.routes['ke-hoach-hanh-dong'] = v => planAction(v);
  D.goalActual = actualOf;
})();
