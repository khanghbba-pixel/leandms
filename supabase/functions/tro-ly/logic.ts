// Trợ lý LeanDMS: phần thuần (không gọi mạng), chạy được cả Deno lẫn Node để kiểm thử.
// Nguyên tắc dữ liệu (Khang chốt 05/12/2026): Gemini gói miễn phí CHỈ đọc câu hỏi để đoán ý.
// Tên khách đã được app thay bằng mã K1, K2... trước khi gửi; số liệu do app tự tra trên trình duyệt, không gửi lên Google.

// Bản 9.4: danh mục KỸ NĂNG (giống danh sách công cụ của MCP): mỗi kỹ năng có mã và mô tả khi nào dùng, điền trường nào.
// Lời nhắc cho Gemini dựng từ danh mục này; app (js/tro-ly.js, bảng SK) có đúng các mã này và tự chạy kỹ năng trên dữ liệu đã tải.
export const SK_VERSION = 2;
export const SKILLS = [
  { id: "don_cua_toi", mo_ta: "đơn của tôi, đơn đang chờ, việc đơn hàng của mình." },
  { id: "tra_don", mo_ta: "hỏi 1 đơn cụ thể theo mã DH... (điền ma_don dạng DH00093)." },
  { id: "ds_don", mo_ta: "danh sách đơn theo điều kiện: trang_thai (moi = báo giá chưa chốt | da_xac_nhan = đã chốt | dang_giao = đã xuất kho | hoan_tat = đã giao | huy), kỳ, khach, nhan_vien; chua_thu = true nếu hỏi đơn chưa thu đủ tiền. Ví dụ 'đơn hôm qua', 'báo giá chưa chốt tuần này'." },
  { id: "ton_kho", mo_ta: "còn hàng không, tồn bao nhiêu, hàng sắp hết, hết hàng (tu_khoa = tên/mã sản phẩm, thương hiệu hoặc nhóm hàng nếu có; loc_ton = sap_het | het | tat_ca)." },
  { id: "gia_sp", mo_ta: "giá bán hoặc thông tin 1 sản phẩm (tu_khoa = tên/mã sản phẩm). Hỏi giá vốn, lợi nhuận thì là khong_ro." },
  { id: "cho_xuat", mo_ta: "phiếu xuất kho đang chờ giao, đơn đã chốt chưa xuất, hôm nay cần giao gì." },
  { id: "tra_phieu", mo_ta: "hỏi 1 phiếu kho theo mã PX... (điền ma_phieu dạng PX00012)." },
  { id: "cong_no", mo_ta: "khách nợ bao nhiêu, ai còn nợ, công nợ (khach = mã K nếu có; so_ngay = số ngày nếu hỏi nợ trên N ngày)." },
  { id: "phai_tra", mo_ta: "công ty còn phải trả nhà cung cấp nào, nợ nhà cung cấp." },
  { id: "thu_tien", mo_ta: "đã thu được bao nhiêu tiền, tiền về, phiếu thu (kỳ)." },
  { id: "chua_hoa_don", mo_ta: "lần giao/phiếu xuất chưa đề nghị hoặc chưa xuất hoá đơn." },
  { id: "doanh_so", mo_ta: "doanh số, doanh thu, bán được bao nhiêu tiền (kỳ; so_sanh = true nếu hỏi so với kỳ trước, tăng hay giảm)." },
  { id: "ban_chay", mo_ta: "bán chạy, bán nhiều nhất, sản phẩm nào bán được nhiều (kỳ)." },
  { id: "khach", mo_ta: "hỏi thông tin chung 1 khách: mua gì, lần cuối mua khi nào, số điện thoại, địa chỉ, ai phụ trách (khach = mã K)." },
  { id: "top_khach", mo_ta: "khách mua nhiều nhất, khách lớn nhất, xếp hạng khách theo doanh số, khách VIP (kỳ). Hỏi nợ thì là cong_no, không phải top_khach." },
  { id: "vong_doi", mo_ta: "khách theo vòng đời mua hàng: loai = lau (lâu rồi chưa mua) | moi (khách mới) | tiem_nang (chưa mua lần nào) | nguy_co | ngu_dong | mat; so_ngay nếu nói rõ 'hơn N ngày chưa mua'." },
  { id: "thong_ke", mo_ta: "câu thống kê, so sánh, xếp hạng, nhóm theo, hoặc có điều kiện lọc mà các kỹ năng trên không đủ. Điền:" },
  { id: "chi_tieu", mo_ta: "chỉ tiêu doanh số tháng, đạt bao nhiêu phần trăm, KPI, còn thiếu bao nhiêu (kỳ = tháng muốn xem)." },
  { id: "hoa_hong", mo_ta: "hoa hồng của tôi hoặc của mọi người theo kỳ." },
  { id: "vieng_tham", mo_ta: "viếng thăm, check-in khách: bao nhiêu lượt, đã ghé ai (kỳ, khach)." },
  { id: "bao_hanh", mo_ta: "phiếu bảo hành đang xử lý (tu_khoa = sản phẩm, khach nếu có)." },
  { id: "viec", mo_ta: "việc cần làm, nhắc việc, lịch gọi khách hôm nay." },
  { id: "tong_quan", mo_ta: "hỏi tình hình chung, tóm tắt hôm nay, có gì cần chú ý." },
  { id: "mo_man", mo_ta: "muốn mở 1 màn hình hoặc báo cáo trong app (tu_khoa = tên màn hình, vd 'báo cáo dòng tiền')." },
  { id: "huong_dan", mo_ta: "hỏi cách dùng phần mềm (tạo đơn, thu tiền, xuất kho, xuất hoá đơn...). Viết tra_loi ngắn (tối đa 5 bước, mỗi bước 1 dòng) dựa trên HƯỚNG DẪN bên dưới; không bịa menu không có." },
  { id: "chao", mo_ta: "chào hỏi, cảm ơn. tra_loi 1 câu ngắn, thân thiện." },
  { id: "gioi_thieu", mo_ta: "hỏi trợ lý là ai, làm được gì, hỏi được những gì, có chức năng gì." },
  { id: "khong_ro", mo_ta: "câu không thuộc các kỹ năng trên (kể cả hỏi kiến thức ngoài, yêu cầu viết văn, lập trình, giá vốn, lợi nhuận): không trả lời nội dung đó." },
] as const;
export const INTENTS = SKILLS.map((k) => k.id) as unknown as readonly ["don_cua_toi", "tra_don", "ds_don", "ton_kho", "gia_sp", "cho_xuat", "tra_phieu", "cong_no", "phai_tra", "thu_tien", "chua_hoa_don", "doanh_so", "ban_chay", "khach", "top_khach", "vong_doi", "thong_ke", "chi_tieu", "hoa_hong", "vieng_tham", "bao_hanh", "viec", "tong_quan", "mo_man", "huong_dan", "chao", "gioi_thieu", "khong_ro"];
export type IntentKind = typeof INTENTS[number];
export const PERIODS = ["hom_nay", "hom_qua", "tuan_nay", "tuan_truoc", "7_ngay", "30_ngay", "thang_nay", "thang_truoc", "quy_nay", "quy_truoc", "nam_nay", "nam_truoc", "tat_ca"] as const;
export const ORDER_STATES = ["moi", "da_xac_nhan", "dang_giao", "hoan_tat", "huy"] as const;
export const LIFE_KINDS = ["lau", "moi", "tiem_nang", "nguy_co", "ngu_dong", "mat"] as const;
export const STOCK_FILTERS = ["tat_ca", "sap_het", "het"] as const;
// Bản 9.1.2: thống kê linh hoạt = đo gì (do) × nhóm theo gì (theo) × lọc × kỳ. App tự tính, Gemini chỉ tách câu hỏi ra các trường này.
export const MEASURES = ["doanh_so", "so_don", "so_luong", "cong_no", "thu_tien"] as const;
export const GROUPS = ["khong", "khach", "san_pham", "nhan_vien", "tinh", "thuong_hieu", "nhom_sp", "thang", "ngay"] as const;
export const SORTS = ["giam", "tang"] as const;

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
  do?: typeof MEASURES[number];
  theo?: typeof GROUPS[number];
  sap_xep?: typeof SORTS[number];
  gioi_han?: number;
  tinh?: string;
  nhan_vien?: string;
  tu_ngay?: string;
  den_ngay?: string;
  so_sanh?: boolean;
  trang_thai?: typeof ORDER_STATES[number];
  loai?: typeof LIFE_KINDS[number];
  so_ngay?: number;
  chua_thu?: boolean;
  cua_toi?: boolean;
  ma_phieu?: string;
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

const THONG_KE = [
  "  do = doanh_so (tiền bán) | so_don (số đơn) | so_luong (số cái/bộ bán ra) | cong_no (còn nợ) | thu_tien (tiền đã thu);",
  "  theo = khach | san_pham | nhan_vien | tinh | thuong_hieu | nhom_sp | thang | ngay | khong (chỉ cần 1 con số tổng);",
  "  sap_xep = giam (nhiều nhất, cao nhất, top) | tang (ít nhất, thấp nhất); gioi_han = số dòng muốn xem (mặc định 10, 'nhất' số ít thì 1);",
  "  lọc: tu_khoa = tên/mã sản phẩm, thương hiệu hoặc nhóm hàng; khach = mã K; tinh = tên tỉnh/thành; nhan_vien = tên nhân viên bán hàng.",
  "  Ví dụ: 'tỉnh nào mua nhiều nhất' -> do=doanh_so, theo=tinh. 'máy mài bán cho những ai' -> do=so_luong, theo=khach, tu_khoa=máy mài.",
  "  'nhân viên nào bán giỏi nhất quý này' -> do=doanh_so, theo=nhan_vien, ky=quy_nay, gioi_han=1. 'doanh số từng tháng năm nay' -> theo=thang, ky=nam_nay.",
  "  'K1 hay mua gì' -> do=so_luong, theo=san_pham, khach=K1, ky=tat_ca. 'khách ở Cần Thơ nợ bao nhiêu' -> do=cong_no, theo=khach, tinh=Cần Thơ.",
  "  'tháng này Bosch bán được bao nhiêu' -> do=doanh_so, theo=khong, tu_khoa=Bosch. 'bao nhiêu đơn hôm nay' -> do=so_don, theo=khong, ky=hom_nay.",
  "  Câu đơn giản 'doanh số tháng này' vẫn là doanh_so; 'khách nào còn nợ' vẫn là cong_no.",
];

export const SYSTEM = [
  "Bạn là bộ chọn kỹ năng cho trợ lý của LeanDMS, phần mềm bán hàng, kho, công nợ của công ty phân phối dụng cụ điện NTK.",
  "Nhiệm vụ: đọc câu hỏi tiếng Việt (có thể không dấu, viết tắt, gõ sai) và trả về JSON đúng schema, không giải thích: y = mã kỹ năng, kèm các trường của kỹ năng đó.",
  "Tên khách hàng trong câu đã được thay bằng mã dạng K1, K2...: giữ nguyên mã đó ở trường khach.",
  "Kỹ năng:",
  ...SKILLS.flatMap((k) => (k.id === "thong_ke" ? [`- ${k.id}: ${k.mo_ta}`, ...THONG_KE] : [`- ${k.id}: ${k.mo_ta}`])),
  "Kỳ: ky = hom_nay | hom_qua | tuan_nay | tuan_truoc | 7_ngay | 30_ngay | thang_nay | thang_truoc | quy_nay | quy_truoc | nam_nay | nam_truoc | tat_ca. Không nói rõ thì thang_nay.",
  "Câu nói khoảng ngày cụ thể (tháng 10, quý 3/2025, từ 1/11 đến 15/11, 15 ngày qua) thì điền tu_ngay và den_ngay dạng YYYY-MM-DD, tính từ ngày hôm nay ghi ở cuối.",
  "Tên nhân viên trong câu đã được thay bằng mã NV1, NV2...: giữ nguyên mã đó ở trường nhan_vien. cua_toi = true nếu người hỏi nói rõ là của tôi / của mình.",
  "Có 'Câu trước' thì câu này có thể là câu hỏi nối tiếp (vd 'còn tháng trước?', 'theo tỉnh thì sao'): giữ kỹ năng và các trường của câu trước, chỉ đổi phần câu này nhắc tới.",
  "Quan hệ dữ liệu: khách ở 1 tỉnh, do 1 nhân viên phụ trách; đơn bán của 1 khách, do 1 nhân viên bán, gồm các sản phẩm; sản phẩm thuộc thương hiệu và nhóm hàng; đơn đã chốt sinh phiếu xuất; phiếu thu trừ vào công nợ của khách.",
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
    do: { type: "STRING", enum: [...MEASURES] },
    theo: { type: "STRING", enum: [...GROUPS] },
    sap_xep: { type: "STRING", enum: [...SORTS] },
    gioi_han: { type: "INTEGER" },
    tinh: { type: "STRING" },
    nhan_vien: { type: "STRING" },
    tu_ngay: { type: "STRING" },
    den_ngay: { type: "STRING" },
    so_sanh: { type: "BOOLEAN" },
    trang_thai: { type: "STRING", enum: [...ORDER_STATES] },
    loai: { type: "STRING", enum: [...LIFE_KINDS] },
    so_ngay: { type: "INTEGER" },
    chua_thu: { type: "BOOLEAN" },
    cua_toi: { type: "BOOLEAN" },
    ma_phieu: { type: "STRING" },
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

// Ngày hôm nay theo giờ Việt Nam (để Gemini tự tính "tháng 10", "tuần trước")
export const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

// truoc: câu trước (đã che) và ý đã hiểu, để hiểu câu nối tiếp. Cả 2 đều được che lại và cắt ngắn ở đây.
export function geminiBody(q: string, ctx: unknown = "ban_hang", truoc?: { q?: unknown; y?: unknown } | null, today = todayVN()) {
  const pq = truoc && typeof truoc.q === "string" ? scrub(truoc.q).slice(0, 200) : "";
  const py = truoc && typeof truoc.y === "string" ? scrub(truoc.y).replace(/[^\w\s{}":,\-.À-ỹ]/g, "").slice(0, 300) : "";
  const text = (pq ? `Câu trước: ${pq}\n${py ? `Đã hiểu câu trước là: ${py}\n` : ""}` : "") + `Câu này: ${scrub(q)}`;
  return {
    systemInstruction: { parts: [{ text: SYSTEM + "\nNGỮ CẢNH hiện tại: " + CONTEXTS[ctxOf(ctx)] + " Câu mơ hồ thì hiểu theo ngữ cảnh này.\nHôm nay là " + today + "." }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 700, responseMimeType: "application/json", responseSchema: SCHEMA },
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
  if (y === "thong_ke") {
    out.do = pick(o.do, MEASURES) ?? "doanh_so";
    out.theo = pick(o.theo, GROUPS) ?? "khong";
    const s = pick(o.sap_xep, SORTS); if (s) out.sap_xep = s;
    const g = Math.round(Number(o.gioi_han)); if (g >= 1) out.gioi_han = Math.min(g, 50);
    const tn = String(o.tinh ?? "").trim().slice(0, 40); if (tn) out.tinh = tn;
    const nv = String(o.nhan_vien ?? "").trim().slice(0, 40); if (nv) out.nhan_vien = nv;
  }
  // Bản 9.4: khoảng ngày cụ thể, so sánh, trường của kỹ năng mới
  const day = (v: unknown) => { const t = String(v ?? "").trim(); return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t) ? t : ""; };
  const a = day(o.tu_ngay), b = day(o.den_ngay);
  if (a && b) { out.tu_ngay = a <= b ? a : b; out.den_ngay = a <= b ? b : a; }
  if (o.so_sanh === true && (y === "doanh_so" || y === "thong_ke")) out.so_sanh = true;
  if (o.cua_toi === true) out.cua_toi = true;
  const nvm = String(o.nhan_vien ?? "").toUpperCase().match(/^NV\d{1,3}$/);
  if (nvm && y !== "thong_ke") out.nhan_vien = nvm[0];
  const sn = Math.round(Number(o.so_ngay)); if (sn >= 1 && (y === "cong_no" || y === "vong_doi")) out.so_ngay = Math.min(sn, 3650);
  if (y === "ds_don") { const st = pick(o.trang_thai, ORDER_STATES); if (st) out.trang_thai = st; if (o.chua_thu === true) out.chua_thu = true; }
  if (y === "vong_doi") out.loai = pick(o.loai, LIFE_KINDS) ?? "lau";
  if (y === "tra_phieu") { const pm = String(o.ma_phieu ?? "").toUpperCase().replace(/\s/g, "").match(/^PX(\d{1,8})$/); if (pm) out.ma_phieu = "PX" + pm[1].padStart(5, "0"); else out.y = "cho_xuat"; }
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
