// Kịch bản kiểm SQL bản 8.4 (supabase/06-giao-hoa-don-ctv.sql) trên PGlite: giao theo lần, đề nghị xuất hoá đơn, hoá đơn điện tử.
// Chạy: npm run test:8.4
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
// 06 chạy 2 lần: chạy lại nhiều lần được
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql', '06-giao-hoa-don-ctv.sql'])
  await db.exec(readFileSync(dir + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái'], [S2, 'nv2@x.vn', 'An']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true;`);

async function as(uid, sql, params = []) {
  return db.transaction(async tx => {
    await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`);
    return (await tx.query(sql, params)).rows;
  });
}
async function svc(sql, params = []) {
  return db.transaction(async tx => { await tx.exec(`set local role service_role;`); return (await tx.query(sql, params)).rows; });
}
async function anon(sql, params = []) {
  return db.transaction(async tx => { await tx.exec(`set local role anon;`); return (await tx.query(sql, params)).rows; });
}
const err = async p => { try { await p; return null; } catch (e) { return e.message; } };
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];
const rpc = (uid, fn, args) => one(uid, `select public.${fn} as r`, args).then(x => x.r);
const srpc = (fn, args) => svc(`select public.${fn} as r`, args).then(x => x[0].r);
const J = x => JSON.stringify(x);
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];

// Dữ liệu nền: 10 máy vào kho, 1 dịch vụ lắp đặt, khách có MST
const P1 = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('A1','Máy bơm A','cái',100000,0) returning id`)).id;
const SV = (await one(M, `insert into public.products (sku, name, unit, price, cost, kind) values ('LD','Lắp đặt','lần',50000,0,'dich_vu') returning id`)).id;
const KC = (await one(M, `insert into public.customers (name, tax_code, address) values ('Cty Cường', '0312 345 678', '12 Lê Lợi') returning id`)).id;
const SUP = (await one(M, `insert into public.suppliers (name) values ('NCC X') returning id`)).id;
const saveDoc = (uid, t, head, items) => rpc(uid, 'save_doc($1, $2::jsonb, $3::jsonb)', [t, J(head), J(items)]);
const setSt = (uid, t, id, s) => rpc(uid, 'set_doc_status($1, $2, $3)', [t, id, s]);
const onhand = async () => Number((await q1(`select public.onhand($1) q`, [P1])).q);
const pu = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 10, price: 50000 }]);
await setSt(M, 'purchase', pu.id, 'da_dat'); await setSt(M, 'purchase', pu.id, 'da_nhan');
ok(await onhand() === 10, 'nhập 10 máy vào kho');

console.log('1. Giao theo lần');
const so = await saveDoc(S1, 'order', { partner_id: KC, partner_name: 'Cty Cường', shipping_fee: 20000, discount: 0 },
  [{ product_id: P1, product_name: 'Máy bơm A', qty: 5, price: 100000 }, { product_id: SV, product_name: 'Lắp đặt', qty: 1, price: 50000 }]);
await setSt(S1, 'order', so.id, 'da_xac_nhan');
const pend = async () => (await db.query(`select id, code, status, note from public.pickings where src_type = 'order' and src_id = $1 order by id`, [so.id])).rows;
const pkQty = async id => Number((await q1(`select coalesce(sum(qty),0) q from public.picking_items where doc_id = $1`, [id])).q);
const PK1 = (await pend()).find(p => p.status === 'san_sang');
ok(PK1 && await pkQty(PK1.id) === 5, 'xác nhận đơn: phiếu chờ giao 5 máy (dịch vụ không vào phiếu)');
const dp = (uid, id, lines) => rpc(uid, 'deliver_partial($1, $2::jsonb)', [id, J(lines)]);
ok(/quyền/.test(await err(dp(S2, PK1.id, [{ product_id: P1, qty: 3 }])) || ''), 'nhân viên khác không giao được đơn của người khác');
ok(/từ 0 tới 5/.test(await err(dp(S1, PK1.id, [{ product_id: P1, qty: 6 }])) || ''), 'giao quá số cần giao bị chặn');
ok(/ít nhất 1 dòng/.test(await err(dp(S1, PK1.id, [{ product_id: P1, qty: 0 }])) || ''), 'giao 0 cái bị chặn');
ok(/không nằm trên phiếu/.test(await err(dp(S1, PK1.id, [{ product_id: SV, qty: 1 }])) || ''), 'mặt hàng ngoài phiếu bị chặn');
const r1 = await dp(S1, PK1.id, [{ product_id: P1, qty: 3 }]);
ok(r1.full === false && r1.lan === 1 && r1.back, 'giao lần 1: 3 máy, có phiếu phần còn lại', r1);
ok(await onhand() === 7, 'kho trừ đúng 3 máy (còn 7)', await onhand());
ok((await q1(`select status from public.orders where id = $1`, [so.id])).status === 'da_xac_nhan', 'đơn vẫn Đã xác nhận khi chưa giao đủ');
let ps = await pend();
ok(ps.find(p => p.id === PK1.id).status === 'hoan_tat' && await pkQty(PK1.id) === 3, 'phiếu lần 1 ghi sổ 3 máy');
ok(ps.filter(p => p.status === 'san_sang').length === 1 && await pkQty(r1.back) === 2, 'phiếu chờ lần sau: 2 máy');
ok(/Giao lần 1/.test(ps.find(p => p.id === PK1.id).note), 'phiếu lần 1 ghi chú "Giao lần 1"');
// Cân kho lại khi đơn còn Đã xác nhận (vd sửa đơn): không hoàn kho phần đã giao, phiếu chờ vẫn là phần còn lại
await svc(`select public.sync_doc_stock('order', $1)`, [so.id]);
ok(await onhand() === 7 && await pkQty(r1.back) === 2, 'cân kho lại: giữ phần đã giao, phiếu chờ vẫn 2');
await saveDoc(S1, 'order', { id: so.id, partner_id: KC, partner_name: 'Cty Cường', shipping_fee: 20000, discount: 0 },
  [{ product_id: P1, product_name: 'Máy bơm A', qty: 6, price: 100000 }, { product_id: SV, product_name: 'Lắp đặt', qty: 1, price: 50000 }]);
ok(await onhand() === 7 && await pkQty(r1.back) === 3, 'sửa đơn lên 6 máy: phiếu chờ thành 3 (6 - 3 đã giao)', await pkQty(r1.back));
await saveDoc(S1, 'order', { id: so.id, partner_id: KC, partner_name: 'Cty Cường', shipping_fee: 20000, discount: 0 },
  [{ product_id: P1, product_name: 'Máy bơm A', qty: 5, price: 100000 }, { product_id: SV, product_name: 'Lắp đặt', qty: 1, price: 50000 }]);
ok(await pkQty(r1.back) === 2, 'sửa lại 5 máy: phiếu chờ về 2');
const mess = await q1(`select count(*) n from public.messages where model = 'order' and res_id = $1 and body like 'Giao lần 1%'`, [so.id]);
ok(Number(mess.n) === 1, 'đơn ghi trao đổi "Giao lần 1"');
ok(Number((await q1(`select count(*) n from public.tg_live where topic = 'giao_hang'`)).n) >= 0, 'tin Hôm nay chủ đề Giao hàng không lỗi');

console.log('2. Đề nghị xuất hoá đơn');
const req = (uid, pk, note = '') => rpc(uid, 'request_invoice($1, $2)', [pk, note]);
ok(/chưa xuất kho/.test(await err(req(S1, r1.back)) || ''), 'phiếu chưa giao thì chưa đề nghị được');
ok(/quyền/.test(await err(req(S2, PK1.id)) || ''), 'nhân viên không phụ trách đơn không đề nghị được');
await db.query(`insert into public.tg_config (key, value) values ('group_work_chat_id', '-100777') on conflict (key) do update set value = excluded.value`);
const d1 = await req(S1, PK1.id, 'xuất gấp');
ok(d1.code === 'DN0001' && d1.status === 'cho_xuat', 'tạo đề nghị DN0001', d1.code);
ok(d1.tax_code === '0312 345 678' && d1.address === '12 Lê Lợi', 'lấy MST, địa chỉ khách');
// 3 máy × 100.000 + lắp đặt 50.000 + phí vận chuyển 20.000 (lần đầu) = 370.000; thuế 8% = 29.600
ok(Number(d1.amount_untaxed) === 370000 && Number(d1.vat_amount) === 29600 && Number(d1.total) === 399600, 'tiền lần 1 = 3 máy + dịch vụ + phí giao, thuế 8%', [d1.amount_untaxed, d1.vat_amount, d1.total]);
ok(d1.lines.length === 3 && d1.lines.every(l => Number(l.vat_rate) === 8), 'thuế suất lưu theo từng dòng');
ok(/đã có đề nghị/.test(await err(req(S1, PK1.id)) || ''), 'mỗi lần giao 1 đề nghị');
const ob = await q1(`select body, parse_mode from public.tg_outbox where dedupe_key = 'inv:' || $1 || ':new'`, [d1.id]);
ok(ob && /DN0001/.test(ob.body) && /399\.600/.test(ob.body) && ob.parse_mode === 'HTML', 'báo group Việc kèm số tiền', ob?.body);
ok(/permission denied/.test(await err(as(S1, `insert into public.invoice_requests (order_id) values ($1)`, [so.id])) || ''), 'không ghi thẳng bảng đề nghị');
ok(/permission denied/.test(await err(as(M, `update public.invoice_requests set total = 1`)) || ''), 'Quản lý cũng không sửa thẳng số tiền đề nghị');
ok((await as(S2, `select count(*) n from public.invoice_requests`))[0].n == 1, 'thành viên xem được đề nghị');
ok(!!(await err(anon(`select * from public.invoice_requests`))), 'chưa đăng nhập không xem được');

// Giao nốt 2 máy: giao đủ thì đơn sang Đang giao
const r2 = await dp(S1, r1.back, [{ product_id: P1, qty: 2 }]);
ok(r2.full === true && r2.lan === 2, 'giao lần 2 đủ', r2);
ok((await q1(`select status from public.orders where id = $1`, [so.id])).status === 'dang_giao' && await onhand() === 5, 'đơn sang Đang giao, kho còn 5');
const d2 = await req(S1, r1.back);
ok(d2.code === 'DN0002' && Number(d2.amount_untaxed) === 200000 && Number(d2.total) === 216000, 'lần 2 chỉ 2 máy (dịch vụ, phí giao đã vào lần 1)', [d2.amount_untaxed, d2.total]);
ok(/quyền/.test(await err(rpc(S2, 'cancel_invoice_request($1, $2)', [d2.id, 'x'])) || ''), 'người khác không huỷ được đề nghị');
await rpc(S1, 'cancel_invoice_request($1, $2)', [d2.id, 'sai MST']);
ok((await q1(`select status from public.invoice_requests where id = $1`, [d2.id])).status === 'huy', 'người đề nghị huỷ được khi chưa xuất');
const d3 = await req(S1, r1.back);
ok(d3.code === 'DN0003', 'huỷ rồi đề nghị lại được');

console.log('3. Hoá đơn điện tử');
const match = p => srpc('einvoice_match($1::jsonb)', [J(p)]);
let m = await match({ tax_code: '0312345678', untaxed: 370000, vat: 29600, total: 399600, inv_no: '123' });
ok(m.ok && m.code === 'DN0001' && m.warn.length === 0, 'khớp theo MST + tiền hàng', m);
m = await match({ tax_code: '0312345678', total: 216000 });
ok(m.ok && m.code === 'DN0003', 'khớp theo MST + tổng tiền', m);
m = await match({ tax_code: '0999999999', untaxed: 370000 });
ok(!m.ok && /Không tìm thấy/.test(m.reason), 'sai MST thì không tự khớp');
m = await match({ code: 'dn0001', tax_code: '0999999999', untaxed: 371000 });
ok(m.ok && m.code === 'DN0001' && m.warn.length === 2, 'ghi chú mã đề nghị thì khớp, kèm cảnh báo lệch MST và tiền', m.warn);
ok(!!(await err(rpc(S1, 'einvoice_match($1::jsonb)', [J({ code: 'DN0001' })]))), 'người dùng app không gọi hàm khớp của bot');
// Bot: người gửi file là Quản lý đã liên kết (chat 999); An liên kết chat 333
await db.query(`insert into public.tg_links (profile_id, chat_id) values ($1, 999), ($2, 333)`, [M, S2]);
const att = (who, id, p) => who === 'svc' ? srpc('invoice_attach($1, $2::jsonb)', [id, J({ actor_chat: 999, ...p })]) : rpc(who, 'invoice_attach($1, $2::jsonb)', [id, J(p)]);
const bot = (chatId, id, p) => srpc('invoice_attach($1, $2::jsonb)', [id, J({ actor_chat: chatId, ...p })]);
ok(/chưa liên kết/.test(await err(bot(555, d1.id, { inv_no: '1' })) || ''), 'bot: người gửi chưa liên kết thì không gắn được');
ok(/người gửi/.test(await err(srpc('invoice_attach($1, $2::jsonb)', [d1.id, J({ inv_no: '1' })])) || ''), 'bot: thiếu người gửi thì từ chối');
ok(/không hợp lệ/.test(await err(att('svc', d1.id, { xml_path: '999/x.xml' })) || ''), 'file ngoài thư mục đề nghị bị chặn');
const a1 = await att('svc', d1.id, { inv_no: '123', inv_series: '1C26TNT', inv_date: '2026-12-05', tax_code: '0312345678', untaxed: 370000, vat: 29600, total: 399600, xml_path: d1.id + '/hd-123.xml', via: 'bot' });
ok(a1.status === 'da_xuat' && a1.inv_no === '123' && a1.xml_path === d1.id + '/hd-123.xml', 'bot gắn HĐĐT: đề nghị sang Đã xuất', a1.status);
m = await match({ inv_no: '123', tax_code: '0312345678' });
ok(m.ok && m.code === 'DN0001', 'PDF gửi sau khớp theo số hoá đơn đã gắn');
const a2 = await att('svc', d1.id, { pdf_path: d1.id + '/hd-123.pdf', via: 'bot' });
ok(a2.pdf_path === d1.id + '/hd-123.pdf' && a2.xml_path === d1.id + '/hd-123.xml', 'gắn thêm PDF giữ nguyên XML');
ok(!!(await q1(`select 1 x from public.tg_outbox where dedupe_key = 'inv:' || $1 || ':done'`, [d1.id])), 'báo group Việc đã có hoá đơn');
ok(/chỉ Quản lý/.test(await err(att(S1, d1.id, { inv_no: '999' })) || ''), 'nhân viên không sửa số HĐ đã gắn');
ok(/chỉ Quản lý/.test(await err(bot(333, d1.id, { xml_path: d1.id + '/gia.xml' })) || ''), 'bot: nhân viên không thay file XML của hoá đơn đã xuất');
ok(/chỉ Quản lý/.test(await err(bot(333, d1.id, { inv_no: '777' })) || ''), 'bot: nhân viên không đổi số hoá đơn đã xuất');
const a4 = await bot(999, d1.id, { inv_no: '123', total: 399600 });
ok(a4.inv_no === '123', 'bot: Quản lý cập nhật được');
const a3 = await att(S1, d3.id, { inv_no: '124', pdf_path: d3.id + '/hd-124.pdf', via: 'app' });
ok(a3.status === 'da_xuat' && a3.attached_via === 'app', 'tải HĐĐT lên trong app');
ok(Number((await q1(`select count(*) n from public.messages where model = 'order' and res_id = $1 and body like 'Đã nhận hoá đơn%'`, [so.id])).n) === 2, 'đơn ghi trao đổi khi nhận hoá đơn');
const bk = await q1(`select public from storage.buckets where id = 'hddt'`);
ok(bk && bk.public === false, 'kho file hddt riêng tư');

console.log('4. Khác');
const snap = await rpc(S2, 'app_snapshot()', []);
ok(Array.isArray(snap.invoice_requests) && snap.invoice_requests.length === 3, 'app_snapshot có đề nghị xuất hoá đơn');
await as(M, `update public.agents set pricelist_id = null where false`);
ok(!!(await q1(`select 1 x from information_schema.columns where table_name = 'agents' and column_name = 'pricelist_id'`)), 'cộng tác viên có bảng giá giao');
// Huỷ đơn sau khi đã giao: hoàn đủ kho
const so2 = await saveDoc(S1, 'order', { partner_id: KC, partner_name: 'Cty Cường' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 4, price: 100000 }]);
await setSt(S1, 'order', so2.id, 'da_xac_nhan');
const pk2 = (await db.query(`select id from public.pickings where src_type = 'order' and src_id = $1 and status = 'san_sang'`, [so2.id])).rows[0].id;
await dp(S1, pk2, [{ product_id: P1, qty: 1 }]);
ok(await onhand() === 4, 'đơn 2 giao 1 máy (kho còn 4)');
await setSt(S1, 'order', so2.id, 'huy');
ok(await onhand() === 5, 'huỷ đơn đã giao 1 phần: hoàn lại đúng 1 máy', await onhand());
ok((await db.query(`select 1 from public.pickings where src_type = 'order' and src_id = $1 and status = 'san_sang'`, [so2.id])).rows.length === 0, 'huỷ đơn: không còn phiếu chờ');
// Đơn mua vẫn như cũ
const pu2 = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 2, price: 50000 }]);
await setSt(M, 'purchase', pu2.id, 'da_dat'); await setSt(M, 'purchase', pu2.id, 'da_nhan');
ok(await onhand() === 7, 'đơn mua nhận hàng như cũ');

// Giá trên đơn đã gồm thuế: tách ngược, tổng giữ đúng số trên đơn
await db.query(`insert into public.app_settings (key, value) values ('price_incl_vat', 'true') on conflict (key) do update set value = excluded.value`);
const so3 = await saveDoc(S1, 'order', { partner_id: KC, partner_name: 'Cty Cường' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 108000 }]);
await setSt(S1, 'order', so3.id, 'da_xac_nhan');
const pk3 = (await db.query(`select id from public.pickings where src_type = 'order' and src_id = $1 and status = 'san_sang'`, [so3.id])).rows[0].id;
await dp(S1, pk3, [{ product_id: P1, qty: 1 }]);
const pk3d = (await db.query(`select id from public.pickings where src_type = 'order' and src_id = $1 and status = 'hoan_tat'`, [so3.id])).rows[0].id;
const d5 = await req(S1, pk3d);
ok(Number(d5.amount_untaxed) === 100000 && Number(d5.vat_amount) === 8000 && Number(d5.total) === 108000 && Number(d5.lines[0].price) === 100000,
  'giá đã gồm thuế: 108.000 tách thành 100.000 + thuế 8.000', [d5.amount_untaxed, d5.vat_amount, d5.total]);

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
