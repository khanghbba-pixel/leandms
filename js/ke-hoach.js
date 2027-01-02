// Bản 1.1.129: ngày làm việc trừ lễ (GY_1226_1308), bảng nhập mục tiêu khách và sản phẩm một lần (GY_1226_1309),
// luồng kế hoạch: công ty giao năm, sales nhận phần, chọn khách và sản phẩm, app tự chia quý, tháng, tuần, tỉnh tự tổng hợp (GY_1226_1310, 1311).
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, S, sum } = D;
  const NGAY = 864e5, dt = s => new Date(s + 'T12:00:00'), cong = (s, n) => D.ymd(new Date(+dt(s) + n * NGAY));

  // ================= Ngày lễ Việt Nam =================
  // Mùng 1 Tết và Giỗ Tổ (10/3 âm lịch) theo lịch Việt Nam, tính sẵn
  const AM = { 2024: ['02-10', '04-18'], 2025: ['01-29', '04-07'], 2026: ['02-17', '04-26'], 2027: ['02-06', '04-16'], 2028: ['01-26', '04-04'], 2029: ['02-13', '04-23'], 2030: ['02-02', '04-12'], 2031: ['01-23', '04-01'], 2032: ['02-11', '04-19'], 2033: ['01-31', '04-09'], 2034: ['02-19', '04-28'], 2035: ['02-08', '04-17'], 2036: ['01-28', '04-06'] };
  const nhoLe = {}, nhoNam = {};
  // { ngày: tên } gồm cả ngày nghỉ bù khi lễ rơi vào thứ 7, chủ nhật
  D.ngayLe = y => {
    if (nhoLe[y]) return nhoLe[y];
    const ds = [[`${y}-01-01`, 'Tết Dương lịch']], am = AM[y];
    if (am) { const tu = y === 2027 ? -2 : -1;   // 2027 nghỉ từ 28 tháng Chạp theo thông báo chính thức; năm chưa công bố lấy từ 29 Tết
      for (let i = tu; i < tu + 5; i++) ds.push([cong(`${y}-${am[0]}`, i), 'Tết Nguyên đán']); ds.push([`${y}-${am[1]}`, 'Giỗ Tổ Hùng Vương']); }
    ds.push([`${y}-04-30`, 'Ngày 30/4'], [`${y}-05-01`, 'Ngày 1/5']);
    if (y >= 2027) ds.push([`${y}-07-27`, 'Ngày 27/7']);
    // Quốc khánh nghỉ hai ngày: ngày kề nằm về phía cuối tuần
    const qk = dt(`${y}-09-02`).getDay(); ds.push([`${y}-09-02`, 'Quốc khánh'], [`${y}-09-0${[1, 2, 3].includes(qk) ? 1 : 3}`, 'Quốc khánh']);
    if (y >= 2026) ds.push([`${y}-11-24`, 'Ngày Văn hóa Việt Nam']);
    const ra = {}; ds.forEach(([d, t]) => { ra[d] = t; });
    ds.forEach(([d, t]) => { const k = dt(d).getDay(); if (k && k !== 6) return; let b = cong(d, 1); while (ra[b] || [0, 6].includes(dt(b).getDay())) b = cong(b, 1); ra[b] = t + ' (nghỉ bù)'; });
    return (nhoLe[y] = ra);
  };
  // Số ngày làm việc trong [a, b]: thứ 2 đến thứ 6, trừ lễ. Nhớ sẵn theo năm vì trang kế hoạch hỏi rất nhiều lần
  const dongNam = y => { if (nhoNam[y]) return nhoNam[y]; const le = D.ngayLe(y), ra = [0]; for (let d = `${y}-01-01`; d.slice(0, 4) === String(y); d = cong(d, 1)) { const k = dt(d).getDay(); ra.push(ra[ra.length - 1] + (k && k !== 6 && !le[d] ? 1 : 0)); } return (nhoNam[y] = ra); };
  const thu = s => Math.round((dt(s) - dt(s.slice(0, 4) + '-01-01')) / NGAY);
  D.ngayLam = (a, b) => { if (a > b) return 0; let n = 0; for (let y = Number(a.slice(0, 4)); y <= Number(b.slice(0, 4)); y++) { const r = dongNam(y), t = Number(a.slice(0, 4)) === y ? thu(a) : 0, d = Number(b.slice(0, 4)) === y ? thu(b) : r.length - 2; n += r[d + 1] - r[t]; } return n; };
  D.leTrong = (a, b) => { const ra = []; for (let y = Number(a.slice(0, 4)); y <= Number(b.slice(0, 4)); y++) Object.entries(D.ngayLe(y)).forEach(([d, t]) => { const k = dt(d).getDay(); if (d >= a && d <= b && k && k !== 6) ra.push([d, t]); }); return ra.sort((x, z) => x[0].localeCompare(z[0])); };

  // ================= Chỉ tiêu của một kỳ bất kỳ =================
  // Có chia tay thì lấy đúng số đã chia; chưa chia thì tự chia theo ngày làm việc từ kỳ lớn hơn
  const goals = () => S.sales_goals || [];
  const conCua = id => goals().filter(x => x.parent_id === id);
  const dai = g => dt(g.date_to) - dt(g.date_from);
  D.mucKy = (g, a, b) => {
    if (g.date_from === a && g.date_to === b) return { m: Number(g.revenue_target) || 0, q: g.qty_target == null ? null : Number(g.qty_target), tu: false };
    const kid = conCua(g.id);
    if (kid.length) {
      const chua = kid.filter(x => x.date_from <= a && x.date_to >= b).sort((x, z) => dai(x) - dai(z))[0];
      if (chua) return D.mucKy(chua, a, b);
      const trong = kid.filter(x => x.date_from <= b && x.date_to >= a);
      if (trong.length) { const p = trong.map(x => D.mucKy(x, x.date_from > a ? x.date_from : a, x.date_to < b ? x.date_to : b)); return { m: sum(p, x => x.m), q: p.some(x => x.q != null) ? sum(p, x => x.q || 0) : null, tu: p.some(x => x.tu) }; }
    }
    const w = D.canKy(g.date_from, g.date_to, g) || 1, t = D.canKy(a, b, g) / w;   // có đặt thời vụ thì chia theo mùa (GY_0127_504)
    return { m: Math.round((Number(g.revenue_target) || 0) * t), q: g.qty_target == null ? null : Math.round(Number(g.qty_target) * t * 10) / 10, tu: true };
  };
  // Mục tiêu gốc (chưa có cha) phủ khoảng [a, b]; ưu tiên kỳ sát nhất
  D.mucGoc = (loc, a, b) => goals().filter(g => !g.parent_id && D.thayMuc(g) && loc(g) && g.date_from <= b && g.date_to >= a);

  // GY_0127_514: mỗi người một màu cố định, dùng chung ở mọi trang kế hoạch. Xếp theo ngày vào để thêm người mới không làm đổi màu người cũ
  const MAU = ['#3b6fd4', '#1f8f6b', '#c2681a', '#8a4fc9', '#c23f6e', '#0f8a9d', '#7c7a12', '#5a5fd0', '#a8522f', '#3f8f35'], MAU_CTY = { TK: '#1d4f91', TPT: '#2b7a3d' };
  D.mauNguoi = id => { const i = S.profiles.filter(p => p.role !== 'admin').sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id))).findIndex(p => p.id === id); return MAU[(i < 0 ? 0 : i) % MAU.length]; };
  D.mauMuc = g => (g.scope === 'nhan_vien' ? D.mauNguoi(g.profile_id) : g.scope === 'cong_ty' ? MAU_CTY[D.dvOf(g)] || MAU_CTY.TK : '#6b7280');

  // GY_0127_510: tổng chỉ tiêu công ty chỉ người được chọn ở Phân quyền thao tác, người khác xem (máy chủ chặn bằng SQL 53)
  D.nguoiCty = () => (Array.isArray(S.settings?.giao_cty) ? S.settings.giao_cty : []);
  D.giaoCty = () => D.isMgr() && (!D.nguoiCty().length || D.nguoiCty().includes(S.me.id));
  // GY_0127_515, 516: giao chỉ tiêu chỉ người được chọn; mọi người khác, kể cả Quản lý kiêm sales, chỉ sửa kế hoạch khách và sản phẩm của mình
  D.suaMuc = g => D.giaoCty() || (D.isMgr() && g?.scope === 'nhan_vien' && g?.profile_id === S.me.id && (g.created_by || S.me.id) === S.me.id && ['khach', 'product', 'nhom_sp'].includes(g?.dim));
  // GY_0127_517, 518: số tổng của mọi người, khách và sản phẩm mục tiêu của sales khác chỉ anh Hai và người được chọn xem; Quản lý khác xem như sales (máy chủ chặn bằng SQL 54)
  D.xemTong = () => D.giaoCty() || S.me?.role === 'admin';
  D.thayMuc = g => g.dim === 'tong' || D.xemTong() || (g.scope === 'nhan_vien' ? g.profile_id === S.me?.id : g.dim !== 'khach' || S.customers.find(c => c.id === g.customer_id)?.salesperson_id === S.me?.id);
  D.chuCty = () => `Chỉ ${D.nguoiCty().map(D.nameOf).filter(Boolean).join(', ') || 'người được chọn'} điều chỉnh`;

  // GY_0127_529, 530: trạng thái kế hoạch năm của từng sales (bảng ke_hoach_chot, SQL 56). Máy chủ chưa có thì ẩn cả phần này
  D.chotMo = () => S.settings?.ke_hoach_chot_mo === true;
  D.keHoachCua = (id, y) => (S.ke_hoach_chot || []).filter(k => k.profile_id === id && k.nam === Number(y)).sort((p, q) => q.id - p.id)[0] || { trang_thai: 'dang_lap', de_xuat: null, ghi_chu: '', lich_su: [] };
  D.khoaKh = (id, y) => D.chotMo() && !D.giaoCty() && ['cho_chot', 'da_chot'].includes(D.keHoachCua(id || S.me.id, y).trang_thai);
  // GY_0127_539: người không giao kế hoạch thì không hiện trong các bảng giao
  D.coGiao = id => !(Array.isArray(S.settings?.khong_giao) ? S.settings.khong_giao : []).includes(id);

  // Nhân viên tự lập kế hoạch được khi máy chủ đã mở (SQL 50)
  D.lapDuoc = nv => D.giaoCty() || ((D.isMgr() || S.settings?.ke_hoach_nv === true) && (!nv || nv === S.me.id));

  // ================= Nhóm hàng lập kế hoạch (trả lời câu 4 ngày 31/12) =================
  // Danh sách nhóm, loại điện cơ và thứ tự ưu tiên nằm ở cài đặt nhom_sp; mỗi sản phẩm thuộc một nhóm (SQL 51). Máy chủ chưa có thì ẩn cả phần này
  const thu2 = () => D.Store?.mode === 'demo';
  D.nhomSp = () => { const x = S.settings?.nhom_sp; if (Array.isArray(x)) return [...x].sort((p, q) => String(p.ut || '99').localeCompare(String(q.ut || '99'), 'vi', { numeric: true }) || p.ten.localeCompare(q.ten, 'vi'));
    return thu2() ? [...new Set(S.products.filter(D.isGoods).map(D.categName).filter(Boolean))].sort((p, q) => p.localeCompare(q, 'vi')).map((ten, i) => ({ ten, dc: 'DC' + (Math.floor(i / 2) + 1), ut: `${Math.floor(i / 2) + 1}.${i % 2 + 1}` })) : []; };
  D.nhomCua = p => (!p ? '' : p.nhom_sp || (thu2() && !Array.isArray(S.settings?.nhom_sp) ? D.categName(p) || '' : ''));
  const KHOA = { khach: 'customer_id', product: 'product_id', nhom_sp: 'nhom_sp' };

  // Gộp mục tiêu theo khách, sản phẩm hoặc nhóm hàng. Số của sales là chuẩn; chưa sales nào nhận thì lấy số công ty giao
  D.gopMuc = (dim, a, b, { nv = '', dv = '' } = {}) => {
    const khoa = KHOA[dim], theo = new Map();
    D.mucGoc(g => g.dim === dim && (!nv || (g.scope === 'nhan_vien' ? g.profile_id === nv : dim === 'khach' && S.customers.find(c => c.id === g.customer_id)?.salesperson_id === nv))
      && (dim === 'khach' ? !dv || D.dvOf(S.customers.find(c => c.id === g.customer_id)) === dv : !dv || !g.don_vi || g.don_vi === dv), a, b)
      .forEach(g => { if (!theo.has(g[khoa])) theo.set(g[khoa], []); theo.get(g[khoa]).push(g); });
    return [...theo].map(([id, gs]) => {
      // Khách nhiều ngành: xét từng ngành, ngành nào chưa sales nào nhận thì lấy số công ty giao
      const chinh = dim === 'khach' ? D.nganhNhom(S.customers.find(c => c.id === id)?.cust_group) || 'dc' : '', ngCua = g => g.nganh || chinh, dung = gs.filter(g => g.scope === 'nhan_vien' || !gs.some(z => z.scope === 'nhan_vien' && ngCua(z) === ngCua(g))), p = dung.map(g => D.mucKy(g, g.date_from > a ? g.date_from : a, g.date_to < b ? g.date_to : b));
      return { id, gs: dung, m: sum(p, x => x.m), q: p.some(x => x.q != null) ? sum(p, x => x.q || 0) : null, tu: p.some(x => x.tu) };
    });
  };

  // GY_0127_595: mỗi hạng một màu; khung sáng lên khi hạng khác với hồ sơ
  const veHang = (hg, cu) => { const o = hg.parentElement, g = hg.value; $('em', o).textContent = g || 'Chưa'; o.dataset.h = (g.toUpperCase().match(/^(?:DC|DL|NC|MH)([A-Z])$/) || ['', /^DA/i.test(g) ? 'da' : g ? 'khac' : ''])[1]; o.classList.toggle('doi', g !== (cu || '')); };
  // GY_0127_596: danh sách lướt riêng trong khung, có thanh kéo bên phải (iPhone hay ẩn thanh cuộn của máy)
  const ganThanh = (f, khung) => {
    const ds = $('.bm-ds', khung), th = $('.bm-thanh', khung), nut = th.firstElementChild, sheet = f.closest('.sheet') || f; let cao0 = 0;
    const ve = () => { const du = ds.scrollHeight - ds.clientHeight; th.hidden = du < 4; if (th.hidden) return; const h = Math.max(40, ds.clientHeight ** 2 / ds.scrollHeight); nut.style.height = h + 'px'; nut.style.transform = `translateY(${ds.scrollTop / du * (ds.clientHeight - h)}px)`; };
    const cao = () => { if (!ds.isConnected) return removeEventListener('resize', cao); if (sheet.classList.contains('bm-go')) return ve(); const tru = ['.bm-tong', '.bm-cot', '.foot'].reduce((t, q) => t + ($(q, f)?.offsetHeight || 0), 0); const toi = Math.max(240, sheet.clientHeight - tru - 24); ds.style.maxHeight = toi + 'px';
      // GY_0127_599: giữ nguyên chiều cao khung khi tìm hay lọc còn ít dòng, kẻo cả phiếu co lại
      cao0 = Math.max(cao0, Math.min(toi, ds.scrollHeight + ds.offsetHeight - ds.clientHeight)); ds.style.minHeight = Math.min(toi, cao0) + 'px'; ve(); };
    const keo = e => { const k = ds.getBoundingClientRect(), h = nut.offsetHeight; ds.scrollTop = Math.max(0, Math.min(1, (e.clientY - k.top - h / 2) / (k.height - h))) * (ds.scrollHeight - ds.clientHeight); };
    ds.addEventListener('scroll', ve, { passive: true }); addEventListener('resize', cao);
    th.onpointerdown = e => { e.preventDefault(); th.setPointerCapture?.(e.pointerId); th.classList.add('keo'); keo(e); th.onpointermove = keo; }; th.onpointerup = th.onpointercancel = () => { th.onpointermove = null; th.classList.remove('keo'); };
    requestAnimationFrame(cao); setTimeout(cao, 250); return ve;
  };
  const khungCuon = e => { let k = e.parentElement; while (k && !(k.scrollHeight > k.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(k).overflowY))) k = k.parentElement; return k; };

  // ================= Bảng nhập một lần cho nhiều khách hoặc sản phẩm =================
  // Bảng bị mở lại giữa chừng (bấm Đóng ở câu hỏi lúc lưu) thì điền lại số và hạng đang gõ
  let nhapDo = null;
  D.bangMuc = (dim, { y, nv = '', dv = '', giuChua = null, moc = null, them = [], cuonToi = null }) => {
    const K = dim === 'khach', N = dim === 'nhom_sp', SP = dim === 'product', mgr = D.giaoCty(), a = `${y}-01-01`, b = `${y}-12-31`, a0 = `${y - 1}-01-01`, b0 = `${y - 1}-12-31`;
    if (!mgr) nv = S.me.id;
    if (!D.lapDuoc(nv)) return D.toast('Máy chủ chưa mở phần nhân viên tự lập kế hoạch', 'bad');
    if (D.khoaKh(nv, y)) return D.toast(D.keHoachCua(nv, y).trang_thai === 'da_chot' ? `Kế hoạch năm ${y} đã chốt, muốn sửa thì nhờ người giao chỉ tiêu mở lại` : 'Kế hoạch đang chờ chốt. Bấm Rút lại rồi sửa', 'bad');
    // Năm trước bán được bao nhiêu: để điền nhanh và để biết số đang gõ cao hay thấp
    const cu = new Map(), cuSl = new Map(), nhomTheo = new Map(N ? S.products.map(p => [p.id, D.nhomCua(p)]) : []);
    S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && o.order_date >= a0 && o.order_date <= b0 && (!nv || D.salesOf(o) === nv || K)).forEach(o => {
      if (K) cu.set(o.partner_id, (cu.get(o.partner_id) || 0) + Number(o.total || 0) - Number(o.shipping_fee || 0));
      else (o.items || []).forEach(i => { if (!i.product_id) return; const k = N ? nhomTheo.get(i.product_id) : i.product_id; if (!k) return; cu.set(k, (cu.get(k) || 0) + D.lineAmt(i)); cuSl.set(k, (cuSl.get(k) || 0) + Number(i.qty || 0)); });
    });
    const khDung = S.customers.filter(c => c.active !== false && (!nv || c.salesperson_id === nv)), coDv = D.coDonVi?.();
    const chua = K && coDv ? khDung.filter(c => !c.don_vi || giuChua?.includes(c.id)).sort((p, q) => p.name.localeCompare(q.name, 'vi')) : [], conChua = chua.filter(c => !c.don_vi).length;
    // GY_0127_554: hạng chiết khấu cao đứng trước (E, D, C, B, A), rồi dự án, rồi khách chưa phân nhóm
    const hangKh = c => { const g = String(c.cust_group || '').trim().toUpperCase(), m = g.match(/^(?:DC|DL|NC|MH)([A-Z])$/); return m ? 10 + m[1].charCodeAt(0) - 65 : D.custSeg(c) === 'du_an' ? 5 : g ? 2 : 0; };
    // GY_0127_589: gõ số kế hoạch thì tự xếp hạng đại lý điện cơ theo mức mua mỗi năm; chạm chọn lại hạng thì giữ hạng đã chọn
    const nhomDs = K ? (S.master_items || []).filter(m => m.kind === 'nhom_khach' && m.active !== false).sort((p, q) => (p.seq || 0) - (q.seq || 0) || p.name.localeCompare(q.name, 'vi')).map(m => m.name) : [];
    // NN: khách nhiều ngành, mỗi ngành một dòng có hạng và số riêng (GY_0127_600, 616)
    const NN = K && D.nhieuNganh(), DAU = { dc: 'DC', nc: 'NC', mh: 'MH' }, tenNg = Object.fromEntries(D.NGANH);
    const hangTheo = (r, m) => { const ng = NN ? r.ng : D.nganhNhom(r.nhom) || 'dc', b = D.bangHang(ng), hs = Object.keys(b).sort().reverse(); if (!(m > 0) || !DAU[ng] || !hs.length || (!NN && r.nhom && ng !== 'dc')) return r.nhom; const k = DAU[ng] + (hs.find(z => m >= b[z][0]) || hs[hs.length - 1]); return nhomDs.includes(k) ? k : r.nhom; };
    // GY_0127_564: giá trung bình một cái của nhóm: theo năm trước đã bán, chưa bán thì theo giá các mã đang bán
    const giaNhom = new Map(); if (N) D.nhomSp().forEach(x => { const sl = cuSl.get(x.ten) || 0, ps = S.products.filter(p => p.active !== false && Number(p.price) > 0 && nhomTheo.get(p.id) === x.ten); giaNhom.set(x.ten, sl > 0 ? (cu.get(x.ten) || 0) / sl : ps.length ? sum(ps, p => Number(p.price)) / ps.length : 0); });
    const goc = (id, ai, ng, chinh) => goals().find(g => (!ng || (g.nganh || chinh) === ng) && !g.parent_id && g.dim === dim && g.period_type === 'nam' && g.date_from === a && g[KHOA[dim]] === id && (ai ? g.scope === 'nhan_vien' && g.profile_id === ai : g.scope === 'cong_ty'));
    const dong = (K ? khDung.filter(c => !coDv || (dv ? c.don_vi === dv : c.don_vi)) : N ? D.nhomSp().map(x => ({ ...x, id: x.ten, name: x.ten })) : S.products.filter(p => p.active !== false && D.isGoods(p) && Number(p.price) > 0)).map(x => {
      // Khách có người phụ trách thì mục tiêu ghi cho người đó, công ty tự cộng lại
      const ai = K ? nv || x.salesperson_id || '' : nv;
      return { id: x.id, k: String(x.id), x, ai, nhom: K ? x.cust_group || '' : '', g: goc(x.id, ai) || (mgr && K && ai ? goc(x.id, '') : null), cu: cu.get(x.id) || 0, sl: cuSl.get(x.id) || 0 };
    }).sort((p, q) => (N ? 0 : (K ? hangKh(q.x) - hangKh(p.x) : 0) || (Number(q.g?.revenue_target) || 0) - (Number(p.g?.revenue_target) || 0) || q.cu - p.cu || p.x.name.localeCompare(q.x.name, 'vi'))).flatMap(r => {
      if (!NN) return [r];
      const n = D.nhomNganh(r.x), chinh = D.nganhNhom(r.x.cust_group) || 'dc', lay = ng => goc(r.id, r.ai, ng, chinh) || (mgr && r.ai ? goc(r.id, '', ng, chinh) : null);
      return [chinh, ...D.NGANH.map(z => z[0]).filter(z => z !== chinh && (n[z] || lay(z) || them.includes(`${r.id}|${z}`)))].map((ng, i) => ({ ...r, k: `${r.id}|${ng}`, ng, phu: i > 0, nhom: n[ng] || '', g: lay(ng) }));
    });
    const luuDo = f => { nhapDo = { k: [dim, y, nv, dv].join('|'), m: new Map($$('.bm-h', f).map((h, i) => [dong[i].k, [$('[data-tien]', h).value, $('[data-hang-kh]', h)?.value || '', $('[data-sl]', h)?.value || '', $('[data-hang-kh]', h)?.dataset.tay || '']])) }; };
    const mucNv = id => sum(D.mucGoc(g => g.dim === 'tong' && !g.cust_seg && g.scope === 'nhan_vien' && g.profile_id === id && g.period_type === 'nam', a, b), g => Number(g.revenue_target));
    // GY_0127_540: xem mọi sales thì so với chỉ tiêu từng người, không so với tổng công ty
    const nguoi = K && !nv ? S.profiles.filter(p => p.active && p.role !== 'admin').map(p => ({ p, m: mucNv(p.id) })).filter(x => x.m || dong.some(r => r.ai === x.p.id)).sort((p, q) => q.m - p.m || p.p.full_name.localeCompare(q.p.full_name, 'vi')) : [];
    const dich = nguoi.length ? sum(nguoi, x => x.m) : sum(D.mucGoc(g => g.dim === 'tong' && !g.cust_seg && (nv ? g.scope === 'nhan_vien' && g.profile_id === nv : g.scope === 'cong_ty' && (!dv || D.dvOf(g) === dv)), a, b).filter(g => g.period_type === 'nam'), g => Number(g.revenue_target));
    const khoa = r => !mgr && !!r.g?.created_by && r.g.created_by !== S.me.id;   // Quản lý giao thì nhân viên chỉ xem
    const hang = (r, i) => `<div class="bm-h" data-i="${i}" data-tk="${esc(D.norm(`${r.x.name} ${r.x.code || r.x.sku || ''} ${r.x.province || ''} ${K ? r.x.cust_group || '' : ''}`))}" ${K ? `data-seg="${NN ? r.ng : D.custSeg(r.x) || 'khac'}" ${r.phu ? 'data-phu' : ''}` : N ? `data-seg="${/^DC[1-4]$/.test(r.x.dc) ? r.x.dc : /^(NC|MH)/.test(r.x.dc || '') ? r.x.dc.slice(0, 2) : 'khac'}" data-ng-h="${/^NC/.test(r.x.dc || '') ? 'nc' : /^MH/.test(r.x.dc || '') ? 'mh' : 'dc'}"` : ''}><span>${r.phu ? `<b class="bm-ngp">${esc(tenNg[r.ng])}</b><small>${esc(r.x.name)}</small>` : ''}${r.phu ? '' : `<b>${esc(r.x.name)}</b>`}<small ${r.phu ? 'hidden' : ''}>${khoa(r) ? 'Quản lý giao · ' : ''}${N ? `<em class="dc-the" data-dc="${esc(/^DC[1-4]$/.test(r.x.dc) ? r.x.dc : 'khac')}">${esc(r.x.dc || 'Khác')}</em> ` : ''}${K ? [r.x.province, !nv && (r.ai ? D.nameOf(r.ai) : 'Chưa giao sales')].filter(Boolean).map(esc).join(' · ') + ' · ' : ''}<i>${y - 1}: ${r.cu ? D.short(r.cu) + (K ? '' : `, ${num(r.sl)} ${esc(r.x.unit || 'cái')}`) : K ? 'chưa mua' : 'chưa bán'}</i></small>${K ? '<small class="bm-hang"><span data-mh></span></small>' : ''}${NN && !r.phu && !khoa(r) && dong.filter(z => z.id === r.id).length < 4 ? `<button type="button" class="bm-them" data-them-ng="${r.id}">+ Ngành hàng</button>` : ''}</span>
      ${K ? `<span class="bm-chon"><em></em><select data-hang-kh ${khoa(r) ? 'disabled' : ''} aria-label="Hạng ${esc(r.x.name)}">${[...new Set(['', ...nhomDs.filter(g => !NN || D.nganhNhom(g) === r.ng), r.nhom])].map(g => `<option value="${esc(g)}" ${g === r.nhom ? 'selected' : ''}>${esc(g || 'Chưa')}</option>`).join('')}</select></span>` : ''}${N ? `<output class="bm-sl" data-slx aria-label="Số lượng dự kiến"></output>` : ''}${!SP ? '' : `<input data-sl ${khoa(r) ? 'disabled' : ''} inputmode="numeric" placeholder="SL" aria-label="Số lượng ${esc(r.x.name)}" value="${r.g?.qty_target ? num(r.g.qty_target).replace(/\./g, '') : ''}">`}<input data-tien ${khoa(r) ? 'disabled title="Quản lý giao"' : ''} class="money" inputmode="numeric" placeholder="0" aria-label="Mục tiêu ${esc(r.x.name)}" value="${r.g ? D.fmtMoneyInput(r.g.revenue_target) : ''}"></div>`;
    D.sheet({
      title: `Mục tiêu theo ${K ? 'khách' : N ? 'nhóm sản phẩm' : 'sản phẩm'} năm ${y}`, wide: true, submit: 'Lưu mục tiêu',
      sub: `${dv ? `CTY ${esc(dv)}. ` : ''}App tự chia ra quý, tháng, tuần theo ngày làm việc.`,
      // GY_0127_640: tab và ô chọn người chung một hàng, phần tổng còn một dòng
      body: `<div class="bm-dinh">${!K && D.nhomSp().length ? `<div class="seg bm-doi" role="group" aria-label="Đặt theo">${[['nhom_sp', 'Theo nhóm'], ['product', mgr ? 'Từng SP' : 'Từng sản phẩm']].map(([k, t]) => `<button type="button" data-bm-doi="${k}" aria-pressed="${dim === k}">${t}</button>`).join('')}</div>` : ''}${mgr ? `<label class="bm-ai"><select name="ai" aria-label="Của ai"><option value="">${K ? 'Mọi sales' : 'Chưa chia sales'}</option>${S.profiles.filter(p => p.active && p.role !== 'admin').map(p => `<option value="${esc(p.id)}" ${p.id === nv ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>${D.icon('down', 'chev')}</label>` : ''}</div>
        <div class="bm-tong"><p><span>Đã phân <b class="num" data-tong></b></span><small data-con></small></p><i><s></s></i></div>
        ${nguoi.length ? `<details class="bm-nguoi" ${D._bmGon ? '' : 'open'}><summary><b>Theo từng sales</b><span>${num(nguoi.length)}</span>${D.icon('down', 'chev')}</summary><div class="bm-ng">${[...nguoi].map(x => `<button type="button" data-ng="${esc(x.p.id)}" style="--m:${D.mauNguoi(x.p.id)}"><b>${esc(x.p.full_name)}</b><span class="num"></span><i><s></s></i></button>`).join('')}</div></details>` : ''}
        ${K ? `<div class="bm-seg" role="group" aria-label="Nhóm khách">${[['', 'Tất cả', dong.filter(r => !r.phu).length], ...(NN ? D.NGANH.map(([k, t]) => [k, t, dong.filter(r => r.ng === k).length]) : Object.entries(D.SEG).map(([k, t]) => [k, t, dong.filter(r => D.custSeg(r.x) === k).length])), ['khac', 'Khác', NN ? 0 : dong.filter(r => !D.custSeg(r.x)).length]].filter(x => x[0] !== 'khac' || x[2]).map(([k, t, n]) => `<button type="button" data-seg-k="${k}" aria-pressed="${!k}">${t} <small>${num(n)}</small></button>`).join('')}</div>` : ''}
        ${N ? `<div class="seg bm-nganh" role="group" aria-label="Ngành hàng">${[['dc', 'Điện cơ'], ['nc', 'Nông cơ'], ['mh', 'Máy hàn']].map(([k, t]) => `<button type="button" data-nganh="${k}" aria-pressed="${k === 'dc'}">${t}</button>`).join('')}</div><div class="bm-seg" data-nhom-dc role="group" aria-label="Nhóm">${[['', 'Tất cả'], ['DC1', 'DC1'], ['DC2', 'DC2'], ['DC3', 'DC3'], ['DC4', 'DC4'], ['khac', 'Khác']].map(([k, t]) => [k, t, dong.filter(r => !/^(NC|MH)/.test(r.x.dc || '') && (!k || (k === 'khac' ? !/^DC[1-4]$/.test(r.x.dc) : r.x.dc === k))).length]).filter(x => x[2] || !x[0]).map(([k, t, n]) => `<button type="button" data-seg-k="${k}" ${/^DC/.test(k) ? `data-dc="${k}"` : ''} aria-pressed="${!k}">${t} <small>${num(n)}</small></button>`).join('')}</div>` : ''}
        <div class="bm-dau"><input type="search" data-tim placeholder="${K ? 'Tìm khách, tỉnh' : N ? 'Tìm nhóm sản phẩm' : 'Tìm tên, mã hàng'}" aria-label="Tìm"></div>${K && dong.some(r => D.hangKhach(r.x)) ? '<button type="button" class="btn sm bm-theo" data-hang>Điền ô trống theo mức min của hạng đại lý</button>' : ''}${NN && mgr ? '<button type="button" class="kt-link bm-cs" data-chinh-sach>Chính sách hạng Điện cơ, Nông cơ, Máy hàn</button>' : ''}
        ${N ? '<div class="bm-cot"><span>Nhóm sản phẩm</span><span>SL dự kiến</span><span>Doanh số (đ)</span></div>' : K ? `<div class="bm-cot kh">${[['tinh', 'Khách'], ['hang', 'Hạng'], ['dien', 'Kế hoạch (đ)']].map(([k, t]) => `<button type="button" data-cot="${k}" aria-haspopup="listbox"><span>${t}</span>${D.icon('down')}</button>`).join('')}</div>` : ''}<div class="bm-khung"><div class="bm-ds">${dong.map(hang).join('') || `<p class="small muted bm-trong">${K ? (chua.length ? 'Chưa có khách nào khai báo công ty. Chọn TK hoặc TPT cho khách bên dưới, khách sẽ hiện lên đây.' : 'Chưa có khách nào.') : 'Chưa có sản phẩm nào có giá.'}</p>`}</div><p class="small muted bm-trong" data-trong hidden></p><div class="bm-thanh" aria-hidden="true" hidden><i></i></div></div>
        ${chua.length ? `<details class="bm-chua" ${dong.length && !giuChua ? '' : 'open'}><summary>${conChua ? `${num(conChua)} khách chưa khai báo công ty` : 'Đã khai báo hết'}</summary><p class="small muted">Chọn xong khách vẫn nằm đây, chọn nhầm thì bấm lại.</p>${chua.map(c => `<div data-c="${c.id}" class="${c.don_vi ? 'xong' : ''}"><span>${esc(c.name)}<small>${c.salesperson_id ? 'Phụ trách: ' + esc(D.nameOf(c.salesperson_id)) : 'Chưa giao sales'}</small></span>${mgr || c.salesperson_id === S.me.id || c.created_by === S.me.id ? ['TK', 'TPT'].map(k => `<button type="button" data-dv="${k}" aria-pressed="${c.don_vi === k}">${k}</button>`).join('') : ''}</div>`).join('')}</details>` : ''}`,
      onOpen: f => {
        const giuSo = () => luuDo(f);
        const doc1 = h => D.parseMoney($('[data-tien]', h).value), doc = () => $$('.bm-h', f).map(doc1);
        const tinh = () => { const t = sum(doc(), x => x), con = dich - t; $('[data-tong]', f).textContent = `${D.short(t)}${dich ? ' / ' + D.short(dich) : ''}`; $('.bm-tong s', f).style.width = (dich ? Math.min(100, t / dich * 100) : t ? 100 : 0) + '%'; $('[data-con]', f).textContent = !dich ? 'Chưa giao chỉ tiêu năm' : con > 0 ? `Còn ${money(con)}` : con < 0 ? `Vượt ${money(-con)}` : 'Vừa đủ chỉ tiêu năm'; $('.bm-tong', f).classList.toggle('vuot', dich > 0 && con < 0);
          if (N) $$('.bm-h', f).forEach((h, i) => { const g = giaNhom.get(dong[i].id) || 0, v = doc1(h); $('[data-slx]', h).textContent = g && v ? num(Math.round(v / g)) : '-'; });
          const so = doc(); $$('[data-ng]', f).forEach((n, i) => { const x = nguoi[i], d = sum(so.filter((_, k) => dong[k].ai === x.p.id), z => z); $('span', n).textContent = `${D.short(d)} / ${x.m ? D.short(x.m) : 'chưa giao'}`; $('s', n).style.width = (x.m ? Math.min(100, d / x.m * 100) : 0) + '%'; });
          if (K) $$('.bm-h', f).forEach((h, i) => { const z = D.hangKhach({ cust_group: $('[data-hang-kh]', h).value }); const duoi = z && so[i] > 0 && so[i] < z[0]; $('[data-mh]', h).textContent = z ? `${duoi ? 'Dưới mức' : 'Mức'} ${D.short(z[0])}, CK ${z[1]}` : '\u00a0'; $('.bm-hang', h).classList.toggle('duoi', !!duoi); }); };
        const xin = async () => { const coSua = $$('.bm-h', f).some((h, i) => D.parseMoney($('[data-tien]', h).value) !== (Number(dong[i].g?.revenue_target) || 0)); return !coSua || D.confirm('Bỏ số đang nhập?', 'Số vừa gõ chưa lưu sẽ mất.', 'Bỏ'); };
        f.ai && (f.ai.onchange = async () => { const moi = f.ai.value; if (await xin()) D.bangMuc(dim, { y, nv: moi, dv }); else D.bangMuc(dim, { y, nv, dv }); });
        $$('.bm-h', f).forEach((h, i) => { const sl = $('[data-sl]', h), t = $('[data-tien]', h), gia = Number(dong[i].x.price) || 0;
          if (sl) { sl.oninput = () => { t.value = D.fmtMoneyInput(Math.round(D.parseQty(sl.value) * gia) || ''); tinh(); }; }
          const hg = $('[data-hang-kh]', h); if (hg) { veHang(hg, dong[i].nhom); hg.onchange = () => { hg.dataset.tay = '1'; veHang(hg, dong[i].nhom); tinh(); }; t.addEventListener('input', () => { if (!hg.dataset.tay && !hg.disabled) { hg.value = hangTheo(dong[i], D.parseMoney(t.value)); veHang(hg, dong[i].nhom); } }); }
          t.addEventListener('input', () => { if (sl) sl.value = gia && D.parseMoney(t.value) ? String(Math.round(D.parseMoney(t.value) / gia)) : ''; tinh(); }); });
        const veThanh = ganThanh(f, $('.bm-khung', f));
        // GY_0127_639: đang gõ số trên điện thoại thì chỉ danh sách cuộn; phần tổng, tên cột và nút Lưu đứng yên, hàng đang gõ luôn nhìn thấy
        const dsach = $('.bm-ds', f); let cuonCu = 0, hen = 0; const oSo = el => el?.tagName === 'INPUT' && dsach.contains(el);
        const giuHang = () => { const el = document.activeElement; if (!oSo(el)) return; const d = dsach.getBoundingClientRect(), r = el.closest('.bm-h').getBoundingClientRect(); if (r.top < d.top) dsach.scrollTop -= d.top - r.top + 6; else if (r.bottom > d.bottom) dsach.scrollTop += r.bottom - d.bottom + 6; };
        dsach.addEventListener('focusin', e => { if (!oSo(e.target) || !matchMedia('(max-width:899px)').matches) return; clearTimeout(hen); if (!f.classList.contains('bm-go')) { cuonCu = f.scrollTop; f.classList.add('bm-go'); f.scrollTop = 0; veThanh(); } giuHang(); [180, 420, 700].forEach(t => setTimeout(giuHang, t)); });
        dsach.addEventListener('focusout', () => { clearTimeout(hen); hen = setTimeout(() => { if (oSo(document.activeElement) || !f.isConnected) return; f.classList.remove('bm-go'); f.scrollTop = cuonCu; veThanh(); }, 350); });
        // Lọc ở đầu cột: theo tỉnh, theo hạng, theo đã điền hay chưa. Chỉ lọc lại khi đổi bộ lọc, đang gõ thì dòng không biến mất
        const lc = { tinh: '', hang: '', dien: '' }, hangDong = h => $('[data-hang-kh]', h)?.value || '-', duoiMuc = h => { const z = D.hangKhach({ cust_group: $('[data-hang-kh]', h)?.value }), m = doc1(h); return !!z && m > 0 && m < z[0]; };
        let nhomK = '', nganh = 'dc'; const loc = () => { const w = D.norm($('[data-tim]', f).value).trim().split(/\s+/).filter(Boolean); $$('.bm-h', f).forEach((h, i) => { h.hidden = !w.every(k => h.dataset.tk.includes(k)) || (!!nhomK && h.dataset.seg !== nhomK) || (N && h.dataset.ngH !== nganh) || (!!lc.tinh && (dong[i].x.province || '-') !== lc.tinh) || (!!lc.hang && hangDong(h) !== lc.hang) || (lc.dien === 'chua' && doc1(h) > 0) || (lc.dien === 'co' && !(doc1(h) > 0)) || (lc.dien === 'duoi' && !duoiMuc(h)); }); $('.bm-ds', f).scrollTop = 0; const t = $('[data-trong]', f), het = dong.length > 0 && $$('.bm-h', f).every(h => h.hidden); t.hidden = !het; t.textContent = !het ? '' : N && nganh !== 'dc' && !dong.some(r => (nganh === 'nc' ? /^NC/ : /^MH/).test(r.x.dc || '')) ? `Chưa có danh mục ${nganh === 'nc' ? 'Nông cơ' : 'Máy hàn'}. Gửi danh mục thì app thêm vào đây.` : 'Không có dòng nào khớp.'; veThanh(); };
        $$('[data-nganh]', f).forEach(n => { n.onclick = () => { nganh = n.dataset.nganh; nhomK = ''; $$('[data-nganh]', f).forEach(x => x.setAttribute('aria-pressed', String(x === n))); const o = $('[data-nhom-dc]', f); o.style.visibility = nganh === 'dc' ? '' : 'hidden'; $$('[data-seg-k]', o).forEach(x => x.setAttribute('aria-pressed', String(!x.dataset.segK))); loc(); }; });
        $$('[data-cot]', f).forEach(n => { const k = n.dataset.cot, goc = $('span', n).textContent; n.onclick = () => {
          const hs = $$('.bm-h', f), dem = (ds, lay) => [...new Set(ds.map(lay))].sort((a, b) => (k === 'hang' ? b.localeCompare(a, 'vi') : a.localeCompare(b, 'vi'))).map(x => [x, `${x === '-' ? (k === 'hang' ? 'Chưa phân hạng' : 'Chưa ghi tỉnh') : x} (${num(ds.filter(z => lay(z) === x).length)})`]);
          const ds = k === 'hang' ? dem(hs, hangDong) : k === 'tinh' ? dem(dong.filter(r => !r.phu), r => r.x.province || '-') : [['chua', `Chưa điền (${num(hs.filter(h => !(doc1(h) > 0)).length)})`], ['co', `Đã điền (${num(hs.filter(h => doc1(h) > 0).length)})`], ['duoi', `Dưới mức hạng (${num(hs.filter(duoiMuc).length)})`]];
          D.chonDs({ ten: k === 'hang' ? 'Lọc theo hạng' : k === 'tinh' ? 'Lọc khách theo tỉnh' : 'Lọc theo kế hoạch', ds: [['', 'Tất cả'], ...ds], cur: lc[k], xong: x => { lc[k] = x; n.classList.toggle('co', !!x); $('span', n).textContent = x ? (ds.find(z => z[0] === x)?.[1] || goc).replace(/ \(.*\)$/, '') : goc; loc(); } });
        }; });
        $('[data-tim]', f).oninput = loc;
        $$('[data-seg-k]', f).forEach(n => { n.onclick = () => { nhomK = n.dataset.segK; $$('[data-seg-k]', f).forEach(x => x.setAttribute('aria-pressed', String(x === n))); loc(); }; });
        $$('[data-ng]', f).forEach(n => { n.onclick = async () => { if (await xin()) D.bangMuc(dim, { y, nv: n.dataset.ng, dv }); }; });
        if ($('[data-hang]', f)) $('[data-hang]', f).onclick = () => { let n = 0; $$('.bm-h', f).forEach((h, i) => { const t = $('[data-tien]', h), z = D.hangKhach({ cust_group: $('[data-hang-kh]', h).value }); if (h.hidden || t.disabled || D.parseMoney(t.value) || !z) return; t.value = D.fmtMoneyInput(z[0]); n++; }); D.toast(n ? `Đã điền ${num(n)} ô còn trống, xem lại rồi Lưu` : 'Không có ô trống nào để điền', n ? 'good' : 'bad'); tinh(); };
        // Hàng Đã phân ghim trên đầu khi lướt; đang ghim thì che khe hở phía trên
        const cuon = khungCuon($('.bm-tong', f)) || f.closest('.sheet') || f; const xet = () => { const t = $('.bm-tong', f); if (t) t.classList.toggle('ghim', t.getBoundingClientRect().top - cuon.getBoundingClientRect().top < 30); }; cuon.addEventListener('scroll', xet, { passive: true });
        $('.bm-nguoi', f)?.addEventListener('toggle', e => { D._bmGon = !e.target.open; });
        if (nhapDo?.k === [dim, y, nv, dv].join('|')) { const m = nhapDo.m; nhapDo = null; $$('.bm-h', f).forEach((h, i) => { const x = m.get(dong[i].k), hg = $('[data-hang-kh]', h), sl = $('[data-sl]', h); if (!x) return; $('[data-tien]', h).value = x[0]; if (sl) sl.value = x[2]; if (hg) { hg.value = x[1]; if (x[3]) hg.dataset.tay = '1'; veHang(hg, dong[i].nhom); } }); }
        // Thêm một ngành hàng cho khách: mở thêm dòng, số đang gõ vẫn giữ, khung đứng yên
        $$('[data-them-ng]', f).forEach(n => { n.onclick = () => { const id = Number(n.dataset.themNg), co = dong.filter(z => z.id === id).map(z => z.ng);
          D.chonDs({ ten: `Thêm ngành hàng cho ${dong.find(z => z.id === id).x.name}`, ds: D.NGANH.filter(([k]) => !co.includes(k)), xong: k => { const sh = f.closest('.sheet') || f, v = [sh.scrollTop, $('.bm-ds', f).scrollTop]; giuSo(); D.bangMuc(dim, { y, nv, dv, them: [...them, `${id}|${k}`], cuonToi: v }); } }); }; });
        if (cuonToi) { f.style.animation = 'none'; if (f.parentElement) f.parentElement.style.animation = 'none'; const dat = () => { (f.closest('.sheet') || f).scrollTop = cuonToi[0]; $('.bm-ds', f).scrollTop = cuonToi[1]; }; requestAnimationFrame(dat); setTimeout(dat, 280); }
        $('[data-chinh-sach]', f)?.addEventListener('click', () => { giuSo(); D.chinhSachHang(() => D.bangMuc(dim, { y, nv, dv, them })); });
        // GY_0127_507: khai báo xong danh sách đứng yên tại chỗ, khách vừa chọn vẫn còn để sửa lại ngay
        $$('[data-c] [data-dv]', f).forEach(n => { n.onclick = async () => {
          if (n.getAttribute('aria-pressed') === 'true') return;
          const h = n.closest('[data-c]'), c = Number(h.dataset.c), giu = $$('.bm-h', f).map((x, i) => [dong[i].k, $('[data-tien]', x).value]), k0 = khungCuon(h), y0 = h.getBoundingClientRect().top - (k0 ? k0.getBoundingClientRect().top : 0);
          if (!(await D.attempt(() => D.Store.saveRow('customers', { id: c, don_vi: n.dataset.dv }), 'Đã khai báo công ty'))) return;
          await D.refresh(true); D.bangMuc(dim, { y, nv, dv, giuChua: chua.map(x => x.id), moc: { c, y: y0 } });
          const m = new Map(giu), f2 = $('#modal form'); $$('.bm-h', f2).forEach(x => { const id = D._bmIds?.[x.dataset.i]; if (m.has(id)) $('[data-tien]', x).value = m.get(id); }); f2._tinh?.();
        }; });
        $$('[data-bm-doi]', f).forEach(n => { n.onclick = async () => { if (n.getAttribute('aria-pressed') !== 'true' && await xin()) D.bangMuc(n.dataset.bmDoi, { y, nv, dv }); }; });
        if (moc) { f.style.animation = 'none'; if (f.parentElement) f.parentElement.style.animation = 'none'; const dat = () => { const h = $(`[data-c="${moc.c}"]`, f), k = h && khungCuon(h); if (k) k.scrollTop += h.getBoundingClientRect().top - k.getBoundingClientRect().top - moc.y; }; dat(); requestAnimationFrame(dat); setTimeout(dat, 60); }
        D._bmIds = dong.map(r => r.k); f._tinh = tinh; D.moneyBlur(f); tinh();
      },
      onSubmit: async f => {
        const giuSo = () => luuDo(f);
        const doi = $$('.bm-h', f).map((h, i) => ({ r: dong[i], m: D.parseMoney($('[data-tien]', h).value), q: !SP ? null : D.parseQty($('[data-sl]', h).value) || null })).filter(({ r, m, q }) => m !== (Number(r.g?.revenue_target) || 0) || (SP && r.g && (q || 0) !== (Number(r.g.qty_target) || 0)));
        const doiHang = !K ? [] : $$('.bm-h', f).map((h, i) => ({ c: dong[i].x, ng: dong[i].ng, cu: dong[i].nhom, g: $('[data-hang-kh]', h).value })).filter(x => x.g !== x.cu);
        if (!doi.length && !doiHang.length) { D.toast('Chưa có số nào thay đổi', 'bad'); return false; }
        const moLai = () => { giuSo(); D.bangMuc(dim, { y, nv, dv, them }); return false; };
        if (doiHang.length && !(await D.confirm(`Đổi hạng ${num(new Set(doiHang.map(x => x.c)).size)} khách?`, `${doiHang.slice(0, 6).map(x => `${x.c.name}: ${x.cu || (x.ng ? tenNg[x.ng] + ' chưa có' : 'chưa có')} thành ${x.g || 'chưa có'}`).join('; ')}${doiHang.length > 6 ? ` và ${num(doiHang.length - 6)} khách nữa` : ''}. Đơn mới tính chiết khấu theo hạng mới, đơn cũ giữ nguyên.`, 'Lưu và đổi hạng', false))) return moLai();
        const xoa = doi.filter(x => !(x.m > 0) && x.r.g).length;
        if (xoa && !(await D.confirm(`Bỏ mục tiêu của ${num(xoa)} ${K ? 'khách' : N ? 'nhóm sản phẩm' : 'sản phẩm'}?`, 'Ô để trống hoặc bằng 0 thì mục tiêu đang có bị xoá, kể cả phần đã chia kỳ nhỏ.', 'Bỏ mục tiêu'))) return moLai();
        let n = 0;
        const ok = await D.attempt(async () => {
          if (NN) for (const c of new Set(doiHang.map(x => x.c))) await D.Store.saveRow('customers', { id: c.id, nhom_nganh: { ...D.nhomNganh(c), ...Object.fromEntries(doiHang.filter(x => x.c === c).map(x => [x.ng, x.g])) } });
          else for (const x of doiHang) await D.Store.saveRow('customers', { id: x.c.id, cust_group: x.g });
          for (const { r, m, q } of doi) {
            if (!(m > 0)) { if (r.g) await D.Store.deleteRow('sales_goals', r.g.id); n++; continue; }
            const chung = { revenue_target: m, qty_target: q, ...(NN ? { nganh: r.ng } : {}), ...(r.ai ? { scope: 'nhan_vien', profile_id: r.ai } : { scope: 'cong_ty', profile_id: null }) };
            if (r.g) { await D.Store.saveRow('sales_goals', { id: r.g.id, ...chung }); await D.chiaLaiMuc?.(r.g.id, m); }
            else await D.Store.saveRow('sales_goals', { period_type: 'nam', date_from: a, date_to: b, ...chung, don_vi: r.ai ? '' : K ? r.x.don_vi || 'TK' : dv || 'TK', team_id: null, dim, brand_id: null, categ_id: null, product_id: SP ? r.id : null, ...(N ? { nhom_sp: r.id } : {}), province: '', customer_id: K ? r.id : null, orders_target: null, new_customers: null, note: '' });
            n++;
          }
        }, [doi.length ? `Đã lưu ${num(doi.length)} mục tiêu` : '', doiHang.length ? `đổi hạng ${num(new Set(doiHang.map(x => x.c)).size)} khách` : ''].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase()));
        if (ok === false && n) D.toast(`Mới lưu được ${num(n)}/${num(doi.length)} dòng, mở lại để lưu tiếp`, 'bad');
        if (ok !== false || n || doiHang.length) { await D.refresh(true); D.route(); }
        return ok !== false;
      }
    });
  };

  // GY_0127_642: chính sách hạng của cả 3 ngành: mức mua mỗi năm, CK1, CK2 tối đa; thêm, bớt hạng. Điện cơ áp thẳng vào đơn bán mới (SQL 59)
  D.chinhSachHang = sau => {
    if (!D.giaoCty()) return D.toast(`${D.chuCty()} chính sách hạng`, 'bad');
    const NG = [['dc', 'Điện cơ'], ['nc', 'Nông cơ'], ['mh', 'Máy hàn']], mo = S.settings?.hang_dc_mo === true;
    const nhom = ten => (S.master_items || []).find(m => m.kind === 'nhom_khach' && String(m.name).trim().toUpperCase() === ten);
    const cu = { dc: D.hangDc(), nc: S.settings?.hang_nganh?.nc || {}, mh: S.settings?.hang_nganh?.mh || {} };
    const soKhach = (k, h) => S.customers.filter(c => String(D.nhomNganh(c)[k] || '').trim().toUpperCase() === k.toUpperCase() + h).length;
    const chu = k => [...new Set([...Object.keys(cu[k]), ...(S.master_items || []).filter(m => m.kind === 'nhom_khach' && m.active !== false).map(m => String(m.name).trim().toUpperCase()).filter(t => t.slice(0, 2) === k.toUpperCase() && /^[A-Z]$/.test(t.slice(2))).map(t => t[2])])].sort();
    const hang = (k, h) => { const v = cu[k][h], t = v && v[2] == null ? String(v[1] || '').match(/^(\d+)(?:\s*\+\s*(\d+))?\s*%?$/) : null, a = v?.[2] ?? t?.[1] ?? '', b = v?.[3] ?? t?.[2] ?? '', n = soKhach(k, h), ten = k.toUpperCase() + h, kh = k === 'dc' && !mo ? 'disabled' : '';
      return `<div data-hang="${h}"><b>${ten}${n ? `<small>${num(n)} khách</small>` : ''}</b><input data-m class="money" inputmode="numeric" placeholder="Chưa đặt" aria-label="Mức mua một năm ${ten}" value="${v ? D.fmtMoneyInput(v[0]) : ''}" ${kh}><input data-a inputmode="numeric" maxlength="2" placeholder="-" aria-label="CK1 ${ten}, phần trăm" value="${esc(a)}" ${kh}><input data-b inputmode="numeric" maxlength="2" placeholder="-" aria-label="CK2 tối đa ${ten}, phần trăm" value="${esc(a === '' ? '' : b)}" ${kh}><button type="button" class="icon-btn" data-bot aria-label="Bớt hạng ${ten}" ${kh}>×</button></div>`; };
    return D.sheet({
      title: 'Chính sách hạng đại lý', sub: 'Mức mua mỗi năm, CK1 và CK2 tối đa (%) của từng hạng. Để trống CK1 là duyệt riêng.', submit: 'Lưu chính sách', wide: true,
      body: NG.map(([k, t]) => `<section class="cs-h" data-ng-cs="${k}"><header><h3>${t}</h3>${k === 'dc' && !mo ? '' : `<button type="button" class="kt-link" data-them-hang>+ Thêm hạng</button>`}</header><div class="cs-dau"><span>Hạng</span><span>Mức mua một năm (đ)</span><span>CK1</span><span>CK2</span><span></span></div><div class="cs-ds">${chu(k).map(h => hang(k, h)).join('')}</div>${k === 'dc' ? `<p class="small muted">${mo ? 'Đơn bán mới tự tính theo bảng này. Đơn đã lập giữ mức lúc lập.' : 'Máy chủ chưa mở phần sửa Điện cơ.'}</p>` : ''}</section>`).join('') + '<p class="small muted">Nông cơ, Máy hàn: chiết khấu để sales xem khi lập kế hoạch, đơn bán chưa tự áp vì app chưa có danh mục hàng hai ngành này.</p>',
      onOpen: f => {
        D.moneyBlur(f);
        f.addEventListener('click', e => {
          const o = e.target.closest('[data-ng-cs]'), k = o?.dataset.ngCs; if (!k) return;
          const bot = e.target.closest('[data-bot]'); if (bot) { const r = bot.closest('[data-hang]'), h = r.dataset.hang, n = soKhach(k, h); if (n) return D.toast(`${k.toUpperCase()}${h} đang có ${num(n)} khách, chuyển khách sang hạng khác rồi mới bớt`, 'bad'); r.remove(); return; }
          if (e.target.closest('[data-them-hang]')) { const co = $$('[data-hang]', o).map(r => r.dataset.hang), h = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(z => !co.length || z > co[co.length - 1]); if (!h) return D.toast('Đã hết chữ để đặt tên hạng', 'bad'); $('.cs-ds', o).insertAdjacentHTML('beforeend', hang(k, h)); const r = $('.cs-ds', o).lastElementChild; D.moneyBlur(r); $('[data-m]', r).focus(); }
        });
      },
      onSubmit: async f => {
        const v = {}, con = {};
        for (const [k, t] of NG) {
          v[k] = {}; con[k] = []; let truoc = 0;
          for (const r of $$(`[data-ng-cs=${k}] [data-hang]`, f)) {
            const h = r.dataset.hang, ten = k.toUpperCase() + h, m = D.parseMoney($('[data-m]', r).value) || 0, a = $('[data-a]', r).value.trim(), b = $('[data-b]', r).value.trim(); con[k].push(h);
            const loi = x => { D.toast(x, 'bad'); return false; };
            if (!m) { if (k === 'dc' || a || b) return loi(`${ten}: điền mức mua một năm`); continue; }
            if (m <= truoc) return loi(`${t}: ${ten} phải có mức mua cao hơn hạng trước`); truoc = m;
            if ((a && !/^\d{1,2}$/.test(a)) || (b && !/^\d{1,2}$/.test(b)) || Number(a) + Number(b) > 90) return loi(`${ten}: chiết khấu là số nguyên, CK1 cộng CK2 không quá 90`);
            if (!a && b) return loi(`${ten}: điền CK1 trước`);
            v[k][h] = a ? [m, `${Number(a)}${Number(b) ? '+' + Number(b) : ''}%`, Number(a), Number(b) || 0] : [m, 'riêng'];
          }
        }
        const ck = x => JSON.stringify(Object.keys(x).sort().map(h => [h, x[h][2] ?? null, x[h][3] ?? null])), doiCk = mo && ck(v.dc) !== ck(cu.dc);
        if (!mo) delete v.dc;
        if (doiCk) { const giu = f.closest('.scrim'), mucMoi = Object.keys({ ...cu.dc, ...v.dc }).sort().filter(h => JSON.stringify((cu.dc[h] || []).slice(2)) !== JSON.stringify((v.dc[h] || []).slice(2)) || !cu.dc[h] || !v.dc[h]).map(h => `DC${h}: ${cu.dc[h]?.[1] || 'chưa có'} thành ${v.dc[h]?.[1] || 'bỏ'}`); giu.remove();
          const dong = await D.confirm('Đổi chiết khấu Điện cơ?', `${mucMoi.join('; ')}. Đơn bán mới tính theo mức mới ngay, đơn đã lập giữ nguyên.`, 'Lưu chính sách', false); $('#modal').replaceChildren(giu); if (!dong) return false; }
        if (!(await D.attempt(async () => {
          await D.Store.saveSetting('hang_nganh', v);
          // Danh mục nhóm khách đi theo: hạng mới thêm vào để chọn được trên hồ sơ khách, hạng bớt thì ẩn
          for (const [k] of NG) { if (k === 'dc' && !mo) continue; const seq = Math.max(0, ...(S.master_items || []).filter(m => m.kind === 'nhom_khach' && String(m.name).slice(0, 2).toUpperCase() === k.toUpperCase()).map(m => Number(m.seq) || 0));
            for (const [i, h] of con[k].entries()) { const m = nhom(k.toUpperCase() + h); if (!m) await D.Store.saveRow('master_items', { kind: 'nhom_khach', name: k.toUpperCase() + h, seq: seq + i + 1, data: {} }); else if (m.active === false) await D.Store.saveRow('master_items', { id: m.id, active: true }); }
            for (const h of chu(k)) if (!con[k].includes(h)) { const m = nhom(k.toUpperCase() + h); if (m && m.active !== false) await D.Store.saveRow('master_items', { id: m.id, active: false }); } }
          return true;
        }, 'Đã lưu chính sách hạng'))) { await D.refresh(true); return false; }
        await D.refresh(true); D.route(); if (sau) setTimeout(sau); return true;
      }
    });
  };

  // ================= Các bước lập kế hoạch năm =================
  D.buocKeHoach = (y, { nv = '', dv = '' }) => {
    const a = `${y}-01-01`, b = `${y}-12-31`, mgr = D.isMgr(), nam = loc => sum(D.mucGoc(g => g.dim === 'tong' && !g.cust_seg && g.period_type === 'nam' && loc(g), a, b), g => Number(g.revenue_target));
    const cty = Object.fromEntries(['TK', 'TPT'].map(k => [k, nam(g => g.scope === 'cong_ty' && D.dvOf(g) === k)])), tongCty = cty.TK + cty.TPT;
    const sales = S.profiles.filter(p => p.active && p.role !== 'admin' && D.coGiao(p.id) && (S.customers.some(c => c.salesperson_id === p.id) || nam(g => g.scope === 'nhan_vien' && g.profile_id === p.id) > 0)), co = sales.filter(p => nam(g => g.scope === 'nhan_vien' && g.profile_id === p.id) > 0), tongNv = nam(g => g.scope === 'nhan_vien');
    const kh = D.gopMuc('khach', a, b, { nv, dv }), sp = D.gopMuc('product', a, b, { nv, dv }), nh = D.gopMuc('nhom_sp', a, b, { nv, dv }), coNhom = D.nhomSp().length, dich = nv ? nam(g => g.scope === 'nhan_vien' && g.profile_id === nv) : dv ? cty[dv] : tongCty;
    const so = (m, t) => `${D.short(m)}${t ? ` / ${D.short(t)}` : ''}`, tk = sum(kh, x => x.m), ts = sum(sp, x => x.m), tn = sum(nh, x => x.m), nut = (k, t) => (D.lapDuoc(nv) && !D.khoaKh(nv, y) ? `<button type="button" data-bk="${k}">${t}</button>` : '');
    const ds = [
      ...(nv ? [] : [
        { t: 'Tổng DS mục tiêu năm', p: `TK ${cty.TK ? D.short(cty.TK) : 'chưa đặt'} · TPT ${cty.TPT ? D.short(cty.TPT) : 'chưa đặt'}`, x: cty.TK > 0 && cty.TPT > 0, n: D.giaoCty() ? nut('sales', cty.TK && cty.TPT ? 'Sửa' : 'Đặt') : '' },
        { t: 'Tổng chỉ tiêu Sales', p: `${num(co.length)}/${num(sales.length)} sales, ${so(tongNv, tongCty)}`, x: !!sales.length && co.length === sales.length, n: D.giaoCty() ? nut('sales', co.length ? 'Sửa' : 'Giao') : '' }]),
      // GY_0127_557, 559, 571: mỗi sales thấy chỉ tiêu của mình là bước 1; dòng tổng chỉ người giao chỉ tiêu thấy
      ...(nv ? [{ t: 'Tổng chỉ tiêu Sales', p: dich ? `Chỉ tiêu ${nv === S.me.id ? 'của bạn' : 'của ' + esc(D.nameOf(nv))} ${D.short(dich)}` : 'Chưa giao chỉ tiêu', x: dich > 0, n: '' }] : []),
      // GY_1226_1325: đã có mục tiêu theo nhóm thì bỏ bước chọn từng sản phẩm. GY_0127_635: sản phẩm mục tiêu đứng trước khách hàng
      ...(coNhom ? [{ t: nv ? 'Sản phẩm mục tiêu' : 'Sản phẩm mục tiêu (Sales)', p: `${num(nh.length)}/${num(coNhom)} nhóm${sp.length ? `, ${num(sp.length)} sản phẩm` : ''}, ${so(Math.max(tn, ts), dich)}`, x: nh.length + sp.length > 0, n: nut(sp.length && !nh.length ? 'product' : 'nhom_sp', nh.length + sp.length ? 'Sửa' : 'Đặt') }] : [{ t: nv ? 'Chọn sản phẩm cần đẩy' : 'Sales chọn sản phẩm', p: `${num(sp.length)} sản phẩm, ${so(ts, dich)}`, x: sp.length > 0, n: nut('product', sp.length ? 'Sửa' : 'Chọn') }]),
      { t: nv ? 'Khách hàng mục tiêu' : 'Khách hàng mục tiêu (Sales)', p: `${num(kh.length)} khách, ${so(tk, dich)}`, x: dich > 0 && tk >= dich * 0.99, n: nut('khach', kh.length ? 'Sửa' : 'Chọn') },
      // GY_0127_524, 525
      { t: 'Tỉnh/TP mục tiêu', p: `Tự cộng từ khách đã chọn: ${num(new Set(kh.map(x => S.customers.find(c => c.id === x.id)?.province).filter(Boolean)).size)} tỉnh`, x: kh.length > 0, n: `<button type="button" data-bk="tinh">Xem</button>` },
      // GY_0127_531: thời vụ hai ngành làm căn cứ, rồi từng sales điền của mình
      { t: 'Xác định thời vụ kinh doanh', p: `Theo vùng và 3 ngành máy, ${D.coNganh() ? 'đã sửa theo thực tế' : 'đang theo gợi ý'} · ${nv ? (D.thoiVuRieng(nv, y) ? 'đã điền riêng' : 'chưa điền riêng') : `${num(sales.filter(p => D.thoiVuRieng(p.id, y)).length)}/${num(sales.length)} sales đã điền`}`, x: nv ? !!D.thoiVuRieng(nv, y) : D.coNganh(), n: `<button type="button" data-bk="nganh">${D.coNganh() || !D.giaoCty() ? 'Xem' : 'Đặt'}</button>` },
      { t: 'Kế hoạch DS theo tháng, quý, tuần', p: D.thoiVu(nv, y) ? 'App tự chia theo thời vụ và ngày làm việc' : 'App tự chia theo ngày làm việc, trừ lễ. Điền thời vụ ở bước trên', x: kh.length > 0 && (sp.length > 0 || nh.length > 0), n: `<button type="button" data-bk="ky">Xem</button>` },
      // GY_0127_535: bước cuối, chỉ người giao chỉ tiêu: cộng kế hoạch của sales rồi chốt
      ...(D.giaoCty() && !nv ? [{ t: 'Chốt kế hoạch doanh số từng sales', p: `${D.chotMo() ? D.demChot(y) + ' · ' : ''}Sales ${D.short(tongNv)} · 2 công ty ${D.short(tongCty)}${Math.abs(tongNv - tongCty) >= 1e6 ? ` · ${tongNv > tongCty ? 'sales cao hơn' : 'sales thấp hơn'} ${D.short(Math.abs(tongNv - tongCty))}` : tongNv ? ' · đã khớp' : ''}`, x: tongNv > 0 && Math.abs(tongNv - tongCty) < 1e6 && !(D.chotMo() && D.choChot(y)), n: `<button type="button" data-bk="chot">${D.chotMo() ? 'Duyệt' : 'Xem'}</button>` }] : [])];

    const xong = ds.filter(x => x.x).length, i = ds.findIndex(x => !x.x);
    return `<details class="card bk" ${xong < ds.length ? 'open' : ''}><summary><b>Các bước lập KHKD ${y}</b><span>${num(xong)}/${ds.length}</span>${D.icon('down', 'chev')}</summary><ol>${ds.map((x, k) => `<li class="${x.x ? 'x' : k === i ? 'nay' : ''}"><i>${x.x ? '✓' : k + 1}</i><span><b>${x.t}</b><small>${x.p}</small></span>${x.n}</li>`).join('')}</ol></details>`;
  };
})();
