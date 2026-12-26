// Hàm máy chủ "day-thong-bao" của LeanDMS: đẩy 1 thông báo trong app lên mọi máy người nhận đã bật (Web Push, miễn phí).
// Lối vào: POST {id} từ trigger notif_push (SQL 24) qua pg_net. Kiểm header x-leandms-cron (như cron Telegram).
// Biến môi trường (Supabase › Edge Functions › Secrets): LEANDMS_CRON_SECRET (đã có), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// SUPABASE_URL và khoá service role do Supabase tự cấp. Deploy với --no-verify-jwt (pg_net không gửi JWT; đã có header bí mật).
// Nội dung đẩy chỉ gồm tên chứng từ và một câu ngắn; đi qua máy chủ thông báo của Apple / Google ở dạng đã mã hoá đầu cuối.
import { createClient } from "npm:@supabase/supabase-js@2";
import { send, vapidKey } from "./webpush.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const PUB = env("VAPID_PUBLIC_KEY");
const SUBJECT = env("VAPID_SUBJECT") || "https://khanghbba-pixel.github.io/leandms/";
let KEY: CryptoKey | null = null;

const TOPIC: Record<string, string> = {
  viec: "Việc của tôi", theo_doi: "Chứng từ theo dõi", don_hang: "Đơn hàng", gop_y: "Góp ý", thu_chi: "Thu chi", he_thong: "LeanDMS",
};
const HREF: Record<string, string> = {
  order: "ban-hang/", purchase: "mua-hang/", customer: "khach-hang/", supplier: "nha-cung-cap/", product: "san-pham/",
  warranty: "bao-hanh/", picking: "kho/phieu/", count: "kho/kiem-ke/", feedback: "gop-y/",
  web_don: "don-web/", web_yeu_cau: "don-web/yeu-cau/",
};
const ACT: Record<string, string> = {
  todo: "Việc cần làm", call: "Gọi điện", zalo: "Gửi Zalo", email: "Gửi email", visit: "Đi thăm khách", meeting: "Gặp mặt", remind: "Nhắc nhở", upload: "Tải chứng từ",
};
type Val = { f?: string; label?: string; old?: unknown; new?: unknown };
type Notif = { id: number; profile_id: string; model: string | null; res_id: number | null; res_name: string; kind: string; body: string; values: Val[] | null; author_id: string | null; topic: string };

const vs = (x: unknown) => (x === "" || x == null ? "(trống)" : String(x));
function text(n: Notif): string {
  const v = n.values || [];
  if (n.kind === "tracking") return v.map((x) => `${x.label}: ${vs(x.old)} → ${vs(x.new)}`).join("; ");
  if (n.kind === "activity") {
    const t = v.find((x) => x.f === "type")?.new as string | undefined;
    return `Giao cho bạn: ${ACT[t || ""] || "Hoạt động"}${n.body ? " - " + n.body : ""}`;
  }
  if (n.kind === "activity_done") return `Đã xong${n.body ? ": " + n.body : ""}`;
  if (n.kind === "note") return "Nhắc bạn: " + n.body;
  return n.body;
}
function href(n: Notif): string {
  if (n.model === "payment") return "#/cong-no/phieu?loai=thu";
  if (n.model && HREF[n.model] && n.res_id) return "#/" + HREF[n.model] + n.res_id;
  return "#/hop-thu";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const secret = env("LEANDMS_CRON_SECRET");
  if (!secret || req.headers.get("x-leandms-cron") !== secret) return new Response("forbidden", { status: 403 });
  if (!PUB || !env("VAPID_PRIVATE_KEY")) return new Response("thiếu khoá VAPID", { status: 500 });
  KEY ??= await vapidKey(PUB, env("VAPID_PRIVATE_KEY"));

  const { id } = await req.json().catch(() => ({ id: 0 }));
  const { data: n } = await db.from("notifications").select("*").eq("id", Number(id) || 0).maybeSingle<Notif>();
  if (!n || (n as unknown as { is_trial?: boolean }).is_trial) return Response.json({ sent: 0 });
  const { data: me } = await db.from("profiles").select("active").eq("id", n.profile_id).maybeSingle();
  if (!me?.active) return Response.json({ sent: 0 });
  const [{ data: subs }, { data: author }, { count }] = await Promise.all([
    db.from("push_subs").select("id, endpoint, p256dh, auth, fail_count").eq("profile_id", n.profile_id),
    n.author_id && n.author_id !== n.profile_id ? db.from("profiles").select("full_name").eq("id", n.author_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from("notifications").select("id", { count: "exact", head: true }).eq("profile_id", n.profile_id).eq("read", false),
  ]);
  if (!subs?.length) return Response.json({ sent: 0 });

  const who = (author as { full_name?: string } | null)?.full_name;
  const data = {
    title: `${TOPIC[n.topic] || "LeanDMS"} · ${n.res_name || "Việc chung"}`.slice(0, 120),
    body: `${who ? who + ": " : ""}${text(n)}`.slice(0, 240),
    url: href(n), tag: `n${n.id}`, id: n.id, topic: n.topic, unread: count ?? 0,
  };
  const urgency = n.topic === "viec" || n.topic === "he_thong" ? "high" : "normal";
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const r = await send(s, data, { key: KEY!, publicKey: PUB, subject: SUBJECT }, { urgency });
      if (r.status >= 200 && r.status < 300) {
        sent++;
        await db.from("push_subs").update({ last_ok_at: new Date().toISOString(), fail_count: 0 }).eq("id", s.id);
      } else if (r.status === 404 || r.status === 410 || (s.fail_count ?? 0) >= 9) {
        await db.from("push_subs").delete().eq("id", s.id); // máy đã huỷ đăng ký hoặc lỗi mãi
      } else {
        console.log("push lỗi", r.status, r.text);
        await db.from("push_subs").update({ fail_count: (s.fail_count ?? 0) + 1 }).eq("id", s.id);
      }
    } catch (e) {
      console.log("push lỗi", String(e));
    }
  }));
  return Response.json({ sent });
});
