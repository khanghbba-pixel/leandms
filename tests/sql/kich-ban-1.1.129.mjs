// Kiểm SQL bản 1.1.129 (supabase/50-phu-trach-kho-ke-hoach-nv.sql) trên PGlite. Chạy: node kich-ban-1.1.129.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';
const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '50' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const q = async (s, a) => (await db.query(s, a)).rows;
const [QL, KHO, NV1, NV2] = [1, 2, 3, 4].map(i => `00000000-0000-4000-8000-00000000000${i}`);
const la = async id => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false)", [JSON.stringify({ sub: id, role: 'authenticated' }), id]); };
const loi = async (s, a) => { try { await db.query(s, a); return ''; } catch (e) { return e.message; } };
for (const [id, r] of [[QL, 'quan_ly'], [KHO, 'nhan_vien'], [NV1, 'nhan_vien'], [NV2, 'nhan_vien']]) {
  await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, r + id.slice(-1) + '@thu.vn']);
  await db.query('insert into profiles (id, full_name, role, active) values ($1, $2, $3, true) on conflict (id) do update set role = excluded.role, active = true', [id, 'Người ' + id.slice(-1), r]);
}
await run('50-phu-trach-kho-ke-hoach-nv.sql'); await run('50-phu-trach-kho-ke-hoach-nv.sql');
await la(QL);
const sp = (await q("insert into products (sku, name, unit, price, cost, active) values ('T1','Máy thử','cái',100000,60000,true) returning id"))[0].id;
const [k1, k2] = (await q('insert into customers (name, salesperson_id) values ($1,$2),($3,$4) returning id', ['Khách 1', NV1, 'Khách 2', NV2])).map(x => x.id);
const don = async (sl = 1) => { await la(NV1); const d = (await q("select save_doc('order', $1::jsonb, $2::jsonb) d", [JSON.stringify({ order_date: '2026-12-31', partner_id: k1, partner_name: 'Khách 1', phone: '1', address: 'a', shipping_fee: 0, discount: 0, note: '' }), JSON.stringify([{ product_id: sp, product_name: 'Máy thử', unit: 'cái', qty: sl, price: 100000, discount: 0 }])]))[0].d; const id = typeof d === 'object' ? d.id : d; await la(QL); await q("select set_doc_status('order',$1,'da_xac_nhan')", [id]); return id; };
const px = async id => (await q("select id from pickings where src_type='order' and src_id=$1 and status='san_sang'", [id]))[0].id;
const st = async id => (await q('select status from orders where id=$1', [id]))[0].status;
const anh = async (id, ai) => { await la(ai); return loi("insert into messages (model,res_id,res_name,kind,body,author_id,values) values ('order',$1,'x','note','Phiếu giao đã ký',$2,$3::jsonb)", [id, ai, JSON.stringify({ phieu_ky: true, files: [{ path: ai + '/a.jpg', name: 'a.jpg', size: 1 }] })]); };
// Chưa chọn người kho: như cũ
let d = await don(); await la(NV1); ok(!(await loi("select picking_action($1,'validate')", [await px(d)])) && await st(d) === 'dang_giao', 'chưa chọn người kho: người lập đơn xuất được như cũ, không cần ảnh', await st(d));
ok(/chữ ký/.test(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])), 'chưa có ảnh phiếu ký thì không hoàn thành giao hàng được');
ok(!(await anh(d, NV1)), 'người bán gắn được phiếu ký'); await la(NV1);
ok(!(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])) && await st(d) === 'hoan_tat', 'có ảnh thì hoàn thành được');
// Chọn người kho
await la(QL); await q("insert into app_settings (key,value) values ('phu_trach_kho',$1::jsonb) on conflict (key) do update set value=excluded.value", [JSON.stringify([KHO])]);
d = await don(); await la(NV1); ok(/phụ trách kho/.test(await loi("select picking_action($1,'validate')", [await px(d)])), 'đã chọn người kho: người bán không xuất được');
ok(/phụ trách kho/.test(await loi("select set_doc_status('order',$1,'dang_giao')", [d])), 'người bán đi đường đổi trạng thái cũng bị chặn');
ok(/phụ trách kho/.test(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])), 'người bán nhảy cóc sang hoàn tất cũng bị chặn');
await la(KHO); ok(!(await loi("select save_picking_ops($1,'\"auto\"'::jsonb)", [await px(d)])), 'người kho sửa chi tiết phiếu được');
ok(!(await loi("select picking_action($1,'validate')", [await px(d)])) && await st(d) === 'dang_giao', 'người kho xuất đơn của người khác');
ok(/chữ ký/.test(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])), 'người kho cũng cần ảnh');
ok(!(await anh(d, KHO)), 'người kho gắn được phiếu ký'); await la(KHO);
ok(!(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])) && await st(d) === 'hoan_tat', 'người kho hoàn thành giao hàng');
ok(!!(await loi("select set_doc_status('order',$1,'huy')", [d])), 'người kho không huỷ được đơn');
ok(!/quyền/.test(await loi('select request_invoice($1)', [(await q("select id from pickings where src_id=$1 and status='hoan_tat' order by id limit 1", [d]))[0].id])), 'người kho đề nghị hoá đơn được');
d = await don(); await la(KHO); ok(!!(await loi("select set_doc_status('order',$1,'huy')", [d])) && !!(await loi("select set_doc_status('order',$1,'moi')", [d])), 'người kho không huỷ, không mở lại đơn đang chờ');
ok(!!(await anh(d, NV2)), 'nhân viên ngoài đơn không gắn được phiếu ký');
await la(QL); ok(!(await loi("select picking_action($1,'validate')", [await px(d)])), 'Quản lý vẫn làm thay được');
// Hàng đã rời kho: người bán không tự huỷ; ảnh ở phiếu kho không thay phiếu ký của đơn
d = await don(); await la(KHO); await q("select picking_action($1,'validate')", [await px(d)]);
await la(NV1); ok(/Quản lý huỷ/.test(await loi("select set_doc_status('order',$1,'huy')", [d])) && await st(d) === 'dang_giao', 'người bán không huỷ đơn đã xuất kho');
await la(KHO); await q("insert into messages (model,res_id,res_name,kind,body,author_id,values) values ('picking',(select id from pickings where src_id=$1 limit 1),'x','note','ảnh',$2,'{\"files\":[{\"path\":\"x\"}]}'::jsonb)", [d, KHO]);
ok(/chữ ký/.test(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])), 'tệp bất kỳ ở phiếu kho không tính là phiếu ký');
await la(QL); ok(!(await loi("select set_doc_status('order',$1,'huy')", [d])) && await st(d) === 'huy', 'Quản lý vẫn huỷ được');
d = await don(3); await la(KHO); const gp = await loi("select deliver_partial($1,$2::jsonb)", [await px(d), JSON.stringify([{ product_id: sp, qty: 1 }])]);
ok(!gp && await st(d) === 'da_xac_nhan', 'người kho giao một phần, đơn vẫn Đã chốt', gp);
await la(NV1); ok(/Quản lý huỷ/.test(await loi("select set_doc_status('order',$1,'huy')", [d])) && await st(d) === 'da_xac_nhan', 'đã giao một phần thì người bán không huỷ được');
d = await don(); await la(NV1); ok(!(await loi("select set_doc_status('order',$1,'huy')", [d])) && await st(d) === 'huy', 'chưa xuất gì thì người bán vẫn huỷ được');
// Sửa số lượng qua đường lưu đơn
const luu = async (id, sl, ghi = '') => loi("select save_doc('order', $1::jsonb, $2::jsonb)", [JSON.stringify({ id, order_date: '2026-12-31', partner_id: k1, partner_name: 'Khách 1', phone: '1', address: 'a', shipping_fee: 0, discount: 0, note: ghi }), JSON.stringify([{ product_id: sp, product_name: 'Máy thử', unit: 'cái', qty: sl, price: 100000, discount: 0 }])]);
const ton = async () => Number((await q('select coalesce(sum(qty),0) t from stock_moves where product_id=$1', [sp]))[0].t);
d = await don(3); await la(NV1); ok(!(await luu(d, 4)), 'chưa xuất: người bán sửa số lượng được'); await la(KHO); await q("select picking_action($1,'validate')", [await px(d)]);
let t0 = await ton(); await la(NV1); ok(/Quản lý sửa số lượng/.test(await luu(d, 1)) && await ton() === t0, 'đã xuất hết: người bán không hạ số lượng, tồn không đổi');
ok(!(await luu(d, 4, 'giao buổi chiều')), 'đã xuất: người bán vẫn sửa được ghi chú');
d = await don(3); await la(KHO); await q('select deliver_partial($1,$2::jsonb)', [await px(d), JSON.stringify([{ product_id: sp, qty: 1 }])]); t0 = await ton();
await la(NV1); ok(/Quản lý sửa số lượng/.test(await luu(d, 1)) && await ton() === t0, 'giao một phần: người bán không sửa số lượng');
await la(QL); ok(!(await luu(d, 2)), 'Quản lý sửa số lượng được');
// Nhảy cóc từ báo giá, đơn huỷ: vẫn phải qua đủ luật
const nhap = async () => { const id = await don(); await q("select set_doc_status('order',$1,'moi')", [id]); return id; };
d = await nhap(); ok(/chữ ký/.test(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])) && await st(d) === 'moi', 'Quản lý nhảy từ báo giá sang hoàn tất cũng cần ảnh');
await la(NV1); ok(!!(await loi("select set_doc_status('order',$1,'dang_giao')", [d])) && !!(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])), 'người bán không nhảy cóc từ báo giá');
await la(KHO); ok(!!(await loi("select set_doc_status('order',$1,'dang_giao')", [d])) && !!(await loi("select set_doc_status('order',$1,'hoan_tat')", [d])) && await st(d) === 'moi', 'người kho không xuất đơn chưa ghi số');
await la(QL); await q("select set_doc_status('order',$1,'huy')", [d]); await la(KHO); ok(!!(await loi("select set_doc_status('order',$1,'dang_giao')", [d])) && await st(d) === 'huy', 'người kho không mở lại đơn đã huỷ');
// Kế hoạch của nhân viên, thử bằng vai authenticated để luật dòng có tác dụng
const nv = async (id, s, a) => { await la(id); await db.exec('set role authenticated'); const e = await loi(s, a); await db.exec('reset role'); return e; };
const them = (scope, prof, dim, kh, pr = null, par = null) => [`insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,customer_id,product_id,parent_id,revenue_target) values ('nam','2027-01-01','2027-12-31',$1,$2,$3,$4,$5,$6,1000000)`, [scope, prof, dim, kh, pr, par]];
ok(!(await nv(NV1, ...them('nhan_vien', NV1, 'khach', k1))), 'nhân viên đặt mục tiêu cho khách của mình');
ok(!(await nv(NV1, ...them('nhan_vien', NV1, 'product', null, sp))), 'nhân viên đặt mục tiêu sản phẩm');
ok(!!(await nv(NV1, ...them('nhan_vien', NV1, 'khach', k2))), 'không đặt cho khách của người khác');
ok(!!(await nv(NV1, ...them('nhan_vien', NV2, 'khach', k1))), 'không đặt hộ người khác');
ok(!!(await nv(NV1, ...them('nhan_vien', NV1, 'tong', null))), 'không tự giao chỉ tiêu tổng');
ok(!!(await nv(NV1, ...them('cong_ty', null, 'khach', k1))), 'không ghi chỉ tiêu công ty');
await db.exec('reset role'); const g1 = (await q("select id from sales_goals where profile_id=$1 and dim='khach'", [NV1]))[0].id;
await nv(NV2, 'update sales_goals set revenue_target=9 where id=$1', [g1]); await nv(NV2, 'delete from sales_goals where id=$1', [g1]);
ok(Number((await q('select revenue_target r from sales_goals where id=$1', [g1]))[0]?.r) === 1000000, 'người khác không sửa, không xoá được');
ok(!(await nv(NV1, 'update sales_goals set revenue_target=2000000 where id=$1', [g1])) && Number((await q('select revenue_target r from sales_goals where id=$1', [g1]))[0].r) === 2000000, 'tự sửa của mình được');
ok(!(await nv(NV1, ...them('nhan_vien', NV1, 'khach', k1, null, g1))), 'chia kỳ nhỏ của mình được');
ok(!!(await nv(NV1, "update sales_goals set dim='tong', customer_id=null where id=$1", [g1])), 'không đổi mục tiêu khách thành chỉ tiêu tổng');
await la(QL); const gq = (await q("insert into sales_goals (period_type,date_from,date_to,scope,profile_id,dim,product_id,revenue_target,created_by) values ('nam','2028-01-01','2028-12-31','nhan_vien',$1,'product',$2,5000000,$3) returning id", [NV1, sp, QL]))[0].id;
await nv(NV1, 'update sales_goals set revenue_target=1 where id=$1', [gq]); await nv(NV1, 'delete from sales_goals where id=$1', [gq]);
ok(Number((await q('select revenue_target r from sales_goals where id=$1', [gq]))[0]?.r) === 5000000, 'mục tiêu Quản lý giao thì nhân viên không hạ, không xoá');
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
