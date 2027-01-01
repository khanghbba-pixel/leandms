// Kiểm SQL bản 1.1.147 (supabase/54-giao-chi-tieu-va-xem-chung.sql) trên PGlite. Chạy: node kich-ban-1.1.147.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';
const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite(); await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '54' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const q = async (s, a) => (await db.query(s, a)).rows, so = async (s, a) => { try { return (await db.query(s, a)).affectedRows; } catch (e) { return e.message; } };
const [CHU, QL2, NV, NV2, KHOA] = [1, 2, 3, 4, 5].map(i => `00000000-0000-4000-8000-00000000000${i}`);
for (const [id, r, a] of [[CHU, 'quan_ly', true], [QL2, 'quan_ly', true], [NV, 'nhan_vien', true], [NV2, 'nhan_vien', true], [KHOA, 'nhan_vien', false]]) {
  await q('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, 'u' + id.slice(-1) + '@thu.vn']);
  await q('insert into profiles (id, full_name, role, active) values ($1,$2,$3,$4) on conflict (id) do update set role = excluded.role, active = excluded.active', [id, 'Người ' + id.slice(-1), r, a]);
}
const la = async (id, rls = true) => { await db.exec('reset role'); await q("select set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false)", [id ? JSON.stringify({ sub: id, role: 'authenticated' }) : '', id || '']); if (rls) await db.exec('set role authenticated'); };
const them = (note, s, p, d = 'tong') => so("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,nhom_sp,revenue_target,note) values ('nam','2027-01-01','2027-12-31',$1,$2,$3,$4,1000,$5)", [s, p, d, d === 'nhom_sp' ? 'Máy khoan pin' : '', note]);
const sua = n => so(`update sales_goals set revenue_target = revenue_target + 1 where note='${n}'`);
await la(null, false); await q("insert into app_settings (key,value) values ('giao_cty',$1::jsonb)", [JSON.stringify([CHU])]); await run('54-giao-chi-tieu-va-xem-chung.sql'); await run('54-giao-chi-tieu-va-xem-chung.sql');
await la(CHU); ok(await them('cty', 'cong_ty', null) === 1 && await them('giao-nv', 'nhan_vien', NV) === 1 && await them('giao-ql', 'nhan_vien', QL2) === 1, 'người được chọn giao được công ty và từng sales'); ok(await them('sp-nv', 'nhan_vien', NV, 'nhom_sp') === 1, 'người được chọn đặt được kế hoạch thay sales');
await la(QL2); ok(/policy/.test(String(await them('x1', 'nhan_vien', NV))), 'Quản lý khác không giao chỉ tiêu cho sales'); ok(/policy/.test(String(await them('x2', 'nhan_vien', QL2))), 'cũng không tự giao chỉ tiêu cho mình');
ok(await sua('giao-nv') === 0 && await sua('cty') === 0 && await sua('sp-nv') === 0, 'Quản lý khác không sửa phần của người khác'); ok(await them('sp-ql', 'nhan_vien', QL2, 'nhom_sp') === 1 && await sua('sp-ql') === 1, 'Quản lý kiêm sales lập và sửa được phần mình');
ok(/policy/.test(String(await so(`update sales_goals set dim='tong', nhom_sp='' where note='sp-ql'`))), 'không đổi phần mình thành chỉ tiêu được giao để lách');
await la(NV); ok(await them('sp-nv2', 'nhan_vien', NV, 'nhom_sp') === 1, 'nhân viên lập phần mình'); ok(/policy/.test(String(await them('x3', 'nhan_vien', NV2, 'nhom_sp'))), 'nhân viên không lập thay người khác'); ok(await sua('sp-ql') === 0 && await sua('giao-nv') === 0, 'nhân viên không sửa phần người khác, không sửa chỉ tiêu được giao');
ok((await q("select count(*)::int n from sales_goals"))[0].n === 5, 'nhân viên xem được tổng chỉ tiêu cả đội, không thấy sản phẩm của người khác', await q('select note from sales_goals'));
// GY_0127_517: khách mục tiêu chỉ người phụ trách, người trong giao_cty và quản trị đọc được
await la(null, false); const KHA = (await q("insert into customers (name, salesperson_id) values ('Khách của NV', $1) returning id", [NV]))[0].id, KHB = (await q("insert into customers (name, salesperson_id) values ('Khách của NV2', $1) returning id", [NV2]))[0].id;
for (const [n, s, p, k] of [['kh-nv', 'nhan_vien', NV, KHA], ['kh-nv2', 'nhan_vien', NV2, KHB], ['kh-ctyA', 'cong_ty', null, KHA], ['kh-ctyB', 'cong_ty', null, KHB]]) await q("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,customer_id,revenue_target,note) values ('nam','2027-01-01','2027-12-31',$1,$2,'khach',$3,1000,$4)", [s, p, k, n]);
const thay = async () => (await q("select note from sales_goals where dim='khach' order by note")).map(x => x.note).join();
await la(CHU); ok(await thay() === 'kh-ctyA,kh-ctyB,kh-nv,kh-nv2', 'người được chọn xem mọi khách mục tiêu', await thay());
await la(NV); ok(await thay() === 'kh-ctyA,kh-nv', 'nhân viên chỉ thấy khách mục tiêu của mình', await thay());
await la(QL2); ok(await thay() === '', 'Quản lý không được chọn không thấy khách mục tiêu của người khác', await thay()); ok((await q("select 1 from sales_goals where note in ('giao-nv','sp-nv')")).length === 1, 'vẫn xem được tổng chỉ tiêu, không thấy sản phẩm của người khác');
await la(null, false); await q("update profiles set role='admin' where id=$1", [QL2]); await la(QL2); ok(await thay() === 'kh-ctyA,kh-ctyB,kh-nv,kh-nv2', 'quản trị xem được hết', await thay()); await la(null, false); await q("update profiles set role='quan_ly' where id=$1", [QL2]);
// Lách bằng dòng cha hoặc xoá đội
await la(null, false); const idGoc = (await q("select id from sales_goals where note='sp-nv'"))[0].id, DOI = (await q("insert into sales_teams (name) values ('Đội thử') returning id"))[0].id, DOI2 = (await q("insert into sales_teams (name) values ('Đội trống') returning id"))[0].id;
await q("insert into sales_goals (period_type,date_from,date_to,scope,team_id,dim,revenue_target,note) values ('nam','2027-01-01','2027-12-31','nhom',$1,'tong',1000,'doi')", [DOI]);
await q("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,nhom_sp,revenue_target,note,created_by) values ('nam','2027-01-01','2027-12-31','nhan_vien',$1,'nhom_sp','Máy mài',1000,'giao-sp-ql',$2)", [QL2, CHU]);
await la(QL2); ok(/policy/.test(String(await so("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,nhom_sp,revenue_target,parent_id) values ('thang','2027-01-01','2027-01-31','nhan_vien',$1,'nhom_sp','Máy khoan pin',5,$2)", [QL2, idGoc]))), 'Quản lý không gắn dòng mình vào dưới chỉ tiêu người khác');
ok(await sua('giao-sp-ql') === 0 && await so("delete from sales_goals where note='giao-sp-ql'") === 0, 'không sửa, xoá dòng người khác giao cho mình');
ok(await so(`delete from sales_teams where id=${DOI}`) === 0 && await so(`delete from sales_teams where id=${DOI2}`) === 1, 'không xoá được đội còn chỉ tiêu, đội trống thì được');
await la(null, false); const SPX = (await q("insert into products (name, sku) values ('SP thử', 'SPX-1') returning id"))[0].id, nk = async () => (await q("select distinct g.note from audit_log a join lateral (select note from (values ($1::bigint,'sp-nv'),($2::bigint,'giao-nv')) v(id,note) where v.id = a.res_id) g on true where a.model='sales_goals' order by 1", [idGoc, idGiao])).map(x => x.note).join();
const idGiao = (await q("select id from sales_goals where note='giao-nv'"))[0].id; await q("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,product_id,revenue_target,note) values ('nam','2027-01-01','2027-12-31','nhan_vien',$1,'product',$2,1000,'an')", [NV, SPX]);
for (const i of [idGoc, idGiao]) await q("insert into audit_log (action, model, res_id) values ('sua','sales_goals',$1)", [i]);
await la(QL2); ok(await so(`delete from products where id=${SPX}`) === 0, 'sản phẩm còn chỉ tiêu mà Quản lý không nhìn thấy vẫn không xoá được');
ok(await nk() === 'giao-nv', 'nhật ký chỉ tiêu: Quản lý không thấy phần sản phẩm của người khác', await nk());
await la(CHU); ok(await nk() === 'giao-nv,sp-nv', 'người được chọn đọc đủ nhật ký', await nk());
await la(CHU); ok(await so(`delete from sales_teams where id=${DOI}`) === 1, 'người được chọn xoá được đội');
await la(KHOA); ok((await q('select count(*)::int n from sales_goals'))[0].n === 0, 'tài khoản đã khoá không xem được');
await la(null, false); await q("update app_settings set value='[]'::jsonb where key='giao_cty'"); await la(QL2); ok(await sua('giao-nv') === 1, 'không chọn ai thì mọi Quản lý giao được như cũ');
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
