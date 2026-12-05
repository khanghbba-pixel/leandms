// Chạy thử trọn luồng bot Telegram tại máy, không cần Telegram hay Supabase thật:
// chạy đúng file supabase/functions/telegram-bot/index.ts trong Node (Node tự bỏ kiểu TypeScript),
// thay supabase-js bằng PGlite đã nạp 01 + 02 + 03, và ghi lại mọi lời gọi tới api.telegram.org thay vì gửi.
// Chạy: npm run test:bot  (cần Node 23.6 trở lên)
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { BOOT } from './harness.mjs';

const root = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql']) await db.exec(readFileSync(root + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };

// ---------- Giả lập Supabase: rpc chạy trên PGlite với vai trò service_role ----------
globalThis.__fakeCreateClient = () => ({
  rpc: async (fn, args) => {
    const keys = Object.keys(args);
    const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
    // Hàm trả nhiều dòng (setof): supabase-js trả mảng; hàm trả 1 giá trị: trả giá trị đó
    const set = fn === 'tg_outbox_claim';
    const sql = set ? `select * from ${call}` : `select ${call} as r`;
    try {
      const rows = await db.transaction(async tx => { await tx.exec('set local role service_role'); return (await tx.query(sql, keys.map(k => args[k]))).rows; });
      return { data: set ? rows : rows[0]?.r ?? null, error: null };
    } catch (e) { return { data: null, error: { message: e.message } }; }
  },
});
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('npm:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient = (...a) => globalThis.__fakeCreateClient(...a);', shortCircuit: true };
    return next(spec, ctx);
  },
});

// ---------- Giả lập Deno và Telegram ----------
const ENV = { TELEGRAM_BOT_TOKEN: '123:TEST', TELEGRAM_WEBHOOK_SECRET: 'hook-secret', LEANDMS_CRON_SECRET: 'cron-secret', LEANDMS_WORKER_SECRET: 'worker-secret', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x' };
let handler;
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { handler = h; } };
const calls = [];
let nextFail = null;   // giả lập Telegram trả lỗi cho lần gọi kế tiếp
globalThis.fetch = async (url, init) => {
  const method = String(url).split('/').pop();
  const body = JSON.parse(init.body);
  calls.push({ method, body });
  if (nextFail && method === 'sendMessage') { const f = nextFail; nextFail = null; return new Response(JSON.stringify(f), { status: f.error_code }); }
  return new Response(JSON.stringify({ ok: true, result: method === 'getWebhookInfo' ? { url: 'x' } : { message_id: calls.length } }));
};
const origWarn = console.warn; console.warn = () => {};
await import(pathToFileURL(root + '/functions/telegram-bot/index.ts').href);
ok(typeof handler === 'function', 'index.ts nạp được trong Node, đăng ký Deno.serve');

const post = (path, body, headers = {}) => handler(new Request('https://demo.supabase.co/functions/v1/telegram-bot' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }));
let uid = 1000;
const HOOK = { 'X-Telegram-Bot-Api-Secret-Token': 'hook-secret' };
async function say(chatId, text, { replyTo, type = 'private', from = chatId, username = '' } = {}) {
  calls.length = 0;
  const message = { message_id: uid, text, chat: { id: chatId, type }, from: { id: from, username }, ...(replyTo ? { reply_to_message: { text: replyTo } } : {}) };
  const r = await post('', { update_id: ++uid, message }, HOOK);
  return { status: r.status, sent: calls.filter(c => c.method === 'sendMessage').map(c => c.body) };
}
const last = r => r.sent[r.sent.length - 1] || {};

// ---------- Dữ liệu nền ----------
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [S1, 'nv1@x.vn', 'Thái lớn'], [S2, 'nv2@x.vn', 'Thái nhỏ']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true;`);
async function as(u, sql, params = []) {
  return db.transaction(async tx => { await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${u}', true);`); return (await tx.query(sql, params)).rows; });
}
const rpc = async (u, fn, args) => (await as(u, `select public.${fn} as r`, args))[0].r;
const J = x => JSON.stringify(x);
const P1 = (await as(M, `insert into public.products (sku, name, unit, price) values ('A1','Máy bơm A','cái',100000) returning id`))[0].id;
const KC = (await as(M, `insert into public.customers (name) values ('Cường <Đại lý> & Co') returning id`))[0].id;
const KD = (await as(M, `insert into public.customers (name) values ('Khách Dũng') returning id`))[0].id;
const SUP = (await as(M, `insert into public.suppliers (name) values ('NCC') returning id`))[0].id;
const pu = await rpc(M, 'save_doc($1, $2::jsonb, $3::jsonb)', ['purchase', J({ partner_id: SUP, partner_name: 'NCC' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 10, price: 50000 }])]);
await rpc(M, 'set_doc_status($1, $2, $3)', ['purchase', pu.id, 'da_dat']); await rpc(M, 'set_doc_status($1, $2, $3)', ['purchase', pu.id, 'da_nhan']);
const CM = 999, C1 = 111, C2 = 222, GROUP = -100777;

console.log('1. Bảo vệ webhook');
ok((await post('', { update_id: 1, message: { text: '/menu', chat: { id: 1, type: 'private' } } }, { 'X-Telegram-Bot-Api-Secret-Token': 'sai' })).status === 403, 'sai secret token: 403');
ok((await post('?task=cron', {}, { 'x-leandms-cron': 'sai' })).status === 403, 'cron sai bí mật: 403');
ok((await post('?task=worker', { action: 'take' }, {})).status === 403, 'worker thiếu bí mật: 403');

console.log('2. Liên kết tài khoản');
let r = await say(C1, '/menu');
ok(r.status === 200 && /Chưa liên kết/.test(last(r).text) && last(r).reply_markup?.remove_keyboard, 'chưa liên kết: hướng dẫn tạo mã', last(r));
const code1 = await rpc(S1, 'tg_link_code()', []);
r = await say(C1, '/start ' + code1, { username: 'thai_lon' });
ok(/Chào <b>Thái lớn<\/b>/.test(last(r).text) && last(r).reply_markup?.keyboard?.length === 4, 'liên kết xong: lời chào + bàn phím nút', last(r));
ok(!JSON.stringify(last(r).reply_markup).includes('Doanh thu công ty'), 'nhân viên không có nút Doanh thu công ty');
r = await say(C2, '/start ' + code1);
ok(/hết hạn|không đúng/.test(last(r).text), 'mã đã dùng: báo lỗi', last(r));
await say(C2, '/start ' + await rpc(S2, 'tg_link_code()', []));
r = await say(CM, '/start ' + await rpc(M, 'tg_link_code()', []));
ok(JSON.stringify(last(r).reply_markup).includes('Doanh thu công ty'), 'Quản lý có nút Doanh thu công ty');

console.log('3. Chống xử lý trùng update');
calls.length = 0;
const dup = { update_id: 555555, message: { message_id: 1, text: '/menu', chat: { id: C1, type: 'private' }, from: { id: C1 } } };
await post('', dup, HOOK); await post('', dup, HOOK);
ok(calls.filter(c => c.method === 'sendMessage').length === 1, 'cùng update_id gửi 2 lần: chỉ trả lời 1 lần');

console.log('4. Group bảng tin');
r = await say(GROUP, '/bangtin@leandms_bot', { type: 'supergroup', from: C1 });
ok(/Chỉ Quản lý/.test(last(r).text), 'nhân viên gõ /bangtin: từ chối');
r = await say(GROUP, '/bangtin@leandms_bot', { type: 'supergroup', from: CM });
ok(/Đã đặt group/.test(last(r).text), 'Quản lý gõ /bangtin: đặt group');
r = await say(GROUP, 'Đơn của tôi', { type: 'supergroup', from: CM });
ok(r.sent.length === 0, 'tin thường trong group: bot im lặng');

console.log('5. Nút tra cứu');
const o1 = await rpc(S1, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KC, partner_name: 'Cường <Đại lý> & Co', phone: '0909000111' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 3, price: 100000 }])]);
await rpc(S1, 'set_doc_status($1, $2, $3)', ['order', o1.id, 'da_xac_nhan']);
const o2 = await rpc(S2, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KD, partner_name: 'Khách Dũng' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 100000 }])]);
await rpc(S2, 'set_doc_status($1, $2, $3)', ['order', o2.id, 'da_xac_nhan']);
r = await say(C1, 'Đơn của tôi');
ok(last(r).text.includes(o1.code) && !last(r).text.includes(o2.code) && last(r).parse_mode === 'HTML', 'Đơn của tôi: chỉ đơn mình', last(r).text);
ok(last(r).text.includes('Cường &lt;Đại lý&gt; &amp; Co'), 'tên khách có ký tự HTML được escape');
r = await say(C1, 'Tra đơn');
ok(last(r).text === 'Gõ mã đơn cần tra (vd DH00047):' && last(r).reply_markup?.force_reply, 'Tra đơn: bot hỏi mã (force_reply)');
r = await say(C1, o1.code, { replyTo: 'Gõ mã đơn cần tra (vd DH00047):' });
ok(/Đơn DH/.test(last(r).text) && /300\.000/.test(last(r).text) && /Còn phải thu/.test(last(r).text), 'trả lời mã: chi tiết đơn', last(r).text);
r = await say(C1, o2.code.toLowerCase());
ok(/Không thấy đơn/.test(last(r).text), 'gửi thẳng mã đơn người khác: không thấy');
r = await say(C1, 'bơm', { replyTo: 'Gõ tên hoặc mã hàng cần xem tồn:' });
ok(/Máy bơm A: <b>10<\/b>/.test(last(r).text), 'Tồn kho: 10 (phiếu xuất chưa giao nên chưa trừ)', last(r).text);
r = await say(C1, '/congno Cường');
ok(/còn nợ <b>300\.000/.test(last(r).text), 'Công nợ khách: 300.000', last(r).text);
r = await say(C1, '/banra bơm');
ok(/Đã bán tháng/.test(last(r).text) && /<b>3 cái<\/b>/.test(last(r).text) && !/Thái lớn/.test(last(r).text), 'NV /banra: số của mình, không tách NV', last(r).text);
r = await say(CM, 'bơm', { replyTo: 'Gõ tên hoặc mã hàng để xem số đã bán trong tháng:' });
ok(/Thái lớn: <b>3 cái/.test(last(r).text) && /Thái nhỏ: <b>1 cái/.test(last(r).text), 'Quản lý /banra: tách theo NV', last(r).text);
r = await say(C1, 'Doanh thu công ty');
ok(/Chỉ Quản lý/.test(last(r).text), 'nhân viên bấm Doanh thu công ty: từ chối');
r = await say(CM, 'Doanh thu công ty');
ok(/Doanh số: <b>400\.000/.test(last(r).text) && /Thái lớn/.test(last(r).text), 'Quản lý xem doanh thu công ty', last(r).text);
r = await say(C1, 'Doanh số tháng');
ok(/Doanh số: <b>300\.000/.test(last(r).text), 'Doanh số tháng của tôi', last(r).text);

console.log('6. Câu tự do và Claude Code');
r = await say(C1, 'Tuần sau khách Cường lấy thêm 5 máy được không?');
ok(/Đã nhận câu hỏi/.test(last(r).text), 'câu tự do: báo đã nhận, vào hàng chờ');
const W = { 'x-leandms-worker': 'worker-secret' };
const taken = await (await post('?task=worker', { action: 'take' }, W)).json();
ok(taken.length === 1 && taken[0].name === 'Thái lớn' && taken[0].chat_id === C1, 'Claude Code lấy câu chờ', taken);
const tool = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'stock', q: 'bơm' }, W)).json();
ok(Array.isArray(tool) && Number(tool[0].qty) === 10, 'Claude Code tra tồn kho theo quyền người hỏi', tool);
const tool2 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'order', q: o2.code }, W)).json();
ok(tool2 === null, 'Claude Code tra hộ cũng không thấy đơn người khác');
const tool3 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, chat_id: CM, tool: 'company' }, W)).json();
const tool4 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'sold', q: 'bơm' }, W)).json();
ok(tool4.rows.length === 1 && Number(tool4.rows[0].qty) === 3, 'Claude Code tra số đã bán theo quyền người hỏi', tool4);
ok(tool3 === null, 'trợ lý gửi kèm chat_id Quản lý vẫn chỉ tra bằng quyền người hỏi (không xem được doanh thu công ty)', tool3);
const bad = await post('?task=worker', { action: 'tool', id: 999999, tool: 'stock', q: 'bơm' }, W);
ok(bad.status === 500, 'id câu hỏi không có / không đang xử lý: từ chối');
calls.length = 0;
const ans = await (await post('?task=worker', { action: 'answer', id: taken[0].id, text: 'Kho còn 10 máy, đủ giao 5 máy.' }, W)).json();
ok(ans.ok && calls.some(c => c.method === 'sendMessage' && c.body.chat_id === C1 && c.body.text.startsWith('Kho còn 10')), 'trả lời được gửi ngay cho người hỏi', ans);

console.log('7. Cron: bảng tin, nhắc giao, 429');
const C = { 'x-leandms-cron': 'cron-secret' };
calls.length = 0;
let cr = await (await post('?task=cron', {}, C)).json();
// Tin bảng tin có thể đã đi ở lượt gửi kèm câu trả lời bước 6; kiểm trong hàng gửi
const groupMsgs = (await db.query(`select body, status from public.tg_outbox where chat_id = $1`, [GROUP])).rows;
ok(groupMsgs.length === 2 && groupMsgs.every(m => m.status === 'da_gui' && /đã chốt/.test(m.body) && !/0909000111|300\.000|100\.000/.test(m.body)), 'group nhận 2 tin đơn chốt (đã gửi), không SĐT, không giá', groupMsgs);
const outLeft = (await db.query(`select count(*)::int n from public.tg_outbox where status <> 'da_gui'`)).rows[0].n;
ok(outLeft === 0, 'hàng gửi trống sau cron', cr);
await as(S1, `select 1`);
await rpc(M, 'set_doc_status($1, $2, $3)', ['order', o2.id, 'huy']);
nextFail = { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 30 } };
cr = await (await post('?task=cron', {}, C)).json();
const held = (await db.query(`select status, not_before > now() + interval '20 seconds' later from public.tg_outbox where dedupe_key like 'tin:%:huy'`)).rows[0];
ok(cr.failed === 1 && held.status === 'cho' && held.later, '429: tin huỷ đơn được hẹn gửi lại sau 30 giây', [cr, held]);

console.log('8. Setup webhook');
calls.length = 0;
const su = await (await post('?task=setup', {}, C)).json();
const sw = calls.find(c => c.method === 'setWebhook');
ok(su.webhook && sw.body.url === 'https://demo.supabase.co/functions/v1/telegram-bot' && sw.body.secret_token === 'hook-secret' && J(sw.body.allowed_updates) === '["message"]', 'setWebhook đúng địa chỉ, có secret, chỉ nhận message', sw?.body);

console.log('9. Huỷ liên kết');
r = await say(C1, '/huylienket');
ok(/Đã huỷ liên kết/.test(last(r).text), 'huỷ liên kết');
r = await say(C1, 'Đơn của tôi');
ok(/Chưa liên kết/.test(last(r).text), 'sau khi huỷ: bot không trả dữ liệu');

console.warn = origWarn;
console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
