// Trợ lý LeanDMS: phần thuần (không gọi mạng), chạy được cả Deno lẫn Node để kiểm thử.
// Nguyên tắc dữ liệu (Khang chốt 05/12/2026): Gemini gói miễn phí CHỈ đọc câu hỏi để đoán ý.
// Tên khách đã được app thay bằng mã K1, K2... trước khi gửi; số liệu do app tự tra trên trình duyệt, không gửi lên Google.

export const INTENTS = ["don_cua_toi", "tra_don", "ton_kho", "cho_xuat", "cong_no", "thu_tien", "chua_hoa_don", "doanh_so", "ban_chay", "khach", "viec", "huong_dan", "chao", "khong_ro"] as const;
export type IntentKind = typeof INTENTS[number];
export const PERIODS = ["hom_nay", "7_ngay", "thang_nay", "thang_truoc", "quy_nay", "nam_nay", "tat_ca"] as const;
export const STOCK_FILTERS = ["tat_ca", "sap_het", "het"] as const;

// Ngữ cảnh theo bộ phận (Khang chốt 06/12/2026): 1 khoá, nhiều ngữ cảnh. Ngữ cảnh chỉ giúp Gemini hiểu đúng nghĩa câu hỏi
// theo nghiệp vụ; quyền xem số liệu vẫn do vai trò + RLS quyết định ở app.
export const CONTEXTS = {
  ban_hang: "Bán hàng: người hỏi là nhân viên kinh doanh, quan tâm đơn của mình, tồn kho để báo khách, công nợ khách mình phụ trách, doanh số của mình.",
  kho: "Kho: người hỏi là thủ kho, quan tâm tồn kho, hàng sắp hết, phiếu xuất đang chờ giao. 'Đơn chờ', 'cần xuất', 'chưa giao' nghĩa là cho_xuat.",
  tai_chinh: "Tài chính: người hỏi là kế toán, quan tâm công nợ, tiền đã thu, lần giao chưa xuất hoá đơn. 'Thu được bao nhiêu' nghĩa là thu_tien; 'nợ' nghĩa là cong_no.",
  quan_ly: "Quản lý: người hỏi là quản lý, hỏi được mọi mảng; doanh số hiểu là của cả công ty.",
} as const;
export type Ctx = keyof typeof CONTEXTS;
export const ctxOf = (v: unknown): Ctx => (Object.keys(CONTEXTS).includes(String(v)) ? String(v) : "ban_hang") as Ctx;

export type Intent = {
  y: IntentKind;
  ma_don?: string;
  tu_khoa?: string;
  khach?: string;
  ky?: typeof PERIODS[number];
  loc_ton?: typeof STOCK_FILTERS[number];
  tra_loi?: string;
};

// Mặc định 1 project Google AI Studio "LeanDMS Chatbot"; model này hết lượt (429) thì sang model sau trong CÙNG project
// (mỗi model có hạn mức miễn phí riêng). Đổi danh sách bằng secret GEMINI_MODELS, cách nhau dấu phẩy.
export const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
export const modelList = (env?: string | null) => {
  const l = String(env ?? "").split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9.\-]+$/i.test(s));
  return l.length ? l : DEFAULT_MODELS;
};

// Lỗi nào thì thử model kế tiếp: hết lượt, quá tải, model không có. Lỗi khoá (400/401/403) thì dừng luôn.
export const tryNext = (status: number) => status === 429 || status === 404 || status >= 500;

export const MAX_Q = 300;

export const SYSTEM = [
  "Bạn là bộ phân loại câu hỏi cho LeanDMS, phần mềm bán hàng, kho, công nợ của công ty phân phối dụng cụ điện NTK.",
  "Nhiệm vụ: đọc câu hỏi tiếng Việt (có thể không dấu, viết tắt) và trả về JSON đúng schema, không giải thích.",
  "Tên khách hàng trong câu đã được thay bằng mã dạng K1, K2...: giữ nguyên mã đó ở trường khach.",
  "Ý định:",
  "- don_cua_toi: đơn của tôi, đơn đang chờ, việc đơn hàng của mình.",
  "- tra_don: hỏi 1 đơn cụ thể theo mã DH... (điền ma_don dạng DH00093).",
  "- ton_kho: còn hàng không, tồn bao nhiêu, hàng sắp hết, hết hàng (tu_khoa = tên/mã sản phẩm nếu có; loc_ton = sap_het | het | tat_ca).",
  "- cho_xuat: phiếu xuất kho đang chờ giao, đơn đã chốt chưa xuất, hôm nay cần giao gì.",
  "- cong_no: khách nợ bao nhiêu, ai còn nợ, công nợ (khach = mã K nếu có).",
  "- thu_tien: đã thu được bao nhiêu tiền, tiền về, phiếu thu (ky = khoảng thời gian).",
  "- chua_hoa_don: lần giao/phiếu xuất chưa đề nghị hoặc chưa xuất hoá đơn.",
  "- doanh_so: doanh số, doanh thu, bán được bao nhiêu tiền (ky = khoảng thời gian).",
  "- ban_chay: bán chạy, bán nhiều nhất, sản phẩm nào bán được nhiều (ky).",
  "- khach: hỏi thông tin chung 1 khách (mua gì, lần cuối mua khi nào) (khach = mã K).",
  "- viec: việc cần làm, nhắc việc, lịch gọi khách hôm nay.",
  "- huong_dan: hỏi cách dùng phần mềm (tạo đơn, thu tiền, xuất kho, xuất hoá đơn...). Viết tra_loi ngắn (tối đa 5 bước, mỗi bước 1 dòng) dựa trên HƯỚNG DẪN bên dưới; không bịa menu không có.",
  "- chao: chào hỏi, cảm ơn. tra_loi 1 câu ngắn, thân thiện.",
  "- khong_ro: câu không thuộc các ý trên (kể cả hỏi kiến thức ngoài, yêu cầu viết văn, lập trình): không trả lời nội dung đó.",
  "ky: hom_nay | 7_ngay | thang_nay | thang_truoc | quy_nay | nam_nay | tat_ca. Không nói rõ thì thang_nay.",
  "Không bao giờ bịa số liệu: con số do phần mềm tự tra.",
  "HƯỚNG DẪN dùng LeanDMS:",
  "- Tạo đơn: Bán hàng > Đơn bán > + Tạo mới, chọn khách, thêm dòng hàng, Lưu. Báo giá xong bấm Xác nhận đơn (chốt) để giữ hàng và sinh phiếu xuất kho.",
  "- Giá dưới mức cho phép thì đơn chờ Quản lý duyệt giá (duyệt trong app hoặc nút trên Telegram).",
  "- Xuất kho/giao hàng: mở đơn > Xuất kho, nhập số thực giao; giao thiếu thì phần còn lại thành phiếu chờ giao lần sau.",
  "- Hoá đơn điện tử: trên phiếu đã giao bấm Đề nghị xuất hoá đơn (DN....); kế toán xuất xong gửi file XML vào nhóm Telegram Việc kèm mã DN, bot tự gắn vào đơn.",
  "- Thu tiền: mở đơn > Thu tiền, nhập số tiền, hình thức; hoặc Kế toán > Phiếu thu.",
  "- Công nợ: Kế toán > Công nợ khách hàng. Tồn kho: Kho vận > Tồn kho. Báo cáo: menu Báo cáo của từng module.",
  "- Hoa hồng CTV: Hoa hồng > Đối soát CTV. Check-in viếng thăm: nút Check-in trên thanh trên cùng.",
].join("\n");

export const SCHEMA = {
  type: "OBJECT",
  properties: {
    y: { type: "STRING", enum: [...INTENTS] },
    ma_don: { type: "STRING" },
    tu_khoa: { type: "STRING" },
    khach: { type: "STRING" },
    ky: { type: "STRING", enum: [...PERIODS] },
    loc_ton: { type: "STRING", enum: [...STOCK_FILTERS] },
    tra_loi: { type: "STRING" },
  },
  required: ["y"],
};

// Che thêm ở máy chủ (phòng khi app chưa che): số điện thoại, email, mã số thuế dài
export function scrub(q: string): string {
  return String(q ?? "")
    .slice(0, MAX_Q)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/g, "[sđt]")
    .replace(/\b\d{10,14}\b/g, "[số]");
}

export function geminiBody(q: string, ctx: unknown = "ban_hang") {
  return {
    systemInstruction: { parts: [{ text: SYSTEM + "\nNGỮ CẢNH hiện tại: " + CONTEXTS[ctxOf(ctx)] + " Câu mơ hồ thì hiểu theo ngữ cảnh này." }] },
    contents: [{ role: "user", parts: [{ text: scrub(q) }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 400, responseMimeType: "application/json", responseSchema: SCHEMA },
  };
}

export function geminiText(j: unknown): string {
  // deno-lint-ignore no-explicit-any
  const p = (j as any)?.candidates?.[0]?.content?.parts;
  return Array.isArray(p) ? p.map((x: { text?: string }) => x?.text ?? "").join("") : "";
}

const pick = <T extends readonly string[]>(v: unknown, list: T): T[number] | undefined =>
  (list as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : undefined;

// Làm sạch kết quả model: chỉ giữ trường hợp lệ, cắt độ dài, mã đơn đúng dạng, khách đúng dạng K<n>
export function cleanIntent(raw: unknown): Intent | null {
  let o: Record<string, unknown>;
  try { o = typeof raw === "string" ? JSON.parse(raw) : (raw as Record<string, unknown>); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  const y = pick(o.y, INTENTS);
  if (!y) return null;
  const out: Intent = { y };
  const m = String(o.ma_don ?? "").toUpperCase().replace(/\s/g, "").match(/^DH(\d{1,8})$/);
  if (m) out.ma_don = "DH" + m[1].padStart(5, "0");
  const k = String(o.khach ?? "").toUpperCase().match(/^K\d{1,4}$/);
  if (k) out.khach = k[0];
  const tk = String(o.tu_khoa ?? "").trim().slice(0, 60);
  if (tk) out.tu_khoa = tk;
  const ky = pick(o.ky, PERIODS); if (ky) out.ky = ky;
  const lt = pick(o.loc_ton, STOCK_FILTERS); if (lt) out.loc_ton = lt;
  if (y === "huong_dan" || y === "chao") {
    const t = String(o.tra_loi ?? "").trim().slice(0, 800);
    if (t) out.tra_loi = t;
  }
  if (y === "tra_don" && !out.ma_don) out.y = "don_cua_toi";
  return out;
}

// Giới hạn lượt hỏi mỗi người (bộ nhớ của 1 phiên máy chủ, đủ chặn bấm liên tục)
export function rateOk(log: Map<string, number[]>, uid: string, now = Date.now(), perHour = 40): boolean {
  const a = (log.get(uid) ?? []).filter((t) => now - t < 3600e3);
  if (a.length >= perHour) { log.set(uid, a); return false; }
  a.push(now); log.set(uid, a);
  return true;
}
