// Kịch bản kiểm SQL bản 8.7 (supabase/08-phu-trach-vi-tri.sql) trên PGlite:
// nhân viên phụ trách khách, ghim vị trí cửa hàng, check-in đúng chỗ (tính khoảng cách, chặn khi quá xa).
// Chạy: npm run test:8.7
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
// 08 chạy 2 lần: chạy lại nhiều lần được
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql', '08-phu-trach-vi-tri.sql'])
  await db.exec(readFileSync(dir + '/' + f, 'utf8'));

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
ok(await isMgr(M) && !(await isMgr(S1)), 'Khang là Quản lý, Thái là Nhân viên');

console.log('1. Khoảng cách');
{
  const d = Number((await q1(`select public.geo_dist_m(10.776, 106.700, 10.777, 106.700) as d`)).d);
  ok(d > 105 && d < 117, '0,001 độ vĩ ≈ 111 m', d);
  ok(Number((await q1(`select public.geo_dist_m(10.776, 106.7, 10.776, 106.7) as d`)).d) === 0, 'Cùng điểm = 0 m');
}

console.log('2. Người phụ trách');
const KA = (await one(M, `insert into public.customers (name, salesperson_id) values ('An Lộc Phát', $1) returning id, salesperson_id`, [S2]));
ok(KA.salesperson_id === S2, 'Quản lý tạo khách và giao cho An');
const KT = await one(S1, `insert into public.customers (name, salesperson_id) values ('Đức Bang', $1) returning id, salesperson_id`, [S2]);
ok(KT.salesperson_id === S1, 'Nhân viên tạo khách: tự là người phụ trách (không giao được cho người khác)', KT);
ok(/Chỉ Quản lý giao khách/.test(await err(as(S1, `update public.customers set salesperson_id = $1 where id = $2`, [S1, KA.id])) || ''), 'Nhân viên không tự nhận khách của người khác');
ok(!(await err(as(S1, `update public.customers set phone = '0909' where id = $1`, [KA.id]))), 'Nhân viên vẫn sửa được thông tin khác của khách');
await as(M, `update public.customers set salesperson_id = $1 where id = $2`, [S1, KA.id]);
ok((await q1(`select salesperson_id from public.customers where id = $1`, [KA.id])).salesperson_id === S1, 'Quản lý đổi người phụ trách');
await as(M, `update public.customers set salesperson_id = null where id = $1`, [KT.id]);
ok((await q1(`select salesperson_id from public.customers where id = $1`, [KT.id])).salesperson_id === null, 'Quản lý bỏ giao (khách chưa có người phụ trách)');

console.log('3. Vị trí cửa hàng');
await as(S1, `update public.customers set lat = 10.776, lng = 106.700 where id = $1`, [KA.id]);
const la = await q1(`select lat, lng, loc_by, loc_at from public.customers where id = $1`, [KA.id]);
ok(Number(la.lat) === 10.776 && la.loc_by === S1 && la.loc_at, 'Nhân viên ghim vị trí khi khách chưa có, ghi lại người ghim', la);
ok(/chỉ Quản lý sửa/.test(await err(as(S1, `update public.customers set lat = 10.8 where id = $1`, [KA.id])) || ''), 'Đã ghim: nhân viên không sửa được');
ok(/đủ vĩ độ và kinh độ/.test(await err(as(M, `update public.customers set lng = null where id = $1`, [KA.id])) || ''), 'Thiếu kinh độ: báo lỗi');
ok(!(await err(as(M, `update public.customers set lat = 10.7761 where id = $1`, [KA.id]))), 'Quản lý sửa vị trí đã ghim');
await as(M, `update public.customers set lat = 10.776 where id = $1`, [KA.id]);
const lb = await q1(`select loc_by from public.customers where id = $1`, [KA.id]);
ok(lb.loc_by === M, 'Sửa vị trí ghi lại người sửa', lb);
await as(S1, `update public.customers set note = 'x' where id = $1`, [KA.id]);
ok((await q1(`select loc_by from public.customers where id = $1`, [KA.id])).loc_by === M, 'Sửa thông tin khác không đổi người ghim');

console.log('4. Check-in đúng chỗ');
const visit = (uid, cid, lat, lng, acc) => one(uid, `insert into public.sales_visits (profile_id, customer_id, partner_name, in_lat, in_lng, in_acc, photo, result)
  values ($1, $2, 'x', $3, $4, $5, 'p.jpg', 'gioi_thieu') returning id, dist_m`, [uid, cid, lat, lng, acc]);
// cách khoảng 5,5 m, sai số 5 m: cho phép 10 + 5 = 15 m
const v1 = await visit(S1, KA.id, 10.77605, 106.700, 5);
ok(v1 && Number(v1.dist_m) > 4 && Number(v1.dist_m) < 7, 'Đứng ngay cửa hàng: check-in được, ghi khoảng cách', v1);
// cách khoảng 111 m
const e1 = await err(visit(S1, KA.id, 10.777, 106.700, 5));
ok(/cách cửa hàng An Lộc Phát khoảng 111 m \(cho phép 15 m\)/.test(e1 || ''), 'Đứng xa 111 m: không cho check-in, báo khoảng cách', e1);
ok(/cách cửa hàng/.test(await err(visit(M, KA.id, 10.777, 106.700, 5)) || ''), 'Quản lý cũng không check-in được khi quá xa');
// GPS sai số lớn: cộng tối đa 50 m
const v2 = await visit(S1, KA.id, 10.7764, 106.700, 300);
ok(v2 && Number(v2.dist_m) > 40, 'Sai số GPS 300 m: cộng tối đa 50 m vào bán kính (44 m vẫn được)', v2);
ok(/cách cửa hàng/.test(await err(visit(S1, KA.id, 10.7766, 106.700, 300)) || ''), 'Sai số lớn nhưng xa 67 m (> 60 m): vẫn chặn');
// Bán kính lấy theo chính sách
await as(M, `insert into public.app_settings (key, value) values ('sales_policy', '{"visit_radius_m": 150}'::jsonb) on conflict (key) do update set value = excluded.value`);
ok(!!(await visit(S1, KA.id, 10.777, 106.700, 5)), 'Quản lý nới bán kính lên 150 m: check-in được ở 111 m');
await as(M, `update public.app_settings set value = '{"visit_radius_m": 10}'::jsonb where key = 'sales_policy'`);
// Sửa kết quả / ghi chú không tính lại, không chặn
ok(!(await err(as(S1, `update public.sales_visits set note = 'ok' where id = $1`, [v1.id]))), 'Sửa ghi chú lượt cũ: không bị chặn');

console.log('5. Khách chưa có vị trí: lần check-in đầu tự ghim');
const KB = (await one(S1, `insert into public.customers (name) values ('Hai Nhiều') returning id`)).id;
const v3 = await visit(S1, KB, 10.80, 106.65, 8);
ok(v3 && v3.dist_m === null, 'Chưa có vị trí: check-in được, chưa có khoảng cách', v3);
const kb = await q1(`select lat, lng, loc_by from public.customers where id = $1`, [KB]);
ok(Number(kb.lat) === 10.8 && Number(kb.lng) === 106.65 && kb.loc_by === S1, 'Vị trí cửa hàng lấy từ lần check-in đầu', kb);
ok(/cách cửa hàng/.test(await err(visit(S2, KB, 10.81, 106.65, 5)) || ''), 'Lần sau check-in chỗ khác 1 km: bị chặn');
ok(!!(await visit(S1, null, 10.9, 106.9, 5)), 'Check-in không gắn khách (khách lạ): không kiểm khoảng cách');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
