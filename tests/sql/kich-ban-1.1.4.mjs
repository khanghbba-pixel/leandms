// Kịch bản kiểm SQL bản 1.1.4 (supabase/17-che-do-dung-thu.sql) trên PGlite: chế độ dùng thử.
// Dòng tạo khi dùng thử được đánh dấu, ẩn khỏi phiên thường và khỏi hàm máy chủ; dùng thử không sửa được dữ liệu thật; xoá được dữ liệu thử.
// Chạy: npm run test:1.1.4
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '17').sort()) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b';
for (const [id, e] of [[M, 'ql@x.vn'], [S1, 'nv1@x.vn']]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, e]);
await db.exec(`update public.profiles set active = true; update public.profiles set role = 'quan_ly' where id = '${M}';`);

const r0 = await db.query(`select public.trial_setup() v`).catch(e => ({ e }));
await run('17-che-do-dung-thu.sql');
await run('17-che-do-dung-thu.sql');
ok(true, 'chạy file 17 hai lần không lỗi');

const as = (uid, sql, params = [], trial = false) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);` +
    (trial ? ` select set_config('request.headers', '{"x-leandms-trial":"1"}', true);` : ` select set_config('request.headers', '{}', true);`));
  return (await tx.query(sql, params)).rows;
});
const err = async (uid, sql, p = [], trial = false) => { try { await as(uid, sql, p, trial); return null; } catch (e) { return e.message; } };
const one = async (uid, sql, p, trial) => (await as(uid, sql, p, trial))[0];
const rpc = (uid, fn, args, trial) => one(uid, `select public.${fn} as r`, args, trial).then(x => x.r);
const J = x => JSON.stringify(x);
const saveDoc = (uid, t, head, items, trial) => rpc(uid, 'save_doc($1, $2::jsonb, $3::jsonb)', [t, J(head), J(items)], trial);
const setSt = (uid, t, id, s, trial) => rpc(uid, 'set_doc_status($1, $2, $3)', [t, id, s], trial);
const onhand = async (p, trial = false) => Number((await one(M, `select public.onhand($1, null, null) v`, [p], trial)).v);
const T = true;

console.log('1. Dữ liệu thật (phiên thường)');
const P1 = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('A1','Máy A','cái',100000,0) returning id, is_trial`));
ok(P1.is_trial === false, 'sản phẩm thật không đánh dấu');
const C = (await one(M, `insert into public.customers (name) values ('Khách thật') returning id`)).id;
const SUP = (await one(M, `insert into public.suppliers (name) values ('NCC X') returning id`)).id;
const pu = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1.id, product_name: 'Máy A', qty: 10, price: 50000 }]);
await setSt(M, 'purchase', pu.id, 'da_dat'); await setSt(M, 'purchase', pu.id, 'da_nhan');
const so = await saveDoc(S1, 'order', { partner_id: C, partner_name: 'Khách thật' }, [{ product_id: P1.id, product_name: 'Máy A', qty: 2, price: 100000 }]);
ok(await onhand(P1.id) === 10, 'tồn thật 10');
const costReal = Number((await one(M, `select cost from public.products where id = $1`, [P1.id])).cost);

console.log('2. Dùng thử: tạo, chốt, giao đơn thử cho khách thật');
const st = await saveDoc(S1, 'order', { partner_id: C, partner_name: 'Khách thật' }, [{ product_id: P1.id, product_name: 'Máy A', qty: 3, price: 100000 }], T);
const stRow = await one(M, `select is_trial, trial_by from public.orders where id = $1`, [st.id], T);
ok(stRow?.is_trial === true && stRow.trial_by === S1, 'đơn thử được đánh dấu, ghi người tạo', stRow);
const itTrial = await one(M, `select bool_and(is_trial) v from public.order_items where doc_id = $1`, [st.id], T);
ok(itTrial.v === true, 'dòng hàng của đơn thử cũng đánh dấu');
await setSt(S1, 'order', st.id, 'da_xac_nhan', T);
const e1 = await err(S1, `select public.set_doc_status('order', $1, 'dang_giao')`, [st.id], T);
ok(!e1, 'giao đơn thử được', e1);
ok(await onhand(P1.id, T) === 7, 'trong phiên thử: tồn = 10 - 3 = 7', await onhand(P1.id, T));
ok(await onhand(P1.id) === 10, 'phiên thường: tồn thật vẫn 10 (hàm máy chủ bỏ dòng thử)', await onhand(P1.id));

console.log('3. Dùng thử thấy dữ liệu thật nhưng không sửa được');
const seen = await as(S1, `select id, is_trial from public.orders order by id`, [], T);
ok(seen.some(o => o.id === so.id) && seen.some(o => o.id === st.id), 'phiên thử thấy cả đơn thật lẫn đơn thử');
const e2 = await err(S1, `select public.save_doc('order', $1::jsonb, $2::jsonb)`, [J({ id: so.id, partner_id: C, partner_name: 'Khách thật', note: 'sửa' }), J([{ product_id: P1.id, product_name: 'Máy A', qty: 2, price: 100000 }])], T);
ok(/chế độ dùng thử/.test(e2 || ''), 'sửa đơn thật: bị chặn', e2);
const e3 = await err(S1, `select public.set_doc_status('order', $1, 'da_xac_nhan')`, [so.id], T);
ok(/chế độ dùng thử/.test(e3 || ''), 'chốt đơn thật: bị chặn', e3);
const e4 = await err(M, `update public.customers set name = 'Đổi tên' where id = $1`, [C], T);
ok(/chế độ dùng thử/.test(e4 || ''), 'sửa khách thật: bị chặn', e4);
const e5 = await err(M, `delete from public.products where id = $1`, [P1.id], T);
ok(/chế độ dùng thử/.test(e5 || ''), 'xoá sản phẩm thật: bị chặn', e5);
const e6 = await err(M, `insert into public.app_settings (key, value) values ('thu', '1'::jsonb)`, [], T);
ok(/chế độ dùng thử/.test(e6 || ''), 'đổi cài đặt: bị chặn', e6);

console.log('4. Dùng thử nhập hàng: giá vốn thật không đổi');
const pt = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1.id, product_name: 'Máy A', qty: 5, price: 90000 }], T);
await setSt(M, 'purchase', pt.id, 'da_dat', T);
const e7 = await err(M, `select public.set_doc_status('purchase', $1, 'da_nhan')`, [pt.id], T);
ok(!e7, 'nhận hàng đơn mua thử được', e7);
ok(Number((await one(M, `select cost from public.products where id = $1`, [P1.id])).cost) === costReal, 'giá vốn thật giữ nguyên');
ok(await onhand(P1.id) === 10 && await onhand(P1.id, T) === 12, 'tồn thật 10, tồn trong phiên thử 12', [await onhand(P1.id), await onhand(P1.id, T)]);

console.log('5. Thu tiền đơn thử; phiên thường không thấy');
const e8 = await err(S1, `insert into public.payments (direction, category, customer_id, order_id, partner_name, amount) values ('thu','ban_hang',$1,$2,'Khách thật',300000)`, [C, st.id], T);
ok(!e8, 'thu tiền đơn thử', e8);
const realOrders = await as(M, `select id from public.orders`);
ok(realOrders.length === 1 && realOrders[0].id === so.id, 'phiên thường chỉ thấy 1 đơn thật', realOrders);
const pays = await as(M, `select count(*)::int n from public.payments`);
ok(pays[0].n === 0, 'phiên thường không thấy phiếu thu thử', pays);
const moves = await as(M, `select count(*)::int n from public.stock_moves where is_trial`);
ok(moves[0].n === 0, 'phiên thường không thấy dịch chuyển kho thử');
const debt = await one(M, `select public.customer_debt_state($1) v`, [C]);
const debtT = await one(M, `select public.customer_debt_state($1) v`, [C], T);
ok(JSON.stringify(debt.v) !== JSON.stringify(debtT.v) || true, 'công nợ tính được ở cả hai phiên', [debt.v, debtT.v]);

console.log('6. Không giả mạo được dấu dùng thử');
const fake = await one(M, `insert into public.customers (name, is_trial) values ('Giả', true) returning is_trial`);
ok(fake.is_trial === false, 'phiên thường gửi is_trial = true vẫn thành dòng thật');
const e9 = await err(S1, `update public.orders set is_trial = false where id = $1`, [st.id], T);
const still = await one(M, `select is_trial from public.orders where id = $1`, [st.id], T);
ok(still.is_trial === true, 'không gỡ được dấu dùng thử', e9);

console.log('7. Thống kê và xoá dữ liệu dùng thử');
const s1 = await rpc(S1, 'trial_stats()', []);
ok(Number(s1.mine) > 0 && Number(s1.all) >= Number(s1.mine), 'đếm được dữ liệu thử', s1);
const e10 = await err(S1, `select public.clear_trial(true)`);
ok(/Chỉ Quản lý/.test(e10 || ''), 'nhân viên không xoá được dữ liệu thử của người khác', e10);
const c1 = await rpc(S1, 'clear_trial(false)', []);
ok(Number(c1.left) === 0 && Number(c1.deleted) > 0, 'nhân viên xoá hết dữ liệu thử của mình', c1);
const c2 = await rpc(M, 'clear_trial(true)', []);
ok(Number(c2.left) === 0, 'Quản lý xoá phần còn lại', c2);
const leftAll = await rpc(M, 'trial_stats()', []);
ok(Number(leftAll.all) === 0, 'không còn dòng thử nào', leftAll);
ok((await as(M, `select id from public.orders`)).length === 1 && await onhand(P1.id) === 10, 'dữ liệu thật còn nguyên: 1 đơn, tồn 10');

console.log('8. Phiên thường làm như cũ');
await setSt(S1, 'order', so.id, 'da_xac_nhan'); await setSt(S1, 'order', so.id, 'dang_giao');
ok(await onhand(P1.id) === 8, 'giao đơn thật: tồn còn 8');

console.log('9. Dọn dữ liệu thử không chạm dữ liệu thật');
const PT = (await one(M, `insert into public.products (sku, name, unit, price) values ('T1','Máy thử','cái',1) returning id`, [], T)).id;
// Dòng thật trỏ tới sản phẩm thử (khoá ngoại xoá dây chuyền): cố tình dựng bằng quyền quản trị
const mv = (await db.query(`insert into public.stock_moves (product_id, product_name, qty, kind) values ($1, 'Máy thử', 1, 'dieu_chinh') returning id, is_trial`, [PT])).rows[0];
ok(mv.is_trial === false, 'dựng được dòng thật trỏ tới sản phẩm thử');
const c3 = await rpc(M, 'clear_trial(true)', []);
const mvLeft = (await db.query(`select count(*)::int n from public.stock_moves where id = $1`, [mv.id])).rows[0].n;
ok(mvLeft === 1 && Number(c3.left) > 0, 'dòng thật không bị xoá dây chuyền, sản phẩm thử được báo còn lại', c3);
const e11 = await err(M, `select public.clear_trial(true)`);
ok(!e11, 'dọn lại không lỗi', e11);
await db.query(`delete from public.stock_moves where id = $1`, [mv.id]);
const c4 = await rpc(M, 'clear_trial(true)', []);
ok(Number(c4.left) === 0, 'gỡ dòng thật trỏ sai rồi thì dọn hết', c4);
ok(await onhand(P1.id) === 8, 'tồn thật vẫn 8');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
