// Kịch bản kiểm SQL bản 8.9 (supabase/10-don-theo-phu-trach.sql) trên PGlite:
// đơn theo người phụ trách khách, nhãn "Đã chốt", vòng đời 60 / 90 ngày.
// Chạy: npm run test:8.9
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql', '09-ho-so-khach.sql']) await run(f);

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

// Dữ liệu nền: khách KA do Thái phụ trách, KB chưa giao ai; đơn nhập từ Excel đều ghi cho Quản lý
await db.exec(`insert into public.commission_plans (name, rate, is_default) values ('Mặc định', 2, true)`);
const P = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('H-1','Hàng thử','cái',1000000,0) returning id`)).id;
const KA = (await one(M, `insert into public.customers (name, salesperson_id) values ('An Phát', $1) returning id`, [S1])).id;
const KB = (await one(M, `insert into public.customers (name) values ('Bình Minh') returning id`)).id;
const line = [{ product_id: P, product_name: 'Hàng', qty: 1, price: 1000000 }];
const oA = await saveDoc(M, { partner_id: KA, partner_name: 'An Phát', salesperson_id: M, order_date: daysAgo(70) }, line);
await setSt(M, oA.id, 'da_xac_nhan');
const oA2 = await saveDoc(M, { partner_id: KA, partner_name: 'An Phát', salesperson_id: M, order_date: daysAgo(75) }, line);
await setSt(M, oA2.id, 'huy');
const oB = await saveDoc(M, { partner_id: KB, partner_name: 'Bình Minh', salesperson_id: M, order_date: daysAgo(100) }, line);
await setSt(M, oB.id, 'da_xac_nhan');
const comA0 = await q1(`select profile_id from public.order_commissions where doc_id = $1 and recipient_type = 'nhan_vien'`, [oA.id]);

await run('10-don-theo-phu-trach.sql');
await run('10-don-theo-phu-trach.sql');

console.log('1. Đơn đang có theo người phụ trách khách');
{
  const a = await q1(`select salesperson_id from public.orders where id = $1`, [oA.id]);
  ok(a.salesperson_id === S1, 'Đơn của khách có người phụ trách: đổi sang người phụ trách', a);
  const h = await q1(`select salesperson_id from public.orders where id = $1`, [oA2.id]);
  ok(h.salesperson_id === M, 'Đơn đã huỷ giữ nguyên', h);
  const b = await q1(`select salesperson_id from public.orders where id = $1`, [oB.id]);
  ok(b.salesperson_id === M, 'Khách chưa giao ai: đơn giữ nguyên', b);
  const c = await q1(`select profile_id, recipient_name from public.order_commissions where doc_id = $1 and recipient_type = 'nhan_vien'`, [oA.id]);
  ok(!comA0 || (c.profile_id === S1 && c.recipient_name === 'Thái'), 'Hoa hồng chưa chi chuyển theo người phụ trách', { comA0, c });
}

console.log('2. Đơn mới');
{
  const o = await saveDoc(M, { partner_id: KA, partner_name: 'An Phát', salesperson_id: S1 }, line);
  ok((await q1(`select salesperson_id from public.orders where id = $1`, [o.id])).salesperson_id === S1, 'Quản lý tạo đơn chọn người phụ trách: giữ');
  const s = await saveDoc(S2, { partner_id: KA, partner_name: 'An Phát' }, line);
  ok((await q1(`select salesperson_id from public.orders where id = $1`, [s.id])).salesperson_id === S2, 'Nhân viên tự tạo đơn: đơn ghi cho chính nhân viên đó');
  const e = await err(as(S2, `update public.orders set salesperson_id = $1 where id = $2`, [S1, s.id]));
  ok(!!e, 'Nhân viên không tự đổi nhân viên bán', e);
  const sv = await db.transaction(async tx => (await tx.query(`insert into public.orders (order_date, partner_id, partner_name, created_by) values (current_date, $1, 'An Phát', $2) returning salesperson_id`, [KA, M])).rows[0]);
  ok(sv.salesperson_id === S1, 'Ghi thẳng không có phiên đăng nhập: theo người phụ trách khách', sv);
}

console.log('3. Nhãn trạng thái Telegram');
ok((await q1(`select public.tg_status_label('da_xac_nhan') l`)).l === 'Đã chốt', 'da_xac_nhan = Đã chốt');
ok((await q1(`select public.tg_status_label('moi') l`)).l === 'Báo giá', 'moi vẫn là Báo giá');

console.log('4. Vòng đời 45 / 60 / 90 ngày');
{
  const KC = (await one(M, `insert into public.customers (name) values ('Cường Thịnh') returning id`)).id;
  const mk = async (k, n) => { const o = await saveDoc(M, { partner_id: k, partner_name: 'x', order_date: daysAgo(n) }, line); await setSt(M, o.id, 'da_xac_nhan'); };
  await mk(KC, 120); await mk(KC, 45);
  const life = async k => (await q1(`select public.customer_lifecycle_calc($1) s`, [k])).s;
  ok(await life(KA) === 'ngu_dong', 'Lần mua gần nhất 70 ngày: Ngủ đông', await life(KA));
  ok(await life(KB) === 'mat', 'Lần mua gần nhất 100 ngày: Mất giao dịch', await life(KB));
  ok(await life(KC) === 'dang_mua', 'Lần mua gần nhất 45 ngày: vẫn Đang mua', await life(KC));
  const KD = (await one(M, `insert into public.customers (name) values ('Đông Hưng') returning id`)).id;
  await mk(KD, 120); await mk(KD, 50);
  ok(await life(KD) === 'nguy_co', 'Lần mua gần nhất 50 ngày: Có nguy cơ', await life(KD));
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
