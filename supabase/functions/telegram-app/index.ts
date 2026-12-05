// Hàm máy chủ cho Mini App tạo đơn của bot Telegram LeanDMS (Supabase Edge Function, gói Free).
// Mini App gửi initData của Telegram; hàm kiểm chữ ký HMAC bằng token bot rồi mới gọi SQL đúng người dùng đã liên kết.
// Deploy với Verify JWT TẮT (Mini App không có JWT Supabase; đã kiểm chữ ký Telegram).
// Biến môi trường: TELEGRAM_BOT_TOKEN (dùng chung với telegram-bot), APP_ORIGINS (tuỳ chọn, các origin được gọi, cách nhau dấu phẩy).
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const ORIGINS = (env("APP_ORIGINS") || "https://khanghbba-pixel.github.io,https://127.0.0.1:8443").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_AGE = 24 * 3600; // initData quá 24 giờ thì bắt mở lại

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(req) } });

const enc = new TextEncoder();
async function hmac(key: ArrayBuffer | Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Kiểm initData theo tài liệu Telegram: secret = HMAC_SHA256("WebAppData", token); hash = HMAC_SHA256(secret, data_check_string)
export async function verifyInitData(initData: string, token: string, now = Date.now() / 1000): Promise<number | null> {
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash") ?? "";
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), token);
  if (!safeEqual(hex(await hmac(secret, check)), hash)) return null;
  const auth = Number(p.get("auth_date") ?? 0);
  if (!auth || now - auth > MAX_AGE) return null;
  try { const u = JSON.parse(p.get("user") ?? "{}"); return Number.isSafeInteger(u.id) ? u.id : null; } catch { return null; }
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Chỉ nhận POST" }, 405);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const chat = await verifyInitData(String(body.initData ?? ""), env("TELEGRAM_BOT_TOKEN"));
  if (!chat) return json(req, { error: "Phiên Telegram không hợp lệ hoặc đã hết hạn. Đóng và mở lại biểu mẫu." }, 401);
  try {
    switch (body.action) {
      case "boot": {
        const d = await rpc("tg_app_boot", { p_chat: chat });
        return d ? json(req, d) : json(req, { error: "Chưa liên kết tài khoản LeanDMS. Mở LeanDMS › Tài khoản › Liên kết Telegram." }, 403);
      }
      case "quote":
        return json(req, await rpc("tg_app_quote", { p_chat: chat, p_customer: Number(body.customer), p_items: body.items ?? [] }));
      case "order":
        return json(req, await rpc("tg_app_order", {
          p_chat: chat, p_customer: Number(body.customer), p_items: body.items ?? [],
          p_note: String(body.note ?? "").slice(0, 500), p_confirm: body.confirm === true,
        }));
      // Bản 8.5: tra đơn, thu tiền, giao hàng, tồn kho, doanh số (supabase/07-telegram-thao-tac.sql)
      case "orders":
        return json(req, await rpc("tg_app_orders", {
          p_chat: chat, p_q: String(body.q ?? "").slice(0, 80), p_filter: String(body.filter ?? "all"),
          p_period: String(body.period ?? "all"), p_mine: body.mine === true,
        }));
      case "order_get":
        return json(req, await rpc("tg_app_order_get", { p_chat: chat, p_id: Number(body.id) }));
      case "pay":
        return json(req, await rpc("tg_app_pay", {
          p_chat: chat, p_order: Number(body.id), p_amount: Number(body.amount),
          p_method: String(body.method ?? "chuyen_khoan"), p_note: String(body.note ?? "").slice(0, 300),
        }));
      case "ship":
        return json(req, await rpc("tg_app_ship", { p_chat: chat, p_picking: Number(body.picking), p_lines: Array.isArray(body.lines) ? body.lines : [] }));
      case "received":
        return json(req, await rpc("tg_app_received", { p_chat: chat, p_order: Number(body.id) }));
      case "stock":
        return json(req, await rpc("tg_app_stock", { p_chat: chat, p_q: String(body.q ?? "").slice(0, 80), p_filter: String(body.filter ?? "all") }));
      case "sales":
        return json(req, await rpc("tg_app_sales", { p_chat: chat, p_period: String(body.period ?? "month"), p_scope: String(body.scope ?? "me") }));
      default:
        return json(req, { error: "Thao tác không hợp lệ" }, 400);
    }
  } catch (e) {
    console.error("[telegram-app]", e);
    return json(req, { error: String((e as Error).message ?? e) }, 400);
  }
});
