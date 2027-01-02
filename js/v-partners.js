// Đối tác: Khách hàng và Nhà cung cấp dùng chung danh sách, chi tiết (sổ công nợ), biểu mẫu
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  const P = {
    customer: { kind: 'customer', table: 'customers', route: 'khach-hang', title: 'Khách hàng', one: 'khách hàng', doc: D.DOCS.order, sub: () => D.SUB.ban, debtLabel: 'Còn nợ', buyLabel: 'Tổng mua' },
    supplier: { kind: 'supplier', table: 'suppliers', route: 'nha-cung-cap', title: 'Nhà cung cấp', one: 'nhà cung cấp', doc: D.DOCS.purchase, sub: () => D.SUB.mua, debtLabel: 'Mình còn nợ', buyLabel: 'Tổng nhập' }
  };

  // Bản 8.7: nhân viên phụ trách khách (Quản lý giao), dùng cho công nợ theo nhân viên và tuyến khách của Sales
  D.ownerName = c => (c && c.salesperson_id ? D.nameOf(c.salesperson_id) : '');
  D.ownerOptions = keep => S.profiles.filter(x => x.active !== false || x.id === keep).map(x => [x.id, x.full_name]);

  // Bản 8.8: hồ sơ khách kiểu AMIS CRM (supabase/09-ho-so-khach.sql)
  D.PARTY_TYPE = { cong_ty: 'Công ty', ho_kinh_doanh: 'Hộ kinh doanh', ca_nhan_kd: 'Cá nhân kinh doanh', ca_nhan: 'Người tiêu dùng' };
  D.CUST_GROUPS = ['Đại lý', 'Cửa hàng', 'Thợ / đội thi công', 'Công trình', 'Khách lẻ', 'Cộng tác viên'];
  D.CUST_SOURCES = ['Khách cũ giới thiệu', 'Sales tự tìm', 'Hãng giới thiệu', 'Facebook', 'Zalo', 'Website', 'Hội chợ', 'Khác'];
  const uniq = (rows, k, base = []) => [...new Set([...base, ...rows.map(r => String(r[k] || '').trim()).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'vi'));
  D.custShipText = c => [c.ship_address || c.address, c.ship_contact, c.ship_phone].filter(Boolean).join(' · ');
  D.custChanhText = c => [c.chanh_name, c.chanh_phone, c.chanh_address].filter(Boolean).join(' · ');
  // Giao đến trên đơn bán: địa chỉ giao hàng riêng (nếu có), không thì địa chỉ chính + phường + tỉnh; khách gửi chành thì ghi kèm chành
  D.custDeliver = c => {
    const main = [c.address, c.ward, c.province].filter(Boolean).join(', ');
    const addr = [c.ship_address || main, c.ship_contact ? 'người nhận ' + c.ship_contact : ''].filter(Boolean).join(' · ');
    const chanh = c.chanh_name ? `Gửi chành ${D.custChanhText(c)}` : '';
    return { phone: c.ship_phone || c.phone || '', address: [chanh, addr].filter(Boolean).join(' · ') };
  };


  // Bản 9.6.2: điểm hồ sơ khách hàng / NCC (0-100), trọng số theo mức cần cho bán hàng, giao hàng, thu nợ, xuất hoá đơn
  const has = x => x != null && String(x).trim() !== '' && String(x).trim() !== '0';
  const SCORE = {
    customer: [
      ['Điện thoại', 15, p => has(p.phone)],
      ['Nhân viên phụ trách', 10, p => has(p.salesperson_id)],
      ['Tỉnh / thành', 8, p => has(p.province) || has(p.province_old)],
      ['Địa chỉ', 8, p => has(p.address)],
      ['Vị trí cửa hàng (ghim bản đồ)', 8, p => p.lat != null],
      ['Mã số thuế', 7, p => has(p.tax_code)],
      ['Hạn mức tiền nợ', 6, p => Number(p.debt_limit) > 0],
      ['Hạn nợ (số ngày)', 6, p => p.debt_days != null && p.debt_days !== ''],
      ['Loại hình', 5, p => has(p.party_type)],
      ['Nhóm khách', 5, p => has(p.cust_group)],
      ['Mục tiêu năm', 5, p => Number(D.custYearGoal?.(p.id)) > 0],
      ['Người liên hệ', 5, p => has(p.contact_name)],
      ['Email nhận hoá đơn', 4, p => has(p.bill_email) || has(p.email)],
      ['Nguồn khách', 3, p => has(p.source)],
      ['Website hoặc mạng xã hội', 3, p => [p.website, p.facebook, p.tiktok, p.youtube].some(has)],
      ['Sinh nhật', 2, p => has(p.birth_date)]
    ],
    supplier: [
      ['Điện thoại', 30, p => has(p.phone)],
      ['Mã số thuế', 25, p => has(p.tax_code)],
      ['Địa chỉ', 20, p => has(p.address)],
      ['Email', 15, p => has(p.email)],
      ['Ghi chú (người liên hệ, điều kiện mua)', 10, p => has(p.note)]
    ]
  };
  const GRADE = [[80, 'Đầy đủ', 'var(--good)'], [50, 'Khá', 'var(--warn)'], [0, 'Còn thiếu', 'var(--bad)']];
  D.profileScore = (p, kind = 'customer') => {
    const rows = SCORE[kind] || SCORE.customer, max = rows.reduce((a, r) => a + r[1], 0);
    const missing = rows.filter(r => { try { return !r[2](p); } catch (_) { return true; } }).map(([label, w]) => ({ label, w }));
    const score = Math.round((max - missing.reduce((a, m) => a + m.w, 0)) / max * 100);
    const [, label, c] = GRADE.find(g => score >= g[0]);
    return { score, label, c, missing };
  };
  D.profileScoreHtml = (p, kind) => {
    const x = D.profileScore(p, kind);
    return `<details class="pscore" style="--c:${x.c}"><summary><span class="ps-h"><span class="k">Điểm hồ sơ</span><b>${x.score}<small>/100</small></b><span class="ps-l">${x.label}</span></span>
      <span class="ps-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${x.score}"><i style="width:${x.score}%"></i></span></summary>
      ${x.missing.length ? `<p class="small muted">Điền thêm để tăng điểm:</p><ul class="ps-miss">${x.missing.map(m => `<li><span>${esc(m.label)}</span><b>+${m.w}</b></li>`).join('')}</ul>` : '<p class="small muted">Hồ sơ đã đủ thông tin.</p>'}</details>`;
  };

  // Bản 1.1.86 (GY_1226_861): tỉnh trên dòng khách không kèm chữ "cũ", tỉnh cũ chỉ ghi thêm khi khác tỉnh mới
  const tinhGon = c => (c.province_old && c.province_old !== c.province ? (c.province ? `${c.province} (${c.province_old})` : c.province_old) : c.province || '');

  function list(v, pc) {
    const led = () => D.calc.ledger(pc.kind);
    const cfg = pc.doc;
    const R = p => led()[p.id] || { debit: 0, credit: 0, balance: 0, aging: [0, 0, 0, 0], docs: [] };
    const docsOf = p => S[cfg.listKey].filter(d => d.partner_id === p.id && d.status !== 'huy');
    const lastOf = p => docsOf(p).reduce((m, d) => (d.order_date > m ? d.order_date : m), '');
    const debtState = p => { const b = R(p).balance; return b > 0 ? (D.agingLate(R(p)) > 0 ? 'Nợ ' + D.agingLateTxt() : 'Còn nợ trong hạn') : b < 0 ? (pc.kind === 'customer' ? 'Dư' : 'Trả trước') : 'Hết nợ'; };
    const area = p => (p.address || '').split(',').map(x => x.trim()).filter(Boolean).slice(-2, -1)[0] || 'Chưa rõ';
    v.innerHTML = `<div class="page-head"><div><h1>${pc.title}</h1><p class="sub">${pc.kind === 'customer' ? 'Khách mới cũng tự được thêm khi tạo báo giá.' : 'NCC mới cũng tự được thêm khi tạo đơn mua.'}</p></div></div><div id="lv"${pc.kind === 'customer' ? ' class="sales-list"' : ''}></div>`;
    let locKH = [];
    D.listView($('#lv', v), {
      key: pc.kind, title: pc.title,
      ...(pc.kind === 'customer' ? { quick: q => D.khGoiY(q) } : {}),
      actions: `<a class="btn primary" href="#/${pc.route}/moi">+ Tạo mới</a>`,
      rows: () => S[pc.table],
      defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      rowHref: p => `#/${pc.route}/${p.id}`,
      model: pc.kind,
      massEdit: [
        { key: 'address', label: 'Địa chỉ', type: 'text', apply: (r, x) => D.Store.saveRow(pc.table, { id: r.id, address: x }) },
        { key: 'email', label: 'Email', type: 'text', apply: (r, x) => D.Store.saveRow(pc.table, { id: r.id, email: x }) },
        { key: 'note', label: 'Ghi chú', type: 'textarea', apply: (r, x) => D.Store.saveRow(pc.table, { id: r.id, note: x }) }
      ],
      // GY_1226_1235: khách hàng không được xoá (xoá là mất sổ công nợ); nhà cung cấp vẫn như cũ
      bulk: pc.kind === 'customer' ? [] : [{ label: 'Xoá', danger: true, mgr: true, confirm: rs => [`Xoá ${rs.length} ${pc.one}?`, 'Chứng từ và phiếu thu chi cũ vẫn giữ tên đã ghi nhưng không còn gắn vào hồ sơ; sổ công nợ của hồ sơ mất theo.', 'Xoá'], run: rs => D.bulkRun(rs, p => D.Store.deleteRow(pc.table, p.id), 'Đã xoá') }],
      columns: [
        { key: 'name', label: 'Tên', get: p => p.name, render: p => `<b>${esc(p.name)}</b>`, required: true },
        { key: 'phone', label: 'Điện thoại', get: p => p.phone },
        { key: 'email', label: 'Email', get: p => p.email, optional: 'hide' },
        { key: 'address', label: 'Địa chỉ', get: p => p.address, cls: 'clip', optional: pc.kind === 'customer' ? 'hide' : undefined },
        ...(pc.kind === 'customer' ? [
          { key: 'owner', label: 'Phụ trách', get: p => D.ownerName(p), render: p => (p.salesperson_id ? esc(D.ownerName(p)) : '<span class="muted">Chưa giao</span>'), phoneAlways: true },
          // Bản 9.1: 1 ô tỉnh, chỉ ghi thêm tỉnh cũ khi khác tỉnh mới (tránh "Cần Thơ · Cần Thơ" trên thẻ điện thoại)
          { key: 'prov', label: 'Tỉnh / thành (mới)', get: p => p.province || p.province_old || '', render: p => esc(p.province || p.province_old || '') + (p.province && p.province_old && p.province_old !== p.province ? ` <span class="muted">(${esc(p.province_old)})</span>` : '') },
          { key: 'life', label: 'Vòng đời', get: p => D.LIFE[D.lifecycleOf(p)].label, render: p => D.pill(D.LIFE[D.lifecycleOf(p)].label, D.LIFE[D.lifecycleOf(p)].c) },
          { key: 'prov_old', label: 'Tỉnh cũ', get: p => p.province_old || '', optional: 'hide' },
          { key: 'code', label: 'Mã khách', get: p => p.code || '', optional: 'hide' },
          { key: 'ptype', label: 'Loại hình', get: p => D.PARTY_TYPE[p.party_type] || '', optional: 'hide' },
          { key: 'grp', label: 'Nhóm khách', get: p => p.cust_group || '', optional: 'hide' },
          { key: 'src', label: 'Nguồn khách', get: p => p.source || '', optional: 'hide' },
          { key: 'contact', label: 'Người liên hệ', get: p => [p.contact_name, p.contact_phone].filter(Boolean).join(' · '), optional: 'hide' },
          { key: 'web', label: 'Website', get: p => p.website || '', optional: 'hide' },
          { key: 'social', label: 'TikTok, Facebook, YouTube', get: p => [p.tiktok, p.facebook, p.youtube].filter(Boolean).join(' · '), optional: 'hide', cls: 'clip' },
          { key: 'ward', label: 'Phường / xã', get: p => p.ward || '', optional: 'hide' },
          { key: 'bill_name', label: 'Tên xuất hoá đơn', get: p => p.bill_name || '', optional: 'hide', cls: 'clip' },
          { key: 'bill_addr', label: 'Địa chỉ xuất hoá đơn', get: p => p.bill_address || '', optional: 'hide', cls: 'clip' },
          { key: 'bill_email', label: 'Email nhận hoá đơn', get: p => p.bill_email || '', optional: 'hide' },
          { key: 'ship', label: 'Địa chỉ giao hàng', get: p => D.custShipText(p), optional: 'hide', cls: 'clip' },
          { key: 'chanh', label: 'Chành xe', get: p => p.chanh_name || '', optional: 'hide' },
          { key: 'chanh_info', label: 'SĐT, địa chỉ chành', get: p => [p.chanh_phone, p.chanh_address].filter(Boolean).join(' · '), optional: 'hide', cls: 'clip' },
          { key: 'goal', label: 'Mục tiêu năm', get: p => D.custYearGoal(p.id), align: 'r', fmt: x => (x == null ? '' : money(x)), optional: 'hide' },
          { key: 'days', label: 'Hạn nợ (ngày)', get: p => (p.debt_days != null && p.debt_days !== '' ? Number(p.debt_days) : null), align: 'r', fmt: x => (x == null ? '' : num(x)), optional: 'hide' },
          { key: 'limit', label: 'Hạn mức tiền nợ', get: p => (p.debt_limit != null ? Number(p.debt_limit) : null), align: 'r', fmt: x => (x == null ? "" : money(x)), optional: 'hide' },
          { key: 'days', label: 'Số ngày được nợ', get: p => (p.debt_days != null ? Number(p.debt_days) : null), align: 'r', fmt: x => (x == null ? '' : num(x)), optional: 'hide' },
          { key: 'bank', label: 'Tài khoản ngân hàng', get: p => [p.bank_account, p.bank_name].filter(Boolean).join(' · '), optional: 'hide' },
          { key: 'loc', label: 'Vị trí cửa hàng', get: p => (p.lat != null ? 'Đã ghim' : ''), optional: 'hide' },
          { key: 'pl', label: 'Bảng giá', get: p => D.pricelistOf(p.id)?.name || '', optional: 'hide' },
          { key: 'tax', label: 'Mã số thuế', get: p => p.tax_code || '', optional: 'hide' },
          { key: 'created', label: 'Ngày tạo', get: p => String(p.created_at || '').slice(0, 10), fmt: fmtDate, optional: 'hide' }] : []),
        ...(pc.kind === 'supplier' ? [{ key: 'tax', label: 'Mã số thuế', get: p => p.tax_code },
          { key: 'life', label: 'Vòng đời', get: p => D.SUP_LIFE[D.supLifeOf(p)].label, render: p => D.pill(D.SUP_LIFE[D.supLifeOf(p)].label, D.SUP_LIFE[D.supLifeOf(p)].c) }] : []),
        { key: 'pscore', label: 'Điểm hồ sơ', phoneHide: pc.kind === 'customer', get: p => D.profileScore(p, pc.kind).score, align: 'r', render: p => { const x = D.profileScore(p, pc.kind); return `<b style="color:${x.c}" title="${esc(x.label)}">${x.score}</b>`; } },
        // Bản 1.1.26 (GY-1226-511): khách không có số điện thoại thì cột này bị đẩy lên thẻ thành con số "1" khó hiểu, nên thẻ điện thoại bỏ qua
        { key: 'docs', label: 'Số chứng từ', phoneHide: pc.kind === 'customer', get: p => docsOf(p).length, align: 'r', fmt: num },
        { key: 'last', label: 'Giao dịch gần nhất', get: lastOf, fmt: fmtDate },
        { key: 'debit', label: pc.buyLabel, get: p => R(p).debit, align: 'r', sum: true },
        { key: 'credit', label: pc.kind === 'customer' ? 'Đã thu' : 'Đã trả', get: p => R(p).credit, align: 'r', sum: true, optional: 'hide' },
        { key: 'balance', label: 'Công nợ', get: p => R(p).balance, align: 'r', sum: true, metaSum: true, render: p => { const b = R(p).balance; return b > 0 ? `<b class="owe">${money(b)}</b>` : b < 0 ? `<span class="pos">${pc.kind === 'customer' ? 'Dư' : 'trả trước'} ${money(-b)}</span>` : '<span class="muted">0 ₫</span>'; } },
        { key: 'note', label: 'Ghi chú', get: p => p.note, optional: 'hide', cls: 'clip' },
        { key: 'by', label: 'Người tạo', get: p => D.nameOf(p.created_by), optional: 'hide' }
      ],
      // Thẻ điện thoại: số bên phải là công nợ (có nhãn), không phải tổng mua
      phoneAmt: 'balance', phoneAmtNoLabel: true,
      ...(pc.kind === 'customer' ? {
        phoneMeta: p => [p.province, p.province_old && p.province_old !== p.province ? p.province_old : '', D.nhomTxt(p), p.salesperson_id ? D.ownerName(p) : 'Chưa giao'].filter(Boolean).map(esc),
        phoneLine: p => { const g = D.custYearGoal(p.id), tr = x => num(Math.round(Number(x) / 1e5) / 10) + 'tr';
        const no = '<span class="muted" title="chưa đặt">-</span>';
        const ps = D.profileScore(p, 'customer');
        // Bản 1.1.26 (GY-1226-512): viết tắt cho gọn một dòng, rê chuột / giữ lâu xem tên đầy đủ
        return [`<span title="Điểm hồ sơ">HS <b style="color:${ps.c}">${ps.score}Đ</b></span>`, `<span title="Mục tiêu năm">MT năm: <b>${g ? tr(g) : no}</b></span>`, `<span title="Hạn mức công nợ">HM <b>${p.debt_limit ? tr(p.debt_limit) : no}</b></span>`, `<span title="Hạn nợ (số ngày)">HN <b>${p.debt_days != null && p.debt_days !== '' ? num(p.debt_days) + 'N' : no}</b></span>`].join(' · '); } } : {}),
      staff: { of: p => p.salesperson_id, group: pc.kind === 'customer' ? 'Nhân viên phụ trách' : 'Người phụ trách' },
      searchFields: [{ key: 'name', label: 'Tên', get: p => p.name }, { key: 'phone', label: 'Điện thoại', get: p => [p.phone, p.contact_phone, p.ship_phone].filter(Boolean) },
        ...(pc.kind === 'customer' ? [{ key: 'code', label: 'Mã khách', get: p => p.code || '' }, { key: 'prov', label: 'Tỉnh (mới hoặc cũ)', get: p => [p.province, p.province_old].filter(Boolean) }, { key: 'contact', label: 'Người liên hệ', get: p => p.contact_name || '' }, { key: 'chanh', label: 'Chành xe', get: p => p.chanh_name || '' }] : []),
        { key: 'address', label: 'Địa chỉ', get: p => [p.address, p.ward, p.ship_address, p.bill_address].filter(Boolean) }, { key: 'tax', label: 'Mã số thuế', get: p => p.tax_code }, { key: 'note', label: 'Ghi chú', get: p => p.note }],
      // Bản 1.1.80 (GY_1226_779): bấm số khách ở Tổng quan thì mở đúng danh sách theo vòng đời
      init: st => { const m = location.hash.match(/[?&]vd=([a-z_]+)/); if (m && pc.kind === 'customer') { st.filters = ['vd:' + m[1]]; st.facets = []; } },
      filters: (locKH = [
        ...(pc.kind === 'customer' ? Object.entries(D.LIFE).map(([k, x]) => ({ key: 'vd:' + k, group: 'Vòng đời', label: x.label, fn: p => D.lifecycleOf(p) === k })) : []),
        { key: 'debt', group: 'Công nợ', label: pc.kind === 'customer' ? 'Còn nợ' : 'Mình còn nợ', fn: p => R(p).balance > 0 },
        { key: 'over', group: 'Công nợ', get label() { return 'Nợ ' + D.agingLateTxt(); }, fn: p => D.agingLate(R(p)) > 0 },
        { key: 'pre', group: 'Công nợ', label: pc.kind === 'customer' ? 'Dư' : 'Trả trước', fn: p => R(p).balance < 0 },
        { key: 'act', group: 'Giao dịch', label: 'Có giao dịch', fn: p => docsOf(p).length > 0 },
        { key: 'none', group: 'Giao dịch', label: 'Chưa giao dịch', fn: p => !docsOf(p).length },
        { key: 'recent', group: 'Gần đây', label: 'Mua trong 30 ngày', fn: p => lastOf(p) && D.daysSince(lastOf(p)) < 30 },
        { key: 'nomst', group: 'Hồ sơ', label: 'Chưa có mã số thuế', fn: p => !String(p.tax_code || '').trim() },
        { key: 'ps:du', group: 'Hồ sơ', label: 'Điểm hồ sơ từ 80 (đầy đủ)', fn: p => D.profileScore(p, pc.kind).score >= 80 },
        { key: 'ps:thieu', group: 'Hồ sơ', label: 'Điểm hồ sơ dưới 50 (còn thiếu)', fn: p => D.profileScore(p, pc.kind).score < 50 },
        ...(pc.kind === 'customer' ? [{ key: 'own:me', group: 'Phụ trách', label: 'Khách tôi phụ trách', fn: p => p.salesperson_id === S.me.id },
          { key: 'own:none', group: 'Phụ trách', label: 'Chưa giao nhân viên', fn: p => !p.salesperson_id },
          { key: 'loc:none', group: 'Phụ trách', label: 'Chưa ghim vị trí cửa hàng', fn: p => p.lat == null },
          ...S.profiles.filter(x => S.customers.some(c => c.salesperson_id === x.id)).map(x => ({ key: 'own:' + x.id, group: 'Phụ trách', label: x.full_name, fn: p => p.salesperson_id === x.id })),
          { key: 'hs:nophone', group: 'Hồ sơ', label: 'Chưa có điện thoại', fn: p => !String(p.phone || '').trim() },
          { key: 'hs:noaddr', group: 'Hồ sơ', label: 'Chưa có địa chỉ', fn: p => !String(p.address || '').trim() },
          { key: 'hs:nocode', group: 'Hồ sơ', label: 'Chưa có mã khách', fn: p => !String(p.code || '').trim() },
          { key: 'hs:noprov', group: 'Hồ sơ', label: 'Chưa có tỉnh', fn: p => !String(p.province || '').trim() },
          { key: 'gh:chanh', group: 'Giao hàng', label: 'Gửi qua chành xe', fn: p => !!String(p.chanh_name || '').trim() },
          { key: 'gh:nochanh', group: 'Giao hàng', label: 'Chưa có chành xe', fn: p => !String(p.chanh_name || '').trim() },
          { key: 'gh:ship', group: 'Giao hàng', label: 'Có địa chỉ giao hàng riêng', fn: p => !!String(p.ship_address || '').trim() },
          { key: 'hd:bill', group: 'Hoá đơn', label: 'Có thông tin xuất hoá đơn', fn: p => !!String(p.bill_name || p.bill_address || '').trim() },
          { key: 'hd:nobill', group: 'Hoá đơn', label: 'Chưa có email nhận hoá đơn', fn: p => !String(p.bill_email || p.email || '').trim() },
          { key: 'cn:limit', group: 'Công nợ', label: 'Vượt hạn mức nợ', fn: p => p.debt_limit != null && Number(p.debt_limit) > 0 && R(p).balance > Number(p.debt_limit) },
          { key: 'cn:nolimit', group: 'Công nợ', label: 'Chưa đặt hạn mức nợ', fn: p => p.debt_limit == null || !Number(p.debt_limit) },
          ...Object.entries(D.PARTY_TYPE).map(([k, t]) => ({ key: 'lh:' + k, group: 'Loại hình', label: t, fn: p => (p.party_type || 'ho_kinh_doanh') === k })),
          ...uniq(S.customers, 'cust_group').map(g => ({ key: 'nk:' + g, group: 'Nhóm khách', label: g, fn: p => p.cust_group === g })),
          ...uniq(S.customers, 'source').map(g => ({ key: 'ng:' + g, group: 'Nguồn khách', label: g, fn: p => p.source === g })),
          ...uniq(S.customers, 'province').map(g => ({ key: 'tm:' + g, group: 'Tỉnh mới', label: g, fn: p => p.province === g })),
          ...uniq(S.customers, 'province_old').map(g => ({ key: 'tc:' + g, group: 'Tỉnh cũ', label: g, fn: p => p.province_old === g })),
          ...D.dateFilters(p => String(p.created_at || '').slice(0, 10), 'Ngày tạo').map(f => ({ ...f, key: 'tao:' + f.key })),
          ...D.dateFilters(lastOf, 'Mua gần nhất').map(f => ({ ...f, key: 'mua:' + f.key }))] : []),
        ...(pc.kind === 'customer' ? Object.entries(D.LIFE).map(([k, x]) => ({ key: 'lf:' + k, group: 'Vòng đời', label: x.label, fn: p => D.lifecycleOf(p) === k }))
          : Object.entries(D.SUP_LIFE).map(([k, x]) => ({ key: 'lf:' + k, group: 'Vòng đời', label: x.label, fn: p => D.supLifeOf(p) === k }))),
        ...(pc.kind === 'customer' ? [{ key: 'mua60', group: 'Gần đây', label: 'Hơn 60 ngày chưa mua', fn: p => !!lastOf(p) && D.daysSince(lastOf(p)) > 60 },
          ...(D.coDonVi() ? Object.keys(D.DON_VI).map(k => ({ key: 'dv:' + k, group: 'Công ty', label: k, fn: p => p.don_vi === k })) : [])] : [])
      ]),
      ...(pc.kind === 'customer' ? {
        card: p => { const lf = D.LIFE[D.lifecycleOf(p)], s = D.custStats(p), meta = [tinhGon(p), D.nhomTxt(p), D.ownerName(p)].filter(Boolean).map(esc).join(' <b>·</b> '); return `<div class="ct-card"><span class="avatar ct-av" style="background:${lf.c}">${esc(D.initials(p.name))}</span><div class="ct-b"><b class="ct-n">${esc(p.name)}</b>${meta ? `<span class="small ct-meta">${meta}</span>` : ''}<span class="ct-tags">${D.pill(lf.label, lf.c)}${R(p).balance > 0 ? D.pill('Còn nợ ' + D.short(R(p).balance), 'var(--bad)') : ''}</span><span class="small ct-foot">${s.n ? `${num(s.n)} đơn · ${D.short(s.revenue)} · mua ${num(s.since)} ngày trước` : 'Chưa mua'}</span></div></div>`; },
        massEdit: [
          { key: 'province', label: 'Tỉnh / thành', type: 'text', apply: (r, x) => D.Store.saveRow('customers', { id: r.id, province: x }) },
          { key: 'pricelist', label: 'Bảng giá', type: 'select', mgr: true, options: () => [['', 'Mặc định'], ...S.pricelists.filter(x => x.active !== false).map(x => [x.id, x.name])], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, pricelist_id: x ? Number(x) : null }) },
          { key: 'owner', label: 'Nhân viên phụ trách', type: 'select', mgr: true, options: () => [['', 'Chưa giao'], ...D.ownerOptions()], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, salesperson_id: x || null }) },
          { key: 'province_old', label: 'Tỉnh cũ (tự đổi tỉnh mới)', type: 'select', options: () => [['', 'Bỏ trống'], ...D.TINH_CU.map(x => [x, `${x} → ${D.tinhMoiCua(x)}`])], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, province_old: x, ...(x ? {} : { province: r.province }) }) },
          { key: 'province_new', label: 'Tỉnh / thành (mới)', type: 'select', options: () => [['', 'Bỏ trống'], ...D.TINH_MOI.map(x => [x, x])], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, province: x, province_old: D.tinhCuCua(x).includes(r.province_old) ? r.province_old : '' }) },
          { key: 'party_type', label: 'Loại hình', type: 'select', options: () => Object.entries(D.PARTY_TYPE), apply: (r, x) => D.Store.saveRow('customers', { id: r.id, party_type: x }) },
          { key: 'cust_group', label: 'Nhóm khách', type: 'select', options: () => [['', 'Bỏ trống'], ...uniq(S.customers, 'cust_group', D.CUST_GROUPS).map(x => [x, x])], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, cust_group: x }) },
          { key: 'source', label: 'Nguồn khách', type: 'select', options: () => [['', 'Bỏ trống'], ...uniq(S.customers, 'source', D.CUST_SOURCES).map(x => [x, x])], apply: (r, x) => D.Store.saveRow('customers', { id: r.id, source: x }) },
          ...(D.coDonVi() ? [{ key: 'don_vi', label: 'Đơn vị', type: 'select', options: () => donViGon('Bỏ trống'), apply: (r, x) => D.Store.saveRow('customers', { id: r.id, don_vi: x || null }) }] : []),
          { key: 'chanh_name', label: 'Chành xe', type: 'text', apply: (r, x) => D.Store.saveRow('customers', { id: r.id, chanh_name: x }) },
          ...(D.suaHanMuc() ? [{ key: 'debt_limit', label: 'Hạn mức tiền nợ', type: 'money', mgr: true, apply: (r, x) => D.Store.saveRow('customers', { id: r.id, debt_limit: Number(x) > 0 ? Number(x) : null }) }] : []),
          { key: 'debt_days', label: 'Số ngày được nợ', type: 'number', mgr: true, apply: (r, x) => D.Store.saveRow('customers', { id: r.id, debt_days: x === '' || x == null ? null : Math.round(Number(String(x).replace(',', '.'))) }) }
        ]
      } : {}),
      groupBys: [...(pc.kind === 'customer' ? [{ key: 'owner', label: 'Nhân viên phụ trách', get: p => D.ownerName(p) || 'Chưa giao' }, { key: 'life', label: 'Vòng đời', get: p => D.LIFE[D.lifecycleOf(p)].label, sortKey: p => Object.keys(D.LIFE).indexOf(D.lifecycleOf(p)) }, { key: 'prov', label: 'Tỉnh / thành (mới)', get: p => p.province || 'Chưa rõ' }, { key: 'prov_old', label: 'Tỉnh cũ', get: p => p.province_old || 'Chưa rõ' },
            { key: 'ward', label: 'Phường / xã', get: p => (p.ward ? `${p.ward}${p.province ? ', ' + p.province : ''}` : 'Chưa rõ') },
            { key: 'ptype', label: 'Loại hình', get: p => D.PARTY_TYPE[p.party_type || 'ho_kinh_doanh'] || 'Hộ kinh doanh' }, { key: 'grp', label: 'Nhóm khách', get: p => p.cust_group || 'Chưa phân nhóm' },
            { key: 'src', label: 'Nguồn khách', get: p => p.source || 'Chưa rõ nguồn' }, { key: 'chanh', label: 'Chành xe', get: p => p.chanh_name || 'Không qua chành' },
            ...(D.coDonVi() ? [{ key: 'don_vi', label: 'Đơn vị', get: p => p.don_vi || 'Chưa chọn đơn vị' }] : []),
            { key: 'pl', label: 'Bảng giá', get: p => D.pricelistOf(p.id)?.name || 'Không có' },
            { key: 'limit', label: 'Hạn mức tiền nợ', get: p => (p.debt_limit == null || !Number(p.debt_limit) ? 'Chưa đặt hạn mức' : R(p).balance > Number(p.debt_limit) ? 'Vượt hạn mức' : 'Trong hạn mức') },
            { key: 'loc', label: 'Vị trí cửa hàng', get: p => (p.lat != null ? 'Đã ghim' : 'Chưa ghim') },
            ...D.dateGroups('tao', 'Ngày tạo', p => String(p.created_at || '').slice(0, 10)), ...D.dateGroups('mua', 'Mua gần nhất', lastOf)]
          : [{ key: 'life', label: 'Vòng đời', get: p => D.SUP_LIFE[D.supLifeOf(p)].label, sortKey: p => Object.keys(D.SUP_LIFE).indexOf(D.supLifeOf(p)) }]),
        { key: 'debt', label: 'Tình trạng công nợ', get: debtState }, { key: 'area', label: 'Khu vực', get: area }, { key: 'by', label: 'Người tạo', get: p => D.nameOf(p.created_by) }],
      pivotRow: 'area', pivotMeasure: 'debit'
    });
    if (pc.kind === 'customer') D.khDau?.(v, { loc: () => locKhach(locKH, p => ({ no: R(p).balance, mua: R(p).debit, don: docsOf(p).length })) });
  }

  // GY_1226_1037: bộ lọc khách một chạm; chọn tới đâu thấy số khách, công nợ, doanh số tới đó
  function locKhach(ds, so) {
    const st = D.filter('lv-customer', {}), chon = new Set(st.filters || []);
    let sap = st.sort ? `${st.sort.key}:${st.sort.dir}` : '';
    const co = k => ds.find(f => f.key === k);
    const tinh = S.customers.reduce((m, c) => (c.province ? m.set(c.province, (m.get(c.province) || 0) + 1) : m), new Map());
    const NHOM = [
      ['Công ty', ds.filter(f => f.key.startsWith('dv:')).map(f => f.key)],
      ['Công nợ', ['debt', 'over', 'cn:limit']],
      ['Lần mua', ['recent', 'mua60', 'none']],
      ['Tình trạng khách', ds.filter(f => f.key.startsWith('vd:')).map(f => f.key)],
      ['Người phụ trách', D.isMgr() ? ds.filter(f => f.key.startsWith('own:')).map(f => f.key) : []],
      ['Nhóm khách', ds.filter(f => f.key.startsWith('nk:')).map(f => f.key)],
      ['Tỉnh', [...tinh].sort((a, b) => b[1] - a[1]).map(([t]) => 'tm:' + t).filter(co)]
    ].map(([t, ks]) => [t, ks.filter(co)]).filter(x => x[1].length);
    const SAP = [['', 'Tên A đến Z'], ['balance:desc', 'Nợ nhiều trước'], ['debit:desc', 'Mua nhiều trước'], ['last:desc', 'Mới mua trước'], ['last:asc', 'Lâu chưa mua trước']];
    const nut = (k, t, on, loai) => `<button type="button" data-${loai}="${esc(k)}" aria-pressed="${on}">${esc(t)}</button>`;
    const loc = () => {
      const g = {};
      chon.forEach(k => { const f = co(k); if (f) (g[f.group || k] ||= []).push(f); });
      return Object.values(g).reduce((rows, fs) => rows.filter(r => fs.some(f => f.fn(r))), S.customers);
    };
    D.sheet({
      title: 'Lọc khách', submit: 'Xem danh sách',
      body: `<div class="lk-tong" aria-live="polite"></div>
        ${NHOM.map(([t, ks]) => `<div class="lk-nhom"><span>${t}</span><div>${ks.map(k => nut(k, co(k).label, chon.has(k), 'lk')).join('')}</div></div>`).join('')}
        <div class="lk-nhom"><span>Sắp xếp</span><div>${SAP.map(([k, t]) => nut(k, t, sap === k, 'ls')).join('')}</div></div>
        <button type="button" class="linkbtn lk-xoa">Bỏ hết lựa chọn</button>`,
      onOpen: f => {
        const tong = () => {
          const rs = loc(), c = rs.reduce((a, p) => { const x = so(p); a.no += Math.max(0, x.no); a.mua += x.mua; a.don += x.don; return a; }, { no: 0, mua: 0, don: 0 });
          $('.lk-tong', f).innerHTML = [['Khách', num(rs.length)], ['Công nợ', D.short(c.no)], ['Doanh số', D.short(c.mua)], ['Đơn', num(c.don)]].map(([t, x]) => `<div><b class="num">${x}</b><span>${t}</span></div>`).join('');
        };
        $$('[data-lk]', f).forEach(b => { b.onclick = () => { const k = b.dataset.lk; chon.has(k) ? chon.delete(k) : chon.add(k); b.setAttribute('aria-pressed', String(chon.has(k))); tong(); }; });
        $$('[data-ls]', f).forEach(b => { b.onclick = () => { sap = b.dataset.ls; $$('[data-ls]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); }; });
        $('.lk-xoa', f).onclick = () => { chon.clear(); sap = ''; $$('[data-lk]', f).forEach(x => x.setAttribute('aria-pressed', 'false')); $$('[data-ls]', f).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ls === ''))); tong(); };
        tong();
      },
      onSubmit: async () => {
        const [key, dir] = sap.split(':');
        st.filters = [...chon]; st.sort = key ? { key, dir } : null; st.off = 0;
        $('#modal').innerHTML = ''; D.route();
        return true;
      }
    });
  }

  // Sổ công nợ 1 đối tác (như Sổ chi tiết công nợ của Odoo): chọn kỳ, đầu kỳ, tăng nợ, giảm nợ, cuối kỳ;
  // xem theo thời gian (cộng dồn) hoặc theo từng đơn (đơn nào đã trả đủ, đơn nào còn nợ)
  function ledgerTab(el, pc, cfg, entries) {
    const cus = pc.kind === 'customer';
    const L = { doc: cus ? 'Đơn bán' : 'Đơn mua', pay: cus ? 'Phiếu thu' : 'Phiếu chi', paid: cus ? 'Đã thu' : 'Đã trả', inc: cus ? 'Khách mua' : 'Mua của NCC', dec: cus ? 'Khách trả' : 'Mình trả', owe: cus ? 'Khách còn nợ' : 'Mình còn nợ', pre: cus ? 'Dư' : 'Mình trả trước' };
    const f = D.filter('pledger', { view: 'time', per: 'all' });
    const today = D.today(), y = today.slice(0, 4), mo = today.slice(0, 7);
    const prevM = (() => { const d = new Date(+y, +today.slice(5, 7) - 2, 1); return D.ymd(d).slice(0, 7); })();
    const PER = {
      all: ['Tất cả', '', ''], m: ['Tháng này', mo + '-01', today], pm: ['Tháng trước', prevM + '-01', prevM + '-31'],
      ...Object.fromEntries([2, 3, 4].map(i => { const a = new Date(+y, +today.slice(5, 7) - 1 - i, 1), z = new Date(+y, +today.slice(5, 7) - i, 0); return ['m' + i, [`Tháng ${a.getMonth() + 1}/${a.getFullYear()}`, D.ymd(a), D.ymd(z)]]; })),
      d90: ['90 ngày qua', D.ymd(new Date(Date.now() - 89 * 864e5)), today], y: ['Năm nay', y + '-01-01', today],
      // Bản 9.6: xem nợ từ ngày A đến ngày B
      tu: ['Chọn từ ngày đến ngày', f.from || mo + '-01', f.to || today]
    };
    const [, from, to] = PER[f.per] || PER.all;
    const inP = e => (!from || e.date >= from) && (!to || e.date <= to);
    const before = from ? entries.filter(e => e.date < from) : [];
    const open = sum(before, 'debit') - sum(before, 'credit');
    const rows = entries.filter(inP);
    const inc = sum(rows, 'debit'), dec = sum(rows, 'credit'), close = open + inc - dec;
    const balTxt = b => (b > 0 ? money(b) : b < 0 ? `<span class="pos">${cus ? L.pre : L.pre.toLowerCase()} ${money(-b)}</span>` : '<span class="muted">0 ₫ · hết nợ</span>');
    // Điện thoại: nhãn nằm trên số (Còn nợ / Dư / Hết nợ), số không lặp chữ
    const balCell = (b, pos = 'Còn nợ') => `<span class="lg-dk">${balTxt(b)}</span><span class="lg-mb" data-l="${b > 0 ? pos : b < 0 ? L.pre : 'Hết nợ'}">${b > 0 ? money(b) : b < 0 ? `<span class="pos">${money(-b)}</span>` : '0 ₫'}</span>`;
    const items = d => { const t = d.items.map(i => `${i.product_name} ×${num(i.qty)}`); return t.slice(0, 3).join(', ') + (t.length > 3 ? ` và ${t.length - 3} sản phẩm khác` : ''); };
    const payText = e => `${e.doc ? `${cus ? 'Thu' : 'Trả'} cho ${esc(e.doc.code)}` : 'Chưa gắn đơn, tự trừ vào đơn cũ nhất'} · ${esc(D.METHOD[e.x.method] || '')}${e.x.note ? ' · ' + esc(e.x.note) : ''}`;
    // Bản 1.1.86 (GY_1226_866, 867): Kỳ và Cách xem gom vào 1 nút phễu, bên cạnh ghi đang chọn gì
    const VIEWS = [['time', 'Theo thời gian'], ['doc', 'Theo từng đơn']];
    const view = f.view === 'doc' ? 'doc' : 'time';
    const ngan = d => fmtDate(d).slice(0, 5) + (String(from).slice(0, 4) === String(to).slice(0, 4) ? '' : '/' + String(d).slice(2, 4));
    const ctl = `<div class="lg-ctl">
        <div class="lg-hang"><div class="seg lg-xem" role="group" aria-label="Cách xem">${VIEWS.map(([k, t]) => `<button type="button" data-lxem="${k}" aria-pressed="${view === k}">${k === 'time' ? 'Thời gian' : 'Từng đơn'}</button>`).join('')}</div><button type="button" class="btn sm lg-pheu" data-lpheu aria-label="Lọc kỳ"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14l-5.5 6.5V16l-3 1.5v-7z" fill="currentColor"/></svg><span>${f.per === 'tu' ? `${ngan(from)} - ${ngan(to)}` : (f.per || 'all') === 'all' ? 'Tất cả' : PER[f.per]?.[0] || 'Tất cả'}</span></button></div>
        ${cus ? `<div class="lg-print"><button type="button" class="btn sm" data-lpm="toa">TOA HÀNG</button><button type="button" class="btn sm" data-lpm="dc">ĐỐI CHIẾU CN</button></div>` : '<button type="button" class="btn sm" data-lprint>Xem bản in, xuất PDF</button>'}
      </div>
      <div class="lg-kpi">
        <div><span class="k">Đầu kỳ</span><b>${from ? balTxt(open) : '<span class="muted">-</span>'}</b></div>
        <div><span class="k">Tăng nợ</span><b>${money(inc)}</b></div>
        <div><span class="k">Giảm nợ</span><b>${money(dec)}</b></div>
        <div class="${close > 0 ? 'is-owe lg-conlai' : ''}"><span class="k">Còn lại</span><b>${close > 0 ? money(close) : close < 0 ? money(-close) : '0 ₫'}</b><small class="muted">${close > 0 ? L.owe : close < 0 ? L.pre : 'Hết nợ'}</small></div>
      </div>`;
    let body = '';
    if (f.view === 'doc') {
      // Theo từng đơn: giá trị, đã trả (phiếu gắn đơn), còn nợ; phiếu chưa gắn đơn để riêng
      const docs = entries.filter(e => e.kind === 'doc' && inP(e));
      const counted = d => cfg.counted.includes(d.status);
      const paysOf = d => entries.filter(e => e.kind === 'pay' && e.doc && e.doc.id === d.id);
      // Phiếu không gắn đơn, hoặc gắn đơn chưa ghi nợ (báo giá, đã huỷ): tiền vẫn trừ vào tổng nợ nên phải hiện riêng
      const free = entries.filter(e => e.kind === 'pay' && (!e.doc || !counted(e.doc)) && inP(e));
      const why = x => (!x.doc ? (x.refund ? (cus ? 'hoàn từ số dư' : 'hoàn từ số trả trước') : 'chưa gắn đơn') : x.doc.status === 'huy' ? `đơn ${esc(x.doc.code)} đã huỷ, chưa hoàn tiền` : `đơn ${esc(x.doc.code)} chưa ghi nợ (${esc(cfg.STATUS[x.doc.status]?.label || '')})`);
      body = docs.length || free.length ? `<div class="tbl-scroll"><table class="lines ledger lg-doc"><thead><tr><th>Ngày</th><th>Chứng từ</th><th>Nội dung</th><th class="r">Giá trị</th><th class="r">${L.paid}</th><th class="r">Còn nợ</th></tr></thead><tbody>
        ${docs.slice().reverse().map(e => { const ps = paysOf(e.d), paid = D.calc.docPaid(cfg.type, e.d.id), left = e.debit - paid;
          return `<tr class="lg-d"><td class="num">${fmtDate(e.date)}</td><td><a href="${e.href}">${esc(e.code)}</a></td><td>${esc(items(e.d))}</td><td class="r">${money(e.debit)}</td><td class="r">${paid ? money(paid) : ''}</td>
            <td class="r">${left > 0 ? `<b class="owe">${money(left)}</b><small class="muted">${num(D.daysSince(e.date))} ngày</small>` : left < 0 ? `<span class="pos">thừa ${money(-left)}</span>` : D.pill(cus ? 'Đã thu đủ' : 'Đã trả đủ', 'var(--good)')}</td></tr>
            ${ps.map(x => `<tr class="lg-p"><td class="num">${fmtDate(x.date)}</td><td>${esc(x.code)}</td><td>${x.refund ? 'Hoàn tiền' : L.pay} · ${esc(D.METHOD[x.x.method] || '')}${x.x.note ? ' · ' + esc(x.x.note) : ''}</td><td></td><td class="r">${x.refund ? '-' + money(x.debit) : money(x.credit)}</td><td></td></tr>`).join('')}
            ${paid - sum(ps, 'credit') + sum(ps, 'debit') > 0.5 ? `<tr class="lg-p"><td></td><td></td><td>Trừ từ tiền ${cus ? 'khách trả' : 'trả NCC'} chưa gắn đơn (tự trừ vào đơn cũ nhất)</td><td></td><td class="r">${money(paid - sum(ps, 'credit') + sum(ps, 'debit'))}</td><td></td></tr>` : ''}`; }).join('')}
        ${free.length ? `<tr class="lg-d"><td colspan="3"><b>${cus ? 'Tiền khách trả chưa trừ vào đơn nào' : 'Tiền trả NCC chưa trừ vào đơn nào'}</b> <span class="muted">(tự trừ vào các đơn cũ nhất còn nợ, phần đã trừ hiện ở từng đơn bên trên)</span></td><td></td><td class="r">${money(sum(free, 'credit') - sum(free, 'debit'))}</td><td></td></tr>
          ${free.map(x => `<tr class="lg-p"><td class="num">${fmtDate(x.date)}</td><td>${esc(x.code)}</td><td>${x.refund ? 'Hoàn tiền' : L.pay} · ${why(x)} · ${esc(D.METHOD[x.x.method] || '')}${x.x.note ? ' · ' + esc(x.x.note) : ''}</td><td></td><td class="r">${x.refund ? '-' + money(x.debit) : money(x.credit)}</td><td></td></tr>`).join('')}` : ''}
        </tbody></table></div>` : D.empty('Không có đơn trong kỳ này');
    } else {
      let run = open;
      const lines = rows.map(e => { run += e.debit - e.credit; return `<tr class="${e.kind === 'pay' ? 'lg-pay' : ''}"><td class="num">${fmtDate(e.date)}</td>
        <td>${D.pill(e.kind === 'doc' ? L.doc : e.refund ? 'Hoàn tiền' : L.pay, e.kind === 'doc' ? 'var(--indigo)' : e.refund ? 'var(--orange)' : 'var(--good)')}</td>
        <td>${e.kind === 'doc' ? `<a href="${e.href}">${esc(e.code)}</a>` : e.href ? `${esc(e.code)}` : esc(e.code)}</td>
        <td><span class="lg-c">${e.kind === 'doc' ? esc(items(e.d)) : e.refund ? `${cus ? 'Hoàn tiền cho khách' : 'NCC hoàn tiền'}${e.doc ? ` của <a href="${e.href}">${esc(e.doc.code)}</a>` : ''} · ${esc(D.METHOD[e.x.method] || '')}${e.x.note ? ' · ' + esc(e.x.note) : ''}` : e.doc ? `${cus ? 'Thu' : 'Trả'} cho <a href="${e.href}">${esc(e.doc.code)}</a>${e.doc.status === 'huy' ? ' <span class="owe">(đơn đã huỷ, chưa hoàn tiền)</span>' : !cfg.counted.includes(e.doc.status) ? ` <span class="muted">(${esc(cfg.STATUS[e.doc.status]?.label || '')}, chưa ghi nợ)</span>` : ''} · ${esc(D.METHOD[e.x.method] || '')}${e.x.note ? ' · ' + esc(e.x.note) : ''}` : payText(e)}</span></td>
        <td class="r">${e.debit ? money(e.debit) : ''}</td><td class="r">${e.credit ? money(e.credit) : ''}</td><td class="r"><b>${balCell(run)}</b></td></tr>`; }).join('');
      body = rows.length || from ? `<div class="tbl-scroll"><table class="lines ledger lg-time"><thead><tr><th>Ngày</th><th>Loại</th><th>Chứng từ</th><th>Nội dung</th><th class="r">Tăng nợ</th><th class="r">Giảm nợ</th><th class="r">Còn nợ</th></tr></thead><tbody>
          ${from ? `<tr class="lg-open"><td class="num">${fmtDate(from)}</td><td colspan="5"><b>Số dư đầu kỳ</b></td><td class="r"><b>${balTxt(open)}</b></td></tr>` : ''}
          ${lines || '<tr><td colspan="7" class="muted">Không có phát sinh trong kỳ.</td></tr>'}
          <tr class="lg-sum"><td colspan="4"><b>Cộng ${from ? 'kỳ này' : 'tất cả'}</b></td><td class="r"><b>${money(inc)}</b></td><td class="r"><b>${money(dec)}</b></td><td class="r"><b>${balCell(close, 'Tổng nợ còn lại')}</b></td></tr>
        </tbody></table></div>` : D.empty('Chưa phát sinh công nợ');
    }
    el.innerHTML = ctl + body + `<p class="small lg-note">Tăng nợ khi ${cus ? 'đơn bán được xác nhận' : 'đơn mua đã nhận hàng'}, không tính báo giá và đơn huỷ. Giảm nợ khi có ${L.pay.toLowerCase()}. Cột Còn nợ là số ${cus ? 'khách' : 'mình'} còn nợ ngay sau dòng đó.</p>`;
    $$('[data-lxem]', el).forEach(b => { b.onclick = () => { f.view = b.dataset.lxem; ledgerTab(el, pc, cfg, entries); }; });
    const np = $('[data-lpheu]', el);
    if (np) np.onclick = () => moKy();
    const moKy = () => D.sheet({
      title: 'Lọc sổ công nợ', submit: 'Áp dụng',
      body: `<div class="form-grid lg-sheet">
        <label class="field wide"><span>Kỳ</span><select name="ky">${Object.entries(PER).map(([k, [t]]) => `<option value="${k}" ${k === (f.per || 'all') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field" data-khoang><span>Từ ngày</span><input type="date" name="tu" value="${esc(PER.tu[1])}"></label>
        <label class="field" data-khoang><span>Đến ngày</span><input type="date" name="den" value="${esc(PER.tu[2])}"></label>
        <div class="field wide"><span>Cách xem</span><div class="seg" role="group" aria-label="Cách xem">${VIEWS.map(([k, t]) => `<button type="button" data-lv="${k}" aria-pressed="${view === k}">${t}</button>`).join('')}</div></div>
      </div>`,
      onOpen: form => {
        const hien = () => $$('[data-khoang]', form).forEach(x => { x.hidden = form.ky.value !== 'tu'; });
        form.ky.onchange = hien; hien();
        $$('[data-lv]', form).forEach(b => { b.onclick = () => $$('[data-lv]', form).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      },
      onSubmit: async form => {
        f.per = form.ky.value;
        f.view = $('[data-lv][aria-pressed="true"]', form)?.dataset.lv || 'time';
        if (f.per === 'tu') { f.from = form.tu.value; f.to = form.den.value; if (f.from && f.to && f.from > f.to) f.to = f.from; }
        ledgerTab(el, pc, cfg, entries);
        return true;
      }
    });
    // Bản 1.1.12 (GY-1226-023): khách có 2 chế độ in: Toa hàng (đơn bán trong kỳ, chọn 1 ngày là toa hàng ngày) và Biên bản đối chiếu công nợ định kỳ
    const perTxt = () => (from && from === to ? `Ngày ${fmtDate(from)}` : from || to ? `${from ? fmtDate(from) : 'đầu'} - ${fmtDate(to || today)}` : `Đến ngày ${fmtDate(today)}`);
    const toa = () => {
      const docs = entries.filter(e => e.kind === 'doc' && inP(e)).map(e => e.d).sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)) || a.id - b.id);
      // 1.1.22 (GY-1226-039): toa ghi kỳ dạng "dd/mm/yyyy đến dd/mm/yyyy" (không chọn từ ngày thì lấy ngày đơn sớm nhất)
      const f0 = from || docs[0]?.order_date || today, t0 = to || today;
      const per = f0 === t0 ? `Ngày ${fmtDate(f0)}` : `${fmtDate(f0)} đến ${fmtDate(t0)}`;
      D.toaPreview({ partner: el._partner || {}, period: per, open: from ? open : 0, docs, paid: dec - sum(rows.filter(e => e.kind === 'pay' && e.refund), 'debit'), close });
    };
    const doiChieu = () => {
      let r0 = open;
      const plain = h => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      const prow = rows.map(e => { r0 += e.debit - e.credit; return { date: e.date, code: e.code, text: e.kind === 'doc' ? `${cus ? 'Bán hàng' : 'Mua hàng'}, ${num(e.d.items.length)} mặt hàng` : e.x ? `${e.refund ? 'Hoàn tiền' : cus ? 'Thu tiền' : 'Trả tiền'}${e.doc ? ' ' + e.doc.code : ''}${D.METHOD[e.x.method] ? ' · ' + D.METHOD[e.x.method] : ''}` : plain(payText(e)), inc: e.debit, dec: e.credit, bal: r0 }; });
      D.ledgerPreview({ cus, partner: el._partner || {}, period: perTxt(), open, hasOpen: !!from, rows: prow, inc, dec, close });
    };
    // Bản 1.1.13 (GY-1226-026, anh Hai: "cần mượt hơn, không để dưới cuối trang"): khách hàng có 2 nút in thẳng, không mở bảng chọn ở đáy màn hình
    $$('[data-lpm]', el).forEach(b => { b.onclick = () => (b.dataset.lpm === 'toa' ? toa() : doiChieu()); });
    const lp = $('[data-lprint]', el); if (lp) lp.onclick = () => doiChieu();
  }

  function detail(v, pc, id) {
    const p = S[pc.table].find(x => x.id === id);
    if (!p) { v.innerHTML = `<a class="back" href="#/${pc.route}">‹ ${pc.title}</a><div class="card">${D.empty('Không tìm thấy')}</div>`; return; }
    const cfg = pc.doc;
    const r = D.calc.ledger(pc.kind)[id] || { debit: 0, credit: 0, balance: 0, aging: [0, 0, 0, 0], docs: [], pays: [] };
    const docs = S[cfg.listKey].filter(d => d.partner_id === id).sort((a, b) => b.order_date.localeCompare(a.order_date) || b.id - a.id);
    const tab = D.filter('ptab-' + pc.kind, { t: 'docs' });
    if (tab.t === 'info') tab.t = 'docs';
    const canPay = pc.kind === 'customer' || D.isMgr();
    // Sổ công nợ: chứng từ ghi nợ, phiếu thu/chi ghi có, cộng dồn
    const entries = [
      ...r.docs.map(d => ({ kind: 'doc', d, date: d.order_date, code: d.code, href: `#/${cfg.route}/${d.id}`, debit: +d.total, credit: 0 })),
      ...r.pays.map(x => { const doc = x[cfg.payFk] ? S[cfg.listKey].find(o => o.id === x[cfg.payFk]) : null; const sg = D.paySign(x, pc.kind); return { kind: 'pay', x, doc, refund: sg < 0, date: x.pay_date, code: x.code, href: doc ? `#/${cfg.route}/${doc.id}` : '', debit: sg < 0 ? +x.amount : 0, credit: sg > 0 ? +x.amount : 0 }; })
    ].sort((a, b) => a.date.localeCompare(b.date) || String((a.d || a.x).created_at || '').localeCompare(String((b.d || b.x).created_at || '')) || (a.kind === b.kind ? 0 : a.kind === 'doc' ? -1 : 1) || String(a.code).localeCompare(String(b.code), 'vi', { numeric: true }));
    let run = 0;
    entries.forEach(e => { run += e.debit - e.credit; e.bal = run; });
    const thisYear = new Date().getFullYear() + '';
    v.innerHTML = '<div id="rf"></div>';
    // Bản 9.1 (điện thoại): hàng nút lớn ngay dưới tên khách: Gọi, Zalo, Báo giá, Check-in
    const tel = String(p.phone || '').replace(/[^\d+]/g, ''), zl = tel.replace(/^\+?84/, '0').replace(/\D/g, '');
    const quick = pc.kind === 'customer' ? `<div class="cq">${tel ? `<a class="btn" href="tel:${esc(tel)}">Gọi</a><a class="btn" href="https://zalo.me/${esc(zl)}" target="_blank" rel="noopener">Zalo</a>` : ''}<a class="btn tint" href="#/${cfg.route}/moi?doi_tac=${p.id}">Báo giá</a>${D.checkInAt ? `<button type="button" class="btn${D.openVisit?.()?.customer_id === p.id ? ' primary' : ''}" data-cq-chk>${D.openVisit?.()?.customer_id === p.id ? 'Check-out' : 'Check-in'}</button>` : ''}</div>` : '';
    const summary = quick + D.profileScoreHtml(p, pc.kind) + `<div class="smart col">
        <div><span class="k">${pc.buyLabel}</span><b>${money(r.debit)}</b></div>
        <div><span class="k">${pc.kind === 'customer' ? 'Đã thu' : 'Đã trả'}</span><b>${money(r.credit)}</b></div>
        <div><span class="k">${r.balance >= 0 ? pc.debtLabel : pc.kind === 'customer' ? 'Dư' : 'Trả trước'}</span><b class="${r.balance > 0 ? 'owe' : ''}">${money(Math.abs(r.balance))}</b></div>
        <div><span class="k">Năm nay</span><b>${money(sum(r.docs.filter(d => d.order_date.startsWith(thisYear)), 'total'))}</b></div></div>`;
    const renderTab = (k, el) => {
      if (pc.kind === 'customer' && D.c360Render?.(k, el, p)) return;
      if (k === 'c360') { if (pc.kind === 'customer') c360(el, p, r); else s360(el, p, r); return; }
      if (k === 'chat') { D.chatter(el, pc.kind, id, p.name); return; }
      if (k === 'docs') {
        const dueDays = Number(p.debt_days) > 0 ? Number(p.debt_days) : D.agingBands()[1];
        const nqh = (d, ps) => { if (pc.kind !== 'customer' || !ps || ps.left <= 0 || !cfg.counted.includes(d.status)) return 0; const n = D.daysSince(d.order_date) - dueDays; return n > 0 ? n : 0; };
        el.innerHTML = docs.length ? `<div class="list kh-don">${docs.map(d => { const ps = D.calc.payState(cfg, d), q = nqh(d, ps); return `<a class="item doc-row" href="#/${cfg.route}/${d.id}"><span class="main"><b>${esc(d.code)} <span class="dt">· ${fmtDate(d.order_date)}</span></b><span class="clamp2">${d.items.length > 1 ? `<i class="n">${d.items.length} mặt hàng:</i> ` : ''}${esc(d.items.map(i => i.product_name).join(', '))}</span><span class="pills-row">${D.statusPill(cfg, d.status)}${ps ? D.pill(ps.label, ps.c) : ''}</span></span><span class="side"><b>${money(d.total)}</b>${q ? D.pill('QH ' + num(q) + ' ngày', 'var(--bad)') : ''}</span></a>`; }).join('')}</div>${pc.kind === 'customer' ? `<p class="small muted">Nợ quá hạn được tính dựa trên Hạn mức tiền nợ và Hạn nợ đã được khai báo trong hồ sơ khách.</p>` : ''}` : D.empty('Chưa có chứng từ');
      } else if (k === 'ledger') {
        el._partner = p; ledgerTab(el, pc, cfg, entries);
      } else {
        el.innerHTML = `<h2>Tuổi nợ</h2>${r.balance > 0 ? D.chart.hbars(D.AGING.map((t, i) => ({ name: t, value: r.aging[i], color: `var(--age-${i + 1})` })), {}) : '<p class="muted">Không còn công nợ.</p>'}
          <p class="small">Tiền ${pc.kind === 'customer' ? 'thu' : 'trả'} trừ vào chứng từ cũ nhất trước. Tạo bởi ${esc(D.nameOf(p.created_by))} · ${D.fmtDT(p.created_at)}.</p>`;
      }
    };
    const lfk = pc.kind === 'customer' ? D.lifecycleOf(p) : null;
    // GY_1226_1103, 1147: điện thoại bỏ menu Thao tác trên hồ sơ khách (Báo giá đã có ở hàng nút nhanh), Xoá nằm cuối phần thông tin
    const gonDt = pc.kind === 'customer' && matchMedia('(max-width:640px)').matches;
    partnerForm($('#rf', v), pc, p, `${lfk ? `<button type="button" class="btn life-btn" id="life" style="--c:${D.LIFE[lfk].c}" title="Vòng đời tự tính: ${esc(D.LIFE[lfk].d)}">${D.LIFE[lfk].label}</button>` : ''}${canPay && r.balance > 0 ? `<button class="btn tint" id="pay">${cfg.payVerb}</button>` : ''}${D.isMgr() && r.balance < 0 ? `<button class="btn" id="refund">${pc.kind === 'customer' ? 'Hoàn tiền khách' : 'NCC hoàn tiền'}</button>` : ''}${gonDt ? '' : `<a class="btn" href="#/${cfg.route}/moi?doi_tac=${p.id}">+ ${pc.kind === 'customer' ? 'Báo giá' : 'Đơn mua'}</a>`}${D.contactRoleBar && pc.kind !== 'customer' ? D.contactRoleBar(pc.kind, p) : ''}${D.isMgr() && pc.kind !== 'customer' ? '<button class="btn" id="delp">Xoá</button>' : ''}`,
      { summary, tabKey: pc.kind, tabs: [['c360', 'Tổng quan 360'], ['docs', `${cfg.name} <span class="c">${docs.length}</span>`], ['ledger', `Sổ công nợ <span class="c">${entries.length}</span>`], ['aging', 'Tuổi nợ'], ...(pc.kind === 'customer' && D.c360Tabs ? D.c360Tabs(p) : []), ['chat', 'Trao đổi']], renderTab });
    const lb = $('#life', v); if (lb) lb.onclick = () => D.lifeSheet(p);
    $('[data-cq-chk]', v)?.addEventListener('click', () => D.checkInAt(p));
    D.bindContactRoleBar?.(v, p);
    const dp = $('#delp', v);
    if (dp) dp.onclick = async () => {
      if (!(await D.confirm(`Xoá ${p.name}?`, 'Chứng từ và phiếu thu chi cũ vẫn giữ tên đã ghi, nhưng không còn gắn vào hồ sơ này nên sổ công nợ của hồ sơ mất theo.', 'Xoá'))) return;
      D.formGuard = null;
      if (await D.attempt(() => D.Store.deleteRow(pc.table, p.id), 'Đã xoá')) { await D.refresh(true); D.go(pc.route); }
    };
    const pay = $('#pay', v);
    if (pay) pay.onclick = () => D.paymentSheet({ direction: cfg.payDir, partnerId: p.id, partnerName: p.name, amount: r.balance });
    const rf = $('#refund', v);
    if (rf) rf.onclick = () => D.paymentSheet({ direction: pc.kind === 'customer' ? 'chi' : 'thu', category: pc.kind === 'customer' ? 'hoan_khach' : 'ncc_hoan', partnerId: p.id, partnerName: p.name, amount: -r.balance });
  }

  // ================= Customer 360: mọi thứ về 1 khách trên 1 trang =================
  function c360(el, c, r) {
    const st = D.custStats(c), lk = D.lifecycleOf(c), lf = D.LIFE[lk], mgr = D.isMgr();
    const pl = D.pricelistOf(c.id);
    const y1 = D.ymd(new Date(Date.now() - 365 * 864e5));
    const os12 = st.orders.filter(o => o.order_date >= y1);
    const prod = {}, brand = {}, categ = {};
    st.orders.forEach(o => o.items.forEach(i => {
      const a = (prod[i.product_id || i.product_name] ||= { name: i.product_name, id: i.product_id, v: 0, q: 0 }); a.v += D.lineAmt(i); a.q += +i.qty;
      const b = D.brandOf(S.products.find(p => p.id === i.product_id)); const bk = b ? b.name : 'Chưa gắn brand'; brand[bk] = (brand[bk] || 0) + D.lineAmt(i); const ck = D.categLabel(i.product_id); categ[ck] = (categ[ck] || 0) + D.lineAmt(i);
    }));
    const open = S.orders.filter(o => o.partner_id === c.id && !['thu_du', 'huy'].includes(D.stageOf(o)));
    const acts = (S.activities || []).filter(a => (a.model === 'customer' && a.res_id === c.id) || (a.model === 'order' && S.orders.some(o => o.id === a.res_id && o.partner_id === c.id)));
    const lost = S.orders.filter(o => o.partner_id === c.id && o.status === 'huy');
    const hist = (S.customer_stages || []).filter(x => x.customer_id === c.id).slice().reverse();
    const months = D.chart.buckets(D.ymd(new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1)), D.today(), 'month');
    const idx = D.chart.bucketIndex(months, 'month');
    const ser = months.map(b => ({ label: b.label, values: { v: 0 } }));
    st.orders.forEach(o => { const i = idx(o.order_date); if (i != null) ser[i].values.v += Number(o.total); });
    const nextBuy = st.cycle && st.last ? D.ymd(new Date(new Date(st.last).getTime() + st.cycle * 864e5)) : '';
    el.innerHTML = `<div class="c360-head" style="--c:${lf.c}"><div><span class="small">Vòng đời</span><b>${lf.label}</b><span class="small">${esc(lf.d)} · app tự tính</span></div>
        <span class="c360-acts"><button type="button" class="btn sm" id="life2">Vì sao?</button>${D.visitSummary ? `<button type="button" class="btn sm ${D.openVisit?.()?.customer_id === c.id ? 'primary' : 'tint'}" id="vchk">${D.openVisit?.()?.customer_id === c.id ? 'Check-out' : 'Check-in'}</button><a class="btn sm" href="${esc(D.custMapUrl(c))}" target="_blank" rel="noopener">Bản đồ</a>` : ''}</span></div>
      <div class="c360-kpi">
        <div><span class="k">Doanh số 12 tháng</span><b>${money(sum(os12, 'total'))}</b><small>${num(os12.length)} đơn</small></div>
        <div><span class="k">Giá trị TB / đơn</span><b>${money(st.n ? st.revenue / st.n : 0)}</b><small>tổng ${num(st.n)} đơn</small></div>
        <div><span class="k">Chu kỳ mua</span><b>${st.cycle ? num(st.cycle) + ' ngày' : 'Chưa đủ dữ liệu'}</b><small>${nextBuy ? 'dự kiến mua lại ' + fmtDate(nextBuy) : ''}</small></div>
        <div><span class="k">Mua gần nhất</span><b>${st.last ? fmtDate(st.last) : 'Chưa mua'}</b><small>${st.last ? num(st.since) + ' ngày trước' : ''}</small></div>
        <div><span class="k">Công nợ</span><b class="${r.balance > 0 ? 'owe' : ''}">${money(Math.max(r.balance, 0))}</b><small>${D.agingLate(r) > 0 ? 'có nợ ' + D.agingLateTxt() : 'trong hạn'}</small></div>
        ${D.c360PayKpi ? D.c360PayKpi(c) : ''}
        <div><span class="k">Bảng giá</span><b>${pl ? `<a href="#/ban-hang/bang-gia/${pl.id}">${esc(pl.name)}</a>` : 'Giá niêm yết'}</b><small>${esc(tinhGon(c))}</small></div>
        <div><span class="k">Nhân viên phụ trách</span><b>${c.salesperson_id ? esc(D.ownerName(c)) : '<span class="muted">Chưa giao</span>'}</b><small>${mgr ? 'đổi ở tab Thông tin' : 'Quản lý giao'}</small></div>
        <div><span class="k">Vị trí cửa hàng</span><b>${c.lat != null ? `<a href="https://www.google.com/maps?q=${c.lat},${c.lng}" target="_blank" rel="noopener">Đã ghim</a>` : '<span class="muted">Chưa ghim</span>'}</b><small>${c.lat != null ? esc(`${D.nameOf(c.loc_by) || ''} ${c.loc_at ? D.fmtDT(c.loc_at) : ''}`.trim() || 'check-in phải ở gần vị trí này') : 'check-in đầu tiên sẽ tự ghim'}</small>
          ${c.lat == null || mgr ? `<button type="button" class="btn sm" id="pinloc" style="margin-top:6px">${c.lat == null ? 'Ghim vị trí hiện tại' : 'Ghim lại'}</button>` : ''}</div>
        <div><span class="k">Giao hàng</span><b>${c.chanh_name ? 'Qua chành ' + esc(c.chanh_name) : c.ship_address ? 'Địa chỉ riêng' : 'Tới địa chỉ chính'}</b><small>${esc(c.chanh_name ? [c.chanh_phone, c.chanh_address].filter(Boolean).join(' · ') : D.custShipText(c) || tinhGon(c))}</small></div>
        <div><span class="k">Xuất hoá đơn</span><b>${c.tax_code ? 'MST ' + esc(c.tax_code) : '<span class="muted">Chưa có MST</span>'}</b><small>${esc([c.bill_name, c.bill_email || c.email].filter(Boolean).join(' · ') || 'dùng tên, địa chỉ khách')}</small></div>
        ${c.debt_limit ? `<div><span class="k">Hạn mức tiền nợ</span><b class="${r.balance > Number(c.debt_limit) ? 'owe' : ''}">${money(c.debt_limit)}</b><small>${r.balance > Number(c.debt_limit) ? 'đang vượt ' + money(r.balance - Number(c.debt_limit)) : 'còn ' + money(Number(c.debt_limit) - Math.max(r.balance, 0))}${c.debt_days ? ` · nợ ${num(c.debt_days)} ngày` : ''}</small></div>` : ''}
        ${D.visitSummary ? (() => { const vs = D.visitSummary(c.id); return `<div><span class="k">Viếng thăm 90 ngày</span><b>${num(vs.n90)} lượt</b><small>${vs.last ? 'gần nhất ' + fmtDate(vs.last.visit_date) + ' · ' + esc(D.nameOf(vs.last.profile_id)) : 'chưa có'}</small></div>`; })() : ''}
      </div>
      <div class="c360-todo"><h3>Việc cần làm (${num(acts.length)})</h3>${acts.length ? `<div class="list">${acts.slice(0, 8).map(a => `<div class="item static" style="--qc:${D.ACT?.[a.type]?.c || 'var(--accent)'}"><span class="main"><b>${esc(a.summary || D.ACT?.[a.type]?.label || '')}</b><span>${esc(D.nameOf(a.user_id))} · hạn ${fmtDate(a.due_date)}</span></span></div>`).join('')}</div>` : '<p class="muted">Không có việc mở.</p>'}</div>
      <h3>Doanh số 12 tháng</h3><div id="c360ch"></div>
      <div class="c360-grid">
        <div><h3>Đơn đang mở (${num(open.length)})</h3>${open.length ? `<div class="list">${open.map(o => { const k = D.stageOf(o); return `<a class="item" href="#/ban-hang/${o.id}"><span class="main"><b>${esc(o.code)} · ${money(o.total)}</b><span>${D.STAGES[k].label} ${num(D.stageDays(o))} ngày${D.isOverdue(o) ? ' · <b class="owe">quá hạn</b>' : ''}${o.help_reason ? ' · <b class="owe">cần hỗ trợ</b>' : ''}</span></span><span class="side">${D.pill(D.STAGES[k].label, D.STAGES[k].c)}</span></a>`; }).join('')}</div>` : '<p class="muted">Không có đơn đang mở.</p>'}</div>
        <div class="xh-o" style="--c:#1d6fe0"><h3>Sản phẩm mua nhiều</h3>${D.xepHang(Object.values(prod).map(x => ({ ten: x.name, v: x.v, phu: 'SL ' + num(x.q), href: x.id ? '#/san-pham/' + x.id : '' })), 6)}</div>
        <div class="xh-o" style="--c:#0b8a5f"><h3>Theo danh mục</h3>${D.xepHang(Object.entries(categ).map(([n, v2]) => ({ ten: n, v: v2 })), 6)}</div>
        <div class="xh-o" style="--c:#7a45d6"><h3>Theo brand</h3>${D.xepHang(Object.entries(brand).map(([n, v2]) => ({ ten: n, v: v2 })), 8)}</div>
      </div>
      ${lost.length ? `<h3>Đơn mất (${num(lost.length)})</h3><p class="small">${Object.entries(lost.reduce((m, o) => { const k = D.LOST[o.lost_reason] || 'Chưa ghi lý do'; m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, n]) => `${esc(k)}: ${n}`).join(' · ')}</p>` : ''}
      <h3>Lịch sử vòng đời</h3>${hist.length ? `<ol class="stg-tl">${hist.slice(0, 10).map(h => `<li style="--c:${D.LIFE[h.state]?.c || 'var(--gray)'}"><b>${esc(D.LIFE[h.state]?.label || h.state)}${h.manual ? ' (đặt tay, bản cũ)' : ''}</b><span class="small">${D.fmtDT(h.at)} · ${esc(D.nameOf(h.by) || 'Hệ thống')}${h.note ? ' · ' + esc(h.note) : ''}</span></li>`).join('')}</ol>` : '<p class="muted">Chưa có thay đổi.</p>'}`;
    D.chart.bars($('#c360ch', el), { data: ser, series: [{ key: 'v', label: 'Doanh số', color: 'var(--series-1)' }], height: 160 });
    const l2 = $('#life2', el); if (l2) l2.onclick = () => D.lifeSheet(c);
    const vc = $('#vchk', el); if (vc) vc.onclick = () => D.checkInAt(c);
    const pl2 = $('#pinloc', el); if (pl2) pl2.onclick = () => D.pinStoreSheet(c);
  }

  // ================= Nhà cung cấp 360 =================
  function s360(el, s, r) {
    const st = D.supStats(s), lk = D.supLifeOf(s), lf = D.SUP_LIFE[lk];
    const y1 = D.ymd(new Date(Date.now() - 365 * 864e5)), os12 = st.orders.filter(o => o.order_date >= y1);
    // Thời gian giao: từ ngày đặt tới ngày nhập kho; đúng hẹn: nhập kho không trễ ngày dự kiến
    const lead = [], ontime = [];
    st.orders.forEach(o => {
      const pk = S.pickings.find(k => k.src_type === 'purchase' && k.src_id === o.id && k.status === 'hoan_tat' && k.reason === 'mua');
      if (!pk || !pk.done_at) return;
      lead.push(Math.max(0, (new Date(pk.done_at.slice(0, 10)) - new Date(o.order_date)) / 864e5));
      if (o.expected_date) ontime.push(pk.done_at.slice(0, 10) <= o.expected_date);
    });
    const prod = {}, brand = {}, categ = {};
    st.orders.forEach(o => o.items.forEach(i => {
      const a = (prod[i.product_id || i.product_name] ||= { name: i.product_name, id: i.product_id, v: 0, q: 0 }); a.v += D.lineAmt(i); a.q += +i.qty;
      const b = D.brandOf(S.products.find(p => p.id === i.product_id)); const bk = b ? b.name : 'Chưa gắn brand'; brand[bk] = (brand[bk] || 0) + D.lineAmt(i); const ck = D.categLabel(i.product_id); categ[ck] = (categ[ck] || 0) + D.lineAmt(i);
    }));
    const waiting = S.purchases.filter(o => o.partner_id === s.id && o.status === 'da_dat');
    const claims = (S.warranty_claims || []).filter(c => c.supplier_id === s.id);
    const months = D.chart.buckets(D.ymd(new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1)), D.today(), 'month');
    const idx = D.chart.bucketIndex(months, 'month');
    const ser = months.map(b => ({ label: b.label, values: { v: 0 } }));
    st.orders.forEach(o => { const i = idx(o.order_date); if (i != null) ser[i].values.v += Number(o.total); });
    const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 10) / 10 : 0);
    el.innerHTML = `<div class="c360-head" style="--c:${lf.c}"><div><span class="small">Vòng đời nhập hàng</span><b>${lf.label}</b><span class="small">${esc(lf.d)}</span></div></div>
      <div class="c360-kpi">
        <div><span class="k">Giá trị nhập 12 tháng</span><b>${money(sum(os12, 'total'))}</b><small>${num(os12.length)} đơn</small></div>
        <div><span class="k">Thuế GTGT đầu vào</span><b>${money(sum(os12, o => Number(o.vat_amount || 0)))}</b><small>12 tháng</small></div>
        <div><span class="k">Chu kỳ nhập</span><b>${st.cycle ? num(st.cycle) + ' ngày' : 'Chưa đủ dữ liệu'}</b><small>${st.last ? 'lần gần nhất ' + fmtDate(st.last) : ''}</small></div>
        <div><span class="k">Phải trả</span><b class="${r.balance > 0 ? 'owe' : ''}">${money(Math.max(r.balance, 0))}</b><small>${r.balance < 0 ? 'đã ứng trước ' + money(-r.balance) : ''}</small></div>
        <div><span class="k">Thời gian giao TB</span><b>${lead.length ? String(avg(lead)).replace('.', ',') + ' ngày' : 'Chưa có'}</b><small>${ontime.length ? D.pct(ontime.filter(Boolean).length, ontime.length) + ' đúng hẹn' : 'chưa ghi ngày dự kiến'}</small></div>
        <div><span class="k">Bảo hành gửi hãng</span><b>${num(claims.length)}</b><small>${num(claims.filter(c => !['da_tra', 'tu_choi', 'huy'].includes(c.status)).length)} đang chờ</small></div>
      </div>
      <h3>Giá trị nhập 12 tháng</h3><div id="s360ch"></div>
      <div class="c360-grid">
        <div><h3>Đơn đang chờ nhận (${num(waiting.length)})</h3>${waiting.length ? `<div class="list">${waiting.map(o => `<a class="item" href="#/mua-hang/${o.id}"><span class="main"><b>${esc(o.code)} · ${money(o.total)}</b><span>Đặt ${fmtDate(o.order_date)}${o.expected_date ? ' · hẹn ' + fmtDate(o.expected_date) : ''}${o.expected_date && o.expected_date < D.today() ? ' · <b class="owe">trễ hẹn</b>' : ''}</span></span></a>`).join('')}</div>` : '<p class="muted">Không có đơn chờ nhận.</p>'}</div>
        <div><h3>Bảo hành gửi hãng (${num(claims.length)})</h3>${claims.length ? `<div class="list">${claims.slice(0, 8).map(c => `<a class="item" href="#/bao-hanh/${c.id}"><span class="main"><b>${esc(c.code)} · ${esc(c.product_name)}</b><span>${esc(D.WST?.[c.status]?.label || c.status)} · nhận ${fmtDate(c.received_date)}</span></span></a>`).join('')}</div>` : '<p class="muted">Chưa gửi bảo hành.</p>'}</div>
        <div><h3>Sản phẩm nhập nhiều</h3>${D.chart.hbars(Object.values(prod).sort((a, b) => b.v - a.v).slice(0, 8).map(x => ({ name: x.name, value: x.v, sub: num(x.q), href: x.id ? '#/san-pham/' + x.id : '', color: 'var(--series-3)' })), { empty: 'Chưa nhập' })}</div>
        <div><h3>Theo danh mục</h3>${D.chart.hbars(Object.entries(categ).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, v2]) => ({ name: n, value: v2, color: 'var(--series-3)' })), { empty: 'Chưa nhập' })}<h3>Theo brand</h3>${D.chart.hbars(Object.entries(brand).sort((a, b) => b[1] - a[1]).map(([n, v2]) => ({ name: n, value: v2, color: 'var(--indigo)' })), { empty: 'Chưa nhập' })}</div>
      </div>`;
    D.chart.bars($('#s360ch', el), { data: ser, series: [{ key: 'v', label: 'Giá trị nhập', color: 'var(--series-3)' }], height: 160 });
  }

  // Bản 9.6: mục tiêu doanh số năm của khách nằm ở Giao doanh số (sales_goals: cấp công ty, theo khách, kỳ năm)
  // Bản 1.1.8 (GY-1226-010): doanh số năm trước của khách = tổng đơn bán đã ghi nhận trong năm trước
  const lastYearRev = cid => { const y = String(new Date().getFullYear() - 1); return sum(S.orders.filter(o => o.partner_id === cid && D.DOCS.order.counted.includes(o.status) && String(o.order_date).startsWith(y)), 'total'); };
  // GY_0127_625: mục tiêu năm của khách lấy thẳng từ Kế hoạch doanh thu thuần, không sửa ở hồ sơ. Tính một lần cho cả lượt vẽ
  let nhoMuc = null;
  D.custYearGoal = cid => { if (!nhoMuc) { const y = D.today().slice(0, 4); nhoMuc = new Map(D.gopMuc('khach', `${y}-01-01`, `${y}-12-31`, {}).map(x => [x.id, x.m])); setTimeout(() => { nhoMuc = null; }); } return nhoMuc.has(cid) ? nhoMuc.get(cid) || 0 : null; };

  // Bản 1.1.86 (GY_1226_818): ô Đơn vị chỉ hiện tên tắt TK, TPT
  const donViGon = trong => [['', trong], ...Object.keys(D.DON_VI).map(k => [k, k])];

  // Bản 8.8: các ô hồ sơ khách, chia nhóm như AMIS CRM (Thông tin chung, Địa chỉ, Xuất hoá đơn, Giao hàng, Chành xe, Công nợ)
  function custFields(p) {
    const keep = (list, v) => (v && !list.includes(v) ? [v, ...list] : list);
    const defPl = S.pricelists.find(x => x.is_default);
    return [
      { type: 'sec', key: '_lh', label: 'Liên hệ và phụ trách' },
      { key: 'phone', label: 'Điện thoại', type: 'tel', req: true },
      { key: 'contact_name', label: 'Người liên hệ', placeholder: 'Chủ cửa hàng, người đặt hàng' },
      { key: 'salesperson_id', label: 'Nhân viên phụ trách', type: 'select', ro: !D.isMgr(), options: [['', 'Chưa giao'], ...D.ownerOptions(p?.salesperson_id)] },
      { key: 'pricelist_id', label: 'Bảng giá', type: 'select', num: true, options: [['', `Mặc định${defPl ? ' (' + defPl.name + ')' : ''}`], ...S.pricelists.filter(x => x.active !== false || x.id === p?.pricelist_id).map(x => [x.id, x.name])] },
      { type: 'sec', key: '_chung', label: 'Thông tin chung' },
      { key: 'party_type', label: 'Loại hình', type: 'select', req: true, options: [['', 'Chọn loại hình'], ...Object.entries(D.PARTY_TYPE)] },
      // GY_0127_615: mỗi ngành chọn tối đa một chính sách, cộng lại tối đa bốn
      ...(D.nhieuNganh() ? D.NGANH.map(([k, t]) => { const dang = D.nhomNganh(p)[k] || '', ds = (S.master_items || []).filter(m => m.kind === 'nhom_khach' && m.active !== false && D.nganhNhom(m.name) === k).sort((a, b) => (a.seq || 0) - (b.seq || 0)).map(m => m.name); return { key: '_n_' + k, label: `Nhóm ${t}`, type: 'select', options: [['', 'Không'], ...[...new Set([...ds, dang].filter(Boolean))].map(x => { const h = D.hangKhach({ cust_group: x }); return [x, h ? `${x} · ${D.short(h[0])}/năm${h[1] ? ', CK ' + h[1] : ''}` : x]; })] }; }) : [{ key: 'cust_group', label: 'Nhóm khách', type: 'm2o', rel: 'nhom_khach', req: true, placeholder: 'Chọn nhóm: DCA, DCB, LE...', m2oOpts: { coDinh: true, xemDs: true } }]),
      { key: 'code', label: 'Mã khách', placeholder: p?.id ? '' : 'App tự tạo khi lưu, vd TGN_ANPHAT011226', ro: true },
      ...(D.coDonVi() ? [{ key: 'don_vi', label: 'Thuộc CTY', type: 'select', options: donViGon('Chọn công ty: TK, TPT') }] : []),
      { type: 'sec', key: '_dc', label: 'Địa chỉ', hint: 'Tỉnh mới theo sáp nhập 01/07/2025. Chọn tỉnh cũ thì app tự điền tỉnh mới.' },
      { key: 'address', label: 'Số nhà, đường', wide: true },
      { key: 'ward', label: 'Phường / xã' },
      { key: 'province_old', label: 'Tỉnh cũ', type: 'm2o', rel: 'provinces_old', noCreate: true, placeholder: 'Gõ tên tỉnh, vd Tiền Giang', m2oOpts: { coDinh: true, xemDs: true, toiDa: 100 } },
      { key: 'province', label: 'Tỉnh / thành (mới)', type: 'm2o', rel: 'provinces', noCreate: true, placeholder: 'Tự điền khi chọn tỉnh cũ' },
      { type: 'sec', key: '_gc', label: 'Ghi chú' },
      { key: 'note', label: 'Ghi chú', type: 'textarea', wide: true, placeholder: 'Giờ nhận hàng, thói quen đặt hàng, lưu ý khi giao...' },
      { type: 'sec', key: '_cn', label: 'Mục tiêu và công nợ', hint: D.nhieuNganh() ? `Hạn mức tiền nợ app tự cấp khi kế hoạch năm của sales đã chốt: mục tiêu năm : 360 x số ngày được nợ x hệ số uy tín (K). ${D.giaoCty() ? 'Đặt K cho nhiều khách ở Chính sách công nợ.' : D.chuCty() + '.'}` : 'Hạn mức tiền nợ và số ngày được nợ bắt buộc nhập.' },
      { key: '_lastyr', label: 'Doanh số năm trước', type: 'money', ro: true },
      { key: '_goal', label: 'Mục tiêu năm nay (tự lấy từ kế hoạch)', type: 'money', ro: true },
      { key: 'debt_days', label: 'Số ngày được nợ', type: 'int', req: true, placeholder: 'vd 30' },
      ...(D.nhieuNganh() ? [{ key: 'he_so_no', label: 'Hệ số uy tín (K)', type: 'select', ro: !D.giaoCty(), options: [['', 'Chưa đặt, tính 0,5'], ...D.K_NO.map(([k, t, g]) => [k, `${t}: ${g}`])] }] : []),
      { key: 'debt_limit', label: D.nhieuNganh() ? 'Hạn mức tiền nợ (app tự cấp)' : 'Hạn mức tiền nợ', type: 'money', req: D.isMgr() && !D.nhieuNganh(), ro: !D.suaHanMuc() },
      { key: 'bank_account', label: 'Số tài khoản' }, { key: 'bank_name', label: 'Ngân hàng' },
      { type: 'sec', key: '_gh', fold: true, label: 'Giao hàng và chành xe', hint: 'Khách tỉnh nhận hàng qua chành: ghi tên, SĐT, chỗ gửi. Để trống thì giao tới địa chỉ và số điện thoại ở trên.' },
      { key: 'chanh_name', label: 'Tên chành xe', type: 'm2o', rel: 'chanh_xe', placeholder: 'Chọn chành, app tự điền SĐT và chỗ gửi' },
      { key: 'chanh_phone', label: 'SĐT chành', type: 'tel' },
      { key: 'chanh_address', label: 'Địa chỉ gửi hàng', wide: true, placeholder: 'Bến xe, kho chành' },
      { type: 'sec', key: '_hd', fold: true, label: 'Xuất hoá đơn', hint: 'Để trống thì dùng tên và địa chỉ ở trên.' },
      { key: 'tax_code', label: 'Mã số thuế', placeholder: 'In trên hoá đơn, bot dùng để khớp HĐĐT' },
      { key: 'bill_name', label: 'Tên đơn vị trên hoá đơn' },
      { key: 'bill_address', label: 'Địa chỉ xuất hoá đơn', wide: true },
      { key: 'bill_email', label: 'Email nhận hoá đơn', type: 'email' },
      { type: 'sec', key: '_mxh', label: 'Nguồn khách, sinh nhật, mạng xã hội', fold: true },
      { key: 'source', label: 'Nguồn khách', type: 'm2o', rel: 'nguon_khach', placeholder: 'Ai giới thiệu, tìm ở đâu', m2oOpts: { coDinh: true, xemDs: true } },
      { key: 'birth_date', label: 'Sinh nhật', type: 'date' },
      { key: 'website', label: 'Website', type: 'url', placeholder: 'https://...' },
      { key: 'tiktok', label: 'TikTok', type: 'url', placeholder: 'tiktok.com/@...' },
      { key: 'facebook', label: 'Facebook', type: 'url', placeholder: 'facebook.com/...' },
      { key: 'youtube', label: 'YouTube', type: 'url', placeholder: 'youtube.com/@...' }
    ];
  }

  function partnerForm(host, pc, p, actions, extra = {}) {
    const isNew = !p;
    host.classList.toggle('customer-detail', pc.kind === 'customer');
    D.recordForm(host, {
      crumbs: [[`#/${pc.route}`, pc.title]], titleKey: 'name', titleLabel: pc.kind === 'customer' ? 'Tên khách hàng' : 'Tên nhà cung cấp',
      record: pc.kind === 'customer' ? { ...(p || { salesperson_id: S.me.id }), _goal: p ? D.custYearGoal(p.id) ?? '' : '', _lastyr: p ? lastYearRev(p.id) : 0, ...Object.fromEntries(D.NGANH.map(([k]) => ['_n_' + k, D.nhomNganh(p)[k] || ''])) } : p || {}, isNew, editable: true, actions, ...extra,
      avatar: `<span class="avatar lg" style="background:${pc.kind === 'customer' ? 'var(--indigo)' : 'var(--series-3)'}">${esc(D.initials(p?.name || '?'))}</span>`,
      fields: pc.kind === 'customer' ? custFields(p) : [
        { key: 'phone', label: 'Điện thoại', type: 'tel' }, { key: 'email', label: 'Email', type: 'email' },
        { key: 'address', label: 'Địa chỉ', wide: true },
        { key: 'tax_code', label: 'Mã số thuế' },
        { key: 'note', label: 'Ghi chú', type: 'textarea', wide: true }
      ],
      // Tỉnh cũ ↔ tỉnh mới: chọn tỉnh cũ thì tự điền tỉnh mới; chọn tỉnh mới khác nhóm thì bỏ tỉnh cũ
      bind: pc.kind === 'customer' ? form => {
        form.classList.add('kh-form');
        // Đổi số ngày được nợ thì cho xem trước hạn mức app sẽ cấp
        if (D.nhieuNganh() && D.giaoCty() && p && form.debt_days && form.debt_limit && p.han_muc_tu) [['debt_days', 'input'], ['he_so_no', 'change']].forEach(([o, e]) => form[o]?.addEventListener(e, () => { const h = D.hanMucTu(D.custYearGoal(p.id), Number(form.debt_days.value), form.he_so_no?.value); if (h != null) form.debt_limit.value = D.fmtMoneyInput(h); }));
        const po = form.province_old, pn = form.province;
        const h = k => $(`[data-m2o="${k}"]`, form)?._m2o;
        if (po && pn) {
          po.addEventListener('change', () => { const m = D.tinhMoiCua(po.value); if (m && pn.value !== m) { pn.value = m; h('province')?.set(m); pn.dispatchEvent(new Event('input', { bubbles: true })); } });
          pn.addEventListener('change', () => { if (po.value && pn.value && !D.tinhCuCua(pn.value).includes(po.value)) { po.value = ''; h('province_old')?.set(''); } });
        }
        // Chọn chành trong danh mục: điền SĐT, chỗ gửi nếu đang trống
        const cn = form.chanh_name;
        if (cn) cn.addEventListener('change', () => {
          const m = (S.master_items || []).find(x => x.kind === 'chanh_xe' && x.name === cn.value);
          if (!m) return;
          if (form.chanh_phone && !form.chanh_phone.value.trim() && m.data?.phone) form.chanh_phone.value = m.data.phone;
          if (form.chanh_address && !form.chanh_address.value.trim() && m.data?.address) form.chanh_address.value = m.data.address;
        });
        // Khách mới: ô mã khách hiện trước mã app sẽ tạo (tỉnh cũ + tên + stt + tháng năm)
        const cd = form.code;
        if (isNew && cd && D.Store.custCodeSuggest) {
          let tm = 0, seq = 0;
          const prev = () => { clearTimeout(tm); tm = setTimeout(async () => {
            const nm = form.name?.value.trim(), my = ++seq;
            if (!nm) { cd.placeholder = 'App tự tạo theo tỉnh và tên'; return; }
            try { const x = await D.Store.custCodeSuggest(nm, form.province_old?.value || '', form.province?.value || ''); if (my === seq && x) cd.placeholder = `Sẽ là ${x}`; } catch (e) { /* bỏ qua, mã vẫn tự tạo khi lưu */ }
          }, 350); };
          ['name', 'province_old', 'province'].forEach(k => { form[k]?.addEventListener('input', prev); form[k]?.addEventListener('change', prev); });
        }
      } : null,
      onSave: vals => D.attempt(async () => {
        if ('salesperson_id' in vals) { vals.salesperson_id = vals.salesperson_id || null; if (!D.isMgr()) delete vals.salesperson_id; }
        if ('debt_limit' in vals) { vals.debt_limit = Number(vals.debt_limit) > 0 ? Number(vals.debt_limit) : null; if (!D.suaHanMuc()) delete vals.debt_limit; }
        if ('debt_days' in vals && vals.debt_days != null && !Number.isFinite(vals.debt_days)) vals.debt_days = null;
        if ('he_so_no' in vals) { vals.he_so_no = Number(vals.he_so_no) || null; if (!D.nhieuNganh() || !D.giaoCty()) delete vals.he_so_no; }
        // Hạn mức chỉ là số app vừa tính lại theo ngày nợ, hệ số K thì để máy chủ tự ghi, không thành số đặt tay
        if (p?.han_muc_tu && 'debt_limit' in vals && (('he_so_no' in vals && vals.he_so_no !== (Number(p.he_so_no) || null)) || ('debt_days' in vals && Number(vals.debt_days) !== Number(p.debt_days))) && vals.debt_limit === D.hanMucTu(D.custYearGoal(p.id), Number(vals.debt_days ?? p.debt_days), vals.he_so_no ?? p.he_so_no)) delete vals.debt_limit;
        delete vals._goal; delete vals._lastyr;
        if (pc.kind === 'customer' && D.NGANH.some(([k]) => '_n_' + k in vals)) {
          const n = { ...D.nhomNganh(p) }; D.NGANH.forEach(([k]) => { if ('_n_' + k in vals) { n[k] = vals['_n_' + k] || ''; } delete vals['_n_' + k]; });
          if (D.nhieuNganh()) { if (!Object.values(n).some(Boolean)) throw new Error('Chọn ít nhất một nhóm khách'); vals.nhom_nganh = n; }
        }
        const sv = await D.Store.saveRow(pc.table, { id: p?.id, tax_code: '', ...vals });
        await D.refresh(true); return sv;
      }),
      afterSave: sv => (isNew ? D.go(`${pc.route}/${sv.id}`) : D.route())
    });
  }

  function edit(pc, p, after, afterDelete) {
    const isNew = !p; p = p || { name: '', phone: '', email: '', address: '', tax_code: '', note: '' };
    D.sheet({
      title: isNew ? `Thêm ${pc.one}` : `Sửa ${pc.one}`,
      body: `<div class="form-grid">
        <label class="field wide"><span>Tên</span><input name="name" required value="${esc(p.name)}"></label>
        <label class="field"><span>Số điện thoại</span><input name="phone" type="tel" inputmode="tel" value="${esc(p.phone)}"></label>
        <label class="field"><span>Email</span><input name="email" type="email" inputmode="email" value="${esc(p.email)}"></label>
        <label class="field wide"><span>Địa chỉ</span><input name="address" value="${esc(p.address)}"></label>
        <label class="field wide"><span>Mã số thuế</span><input name="tax_code" inputmode="numeric" value="${esc(p.tax_code || '')}"></label>
        <label class="field wide"><span>Ghi chú</span><textarea name="note">${esc(p.note)}</textarea></label></div>`,
      danger: !isNew && D.isMgr() && pc.kind !== 'customer' ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá ${p.name}?`, 'Chứng từ và phiếu thu chi cũ vẫn giữ tên đã ghi, nhưng không còn gắn vào hồ sơ này nên sổ công nợ của hồ sơ mất theo.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow(pc.table, p.id), 'Đã xoá');
        if (ok) { await D.refresh(true); afterDelete?.(); }
        return ok;
      } } : null,
      onSubmit: async form => {
        const row = { id: p.id, name: form.name.value.trim(), phone: form.phone.value.trim(), email: form.email.value.trim(), address: form.address.value.trim(), note: form.note.value.trim() };
        row.tax_code = form.tax_code.value.trim();
        if (!row.name) { D.toast('Nhập tên', 'bad'); return false; }
        const saved = await D.attempt(() => D.Store.saveRow(pc.table, row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (!saved) return false;
        await D.refresh(true);
        after?.(saved);
        return true;
      }
    });
  }

  // ================= Bản 8.8: Báo cáo khách hàng theo giai đoạn đơn =================
  // Mỗi khách 1 dòng: số đơn và giá trị ở từng giai đoạn (Báo giá → Đã thu đủ, Huỷ), lọc theo kỳ ngày đơn.
  // Nhóm theo nhân viên, vòng đời, tỉnh...; xem Pivot / Biểu đồ để so giữa các nhóm.
  function stageReport(v) {
    D.nav = 'khach-hang/giai-doan';
    const mgr = D.isMgr();
    const f = D.filter('kgd', { per: 'y' });
    const t = D.today(), y = t.slice(0, 4), mo = t.slice(0, 7);
    const q0 = `${y}-${String(Math.floor((+t.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
    // Kỳ: tháng này, tháng trước, 3 tháng cũ hơn ghi đích danh, quý, năm
    const mon = i => { const a = new Date(+y, +t.slice(5, 7) - 1 - i, 1), z = new Date(+y, +t.slice(5, 7) - i, 0); return [i === 0 ? 'Tháng này' : i === 1 ? 'Tháng trước' : `Tháng ${a.getMonth() + 1}/${a.getFullYear()}`, D.ymd(a), i ? D.ymd(z) : '']; };
    const PER = { all: ['Tất cả', '', ''], m: mon(0), m1: mon(1), m2: mon(2), m3: mon(3), m4: mon(4), q: ['Quý này', q0, ''], y: ['Năm nay', y + '-01-01', ''], py: ['Năm trước', (+y - 1) + '-01-01', (+y - 1) + '-12-31'], d90: ['90 ngày qua', D.ymd(new Date(Date.now() - 89 * 864e5)), ''] };
    if (!PER[f.per]) f.per = 'y';
    const [, from, to] = PER[f.per];
    const KS = [...D.STAGE_ORDER, 'huy'];
    const mine = o => mgr || D.salesOf(o) === S.me.id;
    const agg = {};
    S.orders.filter(o => o.partner_id && mine(o) && (!from || String(o.order_date) >= from) && (!to || String(o.order_date).slice(0, 10) <= to)).forEach(o => {
      const a = (agg[o.partner_id] ||= { n: 0, v: 0, late: 0, k: {} });
      const k = D.stageOf(o), x = (a.k[k] ||= { n: 0, v: 0 });
      x.n += 1; x.v += Number(o.total) || 0;
      if (k !== 'huy') { a.n += 1; a.v += Number(o.total) || 0; }
      if (D.isOverdue(o)) a.late += 1;
    });
    const A = c => agg[c.id] || { n: 0, v: 0, late: 0, k: {} };
    const rows = S.customers.filter(c => agg[c.id] || (mgr ? true : c.salesperson_id === S.me.id));
    const tot = {}; KS.forEach(k => { tot[k] = { n: 0, v: 0 }; Object.values(agg).forEach(a => { tot[k].n += a.k[k]?.n || 0; tot[k].v += a.k[k]?.v || 0; }); });
    const openKs = ['bao_gia', 'dam_phan', 'cho_duyet', 'don_ban', 'xuat_kho', 'da_giao'];
    v.innerHTML = `<div class="page-head"><div><h1>Khách hàng theo giai đoạn</h1><p class="sub">Mỗi khách đang có bao nhiêu đơn ở từng giai đoạn, từ báo giá tới thu đủ tiền. Đơn tính theo ngày đơn trong kỳ đã chọn${mgr ? '' : ', chỉ đơn của bạn'}.</p></div>
        <select id="kgdp" aria-label="Kỳ" style="max-width:180px">${Object.entries(PER).map(([k, [l]]) => `<option value="${k}" ${f.per === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="kgd-kpi">${KS.map(k => `<a href="#/ban-hang/giai-doan" style="--c:${D.STAGES[k].c}"><span class="small">${esc(D.STAGES[k].label)}</span><b class="num">${num(tot[k].n)}</b><span class="small muted">${D.short(tot[k].v)}</span></a>`).join('')}</div>
      <div id="lv"></div>`;
    $('#kgdp', v).onchange = e => { f.per = e.target.value; stageReport(v); };
    const stageCols = KS.flatMap(k => [
      { key: 'n:' + k, label: D.STAGES[k].label, get: c => A(c).k[k]?.n || 0, align: 'r', fmt: x => (x ? num(x) : ''), sum: true },
      { key: 'v:' + k, label: D.STAGES[k].label + ' (giá trị)', get: c => A(c).k[k]?.v || 0, align: 'r', sum: true, optional: 'hide' }
    ]);
    D.listView($('#lv', v), {
      key: 'kgd', title: 'Khách hàng theo giai đoạn', hideTitle: true,
      rows: () => rows, model: 'customer', rowHref: c => `#/khach-hang/${c.id}`,
      defaultOrder: (a, b) => A(b).v - A(a).v || a.name.localeCompare(b.name, 'vi'),
      columns: [
        { key: 'name', label: 'Khách hàng', get: c => c.name, render: c => `<b>${esc(c.name)}</b>`, required: true },
        { key: 'owner', label: 'Phụ trách', get: c => D.ownerName(c), phoneAlways: true },
        { key: 'prov', label: 'Tỉnh (mới)', get: c => c.province || '', optional: 'hide' },
        { key: 'prov_old', label: 'Tỉnh cũ', get: c => c.province_old || '', optional: 'hide' },
        { key: 'life', label: 'Vòng đời', get: c => D.LIFE[D.lifecycleOf(c)].label, render: c => D.pill(D.LIFE[D.lifecycleOf(c)].label, D.LIFE[D.lifecycleOf(c)].c) },
        ...stageCols,
        { key: 'open', label: 'Đang mở', get: c => openKs.reduce((m, k) => m + (A(c).k[k]?.n || 0), 0), align: 'r', fmt: x => (x ? num(x) : ''), sum: true },
        { key: 'late', label: 'Quá hạn', get: c => A(c).late, align: 'r', render: c => (A(c).late ? `<b class="owe">${num(A(c).late)}</b>` : ''), sum: true },
        { key: 'total_n', label: 'Tổng đơn', get: c => A(c).n, align: 'r', fmt: num, sum: true, optional: 'hide' },
        { key: 'total_v', label: 'Doanh số', get: c => A(c).v, align: 'r', sum: true, metaSum: true }
      ],
      card: c => `<div class="ct-card"><span class="avatar ct-av" style="background:${D.LIFE[D.lifecycleOf(c)].c}">${esc(D.initials(c.name))}</span><div class="ct-b"><b class="ct-n">${esc(c.name)}</b><span class="ct-tags">${KS.filter(k => A(c).k[k]?.n).map(k => D.pill(`${D.STAGES[k].label} ${A(c).k[k].n}`, D.STAGES[k].c)).join('') || '<span class="small muted">Không có đơn trong kỳ</span>'}</span><span class="small">${esc([D.ownerName(c), tinhGon(c)].filter(Boolean).join(' · '))}</span><span class="small ct-foot">${A(c).n ? `${num(A(c).n)} đơn · ${D.short(A(c).v)}` : ''}${A(c).late ? ` · <b class="owe">${num(A(c).late)} quá hạn</b>` : ''}</span></div></div>`,
      searchFields: [{ key: 'name', label: 'Khách hàng', get: c => c.name }, { key: 'prov', label: 'Tỉnh', get: c => [c.province, c.province_old].filter(Boolean) }],
      filters: [
        { key: 'co', group: 'Đơn', label: 'Có đơn trong kỳ', fn: c => A(c).n > 0 || !!A(c).k.huy },
        { key: 'mo', group: 'Đơn', label: 'Có đơn đang mở', fn: c => openKs.some(k => A(c).k[k]?.n) },
        { key: 'tre', group: 'Đơn', label: 'Có đơn quá hạn', fn: c => A(c).late > 0 },
        { key: 'chuathu', group: 'Đơn', label: 'Đã giao, chưa thu đủ', fn: c => !!A(c).k.da_giao?.n },
        { key: 'mat', group: 'Đơn', label: 'Có đơn huỷ / mất', fn: c => !!A(c).k.huy?.n },
        ...KS.map(k => ({ key: 'gd:' + k, group: 'Giai đoạn', label: D.STAGES[k].label, fn: c => !!A(c).k[k]?.n })),
        ...Object.entries(D.LIFE).map(([k, x]) => ({ key: 'lf:' + k, group: 'Vòng đời', label: x.label, fn: c => D.lifecycleOf(c) === k })),
        ...(mgr ? [{ key: 'own:none', group: 'Phụ trách', label: 'Chưa giao nhân viên', fn: c => !c.salesperson_id }] : [])
      ],
      defaultFilters: ['co'],
      groupBys: [{ key: 'owner', label: 'Nhân viên phụ trách', get: c => D.ownerName(c) || 'Chưa giao' },
        { key: 'life', label: 'Vòng đời', get: c => D.LIFE[D.lifecycleOf(c)].label, sortKey: c => Object.keys(D.LIFE).indexOf(D.lifecycleOf(c)) },
        { key: 'prov', label: 'Tỉnh (mới)', get: c => c.province || 'Chưa rõ' }, { key: 'prov_old', label: 'Tỉnh cũ', get: c => c.province_old || 'Chưa rõ' },
        { key: 'grp', label: 'Nhóm khách', get: c => c.cust_group || 'Chưa phân nhóm' },
        { key: 'far', label: 'Giai đoạn xa nhất', get: c => { const k = [...KS].reverse().find(x => x !== 'huy' && A(c).k[x]?.n); return k ? D.STAGES[k].label : 'Chỉ có đơn huỷ / chưa có đơn'; } }],
      presets: [
        { label: 'Đơn từng giai đoạn theo nhân viên', view: 'pivot', filters: ['co'], groups: ['owner'] },
        { label: 'Doanh số theo nhân viên', view: 'graph', filters: ['co'], gv: { x: 'owner', m: 'total_v', type: 'hbar' } },
        { label: 'Đã giao chưa thu đủ, theo khách', view: 'graph', filters: ['chuathu'], gv: { x: 'name', m: 'v:da_giao', type: 'hbar' } },
        { label: 'Đơn quá hạn, theo nhân viên', view: 'graph', filters: ['tre'], gv: { x: 'owner', m: 'late', type: 'hbar' } }
      ],
      pivotRow: 'owner', pivotMeasure: 'total_v'
    });
  }

  // Module Liên hệ dùng lại form: route = đường dẫn gốc, title = tên trên đường dẫn quay lại
  D.partnerView = (v, kind, id, route, title) => { const pc = { ...P[kind], route, title }; return id ? detail(v, pc, id) : partnerForm(v, pc, null); };
  const router = pc => (v, [b]) => (b === 'vong-doi' && pc.kind === 'customer' ? D.lifeBoardPage(v) : b === 'giai-doan' && pc.kind === 'customer' ? stageReport(v) : b === 'moi' ? partnerForm(v, pc, null) : b ? detail(v, pc, Number(b)) : list(v, pc));
  D.routes['khach-hang'] = router(P.customer);
  D.routes['nha-cung-cap'] = router(P.supplier);
})();
