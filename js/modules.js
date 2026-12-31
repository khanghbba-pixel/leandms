// Module kiểu Odoo: trang chủ lưới ứng dụng, mỗi module có menu riêng trên thanh trên cùng, bộ icon ứng dụng
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, S } = D;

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
    qr: '<rect x="13" y="13" width="16" height="16" rx="3" fill="#fff"/><rect x="35" y="13" width="16" height="16" rx="3" fill="#fff"/><rect x="13" y="35" width="16" height="16" rx="3" fill="#fff"/><rect x="18" y="18" width="6" height="6" rx="1" fill="currentColor"/><rect x="40" y="18" width="6" height="6" rx="1" fill="currentColor"/><rect x="18" y="40" width="6" height="6" rx="1" fill="currentColor"/><path d="M35 35h7v7h-7zM44 35h7v7M35 45h16M45 45v6" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>',
    mail: '<rect x="16" y="13" width="36" height="26" rx="7" fill="#fff" fill-opacity=".38"/><path d="M12 22a6 6 0 0 1 6-6h26a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H26l-9 7v-7h1a6 6 0 0 1-6-6z" fill="#fff"/><circle cx="24" cy="31" r="2.8" fill="currentColor"/><circle cx="32" cy="31" r="2.8" fill="currentColor"/><circle cx="40" cy="31" r="2.8" fill="currentColor"/>',
    system: '<rect x="12" y="14" width="40" height="15" rx="4" fill="#fff"/><rect x="12" y="34" width="40" height="15" rx="4" fill="#fff" fill-opacity=".86"/><circle cx="20" cy="21.5" r="2.6" fill="currentColor"/><rect x="27" y="19.5" width="18" height="4" rx="2" fill="currentColor" fill-opacity=".8"/><circle cx="20" cy="41.5" r="2.6" fill="currentColor"/><rect x="27" y="39.5" width="13" height="4" rx="2" fill="currentColor" fill-opacity=".8"/>',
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
        menu: [{ t: 'Tổng hợp', h: 'tong-quan' }, { t: 'Bán hàng', h: 'tong-quan/ban-hang' }, { t: 'Mua hàng', h: 'tong-quan/mua-hang' }, { t: 'Kho vận', h: 'tong-quan/kho' }, { t: 'Công nợ', h: 'tong-quan/cong-no' }, { t: 'Tài chính', h: 'tong-quan/tai-chinh', gm: true }] },
      { k: 'cv', t: 'Công việc', g: 'tasks', c: '#c2410c', home: 'viec', pages: ['viec', 'muc-tieu', 'hoat-dong', 'hop-thu'],
        menu: [{ t: 'Quản lý công việc', h: 'muc-tieu' }, { t: 'Việc cần làm', h: 'viec' }, { t: 'Hoạt động', h: 'hoat-dong' }, { t: 'Hộp thư', h: 'hop-thu' }, { t: 'Báo cáo', ch: [{ t: 'Phân tích hoạt động', h: 'hoat-dong/phan-tich' }] }] },
      { k: 'lh', t: 'Liên hệ', g: 'contacts', c: '#0f8a83', home: 'lien-he', pages: ['lien-he'],
        menu: [{ t: 'Liên hệ', h: 'lien-he' }, { t: 'Khách hàng', h: 'lien-he/khach-hang' }, { t: 'Nhà cung cấp', h: 'lien-he/nha-cung-cap' }, { t: 'Cộng tác viên', h: 'lien-he/ctv', mgr: true }, { t: 'Báo cáo', ch: [{ t: 'Phân tích liên hệ', h: 'lien-he/phan-tich' }] }] },
      { k: 'ban', t: 'Bán hàng', g: 'sales', c: '#1e8e3e', home: 'ban-hang', pages: ['ban-hang', 'don-hang', 'don-web', 'khach-hang', 'ke-hoach-don-bay', 'chiet-khau', 'hoa-hong', 'doi-soat-ctv', 'viec-hom-nay', 'thu-no', 'ho-so-thieu', 'so-gia'],
        menu: [{ t: 'Chăm sóc khách', ch: [{ t: 'Việc hôm nay', h: 'viec-hom-nay' }, { t: 'Thu nợ', h: 'thu-no' }, { t: 'Hồ sơ còn thiếu', h: 'ho-so-thieu' }, { t: 'So giá đối thủ', h: 'so-gia', mgr: true }] }, { t: 'Đơn hàng', ch: [{ t: 'Theo giai đoạn (Kanban)', h: 'ban-hang/giai-doan' }, { t: 'Báo giá', h: 'ban-hang?status=moi' }, { t: 'Đơn bán', h: 'ban-hang' }, { t: 'Đơn web', h: 'don-web' }, { t: 'Đơn TikTok', h: 'ban-hang?kenh=tiktok' }, { t: 'Đơn Shopee', h: 'ban-hang?kenh=shopee' }, { t: 'Đơn Fanpage', h: 'ban-hang?kenh=fanpage' }, { t: 'Đơn YouTube', h: 'ban-hang?kenh=youtube' }, { t: 'Khách web nhờ gọi', h: 'don-web/yeu-cau' }, { t: 'Chi tiết đơn hàng', h: 'ban-hang/chi-tiet' }, { t: 'Đề nghị xuất hoá đơn', h: 'hoa-don' }] },
          { t: 'Khách hàng', ch: [{ t: 'Khách hàng', h: 'khach-hang' }, { t: 'Vòng đời mua hàng', h: 'khach-hang/vong-doi' }, { t: 'Khách hàng theo giai đoạn', h: 'khach-hang/giai-doan' }] },
          { t: 'Sản phẩm', ch: [{ t: 'Sản phẩm', h: 'san-pham' }, { t: 'Danh mục sản phẩm', h: 'san-pham/danh-muc' }, { t: 'Bảng giá', h: 'ban-hang/bang-gia' }, { t: 'Brand', h: 'san-pham/brand' }] },
          { t: 'Kế hoạch bán hàng', ch: [{ t: 'Chương trình bán hàng', h: 'chuong-trinh' }, { t: 'Kế hoạch doanh thu thuần', h: 'ke-hoach-hanh-dong' }, { t: 'Giao doanh số', h: 'giao-doanh-so' }, { t: 'Kế hoạch hành động (8 chỉ số)', h: 'ke-hoach-don-bay' }, { t: 'Đội bán hàng', h: 'doi-ban-hang' }, { t: 'Báo cáo chương trình', h: 'chuong-trinh/bao-cao' }] },
          { t: 'Hoa hồng', ch: [{ t: 'Theo người hưởng', h: 'hoa-hong' }, { t: 'Chi tiết từng đơn', h: 'hoa-hong/chi-tiet' }, { t: 'Đối soát cộng tác viên', h: 'doi-soat-ctv', mgr: true }] },
          { t: 'Báo cáo', ch: [{ t: 'Phễu và doanh số theo nhân viên', h: 'ban-hang/pheu' }, { t: 'Khách hàng theo giai đoạn', h: 'khach-hang/giai-doan' }, { t: 'Báo cáo viếng thăm', h: 'vieng-tham/bao-cao' }, { t: 'Điểm kẹt bán hàng', h: 'ban-hang/diem-ket' }, { t: 'Phân tích bán hàng', h: 'ban-hang/phan-tich' }, { t: 'Phân tích giá bán', h: 'ban-hang/gia' }, { t: 'Chi tiết đơn hàng', h: 'ban-hang/chi-tiet' }, { t: 'Phân tích hoa hồng', h: 'hoa-hong/chi-tiet' }] },
          { t: 'Cấu hình', ch: [{ t: 'Danh mục khách hàng', h: 'cau-hinh/danh-muc' }, { t: 'Chính sách công nợ', h: 'cau-hinh/cong-no', mgr: true }, { t: 'Chính sách chiết khấu', h: 'chiet-khau' }, { t: 'Chính sách hoa hồng', h: 'hoa-hong/chinh-sach', mgr: true }, { t: 'Cộng tác viên', h: 'hoa-hong/ctv', mgr: true }, { t: 'Hàng trên web', h: 'don-web/hang', mgr: true }, { t: 'Cài đặt trang web', h: 'don-web/cai-dat', mgr: true }] }] },
      { k: 'mua', t: 'Mua hàng', g: 'purchase', c: '#d9730d', home: 'mua-hang', pages: ['mua-hang', 'nha-cung-cap', 'goi-y-dat'],
        menu: [{ t: 'Gợi ý đặt hàng', h: 'goi-y-dat', mgr: true }, { t: 'Đơn mua', ch: [{ t: 'Yêu cầu báo giá (nháp)', h: 'mua-hang?status=nhap' }, { t: 'Đơn mua', h: 'mua-hang' }, { t: 'Chi tiết đơn mua', h: 'mua-hang/chi-tiet' }] },
          { t: 'Báo cáo', ch: [{ t: 'Phân tích mua hàng', h: 'mua-hang/phan-tich' }, { t: 'Phân tích giá mua', h: 'mua-hang/gia' }] }, { t: 'Nhà cung cấp', h: 'nha-cung-cap' }] },
      { k: 'kho', t: 'Kho vận', g: 'stock', c: '#8e5a2f', home: 'kho', pages: ['kho', 'san-pham'],
        menu: [{ t: 'Tổng quan', h: 'kho' }, { t: 'Hoạt động', ch: [{ t: 'Phiếu nhập kho', h: 'kho/phieu-nhap' }, { t: 'Phiếu xuất kho', h: 'kho/phieu-xuat' }, { t: 'Chuyển kho', h: 'kho/chuyen-kho' }, { t: 'Kiểm kê', h: 'kho/kiem-ke' }] },
          { t: 'Sản phẩm', ch: [{ t: 'Sản phẩm', h: 'san-pham' }, { t: 'Danh mục sản phẩm', h: 'san-pham/danh-muc' }, { t: 'Brand', h: 'san-pham/brand' }] }, { t: 'Báo cáo', ch: [{ t: 'Phân tích nhập xuất', h: 'kho/phan-tich' }, { t: 'Xuất nhập tồn', h: 'kho/xuat-nhap-ton' }, { t: 'Tồn kho chi tiết', h: 'kho/ton-kho' }, { t: 'Sổ nhập xuất', h: 'kho/nhap-xuat' }, { t: 'Lịch sử kiểm kê', h: 'kho/kiem-ke/lich-su' }] },
          { t: 'Cấu hình', ch: [{ t: 'Vị trí kho', h: 'kho/vi-tri' }] }] },
      // Kế toán: gom Công nợ + Tài chính như module Kế toán của Odoo
      { k: 'kt', t: 'Kế toán', g: 'finance', c: '#5b4fc9', home: 'ke-toan', pages: ['ke-toan', 'cong-no', 'so-quy', 'dong-tien', 'lai-lo', 'chi-phi', 'chot-so', 'hoa-don'],
        menu: [{ t: 'Tổng quan', h: 'ke-toan' }, 
          { t: 'Khách hàng', ch: [{ t: 'Phải thu khách hàng', h: 'cong-no' }, { t: 'Công nợ theo nhân viên', h: 'cong-no/nhan-vien' }, { t: 'Phiếu thu', h: 'cong-no/phieu?loai=thu' }, { t: 'Hoá đơn bán (đề nghị xuất)', h: 'hoa-don' }] },
          { t: 'Nhà cung cấp', ch: [{ t: 'Phải trả nhà cung cấp', h: 'cong-no/phai-tra' }, { t: 'Phiếu chi', h: 'cong-no/phieu?loai=chi', mgr: true }] },
          { t: 'Kế toán', ch: [{ t: 'Tất cả phiếu thu chi', h: 'cong-no/phieu' }, { t: 'Chi phí', h: 'chi-phi', mgr: true }] },
          { t: 'Báo cáo', mgr: true, ch: [{ t: 'Báo cáo dòng tiền', h: 'dong-tien' }, { t: 'Phân tích thu chi', h: 'ke-toan/phan-tich' }, { t: 'Lời lỗ theo kỳ', h: 'lai-lo', gm: true }, { t: 'Sổ quỹ tiền mặt, ngân hàng', h: 'so-quy' }, { t: 'Tuổi nợ phải thu', h: 'cong-no' }, { t: 'Công nợ theo nhân viên', h: 'cong-no/nhan-vien' }, { t: 'Tuổi nợ phải trả', h: 'cong-no/phai-tra' }] }] },
      { k: 'lt', t: 'Lương thưởng Sales', g: 'payroll', c: '#0b6e4f', home: 'vieng-tham', pages: ['vieng-tham', 'luong-thuong', 'tuyen-dung'],
        menu: [{ t: 'Check-in khách hàng', h: 'vieng-tham/chon' },
          { t: 'Viếng thăm', ch: [{ t: 'Danh sách viếng thăm', h: 'vieng-tham' }, { t: 'Báo cáo viếng thăm', h: 'vieng-tham/bao-cao' }] },
          { t: 'Lương thưởng', ch: [{ t: 'KPI tháng', h: 'luong-thuong/kpi' }, { t: 'Bảng lương', h: 'luong-thuong', mgr: true }, { t: 'Chỉ tiêu tháng', h: 'luong-thuong/chi-tieu', mgr: true }, { t: 'Chính sách lương thưởng', h: 'luong-thuong/chinh-sach' }] }, { t: 'Tuyển Sales', h: 'tuyen-dung' }] },
      { k: 'bh', t: 'Bảo hành', g: 'shield', c: '#0e7490', home: 'bao-hanh', pages: ['bao-hanh'],
        menu: [{ t: 'Phiếu bảo hành', h: 'bao-hanh' }, { t: 'Theo trạng thái (Kanban)', h: 'bao-hanh/kanban' }, { t: 'Tra cứu bảo hành', h: 'bao-hanh/tra-cuu' }, { t: 'Báo cáo', ch: [{ t: 'Phân tích bảo hành', h: 'bao-hanh/phan-tich' }] }] },
      // Bản 1.1.82 (GY_1226_777): Tài chính, Nhân sự, Điều phối đơn hàng gom từ các màn đang có
      { k: 'tc', t: 'Tài chính', g: 'finance', c: '#0d7a5f', home: 'so-quy', mgr: true, pages: [],
        menu: [{ t: 'Sổ quỹ theo ngày', h: 'so-quy' }, { t: 'Báo cáo dòng tiền', h: 'dong-tien' }, { t: 'Lời lỗ theo kỳ', h: 'lai-lo', gm: true }, { t: 'Chi phí', h: 'chi-phi' }, { t: 'Phân tích thu chi', h: 'ke-toan/phan-tich' }] },
      { k: 'ns', t: 'Nhân sự', g: 'contacts', c: '#a8326e', home: 'muc-tieu', pages: [],
        menu: [{ t: 'Thành viên', h: 'thanh-vien', set: true }, { t: 'Hành chính: mục tiêu, công việc', h: 'muc-tieu' }, { t: 'Lương thưởng', h: 'luong-thuong/kpi' }, { t: 'Tuyển dụng Sales', h: 'tuyen-dung' }] },
      { k: 'dp', t: 'Điều phối đơn', g: 'stock', c: '#b45309', home: 'dieu-phoi', pages: ['dieu-phoi'],
        menu: [{ t: 'Điều phối đơn hàng', h: 'dieu-phoi' }, { t: 'Phiếu xuất kho', h: 'kho/phieu-xuat' }] },
      // Bản 1.1.20: góp ý ghim trên màn hình (js/gop-y.js). Quản lý xem tất cả, nhân viên xem góp ý của mình
      { k: 'gy', t: 'Góp ý', g: 'mail', c: '#7c3aed', home: 'gop-y', pages: ['gop-y'], fb: true,
        menu: [{ t: 'Tất cả góp ý', h: 'gop-y', fb: true }, { t: 'Báo cáo', h: 'gop-y?tab=bao-cao', fb: true }] },
      { k: 'qr', t: 'Quét mã', g: 'qr', c: '#2563eb', home: 'quet-ma', pages: ['quet-ma'],
        menu: [{ t: 'Quét QR / Barcode', h: 'quet-ma' }] },
      { k: 'cd', t: 'Cài đặt', g: 'settings', c: '#5f6368', home: 'tai-khoan', pages: ['tai-khoan', 'phan-quyen', 'thanh-vien', 'nhap-du-lieu', 'nhat-ky'],
        menu: [{ t: 'Tài khoản', h: 'tai-khoan' }, { t: 'Phân quyền', h: 'phan-quyen', mgr: true, set: true }, { t: 'Thành viên', h: 'thanh-vien', mgr: true, set: true }, { t: 'Nhật ký hệ thống', h: 'nhat-ky', mgr: true, set: true }, { t: 'Nhập dữ liệu từ Excel', h: 'nhap-du-lieu', mgr: true, set: true }] },
      { k: 'ht', t: 'Hệ thống', g: 'system', c: '#0f766e', home: 'he-thong', pages: ['he-thong'], adm: true,
        menu: [{ t: 'Dung lượng & Tải', h: 'he-thong', adm: true }] }
    ];
    const gmOk = D.canSeeMargin();
    const setOk = D.canSettings();
    const admOk = D.isAdmin();
    const fbOk = D.canFeedback();
    const ok = x => (mgr || !x.mgr) && (gmOk || !x.gm) && (setOk || !x.set) && (admOk || !x.adm) && (fbOk || !x.fb);   // set: mục Cài đặt, Quản lý có cờ no_settings không thấy   // gm: mục lợi nhuận, chỉ tài khoản có cờ Xem lợi nhuận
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
      kt: Object.values(D.calc.ledger('customer')).filter(r => D.agingLate(r) > 0).length
    };
    const tip = { cv: 'việc đến hạn và tin chưa đọc', ban: 'báo giá chờ xác nhận', mua: 'đơn mua trễ hẹn', kho: 'phiếu kho chờ xử lý', kt: `khách nợ ${D.agingLateTxt()}`, bh: 'phiếu bảo hành quá hạn xử lý' };
    return { n, tip };
  };

  // ---------- Bản 8.0: điều hướng gọn cho điện thoại ----------
  // Icon nét 24px cho thanh dưới và thao tác nhanh
  const TI = {
    today: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    order: '<path d="M6 7h12l-1.2 12.2a1 1 0 0 1-1 .8H8.2a1 1 0 0 1-1-.8z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.2A5.5 5.5 0 0 1 20.5 19"/>',
    box: '<path d="M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z"/><path d="M4.5 7.5 12 11.5l7.5-4M12 11.5v9"/>',
    more: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 0 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
    cash: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
    userplus: '<circle cx="10" cy="8.5" r="3.2"/><path d="M4.5 19a5.5 5.5 0 0 1 11 0M18 8v6M15 11h6"/>',
    chart: '<path d="M4 20h16"/><rect x="6" y="11" width="3" height="6" rx="1"/><rect x="11" y="6" width="3" height="11" rx="1"/><rect x="16" y="13" width="3" height="4" rx="1"/>',
    pie: '<path d="M12 3.5v8.5h8.5A8.5 8.5 0 1 1 12 3.5z"/><path d="M14.5 2.5a8.5 8.5 0 0 1 7 7h-7z"/>',
    chev: '<path d="m10 7 5 5-5 5"/>',
    check: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    mail: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="m4 7.5 8 6 8-6"/>',
    bolt: '<path d="M13 2.5 5 13.5h5.500l-1 8 8-11H12z"/>',
    cart: '<path d="M3 4.5h2.8l2.2 10.5h9.8l2-7.5H6.8" stroke-width="1.15"/><circle cx="9.5" cy="19" r="1.2" stroke-width="1.15" fill="none"/><circle cx="16.5" cy="19" r="1.2" stroke-width="1.15" fill="none"/><path d="M13 8.5v4M11 10.5h4" stroke-width="1.4"/>',
    tag: '<path d="M4 12.5V5a1 1 0 0 1 1-1h7.5l7.5 7.5-8.5 8.5z"/><circle cx="8.5" cy="8.5" r="1.3"/>',
    out: '<path d="M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z"/><path d="M12 15V9M9.5 11.5 12 9l2.5 2.5"/>',
    in: '<path d="M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z"/><path d="M12 9v6M9.5 12.5 12 15l2.5-2.5"/>',
    list: '<path d="M8.5 7h11M8.5 12h11M8.5 17h11"/><circle cx="4.8" cy="7" r="1"/><circle cx="4.8" cy="12" r="1"/><circle cx="4.8" cy="17" r="1"/>',
    wallet: '<rect x="3.5" y="6.5" width="17" height="12" rx="2.5"/><path d="M15 12.5h5.5M6.5 6.5V6a2 2 0 0 1 2-2h8"/>',
    shield: '<path d="M12 3.5 19 6v6c0 4.5-3 7.3-7 8.5-4-1.200-7-4-7-8.500V6z"/><path d="m9 12 2.200 2.200L15 10.500"/>',
    user: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500a7 7 0 0 1 14 0"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.500"/>',
    chat: '<path d="M5.5 5h13A2.5 2.5 0 0 1 21 7.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-5 3v-3h-.5A2.5 2.5 0 0 1 3 15.5v-8A2.5 2.5 0 0 1 5.5 5zM7 10h10M7 13h6"/>',
    sliders: '<path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10M8 3.5v5m10 1v5m-12 1v5"/>',
    server: '<rect x="4" y="4" width="16" height="6" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/><path d="M7 7h.5m-.5 10h.5M12 7h5m-5 10h5"/>',
    qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 14h2.5v2.5M14 19.5h6.5M18 17.5v2"/>'
  };
  D.tic = (k, cls = '') => `<svg class="tic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${TI[k]}</svg>`;
  // Thanh dưới (điện thoại). Bản 8.6: 5 mục cố định. bản 1.1.24 (anh Hai): 3 mục giữa đổi theo phân hệ đang mở,
  // "Trang chủ" và "Khác" luôn đứng yên ở hai đầu để không bị lạc. Trang chủ, Khác và phân hệ chưa khai ở đây thì dùng bộ mặc định (Bán hàng).
  // h = đường dẫn; m = các đầu đường dẫn khác cũng làm sáng mục đó; k = khoá chấm đỏ việc gấp. Mục nào người dùng không có quyền (không có trong menu phân hệ) thì tự ẩn.
  const DOCK = {
    ban: [{ t: 'Khách hàng', h: 'khach-hang', i: 'people', m: ['lien-he/khach-hang'], k: 'kh' }, { t: 'Đơn hàng', h: 'ban-hang', i: 'order', m: ['don-hang'], k: 'don' }, { t: 'Hàng hóa', h: 'san-pham', i: 'box' }],
    dash: [{ t: 'Tổng hợp', h: 'tong-quan', i: 'chart' }, { t: 'Bán hàng', h: 'tong-quan/ban-hang', i: 'order' }, { t: 'Công nợ', h: 'tong-quan/cong-no', i: 'wallet' }],
    cv: [{ t: 'Việc', h: 'viec', i: 'check' }, { t: 'Hoạt động', h: 'hoat-dong', i: 'clock' }, { t: 'Hộp thư', h: 'hop-thu', i: 'mail' }],
    lh: [{ t: 'Liên hệ', h: 'lien-he', i: 'people' }, { t: 'Khách', h: 'lien-he/khach-hang', i: 'user' }, { t: 'NCC', h: 'lien-he/nha-cung-cap', i: 'cart' }],
    mua: [{ t: 'Đơn mua', h: 'mua-hang', i: 'cart' }, { t: 'Chi tiết', h: 'mua-hang/chi-tiet', i: 'list' }, { t: 'NCC', h: 'nha-cung-cap', i: 'people' }],
    kho: [{ t: 'Kho', h: 'kho', i: 'box' }, { t: 'Phiếu xuất', h: 'kho/phieu-xuat', i: 'out' }, { t: 'Phiếu nhập', h: 'kho/phieu-nhap', i: 'in' }],
    kt: [{ t: 'Kế toán', h: 'ke-toan', i: 'wallet' }, { t: 'Phải thu', h: 'cong-no', i: 'people' }, { t: 'Thu chi', h: 'cong-no/phieu', i: 'cash' }],
    lt: [{ t: 'Check-in', h: 'vieng-tham/chon', i: 'pin' }, { t: 'Viếng thăm', h: 'vieng-tham', i: 'list' }, { t: 'KPI', h: 'luong-thuong/kpi', i: 'target' }],
    bh: [{ t: 'Bảo hành', h: 'bao-hanh', i: 'shield' }, { t: 'Kanban', h: 'bao-hanh/kanban', i: 'list' }, { t: 'Tra cứu', h: 'bao-hanh/tra-cuu', i: 'search' }],
    cd: [{ t: 'Tài khoản', h: 'tai-khoan', i: 'user' }, { t: 'Thành viên', h: 'thanh-vien', i: 'people' }, { t: 'Nhật ký', h: 'nhat-ky', i: 'list' }]
  };
  // path thuộc sẵn một mục của bộ mặc định (vd Hàng hóa, dù trang đó cũng nằm trong Kho vận) thì giữ bộ mặc định, để bấm một mục không làm chính mục đó biến mất
  D.TABS = (mod, path = '') => {
    let mid = DOCK.ban;
    const inBan = DOCK.ban.some(t => [t.h, ...(t.m || [])].some(h => path === h || path.startsWith(h + '/')));
    if (!inBan && mod && mod.k !== 'ban' && DOCK[mod.k]) {
      const has = new Set(mod.menu.flatMap(i => (i.ch ? i.ch : [i])).map(i => i.h));
      const own = DOCK[mod.k].filter(x => has.has(x.h) && TI[x.i]);
      if (own.length) mid = own;
    }
    return [{ t: 'Trang chủ', h: '', i: 'today' }, ...mid, { t: 'Khác', h: 'khac', i: 'more', last: true }];
  };
  // Số việc đến hạn + thông báo chưa đọc của tôi (hiện trên Trang chủ khi điện thoại không còn thanh trên)
  D.myAlerts = () => ({
    due: (S.activities || []).filter(a => a.user_id === S.me.id && D.actState(a) !== 'planned').length,
    unread: (S.notifications || []).filter(x => !x.read).length
  });
  // Thao tác nhanh: nút + nổi trên điện thoại, hàng nút trên Trang chủ
  D.QUICK = () => [
    { t: 'Tạo đơn bán', i: 'cart', h: 'ban-hang/moi' },
    // Bản 1.1.5 (GY-1226-005): đang ở khách nào thì ô này thành "Đang ở <khách>", bấm là check-out
    ...[(o => (o ? { t: 'Check-out', sub: 'Đang ở ' + o.partner_name, i: 'pin', run: () => D.checkOut(), on: true } : { t: 'Check-in khách', i: 'pin', h: 'vieng-tham/chon' }))(D.openVisit?.())],
    { t: D.isMgr() ? 'Thu / Chi' : 'Thu tiền', i: 'cash', run: () => {
      // Bản 1.1.78 (GY_1226_760): Quản lý chọn lập phiếu thu hay phiếu chi; nhân viên chỉ được thu
      const lap = direction => D.paymentSheet?.({ direction, quick: true });
      if (!D.isMgr()) return lap('thu');
      D.sheet({ title: 'Thu tiền, chi tiền', body: `<div class="qs-list">${[['thu', 'cash', 'Lập phiếu thu'], ['chi', 'wallet', 'Lập phiếu chi']].map(([k, i, t]) => `<button type="button" class="qs-item" data-phieu="${k}">${D.tic(i)}<span>${t}</span>${D.tic('chev', 'chev')}</button>`).join('')}</div>` });
      $$('#modal [data-phieu]').forEach(b => { b.onclick = () => { $('#modal').innerHTML = ''; lap(b.dataset.phieu); }; });
    } },
    { t: 'Thêm khách', i: 'userplus', h: 'khach-hang/moi' },
    // Bản 9.5: tạo nhanh chiến dịch (chương trình bán hàng), form chia nhóm như Thêm khách; chỉ Quản lý tạo được
    // Bản 1.1.11 (GY-1226-018): bấm Chiến dịch chọn Chương trình chiến dịch hoặc CTKM nhóm sản phẩm
    // GY_1226_1152: KH Hành động nằm trong trang Kế hoạch; ô này để Sales xem nhanh chương trình báo khách
    { t: 'CT bán hàng', i: 'tag', h: 'chuong-trinh' },
    // Bản 1.1.7 (GY-1226-007): kế hoạch tách nhóm Đại lý / Dự án, nằm cạnh Chiến dịch
    // Bản 1.1.26 (GY-1226-503): tên ngắn để nút trên điện thoại không xuống 2 dòng
    { t: 'Kế hoạch', i: 'chart', h: 'ke-hoach-hanh-dong' }
  ];
  const quickRun = q => { if (q.run) q.run(); else location.hash = '#/' + q.h; };
  D.quickSheet = () => {
    D.sheet({ title: 'Tạo nhanh', body: `<div class="qs-list">${D.QUICK().map((q, i) => `<button type="button" class="qs-item${q.on ? ' on' : ''}" data-q="${i}">${D.tic(q.i)}<span>${esc(q.t)}${q.sub ? `<small>${esc(q.sub)}</small>` : ''}</span>${D.tic('chev', 'chev')}</button>`).join('')}</div>` });
    $$('#modal [data-q]').forEach(b => { b.onclick = () => { $('#modal').innerHTML = ''; quickRun(D.QUICK()[+b.dataset.q]); }; });
  };
  // Bảng "Thêm": menu của module đang mở + mọi ứng dụng + tiện ích ít dùng
  D.moreSheet = mod => {
    D.sheet({
      title: mod ? mod.t : 'Ứng dụng',
      body: `<div class="msheet">${mod ? mod.menu.map(i => i.ch ? `<h3>${esc(i.t)}</h3>${i.ch.map(c => `<a href="#/${c.h}">${esc(c.t)}</a>`).join('')}` : `<a href="#/${i.h}">${esc(i.t)}</a>`).join('') + '<h3>Ứng dụng khác</h3>' : ''}
        <div class="msheet-apps">${D.MODULES().filter(m => !mod || m.k !== mod.k).map(m => `<a href="#/${m.home}">${khIcon(m)}<span>${esc(m.t)}</span></a>`).join('')}</div>
        <h3>Khác</h3><a href="#/hoat-dong">Hoạt động của tôi</a><a href="#/hop-thu">Thông báo, hộp thư</a><a href="landing/" target="_blank" rel="noopener">Trang tuyển Sales và sản phẩm</a><a href="#/tai-khoan">Tài khoản của tôi</a></div>`
    });
    $$('#modal .msheet a').forEach(a => a.addEventListener('click', () => { $('#modal').innerHTML = ''; }));
  };

  // ---------- Bản 9.2: "Cần chú ý" (Khang 06/12/2026: UI có điểm nhấn để người dùng biết cần quan tâm gì) ----------
  // Gom việc gấp theo mức: bad = trễ / mất tiền (đỏ), warn = đang chờ mình xử lý (cam), info = nên xem (xanh).
  // Tính trên dữ liệu người dùng được thấy (nhân viên: chỉ đơn, khách của mình). Thanh dưới và Trang chủ dùng chung.
  D.focusItems = () => {
    const mgr = D.isMgr(), me = S.me.id, out = [];
    const add = (sev, tab, n, t, sub, h) => { if (n > 0) out.push({ sev, tab, n, t, sub, h }); };
    const ledger = Object.values(D.calc.ledger('customer'));
    const late = ledger.filter(r => D.agingLate(r) > 0);
    add('bad', 'kh', late.length, `khách nợ ${D.agingLateTxt()}`, 'cần thu ' + D.short(D.sum(late, r => D.agingLate(r))), 'cong-no');
    const myActs = (S.activities || []).filter(a => a.user_id === me);
    add('bad', '', myActs.filter(a => D.actState(a) === 'overdue').length, 'việc đã trễ hạn', 'của bạn', 'hoat-dong');
    const stuck = S.orders.filter(o => D.isOverdue && D.isOverdue(o));
    add('bad', 'don', stuck.length, 'đơn quá hạn ở một giai đoạn', 'trị giá ' + D.short(D.sum(stuck, o => Number(o.total))), 'ban-hang/giai-doan');
    if (mgr) { const ap = S.orders.filter(o => o.status === 'moi' && o.approval_state === 'can_duyet'); add('warn', 'don', ap.length, 'báo giá chờ bạn duyệt giá', 'trị giá ' + D.short(D.sum(ap, o => Number(o.total))), 'ban-hang?status=moi'); }
    const help = S.orders.filter(o => o.help_reason && (mgr || o.help_to === me));
    add('warn', 'don', help.length, 'đơn cần hỗ trợ', '', 'ban-hang');
    const out1 = (S.pickings || []).filter(k => k.type === 'xuat' && k.status === 'san_sang');
    add('warn', 'don', out1.length, 'phiếu xuất chờ giao', out1.some(k => k.pick_date < D.today()) ? out1.filter(k => k.pick_date < D.today()).length + ' phiếu đã qua ngày hẹn' : '', 'kho/phieu-xuat?st=cho');
    add('warn', '', myActs.filter(a => D.actState(a) === 'today').length, 'việc hôm nay', '', 'hoat-dong');
    const q = S.orders.filter(o => o.status === 'moi' && o.approval_state !== 'can_duyet');
    add('info', 'don', q.length, 'báo giá chưa chốt', 'trị giá ' + D.short(D.sum(q, o => Number(o.total))), 'ban-hang?status=moi');
    if (mgr) {
      add('warn', '', S.purchases.filter(o => o.status === 'da_dat' && o.expected_date && o.expected_date < D.today()).length, 'đơn mua trễ hẹn', '', 'mua-hang');
      add('warn', '', (S.warranty_claims || []).filter(c => D.claimOverdue?.(c)).length, 'phiếu bảo hành quá hạn', '', 'bao-hanh');
      const low = S.products.filter(p => p.active && D.isGoods(p) && Number(p.min_qty) > 0 && D.calc.qty(p.id) < Number(p.min_qty));
      add('info', '', low.length, 'mặt hàng dưới tồn tối thiểu', low.slice(0, 2).map(p => p.name).join(', ') + (low.length > 2 ? '...' : ''), 'kho/ton-kho');
    }
    add('info', '', (S.notifications || []).filter(x => !x.read).length, 'thông báo chưa đọc', '', 'hop-thu');
    const rank = { bad: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
  };
  const SEV = { bad: ['Gấp', 'alert'], warn: ['Chờ xử lý', 'clock'], info: ['Nên xem', 'chev'] };
  const focusCard = () => {
    const it = D.focusItems();
    const nBad = it.filter(x => x.sev === 'bad').length;
    if (!it.length) return `<section class="card home-card focus ok"><div class="focus-ok">${D.tic('check')}<div><b>Không có việc gấp</b><span class="small">Mọi đơn, công nợ, phiếu kho đều đúng hạn.</span></div></div></section>`;
    return `<section class="card home-card focus ${nBad ? 'has-bad' : ''}"><div class="card-head"><h2>Cần làm</h2>${nBad ? `<span class="focus-chip">${nBad} việc gấp</span>` : ''}</div>
      <div class="focus-list">${it.map(x => `<a href="#/${esc(x.h)}" class="focus-row ${x.sev}"><span class="focus-n num">${x.n > 999 ? '999+' : D.num(x.n)}</span><span class="focus-t"><b>${esc(x.t)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span><span class="focus-tag">${SEV[x.sev][0]}</span>${D.tic('chev', 'chev')}</a>`).join('')}</div></section>`;
  };
  D.focusCard = focusCard;
  function home(v) {
    D.nav = null;
    const mods = D.MODULES();
    const { n, tip } = badges();
    const h = new Date().getHours();
    const al = D.myAlerts();
    const todo = Object.entries(n).filter(([k, x]) => x && mods.some(m => m.k === k)).map(([k, x]) => (k === 'kt' ? ['kt', x, '', 'cong-no'] : [k, x]));
    // Đơn gần đây của tôi (nhân viên) hoặc của cả nhóm (quản lý)
    const mine = S.orders.filter(o => D.isMgr() || o.created_by === S.me.id || D.salesOf?.(o) === S.me.id)
      .slice().sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)) || b.id - a.id).slice(0, 5);
    const day = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' });
    v.innerHTML = `${D.updCard ? D.updCard() : ''}<div class="home">
      <div class="home-top"><div class="home-head"><div class="home-who">${D.profileMenu(true)}<div><p class="home-day">${esc(day.charAt(0).toUpperCase() + day.slice(1))}</p><h1>Trang chủ</h1></div></div>
        <div class="home-acts"><a class="home-link" href="landing/" target="_blank" rel="noopener" title="Sản phẩm Yamasu và chính sách tuyển Sales (mở tab mới)">Trang tuyển Sales ↗</a>
          <button type="button" class="home-ic ic-bot" aria-label="Hỏi trợ lý" title="Trợ lý"><svg class="hi" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3.500H7A3.500 3.500 0 0 0 3.500 7v8A3.500 3.500 0 0 0 7 18.500h1.500V22l4.300-3.500H17a3.500 3.500 0 0 0 3.500-3.500v-4"/><path d="M7.300 14.300 9.700 8l2.400 6.300M8.100 12.300h3.200M15 8v6.300"/><path class="dac" d="M19.300 1.200l.95 2.550 2.550.95-2.550.95-.95 2.550-.95-2.550-2.550-.95 2.550-.95z"/></svg></button>
          <a class="home-ic ic-rep" href="#/bao-cao" aria-label="Báo cáo" title="Báo cáo"><svg class="hi" viewBox="0 0 24 24" aria-hidden="true"><path class="h1" d="M10.500 4.200A8.500 8.500 0 1 0 19.800 13.500h-7.800a1.500 1.500 0 0 1-1.500-1.500z"/><path class="h2" d="M14.500 2.800v5.700a1 1 0 0 0 1 1h5.700a8.200 8.200 0 0 0-6.700-6.700z"/></svg></a>
          <a class="home-ic ic-noti" href="#/hop-thu" aria-label="Thông báo${al.unread ? `: ${al.unread} chưa đọc` : ''}" title="Thông báo"><svg class="hi" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v3.700l-1.800 3.100a.9.9 0 0 0 .8 1.400h14a.9.9 0 0 0 .8-1.400L18 12.700V9a6 6 0 0 0-6-6zM9.700 20.300a2.500 2.500 0 0 0 4.600 0"/></svg>${al.unread ? `<span class="st-n">${al.unread}</span>` : ''}</a>
          </div></div>
      <div class="home-sticky"><div class="home-find"><div class="tim-ai"><svg class="tim-kinh" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="11.500" r="6.500"/><path d="m15.500 16.500 4.500 4.500M18.500 2.500v5M16 5h5"/></svg><input type="search" id="home-find" placeholder="Tìm kiếm thông minh" autocomplete="off" aria-label="Tìm nhanh chức năng, menu">${window.SpeechRecognition || window.webkitSpeechRecognition ? '<button type="button" class="tim-mic" aria-label="Nói để tìm"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/></svg></button>' : ''}<button type="button" class="tim-bot" aria-label="Hỏi trợ lý">AI</button></div><button type="button" class="tim-loc" aria-label="Chọn nhóm chức năng"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button><div class="home-find-res" id="home-find-res" hidden></div></div></div>
      <div class="quick qk">${D.QUICK().map((q, i) => `<button type="button" class="qa${q.on ? ' on' : ''}" data-q="${i}"><i>${D.tic(q.i)}</i>${q.sub ? `<span class="qa-t"><small>${esc(q.sub)}</small><span>${esc(q.t)}</span></span>` : `<span>${esc(q.t)}</span>`}</button>`).join('')}</div></div>
      ${D.homeDeXuat ? D.homeDeXuat() : ''}
      ${focusCard()}
      ${monthTiles()}
      <div class="home-cols home-cols-1">
        <section class="card home-card"><div class="card-head"><h2>${D.isMgr() ? 'Đơn mới nhất' : 'Đơn của tôi'}</h2><a href="#/ban-hang" class="small">Xem tất cả</a></div>
          ${mine.length ? `<div class="todo-list">${mine.map(o => `<a href="#/ban-hang/${o.id}" class="todo-row ord st-${esc(o.status)}"><span class="t"><b>${esc(o.partner_name || 'Khách lẻ')}</b><span class="small">${esc(o.code || '')} · ${esc(D.fmtDate(o.order_date))}${D.isMgr() ? ' · ' + esc(D.nameOf(D.salesOf(o)) || 'Chưa giao') : ''}</span></span><span class="r"><b class="num">${esc(D.money(o.total))}</b>${D.statusPill(D.DOCS.order, o.status)}</span></a>`).join('')}</div>` : '<p class="muted home-empty">Chưa có đơn nào. Bấm "Tạo đơn bán" để lập đơn đầu tiên.</p>'}
        </section>
      </div>
      <h2 class="home-h apps-h">Ứng dụng</h2>
      <div class="apps">${mods.map(m => `<a class="app" href="#/${m.home}" title="${n[m.k] ? `${n[m.k]} ${tip[m.k]}` : m.t}">
        <span class="app-ic">${D.appIcon(m.g, m.c, 52)}${n[m.k] ? `<span class="badge-n">${n[m.k]}</span>` : ''}</span><span class="app-t">${esc(m.t)}</span></a>`).join('')}</div>
    </div>`;
    const hf = $('#home-find', v), hfr = $('#home-find-res', v);
    $$('.home-ic', v).forEach(b => b.addEventListener('pointerdown', () => { b.classList.add('cham'); setTimeout(() => b.classList.remove('cham'), 450); }));
    $$('.tim-bot,.ic-bot', v).forEach(b => { b.onclick = () => D.moTroLy?.(); });
    const mic = $('.tim-mic', v); if (mic) mic.onclick = () => D.noi?.(hf);
    const loc = $('.tim-loc', v); if (loc) loc.onclick = () => D.sheet({
      title: 'Chọn nhóm chức năng', body: `<div class="qs-list qs-gon">${mods.map((m, i) => `<button type="button" class="qs-item" data-nhom="${i}">${khIcon(m)}<span>${esc(m.t)}</span></button>`).join('')}</div>`,
      onOpen: f => $$('[data-nhom]', f).forEach(b => { b.onclick = () => { const m = mods[+b.dataset.nhom]; $('#modal').innerHTML = ''; if (m.k === 'qr' || ((m.menu || []).length === 1 && !m.menu[0].ch)) return D.go(m.home); D.moreSheet(m); }; })
    });
    if (hf && hfr) {
      const entries = [];
      mods.forEach(m => {
        entries.push({ t: m.t, sub: 'Ứng dụng', h: m.home });
        (m.menu || []).forEach(it => {
          if (it.ch) it.ch.forEach(c => entries.push({ t: c.t, sub: `${m.t} › ${it.t}`, h: c.h }));
          else entries.push({ t: it.t, sub: m.t, h: it.h });
        });
      });
      D.QUICK().forEach((q, i) => entries.push({ t: q.t, sub: 'Thao tác nhanh', q: i, h: q.h || '' }));
      const renderFind = q => {
        const kw = D.norm(q || '');
        if (!kw) { hfr.hidden = true; hfr.innerHTML = ''; return; }
        const hit = entries.filter(x => D.norm(x.t + ' ' + x.sub).includes(kw)).slice(0, 10);
        hfr.hidden = false;
        hfr.innerHTML = hit.length ? hit.map((x, idx) => `<button type="button" class="hf-it" data-hf="${idx}"><b>${esc(x.t)}</b><small>${esc(x.sub)}</small></button>`).join('')
          : '<p class="small muted" style="margin:6px 10px">Không tìm thấy chức năng phù hợp.</p>';
        hfr.querySelectorAll('[data-hf]').forEach(b => {
          b.onclick = () => {
            const it = hit[Number(b.dataset.hf)];
            if (it.q != null) quickRun(D.QUICK()[it.q]);
            else D.go(it.h);
          };
        });
      };
      hf.oninput = () => renderFind(hf.value);
      hf.onkeydown = e => { if (e.key === 'Escape') { hf.value = ''; renderFind(''); } else if (e.key === 'Enter') { const first = hfr.querySelector('[data-hf]'); if (first) { e.preventDefault(); first.click(); } } };
    }
    $$('.quick [data-q]', v).forEach(b => { b.onclick = () => { $$('.quick [data-q]', v).forEach(x => x.classList.remove('on')); b.classList.add('on'); quickRun(D.QUICK()[+b.dataset.q]); }; });
  }
  D.routes[''] = v => home(v);

  // ---------- Bản 8.6: 4 ô số trên Trang chủ (chỉ đọc số liệu có sẵn, so với cùng kỳ kỳ trước) ----------
  // Bản 8.8: chọn kỳ nhanh Hôm nay / Tuần này / Tháng này / Quý này / Năm nay
  // Tháng trước và 3 tháng cũ hơn ghi đích danh (vd "Tháng 9/2026"): so cả tháng với cả tháng liền trước
  const MPER = {
    d: ['Hôm nay', 'so với hôm qua'],
    d1: ['Hôm qua', 'so với hôm trước'],
    w: ['Tuần này', 'so với cùng kỳ tuần trước'],
    w1: ['Tuần trước', 'so với tuần trước nữa'],
    m: ['Tháng này', 'so với tháng trước'],
    m1: ['Tháng cùng kỳ', 'tháng này của năm trước'],
    q: ['Quý này', 'so với quý trước'],
    q1: ['Quý cùng kỳ', 'quý này của năm trước'],
    y: ['Năm nay', 'so với năm trước'],
    y1: ['Năm cùng kỳ', 'cùng kỳ năm trước'],
    custom: ['Khoảng thời gian', 'chọn từ ngày - đến ngày']
  };
  const perRange = (k, t, per) => {
    const d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10));
    const ymd = x => D.ymd(x);
    if (k === 'custom') {
      const c0 = per?.from || t, c1 = per?.to || t;
      const a = c0 <= c1 ? c0 : c1, b = c0 <= c1 ? c1 : c0;
      const da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
      const len = Math.max(1, Math.round((db - da) / 864e5) + 1);
      const p1 = new Date(da); p1.setDate(p1.getDate() - 1);
      const p0 = new Date(p1); p0.setDate(p0.getDate() - len + 1);
      return { cur0: a, cur1: b, prev0: ymd(p0), prev1: ymd(p1) };
    }
    let s0, p0, pEnd;
    if (k === 'd') { s0 = new Date(d); p0 = new Date(d); p0.setDate(p0.getDate() - 1); pEnd = new Date(p0); }
    else if (k === 'd1') { s0 = new Date(d); s0.setDate(s0.getDate() - 1); p0 = new Date(s0); p0.setDate(p0.getDate() - 1); return { cur0: ymd(s0), cur1: ymd(s0), prev0: ymd(p0), prev1: ymd(p0) }; }
    else if (k === 'w') { s0 = new Date(d); s0.setDate(d.getDate() - ((d.getDay() + 6) % 7)); p0 = new Date(s0); p0.setDate(p0.getDate() - 7); pEnd = new Date(p0); pEnd.setDate(pEnd.getDate() + 6); }
    else if (k === 'w1') { const ws = new Date(d); ws.setDate(d.getDate() - ((d.getDay() + 6) % 7)); s0 = new Date(ws); s0.setDate(s0.getDate() - 7); const s1 = new Date(s0); s1.setDate(s1.getDate() + 6); p0 = new Date(s0); p0.setDate(p0.getDate() - 7); const p1 = new Date(p0); p1.setDate(p1.getDate() + 6); return { cur0: ymd(s0), cur1: ymd(s1), prev0: ymd(p0), prev1: ymd(p1) }; }
    else if (k === 'm1' || k === 'q1' || k === 'y1') {
      const m0 = k === 'm1' ? d.getMonth() : k === 'q1' ? Math.floor(d.getMonth() / 3) * 3 : 0;
      s0 = new Date(d.getFullYear(), m0, 1);
      const days = Math.round((d - s0) / 864e5);
      p0 = new Date(d.getFullYear() - 1, m0, 1);
      const pEnd2 = new Date(d.getFullYear() - 1, m0 + (k === 'm1' ? 1 : k === 'q1' ? 3 : 12), 0);
      const p1 = new Date(p0); p1.setDate(p1.getDate() + days);
      return { cur0: ymd(s0), cur1: t, prev0: ymd(p0), prev1: ymd(p1 > pEnd2 ? pEnd2 : p1) };
    } else {
      const n = k === 'm' ? 1 : k === 'q' ? 3 : 12;
      const m0 = k === 'm' ? d.getMonth() : k === 'q' ? Math.floor(d.getMonth() / 3) * 3 : 0;
      s0 = new Date(d.getFullYear(), m0, 1); p0 = new Date(d.getFullYear(), m0 - n, 1); pEnd = new Date(d.getFullYear(), m0, 0);
    }
    // Cùng kỳ: kỳ trước tính tới cùng số ngày đã qua của kỳ này (không quá cuối kỳ trước)
    const days = Math.round((d - s0) / 864e5);
    const p1 = new Date(p0); p1.setDate(p1.getDate() + days);
    return { cur0: ymd(s0), cur1: t, prev0: ymd(p0), prev1: ymd(p1 > pEnd ? pEnd : p1) };
  };
  function monthTiles() {
    const t = D.today();
    const per = D.filter('home-per', { p: 'm', seg: 'all', from: t.slice(0, 8) + '01', to: t });
    if (!MPER[per.p]) per.p = 'm';
    const seg = per.seg || 'all';
    const { cur0, cur1, prev0, prev1 } = perRange(per.p, t, per);
    const inCur = d => d && d >= cur0 && d <= cur1, inPrev = d => d && d >= prev0 && d <= prev1;
    const custOf = id => (S.customers || []).find(c => c.id === id);
    const dv = per.dv || '';
    const sp = D.isMgr() ? (per.sp || '') : '';
    const segOk = c => seg === 'all' ? true : seg === 'du_an' ? /^DA/i.test(c?.cust_group || '') : !/^DA/i.test(c?.cust_group || '');
    const mine = o => (D.isMgr() ? (!sp || D.salesOf?.(o) === sp) : (o.created_by === S.me.id || D.salesOf?.(o) === S.me.id)) && segOk(custOf(o.partner_id)) && (!dv || D.dvOf(o) === dv);
    const counted = D.DOCS.order.counted;
    const ords = S.orders.filter(o => counted.includes(o.status) && mine(o));
    const pick = f => ords.filter(o => f(String(o.order_date || '').slice(0, 10)));
    const oc = pick(inCur), op = pick(inPrev);
    const buyerIds = l => [...new Set(l.map(o => o.partner_id || o.customer_id || o.partner_name))];
    const buyers = l => buyerIds(l).length;
    const custs = (S.customers || []).filter(c => segOk(c) && (!dv || D.dvOf(c) === dv) && (!sp || (c.salesperson_id || c.created_by) === sp));
    const newList = f => custs.filter(c => f(String(c.created_at || '').slice(0, 10)) && (D.isMgr() || c.created_by === S.me.id));
    const newC = f => newList(f).length;
    const sum = l => D.sum(l, o => Number(o.total) || 0);
    // GY_1226_935..939: lưu danh sách đúng với từng ô để chạm vào hiện ra đúng danh sách đó
    const bList = buyerIds(oc).map(id => custOf(id) || { id: null, name: String(id || 'Khách lẻ') });
    const nList = newList(inCur);
    D._mtData = { oc, rev: sum(oc), bList, nList, kyTxt: per.p === 'custom' ? `${D.fmtDate(cur0)} - ${D.fmtDate(cur1)}` : MPER[per.p][0] };
    const tiles = [
      { k: 'don', t: 'Đơn hàng', v: oc.length, p: op.length, f: D.num },
      { k: 'ds', t: 'Doanh số', v: sum(oc), p: sum(op), f: D.short },
      { k: 'khm', t: 'Khách mua hàng', v: buyers(oc), p: buyers(op), f: D.num },
      { k: 'khn', t: 'Khách mới', v: newC(inCur), p: newC(inPrev), f: D.num, e: 'Chưa có khách mới trong kỳ' }
    ];
    // Cả hai kỳ bằng 0 thì không hiện %, tránh kiểu "▲ 0%" gây hiểu nhầm
    // Bản 9.1: kỳ này bằng 0 thì không hiện "▼ 100%" đỏ, chỉ ghi nhãn nhẹ
    const delta = (v, p, e) => !v ? `<span class="mt-d mt-none">${esc(e || 'Chưa có đơn trong kỳ')}</span>` : !p ? '<span class="mt-d up">Mới</span>'
      : (() => { const x = Math.round((v - p) / p * 100); return x === 0 ? '<span class="mt-d">Bằng kỳ trước</span>' : `<span class="mt-d ${x > 0 ? 'up' : 'down'}">${x > 0 ? '▲' : '▼'} ${Math.abs(x)}%</span>`; })();
    // Bản 1.1.85 (GY_1226_807): trình bày theo mẫu anh Hai: tiêu đề + phễu lọc, dòng đang xem, 4 ô màu, mục tiêu doanh số
    const segTxt = { all: 'Tất cả khách', dai_ly: 'Đại lý', du_an: 'Dự án' }[seg];
    const spTxt = sp ? (D.nameOf?.(sp) || '') : '';
    const kyTxt = per.p === 'custom' ? `${D.fmtDate(cur0)} - ${D.fmtDate(cur1)}` : MPER[per.p][0];
    return `<section class="mtiles-w"><div class="tq-h"><h2>Tổng quan</h2><button type="button" class="tq-loc tq-mau" data-mauo aria-label="Đổi màu bốn ô"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.300 0 2-.9 2-1.900 0-1.300-1-1.600-1-2.700 0-.9.7-1.500 1.700-1.500H17a4 4 0 0 0 4-4C21 6.300 17 3 12 3z" fill="none" stroke="currentColor" stroke-width="1.800"/><circle cx="7.700" cy="11" r="1.300"/><circle cx="11" cy="7.300" r="1.300"/><circle cx="15.800" cy="8.300" r="1.300"/></svg></button><button type="button" class="tq-loc" data-tq aria-label="Tham số báo cáo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button></div>
      <button type="button" class="tq-sub" data-tq title="${esc(MPER[per.p][1])}"><span>${D.tic('clock')}${esc(kyTxt)}</span><span>${D.tic('people')}${esc(segTxt)}</span>${spTxt ? `<span>${esc(spTxt)}</span>` : ''}</button>
      <div class="tq-tab" role="group" aria-label="Công ty">${[['', 'Tất cả'], ['TPT', 'TPT'], ['TK', 'TK']].map(([k, l]) => `<button type="button" data-hdv="${k}" aria-pressed="${dv === k}">${l}</button>`).join('')}</div>
      <div class="mtiles">${tiles.map((x, i) => `<button type="button" class="mt mt-c${i}" data-mtile="${x.k}"><span class="mt-bt">${D.tic({ don: 'cart', ds: 'cash', khm: 'people' }[x.k] || 'userplus')}</span><span class="mt-t">${esc(x.t)}</span><b class="mt-v num">${esc(x.f(x.v))}</b>${delta(x.v, x.p, x.e)}</button>`).join('')}</div>
      ${mucTieu(per.p, t, dv, seg, sum(oc))}</section>`;
  }
  function moTileList(k) {
    const d = D._mtData; if (!d) return;
    const close = f => $$('a[href^="#/"]', f).forEach(a => a.addEventListener('click', () => { $('#modal').innerHTML = ''; }));
    if (k === 'don' || k === 'ds') {
      const list = d.oc.slice().sort((a, b) => String(b.order_date || '').localeCompare(String(a.order_date || '')) || b.id - a.id);
      D.sheet({
        title: k === 'don' ? `Đơn hàng (${D.num(list.length)})` : `Doanh số · ${D.money(d.rev)}`,
        sub: `${d.kyTxt} · ${D.num(list.length)} đơn đã chốt`,
        body: list.length ? `<div class="todo-list">${list.map(o => `<a href="#/ban-hang/${o.id}" class="todo-row ord st-${esc(o.status)}"><span class="t"><b>${esc(o.partner_name || 'Khách lẻ')}</b><span class="small">${esc(o.code || '')} · ${esc(D.fmtDate(o.order_date))}</span></span><span class="r"><b class="num">${esc(D.money(o.total))}</b>${D.statusPill(D.DOCS.order, o.status)}</span></a>`).join('')}</div>`
          : '<p class="small muted">Không có đơn hàng nào trong kỳ này.</p>',
        onOpen: close
      });
      return;
    }
    const list = (k === 'khm' ? d.bList : d.nList).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
    D.sheet({
      title: k === 'khm' ? `Khách mua hàng (${D.num(list.length)})` : `Khách mới (${D.num(list.length)})`,
      sub: `${d.kyTxt}`,
      body: list.length ? `<div class="kh-list">${list.map(c => {
        const sub = [c.code, c.phone || c.contact_phone, c.province].filter(Boolean).join(' · ');
        return c.id ? `<a href="#/khach-hang/${c.id}"><span><b>${esc(c.name)}</b>${sub ? `<br><small class="muted">${esc(sub)}</small>` : ''}</span>${D.tic('chev', 'chev')}</a>`
          : `<div style="padding:12px 16px;border-top:.5px solid var(--line)"><b>${esc(c.name)}</b></div>`;
      }).join('')}</div>` : '<p class="small muted">Không có khách hàng nào trong kỳ này.</p>',
      onOpen: close
    });
  }
  // Mục tiêu doanh số của kỳ đang xem, lấy từ chỉ tiêu công ty ở Giao doanh số. Chỉ Quản lý, vì nhân viên chỉ thấy đơn của mình
  function mucTieu(p, t, dv, seg, dat) {
    const lv = { m: 'thang', q: 'quy', y: 'nam' }[p];
    if (!D.isMgr()) return '';
    const gs = !lv ? [] : (S.sales_goals || []).filter(g => g.scope === 'cong_ty' && g.dim === 'tong' && g.period_type === lv && g.date_from <= t && t <= g.date_to && !g.is_trial && (!dv || D.dvOf(g) === dv));
    const theo = gs.filter(g => (seg === 'all' ? !g.cust_seg : g.cust_seg === seg));
    const mt = D.sum(seg === 'all' && !theo.length ? gs : theo, g => Number(g.revenue_target) || 0);
    const pc = mt ? Math.round(dat / mt * 100) : 0;
    return `<div class="tq-mt"><div class="tq-h"><h2>Mục tiêu doanh số</h2><button type="button" class="tq-loc" data-tq aria-label="Lọc mục tiêu doanh số"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button></div>
      <div class="tq-mt-top"><b class="num">${esc(D.short(dat))}${mt ? ` <span class="muted">/ ${esc(D.short(mt))}</span>` : ''}</b><span class="tq-mt-pct ${mt ? (pc >= 100 ? 'ok' : pc < 50 ? 'low' : '') : ''}">${mt ? `${D.num(pc)}%` : 'Chưa đặt'}</span></div>
      <div class="tq-bar"><i style="width:${mt ? Math.min(100, Math.max(pc, 2)) : 0}%"></i></div>
      <p class="tq-ghi${mt ? '' : ' chua'}">${mt ? `Đạt ${D.num(pc)}% mục tiêu${mt > dat ? ` · còn thiếu ${esc(D.short(mt - dat))}` : ' · đã vượt chỉ tiêu'}` : lv ? 'Chưa có mục tiêu doanh số kỳ này' : 'Mục tiêu đặt theo tháng, quý, năm'}</p></div>`;
  }
  function thamSo() {
    const t = D.today(), per = D.filter('home-per', { p: 'm', seg: 'all' });
    const chon = (n, l, o, cur) => `<label class="field wide"><span>${l}</span><select name="${n}">${o.map(([k, x]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    const nvOpts = [['', 'Tất cả nhân viên'], ...(S.profiles || []).filter(p => p.active !== false).map(p => [p.id, p.full_name])];
    D.sheet({
      title: 'Tham số báo cáo', sub: 'Tổng quan', submit: 'Áp dụng',
      body: `<div class="form-grid">${chon('p', 'Thời gian', Object.entries(MPER).map(([k, [l]]) => [k, l]), per.p || 'm')}
        <label class="field"><span>Từ ngày</span><input type="date" name="tu" value="${esc(per.from || t.slice(0, 8) + '01')}"></label>
        <label class="field"><span>Đến ngày</span><input type="date" name="den" value="${esc(per.to || t)}"></label>
        ${chon('dv', 'Công ty / Đơn vị', [['', 'Tất cả (TPT + TK)'], ['TPT', 'CTY TPT'], ['TK', 'CTY TK']], per.dv || '')}
        ${chon('seg', 'Nhóm khách', [['all', 'Tất cả khách'], ['dai_ly', 'Đại lý'], ['du_an', 'Dự án']], per.seg || 'all')}
        ${D.isMgr() ? chon('sp', 'Nhân viên phụ trách', nvOpts, per.sp || '') : ''}
        ${D.isMgr() ? '<p class="wide small"><a href="#/giao-doanh-so" data-dat>Đặt mục tiêu doanh số</a></p>' : ''}</div>`,
      onOpen: f => {
        const an = () => [f.tu, f.den].forEach(x => { x.closest('label').hidden = f.p.value !== 'custom'; });
        f.p.addEventListener('change', an); an();
        $('[data-dat]', f)?.addEventListener('click', () => { $('#modal').innerHTML = ''; });
      },
      onSubmit: f => {
        Object.assign(per, { p: f.p.value, dv: f.dv.value, seg: f.seg.value, from: f.tu.value, to: f.den.value, sp: f.sp ? f.sp.value : '' });
        const sec = document.querySelector('.mtiles-w'); if (sec) sec.outerHTML = monthTiles();
        return true;
      }
    });
  }
  document.addEventListener('click', e => {
    const mt = e.target.closest?.('[data-mtile]'); if (mt) return moTileList(mt.dataset.mtile);
    if (e.target.closest?.('[data-tq]')) return thamSo();
    if (e.target.closest?.('[data-mauo]')) return D.chonMauO();
    const b = e.target.closest?.('[data-hdv]'); if (!b) return;
    D.filter('home-per', { p: 'm', seg: 'all' }).dv = b.dataset.hdv;
    const sec = b.closest('.mtiles-w'); if (sec) sec.outerHTML = monthTiles();
  });
  let sx = 0;
  document.addEventListener('touchstart', e => { if (e.target.closest?.('.mtiles-w')) sx = e.touches[0]?.clientX || 0; }, { passive: true });
  document.addEventListener('touchend', e => {
    const sec = e.target.closest?.('.mtiles-w'); if (!sec || !sx) return;
    const dx = (e.changedTouches[0]?.clientX || 0) - sx; sx = 0;
    if (Math.abs(dx) < 50) return;
    const f = D.filter('home-per', { p: 'm', seg: 'all' }), ord = ['all', 'dai_ly', 'du_an'];
    f.seg = ord[(ord.indexOf(f.seg || 'all') + (dx < 0 ? 1 : 2)) % 3];
    sec.outerHTML = monthTiles();
  }, { passive: true });
  D.monthTiles = monthTiles;

  // ---------- Bản 8.6: trang "Khác" (mục cuối thanh dưới) như app CRM anh Hai gửi ----------
  // Mọi mục menu lá mà người dùng được xem, kèm module để lấy icon
  const leaves = () => {
    const out = [], seen = new Set();
    D.MODULES().forEach(m => m.menu.forEach(i => (i.ch || [i]).forEach(c => { if (!seen.has(c.h)) { seen.add(c.h); out.push({ ...c, m, grp: i.ch ? i.t : '' }); } })));
    return out;
  };
  const PIN_DEF = ['viec', 'vieng-tham/chon', 'cong-no', 'cong-no/nhan-vien', 'kho', 'luong-thuong/kpi', 'tuyen-dung', 'tong-quan'];
  const pinKey = () => 'leandms-pins-' + (S.me && S.me.id);
  const getPins = () => { try { const x = JSON.parse(localStorage.getItem(pinKey())); if (Array.isArray(x)) return x; } catch (e) { /* dùng mặc định */ } return PIN_DEF; };
  // Cùng nhóm chức năng dùng chung biểu tượng ở Đã ghim và Ứng dụng.
  const KH_MOD_ICON = { dash: 'chart', cv: 'check', lh: 'people', ban: 'order', mua: 'cart', kho: 'box',
    kt: 'wallet', lt: 'cash', bh: 'shield', gy: 'chat', qr: 'qr', cd: 'sliders', ht: 'server' };
  // Bản 1.1.82 (GY_1226_753): mỗi mục một hình riêng (D.leafIcon, js/v-them.js)
  const khIcon = (m, h, gon) => `<span class="kh-icon" style="--kh-icon-color:${m.c}">${(h && D.leafIcon?.(h, gon)) || (D.APP_HINH?.[m.k] ? `<svg class="tic" viewBox="0 0 24 24" aria-hidden="true">${D.APP_HINH[m.k]}</svg>` : D.tic(KH_MOD_ICON[m.k]))}</span>`;
  // Mục "Tổng quan" / "Tổng hợp" của module nào cũng trùng tên: ghim thì hiện tên module cho dễ phân biệt.
  const PIN_LABEL = { 'ban-hang/chi-tiet': 'Chi tiết đơn', 'ban-hang/diem-ket': 'Điểm kẹt', 'chiet-khau': 'Chiết khấu', 'cong-no': 'Phải thu',
    'cong-no/nhan-vien': 'Nợ theo NV', 'luong-thuong/kpi': 'KPI lương', 'vieng-tham/chon': 'Check-in' };
  const tile = ({ h, t, m }) => {
    const label = PIN_LABEL[h] || (/^Tổng (quan|hợp)$/.test(t) ? m.t : t);
    return `<a class="kh-it kh-pin" href="#/${esc(h)}" title="${esc(t)}">${khIcon(m, h, true)}<span>${esc(label)}</span></a>`;
  };
  // Bản 9.2 (góp ý anh Hai 06/12): gom báo cáo theo nhóm nghiệp vụ, mở/đóng từng nhóm, nhớ nhóm đang mở
  const REP_GRP = [['ban', 'Bán hàng', ['ban', 'lt', 'lh']], ['kt', 'Kế toán', ['kt']], ['kho', 'Kho vận', ['kho']], ['mua', 'Mua hàng', ['mua']], ['khac', 'Dịch vụ sau bán hàng', ['cv', 'bh', 'dash']]];
  const repGroups = reps => {
    const out = REP_GRP.map(([k, t, ms]) => ({ k, t, l: reps.filter(x => ms.includes(x.m.k)) }));
    const rest = reps.filter(x => !REP_GRP.some(g => g[2].includes(x.m.k)));
    if (rest.length) out[out.length - 1].l.push(...rest);
    return out.filter(g => g.l.length);
  };
  const openRg = () => { try { return JSON.parse(localStorage.getItem('leandms-rg') || '[]'); } catch (e) { return []; } };
  function khac(v) {
    D.nav = null;
    const all = leaves(), mods = D.MODULES();
    const pins = getPins().map(h => all.find(x => x.h === h)).filter(Boolean);
    const reps = all.filter(x => x.grp === 'Báo cáo');
    const al = D.myAlerts();
    v.innerHTML = `<div class="khac">
      <a class="kh-me" href="#/tai-khoan"><span class="avatar">${esc(D.initials(S.me.full_name))}</span><span class="kh-me-t"><b>${esc(S.me.full_name)}</b><small>${esc(D.ROLE[S.me.role] || '')}</small></span>${D.tic('chev', 'chev')}</a>
      <section class="kh-sec"><div class="kh-h"><h2>Đã ghim</h2></div>
        ${pins.length ? `<div class="kh-khung"><div class="kh-grid">${pins.map(tile).join('')}</div></div>` : '<p class="muted small">Chưa ghim mục nào.</p>'}
        <button type="button" class="btn kh-edit" data-pin-edit>Tùy chỉnh</button></section>
      <section class="kh-sec"><div class="kh-h"><h2>Ứng dụng</h2></div>
        <div class="kh-grid">${mods.map(m => `<button type="button" class="kh-it" data-mod="${esc(m.k)}">${khIcon(m)}<span>${esc(m.t)}</span></button>`).join('')}</div></section>
      ${reps.length ? `<section class="kh-sec"><div class="kh-h"><h2>Báo cáo</h2></div>
        ${repGroups(reps).map((g, i) => `<details class="kh-grp" data-rg="${esc(g.k)}" ${openRg().includes(g.k) || (!openRg().length && i === 0) ? 'open' : ''}><summary><span>${esc(g.t)}</span><small>${g.l.length}</small>${D.tic('chev', 'chev')}</summary>
          <div class="kh-list">${g.l.map(x => `<a href="#/${esc(x.h)}"><span>${esc(x.t)}</span>${D.tic('chev', 'chev')}</a>`).join('')}</div></details>`).join('')}</section>` : ''}
      <section class="kh-sec"><div class="kh-h"><h2>Tiện ích</h2></div>
        <div class="kh-list"><a href="#/muc-tieu"><span>Quản lý công việc</span>${D.tic('chev', 'chev')}</a>
          <a href="#/hoat-dong"><span>Hoạt động của tôi</span>${al.due ? `<small>${al.due} cần làm</small>` : ''}${D.tic('chev', 'chev')}</a>
          <button type="button" data-troly><span>Hỏi trợ lý</span>${D.tic('chev', 'chev')}</button>
          <a href="#/hop-thu"><span>Thông báo, hộp thư</span>${al.unread ? `<small>${al.unread} chưa đọc</small>` : ''}${D.tic('chev', 'chev')}</a>
          <a href="landing/" target="_blank" rel="noopener"><span>Trang tuyển Sales và sản phẩm ↗</span></a></div></section>
    </div>`;
    $$('[data-mod]', v).forEach(b => {
      b.onclick = () => {
        const m = mods.find(x => x.k === b.dataset.mod);
        if (!m) return;
        if (m.k === 'qr' || ((m.menu || []).length === 1 && !m.menu[0].ch)) return D.go(m.home);
        D.moreSheet(m);
      };
    });
    $$('.kh-grp', v).forEach(d => d.addEventListener('toggle', () => localStorage.setItem('leandms-rg', JSON.stringify($$('.kh-grp[open]', v).map(x => x.dataset.rg)))));
    $('[data-pin-edit]', v).onclick = () => pinSheet(v);
    $('[data-troly]', v).onclick = () => D.moTroLy?.();
  }
  function pinSheet(v) {
    const all = leaves(), on = new Set(getPins());
    const byMod = D.MODULES().map(m => ({ m, l: all.filter(x => x.m.k === m.k) })).filter(g => g.l.length);
    D.sheet({
      title: 'Chọn mục ghim', sub: 'Mục đã ghim hiện ở đầu trang Khác.',
      body: `<div class="pin-f">${byMod.map(g => `<h3>${esc(g.m.t)}</h3>${g.l.map(x => `<label class="pin-r"><input type="checkbox" name="p" value="${esc(x.h)}" ${on.has(x.h) ? 'checked' : ''}><span>${esc(x.t)}</span></label>`).join('')}`).join('')}</div>`,
      danger: { label: 'Về mặc định', run: () => { localStorage.removeItem(pinKey()); setTimeout(() => khac(v)); return true; } },
      onSubmit: f => { localStorage.setItem(pinKey(), JSON.stringify($$('input[name="p"]:checked', f).map(i => i.value))); setTimeout(() => khac(v)); return true; }
    });
  }
  D.routes.khac = v => khac(v);
  // GY_1226_925: trang Báo cáo dạng danh sách phẳng gọn như mẫu anh Hai gửi
  // GY_1226_1123: chia nhóm, mỗi mục có biểu tượng và một dòng nói xem được gì; ô tìm ở trên
  const BAO_CAO_LIST = () => [
    ['Tổng quan', 'tong-quan', 'today', 'Doanh số, đơn, nợ, kho trên một trang', 'Kế hoạch và tổng quan'],
    ['Mục tiêu doanh số', 'giao-doanh-so', 'target', 'Chỉ tiêu và thực đạt từng công ty, từng người', 'Kế hoạch và tổng quan'],
    ['Kế hoạch hành động', 'ke-hoach-don-bay', 'bolt', '5 đòn bẩy tạo 3 kết quả kinh doanh', 'Kế hoạch và tổng quan'],
    ['Doanh số theo nhân viên', 'ban-hang/pheu', 'people', 'Phễu bán hàng, so sánh từng người', 'Bán hàng'],
    ['Doanh số theo đơn vị', 'tong-quan/ban-hang', 'chart', 'Theo tháng, sản phẩm và khách mua nhiều', 'Bán hàng'],
    ['Doanh số theo mặt hàng', 'ban-hang/chi-tiet', 'tag', 'Từng dòng hàng trong đơn bán', 'Bán hàng'],
    ['Hàng hoá đã bán', 'ban-hang/phan-tich', 'pie', 'Phân tích theo khách, tỉnh, nhóm, kỳ', 'Bán hàng'],
    ['Phân tích cơ hội theo giai đoạn', 'ban-hang/giai-doan', 'list', 'Đơn đang nằm ở bước nào', 'Bán hàng'],
    ['Điểm kẹt bán hàng', 'ban-hang/diem-ket', 'clock', 'Bước nào giữ đơn lâu nhất', 'Bán hàng'],
    ['Tăng trưởng khách hàng', 'khach-hang/vong-doi', 'userplus', 'Khách mới, đang mua, có nguy cơ, ngủ đông', 'Khách hàng'],
    ['Báo cáo viếng thăm', 'vieng-tham/bao-cao', 'pin', 'Lượt ghé, kết quả, doanh số sau khi ghé', 'Khách hàng'],
    ...(D.canSeeMargin() ? [['Báo cáo lời lỗ', 'lai-lo', 'wallet', 'Doanh thu, giá vốn, chi phí, lợi nhuận', 'Kho và tài chính']] : []),
    ['Phân tích nhập xuất kho', 'kho/phan-tich', 'box', 'Số lượng vào ra theo kho và mặt hàng', 'Kho và tài chính'],
    ['Phân tích thu chi', 'ke-toan/phan-tich', 'cash', 'Tiền vào, tiền ra theo loại và quỹ', 'Kho và tài chính']
  ];
  function baoCao(v) {
    D.nav = 'bao-cao';
    const ds = BAO_CAO_LIST(), st = D.filter('bao-cao', { az: false });
    const dong = x => `<a href="#/${x[1]}"><i class="bc-ic">${D.tic(x[2])}</i><span><b>${esc(x[0])}</b><small>${esc(x[3])}</small></span>${D.tic('chev', 'chev')}</a>`;
    v.innerHTML = `<div class="page-head"><div><h1>Báo cáo</h1></div></div>
      <div class="bc-tim">${D.searchBox('bcq', 'Tìm báo cáo', '')}<button type="button" class="btn" data-bc-sort aria-pressed="${st.az}">A-Z</button></div><div class="bc-ds"></div>`;
    const ve = () => {
      const q = $('#bcq', v).value, l = ds.filter(x => D.match(q, x[0], x[3], x[4]));
      const nhom = st.az || q ? [['', st.az ? l.slice().sort((a, b) => a[0].localeCompare(b[0], 'vi')) : l]] : [...new Set(l.map(x => x[4]))].map(n => [n, l.filter(x => x[4] === n)]);
      $('.bc-ds', v).innerHTML = l.length ? nhom.map(([n, c]) => `<section>${n ? `<h2>${esc(n)}</h2>` : ''}<div class="bc-the">${c.map(dong).join('')}</div></section>`).join('') : D.empty('Không có báo cáo này', 'Thử gõ từ khác.');
    };
    $('#bcq', v).oninput = ve;
    $('[data-bc-sort]', v).onclick = e => { st.az = !st.az; e.currentTarget.setAttribute('aria-pressed', String(st.az)); ve(); };
    ve();
  }
  D.routes['bao-cao'] = v => baoCao(v);
})();
