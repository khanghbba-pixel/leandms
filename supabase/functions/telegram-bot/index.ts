// Hàm máy chủ (Supabase Edge Function) cho bot Telegram của LeanDMS. Chạy 24/7, không tốn phí (gói Free).
// Ba lối vào, phân biệt bằng ?task=:
//   (không có)  Webhook Telegram gọi. Kiểm header X-Telegram-Bot-Api-Secret-Token.
//   cron        Supabase Cron gọi mỗi phút: nhắc giao hàng buổi sáng, gửi hàng tin chờ. Kiểm header x-leandms-cron.
//   setup       Gọi 1 lần sau khi deploy: đăng webhook, danh sách lệnh. Kiểm header x-leandms-cron.
//   worker      Claude Code trên máy Khang / Nhi: lấy câu tự do, tra cứu theo quyền người hỏi, trả lời. Kiểm header x-leandms-worker.
// Biến môi trường (Supabase › Edge Functions › Secrets): TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, LEANDMS_CRON_SECRET,
// LEANDMS_WORKER_SECRET. SUPABASE_URL và khoá service role do Supabase tự cấp, không bao giờ ra khỏi máy chủ.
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

// ---------- Webhook ----------
type Msg = {
  message_id: number; text?: string; chat: { id: number; type: string };
  from?: { id: number; username?: string; is_bot?: boolean }; reply_to_message?: { text?: string };
};

async function onMessage(m: Msg) {
  const chat = m.chat.id;
  const intent = L.parse(m.text, m.reply_to_message?.text);

  // Group: chỉ nhận /bangtin của Quản lý; mọi thứ khác im lặng (group chỉ là bảng tin)
  if (m.chat.type !== "private") {
    if (intent.k === "group" && m.from) {
      const ok = await rpc<boolean>("tg_set_group", { p_chat: m.from.id, p_group: chat });
      await send(chat, ok ? "Đã đặt group này làm bảng tin LeanDMS: đơn chốt, huỷ, giao xong sẽ báo ở đây (không kèm giá, số điện thoại)."
                          : "Chỉ Quản lý đã liên kết tài khoản mới đặt được group bảng tin.");
    }
    return;
  }
  if (m.from?.is_bot) return;
  if (!m.text) { await send(chat, "Bot hiện chỉ đọc tin nhắn chữ."); return; }

  if (intent.k === "start" && intent.arg) {
    const r = await rpc<{ ok: boolean; name?: string; reason?: string }>("tg_bind", { p_code: intent.arg, p_chat: chat, p_username: m.from?.username ?? "" });
    if (!r.ok) { await send(chat, L.esc(r.reason ?? "Không liên kết được.")); return; }
  }

  const who = await rpc<{ name: string; role: L.Role } | null>("tg_whoami", { p_chat: chat });
  if (!who) { await send(chat, L.notLinked(), { remove_keyboard: true }); return; }
  const kb = L.keyboard(who.role);

  switch (intent.k) {
    case "ignore": return;
    case "start": case "menu": case "help": await send(chat, L.helpText(who.role, who.name), kb); return;
    case "ask": await send(chat, L.ASK[intent.what], L.forceReply(intent.what)); return;
    case "my": case "sales": case "company": await send(chat, (await lookup(intent.k, chat)).html, kb); return;
    case "order": case "stock": case "debt": case "sold": await send(chat, (await lookup(intent.k, chat, intent.q, who.role)).html, kb); return;
    case "group": await send(chat, "Gõ /bangtin trong group muốn dùng làm bảng tin (thêm bot vào group trước).", kb); return;
    case "unlink":
      await rpc("tg_unbind", { p_chat: chat });
      await send(chat, "Đã huỷ liên kết. Muốn dùng lại thì tạo mã mới trong LeanDMS.", { remove_keyboard: true });
      return;
    case "free": {
      const r = await rpc<{ ok: boolean; waiting: number }>("tg_inbox_add", { p_chat: chat, p_text: intent.text });
      await send(chat, r.ok ? L.FREE_ACK(r.waiting) : `Đang có ${r.waiting} câu chờ trả lời. Chờ trợ lý trả lời bớt rồi gửi thêm nhé.`, kb);
      return;
    }
  }
}

// ---------- Hàng gửi ----------
type Out = { id: number; chat_id: number; body: string; parse_mode: string; reply_markup: unknown };
async function flush(limit = 25) {
  const rows = await rpc<Out[]>("tg_outbox_claim", { p_limit: limit });
  let sent = 0, failed = 0;
  for (const o of rows ?? []) {
    const r = await tg("sendMessage", {
      chat_id: o.chat_id, text: o.body, link_preview_options: { is_disabled: true },
      ...(o.parse_mode ? { parse_mode: o.parse_mode } : {}), ...(o.reply_markup ? { reply_markup: o.reply_markup } : {}),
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

async function cron() {
  const morning = L.vnHour() >= 7 ? await rpc<number>("tg_morning", {}) : 0;   // gọi nhiều lần trong ngày vẫn chỉ nhắc 1 lần
  return { morning, ...(await flush()) };
}

async function setup() {
  // req.url bên trong Edge Function có thể là địa chỉ nội bộ, nên dựng từ SUPABASE_URL
  const hook = `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/telegram-bot`;
  const a = await tg("setWebhook", {
    url: hook, secret_token: env("TELEGRAM_WEBHOOK_SECRET"), allowed_updates: ["message"], max_connections: 10,
  });
  const b = await tg("setMyCommands", { commands: [
    { command: "menu", description: "Hiện các nút" },
    { command: "don", description: "Tra đơn theo mã" },
    { command: "ton", description: "Tồn kho theo tên hoặc mã hàng" },
    { command: "congno", description: "Công nợ khách" },
    { command: "doanhso", description: "Doanh số tháng của tôi" },
    { command: "banra", description: "Số đã bán trong tháng theo mặt hàng" },
    { command: "huongdan", description: "Hướng dẫn" },
    { command: "huylienket", description: "Huỷ liên kết tài khoản" },
  ], scope: { type: "all_private_chats" } });
  const c = await tg("setMyCommands", { commands: [{ command: "bangtin", description: "Quản lý: đặt group này làm bảng tin" }], scope: { type: "all_group_chats" } });
  const info = await tg("getWebhookInfo", {});
  return { webhook: a.ok, commands: b.ok && c.ok, info: info.result };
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
  const update = await req.json().catch(() => null) as { update_id?: number; message?: Msg } | null;
  if (!update?.update_id) return json({ ok: true });
  try {
    if (!(await rpc<boolean>("tg_seen", { p_update: update.update_id }))) return json({ ok: true });   // đã xử lý rồi
    if (update.message) await onMessage(update.message);
  } catch (e) {
    console.error("[webhook]", e);
    const chat = update.message?.chat;
    if (chat?.type === "private") await send(chat.id, "Bot gặp lỗi khi xử lý, anh/chị thử lại sau ít phút.").catch(() => {});
  }
  return json({ ok: true });
});
