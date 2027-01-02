// LeanDMS: phần dùng chung (tiện ích, trạng thái, tính toán kho và công nợ, bảng trượt, xuất Excel)
(() => {
  'use strict';
  const D = (window.DMS = {});
  D.C = window.DMS_CONFIG || {};
  D.APP = D.C.appName || 'LeanDMS';
  // Logo LeanDMS: chữ L trắng + 3 cột tăng dần (gọn, số liệu đi lên) trên nền xanh thương hiệu
  D.logo = (size = 40) => `<svg class="lean-logo" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#1559d6"/><path d="M16 14h9v27h23v9H16z" fill="#fff"/><rect x="30" y="30" width="5" height="7" rx="1.5" fill="#9fc2ff"/><rect x="38" y="23" width="5" height="14" rx="1.5" fill="#cfe0ff"/><rect x="46" y="15" width="5" height="22" rx="1.5" fill="#fff"/></svg>`;

  // ---------- Tiện ích ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('vi-VN');
  const money = n => nf.format(Math.round(Number(n) || 0)) + '\u00a0₫'; // khoảng trắng không ngắt: ký hiệu ₫ không rơi xuống dòng riêng
  const num = n => nf.format(Math.round((Number(n) || 0) * 100) / 100);
  const short = n => { n = Number(n) || 0; const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' tỷ' : a >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' tr' : a >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)); };
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0).toString().replace('.', ',') + '%';
  const parseMoney = s => Number(String(s ?? '').replace(/[^\d]/g, '')) || 0;
  const parseQty = s => { const v = Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.')); return isFinite(v) ? v : 0; };
  const fmtMoneyInput = n => (Number(n) ? nf.format(Math.round(n)) : '');
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => ymd(new Date());
  const fmtDate = s => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
  const fmtDT = iso => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
  const daysSince = s => Math.floor((new Date(today() + 'T00:00:00') - new Date(String(s).slice(0, 10) + 'T00:00:00')) / 864e5);
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const match = (q, ...parts) => { q = norm(q).trim(); if (!q) return true; const h = norm(parts.join(' ')); return q.split(/\s+/).every(w => h.includes(w)); };
  const initials = n => String(n || '?').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase();
  const go = path => { location.hash = '#/' + path; };
  const sum = (a, f) => a.reduce((s, x) => s + (Number(typeof f === 'function' ? f(x) : x[f]) || 0), 0);
  Object.assign(D, { $, $$, esc, money, num, short, pct, parseMoney, parseQty, fmtMoneyInput, ymd, today, fmtDate, fmtDT, daysSince, norm, match, initials, go, sum });

  // ---------- Từ điển trạng thái ----------
  D.DOCS = {
    order: {
      type: 'order', route: 'ban-hang', name: 'Đơn bán', one: 'đơn bán', partnerRoute: 'khach-hang', partnerLabel: 'Khách hàng',
      partnersKey: 'customers', listKey: 'orders', payDir: 'thu', payFk: 'order_id', partnerFk: 'customer_id', payVerb: 'Thu tiền', paidLabel: 'Đã thu', leftLabel: 'Còn phải thu',
      STATUS: {
        moi: { label: 'Báo giá', c: 'var(--s-moi)' }, da_xac_nhan: { label: 'Đã chốt', c: 'var(--s-xn)' },
        dang_giao: { label: 'Đang giao', c: 'var(--s-giao)' }, hoan_tat: { label: 'Đã giao', c: 'var(--s-ht)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' }
      },
      flow: ['moi', 'da_xac_nhan', 'dang_giao', 'hoan_tat'],
      next: { moi: ['da_xac_nhan', 'Xác nhận đơn'], da_xac_nhan: ['dang_giao', 'Xuất kho'], dang_giao: ['hoan_tat', 'Đã giao xong'] },
      final: ['hoan_tat', 'huy'], counted: ['da_xac_nhan', 'dang_giao', 'hoan_tat'], stockOn: ['dang_giao', 'hoan_tat'],
      priceOf: p => p.price
    },
    purchase: {
      type: 'purchase', route: 'mua-hang', name: 'Đơn mua', one: 'đơn mua', partnerRoute: 'nha-cung-cap', partnerLabel: 'Nhà cung cấp',
      partnersKey: 'suppliers', listKey: 'purchases', payDir: 'chi', payFk: 'purchase_id', partnerFk: 'supplier_id', payVerb: 'Trả tiền NCC', paidLabel: 'Đã trả', leftLabel: 'Còn phải trả',
      STATUS: {
        nhap: { label: 'Nháp', c: 'var(--s-moi)' }, da_dat: { label: 'Đã đặt hàng', c: 'var(--s-xn)' },
        da_nhan: { label: 'Đã nhận hàng', c: 'var(--s-ht)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' }
      },
      flow: ['nhap', 'da_dat', 'da_nhan'],
      next: { nhap: ['da_dat', 'Xác nhận đặt hàng'], da_dat: ['da_nhan', 'Nhận hàng vào kho'] },
      final: ['da_nhan', 'huy'], counted: ['da_nhan'], stockOn: ['da_nhan'],
      priceOf: p => p.cost
    }
  };
  // Lý do phiếu kho; pnl = tính vào lời lỗ như một khoản chi phí
  D.REASON = {
    mua: { t: 'nhap', label: 'Nhập mua' }, tra_ban: { t: 'nhap', label: 'Khách trả / huỷ đơn' }, nhap_khac: { t: 'nhap', label: 'Nhập khác, tồn đầu kỳ', manual: true },
    ban: { t: 'xuat', label: 'Xuất bán' }, tra_mua: { t: 'xuat', label: 'Trả nhà cung cấp' },
    hang_hong: { t: 'xuat', label: 'Hàng hỏng, hết hạn', manual: true, pnl: true }, qua_tang: { t: 'xuat', label: 'Quà tặng, khuyến mãi', manual: true, pnl: true },
    noi_bo: { t: 'xuat', label: 'Dùng nội bộ', manual: true, pnl: true }, xuat_khac: { t: 'xuat', label: 'Xuất khác', manual: true, pnl: true },
    bao_hanh: { t: 'xuat', label: 'Xuất bảo hành, đổi mới', manual: true, pnl: true },
    chuyen_kho: { t: 'noi_bo', label: 'Chuyển kho nội bộ', manual: true },
    // Bản 1.1.82 (GY_1226_773, 774; SQL 42): đủ các dạng nhập, xuất. g = nhóm trong ô chọn
    nhap_tra_bh: { t: 'nhap', label: 'Hàng trả: bảo hành', manual: true, g: 'Hàng trả, sửa chữa' },
    nhap_sua: { t: 'nhap', label: 'Hàng khách gửi sửa chữa', manual: true, g: 'Hàng trả, sửa chữa' },
    nhap_muon: { t: 'nhap', label: 'Nhận lại hàng cho mượn, trưng bày', manual: true, g: 'Khác' },
    nhap_phe_lieu: { t: 'nhap', label: 'Thu hồi phế liệu', manual: true, g: 'Khác' },
    nhap_thua: { t: 'nhap', label: 'Hàng thừa khi kiểm đếm', manual: true, g: 'Khác' },
    sua_co_phi: { t: 'xuat', label: 'Trả hàng sửa chữa có phí', manual: true, g: 'Hàng trả, sửa chữa' },
    sua_khong_phi: { t: 'xuat', label: 'Trả hàng sửa chữa không phí', manual: true, g: 'Hàng trả, sửa chữa' },
    phe_lieu_bo: { t: 'xuat', label: 'Hỏng, bỏ phế liệu', manual: true, pnl: true, g: 'Hàng trả, sửa chữa' },
    cho_muon: { t: 'xuat', label: 'Cho mượn, trưng bày', manual: true, g: 'Khác' },
    hang_mau: { t: 'xuat', label: 'Hàng mẫu, dùng thử', manual: true, pnl: true, g: 'Khác' },
    mat_mat: { t: 'xuat', label: 'Mất mát, thất lạc', manual: true, pnl: true, g: 'Khác' }
  };
  // Bản 1.1.82 (GY_1226_784): đơn đến từ đâu (cột orders.kenh, SQL 42)
  D.KENH = { truc_tiep: 'Trực tiếp', zalo: 'Zalo', fanpage: 'Fanpage', tiktok: 'TikTok', shopee: 'Shopee', youtube: 'YouTube', web: 'Đơn web', khac: 'Khác' };
  D.MOVE = Object.fromEntries([...Object.entries(D.REASON).map(([k, r]) => [k, r.label]), ['kiem_ke', 'Kiểm kê']]);
  D.PICK = {
    nhap: { label: 'Nháp', c: 'var(--gray)' }, san_sang: { label: 'Sẵn sàng', c: 'var(--s-moi)' },
    hoan_tat: { label: 'Hoàn tất', c: 'var(--s-ht)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' }
  };
  D.COUNT = { nhap: { label: 'Đang đếm', c: 'var(--s-moi)' }, da_ap_dung: { label: 'Đã áp dụng', c: 'var(--s-ht)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' } };
  D.CAT = {
    thu: { ban_hang: 'Khách hàng trả', ncc_hoan: 'NCC hoàn tiền', thu_khac: 'Thu nhập khác' },
    chi: { mua_hang: 'Trả nhà cung cấp', hoan_khach: 'Hoàn tiền khách', hoa_hong: 'Chi hoa hồng', mat_bang: 'Thuê mặt bằng', luong: 'Lương, thưởng', van_chuyen: 'Vận chuyển', marketing: 'Quảng cáo, marketing', dien_nuoc: 'Điện, nước, internet', thue_phi: 'Thuế, phí', bao_hanh: 'Chi phí bảo hành', chi_khac: 'Chi phí khác' }
  };
  // Chi phí hoạt động = phiếu chi không phải trả NCC và không phải chi hoa hồng (hoa hồng tính dồn tích theo đơn)
  D.isExpense = p => p.direction === 'chi' && !['mua_hang', 'hoa_hong', 'hoan_khach'].includes(p.category || 'mua_hang');
  // Phiếu gắn đối tác: thu bán hàng / hoàn tiền khách gắn khách; trả NCC / NCC hoàn tiền gắn NCC. Chỉ tác động công nợ, không vào lời lỗ
  D.PARTNER_CAT = { ban_hang: 'customer', hoan_khach: 'customer', mua_hang: 'supplier', ncc_hoan: 'supplier' };
  // Dấu của phiếu với công nợ: +1 giảm nợ (khách trả, mình trả NCC), -1 tăng lại nợ (hoàn tiền)
  D.paySign = (p, kind) => (kind === 'customer' ? (p.direction === 'thu' ? 1 : -1) : (p.direction === 'chi' ? 1 : -1));
  // Số đã thu (trả) của từng chứng từ: phiếu gắn đơn tính thẳng; phiếu không gắn đơn tự trừ vào đơn cũ nhất còn nợ (như đối trừ của Odoo)
  D.allocPaid = (kind, docs, payments, counted) => {
    const docFk = kind === 'customer' ? 'order_id' : 'purchase_id', fk = kind === 'customer' ? 'customer_id' : 'supplier_id';
    const out = {}, pool = {};
    payments.forEach(x => {
      if (!(x[docFk] || x[fk])) return;
      const v = Number(x.amount) * D.paySign(x, kind);
      if (x[docFk]) out[x[docFk]] = (out[x[docFk]] || 0) + v;
      else pool[x[fk]] = (pool[x[fk]] || 0) + v;
    });
    docs.filter(d => counted.includes(d.status) && d.partner_id && pool[d.partner_id] > 0)
      .sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id)
      .forEach(d => { const left = Number(d.total) - (out[d.id] || 0); if (left <= 0) return; const use = Math.min(left, pool[d.partner_id]); out[d.id] = (out[d.id] || 0) + use; pool[d.partner_id] -= use; });
    return out;
  };

  // ---------- Chiết khấu ----------
  D.lineAmt = i => (i.amount != null ? Number(i.amount) : Math.round(Number(i.qty) * Number(i.price) * (1 - (Number(i.discount) || 0) / 100)));
  // % chiết khấu dòng lưu tới 8 chữ số thập phân; hiển thị tối đa 2 chữ số
  D.pctRound = x => Math.round((Number(x) || 0) * 1e8) / 1e8;
  // Bản 1.1.10 (GY-1226-016, 017): chiết khấu chồng "20+5" = giảm 20% rồi giảm tiếp 5% trên giá còn lại = 24%.
  // Trả { eff: % thực tế, txt: '20+5' (rỗng nếu chỉ 1 mức) } hoặc null nếu sai
  D.chainPct = s => {
    const raw = String(s ?? '').replace(/%/g, '').trim(); if (!raw) return null;
    const parts = raw.split('+').map(x => x.trim());
    if (parts.some(x => !/^\d+([.,]\d+)?$/.test(x))) return null;
    const ns = parts.map(x => Number(x.replace(',', '.')));
    if (ns.some(x => x > 100)) return null;
    const eff = D.pctRound((1 - ns.reduce((m, p) => m * (1 - p / 100), 1)) * 100);
    return { eff, txt: ns.length > 1 ? ns.map(D.pctTxt).join('+') : '' };
  };
  D.pctTxt = x => String(Math.round((Number(x) || 0) * 100) / 100).replace('.', ',');
  // Kiểm hạn mức chiết khấu nhân viên, cùng công thức với hàm lưu đơn (store.js):
  // chiết khấu do bảng giá / chính sách đang hiệu lực không tính vào hạn mức
  D.discountCheck = (customerId, items, date, orderDisc, max) => {
    const allowL = i => Math.max(max, Number(D.suggestLineDiscount(customerId || null, i.product_id || null, Number(i.qty), date)?.percent || 0));
    const amt = (i, d) => Math.round(Number(i.qty) * Number(i.price) * (1 - (Number(d) || 0) / 100));
    const list = items.reduce((s, i) => s + Number(i.qty) * Number(i.price), 0);
    const sub = items.reduce((s, i) => s + amt(i, i.discount), 0);
    const overLines = items.filter(i => Number(i.discount || 0) > allowL(i) + 1e-6).map(i => ({ ...i, allow: allowL(i) }));
    const allowedSub = items.reduce((s, i) => s + amt(i, Math.min(Number(i.discount || 0), allowL(i))), 0);
    const ruleO = Number(D.suggestOrderDiscount(allowedSub, date)?.percent || 0);
    const allowedPct = list ? (list - allowedSub * (1 - ruleO / 100)) / list * 100 : 0;
    const totalPct = list ? (list - sub + Number(orderDisc || 0)) / list * 100 : 0;
    const overTotal = totalPct > Math.max(max, allowedPct) + 0.01;
    return { overLines, overTotal, totalPct, allowedPct: Math.max(max, allowedPct), over: !!overLines.length || overTotal };
  };
  D.DISC_KIND = { khach: 'Theo khách hàng', san_pham: 'Theo sản phẩm (khuyến mãi)', so_luong: 'Theo số lượng mua', don_hang: 'Theo giá trị đơn' };
  D.ruleActive = (r, date) => r.active && (!r.from_date || date >= r.from_date) && (!r.to_date || date <= r.to_date);
  // Chiết khấu dòng gợi ý: lấy mức cao nhất trong các chính sách đang hiệu lực khớp khách / sản phẩm / số lượng
  D.suggestLineDiscount = (customerId, productId, qty, date) => {
    // Khách có bảng giá khớp quy tắc thì dùng bảng giá (như Odoo); không thì dùng chính sách chiết khấu cũ
    const pr = D.priceRule ? D.priceRule(customerId, productId, qty, date) : null;
    if (pr && (pr.pricelist && (D.S.pricelist_items || []).length)) return pr;
    const hits = (D.S.discount_rules || []).filter(r => D.ruleActive(r, date) && (
      (r.kind === 'khach' && customerId && r.customer_id === customerId) ||
      (r.kind === 'san_pham' && productId && r.product_id === productId) ||
      (r.kind === 'so_luong' && productId && (!r.product_id || r.product_id === productId) && Number(qty) >= Number(r.min_qty))));
    return hits.reduce((best, r) => (!best || Number(r.percent) > Number(best.percent) ? r : best), null);
  };
  D.suggestOrderDiscount = (amount, date) => (D.S.discount_rules || []).filter(r => r.kind === 'don_hang' && D.ruleActive(r, date) && amount >= Number(r.min_amount))
    .reduce((best, r) => (!best || Number(r.percent) > Number(best.percent) ? r : best), null);

  // ================= Bảng giá (pricelist) như Odoo Sales =================
  // Mỗi khách gắn 1 bảng giá (không gắn thì dùng bảng giá mặc định). Quy tắc áp theo thứ tự: sản phẩm > brand > tất cả,
  // trong cùng mức thì số lượng tối thiểu lớn hơn và "thứ tự" nhỏ hơn được ưu tiên. compute: pct (giảm %), fixed (giá cố định),
  // minus (giảm tiền mỗi đơn vị), promo (mua X tặng Y)
  D.PL_COMPUTE = { pct: 'Giảm % trên giá niêm yết', fixed: 'Giá cố định', minus: 'Giảm tiền mỗi đơn vị', promo: 'Mua X tặng Y' };
  D.PL_APPLY = { all: 'Tất cả sản phẩm', categ: 'Theo danh mục', brand: 'Theo brand', product: 'Theo sản phẩm' };
  D.pricelistOf = customerId => {
    const c = customerId && (D.S.customers || []).find(x => x.id === customerId);
    const pls = (D.S.pricelists || []).filter(p => p.active !== false);
    return (c && c.pricelist_id && pls.find(p => p.id === c.pricelist_id)) || pls.find(p => p.is_default) || null;
  };
  const plActive = (r, date) => (!r.from_date || date >= r.from_date) && (!r.to_date || date <= r.to_date);
  const plMatch = (r, p, qty, date) => plActive(r, date) && Number(qty) >= Number(r.min_qty || 0) &&
    (r.apply === 'all' || (r.apply === 'brand' && p && r.brand_id === p.brand_id) || (r.apply === 'categ' && p && D.inCateg(p, r.categ_id)) || (r.apply === 'product' && p && r.product_id === p.id));
  // Như Odoo: sản phẩm > danh mục (danh mục con cụ thể hơn thắng danh mục cha) > brand > tất cả
  const plRank = r => (r.apply === 'product' ? 0 : r.apply === 'categ' ? 1 - D.categDepth(r.categ_id) / 100 : r.apply === 'brand' ? 2 : 3);
  D.plItemText = r => {
    const p = r.apply === 'product' ? (D.S.products || []).find(x => x.id === r.product_id)?.name : r.apply === 'brand' ? (D.S.brands || []).find(b => b.id === r.brand_id)?.name : r.apply === 'categ' ? (r.categ_id ? 'Danh mục ' + D.categFull(r.categ_id) : '') : 'Tất cả';
    const ch = r.compute === 'pct' && /CK\s*([\d.,]+%?(?:\s*\+\s*[\d.,]+%?)+)/i.exec(r.note || ''), cc = ch && D.chainPct(ch[1]);
    const v = r.compute === 'pct' ? (cc && Math.abs(cc.eff - Number(r.value)) < 1e-6 ? `giảm ${cc.txt.split('+').join('%+')}%` : `giảm ${D.num(r.value)}%`) : r.compute === 'fixed' ? `giá ${D.money(r.value)}` : r.compute === 'minus' ? `giảm ${D.money(r.value)}/đv` : `mua ${D.num(r.buy_qty)} tặng ${D.num(r.free_qty)}`;
    return `${p || '?'}: ${v}${Number(r.min_qty) ? ` từ ${D.num(r.min_qty)}` : ''}`;
  };
  // Quy tắc giá áp cho 1 dòng (không tính khuyến mãi tặng hàng)
  D.priceRule = (customerId, productId, qty, date) => D.priceRuleIn(D.pricelistOf(customerId), productId, qty, date);
  // Như trên nhưng với 1 bảng giá cho trước (vd bảng giá giao cộng tác viên)
  D.priceRuleIn = (pl, productId, qty, date) => {
    if (!pl) return null;
    const p = (D.S.products || []).find(x => x.id === productId);
    const hits = (D.S.pricelist_items || []).filter(r => r.pricelist_id === pl.id && r.compute !== 'promo' && plMatch(r, p, qty, date))
      .sort((a, b) => plRank(a) - plRank(b) || Number(b.min_qty || 0) - Number(a.min_qty || 0) || Number(a.sequence || 10) - Number(b.sequence || 10));
    if (!hits.length) return null;
    const r = hits[0], list = Number(p?.price || 0);
    let pct = r.compute === 'pct' ? Number(r.value) : list > 0 ? (r.compute === 'fixed' ? (1 - Number(r.value) / list) * 100 : Number(r.value) / list * 100) : 0;
    // Giữ % tới 8 chữ số để giá cố định / giảm tiền ra đúng tới đồng (làm tròn 2 chữ số làm lệch vài đồng, lệch tăng theo số lượng)
    pct = Math.max(0, Math.min(100, D.pctRound(pct)));
    return { percent: pct, name: `${pl.name} · ${D.plItemText(r)}`, pricelist: pl, item: r, net: list > 0 ? Math.round(list * (1 - pct / 100)) : 0 };
  };
  // Khuyến mãi tặng hàng: số lượng được tặng cho 1 dòng
  D.promoFor = (customerId, productId, qty, date) => {
    const pl = D.pricelistOf(customerId); if (!pl || !productId) return null;
    const p = (D.S.products || []).find(x => x.id === productId);
    const r = (D.S.pricelist_items || []).filter(x => x.pricelist_id === pl.id && x.compute === 'promo' && Number(x.buy_qty) > 0 && plMatch(x, p, qty, date)).sort((a, b) => plRank(a) - plRank(b))[0];
    if (!r) return null;
    const free = Math.floor(Number(qty) / Number(r.buy_qty)) * Number(r.free_qty);
    return free > 0 ? { free, rule: r, name: r.note || D.plItemText(r) } : { free: 0, rule: r, name: r.note || D.plItemText(r) };
  };

  // ================= Giai đoạn bán hàng (Kanban đơn bán) =================
  D.STAGES = {
    bao_gia: { label: 'BG mục tiêu', c: 'var(--s-moi)', sla: 3 }, dam_phan: { label: 'Đàm phán', c: 'var(--indigo)', sla: 5 },
    cho_duyet: { label: 'Chờ duyệt giá', c: 'var(--orange)', sla: 1 }, don_ban: { label: 'Đã chốt', c: 'var(--s-xn)', sla: 2 },
    xuat_kho: { label: 'Đang giao', c: 'var(--s-giao)', sla: 3 }, da_giao: { label: 'Đã giao', c: 'var(--s-ht)', sla: 15 },
    thu_du: { label: 'Đã thu đủ', c: 'var(--good)', sla: 0 }, huy: { label: 'Huỷ / mất đơn', c: 'var(--s-huy)', sla: 0 }
  };
  D.STAGE_ORDER = ['bao_gia', 'dam_phan', 'cho_duyet', 'don_ban', 'xuat_kho', 'da_giao', 'thu_du'];
  D.HELP = { gia: 'Giá, chiết khấu', ton_kho: 'Tồn kho, hàng về', giao_hang: 'Giao hàng', cong_no: 'Công nợ khách', ky_thuat: 'Kỹ thuật, sản phẩm', khac: 'Khác' };
  D.LOST = { gia_cao: 'Giá cao hơn nơi khác', het_hang: 'Hết hàng, giao trễ', khach_hoan: 'Khách hoãn, chưa cần', hang_khac: 'Chọn hãng khác', cong_no: 'Vướng công nợ', tra_hang: 'Khách trả hàng', nhap_sai: 'Lập nhầm, trùng đơn', khac: 'Khác' };
  D.slaDays = k => Number((D.S.settings?.stage_sla || {})[k] ?? D.STAGES[k]?.sla ?? 0);
  D.stageOf = o => {
    if (o.status === 'moi') return o.approval_state === 'can_duyet' ? 'cho_duyet' : o.stage || 'bao_gia';
    if (o.status === 'da_xac_nhan') return 'don_ban';
    if (o.status === 'dang_giao') return 'xuat_kho';
    if (o.status === 'hoan_tat') return D.calc.payState(D.DOCS.order, o).left <= 0.5 ? 'thu_du' : 'da_giao';
    return 'huy';
  };
  // Thời điểm vào giai đoạn hiện tại (từ nhật ký giai đoạn, không sửa được); "Đã thu đủ" lấy ngày phiếu thu làm đủ
  D.stageSince = o => {
    const k = D.stageOf(o);
    const logs = (D.S.order_stages || []).filter(x => x.doc_id === o.id);
    if (k === 'thu_du') {
      const giao = logs.filter(x => x.stage === 'da_giao').pop()?.at || o.updated_at;
      const pays = (D.S.payments || []).filter(p => p.order_id === o.id).map(p => p.pay_date + 'T12:00:00').sort();
      return [giao, pays.pop() || giao].sort().pop();
    }
    return logs.filter(x => x.stage === k).pop()?.at || o.updated_at || o.created_at;
  };
  D.stageDays = o => Math.max(0, Math.floor((Date.now() - new Date(D.stageSince(o)).getTime()) / 864e5));
  D.isOverdue = o => { const k = D.stageOf(o), s = D.slaDays(k); return !!s && !['thu_du', 'huy'].includes(k) && D.stageDays(o) > s; };
  // Thời gian đã nằm ở từng giai đoạn của 1 đơn: [{stage, from, to, days}]
  D.stageTimeline = o => {
    const logs = (D.S.order_stages || []).filter(x => x.doc_id === o.id).sort((a, b) => a.at.localeCompare(b.at));
    return logs.map((l, i) => { const to = logs[i + 1]?.at || null; return { stage: l.stage, from: l.at, to, by: l.by, days: ((to ? new Date(to) : new Date()) - new Date(l.at)) / 864e5 }; });
  };

  // ================= Vòng đời khách (thay module CRM) =================
  D.LIFE = {
    tiem_nang: { label: 'Tiềm năng', c: 'var(--gray)', d: 'Chưa có đơn chốt' }, moi: { label: 'Khách mới', c: 'var(--s-moi)', d: 'Đơn đầu tiên trong 30 ngày' },
    dang_mua: { label: 'Đang mua', c: 'var(--good)', d: 'Mua đều theo chu kỳ' }, ngu_dong: { label: 'Ngủ đông', c: 'var(--indigo)', d: 'Trên 60 ngày không mua' },
    nguy_co: { label: 'Có nguy cơ', c: 'var(--orange)', d: 'Trên 45 ngày không mua' }, mat: { label: 'Mất giao dịch', c: 'var(--bad)', d: 'Trên 90 ngày không mua' }
  };
  // Nút Micro nhập giọng nói tiếng Việt miễn phí (Web Speech API) cho Sales đi thị trường
  D.micAttach = ta => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || !ta || ta.parentElement?.querySelector('.mic-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn sm mic-btn'; btn.title = 'Nói tiếng Việt để nhập chữ'; btn.textContent = '🎤 Nói';
    let rec = null;
    btn.onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = 'vi-VN'; rec.interimResults = false;
      btn.textContent = '⏹ Đang nghe...'; btn.classList.add('primary');
      rec.onresult = e => { const t = e.results?.[0]?.[0]?.transcript || ''; if (t) ta.value = (ta.value ? ta.value.trimEnd() + ' ' : '') + t; ta.dispatchEvent(new Event('input', { bubbles: true })); };
      rec.onerror = () => D.toast('Không nghe rõ hoặc chưa cấp quyền Micro', 'bad');
      rec.onend = () => { rec = null; btn.textContent = '🎤 Nói'; btn.classList.remove('primary'); };
      rec.start();
    };
    ta.after(btn);
  };
  D.custStats = c => {
    const os = (D.S.orders || []).filter(o => o.partner_id === c.id && D.DOCS.order.counted.includes(o.status)).sort((a, b) => a.order_date.localeCompare(b.order_date));
    const dates = [...new Set(os.map(o => o.order_date))];
    const gaps = dates.slice(1).map((d, i) => (new Date(d) - new Date(dates[i])) / 864e5);
    const cycle = gaps.length ? Math.round(gaps.reduce((s, x) => s + x, 0) / gaps.length) : 0;
    const last = dates[dates.length - 1] || '', first = dates[0] || '';
    return { orders: os, n: os.length, first, last, cycle, since: last ? D.daysSince(last) : null, sinceFirst: first ? D.daysSince(first) : null, revenue: D.sum(os, 'total') };
  };
  D.lifecycleCalc = c => {
    const s = D.custStats(c);
    if (!s.n) return 'tiem_nang';
    if (s.since > 90) return 'mat';
    if (s.since > 60) return 'ngu_dong';
    if (s.sinceFirst <= 30) return 'moi';
    if (s.since > 45) return 'nguy_co';
    return 'dang_mua';
  };
  D.SUP_LIFE = {
    tiem_nang: { label: 'Chưa nhập hàng', c: 'var(--gray)', d: 'Chưa có đơn mua nhận hàng' }, moi: { label: 'NCC mới', c: 'var(--s-moi)', d: 'Đơn nhập đầu tiên trong 30 ngày' },
    dang_nhap: { label: 'Đang nhập', c: 'var(--good)', d: 'Nhập đều theo chu kỳ' }, cham: { label: 'Lâu chưa nhập', c: 'var(--orange)', d: 'Quá 1,5 lần chu kỳ nhập' },
    ngung: { label: 'Ngừng giao dịch', c: 'var(--bad)', d: 'Trên 180 ngày không nhập' }
  };
  D.supStats = s => {
    const os = (D.S.purchases || []).filter(o => o.partner_id === s.id && D.DOCS.purchase.counted.includes(o.status)).sort((a, b) => a.order_date.localeCompare(b.order_date));
    const dates = [...new Set(os.map(o => o.order_date))];
    const gaps = dates.slice(1).map((d, i) => (new Date(d) - new Date(dates[i])) / 864e5);
    const cycle = gaps.length ? Math.round(gaps.reduce((a, x) => a + x, 0) / gaps.length) : 0;
    const last = dates[dates.length - 1] || '', first = dates[0] || '';
    return { orders: os, n: os.length, first, last, cycle, since: last ? D.daysSince(last) : null, sinceFirst: first ? D.daysSince(first) : null, value: D.sum(os, 'total') };
  };
  D.supLifeOf = s => {
    const st = D.supStats(s);
    if (!st.n) return 'tiem_nang';
    if (st.since > 180) return 'ngung';
    if (st.sinceFirst <= 30) return 'moi';
    if (st.since > Math.max((st.cycle || 30) * 1.5, 30)) return 'cham';
    return 'dang_nhap';
  };
  // Vòng đời luôn do app tự tính từ lịch sử mua, không ai đặt tay được
  D.lifecycleOf = c => D.lifecycleCalc(c);

  // ================= Brand, hình ảnh =================
  D.brandOf = p => (p && p.brand_id ? (D.S.brands || []).find(b => b.id === p.brand_id) : null);

  // ================= Danh mục sản phẩm (cha / con như product.category của Odoo) =================
  D.categById = id => (id ? (D.S.product_categories || []).find(c => c.id === id) || null : null);
  // Chuỗi tổ tiên từ gốc tới danh mục id (chặn vòng lặp nếu dữ liệu lỗi)
  D.categChain = id => { const out = []; let c = D.categById(id); while (c && out.length < 20 && !out.includes(c)) { out.unshift(c); c = D.categById(c.parent_id); } return out; };
  D.categFull = id => D.categChain(id).map(c => c.name).join(' / ');
  D.categDepth = id => D.categChain(id).length;
  D.categOf = p => (p && p.categ_id ? D.categById(p.categ_id) : null);
  D.categName = p => (p && p.categ_id ? D.categFull(p.categ_id) : '');
  D.categRootName = p => (p && p.categ_id ? D.categChain(p.categ_id)[0]?.name || '' : '');
  // Sản phẩm thuộc danh mục id hoặc bất kỳ danh mục con nào của nó
  D.inCateg = (p, id) => !!(p && p.categ_id && id && D.categChain(p.categ_id).some(c => c.id === id));
  // Danh mục và mọi danh mục con (để chặn chọn cha vòng lặp, đếm sản phẩm)
  D.categDescendants = id => { const set = new Set([id]); let grew = true; while (grew) { grew = false; (D.S.product_categories || []).forEach(c => { if (c.parent_id && set.has(c.parent_id) && !set.has(c.id)) { set.add(c.id); grew = true; } }); } return set; };
  // Danh sách đã sắp theo tên đầy đủ: [[id, 'Cha / Con'], ...] cho ô chọn
  D.categOptions = (exclude = null) => { const ex = exclude ? D.categDescendants(exclude) : new Set(); return (D.S.product_categories || []).filter(c => !ex.has(c.id)).map(c => [c.id, D.categFull(c.id)]).sort((a, b) => a[1].localeCompare(b[1], 'vi')); };
  // Doanh số / số lượng theo danh mục: gom về danh mục gốc (level 1) hoặc danh mục đầy đủ
  D.categLabel = (productId, root = true) => { const p = (D.S.products || []).find(x => x.id === productId); return (root ? D.categRootName(p) : D.categName(p)) || 'Chưa có danh mục'; };
  // Ảnh thu nhỏ: có ảnh thì hiện ảnh, không có thì ô màu + chữ viết tắt
  D.thumb = (src, name, size = 40, cls = '') => src
    ? `<img class="thumb ${cls}" src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async">`
    : `<span class="thumb ph ${cls}" style="width:${size}px;height:${size}px" aria-hidden="true">${esc(D.initials(name || '?'))}</span>`;
  // Chọn ảnh từ máy, thu nhỏ còn tối đa max px (giữ tỉ lệ), nén WebP/JPEG; trả về data URL
  // Lỗi đọc ảnh: ảnh HEIC của iPhone thì Chrome / Edge trên máy tính chưa đọc được, nói rõ cách xử lý
  D.imgErr = file => (/heic|heif/i.test((file && (file.type + ' ' + file.name)) || '')
    ? 'Ảnh HEIC (ảnh iPhone) trình duyệt này chưa đọc được. Mở bằng Safari, hoặc đổi ảnh sang JPG / PNG rồi chọn lại (trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất).'
    : 'Không đọc được ảnh. Chọn ảnh JPG, PNG hoặc WebP.');
  D.pickImage = (max = 640) => new Promise((ok, fail) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const file = inp.files?.[0]; if (!file) return fail(new Error('Chưa chọn ảnh'));
      if (file.size > 15 * 1024 * 1024) return fail(new Error('Ảnh quá lớn (tối đa 15 MB)'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        let out = cv.toDataURL('image/webp', 0.82);
        if (!out.startsWith('data:image/webp')) out = cv.toDataURL('image/jpeg', 0.84);
        ok(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); fail(new Error(D.imgErr(file))); };
      img.src = url;
    };
    inp.click();
  });
  // Lưu ảnh: bản thật đưa lên kho ảnh Supabase (trả về đường dẫn), chạy thử giữ data URL
  D.saveImage = (folder, dataUrl, max) => (D.Store.mode === 'demo' ? D.shrinkData(dataUrl, max || 240) : D.Store.uploadImage(folder, dataUrl));
  // 1.1.19: ảnh data: thành Blob để tải lên (không dùng fetch(dataUrl), CSP chặn)
  D.dataToBlob = dataUrl => { const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(String(dataUrl || '')); if (!m) throw new Error('Ảnh không hợp lệ'); const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); return new Blob([b], { type: m[1] }); };
  D.shrinkData = (dataUrl, max) => new Promise(ok => {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/webp', 0.78)); };
    img.onerror = () => ok(dataUrl); img.src = dataUrl;
  });

  D.maxStaffDiscount = () => Number(D.S.settings?.staff_max_discount ?? 10);

  // ---------- Hoa hồng ----------
  D.COMM = {
    bao_gia: { label: 'Chưa tính (báo giá)', c: 'var(--gray)' }, tam_tinh: { label: 'Tạm tính', c: 'var(--s-moi)' },
    du_dieu_kien: { label: 'Đủ điều kiện chi', c: 'var(--orange)' }, da_chi: { label: 'Đã chi', c: 'var(--s-ht)' }, huy: { label: 'Huỷ (đơn huỷ)', c: 'var(--s-huy)' }
  };
  D.COMM_BASE = { doanh_thu: 'Doanh thu hàng', lai_gop: 'Lãi gộp' };
  D.COMM_APPLY = { nhan_vien: 'Nhân viên', ctv: 'Cộng tác viên', tat_ca: 'Tất cả' };
  D.commBase = (o, base) => {
    const rev = Number(o.total) - Number(o.shipping_fee || 0);
    return base === 'lai_gop' ? rev - sum(o.items || [], i => Number(i.qty) * Number(i.unit_cost || 0)) : rev;
  };
  D.commAmount = (l, o) => (l.payment_id ? Number(l.paid_amount) : Math.max(0, Math.round(D.commBase(o, l.base) * Number(l.rate) / 100)));
  D.commStatus = (l, o) => {
    if (!o || o.status === 'huy') return l.payment_id ? 'da_chi' : 'huy';
    if (l.payment_id) return 'da_chi';
    if (o.status === 'moi') return 'bao_gia';
    return D.calc.payState(D.DOCS.order, o)?.left <= 0 ? 'du_dieu_kien' : 'tam_tinh';
  };
  D.commOf = orderId => (D.S.commissions || []).filter(l => l.doc_id === orderId);
  D.recipientKey = l => (l.recipient_type === 'ctv' ? 'a' + l.agent_id : 'u' + l.profile_id);
  // Lời lỗ theo kỳ (dồn tích): doanh thu tính theo ngày đơn đã xác nhận, giá vốn theo giá vốn lúc bán,
  // chi phí theo ngày phiếu chi, hàng xuất khác và chênh lệch kiểm kê theo ngày ghi sổ kho
  D.pnlOf = (data, from, to) => {
    const inP = d => d && String(d).slice(0, 10) >= from && String(d).slice(0, 10) <= to;
    const counted = ['da_xac_nhan', 'dang_giao', 'hoan_tat'];
    const os = data.orders.filter(o => counted.includes(o.status) && inP(o.order_date));
    const listGoods = Math.round(sum(os, o => sum(o.items || [], i => Number(i.qty) * Number(i.price))));
    const goods = sum(os, 'subtotal'), ship = sum(os, 'shipping_fee'), disc = sum(os, 'discount'), revenue = sum(os, 'total');
    const lineDisc = listGoods - goods;
    const byOrder = {};
    (data.commissions || os.flatMap(o => o.commissions || [])).forEach(l => { (byOrder[l.doc_id] ||= []).push(l); });
    const commission = sum(os, o => sum(byOrder[o.id] || [], l => D.commAmount(l, o)));
    const cogs = Math.round(sum(os, o => sum(o.items || [], i => Number(i.qty) * Number(i.unit_cost || 0))));
    const expenses = {};
    data.payments.filter(p => D.isExpense(p) && inP(p.pay_date)).forEach(p => { expenses[p.category] = (expenses[p.category] || 0) + Number(p.amount); });
    const stockOut = {};
    data.moves.filter(m => D.REASON[m.kind]?.pnl && inP(m.move_date)).forEach(m => { stockOut[m.kind] = (stockOut[m.kind] || 0) + Math.round(-m.qty * m.unit_cost); });
    const countDiff = Math.round(sum(data.moves.filter(m => m.kind === 'kiem_ke' && inP(m.move_date)), m => m.qty * m.unit_cost));
    const otherIncome = sum(data.payments.filter(p => p.direction === 'thu' && p.category === 'thu_khac' && inP(p.pay_date)), 'amount');
    const gross = revenue - cogs;
    const opex = sum(Object.values(expenses), x => x), outCost = sum(Object.values(stockOut), x => x);
    return { from, to, orders: os.length, listGoods, lineDisc, goods, ship, disc, revenue, cogs, gross, commission, expenses, opex, stockOut, outCost, countDiff, otherIncome, net: gross - commission - opex - outCost + countDiff + otherIncome };
  };
  // ---------- Vị trí, lô, tồn chi tiết (quant) ----------
  D.locName = id => { const l = (D.S.locations || []).find(x => x.id === id); return l ? l.code : 'Không rõ'; };
  D.locFull = id => { const l = (D.S.locations || []).find(x => x.id === id); return l ? `${l.code} · ${l.name}` : 'Không rõ'; };
  // Bản 1.1.74 (GY_1226_724, 725): đơn vị TK / TPT trên khách, kho, đơn bán. Máy chủ chưa chạy SQL 39 thì ẩn các ô này
  // GY_1226_984..987: chữ trong ô tự nhỏ lại cho vừa khi rời ô (đang gõ giữ 16px để iPhone không tự phóng to)
  D.vuaChu = root => {
    const vua = e => { e.style.fontSize = ''; for (let c = 15; c >= 10 && e.scrollWidth > e.clientWidth + 1; c--) e.style.fontSize = c + 'px'; };
    root.querySelectorAll('input:not([type]),input[type=text]').forEach(e => { requestAnimationFrame(() => vua(e)); e.addEventListener('focus', () => { e.style.fontSize = ''; }); e.addEventListener('blur', () => vua(e)); });
  };
  // GY_1226_991..998: ô nhiều dòng tự cao theo chữ
  D.tuGian = root => {
    const gian = e => { if (!e.offsetParent) return; e.style.height = 'auto'; e.style.height = e.scrollHeight + 2 + 'px'; };
    const tat = () => requestAnimationFrame(() => root.querySelectorAll('textarea').forEach(gian));
    root.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') gian(e.target); });
    root.addEventListener('click', tat); tat();
  };
  D.DON_VI = { TK: 'Thành Khang', TPT: 'Trường Phú Thành' };
  D.coDonVi = () => D.Store?.mode === 'demo' || (D.S.locations || []).some(l => 'don_vi' in l);
  // Bản 1.1.82 (GY_1226_742, 743): xem theo công ty. Chưa chọn đơn vị thì tính vào Thành Khang (đơn, khách cũ đều của Thành Khang)
  D.dvOf = x => x?.don_vi || 'TK';
  // GY_1226_1050, 1051, 1057: một dòng cho biết ai phụ trách khách và khách thuộc công ty nào
  // GY_1226_1087: chỉ tên người phụ trách, thêm TK hoặc TPT khi hồ sơ đã chọn
  D.chuKhach = c => (c ? [c.salesperson_id ? D.nameOf(c.salesperson_id) : 'Chưa giao', D.coDonVi() && D.DON_VI[c.don_vi] ? c.don_vi : ''].filter(Boolean).join(' · ') : '');
  // Tệp phiếu giao đã ký: chỉ nhận đường dẫn trong kho tệp riêng (bản chạy thử dùng data:), bỏ mọi link ngoài
  D.tepKy = msgs => (msgs || []).flatMap(m => (Array.isArray(m.values?.files) ? m.values.files : []))
    .filter(f => f && typeof f.path === 'string' && (D.Store.mode === 'demo' ? /^data:(image\/(png|jpe?g|webp|gif)|application\/pdf)[;,]/ : /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/).test(f.path))
    .map(f => ({ path: f.path, name: String(f.name || 'Phiếu giao'), size: Number(f.size) || 0, type: String(f.type || '') }));
  // Bản 1.1.82 (GY_1226_749): đổi link xem Google Sheet thành link đọc CSV (chỉ nhận docs.google.com), và tách CSV có ngoặc kép
  D.gsheetCsv = url => {
    const m = String(url || '').match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
    if (!m) return '';
    const g = String(url).match(/[#?&]gid=(\d+)/);
    return `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&headers=0${g ? '&gid=' + g[1] : ''}`;
  };
  D.csvRows = text => {
    const rows = []; let row = [], cell = '', q = false;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  };
  D.DV_XEM = [['', 'Tất cả'], ['TPT', 'TPT'], ['TK', 'TK']];
  D.donViOpts = trong => [['', trong], ...Object.entries(D.DON_VI).map(([k, t]) => [k, `${k} · ${t}`])];
  D.khoMacDinh = () => { const ls = (D.S.locations || []).filter(l => l.active !== false); return ls.find(l => l.id === Number(D.S.settings?.default_location_id))?.id || ls.map(l => l.id).sort((a, b) => a - b)[0] || null; };
  D.khoDonVi = dv => { const ls = dv ? (D.S.locations || []).filter(l => l.active !== false && l.don_vi === dv).sort((a, b) => a.id - b.id) : []; return ls.find(l => l.id === D.khoMacDinh()) || ls[0] || null; };
  D.quants = () => {
    const m = new Map();
    D.S.moves.forEach(x => { const k = x.product_id + '|' + x.location_id + '|' + (x.lot || ''); m.set(k, (m.get(k) || 0) + Number(x.qty)); });
    return [...m.entries()].map(([k, q]) => { const [pid, loc, ...lot] = k.split('|'); return { product_id: +pid, location_id: +loc, lot: lot.join('|'), qty: Math.round(q * 100) / 100 }; });
  };
  D.qtyAt = (pid, loc, lot) => Math.round(D.S.moves.filter(m => m.product_id === pid && (loc == null || m.location_id === loc) && (lot == null || (m.lot || '') === lot)).reduce((s, m) => s + Number(m.qty), 0) * 100) / 100;
  D.lockDate = () => (D.S.closings || []).reduce((m, c) => (c.to_date > m ? c.to_date : m), '');
  D.isLocked = date => !!date && !!D.lockDate() && String(date).slice(0, 10) <= D.lockDate();
  D.METHOD = { tien_mat: 'Tiền mặt', chuyen_khoan: 'Chuyển khoản', khac: 'Khác' };
  // CK1 và CK2 tối đa. Mã DL là đơn cũ, giữ mức cũ; mã DC theo bảng chính sách hạng (GY_0127_642), đơn lập lúc nào theo mức lúc đó, máy chủ kiểm lại
  const CK_CU = { DLA: [10, 5], DLB: [15, 3], DLC: [20, 3], DLD: [20, 5], DLE: [25, 3], LE: [5, 5], DA1: [0, 0], DA2: [0, 0], DA3: [0, 0] };
  const DC_GOC = { A: [150e6, '10+5%', 10, 5], B: [200e6, '15+5%', 15, 5], C: [300e6, '20+5%', 20, 5], D: [500e6, '25+3%', 25, 3], E: [1e9, 'riêng'] };
  D.hangDc = luc => { const s = D.S.settings?.hang_nganh || {}; if (D.S.settings?.hang_dc_mo !== true) return DC_GOC; const cu = luc && (s.dc_cu || []).filter(x => new Date(x.den) > new Date(luc)).sort((a, b) => new Date(a.den) - new Date(b.den))[0]; return cu?.dc || s.dc || DC_GOC; };
  D.mucCk = (g, luc) => { const m = /^DC([A-Z])$/.exec(g || ''); if (!m) return Object.hasOwn(CK_CU, g) ? CK_CU[g] : null; const x = D.hangDc(luc)[m[1]]; return x && x[2] != null ? [Number(x[2]), Number(x[3]) || 0] : null; };
  // 02/01/2027: nhóm DLA..DLE đổi tên thành DCA..DCE (đại lý điện cơ). Chiết khấu và máy chủ vẫn nhận mã gốc DL, nên đổi về mã gốc khi tính, hiện thì theo tên mới
  // Máy chủ đã nhận chính sách 2027 (SQL 57) thì đơn mới dùng thẳng mã DC: A 10+5, B 15+5, C 20+5, D 25+3, E duyệt riêng (không tự áp). Đơn cũ giữ mã DL trong nguồn giá
  D.hangCk = g => { const x = String(g || '').trim().toUpperCase(); return D.S.settings?.ck_dai_ly_2027 === true ? x : x.replace(/^DC([A-E])$/, 'DL$1'); };
  D.tenHang = g => (/^DL[A-E]$/.test(g || '') && (D.S.master_items || []).some(m => m.kind === 'nhom_khach' && m.name === 'DC' + g[2]) ? 'DC' + g[2] : g);
// GY_0127_600, 615, 616: một khách có tối đa bốn chính sách, mỗi ngành một (cột nhom_nganh, SQL 58). cust_group là nhóm chính
  D.nhieuNganh = () => D.S.settings?.kh_nhieu_nganh === true;
  D.NGANH = [['dc', 'Điện cơ'], ['nc', 'Nông cơ'], ['mh', 'Máy hàn'], ['da', 'Dự án, khác']];
  D.nganhNhom = g => { const x = String(g || '').trim().toUpperCase(); return !x ? '' : /^D[CL]/.test(x) ? 'dc' : x.startsWith('NC') ? 'nc' : x.startsWith('MH') ? 'mh' : 'da'; };
  D.nhomNganh = c => { const o = { ...(c?.nhom_nganh && typeof c.nhom_nganh === 'object' ? c.nhom_nganh : {}) }, k = D.nganhNhom(c?.cust_group); if (k && !o[k]) o[k] = c.cust_group; return Object.fromEntries(Object.entries(o).filter(([, v]) => v)); };
  D.nhomTxt = c => (D.nhieuNganh() ? D.NGANH.map(([k]) => D.nhomNganh(c)[k]).filter(Boolean).join(' · ') : c?.cust_group || '');
  // Bảng mức từng hạng, người giao chỉ tiêu điền (cài đặt hang_nganh); nông cơ, máy hàn chưa điền thì chưa có mức
  D.bangHang = k => (Object.fromEntries(Object.entries((k === 'dc' ? D.hangDc() : D.S.settings?.hang_nganh?.[k]) || {}).filter(([, v]) => Array.isArray(v) && Number(v[0]) > 0).map(([h, v]) => [h, [Number(v[0]), String(v[1] || '')]])));
  D.hangKhach = c => { const m = String(c?.cust_group || '').trim().toUpperCase().match(/^(DC|DL|NC|MH)([A-Z])$/); return m ? D.bangHang(D.nganhNhom(m[0]))[m[2]] || null : null; };
  // GY_0127_624, anh Hai chốt 02/01/2027: hạn mức tiền nợ tự cấp = mục tiêu năm : 360 x số ngày được nợ x hệ số K của khách (máy chủ tính, ở đây để xem trước). Chỉ tính mục tiêu đã chốt hoặc do người giao chỉ tiêu đặt, để sales không tự nâng hạn mức
  D.K_NO = [['0.5', '0,5', 'Khách mới, chưa có lịch sử thanh toán'], ['1', '1', 'Mua từ 6 tháng, trễ không quá 15 ngày'], ['3', '3', 'Mua từ 6 tháng, đúng hạn hoặc trễ không quá 7 ngày'], ['5', '5', 'Khách chiến lược, nhập tập trung theo mùa vụ']];
  D.hanMucTu = (muc, ngay, k) => (muc > 0 && ngay > 0 ? Math.round(muc * ngay / 360 * (Number(k) || 0.5) / 1e5) * 1e5 : null);
  D.suaHanMuc = () => (D.nhieuNganh() ? D.giaoCty() : D.isMgr());
  // Nhóm khách để lọc và giao chỉ tiêu (GY_0127_541, 542)
  D.SEG = { dai_ly: 'Đại lý DC', dai_ly_nc: 'Đại lý NC', du_an: 'Dự án' };
  D.custSeg = c => { const g = String(c?.cust_group || '').trim().toUpperCase(); return /^D[CL]/.test(g) ? 'dai_ly' : g.startsWith('NC') ? 'dai_ly_nc' : g.startsWith('DA') ? 'du_an' : ''; };
  D.ROLE = { admin: 'Admin', quan_ly: 'Quản trị hiệu suất', nhan_vien: 'KTKD' };   // GY_0127_568, 569: KTKD là nhân viên khai thác kinh doanh
  D.pill = (label, c) => `<span class="pill" style="--c:${c}">${esc(label)}</span>`;
  D.statusPill = (cfg, s) => D.pill(cfg.STATUS[s]?.label || s, cfg.STATUS[s]?.c || 'var(--gray)');

  // ---------- Trạng thái ứng dụng ----------
  const S = (D.S = {
    me: null, master_items: [], customer_markets: [], customer_photos: [], sales_programs: [], program_joins: [], sales_teams: [], sales_team_members: [], sales_goals: [], warranty_claims: [], feedback: [], product_categories: [], sales_visits: [], sales_targets: [], payroll_runs: [], inventory_counts: [], brands: [], pricelists: [], pricelist_items: [], order_stages: [], customer_stages: [], profiles: [], customers: [], suppliers: [], products: [], orders: [], purchases: [], pickings: [], counts: [], payments: [], moves: [], closings: [],
    locations: [], picking_ops: [],
    discount_rules: [], agents: [], commission_plans: [], commissions: [], settings: {}, loadedAt: 0,
    f: {}, period: '30'
  });
  D.isAdmin = () => S.me?.role === 'admin';
  D.isMgr = () => S.me?.role === 'quan_ly' || S.me?.role === 'admin';
  // Nhân viên bán hàng của đơn (như user_id của Odoo): mặc định người lập, Quản lý đổi được. Doanh số, hoa hồng tính theo người này
  D.salesOf = o => o.salesperson_id || o.created_by;
  // ---------- Bản 9.2: phân quyền số liệu (Khang 06/12/2026) ----------
  // Giá vốn, lãi gộp, biên lợi nhuận, lời lỗ, giá trị tồn theo giá vốn: chỉ tài khoản có cờ "Xem lợi nhuận" (profiles.see_margin).
  // Quản lý mặc định KHÔNG thấy. Cờ chỉ người đang có cờ bật cho người khác (SQL 13 chặn tự cấp).
  D.canSettings = () => D.isMgr() && !S.me?.no_settings;   // bản 9.5: Quản lý không có quyền Cài đặt
  D.canSeeMargin = () => D.isAdmin() || !!(S.me && S.me.see_margin && S.me.role === 'quan_ly');
  // Góp ý: chỉ mở duy nhất cho Admin và tài khoản anh Hai (Mr. Huth); ở chế độ dùng thử cho phép Quản lý test
  D.canFeedback = () => D.isAdmin() || S.me?.id === '8767931c-f097-4b91-b57c-916d76a96d9e' || !!((D.Store?.trial || D.Store?.mode === 'demo') && D.isMgr());
  // Thông tin thiết bị đang dùng (id ổn định trong localStorage + tên thiết bị đọc được)
  D.deviceInfo = () => {
    let did = '';
    try {
      did = localStorage.getItem('leandms-did') || '';
      if (!did) {
        did = (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
        localStorage.setItem('leandms-did', did);
      }
    } catch (_) { did = 'browser-session'; }
    const ua = navigator.userAgent || '';
    const app = (window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone) ? 'App' : 'Web';
    const platform = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android' : /Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : 'Máy tính';
    const browser = /CriOS|Chrome/i.test(ua) && !/Edg/i.test(ua) ? 'Chrome' : /Edg/i.test(ua) ? 'Edge' : /Safari/i.test(ua) ? 'Safari' : 'Trình duyệt';
    const screen = `${window.innerWidth}×${window.innerHeight}`;
    return {
      device_id: did,
      platform,
      browser,
      screen,
      app_version: D.APP_VERSION || '',
      device_label: `${platform} (${app === 'App' ? 'App' : browser}) · ${screen}`
    };
  };
  // Nhân viên chỉ thấy doanh thu của mình: ngay khi tải dữ liệu, chỉ giữ đơn bán của mình (mình bán hoặc mình tạo),
  // tiền thu, hoa hồng, hoá đơn, lịch sử giai đoạn gắn với các đơn đó. Mọi màn (danh sách, 360 khách, báo cáo, trợ lý) tự tính trên phần này.
  D.scopeStaff = () => {
    const me = S.me.id;
    const ownO = o => D.salesOf(o) === me || o.created_by === me;
    // GY_0127_516: giữ thứ hạng doanh số của đội để xếp Đội sales, không đưa con số của người khác ra màn
    const gon = (S.orders || []).map(o => [D.salesOf(o), D.dvOf(o), o.order_date, o.status, Number(o.total || 0) - Number(o.shipping_fee || 0)]);
    D.thuHang = (a, b, dv) => { const t = {}; gon.forEach(([nv, k, d, st, x]) => { if (d >= a && d <= b && (!dv || k === dv) && D.DOCS.order.counted.includes(st)) t[nv] = (t[nv] || 0) + x; }); const xep = Object.keys(t).sort((x, z) => t[z] - t[x]); return id => { const i = xep.indexOf(id); return i < 0 ? 999 : i; }; };
    S.orders = (S.orders || []).filter(ownO);
    const oid = new Set(S.orders.map(o => o.id));
    const myCust = new Set((S.customers || []).filter(c => c.salesperson_id === me).map(c => c.id));
    S.orders.forEach(o => { if (o.partner_id) myCust.add(o.partner_id); });
    S.payments = (S.payments || []).filter(p => p.created_by === me || (p.order_id && oid.has(p.order_id)) || (!p.order_id && p.direction === 'thu' && p.customer_id && myCust.has(p.customer_id)));
    S.commissions = (S.commissions || []).filter(c => c.profile_id === me || (c.recipient_type !== 'nhan_vien' && oid.has(c.doc_id)));
    S.invoices = (S.invoices || []).filter(x => oid.has(x.order_id));
    S.order_stages = (S.order_stages || []).filter(x => oid.has(x.doc_id));
    S.purchases = (S.purchases || []).filter(x => x.created_by === me);
    S.sales_targets = (S.sales_targets || []).filter(x => x.profile_id === me);
    S.payroll_runs = [];
    S.closings = [];
  };
  // Chế độ dùng thử (1.1.4): chứng từ thật chỉ xem
  D.canEditDoc = (cfg, d) => !(D.Store.trial && d && !d.is_trial) && (D.isMgr() || (d.created_by === S.me.id && !cfg.final.includes(d.status)));
  D.nameOf = id => S.profiles.find(p => p.id === id)?.full_name || 'Không rõ';
  D.filter = (k, init) => (S.f[k] ||= { ...init });

  // pre: lượt tải đã khởi động sẵn từ trước (lúc mở app, chạy song song với việc đọc hồ sơ người dùng)
  // Thứ tự lượt tải: lượt bắt đầu sau luôn thắng. Lượt tải nền chậm về muộn không được ghi đè dữ liệu của lượt mới hơn
  // (vd vừa lưu đơn xong tải lại, trong khi một lượt tải nền cũ hơn còn đang chạy)
  let loadSeq = 0, loadApplied = 0, loadingN = 0;
  const syncBar = () => document.body.classList.toggle('syncing', loadingN > 0);
  D.loadAll = async pre => {
    const seq = ++loadSeq;
    loadingN++; syncBar();
    let data;
    try { data = await ((pre && typeof pre.then === 'function') ? pre : D.Store.loadAll()); }
    finally { loadingN--; syncBar(); }
    if (seq < loadApplied) return false;
    loadApplied = seq;
    Object.assign(S, data, { loadedAt: Date.now() });
    D.calc.reset();
    // Tài khoản bị khoá trong lúc đang mở app: đăng xuất ở lần tải lại kế tiếp
    const me = S.me && S.profiles.find(p => p.id === S.me.id);
    if (S.me && me && me.active === false) { S.f = {}; await D.Store.signOut().catch(() => {}); return; }
    const roleChanged = me && S.me.role !== me.role;
    if (me) S.me = { ...S.me, role: me.role, see_margin: !!me.see_margin, no_settings: !!me.no_settings };
    if (S.me && !D.isMgr()) D.scopeStaff();
    document.body.classList.toggle('nocost', !D.canSeeMargin());
    D.Store?.touchSession?.(D.deviceInfo?.());
    if (roleChanged) document.dispatchEvent(new Event('leandms:account'));
  };
  D.refresh = async force => {
    if (force || Date.now() - S.loadedAt > 20000) await D.loadAll();
    D.Store?.touchSession?.(D.deviceInfo?.());
  };
  // Dữ liệu cũ hơn 90 giây mới tải lại ở nền khi đổi màn.
  let bg = null;
  const dataSig = () => Object.keys(S).filter(k => Array.isArray(S[k])).map(k => {
    const a = S[k]; let m = '';
    for (const r of a) { const u = r && (r.updated_at || r.created_at || r.at || ''); if (u > m) m = u; }
    return k + ':' + a.length + ':' + m;
  }).join('|') + '|' + JSON.stringify(S.settings || {});
  D.revalidate = () => {
    if (bg || Date.now() - S.loadedAt <= 90000) return bg || Promise.resolve(false);
    const before = dataSig();
    bg = D.loadAll().then(ok => ok !== false && dataSig() !== before).catch(() => false).finally(() => { bg = null; });
    return bg;
  };

  // ---------- Tính toán (ghi nhớ đến lần tải lại) ----------
  let memo = {};
  const once = (k, fn) => (k in memo ? memo[k] : (memo[k] = fn()));
  // Hàng hoá có tồn kho; dịch vụ (bảo hành, lắp đặt, vận chuyển...) không có tồn
  D.PKIND = { hang_hoa: 'Hàng hoá', dich_vu: 'Dịch vụ' };
  D.isService = p => (typeof p === 'object' ? p : (S.products || []).find(x => x.id === Number(p)))?.kind === 'dich_vu';
  D.isGoods = p => !D.isService(p);
  // Tên đăng nhập ngắn (vd khanghb) được lưu thành email nội bộ khanghb@dolthai.local; gõ email đầy đủ vẫn được
  D.LOGIN_DOMAIN = (window.DMS_CONFIG && window.DMS_CONFIG.loginDomain) || 'dolthai.local';
  D.loginEmail = v => { v = String(v || '').trim().toLowerCase(); return !v || v.includes('@') ? v : v + '@' + D.LOGIN_DOMAIN; };
  D.loginName = e => { e = String(e || ''); return e.endsWith('@' + D.LOGIN_DOMAIN) ? e.slice(0, -D.LOGIN_DOMAIN.length - 1) : e; };
  D.calc = {
    reset() { memo = {}; },
    onHand: () => once('onHand', () => { const m = {}; S.moves.forEach(x => { m[x.product_id] = (m[x.product_id] || 0) + Number(x.qty); }); return m; }),
    qty: pid => Math.round((D.calc.onHand()[pid] || 0) * 100) / 100,
    // Bản 9.6.1 (góp ý GY-1226-003): khả dụng đặt = tồn hiện tại trừ hàng đã chốt đơn đang chờ xuất (phiếu xuất sẵn sàng), cùng cách tính ô Dự báo
    pendOut: () => once('pendOut', () => { const m = {}; (S.pickings || []).filter(k => k.type === 'xuat' && k.status === 'san_sang').forEach(k => (k.items || []).forEach(i => { if (i.product_id) m[i.product_id] = (m[i.product_id] || 0) + Number(i.qty || 0); })); return m; }),
    avail: pid => Math.round((D.calc.qty(pid) - (D.calc.pendOut()[pid] || 0)) * 100) / 100,
    // Tồn theo vị trí (gộp lô), chỉ vị trí còn hàng, nhiều nhất trước
    locs: pid => (once('locs', () => {
      const m = {};
      D.quants().forEach(q => { const r = (m[q.product_id] = m[q.product_id] || {}); r[q.location_id] = (r[q.location_id] || 0) + q.qty; });
      return Object.fromEntries(Object.entries(m).map(([k, r]) => [k, Object.entries(r).map(([l, q]) => ({ location_id: +l, qty: Math.round(q * 100) / 100 })).filter(x => x.qty > 1e-9).sort((a, b) => b.qty - a.qty)]));
    })[pid] || []),
    // Giá trị tồn hiện tại (bản 7.0, mọi màn dùng chung): số lượng × giá vốn bình quân hiện tại, như định giá AVCO của Odoo.
    // Không cắt tồn âm về 0 (tồn âm hiện giá trị âm để dễ phát hiện); dịch vụ không có giá trị tồn
    value: (pid, qty) => { const p = typeof pid === 'object' ? pid : S.products.find(x => x.id === pid); return !p || D.isService(p) ? 0 : Math.round(Number(qty) * Number(p.cost || 0)); },
    stockValue: () => once('stockValue', () => sum(S.products.filter(D.isGoods), p => D.calc.value(p, D.calc.qty(p.id)))),
    paid: () => once('paid', () => ({
      order: D.allocPaid('customer', S.orders, S.payments, D.DOCS.order.counted),
      purchase: D.allocPaid('supplier', S.purchases, S.payments, D.DOCS.purchase.counted)
    })),
    docPaid: (type, id) => D.calc.paid()[type][id] || 0,
    payState(cfg, d) {
      if (d.status === 'huy') return null;
      const paid = D.calc.docPaid(cfg.type, d.id), left = d.total - paid;
      const thu = cfg.type === 'order';
      if (left <= 0) return { label: thu ? 'Đã thu đủ' : 'Đã trả đủ', c: 'var(--good)', left: 0, paid };
      if (paid > 0) return { label: thu ? 'Thu một phần' : 'Trả một phần', c: 'var(--orange)', left, paid };
      return { label: thu ? 'Chưa thu' : 'Chưa trả', c: 'var(--gray)', left, paid };
    },
    // Công nợ = chứng từ đã ghi nhận (đơn bán đã xác nhận / đơn mua đã nhận) trừ tiền đã thu / trả
    ledger: kind => once('ledger-' + kind, () => {
      const cfg = kind === 'customer' ? D.DOCS.order : D.DOCS.purchase;
      const fk = cfg.partnerFk;
      const out = {};
      const get = id => (out[id] ||= { id, debit: 0, credit: 0, docs: [], pays: [] });
      S[cfg.listKey].forEach(d => { if (d.partner_id && cfg.counted.includes(d.status)) { const r = get(d.partner_id); r.debit += Number(d.total); r.docs.push(d); } });
      S.payments.forEach(p => { if (p[fk] && D.PARTNER_CAT[p.category || (p.direction === 'thu' ? 'ban_hang' : 'mua_hang')] === kind) { const r = get(p[fk]); r.credit += Number(p.amount) * D.paySign(p, kind); r.pays.push(p); } });
      Object.values(out).forEach(r => {
        r.balance = r.debit - r.credit;
        // Tuổi nợ: tiền trả trừ dần vào chứng từ cũ nhất trước (FIFO)
        let pool = r.credit;
        r.aging = [0, 0, 0, 0];
        r.docs.slice().sort((a, b) => a.order_date.localeCompare(b.order_date)).forEach(d => {
          const use = Math.min(pool, d.total); pool -= use;
          const left = d.total - use;
          if (left > 0) { const a = daysSince(d.order_date), B = D.agingBands(); r.aging[a <= B[0] ? 0 : a <= B[1] ? 1 : a <= B[2] ? 2 : 3] += left; }
        });
      });
      return out;
    }),
    balanceOf: (kind, id) => D.calc.ledger(kind)[id]?.balance || 0,
    // Doanh thu, giá vốn của 1 đơn bán
    orderCost: o => sum(o.items || [], i => Number(i.qty) * Number(i.unit_cost || 0)),
    orderRevenue: o => Number(o.total)
  };
  // Bản 9.6 (góp ý anh Thái): nhóm tuổi nợ theo đúng mốc ngày thu của thưởng năng suất (Chính sách lương thưởng, mặc định 15, 29, 60)
  //   aging[0] 1-15, aging[1] 16-29, aging[2] 30-60 (quá hạn), aging[3] từ 61 ngày (trừ thưởng)
  D.agingBands = () => {
    const b = S.settings?.sales_policy?.day_bands;
    return Array.isArray(b) && b.length === 3 && b.every((x, i) => Number(x) > (i ? Number(b[i - 1]) : 0)) && JSON.stringify(b) !== '[15,25,29]' ? b.map(Number) : [15, 29, 60];
  };
  Object.defineProperty(D, 'AGING', { configurable: true, get: () => { const B = D.agingBands(); return [`1 - ${B[0]} ngày`, `${B[0] + 1} - ${B[1]} ngày`, `${B[1] + 1} - ${B[2]} ngày`, `Từ ${B[2] + 1} ngày`]; } });
  D.agingLate = r => r.aging[2] + r.aging[3];   // nợ từ mốc thứ 2 trở đi (mặc định từ 30 ngày)
  D.agingLateTxt = () => `từ ${D.agingBands()[1] + 1} ngày`;
  D.agingBadTxt = () => `từ ${D.agingBands()[2] + 1} ngày`;

  // ---------- Thông báo ----------
  D.toast = (msg, kind = '') => {
    const el = document.createElement('div');
    el.className = `toast glass ${kind}`;
    el.textContent = msg;
    $('#toasts').append(el);
    setTimeout(() => el.remove(), kind === 'bad' ? 5200 : 2800);
  };
  D.attempt = async (fn, okMsg) => {
    try { const r = await fn(); if (okMsg) D.toast(okMsg, 'good'); return r ?? true; }
    catch (e) { console.error(e); D.toast(D.Store.viErr(e), 'bad'); return false; }
  };

  // ---------- Hoàn tác trong biểu mẫu (góp ý anh Hai 06/12/2026: "như Ctrl+Z trong Excel") ----------
  // Ghi lại trạng thái biểu mẫu sau mỗi lần đổi (chọn, tick, gõ xong, thêm/xoá/tách/gộp dòng).
  // Nút "Hoàn tác" trên thanh Lưu lùi từng bước; máy tính bấm Ctrl+Z / ⌘Z. Ô chữ đang gõ dở thì để trình duyệt tự lùi chữ.
  // opts.bar: thanh Lưu để gắn nút; opts.containers(): các khối dòng (dòng hàng) để hoàn tác thêm/xoá dòng; opts.onRestore(): tính lại tổng.
  D.formUndo = (form, opts = {}) => {
    const MAX = 60;
    const ctrls = () => [...form.querySelectorAll('input,select,textarea')].filter(el => el.type !== 'file' && !el.closest('.lsel,.lsel-h'));
    const conts = () => (opts.containers ? opts.containers() : []).filter(Boolean);
    const snap = () => ({
      rows: conts().map(c => [c, [...c.children].map(r => [r, { ...r.dataset }])]),
      vals: ctrls().map(el => [el, el.value, el.checked])
    });
    const same = (a, b) => a.vals.length === b.vals.length && a.rows.length === b.rows.length
      && a.vals.every(([el, v, ch], i) => b.vals[i][0] === el && b.vals[i][1] === v && b.vals[i][2] === ch)
      && a.rows.every(([c, rs], i) => b.rows[i][0] === c && rs.length === b.rows[i][1].length && rs.every(([r, ds], k) => b.rows[i][1][k][0] === r && JSON.stringify(ds) === JSON.stringify(b.rows[i][1][k][1])));
    const stack = [];
    let cur = snap(), busy = false, t = 0;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn sm undo-btn'; btn.hidden = true;
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>Hoàn tác';
    btn.title = "Hoàn tác thao tác vừa rồi (Ctrl+Z)"; btn.setAttribute("aria-label", "Hoàn tác");
    if (opts.bar) { const ref = opts.bar.querySelector('.btn:not(.primary)'); ref ? ref.after(btn) : opts.bar.append(btn); }
    const show = () => { btn.hidden = !stack.length; btn.title = stack.length ? `Hoàn tác (còn ${stack.length} bước, Ctrl+Z)` : ''; };
    const commit = () => {
      clearTimeout(t); if (busy) return;
      const s = snap(); if (same(s, cur)) return;
      stack.push(cur); if (stack.length > MAX) stack.shift(); cur = s; show();
    };
    const restore = s => {
      busy = true;
      s.rows.forEach(([c, rs]) => { c.replaceChildren(...rs.map(([r]) => r)); rs.forEach(([r, ds]) => { Object.keys(r.dataset).forEach(k => { delete r.dataset[k]; }); Object.assign(r.dataset, ds); }); });
      s.vals.forEach(([el, v, ch]) => { if (el.value !== v) el.value = v; if (el.checked !== ch) el.checked = ch; });
      opts.onRestore?.();
      form.dispatchEvent(new Event('change', { bubbles: true }));
      cur = snap(); busy = false;
    };
    const undo = () => {
      commit();
      const s = stack.pop(); if (!s) { D.toast('Không còn gì để hoàn tác'); return; }
      restore(s); show();
      D.toast(stack.length ? `Đã hoàn tác, còn ${stack.length} bước` : 'Đã hoàn tác');
    };
    btn.addEventListener('click', undo);
    form.addEventListener('change', () => { if (!busy) setTimeout(commit, 0); });
    form.addEventListener('input', () => { if (busy) return; clearTimeout(t); t = setTimeout(commit, 700); });
    const mo = new MutationObserver(() => { if (!busy) setTimeout(commit, 0); });
    conts().forEach(c => mo.observe(c, { childList: true }));
    const key = e => {
      if (!form.isConnected) { document.removeEventListener('keydown', key); mo.disconnect(); return; }
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (document.querySelector('#modal .scrim')) return;
      const a = document.activeElement;
      // Đang gõ dở trong ô chữ (chưa ghi bước): để trình duyệt lùi từng chữ như bình thường
      if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && form.contains(a) && !/^(checkbox|radio)$/.test(a.type)) {
        const rec = cur.vals.find(([el]) => el === a);
        if (rec && rec[1] !== a.value) return;
      }
      if (!stack.length && !(a && form.contains(a))) return;
      e.preventDefault(); undo();
    };
    document.addEventListener('keydown', key);
    return { undo, commit, reset: () => { stack.length = 0; cur = snap(); show(); }, get size() { return stack.length; } };
  };

  // ---------- Bảng trượt ----------
  D.sheet = ({ title, sub = '', body, submit = 'Lưu', danger = null, onSubmit, onOpen, wide = false }) => {
    const root = $('#modal');
    $$('#toasts .toast.bad').forEach(t => t.remove());
    root.innerHTML = `<div class="scrim" role="presentation"><form class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <h2>${esc(title)}</h2>${sub ? `<p class="sheet-sub">${sub}</p>` : '<div style="height:12px"></div>'}
      ${body}
      <div class="foot">${danger ? `<button type="button" class="btn danger spacer" data-danger>${esc(danger.label)}</button>` : ''}
        ${onSubmit && submit === 'Đóng' ? '' : '<button type="button" class="btn" data-close>Đóng</button>'}
        ${onSubmit ? `<button class="btn primary" type="submit">${esc(submit)}</button>` : ''}</div>
    </form></div>`;
    const form = $('form', root);
    const onKey = e => { if (e.key === 'Escape') close(); };
    const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); $$('#toasts .toast.bad').forEach(t => t.remove()); };
    document.addEventListener('keydown', onKey);
    $('.scrim', root).addEventListener('mousedown', e => { if (e.target.classList.contains('scrim')) close(); });
    const dc = $('[data-close]', root); if (dc) dc.onclick = close;   // phiếu chỉ xem (nút chính là Đóng) thì không lặp 2 nút Đóng
    if (danger) $('[data-danger]', root).onclick = async () => { if (await danger.run(form)) close(); };
    form.onsubmit = async e => {
      e.preventDefault();
      const btn = $('button[type=submit]', form); btn.disabled = true;
      try { if (await onSubmit(form)) close(); } finally { btn.disabled = false; }
    };
    onOpen?.(form);
    setTimeout(() => $('input:not([type=checkbox]):not([readonly]),select,textarea', form)?.focus(), 30);
    return { close, form };
  };
  D.confirm = (title, text, label = 'Đồng ý', isDanger = true) => new Promise(res => {
    let done = false;
    const s = D.sheet({ title, sub: esc(text), body: '', submit: label, onSubmit: async () => { done = true; res(true); return true; } });
    if (isDanger) $('button[type=submit]', s.form).className = 'btn danger';
    const obs = new MutationObserver(() => { if (!$('#modal').innerHTML) { obs.disconnect(); if (!done) res(false); } });
    obs.observe($('#modal'), { childList: true });
  });
  D.moneyBlur = root => $$('input.money:not(.qty)', root).forEach(el => el.addEventListener('blur', () => { el.value = fmtMoneyInput(parseMoney(el.value)); }));

  // ---------- Giao diện sáng/tối ----------
  D.setTheme = t => {
    try { t === 'auto' ? localStorage.removeItem('dolthai-theme') : localStorage.setItem('dolthai-theme', t); } catch (_) { /* bỏ qua */ }
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  };
  D.curTheme = () => document.documentElement.dataset.theme || 'auto';

  // ---------- Biểu tượng ----------
  const ICON = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/>',
    tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.4"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3.5h16V16"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/>',
    order: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    cart: '<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M2.5 3.5h2.6l2.3 11.2h11.3l2-8H6.2"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.8 3.1 2.6 3.5 5.2"/>',
    box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/><path d="M6 6V5a2 2 0 0 1 2-2h9"/>',
    team: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.3-6 8-6s7 2 8 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    truck: '<path d="M2 6h11v10H2zM13 10h4l3 3v3h-7z"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    inbox: '<path d="M3 13h5l1.5 2.5h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    coins: '<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
  };
  D.icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ''}</svg>`;

  // ---------- Xuất Excel ----------
  D.download = (name, blob) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  const toCsv = rows => {
    if (!rows.length) return '';
    const h = Object.keys(rows[0]);
    const cell = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [h.map(cell).join(','), ...rows.map(r => h.map(k => cell(r[k])).join(','))].join('\r\n');
  };
  D.writeBook = async (name, sheets) => {
    // Xuất file là thao tác đưa dữ liệu ra khỏi hệ thống: ghi vào nhật ký (ai, lúc nào, file gì, bao nhiêu dòng)
    try { D.Store.logEvent?.('xuat_excel', { label: `${name} (${D.num(sheets.reduce((n, x) => n + (x[1]?.length || 0), 0))} dòng)` }); } catch (_) { /* không chặn việc xuất */ }
    try { await D.loadXLSX(); } catch (_) { /* không tải được thì xuất CSV */ }
    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      sheets.forEach(([title, rows]) => {
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '(trống)': '' }]);
        if (rows.length) ws['!cols'] = Object.keys(rows[0]).map(k => ({ wch: Math.min(40, Math.max(k.length + 2, ...rows.slice(0, 200).map(r => String(r[k] ?? '').length + 1))) }));
        XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31));
      });
      XLSX.writeFile(wb, name + '.xlsx');
    } else {
      sheets.forEach(([title, rows]) => D.download(`${name}-${norm(title).replace(/\s+/g, '-')}.csv`, new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' })));
      D.toast('Không tải được thư viện Excel nên đã xuất CSV (mở được bằng Excel)');
    }
  };


  // ---------- Thư viện Excel: chỉ tải khi cần xuất file (nhẹ trang ~880 KB), có mã kiểm tra toàn vẹn ----------
  let xlsxP = null;
  D.loadXLSX = () => window.XLSX ? Promise.resolve() : (xlsxP ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    // Bản 7.0: SheetJS 0.20.3 tự lưu trong repo (0.18.5 trên cdnjs có lỗi khi đọc file Excel độc: CVE-2023-30533, CVE-2024-22363; cdnjs không có bản mới)
    s.src = 'js/vendor/xlsx-0.20.3.full.min.js';
    // WebKit không nạp script file:// có integrity; bản web vẫn kiểm hash của thư viện.
    if (location.protocol !== 'file:') s.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
    s.onload = () => ok(); s.onerror = () => { xlsxP = null; fail(new Error('Không tải được thư viện Excel')); };
    document.head.append(s);
  }));

  // ---------- Mật khẩu: quy tắc chung (giao diện + hàm máy chủ kiểm lại) ----------
  const COMMON_PW = ['12345678', '123456789', '1234567890', 'password', 'password1', 'matkhau', 'matkhau123', 'qwerty123', '11111111', '88888888', '66666666', 'abc12345', 'abcd1234', 'admin123', 'iloveyou', 'leandms', 'dolthai'];
  D.PW_MIN = 10;
  D.pwIssues = (pw, ctx = {}) => {
    const s = String(pw || ''), low = s.toLowerCase(), out = [];
    if (s.length < D.PW_MIN) out.push(`ít nhất ${D.PW_MIN} ký tự`);
    if (!/[a-zA-ZÀ-ỹ]/.test(s) || !/\d/.test(s)) out.push('có cả chữ và số');
    const local = String(ctx.email || '').split('@')[0].toLowerCase();
    if (local.length >= 4 && low.includes(local)) out.push('không chứa tên email');
    if (COMMON_PW.some(c => low.includes(c)) || /^(.)\1+$/.test(s) || /^(0123|1234|2345|abcd)/i.test(s)) out.push('không quá dễ đoán');
    return out;
  };
  // Điểm 0-4 cho thanh độ mạnh
  D.pwScore = (pw, ctx) => {
    const s = String(pw || '');
    if (!s) return 0;
    if (D.pwIssues(s, ctx).length) return 1;
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter(r => r.test(s)).length;
    return Math.min(4, 2 + (s.length >= 14 ? 1 : 0) + (kinds >= 3 ? 1 : 0));
  };
  const PW_LABEL = ['', 'Yếu', 'Tạm được', 'Mạnh', 'Rất mạnh'];
  D.genPassword = () => {
    const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', d = '23456789', all = a + d;
    for (;;) {
      const r = new Uint32Array(12); crypto.getRandomValues(r);
      const p = [...r].map(x => all[x % all.length]).join('');
      if (/\d/.test(p) && /[a-z]/.test(p) && /[A-Z]/.test(p)) return p;
    }
  };
  // Ô nhập mật khẩu có nút Hiện / Ẩn và thanh độ mạnh
  D.pwField = (name, label, opt = {}) => `<label class="field pwf ${opt.wide ? 'wide' : ''}"><span>${esc(label)}</span>
    <span class="pw-wrap"><input name="${name}" type="password" autocomplete="${opt.current ? 'current-password' : 'new-password'}" ${opt.required === false ? '' : 'required'} spellcheck="false" autocapitalize="off"><button type="button" class="pw-eye" aria-label="Hiện mật khẩu" aria-pressed="false">Hiện</button></span>
    ${opt.meter ? `<span class="pw-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="pw-hint small" aria-live="polite">Ít nhất ${D.PW_MIN} ký tự, có cả chữ và số.</span>` : ''}</label>`;
  D.pwBind = (root, ctx = {}) => {
    root.querySelectorAll('.pwf').forEach(f => {
      const inp = f.querySelector('input'), eye = f.querySelector('.pw-eye');
      eye.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.textContent = show ? 'Ẩn' : 'Hiện'; eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'); };
      const meter = f.querySelector('.pw-meter'), hint = f.querySelector('.pw-hint');
      if (!meter) return;
      const upd = () => {
        const sc = D.pwScore(inp.value, ctx), iss = D.pwIssues(inp.value, ctx);
        meter.dataset.s = sc;
        hint.textContent = !inp.value ? `Ít nhất ${D.PW_MIN} ký tự, có cả chữ và số.` : iss.length ? 'Cần ' + iss.join(', ') + '.' : `${PW_LABEL[sc]}.${sc < 4 ? ' Dài hơn hoặc thêm chữ hoa, ký tự đặc biệt để mạnh hơn.' : ''}`;
      };
      inp.addEventListener('input', upd); upd();
    });
  };
  // Hộp hiện mật khẩu tạm 1 lần (sau khi tạo tài khoản / đặt lại), có nút chép
  D.showTempPassword = (who, email, pw) => D.sheet({
    title: 'Mật khẩu tạm của ' + who,
    sub: 'Chỉ hiện 1 lần. Gửi riêng cho người đó (Zalo, gọi điện), không đăng vào nhóm chung. Lần đăng nhập đầu họ phải đổi sang mật khẩu của riêng mình.',
    body: `<dl class="kv"><dt>Tên đăng nhập</dt><dd>${esc(email || '')}</dd><dt>Mật khẩu tạm</dt><dd><code class="tmp-pw">${esc(pw)}</code></dd></dl>
      <div class="actbar" style="margin-top:14px"><button type="button" class="btn tint" id="cppw">Chép tên đăng nhập và mật khẩu</button></div>`,
    submit: 'Đã gửi xong',
    onOpen: form => {
      const b = form.querySelector('#cppw');
      b.onclick = async () => { try { await navigator.clipboard.writeText(`Email: ${email}\nMật khẩu tạm: ${pw}`); b.textContent = 'Đã chép'; } catch (_) { D.toast('Không chép được, hãy bôi đen và chép tay', 'bad'); } };
    },
    onSubmit: () => true
  });
  // Đăng xuất thì xoá sạch dữ liệu đang giữ trong bộ nhớ trang
  D.wipe = () => {
    loadApplied = ++loadSeq;
    Object.keys(S).forEach(k => { if (Array.isArray(S[k])) S[k] = []; });
    Object.assign(S, { f: {}, settings: {}, me: null, loadedAt: 0 });
    D.calc.reset();
  };

  // ---------- Thành phần trang ----------
  // Thanh con của 1 phân hệ (giống menu ngang trong từng app Odoo)
  D.subnav = (items, cur) => `<div class="seg subnav" role="navigation">${items.map(([h, t]) => `<a href="#/${h}" aria-current="${h === cur ? 'page' : 'false'}">${t}</a>`).join('')}</div>`;
  D.SUB = {
    ban: [['ban-hang', 'Đơn bán'], ['khach-hang', 'Khách hàng'], ['chiet-khau', 'Chiết khấu'], ['hoa-hong', 'Hoa hồng']],
    mua: [['mua-hang', 'Đơn mua'], ['nha-cung-cap', 'Nhà cung cấp']],
    kho: [['kho', 'Tổng quan kho'], ['kho/phieu-nhap', 'Phiếu nhập kho'], ['kho/phieu-xuat', 'Phiếu xuất kho'], ['kho/kiem-ke', 'Kiểm kê'], ['kho/nhap-xuat', 'Sổ nhập xuất'], ['san-pham', 'Sản phẩm']],
    no: [['cong-no', 'Phải thu khách hàng'], ['cong-no/nhan-vien', 'Theo nhân viên'], ['cong-no/phai-tra', 'Phải trả NCC'], ['cong-no/phieu', 'Phiếu thu chi']],
    tc: [['lai-lo', 'Lời lỗ theo kỳ'], ['chi-phi', 'Chi phí']]
  };
  D.searchBox = (id, ph, val) => `<label class="search">${D.icon('search')}<input id="${id}" type="search" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="${esc(ph)}" value="${esc(val || '')}" aria-label="${esc(ph)}"></label>`;
  D.debounce = (fn, ms = 140) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  D.empty = (title, text = '') => `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;
  D.routes = {};
})();

// Đưa tab đang chọn vào giữa thanh tab cuộn ngang (điện thoại), không cuộn cả trang
window.DMS.tabIntoView = b => { const bar = b.parentElement; if (!bar || bar.scrollWidth <= bar.clientWidth) return; bar.scrollLeft = b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2; };

// Điện thoại (dưới 640px): bảng chỉ xem 4-9 cột (dòng hàng phiếu kho, lịch sử giá, bảng phân tích...) tự thành thẻ:
// mỗi ô mang nhãn cột (data-l), CSS table.tcard xếp ô đầu làm tiêu đề, các ô còn lại 2 cột "nhãn / giá trị". Không đụng bảng có ô nhập liệu.
(() => {
  const mq = matchMedia('(max-width:640px)');
  let queued = false;
  const cardify = () => {
    queued = false;
    if (!mq.matches) return;
    document.querySelectorAll('#view .tbl-scroll > table:not(.tcard):not(.ledger):not(.cf-tbl), #view .tbl-wrap > table:not(.tcard), #view .sp-wrap > table:not(.tcard):not(.no-card)').forEach(t => {
      if (t.querySelector('input,select,textarea')) return;
      const ths = [...t.querySelectorAll('thead tr:last-child th')].map(th => th.innerText.trim());
      const wrap = t.parentElement, over = wrap.scrollWidth > wrap.clientWidth + 4;
      if (ths.length < 3 || ths.length > 9 || (ths.length === 3 && !over) || (t.classList.contains('pl-tbl') && !t.classList.contains('months'))) return;
      t.classList.add('tcard');
      t.querySelectorAll('tbody tr, tfoot tr').forEach(tr => { let i = 0; [...tr.children].forEach(td => { if (!td.dataset.l && ths[i]) td.dataset.l = ths[i]; i += Number(td.colSpan) || 1; }); });
    });
  };
  const kick = () => { if (!queued) { queued = true; requestAnimationFrame(cardify); } };
  const observer = new MutationObserver(kick);
  document.addEventListener('leandms:account', () => {
    observer.disconnect();
    const view = document.getElementById('view');
    if (view) { observer.observe(view, { childList: true }); kick(); }
  });
  document.addEventListener('leandms:view', kick);
  mq.addEventListener?.('change', kick);
})();

// Bản 8.6.1 (góp ý anh Hai 05/12/2026: "tại tab kho nhảy loạn xạ, gõ tìm tên sp bất tiện"):
// điện thoại / máy tính bảng, ô tìm lọc danh sách ngay tại chỗ. Trước đây gõ 1 chữ là danh sách co lại, trang ngắn đi,
// iPhone kéo trang lên xuống để giữ ô đang gõ trong tầm nhìn nên màn hình giật. Giờ:
// 1) chạm ô tìm: cuộn ô lên đầu màn hình, giữ nguyên chiều cao trang tới khi rời ô (kết quả ít đi cũng không giật);
// 2) bàn phím đang mở (bất kỳ ô nhập chữ nào): ẩn thanh dưới + nút tạo nhanh để không che kết quả;
// 3) ô tìm: tắt tự viết hoa, tự sửa; bàn phím có nút "Tìm", bấm thì đóng bàn phím để xem kết quả.
(() => {
  const touch = matchMedia('(pointer:coarse) and (max-width:899px)');
  const TEXT = /^(text|search|email|tel|url|number|password)$/;
  const isText = el => el && ((el.tagName === 'INPUT' && TEXT.test(el.type || 'text')) || el.tagName === 'TEXTAREA' || el.isContentEditable);
  const isSearch = el => el && el.tagName === 'INPUT' && (el.type === 'search' || /^Tìm/.test(el.placeholder || ''));
  let lockEl = null;
  const release = () => { const v = document.getElementById('view'); if (v) v.style.minHeight = ''; lockEl = null; };
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!touch.matches || !isText(el)) return;
    document.body.classList.add('kb-open');
    const combo = el.getAttribute('role') === 'combobox'; // ô chọn khách / sản phẩm (m2o): danh sách gợi ý cần chỗ phía trên bàn phím
    if (!isSearch(el) && !combo) return;
    el.setAttribute('autocapitalize', 'off'); el.setAttribute('autocorrect', 'off'); el.spellcheck = false;
    if (!combo) el.setAttribute('enterkeyhint', 'search');
    const v = document.getElementById('view');
    // Ô tìm trong bảng chọn (sheet) hoặc trong đầu danh sách đã dính trên cùng thì không cần cuộn
    if (!v || !v.contains(el) || el.closest('.cp, .sheet, .scrim')) return;
    const top = () => el.getBoundingClientRect().top + window.scrollY - 12;
    v.style.minHeight = Math.max(v.offsetHeight, top() - v.getBoundingClientRect().top - window.scrollY + window.innerHeight + 40) + 'px';
    lockEl = el;
    const go = () => { if (document.activeElement === el) window.scrollTo({ top: top(), behavior: 'auto' }); };
    // Bản 9.1: cuộn đúng 1 lần, khi bàn phím đã trượt lên xong (vùng nhìn thấy thôi đổi cỡ), để không giành cuộn với iPhone gây giật
    const vv = window.visualViewport;
    if (!vv) { setTimeout(go, 380); return; }
    let t = 0, done = false;
    const once = () => { if (done) return; done = true; vv.removeEventListener('resize', onRs); go(); };
    const onRs = () => { clearTimeout(t); t = setTimeout(once, 140); };
    vv.addEventListener('resize', onRs);
    setTimeout(once, 650); // bàn phím đã mở sẵn (chuyển từ ô khác sang) thì không có resize
  });
  // Bản 9.1.2: chạm vào ô số (số lượng, đơn giá, số tiền...) thì bôi đen sẵn, gõ là thay số cũ, khỏi bị nối thành "31" hay "500000132.869.976"
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || el.readOnly || el.disabled || !el.value) return;
    if (!(el.type === 'number' || /^(numeric|decimal)$/.test(el.inputMode || el.getAttribute('inputmode') || '') || el.classList.contains('money') || el.classList.contains('qty'))) return;
    setTimeout(() => { if (document.activeElement === el) { try { el.select(); } catch (_) { /* type=number trên vài máy không cho chọn */ } } }, 0);
  });
  document.addEventListener('focusout', e => {
    setTimeout(() => {
      if (isText(document.activeElement)) return;
      document.body.classList.remove('kb-open');
      if (lockEl === e.target) release();
    }, 120);
  });
  // Bản 1.1.10 (video anh Hai 06/12/2026, trang Sản phẩm: mất thanh dưới, không thoát ra được, cuối trang bị cắt):
  // iPhone có lúc đóng bàn phím mà ô nhập không mất focus (kéo Trung tâm điều khiển, ra app khác rồi vào lại, bấm Enter ở ô tìm),
  // nên không có focusout và lớp kb-open (ẩn thanh dưới, nút +) bị kẹt; lớp lv-sheet-open (khoá cuộn, ẩn nút) cũng có thể kẹt khi danh sách vẽ lại.
  // Tự hồi phục: khi vùng nhìn thấy đổi cỡ, quay lại app, chuyển trang hoặc chạm màn hình thì so lại với trạng thái thật.
  const vv = window.visualViewport; let maxH = vv ? vv.height : 0;
  const kbShown = () => !vv || vv.height < maxH - 120;
  const heal = full => {
    if (!touch.matches) return;
    const b = document.body, el = document.activeElement;
    if (vv) maxH = Math.max(maxH, vv.height);
    if (b.classList.contains('kb-open') && (!isText(el) || (full && !kbShown()))) { b.classList.remove('kb-open'); if (lockEl) release(); }
    else if (full && isText(el) && kbShown()) b.classList.add('kb-open');
    if (b.classList.contains('lv-sheet-open') && !document.querySelector('.lv .spanel:not([hidden])')) b.classList.remove('lv-sheet-open');
  };
  window.DMS.healChrome = heal;
  let hv = 0;
  if (vv) vv.addEventListener('resize', () => { clearTimeout(hv); hv = setTimeout(() => heal(true), 220); });
  window.addEventListener('orientationchange', () => setTimeout(() => { if (vv) maxH = vv.height; heal(true); }, 500));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => heal(true), 400); });
  window.addEventListener('pageshow', () => heal(true));
  window.addEventListener('hashchange', () => setTimeout(() => heal(false), 0));
  document.addEventListener('touchend', () => setTimeout(() => heal(false), 350), { passive: true });
  // Bấm "Tìm" trên bàn phím: đóng bàn phím (ô tìm của danh sách dùng Enter để thêm bộ lọc nên chừa ra)
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (e.key === 'Enter' && touch.matches && isSearch(el) && !el.classList.contains('sq') && !el.closest('form')) el.blur();
  });
  window.addEventListener('hashchange', release);
  // Bản 9.1.2: đo phần màn hình bàn phím đang che (--kb) và chiều cao vùng nhìn thấy (--vvh).
  // Khay (sheet) và khung Trợ lý là lớp cố định: iPhone không tự đẩy lên, nên CSS dùng 2 biến này để đặt chúng ngay trên bàn phím.
  const vv0 = window.visualViewport;
  if (vv0) {
    let raf = 0;
    const probe = document.createElement('i'); probe.className = 'dock-probe'; probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;pointer-events:none;visibility:hidden';
    (document.body || document.documentElement).appendChild(probe);
    const upd = () => { raf = 0;
      const kb = touch.matches ? Math.max(0, Math.round(window.innerHeight - vv0.height - vv0.offsetTop)) : 0;
      const de = document.documentElement.style;
      de.setProperty('--kb', (kb > 80 ? kb : 0) + 'px'); de.setProperty('--vvh', Math.round(vv0.height) + 'px');
      // Bản 9.6 (ảnh anh Thái: thanh dưới "lơ lửng giữa trang"): sau khi bàn phím đóng, iPhone có lúc giữ vùng layout ngắn hơn màn hình
      // nên các lớp position:fixed bottom:0 bị treo giữa trang. Đo độ lệch giữa đáy vùng nhìn thấy và đáy layout rồi dời thanh dưới, nút nổi xuống đúng đáy.
      // bản 1.1.24 (video anh Hai 06/12: thanh dưới và mọi nút nổi biến mất hẳn): iOS 26 có lúc để offsetTop kẹt ở số lớn sau khi bàn phím đóng
      // dù màn hình đã về chỗ cũ, nên phép dời đẩy cả thanh dưới ra ngoài màn hình. Khi không phóng to, vùng nhìn thấy chỉ lệch được trong phần
      // layout dài hơn nó, nên kẹp offsetTop theo đó. Đáy layout đo bằng phần tử cố định thật (.dock-probe) thay vì tin innerHeight.
      if (!probe.isConnected && document.body) document.body.appendChild(probe);
      const lay = Math.round(probe.getBoundingClientRect().bottom) || window.innerHeight;
      const top = Math.min(Math.max(0, vv0.offsetTop), Math.max(0, lay - vv0.height));
      const gap = Math.round(top + vv0.height - lay);
      // Bản 1.1.21 (GY-1226-038, iOS 26): chiều ngược lại, đáy layout nằm DƯỚI đáy màn hình (offsetTop không về 0 sau khi đóng bàn phím)
      // nên thanh dưới bị đẩy tụt, chỉ còn lộ nửa icon. Lệch âm cũng dời lên, miễn là bàn phím không thật sự đang mở.
      const a = document.activeElement, kbOpen = kb > 80 && isText(a);
      de.setProperty('--dockfix', (touch.matches && !kbOpen && Math.abs((vv0.scale || 1) - 1) < 0.01 && Math.abs(gap) > 2 ? gap : 0) + 'px');
      if (kb > 80 && isText(a) && a.closest('.sheet, .tl-panel')) setTimeout(() => a.scrollIntoView({ block: 'nearest' }), 30);
    };
    const req = () => { if (!raf) raf = requestAnimationFrame(upd); };
    vv0.addEventListener('resize', req); vv0.addEventListener('scroll', req);
    window.addEventListener('resize', req); window.addEventListener('scroll', req, { passive: true }); window.addEventListener('orientationchange', req);
    document.addEventListener('visibilitychange', req);
    // Bàn phím vừa đóng: nhắc iPhone tính lại vùng layout (cuộn tại chỗ), rồi đo lại
    document.addEventListener('focusout', () => setTimeout(() => { if (!isText(document.activeElement)) { window.scrollTo(window.scrollX, window.scrollY); req(); setTimeout(req, 350); } }, 150));
  }
})();
