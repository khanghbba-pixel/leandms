// Nhận đơn từ trang bán hàng (38): khách vai anon, giá tính ở máy chủ, chặn gửi dồn, báo giá, tạo đơn bán, trạng thái đi theo đơn bán, quyền đọc.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { BOOT } from './harness.mjs';

const db = new PGlite(), folder = fileURLToPath(new URL('../../supabase/', import.meta.url));
const run = f => db.exec(readFileSync(folder + f, 'utf8'));
let dat = 0, hong = 0;
const ok = (n, c, x = '') => { c ? dat++ : hong++; console.log(`  ${c ? 'ĐẠT ' : 'HỎNG'} ${n}${c ? '' : ' ' + JSON.stringify(x)}`); };
const vai = (role, uid, q, v = []) => db.transaction(async tx => {
  await tx.exec(`set local role ${role}`);
  await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.headers', '{}', true)", [uid, role]);
  return (await tx.query(q, v)).rows;
});
const loi = async p => { try { await p; return ''; } catch (e) { return e.message; } };
const co = async (n, p, chu) => { const m = await loi(p); ok(n, m.includes(chu), m || 'không báo lỗi'); };
const QL = '00000000-0000-0000-0000-000000000001', LA = '00000000-0000-0000-0000-000000000002', NV = '00000000-0000-0000-0000-000000000003';
const ql = (q, v) => vai('authenticated', QL, q, v), nv = (q, v) => vai('authenticated', NV, q, v), khach = (q, v) => vai('anon', '', q, v), goc1 = async (q, v) => (await db.query(q, v)).rows[0];

// Bỏ 32, 33 (phiên đăng nhập, cần vai authenticator của Supabase).
await db.exec(BOOT + 'grant select on storage.objects to authenticated;');
for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '37' && !/^3[23]/.test(f)).sort()) await run(f);
await db.query("insert into auth.users(id, email) values ($1, 'ql@demo.vn'), ($2, 'nghi@demo.vn'), ($3, 'nv@demo.vn')", [QL, LA, NV]);
await db.query("update public.profiles set active = (id <> $2), role = case when id = $1 then 'quan_ly' else 'nhan_vien' end", [QL, LA]);
await ql("insert into products (sku, name, unit, price) values ('YMS-MKP1013BG2W', 'Máy khoan vít pin', 'máy', 1000000), ('YMS-DX600', 'Laser', 'máy', 1500000), ('YMS-D380', 'Máy xoa vữa', 'máy', 0), ('YMS-4.5AH', 'Pin 4.5', 'cục', 900000), ('LE-1', 'Hàng khác', 'cái', 50000)");
const hang = Object.fromEntries((await db.query('select id, sku from products')).rows.map(r => [r.sku, r.id]));
const cu = (await ql("insert into customers (name, phone, salesperson_id) values ('Cửa hàng Quen', '0911 000 111 / 0911.000.222', $1) returning id", [NV]))[0].id;
await run('38-web-nhan-don.sql'); await run('38-web-nhan-don.sql'); ok('chạy lại lần hai không lỗi', true);

// ----- Trước khi mở bán -----
ok('58 món, nối đúng hàng trong kho', (await goc1("select count(*)::int n, count(product_id)::int k from web_san_pham where site = 'tk'")).n === 58 && (await goc1("select product_id from web_san_pham where ma = '45ah'")).product_id === hang['YMS-4.5AH']);
ok('chưa mở: trang vẫn là bản xem thử', JSON.stringify((await khach("select web_trang('tk') r"))[0].r) === '{"che_do":"thu"}');
const goc = { loai: 'le', ten: 'Khách Thử', sdt: '+84 900 000 001', nhan: 'giao', tinh: 'Tỉnh Cà Mau', xa: 'Phường A', dia_chi: '5 đường B', thanh_toan: 'cod', mon: [{ ma: 'mkp1013', n: 2 }] };
const datDon = (them = {}, site = 'tk') => khach('select web_dat_don($1, $2::jsonb) r', [site, JSON.stringify({ khoa: randomUUID(), ...goc, ...them })]).then(r => r[0].r);
await co('chưa mở thì không nhận đơn', datDon(), 'tạm ngừng');
await co('thiếu thông tin công ty thì không mở được', ql("update web_cau_hinh set che_do = 'mo' where site = 'tk'"), 'mã số thuế');
await ql(`update web_cau_hinh set lien_he = '{"ten":"Công ty Thử","mst":"0312345678","dien_thoai":"0900000099","dia_chi":"1 đường Thử, Cà Mau"}', phi_vung = '[{"ten":"Gần","tinh":["Cà Mau"],"phi":25000},{"ten":"Xa","tinh":"*","phi":50000}]', mien_phi_tu = 5000000, giam_het = now() + interval '1 day', che_do = 'mo' where site = 'tk'`);
await co('Trường Phú Thành chưa mở được', ql(`insert into web_cau_hinh (site, che_do, lien_he) values ('tpt', 'mo', '{"ten":"Công ty B","mst":"0312345679","dien_thoai":"0900000098","dia_chi":"2 đường Thử"}')`), 'tách sổ');
await ql("update web_san_pham set cach_gia = 'danh_muc' where ma in ('mkp1013', 'dx600', 'd380')"); await ql("update web_san_pham set giam = 10 where ma = 'dx600'"); await ql("update web_san_pham set cach_gia = 'rieng', gia = 777000 where ma = '45ah'");
await ql("update web_san_pham set ban = false where ma = 'mcc1400'");
const T = (await khach("select web_trang('tk') r"))[0].r;
ok('trang đọc giá danh mục, giá riêng, mức giảm', T.sp.mkp1013.g === 1000000 && T.sp['45ah'].g === 777000 && T.sp.dx600.p === 10 && !('g' in T.sp.d380) && !T.sp.mcc1400, T.sp);
ok('trang không lộ mã hàng, tồn, giá vốn', !/product_id|cost|ton|sku/.test(JSON.stringify(T)));

// ----- Đơn lẻ -----
const d1 = await datDon({ tong: 1, tam: 1, mon: [{ ma: 'mkp1013', n: 2, gia: 1 }] });
ok('giá tính ở máy chủ, bỏ qua giá trình duyệt gửi', d1.tong === 2025000 && d1.phi === 25000, d1);
ok('mã đơn 6 số', /^TK-\d{4}-\d{6}$/.test(d1.ma), d1); ok('trả lời đặt đơn không kèm mã hàng nội bộ', !JSON.stringify(d1).includes('product_id'));
ok('giảm giá còn hạn', (await datDon({ sdt: '0900000002', mon: [{ ma: 'dx600', n: 1 }], tinh: 'Tỉnh Lâm Đồng' })).tong === 1400000);
await ql("update web_cau_hinh set giam_het = now() - interval '1 minute'"); ok('giảm giá hết hạn thì giá gốc', (await datDon({ sdt: '0900000002', nhan: 'lay', mon: [{ ma: 'dx600', n: 1 }] })).tong === 1500000);
ok('miễn phí giao từ mức đặt', (await datDon({ sdt: '0900000002', mon: [{ ma: 'mkp1013', n: 3 }, { ma: 'mkp1013', n: 2 }] })).phi === 0);
ok('chưa có giá thì báo thiếu giá', (await datDon({ sdt: '0900000002', mon: [{ ma: 'd380', n: 1 }] })).thieu_gia === true);
const k = randomUUID(), x1 = await datDon({ khoa: k, sdt: '0900000003' }), x2 = await datDon({ khoa: k, sdt: '0900000003' });
ok('bấm hai lần ra một đơn', x1.ma === x2.ma && (await goc1('select count(*)::int n from web_don where khoa = $1', [k])).n === 1);
const chiSo = await datDon({ sdt: '0900000004', ten: '', tinh: '', xa: '', dia_chi: '' }); ok('khách lẻ chỉ cần số điện thoại', chiSo.phi === null && chiSo.tong === 2000000, chiSo);
await co('số điện thoại sai', datDon({ sdt: '12345' }), 'Số điện thoại'); await co('số di động thừa số', datDon({ sdt: '09000000011' }), 'Số điện thoại');
await co('món ngừng bán', datDon({ mon: [{ ma: 'mcc1400', n: 1 }] }), 'không còn bán'); await co('số lượng âm', datDon({ mon: [{ ma: 'mkp1013', n: -1 }] }), 'Số lượng'); await co('khách lẻ không ghi nợ', datDon({ thanh_toan: 'no' }), 'thanh toán');
await co('đơn trống', datDon({ mon: [] }), 'chưa có món'); await co('trang lạ', datDon({}, 'xx'), 'tạm ngừng');
for (let i = 0; i < 5; i++) await datDon({ sdt: '0900000009' }); await co('chặn gửi dồn', datDon({ sdt: '0900000009' }), 'nhiều đơn');

// ----- Quyền -----
await co('khách không đọc được bảng đơn', khach('select * from web_don'), 'permission denied'); await co('khách không đọc được cài đặt', khach('select * from web_cau_hinh'), 'permission denied'); await co('khách không đọc được yêu cầu', khach('select * from web_yeu_cau'), 'permission denied');
for (const f of ["web_doi_don(1, 'huy')", 'web_ghi_don(1, \'{}\')', 'web_tao_don_ban(1)', "web_xong_yeu_cau(1, true)", "web_bao('a', 1, 'a', 'a', null)", "web_sdt('1')"]) await co('khách không gọi được ' + f.split('(')[0], khach('select ' + f), 'permission denied');
await co('Quản lý không đọc được khoá riêng của khách', ql('select ma_tra from web_don'), 'permission denied'); await co('không sửa thẳng đơn web', ql("update web_don set tong = 1"), 'permission denied');
ok('Quản lý thấy đơn', (await ql('select id from web_don')).length > 5); ok('nhân viên chưa được giao thì không thấy', (await nv('select id from web_don')).length === 0);
ok('tài khoản khoá không thấy', (await vai('authenticated', LA, 'select id from web_don')).length === 0);
ok('nhân viên không sửa được giá web', (await nv("update web_san_pham set gia = 1 where ma = 'mkp1013' returning ma")).length === 0); ok('nhân viên không mở, tắt được trang', (await nv("update web_cau_hinh set che_do = 'nghi' returning site")).length === 0);
const tb = (await db.query("select body, res_name, model, topic from notifications where model = 'web_don'")).rows; ok('có báo Quản lý, không lộ tên hay số khách', tb.length > 5 && tb.every(x => x.topic === 'don_hang' && !/Khách Thử|0900/.test(x.body + x.res_name)), tb[0]);

// ----- Người bán gọi khách rồi tạo đơn bán -----
const id = async ma => (await goc1('select id from web_don where ma = $1', [ma])).id, don = async i => goc1('select * from web_don where id = $1', [i]);
const ghi = (i, p, ai = ql) => ai('select web_ghi_don($1, $2::jsonb)', [i, JSON.stringify(p)]), doi = (i, t, p = {}) => ql('select web_doi_don($1, $2, $3::jsonb)', [i, t, JSON.stringify(p)]), tao = async (i, kh = null, ai = ql) => (await ai('select web_tao_don_ban($1, $2) r', [i, kh]))[0].r;
const tra = async (ma, s) => (await khach("select web_tra_don('tk', $1, $2) r", [ma, s]))[0].r;
const i1 = await id(d1.ma), b1 = await tao(i1), o1 = await goc1('select * from orders where id = $1', [b1.order_id]);
ok('đơn bán đúng tiền, đúng ngày', Number(o1.total) === 2025000 && Number(o1.shipping_fee) === 25000 && o1.status === 'moi', o1); ok('đơn bán ghi rõ nguồn', o1.note.includes(d1.ma) && o1.note.includes('Thu tiền khi giao'), o1.note);
const c1 = await goc1('select * from customers where id = $1', [b1.customer_id]); ok('khách mới được thêm, có mã, tỉnh, nguồn', c1.phone === '0900000001' && c1.code !== '' && c1.province === 'Cà Mau' && c1.source === 'Web Thành Khang' && c1.party_type === 'ca_nhan', c1);
const m1 = await goc1('select * from order_items where doc_id = $1', [b1.order_id]); ok('dòng hàng nối với hàng trong kho', m1.product_id === hang['YMS-MKP1013BG2W'] && Number(m1.qty) === 2 && Number(m1.price) === 1000000 && m1.unit === 'máy', m1);
await co('không tạo hai đơn bán', tao(i1), 'đã có đơn bán'); await co('đã thành đơn bán thì không sửa ở đơn web', ghi(i1, { phi: '1' }), 'sửa ở đơn bán'); await co('đã thành đơn bán thì không huỷ ở đơn web', doi(i1, 'huy'), 'ở đơn bán');
await co('đã chốt thì khách không tự huỷ', khach("select web_khach_doi($1, 'huy')", [d1.ma_tra]), 'không đổi được');
const st = (o, s) => ql("select set_doc_status('order', $1, $2)", [o, s]);
await st(b1.order_id, 'da_xac_nhan'); ok('chốt đơn bán: khách thấy đã chốt', (await tra(d1.ma, '0900000001')).trang_thai === 'chot'); await st(b1.order_id, 'dang_giao'); ok('xuất kho: khách thấy đang giao', (await tra(d1.ma, '0900000001')).trang_thai === 'giao');
await ghi(i1, { van_don: 'VD1' }); await st(b1.order_id, 'hoan_tat'); const r1 = await tra(d1.ma, '0900000001'); ok('đủ 4 bước và vận đơn', r1.trang_thai === 'xong' && r1.nhat_ky.length === 4 && r1.van_don === 'VD1', r1);
ok('tra đơn không lộ tên, nơi giao, ghi chú nội bộ', !/Khách Thử|đường B|noi_bo|product_id/.test(JSON.stringify(r1)));
ok('tồn kho trừ đúng', Number((await goc1('select sum(qty) q from stock_moves where product_id = $1', [hang['YMS-MKP1013BG2W']])).q) === -2);
// Đặt lại bằng số cũ: không thêm khách trùng; sửa đơn bán thì khách thấy tiền mới; huỷ đơn bán thì đơn web huỷ
const i4 = await id((await datDon({ sdt: '0900000001' })).ma), b4 = await tao(i4); ok('khách cũ không bị thêm trùng', b4.customer_id === b1.customer_id);
const o4 = await goc1('select * from orders where id = $1', [b4.order_id]);
await ql('select save_doc($1, $2::jsonb, $3::jsonb)', ['order', JSON.stringify({ id: o4.id, partner_id: o4.partner_id, partner_name: o4.partner_name, phone: o4.phone, address: o4.address, shipping_fee: 0, note: o4.note }), JSON.stringify([{ product_id: hang['YMS-MKP1013BG2W'], product_name: 'Máy khoan vít pin', qty: 1, price: 1000000 }, { product_id: hang['LE-1'], product_name: 'Hàng khác', qty: 2, price: 50000 }])]);
const w4 = await don(i4); ok('sửa đơn bán thì đơn web đổi theo', Number(w4.tong) === 1100000 && w4.mon.length === 2 && w4.mon[0].ma === 'mkp1013' && w4.mon[1].ma === 'khac' && w4.mon[1].n === 2, w4.mon);
await st(o4.id, 'huy'); ok('huỷ đơn bán thì khách thấy đã huỷ', (await don(i4)).trang_thai === 'huy');
const i5 = await id((await datDon({ sdt: '0911000222' })).ma), b5 = await tao(i5); ok('khách ghi hai số vẫn nhận ra', b5.customer_id === cu, b5); ok('đơn về người phụ trách khách', (await goc1('select salesperson_id s from orders where id = $1', [b5.order_id])).s === NV);
await ql('delete from orders where id = $1', [b5.order_id]); ok('xoá đơn bán nháp thì tạo lại được', (await don(i5)).order_id === null && !!(await tao(i5)).order_id);
const i6 = await id(chiSo.ma); await co('thiếu phí thì chưa tạo được', tao(i6), 'phí giao'); await ghi(i6, { phi: '30000' }); await co('thiếu tên thì chưa tạo được', tao(i6), 'tên khách'); await ghi(i6, { ten: 'Bác Tư' }); await co('thiếu nơi giao thì chưa tạo được', tao(i6), 'nơi giao');
await ghi(i6, { dia_chi: 'Ấp 3', tinh: 'Tỉnh Cà Mau' }); ok('ghi đủ lúc gọi thì tạo được', Number((await goc1('select total from orders where id = $1', [(await tao(i6)).order_id])).total) === 2030000);
const i7 = await id((await datDon({ sdt: '0900000012', mon: [{ ma: 'd380', n: 1 }, { ma: 'mkp1013', n: 1 }] })).ma); await co('thiếu giá thì chưa tạo được', tao(i7), 'đủ giá'); await ghi(i7, { gia: { d380: 2000000 }, giam: '100000' }); ok('ghi giá lúc gọi, món khác giữ giá', Number((await don(i7)).tong) === 2925000 && !(await don(i7)).thieu_gia, await don(i7));
await co('giảm quá tiền hàng', ghi(i7, { giam: '99000000' }), 'lớn hơn'); await co('số tiền có chữ', ghi(i7, { phi: 'abc' }), 'Số tiền chưa đúng'); await co('số tiền âm', ghi(i7, { phi: '-5' }), 'Số tiền chưa đúng');
const i8 = await id((await datDon({ sdt: '0900000013', mon: [{ ma: 'mcx08g2', n: 1 }] })).ma); await ghi(i8, { gia: { mcx08g2: 500000 } }); await co('món chưa nối kho thì báo tên món', tao(i8), 'MCX08G2'); await ql("update web_san_pham set product_id = $1 where ma = 'mcx08g2'", [hang['LE-1']]); ok('nối kho xong thì tạo được', !!(await tao(i8)).order_id);

// ----- Đại lý -----
await ql("update web_cau_hinh set si_toi_thieu = 5");
await co('đại lý dưới mức tối thiểu', datDon({ loai: 'si', cua_hang: 'Tiệm B', sdt: '0900000005' }), 'từ 5 cái');
const s = await datDon({ loai: 'si', cua_hang: 'Tiệm B', thanh_toan: 'no', sdt: '0900000005', mon: [{ ma: 'mkp1013', n: 10 }], hoa_don: { ten: 'Cty B', mst: '0300000000', dc: 'Q1' }, email: 'b@demo.vn' }); ok('đại lý chờ báo giá, không lộ giá', s.thieu_gia && s.tong === 0, s);
const i2 = await id(s.ma); await co('đại lý không chốt thẳng', doi(i2, 'chot'), 'Không chuyển'); await co('báo giá thiếu món', doi(i2, 'bao_gia'), 'đủ giá'); await co('báo giá thiếu phí', doi(i2, 'bao_gia', { gia: { mkp1013: 800000 } }), 'phí giao'); await co('chưa đồng ý thì chưa tạo đơn bán', tao(i2), 'chưa đồng ý');
await doi(i2, 'bao_gia', { gia: { mkp1013: 800000 }, giam: '100000', phi: '30000', tin: 'Giao thứ Hai' }); const q2 = await tra(s.ma, '0900000005'); ok('tổng báo giá đúng', q2.tong === 7930000 && q2.tin_shop === 'Giao thứ Hai', q2);
await ghi(i2, { phi: '50000' }); await co('shop vừa đổi giá thì không tính là đồng ý', khach("select web_khach_doi($1, 'dong_y', 7930000)", [s.ma_tra]), 'vừa được cập nhật'); await co('đồng ý phải kèm số tiền', khach("select web_khach_doi($1, 'dong_y')", [s.ma_tra]), 'vừa được cập nhật');
ok('đại lý xin báo lại', (await khach("select web_khach_doi($1, 'xin_lai') r", [s.ma_tra]))[0].r === 'cho'); await doi(i2, 'bao_gia', { giam: '0' });
ok('đại lý đồng ý giá', (await khach("select web_khach_doi($1, 'dong_y', 8050000) r", [s.ma_tra]))[0].r === 'chot'); await co('đồng ý rồi thì không sửa giá', ghi(i2, { phi: '1' }), 'đã đồng ý');
const b2 = await tao(i2), o2 = await goc1('select * from orders where id = $1', [b2.order_id]); ok('đơn bán đại lý đúng tiền, có thông tin hoá đơn', Number(o2.total) === 8050000 && o2.bill_info.need === true && o2.bill_info.tax_code === '0300000000' && o2.note.includes('ghi công nợ'), o2);
ok('đại lý mới là hộ kinh doanh', (await goc1('select party_type t, contact_name n, name from customers where id = $1', [b2.customer_id])).name === 'Tiệm B');

// ----- Giao nhân viên -----
const g = await datDon({ sdt: '0900000014' }), i9 = await id(g.ma); await co('nhân viên chưa được giao không sửa được', ghi(i9, { ten: 'X' }, nv), 'chưa được giao'); await ghi(i9, { phu_trach: NV });
ok('được giao thì thấy đúng đơn đó', (await nv('select id from web_don')).some(r => r.id === i9) && (await nv('select id from web_don')).every(r => r.id !== i1)); ok('nhân viên nhận tin được giao', (await goc1("select count(*)::int n from notifications where profile_id = $1 and res_id = $2 and topic = 'viec'", [NV, i9])).n === 1);
await co('nhân viên không tự giao lại', ghi(i9, { phu_trach: QL }, nv), 'Chỉ Quản lý'); const b9 = await tao(i9, null, nv); ok('nhân viên tạo đơn bán đứng tên mình', (await goc1('select salesperson_id s from orders where id = $1', [b9.order_id])).s === NV);

// ----- Khách tự làm -----
const h = await datDon({ sdt: '0900000006', ten: '', dia_chi: '' }); await khach("select web_khach_ghi($1, 'Cô Sáu', 'Ấp 5')", [h.ma_tra]); const w6 = await don(await id(h.ma)); ok('khách ghi thêm tên, chỗ giao', w6.ten === 'Cô Sáu' && w6.dia_chi === 'Ấp 5');
await khach("select web_khach_doi($1, 'huy')", [h.ma_tra]); ok('khách tự huỷ khi còn chờ', (await tra(h.ma, '0900000006')).trang_thai === 'huy'); await co('huỷ rồi thì không ghi thêm', khach("select web_khach_ghi($1, 'A', 'B')", [h.ma_tra]), 'không sửa được'); await co('khoá lạ', khach("select web_khach_doi($1, 'huy')", [randomUUID()]), 'Không thấy đơn');
ok('sai số điện thoại thì không thấy', (await tra(d1.ma, '0900000077')) === null); for (let i = 0; i < 9; i++) await tra('TK-0000-00000' + i, '0900000077'); ok('dò mã bị chặn', (await tra(d1.ma, '0900000077'))?.cho === true); ok('khách khác không bị vạ lây', (await tra(d1.ma, '0900000001')).ma === d1.ma);

// ----- Yêu cầu -----
const yc = (them = {}, khoa = randomUUID()) => khach("select web_gui_yeu_cau('tk', $1::jsonb) r", [JSON.stringify({ khoa, loai: 'goi_lai', sdt: '0900000021', noi_dung: 'Khoan tường', ...them })]);
const ky = randomUUID(); await yc({}, ky); await yc({}, ky); ok('gửi hai lần ra một yêu cầu', (await goc1('select count(*)::int n from web_yeu_cau')).n === 1); await co('loại lạ', yc({ loai: 'x' }), 'đúng dạng'); await co('yêu cầu sai số', yc({ sdt: '1' }), 'Số điện thoại');
for (let i = 0; i < 4; i++) await yc(); await co('yêu cầu gửi dồn', yc(), 'nhiều lần'); const y1 = (await ql('select id from web_yeu_cau order by id limit 1'))[0].id; await co('nhân viên chưa được giao không đóng được', nv('select web_xong_yeu_cau($1, true)', [y1]), 'chưa được giao');
await ql("select web_xong_yeu_cau($1, false, '', $2)", [y1, NV]); await nv("select web_xong_yeu_cau($1, true, 'Đã gọi, mua DX600')", [y1]); const z = await goc1('select * from web_yeu_cau where id = $1', [y1]); ok('giao rồi thì nhân viên gọi xong', z.xong && z.xong_boi === NV && z.ket_qua.includes('DX600'), z);

// ----- Hết hàng, tạm ngừng -----
await ql("update web_cau_hinh set hien_het_hang = true"); const T2 = (await khach("select web_trang('tk') r"))[0].r; ok('hết hàng chỉ hiện chữ hết, không lộ số', T2.sp.mkp1013.h === true && !/ton/.test(JSON.stringify(T2))); await co('hết hàng thì khách lẻ không đặt được', datDon({ sdt: '0900000031' }), 'hết hàng');
await ql("update web_cau_hinh set che_do = 'nghi' where site = 'tk'"); await co('tạm ngừng thì không nhận đơn', datDon({ sdt: '0900000008' }), 'tạm ngừng'); ok('tạm ngừng vẫn tra được đơn cũ', (await tra(d1.ma, '0900000001')).trang_thai === 'xong'); ok('tạm ngừng vẫn hiện giá thật', (await khach("select web_trang('tk') r"))[0].r.che_do === 'nghi');
ok('đơn không qua web vẫn chạy như cũ', !!(await ql("select save_doc('order', $1::jsonb, $2::jsonb) r", [JSON.stringify({ partner_name: 'Khách quầy' }), JSON.stringify([{ product_name: 'A', qty: 1, price: 1000 }])]))[0].r.code);
console.log(`${dat} đạt, ${hong} hỏng`); process.exit(hong ? 1 : 0);
