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
globalThis.window = globalThis;
new Function(readFileSync(new URL("../js/tro-ly.js", import.meta.url), "utf8"))();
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
  assert.equal(T.ruleIntent("còn máy mài TD100 không").tu_khoa, "mai td100");
  assert.equal(T.ruleIntent("Doanh số tháng trước").ky, "thang_truoc");
  assert.equal(T.ruleIntent("bán chạy nhất năm nay").y, "ban_chay");
  assert.equal(T.ruleIntent("Việc hôm nay").y, "viec");
  assert.equal(T.ruleIntent("Đơn của tôi").y, "don_cua_toi");
  assert.equal(T.ruleIntent("làm sao xuất hoá đơn").y, "huong_dan");
  assert.equal(T.ruleIntent("thời tiết mai thế nào nhỉ").y, "huong_dan");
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
const today = new Date(); const ymd = d => d.toISOString().slice(0, 10); const td = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12));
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
console.log(`\n${n}/${n} kiểm thử trợ lý đạt`);
