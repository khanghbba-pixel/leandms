// Bản 1.1.125 (GY_1226_1283): gợi ý chiến lược theo số thật của từng người, bám kế hoạch doanh thu thuần (công ty, nhân viên, khách, sản phẩm, tỉnh).
// Chỉ đọc dữ liệu đang có trên máy và tính tại chỗ, không gửi đi đâu.
(() => {
  'use strict';
  const D = window.DMS;
  const { esc, num, S, sum } = D;
  const NGAY = 864e5, dt = s => new Date(s + 'T12:00:00');
  const ngayLam = (a, b) => D.ngayLam(a, b);
  const soNgay = (a, b) => Math.round((dt(b) - dt(a)) / NGAY) + 1;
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

  // k: {ky, a, b}; truoc: ba kỳ liền trước [{a, b}]
  D.chienLuoc = ({ ky, a, b, dv = '', nv = '', truoc = [] }) => {
    const { kh, don } = phan(dv, nv), ids = new Set(kh.map(c => c.id)), t = D.today(), qua = t > b, conLam = qua ? 0 : ngayLam(t > a ? t : a, b);
    const trongKy = don.filter(o => chot(o) && o.order_date >= a && o.order_date <= b), dat = sum(trongKy, thuan);
    const mt = mucTong(ky, a, b, dv, nv), suc = truoc.length ? sum(truoc, k => dtDon(don, k.a, k.b)) / truoc.length : 0;
    // Khách, sản phẩm có mục tiêu mà kỳ này chưa đủ
    const thieuCua = dim => D.gopMuc(dim, a, b, { nv, dv }).map(x => ({ g: { customer_id: x.id, product_id: x.id }, thieu: x.m - (dim === 'khach' ? sum(trongKy.filter(o => o.partner_id === x.id), thuan) : sum(trongKy.flatMap(o => o.items || []).filter(i => i.product_id === x.id), D.lineAmt)) })).filter(x => x.thieu > 1000).sort((x, z) => z.thieu - x.thieu);
    const K = [], T = [], L = [], them = (ds, viec, cach, ai = [], href = '') => ds.push({ viec, cach, ai: ai.slice(0, 3), con: Math.max(0, ai.length - 3), href });
    // Gợi ý dựa trên giá vốn: khi giao thành việc chỉ ghi tên hàng, không chép mức lãi (việc thì người không có quyền Xem lợi nhuận cũng đọc được)
    const kin = (ds, giao) => { ds[ds.length - 1].giao = giao; };
    const kh1 = (c, phu = '') => ({ ten: c.name, phu, href: '#/khach-hang/' + c.id, id: c.id });
    // ---- Khách
    const bg = don.filter(o => o.status === 'moi').sort((x, z) => Number(z.total) - Number(x.total));
    if (bg.length) them(K, `Chốt ${num(bg.length)} báo giá đang chờ`, `Trị giá ${D.short(sum(bg, o => Number(o.total) || 0))}. Gọi từng khách, hẹn ngày chốt cụ thể.`, bg.map(o => ({ ten: o.partner_name || 'Khách lẻ', phu: D.short(o.total), href: '#/ban-hang/' + o.id })), '#/ban-hang?status=moi');
    const khThieu = thieuCua('khach').filter(x => ids.has(x.g.customer_id));
    if (khThieu.length) them(K, 'Bán thêm cho khách mục tiêu còn thiếu', 'Chào đúng hàng khách hay lấy, hỏi lịch nhập lần tới.', khThieu.map(x => kh1(khach(x.g.customer_id), 'thiếu ' + D.short(x.thieu))));
    const lau = kh.map(c => ({ c, s: D.custStats(c) })).filter(x => x.s.since != null && x.s.since > (x.s.n >= 3 && x.s.cycle ? Math.max(14, x.s.cycle * 1.5) : 30)).sort((x, z) => z.s.revenue / z.s.n - x.s.revenue / x.s.n);
    if (lau.length) them(K, `Gọi lại ${num(lau.length)} khách lâu chưa mua`, 'Gọi khách có đơn lớn trước. Hỏi hàng còn bao nhiêu, cần thêm gì.', lau.map(x => kh1(x.c, `${num(x.s.since)} ngày`)), '#/viec-hom-nay');
    // Tỉnh cộng từ các khách đã đặt mục tiêu (GY_1226_1310)
    const tT = new Map(); thieuCua('khach').forEach(x => { const p = khach(x.g.customer_id)?.province; if (p && ids.has(x.g.customer_id)) tT.set(p, (tT.get(p) || 0) + x.thieu); });
    const tinh = [...tT].sort((x, z) => z[1] - x[1]).map(([province, thieu]) => ({ g: { province }, thieu }))[0];
    if (tinh) { const o = kh.filter(c => c.province === tinh.g.province), mua = new Set(trongKy.map(x => x.partner_id)), chua = o.filter(c => !mua.has(c.id)); them(K, `${chua.length ? 'Ghé thêm khách' : 'Mở khách mới'} ở ${tinh.g.province}`, `Tỉnh này còn thiếu ${D.short(tinh.thieu)}, đã có ${num(o.length - chua.length)}/${num(o.length)} khách mua.`, chua.map(c => kh1(c))); }
    const moi = kh.filter(c => !D.custStats(c).n);
    if (moi.length) them(K, `Mở đơn đầu cho ${num(moi.length)} khách mới`, 'Chọn 2 đến 3 khách gần nhau, ghé trong tuần.', moi.map(c => kh1(c)));
    // GY_1226_1307: thêm các cách kéo khách hợp với đội, đủ 3 đến 5 việc; việc nào không có khách thật để làm thì không hiện
    const mot = kh.map(c => ({ c, s: D.custStats(c) })).filter(x => x.s.n === 1 && x.s.since > 14 && x.s.since <= 120).sort((x, z) => z.s.revenue - x.s.revenue);
    if (mot.length) them(K, `Kéo ${num(mot.length)} khách mới mua một lần quay lại`, 'Hỏi hàng lần trước dùng sao, chào đúng món đó kèm phụ kiện.', mot.map(x => kh1(x.c, `${num(x.s.since)} ngày`)));
    const dt2 = (S.customer_markets || []).filter(m => ids.has(m.customer_id) && Number(m.price) > 0 && String(m.seen_date || '') >= D.ymd(new Date(+dt(t) - 120 * NGAY))), dtKh = [...new Set(dt2.map(m => m.customer_id))].map(khach).filter(Boolean);
    if (dtKh.length) them(K, `Giành khách đang lấy hàng hãng khác`, `${num(dtKh.length)} khách đã cho biết giá đang mua. Mở So giá, chào món mình có giá tốt hơn trước.`, dtKh.map(c => kh1(c, dt2.find(m => m.customer_id === c.id)?.supplier_name || '')), D.isMgr() ? '#/so-gia' : '');
    const than = kh.map(c => ({ c, s: D.custStats(c) })).filter(x => x.s.n >= 3 && x.s.since <= 45).sort((x, z) => z.s.revenue - x.s.revenue).slice(0, 3);
    if (than.length) them(K, 'Nhờ khách thân giới thiệu cửa hàng quen', 'Mỗi tuần xin một khách thân một mối mới, tạo hồ sơ và hẹn ghé trong 3 ngày.', than.map(x => kh1(x.c, `${num(x.s.n)} đơn`)));
    // ---- Doanh thu
    const tb = trongKy.length ? dat / trongKy.length : 0;
    if (mt > 0) {
      const con = mt - dat;
      if (con <= 0) them(T, `Giữ nhịp, đã đạt ${Math.round(dat / mt * 100)}%`, 'Đủ kế hoạch rồi. Dồn sức cho hàng và khách còn thiếu bên dưới.');
      else if (qua || !conLam) them(T, `Bù ${D.short(con)} vào kỳ sau`, `Kỳ này đạt ${D.short(dat)} trên kế hoạch ${D.short(mt)}.`);
      else {
        them(T, `Mỗi ngày bán ${D.short(con / conLam)}`, `Còn thiếu ${D.short(con)}, còn ${num(conLam)} ngày làm việc${tb ? `, khoảng ${num(Math.ceil(con / tb))} đơn cỡ hiện tại` : ''}.`);
        if (suc > 0 && mt > suc * 1.3) them(T, 'Tìm thêm khách mới', `Kế hoạch cao hơn sức bán gần đây ${Math.round((mt / suc - 1) * 100)}% (bình quân ${D.short(suc)} một kỳ), chỉ bán cho khách cũ sẽ khó đủ.`);
      }
    } else them(T, suc > 0 ? `Đặt kế hoạch khoảng ${D.short(suc * 1.1)}` : 'Đặt kế hoạch cho kỳ này', suc > 0 ? `Bình quân ${num(truoc.length)} kỳ gần đây bán ${D.short(suc)}, cộng thêm 10%.` : 'Chưa đủ số bán để gợi ý mức giao.', [], '#/giao-doanh-so');
    const muaSp = pid => new Set(don.filter(o => chot(o) && (o.items || []).some(i => i.product_id === pid)).map(o => o.partner_id));
    const sp = thieuCua('product')[0];
    if (sp) { const p = S.products.find(x => x.id === sp.g.product_id), tung = [...muaSp(sp.g.product_id)].map(khach).filter(c => c && ids.has(c.id)), kyNay = new Set(trongKy.filter(o => (o.items || []).some(i => i.product_id === sp.g.product_id)).map(o => o.partner_id)), hoi = tung.filter(c => !kyNay.has(c.id)); if (p) them(T, `Đẩy ${p.name}`, `Còn thiếu ${D.short(sp.thieu)}.${hoi.length ? ' Gọi khách từng mua mà kỳ này chưa lấy.' : ''}`, hoi.map(c => kh1(c)), '#/san-pham/' + p.id); }
    // Hàng đang bán chạy mà khách quen chưa lấy, chỉ gợi ý hàng còn tồn
    const moc90 = D.ymd(new Date(+dt(t) - 90 * NGAY)), dem = new Map();
    don.filter(o => chot(o) && o.order_date >= moc90).forEach(o => (o.items || []).forEach(i => { if (i.product_id && Number(i.price) > 0) { if (!dem.has(i.product_id)) dem.set(i.product_id, new Set()); dem.get(i.product_id).add(o.partner_id); } }));
    const chay = [...dem].filter(([id, k]) => k.size >= 2 && id !== sp?.g.product_id && D.calc.qty(id) > 0).sort((x, z) => z[1].size - x[1].size)[0];
    if (chay) { const p = S.products.find(x => x.id === chay[0]), quen = kh.filter(c => !chay[1].has(c.id) && D.custStats(c).n).sort((x, z) => D.custStats(z).revenue - D.custStats(x).revenue); if (p && quen.length) them(T, `Chào thêm ${p.name}`, `${num(chay[1].size)} khách đã lấy trong 90 ngày, kho còn ${num(D.calc.qty(p.id))} ${p.unit || 'cái'}. Khách quen chưa lấy:`, quen.map(c => kh1(c)), '#/san-pham/' + p.id); }
    // ---- Lợi nhuận
    const so = D.calc.ledger('customer'), no = kh.map(c => ({ c, q: so[c.id]?.balance > 0 ? D.agingLate(so[c.id]) : 0 })).filter(x => x.q > 0).sort((x, z) => z.q - x.q);
    if (no.length) them(L, `Thu ${D.short(sum(no, x => x.q))} nợ quá hạn`, 'Thu trước rồi mới giao thêm hàng.', no.map(x => kh1(x.c, D.short(x.q))), '#/thu-no');
    const ckOf = ds => { let g = 0, n = 0; ds.forEach(o => { (o.items || []).forEach(i => { if (Number(i.price) > 0) { g += Number(i.qty) * Number(i.price); n += D.lineAmt(i); } }); n -= Number(o.discount) || 0; }); return g ? (1 - n / g) * 100 : 0; };
    const ck1 = ckOf(trongKy), ck0 = truoc[0] ? ckOf(don.filter(o => chot(o) && o.order_date >= truoc[0].a && o.order_date <= truoc[0].b)) : 0, le = x => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
    if (trongKy.length) them(L, ck1 > ck0 + 1 && ck0 > 0 ? 'Rà lại đơn giảm giá sâu' : 'Giữ chiết khấu trong khung', `Đang giảm bình quân ${le(ck1)}%${ck0 ? `, kỳ trước ${le(ck0)}%` : ''}. Vượt khung thì xin duyệt trước.`);
    if (D.canSeeMargin()) {
      const lai = new Map(); trongKy.forEach(o => (o.items || []).forEach(i => { const p = S.products.find(x => x.id === i.product_id), v = Number(i.unit_cost) || Number(p?.cost) || 0, r = D.lineAmt(i); if (!p || !v || !(r > 0)) return; const x = lai.get(p.id) || { p, r: 0, v: 0 }; x.r += r; x.v += v * Number(i.qty); lai.set(p.id, x); }));
      const xep = [...lai.values()].map(x => ({ ...x, t: (x.r - x.v) / x.r * 100 })).sort((x, z) => z.t - x.t), tot = xep.filter(x => D.calc.qty(x.p.id) > 0).slice(0, 2), xau = xep.filter(x => x.t < 5).slice(-2);
      if (tot.length && tot[0].t > 0) them(L, 'Bán hàng lãi cao trước', 'Hàng còn tồn, chào đầu tiên khi gặp khách.', tot.map(x => ({ ten: x.p.name, phu: `lãi ${Math.round(x.t)}%`, href: '#/san-pham/' + x.p.id }))), kin(L, 'Ưu tiên chào các món này');
      if (xau.length) them(L, 'Xem lại giá bán', 'Mấy món này gần như không có lãi.', xau.map(x => ({ ten: x.p.name, phu: `lãi ${Math.round(x.t)}%`, href: '#/san-pham/' + x.p.id }))), kin(L, 'Xem lại giá bán');
    }
    return { kh: K.slice(0, 5), dt: T.slice(0, 3), ln: L.slice(0, 3), dat, mt, suc, conLam, qua };
  };

  // GY_1226_1293: mỗi gợi ý là một việc: làm gì, làm sao, làm với ai; bấm là mở đúng khách hoặc giao luôn thành việc có hạn
  D.chienLuocMuc = (ds, v) => `<ol class="cl-ds">${ds.map((x, i) => `<li><b>${esc(x.viec)}</b>${x.cach ? `<p>${esc(x.cach)}</p>` : ''}${x.ai?.length ? `<div class="cl-ai">${x.ai.map(k => `<a href="${esc(k.href)}">${esc(k.ten)}${k.phu ? `<small>${esc(k.phu)}</small>` : ''}</a>`).join('')}${x.con ? `<span>và ${num(x.con)} nữa</span>` : ''}</div>` : ''}<div class="cl-nut">${x.href ? `<a href="${esc(x.href)}">Mở</a>` : ''}<button type="button" data-cl-giao="${v}:${i}">${D.isMgr() ? 'Giao việc' : 'Thêm vào việc của tôi'}</button></div></li>`).join('')}</ol>`;
  D.chienLuocGiao = (x, nv) => {
    const mgr = D.isMgr(), ql = x.ai?.map(k => khach(k.id)?.salesperson_id).find(Boolean), chon = nv || ql || S.me.id, han = d => { const n = new Date(+dt(D.today()) + d * NGAY); return D.ymd(n); };
    D.sheet({
      title: mgr ? 'Giao việc' : 'Thêm vào việc của tôi', sub: esc(x.giao || x.viec), submit: 'Lưu việc',
      body: `${mgr ? `<label class="field"><span>Giao cho</span><select name="ai">${S.profiles.filter(p => p.active).map(p => `<option value="${esc(p.id)}" ${p.id === chon ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}
        <div class="field"><span>Hạn làm</span><select name="han">${[[0, 'Hôm nay'], [1, 'Mai'], [3, '3 ngày'], [7, '1 tuần']].map(([n, t]) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <label class="field"><span>Cách làm</span><textarea name="note" rows="4" maxlength="800">${esc((x.giao ? ['Hàng: ' + x.ai.map(k => k.ten).join(', ')] : [x.cach, x.ai?.length ? 'Với: ' + x.ai.map(k => k.ten + (k.phu ? ` (${k.phu})` : '')).join(', ') : '']).filter(Boolean).join('\n'))}</textarea></label>`,
      onOpen: f => D.oChon(f.han),
      onSubmit: async f => {
        const ok = await D.attempt(() => D.Store.saveActivity({ type: 'todo', summary: x.giao || x.viec, note: f.note.value.trim(), due_date: han(Number(f.han.value)), user_id: mgr ? f.ai.value : S.me.id }), 'Đã lưu vào Việc cần làm');
        if (ok !== false) await D.refresh(true);
        return ok;
      }
    });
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
        <span class="cl-v"><i style="width:${Math.min(100, pt || 0)}%"></i></span><span class="cl-s">Đạt <b>${D.short(x.dat)}</b> · ${x.mt ? `được giao <b>${D.short(x.mt)}</b>` : 'chưa giao'} · nên giao <b>${nen ? D.short(nen) : 'chưa đủ số'}</b></span>${truoc ? `<span class="cl-l">Làm trước: ${esc(truoc.viec)}${truoc.ai.length ? ` (${esc(truoc.ai.map(x => x.ten).join(', '))})` : ''}</span>` : ''}</button>`; }).join('')}</section>`;
  };
})();
