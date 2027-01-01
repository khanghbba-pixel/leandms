// Bản 1.1.141 (GY_0127_508, 504): ba mục Đội sales, Thời vụ, Tổng hợp ở trang Kế hoạch doanh thu thuần, và mức thời vụ 12 tháng.
// Mức thời vụ lưu ở cài đặt thoi_vu. Có mức này thì chỗ nào app tự chia năm ra quý, tháng, tuần đều chia theo mùa; kỳ đã chia tay thì giữ nguyên.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, num, S, sum } = D;
  const pad = n => String(n).padStart(2, '0'), cuoi = (y, m) => D.ymd(new Date(y, m, 0, 12)), thangCua = (y, i) => [`${y}-${pad(i + 1)}-01`, cuoi(y, i + 1)];
  const MUA = [[70, 'Thấp'], [100, 'Thường'], [130, 'Cao']], GOI = [130, 70, 130, 130, 100, 100, 70, 70, 70, 100, 130, 130];
  const tenMua = x => (x < 90 ? 'Thấp' : x > 110 ? 'Cao' : 'Thường'), lopMua = x => (x < 90 ? 'thap' : x > 110 ? 'cao' : '');

  D.thoiVu = () => { const x = S.settings?.thoi_vu; return Array.isArray(x) && x.length === 12 && x.every(v => Number(v) >= 0) && x.some(v => Number(v) > 0) ? x.map(Number) : null; };
  // Sức nặng của một khoảng ngày khi chia theo mùa: ngày làm việc của từng tháng nhân mức mùa của tháng đó
  D.canMua = (a, b, mua = D.thoiVu() || GOI) => { let n = 0, y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7)); while (`${y}-${pad(m)}-01` <= b) { const [x, z] = thangCua(y, m - 1); n += D.ngayLam(x > a ? x : a, z < b ? z : b) * mua[m - 1] / 100; if (++m > 12) { m = 1; y++; } } return n; };
  D.canKy = (a, b) => (D.thoiVu() ? D.canMua(a, b) : D.ngayLam(a, b));

  // Mục tiêu tổng của một người hoặc một công ty: có dòng cả năm thì chỉ lấy dòng cả năm, tránh cộng hai lần với dòng giao riêng từng tháng
  const mucTong = (loc, a, b) => { const gs = D.mucGoc(g => g.dim === 'tong' && !g.cust_seg && loc(g), a, b), nam = gs.filter(g => g.period_type === 'nam'), d = nam.length ? nam : gs; return sum(d, g => D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m); };
  const cty = (a, b, dv) => mucTong(g => g.scope === 'cong_ty' && (!dv || D.dvOf(g) === dv), a, b), cuaNv = (a, b, id) => mucTong(g => g.scope === 'nhan_vien' && g.profile_id === id, a, b);
  const cong = (dim, a, b, loc) => sum(D.gopMuc(dim, a, b, loc), x => x.m), sanPham = (a, b, loc) => Math.max(cong('nhom_sp', a, b, loc), cong('product', a, b, loc));
  const ban = (a, b, { nv, dv }) => sum(S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && o.order_date >= a && o.order_date <= b && (!nv || D.salesOf(o) === nv) && (!dv || D.dvOf(o) === dv)), o => Number(o.total || 0) - Number(o.shipping_fee || 0));
  const doiSales = nv => S.profiles.filter(p => p.active && p.role !== 'admin' && (nv ? p.id === nv : S.customers.some(c => c.salesperson_id === p.id) || (S.sales_goals || []).some(g => g.scope === 'nhan_vien' && g.profile_id === p.id)));
  const pt = (x, m) => (m > 0 ? Math.round(x / m * 100) : null), ptTxt = p => (p == null ? '-' : p + '%');
  const vach = (p, l = '') => `<span class="kt-v ${l}"><i style="width:${Math.min(100, p || 0)}%"></i></span>`;
  const phu = (x, m) => (!m ? '' : x >= m * 0.99 ? 'Đủ' : `Thiếu ${D.short(m - x)}`);

  const soLieu = ({ a, b, nv, dv }) => {
    const nguoi = doiSales(nv).map(p => ({ p, m: cuaNv(a, b, p.id), kh: cong('khach', a, b, { nv: p.id, dv }), sp: sanPham(a, b, { nv: p.id, dv }), dat: ban(a, b, { nv: p.id, dv }) })).sort((x, z) => z.m - x.m || x.p.full_name.localeCompare(z.p.full_name, 'vi'));
    return { nguoi, cty: cty(a, b, dv), sales: sum(nguoi, x => x.m), kh: cong('khach', a, b, { nv, dv }), sp: sanPham(a, b, { nv, dv }), dat: ban(a, b, { nv, dv }) };
  };

  // ---------- Đội sales ----------
  const mucDoi = c => {
    const s = soLieu(c), lap = p => D.lapDuoc(p.id);
    return `<section class="card khd-card"><div class="khd-h"><div><h2>Đội sales</h2><p class="small muted">Chỉ tiêu được giao, phần đã phân vào khách và sản phẩm, ${esc(c.perTxt)}.</p></div>${c.mgr ? '<button type="button" class="btn sm" data-kt-giao>Giao chỉ tiêu</button>' : ''}</div>
      ${!c.nv && s.cty ? `<p class="khd-cong"><span>Đã giao cho sales</span><b class="num">${D.short(s.sales)} / ${D.short(s.cty)}</b></p>` : ''}
      ${s.nguoi.length ? s.nguoi.map(x => `<div class="kt-ng"><p><b>${esc(x.p.full_name)}</b><span class="num">${D.short(x.dat)} / ${x.m ? D.short(x.m) : 'chưa giao'}</span><em>${ptTxt(pt(x.dat, x.m))}</em></p>${vach(pt(x.dat, x.m))}
        ${[['khach', 'Khách', x.kh], ['nhom_sp', 'Sản phẩm', x.sp]].map(([k, t, v]) => `<div class="kt-ph"><span>${t}</span><b class="num">${D.short(v)}</b><small class="${x.m && v < x.m * 0.99 ? 'thieu' : ''}">${phu(v, x.m)}</small>${lap(x.p) ? `<button type="button" class="btn sm" data-kt-bm="${k}" data-nv="${esc(x.p.id)}">${v ? 'Sửa' : 'Đặt'}</button>` : ''}</div>`).join('')}</div>`).join('') : '<p class="khd-empty small muted">Chưa có sales nào phụ trách khách.</p>'}</section>`;
  };

  // ---------- Thời vụ ----------
  const mucMua = c => {
    const mua = D.thoiVu(), th = Array.from({ length: 12 }, (_, i) => { const [a, b] = thangCua(c.y, i); return { i, a, b, m: c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv), kh: cong('khach', a, b, c), sp: sanPham(a, b, c), dat: ban(a, b, c) }; }), cao = Math.max(1, ...th.map(x => Math.max(x.m, x.dat)));
    const t = D.today();
    return `<section class="card khd-card"><div class="khd-h"><div><h2>Thời vụ năm ${c.y}</h2><p class="small muted">${mua ? 'Chỉ tiêu chưa chia tay được app chia theo mùa này.' : 'Chưa đặt thời vụ, app đang chia đều theo ngày làm việc.'}</p></div>${c.mgr ? `<button type="button" class="btn sm" data-kt-mua>${mua ? 'Sửa thời vụ' : 'Đặt thời vụ'}</button>` : ''}</div>
      <div class="kt-mua">${th.map(x => `<div class="${x.a <= t && t <= x.b ? 'nay' : ''}"><b>T${x.i + 1}</b>${mua ? `<i class="${lopMua(mua[x.i])}">${tenMua(mua[x.i])}</i>` : '<i></i>'}<span class="kt-cot"><s style="width:${x.m / cao * 100}%"></s><u style="width:${x.dat / cao * 100}%"></u></span><span class="num">${D.short(x.m)}<small>${x.dat ? 'đạt ' + D.short(x.dat) : ''}</small></span></div>`).join('')}</div>
      <p class="kt-chu small muted"><span><s></s>Chỉ tiêu</span><span><u></u>Thực đạt</span></p>
      ${[1, 2, 3, 4].map(q => { const d = th.slice(q * 3 - 3, q * 3), m = sum(d, x => x.m); return `<p class="khd-cong"><span>Quý ${q}</span><b class="num">${D.short(m)}</b></p>`; }).join('')}</section>`;
  };
  D.thoiVuSheet = y => {
    const cu = D.thoiVu(), v = [...(cu || GOI)];
    D.sheet({
      title: 'Thời vụ trong năm', sub: cu ? 'Tháng bán mạnh để Cao, tháng chậm để Thấp.' : 'App điền sẵn gợi ý, anh sửa theo thực tế bán hàng.', submit: 'Lưu thời vụ', wide: true,
      danger: cu ? { label: 'Bỏ thời vụ', run: async () => { if (!(await D.attempt(() => D.Store.saveSetting('thoi_vu', []), 'Đã bỏ, chia đều theo ngày làm việc'))) return false; await D.refresh(true); D.route(); return true; } } : null,
      body: `<div class="kt-dat">${v.map((x, i) => { const [a, b] = thangCua(y - 1, i), d = ban(a, b, {}); return `<div data-i="${i}"><span><b>Tháng ${i + 1}</b><small>${d ? `${y - 1}: ${D.short(d)}` : ''}</small></span>${MUA.map(([n, t]) => `<button type="button" data-n="${n}" aria-pressed="${tenMua(x) === t}">${t}</button>`).join('')}<label><input data-pt inputmode="numeric" value="${x}" aria-label="Mức tháng ${i + 1}, phần trăm">%</label></div>`; }).join('')}</div>
        <p class="small muted">100% là tháng bình thường. 130% là bán gấp 1,3 lần tháng bình thường. Chỉ tiêu cả năm không đổi, chỉ đổi cách chia ra tháng.</p>`,
      onOpen: f => $$('[data-i]', f).forEach(h => { const i = Number(h.dataset.i), o = $('[data-pt]', h), ve = () => $$('[data-n]', h).forEach(b => b.setAttribute('aria-pressed', String(v[i] === Number(b.dataset.n) || tenMua(v[i]) === b.textContent)));
        $$('[data-n]', h).forEach(b => { b.onclick = () => { v[i] = Number(b.dataset.n); o.value = v[i]; ve(); }; }); o.oninput = () => { v[i] = Math.max(0, Math.min(500, Math.round(D.parseQty(o.value) || 0))); ve(); }; }),
      onSubmit: async () => { if (!v.some(x => x > 0)) { D.toast('Phải có ít nhất một tháng lớn hơn 0', 'bad'); return false; } if (!(await D.attempt(() => D.Store.saveSetting('thoi_vu', v), 'Đã lưu thời vụ'))) return false; await D.refresh(true); D.route(); return true; }
    });
  };

  // ---------- Tổng hợp ----------
  const mucTongHop = c => {
    const s = soLieu(c), goc = c.nv ? s.sales : s.cty || s.sales, ky = [1, 2, 3, 4].map(q => { const a = `${c.y}-${pad(q * 3 - 2)}-01`, b = cuoi(c.y, q * 3); return { ten: 'Quý ' + q, m: c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv) || sum(s.nguoi, x => cuaNv(a, b, x.p.id)), kh: cong('khach', a, b, c), sp: sanPham(a, b, c), dat: ban(a, b, c) }; });
    const bac = [...(c.nv ? [] : [['Công ty', s.cty, s.cty ? '' : 'Chưa đặt tổng mục tiêu']]), [c.nv ? 'Chỉ tiêu của bạn' : 'Sales được giao', s.sales], ['Khách mục tiêu', s.kh], ['Sản phẩm mục tiêu', s.sp], ['Thực đạt', s.dat]];
    if (c.nv && c.mgr) bac[0][0] = 'Chỉ tiêu được giao';
    const bang = (ds, dau) => `<div class="kt-cuon"><table class="kt-b"><thead><tr><th>${dau}</th><th>Chỉ tiêu</th><th>Khách</th><th>Sản phẩm</th><th>Đạt</th></tr></thead><tbody>${ds.map(x => `<tr><th>${esc(x.ten)}</th>${[x.m, x.kh, x.sp, x.dat].map(v => `<td class="num">${v ? D.short(v) : '-'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const viec = [];
    if (!c.nv && c.mgr && !s.cty) viec.push(['Đặt tổng mục tiêu năm cho công ty', 'data-kt-giao']);
    if (!c.nv && s.cty && s.sales < s.cty * 0.99) viec.push([`Giao thêm ${D.short(s.cty - s.sales)} cho sales`, c.mgr ? 'data-kt-giao' : '']);
    if (!c.nv && s.cty && s.sales > s.cty * 1.01) viec.push([`Sales đang được giao nhiều hơn công ty ${D.short(s.sales - s.cty)}`, c.mgr ? 'data-kt-giao' : '']);
    s.nguoi.filter(x => x.m && x.kh < x.m * 0.99).slice(0, 4).forEach(x => viec.push([`${x.p.full_name}: chọn thêm khách cho ${D.short(x.m - x.kh)}`, D.lapDuoc(x.p.id) ? `data-kt-bm="khach" data-nv="${esc(x.p.id)}"` : '']));
    s.nguoi.filter(x => x.m && x.sp < x.m * 0.99).slice(0, 4).forEach(x => viec.push([`${x.p.full_name}: đặt sản phẩm cho ${D.short(x.m - x.sp)}`, D.lapDuoc(x.p.id) ? `data-kt-bm="nhom_sp" data-nv="${esc(x.p.id)}"` : '']));
    if (!D.thoiVu() && c.mgr) viec.push(['Đặt thời vụ để chia tháng sát thực tế', 'data-kt-mua']);
    return `<section class="card khd-card"><div class="khd-h"><div><h2>Kế hoạch kinh doanh ${esc(c.perTxt)}</h2><p class="small muted">Từ mục tiêu chung tới từng sales, khách và sản phẩm.</p></div><button type="button" class="btn sm" data-kt-xuat>Xuất Excel</button></div>
      ${bac.map(([t, v, ghi], i) => `<div class="kt-bac"><span>${t}</span><b class="num">${D.short(v)}</b><small class="${i && t !== 'Thực đạt' && goc && v < goc * 0.99 ? 'thieu' : ''}">${ghi || (i || c.nv ? (t === 'Thực đạt' ? ptTxt(pt(v, goc)) : i ? phu(v, goc) : '') : '')}</small>${vach(pt(v, goc), t === 'Thực đạt' ? 'dat' : '')}</div>`).join('')}</section>
      ${viec.length ? `<section class="card khd-card"><h2>Cần làm tiếp</h2>${viec.slice(0, 7).map(([t, n]) => `<div class="kt-viec"><span>${esc(t)}</span>${n ? `<button type="button" class="btn sm" ${n}>Làm</button>` : ''}</div>`).join('')}</section>` : ''}
      <section class="card khd-card"><h2>Theo quý, năm ${c.y}</h2>${bang(ky, 'Quý')}</section>
      ${c.nv ? '' : `<section class="card khd-card"><h2>Theo sales, ${esc(c.perTxt)}</h2>${s.nguoi.length ? bang(s.nguoi.map(x => ({ ...x, ten: x.p.full_name })), 'Sales') : '<p class="small muted">Chưa có sales nào.</p>'}</section>`}`;
  };
  const xuat = c => {
    const tron = x => Math.round(x || 0), s = soLieu(c), ten = id => S.customers.find(k => k.id === id), th = Array.from({ length: 12 }, (_, i) => thangCua(c.y, i)), mua = D.thoiVu();
    const theoThang = x => Object.fromEntries(th.map(([a, b], i) => ['T' + (i + 1), tron(sum(x.gs, g => (g.date_from <= b && g.date_to >= a ? D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m : 0)))]));
    const nam = [`${c.y}-01-01`, `${c.y}-12-31`], loc = { nv: c.nv, dv: c.dv };
    D.writeBook(`ke-hoach-kinh-doanh-${c.y}${c.nv ? '-' + D.nameOf(c.nv) : ''}`, [
      ['Theo sales', s.nguoi.map(x => ({ 'Sales': x.p.full_name, 'Chỉ tiêu': tron(x.m), 'Khách mục tiêu': tron(x.kh), 'Sản phẩm mục tiêu': tron(x.sp), 'Thực đạt': tron(x.dat) }))],
      ['Theo thang', th.map(([a, b], i) => ({ 'Tháng': i + 1, 'Thời vụ': mua ? mua[i] + '%' : '', 'Chỉ tiêu': tron(c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv)), 'Khách mục tiêu': tron(cong('khach', a, b, loc)), 'Sản phẩm mục tiêu': tron(sanPham(a, b, loc)), 'Thực đạt': tron(ban(a, b, loc)) }))],
      ['Khach', D.gopMuc('khach', ...nam, loc).map(x => ({ 'Khách': ten(x.id)?.name || '', 'Tỉnh': ten(x.id)?.province || '', 'Sales': D.nameOf(ten(x.id)?.salesperson_id) || '', 'Cả năm': tron(x.m), ...theoThang(x) }))],
      ['San pham', [...D.gopMuc('nhom_sp', ...nam, loc).map(x => ({ 'Nhóm hoặc sản phẩm': x.id, 'Cả năm': tron(x.m), ...theoThang(x) })), ...D.gopMuc('product', ...nam, loc).map(x => ({ 'Nhóm hoặc sản phẩm': S.products.find(p => p.id === x.id)?.name || '', 'Cả năm': tron(x.m), ...theoThang(x) }))]]
    ].filter(x => x[1].length));
  };

  D.MUC_TONG = [['doi', 'Đội sales', mucDoi], ['mua', 'Thời vụ', mucMua], ['tong', 'Tổng hợp', mucTongHop]];
  D.ganMucTong = (v, c, giao) => {
    $$('[data-kt-bm]', v).forEach(b => { b.onclick = () => D.bangMuc(b.dataset.ktBm === 'nhom_sp' && !D.nhomSp().length ? 'product' : b.dataset.ktBm, { y: c.y, nv: b.dataset.nv, dv: c.dv }); });
    $$('[data-kt-giao]', v).forEach(b => { b.onclick = giao; });
    $$('[data-kt-mua]', v).forEach(b => { b.onclick = () => D.thoiVuSheet(c.y); });
    const x = $('[data-kt-xuat]', v); if (x) x.onclick = () => xuat(c);
  };
})();
