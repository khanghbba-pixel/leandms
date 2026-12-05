// Phần xử lý chữ của bot LeanDMS: hiểu tin nhắn, dựng câu trả lời HTML.
// Không gọi mạng, không đọc biến môi trường: chạy được cả trên Deno (Edge Function) lẫn Node (test).

export const BTN = {
  my: "Đơn của tôi",
  order: "Tra đơn",
  stock: "Tồn kho",
  debt: "Công nợ khách",
  sales: "Doanh số tháng",
  company: "Doanh thu công ty",
  help: "Hướng dẫn",
} as const;

// Câu bot hỏi lại (force_reply). Người dùng trả lời vào đúng tin này thì bot biết đang tra gì, không cần lưu trạng thái.
export const ASK = {
  order: "Gõ mã đơn cần tra (vd DH00047):",
  stock: "Gõ tên hoặc mã hàng cần xem tồn:",
  debt: "Gõ tên hoặc số điện thoại khách:",
  sold: "Gõ tên hoặc mã hàng để xem số đã bán trong tháng:",
} as const;

export type AskKind = keyof typeof ASK;
export type Intent =
  | { k: "start"; arg: string }
  | { k: "menu" }
  | { k: "help" }
  | { k: "my" }
  | { k: "order"; q: string }
  | { k: "stock"; q: string }
  | { k: "debt"; q: string }
  | { k: "sold"; q: string }
  | { k: "sales" }
  | { k: "company" }
  | { k: "ask"; what: AskKind }
  | { k: "group" }
  | { k: "unlink" }
  | { k: "free"; text: string }
  | { k: "ignore" };

const ORDER_CODE = /^DH\d{3,}$/i;

export function parse(raw: string | undefined, replyTo?: string): Intent {
  const text = (raw ?? "").trim();
  if (!text) return { k: "ignore" };

  const cmd = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
  if (cmd) {
    const name = cmd[1].toLowerCase();
    const arg = (cmd[2] ?? "").trim();
    switch (name) {
      case "start": return { k: "start", arg };
      case "menu": return { k: "menu" };
      case "help": case "huongdan": return { k: "help" };
      case "don": return arg ? { k: "order", q: arg } : { k: "ask", what: "order" };
      case "ton": return arg ? { k: "stock", q: arg } : { k: "ask", what: "stock" };
      case "congno": return arg ? { k: "debt", q: arg } : { k: "ask", what: "debt" };
      case "banra": return arg ? { k: "sold", q: arg } : { k: "ask", what: "sold" };
      case "cuatoi": return { k: "my" };
      case "doanhso": return { k: "sales" };
      case "congty": return { k: "company" };
      case "bangtin": return { k: "group" };
      case "huylienket": return { k: "unlink" };
      default: return { k: "help" };
    }
  }

  switch (text) {
    case BTN.my: return { k: "my" };
    case BTN.order: return { k: "ask", what: "order" };
    case BTN.stock: return { k: "ask", what: "stock" };
    case BTN.debt: return { k: "ask", what: "debt" };
    case BTN.sales: return { k: "sales" };
    case BTN.company: return { k: "company" };
    case BTN.help: return { k: "help" };
  }

  if (replyTo === ASK.order) return { k: "order", q: text };
  if (replyTo === ASK.stock) return { k: "stock", q: text };
  if (replyTo === ASK.debt) return { k: "debt", q: text };
  if (replyTo === ASK.sold) return { k: "sold", q: text };
  if (ORDER_CODE.test(text)) return { k: "order", q: text };
  return { k: "free", text };
}

// ---------- Định dạng ----------
export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const nf = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const nq = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
export const vnd = (n: unknown) => nf.format(Math.round(Number(n) || 0)) + " ₫";
export const qty = (n: unknown) => nq.format(Number(n) || 0);
export const day = (iso: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

// Telegram nhận tối đa 4096 ký tự sau khi bỏ thẻ; giữ dư cho an toàn
export const clip = (html: string, max = 3800) => (html.length <= max ? html : html.slice(0, max).replace(/<[^>]*$/, "") + "\n…");

export type Role = "quan_ly" | "nhan_vien";

export function keyboard(role: Role) {
  const rows = [
    [{ text: BTN.my }, { text: BTN.order }],
    [{ text: BTN.stock }, { text: BTN.debt }],
    role === "quan_ly" ? [{ text: BTN.sales }, { text: BTN.company }] : [{ text: BTN.sales }],
    [{ text: BTN.help }],
  ];
  return { keyboard: rows, resize_keyboard: true, is_persistent: true, input_field_placeholder: "Chọn nút hoặc gõ câu hỏi" };
}

export const forceReply = (what: AskKind) => ({ force_reply: true, input_field_placeholder: ASK[what].replace(/:$/, "") });

export function notLinked(): string {
  return [
    "<b>Chưa liên kết tài khoản LeanDMS</b>",
    "",
    "1. Mở LeanDMS, vào trang Liên kết Telegram.",
    "2. Bấm Tạo mã, rồi bấm Mở Telegram (hoặc gõ <code>/start MÃ</code> vào đây).",
    "",
    "Mã dùng 1 lần, hết hạn sau 15 phút.",
  ].join("\n");
}

export function helpText(role: Role, name: string): string {
  const lines = [
    `Chào <b>${esc(name)}</b>. Bấm nút bên dưới, trả lời ngay cả khi ngoài giờ:`,
    "",
    `• <b>${BTN.my}</b>: 8 đơn gần nhất của anh/chị`,
    `• <b>${BTN.order}</b>: gõ mã đơn, hoặc gửi thẳng mã (vd DH00047)`,
    `• <b>${BTN.stock}</b>: tồn hiện tại theo tên hoặc mã hàng`,
    `• <b>${BTN.debt}</b>: số khách còn nợ (khách của anh/chị)`,
    `• <b>${BTN.sales}</b>: doanh số và tiền đã thu trong tháng`,
  ];
  if (role === "quan_ly") lines.push(`• <b>${BTN.company}</b>: toàn công ty, theo từng người`);
  lines.push(
    "",
    "Câu hỏi khác cứ gõ tự do. Bot ghi nhận và trả lời khi trợ lý bật (giờ làm việc).",
    "",
    "Lệnh: /don, /ton, /congno, /doanhso, /banra (số đã bán theo mặt hàng), /huylienket" + (role === "quan_ly" ? ", /congty, /bangtin (gõ trong group để đặt group bảng tin)" : ""),
  );
  return lines.join("\n");
}

type OrderRow = { code: string; date: string; partner: string; status: string; total: number; paid: number };
export function fmtMyOrders(list: OrderRow[]): string {
  if (!list?.length) return "Anh/chị chưa có đơn nào.";
  const rows = list.map((o) => {
    const left = Math.max(Number(o.total) - Number(o.paid), 0);
    const pay = o.status === "Báo giá" || o.status === "Đã huỷ" ? "" : left > 0 ? ` · còn thu ${vnd(left)}` : " · đã thu đủ";
    return `<b>${esc(o.code)}</b> · ${day(o.date)} · ${esc(o.partner)}\n   ${esc(o.status)} · ${vnd(o.total)}${pay}`;
  });
  return clip(`<b>${BTN.my}</b> (${list.length} đơn gần nhất)\n\n` + rows.join("\n"));
}

type OrderFull = {
  code: string; date: string; partner: string; salesperson: string; status: string; total: number; paid: number; left: number;
  items: { name: string; qty: number; unit: string; amount: number }[];
  pickings: { code: string; date: string; status: string }[];
};
export function fmtOrder(o: OrderFull | null, q: string): string {
  if (!o) return `Không thấy đơn <b>${esc(q)}</b> trong các đơn anh/chị được xem.`;
  const lines = [
    `<b>Đơn ${esc(o.code)}</b> · ${esc(o.status)}`,
    `Ngày ${day(o.date)} · Khách: ${esc(o.partner)}`,
    `NV bán: ${esc(o.salesperson || "chưa gán")}`,
    "",
    ...o.items.map((i) => `• ${esc(i.name)}: ${qty(i.qty)} ${esc(i.unit)} · ${vnd(i.amount)}`),
    "",
    `Tổng: <b>${vnd(o.total)}</b>`,
  ];
  if (o.status !== "Báo giá" && o.status !== "Đã huỷ") lines.push(`Đã thu: ${vnd(o.paid)} · Còn phải thu: <b>${vnd(o.left)}</b>`);
  if (o.pickings?.length) lines.push("", "Giao hàng: " + o.pickings.map((k) => `${esc(k.code)} ${esc(k.status)} (${day(k.date)})`).join("; "));
  return clip(lines.join("\n"));
}

type StockRow = { sku: string; name: string; unit: string; qty: number; min: number };
export function fmtStock(list: StockRow[], q: string): string {
  if (q.trim().length < 2) return "Gõ ít nhất 2 ký tự tên hoặc mã hàng.";
  if (!list?.length) return `Không thấy hàng nào khớp "<b>${esc(q)}</b>".`;
  const rows = list.map((p) => {
    const warn = Number(p.qty) <= 0 ? " · <b>hết hàng</b>" : Number(p.min) > 0 && Number(p.qty) < Number(p.min) ? " · dưới tồn tối thiểu" : "";
    return `• ${p.sku ? `<code>${esc(p.sku)}</code> ` : ""}${esc(p.name)}: <b>${qty(p.qty)}</b> ${esc(p.unit)}${warn}`;
  });
  return clip(`<b>Tồn kho</b> khớp "${esc(q)}"\n\n` + rows.join("\n") + (list.length === 10 ? "\n\nCó thể còn hàng khác, gõ cụ thể hơn." : ""));
}

type DebtRow = { name: string; balance: number; open_orders: number };
export function fmtDebt(list: DebtRow[], q: string): string {
  if (q.trim().length < 2) return "Gõ ít nhất 2 ký tự tên hoặc số điện thoại khách.";
  if (!list?.length) return `Không thấy khách nào khớp "<b>${esc(q)}</b>" trong khách của anh/chị.`;
  const rows = list.map((c) => {
    const b = Number(c.balance);
    const state = b > 0 ? `còn nợ <b>${vnd(b)}</b>` : b < 0 ? `trả dư ${vnd(-b)}` : "không nợ";
    return `• ${esc(c.name)}: ${state}` + (Number(c.open_orders) ? ` · ${c.open_orders} đơn chưa giao xong` : "");
  });
  return clip(`<b>Công nợ khách</b> khớp "${esc(q)}"\n\n` + rows.join("\n"));
}

type Sold = { month: string; rows: { product: string; unit: string; staff: string; qty: number; revenue: number; orders: number }[] };
export function fmtSold(s: Sold, q: string, role: Role): string {
  if (q.trim().length < 2) return "Gõ ít nhất 2 ký tự tên hoặc mã hàng.";
  if (!s?.rows?.length) return `Tháng ${esc(s?.month ?? "")} chưa bán hàng nào khớp "<b>${esc(q)}</b>"` + (role === "quan_ly" ? "." : " trong đơn của anh/chị.");
  const rows = s.rows.map((r) =>
    `• ${esc(r.product)}${role === "quan_ly" ? ` · ${esc(r.staff)}` : ""}: <b>${qty(r.qty)} ${esc(r.unit)}</b> · ${vnd(r.revenue)} (${r.orders} đơn)`);
  return clip(`<b>Đã bán tháng ${esc(s.month)}</b> khớp "${esc(q)}"\n\n` + rows.join("\n"));
}

type Sales = { month: string; orders: number; revenue: number; collected: number; quotes: number };
export function fmtSales(s: Sales): string {
  return [
    `<b>Doanh số tháng ${esc(s.month)}</b>`,
    "",
    `Đơn đã chốt: ${s.orders}`,
    `Doanh số: <b>${vnd(s.revenue)}</b>`,
    `Đã thu: ${vnd(s.collected)}`,
    `Báo giá đang mở: ${s.quotes}`,
  ].join("\n");
}

type Company = {
  month: string; orders: number; revenue: number; receivable: number; quotes: number; to_ship: number;
  by_staff: { name: string; revenue: number; orders: number }[];
};
export function fmtCompany(c: Company | null): string {
  if (!c) return "Chỉ Quản lý xem được doanh thu công ty.";
  return clip([
    `<b>Toàn công ty, tháng ${esc(c.month)}</b>`,
    "",
    `Doanh số: <b>${vnd(c.revenue)}</b> (${c.orders} đơn)`,
    `Phải thu khách (tất cả các tháng): ${vnd(c.receivable)}`,
    `Báo giá đang mở: ${c.quotes} · Phiếu xuất chờ giao: ${c.to_ship}`,
    "",
    ...(c.by_staff.length ? c.by_staff.map((x) => `• ${esc(x.name)}: ${vnd(x.revenue)} (${x.orders} đơn)`) : ["Chưa có đơn chốt trong tháng."]),
  ].join("\n"));
}

export const FREE_ACK = (waiting: number) =>
  "Đã nhận câu hỏi. Câu này cần đọc hiểu nên trợ lý sẽ trả lời khi hệ thống bật (giờ làm việc)" +
  (waiting > 1 ? `, đang có ${waiting} câu chờ.` : ".") +
  "\nViệc gấp: dùng các nút bên dưới, chạy cả ngoài giờ.";

// So sánh bí mật không lộ thời gian
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Giờ Việt Nam (UTC+7, không đổi giờ mùa hè)
export const vnHour = (now = Date.now()) => new Date(now + 7 * 3600e3).getUTCHours();
