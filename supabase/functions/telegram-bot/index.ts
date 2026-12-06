// Hàm máy chủ (Supabase Edge Function) cho bot Telegram của LeanDMS. Chạy 24/7, không tốn phí (gói Free).
// Ba lối vào, phân biệt bằng ?task=:
//   (không có)  Webhook Telegram gọi. Kiểm header X-Telegram-Bot-Api-Secret-Token.
//   cron        Supabase Cron gọi mỗi phút: bản tin sáng 9h30 / chiều 17h30, gửi hàng tin chờ. Kiểm header x-leandms-cron.
//   setup       Gọi 1 lần sau khi deploy: đăng webhook, danh sách lệnh. Kiểm header x-leandms-cron.
//   worker      Claude Code trên máy Khang / Nhi: lấy câu tự do, tra cứu theo quyền người hỏi, trả lời. Kiểm header x-leandms-worker.
// Biến môi trường (Supabase › Edge Functions › Secrets): TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, LEANDMS_CRON_SECRET, TELEGRAM_APP_URL (trang Mini App, không bắt buộc),
// LEANDMS_WORKER_SECRET; GEMINI_API_KEY + GEMINI_MODEL (không bắt buộc, gói miễn phí Google AI Studio: viết lại câu gợi ý bản tin). SUPABASE_URL và khoá service role do Supabase tự cấp, không bao giờ ra khỏi máy chủ.
// Deploy với --no-verify-jwt (Telegram không gửi JWT; đã có các header bí mật ở trên). Cách cài: HUONG-DAN-TELEGRAM.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as L from "./logic.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const TOKEN = env("TELEGRAM_BOT_TOKEN");
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type TgResult = { ok: boolean; result?: unknown; error_code?: number; description?: string; parameters?: { retry_after?: number } };

async function tg(method: string, payload: Record<string, unknown>, retry = true): Promise<TgResult> {
  let res: TgResult;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    res = await r.json().catch(() => ({ ok: false, error_code: r.status, description: r.statusText }));
  } catch (e) {
    return { ok: false, error_code: 0, description: String(e) };
  }
  // 429: chờ đúng retry_after nếu ngắn, dài hơn thì trả về để hàng gửi tự hẹn lại
  const wait = res.parameters?.retry_after;
  if (!res.ok && res.error_code === 429 && retry && wait && wait <= 3) { await sleep(wait * 1000); return tg(method, payload, false); }
  if (!res.ok) console.warn(`[tg] ${method} lỗi ${res.error_code}: ${res.description}`);
  return res;
}

const send = (chat: number, html: string, markup?: unknown) =>
  tg("sendMessage", { chat_id: chat, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}) });

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// ---------- Tra cứu dùng chung cho nút bấm và cho Claude Code ----------
type Tool = "my" | "order" | "stock" | "debt" | "sold" | "sales" | "company";
const TOOLS: Tool[] = ["my", "order", "stock", "debt", "sold", "sales", "company"];
async function lookup(tool: Tool, chat: number, q = "", role: L.Role = "nhan_vien"): Promise<{ data: unknown; html: string }> {
  switch (tool) {
    case "sold": { const d = await rpc<never>("tg_product_sales", { p_chat: chat, p_q: q }); return { data: d, html: L.fmtSold(d, q, role) }; }
    case "my": { const d = await rpc<never[]>("tg_my_orders", { p_chat: chat, p_limit: 8 }); return { data: d, html: L.fmtMyOrders(d) }; }
    case "order": { const d = await rpc<never>("tg_order", { p_chat: chat, p_code: q }); return { data: d, html: L.fmtOrder(d, q) }; }
    case "stock": { const d = await rpc<never[]>("tg_stock", { p_chat: chat, p_q: q }); return { data: d, html: L.fmtStock(d, q) }; }
    case "debt": { const d = await rpc<never[]>("tg_debt", { p_chat: chat, p_q: q }); return { data: d, html: L.fmtDebt(d, q) }; }
    case "sales": { const d = await rpc<never>("tg_my_sales", { p_chat: chat }); return { data: d, html: L.fmtSales(d) }; }
    case "company": { const d = await rpc<never>("tg_company", { p_chat: chat }); return { data: d, html: L.fmtCompany(d) }; }
  }
}

// ---------- Bản 8.5: tra đơn theo khách, thu tiền, giao hàng, tồn kho có lọc, doanh số theo kỳ ----------
const APP = () => env("TELEGRAM_APP_URL");
const appOrders = (chat: number, q: string, filter: string, mine = false) =>
  rpc<L.OrderLite[]>("tg_app_orders", { p_chat: chat, p_q: q, p_filter: filter, p_period: "all", p_mine: mine });

// Gõ mã đơn: chi tiết + nút Thu tiền / Giao hàng. Gõ tên khách, SĐT, tên hàng: danh sách đơn khớp, bấm 1 đơn để xem.
async function findOrders(chat: number, q: string) {
  const text = q.trim();
  if (L.ORDER_CODE.test(text)) return orderDetail(chat, text.toUpperCase());
  if (text.length < 2) { await send(chat, "Gõ ít nhất 2 ký tự: tên khách, SĐT, tên hàng hoặc mã đơn."); return; }
  const list = await appOrders(chat, text, "all");
  if (list.length === 1) return orderDetail(chat, list[0].code);
  await send(chat, L.fmtOrderList(list, `Đơn khớp "${text}"`, `Không thấy đơn nào khớp "<b>${L.esc(text)}</b>". Thử tên khác, SĐT hoặc mã đơn.`),
    list.length ? { inline_keyboard: list.slice(0, 8).map((o) => [{ text: `${o.code} · ${o.partner}`.slice(0, 48), callback_data: `od:${o.code}` }]) } : undefined);
}
async function orderDetail(chat: number, code: string) {
  const d = await lookup("order", chat, code);
  const row = d.data ? (await appOrders(chat, code, "all")).find((o) => o.code.toUpperCase() === code.toUpperCase()) : null;
  await send(chat, d.html, L.orderActionsKb(row, APP()));
}
async function payShipList(chat: number, role: L.Role, go: "pay" | "ship") {
  const mine = role !== "quan_ly";
  const list = await appOrders(chat, "", go === "pay" ? "debt" : "ship", mine);
  const who = mine ? " của tôi" : "";
  await send(chat, go === "pay"
    ? L.fmtOrderList(list, `Đơn còn nợ${who}`, "Không có đơn nào còn nợ.")
    : L.fmtOrderList(list, `Đơn chờ giao${who}`, "Không có đơn nào chờ giao."), L.orderListKb(list, APP(), go));
}
async function salesMsg(chat: number, period: L.Period, scope: "me" | "all", role: L.Role) {
  const d = await rpc<never>("tg_app_sales", { p_chat: chat, p_period: period, p_scope: scope });
  return { html: L.fmtSales2(d), kb: L.salesKb(period, scope, role) };
}

// ---------- Webhook ----------
type Msg = {
  message_id: number; message_thread_id?: number; text?: string; caption?: string; chat: { id: number; type: string; is_forum?: boolean };
  from?: { id: number; username?: string; is_bot?: boolean }; reply_to_message?: { text?: string };
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
};

// ---------- Hoá đơn điện tử: kế toán gửi file XML / PDF vào group Việc (hoặc nhắn riêng bot) ----------
// Bot tải file, đọc XML, tìm đề nghị xuất hoá đơn khớp (mã DN ghi kèm, hoặc MST + số tiền), lưu vào kho riêng tư "hddt", gắn vào đơn.
async function onInvoiceFile(m: Msg, kind: "xml" | "pdf") {
  const chat = m.chat.id, doc = m.document!;
  const reply = (html: string) => tg("sendMessage", { chat_id: chat, ...(m.message_thread_id ? { message_thread_id: m.message_thread_id } : {}), text: html, parse_mode: "HTML", reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true }, link_preview_options: { is_disabled: true } });
  if ((doc.file_size ?? 0) > 10 * 1024 * 1024) { await reply("File quá 10 MB, bot không nhận."); return; }
  const f = await tg("getFile", { file_id: doc.file_id });
  const fp = (f.result as { file_path?: string } | undefined)?.file_path;
  if (!f.ok || !fp) { await reply("Không tải được file từ Telegram, gửi lại giúp nhé."); return; }
  const res = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${fp}`);
  if (!res.ok) { await reply("Không tải được file từ Telegram, gửi lại giúp nhé."); return; }
  const buf = new Uint8Array(await res.arrayBuffer());
  const meta: L.EInv = kind === "xml" ? (L.parseInvoiceXml(new TextDecoder().decode(buf)) ?? {}) : {};
  if (kind === "xml" && !meta.inv_no && meta.total == null) { await reply("File XML này không phải hoá đơn điện tử (không đọc được số hoá đơn, số tiền)."); return; }
  const code = L.invCode(m.caption);
  if (kind === "pdf" && !code) {
    // PDF không có số liệu: ghi kèm mã đề nghị, hoặc số hoá đơn đã gửi XML trước đó
    const no = (m.caption ?? doc.file_name ?? "").match(/\b(\d{1,8})\b/)?.[1];
    if (no) meta.inv_no = String(Number(no));
  }
  const hit = await rpc<{ ok: boolean; reason?: string; id?: number; code?: string; order_code?: string; partner?: string; warn?: string[] }>(
    "einvoice_match", { p: { code, ...meta } });
  if (!hit.ok || !hit.id) { await reply(L.esc(hit.reason ?? "Không tìm thấy đề nghị khớp.")); return; }
  const who = await rpc<{ role: string } | null>("tg_whoami", { p_chat: m.from?.id ?? chat });
  if (!who) { await reply("Bạn chưa liên kết tài khoản LeanDMS nên bot không gắn hoá đơn. Mở LeanDMS › Liên kết Telegram."); return; }
  const key = `${hit.id}/${Date.now()}-${kind}.${kind}`;
  const up = await db.storage.from("hddt").upload(key, buf, { contentType: kind === "xml" ? "text/xml" : "application/pdf", upsert: false });
  if (up.error) throw new Error("hddt upload: " + up.error.message);
  // actor_chat: người gửi (Telegram ký), máy chủ xét quyền theo tài khoản đã liên kết của người này
  await rpc("invoice_attach", { p_id: hit.id, p: { ...meta, [kind + "_path"]: key, via: "bot", note: (hit.warn ?? []).join(". "), actor_chat: m.from?.id ?? chat } });
  const warn = (hit.warn ?? []).length ? "\nLưu ý: " + L.esc((hit.warn ?? []).join(". ")) : "";
  await reply(`Đã gắn ${kind.toUpperCase()} hoá đơn${meta.inv_no ? " số " + L.esc(meta.inv_no) : ""} vào <b>${L.esc(hit.code)}</b> · đơn ${L.esc(hit.order_code)} · ${L.esc(hit.partner)}.${warn}`);
}

async function onMessage(m: Msg) {
  const chat = m.chat.id;
  // File hoá đơn: nhận ở group Việc, hoặc chat riêng của người đã liên kết
  const fk = m.document && !m.from?.is_bot ? L.isInvoiceFile(m.document.file_name, m.document.mime_type) : null;
  if (fk) {
    const ok = m.chat.type === "private"
      ? !!(await rpc<unknown>("tg_whoami", { p_chat: chat }))
      : String(chat) === String(await rpc<string | null>("tg_cfg", { p_key: "group_work_chat_id" }));
    if (ok) { await onInvoiceFile(m, fk); return; }
    if (m.chat.type === "private") { await send(chat, L.notLinked(), { remove_keyboard: true }); return; }
  }
  const intent = L.parse(m.text, m.reply_to_message?.text);

  // Group: chỉ nhận /bantin, /nhomviec của Quản lý; mọi thứ khác im lặng
  if (m.chat.type !== "private") {
    if ((intent.k === "news" || intent.k === "work") && m.from) {
      const ok = await rpc<boolean>("tg_set_group_kind", { p_actor: m.from.id, p_group: chat, p_kind: intent.k });
      if (!ok) { await send(chat, "Chỉ Quản lý đã liên kết tài khoản mới đặt được group."); return; }
      if (intent.k === "news") await setupNews(m.chat); else await setupWork(m.chat);
    }
    return;
  }
  if (m.from?.is_bot) return;
  if (!m.text) { await send(chat, "Bot đọc tin nhắn chữ và file hoá đơn điện tử (XML, PDF)."); return; }

  // Nút "Tạo đơn" ở group Việc dẫn về đây (t.me/bot?start=taodon): mở biểu mẫu
  if (intent.k === "start" && intent.arg === "taodon") {
    const app = env("TELEGRAM_APP_URL");
    await send(chat, app ? "Bấm nút dưới để mở biểu mẫu tạo đơn." : "Biểu mẫu tạo đơn chưa bật.",
      app ? { inline_keyboard: [[{ text: "Tạo đơn", web_app: { url: L.appUrl(app, "go=new") } }]] } : undefined);
    return;
  }
  if (intent.k === "start" && intent.arg) {
    const r = await rpc<{ ok: boolean; name?: string; reason?: string }>("tg_bind", { p_code: intent.arg, p_chat: chat, p_username: m.from?.username ?? "" });
    if (!r.ok) { await send(chat, L.esc(r.reason ?? "Không liên kết được.")); return; }
  }

  const who = await rpc<{ name: string; role: L.Role } | null>("tg_whoami", { p_chat: chat });
  if (!who) { await send(chat, L.notLinked(), { remove_keyboard: true }); return; }
  const kb = L.keyboard(who.role);

  switch (intent.k) {
    case "ignore": return;
    case "start": case "menu": case "help": {
      // Đặt nút "Mở app" cho riêng chat này: nút mặc định của bot có thể bị cấu hình BotFather giữ nhãn cũ
      const app = APP();
      if (app && intent.k !== "help") await tg("setChatMenuButton", { chat_id: chat, menu_button: { type: "web_app", text: "Mở app", web_app: { url: app } } }).catch(() => {});
      await send(chat, L.helpText(who.role, who.name), kb); return;
    }
    case "ask": await send(chat, L.ASK[intent.what], L.forceReply(intent.what)); return;
    case "my": await send(chat, (await lookup(intent.k, chat)).html, kb); return;
    case "sales": { const s = await salesMsg(chat, "month", "me", who.role); await send(chat, s.html, s.kb); return; }
    case "company": {
      if (who.role !== "quan_ly") { await send(chat, L.fmtCompany(null), kb); return; }
      const s = await salesMsg(chat, "month", "all", who.role); await send(chat, s.html, s.kb); return;
    }
    case "order": await findOrders(chat, intent.q); return;
    case "pay": case "ship": await payShipList(chat, who.role, intent.k); return;
    case "stockMenu": await send(chat, L.STOCK_MENU, L.stockKb(APP())); return;
    case "stock": case "debt": case "sold": await send(chat, (await lookup(intent.k, chat, intent.q, who.role)).html, kb); return;
    case "group": case "news": case "work":
      await send(chat, "Gõ lệnh này trong group: /bantin cho group Bản tin (bật Chủ đề trước), /nhomviec cho group Việc. Muốn gộp thành 1 group: gõ /bantin rồi /nhomviec trong cùng group đó, bot tạo thêm chủ đề \"Việc cần bấm\". Thêm bot vào group và cho quyền quản trị trước.", kb); return;
    case "unlink":
      await rpc("tg_unbind", { p_chat: chat });
      await send(chat, "Đã huỷ liên kết. Muốn dùng lại thì tạo mã mới trong LeanDMS.", { remove_keyboard: true });
      return;
    case "free": {
      // Gõ ngắn kiểu tên khách, SĐT, tên hàng (không phải câu hỏi): thử tra đơn trước, có kết quả thì trả luôn
      if (L.looksLikeSearch(intent.text) && (await appOrders(chat, intent.text.trim(), "all")).length) { await findOrders(chat, intent.text); return; }
      const r = await rpc<{ ok: boolean; waiting: number }>("tg_inbox_add", { p_chat: chat, p_text: intent.text });
      await send(chat, r.ok ? L.FREE_ACK(r.waiting) : `Đang có ${r.waiting} câu chờ trả lời. Chờ trợ lý trả lời bớt rồi gửi thêm nhé.`, kb);
      return;
    }
  }
}

// ---------- Nút bấm trong tin: duyệt giá, chốt đơn ----------
type Cb = { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number }; text?: string } };
type CbRes = { ok: boolean; done?: boolean; msg: string; line?: string };
async function onCallback(q: Cb) {
  const act = L.parseCallback(q.data);
  if (!act) { await tg("answerCallbackQuery", { callback_query_id: q.id }); return; }
  // Nút tra cứu (bản 8.5): người bấm phải đã liên kết; dữ liệu lọc theo quyền của chính người bấm
  if (act.k === "od" || act.k === "st" || act.k === "sl") {
    const who = await rpc<{ name: string; role: L.Role } | null>("tg_whoami", { p_chat: q.from.id });
    if (!who) { await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Chưa liên kết tài khoản LeanDMS.", show_alert: true }); return; }
    await tg("answerCallbackQuery", { callback_query_id: q.id });
    const chat = q.from.id;
    if (act.k === "od") await orderDetail(chat, act.code);
    else if (act.k === "st" && act.f === "q") await send(chat, L.ASK.stock, L.forceReply("stock"));
    else if (act.k === "st") {
      const f = act.f as L.StockFilter;
      await send(chat, L.fmtStockList(await rpc<never[]>("tg_app_stock", { p_chat: chat, p_q: "", p_filter: f }), f), L.stockKb(APP()));
    } else {
      // Đổi kỳ: sửa ngay tin cũ thay vì gửi tin mới, chat không bị dài ra
      const s = await salesMsg(chat, act.period, act.scope, who.role);
      const r = q.message ? await tg("editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, text: s.html, parse_mode: "HTML", reply_markup: s.kb, link_preview_options: { is_disabled: true } }) : { ok: false };
      if (!r.ok && !/not modified/.test(String((r as { description?: string }).description ?? ""))) await send(chat, s.html, s.kb);
    }
    return;
  }
  // Người bấm lấy từ q.from (Telegram ký), không từ dữ liệu nút: nút bị chuyển tiếp cho người khác cũng không vượt quyền
  const r = act.k === "approve"
    ? await rpc<CbRes>("tg_cb_approve", { p_chat: q.from.id, p_id: act.id, p_ok: act.ok })
    : await rpc<CbRes>("tg_cb_confirm", { p_chat: q.from.id, p_id: act.id });
  await tg("answerCallbackQuery", { callback_query_id: q.id, text: r.msg.slice(0, 190), show_alert: !r.ok && !r.done });
  // Xong hoặc đã có người xử lý: ghi kết quả vào tin gốc, bỏ nút (sửa tin không kèm reply_markup thì nút mất)
  if ((r.ok || r.done) && q.message?.text != null) {
    await tg("editMessageText", {
      chat_id: q.message.chat.id, message_id: q.message.message_id,
      text: `${q.message.text}\n\n${r.line ?? r.msg}`, link_preview_options: { is_disabled: true },
    });
  }
}

// ---------- Đặt group ----------
let botName = "";
async function botUsername() {
  if (!botName) { const r = await tg("getMe", {}); botName = (r.result as { username?: string } | undefined)?.username ?? ""; }
  return botName;
}

// Group Bản tin: có Chủ đề thì tạo đủ 4 chủ đề (đã có thì giữ), đăng lời giới thiệu im lặng vào từng chủ đề.
// Chỗ trao đổi dùng chủ đề General có sẵn (đổi tên "Trao đổi chung"), không tạo thêm chủ đề Chung để khỏi trùng.
async function setupNews(c: { id: number; is_forum?: boolean }) {
  if (!c.is_forum) {
    await send(c.id, "Đã đặt group này làm group Bản tin. Group chưa bật Chủ đề: Quản trị vào Cài đặt group, bật Chủ đề (Topics), rồi gõ lại /bantin để bot tạo 4 chủ đề. Tạm thời tin vẫn gửi vào đây, có tiền tố [Doanh số], [Nhắc việc]...");
    return;
  }
  const topics = await rpc<{ key: string; name: string; color: number; thread: number | null }[]>("tg_topics", {});
  const made: string[] = [], failed: string[] = [];
  for (const t of topics) {
    if (t.thread) continue;
    const r = await tg("createForumTopic", { chat_id: c.id, name: t.name, icon_color: t.color });
    const id = (r.result as { message_thread_id?: number } | undefined)?.message_thread_id;
    if (!r.ok || !id) { failed.push(t.name); continue; }
    await rpc("tg_set_topic", { p_topic: t.key, p_thread: id });
    made.push(t.name);
    if (L.TOPIC_INTRO[t.key]) await tg("sendMessage", { chat_id: c.id, message_thread_id: id, text: L.TOPIC_INTRO[t.key], disable_notification: true });
  }
  if (made.length) {
    await tg("editGeneralForumTopic", { chat_id: c.id, name: L.GENERAL_TOPIC });
    await tg("sendMessage", { chat_id: c.id, text: L.TOPIC_INTRO.chung, disable_notification: true });
  }
  await send(c.id, failed.length
    ? `Đã đặt group Bản tin. Chưa tạo được chủ đề: ${failed.join(", ")}. Cho bot quyền quản trị "Quản lý chủ đề" rồi gõ lại /bantin.`
    : `Đã đặt group này làm group Bản tin${made.length ? `, tạo ${made.length} chủ đề: ${made.join(", ")}` : `, ${topics.length} chủ đề đã sẵn sàng`}. Tin thường gom vào 1 tin "Hôm nay" mỗi chủ đề, chỉ kêu lúc 9h30, 17h30 và khi có cảnh báo.`);
}

// Group Việc: tin cần bấm (duyệt giá, hoá đơn) vào đây; ghim 1 tin có nút mở biểu mẫu tạo đơn.
// Bản 9.6: gõ /nhomviec trong chính group Bản tin (đã bật Chủ đề) = gộp 2 group: việc cần bấm vào chủ đề "Việc cần bấm".
async function setupWork(c: { id: number; is_forum?: boolean }) {
  const chat = c.id;
  let thread: number | undefined;
  if (c.is_forum && await rpc<boolean>("tg_merged", {}).catch(() => false)) {
    const topics = await rpc<{ key: string; name: string; color: number; thread: number | null }[]>("tg_topics", {});
    const t = topics.find((x) => x.key === "viec");
    if (t?.thread) thread = t.thread;
    else if (t) {
      const r = await tg("createForumTopic", { chat_id: chat, name: t.name, icon_color: t.color });
      const id = (r.result as { message_thread_id?: number } | undefined)?.message_thread_id;
      if (r.ok && id) { await rpc("tg_set_topic", { p_topic: "viec", p_thread: id }); thread = id; }
      else { await send(chat, `Chưa tạo được chủ đề "${t.name}". Cho bot quyền quản trị "Quản lý chủ đề" rồi gõ lại /nhomviec. Tạm thời việc cần bấm vẫn gửi vào group này.`); }
    }
  }
  const name = await botUsername();
  const intro = thread
    ? "[Việc] Chủ đề này nhận việc cần bấm: [Duyệt] giá vượt hạn mức, [Hoá đơn] cần xuất. Bấm xong tin tự ghi \"Đã xử lý\", nên nhìn là biết còn việc nào treo.\nKế toán gửi file XML (kèm PDF) hoá đơn vào đây, bot tự gắn vào đơn.\nTạo đơn: bấm nút dưới, biểu mẫu mở trong chat riêng với bot."
    : "[Việc] Group này nhận việc cần bấm: [Duyệt] giá vượt hạn mức, [Hoá đơn] cần xuất. Bấm xong tin tự ghi \"Đã xử lý\", nên nhìn là biết còn việc nào treo.\nTạo đơn: bấm nút dưới, biểu mẫu mở trong chat riêng với bot.";
  const r = await tg("sendMessage", { chat_id: chat, ...(thread ? { message_thread_id: thread } : {}), text: intro, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    ...(name ? { reply_markup: { inline_keyboard: [[{ text: "Tạo đơn", url: `https://t.me/${name}?start=taodon` }]] } } : {}) });
  const id = (r.result as { message_id?: number } | undefined)?.message_id;
  if (r.ok && id) await tg("pinChatMessage", { chat_id: chat, message_id: id, disable_notification: true });
}

// ---------- Tin "Hôm nay": gửi lần đầu (im lặng), sau đó chỉ sửa ----------
type Live = { key: string; chat_id: number; thread_id: number | null; message_id: number | null; text: string };
async function liveFlush() {
  const rows = await rpc<Live[]>("tg_live_claim", {});
  let n = 0;
  for (const r of rows ?? []) {
    const done = (mid: number | null, retry = false, lost = false) => rpc("tg_live_done", { p_key: r.key, p_message_id: mid, p_retry: retry, p_lost: lost });
    if (r.message_id) {
      const e = await tg("editMessageText", { chat_id: r.chat_id, message_id: r.message_id, text: r.text, link_preview_options: { is_disabled: true } }, false);
      if (e.ok || /not modified/i.test(e.description ?? "")) { await done(null); n++; }
      else if (/not found|can't be edited/i.test(e.description ?? "")) await done(null, false, true);   // tin bị xoá: lượt sau gửi tin mới
      else await done(null, true);
    } else {
      const s = await tg("sendMessage", {
        chat_id: r.chat_id, text: r.text, disable_notification: true, link_preview_options: { is_disabled: true },
        ...(r.thread_id ? { message_thread_id: r.thread_id } : {}),
      }, false);
      const mid = (s.result as { message_id?: number } | undefined)?.message_id ?? null;
      if (s.ok && mid) { await done(mid); n++; } else await done(null, true);
    }
    await sleep(60);
  }
  return n;
}

// ---------- Hàng gửi ----------
type Out = { id: number; chat_id: number; body: string; parse_mode: string; reply_markup: unknown; message_thread_id: number | null; urgent: boolean };
async function flush(limit = 25) {
  const rows = await rpc<Out[]>("tg_outbox_claim", { p_limit: limit });
  let sent = 0, failed = 0;
  const quiet = L.quietHour();
  for (const o of rows ?? []) {
    const r = await tg("sendMessage", {
      chat_id: o.chat_id, text: o.body, link_preview_options: { is_disabled: true },
      ...(o.parse_mode ? { parse_mode: o.parse_mode } : {}), ...(o.reply_markup ? { reply_markup: o.reply_markup } : {}),
      ...(o.message_thread_id ? { message_thread_id: o.message_thread_id } : {}),
      ...(quiet && !o.urgent ? { disable_notification: true } : {}),
    }, false);
    if (r.ok) { sent++; await rpc("tg_outbox_done", { p_id: o.id, p_ok: true, p_error: "", p_retry_after: null }); }
    else {
      failed++;
      const temp = r.error_code === 429 || r.error_code === 0 || (r.error_code ?? 0) >= 500;
      await rpc("tg_outbox_done", {
        p_id: o.id, p_ok: false, p_error: `${r.error_code} ${r.description ?? ""}`,
        p_retry_after: temp ? (r.parameters?.retry_after ?? 60) : null,
      });
      if (r.error_code === 429) break;   // cả bot đang bị giới hạn: dừng lượt này
    }
    await sleep(60);   // ~1 tin / 60 ms, dưới mức 30 tin/giây
  }
  return { sent, failed };
}

// ---------- Bản tin sáng / chiều ----------
// Chi phí $0: gợi ý theo quy tắc luôn có; có GEMINI_API_KEY (gói miễn phí) thì Gemini viết lại, chỉ nhận số đếm ẩn danh.
async function geminiNotes(kind: L.DigestKind, d: L.Digest): Promise<L.AiNotes | null> {
  const key = env("GEMINI_API_KEY");
  if (!key || !d.people.length) return null;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
      body: JSON.stringify(L.geminiBody(kind, d, env("GEMINI_MODEL") || "gemini-3.5-flash-lite")),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) { console.warn(`[gemini] lỗi ${r.status}`); return null; }   // 429 hết lượt miễn phí, 400 sai khoá...: dùng gợi ý quy tắc
    return L.parseAiNotes(L.geminiText(await r.json()), d);
  } catch (e) {
    console.warn(`[gemini] ${String(e)}`);
    return null;
  }
}

async function digest(kind: L.DigestKind, day: string) {
  const key = `bantin:${kind}:${day}`;
  if (!(await rpc<boolean>("tg_digest_claim", { p_key: key }))) return 0;
  const d = await rpc<L.Digest>("tg_digest", { p_day: day });
  const notes = L.mergeNotes(L.ruleNotes(kind, d), await geminiNotes(kind, d));
  const rows = d.people.filter((p) => p.chat_id).map((p) => ({
    chat_id: p.chat_id, body: L.fmtDigestPerson(kind, d, p, notes), parse_mode: "HTML", dedupe_key: `${key}:${p.id}`, topic: null as string | null,
  }));
  // Group Bản tin: gắn chủ đề để tin vào đúng Topic (tin riêng không có chủ đề)
  if (d.group_chat) rows.push({ chat_id: d.group_chat, body: L.fmtDigestGroup(kind, d, notes), parse_mode: "HTML", dedupe_key: `${key}:group`, topic: L.DIGEST_TOPIC[kind] });
  // Chưa có ai nhận (chưa đặt group, chưa ai liên kết): không đánh dấu xong. Chỗ giữ tự hết hạn sau 10 phút, cron thử lại trong khung giờ.
  if (!rows.length) return 0;
  const n = await rpc<number>("tg_enqueue", { p_rows: rows });
  await rpc("tg_digest_done", { p_key: key });
  return n;
}

async function cron(now = Date.now()) {
  const kind = L.digestDue(now);   // ngoài khung giờ: không làm gì; trong khung: mỗi buổi chỉ chạy 1 lần
  const queued = kind ? await digest(kind, L.vnDate(now)) : 0;
  const alerts = new Date(now).getUTCMinutes() % 15 === 0 ? await rpc<number>("tg_stock_alerts", {}) : 0;   // 15 phút / lần
  return { digest: kind && queued ? kind : null, queued, alerts, ...(await flush()), live: await liveFlush() };
}

async function setup() {
  // req.url bên trong Edge Function có thể là địa chỉ nội bộ, nên dựng từ SUPABASE_URL
  const hook = `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/telegram-bot`;
  const a = await tg("setWebhook", {
    url: hook, secret_token: env("TELEGRAM_WEBHOOK_SECRET"), allowed_updates: ["message", "callback_query"], max_connections: 10,
  });
  const b = await tg("setMyCommands", { commands: [
    { command: "menu", description: "Hiện các nút" },
    { command: "thutien", description: "Đơn còn nợ, ghi phiếu thu" },
    { command: "giaohang", description: "Đơn chờ giao, nhập số giao" },
    { command: "don", description: "Tra đơn theo khách, SĐT, tên hàng, mã" },
    { command: "ton", description: "Tồn kho: sắp hết, hết, chờ giao, theo tên" },
    { command: "congno", description: "Công nợ khách" },
    { command: "doanhso", description: "Doanh số theo kỳ" },
    { command: "banra", description: "Số đã bán trong tháng theo mặt hàng" },
    { command: "huongdan", description: "Hướng dẫn" },
    { command: "huylienket", description: "Huỷ liên kết tài khoản" },
  ], scope: { type: "all_private_chats" } });
  const c = await tg("setMyCommands", { commands: [
    { command: "bantin", description: "Quản lý: đặt group này làm group Bản tin (tự tạo 4 chủ đề)" },
    { command: "nhomviec", description: "Quản lý: đặt group này làm group Việc (duyệt, hoá đơn)" },
  ], scope: { type: "all_group_chats" } });
  // Nút menu "Mở app" trong chat riêng mở Mini App: menu Tạo đơn, Thu tiền, Giao hàng, Tra đơn, Tồn kho, Doanh số
  const app = env("TELEGRAM_APP_URL");
  if (app) await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Mở app", web_app: { url: app } } });
  // Cất khoá hẹn giờ vào Vault cho lịch pg_cron (không ai phải dán khoá tay)
  const vault = await rpc<boolean>("tg_vault_cron_secret", { p_secret: env("LEANDMS_CRON_SECRET") }).catch((e) => { console.warn("[setup] vault", e); return false; });
  const info = await tg("getWebhookInfo", {});
  return { webhook: a.ok, commands: b.ok && c.ok, vault, info: info.result };
}

// ---------- Claude Code (câu tự do) ----------
async function worker(body: Record<string, unknown>) {
  switch (body.action) {
    case "take": return await rpc("tg_inbox_take", { p_limit: Number(body.limit ?? 10) });
    case "tool": {
      const tool = String(body.tool) as Tool;
      if (!TOOLS.includes(tool)) throw new Error("Công cụ không có");
      // Người hỏi lấy từ câu hỏi đang xử lý, không nhận chat_id do trợ lý gửi lên: câu hỏi có lời dụ cũng không vượt quyền
      const chat = await rpc<number | null>("tg_inbox_chat", { p_id: Number(body.id) });
      if (!chat) throw new Error("Không có câu hỏi đang xử lý với id này");
      return (await lookup(tool, Number(chat), String(body.q ?? ""))).data;
    }
    case "answer": {
      const ok = await rpc<boolean>("tg_inbox_answer", { p_id: Number(body.id), p_reply: String(body.text ?? ""), p_skip: body.skip === true });
      return { ok, ...(await flush(10)) };
    }
    default: throw new Error("action phải là take, tool hoặc answer");
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Chỉ nhận POST" }, 405);
  const url = new URL(req.url);
  const task = url.searchParams.get("task") ?? "";
  try {
    if (task === "cron" || task === "setup") {
      if (!L.safeEqual(req.headers.get("x-leandms-cron"), env("LEANDMS_CRON_SECRET"))) return json({ error: "Không được phép" }, 403);
      return json(task === "cron" ? await cron() : await setup());
    }
    if (task === "worker") {
      if (!L.safeEqual(req.headers.get("x-leandms-worker"), env("LEANDMS_WORKER_SECRET"))) return json({ error: "Không được phép" }, 403);
      return json(await worker(await req.json().catch(() => ({}))));
    }
    if (!L.safeEqual(req.headers.get("X-Telegram-Bot-Api-Secret-Token"), env("TELEGRAM_WEBHOOK_SECRET"))) return json({ error: "Không được phép" }, 403);
  } catch (e) {
    console.error(`[${task}]`, e);
    return json({ error: String((e as Error).message ?? e) }, 500);
  }

  // Webhook: luôn trả 200 để Telegram không gửi lại mãi; lỗi thì ghi log và báo người dùng
  const update = await req.json().catch(() => null) as { update_id?: number; message?: Msg; callback_query?: Cb } | null;
  if (!update?.update_id) return json({ ok: true });
  try {
    if (!(await rpc<boolean>("tg_seen", { p_update: update.update_id }))) return json({ ok: true });   // đã xử lý rồi
    if (update.message) await onMessage(update.message);
    else if (update.callback_query) await onCallback(update.callback_query);
  } catch (e) {
    console.error("[webhook]", e);
    const chat = update.message?.chat;
    if (chat?.type === "private") await send(chat.id, "Bot gặp lỗi khi xử lý, anh/chị thử lại sau ít phút.").catch(() => {});
    if (update.callback_query) await tg("answerCallbackQuery", { callback_query_id: update.callback_query.id, text: "Bot gặp lỗi, thử lại sau ít phút." }).catch(() => {});
  }
  return json({ ok: true });
});
