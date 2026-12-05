// Kịch bản kiểm SQL bản 8.8 (supabase/09-ho-so-khach.sql) trên PGlite:
// hồ sơ khách đầy đủ, tỉnh cũ / tỉnh mới sau sáp nhập.
// Chạy: npm run test:8.8
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
// 09 chạy 2 lần: chạy lại nhiều lần được
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql'])
  await db.exec(readFileSync(dir + '/' + f, 'utf8'));
await db.exec(`insert into public.customers (name, province) values ('Cũ Bến Tre', 'Bến Tre'), ('Cũ Cần Thơ', 'Cần Thơ'), ('Cũ Lạ', 'Xứ Lạ')`);
for (const f of ['09-ho-so-khach.sql', '09-ho-so-khach.sql']) await db.exec(readFileSync(dir + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái'], [S2, 'nv2@x.vn', 'An']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true;`);
await db.exec(`update public.profiles set role = 'quan_ly' where id = '${M}';`);

const as = (uid, sql, params = []) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`);
  return (await tx.query(sql, params)).rows;
});
const err = async p => { try { await p; return null; } catch (e) { return e.message; } };
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const isMgr = async uid => (await one(uid, `select public.is_manager() as m`)).m;

console.log('1. Đổi dữ liệu cũ sang tỉnh mới');
{
  const r = Object.fromEntries((await db.query(`select name, province, province_old from public.customers where name like 'Cũ %'`)).rows.map(x => [x.name, x]));
  ok(r['Cũ Bến Tre'].province === 'Vĩnh Long' && r['Cũ Bến Tre'].province_old === 'Bến Tre', 'Bến Tre → Vĩnh Long, giữ tên cũ', r['Cũ Bến Tre']);
  ok(r['Cũ Cần Thơ'].province === 'Cần Thơ' && r['Cũ Cần Thơ'].province_old === 'Cần Thơ', 'Cần Thơ giữ nguyên, tỉnh cũ cùng tên', r['Cũ Cần Thơ']);
  ok(r['Cũ Lạ'].province === 'Xứ Lạ' && r['Cũ Lạ'].province_old === '', 'Tên lạ không đụng', r['Cũ Lạ']);
  ok(Number((await q1(`select count(*) n from (select unnest(array['Bến Tre','Long An','Bình Dương','Bà Rịa - Vũng Tàu','Kiên Giang','Tiền Giang','Sóc Trăng','Ninh Thuận','Bình Thuận','Cà Mau','Đồng Nai','An Giang','TP.HCM','Đồng Tháp','Cần Thơ']) p) x where public.vn_tinh_moi(p) is null`)).n) === 0, '15 tỉnh trong dữ liệu NTK đều có tỉnh mới');
}

console.log('2. Nhân viên nhập tỉnh cũ / tỉnh mới');
{
  const a = await one(S1, `insert into public.customers (name, province) values ('Long An 1', 'Long An') returning province, province_old`);
  ok(a.province === 'Tây Ninh' && a.province_old === 'Long An', 'Ghi Long An vào ô tỉnh → Tây Ninh (Long An cũ)', a);
  const b = await one(S1, `insert into public.customers (name, province_old) values ('Vũng Tàu 1', 'Bà Rịa - Vũng Tàu') returning id, province, province_old`);
  ok(b.province === 'TP.HCM' && b.province_old === 'Bà Rịa - Vũng Tàu', 'Chọn tỉnh cũ → tự điền tỉnh mới', b);
  const c = await one(S1, `update public.customers set province = 'Đồng Nai', province_old = '' where id = $1 returning province, province_old`, [b.id]);
  ok(c.province === 'Đồng Nai' && c.province_old === '', 'Chọn tỉnh mới, bỏ tỉnh cũ', c);
  const d = await one(S1, `update public.customers set province_old = 'Tiền Giang' where id = $1 returning province, province_old`, [b.id]);
  ok(d.province === 'Đồng Tháp', 'Đổi tỉnh cũ thì tỉnh mới đổi theo', d);
}

console.log('3. Ô hồ sơ mới');
{
  const r = await one(S1, `insert into public.customers (name, code, party_type, cust_group, source, contact_name, contact_phone, ward, bill_name, bill_address, bill_email, ship_address, ship_contact, ship_phone, chanh_name, chanh_phone, chanh_address, debt_limit, debt_days, bank_account, bank_name, website)
    values ('Đủ ô', 'KH001', 'ca_nhan', 'Đại lý', 'Giới thiệu', 'Anh Tư', '0909', 'Phường 1', 'Cty A', '1 Lê Lợi', 'hd@a.vn', 'Kho B', 'Chị Năm', '0908', 'Chành Phương Trang', '0907', 'Bến xe Miền Tây', 50000000, 30, '0123', 'VCB', 'a.vn') returning *`);
  ok(r.code === 'KH001' && r.chanh_name === 'Chành Phương Trang' && r.debt_limit == null && r.debt_days === 30 && r.bill_email === 'hd@a.vn', 'Nhân viên lưu được đủ ô hồ sơ (trừ hạn mức nợ)', r);
  ok(!!(await err(one(S1, `update public.customers set debt_limit = 1 where id = $1`, [r.id]))), 'Nhân viên không tự đặt hạn mức nợ');
  ok(Number((await one(M, `update public.customers set debt_limit = 50000000 where id = $1 returning debt_limit`, [r.id])).debt_limit) === 50000000, 'Quản lý đặt hạn mức nợ');
  ok(!!(await err(one(S1, `insert into public.customers (name, code) values ('Trùng', 'kh001')`))), 'Mã khách trùng (không phân biệt hoa thường) bị chặn');
  ok(!!(await err(one(S1, `insert into public.customers (name, party_type) values ('Sai loại', 'xyz')`))), 'Loại hình sai bị chặn');
  ok(!!(await err(one(S1, `insert into public.customers (name, debt_days) values ('Sai ngày', 999)`))), 'Số ngày được nợ quá 365 bị chặn');
  ok(!!(await one(S1, `insert into public.customers (name) values ('Không mã 1') returning id`)) && !!(await one(S1, `insert into public.customers (name) values ('Không mã 2') returning id`)), 'Nhiều khách chưa có mã vẫn lưu được');
  ok((await one(S1, `select party_type from public.customers where name = 'Không mã 1'`)).party_type === 'to_chuc', 'Loại hình mặc định Tổ chức');
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
