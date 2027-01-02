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
  const SEG = D.SEG, custSeg = D.custSeg;
  const DIM = { tong: 'Tổng doanh số', brand: 'Theo brand', categ: 'Theo danh mục sản phẩm', product: 'Theo sản phẩm', nhom_sp: 'Theo nhóm sản phẩm', tinh: 'Theo tỉnh / thành', khach: 'Theo khách hàng' };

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
  const periodsIn = D.periodsIn = (lv, from, to) => {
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
  // Đơn thuộc phạm vi (công ty / đội / nhân viên) trong khoảng ngày. Bản 1.1.82: chỉ tiêu công ty tính riêng CTY TK hoặc CTY TPT
  const ordersFor = (g, from, to) => {
    const team = g.scope === 'nhom' ? new Set(membersOf(g.team_id)) : null;
    return S.orders.filter(o => counted().includes(o.status) && o.order_date >= from && o.order_date <= to
      && (g.scope === 'cong_ty' ? g.dim === 'khach' || D.dvOf(o) === D.dvOf(g) : (g.scope === 'nhom' ? team.has(D.salesOf(o)) : D.salesOf(o) === g.profile_id)));
  };
  const lineHit = g => i => { const p = prodOf(i.product_id); return g.dim === 'product' ? i.product_id === g.product_id : g.dim === 'nhom_sp' ? !!g.nhom_sp && D.nhomCua(p) === g.nhom_sp : g.dim === 'brand' ? p?.brand_id === g.brand_id : !!(p && D.inCateg(p, g.categ_id)); };
  // { rev, qty, orders, newc } của 1 chỉ tiêu trên khoảng ngày (mặc định đúng kỳ của nó)
  const actualOf = (g, from = g.date_from, to = g.date_to) => {
    let os = ordersFor(g, from, to);
    if (g.cust_seg) os = os.filter(o => custSeg(custOf(o.partner_id)) === g.cust_seg);
    let rev = 0, qty = 0;
    if (['brand', 'categ', 'product', 'nhom_sp'].includes(g.dim)) {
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
    if (g.dim === 'nhom_sp') return 'Nhóm sản phẩm ' + (g.nhom_sp || '?');
    if (g.dim === 'tinh') return 'Tỉnh ' + g.province;
    return 'Khách ' + (custOf(g.customer_id)?.name || '?');
  };
  const pctOf = (a, t) => (t > 0 ? Math.round(a / t * 100) : null);
  const tone = (p, g) => { if (p == null) return ''; const t = D.today(); if (p >= 100) return 'ok'; if (g && g.date_to < t) return 'bad'; if (g && g.date_from <= t) { const exp = Math.min(100, days(g.date_from, t) / days(g.date_from, g.date_to) * 100); return p + 10 < exp ? 'warn' : ''; } return ''; };
  const bar = (p, cls) => `<span class="sp-bar ${cls}" role="img" aria-label="Đạt ${p == null ? 'chưa có chỉ tiêu' : p + '%'}"><i style="width:${Math.min(100, p || 0)}%"></i></span>`;
  // Nhân viên chỉ thấy chỉ tiêu công ty, đội mình, của mình
  const canSee = g => D.thayMuc(g) && (D.isMgr() || S.settings?.xem_ke_hoach_chung === true || g.scope === 'cong_ty' || (g.scope === 'nhom' && (teamOf(S.me.id) === g.team_id || (S.sales_teams || []).find(t => t.id === g.team_id)?.leader_id === S.me.id)) || (g.scope === 'nhan_vien' && g.profile_id === S.me.id));

  // ================= Giao doanh số =================
  function goals(v) {
    D.nav = 'giao-doanh-so';
    const st = D.filter('sp-goals', { y: D.today().slice(0, 4), sc: '', open: null }); st.y ||= D.today().slice(0, 4); st.sc ??= '';   // trang khác có thể đã tạo bộ lọc này mà chưa có năm
    // GY_0127_509: trang này chỉ giao tổng doanh số; mục tiêu khách, sản phẩm, tỉnh nằm ở Kế hoạch doanh thu thuần
    const all = (S.sales_goals || []).filter(g => canSee(g) && g.dim === 'tong');
    const years = [...new Set([...all.map(g => g.date_from.slice(0, 4)), String(Number(D.today().slice(0, 4)) - 1), D.today().slice(0, 4), ...[1, 2, 3, 4, 5].map(i => String(Number(D.today().slice(0, 4)) + i))])].sort();
    if (st.sc === 'cong_ty') st.sc = '';
    const [sc0, scDv] = String(st.sc).split(':');
    const inY = all.filter(g => g.date_from.slice(0, 4) === st.y && (!st.sc || (g.scope === sc0 && (!scDv || D.dvOf(g) === scDv))));
    const ids = new Set(inY.map(g => g.id));
    const kids = id => inY.filter(g => g.parent_id === id).sort((a, b) => a.date_from.localeCompare(b.date_from));
    const roots = inY.filter(g => !g.parent_id || !ids.has(g.parent_id)).sort((a, b) => LV.indexOf(a.period_type) - LV.indexOf(b.period_type) || Object.keys(SCOPE).indexOf(a.scope) - Object.keys(SCOPE).indexOf(b.scope) || whoText(a).localeCompare(whoText(b), 'vi') || a.date_from.localeCompare(b.date_from));
    if (!st.open) st.open = roots.filter(g => g.period_type === 'nam').map(g => g.id);
    const open = new Set(st.open);
    const t = D.today();
    // GY_1226_1121: mỗi chỉ tiêu một thẻ, kỳ con là dòng gọn; chạm dòng để sửa hoặc chia xuống
    const mgr = D.isMgr();
    const row = (g, depth) => {
      const a = actualOf(g), p = pctOf(a.rev, Number(g.revenue_target)), ch = kids(g.id), isOpen = open.has(g.id), cur = g.date_from <= t && t <= g.date_to, tn = tone(p, g);
      const extra = [g.qty_target ? `SL ${num(a.qty)} / ${num(g.qty_target)}` : '', g.orders_target ? `${num(a.orders)} / ${num(g.orders_target)} đơn` : '', g.new_customers ? `${num(a.newc)} / ${num(g.new_customers)} khách mới` : ''].filter(Boolean).join(' · ');
      // Năm chia theo tháng thì cộng lại từng quý; tháng thì gợi ý mức mỗi tuần
      const quy = !depth && g.period_type === 'nam' && ['thang', 'quy'].includes(ch[0]?.period_type) ? [1, 2, 3, 4].map(q => { const ms = ch.filter(x => Math.floor((Number(x.date_from.slice(5, 7)) - 1) / 3) + 1 === q); if (!ms.length) return '';
        const ct = sum(ms, x => Number(x.revenue_target)), y = Number(g.date_from.slice(0, 4)), a1 = `${y}-${pad(q * 3 - 2)}-01`, b1 = monthEnd(y, q * 3), dat = actualOf(g, a1, b1).rev, pq = pctOf(dat, ct), nay = a1 <= t && t <= b1;
        return `<div class="gd-q${nay ? ' nay' : ''}"><p><b>Quý ${q}</b><em class="${tone(pq, { date_from: a1, date_to: b1 })}">${pq == null ? '-' : pq + '%'}</em></p>${bar(pq, tone(pq, { date_from: a1, date_to: b1 }))}<p><span>Chỉ tiêu</span><b class="num">${D.short(ct)}</b></p><p><span>Thực đạt</span><b class="num">${D.short(dat)}</b></p></div>`; }).join('') : '';
      const tuan = g.period_type === 'thang' && cur && Number(g.revenue_target) > 0 ? `Khoảng ${D.short(Number(g.revenue_target) / Math.max(1, Math.round(days(g.date_from, g.date_to) / 7)))} mỗi tuần` : '';
      const nut = ch.length ? `<button type="button" class="gd-mo" data-tg="${g.id}" aria-expanded="${isOpen}">${isOpen ? 'Thu gọn' : `Xem ${num(ch.length)} ${PER[ch[0].period_type].toLowerCase()}`}</button>` : '';
      const con = isOpen ? `<div class="gd-con">${ch.map(c => row(c, depth + 1)).join('')}</div>` : '';
      if (depth) return `<div class="gd-dong${cur ? ' cur' : ''}"><button type="button" class="gd-h" ${D.suaMuc(g) ? `data-gd="${g.id}"` : 'disabled'}><b>${esc(perLabel(g))}${cur ? '<i>Kỳ này</i>' : ''}</b><span class="num">${D.short(a.rev)} / ${D.short(g.revenue_target)}</span><em class="${tn}">${p == null ? '-' : p + '%'}</em>${bar(p, tn)}</button>${extra || tuan ? `<small>${esc([extra, tuan].filter(Boolean).join(' · '))}</small>` : ''}${nut}${con}</div>`;
      const tongCon = sum(ch, x => Number(x.revenue_target)), lc = tongCon - Number(g.revenue_target);
      const lech = ch.length && Math.abs(lc) > Math.max(1000 * ch.length, Number(g.revenue_target) * 0.001) ? `<p class="gd-lech">Cộng ${num(ch.length)} ${PER[ch[0].period_type].toLowerCase()} được ${D.short(tongCon)}, ${lc > 0 ? 'nhiều hơn' : 'ít hơn'} chỉ tiêu ${D.short(Math.abs(lc))}.</p>` : '';
      const thieu = Number(g.revenue_target) - a.rev, con2 = t > g.date_to ? 0 : Math.max(1, Math.round(days(t < g.date_from ? g.date_from : t, g.date_to) / 30));
      const tt = D.chotMo() && g.scope === 'nhan_vien' && g.period_type === 'nam' && g.dim === 'tong' && !g.cust_seg && (D.xemTong() || g.profile_id === S.me.id);
      return `<section class="card gd-the mau" style="--m:${D.mauMuc(g)}"><header><span class="gd-av" aria-hidden="true">${esc(g.scope === 'cong_ty' ? D.dvOf(g) : D.initials(whoText(g)))}</span><div><b>${esc(whoText(g))}</b><small>${esc(perLabel(g))}${g.dim === 'tong' && !g.cust_seg ? '' : ' · ' + esc(dimText(g))}</small></div>${tt ? D.vienChot(g.profile_id, st.y) : ''}<em class="${tn}">${p == null ? '-' : p + '%'}</em></header>
        ${bar(p, tn)}
        <div class="gd-so"><div><span>Chỉ tiêu</span><b class="num">${money(g.revenue_target)}</b></div><div><span>Thực đạt</span><b class="num">${money(a.rev)}</b></div></div>
        <p class="gd-chu">${p == null ? 'Chưa có số chỉ tiêu.' : thieu <= 0 ? 'Đã đạt chỉ tiêu.' : t > g.date_to ? `Hết kỳ, thiếu ${D.short(thieu)}.` : `Còn thiếu ${D.short(thieu)}${con2 > 1 ? `, mỗi tháng cần khoảng ${D.short(thieu / con2)}` : ''}.`}${extra ? ` ${esc(extra)}.` : ''}${tuan ? ` ${tuan}.` : ''}</p>${lech}${quy ? `<div class="gd-quy">${quy}</div>` : ''}
        <div class="gd-nut">${nut}${mgr && !D.suaMuc(g) ? `<button type="button" class="btn sm" data-ls="${g.id}">Lịch sử</button><span class="gd-khoa">${esc(D.chuCty())}</span>` : mgr ? `<button type="button" class="btn sm" data-edit="${g.id}">Điều chỉnh</button><button type="button" class="btn sm" data-ls="${g.id}">Lịch sử</button>` : ''}${tt ? D.nutChot(g.profile_id, st.y) : ''}</div>${con}</section>`;
    };
    v.innerHTML = `<div class="page-head"><div><h1>Giao doanh số</h1><p class="sub">Giao chỉ tiêu năm cho công ty, đội hoặc từng nhân viên, rồi chia xuống quý, tháng, tuần. Thực đạt tính theo đơn bán đã chốt, không tính phí ship. Chỉ tiêu tháng tổng của nhân viên tự chép sang trang KPI lương nếu tháng đó chưa chốt lương.</p></div>
        ${D.giaoCty() ? '<div class="acts"><button type="button" class="btn primary" data-nhanh>Giao nhanh cả đội</button><button type="button" class="btn" data-new>+ Giao chỉ tiêu chi tiết</button></div>' : D.chotMo() ? '<div class="acts"><button type="button" class="btn primary" data-nhanh>Đề xuất chỉ tiêu của tôi</button></div>' : ''}</div>
      <div id="gdloc"></div>
      ${roots.length ? `<div class="gd-ds">${roots.map(g => row(g, 0)).join('')}</div>`
        : `<div class="card">${D.empty(`Năm ${st.y} chưa có chỉ tiêu${st.sc ? ' cho ' + (scDv ? 'CTY ' + scDv : SCOPE[sc0].toLowerCase()) : ''}`, mgr ? 'Bấm Giao nhanh cả đội để bắt đầu.' : '')}</div>`}
      ${D.theSales(Number(st.y))}`;
    $$('[data-snv]', v).forEach(x => { x.onclick = () => { Object.assign(D.filter('kh-hd', { seg: '', per: 'nam', dv: '', nv: '' }), { y: Number(st.y), per: 'nam', seg: '', dv: '', nv: x.dataset.snv, muc: 'khach' }); location.hash = '#/ke-hoach-hanh-dong'; }; });
    D.boLoc($('#gdloc', v), { tieuDe: 'Xem chỉ tiêu nào', phu: `${num(inY.length)} chỉ tiêu`, chon: { sc: st.sc, y: st.y },
      nhom: [{ k: 'sc', ten: 'Xem theo', ds: [['', 'Tất cả'], ['cong_ty:TPT', 'TPT'], ['cong_ty:TK', 'TK'], ['nhom', SCOPE.nhom], ['nhan_vien', SCOPE.nhan_vien]] }, { k: 'y', ten: 'Năm', ds: years.map(x => [x, 'Năm ' + x]) }],
      xong: c => { st.sc = c.sc; if (st.y !== c.y) st.open = null; st.y = c.y; goals(v); } });
    // GY_0127_526: chạm kỳ nào thì điều chỉnh và chia xuống ngay trong một phiếu
    $$('[data-gd]', v).forEach(b => { b.onclick = () => goalSheet(S.sales_goals.find(x => x.id === Number(b.dataset.gd))); });
    $$('[data-tg]', v).forEach(b => { b.onclick = () => { const id = Number(b.dataset.tg); st.open = open.has(id) ? st.open.filter(x => x !== id) : [...st.open, id]; goals(v); }; });
    const nb = $('[data-new]', v); if (nb) nb.onclick = () => goalSheet(null, { y: st.y, chiTong: true });
    D.ganChot(v, Number(st.y));
    $('[data-nhanh]', v)?.addEventListener('click', () => giaoNhanh({ y: Math.max(Number(st.y), Number(t.slice(0, 4))), ...(Number(st.y) > Number(t.slice(0, 4)) ? { pt: 'nam' } : {}) }));
    $$('[data-edit]', v).forEach(b => { b.onclick = () => goalSheet(S.sales_goals.find(g => g.id === Number(b.dataset.edit))); });
    $$('[data-ls]', v).forEach(b => { b.onclick = () => lichSu(S.sales_goals.find(g => g.id === Number(b.dataset.ls))); });
  }

  // GY_1226_1040: giao nhanh cả đội: chọn kỳ, mỗi người một ô, có số kỳ trước và nút tăng 10%, lưu một lần
  // GY_1226_1254: chọn đúng tháng, quý, năm muốn giao, tới 5 năm sau
  function giaoNhanh(c) {
    // GY_0127_539: người giao chỉ tiêu sửa hết; sales chỉ sửa ô của mình, số đó là đề xuất, chờ người giao chỉ tiêu nhận
    const giao = D.giaoCty(); if (!giao) { if (!D.chotMo()) return D.toast(`${D.chuCty()} phần này`, 'bad'); c = { ...(c || {}), pt: 'nam' }; }
    const t = D.today(), yNay = Number(t.slice(0, 4)), moc = (yy, mm) => new Date(yy, mm - 1, 1, 12);
    c = { pt: 'thang', y: yNay, m: Number(t.slice(5, 7)), q: Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1, ...(c || {}) };
    const pt = c.pt, n = pt === 'nam' ? 12 : pt === 'quy' ? 3 : 1, m0 = pt === 'nam' ? 1 : pt === 'quy' ? (c.q - 1) * 3 + 1 : c.m;
    const dau = lui => { const d = moc(c.y, m0 - lui * n); return [D.ymd(d), monthEnd(d.getFullYear(), d.getMonth() + n)]; };
    const [a, b] = dau(0), [a0, b0] = dau(1), chuaToi = a0 > t;
    const ds = [...(D.giaoCty() ? ['TK', 'TPT'] : []).map(dv => ({ ten: 'CTY ' + dv, scope: 'cong_ty', don_vi: dv, profile_id: null })),
      ...S.profiles.filter(p => p.active && p.role !== 'admin' && D.coGiao(p.id)).sort((p, q) => (giao ? 0 : (q.id === S.me.id) - (p.id === S.me.id))).map(p => ({ ten: p.full_name, scope: 'nhan_vien', don_vi: '', profile_id: p.id }))]
      .map(x => {
        const g = (S.sales_goals || []).find(z => !z.cust_seg && z.dim === 'tong' && z.scope === x.scope && z.period_type === pt && z.date_from === a && (x.scope === 'cong_ty' ? D.dvOf(z) === x.don_vi : z.profile_id === x.profile_id));
        // Kỳ trước chưa tới thì lấy số đã giao cho kỳ đó làm mốc
        const gt = chuaToi && (S.sales_goals || []).find(z => !z.cust_seg && z.dim === 'tong' && z.scope === x.scope && z.period_type === pt && z.date_from === a0 && (x.scope === 'cong_ty' ? D.dvOf(z) === x.don_vi : z.profile_id === x.profile_id));
        const dx = pt === 'nam' && x.profile_id && D.chotMo() ? Number(D.keHoachCua(x.profile_id, c.y).de_xuat) || 0 : 0, toi = x.profile_id === S.me.id;
        return { ...x, g, dx, toi, sua: giao || (toi && !D.khoaKh(S.me.id, c.y)), cu: !giao && !toi ? 0 : chuaToi ? Number(gt?.revenue_target || 0) : actualOf({ ...x, dim: 'tong' }, a0, b0).rev };
      });
    D.sheet({
      title: giao ? 'Giao nhanh cả đội' : `Chỉ tiêu cả đội năm ${c.y}`, sub: giao ? `${perLabel({ date_from: a, date_to: b, period_type: pt })}. Ô để trống thì không giao.` : ds.some(x => x.sua) ? 'Bạn sửa được ô của mình. Số sửa là đề xuất, người giao chỉ tiêu nhận thì mới áp dụng.' : 'Kế hoạch của bạn đang chờ chốt hoặc đã chốt nên chỉ xem.', submit: giao ? 'Lưu chỉ tiêu' : 'Gửi đề xuất',
      body: `<div class="gn-ky">${[...(giao ? [['pt', 'Giao theo', [['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Cả năm']]]] : []), ['y', 'Năm', Array.from({ length: 6 }, (_, i) => [yNay + i, yNay + i])],
          ...(pt === 'thang' ? [['m', 'Tháng', Array.from({ length: 12 }, (_, i) => [i + 1, 'T' + (i + 1)])]] : pt === 'quy' ? [['q', 'Quý', [1, 2, 3, 4].map(x => [x, 'Q' + x])]] : [])]
          .map(([k, ten, o]) => `<label class="field"><span>${ten}</span><select data-ky="${k}">${o.map(([x, l]) => `<option value="${x}" ${String(x) === String(c[k]) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div>
        <div class="gn-ds">${ds.map((x, i) => `<div class="gn-hang${x.sua ? '' : ' xem'}"><span><b>${esc(x.ten)}${x.toi ? ' (bạn)' : ''}</b><small>${x.dx ? `<i class="gn-dx">Đề xuất ${D.short(x.dx)}</i> ` : ''}${!giao && !x.toi ? '' : chuaToi ? (x.cu ? 'Kỳ trước giao ' + D.short(x.cu) : 'Kỳ trước chưa giao') : 'Kỳ trước đạt ' + D.short(x.cu)}</small></span>
          <input name="g${i}" class="money" inputmode="numeric" value="${c.giu?.[x.profile_id || x.don_vi] ?? (!giao && x.toi && x.dx ? D.fmtMoneyInput(x.dx) : x.g ? D.fmtMoneyInput(x.g.revenue_target) : '')}" placeholder="${x.sua ? 'Chỉ tiêu' : 'Chưa giao'}" aria-label="Chỉ tiêu ${esc(x.ten)}" ${x.sua ? '' : 'disabled'}>
          ${x.sua ? `<button type="button" class="btn sm" data-tang="${i}" ${x.cu > 0 ? '' : 'disabled'}>+10%</button>` : ''}</div>`).join('')}</div>
        ${giao ? `<div class="gn-chon"><button type="button" class="btn sm" data-mo-chon aria-expanded="false">+ Thêm, bớt nhân viên</button><div data-khung-chon hidden><p class="small muted">Chạm để chọn người được giao kế hoạch, xong bấm OK.</p><div class="gn-ds-nv">${S.profiles.filter(p => p.active && p.role !== 'admin').map(p => `<button type="button" data-nv-chon="${esc(p.id)}" aria-pressed="${D.coGiao(p.id)}">${esc(p.full_name)}</button>`).join('')}</div><button type="button" class="btn sm primary" data-ok-chon>OK</button></div></div>` : ''}
        <p class="gn-tong" aria-live="polite"></p>`,
      onOpen: f => {
        $$('[data-ky]', f).forEach(k => D.oChon(k, k.dataset.ky === 'm' ? 'sau' : k.dataset.ky === 'y' ? 'buoc' : k.dataset.ky === 'q' ? 'bon' : 'ba')); const gian = ds.map((x, i) => D.oGian(f['g' + i]));
        const tong = () => { gian.forEach(z => z()); $('.gn-tong', f).textContent = `Tổng giao cho nhân viên: ${money(ds.reduce((s2, x, i) => s2 + (x.scope === 'nhan_vien' ? D.parseMoney(f['g' + i].value) : 0), 0))}`; };
        $$('[data-ky]', f).forEach(k => { k.onchange = async () => {
          const moi = { ...c, [k.dataset.ky]: k.dataset.ky === 'pt' ? k.value : Number(k.value) };
          const dangGo = ds.some((x, i) => D.parseMoney(f['g' + i].value) !== Number(x.g?.revenue_target || 0));
          if (dangGo && !(await D.confirm('Đổi kỳ?', 'Số đang nhập cho kỳ này chưa lưu sẽ mất.', 'Đổi kỳ'))) return giaoNhanh(c);
          giaoNhanh(moi);
        }; });
        $$('[data-tang]', f).forEach(n => { n.onclick = () => { f['g' + n.dataset.tang].value = D.fmtMoneyInput(Math.ceil(ds[+n.dataset.tang].cu * 1.1 / 1e5) * 1e5); tong(); }; });
        // Thêm, bỏ người: số đang gõ cho người khác vẫn giữ
        const giu = () => Object.fromEntries(ds.map((x, i) => [x.profile_id || x.don_vi, f['g' + i].value]));
        const hienCo = () => (Array.isArray(S.settings?.khong_giao) ? S.settings.khong_giao : []);
        const moC = $('[data-mo-chon]', f); if (moC) {
          const kc = $('[data-khung-chon]', f); moC.onclick = () => { kc.hidden = !kc.hidden; moC.setAttribute('aria-expanded', String(!kc.hidden)); if (!kc.hidden) kc.scrollIntoView({ block: 'nearest' }); };
          $$('[data-nv-chon]', f).forEach(n => { n.onclick = () => n.setAttribute('aria-pressed', String(n.getAttribute('aria-pressed') !== 'true')); });
          $('[data-ok-chon]', f).onclick = async () => {
            const bo = $$('[data-nv-chon]', f).filter(n => n.getAttribute('aria-pressed') !== 'true').map(n => n.dataset.nvChon), moiBo = bo.filter(x => D.coGiao(x)), k = giu();
            if (bo.length === hienCo().filter(x => S.profiles.some(p => p.id === x && p.active)).length && !moiBo.length) { kc.hidden = true; return; }
            const gs = (S.sales_goals || []).filter(g => !g.parent_id && g.scope === 'nhan_vien' && moiBo.includes(g.profile_id) && g.dim === 'tong' && g.date_from.slice(0, 4) === String(c.y));
            if (gs.length && !(await D.confirm(`Bỏ ${moiBo.map(D.nameOf).join(', ')} khỏi danh sách?`, `Chỉ tiêu năm ${c.y} đã giao cho người này (${money(sum(gs, g => Number(g.revenue_target)))}) bị xoá, kể cả các kỳ nhỏ.`, 'Bỏ khỏi danh sách'))) return giaoNhanh({ ...c, giu: k });
            moiBo.forEach(x => delete k[x]);
            if (await D.attempt(async () => { for (const g of gs) await D.Store.deleteRow('sales_goals', g.id); await D.Store.saveSetting('khong_giao', bo); }, 'Đã lưu danh sách')) await D.refresh(true);
            D.route(); giaoNhanh({ ...c, giu: k });
          };
        }
        f.addEventListener('input', tong); D.moneyBlur(f); tong();
      },
      onSubmit: async f => {
        if (!giao) {
          const i = ds.findIndex(x => x.toi), so = i < 0 || !ds[i].sua ? 0 : D.parseMoney(f['g' + i].value);
          if (!(so > 0) || so === (ds[i].dx || Number(ds[i].g?.revenue_target) || 0)) { D.toast('Chưa nhập số mới ở ô của bạn', 'bad'); return false; }
          const xong = await D.attempt(() => D.Store.keHoachChuyen(S.me.id, Number(c.y), 'de_xuat', '', so), 'Đã gửi đề xuất'); if (xong) { await D.refresh(true); D.route(); } return xong;
        }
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

  // GY_1226_1187, 1189: lịch sử điều chỉnh. Máy chủ tự ghi mỗi lần sửa chỉ tiêu, ở đây chỉ đọc lại (cả các kỳ con)
  const conChau = id => (S.sales_goals || []).filter(x => x.parent_id === id).flatMap(x => [x, ...conChau(x.id)]);
  const TRUONG = { revenue_target: ['Doanh số', x => (x == null ? 'trống' : money(x))], qty_target: ['Số lượng bán', x => (x == null ? 'trống' : num(x))], orders_target: ['Số đơn', x => (x == null ? 'trống' : num(x))], new_customers: ['Khách mới', x => (x == null ? 'trống' : num(x))],
    don_vi: ['Công ty', x => x || 'TK'], cust_seg: ['Nhóm khách', x => SEG[x] || 'Mọi khách'], profile_id: ['Nhân viên', x => (x ? D.nameOf(x) : 'trống')], note: ['Lý do', x => x || 'trống'] };
  async function lichSu(g) {
    const ds = (Array.isArray(g) ? g : [g]).flatMap(x => [x, ...conChau(x.id)]), theo = new Map(ds.map(x => [x.id, x]));
    let rs; try { rs = await D.Store.auditOf('sales_goals', [...theo.keys()]); } catch (e) { return D.toast(e.message || 'Chưa đọc được lịch sử', 'bad'); }
    // Chia xuống tạo nhiều dòng cùng lúc: gom thành một dòng cho dễ đọc
    const gom = [];
    rs.forEach(r => {
      const cuoi = gom[gom.length - 1], phut = String(r.at).slice(0, 16);
      if (r.action === 'tao' && cuoi?.tao && cuoi.phut === phut && cuoi.ai === r.actor_name) { cuoi.n += 1; cuoi.g = theo.get(r.res_id); return; }
      const doi = (r.detail || []).filter(x => TRUONG[x.f] && String(x.old ?? '') !== String(x.new ?? '')).map(x => (x.f === 'note' ? `Lý do: ${x.new || 'bỏ trống'}` : `${TRUONG[x.f][0]}: ${TRUONG[x.f][1](x.old)} thành ${TRUONG[x.f][1](x.new)}`));
      if (r.action === 'tao' || doi.length) gom.push({ tao: r.action === 'tao', phut, at: r.at, ai: r.actor_name, g: theo.get(r.res_id), n: 1, doi });
    });
    // Đổi một loạt kỳ nhỏ cùng lúc cũng gom lại
    const goc = new Set((Array.isArray(g) ? g : [g]).map(x => x.id)), dong = [];
    gom.forEach(x => { const c = dong[dong.length - 1], nho = !x.tao && !goc.has(x.g.id); if (nho && c?.nho && c.phut === x.phut && c.ai === x.ai) c.ds.push(x); else dong.push({ ...x, nho, ds: [x] }); });
    const chu = x => `${Array.isArray(g) && x.g.dim !== 'tong' ? dimText0(x.g) + ', ' : ''}${perLabel(x.g)}. ${x.doi.join('; ')}`;
    D.sheet({ title: 'Lịch sử điều chỉnh', sub: Array.isArray(g) ? '' : esc(`${perLabel(g)} · ${whoText(g)}`),
      body: dong.length ? dong.map(x => `<div class="db-ls"><b>${D.fmtDT(x.at)}${x.ai ? ' · ' + esc(x.ai) : ''}</b><span>${esc(x.tao ? (x.n > 1 ? `Giao ${num(x.n)} chỉ tiêu` : `Giao chỉ tiêu ${Array.isArray(g) && x.g.dim !== 'tong' ? dimText0(x.g) + ', ' : ''}${perLabel(x.g)}`) : x.ds.length > 2 ? `Chia lại ${num(x.ds.length)} kỳ nhỏ bên dưới` : x.ds.map(chu).join('. '))}</span></div>`).join('') : '<p class="small muted">Chưa có lần điều chỉnh nào.</p>' });
  }

  // Bảng trượt: tạo / sửa 1 chỉ tiêu
  // Chỉ tiêu do chính mình lập thì nhân viên cũng sửa và chia được (máy chủ chặn phần còn lại)
  const suaDuoc = g => D.suaMuc(g) || (D.lapDuoc(S.me.id) && g.scope === 'nhan_vien' && g.profile_id === S.me.id && (g.created_by || S.me.id) === S.me.id && ['khach', 'product', 'nhom_sp'].includes(g.dim));
  function goalSheet(g, { y, pre, chiTong, chia } = {}) {
    if (g ? !suaDuoc(g) : !D.giaoCty()) return D.toast(`${D.chuCty()} phần này`, 'bad');
    if (g && g.scope === 'nhan_vien' && D.khoaKh(g.profile_id, g.date_from.slice(0, 4))) return D.toast('Kế hoạch đang chờ chốt hoặc đã chốt nên chưa sửa được', 'bad');
    // Bản 1.1.16: máy chủ chưa chạy SQL 19 thì chưa chia được theo nhóm Đại lý / Dự án: ẩn ô Nhóm khách, giao cho Mọi khách
    if (D.cap19 === undefined && D.Store.hasCol) { D.Store.hasCol('sales_goals', 'cust_seg').then(v => { D.cap19 = v; goalSheet(g, { y, pre, chiTong, chia }); }).catch(() => { D.cap19 = true; goalSheet(g, { y, pre, chiTong, chia }); }); return; }
    if (D.cap19 === false && pre?.cust_seg) { pre = { ...pre, cust_seg: '' }; D.toast('Máy chủ chưa cập nhật nhóm Đại lý / Dự án (SQL 19): kế hoạch này giao cho Mọi khách', 'bad'); }
    const isNew = !g, child = g && g.parent_id;
    const r = g || { period_type: 'nam', scope: 'cong_ty', dim: 'tong', date_from: (y || D.today().slice(0, 4)) + '-01-01', province: '', cust_seg: '', ...(pre || {}) };
    const y0 = r.date_from.slice(0, 4), m0 = Number(r.date_from.slice(5, 7));
    const sel = (name, opts, v, dis) => `<select name="${name}" ${dis ? 'disabled' : ''}>${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const m2o = (key, label, rel, val) => `<label class="field" data-show="${key}"><span>${label}</span><input type="hidden" name="${key}" value="${esc(val ?? '')}" data-rel="${rel}"><input class="m2o-txt" data-m2o-for="${key}" aria-label="${esc(label)}"></label>`;
    const lock = !isNew, kcon = isNew ? [] : conChau(g.id), kc = isNew || g.period_type === 'tuan' ? null : khoiChia(g, !!chia);
    const bodyMoi = `<div class="sp-form">
      <div class="g2f">
        <label class="field"><span>Kỳ</span>${sel('period_type', [['nam', 'Năm'], ['quy', 'Quý'], ['thang', 'Tháng'], ...(r.period_type === 'tuan' ? [['tuan', 'Tuần']] : [])], r.period_type, lock)}</label>
        <label class="field"><span>Năm</span>${sel('year', [...new Set([Number(y0), ...Array.from({ length: 6 }, (_, i) => Number(D.today().slice(0, 4)) + i)])].sort((x, z) => x - z).map(x => [x, x]), y0, lock)}</label>
        <label class="field" data-show="q"><span>Quý</span>${sel('q', [1, 2, 3, 4].map(q => [q, 'Q' + q]), Math.floor((m0 - 1) / 3) + 1, lock)}</label>
        <label class="field" data-show="m"><span>Tháng</span>${sel('m', Array.from({ length: 12 }, (_, i) => [i + 1, 'T' + (i + 1)]), m0, lock)}</label>
      </div>
      ${lock ? `<p class="small muted">${esc(perLabel(r))}${child ? ', là kỳ con nên không đổi kỳ, đối tượng, chiều' : ''}. Muốn đổi kỳ thì xoá rồi giao lại.</p>` : ''}
      <div class="g2f">
        <label class="field"><span>Giao cho</span>${sel('scope', Object.entries(SCOPE).filter(([k]) => k !== 'cong_ty' || D.giaoCty() || r.scope === 'cong_ty'), r.scope, child)}</label>
        <label class="field" data-show="dv"><span>Công ty</span>${sel('don_vi', [['TK', 'TK'], ['TPT', 'TPT']], D.dvOf(r), child)}</label>
        ${m2o('team_id', 'Đội', 'sales_teams', r.team_id)}${m2o('profile_id', 'Nhân viên', 'profiles', r.profile_id)}
      </div>
      <div class="g2f">
        <label class="field" ${chiTong ? 'hidden' : ''}><span>Chỉ tiêu</span>${sel('dim', Object.entries(chiTong ? { tong: 'Tổng' } : { tong: 'Tổng', brand: 'Brand', categ: 'Danh mục', ...(D.nhomSp().length || r.nhom_sp ? { nhom_sp: 'Nhóm sản phẩm' } : {}), product: 'Sản phẩm', tinh: 'Tỉnh', khach: 'Khách' }), r.dim, child)}</label>
        <label class="field" data-show="seg" ${D.cap19 === false ? 'hidden' : ''}><span>Nhóm khách</span>${sel('cust_seg', [['', 'Mọi khách'], ...Object.entries(SEG).filter(([k]) => k !== 'dai_ly_nc' || D.chotMo() || r.cust_seg === k)], r.cust_seg || '', child)}</label>
        <label class="field" data-show="nhom_sp"><span>Nhóm sản phẩm</span>${sel('nhom_sp', [['', 'Chọn nhóm sản phẩm'], ...[...new Set([...D.nhomSp().map(x => x.ten), r.nhom_sp].filter(Boolean))].map(x => [x, x])], r.nhom_sp || '', child)}</label>
        ${m2o('brand_id', 'Brand', 'brands', r.brand_id)}${m2o('categ_id', 'Danh mục sản phẩm', 'product_categories', r.categ_id)}${m2o('product_id', 'Sản phẩm', 'products', r.product_id)}${m2o('province', 'Tỉnh / thành', 'provinces', r.province)}${m2o('customer_id', 'Khách hàng', 'customers', r.customer_id)}
        <p class="small muted sp-kh" data-show="customer_id"></p>
      </div>
      <div class="g2f sp-so">
        <label class="field sp-ds"><span>Doanh số (đ)</span><input name="revenue_target" class="money" inputmode="numeric" value="${r.revenue_target ? D.fmtMoneyInput(r.revenue_target) : ''}" placeholder="0"></label>
        <label class="field"><span>Số lượng bán</span><input name="qty_target" inputmode="decimal" value="${r.qty_target ?? ''}" placeholder="0"></label>
        <label class="field"><span>Số đơn</span><input name="orders_target" inputmode="numeric" value="${r.orders_target ?? ''}" placeholder="0"></label>
        <label class="field"><span>Khách mới</span><input name="new_customers" inputmode="numeric" value="${r.new_customers ?? ''}" placeholder="0"></label>
      </div>
      ${kcon.length ? `<label class="check"><input type="checkbox" name="doi_con"> Đổi luôn ${num(kcon.length)} kỳ nhỏ bên dưới cho cộng đủ chỉ tiêu này</label>` : ''}
      <label class="field sp-gc"><span>Ghi chú</span><input name="note" value="${esc(r.note || '')}" placeholder="${isNew ? '' : 'Lý do điều chỉnh'}"></label></div>`;
    // GY_0127_505, 501: phiếu điều chỉnh: đang ở đâu, đổi thành bao nhiêu, mỗi tháng phải bán bao nhiêu, vì sao đổi
    const nutSo = [-10, -5, 5, 10, 20];
    const bodySua = isNew ? '' : (() => { const at = actualOf(g), m = Number(g.revenue_target) || 0, p = pctOf(at.rev, m);
      return `<div class="sp-form dc"><div class="dc-nay"><div><span>Đang giao</span><b class="num">${m ? money(m) : 'Chưa có'}</b></div><div><span>Đã đạt</span><b class="num">${money(at.rev)}</b><small>${p == null ? '' : p + '%'}</small></div></div>
        <label class="field sp-ds"><span>Chỉ tiêu mới (đ)</span><input name="revenue_target" class="money" inputmode="numeric" value="${m ? D.fmtMoneyInput(m) : ''}" placeholder="0"></label>
        ${m ? `<div class="dc-nhanh" role="group" aria-label="Tăng giảm nhanh">${nutSo.map(x => `<button type="button" data-pt="${x}">${x > 0 ? '+' : ''}${x}%</button>`).join('')}</div>` : ''}
        <p class="dc-nhip" data-nhip aria-live="polite"></p>
        ${kc ? kc.html : ''}
        <div class="field"><span>Vì sao điều chỉnh</span><div class="dc-ly">${['Theo thời vụ', 'Khách tăng nhu cầu', 'Khách giảm nhu cầu', 'Thiếu hàng', 'Giao nhầm số'].map(x => `<button type="button" data-ly="${x}" aria-pressed="false">${x}</button>`).join('')}</div><input name="note" maxlength="200" placeholder="Lý do khác" aria-label="Lý do điều chỉnh"></div>
        <div class="dc-ls" data-dcls></div>
        <details class="dc-them" ${D.giaoCty() ? '' : 'hidden'}><summary>Đổi đối tượng, số lượng, số đơn</summary>${bodyMoi.replace(/^<div class="sp-form">/, '').replace(/<label class="field sp-ds">[\s\S]*?<\/label>/, '').replace(/<label class="check"><input type="checkbox" name="doi_con">[\s\S]*?<\/label>/, '').replace(/<label class="field sp-gc">[\s\S]*?<\/label><\/div>$/, '')}</details></div>`; })();
    const body = isNew ? bodyMoi : bodySua;
    D.sheet({
      title: isNew ? 'Giao chỉ tiêu' : 'Điều chỉnh chỉ tiêu', wide: true,
      sub: isNew ? 'Giao cả năm rồi bấm Chia xuống để có quý, tháng.' : esc(`${whoText(r)} · ${dimText(r)}`),
      body,
      danger: isNew ? null : { label: 'Xoá', run: async () => { const n = (S.sales_goals || []).filter(x => x.parent_id === g.id).length; if (!(await D.confirm('Xoá chỉ tiêu?', `Xoá ${perLabel(g)}${n ? ' và các kỳ con bên dưới' : ''}. Không lấy lại được.`, 'Xoá'))) return false; const ok = await D.attempt(() => D.Store.deleteRow('sales_goals', g.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.route(); } return ok; } },
      onOpen: f => {
        // GY_1226_1280: khách chọn được phải đúng công ty đã khai báo trong hồ sơ khách
        const theoCty = D.coDonVi?.(), khCty = { ...D.REL.customers, items: () => S.customers.filter(c => c.active !== false && (!theoCty || c.don_vi === f.don_vi.value || c.id === g?.customer_id)) };
        $$('[data-m2o-for]', f).forEach(t => { const h = f[t.dataset.m2oFor]; D.m2oField(t, h, { rel: h.dataset.rel === 'customers' ? khCty : h.dataset.rel, noCreate: true }); });
        ['period_type', 'year', 'q', 'm', 'scope', 'don_vi', 'dim', 'cust_seg'].forEach(k => D.oChon(f[k], k === 'm' ? 'sau' : k === 'year' ? 'buoc' : k === 'don_vi' ? 'hai' : k === 'q' ? 'bon' : 'ba'));
        const nhacKh = () => {
          const kh = S.customers.filter(c => c.active !== false), dung = kh.filter(c => c.don_vi === f.don_vi.value).length, chua = kh.filter(c => !c.don_vi).length;
          $('.sp-kh', f).innerHTML = theoCty ? `${num(dung)} khách thuộc ${f.don_vi.value}.${chua ? ` ${num(chua)} khách chưa khai báo công ty nên chưa có trong danh sách. <a href="#/ho-so-thieu">Khai báo</a>` : ''}` : '';
          $('.sp-kh a', f)?.addEventListener('click', () => { D.filter('dx-hoso', { loai: 'khach', thieu: '' }).thieu = 'công ty'; $('#modal').innerHTML = ''; });
        };
        f.don_vi.addEventListener('change', () => { const c = S.customers.find(x => x.id === Number(f.customer_id.value)); if (theoCty && c && c.don_vi !== f.don_vi.value) { f.customer_id.value = ''; const t = $('[data-m2o-for="customer_id"]', f); t._m2o?.set?.(null); t.value = ''; } nhacKh(); });
        nhacKh();
        const sync = () => {
          const pt = f.period_type.value, sc = f.scope.value, dim = f.dim.value;
          const show = { q: pt === 'quy', m: pt === 'thang', dv: sc === 'cong_ty' || (dim === 'khach' && !!theoCty && !child), team_id: sc === 'nhom', profile_id: sc === 'nhan_vien', brand_id: dim === 'brand', categ_id: dim === 'categ', product_id: dim === 'product', nhom_sp: dim === 'nhom_sp', province: dim === 'tinh', customer_id: dim === 'khach', seg: dim !== 'khach' };
          if (D.cap19 === false) show.seg = false;   // bản 1.1.16: chưa chạy SQL 19 thì không chia nhóm khách
          $$('[data-show]', f).forEach(el => { el.hidden = !show[el.dataset.show]; });
          if (child || lock) { ['team_id', 'profile_id', 'brand_id', 'categ_id', 'product_id', 'province', 'customer_id'].forEach(k => { const t = $(`[data-m2o-for="${k}"]`, f); if (t) t.disabled = !!child; }); }
        };
        ['period_type', 'scope', 'dim'].forEach(k => f[k].addEventListener('change', sync)); sync();
        // GY_1226_1309: giao năm theo khách hoặc sản phẩm thì mở bảng có sẵn cả danh sách để nhập một lần
        const moBang = () => { if (isNew && f.period_type.value === 'nam' && ['khach', 'product', 'nhom_sp'].includes(f.dim.value) && f.scope.value !== 'nhom') D.bangMuc(f.dim.value, { y: Number(f.year.value), nv: f.scope.value === 'nhan_vien' ? f.profile_id.value : '', dv: f.scope.value === 'cong_ty' ? f.don_vi.value : '' }); };
        f.dim.addEventListener('change', moBang); if (isNew && !g) setTimeout(moBang);
        D.moneyBlur(f); kc?.mo(f);
        if (!isNew) {
          const m = Number(g.revenue_target) || 0, at = actualOf(g).rev, t = D.today(), het = t > g.date_to, tu = t > g.date_from ? t : g.date_from, con = het ? 0 : D.ngayLam(tu, g.date_to), thang = het ? 0 : Math.max(1, Math.round(days(tu, g.date_to) / 30.4));
          const ds0 = S.orders.filter(o => counted().includes(o.status) && (g.scope !== 'nhan_vien' || D.salesOf(o) === g.profile_id) && (g.dim !== 'khach' || o.partner_id === g.customer_id)), tb = ds0.length ? sum(ds0, goodsAmt) / ds0.length : 0;
          const nhip = () => { const x = D.parseMoney(f.revenue_target.value), thieu = x - at, doi = m ? Math.round((x / m - 1) * 1000) / 10 : 0;
            $('[data-nhip]', f).innerHTML = !(x > 0) ? 'Nhập chỉ tiêu mới.' : `${m && x !== m ? `<b class="${x > m ? 'len' : 'xuong'}">${x > m ? 'Tăng' : 'Giảm'} ${D.short(Math.abs(x - m))} (${D.pctTxt(Math.abs(doi))}%)</b>` : ''}${thieu <= 0 ? '<span>Đã đạt mức này.</span>' : het ? `<span>Kỳ đã hết, thiếu ${D.short(thieu)}.</span>` : `<span>Còn phải bán <b>${D.short(thieu)}</b>${thang > 1 ? `, mỗi tháng <b>${D.short(thieu / thang)}</b>` : con ? `, mỗi ngày làm việc <b>${D.short(thieu / con)}</b>` : ''}${tb > 0 ? `, khoảng <b>${num(Math.ceil(thieu / (thang > 1 ? thang : 1) / tb))} đơn</b>${thang > 1 ? ' mỗi tháng' : ''} cỡ ${D.short(tb)}` : ''}.</span>`}`; $$('[data-pt]', f).forEach(b => b.setAttribute('aria-pressed', String(m > 0 && x !== m && x === moc(b.dataset.pt)))); };
          const moc = p => Math.round(m * (1 + Number(p) / 100) / 1e5) * 1e5 || Math.round(m * (1 + Number(p) / 100));
          $$('[data-pt]', f).forEach(b => { b.onclick = () => { f.revenue_target.value = D.fmtMoneyInput(moc(b.dataset.pt)); nhip(); kc?.doiSo(); }; });
          $$('[data-ly]', f).forEach(b => { b.onclick = () => { const bat = b.getAttribute('aria-pressed') !== 'true'; $$('[data-ly]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b && bat))); f.note.value = bat ? b.dataset.ly : ''; }; });
          f.note.addEventListener('input', () => $$('[data-ly]', f).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ly === f.note.value.trim()))));
          f.revenue_target.addEventListener('input', () => { nhip(); kc?.doiSo(); }); nhip();
          D.Store.auditOf('sales_goals', [g.id]).then(rs => { const e = $('[data-dcls]', f), d = rs.map(r => ({ r, x: (r.detail || []).find(z => z.f === 'revenue_target'), n: (r.detail || []).find(z => z.f === 'note')?.new })).filter(z => z.x && z.r.action !== 'tao').slice(0, 3); if (e && d.length) e.innerHTML = `<b>Đã điều chỉnh</b>${d.map(({ r, x, n }) => `<p><span>${D.fmtDT(r.at)}${r.actor_name ? ' · ' + esc(r.actor_name) : ''}</span>${D.short(x.old)} thành <b>${D.short(x.new)}</b>${n ? '. ' + esc(n) : ''}</p>`).join('')}`; }).catch(() => {});
        }
      },
      onSubmit: async f => {
        const row = { id: g?.id, note: f.note.value.trim() || g?.note || '', revenue_target: D.parseMoney(f.revenue_target.value),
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
            province: dim === 'tinh' ? f.province.value : '', customer_id: dim === 'khach' ? Number(v('customer_id')) || null : null, ...(dim === 'nhom_sp' || g?.nhom_sp ? { nhom_sp: dim === 'nhom_sp' ? f.nhom_sp.value : '' } : {}) });
          // Chỉ gửi nhóm khách khi có chọn (hoặc đang sửa chỉ tiêu đã có nhóm), để máy chủ chưa chạy SQL 19 vẫn giao chỉ tiêu thường được
          const seg = dim === 'khach' ? '' : f.cust_seg.value;
          if (seg || g?.cust_seg) row.cust_seg = seg;
          if (dim === 'khach' && row.customer_id && D.coDonVi?.() && row.customer_id !== g?.customer_id) {
            const c = S.customers.find(x => x.id === row.customer_id);
            if (c && c.don_vi !== f.don_vi.value) { D.toast(`${c.name} ${c.don_vi ? 'thuộc ' + c.don_vi : 'chưa khai báo công ty'}, không giao cho ${f.don_vi.value} được`, 'bad'); return false; }
          }
          if (sc === 'nhom' && !row.team_id) { D.toast('Chọn đội', 'bad'); return false; }
          if (sc === 'nhan_vien' && !row.profile_id) { D.toast('Chọn nhân viên', 'bad'); return false; }
          if (dim !== 'tong' && !row[{ brand: 'brand_id', categ: 'categ_id', product: 'product_id', tinh: 'province', khach: 'customer_id', nhom_sp: 'nhom_sp' }[dim]]) { D.toast('Chọn ' + DIM[dim].replace('Theo ', ''), 'bad'); return false; }
        }
        if (!(row.revenue_target > 0) && !row.qty_target && !row.orders_target && !row.new_customers) { D.toast('Nhập doanh số hoặc ít nhất 1 chỉ tiêu', 'bad'); return false; }
        if (isNew && (S.sales_goals || []).some(x => !x.parent_id && x.period_type === row.period_type && x.date_from === row.date_from && x.scope === row.scope && x.team_id === row.team_id && x.profile_id === row.profile_id && x.dim === row.dim && x.brand_id === row.brand_id && x.categ_id === row.categ_id && x.product_id === row.product_id && (x.province || '') === row.province && (x.nhom_sp || '') === (row.nhom_sp || '') && x.customer_id === row.customer_id && (x.cust_seg || '') === (row.cust_seg || '') && (x.scope !== 'cong_ty' || D.dvOf(x) === D.dvOf(row)))) { D.toast('Kỳ này đã giao chỉ tiêu giống vậy, bấm Sửa ở dòng đó', 'bad'); return false; }
        if (kc && !(await kc.kiem(row))) return false;
        const ok = await D.attempt(async () => {
          await D.Store.saveRow('sales_goals', row);
          if (!isNew && row.scope === 'cong_ty' && D.dvOf(row) !== D.dvOf(g)) {
            const con = id => (S.sales_goals || []).filter(x => x.parent_id === id).flatMap(x => [x, ...con(x.id)]);
            for (const x of con(g.id)) await D.Store.saveRow('sales_goals', { ...x, don_vi: row.don_vi });
          }
          // Chia lại theo tỷ lệ đang có, từng tầng một, để các kỳ nhỏ cộng đúng bằng kỳ chứa nó
          const chiaLai = async (id, tong) => {
            const con = (S.sales_goals || []).filter(x => x.parent_id === id).sort((x, z) => x.date_from.localeCompare(z.date_from)); if (!con.length || !sum(con, x => Number(x.revenue_target))) return;
            const moi = spread(tong, con.map(x => Number(x.revenue_target)), tong >= 1e6 * con.length ? 1000 : 1);
            for (let i = 0; i < con.length; i++) { await D.Store.saveRow('sales_goals', { ...con[i], ...(row.don_vi && row.scope === 'cong_ty' ? { don_vi: row.don_vi } : {}), revenue_target: moi[i] }); await chiaLai(con[i].id, moi[i]); }
          };
          if (kc) await kc.luu({ ...g, ...row }, () => (row.revenue_target > 0 && row.revenue_target !== (Number(g.revenue_target) || 0) ? chiaLai(g.id, row.revenue_target) : null));
          else if (f.doi_con?.checked && row.revenue_target > 0) await chiaLai(g.id, row.revenue_target);
        }, isNew ? 'Đã giao chỉ tiêu' : 'Đã lưu');
        if (ok && kc?.daChia()) { const st = D.filter('sp-goals', {}); st.open = [...new Set([...(st.open || []), g.id])]; }
        if (ok) { if (isNew && !pre) { const st = D.filter('sp-goals', {}); st.y = row.date_from.slice(0, 4); st.open = null; } await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  // Đổi số của kỳ lớn thì các kỳ nhỏ đã chia đổi theo cùng tỷ lệ
  D.chiaLaiMuc = async (id, tong) => {
    const con = (S.sales_goals || []).filter(x => x.parent_id === id).sort((x, z) => x.date_from.localeCompare(z.date_from)); if (!con.length || !sum(con, x => Number(x.revenue_target))) return;
    const moi = spread(tong, con.map(x => Number(x.revenue_target)), tong >= 1e6 * con.length ? 1000 : 1);
    for (let i = 0; i < con.length; i++) { await D.Store.saveRow('sales_goals', { id: con[i].id, revenue_target: moi[i] }); await D.chiaLaiMuc(con[i].id, moi[i]); }
  };

  // GY_0127_526: khối chia xuống kỳ nhỏ, nằm ngay trong phiếu Điều chỉnh. T() là chỉ tiêu đang gõ ở ô phía trên
  function khoiChia(g0, moSan) {
    const g = g0, lower = LV.slice(LV.indexOf(g.period_type) + 1), exist = (S.sales_goals || []).filter(x => x.parent_id === g.id);
    let f, kieu = moSan ? 'chia' : exist.length ? 'giu' : 'khong', tinh = () => {}, tay = () => null, cachNay = () => 'deu', daChia = false;
    const T = () => D.parseMoney(f.revenue_target.value) || 0, gT = () => ({ ...g, revenue_target: T() });
    const KIEU = [...(exist.length ? [['giu', 'Giữ cách cũ']] : [['khong', 'Không chia']]), ['chia', exist.length ? 'Chia lại' : 'Chia số'], ...(g.scope === 'cong_ty' && g.dim === 'tong' && !g.cust_seg && g.period_type === 'nam' && D.giaoCty() ? [['sales', 'Tổng hợp sales']] : []), ...(exist.length ? [['khong', 'Không chia']] : [])];
    const html = `<section class="dc-chia" data-dcchia><h3>Chia xuống kỳ nhỏ</h3>
        <div class="seg chia-kieu" role="group" aria-label="Cách chia">${KIEU.map(([k, t]) => `<button type="button" data-kieu="${k}" aria-pressed="${k === kieu}">${t}</button>`).join('')}</div>
        ${exist.length ? `<p class="small muted" data-khoi="giu">Đang chia thành ${num(exist.length)} ${PER[exist[0].period_type].toLowerCase()}. Đổi chỉ tiêu thì các kỳ nhỏ đổi theo cùng tỷ lệ.</p>` : ''}
        <p class="small muted" data-khoi="khong">Giữ một chỉ tiêu cho cả ${esc(perLabel(g).toLowerCase())}.${exist.length ? ` ${num(exist.length)} kỳ nhỏ đã chia sẽ bị xoá khi bấm Lưu.` : ''}</p>
        <div data-khoi="chia"><label class="field"><span>Chia thành</span><select name="lv">${lower.map(l => `<option value="${l}" ${l === (exist[0]?.period_type || (g.period_type === 'nam' ? 'thang' : lower[0])) ? 'selected' : ''}>${PER[l]}</option>`).join('')}</select></label>
          <div data-cach><label class="field"><span>Cách chia</span><select name="how"><option value="deu">Chia đều</option><option value="mua">Thời vụ</option><option value="ly">Năm trước</option><option value="tay">Tự nhập</option></select></label>
            <p class="small muted chia-gt" data-gt></p>
            <label class="chia-tang" data-tang hidden>Tăng so với năm trước <input name="tang" class="sp-tang" inputmode="decimal" value="30" aria-label="Phần trăm tăng so với cùng kỳ năm trước"> %</label></div>
          <div class="sp-tay" data-tay></div>
          ${exist.length ? `<p class="banner warn small">${D.icon('alert')}<span>Chia lại sẽ xoá ${num(exist.length)} kỳ nhỏ cũ (kể cả kỳ bên dưới) rồi tạo mới.</span></p>` : ''}</div></section>`;
    const hien = () => $$('[data-khoi]', f).forEach(x => { x.hidden = x.dataset.khoi !== kieu; });
    return {
      html, daChia: () => daChia,
      doiSo: () => { if (kieu === 'chia') tinh(true); },
      mo: form => {
        f = form; D.oChon(f.lv, 'ba'); D.oChon(f.how, 'hai');
        // GY_0127_503: bảng chia luôn hiện đủ mọi kỳ. Gõ thẳng vào ô nào thì tự chuyển sang Tự nhập
        const cach = () => f.how.value;
        const box = $('[data-tay]', f), hangT = () => $$('tr[data-w]', box), tayW = () => hangT().map(r => Number(r.dataset.w) || 0), tot = () => Math.round(sum(tayW(), x => x) * 100) / 100;
        const gan = (r, w, tru) => { r.dataset.w = w; if (tru !== 'p') $('[data-p]', r).value = w ? D.pctTxt(Math.round(w * 100) / 100) : ''; if (tru !== 't') $('[data-t]', r).value = w && T() ? D.fmtMoneyInput(Math.round(T() * w / 100)) : ''; };
        const nhan = (a, b) => (f.lv.value === 'thang' ? 'Tháng ' + Number(a.slice(5, 7)) : f.lv.value === 'quy' ? 'Quý ' + (Math.floor((Number(a.slice(5, 7)) - 1) / 3) + 1) : `${a.slice(8, 10)}/${a.slice(5, 7)} - ${b.slice(8, 10)}/${b.slice(5, 7)}`);
        const cuoiBang = () => { const x = tot(), du = Math.abs(x - 100) < 0.01, con = T() * (100 - sum(tayW(), z => z)) / 100; $('[data-tot]', box).innerHTML = `<b class="${du ? 'ok' : 'bad'}">${D.pctTxt(x)}%</b>`; $('[data-tott]', box).innerHTML = du ? '<b class="ok">Đủ chỉ tiêu</b>' : T() ? `<b class="bad">${con > 0 ? 'Còn thiếu' : 'Dư'} ${D.short(Math.abs(con))}</b>` : ''; };
        const sangTay = () => { if (kieu === 'chia' && f.how.value !== 'tay') { f.how.value = 'tay'; f.how._ve?.(); chu(); } };
        const veBang = ps => {
          box.innerHTML = `<div class="tay-nut"><button type="button" class="btn sm" data-tn="con">Điền phần còn lại</button><button type="button" class="btn sm" data-tn="xoa">Xoá số</button></div>
            <div class="tay-khung"><table class="tay-b"><thead><tr><th>Kỳ</th><th>%</th><th>Số tiền (đ)</th></tr></thead><tbody>${ps.map(([a, b]) => `<tr data-w="0"><th>${nhan(a, b)}</th><td><input data-p class="money qty" inputmode="decimal" placeholder="0" aria-label="Phần trăm ${nhan(a, b)}"></td><td><input data-t class="money qty" inputmode="numeric" placeholder="0" ${T() ? '' : 'disabled'} aria-label="Số tiền ${nhan(a, b)}"></td></tr>`).join('')}</tbody><tfoot><tr><th>Tổng</th><td data-tot></td><td data-tott class="num"></td></tr></tfoot></table></div>`;
          $$('[data-tn]', box).forEach(n => { n.onclick = () => { const rs = hangT(); sangTay(); if (n.dataset.tn === 'xoa') rs.forEach(r => gan(r, 0)); else { const trongO = rs.filter(r => !Number(r.dataset.w)), con = 100 - sum(tayW(), x => x); if (!trongO.length || con <= 0) { D.toast(con <= 0 ? 'Đã đủ hoặc vượt 100%' : 'Không còn ô trống để điền', 'bad'); return; } trongO.forEach(r => gan(r, con / trongO.length)); } cuoiBang(); }; });
        };
        const chu = () => {
          const h = f.how.value, le = D.leTrong(g.date_from, g.date_to); $('[data-tang]', f).hidden = h !== 'ly';
          $('[data-gt]', f).innerHTML = h === 'deu' ? `Theo ngày làm việc, không tính thứ 7, chủ nhật và ${num(le.length)} ngày lễ.` : h === 'mua' ? (D.thoiVu(g.scope === 'nhan_vien' ? g.profile_id : '', g.date_from.slice(0, 4)) ? 'Tháng bán mạnh nhận nhiều hơn, theo mức đã đặt ở mục Thời vụ.' : 'Chưa điền thời vụ, đang dùng mức gợi ý của app.') + ' <button type="button" class="kt-link" data-toi-mua>Mở mục Thời vụ</button>' : h === 'ly' ? 'Mỗi kỳ bằng số năm trước cộng thêm phần trăm dưới đây.' : 'Gõ phần trăm hoặc số tiền, tổng phải đủ 100%.';
        };
        tinh = giuTay => {
          const h = cach(), lv = f.lv.value, doiKy = box.dataset.lv !== lv, { ps } = weights(g, lv, 'deu');
          if (doiKy || !hangT().length) { veBang(ps); box.dataset.lv = lv; }
          if (h !== 'tay' || doiKy) { const p = plan(gT(), lv, h === 'tay' ? 'deu' : h, null, tang(f)), w = T() ? p.map(x => Number(x.revenue_target) / T() * 100) : (() => { const r = weights(g, lv, h).w, W = sum(r, x => x) || 1; return r.map(x => x / W * 100); })(); hangT().forEach((r, i) => gan(r, w[i])); if (h === 'ly' && p.fallback) $('[data-gt]', f).innerHTML = 'Năm trước chưa có doanh số, app tạm chia đều theo ngày làm việc.'; }
          else if (giuTay === true) hangT().forEach(r => gan(r, Number(r.dataset.w)));   // đổi chỉ tiêu thì giữ phần trăm, tính lại tiền
          cuoiBang();
        };
        $$('[data-kieu]', f).forEach(b => { b.onclick = () => { if (b.dataset.kieu === 'sales') { $('#modal').innerHTML = ''; return D.tongHopSales(Number(g.date_from.slice(0, 4))); } kieu = b.dataset.kieu; $$('[data-kieu]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); hien(); if (kieu === 'chia') { chu(); tinh(); } }; });
        f.lv.addEventListener('change', () => tinh()); f.how.addEventListener('change', () => { chu(); tinh(); }); f.tang.addEventListener('input', () => tinh());
        box.oninput = e => { const r = e.target.closest('tr[data-w]'); if (!r) return; sangTay(); if ('p' in e.target.dataset) gan(r, D.parseQty(e.target.value) || 0, 'p'); else gan(r, T() ? D.parseMoney(e.target.value) / T() * 100 : 0, 't'); cuoiBang(); };
        // GY_0127_527: đang chia theo thời vụ thì mở thẳng mục Thời vụ của đúng người
        $('[data-gt]', f).onclick = e => { if (e.target.closest('[data-toi-mua]')) { $('#modal').innerHTML = ''; D.moThoiVu(Number(g.date_from.slice(0, 4)), g.scope === 'nhan_vien' ? g.profile_id : ''); } };
        box.onfocusout = e => { const r = e.target.closest('tr[data-w]'); if (r) gan(r, Number(r.dataset.w)); };
        cachNay = cach; tay = () => (cach() === 'tay' ? { w: tayW(), t: tot() } : null);
        hien(); if (kieu === 'chia') { chu(); tinh(); }
        if (moSan) setTimeout(() => { if (document.activeElement?.blur) document.activeElement.blur(); $('[data-dcchia]', f)?.scrollIntoView({ block: 'start' }); }, 60);
      },
      kiem: async () => {
        if (kieu === 'chia') {
          const t = tay();
          if (t && Math.abs(t.t - 100) >= 0.01) { D.toast(`Tổng tỷ trọng phải bằng 100% (đang ${D.pctTxt(t.t)}%)`, 'bad'); return false; }
          if (t && t.w.some(x => x < 0)) { D.toast('Tỷ trọng không được âm', 'bad'); return false; }
          if (cachNay() === 'ly' && !(tang(f) >= -99 && tang(f) <= 1000)) { D.toast('Nhập mức tăng từ -99 đến 1000%', 'bad'); return false; }
        } else if (kieu === 'khong' && exist.length && !(await D.confirm('Bỏ chia kỳ nhỏ?', `Xoá ${num(exist.length)} kỳ nhỏ của ${perLabel(g)}, giữ lại chỉ tiêu tổng.`, 'Bỏ chia'))) { setTimeout(() => goalSheet(g0)); return false; }
        return true;
      },
      luu: async (g, chiaLai) => {
        if (kieu === 'giu') return chiaLai();
        if (kieu === 'khong') { for (const x of exist) await D.Store.deleteRow('sales_goals', x.id); return; }
        const lv = f.lv.value, p = plan(g, lv, cachNay(), tay()?.w, tang(f));
        for (const x of exist) await D.Store.deleteRow('sales_goals', x.id);
        for (const x of p) {
            await D.Store.saveRow('sales_goals', { period_type: lv, date_from: x.date_from, date_to: x.date_to, parent_id: g.id, scope: g.scope, team_id: g.team_id || null, profile_id: g.profile_id || null,
              dim: g.dim, brand_id: g.brand_id || null, categ_id: g.categ_id || null, product_id: g.product_id || null, province: g.province || '', customer_id: g.customer_id || null, ...(g.nhom_sp ? { nhom_sp: g.nhom_sp } : {}), ...(g.nganh ? { nganh: g.nganh } : {}), ...(g.cust_seg ? { cust_seg: g.cust_seg } : {}), ...(g.don_vi ? { don_vi: g.don_vi } : {}),
              revenue_target: x.revenue_target, qty_target: x.qty_target, orders_target: x.orders_target, new_customers: x.new_customers, note: '' });
        }
        daChia = true;
      }
    };
  }
  // Chia số: làm tròn, kỳ cuối nhận phần dư để tổng khớp kỳ cha
  const spread = (total, w, step) => {
    if (total == null || total === '') return w.map(() => null);
    const T = Number(total), W = sum(w, x => x) || 1;
    const out = w.map(x => Math.floor(T * x / W / step) * step);
    let cuoi = w.length - 1; while (cuoi > 0 && !(w[cuoi] > 0)) cuoi -= 1;   // tuần lẻ chỉ có thứ 7, chủ nhật thì không nhận phần dư
    out[cuoi] = Math.round((T - sum(out.filter((_, i) => i !== cuoi), x => x)) * 1000) / 1000;
    return out;
  };
  const ngayLam = (a, b) => D.ngayLam(a, b);   // GY_1226_1308: trừ thứ 7, chủ nhật và ngày lễ
  const tang = f => D.parseQty(f.tang.value) || 0;
  // Trọng số chia: theo ngày làm việc, hoặc theo doanh số cùng kỳ năm trước (chưa có thì theo ngày làm việc)
  function weights(g, lv, how) {
    const ps = periodsIn(lv, g.date_from, g.date_to);
    let w = ps.map(([a, b]) => ngayLam(a, b)), fallback = false;
    if (how === 'mua') w = ps.map(([a, b]) => D.canMua(a, b, g));
    if (!sum(w, x => x)) w = ps.map(([a, b]) => days(a, b));
    if (how === 'ly') {
      const back = s => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`.replace(/-02-29$/, '-02-28');
      const ly = ps.map(([a, b]) => actualOf(g, back(a), back(b)).rev);
      if (sum(ly, x => x) > 0) w = ly; else fallback = true;
    }
    return { ps, w, fallback };
  }
  // tayW: tỷ trọng % tự nhập (GY-1226-015), cùng thứ tự với các kỳ con
  // GY_1226_1217: theo cùng kỳ năm trước thì mỗi kỳ = số năm trước cộng thêm phan %; kỳ năm trước chưa bán thì chia nhau phần còn lại
  function plan(g, lv, how, tayW, phan = 0) {
    let { ps, w, fallback } = weights(g, lv, how);
    if (how === 'tay' && tayW && tayW.length === ps.length && sum(tayW, x => x) > 0) w = tayW;
    const buoc = Number(g.revenue_target) >= 1e6 * ps.length ? 1000 : 1;
    let rv, thieuNam = 0;
    if (how === 'ly' && !fallback) {
      const co = w.map(x => (x > 0 ? Math.round(x * (1 + phan / 100) / buoc) * buoc : 0)), trong_ = w.map((x, i) => (x > 0 ? 0 : ngayLam(...ps[i])));
      thieuNam = w.filter(x => !(x > 0)).length;
      const con = Math.max(0, Number(g.revenue_target) - sum(co, x => x)), bu = thieuNam && sum(trong_, x => x) ? spread(con, trong_, buoc) : w.map(() => 0);
      rv = co.map((x, i) => x + (bu[i] || 0)); w = rv.some(x => x > 0) ? rv : w;
    } else if (how === 'tay' && tayW) {   // số tiền tự nhập giữ đúng từng đồng, kỳ cuối có số nhận phần lẻ do làm tròn
      rv = w.map(x => Math.round(Number(g.revenue_target) * x / 100)); let c = w.length - 1; while (c > 0 && !(w[c] > 0)) c -= 1; rv[c] += Number(g.revenue_target) - sum(rv, x => x);
    } else rv = spread(g.revenue_target, w, buoc);
    const q = spread(g.qty_target, w, 1), o = spread(g.orders_target, w, 1), n = spread(g.new_customers, w, 1);
    const out = ps.map(([a, b], i) => ({ date_from: a, date_to: b, revenue_target: rv[i] ?? 0, qty_target: q[i], orders_target: o[i], new_customers: n[i] }));
    out.fallback = fallback; out.thieuNam = thieuNam;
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
    const st = D.filter('kh-hd', { seg: '', per: 'nam', dv: '', nv: '' });
    // GY_1226_1124: dv rỗng là mọi công ty, seg rỗng là mọi nhóm; chọn được đúng tháng, quý
    const dv = st.dv ?? '', nv = D.xemTong() ? st.nv || '' : S.me.id, DVS = dv ? [dv] : ['TK', 'TPT'], hopDv = x => DVS.includes(D.dvOf(x));
    const t = D.today(), yNow = Number(t.slice(0, 4)), y = Number(st.y) || yNow, m = Number(st.th) || Number(t.slice(5, 7)), q = Number(st.quy) || Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1;
    const planYears = [yNow - 1, yNow, yNow + 1, yNow + 2, yNow + 3, yNow + 4, yNow + 5];
    // GY_1226_1311: xem được từng tuần của tháng đang chọn
    const tuan = periodsIn('tuan', `${y}-${pad(m)}-01`, monthEnd(y, m)), iT = Math.min(tuan.length - 1, Math.max(0, st.tuan === undefined || st.tuan === '' ? tuan.findIndex(([x, z]) => x <= t && t <= z) : Number(st.tuan)));
    const [a, b] = st.per === 'tuan' ? tuan[iT] : st.per === 'thang' ? [`${y}-${pad(m)}-01`, monthEnd(y, m)] : st.per === 'quy' ? [`${y}-${pad((q - 1) * 3 + 1)}-01`, monthEnd(y, q * 3)] : [`${y}-01-01`, `${y}-12-31`];
    const perTxt = st.per === 'tuan' ? `tuần ${dm(a)} đến ${dm(b)}` : st.per === 'thang' ? `tháng ${m}/${y}` : st.per === 'quy' ? `quý ${q}/${y}` : `năm ${y}`;
    const segOf = g => (g.dim === 'khach' ? custSeg(custOf(g.customer_id)) : g.cust_seg || '');
    // Chưa giao riêng cho kỳ đang xem thì app tự chia từ kỳ lớn hơn; goc là dòng thật để sửa
    const ao = g => { const p = D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b); return { ...g, goc: g, date_from: a, date_to: b, period_type: st.per, revenue_target: p.m, qty_target: p.q, tu: p.tu }; };
    const gs = D.mucGoc(g => canSee(g) && (!st.seg || segOf(g) === st.seg) && (nv ? g.scope === 'nhan_vien' && g.profile_id === nv : true)
      && (g.dim === 'khach' ? hopDv(custOf(g.customer_id)) : g.scope === 'nhan_vien' ? !g.don_vi || hopDv(g) : g.scope !== 'cong_ty' || hopDv(g)), a, b).map(ao);
    const mgr = D.isMgr(), seg = st.seg, segName = SEG[seg] ? 'nhóm ' + SEG[seg] : 'mọi nhóm', hopSeg = c => !seg || custSeg(c) === seg;
    const groups = [...new Set([...(S.master_items || []).filter(x => x.kind === 'nhom_khach' && x.active !== false).map(x => x.name), ...S.customers.map(c => c.cust_group || '')])]
      .filter(n => (seg ? custSeg({ cust_group: n }) === seg : n && S.customers.some(c => c.cust_group === n && hopDv(c)))).sort((x, z) => x.localeCompare(z, 'vi'));
    const segCust = S.customers.filter(c => hopSeg(c) && hopDv(c));
    const donKy = (x, z) => DVS.flatMap(k => ordersFor({ scope: 'cong_ty', don_vi: k }, x, z)).filter(o => hopSeg(custOf(o.partner_id)));
    const os = donKy(a, b).filter(o => !nv || D.salesOf(o) === nv);
    const revSeg = sum(os, goodsAmt);
    const pctTxt = p => (p == null ? '-' : p + '%');
    const prog = (g, act) => { const p = pctOf(act, Number(g.revenue_target)); return `<div class="khd-p ${tone(p, g)}">${bar(p, tone(p, g))}<b>${pctTxt(p)}</b></div>`; };
    const who = g => (g.scope === 'cong_ty' ? '' : ` · ${esc(whoText(g))}`);
    const addBtn = (pre, label) => (D.suaMuc({ scope: 'cong_ty', ...pre }) ? `<button type="button" class="btn sm" data-add='${esc(JSON.stringify(pre))}'>${label}</button>` : '');
    // GY_1226_1281: mỗi danh sách mục tiêu có Điều chỉnh và Lịch sử riêng
    const dsMuc = [];
    const MAU_MUC = { 'Khách': '#1f6fd1', 'Sản': '#c2681a', 'Mục': '#c2681a', 'Tỉnh': '#1f8f6b' };   // GY_0127_537, 538
    const card = (title, hint, inner, add, ds = []) => `<section class="card khd-card khd-mau" style="--m:${MAU_MUC[title.split(' ')[0]] || '#1f6fd1'}"><div class="khd-h"><div><h2>${title}</h2><p class="small muted">${hint}</p></div>${add || ''}</div>${inner}${mgr && ds.length ? `<div class="khd-nut khd-duoi"><button type="button" class="btn sm" data-dcm="${dsMuc.push(ds) - 1}" hidden></button><button type="button" class="btn sm" data-lsm="${dsMuc.length - 1}">Lịch sử điều chỉnh</button></div>` : ''}</section>`;
    const empty = txt => `<div class="khd-empty small muted">${txt}</div>`;

    // 1. Kế hoạch doanh số: GY_1226_1034, 1041: một thẻ nói đạt bao nhiêu, nhanh hay chậm, mỗi tháng còn phải bán bao nhiêu
    const tatCaTg = gs.filter(g => g.dim === 'tong');
    // Mọi nhóm: mỗi công ty lấy chỉ tiêu chung; chưa có chỉ tiêu chung thì cộng Đại lý + Dự án, không cộng cả hai
    const tgCty = DVS.flatMap(k => { const x = tatCaTg.filter(g => g.scope === 'cong_ty' && D.dvOf(g) === k), chung = x.filter(g => !g.cust_seg); return chung.length ? chung : x; });
    const tg = nv ? tatCaTg.filter(g => !seg ? !g.cust_seg : true) : seg ? tatCaTg.filter(g => g.scope === 'cong_ty') : tgCty.length ? tgCty : tatCaTg.filter(g => !g.cust_seg);
    const byGroup = groups.map(n => { const o2 = os.filter(o => custOf(o.partner_id)?.cust_group === n); return { n, rev: sum(o2, goodsAmt), buy: new Set(o2.map(o => o.partner_id)).size, all: segCust.filter(c => c.cust_group === n).length }; });
    const moc = tg.reduce((x, g) => x + Number(g.revenue_target), 0), dat = tg.length ? tg.reduce((x, g) => x + actualOf(g).rev, 0) : revSeg;
    const qua = t < a ? 0 : Math.min(1, days(a, t) / days(a, b)), pc = pctOf(dat, moc), thieu = moc - dat;
    const thangCon = Math.max(1, (Number(b.slice(0, 4)) - Number(t.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Math.max(Number(t.slice(5, 7)), y === yNow ? Number(a.slice(5, 7)) : 0) + 1);
    // kỳ liền trước cùng độ dài, để gợi ý số giao
    const [a0, b0] = st.per === 'tuan' ? [addDays(a, -7), addDays(a, -1)] : st.per === 'nam' ? [`${y - 1}-01-01`, `${y - 1}-12-31`] : (() => { const n = st.per === 'quy' ? 3 : 1, d0 = new Date(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1 - n, 1, 12); return [D.ymd(d0), monthEnd(d0.getFullYear(), d0.getMonth() + n)]; })();
    const truoc = sum(donKy(a0, b0).filter(o => !nv || D.salesOf(o) === nv), goodsAmt);
    const goiSo = truoc > 0 ? Math.ceil(truoc * 1.1 / 1e6) * 1e6 : 0;
    const nhip = !tg.length ? '' : thieu <= 0 ? ['ok', 'Đã đạt chỉ tiêu'] : t > b ? ['bad', `Hết kỳ, thiếu ${D.short(thieu)}`]
      : (pc || 0) + 10 >= qua * 100 ? ['ok', `Chạy. Còn thiếu ${D.short(thieu)}`] : ['bad', `Chậm nhịp: thời gian đã qua ${Math.round(qua * 100)}%. Còn thiếu ${D.short(thieu)}`];
    const maxNhom = Math.max(1, ...byGroup.map(x => x.rev));
    const sec1 = `<section class="card khd-tong">
      <div class="khd-so"><div><span>Chỉ tiêu ${perTxt}${tg.some(g => g.tu) && st.per !== 'nam' ? ', tự chia' : ''}</span><b class="num${tg.length ? '' : ' muted'}">${tg.length ? money(tg.some(g => g.tu) ? D.tronMuc(moc) : moc) : 'Chưa giao'}</b></div><div><span>Thực đạt</span><b class="num">${money(dat)}</b></div></div>
      ${tg.length ? `<div class="khd-thanh"><i class="${nhip[0]}" style="width:${Math.min(100, pc || 0)}%"></i>${qua > 0 && qua < 1 ? `<em style="left:${Math.round(qua * 100)}%" title="Mốc thời gian hôm nay"></em>` : ''}</div>
        <p class="khd-nhip ${nhip[0]}"><b>${pctTxt(pc)}</b> ${esc(nhip[1])}${thieu > 0 && t <= b && !['thang', 'tuan'].includes(st.per) ? `. Mỗi tháng cần ${D.short(thieu / thangCon)}` : ''}</p>${mgr ? `<div class="khd-nut">${tg.some(g => D.suaMuc(g.goc || g)) ? '<button type="button" class="btn sm" data-dc>Điều chỉnh</button>' : ''}`+'<button type="button" class="btn sm" data-lsk>Lịch sử</button></div>' : ''}`
        : mgr ? `<p class="khd-nhip">${goiSo ? `Kỳ trước đạt ${D.short(truoc)}. Gợi ý giao ${D.short(goiSo)} (tăng 10%).` : 'Kỳ trước chưa có doanh số để gợi ý.'}</p>
        <div class="khd-nut">${goiSo && dv && !nv && st.per !== 'tuan' && D.giaoCty() ? `<button type="button" class="btn sm primary" data-add='${esc(JSON.stringify({ period_type: st.per, dim: 'tong', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK', revenue_target: goiSo }))}'>Giao theo gợi ý</button>` : ''}${addBtn({ period_type: st.per === 'tuan' ? 'thang' : st.per, dim: 'tong', ...(seg ? { cust_seg: seg } : {}), don_vi: dv || 'TK', ...(nv ? { scope: 'nhan_vien', profile_id: nv } : {}) }, goiSo ? 'Tự nhập' : '+ Giao kế hoạch')}</div>` : ''}
      ${byGroup.length ? `<div class="khd-nhom">${byGroup.map(x => `<div><b>${esc(x.n)}</b><span class="khd-vach"><i style="width:${Math.round(x.rev / maxNhom * 100)}%"></i></span><span class="num">${D.short(x.rev)}</span><small>${num(x.buy)}/${num(x.all)} khách</small></div>`).join('')}</div>` : ''}</section>`;

    // 2. Khách mục tiêu: cộng từ kế hoạch của từng sales; chậm nhất lên đầu
    const lap = D.lapDuoc(nv) && !D.khoaKh(nv, y), chiaBtn = x => (lap && x.gs.length >= 1 && (D.giaoCty() || (x.gs[0].profile_id === S.me.id && (x.gs[0].created_by || S.me.id) === S.me.id)) ? `${x.gs.map(g => `<button type="button" class="btn sm" data-chia="${g.id}">Chia kỳ${x.gs.length > 1 && g.nganh ? ' ' + esc(D.NGANH.find(z => z[0] === g.nganh)?.[1] || '') : ''}</button>`).join('')}` : '');
    const aiTxt = x => { const n = [...new Set(x.gs.map(g => (g.scope === 'cong_ty' ? 'Công ty giao' : D.nameOf(g.profile_id))))]; return n.length > 2 ? `${num(n.length)} người` : n.join(', '); };
    // GY_0127_518, 519: số cộng của cả đội, bấm vào xem từng người đã đặt bao nhiêu, bán được bao nhiêu
    const ctNguoi = (x, hop) => { if (nv || !D.xemTong()) return ''; const t2 = new Map(); x.gs.filter(g => g.scope === 'nhan_vien').forEach(g => t2.set(g.profile_id, (t2.get(g.profile_id) || 0) + D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m));
      return t2.size ? `<details class="khd-ct"><summary>Từng người (${num(t2.size)})</summary>${[...t2].map(([id, m]) => [id, m, sum(os.filter(o => D.salesOf(o) === id), hop)]).sort((x1, z1) => z1[2] - x1[2] || z1[1] - x1[1]).map(([id, m, act]) => `<button type="button" data-xnv="${esc(id)}" style="--m:${D.mauNguoi(id)}"><b>${esc(D.nameOf(id))}</b><span class="num">${D.short(act)} / ${D.short(m)}</span><em>${pctTxt(pctOf(act, m))}</em></button>`).join('')}</details>` : ''; };
    const hopSp = loc => o => sum((o.items || []).filter(i => i.product_id && loc(i.product_id)), i => D.lineAmt(i));
    const thanh = (m, act) => { const p = pctOf(act, m), l = tone(p, { date_from: a, date_to: b }); return `<div class="khd-v"><span class="num">${D.short(act)} / ${D.short(m)}</span><div class="khd-p ${l}">${bar(p, l)}<b>${pctTxt(p)}</b></div></div>`; };
    const cham = (x, z) => (pctOf(x.act, x.m) ?? 999) - (pctOf(z.act, z.m) ?? 999) || z.m - x.m;
    const datKh = new Map(); os.forEach(o => datKh.set(o.partner_id, (datKh.get(o.partner_id) || 0) + goodsAmt(o)));
    const kg = D.gopMuc('khach', a, b, { nv, dv }).map(x => ({ ...x, c: custOf(x.id), act: datKh.get(x.id) || 0 })).filter(x => x.c && hopSeg(x.c) && hopDv(x.c)).sort(cham);
    const nutDat = (dim, ds) => (lap ? `<button type="button" class="btn sm" data-bm="${dim}">${ds.length ? 'Điều chỉnh' : '+ Chọn'}</button>` : '');
    const tongMuc = ds => (ds.length ? `<p class="khd-cong"><span>Cộng ${num(ds.length)} dòng${ds.some(x => x.tu) && st.per !== 'nam' ? ', app tự chia' : ''}</span><b class="num">${money(sum(ds, x => x.m))}</b></p>` : '');
    const sec2 = card('Khách mục tiêu', nv ? `Khách ${segName}, ${perTxt}.` : `Cộng từ kế hoạch của từng sales, ${perTxt}.`,
      // GY_0127_601, 610 đến 613: một danh sách khách duy nhất; nút Chia kỳ, Check-in, Tạo đơn nằm trong phần mở ra
      tongMuc(kg) + (D.khach12(y, { nv, dv, hop: c => hopSeg(c) && hopDv(c), phu: x => (nv ? '' : aiTxt(x)),
        nut: id => { const x = kg.find(z => z.id === id); return `${x ? chiaBtn(x) : ''}${D.checkInAt ? `<button type="button" class="btn sm" data-ci="${id}">${D.openVisit?.()?.customer_id === id ? 'Check-out' : 'Check-in'}</button>` : ''}<a class="btn sm tint" href="#/ban-hang/moi?doi_tac=${id}">Tạo đơn</a>`; } }) || empty(`Chưa có khách mục tiêu cho ${perTxt}.`)),
      nutDat('khach', kg), kg.flatMap(x => x.gs));

    // 3. Sản phẩm mục tiêu: cộng từ kế hoạch của từng sales; chỉ tiêu theo brand, danh mục giao riêng thì hiện dưới
    const datSp = new Map(), slSp = new Map(); os.forEach(o => (o.items || []).forEach(i => { if (!i.product_id) return; datSp.set(i.product_id, (datSp.get(i.product_id) || 0) + D.lineAmt(i)); slSp.set(i.product_id, (slSp.get(i.product_id) || 0) + Number(i.qty || 0)); }));
    const pk = seg ? [] : D.gopMuc('product', a, b, { nv, dv }).map(x => ({ ...x, p: prodOf(x.id), act: datSp.get(x.id) || 0, sl: slSp.get(x.id) || 0 })).filter(x => x.p).sort(cham);
    const pn = gs.filter(g => ['brand', 'categ'].includes(g.dim)), pg = [...pk, ...pn];
    const sec3 = card('Sản phẩm mục tiêu', seg ? 'Mục tiêu sản phẩm tính cho mọi nhóm khách. Chọn Tất cả nhóm ở bộ lọc để xem.' : nv ? `Sản phẩm cần đẩy, ${perTxt}.` : `Cộng từ kế hoạch của từng sales, ${perTxt}.`,
      tongMuc(pk) + (pg.length ? `<div class="khd-list">${pk.map(x => `<div class="khd-row"><a class="khd-n" href="#/san-pham/${x.p.id}"><b>${esc(x.p.name)}</b><span class="small muted">${x.q ? `SL ${num(x.sl)} / ${num(x.q)}` : `Đã bán ${num(x.sl)}`}${nv ? '' : ' · ' + esc(aiTxt(x))}</span></a>${thanh(x.m, x.act)}<div class="khd-a">${chiaBtn(x)}</div>${ctNguoi(x, hopSp(k => k === x.id))}</div>`).join('')}${pn.map(g => { const x = actualOf(g); return `<div class="khd-row"><div class="khd-n"><b>${esc(dimText0(g).replace(/^(Brand|Danh mục) /, ''))}</b><span class="small muted">${{ brand: 'Brand', categ: 'Danh mục' }[g.dim]}${who(g)}</span></div><div class="khd-v"><span class="num">${D.short(x.rev)} / ${D.short(g.revenue_target)}</span>${prog(g, x.rev)}</div><div class="khd-a">${mgr ? `<button type="button" class="btn sm" data-sua="${g.goc.id}">Sửa</button>` : ''}</div></div>`; }).join('')}</div>`
        : empty(`Chưa có sản phẩm mục tiêu cho ${perTxt}.`)),
      seg ? '' : nutDat('product', pk), [...pk.flatMap(x => x.gs), ...pn.map(g => g.goc)]);

    // 3b. Nhóm hàng: xếp theo thứ tự ưu tiên trong danh mục kế hoạch
    const NH = D.nhomSp(), thuTu = new Map(NH.map((x, i) => [x.ten, i])), dcCua = new Map(NH.map(x => [x.ten, x.dc])), datNh = new Map(), slNh = new Map();
    if (NH.length) os.forEach(o => (o.items || []).forEach(i => { const k = i.product_id && D.nhomCua(prodOf(i.product_id)); if (!k) return; datNh.set(k, (datNh.get(k) || 0) + D.lineAmt(i)); slNh.set(k, (slNh.get(k) || 0) + Number(i.qty || 0)); }));
    const ng = seg ? [] : D.gopMuc('nhom_sp', a, b, { nv, dv }).filter(x => x.id).map(x => ({ ...x, act: datNh.get(x.id) || 0, sl: slNh.get(x.id) || 0 })).sort((x, z) => (thuTu.get(x.id) ?? 999) - (thuTu.get(z.id) ?? 999));
    const sec3b = () => card('Mục tiêu sản phẩm', seg ? 'Mục tiêu nhóm sản phẩm tính cho mọi nhóm khách. Chọn Tất cả nhóm ở bộ lọc để xem.' : nv ? `Xếp theo thứ tự ưu tiên, ${perTxt}.` : `Cộng từ kế hoạch của từng sales, ${perTxt}.`,
      tongMuc(ng) + (ng.length ? `<div class="khd-list">${ng.map(x => `<div class="khd-row"><div class="khd-n"><b>${esc(x.id)}</b><span class="small muted">${[dcCua.get(x.id), `Đã bán ${num(x.sl)}`, nv ? '' : aiTxt(x)].filter(Boolean).map(esc).join(' · ')}</span></div>${thanh(x.m, x.act)}<div class="khd-a">${chiaBtn(x)}</div>${ctNguoi(x, hopSp(k => D.nhomCua(prodOf(k)) === x.id))}</div>`).join('')}</div>`
        : empty(`Chưa đặt mục tiêu nhóm sản phẩm cho ${perTxt}.`)),
      seg ? '' : nutDat('nhom_sp', ng), ng.flatMap(x => x.gs));

    // GY_1226_1334: một thẻ Sản phẩm mục tiêu, gồm phần đặt theo nhóm và phần đặt từng sản phẩm
    const sec3c = () => { const r = (h, x) => `<h3 class="khd-h3">${h}</h3>` + x, trong = h => h.replace(/^[\s\S]*?<\/p><\/div>(?:<button[^>]*>[^<]*<\/button>)?<\/div>/, '').replace(/<div class="khd-nut khd-duoi">[\s\S]*$|<\/section>$/, '');
      return card('Sản phẩm mục tiêu', seg ? 'Mục tiêu sản phẩm tính cho mọi nhóm khách. Chọn Tất cả nhóm ở bộ lọc để xem.' : nv ? `Sản phẩm cần đẩy, ${perTxt}.` : `Cộng từ kế hoạch của từng sales, ${perTxt}.`,
        ng.length || pg.length ? (ng.length ? (pg.length ? r('Theo nhóm', trong(sec3b())) : trong(sec3b())) : '') + (pg.length ? (ng.length ? r('Từng sản phẩm', trong(sec3)) : trong(sec3)) : '') : empty(`Chưa có sản phẩm mục tiêu cho ${perTxt}.`),
        seg ? '' : nutDat(pk.length && !ng.length ? 'product' : 'nhom_sp', [...ng, ...pg]), [...ng.flatMap(x => x.gs), ...pk.flatMap(x => x.gs), ...pn.map(g => g.goc)]); };

    // 4. Tỉnh / thành: GY_1226_1310, tự cộng từ các khách đã đặt mục tiêu, không nhập tay
    const theoTinh = new Map(); kg.forEach(x => { const k = x.c.province || ''; const r = theoTinh.get(k) || { ten: k, m: 0, act: 0, n: 0, mua: 0, gs: [], ids: new Set() }; r.gs.push(...x.gs); r.ids.add(x.id); r.m += x.m; r.act += x.act; r.n += 1; r.mua += x.act > 0 ? 1 : 0; theoTinh.set(k, r); });
    const tgv = [...theoTinh.values()].sort(cham);
    const sec4 = card('Tỉnh / thành mục tiêu', `Tự cộng từ các khách đã đặt mục tiêu, ${perTxt}.`,
      tongMuc(tgv) + (tgv.length ? `<div class="khd-list">${tgv.map(r => `<div class="khd-row"><div class="khd-n"><b>${esc(r.ten || 'Khách chưa ghi tỉnh')}</b><span class="small muted">${num(r.mua)}/${num(r.n)} khách mục tiêu đã mua</span></div>${thanh(r.m, r.act)}<div class="khd-a"></div>${ctNguoi(r, o => (r.ids.has(o.partner_id) ? goodsAmt(o) : 0))}</div>`).join('')}</div>`
        : empty('Chọn khách mục tiêu xong, tỉnh tự hiện ở đây.')), '');

    const muc = st.muc || 'khach';
    // GY_1226_1326: ba mục; mục tiêu nhóm nằm trong mục Sản phẩm, sản phẩm lẻ chỉ hiện khi đã đặt
    const MUC = [['khach', 'Khách', kg.length, sec2], ['sp', 'Sản phẩm', ng.length + pg.length, NH.length ? sec3c() : sec3], ['tinh', 'Tỉnh', tgv.length, sec4], ...D.MUC_TONG.map(([k, t2]) => [k, t2, 0, ''])];
    // GY_0127_508: Đội sales, Thời vụ, Tổng hợp (js/ke-hoach-tong.js)
    const ctx = { y, a, b, per: st.per, perTxt, nv, dv, mgr }, mTong = D.MUC_TONG.find(x => x[0] === muc);
    const chonTxt = `${nv && mgr ? D.nameOf(nv) + ' · ' : ''}${dv || 'Cả hai công ty'}${SEG[seg] ? ' · ' + SEG[seg] : ''} · ${perTxt.replace(/^./, c => c.toUpperCase())}`;
    v.innerHTML = `<div class="page-head"><div><h1>Kế hoạch doanh thu thuần</h1></div>
        <div class="acts khd-gop" role="group" aria-label="Chọn kế hoạch"><a href="#/giao-doanh-so">Giao doanh số</a><button type="button" data-khhd>KH Hành động</button></div></div>
      ${D.buocKeHoach(y, { nv, dv })}${D.daiChot(y, nv)}${D.daiTuan(nv)}
      <button type="button" class="db-loc" data-loc aria-label="Chọn công ty, nhóm khách, kỳ"><span><b>${esc(chonTxt)}</b><small>${esc(groups.length ? groups.join(', ') : 'Chưa có nhóm khách')} · ${num(segCust.length)} khách</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button>
      ${sec1}
      <div class="seg khd-muc" role="group" aria-label="Mục tiêu theo">${MUC.map(([k, t2, n]) => `<button type="button" data-muc="${k}" aria-pressed="${muc === k}">${t2}${n ? ` <b>${num(n)}</b>` : ''}</button>`).join('')}</div>
      <div class="khd-mot">${mTong ? mTong[2](ctx) : (MUC.find(x => x[0] === muc) || MUC[0])[3]}</div>`;
    // GY_1226_1249: chạm bên nào bên đó sáng; đóng bảng chọn thì trở lại
    const gop = $$('.khd-gop>*', v); gop.forEach(x => x.addEventListener('pointerdown', () => gop.forEach(z => z.classList.toggle('on', z === x))));
    $('[data-khhd]', v).onclick = () => { D.campaignPick(); const m = $('#modal'), ob = new MutationObserver(() => { if (!m.innerHTML) { ob.disconnect(); gop.forEach(z => z.classList.remove('on')); } }); ob.observe(m, { childList: true }); };
    $('[data-lsk]', v)?.addEventListener('click', () => lichSu(tg.map(g => g.goc || g)));
    const chonDc = ds => {
      if (ds.length === 1) return goalSheet(ds[0]);
      const sh = D.sheet({ title: 'Điều chỉnh chỉ tiêu nào', body: `<div class="qs-list">${ds.map(g => `<button type="button" class="qs-item" data-g="${g.id}"><span>${esc(g.dim === 'tong' ? whoText(g) : dimText0(g))}<small>${esc(g.dim === 'tong' ? dimText(g) : whoText(g))} · ${money(g.revenue_target)}</small></span>${D.tic('chev', 'chev')}</button>`).join('')}</div>` });
      $$('[data-g]', sh.form).forEach(x => { x.onclick = () => { sh.close(); goalSheet(ds.find(g => g.id === Number(x.dataset.g))); }; });
    };
    $('[data-dc]', v)?.addEventListener('click', () => chonDc(tg.map(g => g.goc || g)));
    D.ganChot(v, y); D.ganMucTong(v, ctx, () => giaoNhanh({ pt: 'nam', y }));
    const moBm = dim => D.bangMuc(dim, { y, nv, dv });
    $$('[data-bm]', v).forEach(x => { x.onclick = () => moBm(x.dataset.bm); });
    $$('[data-chia]', v).forEach(x => { x.onclick = () => goalSheet((S.sales_goals || []).find(g => g.id === Number(x.dataset.chia)), { chia: true }); });
    $$('[data-sua]', v).forEach(x => { x.onclick = () => goalSheet((S.sales_goals || []).find(g => g.id === Number(x.dataset.sua))); });
    $$('[data-xnv]', v).forEach(x => { x.onclick = () => { st.nv = x.dataset.xnv; planAction(v); scrollTo(0, 0); }; });
    $$('[data-bk]', v).forEach(x => { x.onclick = () => { const k = x.dataset.bk; if (k === 'sales') return giaoNhanh({ pt: 'nam', y }); if (['khach', 'product', 'nhom_sp'].includes(k)) return moBm(k); if (k === 'nganh') return D.thoiVuNganh(y); if (k === 'chot') return D.tongHopSales(y); if (k === 'ky') st.per = 'thang'; else { st.muc = 'tinh'; } planAction(v); $('.khd-muc', v)?.scrollIntoView({ block: 'center' }); }; });
    $$('[data-lsm]', v).forEach(x => { x.onclick = () => lichSu(dsMuc[x.dataset.lsm]); });
    $('[data-loc]', v).onclick = () => {
      const chon = { dv, seg, per: st.per, y, th: m, quy: q, nv, tuan: iT };
      const hang = (t2, k, ds) => `<div class="lk-nhom" data-hang="${k}"><span>${t2}</span><div>${ds.map(([x, ten]) => `<button type="button" data-k="${k}" data-x="${x}" aria-pressed="${String(chon[k]) === String(x)}">${ten}</button>`).join('')}</div></div>`;
      D.sheet({
        title: 'Xem kế hoạch nào', submit: 'Xem',
        body: (D.xemTong() ? `<label class="field lk-nhom"><span>Kế hoạch của</span><select data-nv><option value="">Cả công ty</option>${S.profiles.filter(p => p.active && p.role !== 'admin').map(p => `<option value="${esc(p.id)}" ${p.id === nv ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : '') + hang('Công ty', 'dv', [['', 'Tất cả'], ['TPT', 'TPT'], ['TK', 'TK']]) + hang('Nhóm khách', 'seg', [['', 'Tất cả'], ...Object.entries(SEG)]) + hang('Kỳ', 'per', [['tuan', 'Tuần'], ['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Cả năm']]) + hang('Tháng', 'th', Array.from({ length: 12 }, (_, i) => [i + 1, 'T' + (i + 1)])) + '<div data-tuan></div>' + hang('Quý', 'quy', [1, 2, 3, 4].map(x => [x, 'Quý ' + x])) + hang('Năm', 'y', planYears.map(x => [x, x])),
        onOpen: f => {
          const veTuan = () => { const ds = periodsIn('tuan', `${chon.y}-${pad(chon.th)}-01`, monthEnd(Number(chon.y), Number(chon.th))); chon.tuan = Math.min(ds.length - 1, Math.max(0, Number(chon.tuan) || 0)); $('[data-tuan]', f).innerHTML = chon.per !== 'tuan' ? '' : hang('Tuần', 'tuan', ds.map(([x, z], i) => [i, `${dm(x)} - ${dm(z)}`])); };
          const hien = () => { $('[data-hang="th"]', f).hidden = !['thang', 'tuan'].includes(chon.per); $('[data-hang="quy"]', f).hidden = chon.per !== 'quy'; veTuan(); gan(); };
          const gan = () => $$('[data-k]', f).forEach(x => { x.onclick = () => { chon[x.dataset.k] = x.dataset.x; $$(`[data-k="${x.dataset.k}"]`, f).forEach(z => z.setAttribute('aria-pressed', String(z === x))); if (x.dataset.k !== 'tuan') hien(); }; });
          hien(); const s = $('[data-nv]', f); if (s) s.onchange = () => { chon.nv = s.value; };
        },
        onSubmit: () => { Object.assign(st, { dv: chon.dv, seg: chon.seg, per: chon.per, y: Number(chon.y), th: Number(chon.th), quy: Number(chon.quy), nv: chon.nv, tuan: Number(chon.tuan) || 0 }); planAction(v); return true; }
      });
    };
    // GY_1226_1317: hàng này ghim khi lướt; đổi mục thì hàng nút đứng yên tại chỗ, không nhảy trang
    $$('[data-muc]', v).forEach(x => { x.onclick = () => {
      const cho = () => $('.khd-muc', v).getBoundingClientRect(), cu = cho().top;
      const ghim = cho().bottom > $('.khd-mot', v).getBoundingClientRect().top + 1;   // đang ghim: danh sách đã trượt xuống dưới hàng nút
      st.muc = x.dataset.muc; planAction(v);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const m = $('.khd-mot', v); if (!m) return;
        const lech = () => (ghim ? m.getBoundingClientRect().top - cu - cho().height - 8 : cho().top - cu), l = lech(); if (Math.abs(l) <= 1) return;
        // mục mới ngắn quá thì chừa thêm chỗ ở cuối trang cho đủ cuộn
        const thieu = window.scrollY + l + window.innerHeight - document.documentElement.scrollHeight; if (thieu > 0) $('.khd-mot', v).style.marginBottom = Math.ceil(thieu) + 'px';
        window.scrollBy(0, l);
      }));
    }; });
    $$('[data-add]', v).forEach(x => { x.onclick = () => { const pre = JSON.parse(x.dataset.add); const d0 = st.per === 'thang' ? `${y}-${pad(m)}-01` : st.per === 'quy' ? `${y}-${pad((q - 1) * 3 + 1)}-01` : `${y}-01-01`; goalSheet(null, { pre: { ...pre, date_from: d0 } }); }; });
    $$('[data-ci]', v).forEach(x => { x.onclick = () => { const c = custOf(Number(x.dataset.ci)); if (c) D.checkInAt(c); }; });
  }

  D.routes['doi-ban-hang'] = (v, [b]) => (b === 'moi' ? (D.isMgr() ? teamPage(v, null) : teams(v)) : b ? teamPage(v, Number(b)) : teams(v));
  D.routes['giao-doanh-so'] = v => goals(v);
  D.routes['ke-hoach-hanh-dong'] = v => planAction(v);
  D.goalActual = actualOf;
})();
