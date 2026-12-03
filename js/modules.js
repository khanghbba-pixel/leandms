// Module kiểu Odoo: trang chủ lưới ứng dụng, mỗi module có menu riêng trên thanh trên cùng, bộ icon ứng dụng
(() => {
  'use strict';
  const D = window.DMS;
  const { $, esc, S } = D;

  // Icon ứng dụng: ô vuông bo góc màu đặc, hình vẽ trắng 2 lớp (nét + mảng mờ), không gradient tím, không phát sáng
  const GLYPH = {
    dash: '<rect x="14" y="34" width="8" height="16" rx="2" fill="#fff"/><rect x="28" y="24" width="8" height="26" rx="2" fill="#fff" fill-opacity=".72"/><rect x="42" y="16" width="8" height="34" rx="2" fill="#fff"/><path d="M13 27 25 19l10 5 14-11" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".9"/>',
    sales: '<path d="M18 24h28l-2.5 25a3 3 0 0 1-3 2.7H23.5a3 3 0 0 1-3-2.7z" fill="#fff"/><path d="M25 24v-3a7 7 0 0 1 14 0v3" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/><path d="M26 37h12M32 31v12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
    purchase: '<path d="M11 15h6l5 24h23l4-16H20" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 23h28l-4 16H24z" fill="#fff" fill-opacity=".45"/><circle cx="25" cy="47" r="3.6" fill="#fff"/><circle cx="42" cy="47" r="3.6" fill="#fff"/>',
    stock: '<path d="M32 12 50 21v22L32 52 14 43V21z" fill="#fff" fill-opacity=".38"/><path d="M14 21 32 30l18-9M32 30v22" stroke="#fff" stroke-width="3" fill="none" stroke-linejoin="round"/><path d="M32 12 50 21 32 30 14 21z" fill="#fff"/><path d="M23 16.5 41 25.5" stroke="currentColor" stroke-width="2.4"/>',
    debt: '<rect x="12" y="20" width="40" height="28" rx="6" fill="#fff"/><path d="M12 28h40" stroke="currentColor" stroke-width="3"/><rect x="36" y="33" width="16" height="9" rx="4.5" fill="currentColor" fill-opacity=".9"/><circle cx="42" cy="37.5" r="2" fill="#fff"/><path d="M18 20v-3a4 4 0 0 1 4-4h20" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-opacity=".7"/>',
    finance: '<circle cx="30" cy="34" r="17" fill="#fff" fill-opacity=".4"/><path d="M30 17a17 17 0 1 0 17 17H30z" fill="#fff"/><path d="M35 12a17 17 0 0 1 17 17H35z" fill="#fff" fill-opacity=".85"/>',
    tasks: '<rect x="14" y="12" width="36" height="42" rx="6" fill="#fff" fill-opacity=".4"/><rect x="18" y="16" width="36" height="40" rx="6" fill="#fff"/><path d="M24 28l3.5 3.5L34 25M24 41l3.5 3.5L34 38" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M39 29h9M39 42h9" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-opacity=".55"/>',
    contacts: '<rect x="13" y="10" width="38" height="46" rx="6" fill="#fff"/><rect x="9" y="17" width="5" height="7" rx="2" fill="#fff" fill-opacity=".6"/><rect x="9" y="29" width="5" height="7" rx="2" fill="#fff" fill-opacity=".6"/><rect x="9" y="41" width="5" height="7" rx="2" fill="#fff" fill-opacity=".6"/><circle cx="32" cy="27" r="6.5" fill="currentColor"/><path d="M20.5 46a11.5 11.5 0 0 1 23 0z" fill="currentColor"/>',
    shield: '<path d="M32 9 51 16v15c0 12-8 20-19 25-11-5-19-13-19-25V16z" fill="#fff"/><path d="M23.5 32.5l6 6L41.5 26" stroke="currentColor" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    payroll: '<rect x="12" y="14" width="40" height="36" rx="5" fill="#fff"/><circle cx="25" cy="27" r="5" fill="#0b6e4f"/><path d="M17 41c1.5-5 5-7 8-7s6.5 2 8 7" fill="#0b6e4f"/><path d="M38 25h9M38 32h9M38 39h6" stroke="#0b6e4f" stroke-width="3" stroke-linecap="round"/>',
    settings: '<path d="M32 13l4 4 5.6-1.2 1.6 5.4 5.4 1.6L47.4 28l4 4-4 4 1.2 5.6-5.4 1.6-1.6 5.4L36 47.4l-4 4-4-4-5.6 1.2-1.6-5.4-5.4-1.6 1.2-5.6-4-4 4-4-1.2-5.6 5.4-1.6 1.6-5.4L28 17z" fill="#fff"/><circle cx="32" cy="32" r="7" fill="currentColor"/>'
  };
  D.appIcon = (g, color, size = 56) => `<svg class="appic" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true" style="color:${color}">
    <rect width="64" height="64" rx="15" fill="currentColor"/><rect width="64" height="32" rx="15" fill="#fff" fill-opacity=".10"/><rect y="16" width="64" height="16" fill="#fff" fill-opacity=".10"/>
    ${GLYPH[g]}</svg>`;

  // Menu: {t, h} hoặc {t, ch: [{t, h}]}; mgr = chỉ Quản lý
  D.MODULES = () => {
    const mgr = D.isMgr();
    const mods = [
      { k: 'dash', t: 'Tổng quan', g: 'dash', c: '#0a6ee6', home: 'tong-quan', mgr: true, pages: ['tong-quan'],
        menu: [{ t: 'Tổng hợp', h: 'tong-quan' }, { t: 'Bán hàng', h: 'tong-quan/ban-hang' }, { t: 'Mua hàng', h: 'tong-quan/mua-hang' }, { t: 'Kho vận', h: 'tong-quan/kho' }, { t: 'Công nợ', h: 'tong-quan/cong-no' }, { t: 'Tài chính', h: 'tong-quan/tai-chinh' }] },
      { k: 'cv', t: 'Công việc', g: 'tasks', c: '#c2410c', home: 'viec', pages: ['viec', 'hoat-dong', 'hop-thu'],
        menu: [{ t: 'Việc cần làm', h: 'viec' }, { t: 'Hoạt động', h: 'hoat-dong' }, { t: 'Hộp thư', h: 'hop-thu' }, { t: 'Báo cáo', ch: [{ t: 'Phân tích hoạt động', h: 'hoat-dong/phan-tich' }] }] },
      { k: 'lh', t: 'Liên hệ', g: 'contacts', c: '#0f8a83', home: 'lien-he', pages: ['lien-he'],
        menu: [{ t: 'Liên hệ', h: 'lien-he' }, { t: 'Khách hàng', h: 'lien-he/khach-hang' }, { t: 'Nhà cung cấp', h: 'lien-he/nha-cung-cap' }, { t: 'Cộng tác viên', h: 'lien-he/ctv', mgr: true }, { t: 'Báo cáo', ch: [{ t: 'Phân tích liên hệ', h: 'lien-he/phan-tich' }] }] },
      { k: 'ban', t: 'Bán hàng', g: 'sales', c: '#1e8e3e', home: 'ban-hang', pages: ['ban-hang', 'don-hang', 'khach-hang', 'chiet-khau', 'hoa-hong'],
        menu: [{ t: 'Đơn hàng', ch: [{ t: 'Theo giai đoạn (Kanban)', h: 'ban-hang/giai-doan' }, { t: 'Báo giá', h: 'ban-hang?status=moi' }, { t: 'Đơn bán', h: 'ban-hang' }, { t: 'Chi tiết đơn hàng', h: 'ban-hang/chi-tiet' }] },
          { t: 'Khách hàng', ch: [{ t: 'Khách hàng', h: 'khach-hang' }, { t: 'Vòng đời khách hàng', h: 'khach-hang/vong-doi' }] },
          { t: 'Sản phẩm', ch: [{ t: 'Sản phẩm', h: 'san-pham' }, { t: 'Danh mục sản phẩm', h: 'san-pham/danh-muc' }, { t: 'Bảng giá', h: 'ban-hang/bang-gia' }, { t: 'Brand', h: 'san-pham/brand' }] },
          { t: 'Hoa hồng', ch: [{ t: 'Theo người hưởng', h: 'hoa-hong' }, { t: 'Chi tiết từng đơn', h: 'hoa-hong/chi-tiet' }] },
          { t: 'Báo cáo', ch: [{ t: 'Phễu và doanh số theo nhân viên', h: 'ban-hang/pheu' }, { t: 'Báo cáo viếng thăm', h: 'vieng-tham/bao-cao' }, { t: 'Điểm kẹt bán hàng', h: 'ban-hang/diem-ket' }, { t: 'Phân tích bán hàng', h: 'ban-hang/phan-tich' }, { t: 'Phân tích giá bán', h: 'ban-hang/gia' }, { t: 'Chi tiết đơn hàng', h: 'ban-hang/chi-tiet' }, { t: 'Phân tích hoa hồng', h: 'hoa-hong/chi-tiet' }] },
          { t: 'Cấu hình', ch: [{ t: 'Chính sách chiết khấu', h: 'chiet-khau' }, { t: 'Chính sách hoa hồng', h: 'hoa-hong/chinh-sach', mgr: true }, { t: 'Cộng tác viên', h: 'hoa-hong/ctv', mgr: true }] }] },
      { k: 'mua', t: 'Mua hàng', g: 'purchase', c: '#d9730d', home: 'mua-hang', pages: ['mua-hang', 'nha-cung-cap'],
        menu: [{ t: 'Đơn mua', ch: [{ t: 'Yêu cầu báo giá (nháp)', h: 'mua-hang?status=nhap' }, { t: 'Đơn mua', h: 'mua-hang' }, { t: 'Chi tiết đơn mua', h: 'mua-hang/chi-tiet' }] },
          { t: 'Báo cáo', ch: [{ t: 'Phân tích mua hàng', h: 'mua-hang/phan-tich' }, { t: 'Phân tích giá mua', h: 'mua-hang/gia' }] }, { t: 'Nhà cung cấp', h: 'nha-cung-cap' }] },
      { k: 'kho', t: 'Kho vận', g: 'stock', c: '#8e5a2f', home: 'kho', pages: ['kho', 'san-pham'],
        menu: [{ t: 'Tổng quan', h: 'kho' }, { t: 'Hoạt động', ch: [{ t: 'Phiếu nhập kho', h: 'kho/phieu-nhap' }, { t: 'Phiếu xuất kho', h: 'kho/phieu-xuat' }, { t: 'Chuyển kho', h: 'kho/chuyen-kho' }, { t: 'Kiểm kê', h: 'kho/kiem-ke' }] },
          { t: 'Sản phẩm', ch: [{ t: 'Sản phẩm', h: 'san-pham' }, { t: 'Danh mục sản phẩm', h: 'san-pham/danh-muc' }, { t: 'Brand', h: 'san-pham/brand' }] }, { t: 'Báo cáo', ch: [{ t: 'Phân tích nhập xuất', h: 'kho/phan-tich' }, { t: 'Xuất nhập tồn', h: 'kho/xuat-nhap-ton' }, { t: 'Tồn kho chi tiết', h: 'kho/ton-kho' }, { t: 'Sổ nhập xuất', h: 'kho/nhap-xuat' }, { t: 'Lịch sử kiểm kê', h: 'kho/kiem-ke/lich-su' }] },
          { t: 'Cấu hình', ch: [{ t: 'Vị trí kho', h: 'kho/vi-tri' }] }] },
      // Kế toán: gom Công nợ + Tài chính như module Kế toán của Odoo
      { k: 'kt', t: 'Kế toán', g: 'finance', c: '#5b4fc9', home: 'ke-toan', pages: ['ke-toan', 'cong-no', 'so-quy', 'lai-lo', 'chi-phi', 'chot-so'],
        menu: [{ t: 'Tổng quan', h: 'ke-toan' }, 
          { t: 'Khách hàng', ch: [{ t: 'Phải thu khách hàng', h: 'cong-no' }, { t: 'Phiếu thu', h: 'cong-no/phieu?loai=thu' }] },
          { t: 'Nhà cung cấp', ch: [{ t: 'Phải trả nhà cung cấp', h: 'cong-no/phai-tra' }, { t: 'Phiếu chi', h: 'cong-no/phieu?loai=chi', mgr: true }] },
          { t: 'Kế toán', ch: [{ t: 'Tất cả phiếu thu chi', h: 'cong-no/phieu' }, { t: 'Chi phí', h: 'chi-phi', mgr: true }, { t: 'Khoá sổ (chốt sổ kỳ)', h: 'chot-so', mgr: true }] },
          { t: 'Báo cáo', mgr: true, ch: [{ t: 'Phân tích thu chi', h: 'ke-toan/phan-tich' }, { t: 'Lời lỗ theo kỳ', h: 'lai-lo' }, { t: 'Sổ quỹ tiền mặt, ngân hàng', h: 'so-quy' }, { t: 'Tuổi nợ phải thu', h: 'cong-no' }, { t: 'Tuổi nợ phải trả', h: 'cong-no/phai-tra' }] }] },
      { k: 'lt', t: 'Lương thưởng Sales', g: 'payroll', c: '#0b6e4f', home: 'vieng-tham', pages: ['vieng-tham', 'luong-thuong'],
        menu: [{ t: 'Check-in khách hàng', h: 'vieng-tham/chon' },
          { t: 'Viếng thăm', ch: [{ t: 'Danh sách viếng thăm', h: 'vieng-tham' }, { t: 'Báo cáo viếng thăm', h: 'vieng-tham/bao-cao' }] },
          { t: 'Lương thưởng', ch: [{ t: 'KPI tháng', h: 'luong-thuong/kpi' }, { t: 'Bảng lương', h: 'luong-thuong', mgr: true }, { t: 'Chỉ tiêu tháng', h: 'luong-thuong/chi-tieu', mgr: true }, { t: 'Chính sách lương thưởng', h: 'luong-thuong/chinh-sach' }] }] },
      { k: 'bh', t: 'Bảo hành', g: 'shield', c: '#0e7490', home: 'bao-hanh', pages: ['bao-hanh'],
        menu: [{ t: 'Phiếu bảo hành', h: 'bao-hanh' }, { t: 'Theo trạng thái (Kanban)', h: 'bao-hanh/kanban' }, { t: 'Tra cứu bảo hành', h: 'bao-hanh/tra-cuu' }, { t: 'Báo cáo', ch: [{ t: 'Phân tích bảo hành', h: 'bao-hanh/phan-tich' }] }] },
      { k: 'cd', t: 'Cài đặt', g: 'settings', c: '#5f6368', home: 'tai-khoan', pages: ['tai-khoan', 'thanh-vien', 'nhap-du-lieu', 'nhat-ky'],
        menu: [{ t: 'Tài khoản', h: 'tai-khoan' }, { t: 'Thành viên', h: 'thanh-vien', mgr: true }, { t: 'Nhật ký hệ thống', h: 'nhat-ky', mgr: true }, { t: 'Nhập dữ liệu từ Excel', h: 'nhap-du-lieu', mgr: true }] }
    ];
    const ok = x => mgr || !x.mgr;
    return mods.filter(ok).map(m => ({ ...m, menu: m.menu.filter(ok).map(i => (i.ch ? { ...i, ch: i.ch.filter(ok) } : i)) }));
  };
  D.moduleOf = page => D.MODULES().find(m => m.pages.includes(page)) || null;

  // Số việc chờ hiện trên icon module
  const badges = () => {
    const n = {
      cv: (S.activities || []).filter(a => a.user_id === S.me.id && D.actState(a) !== 'planned').length + (S.notifications || []).filter(x => !x.read).length,
      ban: S.orders.filter(o => o.status === 'moi').length,
      bh: (S.warranty_claims || []).filter(c => D.claimOverdue?.(c)).length,
      mua: S.purchases.filter(o => o.status === 'da_dat' && o.expected_date && o.expected_date < D.today()).length,
      kho: S.pickings.filter(k => k.status === 'san_sang').length,
      kt: Object.values(D.calc.ledger('customer')).filter(r => r.aging[1] + r.aging[2] + r.aging[3] > 0).length + (!D.isMgr() ? 0 : (() => { const l = D.lockDate(); const t = new Date(); const prevEnd = D.ymd(new Date(t.getFullYear(), t.getMonth(), 0)); return !l || l < prevEnd ? 1 : 0; })())
    };
    const tip = { cv: 'việc đến hạn và tin chưa đọc', ban: 'báo giá chờ xác nhận', mua: 'đơn mua trễ hẹn', kho: 'phiếu kho chờ xử lý', kt: 'khách nợ quá hạn hoặc tháng chưa chốt sổ', bh: 'phiếu bảo hành quá hạn xử lý' };
    return { n, tip };
  };

  function home(v) {
    D.nav = null;
    const mods = D.MODULES();
    const { n, tip } = badges();
    const h = new Date().getHours();
    v.innerHTML = `<div class="home">
      <div class="home-head"><h1>${h < 11 ? 'Chào buổi sáng' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'}, ${esc(S.me.full_name)}</h1><p class="sub">Chọn ứng dụng để bắt đầu.</p></div>
      <div class="apps">${mods.map(m => `<a class="app" href="#/${m.home}" title="${n[m.k] ? `${n[m.k]} ${tip[m.k]}` : m.t}">
        <span class="app-ic">${D.appIcon(m.g, m.c, 64)}${n[m.k] ? `<span class="badge-n">${n[m.k]}</span>` : ''}</span><span class="app-t">${esc(m.t)}</span></a>`).join('')}</div>
      <div class="home-todo">${Object.entries(n).filter(([k, x]) => x && mods.some(m => m.k === k)).map(([k, x]) => { const m = mods.find(y => y.k === k); return `<a href="#/${m.home}" class="todo-chip"><span class="dot" style="background:${m.c}"></span><b>${x}</b> ${tip[k]}</a>`; }).join('')}</div>
    </div>`;
  }
  D.routes[''] = v => home(v);
})();
