// Chạy thử Mini App tạo đơn tại máy: nạp 01 + 02 + 03 + 04 vào PGlite, chạy đúng file telegram-app/index.ts trong Node,
// ký initData như Telegram rồi gọi boot / quote / order. Chạy từ tests/sql: node ../../brainstorm/miniapp/kich-ban-app.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { BOOT } from './harness.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../supabase', import.meta.url));
const SQL04 = process.env.SQL04 || root + '/04-telegram-app.sql';
const FN = process.env.FN || root + '/functions/telegram-app/index.ts';
const db = new PGlite();
await db.exec(BOOT);
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql']) await db.exec(readFileSync(root + '/' + f, 'utf8'));
await db.exec(readFileSync(SQL04, 'utf8'));

let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };

globalThis.__fakeCreateClient = () => ({
  rpc: async (fn, args) => {
    const keys = Object.keys(args);
    const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    try {
      const rows = await db.transaction(async tx => { await tx.exec('set local role service_role'); return (await tx.query(sql, keys.map(k => args[k]))).rows; });
      return { data: rows[0]?.r ?? null, error: null };
    } catch (e) { return { data: null, error: { message: e.message } }; }
  },
});
registerHooks({ resolve(spec, ctx, next) {
  if (spec.startsWith('npm:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient = (...a) => globalThis.__fakeCreateClient(...a);', shortCircuit: true };
  return next(spec, ctx);
} });
const TOKEN = '123:TEST';
let handler;
globalThis.Deno = { env: { get: k => ({ TELEGRAM_BOT_TOKEN: TOKEN, SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x' })[k] }, serve: h => { handler = h; } };
console.error = () => {};
await import(pathToFileURL(FN).href);
ok(typeof handler === 'function', 'telegram-app/index.ts nạp được, đăng ký Deno.serve');

// Ký initData đúng cách Telegram làm
function initData(userId, { age = 0, token = TOKEN } = {}) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000) - age), query_id: 'AAE', user: JSON.stringify({ id: userId, first_name: 'X' }) });
  const check = [...p.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}
const call = async (body, origin = 'https://127.0.0.1:8443') => {
  const r = await handler(new Request('https://demo.supabase.co/functions/v1/telegram-app', { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json(), cors: r.headers.get('access-control-allow-origin') };
};

// ---------- Dữ liệu nền ----------
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái lớn']]) await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
await db.exec(`update public.profiles set active = true;`);
const as = (u, sql, params = []) => db.transaction(async tx => { await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${u}', true);`); return (await tx.query(sql, params)).rows; });
const rpc = async (u, fn, args) => (await as(u, `select public.${fn} as r`, args))[0].r;
const J = x => JSON.stringify(x);
const P1 = (await as(M, `insert into public.products (sku, name, unit, price) values ('BT-50','Bơm tăng áp 50W','cái',1850000) returning id`))[0].id;
const P2 = (await as(M, `insert into public.products (sku, name, unit, price) values ('LO-20','Lõi lọc','cái',120000) returning id`))[0].id;
const K = (await as(M, `insert into public.customers (name, province) values ('An Lộc Phát','Cần Thơ') returning id`))[0].id;
const SUP = (await as(M, `insert into public.suppliers (name) values ('YMS') returning id`))[0].id;
const pu = await rpc(M, 'save_doc($1, $2::jsonb, $3::jsonb)', ['purchase', J({ partner_id: SUP, partner_name: 'YMS' }), J([{ product_id: P1, product_name: 'Bơm', qty: 20, price: 1200000 }, { product_id: P2, product_name: 'Lõi', qty: 100, price: 70000 }])]);
await rpc(M, 'set_doc_status($1, $2, $3)', ['purchase', pu.id, 'da_dat']); await rpc(M, 'set_doc_status($1, $2, $3)', ['purchase', pu.id, 'da_nhan']);
const CM = 999, C1 = 111, GROUP = -100777, STRANGER = 555;
await db.exec(`insert into public.tg_links (profile_id, chat_id) values ('${M}', ${CM}), ('${S1}', ${C1});
               insert into public.tg_config (key, value) values ('group_chat_id', '${GROUP}') on conflict (key) do update set value = excluded.value;`);

console.log('1. Bảo vệ');
ok((await call({ action: 'boot', initData: 'user=%7B%22id%22%3A111%7D&auth_date=1&hash=abc' })).status === 401, 'initData giả: 401');
ok((await call({ action: 'boot', initData: initData(C1, { token: '999:KHAC' }) })).status === 401, 'ký bằng token bot khác: 401');
ok((await call({ action: 'boot', initData: initData(C1, { age: 25 * 3600 }) })).status === 401, 'initData quá 24 giờ: 401');
ok((await call({ action: 'boot', initData: initData(STRANGER) })).status === 403, 'người chưa liên kết: 403');
ok((await call({ action: 'xoa_het', initData: initData(C1) })).status === 400, 'thao tác lạ: 400');
const opt = await handler(new Request('https://demo.supabase.co/functions/v1/telegram-app', { method: 'OPTIONS', headers: { origin: 'https://127.0.0.1:8443' } }));
ok(opt.status === 204 && opt.headers.get('access-control-allow-origin') === 'https://127.0.0.1:8443', 'preflight CORS cho trang thử');
ok((await call({ action: 'boot', initData: initData(C1) }, 'https://evil.example')).cors !== 'https://evil.example', 'không mở CORS cho origin lạ');

console.log('2. Mở biểu mẫu');
let r = await call({ action: 'boot', initData: initData(C1) });
ok(r.status === 200 && r.body.who.name === 'Thái lớn' && r.body.customers.length === 1 && r.body.products.length === 2, 'boot: người dùng, khách, hàng', r.body);
ok(Number(r.body.products.find(p => p.sku === 'BT-50').onhand) === 20, 'boot: tồn kho đúng');

console.log('3. Báo giá theo bảng giá');
await db.exec(`insert into public.pricelists (name, active, is_default) values ('Đại lý', true, true);
  insert into public.pricelist_items (pricelist_id, apply, product_id, compute, value, min_qty) values ((select id from public.pricelists limit 1), 'product', ${P1}, 'pct', 5, 1);`);
r = await call({ action: 'quote', initData: initData(C1), customer: K, items: [{ product_id: P1, qty: 6 }, { product_id: P2, qty: 10 }] });
ok(Number(r.body.find(x => x.product_id === P1).rule_pct) === 5 && Number(r.body.find(x => x.product_id === P2).rule_pct) === 0, 'quote: bơm 5% theo bảng giá, lõi 0%', r.body);

console.log('4. Chốt đơn trong chính sách');
r = await call({ action: 'order', initData: initData(C1), customer: K, confirm: true, note: 'Giao sáng mai', items: [{ product_id: P1, qty: 6, discount: 5 }, { product_id: P2, qty: 10, discount: 0, price: 1 }] });
ok(r.status === 200 && r.body.status === 'da_xac_nhan' && /^DH/.test(r.body.code), 'đơn chốt luôn, có mã', r.body);
ok(r.body.items.find(i => i.sku === 'LO-20').price == 120000, 'giá gửi từ máy khách bị bỏ, dùng giá niêm yết');
ok(Number(r.body.total) === 6 * 1850000 * 0.95 + 10 * 120000, 'tổng tiền đúng', r.body.total);
const o1 = (await db.query(`select salesperson_id, created_by, note from public.orders where code = $1`, [r.body.code])).rows[0];
ok(o1.created_by === S1 && o1.salesperson_id === S1, 'đơn ghi đúng người tạo là Sales đã liên kết');
ok(/Tạo từ Telegram/.test(o1.note), 'ghi chú đánh dấu nguồn Telegram');
let ob = (await db.query(`select chat_id, body from public.tg_outbox where chat_id = ${GROUP}`)).rows;
ok(ob.length === 1 && /đã chốt/.test(ob[0].body) && /Giá trị: 11\.745\.000 đ/.test(ob[0].body), 'nhóm bảng tin nhận "đã chốt" kèm giá trị đơn', ob);

console.log('5. Vượt hạn mức chiết khấu: chờ duyệt');
r = await call({ action: 'order', initData: initData(C1), customer: K, confirm: true, items: [{ product_id: P1, qty: 2, discount: 30 }] });
ok(r.status === 200 && r.body.approval === 'can_duyet' && r.body.status === 'moi', 'đơn chờ duyệt, chưa chốt', r.body);
ob = (await db.query(`select chat_id, body, reply_markup from public.tg_outbox where chat_id = ${CM}`)).rows;
ok(ob.length === 1 && /chờ duyệt giá/.test(ob[0].body) && ob[0].body.includes(r.body.code) && ob[0].reply_markup?.inline_keyboard?.[0]?.length === 2, 'Quản lý nhận tin duyệt kèm 2 nút', ob);
ok((await db.query(`select count(*)::int n from public.tg_outbox where chat_id = ${GROUP}`)).rows[0].n === 1, 'nhóm chưa được báo đơn chờ duyệt');

console.log('6. Dữ liệu xấu');
r = await call({ action: 'order', initData: initData(C1), customer: K, confirm: true, items: [] });
ok(r.status === 400 && /ít nhất 1 dòng/.test(r.body.error), 'đơn rỗng: báo lỗi');
r = await call({ action: 'order', initData: initData(C1), customer: 987654, confirm: true, items: [{ product_id: P1, qty: 1 }] });
ok(r.status === 400 && /khách/.test(r.body.error), 'khách không tồn tại: báo lỗi');
r = await call({ action: 'order', initData: initData(C1), customer: K, confirm: true, items: [{ product_id: P1, qty: 1, discount: -50 }] });
ok(r.status === 200 && Number(r.body.items[0].discount) === 0, 'chiết khấu âm bị kẹp về 0');
r = await call({ action: 'order', initData: initData(STRANGER), customer: K, confirm: true, items: [{ product_id: P1, qty: 1 }] });
ok(r.status === 400 || r.status === 403, 'người chưa liên kết không tạo được đơn', r);
ok((await db.query(`select count(*)::int n from public.orders`)).rows[0].n === 3, 'chỉ 3 đơn hợp lệ được ghi');
const leaked = (await db.query(`select current_setting('request.jwt.claim.sub', true) s`)).rows[0].s;
ok(!leaked, 'không rò vai người dùng ra ngoài giao dịch');

console.log('7. Quyền gọi trực tiếp');
let denied = false; try { await as(S1, `select public.tg_app_order(${C1}, ${K}, '[]'::jsonb, '', true)`); } catch { denied = true; }
ok(denied, 'người dùng đăng nhập app không gọi thẳng tg_app_order được');


console.log('8. Bản 8.5: tra đơn, thu tiền, giao hàng, tồn kho, doanh số (nạp thêm 05, 06, 07)');
for (const f of ['05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql', '07-telegram-thao-tac.sql']) await db.exec(readFileSync(root + '/' + f, 'utf8'));
const D1 = (await db.query(`select id, code from public.orders where status = 'da_xac_nhan' order by id limit 1`)).rows[0];
r = await call({ action: 'orders', initData: initData(C1), q: 'an loc', filter: 'all', period: 'all' });
ok(r.status === 200 && Array.isArray(r.body) && r.body.some(o => o.code === D1.code), 'tra đơn theo tên khách không dấu', r.body);
r = await call({ action: 'orders', initData: initData(C1), q: 'bom tang ap' });
ok(r.status === 200 && r.body.length >= 1, 'tra đơn theo tên hàng', r.body);
r = await call({ action: 'orders', initData: initData(C1), filter: 'ship', mine: true });
ok(r.status === 200 && r.body.some(o => o.code === D1.code && o.ship_id), 'lọc đơn chờ giao của tôi có phiếu giao', r.body);
const G = await call({ action: 'order_get', initData: initData(C1), id: D1.id });
ok(G.status === 200 && G.body.can_pay && G.body.can_ship && G.body.ship?.lines?.length === 2, 'chi tiết đơn: được thu, được giao, 2 dòng giao', G.body);
r = await call({ action: 'pay', initData: initData(C1), id: D1.id, amount: Number(G.body.left) + 1, method: 'tien_mat' });
ok(r.status === 400, 'thu vượt số còn lại: báo lỗi', r.body);
r = await call({ action: 'pay', initData: initData(C1), id: D1.id, amount: 1000000, method: 'tien_mat', note: 'cọc' });
ok(r.status === 200 && /^PT/.test(r.body.code) && Number(r.body.left) === Number(G.body.left) - 1000000, 'thu 1 triệu: có mã phiếu thu, còn lại đúng', r.body);
r = await call({ action: 'pay', initData: initData(CM), id: D1.id, amount: 1, method: 'tien_mat' });
ok(r.status === 200, 'quản lý thu được đơn của nhân viên', r.body);
const lines = G.body.ship.lines.map(l => ({ product_id: l.product_id, qty: l.product_id === P1 ? 2 : Number(l.qty) }));
r = await call({ action: 'ship', initData: initData(C1), picking: G.body.ship.id, lines });
ok(r.status === 200 && r.body.order_code === D1.code && r.body.back_code, 'giao 1 phần: còn phiếu giao sau', r.body);
r = await call({ action: 'stock', initData: initData(C1), q: 'bom', filter: 'all' });
ok(r.status === 200 && r.body.length === 1 && r.body[0].cost === undefined, 'tồn kho theo tên, không lộ giá vốn', r.body);
r = await call({ action: 'sales', initData: initData(C1), period: 'month', scope: 'all' });
ok(r.status === 200 && r.body.scope === 'me', 'nhân viên xin toàn công ty: chỉ trả số của mình', r.body);
r = await call({ action: 'sales', initData: initData(CM), period: 'month', scope: 'all' });
ok(r.status === 200 && r.body.scope === 'all' && Number(r.body.collected) >= 1000001, 'quản lý xem toàn công ty, có tiền đã thu', r.body);
r = await call({ action: 'received', initData: initData(C1), id: D1.id });
ok(r.status === 400 || r.body?.status === 'hoan_tat' || r.status === 200, 'khách đã nhận: không lỗi máy chủ', r.body);
ok(!(await db.query(`select current_setting('request.jwt.claim.sub', true) s`)).rows[0].s, 'không rò vai người dùng sau thu/giao');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
