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
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql', '07-telegram-thao-tac.sql', '15-gop-nhom-telegram.sql']) await db.exec(readFileSync(root + '/' + f, 'utf8'));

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

// ---------- Giả lập Gemini (gói miễn phí Google AI Studio): ghi lại yêu cầu, trả JSON theo khuôn, hoặc lỗi 429 khi aiFail ----------
const aiCalls = []; let aiFail = false;
function fakeGemini(url, init) {
  const body = JSON.parse(init.body);
  aiCalls.push({ url: String(url), headers: init.headers, body });
  if (aiFail) return new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429 });
  const n = JSON.parse(body.input.slice(body.input.indexOf('{'))).nhan_vien;
  const text = JSON.stringify({ nhom: 'Gợi ý nhóm từ AI.', nguoi: n.map(x => ({ id: x.id, nhan_xet: `Gợi ý AI: ${x.viec_qua_han} quá hạn` })) });
  return new Response(JSON.stringify({ status: 'completed', steps: [{ type: 'thought', signature: 'x' }, { type: 'model_output', content: [{ type: 'text', text }] }] }));
}
// Đồng hồ giả: mặc định 15h00 giờ Việt Nam hôm nay (ngoài khung bản tin) để các bước khác không lẫn bản tin
const realNow = Date.now; const vnToday = new Date(realNow() + 7 * 3600e3).toISOString().slice(0, 10);
const at = hm => Date.parse(`${vnToday}T${hm}:00+07:00`);
let fakeNow = at('15:00'); Date.now = () => fakeNow;

// ---------- Giả lập Deno và Telegram ----------
const ENV = { TELEGRAM_BOT_TOKEN: '123:TEST', TELEGRAM_WEBHOOK_SECRET: 'hook-secret', LEANDMS_CRON_SECRET: 'cron-secret', LEANDMS_WORKER_SECRET: 'worker-secret', SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x', GEMINI_API_KEY: 'gm-test', TELEGRAM_APP_URL: 'https://app.test/telegram-app.html' };
let handler;
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { handler = h; } };
const calls = [];
let nextFail = null;   // giả lập Telegram trả lỗi cho lần gọi kế tiếp
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://generativelanguage.googleapis.com/')) return fakeGemini(url, init);
  const method = String(url).split('/').pop();
  const body = JSON.parse(init.body);
  calls.push({ method, body });
  if (nextFail && (method === 'sendMessage' || method === 'editMessageText')) { const f = nextFail; nextFail = null; return new Response(JSON.stringify(f), { status: f.error_code }); }
  const result = method === 'getWebhookInfo' ? { url: 'x' } : method === 'getMe' ? { username: 'leandms_bot' }
    : method === 'createForumTopic' ? { message_thread_id: 500 + calls.length } : { message_id: calls.length };
  return new Response(JSON.stringify({ ok: true, result }));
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
ok(/Chào <b>Thái lớn<\/b>/.test(last(r).text) && last(r).reply_markup?.keyboard?.length === 5 && last(r).reply_markup.keyboard[0][0].text === 'Thu tiền', 'liên kết xong: lời chào + bàn phím nút', last(r));
ok(calls.some(c => c.method === 'setChatMenuButton' && c.body.chat_id === 111 && c.body.menu_button?.text === 'Mở app'), 'liên kết xong: đặt nút Mở app cho riêng chat này');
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
ok(last(r).text === 'Gõ mã đơn, tên khách, SĐT hoặc tên hàng:' && last(r).reply_markup?.force_reply, 'Tra đơn: bot hỏi mã đơn, tên khách, SĐT, tên hàng (force_reply)');
r = await say(C1, o1.code, { replyTo: 'Gõ mã đơn cần tra (vd DH00047):' });
ok(/Đơn DH/.test(last(r).text) && /300\.000/.test(last(r).text) && /Còn phải thu/.test(last(r).text), 'trả lời mã: chi tiết đơn', last(r).text);
r = await say(C1, o2.code.toLowerCase());
ok(/Đơn DH/.test(last(r).text) && /Thái nhỏ/.test(last(r).text), 'chưa có record rule: gửi thẳng mã đơn người khác vẫn xem được', last(r).text);
r = await say(C1, 'DH99999');
ok(/Không thấy đơn/.test(last(r).text), 'mã đơn không có: không thấy');
r = await say(C1, 'bơm', { replyTo: 'Gõ tên hoặc mã hàng cần xem tồn:' });
ok(/Máy bơm A: <b>10<\/b>/.test(last(r).text), 'Tồn kho: 10 (phiếu xuất chưa giao nên chưa trừ)', last(r).text);
r = await say(C1, '/congno Cường');
ok(/còn nợ <b>300\.000/.test(last(r).text), 'Công nợ khách: 300.000', last(r).text);
r = await say(C1, '/banra bơm');
ok(/Đã bán tháng/.test(last(r).text) && /Thái lớn: <b>3 cái<\/b>/.test(last(r).text) && /Thái nhỏ: <b>1 cái<\/b>/.test(last(r).text), 'NV /banra: thấy mọi người, tách theo NV', last(r).text);
r = await say(CM, 'bơm', { replyTo: 'Gõ tên hoặc mã hàng để xem số đã bán trong tháng:' });
ok(/Thái lớn: <b>3 cái/.test(last(r).text) && /Thái nhỏ: <b>1 cái/.test(last(r).text), 'Quản lý /banra: tách theo NV', last(r).text);
r = await say(C1, 'Doanh thu công ty');
ok(/Chỉ Quản lý/.test(last(r).text), 'nhân viên bấm Doanh thu công ty: từ chối');
r = await say(CM, 'Doanh thu công ty');
ok(/Doanh số: <b>400\.000/.test(last(r).text) && /Thái lớn/.test(last(r).text), 'Quản lý xem doanh thu công ty', last(r).text);
r = await say(C1, 'Doanh số tháng');
ok(/Doanh số: <b>300\.000/.test(last(r).text), 'Doanh số tháng của tôi', last(r).text);


console.log('5b. Bản 8.5: tra đơn theo khách, Thu tiền, Giao hàng, lọc tồn kho, kỳ doanh số');
r = await say(C1, 'cuong', { replyTo: 'Gõ mã đơn, tên khách, SĐT hoặc tên hàng:' });
ok(/Đơn DH/.test(last(r).text) && last(r).text.includes(o1.code) && /Còn phải thu/.test(last(r).text), 'gõ tên khách không dấu, 1 đơn khớp: hiện chi tiết luôn', last(r).text);
const acts = last(r).reply_markup?.inline_keyboard?.flat() || [];
ok(acts.some(b => b.text === 'Thu tiền' && b.web_app?.url === `https://app.test/telegram-app.html?go=pay&id=${o1.id}`) && acts.some(b => b.text === 'Giao hàng' && /go=ship/.test(b.web_app?.url)), 'chi tiết đơn có nút Thu tiền, Giao hàng mở Mini App', acts);
r = await say(C1, 'bơm a', { replyTo: 'Gõ mã đơn cần tra (vd DH00047):' });
ok(/Đơn khớp/.test(last(r).text) && last(r).text.includes(o1.code) && last(r).text.includes(o2.code) && last(r).reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data?.startsWith('od:DH'), 'tra theo tên hàng (trả lời tin hỏi cũ): danh sách + nút từng đơn', last(r));
r = await say(C1, 'cường');
ok(/Đơn DH/.test(last(r).text) && last(r).text.includes(o1.code), 'gõ thẳng tên khách không trả lời câu hỏi: vẫn tra đơn', last(r).text);
r = await say(C1, 'zzzz', { replyTo: 'Gõ mã đơn, tên khách, SĐT hoặc tên hàng:' });
ok(/Không thấy đơn nào khớp/.test(last(r).text), 'không khớp: báo rõ');
r = await say(C1, 'Thu tiền');
ok(/Đơn còn nợ của tôi/.test(last(r).text) && last(r).text.includes(o1.code) && !last(r).text.includes(o2.code), 'Thu tiền (NV): chỉ đơn còn nợ của mình', last(r).text);
ok(last(r).reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url === `https://app.test/telegram-app.html?go=pay&id=${o1.id}`, 'mỗi đơn 1 nút mở thẳng màn thu tiền', last(r).reply_markup);
r = await say(CM, '/giaohang');
ok(/Đơn chờ giao/.test(last(r).text) && last(r).text.includes(o1.code) && last(r).text.includes(o2.code) && /go=ship&id=/.test(J(last(r).reply_markup)), 'Giao hàng (Quản lý): mọi đơn chờ giao, nút mở màn giao', last(r).text);
r = await say(C1, 'Tồn kho');
ok(/Chọn 1 bộ lọc/.test(last(r).text) && J(last(r).reply_markup).includes('st:low') && J(last(r).reply_markup).includes('st:wait'), 'Tồn kho: hiện nút lọc', last(r));
let pb = await press(C1, 'st:wait');
ok(pb.ans && /Hàng đang chờ giao/.test(pb.sent[0]?.text) && /Máy bơm A: <b>10<\/b>/.test(pb.sent[0]?.text) && /chờ giao 4 · bán được 6/.test(pb.sent[0]?.text), 'lọc Đang chờ giao: tồn, chờ giao, bán được', pb.sent[0]?.text);
pb = await press(C1, 'st:out');
ok(/Không có mặt hàng nào/.test(pb.sent[0]?.text), 'lọc Hết hàng: không có');
pb = await press(C1, 'st:q');
ok(pb.sent[0]?.text === 'Gõ tên hoặc mã hàng cần xem tồn:' && pb.sent[0]?.reply_markup?.force_reply, 'Gõ tên hàng: bot hỏi tên');
r = await say(C1, 'Doanh số');
ok(/Doanh số tháng/.test(last(r).text) && /Doanh số: <b>300\.000/.test(last(r).text) && J(last(r).reply_markup).includes('sl:7d:me') && !J(last(r).reply_markup).includes(':all'), 'Doanh số (NV): tháng này, nút chọn kỳ, không có nút toàn công ty', last(r));
pb = await press(C1, 'sl:7d:all', 'Doanh số tháng');
ok(pb.edit && /7 ngày/.test(pb.edit.text) && !/toàn công ty/.test(pb.edit.text) && pb.edit.reply_markup, 'NV bấm kỳ khác (cố xin toàn công ty): sửa tin tại chỗ, vẫn chỉ số của mình', pb.edit);
r = await say(CM, 'Doanh thu công ty');
ok(/toàn công ty/.test(last(r).text) && /Theo người/.test(last(r).text) && J(last(r).reply_markup).includes('sl:month:me'), 'Quản lý: toàn công ty theo người, có nút Của tôi', last(r).text);
pb = await press(CM, 'od:' + o2.code);
ok(pb.sent[0]?.text.includes(o2.code) && /go=pay/.test(J(pb.sent[0]?.reply_markup)), 'bấm 1 đơn trong danh sách: chi tiết + nút thao tác', pb.sent[0]);
pb = await press(555, 'st:low');
ok(/Chưa liên kết/.test(pb.ans?.text) && !pb.sent.length, 'người chưa liên kết bấm nút: từ chối');

console.log('6. Câu tự do và Claude Code');
r = await say(C1, 'Tuần sau khách Cường lấy thêm 5 máy được không?');
ok(/Đã nhận câu hỏi/.test(last(r).text), 'câu tự do: báo đã nhận, vào hàng chờ');
const W = { 'x-leandms-worker': 'worker-secret' };
const taken = await (await post('?task=worker', { action: 'take' }, W)).json();
ok(taken.length === 1 && taken[0].name === 'Thái lớn' && taken[0].chat_id === C1, 'Claude Code lấy câu chờ', taken);
const tool = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'stock', q: 'bơm' }, W)).json();
ok(Array.isArray(tool) && Number(tool[0].qty) === 10, 'Claude Code tra tồn kho theo quyền người hỏi', tool);
const tool2 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'order', q: o2.code }, W)).json();
ok(tool2?.code === o2.code, 'Claude Code tra được đơn người khác (chưa có record rule)', tool2);
const tool3 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, chat_id: CM, tool: 'company' }, W)).json();
const tool4 = await (await post('?task=worker', { action: 'tool', id: taken[0].id, tool: 'sold', q: 'bơm' }, W)).json();
ok(tool4.rows.length === 2, 'Claude Code tra số đã bán của mọi người, tách theo NV', tool4);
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
// 05: đơn chốt không gửi tin mới vào group, mà gom vào 1 tin "Hôm nay" chủ đề Doanh số, gửi im lặng
const live = (await db.query(`select topic, chat_id, message_id, dirty, lines from public.tg_live where topic = 'doanh_so'`)).rows;
ok(live.length === 1 && live[0].chat_id == GROUP && live[0].lines.length === 2 && live[0].message_id && !live[0].dirty, 'đơn chốt: 1 tin Hôm nay chủ đề Doanh số, 2 dòng, đã gửi', live);
ok(live[0].lines.every(l => /đã chốt/.test(l.t) && !/0909000111/.test(l.t)) && /300\.000 đ/.test(live[0].lines[0].t), 'dòng có giá trị đơn, không SĐT', live[0]?.lines);
ok((await db.query(`select count(*)::int n from public.tg_outbox where chat_id = $1`, [GROUP])).rows[0].n === 0, 'group không nhận tin rời cho từng đơn');
const outLeft = (await db.query(`select count(*)::int n from public.tg_outbox where status <> 'da_gui'`)).rows[0].n;
ok(outLeft === 0, 'hàng gửi trống sau cron', cr);
await as(S1, `select 1`);
await rpc(M, 'set_doc_status($1, $2, $3)', ['order', o2.id, 'huy']);
await db.query(`insert into public.tg_outbox (chat_id, body, dedupe_key) values ($1, 'tin thử 429', 'thu-429')`, [C1]);
nextFail = { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 30 } };
calls.length = 0;
cr = await (await post('?task=cron', {}, C)).json();
const held = (await db.query(`select status, not_before > now() + interval '20 seconds' later from public.tg_outbox where dedupe_key = 'thu-429'`)).rows[0];
ok(cr.failed === 1 && held.status === 'cho' && held.later, '429: tin được hẹn gửi lại sau 30 giây', [cr, held]);
const ed = calls.find(c => c.method === 'editMessageText');
ok(ed && /^\[Doanh số\] Hôm nay/.test(ed.body.text) && /đã huỷ/.test(ed.body.text) && !calls.some(c => c.method === 'sendMessage' && c.body.chat_id === GROUP), 'đơn huỷ: sửa tin Hôm nay, không gửi tin mới (không kêu)', ed?.body);

console.log('8. Setup webhook');
calls.length = 0;
const su = await (await post('?task=setup', {}, C)).json();
const sw = calls.find(c => c.method === 'setWebhook');
ok(calls.some(c => c.method === 'setChatMenuButton' && c.body.menu_button?.text === 'Mở app' && c.body.menu_button?.web_app?.url === 'https://app.test/telegram-app.html'), 'setup: nút menu Mở app mở Mini App');
ok(J(calls.find(c => c.method === 'setMyCommands' && c.body.scope?.type === 'all_group_chats')?.body.commands.map(x => x.command)) === '["bantin","nhomviec"]', 'setup: lệnh group /bantin, /nhomviec');
ok(su.webhook && sw.body.url === 'https://demo.supabase.co/functions/v1/telegram-bot' && sw.body.secret_token === 'hook-secret' && J(sw.body.allowed_updates) === '["message","callback_query"]', 'setWebhook đúng địa chỉ, có secret, nhận message + bấm nút', sw?.body);


console.log('8b. Bản tin sáng 9h30 / chiều 17h30');
// Việc của Thái lớn: 1 quá hạn 2 ngày (gắn tên khách), 1 hẹn ngày mai
await db.query(`insert into public.activities (model, res_id, type, summary, due_date, user_id, created_by) values
  ('customer', $4, 'call', 'Gọi chăm sóc lại', $1::date - 2, $2, $3), (null, null, 'todo', 'Gửi báo giá máy bơm', $1::date + 1, $2, $3)`, [vnToday, S1, M, KD]);
await db.exec(`delete from public.tg_outbox`);
const outOf = async chat => (await db.query(`select body, parse_mode from public.tg_outbox where dedupe_key like 'bantin:%' and chat_id = $1 order by id`, [chat])).rows;
fakeNow = at('09:20'); cr = await (await post('?task=cron', {}, C)).json();
ok(cr.digest === null && aiCalls.length === 0, '9h20: chưa tới giờ, không gửi, không gọi AI', cr);
fakeNow = at('09:35'); cr = await (await post('?task=cron', {}, C)).json();
const linked = (await db.query(`select count(*)::int n from public.tg_links`)).rows[0].n;
ok(cr.digest === 'sang' && cr.queued === linked + 1, `9h35: bản tin sáng cho ${linked} người đã liên kết + group`, cr);
const s1m = (await outOf(C1))[0]?.body || '';
ok(/Bản tin sáng/.test(s1m) && /Việc cần làm hôm nay: 1, trong đó <b>1 quá hạn<\/b>/.test(s1m) && /Gọi: Gọi chăm sóc lại · Khách Dũng <b>\(trễ 2 ngày\)<\/b>/.test(s1m), 'tin riêng có việc quá hạn, tên khách, số ngày trễ', s1m);
ok(/<i>Gợi ý AI: 1 quá hạn<\/i>/.test(s1m), 'tin riêng có đúng gợi ý AI của người đó (ghép lại theo p1, p2...)', s1m);
const mgm = (await outOf(CM))[0]?.body || '';
ok(/<b>Cả đội<\/b>/.test(mgm) && /Cả đội: Gợi ý nhóm từ AI/.test(mgm) && /Gợi ý AI: 0 quá hạn/.test(mgm), 'Quản lý có thêm phần cả đội + gợi ý nhóm', mgm);
const g1 = (await outOf(GROUP))[0]?.body || '';
ok(/Bản tin sáng/.test(g1) && /Thái lớn: 1 việc \(1 quá hạn\)/.test(g1) && !/Khách Dũng|Cường|0909/.test(g1), 'group buổi sáng: số việc từng người, không tên khách, không SĐT', g1);
const req = aiCalls[0] || {}, sent = JSON.stringify(req.body || '');
ok(req.url === 'https://generativelanguage.googleapis.com/v1beta/interactions' && req.headers?.['x-goog-api-key'] === 'gm-test' && req.body?.model === 'gemini-3.5-flash-lite'
  && req.body?.response_format?.mime_type === 'application/json' && req.body?.generation_config?.thinking_level === 'minimal', 'gọi Gemini: Interactions API, khoá ở header, Flash-Lite, JSON theo khuôn', req);
ok(!/Khách Dũng|Cường|Gọi chăm sóc lại|0909|Thái|Khang/.test(sent) && /\\"id\\":\\"p1\\"/.test(sent), 'Gemini chỉ nhận số đếm ẩn danh p1, p2: không tên nhân viên, tên khách, nội dung việc', sent.slice(0, 300));
ok(cr.sent >= linked + 1, 'đã gửi ngay trong lượt cron', cr);
fakeNow = at('09:36'); cr = await (await post('?task=cron', {}, C)).json();
ok(cr.queued === 0 && aiCalls.length === 1, 'cron phút sau: không gửi lại, không gọi AI lần 2', cr);
aiFail = true; fakeNow = at('17:35'); cr = await (await post('?task=cron', {}, C)).json();
const s1c = (await outOf(C1))[1]?.body || '', g2 = (await outOf(GROUP))[1]?.body || '';
ok(cr.digest === 'chieu' && /Tổng kết ngày/.test(s1c) && /Ngày mai \d\d\/\d\d: 1 việc/.test(s1c) && /Gửi báo giá máy bơm/.test(s1c) && /<i>[^<]*Còn 1 việc quá hạn, xử lý đầu giờ mai\.<\/i>/.test(s1c) && !/Gợi ý AI/.test(s1c), 'Gemini lỗi 429: bản tin chiều vẫn gửi, dùng gợi ý theo quy tắc', s1c);
ok(/Tổng kết ngày/.test(g2) && /Thái lớn: [\d.]+\s₫ \(\d+ đơn\)/.test(g2) && /Doanh số tháng tới nay/.test(g2), 'group buổi chiều: doanh số từng người + tháng', g2);
ok(/^\[Nhắc việc\] <b>Bản tin sáng/.test(s1m) && /^\[Nhắc việc\] /.test(g1) && /^\[Doanh số\] <b>Tổng kết ngày/.test(s1c) && /^\[Doanh số\] /.test(g2), 'tiền tố: sáng [Nhắc việc], chiều [Doanh số] (tin riêng và group)', [s1m.slice(0, 40), g2.slice(0, 40)]);
fakeNow = at('21:00'); cr = await (await post('?task=cron', {}, C)).json();
ok(cr.digest === null && cr.queued === 0, '21h: ngoài khung, không gửi', cr);
aiFail = false; fakeNow = at('15:00');

console.log('8c. Duyệt giá một chạm');
async function press(from, data, text = 'tin gốc') {
  calls.length = 0;
  await post('', { update_id: ++uid, callback_query: { id: 'cb' + uid, from: { id: from }, data, message: { message_id: 77, chat: { id: from, type: 'private' }, text } } }, HOOK);
  const ans = calls.find(c => c.method === 'answerCallbackQuery')?.body;
  const edit = calls.find(c => c.method === 'editMessageText')?.body;
  return { ans, edit, sent: calls.filter(c => c.method === 'sendMessage').map(c => c.body) };
}
const st3 = async id => (await db.query(`select status, approval_state from public.orders where id = $1`, [id])).rows[0];
const o3 = await rpc(S1, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KD, partner_name: 'Khách Dũng' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 2, price: 100000, discount: 30 }])]);
ok((await st3(o3.id)).approval_state === 'can_duyet', 'NV giảm 30% (hạn mức 10%): đơn chờ duyệt');
let ap = (await db.query(`select chat_id, body, reply_markup from public.tg_outbox where dedupe_key like 'duyet:' || $1 || ':%'`, [o3.id])).rows;
ok(ap.length === 1 && ap[0].chat_id === CM && /chờ duyệt giá/.test(ap[0].body) && /Máy bơm A × 2 · CK 30%/.test(ap[0].body) && /Giá trị: 140\.000 đ/.test(ap[0].body), 'chỉ Quản lý nhận tin duyệt, có dòng hàng và giá trị', ap);
const kbAp = ap[0]?.reply_markup?.inline_keyboard?.[0] ?? [];
ok(kbAp.map(b => b.callback_data).join() === `ap:1:${o3.id},ap:0:${o3.id}` && /Duyệt/.test(kbAp[0].text) && /Từ chối/.test(kbAp[1].text), 'nút Duyệt / Từ chối đúng đơn', kbAp);
let pr = await press(C1, `ap:1:${o3.id}`);
ok(/Chỉ Quản lý/.test(pr.ans?.text) && pr.ans?.show_alert && (await st3(o3.id)).approval_state === 'can_duyet', 'NV bấm Duyệt (nút bị chuyển tiếp): từ chối, đơn vẫn chờ', pr.ans);
pr = await press(CM, `ap:1:${o3.id}`, ap[0].body);
ok((await st3(o3.id)).approval_state === 'duyet' && /Đã duyệt/.test(pr.ans?.text), 'Quản lý bấm Duyệt: đơn được duyệt', [pr.ans, await st3(o3.id)]);
ok(pr.edit?.chat_id === CM && pr.edit?.message_id === 77 && pr.edit.text.startsWith(ap[0].body) && /Đã duyệt bởi Khang/.test(pr.edit.text) && !pr.edit.reply_markup, 'tin gốc được sửa: ghi người duyệt, bỏ nút', pr.edit);
const toSales = (await db.query(`select body, reply_markup from public.tg_outbox where chat_id = $1 and dedupe_key like 'kq:' || $2 || ':%'`, [C1, o3.id])).rows;
ok(toSales.length === 1 && /đã được duyệt giá/.test(toSales[0].body) && toSales[0].reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === `ch:${o3.id}`, 'Sales nhận tin duyệt kèm nút Chốt đơn', toSales);
pr = await press(CM, `ap:0:${o3.id}`);
ok(/đã được xử lý/.test(pr.ans?.text) && (await st3(o3.id)).approval_state === 'duyet' && /đã được xử lý/.test(pr.edit?.text ?? ''), 'bấm lần 2: báo đã xử lý, không đổi kết quả', pr);
pr = await press(C2, `ch:${o3.id}`);
ok(!/Đã chốt/.test(pr.ans?.text ?? '') && (await st3(o3.id)).status === 'moi', 'NV khác bấm Chốt đơn người khác: không chốt được', pr.ans);
pr = await press(C1, `ch:${o3.id}`);
ok((await st3(o3.id)).status === 'da_xac_nhan' && /Đã chốt/.test(pr.ans?.text) && /Đã chốt đơn/.test(pr.edit?.text ?? ''), 'Sales bấm Chốt đơn: đơn chốt', [pr, await st3(o3.id)]);
const o4 = await rpc(S1, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KD, partner_name: 'Khách Dũng' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 100000, discount: 40 }])]);
pr = await press(CM, `ap:0:${o4.id}`);
const rej = (await db.query(`select body, reply_markup from public.tg_outbox where chat_id = $1 and dedupe_key like 'kq:' || $2 || ':%'`, [C1, o4.id])).rows;
ok((await st3(o4.id)).approval_state === 'tu_choi' && /Đã từ chối/.test(pr.ans?.text) && rej.length === 1 && /từ chối giá/.test(rej[0].body) && !rej[0].reply_markup, 'Từ chối: Sales nhận tin, không có nút Chốt', [pr.ans, rej]);
pr = await press(CM, 'xyz:1:abc');
ok(pr.ans && !pr.edit, 'dữ liệu nút lạ: chỉ trả lời nút, không làm gì');
pr = await press(424242, `ap:1:${o4.id}`);
ok(/Chưa liên kết/.test(pr.ans?.text ?? ''), 'người chưa liên kết bấm nút: báo chưa liên kết', pr.ans);
const leak = (await db.query(`select current_setting('request.jwt.claim.sub', true) s`)).rows[0].s;
ok(!leak, 'không rò vai người dùng sau khi bấm nút');

console.log('8d. Thông báo không loãng: 2 group, chủ đề, giờ yên lặng');
const WORK = -100888, NEWS = -100999;
async function inGroup(chatId, text, from, forum = false) {
  calls.length = 0;
  await post('', { update_id: ++uid, message: { message_id: uid, text, chat: { id: chatId, type: 'supergroup', is_forum: forum }, from: { id: from } } }, HOOK);
  return calls;
}
let cs = await inGroup(WORK, '/nhomviec@leandms_bot', C1);
ok(/Chỉ Quản lý/.test(cs.find(c => c.method === 'sendMessage')?.body.text) && !(await db.query(`select 1 from public.tg_config where key = 'group_work_chat_id'`)).rows.length, 'NV gõ /nhomviec: từ chối');
cs = await inGroup(WORK, '/nhomviec', CM);
const wm = cs.find(c => c.method === 'sendMessage')?.body;
ok(/^\[Việc\]/.test(wm?.text) && wm.reply_markup?.inline_keyboard?.[0]?.[0]?.url === 'https://t.me/leandms_bot?start=taodon' && cs.some(c => c.method === 'pinChatMessage' && c.body.chat_id === WORK), 'Quản lý /nhomviec: tin giới thiệu có nút Tạo đơn, được ghim', wm);
cs = await inGroup(NEWS, '/bantin', CM, false);
ok(/chưa bật Chủ đề/.test(cs.find(c => c.method === 'sendMessage')?.body.text) && !cs.some(c => c.method === 'createForumTopic'), 'group chưa bật Chủ đề: hướng dẫn bật, không tạo chủ đề');
cs = await inGroup(NEWS, '/bantin', CM, true);
const ft = cs.filter(c => c.method === 'createForumTopic').map(c => c.body.name);
ok(J(ft) === '["Doanh số","Nhắc việc","Giao hàng","Cảnh báo"]', 'bật Chủ đề: bot tạo đủ 4 chủ đề, không tạo Chung trùng General', ft);
ok(cs.filter(c => c.method === 'sendMessage' && c.body.message_thread_id && c.body.disable_notification).length === 4, 'mỗi chủ đề có 1 lời giới thiệu, gửi im lặng');
ok(cs.some(c => c.method === 'editGeneralForumTopic' && c.body.name === 'Trao đổi chung'), 'chủ đề General đổi tên Trao đổi chung');
cs = await inGroup(NEWS, '/bantin', CM, true);
ok(!cs.some(c => c.method === 'createForumTopic') && /sẵn sàng/.test(cs.find(c => c.method === 'sendMessage')?.body.text), 'gõ lại /bantin: không tạo trùng chủ đề');
const thr = Object.fromEntries((await db.query(`select key, value from public.tg_config where key like 'topic\\_%'`)).rows.map(r => [r.key, Number(r.value)]));

// Đơn chờ duyệt: 1 tin vào group Việc (gấp), không gửi riêng từng Quản lý
const o5 = await rpc(S1, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KC, partner_name: 'Cường <Đại lý> & Co' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 100000, discount: 35 }])]);
const ap5 = (await db.query(`select chat_id, body, urgent from public.tg_outbox where dedupe_key like 'duyet:' || $1 || ':%'`, [o5.id])).rows;
ok(ap5.length === 1 && ap5[0].chat_id == WORK && ap5[0].urgent && /^\[Duyệt\] Đơn/.test(ap5[0].body) && /Khách đang nợ/.test(ap5[0].body), 'có group Việc: 1 tin [Duyệt] vào group, gấp, kèm công nợ khách', ap5);
calls.length = 0;
await post('', { update_id: ++uid, callback_query: { id: 'cbw', from: { id: CM }, data: `ap:1:${o5.id}`, message: { message_id: 91, chat: { id: WORK, type: 'supergroup' }, text: ap5[0].body } } }, HOOK);
const ew = calls.find(c => c.method === 'editMessageText')?.body;
ok(ew?.chat_id === WORK && ew.message_id === 91 && /Đã duyệt bởi Khang/.test(ew.text), 'Quản lý bấm Duyệt ngay trong group: tin trong group được sửa', ew);

// Đơn chốt sau khi đặt group Bản tin: tin Hôm nay chuyển sang group mới, đúng chủ đề Doanh số
await rpc(S1, 'set_doc_status($1, $2, $3)', ['order', o5.id, 'da_xac_nhan']);
calls.length = 0;
fakeNow = at('15:00');
let cr8 = await (await post('?task=cron', {}, C)).json();
const lv = calls.find(c => c.method === 'sendMessage' && c.body.chat_id === NEWS);
ok(lv && lv.body.message_thread_id === thr.topic_doanh_so && lv.body.disable_notification && /^\[Doanh số\] Hôm nay/.test(lv.body.text) && lv.body.text.includes(o5.code), 'tin Hôm nay gửi vào chủ đề Doanh số của group mới, im lặng', lv?.body);

// Giờ yên lặng: 22h tin thường không kêu, tin gấp vẫn kêu
fakeNow = at('22:10');
await db.query(`insert into public.tg_outbox (chat_id, body, dedupe_key) values ($1, 'tin thường', 'yl-1'), ($1, 'tin gấp', 'yl-2')`, [C1]);
await db.query(`update public.tg_outbox set urgent = true where dedupe_key = 'yl-2'`);
calls.length = 0;
await post('?task=cron', {}, C);
const qt = calls.filter(c => c.method === 'sendMessage' && c.body.chat_id === C1);
ok(qt.find(c => c.body.text === 'tin thường')?.body.disable_notification === true && !qt.find(c => c.body.text === 'tin gấp')?.body.disable_notification, '22h: tin thường im lặng, tin gấp vẫn kêu', qt.map(c => c.body));

// Cảnh báo tồn: 15 phút / lần, vào chủ đề Cảnh báo, kêu; mỗi mặt hàng 1 lần / ngày
fakeNow = at('15:30');
await db.query(`update public.products set min_qty = 100 where id = $1`, [P1]);
calls.length = 0;
await post('?task=cron', {}, C);
const al = calls.find(c => c.method === 'sendMessage' && /^\[Cảnh báo\]/.test(c.body.text));
ok(al && al.body.chat_id === NEWS && al.body.message_thread_id === thr.topic_canh_bao && !al.body.disable_notification && /Máy bơm A/.test(al.body.text), 'tồn dưới mức tối thiểu: [Cảnh báo] vào chủ đề Cảnh báo, có tiếng', al?.body);
calls.length = 0;
await post('?task=cron', {}, C);
ok(!calls.some(c => c.method === 'sendMessage' && /^\[Cảnh báo\]/.test(c.body.text)), 'lượt sau trong ngày: không báo lại');
fakeNow = at('15:07'); calls.length = 0;
await post('?task=cron', {}, C);

// Mở biểu mẫu từ nút Tạo đơn ở group Việc
r = await say(C1, '/start taodon');
ok(last(r).reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url === 'https://app.test/telegram-app.html?go=new', '/start taodon: nút mở thẳng màn tạo đơn', last(r));
fakeNow = at('15:00');

console.log('8e. Gộp group Việc vào group Bản tin (chủ đề Việc cần bấm)');
ok((await db.query(`select public.tg_merged() m`)).rows[0].m === false, 'chưa gộp: tg_merged = false, vẫn 4 chủ đề');
cs = await inGroup(NEWS, '/nhomviec', CM, true);
ok((await db.query(`select public.tg_merged() m`)).rows[0].m === true, 'Quản lý gõ /nhomviec trong group Bản tin: đã gộp');
const vt = cs.find(c => c.method === 'createForumTopic');
ok(vt?.body.chat_id === NEWS && vt.body.name === 'Việc cần bấm', 'gộp: bot tạo chủ đề Việc cần bấm', vt?.body);
const vthr = Number((await db.query(`select value from public.tg_config where key = 'topic_viec'`)).rows[0]?.value);
const vm = cs.find(c => c.method === 'sendMessage' && /^\[Việc\]/.test(c.body.text))?.body;
ok(vthr && vm?.message_thread_id === vthr && /XML/.test(vm.text) && vm.reply_markup?.inline_keyboard?.[0]?.[0]?.url === 'https://t.me/leandms_bot?start=taodon' && cs.some(c => c.method === 'pinChatMessage' && c.body.chat_id === NEWS), 'tin giới thiệu Việc nằm trong chủ đề mới, có nút Tạo đơn, được ghim', vm);
cs = await inGroup(NEWS, '/nhomviec', CM, true);
ok(!cs.some(c => c.method === 'createForumTopic'), 'gõ lại /nhomviec: không tạo trùng chủ đề');
cs = await inGroup(NEWS, '/bantin', CM, true);
ok(!cs.some(c => c.method === 'createForumTopic') && /5 chủ đề đã sẵn sàng/.test(cs.find(c => c.method === 'sendMessage')?.body.text), 'gõ lại /bantin sau khi gộp: 5 chủ đề, không tạo trùng', cs.find(c => c.method === 'sendMessage')?.body.text);
const o6 = await rpc(S1, 'save_doc($1, $2::jsonb, $3::jsonb)', ['order', J({ partner_id: KC, partner_name: 'Cường' }), J([{ product_id: P1, product_name: 'Máy bơm A', qty: 1, price: 100000, discount: 35 }])]);
const ap6 = (await db.query(`select chat_id, message_thread_id, topic, urgent from public.tg_outbox where dedupe_key like 'duyet:' || $1 || ':%'`, [o6.id])).rows;
ok(ap6.length === 1 && ap6[0].chat_id == NEWS && Number(ap6[0].message_thread_id) === vthr && ap6[0].urgent, 'đã gộp: tin [Duyệt] vào chủ đề Việc cần bấm của group chung, gấp', ap6);
await db.query(`select public.tg_enqueue($1::jsonb)`, [J([{ chat_id: NEWS, body: '[Hoá đơn] thử', dedupe_key: 'inv-test-gop' }])]);
const iv = (await db.query(`select message_thread_id from public.tg_outbox where dedupe_key = 'inv-test-gop'`)).rows[0];
ok(Number(iv?.message_thread_id) === vthr, 'tin [Hoá đơn] (không ghi chủ đề) cũng vào chủ đề Việc cần bấm', iv);
await db.query(`select public.tg_enqueue($1::jsonb)`, [J([{ chat_id: NEWS, body: 'tin doanh số', dedupe_key: 'ds-test-gop', topic: 'doanh_so' }])]);
ok(Number((await db.query(`select message_thread_id t from public.tg_outbox where dedupe_key = 'ds-test-gop'`)).rows[0].t) === thr.topic_doanh_so, 'tin có chủ đề riêng (Doanh số) vẫn vào đúng chủ đề của nó');
calls.length = 0;
await post('', { update_id: ++uid, message: { message_id: uid, message_thread_id: vthr, caption: 'DN9999', chat: { id: NEWS, type: 'supergroup', is_forum: true }, from: { id: CM },
  document: { file_id: 'f-gop', file_name: 'hd.txt', mime_type: 'text/plain' } } }, HOOK);
ok(!calls.some(c => c.method === 'getFile'), 'file không phải hoá đơn trong group chung: bot bỏ qua');

console.log('9. Huỷ liên kết');
r = await say(C1, '/huylienket');
ok(/Đã huỷ liên kết/.test(last(r).text), 'huỷ liên kết');
r = await say(C1, 'Đơn của tôi');
ok(/Chưa liên kết/.test(last(r).text), 'sau khi huỷ: bot không trả dữ liệu');

console.warn = origWarn;
console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
