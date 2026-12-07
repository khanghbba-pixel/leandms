// Hàm máy chủ (Supabase Edge Function): Quản lý thêm thành viên, cấp mật khẩu tạm, xem lần đăng nhập gần nhất.
// Chạy trên máy chủ Supabase nên được dùng khoá quản trị (SUPABASE_SERVICE_ROLE_KEY, Supabase tự cấp),
// khoá này không bao giờ lộ ra giao diện.
// Bảo mật:
// - Chỉ nhận lời gọi từ địa chỉ app (biến môi trường ALLOWED_ORIGINS, cách nhau dấu phẩy; để trống thì dùng DEFAULT_ORIGINS bên dưới).
// - Người gọi phải đăng nhập và là Quản lý đang hoạt động.
// - Mật khẩu kiểm lại theo cùng quy tắc với giao diện; mật khẩu do Quản lý cấp luôn là mật khẩu tạm (bắt đổi lần đầu).
// Cách cài: xem HUONG-DAN.md mục 4.
import { createClient } from "npm:@supabase/supabase-js@2";

// Bản 7.0: để trống thì mặc định chỉ nhận trang GitHub Pages của app và máy cục bộ (trước đây nhận mọi nơi)
const DEFAULT_ORIGINS = "https://khanghbba-pixel.github.io,http://localhost:8000,http://127.0.0.1:8000";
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hits = new Map<string, number[]>();
function rateOk(uid: string): boolean {
  const now = Date.now(), arr = (hits.get(uid) ?? []).filter((t) => now - t < 600_000);
  if (arr.length >= 20) { hits.set(uid, arr); return false; }
  arr.push(now); hits.set(uid, arr); return true;
}

const COMMON = ["12345678", "123456789", "password", "matkhau", "qwerty123", "11111111", "88888888", "abc12345", "abcd1234", "admin123", "iloveyou", "leandms", "dolthai"];
function pwIssues(pw: string, email: string): string[] {
  const out: string[] = [];
  const low = pw.toLowerCase();
  if (pw.length < 10) out.push("ít nhất 10 ký tự");
  if (pw.length > 72) out.push("không quá 72 ký tự");
  if (!/[a-zA-ZÀ-ỹ]/.test(pw) || !/\d/.test(pw)) out.push("có cả chữ và số");
  const local = email.split("@")[0].toLowerCase();
  if (local.length >= 4 && low.includes(local)) out.push("không chứa tên email");
  if (COMMON.some((c) => low.includes(c)) || /^(.)\1+$/.test(pw)) out.push("không quá dễ đoán");
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const cors = corsFor(origin);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, ...SEC_HEADERS, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Chỉ nhận POST" }, 405);
  if (allowed.length && origin && !allowed.includes(origin)) return json({ error: "Không được phép" }, 403);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, (Deno.env.get("SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Người gọi phải đăng nhập và là Quản lý đang hoạt động
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: who } = await admin.auth.getUser(jwt);
    if (!who?.user) return json({ error: "Chưa đăng nhập" }, 401);
    // select("*") để chạy được cả khi prod chưa có cột no_settings (SQL 14)
    const { data: me } = await admin.from("profiles").select("*").eq("id", who.user.id).maybeSingle();
    if (!me || me.role !== "quan_ly" || !me.active) return json({ error: "Chỉ Quản lý được làm việc này" }, 403);
    // Bản 9.5: Quản lý không có quyền Cài đặt thì không tạo tài khoản, không đặt lại mật khẩu người khác
    if (me.no_settings) return json({ error: "Tài khoản của bạn không có quyền Cài đặt nên không quản lý thành viên được" }, 403);
    if (!rateOk(who.user.id)) return json({ error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút" }, 429);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    // 2a. Lần đăng nhập gần nhất của mọi thành viên (chỉ trả id + thời điểm)
    if (action === "dang_nhap") {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (error) return json({ error: error.message }, 400);
      return json({ users: data.users.map((u) => ({ id: u.id, last_sign_in_at: u.last_sign_in_at ?? null })) });
    }

    const password = String(body.password ?? "");

    // 2b. Tạo tài khoản mới với mật khẩu tạm (không cần gửi email)
    if (action === "tao") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const fullName = String(body.full_name ?? "").trim().slice(0, 120);
      const role = body.role === "quan_ly" ? "quan_ly" : "nhan_vien";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Email không hợp lệ" }, 400);
      if (!fullName) return json({ error: "Thiếu họ tên" }, 400);
      const iss = pwIssues(password, email);
      if (iss.length) return json({ error: "Mật khẩu cần " + iss.join(", ") }, 400);

      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (error) {
        const msg = /already|registered|exists/i.test(error.message) ? "Email này đã có tài khoản" : error.message;
        return json({ error: msg }, 400);
      }
      // Hồ sơ được trigger tạo sẵn với vai trò Nhân viên; cập nhật lại tên, vai trò và đánh dấu mật khẩu tạm
      const { error: e2 } = await admin.from("profiles")
        .upsert({ id: data.user.id, email, full_name: fullName, role, active: true, must_change_password: true });
      if (e2) return json({ error: e2.message }, 400);
      await admin.from("audit_log").insert({
        actor_id: who.user.id, action: "member_create", model: "profiles",
        after_data: { target_id: data.user.id, email, role },
      }).then(() => {}, () => {});
      return json({ ok: true, id: data.user.id });
    }

    // 2c. Cấp mật khẩu tạm mới cho một thành viên (quên mật khẩu)
    if (action === "dat_mat_khau") {
      const id = String(body.id ?? "").trim();
      if (!UUID_RE.test(id)) return json({ error: "Mã thành viên không hợp lệ" }, 400);
      const { data: target } = await admin.auth.admin.getUserById(id);
      if (!target?.user) return json({ error: "Không tìm thấy thành viên" }, 404);
      const iss = pwIssues(password, target.user.email ?? "");
      if (iss.length) return json({ error: "Mật khẩu cần " + iss.join(", ") }, 400);
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) return json({ error: error.message }, 400);
      await admin.from("profiles").update({ must_change_password: true }).eq("id", id);
      await admin.from("audit_log").insert({
        actor_id: who.user.id, action: "member_reset_pw", model: "profiles",
        after_data: { target_id: id },
      }).then(() => {}, () => {});
      return json({ ok: true });
    }

    return json({ error: "Thao tác không hợp lệ" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Lỗi máy chủ, thử lại sau" }, 500);
  }
});
