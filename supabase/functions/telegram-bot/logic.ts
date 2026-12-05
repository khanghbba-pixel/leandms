// Phần xử lý chữ của bot LeanDMS: hiểu tin nhắn, dựng câu trả lời HTML.
// Không gọi mạng, không đọc biến môi trường: chạy được cả trên Deno (Edge Function) lẫn Node (test).

export const BTN = {
  pay: "Thu tiền",
  ship: "Giao hàng",
  my: "Đơn của tôi",
  order: "Tra đơn",
  stock: "Tồn kho",
  debt: "Công nợ khách",
  sales: "Doanh số",
  company: "Doanh thu công ty",
  help: "Hướng dẫn",
} as const;

// Câu bot hỏi lại (force_reply). Người dùng trả lời vào đúng tin này thì bot biết đang tra gì, không cần lưu trạng thái.
export const ASK = {
  order: "Gõ mã đơn, tên khách, SĐT hoặc tên hàng:",
  stock: "Gõ tên hoặc mã hàng cần xem tồn:",
  debt: "Gõ tên hoặc số điện thoại khách:",
  sold: "Gõ tên hoặc mã hàng để xem số đã bán trong tháng:",
} as const;

export type AskKind = keyof typeof ASK;
const ASK_ORDER_OLD = "Gõ mã đơn cần tra (vd DH00047):";   // tin hỏi cũ còn trong chat trước bản 8.5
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
  | { k: "pay" }
  | { k: "ship" }
  | { k: "stockMenu" }
  | { k: "ask"; what: AskKind }
  | { k: "group" }
  | { k: "news" }
  | { k: "work" }
  | { k: "unlink" }
  | { k: "free"; text: string }
  | { k: "ignore" };

export const ORDER_CODE = /^DH\d{3,}$/i;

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
      case "ton": return arg ? { k: "stock", q: arg } : { k: "stockMenu" };
      case "thutien": return { k: "pay" };
      case "giaohang": return { k: "ship" };
      case "congno": return arg ? { k: "debt", q: arg } : { k: "ask", what: "debt" };
      case "banra": return arg ? { k: "sold", q: arg } : { k: "ask", what: "sold" };
      case "cuatoi": return { k: "my" };
      case "doanhso": return { k: "sales" };
      case "congty": return { k: "company" };
      case "bangtin": case "bantin": return { k: "news" };
      case "nhomviec": return { k: "work" };
      case "huylienket": return { k: "unlink" };
      default: return { k: "help" };
    }
  }

  switch (text) {
    case BTN.my: return { k: "my" };
    case BTN.order: return { k: "ask", what: "order" };
    case BTN.stock: return { k: "stockMenu" };
    case BTN.pay: return { k: "pay" };
    case BTN.ship: return { k: "ship" };
    case BTN.debt: return { k: "ask", what: "debt" };
    case BTN.sales: case "Doanh số tháng": return { k: "sales" };
    case BTN.company: return { k: "company" };
    case BTN.help: return { k: "help" };
  }

  if (replyTo === ASK.order || replyTo === ASK_ORDER_OLD) return { k: "order", q: text };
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
    [{ text: BTN.pay }, { text: BTN.ship }],
    [{ text: BTN.order }, { text: BTN.my }],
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
  // Viết cho người ít dùng điện thoại: không bắt nhớ lệnh, chỉ chỉ vào nút
  const lines = [
    `Chào <b>${esc(name)}</b>. Không cần gõ lệnh, cứ bấm các nút ở dưới ô chat:`,
    "",
    `• <b>${BTN.pay}</b>: xem đơn khách còn nợ, bấm 1 đơn để ghi tiền đã thu`,
    `• <b>${BTN.ship}</b>: xem đơn chờ giao, bấm 1 đơn để ghi số đã giao`,
    `• <b>${BTN.order}</b>: gõ tên khách, số điện thoại, tên hàng hoặc mã đơn`,
    `• <b>${BTN.my}</b>: 8 đơn mới nhất của anh/chị`,
    `• <b>${BTN.stock}</b>: hàng sắp hết, hết hàng, đang chờ giao, hoặc gõ tên hàng`,
    `• <b>${BTN.debt}</b>: khách nào còn nợ bao nhiêu`,
    `• <b>${BTN.sales}</b>: bán được bao nhiêu, thu được bao nhiêu; bấm Hôm nay, 7 ngày, Tháng trước... để đổi kỳ`,
  ];
  if (role === "quan_ly") lines.push(`• <b>${BTN.company}</b>: số của cả công ty và từng người`);
  lines.push(
    "",
    "Nút <b>Mở app</b> (bên trái ô chat): tạo đơn, thu tiền, giao hàng trên màn lớn, dễ bấm hơn.",
    "",
    "Muốn hỏi gì khác cứ gõ như nhắn tin. Câu bot chưa hiểu sẽ được trả lời trong giờ làm việc.",
    "Mất các nút ở dưới? Gõ /menu.",
  );
  if (role === "quan_ly") lines.push(
    "",
    "Dành cho Quản lý: trong nhóm, gõ /bantin để đặt nhóm Bản tin, /nhomviec để đặt nhóm Việc. /congty xem nhanh cả công ty. /huylienket gỡ Telegram này khỏi tài khoản.",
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
  if (!s?.rows?.length) return `Tháng ${esc(s?.month ?? "")} chưa bán hàng nào khớp "<b>${esc(q)}</b>"` + ".";
  const rows = s.rows.map((r) =>
    `• ${esc(r.product)} · ${esc(r.staff)}: <b>${qty(r.qty)} ${esc(r.unit)}</b> · ${vnd(r.revenue)} (${r.orders} đơn)`);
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

// Giờ:phút Việt Nam tính bằng phút trong ngày, và ngày Việt Nam dạng YYYY-MM-DD
export const vnMinutes = (now = Date.now()) => { const d = new Date(now + 7 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const vnDate = (now = Date.now()) => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);

// ---------- Bản tin sáng / chiều ----------
export type DigestKind = "sang" | "chieu";
// Quy ước thông báo (Khang chốt 05/12/2026): mọi tin có tiền tố; group "NTK · Bản tin" chia chủ đề (Topics).
// Bản tin sáng vào chủ đề Nhắc việc, chiều vào chủ đề Doanh số; phiên github-2f map chủ đề -> message_thread_id khi gửi.
export const TAG: Record<DigestKind, string> = { sang: "[Nhắc việc]", chieu: "[Doanh số]" };
export const DIGEST_TOPIC: Record<DigestKind, "nhac_viec" | "doanh_so"> = { sang: "nhac_viec", chieu: "doanh_so" };
// Khung giờ gửi (phút trong ngày): sáng 9:30-11:30, chiều 17:30-20:00. Lỡ khung (bot tắt, lỗi) thì bỏ buổi đó, không gửi muộn.
export const DIGEST_WINDOW: Record<DigestKind, [number, number]> = { sang: [9 * 60 + 30, 11 * 60 + 30], chieu: [17 * 60 + 30, 20 * 60] };
export const digestDue = (now = Date.now()): DigestKind | null => {
  const m = vnMinutes(now);
  for (const k of ["sang", "chieu"] as DigestKind[]) { const [a, b] = DIGEST_WINDOW[k]; if (m >= a && m < b) return k; }
  return null;
};

type Act = { type: string; summary: string; res: string; late: number };
type Ship = { code: string; order: string; partner: string; late: number };
export type DigestPerson = {
  id: string; name: string; role: Role; chat_id: number | null;
  todo_late: number; todo_n: number; todo: Act[]; next_n: number; next: Act[];
  ship: Ship[]; ship_next: number; quotes: number; warranty: number;
  done_acts: number; delivered: number; visits: number;
  orders_day: number; revenue_day: number; revenue_month: number; collected_day: number;
};
export type Digest = { day: string; group_chat: number | null; ship_late_all: number; people: DigestPerson[] };
export type AiNotes = { group: string; people: Record<string, string> };

const ACT: Record<string, string> = { todo: "Việc", call: "Gọi", email: "Email", meeting: "Họp", remind: "Nhắc", upload: "Tải tài liệu" };
const dm = (iso: string) => day(iso).slice(0, 5);
const nextDay = (iso: string) => new Date(Date.parse(iso + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
const actLine = (a: Act) => `• ${esc(ACT[a.type] ?? "Việc")}: ${esc(a.summary || "(không tên)")}${a.res ? " · " + esc(a.res) : ""}${a.late > 0 ? ` <b>(trễ ${a.late} ngày)</b>` : ""}`;
const more = (shown: number, total: number) => (total > shown ? `\n• ... và ${total - shown} việc khác, xem trong app` : "");
const note = (s?: string) => (s && s.trim() ? `\n\n<i>${esc(s.trim())}</i>` : "");

export function fmtDigestPerson(kind: DigestKind, d: Digest, p: DigestPerson, ai?: AiNotes | null): string {
  const L: string[] = [];
  if (kind === "sang") {
    L.push(`${TAG.sang} <b>Bản tin sáng ${dm(d.day)}</b> · ${esc(p.name)}`);
    if (p.todo_n) L.push(`\nViệc cần làm hôm nay: ${p.todo_n}${p.todo_late ? `, trong đó <b>${p.todo_late} quá hạn</b>` : ""}`, ...p.todo.map(actLine), more(p.todo.length, p.todo_n));
    else L.push("\nHôm nay chưa có việc nào tới hạn.");
    if (p.ship.length) L.push(`\nGiao hàng hôm nay: ${p.ship.length}`, ...p.ship.map(s => `• ${esc(s.code)} · ${esc(s.order)} · ${esc(s.partner)}${s.late > 0 ? ` <b>(trễ ${s.late} ngày)</b>` : ""}`));
    const extra = [p.quotes ? `${p.quotes} báo giá đang mở` : "", p.warranty ? `${p.warranty} phiếu bảo hành đang xử lý` : ""].filter(Boolean);
    if (extra.length) L.push("\n" + extra.join(" · "));
    L.push(`\nDoanh số tháng tới nay: <b>${vnd(p.revenue_month)}</b>`);
    if (p.role === "quan_ly") {
      const t = team(d);
      L.push(`\n<b>Cả đội</b>: ${t.todo} việc cần làm (${t.late} quá hạn), ${t.ship} phiếu giao hôm nay` + (d.ship_late_all ? `, <b>${d.ship_late_all} phiếu xuất quá hạn</b>` : "") + `. Doanh số tháng: ${vnd(t.month)}`);
    }
  } else {
    L.push(`${TAG.chieu} <b>Tổng kết ngày ${dm(d.day)}</b> · ${esc(p.name)}`);
    L.push(`\nĐã xử lý: ${p.done_acts} việc xong · ${p.delivered} lần giao · ${p.visits} lần check-in`);
    L.push(`Doanh số hôm nay: <b>${vnd(p.revenue_day)}</b> (${p.orders_day} đơn) · đã thu ${vnd(p.collected_day)}`);
    L.push(`Doanh số tháng tới nay: <b>${vnd(p.revenue_month)}</b>`);
    const left = [p.todo_n ? `${p.todo_n} việc tới hạn chưa xong${p.todo_late ? ` (${p.todo_late} quá hạn)` : ""}` : "", p.ship.length ? `${p.ship.length} phiếu giao chưa xong` : ""].filter(Boolean);
    if (left.length) L.push(`Còn tồn: ${left.join(", ")}`);
    const nd = dm(nextDay(d.day));
    if (p.next_n || p.ship_next) {
      L.push(`\nNgày mai ${nd}: ${p.next_n} việc, ${p.ship_next} phiếu giao`, ...p.next.map(actLine), more(p.next.length, p.next_n));
    } else L.push(`\nNgày mai ${nd}: chưa có việc nào được hẹn.`);
    if (p.role === "quan_ly") {
      const t = team(d);
      L.push(`\n<b>Cả đội hôm nay</b>: ${vnd(t.day)} (${t.orders} đơn), đã thu ${vnd(t.collected)}, ${t.done} việc xong, ${t.delivered} lần giao. Doanh số tháng: ${vnd(t.month)}`);
    }
  }
  return clip(L.filter(x => x !== "").join("\n") + note(ai?.people[p.id]) + (p.role === "quan_ly" && ai?.group ? note("Cả đội: " + ai.group) : ""));
}

function team(d: Digest) {
  const s = (f: (p: DigestPerson) => number) => d.people.reduce((a, p) => a + (Number(f(p)) || 0), 0);
  return { todo: s(p => p.todo_n), late: s(p => p.todo_late), ship: s(p => p.ship.length), day: s(p => p.revenue_day), orders: s(p => p.orders_day),
    month: s(p => p.revenue_month), collected: s(p => p.collected_day), done: s(p => p.done_acts), delivered: s(p => p.delivered) };
}

// Group: sáng là việc từng người (không tên khách); chiều là doanh số từng người (Khang chọn 05/12/2026 cho group thấy doanh số từng người)
export function fmtDigestGroup(kind: DigestKind, d: Digest, ai?: AiNotes | null): string {
  const t = team(d), L: string[] = [];
  if (kind === "sang") {
    L.push(`${TAG.sang} <b>Bản tin sáng ${dm(d.day)}</b>`, `Cả đội: ${t.todo} việc cần làm (${t.late} quá hạn), ${t.ship} phiếu giao hôm nay\n`);
    for (const p of d.people) if (p.todo_n || p.ship.length) L.push(`• ${esc(p.name)}: ${p.todo_n} việc${p.todo_late ? ` (${p.todo_late} quá hạn)` : ""}, ${p.ship.length} giao`);
  } else {
    L.push(`${TAG.chieu} <b>Tổng kết ngày ${dm(d.day)}</b>`, `Cả đội: <b>${vnd(t.day)}</b> (${t.orders} đơn), đã thu ${vnd(t.collected)}, ${t.done} việc xong, ${t.delivered} lần giao\n`);
    for (const p of d.people) if (p.revenue_day || p.done_acts || p.delivered || p.visits || p.collected_day)
      L.push(`• ${esc(p.name)}: ${vnd(p.revenue_day)} (${p.orders_day} đơn), thu ${vnd(p.collected_day)}, ${p.done_acts} việc xong`);
    L.push(`\nDoanh số tháng tới nay: <b>${vnd(t.month)}</b>`);
  }
  return clip(L.join("\n") + note(ai?.group));
}

// ---------- Câu gợi ý ----------
// Luôn có gợi ý theo quy tắc ($0, chạy trên Supabase). Có GEMINI_API_KEY thì Gemini (gói miễn phí) viết lại cho tự nhiên;
// Gemini lỗi / thiếu người nào thì người đó dùng gợi ý quy tắc.
const tr = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1).replace(".0", "").replace(".", ",") + " tỷ" : n >= 1e6 ? (n / 1e6).toFixed(1).replace(".0", "").replace(".", ",") + " triệu" : n >= 1e3 ? Math.round(n / 1e3) + " nghìn" : String(Math.round(n)));
const dayOfMonth = (iso: string) => Number(iso.slice(8, 10)) || 1;
export function ruleNotes(kind: DigestKind, d: Digest): AiNotes {
  const people: Record<string, string> = {}, t = team(d);
  for (const p of d.people) {
    const tips: string[] = [];
    const shipLate = p.ship.filter(s => s.late > 0), oldest = Math.max(0, ...p.todo.map(a => a.late));
    if (kind === "sang") {
      if (p.todo_late) tips.push(`Ưu tiên ${p.todo_late} việc quá hạn trước${oldest > 1 ? `, việc cũ nhất đã trễ ${oldest} ngày` : ""}.`);
      if (shipLate.length) tips.push(`Có ${shipLate.length} phiếu giao bị trễ, nên giao trong buổi sáng.`);
      else if (p.ship.length) tips.push(`Hôm nay có ${p.ship.length} phiếu cần giao.`);
      if (tips.length < 2 && p.quotes >= 3) tips.push(`${p.quotes} báo giá đang mở, gọi khách để chốt bớt.`);
      if (!tips.length) tips.push(p.role === "quan_ly" ? "Không có việc gấp, có thể rà báo cáo và đơn chờ duyệt." : "Chưa có việc tới hạn, dành thời gian check-in khách và tìm đơn mới.");
    } else {
      const avg = p.revenue_month / dayOfMonth(d.day);
      if (p.revenue_day > 0) tips.push(`Chốt ${p.orders_day} đơn, ${tr(p.revenue_day)}` + (avg > 0 && p.revenue_month > p.revenue_day ? `, bằng ${Math.round((p.revenue_day / avg) * 100)}% trung bình mỗi ngày của tháng.` : "."));
      else if (!p.done_acts && !p.visits && !p.delivered) tips.push("Hôm nay chưa ghi nhận đơn, việc xong hay lần check-in nào.");
      else tips.push(`Chưa có đơn mới, đã xong ${p.done_acts} việc, ${p.visits} lần check-in.`);
      if (p.todo_late) tips.push(`Còn ${p.todo_late} việc quá hạn, xử lý đầu giờ mai.`);
      else if (p.next_n || p.ship_next) tips.push(`Mai có ${p.next_n} việc và ${p.ship_next} phiếu giao đã hẹn.`);
    }
    people[p.id] = tips.slice(0, 2).join(" ");
  }
  let group: string;
  if (kind === "sang") {
    group = t.late ? `Cả đội có ${t.late} việc quá hạn, xử lý trước 12h.` : t.todo ? `Cả đội có ${t.todo} việc tới hạn hôm nay, chưa có việc quá hạn.` : "Hôm nay chưa có việc tới hạn.";
    if (d.ship_late_all) group += ` ${d.ship_late_all} phiếu xuất đang trễ, Quản lý kiểm tra giúp.`;
  } else {
    const top = [...d.people].filter(p => p.revenue_day > 0).sort((a, b) => b.revenue_day - a.revenue_day);
    const avg = t.month / dayOfMonth(d.day);
    group = t.day > 0 ? `Hôm nay cả đội đạt ${tr(t.day)}` + (avg > 0 && t.month > t.day ? `, bằng ${Math.round((t.day / avg) * 100)}% trung bình ngày của tháng.` : ".") : "Hôm nay cả đội chưa có đơn mới.";
    if (top.length > 1) group += ` Dẫn đầu: ${top[0].name} (${tr(top[0].revenue_day)}).`;
    if (t.late) group += ` Còn ${t.late} việc quá hạn chuyển sang mai.`;
  }
  return { group, people };
}

// ---------- Gemini (không bắt buộc) ----------
// Gói miễn phí: Google được dùng nội dung gửi lên, nên CHỈ gửi số đếm ẩn danh (p1, p2...): không tên nhân viên, tên khách,
// số điện thoại, nội dung việc. Câu trả lời ghép lại tên trên máy chủ.
export function aiInput(kind: DigestKind, d: Digest) {
  return {
    buoi: kind === "sang" ? "sáng, đầu ngày làm việc" : "chiều, cuối ngày làm việc", ngay: d.day,
    phieu_xuat_qua_han_ca_doi: d.ship_late_all,
    nhan_vien: d.people.map((p, i) => ({
      id: "p" + (i + 1), vai_tro: p.role === "quan_ly" ? "Quản lý" : "Nhân viên",
      viec_toi_han: p.todo_n, viec_qua_han: p.todo_late, viec_ngay_mai: p.next_n,
      loai_viec_toi_han: p.todo.reduce((a: Record<string, number>, x) => { const k = ACT[x.type] ?? "Việc"; a[k] = (a[k] ?? 0) + 1; return a; }, {}),
      phieu_giao_toi_han: p.ship.length, phieu_giao_tre_nhat_ngay: Math.max(0, ...p.ship.map(s => s.late)), phieu_giao_ngay_mai: p.ship_next,
      bao_gia_dang_mo: p.quotes, bao_hanh_dang_xu_ly: p.warranty,
      viec_da_xong_hom_nay: p.done_acts, lan_giao_hom_nay: p.delivered, lan_check_in_hom_nay: p.visits,
      don_hom_nay: p.orders_day, doanh_so_hom_nay: p.revenue_day, da_thu_hom_nay: p.collected_day, doanh_so_thang: p.revenue_month,
    })),
  };
}
export const AI_SYSTEM = [
  "Bạn viết lời nhắn ngắn cho bản tin Telegram của một đội bán hàng nhỏ (máy bơm, thiết bị) tại Việt Nam.",
  "Dữ liệu là số liệu thật của từng nhân viên trong ngày. Chỉ dựa vào các con số được đưa, không bịa thêm, không đoán nguyên nhân.",
  "Buổi sáng: với mỗi người, 1-2 câu nói nên ưu tiên gì hôm nay (việc quá hạn, phiếu giao trễ, báo giá đang mở). Nhóm: 1-2 câu cho cả đội.",
  "Buổi chiều: với mỗi người, 1-2 câu nhận xét kết quả hôm nay và điều cần lưu ý cho ngày mai. Nhóm: 2 câu tổng kết cả đội.",
  "Dữ liệu ẩn danh (p1, p2...): không viết mã p1, không đoán tên; nói trực tiếp với người đọc bằng 'anh/chị'. Lời nhóm không nêu tên ai.",
  "Giọng thân thiện, thẳng, như trưởng nhóm nói với anh em; không khen sáo rỗng, không dùng emoji, không dùng dấu gạch ngang dài.",
  "Người không có việc và không có số thì viết một câu ngắn trung tính. Tiền viết dạng 1,5 triệu hoặc 250 nghìn.",
].join("\n");
export const AI_SCHEMA = {
  type: "object", additionalProperties: false, required: ["nhom", "nguoi"],
  properties: {
    nhom: { type: "string" },
    nguoi: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "nhan_xet"], properties: { id: { type: "string" }, nhan_xet: { type: "string" } } } },
  },
};
// Đọc JSON AI trả về, map id p1..pn về id tài khoản; sai khuôn thì trả null (bản tin vẫn gửi, chỉ thiếu nhận xét)
export function parseAiNotes(text: string | undefined, d: Digest): AiNotes | null {
  try {
    const j = JSON.parse(text ?? "");
    if (typeof j?.nhom !== "string" || !Array.isArray(j?.nguoi)) return null;
    const people: Record<string, string> = {};
    for (const x of j.nguoi) { const i = Number(String(x?.id ?? "").replace(/^p/, "")) - 1; if (d.people[i] && typeof x.nhan_xet === "string") people[d.people[i].id] = x.nhan_xet.replace(/—/g, "-").slice(0, 400); }
    return { group: j.nhom.replace(/—/g, "-").slice(0, 600), people };
  } catch { return null; }
}

// Nút bấm trong tin (inline keyboard). ap:1:<id> duyệt giá, ap:0:<id> từ chối, ch:<id> chốt đơn. Khác mẫu thì bỏ qua.
export type CbAct = { k: "approve"; id: number; ok: boolean } | { k: "confirm"; id: number }
  | { k: "od"; code: string } | { k: "st"; f: StockFilter | "q" } | { k: "sl"; period: Period; scope: "me" | "all" } | null;
export function parseCallback(d?: string): CbAct {
  const o = /^od:(DH\d{3,12})$/.exec(d ?? "");
  if (o) return { k: "od", code: o[1] };
  const t = /^st:(low|out|wait|q)$/.exec(d ?? "");
  if (t) return { k: "st", f: t[1] as StockFilter | "q" };
  const l = /^sl:([a-z_0-9]{2,12}):(me|all)$/.exec(d ?? "");
  if (l && PERIODS.some(([k]) => k === l[1])) return { k: "sl", period: l[1] as Period, scope: l[2] as "me" | "all" };
  const a = /^ap:([01]):(\d{1,12})$/.exec(d ?? "");
  if (a) return { k: "approve", ok: a[1] === "1", id: Number(a[2]) };
  const c = /^ch:(\d{1,12})$/.exec(d ?? "");
  if (c) return { k: "confirm", id: Number(c[1]) };
  return null;
}

// Thân yêu cầu Gemini Interactions API (tài liệu aistudio.google.com/docs/structured-output, Api-Revision 2026-05-20)
export function geminiBody(kind: DigestKind, d: Digest, model: string) {
  return {
    model,
    input: AI_SYSTEM + "\n\nTrả về JSON đúng khuôn. Số liệu:\n" + JSON.stringify(aiInput(kind, d)),
    response_format: { type: "text", mime_type: "application/json", schema: AI_SCHEMA },
    generation_config: { thinking_level: model.includes("lite") ? "minimal" : "low" },
  };
}
// Lấy chữ từ phản hồi Interactions API: steps[].type = "model_output" → content[].text
export function geminiText(j: unknown): string {
  const steps = (j as { steps?: { type?: string; content?: { type?: string; text?: string }[] }[] })?.steps ?? [];
  return steps.filter(x => x.type === "model_output").flatMap(x => x.content ?? []).filter(c => c.type === "text").map(c => c.text ?? "").join("");
}
// Gemini đè lên gợi ý quy tắc từng người; ai Gemini bỏ sót thì giữ gợi ý quy tắc
export const mergeNotes = (rule: AiNotes, ai: AiNotes | null): AiNotes =>
  ai ? { group: ai.group.trim() || rule.group, people: { ...rule.people, ...Object.fromEntries(Object.entries(ai.people).filter(([, v]) => v.trim())) } } : rule;

// Ngoài giờ 21h tới 7h: tin không gấp gửi im lặng (không kêu)
export const quietHour = (now = Date.now()) => { const h = vnHour(now); return h >= 21 || h < 7; };

// Lời giới thiệu đăng vào từng chủ đề khi bot vừa tạo (im lặng)
export const TOPIC_INTRO: Record<string, string> = {
  doanh_so: "[Doanh số] Đơn chốt, huỷ trong ngày gom vào 1 tin \"Hôm nay\" (bot sửa dần, không kêu). 17h30 có bản tin doanh số từng người.",
  nhac_viec: "[Nhắc việc] 9h30 mỗi sáng: việc tới hạn, việc quá hạn, phiếu giao hôm nay của cả đội.",
  giao_hang: "[Giao hàng] Đơn xuất kho, giao xong trong ngày gom vào 1 tin \"Hôm nay\", không kêu.",
  canh_bao: "[Cảnh báo] Hàng tồn âm, dưới mức tối thiểu. Chủ đề duy nhất kêu ngay khi có việc.",
  chung: "[Trao đổi chung] Chỗ anh em nhắn với nhau. Bot không đăng vào đây.",
};
export const GENERAL_TOPIC = "Trao đổi chung";

// ---------- Hoá đơn điện tử (8.4) ----------
// Đọc file XML hoá đơn theo Thông tư 78 (không cần thư viện XML): ký hiệu, số, ngày, MST người mua, tiền hàng, thuế, tổng.
export type EInv = { inv_series?: string; inv_no?: string; inv_date?: string; tax_code?: string; untaxed?: number; vat?: number; total?: number };
const xtag = (s: string, t: string) => s.match(new RegExp(`<(?:[\\w-]+:)?${t}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${t}>`))?.[1]?.trim() ?? "";
export function parseInvoiceXml(xml: string): EInv | null {
  if (!/<(?:[\w-]+:)?(HDon|DLHDon|TTChung)\b/.test(xml)) return null;
  const buyer = xml.match(/<(?:[\w-]+:)?NMua\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?NMua>/)?.[1] ?? "";
  const n = (t: string) => { const v = xtag(xml, t); return v === "" || isNaN(Number(v)) ? undefined : Number(v); };
  const out: EInv = { inv_series: xtag(xml, "KHMSHDon") + xtag(xml, "KHHDon"), inv_no: xtag(xml, "SHDon"), inv_date: xtag(xml, "NLap").slice(0, 10), tax_code: xtag(buyer, "MST"),
    untaxed: n("TgTCThue"), vat: n("TgTThue"), total: n("TgTTTBSo") };
  return out.inv_no || out.total != null ? out : null;
}
// Mã đề nghị ghi kèm file (vd "DN0012", "dn 12")
export const invCode = (caption?: string) => { const m = (caption ?? "").match(/\bDN\s?(\d{1,6})\b/i); return m ? "DN" + m[1].padStart(4, "0") : ""; };
export const isInvoiceFile = (name = "", mime = "") => /\.xml$/i.test(name) || /xml/i.test(mime) ? "xml" : /\.pdf$/i.test(name) || mime === "application/pdf" ? "pdf" : null;

// ---------- Bản 8.5: tra đơn theo khách, thu tiền, giao hàng, tồn kho có lọc, doanh số theo kỳ ----------
// Dữ liệu lấy từ các hàm tg_app_* (supabase/07-telegram-thao-tac.sql), dùng chung với Mini App.
export const appUrl = (app: string, params: string) => app ? app + (app.includes("?") ? "&" : "?") + params : "";

export type OrderLite = {
  id: number; code: string; date: string; partner: string; phone?: string; province?: string; status: string; status_label: string;
  total: number; paid: number; left: number; ship_id?: number | null; ship_code?: string | null; salesperson?: string;
};
const canPay = (o: OrderLite) => Number(o.left) > 0 && o.status !== "moi" && o.status !== "huy";

export function fmtOrderList(list: OrderLite[], title: string, empty: string): string {
  if (!list?.length) return empty;
  const sum = list.reduce((a, o) => a + Math.max(Number(o.left) || 0, 0), 0);
  const rows = list.slice(0, 12).map((o) =>
    `<b>${esc(o.code)}</b> · ${day(o.date)} · ${esc(o.partner)}\n   ${esc(o.status_label)} · ${vnd(o.total)}` +
    (o.status === "moi" || o.status === "huy" ? "" : Number(o.left) > 0 ? ` · còn nợ ${vnd(o.left)}` : " · đã thu đủ"));
  return clip(`<b>${esc(title)}</b> (${list.length} đơn${sum > 0 ? ", còn nợ " + vnd(sum) : ""})\n\n` + rows.join("\n") +
    (list.length > 12 ? `\n\nCòn ${list.length - 12} đơn nữa, mở app để xem hết.` : ""));
}

// Nút dưới danh sách: mỗi đơn 1 nút. Có Mini App thì mở thẳng màn thu tiền / giao hàng; không có thì xem chi tiết trong chat.
export function orderListKb(list: OrderLite[], app: string, go: "pay" | "ship" | "order") {
  const label = (o: OrderLite) => `${o.code} · ${o.partner}`.slice(0, 40) + (go === "pay" ? " · " + vnd(o.left) : "");
  const rows: unknown[][] = (list ?? []).slice(0, 8).map((o) => [app
    ? { text: label(o), web_app: { url: appUrl(app, `go=${go}&id=${o.id}`) } }
    : { text: label(o), callback_data: `od:${o.code}` }]);
  if (app) rows.push([{ text: go === "pay" ? "Mở danh sách thu tiền" : go === "ship" ? "Mở danh sách giao hàng" : "Tra trong app", web_app: { url: appUrl(app, `go=${go === "order" ? "find" : go}`) } }]);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

// Nút thao tác dưới chi tiết 1 đơn
export function orderActionsKb(o: OrderLite | null | undefined, app: string) {
  if (!o || !app) return undefined;
  const row: unknown[] = [];
  if (canPay(o)) row.push({ text: "Thu tiền", web_app: { url: appUrl(app, `go=pay&id=${o.id}`) } });
  if (o.ship_id) row.push({ text: "Giao hàng", web_app: { url: appUrl(app, `go=ship&id=${o.id}`) } });
  return { inline_keyboard: [...(row.length ? [row] : []), [{ text: "Xem trong app", web_app: { url: appUrl(app, `go=order&id=${o.id}`) } }]] };
}

export type StockFilter = "all" | "low" | "out" | "wait";
export const STOCK_TITLE: Record<StockFilter, string> = { all: "Tồn kho", low: "Hàng sắp hết", out: "Hàng hết hoặc tồn âm", wait: "Hàng đang chờ giao" };
export function stockKb(app: string) {
  const rows: unknown[][] = [
    [{ text: "Sắp hết", callback_data: "st:low" }, { text: "Hết hàng", callback_data: "st:out" }],
    [{ text: "Đang chờ giao", callback_data: "st:wait" }, { text: "Gõ tên hàng", callback_data: "st:q" }],
  ];
  if (app) rows.push([{ text: "Xem trong app", web_app: { url: appUrl(app, "go=stock") } }]);
  return { inline_keyboard: rows };
}
export const STOCK_MENU = "<b>Tồn kho</b>\nChọn 1 bộ lọc bên dưới, hoặc gõ tên / mã hàng (vd <code>/ton bơm</code>).";

type StockRow2 = { sku: string; name: string; unit: string; qty: number; min: number; wait: number; free: number };
export function fmtStockList(list: StockRow2[], f: StockFilter): string {
  if (!list?.length) return `<b>${STOCK_TITLE[f]}</b>\n\nKhông có mặt hàng nào.`;
  const rows = list.slice(0, 25).map((p) => {
    const extra = Number(p.wait) > 0 ? ` · chờ giao ${qty(p.wait)} · bán được ${qty(p.free)}` : "";
    const min = f === "low" && Number(p.min) > 0 ? ` (tối thiểu ${qty(p.min)})` : "";
    return `• ${p.sku ? `<code>${esc(p.sku)}</code> ` : ""}${esc(p.name)}: <b>${qty(p.qty)}</b> ${esc(p.unit)}${min}${extra}`;
  });
  return clip(`<b>${STOCK_TITLE[f]}</b> (${list.length} mã)\n\n` + rows.join("\n") + (list.length > 25 ? `\n\nCòn ${list.length - 25} mã nữa, mở app để xem hết.` : ""));
}

export type Period = "today" | "yesterday" | "7d" | "week" | "month" | "last_month" | "quarter" | "year";
export const PERIODS: [Period, string][] = [["today", "Hôm nay"], ["7d", "7 ngày"], ["month", "Tháng này"], ["last_month", "Tháng trước"], ["quarter", "Quý này"], ["year", "Năm nay"]];
export function salesKb(period: Period, scope: "me" | "all", role: Role) {
  const b = ([k, t]: [Period, string]) => ({ text: (k === period ? "• " : "") + t, callback_data: `sl:${k}:${scope}` });
  const rows: unknown[][] = [PERIODS.slice(0, 3).map(b), PERIODS.slice(3).map(b)];
  if (role === "quan_ly") rows.push([
    { text: (scope === "me" ? "• " : "") + "Của tôi", callback_data: `sl:${period}:me` },
    { text: (scope === "all" ? "• " : "") + "Toàn công ty", callback_data: `sl:${period}:all` },
  ]);
  return { inline_keyboard: rows };
}
type Sales2 = {
  label: string; scope: "me" | "all"; name: string; orders: number; revenue: number; collected: number; quotes: number;
  by_staff?: { name: string; orders: number; revenue: number }[] | null;
  top_customers: { name: string; orders: number; revenue: number }[]; top_products: { name: string; unit: string; qty: number; revenue: number }[];
};
export function fmtSales2(s: Sales2): string {
  const l = [
    `<b>Doanh số ${esc(String(s.label ?? "").toLowerCase())}</b> · ${s.scope === "all" ? "toàn công ty" : esc(s.name)}`,
    "",
    `Doanh số: <b>${vnd(s.revenue)}</b> (${s.orders} đơn chốt)`,
    `Đã thu trong kỳ: ${vnd(s.collected)}`,
    `Báo giá đang mở: ${s.quotes}`,
  ];
  if (s.scope === "all" && s.by_staff?.length) l.push("", "<b>Theo người</b>", ...s.by_staff.map((x) => `• ${esc(x.name)}: ${vnd(x.revenue)} (${x.orders} đơn)`));
  if (s.top_customers?.length) l.push("", "<b>Khách mua nhiều</b>", ...s.top_customers.slice(0, 3).map((x) => `• ${esc(x.name)}: ${vnd(x.revenue)}`));
  if (s.top_products?.length) l.push("", "<b>Hàng bán chạy</b>", ...s.top_products.slice(0, 3).map((x) => `• ${esc(x.name)}: ${qty(x.qty)} ${esc(x.unit)} · ${vnd(x.revenue)}`));
  if (!Number(s.orders)) l.push("", "Chưa có đơn chốt trong kỳ này.");
  return clip(l.join("\n"));
}

// Tin gõ tự do trông như từ khoá tra cứu (ngắn, không dấu hỏi, không từ để hỏi) thì bot thử tra đơn trước khi xếp hàng chờ trợ lý
export const looksLikeSearch = (t: string) => {
  const s = t.trim();
  return s.length >= 2 && s.length <= 40 && !/[?？]/.test(s) && s.split(/\s+/).length <= 5 &&
    !/(?<!\p{L})(bao nhiêu|mấy|sao|gì|nào|không|chưa|ai|khi nào|ở đâu|thế nào)(?!\p{L})/iu.test(s);
};
