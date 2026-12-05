// Tỉnh / thành Việt Nam: 63 tỉnh cũ và 34 tỉnh mới sau sáp nhập (Nghị quyết 202/2025/QH15, hiệu lực 01/07/2025).
// Khách lưu 2 ô: province = tỉnh mới (dùng trên hoá đơn, địa chỉ chính thức), province_old = tỉnh cũ (anh em quen gọi).
// Cùng bảng với hàm vn_tinh_moi trong supabase/09-ho-so-khach.sql: sửa thì sửa cả 2 chỗ.
(() => {
  'use strict';
  const D = (window.DMS ||= {});
  // Tỉnh mới: [tên, các tỉnh cũ gộp vào]
  const MOI = [
    ['Hà Nội', ['Hà Nội']], ['Huế', ['Thừa Thiên Huế']], ['Lai Châu', ['Lai Châu']], ['Điện Biên', ['Điện Biên']], ['Sơn La', ['Sơn La']],
    ['Lạng Sơn', ['Lạng Sơn']], ['Quảng Ninh', ['Quảng Ninh']], ['Thanh Hóa', ['Thanh Hóa']], ['Nghệ An', ['Nghệ An']], ['Hà Tĩnh', ['Hà Tĩnh']],
    ['Cao Bằng', ['Cao Bằng']], ['Tuyên Quang', ['Tuyên Quang', 'Hà Giang']], ['Lào Cai', ['Lào Cai', 'Yên Bái']], ['Thái Nguyên', ['Thái Nguyên', 'Bắc Kạn']],
    ['Phú Thọ', ['Phú Thọ', 'Vĩnh Phúc', 'Hòa Bình']], ['Bắc Ninh', ['Bắc Ninh', 'Bắc Giang']], ['Hưng Yên', ['Hưng Yên', 'Thái Bình']],
    ['Hải Phòng', ['Hải Phòng', 'Hải Dương']], ['Ninh Bình', ['Ninh Bình', 'Hà Nam', 'Nam Định']], ['Quảng Trị', ['Quảng Trị', 'Quảng Bình']],
    ['Đà Nẵng', ['Đà Nẵng', 'Quảng Nam']], ['Quảng Ngãi', ['Quảng Ngãi', 'Kon Tum']], ['Gia Lai', ['Gia Lai', 'Bình Định']],
    ['Khánh Hòa', ['Khánh Hòa', 'Ninh Thuận']], ['Lâm Đồng', ['Lâm Đồng', 'Đắk Nông', 'Bình Thuận']], ['Đắk Lắk', ['Đắk Lắk', 'Phú Yên']],
    ['TP.HCM', ['TP.HCM', 'Bình Dương', 'Bà Rịa - Vũng Tàu']], ['Đồng Nai', ['Đồng Nai', 'Bình Phước']], ['Tây Ninh', ['Tây Ninh', 'Long An']],
    ['Cần Thơ', ['Cần Thơ', 'Sóc Trăng', 'Hậu Giang']], ['Vĩnh Long', ['Vĩnh Long', 'Bến Tre', 'Trà Vinh']], ['Đồng Tháp', ['Đồng Tháp', 'Tiền Giang']],
    ['Cà Mau', ['Cà Mau', 'Bạc Liêu']], ['An Giang', ['An Giang', 'Kiên Giang']]
  ];
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
    .replace(/^(tinh|thanh pho|tp\.?)\s+/, '').replace(/[^a-z0-9]/g, '');
  // Cách viết hay gặp: TP.HCM, Sài Gòn, BRVT, Vũng Tàu, Huế, Hoà / Hòa...
  const ALIAS = { hcm: 'TP.HCM', tphcm: 'TP.HCM', hochiminh: 'TP.HCM', saigon: 'TP.HCM', sg: 'TP.HCM', brvt: 'Bà Rịa - Vũng Tàu', vungtau: 'Bà Rịa - Vũng Tàu',
    bariavungtau: 'Bà Rịa - Vũng Tàu', hue: 'Thừa Thiên Huế', thuathienhue: 'Thừa Thiên Huế', bd: 'Bình Dương', daknong: 'Đắk Nông', daklak: 'Đắk Lắk', haiphong: 'Hải Phòng' };
  const CU = MOI.flatMap(([, olds]) => olds).sort((a, b) => a.localeCompare(b, 'vi'));
  const cuToMoi = Object.fromEntries(MOI.flatMap(([n, olds]) => olds.map(o => [o, n])));
  const byFold = Object.fromEntries([...CU.map(o => [fold(o), o])]);
  const moiByFold = Object.fromEntries(MOI.map(([n]) => [fold(n), n]));
  // Tên tỉnh cũ chuẩn từ chữ bất kỳ (không nhận ra thì trả '')
  const cuOf = s => { const f = fold(s); return byFold[f] || ALIAS[f] || ''; };
  D.TINH_MOI = MOI.map(([n]) => n).sort((a, b) => (a === 'TP.HCM' ? -1 : b === 'TP.HCM' ? 1 : a.localeCompare(b, 'vi')));
  D.TINH_CU = CU;
  D.tinhCuCua = moi => (MOI.find(([n]) => n === moi) || [, []])[1];
  D.tinhMoiCua = cu => cuToMoi[cuOf(cu)] || '';
  // Chuẩn hoá 1 khách: nhận tỉnh cũ hoặc tỉnh mới (viết kiểu gì cũng được), trả { province: tỉnh mới, province_old: tỉnh cũ }
  D.chuanTinh = (province, old) => {
    const o = cuOf(old) || '';
    if (o) return { province: cuToMoi[o], province_old: o };
    const p = String(province || '').trim();
    if (!p) return { province: '', province_old: '' };
    const asOld = cuOf(p), asNew = moiByFold[fold(p)];
    // Tên vừa là tỉnh cũ vừa là tỉnh mới (vd Cần Thơ): coi là tỉnh mới, ô tỉnh cũ giữ như người dùng nhập
    if (asNew) return { province: asNew, province_old: String(old || '').trim() };
    if (asOld) return { province: cuToMoi[asOld], province_old: asOld };
    return { province: p, province_old: String(old || '').trim() };
  };
  // Hiện gọn: "Vĩnh Long (Bến Tre cũ)"
  D.tinhText = c => (!c ? '' : c.province_old && c.province_old !== c.province ? `${c.province} (${c.province_old} cũ)` : c.province || '');
})();
