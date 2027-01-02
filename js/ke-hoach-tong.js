// Bản 1.1.141 (GY_0127_508, 504): ba mục Đội sales, Thời vụ, Tổng hợp ở trang Kế hoạch doanh thu thuần, và mức thời vụ 12 tháng.
// Mức thời vụ lưu ở cài đặt thoi_vu. Có mức này thì chỗ nào app tự chia năm ra quý, tháng, tuần đều chia theo mùa; kỳ đã chia tay thì giữ nguyên.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, num, S, sum } = D;
  const pad = n => String(n).padStart(2, '0'), cuoi = (y, m) => D.ymd(new Date(y, m, 0, 12)), thangCua = (y, i) => [`${y}-${pad(i + 1)}-01`, cuoi(y, i + 1)];
  const MUA = [[70, 'Thấp'], [100, 'Thường'], [130, 'Cao']], GOI = [130, 70, 130, 130, 100, 100, 70, 70, 70, 100, 130, 130];
  const tenMua = x => (x < 90 ? 'Thấp' : x > 110 ? 'Cao' : 'Thường'), lopMua = x => (x < 90 ? 'thap' : x > 110 ? 'cao' : '');

  // GY_0127_522: mỗi sales một mức thời vụ riêng (cài đặt thoi_vu:<mã người>). Ai chưa điền thì theo mức chung thoi_vu. Công ty lấy bình quân các sales, ai chỉ tiêu lớn hơn thì nặng hơn
  const so12 = x => (Array.isArray(x) && x.length === 12 && x.every(v => Number(v) >= 0) && x.some(v => Number(v) > 0) ? x.map(Number) : null), doc12 = k => so12(S.settings?.[k]);
  const khoaMua = id => (id ? 'thoi_vu:' + id : 'thoi_vu');
  // Kế hoạch năm đã gửi hoặc đã chốt thì dùng thời vụ tại lúc gửi, đổi thời vụ sau đó không làm lệch số đã chốt
  D.thoiVuRieng = (id, nam) => { const k = nam && D.chotMo() ? D.keHoachCua(id, nam) : null; return k && ['cho_chot', 'da_chot'].includes(k.trang_thai) && Array.isArray(k.thoi_vu) ? so12(k.thoi_vu) : doc12(khoaMua(id)); };
  const DEU = Array(12).fill(100), deu100 = v => { const t = sum(v, x => x) / 12; return v.map(x => x / t * 100); };
  let nho = null;   // tính một lần cho mỗi lượt vẽ
  const muaChung = nam => {
    if (!nho) { nho = new Map(); setTimeout(() => { nho = null; }); }
    if (nho.has(nam)) return nho.get(nam);
    const chung = doc12('thoi_vu'), ds = S.profiles.filter(p => p.active && p.role !== 'admin'), co = ds.filter(p => D.thoiVuRieng(p.id, nam)); let kq = chung;
    if (co.length) {
      const nang = id => { const gs = (S.sales_goals || []).filter(g => !g.parent_id && g.scope === 'nhan_vien' && g.profile_id === id && g.dim === 'tong' && !g.cust_seg && g.date_from.slice(0, 4) === String(nam)), n = gs.filter(g => g.period_type === 'nam'); return sum(n.length ? n : gs, g => Number(g.revenue_target) || 0); };
      let x = ds.map(p => [nang(p.id), deu100(D.thoiVuRieng(p.id, nam) || chung || DEU)]).filter(z => z[0] > 0); if (!x.length || !co.some(p => nang(p.id) > 0)) x = co.map(p => [1, deu100(D.thoiVuRieng(p.id, nam))]);
      const t = sum(x, z => z[0]); kq = DEU.map((_, i) => Math.round(sum(x, z => z[0] * z[1][i]) / t));
    }
    nho.set(nam, kq); return kq;
  };
  D.thoiVu = (id = '', nam = D.today().slice(0, 4)) => (id ? D.thoiVuRieng(id, nam) || doc12('thoi_vu') : muaChung(String(nam)));
  const chuMua = g => (g?.scope === 'nhan_vien' ? g.profile_id : '');
  // Mỗi sales chỉ điền phần của mình; nhân viên điền được khi máy chủ đã mở (SQL 55)
  D.dienMua = id => id === S.me?.id && S.me.role !== 'admin' && (D.isMgr() || S.settings?.thoi_vu_tu_dien === true);
  // Sức nặng của một khoảng ngày khi chia theo mùa: ngày làm việc của từng tháng nhân mức mùa của tháng đó
  D.canMua = (a, b, g, mua = D.thoiVu(chuMua(g), a.slice(0, 4)) || GOI) => { let n = 0, y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7)); while (`${y}-${pad(m)}-01` <= b) { const [x, z] = thangCua(y, m - 1); n += D.ngayLam(x > a ? x : a, z < b ? z : b) * mua[m - 1] / 100; if (++m > 12) { m = 1; y++; } } return n; };
  D.canKy = (a, b, g) => (D.thoiVu(chuMua(g), a.slice(0, 4)) ? D.canMua(a, b, g) : D.ngayLam(a, b));

  // Mục tiêu tổng của một người hoặc một công ty: có dòng cả năm thì chỉ lấy dòng cả năm, tránh cộng hai lần với dòng giao riêng từng tháng
  const mucTong = (loc, a, b) => { const gs = D.mucGoc(g => g.dim === 'tong' && !g.cust_seg && loc(g), a, b), nam = gs.filter(g => g.period_type === 'nam'), d = nam.length ? nam : gs; return sum(d, g => D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m); };
  const cty = (a, b, dv) => mucTong(g => g.scope === 'cong_ty' && (!dv || D.dvOf(g) === dv), a, b), cuaNv = (a, b, id) => mucTong(g => g.scope === 'nhan_vien' && g.profile_id === id, a, b);
  const cong = (dim, a, b, loc) => sum(D.gopMuc(dim, a, b, loc), x => x.m), sanPham = (a, b, loc) => Math.max(cong('nhom_sp', a, b, loc), cong('product', a, b, loc));
  const ban = (a, b, { nv, dv }) => sum(S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && o.order_date >= a && o.order_date <= b && (!nv || D.salesOf(o) === nv) && (!dv || D.dvOf(o) === dv)), o => Number(o.total || 0) - Number(o.shipping_fee || 0));
  const doiSales = nv => S.profiles.filter(p => p.active && p.role !== 'admin' && (nv ? p.id === nv : (D.coGiao(p.id) && S.customers.some(c => c.salesperson_id === p.id)) || (S.sales_goals || []).some(g => g.scope === 'nhan_vien' && g.profile_id === p.id)));
  const pt = (x, m) => (m > 0 ? Math.round(x / m * 100) : null), ptTxt = p => (p == null ? '-' : p + '%');
  const vach = (p, l = '') => `<span class="kt-v ${l}"><i style="width:${Math.min(100, p || 0)}%"></i></span>`;
  const phu = (x, m) => (!m ? '' : x >= m * 0.99 ? 'Đủ' : `Thiếu ${D.short(m - x)}`);

  const soLieu = ({ a, b, nv, dv }) => {
    const hang = !D.isMgr() && D.thuHang ? D.thuHang(a, b, dv) : () => 0;
    const nguoi = doiSales(nv).map(p => ({ p, m: cuaNv(a, b, p.id), kh: cong('khach', a, b, { nv: p.id, dv }), sp: sanPham(a, b, { nv: p.id, dv }), dat: ban(a, b, { nv: p.id, dv }) })).sort((x, z) => hang(x.p.id) - hang(z.p.id) || z.dat - x.dat || z.m - x.m || x.p.full_name.localeCompare(z.p.full_name, 'vi'));
    return { nguoi, cty: cty(a, b, dv), sales: sum(nguoi, x => x.m), kh: cong('khach', a, b, { nv, dv }), sp: sanPham(a, b, { nv, dv }), dat: ban(a, b, { nv, dv }) };
  };

  // ---------- Đội sales ----------
  // Cả đội xem kế hoạch của nhau khi máy chủ đã mở (SQL 54); nút sửa chỉ hiện ở phần của mình
  const xemChung = () => D.isMgr() || S.settings?.xem_ke_hoach_chung === true;
  // GY_0127_578: số app tự chia làm tròn 7 số cuối (từ 1 tỷ), nhỏ hơn thì tròn triệu hoặc trăm nghìn
  D.tronMuc = x => { const b = x >= 1e9 ? 1e7 : x >= 1e8 ? 1e6 : 1e5; return Math.round(x / b) * b; };
  const mucDoi = c0 => {
    const c = !D.xemTong() && xemChung() ? { ...c0, nv: '' } : c0;
    const s = soLieu(c), lap = p => D.lapDuoc(p.id), kin = x => !D.isMgr() && x.p.id !== S.me.id;
    return `<section class="card khd-card khd-mau" style="--m:#3b6fd4"><div class="khd-h"><div><h2>Sales</h2><p class="small muted">Xếp theo doanh số từ cao xuống thấp, ${esc(c.perTxt)}.</p></div>${D.giaoCty() ? '<button type="button" class="btn sm" data-kt-giao>Giao chỉ tiêu</button>' : ''}</div>
      ${!c.nv && s.cty ? `<p class="khd-cong"><span>Đã giao cho sales</span><b class="num">${D.short(s.sales)} / ${D.short(s.cty)}</b></p>` : ''}
      ${s.nguoi.length ? s.nguoi.map(x => `<div class="kt-ng" style="--m:${D.mauNguoi(x.p.id)}"><p><i class="gd-av" aria-hidden="true">${esc(D.initials(x.p.full_name))}</i><b>${esc(x.p.full_name)}${x.p.id === S.me.id ? ' <small>(bạn)</small>' : ''}</b><span class="num">${kin(x) ? `Chỉ tiêu ${x.m ? D.short(x.m) : 'chưa giao'}` : `${D.short(x.dat)} / ${x.m ? D.short(x.m) : 'chưa giao'}`}</span>${kin(x) ? '' : `<em>${ptTxt(pt(x.dat, x.m))}</em>`}</p>${kin(x) ? '' : vach(pt(x.dat, x.m))}
        ${(D.xemTong() || x.p.id === S.me.id ? [['khach', 'Khách', x.kh], ['nhom_sp', 'Sản phẩm', x.sp]] : []).map(([k, t, v]) => `<div class="kt-ph"><span>${t}</span><b class="num">${D.short(v)}</b><small class="${x.m && v < x.m * 0.99 ? 'thieu' : ''}">${phu(v, x.m)}</small>${lap(x.p) ? `<button type="button" class="btn sm" data-kt-bm="${k}" data-nv="${esc(x.p.id)}">${v ? 'Sửa' : 'Đặt'}</button>` : ''}</div>`).join('')}</div>`).join('') : '<p class="khd-empty small muted">Chưa có sales nào phụ trách khách.</p>'}</section>`;
  };

  // ---------- Thời vụ ----------
  const mucMua = c => {
    const mua = D.thoiVu(c.nv, c.y), rieng = c.nv && D.thoiVuRieng(c.nv, c.y), ds = doiSales(''), daDien = ds.filter(p => D.thoiVuRieng(p.id, c.y)), toi = c.nv === S.me.id && D.dienMua(c.nv) && !D.khoaKh(c.nv, c.y), th = Array.from({ length: 12 }, (_, i) => { const [a, b] = thangCua(c.y, i); return { i, a, b, m: c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv) || sum(ds, p => cuaNv(a, b, p.id)), kh: cong('khach', a, b, c), sp: sanPham(a, b, c), dat: ban(a, b, c) }; }), cao = Math.max(1, ...th.map(x => Math.max(x.m, x.dat)));
    const t = D.today();
    return `<section class="card khd-card khd-mau" style="--m:#1f8f6b"><div class="khd-h"><div><h2>${c.nv ? (c.nv === S.me.id ? 'Thời vụ của bạn' : `Thời vụ của ${esc(D.nameOf(c.nv))}`) : 'Tổng hợp thời vụ'}, năm ${c.y}</h2><p class="small muted">${c.nv ? (rieng ? 'Chỉ tiêu chưa chia tay được app chia theo mùa này.' : mua ? 'Chưa điền riêng, đang theo mức chung.' : 'Chưa điền, app đang chia đều theo ngày làm việc.') : daDien.length ? `Cộng từ ${num(daDien.length)}/${num(ds.length)} sales đã điền, sales chỉ tiêu lớn thì nặng hơn.` : mua ? 'Chưa sales nào điền riêng, đang theo mức chung.' : 'Chưa sales nào điền, app đang chia đều theo ngày làm việc.'}</p></div><span class="tv-cap"><button type="button" class="btn sm" data-kt-vung>Theo vùng, ngành</button>${toi ? `<button type="button" class="btn sm" data-kt-mua="${esc(c.nv)}">${rieng ? 'Sửa' : 'Điền thời vụ'}</button>` : ''}</span></div>
      <div class="kt-mua">${th.map(x => `<div class="${x.a <= t && t <= x.b ? 'nay' : ''}"><b>T${x.i + 1}</b>${mua ? `<i class="${lopMua(mua[x.i])}">${tenMua(mua[x.i])}</i>` : '<i></i>'}<span class="kt-cot"><s style="width:${x.m / cao * 100}%"></s><u style="width:${x.dat / cao * 100}%"></u></span><span class="num">${D.short(x.m)}<small>${x.dat ? 'đạt ' + D.short(x.dat) : ''}</small></span></div>`).join('')}</div>
      <p class="kt-chu small muted"><span><s></s>Chỉ tiêu</span><span><u></u>Thực đạt</span></p>
      ${[1, 2, 3, 4].map(q => { const d = th.slice(q * 3 - 3, q * 3), m = sum(d, x => x.m); return `<p class="khd-cong"><span>Quý ${q}</span><b class="num">${D.short(m)}</b></p>`; }).join('')}</section>${bangMua(c, ds)}`;
  };
  // Bảng cố định: mỗi sales một cột, cả đội xem được của nhau. Chỉ là mức phần trăm, không có doanh thu
  const bangMua = (c, ds) => {
    if (!xemChung() || !ds.length) return '';
    const tong = D.thoiVu('', c.y), cot = [...ds].sort((a, b) => (b.id === S.me.id) - (a.id === S.me.id) || !!D.thoiVuRieng(b.id, c.y) - !!D.thoiVuRieng(a.id, c.y) || a.full_name.localeCompare(b.full_name, 'vi')), nay = D.today().slice(0, 4) === String(c.y) ? Number(D.today().slice(5, 7)) - 1 : -1, o = x => (x == null ? '<td class="muted">-</td>' : `<td><i class="${lopMua(x)}">${num(x)}</i></td>`);
    const me = D.dienMua(S.me.id) && !D.khoaKh(S.me.id, c.y) && ds.some(p => p.id === S.me.id) && c.nv !== S.me.id, chua = ds.filter(p => !D.thoiVuRieng(p.id, c.y));
    return `<section class="card khd-card khd-mau" style="--m:#c2681a"><div class="khd-h"><div><h2>Thời vụ từng sales</h2><p class="small muted">Tháng bình thường là 100, số càng cao bán càng mạnh.</p></div>${me ? `<button type="button" class="btn sm" data-kt-mua="${esc(S.me.id)}">${D.thoiVuRieng(S.me.id) ? 'Sửa của tôi' : 'Điền của tôi'}</button>` : ''}</div>
      <div class="kt-cuon"><table class="kt-b kt-tv"><thead><tr><th>Tháng</th><th>Tổng hợp</th>${cot.map(p => `<th style="--m:${D.mauNguoi(p.id)}">${D.xemTong() ? `<button type="button" data-xnv="${esc(p.id)}">${esc(p.full_name.trim().split(/\s+/).slice(-2).join(' '))}</button>` : esc(p.full_name.trim().split(/\s+/).slice(-2).join(' '))}</th>`).join('')}</tr></thead><tbody>${DEU.map((_, i) => `<tr class="${i === nay ? 'nay' : ''}"><th>T${i + 1}</th>${o(tong ? tong[i] : null)}${cot.map(p => o(D.thoiVuRieng(p.id, c.y)?.[i])).join('')}</tr>`).join('')}</tbody></table></div>
      ${chua.length ? `<p class="small muted">Chưa điền: ${esc(chua.map(p => p.full_name).join(', '))}.</p>` : ''}${D.giaoCty() ? `<div class="khd-nut khd-duoi"><button type="button" class="btn sm" data-kt-mua="">${doc12('thoi_vu') ? 'Sửa mức chung' : 'Đặt mức chung'}</button></div><p class="small muted">Mức chung áp cho sales chưa điền.</p>` : ''}</section>`;
  };
  D.thoiVuSheet = (y, id = '') => {
    if (id ? !D.dienMua(id) : !D.giaoCty()) return D.toast(id ? 'Mỗi sales tự điền thời vụ của mình' : `${D.chuCty()} mức chung`, 'bad');
    if (id && D.khoaKh(id, y)) return D.toast('Kế hoạch đang chờ chốt hoặc đã chốt nên chưa đổi thời vụ được', 'bad');
    const cu = doc12(khoaMua(id)), v = [...(cu || doc12('thoi_vu') || GOI)], khoa = khoaMua(id), ve2 = async () => { await D.refresh(true); D.route(); return true; };
    D.sheet({
      title: id ? 'Thời vụ của tôi' : 'Mức thời vụ chung', sub: cu ? 'Tháng bán mạnh để Cao, tháng chậm để Thấp.' : 'App điền sẵn gợi ý, sửa lại theo thực tế bán hàng.', submit: 'Lưu thời vụ', wide: true,
      danger: cu ? { label: 'Bỏ thời vụ', run: async () => { if (!(await D.attempt(() => D.Store.saveSetting(khoa, []), 'Đã bỏ thời vụ'))) return false; return ve2(); } } : null,
      body: `<div class="tv-goi">${id && D.goiMua(id, y) ? '<button type="button" class="btn sm" data-theo="toi">Điền theo vùng khách của tôi</button>' : ''}<div><select name="tvv" aria-label="Vùng">${VUNG.map(v => `<option value="${v.k}">${v.t}</option>`).join('')}</select>${NGANH.map(([k, t]) => `<button type="button" class="btn sm" data-theo="${k}">${t}</button>`).join('')}</div></div><div class="kt-dat">${v.map((x, i) => { const [a, b] = thangCua(y - 1, i), d = ban(a, b, { nv: id }); return `<div data-i="${i}"><span><b>Tháng ${i + 1}</b><small>${d ? `${y - 1}: ${D.short(d)}` : ''}</small></span>${MUA.map(([n, t]) => `<button type="button" data-n="${n}" aria-pressed="${tenMua(x) === t}">${t}</button>`).join('')}<label><input data-pt inputmode="numeric" value="${x}" aria-label="Mức tháng ${i + 1}, phần trăm">%</label></div>`; }).join('')}</div>
        <p class="small muted">100% là tháng bình thường. 130% là bán gấp 1,3 lần tháng bình thường. Chỉ tiêu cả năm không đổi, chỉ đổi cách chia ra tháng.</p>`,
      onOpen: f => { $$('[data-theo]', f).forEach(b => { b.onclick = () => { (b.dataset.theo === 'toi' ? D.goiMua(id, y) : muaNganh(f.tvv.value, b.dataset.theo)).forEach((x, i) => { const o = $(`[data-i="${i}"] [data-pt]`, f); o.value = x; o.oninput(); }); D.toast('Đã điền gợi ý, xem lại rồi Lưu'); }; }); $$('[data-i]', f).forEach(h => { const i = Number(h.dataset.i), o = $('[data-pt]', h), ve = () => $$('[data-n]', h).forEach(b => b.setAttribute('aria-pressed', String(v[i] === Number(b.dataset.n) || tenMua(v[i]) === b.textContent)));
        $$('[data-n]', h).forEach(b => { b.onclick = () => { v[i] = Number(b.dataset.n); o.value = v[i]; ve(); }; }); o.oninput = () => { v[i] = Math.max(0, Math.min(500, Math.round(D.parseQty(o.value) || 0))); ve(); }; }); },
      onSubmit: async () => { if (!v.some(x => x > 0)) { D.toast('Phải có ít nhất một tháng lớn hơn 0', 'bad'); return false; } if (!(await D.attempt(() => D.Store.saveSetting(khoa, v), 'Đã lưu thời vụ'))) return false; return ve2(); }
    });
  };

  // ---------- Tổng hợp ----------
  let moViec = true;   // GY_0127_523: nhớ đang mở hay thu gọn
  const mucTongHop = c => {
    const s = soLieu(c), goc = c.nv ? s.sales : s.cty || s.sales, ky = [1, 2, 3, 4].map(q => { const a = `${c.y}-${pad(q * 3 - 2)}-01`, b = cuoi(c.y, q * 3); return { ten: 'Quý ' + q, m: c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv) || sum(s.nguoi, x => cuaNv(a, b, x.p.id)), kh: cong('khach', a, b, c), sp: sanPham(a, b, c), dat: ban(a, b, c) }; });
    const bac = [...(c.nv ? [] : [['Công ty', s.cty, s.cty ? '' : 'Chưa đặt tổng mục tiêu']]), [c.nv ? 'Chỉ tiêu của bạn' : 'Sales được giao', s.sales], ['Khách mục tiêu', s.kh], ['Sản phẩm mục tiêu', s.sp], ['Thực đạt', s.dat]];
    if (c.nv && c.mgr) bac[0][0] = 'Chỉ tiêu được giao';
    const bang = (ds, dau) => `<div class="kt-cuon"><table class="kt-b"><thead><tr><th>${dau}</th><th>Chỉ tiêu</th><th>Khách</th><th>Sản phẩm</th><th>Đạt</th></tr></thead><tbody>${ds.map(x => `<tr><th>${esc(x.ten)}</th>${[x.m, x.kh, x.sp, x.dat].map(v => `<td class="num">${v ? D.short(v) : '-'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const viec = [];
    if (!c.nv && D.giaoCty() && !s.cty) viec.push(['Đặt tổng mục tiêu năm cho công ty', 'data-kt-giao']);
    if (!c.nv && s.cty && s.sales < s.cty * 0.99) viec.push([`Giao thêm ${D.short(s.cty - s.sales)} cho sales`, D.giaoCty() ? 'data-kt-giao' : '']);
    if (!c.nv && s.cty && s.sales > s.cty * 1.01) viec.push([`Sales đang được giao nhiều hơn công ty ${D.short(s.sales - s.cty)}`, D.giaoCty() ? 'data-kt-giao' : '']);
    s.nguoi.filter(x => x.m && x.kh < x.m * 0.99).slice(0, 4).forEach(x => viec.push([`${x.p.full_name}: chọn thêm khách cho ${D.short(x.m - x.kh)}`, D.lapDuoc(x.p.id) ? `data-kt-bm="khach" data-nv="${esc(x.p.id)}"` : '']));
    s.nguoi.filter(x => x.m && x.sp < x.m * 0.99).slice(0, 4).forEach(x => viec.push([`${x.p.full_name}: đặt sản phẩm cho ${D.short(x.m - x.sp)}`, D.lapDuoc(x.p.id) ? `data-kt-bm="nhom_sp" data-nv="${esc(x.p.id)}"` : '']));
    if (D.dienMua(S.me.id) && !D.thoiVuRieng(S.me.id) && (!c.nv || c.nv === S.me.id) && doiSales(S.me.id).length) viec.push(['Điền thời vụ của bạn để chia tháng sát thực tế', `data-kt-mua="${esc(S.me.id)}"`]);
    return `<section class="card khd-card khd-mau" style="--m:#7560c4"><div class="khd-h"><div><h2>Kế hoạch kinh doanh ${esc(c.perTxt)}</h2><p class="small muted">Từ mục tiêu chung tới từng sales, khách và sản phẩm.</p></div><button type="button" class="btn sm" data-kt-xuat>Xuất Excel</button></div>
      ${bac.map(([t, v, ghi], i) => `<div class="kt-bac"><span>${t}</span><b class="num">${D.short(v)}</b><small class="${i && t !== 'Thực đạt' && goc && v < goc * 0.99 ? 'thieu' : ''}">${ghi || (i || c.nv ? (t === 'Thực đạt' ? ptTxt(pt(v, goc)) : i ? phu(v, goc) : '') : '')}</small>${vach(pt(v, goc), t === 'Thực đạt' ? 'dat' : '')}</div>`).join('')}</section>
      ${viec.length ? `<details class="card khd-card kt-gon" ${moViec ? 'open' : ''}><summary><h2>Cần làm tiếp</h2><span>${num(Math.min(7, viec.length))}</span>${D.icon('down', 'chev')}</summary>${viec.slice(0, 7).map(([t, n]) => `<div class="kt-viec"><span>${esc(t)}</span>${n ? `<button type="button" class="btn sm" ${n}>Làm</button>` : ''}</div>`).join('')}</details>` : ''}
      <section class="card khd-card"><h2>Theo quý, năm ${c.y}</h2>${bang(ky, 'Quý')}</section>
      ${c.nv ? '' : `<section class="card khd-card"><h2>Theo sales, ${esc(c.perTxt)}</h2>${s.nguoi.length ? bang(s.nguoi.map(x => ({ ...x, ten: x.p.full_name })), 'Sales') : '<p class="small muted">Chưa có sales nào.</p>'}</section>`}`;
  };
  const xuat = c => {
    const tron = x => Math.round(x || 0), s = soLieu(c), ten = id => S.customers.find(k => k.id === id), th = Array.from({ length: 12 }, (_, i) => thangCua(c.y, i)), mua = D.thoiVu(c.nv, c.y);
    const theoThang = x => Object.fromEntries(th.map(([a, b], i) => ['T' + (i + 1), tron(sum(x.gs, g => (g.date_from <= b && g.date_to >= a ? D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m : 0)))]));
    const nam = [`${c.y}-01-01`, `${c.y}-12-31`], loc = { nv: c.nv, dv: c.dv };
    D.writeBook(`ke-hoach-kinh-doanh-${c.y}${c.nv ? '-' + D.nameOf(c.nv) : ''}`, [
      ['Theo sales', s.nguoi.map(x => ({ 'Sales': x.p.full_name, 'Chỉ tiêu': tron(x.m), 'Khách mục tiêu': tron(x.kh), 'Sản phẩm mục tiêu': tron(x.sp), 'Thực đạt': tron(x.dat) }))],
      ['Theo thang', th.map(([a, b], i) => ({ 'Tháng': i + 1, 'Thời vụ': mua ? mua[i] + '%' : '', 'Chỉ tiêu': tron(c.nv ? cuaNv(a, b, c.nv) : cty(a, b, c.dv)), 'Khách mục tiêu': tron(cong('khach', a, b, loc)), 'Sản phẩm mục tiêu': tron(sanPham(a, b, loc)), 'Thực đạt': tron(ban(a, b, loc)) }))],
      ['Khach', D.gopMuc('khach', ...nam, loc).map(x => ({ 'Khách': ten(x.id)?.name || '', 'Tỉnh': ten(x.id)?.province || '', 'Sales': D.nameOf(ten(x.id)?.salesperson_id) || '', 'Cả năm': tron(x.m), ...theoThang(x) }))],
      ['San pham', [...D.gopMuc('nhom_sp', ...nam, loc).map(x => ({ 'Nhóm hoặc sản phẩm': x.id, 'Cả năm': tron(x.m), ...theoThang(x) })), ...D.gopMuc('product', ...nam, loc).map(x => ({ 'Nhóm hoặc sản phẩm': S.products.find(p => p.id === x.id)?.name || '', 'Cả năm': tron(x.m), ...theoThang(x) }))]]
    ].filter(x => x[1].length));
  };

  // ---------- Tổng hợp sales để chốt số cho 2 công ty (GY_0127_512) ----------
  // Chỉ người giao chỉ tiêu công ty dùng. Cộng đúng kế hoạch từng tháng của mọi sales, chia cho TK và TPT, rồi ghi thành chỉ tiêu năm và 12 tháng của từng công ty
  const DV = ['TK', 'TPT'];
  D.tongHopSales = (y, giuTk, { ai = '', giu = false, tuan = '' } = {}) => {
    if (!D.giaoCty()) return D.toast(`${D.chuCty()} tổng chỉ tiêu công ty`, 'bad');
    const th = Array.from({ length: 12 }, (_, i) => thangCua(y, i)), ds = doiSales('').map(p => ({ p, m: th.map(([a, b]) => cuaNv(a, b, p.id)) })).filter(x => sum(x.m, v => v) > 0), tong = th.map((_, i) => sum(ds, x => x.m[i])), nam = Math.round(sum(tong, v => v) / 1000) * 1000;
    const a = `${y}-01-01`, b = `${y}-12-31`, cu = Object.fromEntries(DV.map(k => [k, (S.sales_goals || []).find(g => !g.parent_id && g.scope === 'cong_ty' && g.dim === 'tong' && !g.cust_seg && g.period_type === 'nam' && g.date_from === a && D.dvOf(g) === k)])), dang = Object.fromEntries(DV.map(k => [k, Number(cu[k]?.revenue_target) || 0]));
    // Tỷ lệ gợi ý: theo mục tiêu khách của từng công ty; chưa đặt khách thì theo chỉ tiêu công ty đang giao
    const kh = Object.fromEntries(DV.map(k => [k, cong('khach', a, b, { dv: k })])), du = kh.TK + kh.TPT >= nam * 0.8 && nam > 0, goc = du ? kh : dang.TK + dang.TPT > 0 ? dang : { TK: 1, TPT: 1 };
    let tk = giuTk ?? Math.round(goc.TK / (goc.TK + goc.TPT) * 1000) / 10, ky = tuan ? 'tuan' : 'quy';
    const chia = () => { const TK = Math.round(nam * tk / 100 / 1000) * 1000; return { TK, TPT: nam - TK }; };
    const nhom = () => (ky === 'thang' ? th.map((_, i) => ['Tháng ' + (i + 1), [i]]) : ky === 'quy' ? [1, 2, 3, 4].map(q => ['Quý ' + q, [q * 3 - 3, q * 3 - 2, q * 3 - 1]]) : [['Cả năm', th.map((_, i) => i)]]);
    const moiNguoi = D.chotMo() ? doiSales('').sort((p, q) => THU_TU.indexOf(D.keHoachCua(p.id, y).trang_thai) - THU_TU.indexOf(D.keHoachCua(q.id, y).trang_thai) || p.full_name.localeCompare(q.full_name, 'vi')) : [];
    D.sheet({
      title: `Tổng hợp kế hoạch sales năm ${y}`, sub: D.chotMo() ? 'Duyệt từng người, rồi chốt số cho 2 công ty ở cuối.' : ds.length ? `Cộng kế hoạch của ${num(ds.length)} sales để chốt số cho 2 công ty.` : 'Chưa giao chỉ tiêu cho sales nào trong năm này.', submit: 'Chốt số cho 2 công ty', wide: true,
      body: `${D.chotMo() ? `<div class="bm-seg" role="group" aria-label="Trạng thái">${[['', 'Tất cả', moiNguoi.length], ...THU_TU.map(t => [t, TT[t][0], moiNguoi.filter(p => D.keHoachCua(p.id, y).trang_thai === t).length])].map(([t, n, c]) => `<button type="button" data-loc-tt="${t}" aria-pressed="${!t}">${n} <small>${num(c)}</small></button>`).join('')}</div><div class="dk-ds">${moiNguoi.map(p => theDuyet(p, y)).join('') || '<p class="small muted">Chưa có sales nào.</p>'}</div><h3 class="khd-h3">Tổng hợp và chốt số cho 2 công ty</h3>` : ''}<div class="ts-tong"><span>Tổng kế hoạch của sales</span><b class="num">${D.money(nam)}</b></div>
        <div class="ts-chia"><p>Chia cho 2 công ty <small>${du ? 'gợi ý theo mục tiêu khách đã đặt' : dang.TK + dang.TPT > 0 ? 'gợi ý theo chỉ tiêu đang giao' : 'chưa có căn cứ, tạm chia đôi'}</small></p><div>${DV.map(k => `<label><span>${k}</span><input data-tl="${k}" inputmode="decimal" aria-label="Phần trăm của ${k}"><i>%</i></label>`).join('')}</div></div>
        <div class="ts-so" data-so></div>
        <div class="seg ts-ky" role="group" aria-label="Xem theo">${[['tuan', 'Tuần'], ['thang', 'Tháng'], ['quy', 'Quý'], ['nam', 'Năm']].map(([k, t]) => `<button type="button" data-ky="${k}" aria-pressed="${k === ky}">${t}</button>`).join('')}</div>
        <div data-bang></div>`,
      onOpen: f => {
        const ve = tru => {
          const c = chia(); DV.forEach(k => { const o = $(`[data-tl="${k}"]`, f); if (o !== tru) o.value = D.pctTxt(Math.round((k === 'TK' ? tk : 100 - tk) * 10) / 10); });
          $('[data-so]', f).innerHTML = DV.map(k => { const l = c[k] - dang[k]; return `<div><span>${k}</span><b class="num">${D.short(c[k])}</b><small>${!dang[k] ? 'chưa giao' : Math.abs(l) < 1e6 ? 'bằng số đang giao' : `${l > 0 ? 'tăng' : 'giảm'} ${D.short(Math.abs(l))} so với đang giao`}</small></div>`; }).join('');
          const o = v => `<td class="num">${v ? D.short(v) : '-'}</td>`;
          if (ky === 'tuan') { if (!$('.tuan-chon,.tuan-cho', f)) veTuan($('[data-bang]', f), tuan || thuHai(D.today()), doiSales(''), t => { const loi = $('#toasts .toast.bad')?.textContent?.trim(); D.tongHopSales(y, tk, { tuan: t }); if (loi) D.toast(loi, 'bad'); }); return; }
          $('[data-bang]', f).innerHTML = `<div class="kt-cuon"><table class="kt-b"><thead><tr><th>Kỳ</th><th>Tổng</th><th>TK</th><th>TPT</th>${ds.map(x => `<th>${esc(x.p.full_name.trim().split(/\s+/).pop())}</th>`).join('')}</tr></thead><tbody>${nhom().map(([t, i]) => { const s = sum(i, k => tong[k]); return `<tr><th>${t}</th><td class="num"><b>${D.short(s)}</b></td>${o(s * tk / 100)}${o(s * (100 - tk) / 100)}${ds.map(x => o(sum(i, k => x.m[k]))).join('')}</tr>`; }).join('')}</tbody></table></div>`;
        };
        $$('[data-tl]', f).forEach(o => { o.oninput = () => { const v = Math.max(0, Math.min(100, D.parseQty(o.value) || 0)); tk = o.dataset.tl === 'TK' ? v : 100 - v; ve(o); }; o.onblur = () => ve(); });
        $$('[data-ky]', f).forEach(x => { x.onclick = () => { ky = x.dataset.ky; $$('[data-ky]', f).forEach(z => z.setAttribute('aria-pressed', String(z === x))); ve(); }; });
        ve(); if (!ds.length) $('button[type=submit]', f).disabled = true;
        if (D.chotMo()) { ganDuyet(f, y, () => tk); setTimeout(() => { if (document.activeElement?.blur) document.activeElement.blur(); if (tuan) $('.ts-ky', f)?.scrollIntoView({ block: 'start' }); if (ai) $$('.dk-n', f).find(n => n.dataset.id === ai)?.scrollIntoView({ block: giu ? 'center' : 'start' }); }, 50); }
      },
      onSubmit: async () => {
        const c = chia(), con = k => (cu[k] ? (S.sales_goals || []).filter(g => g.parent_id === cu[k].id) : []), daChia = DV.filter(k => con(k).length);
        if (!(await D.confirm('Chốt số cho 2 công ty?', `TK ${D.money(c.TK)}, TPT ${D.money(c.TPT)}, chia sẵn 12 tháng theo đúng kế hoạch của sales.${daChia.length ? ` Các kỳ nhỏ đang có của ${daChia.join(' và ')} được thay bằng số mới.` : ''}`, 'Chốt số', false))) { setTimeout(() => D.tongHopSales(y, tk)); return false; }
        const ok = await D.attempt(async () => {
          for (const k of DV) {
            if (!(c[k] > 0)) continue;
            // Ghi kỳ nhỏ mới xong mới bỏ kỳ nhỏ cũ, lỡ rớt mạng giữa chừng thì không mất số
            const bo = con(k), chung = { scope: 'cong_ty', don_vi: k, team_id: null, profile_id: null, dim: 'tong', brand_id: null, categ_id: null, product_id: null, province: '', customer_id: null, qty_target: null, orders_target: null, new_customers: null };
            const g = cu[k] ? (await D.Store.saveRow('sales_goals', { id: cu[k].id, revenue_target: c[k], note: 'Chốt từ tổng hợp sales' }), cu[k]) : await D.Store.saveRow('sales_goals', { ...chung, period_type: 'nam', date_from: a, date_to: b, revenue_target: c[k], note: 'Chốt từ tổng hợp sales' });
            const m = tong.map(v => Math.round(c[k] * v / nam / 1000) * 1000); let cuoi2 = 11; while (cuoi2 > 0 && !(m[cuoi2] > 0)) cuoi2--; m[cuoi2] += c[k] - sum(m, v => v);
            const moi = []; for (let i = 0; i < 12; i++) moi.push(await D.Store.saveRow('sales_goals', { ...chung, period_type: 'thang', date_from: th[i][0], date_to: th[i][1], parent_id: g.id, revenue_target: m[i], note: '' }));
            for (const x of bo) await D.Store.deleteRow('sales_goals', x.id);
          }
        }, 'Đã chốt số cho 2 công ty');
        await D.refresh(true); D.route(); return ok !== false;
      }
    });
  };
  // GY_0127_521: Giao doanh số, mục tiêu khách và sản phẩm của từng sales: đã đủ chưa, còn thiếu bao nhiêu
  D.theSales = y => {
    const a = `${y}-01-01`, b = `${y}-12-31`, ds = soLieu({ a, b, nv: D.xemTong() ? '' : S.me.id, dv: '' }).nguoi; if (!ds.length) return '';
    const dong = (t, v, m, n, dv) => `<p><span>${t}</span><b class="num">${v ? D.short(v) : 'Chưa đặt'}</b><small class="${m && v < m * 0.99 ? 'thieu' : ''}">${phu(v, m)}</small><em>${n ? `${num(n)} ${dv}` : ''}</em></p>`;
    return `<section class="card gd-sl"><h2>Mục tiêu khách và sản phẩm năm ${esc(String(y))}</h2>${ds.map(x => { const k = D.gopMuc('khach', a, b, { nv: x.p.id }), s = [...D.gopMuc('nhom_sp', a, b, { nv: x.p.id }), ...D.gopMuc('product', a, b, { nv: x.p.id })], tinh = new Set(k.map(z => S.customers.find(c => c.id === z.id)?.province).filter(Boolean)).size;
      return `<button type="button" data-snv="${esc(x.p.id)}" style="--m:${D.mauNguoi(x.p.id)}"><header><i class="gd-av" aria-hidden="true">${esc(D.initials(x.p.full_name))}</i><b>${esc(x.p.full_name)}</b><span class="num">${x.m ? 'Chỉ tiêu ' + D.short(x.m) : 'Chưa giao chỉ tiêu'}</span>${D.tic('chev', 'chev')}</header>${dong('Khách', x.kh, x.m, k.length, 'khách')}${dong('Sản phẩm', x.sp, x.m, s.length, 'mục')}${tinh ? `<p><span>Tỉnh</span><b>${num(tinh)} tỉnh</b><small></small><em></em></p>` : ''}</button>`; }).join('')}</section>`;
  };

  // ---------- Thời vụ theo vùng và ba ngành (GY_0127_531, 565, 566) ----------
  // Số gợi ý suy từ mùa mưa, mùa khô, lịch lúa và cây trồng từng vùng; chưa phải số bán thật, người giao chỉ tiêu sửa lại
  const NGANH = [['dc', 'Điện cơ'], ['nc', 'Nông cơ'], ['mh', 'Máy hàn']];
  const VUNG = [
    { k: 'hcm', day: [{ k: "Tháng 12 tới 4", v: "Công trình chạy mùa khô", s: "DC1 máy laser cân mực; DC4 khoan, đục bê tông, rung gạch; DC2 khoan, mài pin; máy hàn", t: [12, 1, 2, 3, 4] }, { k: "Tháng 1, trước Tết", v: "Sửa nhà, sơn lại", s: "DC4 phun sơn; DC2 khoan, bắt vít, thổi gió pin; NC1 dây và đầu xịt rửa áp lực", t: [1] }, { k: "Tháng 5 tới 7", v: "Đầu mùa mưa, cỏ lên nhanh", s: "DC3 cắt cỏ, cưa, kéo cắt cành pin; NC2 máy cắt cỏ", t: [5, 6, 7] }, { k: "Tháng 10 tới 12", v: "Hoàn thiện cuối năm", s: "DC1 laser; DC4 phun sơn, rung gạch; DC2 mài, bulong; máy hàn", t: [10, 11, 12] }],
      t: 'TP.HCM', tinh: ['TP.HCM'], ghi: ['Mùa mưa từ giữa tháng 5 tới cuối tháng 11, mùa khô tháng 12 tới tháng 4.', 'Điện cơ, máy hàn bán mạnh lúc công trình chạy mùa khô và chạy hoàn thiện cuối năm.', 'Nông cơ nhích lên đầu mùa mưa, khi cỏ mọc nhanh.'],
      dc: [130, 70, 130, 130, 100, 100, 85, 85, 70, 85, 115, 130], nc: [100, 70, 100, 100, 130, 130, 115, 100, 100, 100, 100, 100], mh: [130, 70, 115, 115, 100, 100, 100, 85, 85, 100, 115, 130] },
    { k: 'dong', day: [{ k: "Tháng 1 tới 5", v: "Thu hoạch điều, có tiền mua máy", s: "DC3 cưa, kéo cắt cành pin để tỉa vườn sau thu; NC2 động cơ nổ", t: [1, 2, 3, 4, 5] }, { k: "Tháng 12 tới 4", v: "Nhà xưởng, công trình mùa khô", s: "DC2 mài, bulong; DC4 khoan, đục bê tông; DC1 laser; máy hàn", t: [12, 1, 2, 3, 4] }, { k: "Tháng 5 tới 9", v: "Mùa mưa, dọn cỏ vườn cao su, điều", s: "NC2 máy cắt cỏ và phụ tùng; NC3 bình xịt điện; DC3 cắt cỏ pin", t: [5, 6, 7, 8, 9] }],
      t: 'Miền Đông', tinh: ['Đồng Nai', 'Bình Phước', 'Tây Ninh', 'Bình Dương', 'Bà Rịa - Vũng Tàu'], ghi: ['Mưa, khô giống TP.HCM.', 'Bình Phước thu điều tháng 1 tới 4, Đồng Nai tháng 2 tới 5: nhà vườn có tiền mua máy.', 'Mùa mưa cỏ lên nhanh, máy cắt cỏ và bình xịt bán tốt từ tháng 5.'],
      dc: [130, 70, 130, 130, 100, 100, 85, 85, 70, 85, 115, 130], nc: [100, 70, 115, 115, 130, 130, 130, 115, 115, 100, 100, 100], mh: [130, 70, 115, 115, 100, 100, 85, 85, 85, 100, 115, 130] },
    { k: 'tay', day: [{ k: "Tháng 1 tới 3", v: "Thu đông xuân, sửa máy", s: "DC2 mài, bulong; máy hàn; NC2 động cơ nổ và phụ tùng", t: [1, 2, 3] }, { k: "Tháng 4 tới 6", v: "Xuống giống hè thu", s: "NC3 bình xịt điện; NC1 dây phun, đầu bơm cao áp; NC2 động cơ nổ bơm nước", t: [4, 5, 6] }, { k: "Tháng 8, 9", v: "Thu hè thu, làm thu đông", s: "NC2 cắt cỏ bờ ruộng, phụ tùng; NC3 bình xịt; DC2 bulong, mài", t: [8, 9] }, { k: "Tháng 10 tới 12", v: "Xuống giống đông xuân chính vụ", s: "NC3 bình xịt điện; NC1 dây phun, đầu bơm; NC2 động cơ nổ", t: [10, 11, 12] }, { k: "Tháng 12 tới 4", v: "Xây nhà mùa khô", s: "DC1 laser; DC4 khoan, đục, rung gạch; DC2 khoan pin", t: [12, 1, 2, 3, 4] }],
      t: 'Miền Tây', tinh: ['Long An', 'Tiền Giang', 'Bến Tre', 'Trà Vinh', 'Vĩnh Long', 'Đồng Tháp', 'An Giang', 'Kiên Giang', 'Cần Thơ', 'Hậu Giang', 'Sóc Trăng', 'Bạc Liêu', 'Cà Mau'], ghi: ['Mùa mưa tháng 5 tới tháng 11, mưa nhiều nhất tháng 9, 10.', 'Đông xuân thu hoạch tháng 1 tới 3; hè thu xuống giống tháng 4 tới 6, thu từ tháng 8.', 'Đông xuân mới xuống giống tháng 10 tới 12, nhiều nhất tháng 11.'],
      dc: [130, 70, 130, 130, 100, 100, 85, 85, 70, 70, 100, 130], nc: [100, 70, 130, 130, 130, 100, 100, 130, 100, 130, 130, 100], mh: [130, 70, 115, 115, 100, 100, 85, 85, 85, 85, 115, 130] },
    { k: 'nguyen', day: [{ k: "Tháng 12 tới 4", v: "Tưới cà phê mùa khô", s: "NC2 động cơ nổ; NC1 đầu bơm cao áp, dây phun; phụ tùng", t: [12, 1, 2, 3, 4] }, { k: "Tháng 1 tới 3", v: "Tỉa cành sau thu hoạch", s: "DC3 cưa pin, kéo cắt cành, máy hái chè, tỉa đa năng", t: [1, 2, 3] }, { k: "Tháng 5 tới 9", v: "Mùa mưa, làm cỏ, phun thuốc", s: "NC2 máy cắt cỏ; NC3 bình xịt điện; NC1 dây phun", t: [5, 6, 7, 8, 9] }, { k: "Tháng 10 tới 12", v: "Thu cà phê, sửa kho, sân phơi", s: "DC2 mài, bulong; máy hàn; DC4 khoan, đục bê tông", t: [10, 11, 12] }],
      t: 'Tây Nguyên', tinh: ['Kon Tum', 'Gia Lai', 'Đắk Lắk', 'Đắk Nông', 'Lâm Đồng'], ghi: ['Mùa mưa từ giữa tháng 5 tới tháng 11, mùa khô tháng 12 tới tháng 4.', 'Mùa khô phải tưới cà phê: máy nổ, đầu bơm bán mạnh đầu năm.', 'Cà phê thu hoạch tháng 10 tới 12: nhà vườn có tiền mua máy.'],
      dc: [130, 70, 130, 130, 85, 85, 70, 70, 70, 85, 115, 130], nc: [130, 85, 130, 115, 130, 130, 115, 115, 100, 115, 115, 100], mh: [115, 70, 130, 115, 100, 85, 85, 85, 85, 100, 115, 130] },
    { k: 'trung', day: [{ k: "Tháng 2 tới 8", v: "Nắng ráo, công trình chạy mạnh", s: "DC1 laser; DC4 khoan, đục, rung gạch, phun sơn; DC2 khoan, mài pin; máy hàn", t: [2, 3, 4, 5, 6, 7, 8] }, { k: "Tháng 4, 5", v: "Thu đông xuân, xuống giống hè thu", s: "NC2 động cơ nổ, cắt cỏ; NC3 bình xịt điện", t: [4, 5] }, { k: "Tháng 7, 8", v: "Chằng chống nhà trước mùa bão", s: "DC2 khoan, bắt vít, bulong; DC3 cưa pin tỉa cành; máy hàn", t: [7, 8] }, { k: "Tháng 11 tới 1", v: "Dọn dẹp, sửa nhà sau mưa lũ, trước Tết", s: "NC1 đầu xịt rửa áp lực; DC2 thổi gió, khoan pin; DC4 phun sơn", t: [11, 12, 1] }],
      t: 'Miền Trung', tinh: ['Đà Nẵng', 'Quảng Nam', 'Quảng Ngãi', 'Bình Định', 'Phú Yên', 'Khánh Hoà', 'Ninh Thuận', 'Bình Thuận'], ghi: ['Mưa dồn vào tháng 9 tới 12, lớn nhất tháng 10, 11. Nắng ráo tháng 2 tới tháng 8, ngược với miền Nam.', 'Lúa đông xuân thu xong trước 20/4, hè thu thu xong đầu tháng 9 để tránh lũ.', 'Ninh Thuận, Bình Thuận khô hơn cả vùng, nên chọn riêng tỉnh để sửa.'],
      dc: [100, 70, 130, 130, 130, 130, 130, 115, 85, 70, 70, 85], nc: [115, 70, 100, 130, 130, 115, 100, 115, 100, 70, 70, 100], mh: [115, 70, 115, 130, 130, 115, 115, 115, 100, 85, 85, 100] }];
  const gonTinh = x => D.norm(String(x || '')).replace(/^(thanh pho|tinh|tp)\b\.?/, '').replace(/[^a-z]/g, '').replace(/^(hochiminh|hcm|saigon)$/, 'hcm'), vungCua = x => { const g = gonTinh(x); return g ? VUNG.find(v => v.tinh.some(t => gonTinh(t) === g)) : null; };
  const dung12 = x => Array.isArray(x) && x.length === 12 && x.every(v => Number(v) >= 0) && x.some(v => Number(v) > 0);
  const luuNganh = () => { const x = S.settings?.thoi_vu_nganh; return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
  D.coNganh = () => Object.values(luuNganh()).some(v => v && typeof v === 'object' && Object.values(v).some(dung12));
  // noi: mã vùng hoặc tên tỉnh. Tỉnh chưa sửa riêng thì theo vùng, vùng chưa sửa thì theo gợi ý
  const muaNganh = (noi, k) => { const L = luuNganh(), v = VUNG.find(z => z.k === noi) || vungCua(noi) || VUNG[2], x = [L[noi]?.[k], L[v.k]?.[k]].find(dung12); return x ? x.map(Number) : v[k]; };
  // Gợi ý cho một sales: bình quân theo khách đang phụ trách ở vùng nào, thuộc ngành nào; khách có mục tiêu lớn thì nặng hơn
  D.goiMua = (id, y) => { const muc = new Map(D.gopMuc('khach', `${y}-01-01`, `${y}-12-31`, { nv: id }).map(x => [x.id, x.m])), x = S.customers.filter(c => c.active !== false && c.salesperson_id === id).map(c => { const tinh = [c.province_old, c.province].find(vungCua); return tinh ? [muc.get(c.id) || 1e6, muaNganh(luuNganh()[tinh] ? tinh : vungCua(tinh).k, D.custSeg(c) === 'dai_ly_nc' ? 'nc' : 'dc')] : null; }).filter(Boolean), t = sum(x, z => z[0]); return t ? DEU.map((_, i) => Math.round(sum(x, z => z[0] * z[1][i]) / t)) : null; };
  // Mở mục Thời vụ ở Kế hoạch doanh thu thuần
  D.moThoiVu = (y, nv = '') => { Object.assign(D.filter('kh-hd', { seg: '', per: 'nam', dv: '', nv: '' }), { y, nv, muc: 'mua' }); if (location.hash === '#/ke-hoach-hanh-dong') D.route(); else location.hash = '#/ke-hoach-hanh-dong'; setTimeout(() => $('.khd-muc')?.scrollIntoView({ block: 'start' }), 350); };
  D.thoiVuNganh = (y, noi0) => {
    const sua = D.giaoCty(), toi = D.dienMua(S.me.id) && !D.khoaKh(S.me.id, y), moi = {};   // moi: chỗ đã sửa trong lần mở này, đổi vùng không mất
    let noi = noi0 || (D.goiMua(S.me.id, y) && vungCua([...S.customers].filter(c => c.salesperson_id === S.me.id).map(c => [c.province_old, c.province].find(vungCua)).filter(Boolean)[0])?.k) || 'tay';
    const HANG = { dc: 'DC1 tia laser. DC2 máy khoan, mài, bulong, thổi gió dùng pin và mài, thổi gió dùng điện. DC3 cưa, cắt cỏ, kéo cắt cành, hái chè (tỉa đa năng) dùng pin. DC4 khoan, đục bê tông, rung gạch, phun sơn dùng điện.', nc: 'Dây phun xịt, đầu bơm cao áp; máy cắt cỏ, động cơ nổ; bình xịt điện', mh: 'Máy hàn điện tử' };
    D.sheet({
      title: 'Xác định thời vụ kinh doanh', wide: true, submit: 'Lưu thời vụ',
      sub: `${sua ? 'Chọn vùng hoặc tỉnh rồi sửa số. ' : ''}Tháng bình thường là 100, bán mạnh thì cao hơn.`,
      body: `<div class="tv-ghim"><div class="bm-seg tv-vung" role="group" aria-label="Vùng">${VUNG.map(v => `<button type="button" data-vung="${v.k}">${v.t}</button>`).join('')}</div>
        <label class="field tv-tinh"><span>Tỉnh</span><select name="tinh" aria-label="Tỉnh"></select></label></div>
        <div class="tv-ghi" data-ghi></div><div data-bang></div>
        <div class="tv-nut">${toi ? `<button type="button" class="btn" data-toi>${D.thoiVuRieng(S.me.id) ? 'Sửa thời vụ của tôi' : 'Điền thời vụ của tôi'}</button>` : ''}<button type="button" class="btn" data-xem>Xem thời vụ từng sales</button></div>`,
      onOpen: f => {
        $('.tv-ghim', f).prepend($('h2', f), $('.sheet-sub', f)); $('.tv-ghim', f).classList.add('co-dau'); // GY_0127_636: tiêu đề và dòng hướng dẫn đứng yên khi cuộn
        const cat = () => { if (!sua) return; const v = Object.fromEntries(NGANH.map(([k]) => [k, DEU.map((_, i) => Math.max(0, Math.min(500, Math.round(D.parseQty(f[k + i]?.value) || 0))))])); if (NGANH.some(([k]) => JSON.stringify(v[k]) !== JSON.stringify(moi[noi]?.[k] || muaNganh(noi, k)))) moi[noi] = v; };
        const ve = () => {
          const v = VUNG.find(z => z.k === noi) || vungCua(noi), rieng = Object.keys(luuNganh());
          $$('[data-vung]', f).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vung === v.k)));
          f.tinh.innerHTML = `<option value="${v.k}">Cả vùng ${v.t}</option>${v.tinh.length > 1 ? v.tinh.map(t => `<option value="${esc(t)}" ${t === noi ? 'selected' : ''}>${esc(t)}${rieng.includes(t) || moi[t] ? ' (đã sửa riêng)' : ''}</option>`).join('') : ''}`; $('.tv-tinh', f).hidden = v.tinh.length < 2;
          $('[data-ghi]', f).innerHTML = `${v.ghi.map(t => `<p>${esc(t)}</p>`).join('')}<small>${dung12(luuNganh()[noi]?.dc) ? 'Số đã được sửa theo thực tế.' : 'Số app gợi ý theo mùa và lịch trồng trọt, chưa phải số bán thật.'}</small>`;
          const thang = Number(D.today().slice(5, 7)), dung = d => d.t.includes(thang); // GY_0127_621: việc đang vào mùa đứng trước
          $('[data-ghi]', f).insertAdjacentHTML('beforeend', `<div class="tv-day"><b>Nên tập trung sản phẩm nào</b>${[...v.day].sort((a, b) => dung(b) - dung(a)).map(d => `<div class="${dung(d) ? 'nay' : ''}"><span>${esc(d.k)}${dung(d) ? ' · đang vào mùa' : ''}</span><p><b>${esc(d.v)}:</b> ${esc(d.s)}</p></div>`).join('')}</div>`);
          $('[data-bang]', f).innerHTML = `<table class="tv-ng ba"><thead><tr><th>Tháng</th>${NGANH.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead><tbody>${DEU.map((_, i) => `<tr><th>T${i + 1}</th>${NGANH.map(([k, t]) => { const x = (moi[noi]?.[k] || muaNganh(noi, k))[i]; return `<td><label class="pt">${sua ? `<input name="${k}${i}" inputmode="numeric" value="${x}" class="${lopMua(x)}" aria-label="${t} tháng ${i + 1}, phần trăm">` : `<i class="${lopMua(x)}">${num(x)}</i>`}</label></td>`; }).join('')}</tr>`).join('')}</tbody></table><div class="tv-hang">${NGANH.map(([k, t]) => `<p><b>${t}</b> ${esc(HANG[k])}</p>`).join('')}</div>`;
          $$('.tv-ng input', f).forEach(o => { o.oninput = () => { o.className = lopMua(D.parseQty(o.value) || 0); }; });
        };
        $$('[data-vung]', f).forEach(b => { b.onclick = () => { cat(); noi = b.dataset.vung; ve(); }; }); f.tinh.onchange = () => { cat(); noi = f.tinh.value; ve(); };
        const t = $('[data-toi]', f); if (t) t.onclick = () => D.thoiVuSheet(y, S.me.id);
        $('[data-xem]', f).onclick = () => { $('#modal').innerHTML = ''; D.moThoiVu(y, D.xemTong() ? '' : S.me.id); };
        ve(); f._cat = cat;
      },
      onSubmit: !sua ? undefined : async f => {
        f._cat(); if (!Object.keys(moi).length) { // chưa sửa gì vẫn cho lưu: nghĩa là đồng ý dùng số gợi ý của vùng đang xem
          moi[noi] = Object.fromEntries(NGANH.map(([k]) => [k, [...muaNganh(noi, k)]])); }
        if (!Object.values(moi).every(v => NGANH.every(([k]) => dung12(v[k])))) { D.toast('Mỗi ngành phải có ít nhất một tháng lớn hơn 0', 'bad'); return false; }
        if (!(await D.attempt(() => D.Store.saveSetting('thoi_vu_nganh', { ...luuNganh(), ...moi }), 'Đã lưu thời vụ'))) return false; await D.refresh(true); D.route(); return true;
      }
    });
  };

  // ---------- Khách mục tiêu theo 12 tháng (GY_0127_536) ----------
  const daThu = k => { try { return localStorage.getItem('leandms-thu-' + k) === '1'; } catch { return false; } };
  document.addEventListener('toggle', e => { if (e.target.classList?.contains('k12-thu')) { try { localStorage.setItem('leandms-thu-' + e.target.dataset.thu, e.target.open ? '0' : '1'); } catch { /* máy không cho lưu */ } } }, true);
  D.khach12 = (y, { nv = '', dv = '', hop = () => true, nut = () => '', phu = () => '' }) => {
    const ds = D.gopMuc('khach', `${y}-01-01`, `${y}-12-31`, { nv, dv }).map(x => ({ ...x, c: S.customers.find(c => c.id === x.id) })).filter(x => x.c && hop(x.c)).sort((a, b) => b.m - a.m); if (!ds.length) return '';
    const ids = new Set(ds.map(x => x.id)), th = Array.from({ length: 12 }, (_, i) => thangCua(y, i)), nay = D.today();
    const cua = x => th.map(([a, b]) => sum(x.gs, g => (g.date_from <= b && g.date_to >= a ? D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b).m : 0)));
    const hang = ds.map(x => ({ x, m: cua(x) })), tong = th.map((_, i) => sum(hang, h => h.m[i])), dat = th.map(([a, b]) => sum(S.orders.filter(o => ids.has(o.partner_id) && D.DOCS.order.counted.includes(o.status) && o.order_date >= a && o.order_date <= b && (!nv || D.salesOf(o) === nv)), o => Number(o.total || 0) - Number(o.shipping_fee || 0)));
    // GY_0127_647: ô kỳ gọn: tên kỳ và % thực đạt, số kế hoạch, một thanh, số đã đạt. Kỳ đã qua mà thiếu thì đỏ, đang chạy thì theo màu thẻ
    const oKy = (ten, a, b, ke, co, trong) => { const qua = b < nay, p = pt(co, ke), m = p == null ? (co ? 'tang' : '') : p >= 100 ? 'tang' : qua ? 'giam' : ''; return `<div class="${a <= nay && nay <= b ? 'nay' : ''} ${m}"><p><span>${ten}</span>${p != null && (co || qua) ? `<em>${p > 999 ? '>999' : p}%</em>` : ''}</p><b class="num">${ke ? D.short(ke) : '-'}</b><i><s style="width:${Math.min(100, p || 0)}%"></s></i><small>${co ? 'đạt ' + D.short(co) : qua && ke ? trong : ''}</small></div>`; };
    // GY_0127_638, 641: chạm tiêu đề để thu gọn từng phần, app nhớ lựa chọn trên máy này
    return `<div class="k12"><details class="k12-thu" data-thu="12" ${daThu('12') ? '' : 'open'}><summary><h3>Kế hoạch 12 tháng năm ${y}</h3>${D.icon('down', 'chev')}</summary><div class="k12-l">${th.map(([a, b], i) => oKy('T' + (i + 1), a, b, tong[i], dat[i], 'chưa bán')).join('')}</div>
      <div class="k12-l quy">${[0, 1, 2, 3].map(q => oKy('Quý ' + (q + 1), th[q * 3][0], th[q * 3 + 2][1], sum(tong.slice(q * 3, q * 3 + 3), v => v), sum(dat.slice(q * 3, q * 3 + 3), v => v), 'chưa bán')).join('')}</div></details>
      <details class="k12-thu" data-thu="khach" ${daThu('khach') ? '' : 'open'}><summary><h3>Kế hoạch và thực đạt từng khách</h3>${D.icon('down', 'chev')}</summary><p class="small k12-g">Chạm khách để xem từng tháng. ▲ đạt tiến độ, ▼ chậm.</p>
      ${hang.map(h => { const d = th.map(([a, b]) => sum(S.orders.filter(o => o.partner_id === h.x.id && D.DOCS.order.counted.includes(o.status) && o.order_date >= a && o.order_date <= b && (!nv || D.salesOf(o) === nv)), o => Number(o.total || 0) - Number(o.shipping_fee || 0))), td = sum(d, v => v), p = pt(td, h.x.m);
        // GY_0127_646: so với phần kế hoạch tính tới hôm nay: đạt hoặc vượt thì xanh, chậm thì đỏ
        const can = sum(h.x.gs, g => (g.date_from <= nay ? D.mucKy(g, g.date_from, g.date_to < nay ? g.date_to : nay).m : 0)), nhip = can > 0 ? (td >= can * 0.999 ? 'tang' : 'giam') : td > 0 ? 'tang' : '';
        return `<details class="k12-k"><summary><span class="k12-t"><b>${esc(h.x.c.name)}</b><small>${esc([h.x.c.province, D.nhieuNganh() ? D.nhomTxt(h.x.c) : '', phu(h.x)].filter(Boolean).join(' · '))}${td ? '' : ' · <span class="owe">chưa mua</span>'}</small></span><span class="k12-p"><b class="num">${D.short(td)} / ${D.short(h.x.m)}</b><span class="${nhip}" ${nhip ? `title="Kế hoạch tới hôm nay ${D.short(can)}"` : ''}><i><s style="width:${Math.min(100, p || 0)}%"></s></i><em>${nhip ? `<span aria-hidden="true">${nhip === 'tang' ? '▲' : '▼'}</span>` : ''}${ptTxt(p)}</em></span></span></summary>
          <div class="k12-l">${h.m.map((v, i) => oKy('T' + (i + 1), th[i][0], th[i][1], v, d[i], 'chưa mua')).join('')}</div><div class="k12-nut"><a class="btn sm" href="#/khach-hang/${h.x.id}">Hồ sơ</a>${nut(h.x.id)}</div></details>`; }).join('')}</details></div>`;
  };

  // ---------- Trạng thái và duyệt kế hoạch của sales (GY_0127_529, 530) ----------
  const TT = { dang_lap: ['Đang lập', ''], cho_chot: ['Chờ chốt', 'cho'], can_sua: ['Cần sửa', 'sua'], da_chot: ['Đã chốt', 'xong'] }, THU_TU = ['cho_chot', 'can_sua', 'dang_lap', 'da_chot'];
  const VIEC = { gui: 'Đề nghị chốt', rut: 'Rút lại', de_xuat: 'Đề xuất chỉ tiêu', nhan_so: 'Nhận số đề xuất', yeu_cau: 'Yêu cầu sửa', chot: 'Chốt kế hoạch', mo: 'Mở lại để sửa' };
  const vien = k => `<span class="vc ${TT[k.trang_thai][1]}">${TT[k.trang_thai][0]}</span>`;
  D.vienChot = (id, y) => vien(D.keHoachCua(id, y));
  D.demChot = y => { const d = doiSales('').map(p => D.keHoachCua(p.id, y).trang_thai); return THU_TU.map(k => [d.filter(x => x === k).length, TT[k][0].toLowerCase()]).filter(x => x[0]).map(x => x.join(' ')).join(', '); };
  D.choChot = y => doiSales('').filter(p => D.keHoachCua(p.id, y).trang_thai === 'cho_chot').length;
  // Kế hoạch còn thiếu gì: dùng trước khi sales gửi, lúc duyệt và khi yêu cầu sửa
  const kiemKh = (id, y) => { const a = `${y}-01-01`, b = `${y}-12-31`, m = cuaNv(a, b, id), kh = cong('khach', a, b, { nv: id }), sp = sanPham(a, b, { nv: id }), mua = !!D.thoiVuRieng(id, y);
    return { m, kh, sp, mua, thieu: [...(!m ? ['Chưa có chỉ tiêu năm'] : []), ...(m && kh < m * 0.99 ? [`Thiếu ${D.short(m - kh)} khách mục tiêu`] : []), ...(m && sp < m * 0.99 ? [`Thiếu ${D.short(m - sp)} sản phẩm mục tiêu`] : []), ...(!mua ? ['Chưa điền thời vụ'] : [])] }; };
  const chuyen = async (id, y, viec, ghi, so, bao, moc, ep) => { const ok = await D.attempt(() => D.Store.keHoachChuyen(id, Number(y), viec, ghi, so, moc, ep), bao); if (ok || moc !== undefined) { await D.refresh(true); D.route(); } return ok; };
  const guiChot = async y => { const k = kiemKh(S.me.id, y);
    if (!(await D.confirm(`Đề nghị chốt kế hoạch năm ${y}?`, `${k.thieu.length ? k.thieu.join(', ') + '. ' : 'Kế hoạch đã đủ. '}Gửi rồi thì chưa sửa được, cần sửa thì bấm Rút lại.`, 'Gửi đề nghị', false))) return;
    chuyen(S.me.id, y, 'gui', '', null, 'Đã gửi đề nghị chốt'); };
  const laSales = id => doiSales('').some(p => p.id === id);
  // Nút trên thẻ chỉ tiêu ở Giao doanh số
  D.nutChot = (id, y) => { const k = D.keHoachCua(id, y); return D.giaoCty() ? `<button type="button" class="btn sm" data-duyet="${esc(id)}">${k.trang_thai === 'cho_chot' ? 'Duyệt' : 'Kế hoạch'}</button>` : id !== S.me.id ? '' : ['dang_lap', 'can_sua'].includes(k.trang_thai) ? '<button type="button" class="btn sm" data-gui-chot>Đề nghị chốt</button>' : k.trang_thai === 'cho_chot' ? '<button type="button" class="btn sm" data-rut-chot>Rút lại</button>' : ''; };
  // Dải trạng thái dưới các bước lập kế hoạch
  D.daiChot = (y, nv) => {
    if (!D.chotMo()) return '';
    if (!nv || !laSales(nv)) return '';   // GY_0127_643: xem cả đội thì duyệt ở bước cuối của Các bước lập KHKD
    const k = D.keHoachCua(nv, y), toi = nv === S.me.id, q = k.updated_at ? D.fmtDT(k.updated_at) : '', giao = D.nguoiCty().map(D.nameOf).filter(Boolean).join(', ') || 'người giao chỉ tiêu';
    const chu = { dang_lap: toi ? 'Lập xong thì bấm Đề nghị chốt.' : 'Chưa gửi đề nghị chốt.', cho_chot: `Gửi lúc ${q}, chờ ${giao} chốt.`, can_sua: `Cần sửa: ${k.ghi_chu}`, da_chot: `Chốt lúc ${q}.` }[k.trang_thai];
    return `<div class="dc-dai ${TT[k.trang_thai][1]}"><span><b>${toi ? 'Kế hoạch của bạn' : esc(D.nameOf(nv))} ${vien(k)}</b><small>${esc(chu)}${k.de_xuat ? ` Đề xuất chỉ tiêu ${D.short(k.de_xuat)}, chờ nhận.` : ''}</small></span>${D.nutChot(nv, y)}</div>`;
  };
  D.ganChot = (v, y) => {
    $$('[data-duyet]', v).forEach(b => { b.onclick = () => D.tongHopSales(Number(y), undefined, { ai: b.dataset.duyet }); });
    $$('[data-gui-chot]', v).forEach(b => { b.onclick = () => guiChot(y); });
    $$('[data-lap-tuan]', v).forEach(b => { b.onclick = () => D.lapTuan(b.dataset.lapTuan); });
    $$('[data-rut-chot]', v).forEach(b => { b.onclick = () => chuyen(S.me.id, y, 'rut', '', null, 'Đã rút lại, sửa tiếp được'); });
  };
  // Trước khi chốt, cho người duyệt thấy app sẽ cấp hạn mức nợ bao nhiêu cho khách trong kế hoạch này (GY_0127_624)
  const hanMucSeCap = (id, y) => { if (!D.nhieuNganh() || String(y) !== D.today().slice(0, 4)) return ''; const ds = D.gopMuc('khach', `${y}-01-01`, `${y}-12-31`, { nv: id }).map(x => { const c = S.customers.find(z => z.id === x.id), h = c && D.hanMucTu(x.m, Number(c.debt_days), c.he_so_no); return h ? { h, n: Number(c.debt_days), k: Number(c.he_so_no) || 0, cu: Number(c.debt_limit) || 0 } : null; }).filter(Boolean); return ds.length ? `<p class="dk-ghi">Chốt xong app cấp hạn mức nợ <b>${D.short(sum(ds, x => x.h))}</b> cho ${num(ds.length)} khách (đang ${D.short(sum(ds, x => x.cu))}), nợ lâu nhất ${num(Math.max(...ds.map(x => x.n)))} ngày.${ds.some(x => !x.k) ? ` ${num(ds.filter(x => !x.k).length)} khách chưa đặt hệ số uy tín (K), đang tính 0,5. <a href="#/cau-hinh/cong-no">Đặt hệ số uy tín (K)</a>` : ''}</p>` : ''; };
  const theDuyet = (p, y) => {
    const k = D.keHoachCua(p.id, y), x = kiemKh(p.id, y), pt2 = v => (x.m ? ` <small>${Math.round(v / x.m * 100)}%</small>` : ''), xong = k.trang_thai === 'da_chot';
    return `<article class="dk-n" data-id="${esc(p.id)}" data-tt="${k.trang_thai}" style="--m:${D.mauNguoi(p.id)}"><header><i class="gd-av" aria-hidden="true">${esc(D.initials(p.full_name))}</i><b>${esc(p.full_name)}</b>${vien(k)}</header>
      <div class="dk-so"><p><span>Chỉ tiêu</span><b class="num">${x.m ? D.short(x.m) : 'Chưa giao'}</b></p><p><span>Khách</span><b class="num">${D.short(x.kh)}${pt2(x.kh)}</b></p><p><span>Sản phẩm</span><b class="num">${D.short(x.sp)}${pt2(x.sp)}</b></p><p><span>Thời vụ</span><b>${x.mua ? 'Đã điền' : 'Chưa điền'}</b></p></div>
      ${k.de_xuat ? `<p class="dk-dx"><span>Đề xuất chỉ tiêu <b>${D.short(k.de_xuat)}</b>${x.m ? ` thay ${D.short(x.m)}` : ''}</span><button type="button" class="btn sm" data-nhan>Nhận số này</button></p>` : ''}
      ${xong ? '' : `<p class="dk-thieu ${x.thieu.length ? '' : 'du'}">${x.thieu.length ? esc(x.thieu.join(' · ')) : 'Đủ để chốt'}</p>`}${xong ? '' : hanMucSeCap(p.id, y)}${k.ghi_chu ? `<p class="dk-ghi">${k.trang_thai === 'can_sua' ? 'Đã yêu cầu: ' : 'Lời nhắn: '}${esc(k.ghi_chu)}</p>` : ''}
      <div class="dk-nut"><button type="button" class="btn sm" data-xem>Xem kế hoạch</button>${xong ? '<button type="button" class="btn sm" data-mo>Mở lại</button>' : '<button type="button" class="btn sm" data-yc>Yêu cầu sửa</button><button type="button" class="btn sm tint" data-chot>Chốt</button>'}</div>
      <div class="dk-yc" hidden><div class="dc-ly">${[...x.thieu, 'Chỉ tiêu tháng chưa hợp lý'].map(t => `<button type="button" data-goi="${esc(t)}">${esc(t)}</button>`).join('')}</div><textarea rows="2" maxlength="600" placeholder="Ghi chỗ cần sửa" aria-label="Chỗ cần sửa"></textarea><button type="button" class="btn sm primary" data-gui-yc>Gửi yêu cầu</button></div>
      ${(k.lich_su || []).length ? `<details class="dk-ls"><summary>Lịch sử (${num(k.lich_su.length)})</summary>${[...k.lich_su].reverse().map(l => `<p><b>${D.fmtDT(l.luc)}${l.boi ? ' · ' + esc(D.nameOf(l.boi) || '') : ''}</b>${esc(VIEC[l.viec] || l.viec)}${l.so ? ' ' + D.short(l.so) : ''}${l.ghi ? ': ' + esc(l.ghi) : ''}</p>`).join('')}</details>` : ''}</article>`;
  };
  const ganDuyet = (f, y, tk) => {
    // Mở lại phiếu thì dòng báo lỗi bị dọn, nên báo lại để biết vì sao chưa làm được
    const lai = (id, tkNay) => { const loi = $('#toasts .toast.bad')?.textContent?.trim(); D.tongHopSales(y, tkNay, { ai: id, giu: true }); if (loi) D.toast(loi, 'bad'); };
    $$('[data-loc-tt]', f).forEach(b => { b.onclick = () => { $$('[data-loc-tt]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); $$('.dk-n', f).forEach(n => { n.hidden = !!b.dataset.locTt && n.dataset.tt !== b.dataset.locTt; }); }; });
    $$('.dk-n', f).forEach(n => {
      const id = n.dataset.id, lam = async (viec, ghi, bao) => { const t = tk(); if (await chuyen(id, y, viec, ghi, null, bao)) lai(id, t); }, k = D.keHoachCua(id, y), x = kiemKh(id, y), nut = (s2, fn) => { const b = $(s2, n); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } finally { b.disabled = false; } }; };
      nut('[data-xem]', () => { $('#modal').innerHTML = ''; Object.assign(D.filter('kh-hd', { seg: '', per: 'nam', dv: '', nv: '' }), { y, nv: id, per: 'nam', seg: '', dv: '', muc: 'khach' }); if (location.hash === '#/ke-hoach-hanh-dong') D.route(); else location.hash = '#/ke-hoach-hanh-dong'; scrollTo(0, 0); });
      nut('[data-yc]', () => { const h = $('.dk-yc', n); h.hidden = !h.hidden; if (!h.hidden) $('textarea', h).focus(); });
      $$('[data-goi]', n).forEach(b => { b.onclick = () => { const o = $('.dk-yc textarea', n); o.value = [o.value.trim(), b.dataset.goi].filter(Boolean).join('. '); }; });
      nut('[data-gui-yc]', () => { const g = $('.dk-yc textarea', n).value.trim(); if (!g) return D.toast('Ghi rõ chỗ cần sửa', 'bad'); return lam('yeu_cau', g, 'Đã gửi yêu cầu sửa'); });
      nut('[data-mo]', () => lam('mo', '', 'Đã mở lại để sửa'));
      nut('[data-chot]', async () => { const t = tk(), loi = [...(k.de_xuat ? [`sales đề xuất ${D.short(k.de_xuat)} nhưng chưa nhận`] : []), ...x.thieu.map(z => z[0].toLowerCase() + z.slice(1)), ...(k.trang_thai === 'cho_chot' ? [] : ['sales chưa gửi đề nghị chốt'])];
        if (loi.length && !(await D.confirm(`Chốt kế hoạch của ${D.nameOf(id)}?`, `Lưu ý: ${loi.join(', ')}.`, 'Vẫn chốt', false))) return lai(id, t);
        await chuyen(id, y, 'chot', '', null, 'Đã chốt kế hoạch', k.updated_at || null, k.trang_thai !== 'cho_chot'); lai(id, t); });
      nut('[data-nhan]', async () => { const t = tk(), so = Number(k.de_xuat);
        // Máy chủ ghi chỉ tiêu năm và xoá đề xuất trong một bước; kỳ nhỏ đã chia thì đổi theo cùng tỷ lệ
        await D.attempt(async () => { await D.Store.keHoachChuyen(id, y, 'nhan_so', '', so); await D.refresh(true); const g = (S.sales_goals || []).find(z => !z.parent_id && z.scope === 'nhan_vien' && z.profile_id === id && z.dim === 'tong' && !z.cust_seg && z.period_type === 'nam' && z.date_from === `${y}-01-01`); if (g) await D.chiaLaiMuc?.(g.id, so); }, 'Đã nhận số đề xuất làm chỉ tiêu');
        await D.refresh(true); D.route(); lai(id, t); });
    });
  };

  // ---------- Kế hoạch tuần: từng sales lập, duyệt riêng (GY_0127_575) ----------
  const congN = (x, n) => { const z = new Date(x + 'T12:00:00'); z.setDate(z.getDate() + n); return D.ymd(z); }, thuHai = x => congN(x, -((new Date(x + 'T12:00:00').getDay() + 6) % 7)), ngan = x => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
  const kyTuan = t => `${ngan(t)} đến ${ngan(congN(t, 6))}`, tuanCua = (id, t) => (S.ke_hoach_tuan || []).filter(k => k.profile_id === id && String(k.tuan).slice(0, 10) === t).sort((a, b) => b.id - a.id)[0] || null;
  const datTuan = (id, t) => ban(t, congN(t, 6), { nv: id });
  const chuyenTuan = async (id, t, viec, ghi, so, bao, moc) => { const ok = await D.attempt(() => D.Store.keHoachTuan(id, t, viec, ghi, so, moc), bao); await D.refresh(true); D.route(); return ok; };
  // Sales lập kế hoạch một tuần: tự gõ số và việc, app chỉ nhắc tháng còn thiếu bao nhiêu
  D.lapTuan = (t0 = thuHai(D.today())) => {
    const id = S.me.id, k = tuanCua(id, t0), khoa = k && ['cho_chot', 'da_chot'].includes(k.trang_thai), nay = D.today(), th = nay >= t0 && nay <= congN(t0, 6) ? nay : congN(t0, 3), a = th.slice(0, 8) + '01', b = cuoi(Number(th.slice(0, 4)), Number(th.slice(5, 7))), m = cuaNv(a, b, id), d = ban(a, b, { nv: id });
    D.sheet({
      title: 'Kế hoạch tuần', sub: k ? `Trạng thái: ${TT[k.trang_thai][0]}.${k.ghi_chu ? ' Cần sửa: ' + esc(k.ghi_chu) : ''}` : 'Bạn tự lập, gửi đi để duyệt. App không tự chia số tuần.', submit: 'Gửi duyệt',
      body: `<div class="seg tuan-chon"><button type="button" data-t="${congN(t0, -7)}" aria-label="Tuần trước">‹</button><b>${kyTuan(t0)}</b><button type="button" data-t="${congN(t0, 7)}" aria-label="Tuần sau">›</button></div>
        <p class="small muted">Tháng ${Number(th.slice(5, 7))}: chỉ tiêu ${m ? D.short(D.tronMuc(m)) : 'chưa giao'}, đã bán ${D.short(d)}${m > d ? `, còn thiếu ${D.short(m - d)}` : ''}.</p>
        <label class="field"><span>Doanh số tuần này (đ)</span><input name="so" class="money" inputmode="numeric" value="${k ? D.fmtMoneyInput(k.so) : ''}" placeholder="0" ${khoa ? 'disabled' : ''}></label>
        <label class="field"><span>Việc chính trong tuần</span><textarea name="viec" rows="4" maxlength="2000" placeholder="Đi tuyến nào, gặp khách nào, chào hàng gì" ${khoa ? 'disabled' : ''}>${esc(k?.viec || '')}</textarea></label>
        ${k?.trang_thai === 'cho_chot' ? '<button type="button" class="btn sm" data-rut>Rút lại để sửa</button>' : ''}`,
      onOpen: f => { D.moneyBlur(f); $$('[data-t]', f).forEach(n => { n.onclick = () => D.lapTuan(n.dataset.t); }); const r2 = $('[data-rut]', f); if (r2) r2.onclick = async () => { await chuyenTuan(id, t0, 'rut', '', null, 'Đã rút lại'); D.lapTuan(t0); }; },
      onSubmit: khoa ? undefined : async f => { const so = D.parseMoney(f.so.value); if (!(so > 0)) { D.toast('Nhập doanh số tuần', 'bad'); return false; } return chuyenTuan(id, t0, 'gui', f.viec.value.trim(), so, 'Đã gửi kế hoạch tuần'); }
    });
  };
  const tuanMo = () => D.chotMo();
  D.daiTuan = nv => { if (!tuanMo() || nv !== S.me.id || !laSales(nv)) return ''; const t = thuHai(D.today()), ds = [t, congN(t, 7)].map(x => [x, tuanCua(nv, x)]);
    return `<div class="dc-dai tuan"><span><b>Kế hoạch tuần</b>${ds.map(([x, k], i) => `<small>${i ? 'Tuần sau' : 'Tuần này'} ${kyTuan(x)}: ${k ? `${D.short(k.so)} ${vien(k)}` : 'chưa lập'}${k?.trang_thai === 'can_sua' && k.ghi_chu ? '. Cần sửa: ' + esc(k.ghi_chu) : ''}</small>`).join('')}</span><button type="button" class="btn sm" data-lap-tuan="${ds[0][1] && !['dang_lap', 'can_sua'].includes(ds[0][1].trang_thai) ? ds[1][0] : t}">Lập</button></div>`; };
  // Duyệt kế hoạch tuần trong phiếu Tổng hợp
  const veTuan = (khung, t0, nguoi, lai) => {
    if (!tuanMo()) { khung.innerHTML = '<p class="small muted tuan-cho">Kế hoạch tuần do từng sales lập và duyệt riêng. Phần này đang chờ cập nhật máy chủ.</p>'; return; }
    const ds = nguoi.map(p => ({ p, k: tuanCua(p.id, t0) })).sort((x, z) => (x.k ? THU_TU.indexOf(x.k.trang_thai) : 9) - (z.k ? THU_TU.indexOf(z.k.trang_thai) : 9));
    khung.innerHTML = `<div class="seg tuan-chon"><button type="button" data-t="${congN(t0, -7)}" aria-label="Tuần trước">‹</button><b>${kyTuan(t0)}</b><button type="button" data-t="${congN(t0, 7)}" aria-label="Tuần sau">›</button></div>
      <p class="khd-cong"><span>Đã chốt ${num(ds.filter(x => x.k?.trang_thai === 'da_chot').length)}/${num(ds.length)} sales</span><b class="num">${D.short(sum(ds.filter(x => x.k?.trang_thai === 'da_chot'), x => Number(x.k.so)))}</b></p>
      <div class="dk-ds">${ds.map(({ p, k }) => `<article class="dk-n" data-id="${esc(p.id)}" style="--m:${D.mauNguoi(p.id)}"><header><i class="gd-av" aria-hidden="true">${esc(D.initials(p.full_name))}</i><b>${esc(p.full_name)}</b>${k ? vien(k) : '<span class="vc">Chưa lập</span>'}</header>
        ${k ? `<div class="dk-so"><p><span>Kế hoạch tuần</span><b class="num">${D.short(k.so)}</b></p><p><span>Đã bán</span><b class="num">${D.short(datTuan(p.id, t0))}</b></p></div>${k.viec ? `<p class="dk-ghi">${esc(k.viec).replace(/\n/g, '<br>')}</p>` : ''}${k.ghi_chu ? `<p class="dk-ghi">Đã yêu cầu: ${esc(k.ghi_chu)}</p>` : ''}
          ${k.trang_thai === 'cho_chot' ? '<div class="dk-nut"><button type="button" class="btn sm" data-yc>Yêu cầu sửa</button><button type="button" class="btn sm tint" data-chot>Chốt tuần</button></div><div class="dk-yc" hidden><textarea rows="2" maxlength="600" placeholder="Ghi chỗ cần sửa" aria-label="Chỗ cần sửa"></textarea><button type="button" class="btn sm primary" data-gui-yc>Gửi yêu cầu</button></div>' : k.trang_thai === 'da_chot' ? '<div class="dk-nut"><button type="button" class="btn sm" data-mo>Mở lại</button></div>' : ''}` : ''}</article>`).join('')}</div>`;
    $$('[data-t]', khung).forEach(n => { n.onclick = () => veTuan(khung, n.dataset.t, nguoi, lai); });
    $$('.dk-n', khung).forEach(n => { const id = n.dataset.id, k = tuanCua(id, t0), nut = (q, fn) => { const b = $(q, n); if (b) b.onclick = async () => { b.disabled = true; await fn(); if (b.isConnected) b.disabled = false; }; }, lam = async (...x) => { await chuyenTuan(id, t0, ...x); lai(t0); };
      nut('[data-chot]', () => lam('chot', '', null, 'Đã chốt kế hoạch tuần', k.updated_at)); nut('[data-mo]', () => lam('mo', '', null, 'Đã mở lại'));
      nut('[data-yc]', async () => { const h = $('.dk-yc', n); h.hidden = !h.hidden; if (!h.hidden) $('textarea', h).focus(); }); nut('[data-gui-yc]', async () => { const g = $('textarea', n).value.trim(); if (!g) return D.toast('Ghi rõ chỗ cần sửa', 'bad'); return lam('yeu_cau', g, null, 'Đã gửi yêu cầu sửa'); }); });
  };

  D.MUC_TONG = [['doi', 'Sales', mucDoi], ['mua', 'Thời vụ', mucMua], ['tong', 'Khách & SP', mucTongHop]];
  D.ganMucTong = (v, c, giao) => {
    $$('[data-kt-bm]', v).forEach(b => { b.onclick = () => D.bangMuc(b.dataset.ktBm === 'nhom_sp' && !D.nhomSp().length ? 'product' : b.dataset.ktBm, { y: c.y, nv: b.dataset.nv, dv: c.dv }); });
    $$('[data-kt-giao]', v).forEach(b => { b.onclick = giao; });
    $$('[data-kt-mua]', v).forEach(b => { b.onclick = () => D.thoiVuSheet(c.y, b.dataset.ktMua); });
    $$('[data-kt-vung]', v).forEach(b => { b.onclick = () => D.thoiVuNganh(c.y); });
    const gon = $('.kt-gon', v); if (gon) gon.ontoggle = () => { moViec = gon.open; };
    const x = $('[data-kt-xuat]', v); if (x) x.onclick = () => xuat(c);
  };
})();
