// Kịch bản kiểm SQL bản 8.5 (supabase/07-telegram-thao-tac.sql) trên PGlite:
// tra đơn nhiều điều kiện, chi tiết đơn, thu tiền, giao hàng, khách đã nhận, tồn kho có lọc, doanh số theo kỳ.
// Chạy: npm run test:8.5
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
// 07 chạy 2 lần: chạy lại nhiều lần được
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '07-telegram-thao-tac.sql'])
  await db.exec(readFileSync(dir + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái'], [S2, 'nv2@x.vn', 'An']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true;`);
const CM = 999, C1 = 111, C2 = 222, STRANGER = 555;
await db.exec(`insert into public.tg_links (profile_id, chat_id) values ('${M}', ${CM}), ('${S1}', ${C1}), ('${S2}', ${C2});`);

const as = (uid, sql, params = []) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`);
  return (await tx.query(sql, params)).rows;
});
const svc = (sql, params = []) => db.transaction(async tx => { await tx.exec(`set local role service_role;`); return (await tx.query(sql, params)).rows; });
const err = async p => { try { await p; return null; } catch (e) { return e.message; } };
const one = async (uid, sql, p) => (await as(uid, sql, p))[0];
const rpc = (uid, fn, args) => one(uid, `select public.${fn} as r`, args).then(x => x.r);
const srpc = (fn, args) => svc(`select public.${fn} as r`, args).then(x => x[0].r);
const J = x => JSON.stringify(x);
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const saveDoc = (uid, t, head, items) => rpc(uid, 'save_doc($1, $2::jsonb, $3::jsonb)', [t, J(head), J(items)]);
const setSt = (uid, t, id, s) => rpc(uid, 'set_doc_status($1, $2, $3)', [t, id, s]);

// Dữ liệu nền
const P1 = (await one(M, `insert into public.products (sku, name, unit, price, cost, min_qty) values ('YMS-155G2','Dụng cụ đo cân bằng laser','cái',1000000,0,3) returning id`)).id;
const P2 = (await one(M, `insert into public.products (sku, name, unit, price, cost, min_qty) values ('KB-01','Máy khoan bê tông','cái',2000000,0,2) returning id`)).id;
const P3 = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('PIN-4A','Pin sạc 4Ah','cục',500000,0) returning id`)).id;
const KA = (await one(M, `insert into public.customers (name, province, phone) values ('An Lộc Phát','Cần Thơ','0909 123 456') returning id`)).id;
const KB = (await one(M, `insert into public.customers (name, province, phone) values ('Đức Bang','Đồng Tháp','0912000111') returning id`)).id;
const SUP = (await one(M, `insert into public.suppliers (name) values ('YMS') returning id`)).id;
const pu = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'YMS' },
  [{ product_id: P1, product_name: 'Dụng cụ đo', qty: 10, price: 600000 }, { product_id: P2, product_name: 'Máy khoan', qty: 2, price: 1200000 }]);
await setSt(M, 'purchase', pu.id, 'da_dat'); await setSt(M, 'purchase', pu.id, 'da_nhan');

// Đơn của Thái (S1) cho An Lộc Phát: 4 máy đo + 1 khoan, đã chốt → chờ giao
const o1 = await saveDoc(S1, 'order', { partner_id: KA, partner_name: 'An Lộc Phát', discount: 0 },
  [{ product_id: P1, product_name: 'Dụng cụ đo cân bằng laser', qty: 4, price: 1000000 }, { product_id: P2, product_name: 'Máy khoan bê tông', qty: 1, price: 2000000 }]);
await setSt(S1, 'order', o1.id, 'da_xac_nhan');
// Báo giá của An (S2) cho Đức Bang
const o2 = await saveDoc(S2, 'order', { partner_id: KB, partner_name: 'Đức Bang', discount: 0 }, [{ product_id: P3, product_name: 'Pin sạc 4Ah', qty: 2, price: 500000 }]);
const T1 = Number((await q1(`select total from public.orders where id = $1`, [o1.id])).total);

console.log('1. Tiện ích');
ok((await q1(`select public.vn_fold('Đức Bang - Đồng Tháp ẤP') v`)).v === 'duc bang - dong thap ap', 'bỏ dấu tiếng Việt, cả chữ hoa');
ok((await svc(`select * from public.tg_period('last_month')`))[0].label.startsWith('Tháng '), 'kỳ tháng trước có nhãn');
ok((await svc(`select * from public.tg_period('all')`))[0].d_from === null, 'mọi thời gian: không giới hạn');

console.log('2. Tra đơn');
const find = (chat, q = '', f = 'all', p = 'all', mine = false) => srpc('tg_app_orders($1, $2, $3, $4, $5)', [chat, q, f, p, mine]);
ok(/Chưa liên kết/.test(await err(find(STRANGER)) || ''), 'chưa liên kết thì không tra được');
ok((await find(C1, 'an loc')).map(x => x.id).includes(o1.id), 'tìm theo tên khách không dấu');
ok((await find(C1, '0909123')).length === 0 && (await find(C1, '0909 123')).length === 1, 'tìm theo SĐT (giữ đúng cách ghi)');
ok((await find(C1, 'can tho'))[0]?.id === o1.id, 'tìm theo tỉnh');
ok((await find(C1, 'pin sac'))[0]?.id === o2.id, 'tìm theo tên hàng trong đơn');
ok((await find(C1, o1.code.toLowerCase()))[0]?.id === o1.id, 'tìm theo mã đơn, chữ thường');
ok((await find(C1, '', 'quote')).every(x => x.status === 'moi') && (await find(C1, '', 'quote')).length === 1, 'lọc báo giá');
const ship = await find(C1, '', 'ship');
ok(ship.length === 1 && ship[0].id === o1.id && ship[0].ship_id, 'lọc chờ giao: có phiếu chờ');
ok((await find(C1, '', 'debt')).length === 1 && Number((await find(C1, '', 'debt'))[0].left) === T1, 'lọc còn nợ: đúng số còn phải thu', T1);
ok((await find(C2, '', 'all', 'all', true)).every(x => x.id === o2.id), 'chỉ đơn của tôi');
ok((await find(C1, '', 'all', 'today')).length === 2 && (await find(C1, '', 'all', 'last_month')).length === 0, 'lọc theo kỳ');
ok((await find(C1)).find(x => x.id === o1.id).mine === true && (await find(C1)).find(x => x.id === o2.id).mine === false, 'đánh dấu đơn của mình');

console.log('3. Chi tiết đơn');
const get = (chat, id) => srpc('tg_app_order_get($1, $2)', [chat, id]);
const g1 = await get(C1, o1.id);
ok(g1.items.length === 2 && g1.ship && g1.ship.lines.length === 2, 'có dòng hàng và phiếu chờ giao');
ok(g1.ship.lines.find(l => l.product_id === P1).qty == 4 && g1.ship.lines.find(l => l.product_id === P1).onhand == 10, 'phiếu chờ: 4 máy đo, tồn 10');
ok(g1.can_pay && g1.can_ship && !g1.can_receive, 'người bán: được thu, được giao');
const g1b = await get(C2, o1.id);
ok(!g1b.can_pay && !g1b.can_ship, 'nhân viên khác: không thu, không giao đơn người khác');
ok((await get(CM, o1.id)).can_pay && (await get(CM, o1.id)).can_ship, 'Quản lý: thu và giao mọi đơn');
ok(!(await get(C2, o2.id)).can_pay, 'báo giá chưa thu được');

console.log('4. Thu tiền');
const pay = (chat, id, amt, m = 'tien_mat', note = '') => srpc('tg_app_pay($1, $2, $3, $4, $5)', [chat, id, amt, m, note]);
ok(/của người khác/.test(await err(pay(C2, o1.id, 1000)) || ''), 'nhân viên khác thu đơn người khác bị chặn');
ok(/chưa chốt/.test(await err(pay(C2, o2.id, 1000)) || ''), 'báo giá thu tiền bị chặn');
ok(/lớn hơn 0/.test(await err(pay(C1, o1.id, 0)) || ''), 'thu 0 đồng bị chặn');
ok(/lớn hơn số còn nợ/.test(await err(pay(C1, o1.id, T1 + 1000)) || ''), 'thu quá số còn nợ bị chặn');
const p1 = await pay(C1, o1.id, 2000000, 'tien_mat', 'khách đưa tiền mặt');
ok(/^PT\d+/.test(p1.code) && Number(p1.left) === T1 - 2000000, 'thu 2 triệu: có số phiếu, còn nợ đúng', p1);
const prow = await q1(`select * from public.payments where code = $1`, [p1.code]);
ok(prow.created_by === S1 && prow.order_id === o1.id && prow.customer_id === KA && prow.category === 'ban_hang' && prow.method === 'tien_mat', 'phiếu thu gắn đúng đơn, khách, người thu');
ok(/thu qua Telegram/.test(prow.note), 'ghi chú phiếu ghi nguồn Telegram');
ok(Number((await q1(`select count(*) n from public.messages where res_id = $1 and body like 'Thu %Telegram%'`, [o1.id])).n) === 1, 'đơn ghi trao đổi khoản thu');
ok((await q1(`select current_setting('request.jwt.claim.sub', true) s`)).s !== S1, 'không để sót vai người dùng sau khi thu');
const p2 = await pay(CM, o1.id, T1 - 2000000, 'chuyen_khoan');
ok(Number(p2.left) === 0, 'Quản lý thu nốt: hết nợ');
ok(/đã thu đủ/.test(await err(pay(CM, o1.id, 1000)) || ''), 'đã thu đủ thì không thu thêm');
ok((await find(C1, '', 'debt')).length === 0, 'hết nợ: không còn trong lọc còn nợ');

console.log('5. Giao hàng');
const shipF = (chat, pk, lines) => srpc('tg_app_ship($1, $2, $3::jsonb)', [chat, pk, J(lines)]);
const PK = g1.ship.id;
ok(/quyền/.test(await err(shipF(C2, PK, [{ product_id: P1, qty: 1 }])) || ''), 'nhân viên khác giao đơn người khác bị chặn');
ok(/từ 0 tới 4/.test(await err(shipF(C1, PK, [{ product_id: P1, qty: 5 }])) || ''), 'giao quá số trên phiếu bị chặn');
const s1 = await shipF(C1, PK, [{ product_id: P1, qty: 3 }, { product_id: P2, qty: 1 }]);
ok(s1.full === false && s1.back_code && s1.order_code === o1.code, 'giao 1 phần: có phiếu phần còn lại', s1);
ok(Number((await q1(`select public.onhand($1) q`, [P1])).q) === 7, 'kho trừ 3 máy đo');
const g2 = await get(C1, o1.id);
ok(g2.ship && g2.ship.lines.length === 1 && g2.ship.lines[0].qty == 1, 'còn chờ giao 1 máy đo');
ok(g2.deliveries.some(d => d.status === 'hoan_tat'), 'lịch sử giao có lần đã giao');
ok(/chưa xuất kho/.test(await err(srpc('tg_app_received($1, $2)', [C1, o1.id])) || ''), 'chưa giao đủ thì chưa xác nhận đã nhận');
const s2 = await shipF(C1, g2.ship.id, [{ product_id: P1, qty: 1 }]);
ok(s2.full === true && s2.status_label === 'Đã xuất kho', 'giao nốt: đơn sang Đã xuất kho', s2);
ok((await find(C1, '', 'shipped'))[0]?.id === o1.id, 'lọc đã xuất kho chờ khách nhận');
ok((await get(C1, o1.id)).can_receive, 'người bán xác nhận được khách đã nhận');
const rc = await srpc('tg_app_received($1, $2)', [C1, o1.id]);
ok(rc.status_label === 'Đã giao' && (await q1(`select status from public.orders where id = $1`, [o1.id])).status === 'hoan_tat', 'khách đã nhận: đơn Đã giao');

console.log('6. Tồn kho có lọc');
const stock = (chat, q = '', f = 'all') => srpc('tg_app_stock($1, $2, $3)', [chat, q, f]);
ok((await stock(C1, 'can bang'))[0]?.sku === 'YMS-155G2', 'tìm hàng không dấu');
ok((await stock(C1, '', 'out')).map(x => x.sku).join() === 'PIN-4A', 'lọc hết / âm (chưa nhập pin)', (await stock(C1, '', 'out')).map(x => x.sku));
const o3 = await saveDoc(S1, 'order', { partner_id: KB, partner_name: 'Đức Bang' }, [{ product_id: P1, product_name: 'Dụng cụ đo', qty: 5, price: 1000000 }]);
await setSt(S1, 'order', o3.id, 'da_xac_nhan');
const w = (await stock(C1, '', 'wait'))[0];
ok(w?.sku === 'YMS-155G2' && Number(w.wait) === 5 && Number(w.free) === 1, 'lọc đang chờ giao: tồn 6, chờ giao 5, có thể bán 1', w);
await shipF(C1, (await get(C1, o3.id)).ship.id, [{ product_id: P1, qty: 4 }]);
ok((await stock(C1, '', 'low')).map(x => x.sku).join() === 'KB-01,YMS-155G2', 'lọc sắp hết: khoan còn 1 (tối thiểu 2), máy đo còn 2 (tối thiểu 3)', await stock(C1, '', 'low'));
ok(!('cost' in ((await stock(C1))[0] || {})), 'không lộ giá vốn');

console.log('7. Doanh số theo kỳ');
const sales = (chat, p = 'month', s = 'me') => srpc('tg_app_sales($1, $2, $3)', [chat, p, s]);
const sm = await sales(C1);
const T3 = Number((await q1(`select total from public.orders where id = $1`, [o3.id])).total);
ok(Number(sm.orders) === 2 && Number(sm.revenue) === T1 + T3, 'doanh số tháng của Thái: 2 đơn, đúng tổng', sm);
ok(Number(sm.collected) === T1, 'đã thu trong kỳ: phiếu của đơn mình (cả phần Quản lý thu)', sm.collected);
ok(sm.by_staff === null && sm.scope === 'me', 'nhân viên không xem theo người');
const sAll = await sales(C2, 'month', 'all');
ok(sAll.scope === 'me' && Number(sAll.orders) === 0 && Number(sAll.quotes) === 1, 'nhân viên xin toàn công ty: chỉ trả số của mình');
const mAll = await sales(CM, 'month', 'all');
ok(mAll.scope === 'all' && mAll.by_staff.length === 1 && mAll.by_staff[0].name === 'Thái', 'Quản lý: toàn công ty theo người', mAll.by_staff);
ok(mAll.top_customers.length === 2 && mAll.top_products[0].name === 'Dụng cụ đo cân bằng laser' && Number(mAll.top_products[0].qty) === 9 && mAll.top_products[0].unit === 'cái', 'top hàng gom theo mã hàng (9 cái dù dòng ghi tên khác), có đơn vị', mAll.top_products);
ok(Number((await sales(CM, 'last_month', 'all')).orders) === 0, 'tháng trước: 0 đơn');
ok((await sales(CM, 'year', 'all')).label.startsWith('Năm '), 'nhãn kỳ năm');

console.log('8. Quyền');
for (const f of ['tg_app_orders(1, \'\', \'all\', \'all\', false)', 'tg_app_pay(1, 1, 1, \'tien_mat\', \'\')', 'tg_app_stock(1, \'\', \'all\')', 'tg_app_sales(1, \'month\', \'me\')']) {
  ok(/permission denied/.test(await err(as(S1, `select public.${f}`)) || ''), 'người dùng web không gọi thẳng ' + f.split('(')[0]);
}
ok((await srpc('tg_app_boot($1)', [C1])).customers.find(c => c.id === KA).phone === '0909 123 456', 'mở app: có SĐT khách');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
