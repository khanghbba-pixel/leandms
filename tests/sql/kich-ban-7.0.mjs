// Kịch bản kiểm SQL bản 7.0 trên PGlite. Chạy: node test70.mjs <thư mục supabase>
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL("../../supabase", import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
await db.exec(readFileSync(dir + '/01-tao-bang.sql', 'utf8'));
await db.exec(readFileSync(dir + '/02-ban-7.0.sql', 'utf8'));
// Chạy lần 2 để chắc chạy lại được
await db.exec(readFileSync(dir + '/02-ban-7.0.sql', 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + extra); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e] of [[M, 'ql@x.vn'], [S1, 'nv1@x.vn'], [S2, 'nv2@x.vn']]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, e]);
await db.exec(`update public.profiles set active = true; insert into public.locations (code, name) values ('KHO2', 'Kho phụ');`);

async function as(uid, sql, params = []) {
  return db.transaction(async tx => {
    await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`);
    return (await tx.query(sql, params)).rows;
  });
}
async function err(uid, sql, params = []) { try { await as(uid, sql, params); return null; } catch (e) { return e.message; } }
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];
const rpc = (uid, fn, args) => one(uid, `select public.${fn} as r`, args).then(x => x.r);
const J = x => JSON.stringify(x);

// Dữ liệu nền (Quản lý)
const prod = async (sku, name, price, tracking = 'none') => (await one(M, `insert into public.products (sku, name, unit, price, cost, tracking) values ($1,$2,'cái',$3,0,$4) returning id`, [sku, name, price, tracking])).id;
const P1 = await prod('A1', 'Máy A', 100000), P2 = await prod('L1', 'Hàng theo lô', 50000, 'lot');
const C = (await one(M, `insert into public.customers (name) values ('Khách C') returning id`)).id;
const C2 = (await one(M, `insert into public.customers (name) values ('Khách D') returning id`)).id;
const SUP = (await one(M, `insert into public.suppliers (name) values ('NCC X') returning id`)).id;
await as(M, `insert into public.commission_plans (name, base, rate, is_default) values ('Mặc định', 'doanh_thu', 5, true)`);
const onhand = async (p, loc = null) => Number((await one(M, `select public.onhand($1, $2, null) v`, [p, loc])).v);
const cost = async p => Number((await one(M, `select cost from public.products where id = $1`, [p])).cost);
const saveDoc = (uid, t, head, items) => rpc(uid, 'save_doc($1, $2::jsonb, $3::jsonb)', [t, J(head), J(items)]);
const setSt = (uid, t, id, s) => rpc(uid, 'set_doc_status($1, $2, $3)', [t, id, s]);

console.log('1. Mua hàng: giá vốn gồm ship, thuế; nhập vào vị trí mặc định');
const pu = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X', shipping_fee: 10000, discount: 0, vat_amount: 5000 }, [{ product_id: P1, product_name: 'Máy A', qty: 10, price: 50000 }]);
ok(Number(pu.total) === 515000, 'tổng đơn mua gồm thuế', pu.total);
const puLine = await one(M, `select unit_cost from public.purchase_items where doc_id = $1`, [pu.id]);
ok(Number(puLine.unit_cost) === 51500, 'giá vốn dòng đơn mua = 51.500 (có ship, thuế)', puLine.unit_cost);
await setSt(M, 'purchase', pu.id, 'da_dat'); await setSt(M, 'purchase', pu.id, 'da_nhan');
ok(await onhand(P1) === 10 && await onhand(P1, 1) === 10, 'tồn 10 ở vị trí mặc định');
ok(await cost(P1) === 51500, 'giá vốn bình quân 51.500', await cost(P1));

console.log('2. Nhân viên bán, xuất kho; giá vốn dòng đơn = giá lúc xuất');
const so = await saveDoc(S1, 'order', { partner_id: C, partner_name: 'Khách C', shipping_fee: 0, discount: 0 }, [{ product_id: P1, product_name: 'Máy A', qty: 2, price: 100000 }]);
ok(so.status === 'moi' && Number(so.total) === 200000, 'nhân viên tạo đơn');
await setSt(S1, 'order', so.id, 'da_xac_nhan'); await setSt(S1, 'order', so.id, 'dang_giao');
ok(await onhand(P1) === 8, 'xuất kho còn 8');
const pu2 = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1, product_name: 'Máy A', qty: 10, price: 61500 }]);
await setSt(M, 'purchase', pu2.id, 'da_dat'); await setSt(M, 'purchase', pu2.id, 'da_nhan');
ok(await cost(P1) === 57056, 'giá vốn bình quân sau lần nhập 2 = 57.056', await cost(P1));
await saveDoc(S1, 'order', { id: so.id, partner_id: C, partner_name: 'Khách C', note: 'sửa ghi chú' }, [{ product_id: P1, product_name: 'Máy A', qty: 2, price: 100000 }]);
const soLine = await one(M, `select unit_cost from public.order_items where doc_id = $1`, [so.id]);
ok(Number(soLine.unit_cost) === 51500, 'sửa đơn đã xuất: giữ giá vốn 51.500 (không lấy 57.056)', soLine.unit_cost);

console.log('3. Lỗ S1: nhân viên không ghi thẳng bảng đơn');
ok(!!(await err(S1, `update public.orders set total = 1 where id = $1`, [so.id])), 'không sửa thẳng tổng tiền');
ok(!!(await err(S1, `update public.order_items set discount = 90 where doc_id = $1`, [so.id])), 'không sửa thẳng dòng hàng');
ok(!!(await err(S1, `insert into public.orders (partner_name) values ('x')`)), 'không chèn thẳng đơn');
ok(/Chỉ Quản lý/.test(await err(S1, `select public.set_doc_status('order', $1, 'da_xac_nhan')`, [so.id]) || ''), 'nhân viên không lùi trạng thái');
ok(!!(await err(S1, `select public.sync_doc_stock('order', $1)`, [so.id])), 'nhân viên không gọi được sync_doc_stock');

console.log('4. Hạn mức chiết khấu (10%) có chính sách chiết khấu');
const o3 = await saveDoc(S1, 'order', { partner_id: C, partner_name: 'Khách C' }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 15 }]);
ok((await one(M, `select approval_state from public.orders where id = $1`, [o3.id])).approval_state === 'can_duyet', 'CK 15% không có chính sách: chờ duyệt');
ok(/chờ Quản lý duyệt/.test(await err(S1, `select public.set_doc_status('order', $1, 'da_xac_nhan')`, [o3.id]) || ''), 'chờ duyệt thì nhân viên không chốt được');
await as(M, `insert into public.discount_rules (name, kind, customer_id, percent) values ('Khách C 15%', 'khach', $1, 15)`, [C]);
await saveDoc(S1, 'order', { id: o3.id, partner_id: C, partner_name: 'Khách C' }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 15 }]);
ok((await one(M, `select approval_state from public.orders where id = $1`, [o3.id])).approval_state === null, 'có chính sách khách 15%: hết chờ duyệt');
await as(M, `insert into public.discount_rules (name, kind, min_amount, percent) values ('Đơn từ 0', 'don_hang', 0, 5)`);
await saveDoc(S1, 'order', { id: o3.id, partner_id: C, partner_name: 'Khách C', discount: 4000 }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 15 }]);
ok((await one(M, `select approval_state from public.orders where id = $1`, [o3.id])).approval_state === null, 'chiết khấu đơn trong mức chính sách đơn hàng: không chờ duyệt');
await saveDoc(S1, 'order', { id: o3.id, partner_id: C, partner_name: 'Khách C', discount: 9000 }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 15 }]);
ok((await one(M, `select approval_state from public.orders where id = $1`, [o3.id])).approval_state === 'can_duyet', 'chiết khấu đơn vượt chính sách: chờ duyệt');

ok(/chờ Quản lý duyệt/.test(await err(S1, `select public.set_doc_status('order', $1, 'dang_giao')`, [o3.id]) || ''), 'chờ duyệt thì nhân viên không nhảy cóc sang Đang giao');
const o4 = await saveDoc(S1, 'order', { partner_id: C2, partner_name: 'Khách D' }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 5 }]);
await setSt(S1, 'order', o4.id, 'da_xac_nhan');
ok(/Đơn đã chốt/.test(await err(S1, `select public.save_doc('order', $1::jsonb, $2::jsonb)`, [J({ id: o4.id, partner_id: C2, partner_name: 'Khách D' }), J([{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 60 }])]) || ''), 'chốt rồi nhân viên không tăng chiết khấu được');
ok(!(await err(S1, `select public.save_doc('order', $1::jsonb, $2::jsonb)`, [J({ id: o4.id, partner_id: C2, partner_name: 'Khách D', note: 'chỉ sửa ghi chú' }), J([{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 5 }])])), 'chốt rồi vẫn sửa ghi chú được');

console.log('5. Hoa hồng: tính cả phiếu thu chưa gắn đơn');
await as(S1, `insert into public.payments (direction, category, customer_id, partner_name, amount) values ('thu', 'ban_hang', $1, 'Khách C', 200000)`, [C]);
ok(Number((await one(M, `select public.order_paid($1) v`, [so.id])).v) === 200000, 'phiếu thu không gắn đơn trừ vào đơn cũ nhất');
const line = await one(M, `select id from public.order_commissions where doc_id = $1`, [so.id]);
const pay = await rpc(M, 'pay_commissions($1::bigint[], $2::jsonb)', [[line.id], '{}']);
ok(Number(pay.amount) === 10000, 'chi hoa hồng 5% = 10.000', pay.amount);
ok(/chi hoa hồng/.test(await err(M, `select public.set_doc_status('order', $1, 'huy')`, [so.id]) || ''), 'đơn đã chi hoa hồng không huỷ được');

console.log('6. Lỗ S3 và phân quyền đọc (S2)');
ok(!!(await err(S2, `insert into public.payments (direction, category, customer_id, order_id, partner_name, amount) values ('thu','ban_hang',$1,$2,'Khách C',1000)`, [C, so.id])), 'nhân viên 2 không lập phiếu thu trên đơn của nhân viên 1');
ok(!(await err(S1, `insert into public.payments (direction, category, customer_id, order_id, partner_name, amount) values ('thu','ban_hang',$1,$2,'Khách C',1000)`, [C, so.id])), 'nhân viên 1 lập phiếu thu trên đơn của mình');
ok(!!(await err(S2, `select public.request_order_help($1, 'gia', '', null)`, [so.id])), 'nhân viên 2 không gửi cần hỗ trợ trên đơn người khác');
ok((await as(S2, `select * from public.purchases`)).length === 0, 'nhân viên không thấy đơn mua của người khác');
await as(M, `insert into public.payments (direction, category, partner_name, amount) values ('chi', 'luong', 'Lương', 5000000)`);
ok((await as(S2, `select * from public.payments where category = 'luong'`)).length === 0, 'nhân viên không thấy phiếu chi lương');
const act = await one(S1, `insert into public.activities (model, res_id, summary, due_date, user_id, created_by) values ('order', $1, 'x', current_date, $2, $3) returning created_by`, [so.id, S1, S2]);
ok(act.created_by === S1, 'người tạo hoạt động do máy chủ ghi (không giả được)');
await as(S1, `insert into public.followers (model, res_id, profile_id) values ('order', $1, $2) on conflict do nothing`, [so.id, S1]);
await as(S2, `delete from public.followers where profile_id = $1`, [S1]);
ok((await as(M, `select * from public.followers where profile_id = $1`, [S1])).length > 0, 'nhân viên 2 không xoá được theo dõi của nhân viên 1');
ok(!(await err(S2, `select public.app_snapshot()`)), 'app_snapshot chạy được với nhân viên');

console.log('7. Chuyển kho, chi tiết thao tác, hàng theo lô');
const tr = await rpc(M, 'save_picking($1::jsonb, $2::jsonb)', [J({ type: 'noi_bo', reason: 'chuyen_kho', location_id: 1, dest_location_id: 2, partner_name: '' }), J([{ product_id: P1, qty: 3 }])]);
ok(tr.code.startsWith('CK'), 'phiếu chuyển kho mã CK', tr.code);
await rpc(M, 'picking_action($1, $2)', [tr.id, 'validate']);
ok(await onhand(P1, 1) === 15 && await onhand(P1, 2) === 3 && await onhand(P1) === 18, 'chuyển 3 sang Kho phụ, tổng không đổi');
const pl = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P2, product_name: 'Hàng theo lô', qty: 5, price: 20000 }]);
await setSt(M, 'purchase', pl.id, 'da_dat'); await setSt(M, 'purchase', pl.id, 'da_nhan');
const lots = await as(M, `select lot from public.stock_moves where product_id = $1`, [P2]);
ok(lots.length === 1 && lots[0].lot.startsWith('PN'), 'hàng theo lô nhập lấy mã phiếu làm số lô', J(lots));
const x = await rpc(M, 'save_picking($1::jsonb, $2::jsonb)', [J({ type: 'xuat', reason: 'xuat_khac' }), J([{ product_id: P2, qty: 2 }])]);
await rpc(M, 'save_picking_ops($1, $2::jsonb)', [x.id, J([{ product_id: P2, location_id: 1, lot: lots[0].lot, qty: 1 }])]);
ok(/khác nhu cầu/.test(await err(M, `select public.picking_action($1, 'validate')`, [x.id]) || ''), 'chi tiết không khớp nhu cầu thì không xác nhận được');
await rpc(M, 'save_picking_ops($1, $2::jsonb)', [x.id, J('auto')]);
await rpc(M, 'picking_action($1, $2)', [x.id, 'validate']);
ok(await onhand(P2) === 3, 'tự phân bổ rồi xuất lô: còn 3');

console.log('8. Kiểm kê theo vị trí: giữ số tồn lúc đếm');
const kk = await rpc(S1, 'save_count($1::jsonb, $2::jsonb)', [J({}), J([{ product_id: P1, location_id: 2, counted_qty: 2 }])]);
const kl = await one(M, `select system_qty, counted_at from public.count_items where doc_id = $1`, [kk.id]);
ok(Number(kl.system_qty) === 3 && kl.counted_at, 'số tồn hệ thống lúc đếm = 3');
ok(!!(await err(S2, `select public.save_count($1::jsonb, '[]'::jsonb)`, [J({ id: kk.id })])), 'nhân viên 2 không sửa phiếu kiểm kê của nhân viên 1');
const tr2 = await rpc(M, 'save_picking($1::jsonb, $2::jsonb)', [J({ type: 'noi_bo', reason: 'chuyen_kho', location_id: 1, dest_location_id: 2 }), J([{ product_id: P1, qty: 1 }])]);
await rpc(M, 'picking_action($1, $2)', [tr2.id, 'validate']);
await rpc(M, 'count_action($1, $2)', [kk.id, 'apply']);
ok(await onhand(P1, 2) === 3, 'áp dụng: chênh -1 theo số lúc đếm, hàng chuyển sau giữ nguyên (3 + 1 - 1 = 3)', await onhand(P1, 2));

console.log('9. Khoá kỳ đơn mua, hai người sửa đè');
const before = await one(M, `select updated_at from public.orders where id = $1`, [o3.id]);
await saveDoc(M, 'order', { id: o3.id, partner_id: C, partner_name: 'Khách C', note: 'QL sửa' }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000, discount: 15 }]);
ok(/người khác sửa/.test(await err(S1, `select public.save_doc('order', $1::jsonb, $2::jsonb)`, [J({ id: o3.id, partner_id: C, partner_name: 'Khách C', expected_updated_at: before.updated_at }), J([{ product_id: P1, product_name: 'Máy A', qty: 1, price: 100000 }])]) || ''), 'lưu bằng bản cũ thì báo người khác vừa sửa');
// Đơn mua đã đặt: nhân viên không đổi VAT (VAT vào giá vốn), vẫn sửa ghi chú được
const pv = await saveDoc(S1, 'purchase', { partner_id: SUP, partner_name: 'NCC X', vat_amount: 0 }, [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 50000 }]);
await setSt(M, 'purchase', pv.id, 'da_dat');
const pvItems = [{ product_id: P1, product_name: 'Máy A', qty: 1, price: 50000 }];
const pvVatErr = await err(S1, `select public.save_doc('purchase', $1::jsonb, $2::jsonb)`, [J({ id: pv.id, partner_id: SUP, partner_name: 'NCC X', vat_amount: 5000, vat_rate: 10 }), J(pvItems)]);
ok(/VAT chỉ Quản lý/.test(pvVatErr || ''), 'đơn mua đã đặt: nhân viên không đổi VAT được', pvVatErr || '(không bị chặn)');
const pvNoteErr = await err(S1, `select public.save_doc('purchase', $1::jsonb, $2::jsonb)`, [J({ id: pv.id, partner_id: SUP, partner_name: 'NCC X', vat_amount: 0, note: 'giao sáng' }), J(pvItems)]);
ok(!pvNoteErr, 'đơn mua đã đặt: nhân viên vẫn sửa ghi chú được', pvNoteErr || '');
await as(M, `insert into public.period_closings (period_key, from_date, to_date) values ('k', current_date - 30, current_date)`);
ok(/Sổ đã chốt/.test(await err(M, `select public.save_doc('purchase', $1::jsonb, $2::jsonb)`, [J({ id: pu.id, partner_id: SUP, partner_name: 'NCC X', shipping_fee: 10000, vat_amount: 5000 }), J([{ product_id: P1, product_name: 'Máy A', qty: 9, price: 50000 }])]) || ''), 'đơn mua trong kỳ đã chốt không sửa được');
ok(/Sổ đã chốt/.test(await err(M, `select public.set_doc_status('purchase', $1, 'huy')`, [pu.id]) || ''), 'đơn mua đã nhận trong kỳ đã chốt không huỷ được');
ok((await as(S1, `select * from public.period_closings`)).length === 0, 'nhân viên không đọc số liệu chốt sổ');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
