// Kịch bản kiểm SQL bản 9.1 (supabase/12-ma-khach-loai-hinh.sql) trên PGlite:
// loại hình 4 giá trị, mã khách <TỈNH>_<TÊN><STT><MM><YY> đếm lại mỗi tháng, nhóm khách DLA...LE.
// Chạy: npm run test:9.1
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql', '09-ho-so-khach.sql', '10-don-theo-phu-trach.sql', '11-ke-hoach-ban-hang.sql']) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái']]) {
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

// Dữ liệu có trước khi chạy 12: khách mã KH cũ, khách đang dùng nhóm "Cửa hàng"
await db.exec(`insert into public.customers (name, cust_group) values ('Cũ 1', 'Cửa hàng'), ('Cũ 2', '')`);
const old = (await db.query(`select name, code from public.customers order by id`)).rows;
await run('12-ma-khach-loai-hinh.sql');
await run('12-ma-khach-loai-hinh.sql');

console.log('1. Loại hình 4 giá trị');
{
  for (const t of ['cong_ty', 'ho_kinh_doanh', 'ca_nhan_kd', 'ca_nhan']) {
    ok(!(await err(as(S1, `insert into public.customers (name, party_type) values ($1, $2)`, ['LH ' + t, t]))), 'Lưu được loại hình ' + t);
  }
  ok(!!(await err(as(S1, `insert into public.customers (name, party_type) values ('Sai', 'to_chuc')`))), 'Loại hình lạ bị chặn');
  ok((await one(S1, `insert into public.customers (name) values ('Mặc định') returning party_type`)).party_type === 'ho_kinh_doanh', 'Mặc định Hộ kinh doanh');
  { const r = await one(S1, `insert into public.customers (name, website, tiktok, facebook, youtube) values ('Link MXH', 'a.vn', 'tiktok.com/@a', 'facebook.com/a', 'youtube.com/@a') returning tiktok, facebook, youtube`);
    ok(r.tiktok === 'tiktok.com/@a' && r.facebook === 'facebook.com/a' && r.youtube === 'youtube.com/@a', 'Lưu được link TikTok, Facebook, YouTube'); }
}

console.log('2. Hàm cắt tỉnh, tên');
{
  const P = async (a, b) => (await q1(`select public.customer_code_prov($1, $2) v`, [a, b])).v;
  const N = async a => (await q1(`select public.customer_code_name($1) v`, [a])).v;
  ok(await P('Tiền Giang', '') === 'TG' && await P('Cần Thơ', null) === 'CT' && await P('Bà Rịa - Vũng Tàu', '') === 'BRVT' && await P('Thừa Thiên Huế', '') === 'TTH', 'Tỉnh: chữ đầu mỗi từ',
    [await P('Tiền Giang', ''), await P('Cần Thơ', null), await P('Bà Rịa - Vũng Tàu', ''), await P('Thừa Thiên Huế', '')]);
  ok(await P('TP.HCM', '') === 'HCM' && await P('TP. Hồ Chí Minh', '') === 'HCM' && await P('Hồ Chí Minh', '') === 'HCM', 'TP.HCM = HCM');
  ok(await P('', 'Đồng Tháp') === 'DT' && await P('', '') === 'KH' && await P('Thành phố Đà Nẵng', '') === 'DN', 'Không tỉnh cũ thì tỉnh mới, không có nữa thì KH, bỏ "Thành phố"',
    [await P('', 'Đồng Tháp'), await P('', ''), await P('Thành phố Đà Nẵng', '')]);
  ok(await N('Cửa hàng An Phát - Tiền Giang') === 'ANPHAT', 'Tên: bỏ "Cửa hàng", bỏ phần sau " - "', await N('Cửa hàng An Phát - Tiền Giang'));
  ok(await N('Công ty TNHH Điện Máy Đức Thành') === 'DIENMAYDUC' && await N('ĐL Hoà Bình') === 'HOABINH' && await N('CH') === 'CH' && await N('') === 'KH',
    'Tên: bỏ tiền tố Công ty TNHH / ĐL, tối đa 10 ký tự, rỗng thì KH', [await N('Công ty TNHH Điện Máy Đức Thành'), await N('ĐL Hoà Bình'), await N('CH'), await N('')]);
  ok(await N('Đại lý Shop Tâm') === 'TAM' && await N('Tâm Shop') === 'TAMSHOP', 'Tiền tố lặp bỏ hết, chữ giữa tên giữ nguyên', [await N('Đại lý Shop Tâm'), await N('Tâm Shop')]);
}

console.log('3. Mã khách tự sinh');
{
  const r = Object.fromEntries((await db.query(`select name, code from public.customers`)).rows.map(x => [x.name, x.code]));
  ok(old.every(o => r[o.name] === o.code), 'Khách cũ giữ nguyên mã', { old, r });
  // set_audit (chạy trước) luôn ghi created_at = now(): tắt tạm để giả lập ngày tạo khác tháng
  await db.exec(`alter table public.customers disable trigger customers_audit`);
  const ins = (name, po, at) => q1(`insert into public.customers (name, province_old, created_at) values ($1, $2, $3) returning code`, [name, po, at]).then(x => x.code);
  // Bộ đếm tháng 12/2026 đã tăng bởi các khách tạo ở mục 1 nếu chạy trong tháng 12/2026: dùng tháng 01/2027 và 02/2027 để kiểm độc lập
  const a = await ins('Cửa hàng An Phát - Tiền Giang', 'Tiền Giang', '2027-01-03T10:00:00+07:00');
  const b = await ins('Đại lý Bình Minh', 'Cần Thơ', '2027-01-20T10:00:00+07:00');
  const c = await ins('Cửa hàng An Phát - Tiền Giang', 'Tiền Giang', '2027-02-01T08:00:00+07:00');
  ok(a === 'TG_ANPHAT010127', 'Khách đầu tháng 01/2027: TG_ANPHAT010127', a);
  ok(b === 'CT_BINHMINH020127', 'Khách thứ 2 trong tháng: STT 02', b);
  ok(c === 'TG_ANPHAT010227', 'Sang tháng sau đếm lại 01', c);
  const d = await ins('Khách Giờ VN', 'Tiền Giang', '2027-02-28T18:30:00+00:00');
  ok(d.endsWith('0327') && d.includes('01'), 'Tháng tính theo giờ Việt Nam (18:30 UTC 28/02 = 01:30 01/03 giờ VN)', d);
  // Trùng mã (khách nhập tay đúng mã sắp sinh) thì tăng STT
  await db.query(`insert into public.customers (name, code) values ('Chiếm chỗ', 'TG_ANPHAT020227')`);
  const e = await ins('Cửa hàng An Phát', 'Tiền Giang', '2027-02-10T08:00:00+07:00');
  ok(e === 'TG_ANPHAT030227', 'Trùng mã thì tăng STT', e);
  await db.exec(`alter table public.customers enable trigger customers_audit`);
  const f = await one(S1, `insert into public.customers (name, code) values ('Nhập tay', '  DL-99 ') returning code`);
  ok(f.code === 'DL-99', 'Nhập tay mã thì giữ (bỏ khoảng trắng)', f);
  const g = await one(S1, `insert into public.customers (name, province) values ('Shop Hoa', 'Đồng Tháp') returning code`);
  ok(/^DT_HOA\d{2}\d{4}$/.test(g.code), 'Nhân viên tạo khách: mã sinh theo tỉnh mới khi thiếu tỉnh cũ', g);
  const s = await one(S1, `select public.customer_code_suggest('Cửa hàng An Phát', 'Tiền Giang', '') as v`);
  ok(/^TG_ANPHAT\d{2}\d{4}$/.test(s.v), 'Xem trước mã (hàm cho form)', s);
  const n0 = (await q1(`select coalesce(sum(n), 0)::int n from public.customer_code_counters`)).n;
  await one(S1, `select public.customer_code_suggest('X', 'Tiền Giang', '') as v`);
  ok((await q1(`select coalesce(sum(n), 0)::int n from public.customer_code_counters`)).n === n0, 'Xem trước không tăng bộ đếm');
  ok(!!(await err(as(S1, `select * from public.customer_code_counters`))), 'Nhân viên không đọc thẳng bộ đếm');
}

console.log('4. Nhóm khách DLA ... LE');
{
  const g = (await db.query(`select name, active from public.master_items where kind = 'nhom_khach' order by seq, name`)).rows;
  const on = g.filter(x => x.active).map(x => x.name);
  ok(['DLA', 'DLB', 'DLC', 'DA1', 'DA2', 'DA3', 'LE'].every(n => on.includes(n)) && g.filter(x => x.name === 'DLA').length === 1, 'Có đủ 7 nhóm, chạy lại không nhân đôi', on);
  ok(g.find(x => x.name === 'Cửa hàng')?.active === true && g.find(x => x.name === 'Đại lý cấp 1')?.active === false, 'Nhóm cũ đang có khách thì giữ, chưa ai dùng thì ngừng dùng', g);
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
