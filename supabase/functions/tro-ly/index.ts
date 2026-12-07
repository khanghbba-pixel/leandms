// Hàm máy chủ (Supabase Edge Function) "tro-ly": trợ lý hỏi đáp trong app LeanDMS.
// - Giữ khoá Gemini (secret GEMINI_CHAT_KEY, project Google AI Studio "LeanDMS Chatbot", gói miễn phí). Khoá không bao giờ ra giao diện.
// - CHỈ nhận câu hỏi đã che tên khách (K1, K2...), trả về ý định dạng JSON. Không đọc, không gửi dữ liệu bảng nào cho Google.
// - Model hết lượt (429) thì thử model kế tiếp trong cùng project (secret GEMINI_MODELS). Hết cả thì trả {intent:null},
//   app tự đoán ý bằng quy tắc nên vẫn trả lời được, chỉ kém linh hoạt hơn.
// - Chỉ người đã đăng nhập, đang hoạt động mới gọi được; tối đa 40 câu/giờ/người.
// Cài: xem tools/tro-ly/README.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as L from "./logic.ts";

const DEFAULT_ORIGINS = "https://khanghbba-pixel.github.io,http://localhost:8000,http://127.0.0.1:8000,http://127.0.0.1:8765";
const allowed = (Deno.env.get("ALLOWED_ORIGINS") || DEFAULT_ORIGINS).split(",").map((s) => s.trim()).filter(Boolean);
const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowed.includes(origin) ? origin : allowed[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const SEC_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
  "Cache-Control": "no-store",
};
const hits = new Map<string, number[]>();

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, ...SEC_HEADERS, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Chỉ nhận POST" }, 405);
  if (origin && !allowed.includes(origin)) return json({ error: "Không được phép" }, 403);

  try {
    // Không dùng khoá quản trị: đọc hồ sơ bằng chính phiên của người hỏi (RLS áp như trong app)
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Chưa đăng nhập" }, 401);
    const pub = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, pub, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });
    const { data: who } = await sb.auth.getUser(jwt);
    if (!who?.user) return json({ error: "Chưa đăng nhập" }, 401);
    const { data: me, error: meErr } = await sb.from("profiles").select("active").eq("id", who.user.id).maybeSingle();
    if (meErr) console.warn("[tro-ly] profiles:", meErr.message);
    if (!me?.active) return json({ error: "Tài khoản đã tắt" }, 403);
    if (!L.rateOk(hits, who.user.id)) return json({ intent: null, note: "Bạn hỏi nhiều quá, nghỉ chút rồi hỏi tiếp nhé." });

    const body = await req.json().catch(() => ({}));
    const q = String(body.q ?? "").trim().slice(0, 500);
    if (!q) return json({ error: "Thiếu câu hỏi" }, 400);

    const key = Deno.env.get("GEMINI_CHAT_KEY");
    if (!key) return json({ intent: null, note: "chua_co_khoa" });
    for (const model of L.modelList(Deno.env.get("GEMINI_MODELS"))) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(L.geminiBody(q, body.ctx, body.truoc)),
        signal: AbortSignal.timeout(12000),
      }).catch((e) => { console.warn(`[tro-ly] ${model}: ${String(e)}`); return null; });
      if (!r) continue;
      if (!r.ok) {
        console.warn(`[tro-ly] ${model}: ${r.status}`);
        if (L.tryNext(r.status)) continue;
        break;   // 400/401/403: khoá sai hoặc bị chặn, thử model khác cũng vậy
      }
      const intent = L.cleanIntent(L.geminiText(await r.json()));
      if (intent) return json({ intent, model, sk: L.SK_VERSION });
    }
    return json({ intent: null, note: "het_luot" });
  } catch (e) {
    console.error("[tro-ly]", e);
    return json({ intent: null, note: "loi" });
  }
});
