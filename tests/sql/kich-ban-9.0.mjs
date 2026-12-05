// Kịch bản kiểm SQL bản 9.0 (supabase/11-ke-hoach-ban-hang.sql) trên PGlite:
// hồ sơ khách (mã tự sinh, loại hình, danh mục), thị trường, ảnh, chính sách công nợ, chương trình bán hàng, đội, giao doanh số.
// Chạy: npm run test:9.0
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql', '09-ho-so-khach.sql', '10-don-theo-phu-trach.sql']) await run(f);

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
const rpc = (uid, fn, args) => one(uid, `select public.${fn} as r`, args).then(x => x.r);
const J = x => JSON.stringify(x);
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const saveDoc = (uid, head, items) => rpc(uid, `save_doc('order', $1::jsonb, $2::jsonb)`, [J(head), J(items)]);
const setSt = (uid, id, s) => rpc(uid, `set_doc_status('order', $1, $2)`, [id, s]);
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

// Dữ liệu cũ trước khi chạy 11: khách "Tổ chức" có / không MST, có nhóm, nguồn, chành, 1 khách đã có mã
await db.exec(`insert into public.customers (name, party_type, tax_code, cust_group, source, chanh_name, chanh_phone, code) values
  ('Cũ có MST', 'to_chuc', '0301234567', 'Đại lý', 'Zalo', 'Chành Phương Trang', '0909', ''),
  ('Cũ không MST', 'to_chuc', '', '', '', '', '', ''),
  ('Cũ cá nhân', 'ca_nhan', '', '', '', '', '', 'KH00007')`);
await run('11-ke-hoach-ban-hang.sql');
await run('11-ke-hoach-ban-hang.sql');

console.log('1. Hồ sơ khách');
{
  const r = Object.fromEntries((await db.query(`select name, party_type, code from public.customers`)).rows.map(x => [x.name, x]));
  ok(r['Cũ có MST'].party_type === 'cong_ty' && r['Cũ không MST'].party_type === 'ho_kinh_doanh' && r['Cũ cá nhân'].party_type === 'ca_nhan', 'Tổ chức → Công ty (có MST) / Hộ kinh doanh', r);
  ok(r['Cũ cá nhân'].code === 'KH00007' && /^KH\d{5}$/.test(r['Cũ có MST'].code) && r['Cũ có MST'].code !== r['Cũ không MST'].code, 'Khách cũ chưa có mã được cấp mã, mã cũ giữ nguyên', r);
  const a = await one(S1, `insert into public.customers (name) values ('Mới 1') returning code, party_type`);
  ok(/^KH\d{5}$/.test(a.code) && Number(a.code.slice(2)) > 7 && a.party_type === 'ho_kinh_doanh', 'Khách mới tự sinh mã tiếp theo, mặc định Hộ kinh doanh', a);
  const b = await one(S1, `insert into public.customers (name, code, birth_date) values ('Mới 2', 'DL-01', '1990-05-20') returning code, birth_date`);
  ok(b.code === 'DL-01' && String(b.birth_date).length > 0, 'Nhập tay mã và ngày sinh', b);
  ok(!!(await err(as(S1, `insert into public.customers (name, party_type) values ('Sai', 'to_chuc')`))), 'Loại hình cũ "to_chuc" không còn hợp lệ');
}

console.log('2. Danh mục cấu hình được');
{
  const kinds = (await db.query(`select kind, name, data from public.master_items order by kind, name`)).rows;
  ok(kinds.some(x => x.kind === 'nhom_khach' && x.name === 'Đại lý') && kinds.some(x => x.kind === 'nguon_khach' && x.name === 'Zalo'), 'Nhóm, nguồn đang dùng vào danh mục');
  const ch = kinds.find(x => x.kind === 'chanh_xe' && x.name === 'Chành Phương Trang');
  ok(ch && ch.data.phone === '0909', 'Chành xe đang dùng vào danh mục kèm SĐT', ch);
  ok(kinds.filter(x => x.kind === 'nhom_khach' && x.name === 'Đại lý cấp 1').length === 1, 'Chạy lại không nhân đôi danh mục');
  ok(!!(await err(as(S1, `insert into public.master_items (kind, name) values ('nhom_khach', 'Nhóm lạ')`))), 'Nhân viên không tự thêm nhóm khách');
  ok(!(await err(as(S1, `insert into public.master_items (kind, name, data) values ('chanh_xe', 'Chành Mai Linh', '{"phone":"0911"}')`))), 'Nhân viên tạo nhanh được chành xe');
  const id = (await q1(`select id from public.master_items where kind = 'nhom_khach' and name = 'Đại lý'`)).id;
  await as(M, `update public.master_items set name = 'Đại lý cấp 1 cũ' where id = $1`, [id]);
  ok((await q1(`select cust_group from public.customers where name = 'Cũ có MST'`)).cust_group === 'Đại lý cấp 1 cũ', 'Đổi tên nhóm: khách đổi theo');
}

console.log('3. Chính sách công nợ');
const P = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('H-1','Hàng','cái',1000000,0) returning id`)).id;
const line = (q = 1, d = 0) => [{ product_id: P, product_name: 'Hàng', qty: q, price: 1000000, discount: d }];
const KA = (await one(M, `insert into public.customers (name, salesperson_id, cust_group) values ('Khách A', $1, 'Cửa hàng') returning id`, [S1])).id;
{
  await as(M, `update public.master_items set data = '{"debt_limit": 3000000, "debt_days": 20}' where kind = 'nhom_khach' and name = 'Cửa hàng'`);
  const t = await rpc(S1, 'customer_debt_terms($1)', [KA]);
  ok(Number(t.limit) === 3000000 && Number(t.days) === 20 && t.mode === 'canh_bao', 'Hạn mức lấy theo nhóm khách', t);
  await as(M, `update public.customers set debt_limit = 2500000 where id = $1`, [KA]);
  ok(Number((await rpc(S1, 'customer_debt_terms($1)', [KA])).limit) === 2500000, 'Hạn mức trên hồ sơ khách thắng nhóm');
  const o1 = await saveDoc(S1, { partner_id: KA, partner_name: 'Khách A', order_date: daysAgo(40) }, line(2));
  await setSt(S1, o1.id, 'da_xac_nhan');
  const st = await rpc(S1, 'customer_debt_state($1)', [KA]);
  ok(Number(st.balance) === 2000000 && Number(st.oldest_days) >= 40, 'Công nợ và tuổi đơn nợ cũ nhất', st);
  const o2 = await saveDoc(S1, { partner_id: KA, partner_name: 'Khách A' }, line(1));
  ok(!(await err(setSt(S1, o2.id, 'huy'))), 'Chế độ cảnh báo: không chặn thao tác');
  await as(M, `update public.app_settings set value = '{"mode":"chan","limit":null,"days":30}' where key = 'debt_policy'`);
  const o3 = await saveDoc(S1, { partner_id: KA, partner_name: 'Khách A' }, line(1));
  const e3 = await err(setSt(S1, o3.id, 'da_xac_nhan'));
  ok(/hạn mức nợ|quá hạn/.test(e3 || ''), 'Chế độ chặn: nhân viên không chốt được đơn vượt hạn mức / nợ quá hạn', e3);
  ok(!(await err(setSt(M, o3.id, 'da_xac_nhan'))), 'Quản lý vẫn chốt được');
  await as(M, `update public.app_settings set value = '{"mode":"canh_bao","limit":null,"days":30}' where key = 'debt_policy'`);
}

console.log('4. Thị trường, ảnh cửa hàng');
{
  const m = await one(S1, `insert into public.customer_markets (customer_id, supplier_name, brand_name, product_name, price, qty, period) values ($1, 'NCC X', 'Bosch', 'Máy khoan', 1500000, 10, 'thang') returning id, created_by`, [KA]);
  ok(m.created_by === S1, 'Sales ghi thông tin thị trường');
  ok(!!(await err(as(S2, `update public.customer_markets set price = 1 where id = $1 returning id`, [m.id]).then(r => { if (!r.length) throw new Error('không sửa được'); }))), 'Sales khác không sửa được');
  ok(!!(await err(as(S1, `insert into public.customer_markets (customer_id) values ($1)`, [KA]))), 'Phải ghi ít nhất NCC, brand hoặc sản phẩm');
  const ph = await one(S1, `insert into public.customer_photos (customer_id, photo, kind) values ($1, 'https://x/a.jpg', 'ke_hang') returning id`, [KA]);
  ok(!!(await err(as(S1, `update public.customer_photos set photo = 'https://x/b.jpg' where id = $1`, [ph.id]))), 'Không thay ảnh đã lưu');
}

console.log('5. Chương trình bán hàng');
{
  ok(!!(await err(as(S1, `insert into public.sales_programs (name) values ('Tự tạo')`))), 'Nhân viên không tạo chương trình');
  const pg = await one(M, `insert into public.sales_programs (code, name, kind, state, apply, reward_percent, min_qty, cust_groups) values ('CT01', 'Giảm 15% Hàng', 'chiet_khau', 'dang_chay', 'all', 15, 2, '{Cửa hàng}') returning id`);
  const pct = Number((await q1(`select public.line_rule_pct($1, $2, 2, current_date) p`, [KA, P])).p);
  ok(pct === 15, 'Chiết khấu chương trình đang chạy tính là được phép', pct);
  ok(Number((await q1(`select public.line_rule_pct($1, $2, 1, current_date) p`, [KA, P])).p) === 0, 'Chưa đủ số lượng tối thiểu: không áp');
  const o = await saveDoc(S1, { partner_id: KA, partner_name: 'Khách A' }, line(2, 15));
  ok((await q1(`select approval_state from public.orders where id = $1`, [o.id])).approval_state == null, 'Đơn áp 15% theo chương trình không phải chờ duyệt giá');
  const j = await one(S1, `insert into public.program_joins (program_id, customer_id, order_id, sales_amount, reward_value) values ($1, $2, $3, 1700000, 300000) returning profile_id`, [pg.id, KA, o.id]);
  ok(j.profile_id === S1, 'Sales gắn đơn vào chương trình, ghi Sales là mình');
  const KB = (await one(M, `insert into public.customers (name, cust_group) values ('Khách B', 'Khách lẻ') returning id`)).id;
  const e = await err(as(S1, `insert into public.program_joins (program_id, customer_id) values ($1, $2)`, [pg.id, KB]));
  ok(/không thuộc đối tượng/.test(e || ''), 'Khách ngoài đối tượng không tham gia được', e);
  await as(M, `update public.sales_programs set state = 'ket_thuc' where id = $1`, [pg.id]);
  ok(/không chạy/.test((await err(as(S1, `insert into public.program_joins (program_id, customer_id) values ($1, $2)`, [pg.id, KA]))) || ''), 'Chương trình đã kết thúc không nhận thêm');
  ok((await q1(`select public.res_name('program', $1) n`, [pg.id])).n === 'CT01 · Giảm 15% Hàng', 'Trao đổi trên chương trình có tên');
}

console.log('6. Đội bán hàng, giao doanh số');
{
  const t = await one(M, `insert into public.sales_teams (name, leader_id) values ('Miền Tây', $1) returning id`, [S1]);
  await as(M, `insert into public.sales_team_members (team_id, profile_id) values ($1, $2), ($1, $3)`, [t.id, S1, S2]);
  ok(!!(await err(as(M, `insert into public.sales_team_members (team_id, profile_id) values ($1, $2)`, [t.id, S1]))), 'Mỗi nhân viên thuộc 1 đội');
  ok(!!(await err(as(S1, `insert into public.sales_goals (period_type, date_from, date_to, revenue_target) values ('nam', '2027-01-01', '2027-12-31', 1)`))), 'Nhân viên không giao doanh số');
  const y = await one(M, `insert into public.sales_goals (period_type, date_from, date_to, revenue_target) values ('nam', '2027-01-01', '2027-12-31', 1200000000) returning id`);
  const q = await one(M, `insert into public.sales_goals (period_type, date_from, date_to, parent_id, scope, team_id, dim, province, revenue_target) values ('quy', '2027-01-01', '2027-03-31', $1, 'nhom', $2, 'tinh', 'Cần Thơ', 300000000) returning id`, [y.id, t.id]);
  ok(!!q.id, 'Chia năm xuống quý theo đội và thị trường mục tiêu');
  ok(!!(await err(as(M, `insert into public.sales_goals (period_type, date_from, date_to, dim) values ('thang', '2027-01-01', '2027-01-31', 'khach')`))), 'Chỉ tiêu theo khách phải chọn khách');
  await as(M, `insert into public.sales_goals (period_type, date_from, date_to, scope, profile_id, dim, customer_id, revenue_target) values ('thang', '2027-01-01', '2027-01-31', 'nhan_vien', $1, 'khach', $2, 50000000)`, [S1, KA]);
  const g = await one(M, `insert into public.sales_goals (period_type, date_from, date_to, scope, profile_id, revenue_target) values ('thang', '2027-01-01', '2027-01-31', 'nhan_vien', $1, 100000000) returning id`, [S1]);
  ok(Number((await q1(`select revenue_target from public.sales_targets where profile_id = $1 and month = '2027-01'`, [S1])).revenue_target) === 100000000, 'Chỉ tiêu tháng tổng tự sang trang KPI lương');
  await as(M, `update public.sales_goals set revenue_target = 120000000 where id = $1`, [g.id]);
  ok(Number((await q1(`select revenue_target from public.sales_targets where profile_id = $1 and month = '2027-01'`, [S1])).revenue_target) === 120000000, 'Sửa chỉ tiêu: trang KPI đổi theo');
  await as(M, `update public.sales_targets set revenue_target = 99000000 where profile_id = $1 and month = '2027-01'`, [S1]);
  await as(M, `update public.sales_goals set revenue_target = 130000000 where id = $1`, [g.id]);
  ok(Number((await q1(`select revenue_target from public.sales_targets where profile_id = $1 and month = '2027-01'`, [S1])).revenue_target) === 99000000, 'Quản lý đã nhập tay ở trang KPI: không ghi đè');
  ok((await q1(`select count(*) n from public.sales_targets where month = '2027-01' and profile_id = $1`, [S1])).n == 1, 'Chỉ tiêu theo khách không sang trang KPI');
}

console.log('7. Tải dữ liệu');
{
  const snap = await rpc(S2, 'app_snapshot()', []);
  ok(['master_items', 'customer_markets', 'customer_photos', 'sales_programs', 'program_joins', 'sales_teams', 'sales_team_members', 'sales_goals'].every(k => Array.isArray(snap[k])), 'app_snapshot có đủ bảng mới');
  ok(snap.sales_goals.length >= 3 && snap.customer_markets.length === 1, 'Nhân viên xem được chỉ tiêu, thị trường');
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
