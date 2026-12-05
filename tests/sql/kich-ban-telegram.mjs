// Kịch bản kiểm SQL Telegram (supabase/03-telegram.sql) trên PGlite. Chạy: npm run test:telegram
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '03-telegram.sql']) await db.exec(readFileSync(dir + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái lớn'], [S2, 'nv2@x.vn', 'Thái nhỏ']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true;`);
const CM = 999, C1 = 111, C2 = 222, GROUP = -100123;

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

// Dữ liệu nền
const P1 = (await one(M, `insert into public.products (sku, name, unit, price, cost) values ('A1','Máy bơm A','cái',100000,0) returning id`)).id;
const KC = (await one(M, `insert into public.customers (name, phone) values ('Khách Cường','0901234567') returning id`)).id;
const KD = (await one(M, `insert into public.customers (name) values ('Khách Dũng') returning id`)).id;
const SUP = (await one(M, `insert into public.suppliers (name) values ('NCC X') returning id`)).id;
const saveDoc = (uid, t, head, items) => rpc(uid, 'save_doc($1, $2::jsonb, $3::jsonb)', [t, J(head), J(items)]);
const setSt = (uid, t, id, s) => rpc(uid, 'set_doc_status($1, $2, $3)', [t, id, s]);
const pu = await saveDoc(M, 'purchase', { partner_id: SUP, partner_name: 'NCC X' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 10, price: 50000 }]);
await setSt(M, 'purchase', pu.id, 'da_dat'); await setSt(M, 'purchase', pu.id, 'da_nhan');

console.log('1. Mã liên kết');
const code1 = await rpc(S1, 'tg_link_code()', []);
ok(/^[2-9A-HJKMNP-Z]{10}$/.test(code1), 'nhân viên tự tạo mã 10 ký tự', code1);
ok(/Chỉ Quản lý/.test(await err(rpc(S1, 'tg_link_code($1)', [S2])) || ''), 'nhân viên không tạo mã cho người khác');
const code2 = await rpc(M, 'tg_link_code($1)', [S2]);
const codeM = await rpc(M, 'tg_link_code()', []);
ok(!!code2 && code2 !== codeM, 'Quản lý tạo mã cho nhân viên khác');
ok(!!(await err(anon(`select public.tg_link_code()`))), 'chưa đăng nhập không tạo được mã');
await db.query(`update public.profiles set must_change_password = true where id = $1`, [S2]);
ok(/mật khẩu tạm/.test(await err(rpc(S2, 'tg_link_code()', [])) || ''), 'còn mật khẩu tạm thì chưa tạo được mã');
await db.query(`update public.profiles set must_change_password = false where id = $1`, [S2]);

console.log('2. Liên kết qua bot (service_role)');
ok((await srpc('tg_bind($1, $2, $3)', [code1.toLowerCase(), C1, 'thai_lon'])).ok === true, 'liên kết bằng mã (không phân biệt hoa thường)');
ok((await srpc('tg_bind($1, $2, $3)', [code1, 555, 'x'])).ok === false, 'mã đã dùng không dùng lại được');
await srpc('tg_bind($1, $2, $3)', [code2, C2, 'thai_nho']);
await srpc('tg_bind($1, $2, $3)', [codeM, CM, 'khang']);
const old = await rpc(S1, 'tg_link_code()', []);
await db.query(`update public.tg_link_codes set expires_at = now() - interval '1 minute' where code = $1`, [old]);
ok((await srpc('tg_bind($1, $2, $3)', [old, 777, 'x'])).ok === false, 'mã hết hạn bị từ chối');
ok((await srpc('tg_whoami($1)', [C1])).name === 'Thái lớn', 'bot nhận ra người chat');
ok((await srpc('tg_whoami($1)', [12345])) === null, 'chat lạ = chưa liên kết');

console.log('3. Quyền gọi hàm');
ok(/permission denied/.test(await err(as(S1, `select public.tg_bind('X', 1, '')`)) || ''), 'người dùng app không gọi được tg_bind');
ok(/permission denied/.test(await err(as(S1, `select public.tg_my_orders(${C2}, 5)`)) || ''), 'người dùng app không tra hộ chat người khác');
ok(/permission denied/.test(await err(as(S1, `select * from public.tg_outbox`)) || ''), 'người dùng app không đọc hàng gửi');
ok((await as(S1, `select profile_id from public.tg_links`)).length === 1, 'nhân viên chỉ thấy liên kết của mình');
ok((await as(M, `select profile_id from public.tg_links`)).length === 3, 'Quản lý thấy mọi liên kết');

console.log('4. Group bảng tin');
ok((await srpc('tg_set_group($1, $2)', [C1, GROUP])) === false, 'nhân viên không đặt được group');
ok((await srpc('tg_set_group($1, $2)', [CM, GROUP])) === true, 'Quản lý đặt group');

console.log('5. Đơn, tra đơn theo quyền');
const o1 = await saveDoc(S1, 'order', { partner_id: KC, partner_name: 'Khách Cường', phone: '0901234567' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 2, price: 100000 }]);
await setSt(S1, 'order', o1.id, 'da_xac_nhan');
const o2 = await saveDoc(S2, 'order', { partner_id: KD, partner_name: 'Khách Dũng' }, [{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 100000 }]);
await setSt(S2, 'order', o2.id, 'da_xac_nhan');
const news = await svc(`select body from public.tg_outbox where chat_id = $1 order by id`, [GROUP]);
ok(news.length === 2 && /đã chốt/.test(news[0].body) && /Thái lớn/.test(news[0].body), 'group nhận tin đơn chốt', news);
ok(news.every(n => !/0901234567/.test(n.body)) && /Giá trị: 200\.000 đ/.test(news[0].body), 'tin group có giá trị đơn, không có SĐT', news);
const mine = await srpc('tg_my_orders($1, 8)', [C1]);
ok(mine.length === 1 && mine[0].code === o1.code, 'Đơn của tôi chỉ có đơn của mình', mine);
ok((await srpc('tg_order($1, $2)', [C1, o2.code]))?.code === o2.code, 'chưa có record rule: nhân viên tra được đơn người khác (giống app)');
ok((await srpc('tg_order($1, $2)', [C1, 'DH99999'])) === null, 'mã đơn không có thì trả rỗng');
const full = await srpc('tg_order($1, $2)', [CM, o1.code.toLowerCase()]);
ok(full && full.items.length === 1 && Number(full.total) === 200000 && full.salesperson === 'Thái lớn', 'Quản lý tra được mọi đơn', full);
ok(full.pickings.length === 1 && full.pickings[0].status === 'Sẵn sàng', 'đơn chốt có phiếu xuất Sẵn sàng', full.pickings);

console.log('6. Tồn kho, công nợ, doanh số');
const st = await srpc('tg_stock($1, $2)', [C1, 'bơm']);
ok(st.length === 1 && Number(st[0].qty) === 10 && !('cost' in st[0]), 'tồn kho 10, không lộ giá vốn', st);
ok((await srpc('tg_stock($1, $2)', [C1, 'b'])).length === 0, 'từ khoá 1 ký tự không tra');
await as(M, `insert into public.payments (direction, category, customer_id, order_id, partner_name, amount) values ('thu','ban_hang',$1,$2,'Khách Cường',50000)`, [KC, o1.id]);
const d1 = await srpc('tg_debt($1, $2)', [C1, 'Khách']);
ok(d1.length === 2 && Number(d1.find(x => x.name === 'Khách Cường')?.balance) === 150000, 'chưa có record rule: nhân viên thấy mọi khách, Cường nợ 150.000', d1);
const dM = await srpc('tg_debt($1, $2)', [CM, 'Khách']);
ok(dM.length === 2, 'Quản lý thấy mọi khách', dM);
ok(Number((await srpc('tg_order($1, $2)', [C1, o1.code])).left) === 150000, 'đơn còn phải thu 150.000');
const s1 = await srpc('tg_my_sales($1, null)', [C1]);
ok(Number(s1.revenue) === 200000 && Number(s1.collected) === 50000 && Number(s1.orders) === 1, 'doanh số tháng của tôi', s1);
ok((await srpc('tg_company($1, null)', [C1])) === null, 'nhân viên không xem doanh thu công ty');
const co = await srpc('tg_company($1, null)', [CM]);
ok(Number(co.revenue) === 300000 && Number(co.receivable) === 250000 && co.by_staff.length === 2, 'Quản lý xem doanh thu công ty', co);

const ps1 = await srpc('tg_product_sales($1, $2, null)', [C1, 'bơm']);
ok(ps1.rows.length === 2 && ps1.rows.reduce((s, x) => s + Number(x.qty), 0) === 3, 'chưa có record rule: NV xem số đã bán của mọi người, tách theo NV', ps1);
const psM = await srpc('tg_product_sales($1, $2, null)', [CM, 'A1']);
ok(psM.rows.length === 2 && psM.rows.reduce((s, x) => s + Number(x.qty), 0) === 3, 'Quản lý xem số đã bán theo từng NV (tìm theo mã hàng)', psM);

console.log('7. Nhắc giao hàng buổi sáng');
const today = (await db.query(`select (now() at time zone 'Asia/Ho_Chi_Minh')::date::text d`)).rows[0].d;
const n1 = await srpc('tg_morning($1::date)', [today]);
const n2 = await srpc('tg_morning($1::date)', [today]);
ok(n1 === 2 && n2 === 0, 'mỗi NV có phiếu tới hạn nhắc 1 lần/ngày; Quản lý không có phiếu, không có quá hạn thì không nhắc', [n1, n2]);
const m1 = (await svc(`select body from public.tg_outbox where chat_id = $1 and dedupe_key like 'sang:%'`, [C1]))[0];
ok(m1 && m1.body.includes(o1.code) && !m1.body.includes(o2.code), 'nhắc đúng phiếu của mình', m1);

console.log('8. Hàng chờ câu tự do');
const a1 = await srpc('tg_inbox_add($1, $2)', [C1, 'Khách Cường còn nợ bao nhiêu?']);
ok(a1.ok && a1.waiting === 1, 'câu tự do vào hàng chờ');
const aM = await srpc('tg_inbox_add($1, $2)', [CM, 'Doanh thu công ty tháng này?']);
const t1 = await srpc('tg_inbox_take(10)', []);
ok(t1.length === 1 && t1[0].name === 'Thái lớn' && t1[0].role === 'nhan_vien', 'Claude Code lấy đúng 1 câu (câu cũ nhất) kèm người hỏi', t1);
ok((await srpc('tg_inbox_take(10)', [])).length === 0, 'còn câu đang xử lý thì không lấy câu mới');
ok((await srpc('tg_inbox_chat($1)', [aM.id])) === null, 'không mượn được quyền của câu Quản lý đang chờ');
ok((await srpc('tg_inbox_answer($1, $2, false)', [aM.id, 'x'])) === false, 'không trả lời được câu chưa lấy');
ok((await srpc('tg_inbox_answer($1, $2, false)', [t1[0].id, 'Khách Cường còn nợ 150.000 ₫.'])) === true, 'trả lời được');
const tM = await srpc('tg_inbox_take(10)', []);
ok(tM.length === 1 && tM[0].id === aM.id, 'trả lời xong mới lấy câu kế tiếp', tM);
await srpc('tg_inbox_answer($1, $2, true)', [aM.id, '']);
ok((await srpc('tg_inbox_answer($1, $2, false)', [t1[0].id, 'lần 2'])) === false, 'không trả lời 2 lần');
ok((await svc(`select count(*)::int n from public.tg_outbox where chat_id = $1 and body like 'Khách Cường còn nợ%'`, [C1]))[0].n === 1, 'câu trả lời vào hàng gửi');
await srpc('tg_inbox_add($1, $2)', [C2, 'câu bị bỏ dở']);
await srpc('tg_inbox_take(10)', []);
await db.exec(`update public.tg_inbox set taken_at = now() - interval '31 minutes' where status = 'dang_xu_ly'`);
ok((await srpc('tg_inbox_take(10)', [])).length === 1, 'câu bỏ dở quá 30 phút quay lại hàng chờ');
ok(!!(await err(srpc('tg_inbox_add($1, $2)', [12345, 'x']))), 'chat chưa liên kết không gửi câu tự do được');

console.log('9. Hàng gửi');
const before = (await svc(`select count(*)::int n from public.tg_outbox where status = 'cho'`))[0].n;
const c1 = (await svc(`select * from public.tg_outbox_claim(50)`)).sort((x, y) => x.id - y.id);
ok(c1.length === before && c1.every(r => r.status === 'dang_gui'), 'lấy hết tin chờ', [c1.length, before]);
ok((await svc(`select * from public.tg_outbox_claim(50)`)).length === 0, 'không lấy trùng tin đang gửi');
await srpc('tg_outbox_done($1, true, $2, null)', [c1[0].id, '']);
await srpc('tg_outbox_done($1, false, $2, 30)', [c1[1].id, '429']);
await srpc('tg_outbox_done($1, false, $2, null)', [c1[2].id, 'chat not found']);
const st3 = await svc(`select id, status, not_before > now() later from public.tg_outbox where id = any($1) order by id`, [[c1[0].id, c1[1].id, c1[2].id]]);
ok(st3[0].status === 'da_gui' && st3[1].status === 'cho' && st3[1].later && st3[2].status === 'loi', 'gửi xong / thử lại sau 429 / lỗi hẳn', st3);

console.log('10. Khoá tài khoản, huỷ liên kết');
await db.query(`update public.profiles set active = false where id = $1`, [S2]);
ok((await srpc('tg_whoami($1)', [C2])) === null, 'tài khoản bị khoá thì bot coi như chưa liên kết');
ok(!!(await err(srpc('tg_my_orders($1, 5)', [C2]))), 'tài khoản bị khoá không tra được');
ok(/Chỉ Quản lý/.test(await err(rpc(S1, 'tg_unlink($1)', [M])) || ''), 'nhân viên không huỷ liên kết người khác');
ok((await rpc(S1, 'tg_unlink()', [])) === true && (await srpc('tg_whoami($1)', [C1])) === null, 'tự huỷ liên kết');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
