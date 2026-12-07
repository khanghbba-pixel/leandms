// Kiểm trợ lý: phần thuần của hàm máy chủ (logic.ts) + che dữ liệu, đoán ý, trả lời của js/tro-ly.js.
// Chạy: node tests/tro-ly.test.mjs  (Node 22.6+ đọc được .ts)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../supabase/functions/tro-ly/logic.ts";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", n, name); };

// ---- logic.ts ----
t("modelList mặc định + đọc env + bỏ tên lạ", () => {
  assert.deepEqual(L.modelList(""), L.DEFAULT_MODELS);
  assert.deepEqual(L.modelList("a-1, b.2 ,bad name"), ["a-1", "b.2"]);
});
t("tryNext: 429/404/5xx thử model khác, 400/403 dừng", () => {
  assert.ok(L.tryNext(429) && L.tryNext(404) && L.tryNext(503));
  assert.ok(!L.tryNext(400) && !L.tryNext(403));
});
t("scrub che SĐT, email, số dài, cắt 300 ký tự", () => {
  const s = L.scrub("gọi 0912 345 678 hoặc +84912345678, mail a.b@x.vn, MST 0315362331 " + "x".repeat(400));
  assert.ok(!/0912|84912|a\.b@|0315362331/.test(s), s);
  assert.ok(s.length <= 300);
});
t("geminiBody có schema JSON và đã scrub", () => {
  const b = L.geminiBody("khách K1 sđt 0987654321 nợ bao nhiêu");
  assert.equal(b.generationConfig.responseMimeType, "application/json");
  assert.ok(!JSON.stringify(b.contents).includes("0987654321"));
});
t("cleanIntent: chuẩn hoá mã đơn, khách, bỏ trường lạ", () => {
  assert.deepEqual(L.cleanIntent('{"y":"tra_don","ma_don":"dh 93","khach":"k2","ky":"x","hack":1}'), { y: "tra_don", ma_don: "DH00093", khach: "K2" });
  assert.deepEqual(L.cleanIntent({ y: "tra_don" }), { y: "don_cua_toi" });
  assert.equal(L.cleanIntent('{"y":"xoa_du_lieu"}'), null);
  assert.equal(L.cleanIntent("không phải json"), null);
  assert.equal(L.cleanIntent({ y: "ton_kho", tra_loi: "bịa" }).tra_loi, undefined);
  assert.equal(L.cleanIntent({ y: "huong_dan", tra_loi: "x".repeat(2000) }).tra_loi.length, 800);
});
t("geminiText ghép các phần", () => {
  assert.equal(L.geminiText({ candidates: [{ content: { parts: [{ text: '{"y":' }, { text: '"chao"}' }] } }] }), '{"y":"chao"}');
  assert.equal(L.geminiText(null), "");
});
t("rateOk: 40 câu/giờ", () => {
  const m = new Map();
  for (let i = 0; i < 40; i++) assert.ok(L.rateOk(m, "u", 1000));
  assert.ok(!L.rateOk(m, "u", 2000));
  assert.ok(L.rateOk(m, "u", 1000 + 3600e3 + 1));
});

// ---- js/tro-ly.js (nạp như trình duyệt, không có DOM) ----
const FIXTURE_DATE = new Date(2026, 11, 6, 12);
class FixtureDate extends Date {
  constructor(...args) { super(...(args.length ? args : [FIXTURE_DATE.getTime()])); }
  static now() { return FIXTURE_DATE.getTime(); }
}
globalThis.window = globalThis;
new Function(readFileSync(new URL("../js/tro-ly-nlu.js", import.meta.url), "utf8"))();
new Function('Date', readFileSync(new URL("../js/tro-ly.js", import.meta.url), "utf8"))(FixtureDate);
const N = globalThis.DMS_NLU;
const T = globalThis.DMS_TROLY;
const customers = [{ id: 1, name: "Minh Phú - Cà Mau" }, { id: 2, name: "Tín Làm Kỹ Thuật - Bình Dương" }, { id: 3, name: "An" }];

t("mask: thay tên khách (đủ / ngắn / không dấu) bằng K, giữ từ khác", () => {
  const a = T.mask("Khách minh phu còn nợ bao nhiêu?", customers);
  assert.equal(a.text, "Khách K1 còn nợ bao nhiêu?");
  assert.equal(a.map.K1.id, 1);
  const b = T.mask("Tín Làm Kỹ Thuật - Bình Dương với Minh Phú mua gì", customers);
  assert.equal(b.text, "K1 với K2 mua gì");
  assert.equal(b.map.K1.id, 2);
  assert.equal(T.mask("ăn uống an toàn", customers).text, "ăn uống an toàn", "tên ngắn dưới 4 ký tự không che");
  assert.equal(T.mask("Minh Phúc", customers).text, "Minh Phúc", "không che giữa chừng 1 từ");
});
t("mask: che SĐT, email", () => {
  const a = T.mask("gọi 0912.345.678 hay mail x@y.com", customers);
  assert.ok(!/0912|x@y/.test(a.text), a.text);
});
t("ruleIntent: các ý chính", () => {
  assert.deepEqual(T.ruleIntent("đơn dh93 sao rồi"), { y: "tra_don", ma_don: "DH00093" });
  assert.equal(T.ruleIntent("K1 còn nợ bao nhiêu").y, "cong_no");
  assert.equal(T.ruleIntent("K1 còn nợ bao nhiêu").khach, "K1");
  assert.equal(T.ruleIntent("Hàng sắp hết").loc_ton, "sap_het");
  assert.equal(T.ruleIntent("còn máy mài TD100 không").tu_khoa, "may mai td100");
  assert.equal(T.ruleIntent("Doanh số tháng trước").ky, "thang_truoc");
  assert.equal(T.ruleIntent("bán chạy nhất năm nay").y, "ban_chay");
  assert.equal(T.ruleIntent("Việc hôm nay").y, "viec");
  assert.equal(T.ruleIntent("Đơn của tôi").y, "don_cua_toi");
  assert.equal(T.ruleIntent("làm sao xuất hoá đơn").y, "huong_dan");
  assert.equal(T.ruleIntent("thời tiết mai thế nào nhỉ").y, "khong_ro");
  assert.equal(T.ruleIntent("viết bài thơ").y, "khong_ro");
});
t("periodRange", () => {
  const now = new Date(2026, 11, 5);
  assert.deepEqual(T.periodRange("thang_nay", now), ["2026-12-01", "2026-12-05"]);
  assert.deepEqual(T.periodRange("thang_truoc", now), ["2026-11-01", "2026-11-30"]);
  assert.deepEqual(T.periodRange("quy_nay", now), ["2026-10-01", "2026-12-05"]);
  assert.deepEqual(T.periodRange("7_ngay", now), ["2026-11-29", "2026-12-05"]);
});

// ---- answer() trên dữ liệu giả lập tối thiểu ----
const today = FIXTURE_DATE; const ymd = d => d.toISOString().slice(0, 10); const td = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12));
const S = {
  me: { id: "u1" }, profiles: [{ id: "u1", full_name: "Thái" }, { id: "u2", full_name: "An" }],
  customers: [{ id: 1, name: "Minh Phú - Cà Mau" }],
  products: [{ id: 10, name: "Máy mài TD100G2", sku: "YMS-TD100G2", unit: "cái", min_qty: 20 }, { id: 11, name: "Máy cưa <b>MCX</b>", sku: "MCX", unit: "cái", min_qty: 20 }],
  orders: [{ id: 93, code: "DH00093", partner_id: 1, partner_name: "Minh Phú - Cà Mau", order_date: td, status: "dang_giao", total: 1000, salesperson_id: "u1", items: [{ product_id: 10, product_name: "Máy mài TD100G2", unit: "cái", qty: 20, price: 50, discount: 0 }] }],
  activities: [{ id: 1, user_id: "u1", summary: "Gọi <script>", due_date: "2000-01-01" }],
};
const qty = { 10: 465, 11: 17 };
const Dm = {
  S, isMgr: () => false, salesOf: o => o.salesperson_id, isGoods: () => true, nameOf: id => S.profiles.find(p => p.id === id).full_name,
  match: (q, ...p) => p.join(" ").toLowerCase().includes(q.toLowerCase()), lineAmt: i => i.qty * i.price, AGING: ["0-30", "31-60", "61-90", ">90"],
  DOCS: { order: { counted: ["da_xac_nhan", "dang_giao", "hoan_tat"], final: ["hoan_tat", "huy"], STATUS: { dang_giao: { label: "Đã xuất kho" } } } },
  calc: { qty: id => qty[id], payState: () => ({ label: "Thu một phần", left: 400 }), ledger: () => ({ 1: { id: 1, balance: 400, aging: [400, 0, 0, 0] } }), balanceOf: () => 400 },
  custStats: () => ({ n: 1, revenue: 1000, last: td, orders: S.orders }),
};
t("answer: tra đơn, đơn của tôi, tồn, công nợ, doanh số, việc (có escape)", () => {
  assert.match(T.answer({ y: "tra_don", ma_don: "DH00093" }, {}, Dm), /DH00093.*Thu một phần.*400/s);
  assert.match(T.answer({ y: "tra_don", ma_don: "DH00001" }, {}, Dm), /Không thấy/);
  assert.match(T.answer({ y: "don_cua_toi" }, {}, Dm), /DH00093/);
  const st = T.answer({ y: "ton_kho", loc_ton: "sap_het" }, {}, Dm);
  assert.match(st, /cưa/); assert.ok(!st.includes("<b>MCX</b>"), "tên sản phẩm phải được escape");
  assert.match(T.answer({ y: "cong_no", khach: "K1" }, { K1: { id: 1 } }, Dm), /còn nợ <b>400/);
  assert.match(T.answer({ y: "doanh_so", ky: "thang_nay" }, {}, Dm), /1\.000.*1 đơn/s);
  assert.match(T.answer({ y: "ban_chay", ky: "thang_nay" }, {}, Dm), /TD100G2.*20/s);
  const v = T.answer({ y: "viec" }, {}, Dm);
  assert.match(v, /quá hạn/); assert.ok(!v.includes("<script>"));
  assert.ok(!T.answer({ y: "huong_dan", tra_loi: "<img src=x onerror=1>" }, {}, Dm).includes("<img"));
});
t("ngữ cảnh: Gemini nhận ngữ cảnh, ngữ cảnh lạ về Bán hàng", () => {
  assert.match(L.geminiBody("đơn chờ", "kho").systemInstruction.parts[0].text, /NGỮ CẢNH hiện tại: Kho/);
  assert.match(L.geminiBody("x", "hack").systemInstruction.parts[0].text, /NGỮ CẢNH hiện tại: Bán hàng/);
  assert.deepEqual(L.cleanIntent({ y: "cho_xuat" }), { y: "cho_xuat" });
});
t("ngữ cảnh: ruleIntent hiểu theo bộ phận", () => {
  assert.equal(T.ruleIntent("đơn đang chờ", "kho").y, "cho_xuat");
  assert.equal(T.ruleIntent("đơn đang chờ", "ban_hang").y, "don_cua_toi");
  assert.equal(T.ruleIntent("Phiếu chờ xuất").y, "cho_xuat");
  assert.equal(T.ruleIntent("Thu tiền tháng này").y, "thu_tien");
  assert.equal(T.ruleIntent("Chưa xuất hoá đơn").y, "chua_hoa_don");
  assert.equal(T.ruleIntent("làm sao xuất hoá đơn").y, "huong_dan");
});
t("ngữ cảnh: Kho không trả lời doanh số/công nợ, Quản lý chỉ cho quản lý", () => {
  assert.equal(T.ctxFor("doanh_so", "kho", false), "ban_hang");
  assert.equal(T.ctxFor("cong_no", "kho", false), "ban_hang");
  assert.equal(T.ctxFor("cho_xuat", "ban_hang", false), "kho");
  assert.equal(T.ctxFor("ton_kho", "kho", false), null);
  assert.equal(T.ctxFor("huong_dan", "kho", false), null);
  assert.deepEqual(T.ctxList(false), ["ban_hang", "kho", "tai_chinh"]);
  assert.ok(T.ctxList(true).includes("quan_ly"));
});
t("ngữ cảnh: trả lời phiếu chờ xuất, tiền thu, chưa hoá đơn; doanh số Bán hàng là của mình", () => {
  S.pickings = [{ id: 5, code: "PX00005", type: "xuat", status: "san_sang", partner_name: "Minh <i>Phú</i>", src_code: "DH00093", items: [{ qty: 3 }] },
    { id: 6, code: "PX00006", type: "xuat", status: "hoan_tat", src_type: "order", reason: "ban", src_id: 93, partner_name: "Minh Phú", src_code: "DH00093", done_at: td + "T08:00:00", items: [] }];
  S.payments = [{ id: 1, direction: "thu", pay_date: td, amount: 600, customer_id: 1 }, { id: 2, direction: "chi", pay_date: td, amount: 999 }];
  S.invoices = [];
  const cx = T.answer({ y: "cho_xuat" }, {}, Dm);
  assert.match(cx, /1 phiếu.*PX00005/s); assert.ok(!cx.includes("<i>"));
  assert.match(T.answer({ y: "thu_tien", ky: "thang_nay" }, {}, Dm), /600.*1 phiếu/s);
  assert.match(T.answer({ y: "chua_hoa_don" }, {}, Dm), /1 lần giao.*PX00006/s);
  S.invoices = [{ picking_id: 6, status: "da_xuat" }];
  assert.match(T.answer({ y: "chua_hoa_don" }, {}, Dm), /đều đã đề nghị/);
  const mgrD = { ...Dm, isMgr: () => true };
  S.orders.push({ ...S.orders[0], id: 94, code: "DH00094", salesperson_id: "u2", total: 5000 });
  assert.match(T.answer({ y: "doanh_so", ky: "thang_nay", ctx: "ban_hang" }, {}, mgrD), /của bạn.*1\.000/s);
  assert.match(T.answer({ y: "doanh_so", ky: "thang_nay", ctx: "quan_ly" }, {}, mgrD), /6\.000.*2 đơn.*An/s);
});
t("bản 9.1: tự chọn ngữ cảnh và nguồn bản ghi", () => {
  assert.equal(T.autoCtx("doanh_so", "kho", false), "ban_hang");
  assert.equal(T.autoCtx("doanh_so", "kho", true), "quan_ly");
  assert.equal(T.autoCtx("ton_kho", "kho", true), null);
  const r = T.answerFull({ y: "doanh_so", ky: "thang_nay", ctx: "quan_ly" }, {}, { ...Dm, isMgr: () => true });
  assert.equal(r.sources[0].label, "đơn bán");
  assert.equal(r.sources[0].rows.length, 2);
  assert.match(r.sources[0].rows[0].href, /^ban-hang\//);
  const h = T.srcHtml(r.sources);
  assert.match(h, /<details class="tl-src"><summary>Nguồn: 2 đơn bán/);
  assert.match(T.srcHtml([{ label: "khách", rows: [{ href: "khach-hang/1", t: "<b>x</b>", s: "" }] }]), /&lt;b&gt;x/);
  assert.equal(T.answerFull({ y: "chao" }, {}, Dm).sources.length, 0);
});
t("bản 9.1: khách mua nhiều nhất, bạn làm được gì", () => {
  assert.equal(T.ruleIntent("Hiện tại khách hàng ai kiếm được nhiều nhất").y, "top_khach");
  assert.equal(T.ruleIntent("khách nào mua nhiều nhất năm nay").ky, "nam_nay");
  assert.equal(T.ruleIntent("bạn có thể làm được gì").y, "gioi_thieu");
  assert.equal(T.ruleIntent("khách nào nợ nhiều nhất").y, "cong_no");
  assert.equal(T.autoCtx("top_khach", "kho", false), "ban_hang");
  assert.equal(T.autoCtx("gioi_thieu", "kho", false), null);
  const r = T.answerFull({ y: "top_khach", ky: "thang_nay", ctx: "quan_ly" }, {}, { ...Dm, isMgr: () => true });
  assert.match(r.html, /Khách mua nhiều nhất.*<b>/s);
  assert.equal(r.sources[0].label, "khách");
  assert.match(T.answer({ y: "gioi_thieu" }, {}, Dm), /Doanh số/);
});
t("bản 9.1.2: thống kê linh hoạt", () => {
  const ci = L.cleanIntent({ y: "thong_ke", do: "hack", theo: "tinh", gioi_han: 999, sap_xep: "x", tinh: "Cần Thơ" });
  assert.deepEqual([ci.do, ci.theo, ci.gioi_han, ci.sap_xep, ci.tinh], ["doanh_so", "tinh", 50, undefined, "Cần Thơ"]);
  assert.equal(L.cleanIntent({ y: "doanh_so", theo: "tinh" }).theo, undefined);
  assert.ok(L.SCHEMA.properties.theo.enum.includes("nhan_vien"));
  assert.equal(T.ruleIntent("tỉnh nào mua nhiều nhất").theo, "tinh");
  assert.equal(T.ruleIntent("nhân viên nào bán nhiều nhất quý này").theo, "nhan_vien");
  assert.equal(T.ruleIntent("doanh số từng tháng năm nay").theo, "thang");
  assert.equal(T.ruleIntent("Khách nào còn nợ?").y, "cong_no");
  const mgrD = { ...Dm, isMgr: () => true };
  const r = T.answerFull({ y: "thong_ke", do: "doanh_so", theo: "nhan_vien", ky: "thang_nay", ctx: "quan_ly" }, {}, mgrD);
  assert.match(r.html, /Doanh số theo nhân viên.*tổng <b>6\.000/s);
  assert.equal(r.sources[0].label, "đơn bán");
  assert.match(T.answer({ y: "thong_ke", do: "so_don", theo: "khong", ky: "thang_nay", ctx: "quan_ly" }, {}, mgrD), /Số đơn.*2 đơn/s);
  assert.match(T.answer({ y: "thong_ke", do: "so_luong", theo: "san_pham", ky: "thang_nay", ctx: "quan_ly" }, {}, mgrD), /TD100G2/);
  assert.match(T.answer({ y: "thong_ke", do: "doanh_so", theo: "khong", tu_khoa: "khongcosp", ky: "thang_nay", ctx: "quan_ly" }, {}, mgrD), /Không có số liệu/);
});
t("phân quyền: nhân viên không lọc theo người khác, không hỏi được lợi nhuận", () => {
  const staff = { ...Dm, isMgr: () => false };
  const a = T.answer({ y: "thong_ke", do: "doanh_so", theo: "khong", nhan_vien: "khongcoai", ky: "thang_nay", ctx: "ban_hang" }, {}, staff);
  assert.match(a, /của bạn/); assert.doesNotMatch(a, /Không thấy nhân viên/);
  assert.ok(T.isMargin("Lợi nhuận tháng này") && T.isMargin("giá vốn máy mài") && T.isMargin("biên lợi nhuận theo khách"));
  assert.ok(!T.isMargin("doanh số tháng này") && !T.isMargin("gọi lại khách"));
});

// ================= Bản 9.4: ontology, hiểu câu trên máy, kỹ năng mới =================
const NOW = new Date(2026, 11, 6);   // Chủ nhật 06/12/2026
const U = (q, o = {}) => N.understand(q, { now: NOW, ...o });
t("9.4 danh mục kỹ năng: app và máy chủ trùng mã, kỳ, trạng thái", () => {
  assert.deepEqual(Object.keys(T.SK).sort(), [...L.INTENTS].sort());
  assert.equal(L.SKILLS.length, new Set(L.INTENTS).size);
  for (const k of L.INTENTS) assert.ok(L.SYSTEM.includes(`- ${k}:`), k);
  for (const k of L.PERIODS) assert.equal(T.periodRange(k, NOW).length, 2, k);
  assert.deepEqual(Object.keys(N.ONTO.thuc_the.don_ban.trang_thai), [...L.ORDER_STATES]);
  assert.deepEqual(Object.keys(N.ONTO.vong_doi), [...L.LIFE_KINDS]);
  assert.deepEqual(Object.keys(N.ONTO.do), [...L.MEASURES]);
  for (const k of Object.keys(N.ONTO.theo)) assert.ok(L.GROUPS.includes(k), k);
  for (const [k, v] of Object.entries(T.SK)) assert.ok(v.ten && Array.isArray(v.vd), k);
});
t("9.4 thời gian: hôm qua, tuần, tháng N, quý, năm, N ngày qua, khoảng ngày", () => {
  const P = q => { const r = N.parseTime(N.chuan(q).t, NOW); return r && [r.tu, r.den, r.ky || ""]; };
  assert.deepEqual(P("hôm qua"), ["2026-12-05", "2026-12-05", "hom_qua"]);
  assert.deepEqual(P("tuần này"), ["2026-11-30", "2026-12-06", "tuan_nay"]);
  assert.deepEqual(P("tuần trước"), ["2026-11-23", "2026-11-29", "tuan_truoc"]);
  assert.deepEqual(P("t10"), ["2026-10-01", "2026-10-31", ""]);
  assert.deepEqual(P("tháng 12"), ["2026-12-01", "2026-12-06", "thang_nay"]);
  assert.deepEqual(P("tháng 2/2025"), ["2025-02-01", "2025-02-28", ""]);
  assert.deepEqual(P("quý 3 năm ngoái"), ["2025-07-01", "2025-09-30", ""]);
  assert.deepEqual(P("quý trước"), ["2026-07-01", "2026-09-30", "quy_truoc"]);
  assert.deepEqual(P("năm ngoái"), ["2025-01-01", "2025-12-31", "nam_truoc"]);
  assert.deepEqual(P("15 ngày qua"), ["2026-11-22", "2026-12-06", ""]);
  assert.deepEqual(P("3 tháng gần đây"), ["2026-09-07", "2026-12-06", ""]);
  assert.deepEqual(P("từ 1/11 đến 15/11"), ["2026-11-01", "2026-11-15", ""]);
  assert.deepEqual(P("1/11-15/11/2025"), ["2025-11-01", "2025-11-15", ""]);
  assert.deepEqual(P("ngày 5/12"), ["2026-12-05", "2026-12-05", ""]);
  assert.deepEqual(P("từ tháng 7 đến tháng 9"), ["2026-07-01", "2026-09-30", ""]);
  assert.equal(P("tất cả khách còn nợ"), null, "'tất cả khách' không phải 'từ trước tới nay'");
  assert.deepEqual(N.prevRange({ tu: "2026-12-01", den: "2026-12-06", loai: "thang" }), { tu: "2026-11-01", den: "2026-11-06", nhan: "cùng kỳ tháng trước" });
  assert.deepEqual(N.prevRange({ tu: "2026-10-01", den: "2026-10-31", loai: "thang" }), { tu: "2026-09-01", den: "2026-09-30", nhan: "tháng liền trước" });
  assert.equal(N.prevRange({ tu: "2026-12-01", den: "2026-12-06", loai: "thang" }, "nam").tu, "2025-12-01");
});
t("9.4 chuẩn hoá: viết tắt, teencode, gõ sai 1 ký tự", () => {
  assert.equal(N.chuan("ds t10 bn").t, "doanh so thang 10 bao nhieu");
  assert.equal(N.chuan("kh nào ko trả tiền").t, "khach hang nao khong tra tien");
  assert.equal(N.chuan("khack nào còn nợ").t, "khach nao con no");
  assert.equal(N.chuan("hoa hồng").t, "hoa hong", "không biến 'hồng' thành 'không'");
  assert.ok(N.near1("doanh", "doang") && N.near1("thang", "thnag") && N.near1("khach", "khac") && !N.near1("khach", "khoan"));
  assert.equal(U("ds t10 bn").y, "doanh_so");
  assert.equal(U("dt q3 theo nv").theo, "nhan_vien");
});
t("9.4 hiểu câu: các kỹ năng mới và câu khó", () => {
  const y = (q, o) => U(q, o).y;
  assert.equal(y("đơn hôm qua"), "ds_don");
  assert.equal(U("báo giá chưa chốt tuần này").trang_thai, "moi");
  assert.equal(U("đơn bị huỷ tháng trước").trang_thai, "huy");
  assert.equal(y("khách nào lâu rồi chưa mua"), "vong_doi");
  assert.deepEqual([U("khách hơn 60 ngày chưa mua").y, U("khách hơn 60 ngày chưa mua").so_ngay], ["vong_doi", 60]);
  assert.equal(U("khách mới tháng này").loai, "moi");
  assert.equal(y("hoa hồng tháng này của tôi"), "hoa_hong");
  assert.equal(U("hoa hồng tháng này của tôi").cua_toi, true);
  assert.equal(y("tôi đạt bao nhiêu % chỉ tiêu"), "chi_tieu");
  assert.equal(y("tuần này viếng thăm bao nhiêu khách"), "vieng_tham");
  assert.equal(y("phiếu bảo hành đang xử lý"), "bao_hanh");
  assert.equal(y("mình còn nợ nhà cung cấp nào"), "phai_tra");
  assert.equal(y("tình hình hôm nay"), "tong_quan");
  assert.deepEqual([U("px 12").y, U("px 12").ma_phieu], ["tra_phieu", "PX00012"]);
  assert.deepEqual([U("nợ trên 60 ngày").y, U("nợ trên 60 ngày").so_ngay], ["cong_no", 60]);
  assert.equal(U("doanh số tháng này so với tháng trước").so_sanh, "truoc");
  assert.equal(U("doanh số tháng này so với cùng kỳ năm ngoái").so_sanh, "nam");
  assert.equal(U("doanh số tháng 11 so với tháng 9").so_sanh.tu, "2026-09-01");
  assert.equal(y("tình hình doanh số theo nhân viên"), "thong_ke");
  assert.equal(U("tình hình doanh số theo nhân viên").theo, "nhan_vien", "'tình hình' không phải 'tỉnh'");
  assert.equal(y("lịch sử mua hàng K1"), "khach", "'lịch sử' không phải 'lịch' việc");
  assert.equal(y("có đơn nào hôm nay không"), "ds_don");
  assert.equal(y("xin chào"), "chao");
  assert.equal(y("chào, doanh số tháng này"), "doanh_so");
  assert.equal(y("kể chuyện cười đi"), "khong_ro");
  assert.equal(U("top 5 khách mua nhiều nhất năm nay").gioi_han, 5);
  assert.deepEqual([U("K1 hay mua gì").y, U("K1 hay mua gì").theo, U("K1 hay mua gì").ky], ["thong_ke", "san_pham", "tat_ca"]);
  assert.deepEqual([U("NV1 bán được bao nhiêu tháng này").y, U("NV1 bán được bao nhiêu tháng này").nhan_vien], ["thong_ke", "NV1"]);
  assert.ok(U("doanh số tháng này").meta.chac && !U("còn máy mài TD100 không").meta.chac && !U("kể chuyện cười").meta.chac);
});

// Dữ liệu giả lập đầy đủ hơn cho bản 9.4
const d0 = s => { const x = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - s, 12); return x.toISOString().slice(0, 10); };
const S2 = {
  me: { id: "u1", role: "quan_ly" }, loadedAt: 1,
  profiles: [{ id: "u1", full_name: "Hồ Quốc Thái" }, { id: "u2", full_name: "Nguyễn Văn An" }],
  customers: [{ id: 1, name: "Minh Phú - Cà Mau", province: "Cà Mau", phone: "0901000111", salesperson_id: "u1" }, { id: 2, name: "Tín Làm Kỹ Thuật - Bình Dương", province: "Hồ Chí Minh", province_old: "Bình Dương", salesperson_id: "u2" }, { id: 3, name: "Hoà Phát Cần Thơ", province: "Cần Thơ", salesperson_id: "u2" }],
  brands: [{ id: 1, name: "Bosch" }, { id: 2, name: "Yamasu" }],
  product_categories: [{ id: 1, name: "Máy mài" }, { id: 2, name: "Máy khoan" }],
  products: [{ id: 10, name: "Máy mài TD100G2", sku: "YMS-TD100G2", unit: "cái", min_qty: 20, price: 450000, cost: 300000, brand_id: 2 }, { id: 11, name: "Máy khoan pin GSB 120", sku: "BOS-GSB120", unit: "cái", min_qty: 5, price: 2100000, cost: 1500000, brand_id: 1 }, { id: 12, name: "Máy mài góc GWS 060", sku: "BOS-GWS060", unit: "cái", min_qty: 0, price: 900000, cost: 700000, brand_id: 1 }],
  orders: [
    { id: 1, code: "DH00001", partner_id: 1, partner_name: "Minh Phú - Cà Mau", order_date: d0(0), status: "hoan_tat", total: 4500000, salesperson_id: "u1", items: [{ product_id: 10, product_name: "Máy mài TD100G2", unit: "cái", qty: 10, price: 450000 }] },
    { id: 2, code: "DH00002", partner_id: 2, partner_name: "Tín Làm Kỹ Thuật - Bình Dương", order_date: d0(1), status: "da_xac_nhan", total: 4200000, salesperson_id: "u2", items: [{ product_id: 11, product_name: "Máy khoan pin GSB 120", unit: "cái", qty: 2, price: 2100000 }] },
    { id: 3, code: "DH00003", partner_id: 2, partner_name: "Tín Làm Kỹ Thuật - Bình Dương", order_date: d0(2), status: "moi", total: 900000, salesperson_id: "u2", items: [{ product_id: 12, product_name: "Máy mài góc GWS 060", unit: "cái", qty: 1, price: 900000 }] },
    { id: 4, code: "DH00004", partner_id: 3, partner_name: "Hoà Phát Cần Thơ", order_date: "2026-11-03", status: "hoan_tat", total: 9000000, salesperson_id: "u2", items: [{ product_id: 12, product_name: "Máy mài góc GWS 060", unit: "cái", qty: 10, price: 900000 }] },
    { id: 5, code: "DH00005", partner_id: 3, partner_name: "Hoà Phát Cần Thơ", order_date: "2026-08-20", status: "hoan_tat", total: 2000000, salesperson_id: "u1", items: [{ product_id: 10, product_name: "Máy mài TD100G2", unit: "cái", qty: 4, price: 500000 }] },
  ],
  pickings: [{ id: 12, code: "PX00012", type: "xuat", status: "san_sang", partner_name: "Tín Làm", src_code: "DH00002", pick_date: d0(1), items: [{ product_name: "Máy khoan pin GSB 120", qty: 2, unit: "cái" }] }],
  payments: [], invoices: [], activities: [{ id: 1, user_id: "u1", summary: "Gọi khách", due_date: d0(1) }],
  commissions: [{ id: 1, doc_id: 1, profile_id: "u1", recipient_type: "nhan_vien", rate: 2, base: "x" }, { id: 2, doc_id: 2, profile_id: "u2", recipient_type: "nhan_vien", rate: 1, base: "x" }],
  sales_targets: [{ id: 1, profile_id: "u1", month: "2026-12", revenue_target: 9000000 }, { id: 2, profile_id: "u2", month: "2026-12", revenue_target: 4200000 }],
  sales_visits: [{ id: 1, profile_id: "u1", customer_id: 1, partner_name: "Minh Phú - Cà Mau", visit_date: d0(0), result: "co_don" }, { id: 2, profile_id: "u2", customer_id: 3, partner_name: "Hoà Phát Cần Thơ", visit_date: d0(1), result: "hen_lai" }],
  warranty_claims: [{ id: 7, code: "BH00007", status: "kiem_tra", product_name: "Máy mài TD100G2", partner_name: "Minh Phú - Cà Mau", customer_id: 1, received_date: d0(5) }, { id: 8, code: "BH00008", status: "da_tra", product_name: "x", partner_name: "y", received_date: d0(9) }],
  suppliers: [{ id: 50, name: "NCC Yamasu" }], agents: [],
};
const qty2 = { 10: 12, 11: 30, 12: 0 };
const counted2 = ["da_xac_nhan", "dang_giao", "hoan_tat"];
const mk = (mgr, meId = "u1") => ({
  S: { ...S2, me: { id: meId, role: mgr ? "quan_ly" : "nhan_vien" } }, isMgr: () => mgr, salesOf: o => o.salesperson_id, isGoods: () => true,
  nameOf: id => S2.profiles.find(p => p.id === id)?.full_name || "?", match: (q, ...p) => N.norm(p.join(" ")).includes(N.norm(q)), lineAmt: i => i.qty * i.price, AGING: ["0-30", "31-60", "61-90", ">90"],
  DOCS: { order: { counted: counted2, final: ["hoan_tat", "huy"], STATUS: { moi: { label: "Báo giá" }, da_xac_nhan: { label: "Đã chốt" }, hoan_tat: { label: "Đã giao" } } } },
  brandOf: p => S2.brands.find(b => b.id === p.brand_id), categLabel: () => "", PICK: { san_sang: { label: "Sẵn sàng" } }, WST: { kiem_tra: { label: "Đang kiểm tra" } }, VISIT_RESULT: { co_don: "Có đơn / báo giá", hen_lai: "Hẹn quay lại" },
  COMM: { tam_tinh: { label: "Tạm tính" } }, commStatus: () => "tam_tinh", commAmount: (l, o) => o.total * l.rate / 100,
  calc: { qty: id => qty2[id], payState: (c, o) => ({ label: "Chưa thu", left: o.total }), balanceOf: () => 0,
    ledger: k => (k === "supplier" ? { 50: { id: 50, balance: 7000000, aging: [0, 0, 0, 0] } } : { 2: { id: 2, balance: 4200000, aging: [4200000, 0, 0, 0] }, 3: { id: 3, balance: 11000000, aging: [0, 9000000, 0, 2000000] } }) },
  custStats: c => { const os = S2.orders.filter(o => o.partner_id === c.id && counted2.includes(o.status)).sort((a, b) => a.order_date.localeCompare(b.order_date)); return { orders: os, n: os.length, first: os[0]?.order_date || "", last: os[os.length - 1]?.order_date || "", revenue: os.reduce((s, o) => s + o.total, 0), cycle: 0 }; },
  MODULES: () => [{ t: "Kế toán", menu: [{ t: "Báo cáo", ch: [{ t: "Báo cáo dòng tiền", h: "dong-tien" }, { t: "Tuổi nợ phải thu", h: "cong-no" }] }, { t: "Khách hàng", ch: [{ t: "Phiếu thu", h: "cong-no/phieu?loai=thu" }] }] }],
});
const DM = mk(true), DS = mk(false, "u2");
const ix = N.buildIndex(DM);
t("9.4 thực thể từ dữ liệu: tỉnh, thương hiệu, nhóm hàng, sản phẩm, màn hình", () => {
  const a = U("khách ở Cần Thơ nợ bao nhiêu", { ix });
  assert.deepEqual([a.y, a.do, a.theo, a.tinh], ["thong_ke", "cong_no", "khach", "Cần Thơ"]);
  const b = U("tháng này Bosch bán được bao nhiêu", { ix });
  assert.deepEqual([b.y, b.do, b.theo, b.tu_khoa], ["thong_ke", "doanh_so", "khong", "Bosch"]);
  const c = U("máy mài bán cho những ai", { ix });
  assert.deepEqual([c.y, c.do, c.theo, c.tu_khoa], ["thong_ke", "so_luong", "khach", "Máy mài"]);
  assert.deepEqual([U("giá td100", { ix }).y, U("giá td100", { ix }).tu_khoa], ["gia_sp", "td100"]);
  assert.equal(U("gsb 120 còn ko", { ix }).y, "ton_kho");
  assert.equal(U("gsb 120 còn ko", { ix }).tu_khoa, "gsb 120");
  assert.ok(U("gsb 120 còn ko", { ix }).meta.chac, "tên sản phẩm có thật thì máy đã chắc, không cần hỏi AI");
  assert.equal(U("td100", { ix }).y, "gia_sp");
  assert.equal(U("sài gòn mua bao nhiêu tháng này", { ix }).tinh, "Hồ Chí Minh");
  assert.equal(U("thời tiết mai thế nào nhỉ", { ix }).y, "khong_ro", "'mai' không phải máy mài");
  const m = U("mở báo cáo dòng tiền", { ix });
  assert.deepEqual([m.y, m.man], ["mo_man", "dong-tien"]);
  assert.equal(N.findScreen(["phieu", "thu"], ix).h, "cong-no/phieu?loai=thu");
});
t("9.4 câu nối tiếp: đổi kỳ, thêm cách nhóm, thêm lọc, đại từ", () => {
  const p1 = U("doanh số tháng này", { ix }); delete p1.meta;
  const f1 = U("còn tháng trước thì sao", { ix, prev: p1 });
  assert.deepEqual([f1.y, f1.ky, f1.meta.noi_tiep], ["doanh_so", "thang_truoc", true]);
  const f2 = U("theo tỉnh", { ix, prev: p1 });
  assert.deepEqual([f2.y, f2.do, f2.theo, f2.ky], ["thong_ke", "doanh_so", "tinh", "thang_nay"]);
  const f3 = U("thế còn Bosch", { ix, prev: p1 });
  assert.deepEqual([f3.y, f3.tu_khoa], ["thong_ke", "Bosch"]);
  const f4 = U("so với kỳ trước", { ix, prev: p1 });
  assert.deepEqual([f4.y, f4.so_sanh, f4.ky], ["doanh_so", "truoc", "thang_nay"]);
  const p2 = { y: "top_khach", ky: "thang_nay" };
  assert.equal(U("top 20", { ix, prev: p2 }).gioi_han, 20);
  assert.equal(U("năm nay", { ix, prev: p2 }).ky, "nam_nay");
  const p3 = { y: "khach", khach: "K1" };
  assert.deepEqual([U("khách này còn nợ không", { ix, prev: p3 }).y, U("khách này còn nợ không", { ix, prev: p3 }).khach], ["cong_no", "K1"]);
  assert.equal(U("khách này hay mua gì", { ix, prev: p3 }).khach, "K1");
  assert.equal(U("hàng sắp hết", { ix, prev: p1 }).y, "ton_kho", "câu mới hẳn thì không nối câu trước");
  // Lỗi gặp khi thử thật 06/12/2026: câu đủ ý không được nối vào câu trước
  const k = U("khách này hay mua gì", { ix, prev: { y: "cong_no", khach: "K1" } });
  assert.deepEqual([k.y, k.do, k.theo, k.khach, k.ky], ["thong_ke", "so_luong", "san_pham", "K1", "tat_ca"]);
  const g = U("td100 bán cho những ai năm nay", { ix, prev: { y: "gia_sp", tu_khoa: "may mai" } });
  assert.deepEqual([g.y, g.theo, g.tu_khoa, g.ky], ["thong_ke", "khach", "td100", "nam_nay"]);
  const sg = U("sài gòn mua bao nhiêu năm nay", { ix, prev: { y: "thong_ke", do: "doanh_so", theo: "khong", nhan_vien: "NV1" } });
  assert.deepEqual([sg.y, sg.tinh, sg.nhan_vien], ["thong_ke", "Hồ Chí Minh", undefined]);
  assert.equal(U("doah số quý này", { ix, prev: { y: "cong_no" } }).y, "doanh_so");
  assert.equal(U("abc xyz quý này", { ix, prev: { y: "cong_no" } }).y, "khong_ro", "còn từ lạ thì không đoán bừa theo câu trước");
  const ix2 = N.buildIndex({ S: { customers: [{ id: 9, name: "X", province: "TP.HCM" }] } });
  assert.equal(U("hcm mua bao nhiêu", { ix: ix2 }).tinh, "TP.HCM", "tên gọi khác trỏ về đúng cách ghi tỉnh trong dữ liệu");
  assert.equal(U("khách ở sài gòn nợ bao nhiêu", { ix: ix2 }).tinh, "TP.HCM");
  assert.equal(T.mask("kh tín làm", S2.customers).text, "kh K1");
});
t("9.4 che tên: nhân viên thành NV, tên gọi tắt của khách, sổ mã giữ nguyên qua các câu", () => {
  const reg = undefined;
  const a = T.mask("Nguyễn Văn An bán được bao nhiêu", S2.customers, { staff: S2.profiles });
  assert.equal(a.text, "NV1 bán được bao nhiêu"); assert.equal(a.map.NV1.id, "u2");
  assert.equal(T.mask("doanh số của anh Thái tháng này", S2.customers, { staff: S2.profiles }).text, "doanh số của anh NV1 tháng này");
  assert.equal(T.mask("An bán được bao nhiêu", S2.customers, { staff: S2.profiles }).text, "NV1 bán được bao nhiêu");
  assert.equal(T.mask("ăn uống an toàn, có an tâm không", S2.customers, { staff: S2.profiles }).text, "ăn uống an toàn, có an tâm không");
  assert.equal(T.mask("khách tín làm nợ bao nhiêu", S2.customers).text, "khách K1 nợ bao nhiêu");
  assert.equal(T.mask("tín làm việc tốt", S2.customers).text, "tín làm việc tốt", "không có từ chỉ khách đứng trước thì không che tên gọi tắt");
  T.resetSes();
  const r = T.SES.reg;
  assert.equal(T.mask("Minh Phú nợ bao nhiêu", S2.customers, { reg: r }).text, "K1 nợ bao nhiêu");
  assert.equal(T.mask("Hoà Phát Cần Thơ thì sao", S2.customers, { reg: r }).text, "K2 thì sao");
  assert.equal(T.mask("còn Minh Phú", S2.customers, { reg: r }).text, "còn K1", "cùng khách cùng mã");
});
const A = (it, d = DM, map = {}) => T.answer({ ctx: "quan_ly", ...it }, map, d);
t("9.4 kỹ năng mới trả lời đúng số", () => {
  const g = A({ y: "gia_sp", tu_khoa: "td100" });
  assert.match(g, /TD100G2.*Giá bán: <b>450\.000.*Tồn kho: <b>12<\/b>.*dưới mức tối thiểu.*30 ngày qua: <b>10<\/b>/s);
  assert.ok(!/300\.000/.test(g), "không lộ giá vốn");
  assert.match(A({ y: "gia_sp", tu_khoa: "Bosch" }), /2 sản phẩm khớp/);
  assert.match(A({ y: "ton_kho", tu_khoa: "Bosch" }), /GSB 120.*GWS 060/s);
  assert.match(A({ y: "ds_don", trang_thai: "moi" }), /Có <b>1<\/b> đơn &quot;Báo giá&quot;.*DH00003/s);
  assert.match(A({ y: "ds_don", tu: d0(1), den: d0(0), nhan_ky: "2 ngày qua" }), /Có <b>2<\/b> đơn 2 ngày qua, tổng <b>8\.700\.000/);
  assert.match(A({ y: "vong_doi", loai: "lau", so_ngay: 20 }), /Có <b>1<\/b> khách trên 20 ngày chưa mua.*Hoà Phát/s);
  assert.match(A({ y: "vong_doi", loai: "moi" }), /Minh Phú/);
  assert.match(A({ y: "hoa_hong", ky: "thang_nay" }), /Hoa hồng tháng này: <b>132\.000.*Theo người hưởng/s);
  assert.match(A({ y: "hoa_hong", ky: "thang_nay", cua_toi: true }), /của bạn tháng này: <b>90\.000/);
  assert.match(A({ y: "chi_tieu" }), /Chỉ tiêu doanh số tháng 12\/2026.*Nguyễn Văn An: <b>4\.200\.000.*đạt <b>100%.*Hồ Quốc Thái: <b>4\.500\.000.*đạt <b>50%.*còn thiếu 4\.500\.000/s);
  assert.match(A({ y: "chi_tieu" }, DS), /Bạn: <b>4\.200\.000/);
  assert.match(A({ y: "vieng_tham", ky: "7_ngay" }), /<b>2<\/b> lượt, <b>2<\/b> khách/);
  assert.match(A({ y: "vieng_tham", ky: "7_ngay" }, DS), /của bạn 7 ngày qua: <b>1<\/b> lượt.*Hẹn quay lại/s);
  assert.match(A({ y: "bao_hanh" }), /Có <b>1<\/b> phiếu bảo hành.*BH00007.*Đang kiểm tra · 5 ngày/s);
  assert.match(A({ y: "phai_tra" }), /Tổng phải trả nhà cung cấp <b>7\.000\.000.*NCC Yamasu/s);
  assert.match(A({ y: "tra_phieu", ma_phieu: "PX00012" }), /PX00012.*Sẵn sàng.*theo DH00002/s);
  assert.match(A({ y: "tong_quan" }), /Doanh số hôm nay: <b>4\.500\.000.*tháng này: <b>8\.700\.000.*Báo giá chờ chốt: <b>1<\/b>.*Phiếu xuất chờ giao: <b>1<\/b>.*1 khách nợ trên 90 ngày.*Hàng dưới mức tối thiểu: <b>1<\/b>.*1 quá hạn/s);
  assert.match(A({ y: "mo_man", man: "dong-tien" }), /href="#\/dong-tien".*Báo cáo dòng tiền/s);
  assert.match(A({ y: "mo_man", man: "javascript:alert(1)" }), /chưa tìm thấy/, "đường dẫn lạ không thành link");
  assert.match(A({ y: "cong_no", so_ngay: 60 }), /Nợ trên 60 ngày: <b>2\.000\.000.₫<\/b> từ 1 khách/);
  assert.match(A({ y: "khach", khach: "K1" }, DM, { K1: { id: 1 } }), /ĐT 0901000111.*Cà Mau.*phụ trách|ĐT 0901000111.*Cà Mau/s);
  assert.match(A({ y: "gioi_thieu" }), /Tổng quan.*nhà cung cấp.*Chỉ tiêu, hoa hồng/s);
  assert.doesNotMatch(A({ y: "gioi_thieu" }, DS), /nhà cung cấp/, "kỹ năng chỉ Quản lý không giới thiệu cho nhân viên");
});
t("9.4 so sánh kỳ và khoảng ngày tự do", () => {
  const a = A({ y: "doanh_so", tu: "2026-12-01", den: "2026-12-06", nhan_ky: "tháng này", loai_ky: "thang", so_sanh: "truoc" });
  assert.match(a, /Doanh số tháng này: <b>8\.700\.000.*So với cùng kỳ tháng trước \(01\/11\/2026 đến 06\/11\/2026\): <b>9\.000\.000.₫<\/b>, giảm <b>3,3%/s);
  assert.match(A({ y: "doanh_so", tu: "2026-08-01", den: "2026-08-31", nhan_ky: "tháng 8/2026" }), /tháng 8\/2026: <b>2\.000\.000/);
  const b = A({ y: "thong_ke", do: "so_don", theo: "khong", tu: "2026-12-01", den: "2026-12-06", nhan_ky: "tháng này", loai_ky: "thang", so_sanh: "truoc" });
  assert.match(b, /Số đơn tháng này: <b>2 đơn.*<b>1 đơn<\/b>, tăng <b>100%/s);
  assert.match(A({ y: "thong_ke", do: "doanh_so", theo: "khong", nhan_vien: "NV1", ky: "thang_nay" }, DM, { NV1: { id: "u2" } }), /nhân viên Nguyễn Văn An.*4\.200\.000/s);
  assert.match(A({ y: "doanh_so", ky: "nam_nay", so_sanh: "truoc" }), /So với cùng kỳ năm trước.*chưa có số/s);
});
t("9.4 ghép ý máy với ý AI; hướng dẫn có sẵn; gợi ý", () => {
  const loc = U("doanh số tháng 10 theo tỉnh", { ix });
  const c = T.combine(loc, { intent: { y: "thong_ke", do: "doanh_so", theo: "tinh", ky: "thang_nay" }, sk: 2 });
  assert.deepEqual([c.y, c.tu, c.den, c.ky], ["thong_ke", "2026-10-01", "2026-10-31", undefined], "ngày tháng máy đọc được thắng ky của AI");
  assert.equal(T.combine(U("hoa hồng tháng này", { ix }), { intent: { y: "khong_ro" }, sk: 1 }).y, "hoa_hong", "máy chủ bản cũ: giữ kỹ năng mới của máy");
  assert.equal(T.combine(U("đơn dh5", { ix }), { intent: { y: "doanh_so" }, sk: 2 }).y, "tra_don");
  assert.equal(T.combine({ y: "khong_ro", meta: {} }, { intent: { y: "vong_doi", loai: "lau", tu_ngay: "2026-01-01", den_ngay: "2026-01-31", so_sanh: true }, sk: 2 }).tu, "2026-01-01");
  assert.match(T.guideOf("làm sao xuất hoá đơn", ix), /Đề nghị xuất hoá đơn.*href="#\/hoa-don"/s);
  assert.match(T.guideOf("cách xem tuổi nợ phải thu", ix), /Kế toán › Báo cáo › Tuổi nợ phải thu/);
  assert.equal(T.guideOf("làm sao nấu phở", ix), null);
  assert.deepEqual(T.goiY({ y: "doanh_so" }, DM), ["So với kỳ trước", "Theo nhân viên", "Theo sản phẩm"]);
  assert.deepEqual(T.nearCustomers(["minh", "phuu"], DM).map(c => c.id)[0], 1);
  assert.deepEqual(T.nearCustomers(["tiet", "mai"], DM), []);
});
t("9.4 máy chủ: lời nhắc có ngày hôm nay và câu trước, làm sạch trường mới", () => {
  const b = L.geminiBody("còn tháng trước?", "quan_ly", { q: "doanh số K1 sđt 0912345678", y: '{"y":"doanh_so"}<script>' }, "2026-12-06");
  assert.match(b.systemInstruction.parts[0].text, /Hôm nay là 2026-12-06\./);
  const u = b.contents[0].parts[0].text;
  assert.match(u, /^Câu trước: doanh số K1/); assert.match(u, /Câu này: còn tháng trước\?$/);
  assert.ok(!/0912345678|<script>/.test(u));
  assert.equal(L.geminiBody("x").contents[0].parts[0].text, "Câu này: x");
  assert.deepEqual(L.cleanIntent({ y: "ds_don", trang_thai: "moi", tu_ngay: "2026-11-15", den_ngay: "2026-11-01", chua_thu: true, hack: 1 }), { y: "ds_don", tu_ngay: "2026-11-01", den_ngay: "2026-11-15", trang_thai: "moi", chua_thu: true });
  assert.equal(L.cleanIntent({ y: "doanh_so", tu_ngay: "hôm qua", den_ngay: "2026-13-40" }).tu_ngay, undefined);
  assert.equal(L.cleanIntent({ y: "vong_doi", loai: "x", so_ngay: 60 }).loai, "lau");
  assert.equal(L.cleanIntent({ y: "tra_phieu", ma_phieu: "px 12" }).ma_phieu, "PX00012");
  assert.equal(L.cleanIntent({ y: "tra_phieu" }).y, "cho_xuat");
  assert.equal(L.cleanIntent({ y: "hoa_hong", nhan_vien: "nv2", cua_toi: true }).nhan_vien, "NV2");
  assert.equal(L.todayVN(new Date("2026-12-05T18:30:00Z")), "2026-12-06");
});
console.log(`\n${n}/${n} kiểm thử trợ lý đạt`);
