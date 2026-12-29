// Dữ liệu mẫu cho chế độ chạy thử (không phải dữ liệu thật).
// Người dùng mẫu (tên giả, bản 7.0 bỏ tên thật vì repo công khai). Email @demo.vn chỉ để chạy thử; tài khoản thật tạo trong app bằng email thật của từng người.
window.DMS_DEMO_USERS = [
  { id: 'u1', email: 'quanly@demo.vn', full_name: 'Nguyễn Minh Quân', role: 'quan_ly', see_margin: true },
  { id: 'u2', email: 'nhanvien1@demo.vn', full_name: 'Trần Thu Hà', role: 'nhan_vien' },
  { id: 'u3', email: 'nhanvien2@demo.vn', full_name: 'Lê Hoàng Nam', role: 'nhan_vien' },
  { id: 'u4', email: 'nhanvien3@demo.vn', full_name: 'Phạm Gia Bảo', role: 'nhan_vien' },
  { id: 'u5', email: 'nhanvien4@demo.vn', full_name: 'Võ Ngọc Lan', role: 'nhan_vien' },
  { id: 'demo-admin', email: 'admin@demo.vn', full_name: 'Quản trị viên mẫu', role: 'admin', see_margin: true }
];
// Mô phỏng 90 ngày theo đúng thứ tự thời gian: nhập hàng, bán, giao, thu tiền, trả NCC, kiểm kê,
// dùng chính bộ máy (engine) của chế độ chạy thử nên tồn kho, giá vốn, công nợ khớp nhau.
window.DMS_DEMO_SEED = function (db, E, dataset) {
  if (dataset === 'ntk' && window.DMS_NTK_DATA) return window.DMS_SEED_NTK(db, E, window.DMS_NTK_DATA);
  if (dataset !== 'sample') return seedEmpty(db);
  let s = 20261203;
  const rnd = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = new Date();
  const dayAt = (ago, h = 9) => { const d = new Date(now); d.setDate(d.getDate() - ago); d.setHours(h, Math.floor(rnd() * 60), 0, 0); return d; };
  const seq = (t, n) => { db.seq[t] = n; };

  const created = dayAt(95).toISOString();
  db.profiles = window.DMS_DEMO_USERS.map(u => ({ ...u, active: true, created_at: created }));
  seq('profiles', db.profiles.length);
  const stamp = { created_by: 'u1', created_at: created, updated_by: 'u1', updated_at: created };

  db.suppliers = [
    ['Xưởng may Minh Phát', '0283 845 1122', 'Tân Phú, TP.HCM', '0312345678'],
    ['Công ty TNHH Dệt Hoà An', '0274 381 2255', 'Thuận An, Bình Dương', '3701234567'],
    ['Kho sỉ Phụ kiện Sài Gòn', '0909 112 334', 'Quận 5, TP.HCM', ''],
    ['Giày dép Bình Tân', '0283 755 8899', 'Bình Tân, TP.HCM', '0319876543']
  ].map(([name, phone, address, tax_code], i) => ({ id: i + 1, name, phone, email: '', address, tax_code, note: '', ...stamp }));
  seq('suppliers', db.suppliers.length);

  // [tên, đvt, giá bán, giá nhập gốc, tồn tối thiểu, NCC]
  const P = [
    ['Áo thun basic', 'cái', 150000, 72000, 20, 1], ['Áo sơ mi', 'cái', 280000, 140000, 10, 1], ['Quần jean', 'cái', 420000, 230000, 10, 2],
    ['Váy suông', 'cái', 350000, 175000, 8, 2], ['Áo khoác dù', 'cái', 390000, 205000, 6, 1], ['Túi tote', 'cái', 190000, 85000, 10, 3],
    ['Nón lưỡi trai', 'cái', 120000, 48000, 12, 3], ['Thắt lưng da', 'cái', 250000, 110000, 6, 3], ['Giày thể thao', 'đôi', 650000, 380000, 6, 4],
    ['Vớ cổ ngắn (combo 5 đôi)', 'bộ', 90000, 38000, 15, 3]
  ];
  db.products = P.map(([name, unit, price, , min_qty], i) => ({ id: i + 1, sku: 'SP' + String(i + 1).padStart(3, '0'), name, unit, price, cost: 0, min_qty, active: true, ...stamp }));
  seq('products', db.products.length);
  db.products.find(p => p.id === 9).tracking = 'lot';   // giày theo dõi theo lô
  db.products.forEach(p => { p.tracking ||= 'none'; p.kind ||= 'hang_hoa'; });
  // Vị trí kho
  db.locations = [
    { id: 1, code: 'KHO/A', name: 'Kho chính - Khu A', active: true, note: 'Vị trí mặc định khi nhập hàng' },
    { id: 2, code: 'KHO/B', name: 'Kho chính - Khu B (phụ kiện)', active: true, note: '' },
    { id: 3, code: 'CH', name: 'Cửa hàng trưng bày', active: true, note: 'Hàng mẫu và bán lẻ tại chỗ' }
  ].map(l => ({ ...l, ...stamp }));
  seq('locations', 3);
  db.settings.default_location_id = 1;

  const ho = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Võ', 'Đặng', 'Bùi'];
  const ten = ['Minh Anh', 'Thu Hà', 'Quốc Bảo', 'Ngọc Lan', 'Gia Huy', 'Thanh Tâm', 'Hải Yến', 'Đức Long', 'Mỹ Linh', 'Tuấn Kiệt', 'Phương Thảo', 'Hoàng Nam', 'Shop Mây Boutique', 'Cửa hàng Cát Tường'];
  const duong = ['Lê Lợi', 'Nguyễn Trãi', 'Hai Bà Trưng', 'Cách Mạng Tháng 8', 'Phan Xích Long', 'Võ Văn Tần', 'Trần Hưng Đạo'];
  const quan = ['Quận 1', 'Quận 3', 'Quận 5', 'Bình Thạnh', 'Phú Nhuận', 'Tân Bình', 'Gò Vấp', 'Thủ Đức'];
  db.customers = ten.map((t, i) => ({
    id: i + 1, name: i >= 12 ? t : `${pick(ho)} ${t}`,
    phone: '09' + String(Math.floor(rnd() * 1e8)).padStart(8, '0'), email: '',
    address: `${10 + Math.floor(rnd() * 300)} ${pick(duong)}, ${pick(quan)}, TP.HCM`,
    note: i >= 12 ? 'Khách sỉ, mua theo lô, trả chậm' : '', ...stamp,
    salesperson_id: ['u1', 'u2', 'u3', null][i % 4], // bản 8.7: nhân viên phụ trách (1/4 khách chưa giao)
    ...(i < 3 ? { lat: 10.7769 + i * 0.01, lng: 106.7009, loc_by: 'u1', loc_at: stamp.created_at } : {}),
    // Bản 8.8: hồ sơ khách mẫu (tỉnh mới / cũ, nhóm, nguồn, chành xe)
    province: 'TP.HCM', province_old: ['TP.HCM', 'Bình Dương', 'Bà Rịa - Vũng Tàu'][i % 3], party_type: i >= 12 ? 'cong_ty' : 'ho_kinh_doanh',
    cust_group: ['Đại lý', 'Cửa hàng', 'Thợ / đội thi công', 'Khách lẻ'][i % 4], source: ['Khách cũ giới thiệu', 'Sales tự tìm', 'Zalo'][i % 3],
    code: 'KH' + String(i + 1).padStart(3, '0'),
    ...(i % 5 === 0 ? { chanh_name: 'Chành Phương Trang', chanh_phone: '0281234567', chanh_address: 'Bến xe Miền Tây' } : {}),
    ...(i >= 12 ? { debt_limit: 50000000, debt_days: 30, bill_name: t.toUpperCase(), bill_email: 'hoadon@example.vn' } : {})
  }));
  seq('customers', db.customers.length);

  // Chính sách chiết khấu (như bảng giá Odoo): khách sỉ, khuyến mãi sản phẩm, mua số lượng, đơn lớn
  const ago = n => ymd(dayAt(n));
  db.discount_rules = [
    { name: 'Khách sỉ Shop Mây Boutique', kind: 'khach', customer_id: 13, product_id: null, min_qty: 0, min_amount: 0, percent: 10, from_date: null, to_date: null, active: true, note: 'Đại lý cấp 1' },
    { name: 'Khách sỉ Cửa hàng Cát Tường', kind: 'khach', customer_id: 14, product_id: null, min_qty: 0, min_amount: 0, percent: 8, from_date: null, to_date: null, active: true, note: '' },
    { name: 'Khuyến mãi giày thể thao', kind: 'san_pham', customer_id: null, product_id: 9, min_qty: 0, min_amount: 0, percent: 15, from_date: ago(20), to_date: ago(-10), active: true, note: 'Xả hàng cuối năm' },
    { name: 'Mua từ 3 áo thun', kind: 'so_luong', customer_id: null, product_id: 1, min_qty: 3, min_amount: 0, percent: 5, from_date: null, to_date: null, active: true, note: '' },
    { name: 'Đơn từ 2 triệu', kind: 'don_hang', customer_id: null, product_id: null, min_qty: 0, min_amount: 2000000, percent: 3, from_date: null, to_date: null, active: true, note: 'Chiết khấu trên tổng đơn' },
    { name: 'Black Friday (đã hết hạn)', kind: 'san_pham', customer_id: null, product_id: 3, min_qty: 0, min_amount: 0, percent: 20, from_date: ago(40), to_date: ago(35), active: true, note: '' }
  ].map((r, i) => ({ id: i + 1, ...r, ...stamp }));
  seq('discount_rules', db.discount_rules.length);
  // Cộng tác viên và chính sách hoa hồng
  db.agents = [
    { name: 'Lê Thảo (CTV online)', phone: '0912 345 678', email: '', bank_info: 'Vietcombank 0071000123456', note: 'Giới thiệu khách qua Facebook', active: true },
    { name: 'Anh Minh (đối tác giới thiệu)', phone: '0987 654 321', email: '', bank_info: 'Techcombank 19033344455', note: 'Giới thiệu khách sỉ', active: true }
  ].map((r, i) => ({ id: i + 1, ...r, ...stamp }));
  seq('agents', db.agents.length);
  db.commission_plans = [
    { name: 'Nhân viên bán hàng', applies_to: 'nhan_vien', base: 'doanh_thu', rate: 3, is_default: true, active: true, note: 'Tự áp cho người lập đơn' },
    { name: 'CTV giới thiệu khách lẻ', applies_to: 'ctv', base: 'doanh_thu', rate: 5, is_default: false, active: true, note: '' },
    { name: 'Đối tác chia lãi gộp', applies_to: 'ctv', base: 'lai_gop', rate: 20, is_default: false, active: true, note: 'Chia 20% lãi gộp đơn sỉ' }
  ].map((r, i) => ({ id: i + 1, ...r, ...stamp }));
  seq('commission_plans', db.commission_plans.length);
  const ruleOk = (r, date) => r.active && (!r.from_date || date >= r.from_date) && (!r.to_date || date <= r.to_date);

  const onHand = pid => db.stock_moves.filter(m => m.product_id === pid).reduce((a, m) => a + Number(m.qty), 0);
  const users = ['u1', 'u2', 'u3'];

  function purchase(ago, supId, lines, status, payRatio) {
    const sup = db.suppliers.find(x => x.id === supId);
    const t0 = dayAt(ago, 8);
    const d = E.saveDoc('purchase', {
      order_date: ymd(t0), expected_date: ymd(dayAt(ago - 3)), partner_id: sup.id, partner_name: sup.name, phone: sup.phone, address: sup.address,
      shipping_fee: lines.length > 2 ? 50000 : 0, discount: 0, note: ''
    }, lines.map(([pid, qty]) => { const p = db.products.find(x => x.id === pid); return { product_id: pid, product_name: p.name, unit: p.unit, qty, price: Math.round(P[pid - 1][3] * (0.95 + rnd() * 0.1) / 1000) * 1000 }; }), t0.toISOString(), 'u1');
    if (status === 'nhap') return d;
    E.setStatus('purchase', d, 'da_dat', new Date(+t0 + 3600e3).toISOString(), 'u1');
    if (status === 'da_dat') return d;
    const tr = dayAt(Math.max(ago - 2, 0), 15).toISOString();
    E.setStatus('purchase', d, 'da_nhan', tr, 'u1');
    if (payRatio > 0) E.addPayment({ pay_date: tr.slice(0, 10), direction: 'chi', category: 'mua_hang', supplier_id: sup.id, purchase_id: d.id, partner_name: sup.name, amount: Math.round(d.total * payRatio / 1000) * 1000, method: 'chuyen_khoan', note: '' }, tr, 'u1');
    return d;
  }

  // Nhập hàng đầu kỳ
  [1, 2, 3, 4].forEach(sid => {
    const lines = P.map((p, i) => [i + 1, p]).filter(([, p]) => p[5] === sid).map(([pid, p]) => [pid, p[4] * 5]);
    purchase(90, sid, lines, 'da_nhan', 1);
  });
  // Chuyển kho đầu kỳ: phụ kiện sang khu B, 1 phần áo quần ra cửa hàng
  E.picking({ type: 'noi_bo', reason: 'chuyen_kho', location_id: 1, dest_location_id: 2, pick_date: ymd(dayAt(89)), note: 'Sắp xếp phụ kiện sang khu B' }, [6, 7, 8, 10].map(id => ({ product_id: id, qty: Math.floor(onHand(id) / 2) })), dayAt(89, 10).toISOString(), 'u1');
  E.picking({ type: 'noi_bo', reason: 'chuyen_kho', location_id: 1, dest_location_id: 3, pick_date: ymd(dayAt(89)), note: 'Bày hàng ra cửa hàng' }, [1, 2, 4].map(id => ({ product_id: id, qty: 8 })), dayAt(89, 14).toISOString(), 'u1');

  for (let ago = 88; ago >= 0; ago--) {
    // Bổ sung hàng mỗi 10 ngày cho mặt hàng dưới 2 lần tồn tối thiểu
    if (ago % 10 === 5 && ago > 6) {
      [1, 2, 3, 4].forEach(sid => {
        const lines = db.products.filter((p, i) => P[i][5] === sid && onHand(p.id) < p.min_qty * 2).map(p => [p.id, p.min_qty * 3]);
        if (lines.length) purchase(ago, sid, lines, 'da_nhan', rnd() < 0.7 ? 1 : 0.5);
      });
    }
    const n = rnd() < 0.35 ? 0 : (rnd() < 0.7 ? 1 : 2);
    for (let k = 0; k < n; k++) {
      const c = rnd() < 0.1 ? db.customers[12 + Math.floor(rnd() * 2)] : pick(db.customers.slice(0, 12));
      const wholesale = c.id > 12;
      const by = pick(users);
      const used = new Set();
      const lines = [];
      const cnt = 1 + Math.floor(rnd() * 3);
      for (let l = 0; l < cnt; l++) {
        let p = pick(db.products); let guard = 0;
        while ((used.has(p.id) || onHand(p.id) < 3) && guard++ < 20) p = pick(db.products);
        if (used.has(p.id) || onHand(p.id) < 1) continue;
        used.add(p.id);
        const qty = Math.min(onHand(p.id), wholesale ? 2 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 2));
        const dt = ymd(dayAt(ago));
        const disc = Math.max(0, ...db.discount_rules.filter(r => ruleOk(r, dt) && ((r.kind === 'khach' && r.customer_id === c.id) || (r.kind === 'san_pham' && r.product_id === p.id) || (r.kind === 'so_luong' && (!r.product_id || r.product_id === p.id) && qty >= r.min_qty))).map(r => r.percent));
        lines.push({ product_id: p.id, product_name: p.name, unit: p.unit, qty, price: p.price, discount: disc });
      }
      if (!lines.length) continue;
      const t0 = dayAt(ago, 9 + Math.floor(rnd() * 9));
      const net = lines.reduce((a, l) => a + E.lineAmt(l.qty, l.price, l.discount), 0);
      const big = db.discount_rules.find(r => r.kind === 'don_hang' && ruleOk(r, ymd(t0)) && net >= r.min_amount);
      // Hoa hồng: nhân viên lập đơn 3% doanh thu; 1 số đơn có CTV giới thiệu cùng ăn chia
      const comm = [{ recipient_type: 'nhan_vien', profile_id: by, base: 'doanh_thu', rate: 3, plan_id: 1 }];
      if (wholesale) comm.push({ recipient_type: 'ctv', agent_id: 2, base: 'lai_gop', rate: 20, plan_id: 3 });
      else if (rnd() < 0.2) comm.push({ recipient_type: 'ctv', agent_id: 1, base: 'doanh_thu', rate: 5, plan_id: 2 });
      const d = E.saveDoc('order', {
        order_date: ymd(t0), partner_id: c.id, partner_name: c.name, phone: c.phone, address: c.address,
        shipping_fee: wholesale ? 0 : pick([0, 20000, 25000, 30000]), discount: big ? Math.round(net * big.percent / 100 / 1000) * 1000 : 0,
        note: rnd() < 0.15 ? 'Giao giờ hành chính' : '', commissions: comm
      }, lines, t0.toISOString(), by);
      const at = h => new Date(Math.min(+t0 + h * 3600e3, Date.now() - 60e3)).toISOString();
      const pay = (amt, h, method) => { if (amt > 0) E.addPayment({ pay_date: at(h).slice(0, 10), direction: 'thu', category: 'ban_hang', customer_id: c.id, order_id: d.id, partner_name: c.name, amount: amt, method, note: '' }, at(h), by); };
      if (!wholesale && rnd() < 0.3) pay(Math.round(d.total * 0.3 / 1000) * 1000, 0.2, 'chuyen_khoan');
      const paidNow = () => db.payments.filter(p => p.order_id === d.id).reduce((a, p) => a + p.amount, 0);
      let target;
      if (ago > 6) target = rnd() < 0.08 ? 'huy' : 'hoan_tat';
      else if (ago > 2) target = pick(['hoan_tat', 'hoan_tat', 'dang_giao', 'da_xac_nhan', 'huy']);
      else target = pick(['moi', 'moi', 'da_xac_nhan', 'dang_giao']);
      if (target === 'moi') continue;
      E.setStatus('order', d, 'da_xac_nhan', at(2), by);
      if (target === 'huy') { E.setStatus('order', d, 'huy', at(6), by); continue; }
      if (target === 'da_xac_nhan') continue;
      E.setStatus('order', d, 'dang_giao', at(20), by);
      if (target === 'dang_giao') continue;
      E.setStatus('order', d, 'hoan_tat', at(44), by);
      const r = rnd();
      const remain = d.total - paidNow();
      if (wholesale) { if (ago > 25 && r < 0.75) pay(remain, 24 * 15, 'chuyen_khoan'); else if (r < 0.6) pay(Math.round(remain * 0.5 / 1000) * 1000, 24 * 7, 'chuyen_khoan'); }
      else if (r < 0.88) pay(remain, 44, pick(['tien_mat', 'chuyen_khoan']));
      else if (r < 0.92) pay(Math.round(remain * 0.5 / 1000) * 1000, 44, 'tien_mat');
    }
  }

  // Đơn mua đang chờ: 1 đã đặt chờ nhận, 1 nháp
  purchase(2, 1, [[1, 40], [2, 15]], 'da_dat', 0);
  purchase(0, 4, [[9, 10]], 'nhap', 0);
  // Trả bớt nợ NCC
  const sup2 = db.suppliers[1];
  E.addPayment({ pay_date: ymd(dayAt(1)), direction: 'chi', category: 'mua_hang', supplier_id: sup2.id, partner_name: sup2.name, amount: 2000000, method: 'chuyen_khoan', note: 'Trả bớt công nợ' }, dayAt(1).toISOString(), 'u1');
  // Phiếu xuất khác: hàng hỏng, quà tặng (đi vào lời lỗ)
  E.picking({ type: 'xuat', reason: 'hang_hong', pick_date: ymd(dayAt(40)), note: 'Áo lỗi đường may, không bán được' }, [{ product_id: 2, qty: 2 }], dayAt(40, 16).toISOString(), 'u1');
  E.picking({ type: 'xuat', reason: 'qua_tang', pick_date: ymd(dayAt(12)), partner_name: 'Cửa hàng Cát Tường', note: 'Tặng khách sỉ dịp khai trương' }, [{ product_id: 10, qty: 3 }, { product_id: 7, qty: 1 }], dayAt(12, 10).toISOString(), 'u2');
  // Kiểm kê: 1 phiếu đã áp dụng (thiếu 1 nón), 1 phiếu nháp đang đếm
  // Kiểm kê theo vị trí + lô: 1 phiếu đã áp dụng (thiếu 1 nón ở khu B), 1 phiếu nháp khu phụ kiện
  const qrows = db.products.flatMap(p => E.quants(p.id).filter(q => Math.abs(q.qty) > 1e-9).map(q => ({ product_id: p.id, location_id: q.location_id, lot: q.lot, counted_qty: q.qty - (p.id === 7 && q.location_id === 2 ? 1 : 0) })));
  E.count({ count_date: ymd(dayAt(15)), note: 'Kiểm kê giữa tháng: thất lạc 1 nón ở khu B' }, qrows, true, dayAt(15, 17).toISOString(), 'u1');
  E.count({ count_date: ymd(dayAt(0)), note: 'Kiểm kê khu phụ kiện (khu B)' }, [6, 7, 8, 10].map(id => ({ product_id: id, location_id: 2, lot: '', counted_qty: null })), false, dayAt(0, 9).toISOString(), 'u2');
  // Chi phí hoạt động hằng tháng và 1 khoản thu khác
  const start = ymd(dayAt(90)), end = ymd(now);
  for (let k = 3; k >= 0; k--) {
    const y = now.getFullYear(), m = now.getMonth() - k;
    const at = day => { const d = new Date(y, m, day, 10); return d; };
    [[5, 'mat_bang', 2500000, 'Tiền thuê mặt bằng'], [8, 'dien_nuoc', 450000 + Math.round(rnd() * 200) * 1000, 'Điện, nước, internet'],
     [15, 'marketing', 800000 + Math.round(rnd() * 800) * 1000, 'Chạy quảng cáo Facebook'], [20, 'van_chuyen', 300000 + Math.round(rnd() * 400) * 1000, 'Phí giao hàng nội thành'],
     [28, 'luong', 4000000, 'Lương nhân viên']].forEach(([day, category, amount, note]) => {
      const d = at(day), key = ymd(d);
      if (key < start || key > end) return;
      E.addPayment({ pay_date: key, direction: 'chi', category, partner_name: '', amount, method: category === 'luong' ? 'tien_mat' : 'chuyen_khoan', note }, d.toISOString(), 'u1');
    });
  }
  E.addPayment({ pay_date: ymd(dayAt(30)), direction: 'thu', category: 'thu_khac', partner_name: 'Thanh lý', amount: 500000, method: 'tien_mat', note: 'Bán thanh lý kệ trưng bày cũ' }, dayAt(30, 15).toISOString(), 'u1');
  // Chi hoa hồng ngày 5 hằng tháng cho các đơn đủ điều kiện (đã thu đủ) của tháng trước
  for (let k = 2; k >= 0; k--) {
    const payDay = new Date(now.getFullYear(), now.getMonth() - k, 5, 10);
    if (payDay > now) continue;
    const cut = ymd(new Date(payDay.getFullYear(), payDay.getMonth(), 0));
    const groups = {};
    db.order_commissions.filter(l => !l.payment_id).forEach(l => {
      const o = db.orders.find(x => x.id === l.doc_id);
      if (!o || o.order_date > cut || !['dang_giao', 'hoan_tat'].includes(o.status)) return;
      const paid = db.payments.filter(p => p.order_id === o.id && p.pay_date <= ymd(payDay)).reduce((a, p) => a + p.amount, 0);
      if (paid < o.total) return;
      (groups[l.recipient_type + (l.profile_id || l.agent_id)] ||= []).push(l.id);
    });
    Object.values(groups).forEach(ids => E.payComm(ids, { pay_date: ymd(payDay), method: 'chuyen_khoan', note: `Chi hoa hồng tháng ${payDay.getMonth() === 0 ? 12 : payDay.getMonth()}` }, payDay.toISOString(), 'u1'));
  }
  // Chốt sổ 2 tháng đã qua (cách đây 2 và 3 tháng)
  const withItems = db.orders.map(o => ({ ...o, items: db.order_items.filter(i => i.doc_id === o.id), commissions: db.order_commissions.filter(l => l.doc_id === o.id) }));
  for (let k = 3; k >= 2; k--) {
    const y = now.getFullYear(), m = now.getMonth() - k;
    const from = ymd(new Date(y, m, 1)), to = ymd(new Date(y, m + 1, 0));
    const f = window.DMS.pnlOf({ orders: withItems, moves: db.stock_moves, payments: db.payments }, from, to);
    E.close({ period_key: from.slice(0, 7), label: `Tháng ${new Date(y, m, 1).getMonth() + 1}/${new Date(y, m, 1).getFullYear()}`, from_date: from, to_date: to, figures: f, note: 'Chốt sổ cuối tháng', closed_by: 'u1', closed_at: new Date(y, m + 1, 3, 9).toISOString() });
  }
};

// Bản 6.3: brand, bảng giá (pricelist) mẫu, tỉnh của khách. Gọi cả khi tạo mới lẫn khi nâng cấp dữ liệu chạy thử cũ.
window.DMS_DEMO_CATALOG = function (db, E) {
  const now = new Date().toISOString();
  const stamp = { created_by: 'u1', created_at: now, updated_by: 'u1', updated_at: now };
  const logo = (txt, c) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="28" fill="${c}"/><text x="60" y="72" font-family="Helvetica,Arial,sans-serif" font-size="40" font-weight="700" fill="#fff" text-anchor="middle">${txt}</text></svg>`);
  if (!db.brands.length) {
    [['Basic Wear', 'BW', '#1559d6'], ['Denim Co', 'DC', '#0f8a83'], ['Mây Accessories', 'MA', '#c2410c'], ['SneakPro', 'SP', '#5b4fc9']].forEach(([name, code, c]) => {
      db.brands.push({ id: E.nextId('brands'), name, code_prefix: code, logo: logo(code, c), note: '', active: true, ...stamp });
    });
  }
  const bOf = n => db.brands.find(b => b.name === n)?.id || null;
  // 2 chương trình khuyến mãi mẫu để thử khung "Chương trình áp được" trên đơn
  db.sales_programs ||= [];
  if (!db.sales_programs.length) {
    const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    [{ code: 'KM001', name: 'Mua từ 5 áo thun giảm 10.000 ₫ mỗi cái', kind: 'giam_tien', product_id: 1, min_qty: 5, reward_amount: 10000 },
      { code: 'KM002', name: 'Mua 3 quần jean tặng 1 thắt lưng da', kind: 'tang_hang', product_id: 3, min_qty: 3, gift_product_id: 8, gift_qty: 1 }]
      .forEach(r => db.sales_programs.push({ id: E.nextId('sales_programs'), apply: 'product', state: 'dang_chay', from_date: day(-10), to_date: day(60), min_amount: 0, cust_groups: [], provinces: [], customer_ids: [], description: '', note: '', ...r, ...stamp }));
  }
  const map = { 1: 'Basic Wear', 2: 'Basic Wear', 5: 'Basic Wear', 3: 'Denim Co', 4: 'Denim Co', 6: 'Mây Accessories', 7: 'Mây Accessories', 8: 'Mây Accessories', 10: 'Mây Accessories', 9: 'SneakPro' };
  const cat = { 1: 'Áo', 2: 'Áo', 5: 'Áo', 3: 'Quần váy', 4: 'Quần váy', 6: 'Phụ kiện', 7: 'Phụ kiện', 8: 'Phụ kiện', 10: 'Phụ kiện', 9: 'Giày' };
  db.products.forEach(p => {
    if (p.brand_id === undefined) p.brand_id = bOf(map[p.id]) || null;
    p.category ??= cat[p.id] || ''; p.invoice_name ??= p.name.toUpperCase(); p.image ??= '';
  });
  db.customers.forEach(c => { if (c.province === undefined) c.province = /TP\.HCM|Hồ Chí Minh/i.test(c.address || '') ? 'TP.HCM' : ''; c.pricelist_id ??= null; });
  if (!db.pricelists.length) {
    const pl = (name, note, is_default = false) => { const r = { id: E.nextId('pricelists'), name, note, active: true, is_default, ...stamp }; db.pricelists.push(r); return r.id; };
    const it = (pricelist_id, o) => db.pricelist_items.push({ id: E.nextId('pricelist_items'), pricelist_id, apply: 'all', brand_id: null, product_id: null, min_qty: 0, from_date: null, to_date: null, compute: 'pct', value: 0, buy_qty: 0, free_qty: 0, note: '', sequence: 10, ...o });
    pl('Giá bán lẻ', 'Giá niêm yết, không chiết khấu', true);
    const l1 = pl('Đại lý cấp 1', 'Chiết khấu 25% toàn bộ, Denim Co 28%');
    it(l1, { apply: 'all', compute: 'pct', value: 25 });
    it(l1, { apply: 'brand', brand_id: bOf('Denim Co'), compute: 'pct', value: 28, sequence: 5 });
    it(l1, { apply: 'product', product_id: 1, compute: 'promo', buy_qty: 10, free_qty: 2, note: 'Mua 10 tặng 2', sequence: 1 });
    const l2 = pl('Đại lý cấp 2', 'Chiết khấu 20%, giá net giày 520.000đ');
    it(l2, { apply: 'all', compute: 'pct', value: 20 });
    it(l2, { apply: 'product', product_id: 9, compute: 'fixed', value: 520000, sequence: 5 });
    const c13 = db.customers.find(c => c.id === 13), c14 = db.customers.find(c => c.id === 14);
    if (c13) c13.pricelist_id = l1;
    if (c14) c14.pricelist_id = l2;
  }
};

// Không có dữ liệu thật trên máy: chỉ có người dùng và 1 kho, nhập dữ liệu ở Cài đặt > Nhập dữ liệu từ Excel
function seedEmpty(db) {
  const now = new Date().toISOString();
  db.profiles = window.DMS_DEMO_USERS.map(u => ({ ...u, active: true, created_at: now }));
  db.seq.profiles = db.profiles.length;
  db.locations = [{ id: 1, code: 'KHO', name: 'Kho chính', active: true, note: 'Vị trí mặc định', created_by: 'u1', created_at: now }];
  db.seq.locations = 1;
  db.settings.default_location_id = 1;
}

// ===================== DỮ LIỆU THẬT NTK =====================
// Nạp đúng file Nhập - Bán - Tồn (js/ntk-data.js) theo thứ tự ngày, qua chính bộ máy của app:
// tồn kho, giá vốn bình quân, công nợ, giai đoạn đơn đều tính từ chứng từ thật. Không thêm dữ liệu tự chế.
// Chưa có trên file nên để trống: thanh toán, nhân viên bán (ghi cho Quản lý), thời hạn bảo hành, chi phí.
window.DMS_SEED_NTK = function (db, E, X) {
  const at = (date, h = 9) => `${date}T${String(h - 7).padStart(2, '0')}:00:00.000Z`;
  const start = X.purchases.concat(X.orders).map(d => d.date).sort()[0];
  const created = at(start, 8);
  const stamp = { created_by: 'u1', created_at: created, updated_by: 'u1', updated_at: created };
  db.profiles = window.DMS_DEMO_USERS.map(u => ({ ...u, active: true, created_at: created }));
  db.seq.profiles = db.profiles.length;
  // Kho: các tên kho trên sổ bán gom về 1 kho NTK (sổ nhập không ghi kho nên chưa tách tồn theo kho được)
  db.locations = [{ id: E.nextId('locations'), code: 'NTK', name: 'Kho TK', active: true, note: 'Sổ bán ghi các kho NTK, Kho NTK, NTK-A, NTK-T; sổ nhập không ghi kho nên tồn đang gom 1 kho', ...stamp }];
  db.settings.default_location_id = db.locations[0].id;
  db.settings.vat_in_cost = true;
  // Brand theo tiền tố mã hàng
  const brandId = {};
  [...new Set(X.products.map(p => p.brand).filter(Boolean))].forEach(name => {
    const b = { id: E.nextId('brands'), name, code_prefix: name === 'Laisai' ? 'LS, PKLS' : name, logo: '', note: 'Lấy từ tiền tố mã hàng trên file NTK', active: true, ...stamp };
    db.brands.push(b); brandId[name] = b.id;
  });
  // Sản phẩm: giá niêm yết = đơn giá bán gần nhất trên sổ bán
  const pid = {};
  X.products.forEach(p => {
    const r = { id: E.nextId('products'), sku: p.sku, name: p.name, unit: p.unit || 'cái', price: Math.round(p.price || 0), cost: 0, min_qty: 0, active: true, tracking: 'none',
      brand_id: brandId[p.brand] || null, image: '', invoice_name: p.invoice_name || '', category: p.category || '', warranty_months: 0, kind: p.kind || (/^bảo hành$|^phí |^dịch vụ|^vận chuyển|^lắp đặt/i.test(p.name) ? 'dich_vu' : 'hang_hoa'), ...stamp };
    if (r.kind === 'dich_vu') r.category = 'Dịch vụ';
    db.products.push(r); pid[p.sku] = r.id;
  });
  // Bảng giá theo mức CK1 khách hay được hưởng trên sổ bán
  const plDefault = { id: E.nextId('pricelists'), name: 'Giá niêm yết', note: 'Khách không có chiết khấu cố định', active: true, is_default: true, ...stamp };
  db.pricelists.push(plDefault);
  const plOf = {};
  [...new Set(X.customers.map(c => c.ck).filter(Boolean))].sort((a, b) => a - b).forEach(ck => {
    const pl = { id: E.nextId('pricelists'), name: `Đại lý CK ${String(ck).replace('.', ',')}%`, note: 'Theo mức CK1 khách hay được hưởng trên sổ bán NTK', active: true, is_default: false, ...stamp };
    db.pricelists.push(pl); plOf[ck] = pl.id;
    db.pricelist_items.push({ id: E.nextId('pricelist_items'), pricelist_id: pl.id, apply: 'all', brand_id: null, product_id: null, min_qty: 0, from_date: null, to_date: null, compute: 'pct', value: ck, buy_qty: 0, free_qty: 0, note: '', sequence: 10 });
  });
  // Khách
  const cid = {};
  // Người phụ trách: lấy từ bản thật (js/ntk-data.js: staff, customers[].salesperson); tỉnh đổi sang tỉnh mới, giữ tỉnh cũ (bản 8.8)
  const spId = {};
  (X.staff || []).forEach((s, i) => { let p = db.profiles.find(x => x.full_name === s.name); if (!p) { p = { id: `ntk${i + 1}`, email: '', full_name: s.name, role: 'nhan_vien', active: true, created_at: created }; db.profiles.push(p); } spId[s.name] = p.id; });
  const tinh = c => (window.DMS?.chuanTinh ? window.DMS.chuanTinh(c.province || '', window.DMS.tinhMoiCua(c.province) ? c.province : '') : { province: c.province || '', province_old: '' });
  X.customers.forEach(c => {
    const r = { id: E.nextId('customers'), name: c.name, phone: '', email: '', address: '', note: '', ...tinh(c), salesperson_id: spId[c.salesperson] || null, pricelist_id: c.ck ? plOf[c.ck] : null, ...stamp };
    db.customers.push(r); cid[c.name] = r.id;
  });
  // Nhà cung cấp
  const sup = { id: E.nextId('suppliers'), name: X.supplier.name, phone: '', email: '', address: '', tax_code: '', note: X.supplier.note, ...stamp };
  db.suppliers.push(sup);
  // Chứng từ theo đúng ngày: nhập trước, bán sau trong cùng ngày
  const docs = [...X.purchases.map(d => ({ ...d, t: 'purchase' })), ...X.orders.map(d => ({ ...d, t: 'order' }))].sort((a, b) => a.date.localeCompare(b.date) || (a.t === 'purchase' ? -1 : 1));
  const byKey = {};
  docs.forEach(dd => {
    if (dd.t === 'purchase') {
      const items = dd.lines.map(([sku, qty, price]) => { const p = db.products.find(x => x.id === pid[sku]); return { product_id: p.id, product_name: p.name, unit: p.unit, qty, price: Math.round(price), discount: 0 }; });
      const d = E.saveDoc('purchase', { order_date: dd.date, partner_id: sup.id, partner_name: sup.name, phone: '', address: '', shipping_fee: 0, discount: 0, vat_rate: dd.vat_rate, vat_amount: Math.round(dd.vat), note: 'Số chứng từ gốc ' + dd.ref }, items, at(dd.date, 8), 'u1');
      E.setStatus('purchase', d, 'da_dat', at(dd.date, 8), 'u1');
      E.setStatus('purchase', d, 'da_nhan', at(dd.date, 10), 'u1');
      return;
    }
    const c = db.customers.find(x => x.id === cid[dd.customer]);
    const items = dd.lines.map(([sku, name, qty, price, disc]) => { const p = sku && db.products.find(x => x.id === pid[sku]); return { product_id: p ? p.id : null, product_name: p ? p.name : name, unit: p ? p.unit : 'cái', qty, price: Math.round(price), discount: disc || 0 }; });
    const note = [dd.notes, dd.kho.length ? 'Kho: ' + dd.kho.join(', ') : ''].filter(Boolean).join(' · ');
    const d = E.saveDoc('order', { order_date: dd.date, partner_id: c.id, partner_name: c.name, phone: '', address: '', shipping_fee: 0, discount: 0, note, salesperson_id: c.salesperson_id || 'u1' }, items, at(dd.date, 9), 'u1');
    E.setStatus('order', d, 'da_xac_nhan', at(dd.date, 9), 'u1');
    E.setStatus('order', d, 'dang_giao', at(dd.date, 11), 'u1');
    E.setStatus('order', d, 'hoan_tat', at(dd.date, 16), 'u1');
    byKey[dd.date + '|' + dd.customer] = d;
  });
  // Hàng khách trả (cột "Giảm trừ SL hàng trả"): đơn trả toàn bộ thì huỷ đơn (hoàn kho), trả một phần thì giảm số lượng
  (X.returns || []).forEach(r => {
    const d = byKey[r.date + '|' + r.customer]; if (!d) return;
    const items = db.order_items.filter(i => i.doc_id === d.id);
    const left = items.map(i => ({ ...i, qty: i.product_id === pid[r.sku] ? Number(i.qty) - Number(r.qty) : Number(i.qty) })).filter(i => i.qty > 0);
    if (!left.length) { E.setStatus('order', d, 'huy', at(r.date, 17), 'u1'); d.lost_reason = 'tra_hang'; }
    else E.saveDoc('order', { ...d, salesperson_id: d.salesperson_id || 'u1' }, left, at(r.date, 17), 'u1');
    E.note('order', d.id, `Khách trả ${r.qty} ${r.sku} (cột "Giảm trừ SL hàng trả" trên sổ bán; ngày trả trên file bị lỗi nên ghi theo ngày đơn)`, at(r.date, 17), 'u1');
  });
  // Cột "SL trả/Bảo hành" trên tồn kho: xuất khỏi kho, lý do bảo hành / đổi trả
  if ((X.outs || []).length) {
    E.picking({ type: 'xuat', reason: 'bao_hanh', partner_name: '', pick_date: X.last_date, note: 'Theo cột "SL trả/Bảo hành" trên file tồn kho NTK (file không ghi ngày)' },
      X.outs.map(([sku, qty]) => ({ product_id: pid[sku], qty })).filter(x => x.product_id && db.products.find(p => p.id === x.product_id).kind !== 'dich_vu'), at(X.last_date, 17), 'u1');
  }
  // Ghi chú đối soát trên file tồn kho: đưa vào trao đổi của sản phẩm
  (X.stock_notes || []).forEach(([sku, note]) => { if (pid[sku]) E.note('product', pid[sku], 'Ghi chú đối soát trên file tồn kho: ' + note, at(X.last_date, 18), 'u1'); });
  // Dòng tiền (Báo cáo dòng tiền NTK, sheet THU-CHI; tạo bằng du-lieu-ntk/gen_dong_tien.py).
  // Thanh toán cuốn chiếu: phiếu gắn khách / NCC, KHÔNG gắn đơn; app tự trừ vào đơn cũ nhất còn nợ.
  // Khoản chưa rõ khách nằm ở X.cash_pending, không nạp cho tới khi Khang xác nhận.
  (X.payments || []).forEach(p => {
    if (p.direction === 'thu') {
      if (!cid[p.customer]) return;
      E.addPayment({ pay_date: p.date, direction: 'thu', category: 'ban_hang', customer_id: cid[p.customer], partner_name: p.customer, amount: p.amount, method: p.method, note: p.note }, at(p.date, 15), 'u1');
    } else {
      E.addPayment({ pay_date: p.date, direction: 'chi', category: 'mua_hang', supplier_id: sup.id, partner_name: sup.name, amount: p.amount, method: p.method, note: p.note }, at(p.date, 15), 'u1');
    }
  });
};
