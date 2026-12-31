// Bản 1.1.125 (GY_1226_1283): gợi ý chiến lược theo số thật của từng người, bám kế hoạch doanh thu thuần (công ty, nhân viên, khách, sản phẩm, tỉnh).
// Chỉ đọc dữ liệu đang có trên máy và tính tại chỗ, không gửi đi đâu.
(() => {
  'use strict';
  const D = window.DMS;
  const { esc, num, S, sum } = D;
  const NGAY = 864e5, dt = s => new Date(s + 'T12:00:00');
  const ngayLam = (a, b) => { let n = 0; for (let d = dt(a), e = dt(b); d <= e; d = new Date(+d + NGAY)) { const k = d.getDay(); if (k && k !== 6) n += 1; } return n; };
  const soNgay = (a, b) => Math.round((dt(b) - dt(a)) / NGAY) + 1;
  const ten = (ds, n = 3) => ds.slice(0, n).join(', ') + (ds.length > n ? ` và ${num(ds.length - n)} khách khác` : '');
  const khach = id => S.customers.find(c => c.id === id);
  const chot = o => D.DOCS.order.counted.includes(o.status);
  const thuan = o => Number(o.total || 0) - Number(o.shipping_fee || 0);   // cùng cách tính với trang Kế hoạch doanh thu thuần

  // Đơn, khách nằm trong phần đang xem (công ty, nhân viên)
  const phan = (dv, nv) => ({
    kh: S.customers.filter(c => c.active !== false && (!nv || c.salesperson_id === nv) && (!dv || D.dvOf(c) === dv)),
    don: S.orders.filter(o => (!nv || D.salesOf(o) === nv) && (!dv || D.dvOf(o) === dv))
  });
  const dtDon = (ds, a, b) => sum(ds.filter(o => chot(o) && o.order_date >= a && o.order_date <= b), thuan);

  // Chỉ tiêu của kỳ: đúng kỳ thì lấy thẳng; chưa giao đúng kỳ thì lấy kỳ lớn hơn chứa nó, chia theo ngày làm việc
  const muc = (loc, ky, a, b) => {
    const gs = (S.sales_goals || []).filter(g => loc(g) && !g.cust_seg), dung = gs.filter(g => g.period_type === ky && g.date_from === a);
    if (dung.length) return dung.map(g => ({ g, m: Number(g.revenue_target) || 0 }));
    const lon = gs.filter(g => g.date_from <= a && g.date_to >= b).sort((x, z) => soNgay(x.date_from, x.date_to) - soNgay(z.date_from, z.date_to));
    if (!lon.length) return [];
    const dai = soNgay(lon[0].date_from, lon[0].date_to);
    return lon.filter(g => soNgay(g.date_from, g.date_to) === dai).map(g => ({ g, m: (Number(g.revenue_target) || 0) * ngayLam(a, b) / Math.max(1, ngayLam(g.date_from, g.date_to)) }));
  };
  const cuaAi = (dv, nv) => g => (nv ? g.scope === 'nhan_vien' && g.profile_id === nv : g.scope === 'cong_ty' && (!dv || D.dvOf(g) === dv));
  const mucTong = (ky, a, b, dv, nv) => sum(muc(g => g.dim === 'tong' && cuaAi(dv, nv)(g), ky, a, b), x => x.m);
  // Mục tiêu theo khách, sản phẩm, tỉnh: của người đó, hoặc của công ty mà khách thuộc người đó
  const thieuCua = (dim, k, a, b, dv, nv) => {
    const ds = muc(g => g.dim === dim && (!dv || g.scope !== 'cong_ty' || D.dvOf(g) === dv) && (!nv || g.profile_id === nv || g.scope !== 'nhan_vien'), k, a, b);
    return ds.map(({ g, m }) => ({ g, m, dat: D.goalActual(g, a, b).rev })).map(x => ({ ...x, thieu: x.m - x.dat })).filter(x => x.thieu > 1000).sort((x, z) => z.thieu - x.thieu);
  };

  // k: {ky, a, b}; truoc: ba kỳ liền trước [{a, b}]
  D.chienLuoc = ({ ky, a, b, dv = '', nv = '', truoc = [] }) => {
    const { kh, don } = phan(dv, nv), ids = new Set(kh.map(c => c.id)), t = D.today(), qua = t > b, conLam = qua ? 0 : ngayLam(t > a ? t : a, b);
    const trongKy = don.filter(o => chot(o) && o.order_date >= a && o.order_date <= b), dat = sum(trongKy, thuan);
    const mt = mucTong(ky, a, b, dv, nv), suc = truoc.length ? sum(truoc, k => dtDon(don, k.a, k.b)) / truoc.length : 0;
    const K = [], T = [], L = [], them = (ds, chu, href) => ds.push({ chu, href });
    // ---- Khách
    const bg = don.filter(o => o.status === 'moi').sort((x, z) => Number(z.total) - Number(x.total));
    if (bg.length) them(K, `Chốt ${num(bg.length)} báo giá đang chờ, trị giá ${D.short(sum(bg, o => Number(o.total) || 0))}: ${ten([...new Set(bg.map(o => o.partner_name || 'Khách lẻ'))])}`, '#/ban-hang?status=moi');
    const khThieu = thieuCua('khach', ky, a, b, dv, nv).filter(x => ids.has(x.g.customer_id));
    if (khThieu.length) them(K, `Khách mục tiêu còn thiếu: ${khThieu.slice(0, 3).map(x => `${khach(x.g.customer_id)?.name} thiếu ${D.short(x.thieu)}`).join(', ')}`, '#/ke-hoach-hanh-dong');
    const lau = kh.map(c => ({ c, s: D.custStats(c) })).filter(x => x.s.since != null && x.s.since > (x.s.n >= 3 && x.s.cycle ? Math.max(14, x.s.cycle * 1.5) : 30)).sort((x, z) => z.s.revenue / z.s.n - x.s.revenue / x.s.n);
    if (lau.length) them(K, `Gọi lại ${num(lau.length)} khách lâu chưa mua, ưu tiên khách đơn lớn: ${lau.slice(0, 3).map(x => `${x.c.name} (${num(x.s.since)} ngày)`).join(', ')}`, '#/viec-hom-nay');
    const tinh = thieuCua('tinh', ky, a, b, dv, nv)[0];
    if (tinh) { const o = kh.filter(c => c.province === tinh.g.province), mua = new Set(trongKy.map(x => x.partner_id)), chua = o.filter(c => !mua.has(c.id)); them(K, `${tinh.g.province} còn thiếu ${D.short(tinh.thieu)}, ${num(o.length - chua.length)}/${num(o.length)} khách đã mua${chua.length ? `. Ghé: ${ten(chua.map(c => c.name))}` : '. Cần mở khách mới ở đây'}`); }
    const moi = kh.filter(c => !D.custStats(c).n);
    if (moi.length && K.length < 4) them(K, `${num(moi.length)} khách chưa có đơn nào, chọn 2 đến 3 khách gần nhau để ghé trong tuần: ${ten(moi.map(c => c.name))}`);
    // ---- Doanh thu
    const tb = trongKy.length ? dat / trongKy.length : 0;
    if (mt > 0) {
      const con = mt - dat;
      if (con <= 0) them(T, `Đã đạt ${Math.round(dat / mt * 100)}% kế hoạch. Giữ nhịp, dồn sức cho sản phẩm và khách còn thiếu bên dưới`);
      else if (qua) them(T, `Kỳ này thiếu ${D.short(con)} so với kế hoạch ${D.short(mt)}`);
      else {
        them(T, `Còn thiếu ${D.short(con)}, còn ${num(conLam)} ngày làm việc${conLam ? `: mỗi ngày cần ${D.short(con / conLam)}${tb ? `, khoảng ${num(Math.ceil(con / tb))} đơn cỡ hiện tại` : ''}` : ''}`);
        if (suc > 0 && mt > suc * 1.3) them(T, `Kế hoạch cao hơn mức bán ${num(truoc.length)} kỳ gần đây ${Math.round((mt / suc - 1) * 100)}% (bình quân ${D.short(suc)}): cần thêm khách mới, không chỉ bán thêm cho khách cũ`);
      }
    } else them(T, suc > 0 ? `Chưa có kế hoạch cho kỳ này. Bình quân ${num(truoc.length)} kỳ gần đây ${D.short(suc)}, nên đặt khoảng ${D.short(suc * 1.1)}` : 'Chưa có kế hoạch và chưa đủ số bán để gợi ý mức giao', '#/giao-doanh-so');
    const muaSp = pid => new Set(don.filter(o => chot(o) && (o.items || []).some(i => i.product_id === pid)).map(o => o.partner_id));
    const sp = thieuCua('product', ky, a, b, dv, nv)[0];
    if (sp) { const p = S.products.find(x => x.id === sp.g.product_id), tung = [...muaSp(sp.g.product_id)].map(khach).filter(c => c && ids.has(c.id)), kyNay = new Set(trongKy.filter(o => (o.items || []).some(i => i.product_id === sp.g.product_id)).map(o => o.partner_id)), hoi = tung.filter(c => !kyNay.has(c.id)); if (p) them(T, `Đẩy ${p.name}: thiếu ${D.short(sp.thieu)}${hoi.length ? `. Khách từng mua, kỳ này chưa lấy: ${ten(hoi.map(c => c.name))}` : ''}`, '#/san-pham/' + p.id); }
    // Hàng đang bán chạy mà khách quen chưa lấy, chỉ gợi ý hàng còn tồn
    const moc90 = D.ymd(new Date(+dt(t) - 90 * NGAY)), dem = new Map();
    don.filter(o => chot(o) && o.order_date >= moc90).forEach(o => (o.items || []).forEach(i => { if (i.product_id && Number(i.price) > 0) { if (!dem.has(i.product_id)) dem.set(i.product_id, new Set()); dem.get(i.product_id).add(o.partner_id); } }));
    const chay = [...dem].filter(([id, k]) => k.size >= 2 && id !== sp?.g.product_id && D.calc.qty(id) > 0).sort((x, z) => z[1].size - x[1].size)[0];
    if (chay) { const p = S.products.find(x => x.id === chay[0]), quen = kh.filter(c => !chay[1].has(c.id) && D.custStats(c).n).sort((x, z) => D.custStats(z).revenue - D.custStats(x).revenue); if (p && quen.length) them(T, `Chào thêm ${p.name}, ${num(chay[1].size)} khách lấy trong 90 ngày, còn ${num(D.calc.qty(p.id))} ${p.unit || 'cái'}. Chưa lấy: ${ten(quen.map(c => c.name))}`, '#/san-pham/' + p.id); }
    // ---- Lợi nhuận
    const so = D.calc.ledger('customer'), no = kh.map(c => ({ c, q: so[c.id]?.balance > 0 ? D.agingLate(so[c.id]) : 0 })).filter(x => x.q > 0).sort((x, z) => z.q - x.q);
    if (no.length) them(L, `Thu ${D.short(sum(no, x => x.q))} nợ quá hạn trước khi giao thêm: ${no.slice(0, 3).map(x => `${x.c.name} ${D.short(x.q)}`).join(', ')}`, '#/thu-no');
    const ckOf = ds => { let g = 0, n = 0; ds.forEach(o => { (o.items || []).forEach(i => { if (Number(i.price) > 0) { g += Number(i.qty) * Number(i.price); n += D.lineAmt(i); } }); n -= Number(o.discount) || 0; }); return g ? (1 - n / g) * 100 : 0; };
    const ck1 = ckOf(trongKy), ck0 = truoc[0] ? ckOf(don.filter(o => chot(o) && o.order_date >= truoc[0].a && o.order_date <= truoc[0].b)) : 0, le = x => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
    if (trongKy.length) them(L, ck1 > ck0 + 1 && ck0 > 0 ? `Chiết khấu bình quân ${le(ck1)}%, cao hơn kỳ trước (${le(ck0)}%). Rà lại đơn giảm sâu trước khi chốt` : `Chiết khấu bình quân ${le(ck1)}%${ck0 ? `, kỳ trước ${le(ck0)}%` : ''}. Giữ trong khung, vượt khung phải xin duyệt`);
    if (D.canSeeMargin()) {
      const lai = new Map(); trongKy.forEach(o => (o.items || []).forEach(i => { const p = S.products.find(x => x.id === i.product_id), v = Number(i.unit_cost) || Number(p?.cost) || 0, r = D.lineAmt(i); if (!p || !v || !(r > 0)) return; const x = lai.get(p.id) || { p, r: 0, v: 0 }; x.r += r; x.v += v * Number(i.qty); lai.set(p.id, x); }));
      const xep = [...lai.values()].map(x => ({ ...x, t: (x.r - x.v) / x.r * 100 })).sort((x, z) => z.t - x.t), tot = xep.filter(x => D.calc.qty(x.p.id) > 0).slice(0, 2), xau = xep.filter(x => x.t < 5).slice(-2);
      if (tot.length && tot[0].t > 0) them(L, `Ưu tiên hàng lãi cao còn tồn: ${tot.map(x => `${x.p.name} (${Math.round(x.t)}%)`).join(', ')}`);
      if (xau.length) them(L, `Xem lại giá bán: ${xau.map(x => `${x.p.name} lãi ${Math.round(x.t)}%`).join(', ')}`);
    }
    return { kh: K.slice(0, 4), dt: T.slice(0, 4), ln: L.slice(0, 4), dat, mt, suc, conLam, qua };
  };

  // Chia kế hoạch công ty theo sức bán thật của từng người, kèm việc nên làm trước
  D.chienLuocDoi = ({ ky, a, b, dv = '', truoc = [] }) => {
    const nguoi = S.profiles.filter(p => p.active).map(p => ({ p, x: D.chienLuoc({ ky, a, b, dv, nv: p.id, truoc }) })).filter(({ p, x }) => x.dat || x.suc || x.mt || S.customers.some(c => c.salesperson_id === p.id));
    if (!nguoi.length) return null;
    const mtCty = mucTong(ky, a, b, dv, ''), tongSuc = sum(nguoi, n => n.x.suc), dich = mtCty || tongSuc * 1.1;
    nguoi.forEach(n => { n.nen = tongSuc > 0 ? Math.round(dich * n.x.suc / tongSuc / 1e5) * 1e5 : 0; n.truoc = n.x.kh[0] || n.x.dt[1] || (n.x.mt ? n.x.dt[0] : n.x.ln[0]); });
    return { nguoi: nguoi.sort((x, z) => z.x.suc - x.x.suc), mtCty, tongSuc, dich };
  };
  D.chienLuocDoiHtml = (r, tenKy) => {
    if (!r) return '';
    const cao = r.mtCty && r.tongSuc ? Math.round((r.mtCty / r.tongSuc - 1) * 100) : 0;
    return `<section class="card cl-doi"><h2>Gợi ý cho từng người</h2><p class="small muted">${r.mtCty ? `Kế hoạch công ty ${esc(tenKy)}: ${D.short(r.mtCty)}${cao > 10 ? `, cao hơn sức bán gần đây ${cao}%` : ''}. Phần nên giao chia theo sức bán ba kỳ gần nhất.` : 'Chưa giao kế hoạch công ty. Phần nên giao lấy sức bán ba kỳ gần nhất cộng 10%.'}</p>
      ${r.nguoi.map(({ p, x, nen, truoc }) => { const m = x.mt || nen, pt = m > 0 ? Math.round(x.dat / m * 100) : null; return `<button type="button" data-cl-nv="${esc(p.id)}"><span class="cl-t"><b>${esc(p.full_name)}</b><em class="${pt == null ? '' : pt >= 100 ? 'ok' : pt < 70 ? 'bad' : 'vua'}">${pt == null ? 'chưa đủ số' : pt + '%'}</em></span>
        <span class="cl-v"><i style="width:${Math.min(100, pt || 0)}%"></i></span><span class="cl-s">Đạt <b>${D.short(x.dat)}</b> · ${x.mt ? `được giao <b>${D.short(x.mt)}</b>` : 'chưa giao'} · nên giao <b>${nen ? D.short(nen) : 'chưa đủ số'}</b></span>${truoc ? `<span class="cl-l">Làm trước: ${esc(truoc.chu)}</span>` : ''}</button>`; }).join('')}</section>`;
  };
})();
