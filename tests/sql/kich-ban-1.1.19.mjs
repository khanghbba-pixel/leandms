// Kịch bản kiểm SQL bản 1.1.19 (supabase/22-hoa-don-diem-giao-ck.sql) trên PGlite:
// thông tin xuất hoá đơn trên đơn bán (GY-1226-030, 037), ngày khách chuyển và ảnh CK/UNC trên phiếu thu (GY-1226-036).
// Chạy: node kich-ban-1.1.19.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
await db.exec(`grant select, insert, update, delete on storage.objects to authenticated;`);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '21').sort()) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e] of [[M, 'ql@x.vn'], [S1, 'nv1@x.vn'], [S2, 'nv2@x.vn']]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, e]);
await db.exec(`update public.profiles set active = true; update public.profiles set role = 'quan_ly' where id = '${M}';`);

const as = (uid, sql, params = []) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true); select set_config('request.headers', '{}', true);`);
  return (await tx.query(sql, params)).rows;
});
const err = async (uid, sql, p = []) => { try { await as(uid, sql, p); return null; } catch (e) { return e.message; } };
const J = x => JSON.stringify(x);
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];

// Dữ liệu nền trước khi chạy 22: 1 phiếu chuyển khoản cũ (chưa có ngày khách chuyển)
const P = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('YMS-1','Máy đo','cái',1000000,0) returning id`)).id;
const C = (await one(M, `insert into public.customers (name, phone) values ('Khách A','0909') returning id`)).id;
const old = (await one(M, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, pay_date) values ('thu','ban_hang',$1,'Khách A',100000,'chuyen_khoan','2026-12-01') returning id`, [C])).id;

await run('22-hoa-don-diem-giao-ck.sql');
await run('22-hoa-don-diem-giao-ck.sql');
ok(true, 'chạy file 22 hai lần không lỗi');

console.log('1. Thông tin xuất hoá đơn trên đơn bán');
const o1 = (await one(S1, `select public.save_doc('order', $1::jsonb, $2::jsonb) r`, [J({ partner_id: C, partner_name: 'Khách A' }), J([{ product_id: P, product_name: 'Máy đo', qty: 1, price: 1000000 }])])).r;
const bill = { need: true, name: 'Công ty A', tax_code: '0312345678', address: 'x'.repeat(400), email: 'ketoan@a.vn', la: '<script>' };
const at = (await one(S1, `select public.save_order_info($1, $2::jsonb) r`, [o1.id, J(bill)])).r;
const ord = await one(M, `select bill_info, updated_at from public.orders where id = $1`, [o1.id]);
ok(ord.bill_info.need === true && ord.bill_info.tax_code === '0312345678' && ord.bill_info.email === 'ketoan@a.vn', 'người tạo đơn lưu được thông tin xuất hoá đơn');
ok(!('la' in ord.bill_info) && ord.bill_info.address.length === 300, 'bỏ ô lạ, cắt ô quá 300 ký tự');
ok(at && new Date(at).getTime() === new Date(ord.updated_at).getTime(), 'trả về mốc sửa mới để lần lưu sau không báo "người khác đã sửa"');
ok(/không có quyền/.test(await err(S2, `select public.save_order_info($1, $2::jsonb)`, [o1.id, J({ name: 'chen' })]) || ''), 'nhân viên khác không sửa được');
ok(/không hợp lệ/.test(await err(S1, `select public.save_order_info($1, $2::jsonb)`, [o1.id, J(['a'])]) || ''), 'dữ liệu không phải dạng ô thì từ chối');
ok(/Không tìm thấy/.test(await err(S1, `select public.save_order_info(999999, '{}'::jsonb)`) || ''), 'đơn không tồn tại thì báo rõ');
await as(M, `select public.set_doc_status('order', $1, 'huy')`, [o1.id]);
ok(/không có quyền/.test(await err(S1, `select public.save_order_info($1, $2::jsonb)`, [o1.id, J({ name: 'sau huỷ' })]) || ''), 'đơn đã huỷ: nhân viên không sửa được nữa');
ok(!(await err(M, `select public.save_order_info($1, $2::jsonb)`, [o1.id, J({ need: false })])), 'Quản lý vẫn sửa được');
await err(S1, `update public.orders set bill_info = '{"name":"x"}'::jsonb where id = ${o1.id}`); ok((await one(M, `select bill_info from public.orders where id = $1`, [o1.id])).bill_info.name !== 'x', 'nhân viên không ghi thẳng bảng đơn');

console.log('2. Phiếu thu chuyển khoản');
const pay = (uid, x) => one(uid, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, pay_date, transfer_date, proof_path)
  values ('thu','ban_hang',$1,'Khách A',50000,$2,$3,$4,$5) returning transfer_date, proof_path`, [C, x.method || 'chuyen_khoan', x.pay || '2026-12-06', x.tr || null, x.proof || '']);
const d = v => v && new Date(v).toISOString().slice(0, 10);
ok(d((await pay(S1, {})).transfer_date) === '2026-12-06', 'chuyển khoản chưa ghi ngày khách chuyển: lấy ngày phiếu');
ok(d((await pay(S1, { tr: '2026-12-04' })).transfer_date) === '2026-12-04', 'lệch 2 ngày: lưu được');
ok(/lệch tối đa 2 ngày/.test(await err(S1, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, pay_date, transfer_date) values ('thu','ban_hang',$1,'A',1,'chuyen_khoan','2026-12-06','2026-12-03')`, [C]) || ''), 'lệch 3 ngày: báo lỗi dễ hiểu');
ok(/lệch tối đa 2 ngày/.test(await err(S1, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, pay_date, transfer_date) values ('thu','ban_hang',$1,'A',1,'chuyen_khoan','2026-12-06','2026-12-09')`, [C]) || ''), 'ngày chuyển sau ngày phiếu quá 2 ngày: báo lỗi');
ok((await pay(S1, { method: 'tien_mat', tr: '2026-12-06' })).transfer_date === null, 'tiền mặt: không giữ ngày chuyển');
ok((await pay(S1, { proof: S1 + '/1733-ck.jpg' })).proof_path === S1 + '/1733-ck.jpg', 'ảnh CK trong thư mục của mình: lưu được');
ok(/không hợp lệ/.test(await err(S1, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, proof_path) values ('thu','ban_hang',$1,'A',1,'chuyen_khoan',$2)`, [C, S2 + '/a.jpg']) || ''), 'ảnh nằm trong thư mục người khác: từ chối');
ok(/không hợp lệ/.test(await err(S1, `insert into public.payments (direction, category, customer_id, partner_name, amount, method, proof_path) values ('thu','ban_hang',$1,'A',1,'chuyen_khoan',$2)`, [C, 'https://evil/x.jpg']) || ''), 'đường dẫn lạ: từ chối');
ok(!(await err(M, `update public.payments set note = 'sửa' where id = ${old}`)), 'phiếu chuyển khoản cũ (trước bản này) vẫn sửa được');
ok(d((await one(M, `select transfer_date from public.payments where id = $1`, [old])).transfer_date) === '2026-12-01', 'phiếu cũ được điền ngày khách chuyển = ngày phiếu');

console.log('3. Kho ảnh CK/UNC');
const [b] = (await db.query(`select public, file_size_limit from storage.buckets where id = 'chung-tu-ck'`)).rows;
ok(b && b.public === false && Number(b.file_size_limit) === 5242880, 'kho riêng tư, tối đa 5 MB');
ok(!(await err(S1, `insert into storage.objects (bucket_id, name) values ('chung-tu-ck', '${S1}/1.jpg')`)), 'nhân viên tải ảnh vào thư mục của mình');
ok(!!(await err(S1, `insert into storage.objects (bucket_id, name) values ('chung-tu-ck', '${S2}/2.jpg')`)), 'không tải vào thư mục người khác');
ok((await as(S2, `select count(*)::int n from storage.objects where bucket_id = 'chung-tu-ck'`))[0].n === 1, 'thành viên khác xem được ảnh (như xem phiếu thu)');
ok((await as(S1, `delete from storage.objects where bucket_id = 'chung-tu-ck' returning id`)).length === 0, 'nhân viên không xoá ảnh');
ok((await as(M, `delete from storage.objects where bucket_id = 'chung-tu-ck' returning id`)).length === 1, 'Quản lý xoá được ảnh');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
