// LeanDMS: Trợ lý hỏi đáp (nút tròn góc phải dưới).
// Luồng: câu hỏi -> che tên khách thành K1, K2..., che SĐT -> hàm máy chủ "tro-ly" (Gemini gói miễn phí) chỉ trả về Ý ĐỊNH
// -> app tự tra số trong dữ liệu đã tải (đúng quyền RLS của người hỏi) và viết câu trả lời. Không gửi số liệu nào lên Google.
// Máy chủ hết lượt / mất mạng / chạy thử: đoán ý bằng quy tắc ngay trên máy (ruleIntent), vẫn trả lời được.
(() => {
  'use strict';
  const W = window;
  const D = () => W.DMS;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s ?? '').normalize('NFC').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const nf = new Intl.NumberFormat('vi-VN');
  const money = n => nf.format(Math.round(Number(n) || 0)) + ' ₫';
  const num = n => nf.format(Math.round((Number(n) || 0) * 100) / 100);
  const fmtDate = s => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ---------- Che dữ liệu trước khi gửi ----------
  // Thay tên khách (đủ tên hoặc phần trước dấu " - ") bằng K<n>; so khớp không dấu, không phân biệt hoa thường
  function mask(q, customers) {
    let text = String(q ?? '').normalize('NFC').slice(0, 300);
    const map = {};
    const keys = [];
    (customers || []).forEach(c => {
      const full = String(c.name || '').trim();
      if (!full) return;
      const short = full.split(/\s+-\s+/)[0].trim();
      [full, short].forEach(k => { if (norm(k).length >= 4) keys.push({ k: norm(k), c }); });
    });
    keys.sort((a, b) => b.k.length - a.k.length);
    let n = 0;
    for (const { k, c } of keys) {
      let i = norm(text).indexOf(k);
      while (i >= 0) {
        const before = i === 0 ? ' ' : norm(text)[i - 1], after = norm(text)[i + k.length] ?? ' ';
        if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) { i = norm(text).indexOf(k, i + 1); continue; }
        let tok = Object.keys(map).find(t => map[t].id === c.id);
        if (!tok) { tok = 'K' + ++n; map[tok] = c; }
        text = text.slice(0, i) + tok + text.slice(i + k.length);
        i = norm(text).indexOf(k, i + tok.length);
      }
    }
    text = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/g, '[sđt]');
    return { text, map };
  }

  // ---------- Ngữ cảnh theo bộ phận (1 khoá, nhiều ngữ cảnh; Khang chốt 06/12/2026) ----------
  // Ngữ cảnh = góc nhìn: đổi gợi ý, câu hỏi được trả lời và cách hiểu câu mơ hồ. Quyền xem số liệu vẫn theo vai trò + RLS.
  const CTX = {
    ban_hang: { label: 'Bán hàng', sub: 'Đơn, tồn kho báo khách, công nợ, doanh số',
      y: ['tra_don', 'don_cua_toi', 'ton_kho', 'cong_no', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'ban_chay', 'viec'],
      chips: ['Đơn của tôi', 'Còn máy mài không?', 'Khách nào còn nợ?', 'Doanh số tháng này', 'Việc hôm nay'] },
    kho: { label: 'Kho', sub: 'Tồn kho, hàng sắp hết, phiếu chờ xuất',
      y: ['tra_don', 'ton_kho', 'cho_xuat', 'ban_chay', 'thong_ke', 'viec'],
      chips: ['Phiếu chờ xuất', 'Hàng sắp hết', 'Hết hàng', 'Bán chạy tháng này', 'Việc hôm nay'] },
    tai_chinh: { label: 'Tài chính', sub: 'Công nợ, tiền đã thu, chưa xuất hoá đơn',
      y: ['tra_don', 'cong_no', 'thu_tien', 'chua_hoa_don', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'viec'],
      chips: ['Khách nào còn nợ?', 'Thu tiền tháng này', 'Chưa xuất hoá đơn', 'Doanh số tháng này', 'Việc hôm nay'] },
    quan_ly: { label: 'Quản lý', sub: 'Mọi mảng, doanh số cả công ty', mgr: true,
      y: ['tra_don', 'don_cua_toi', 'ton_kho', 'cho_xuat', 'cong_no', 'thu_tien', 'chua_hoa_don', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'ban_chay', 'viec'],
      chips: ['Doanh số tháng này', 'Khách mua nhiều nhất', 'Doanh số theo tỉnh', 'Nhân viên nào bán nhiều nhất', 'Khách nào còn nợ?', 'Thu tiền tháng này', 'Phiếu chờ xuất', 'Hàng sắp hết'] }
  };
  const ALWAYS = ['huong_dan', 'chao', 'gioi_thieu', 'khong_ro'];
  const ctxList = mgr => Object.keys(CTX).filter(k => mgr || !CTX[k].mgr);
  // Câu hỏi ngoài ngữ cảnh: trả lời ngữ cảnh nào lo được (null nếu ngữ cảnh hiện tại lo được)
  function ctxFor(y, ctx, mgr) {
    if (ALWAYS.includes(y) || (CTX[ctx] && CTX[ctx].y.includes(y))) return null;
    return ctxList(mgr).find(k => CTX[k].y.includes(y)) || 'none';
  }
  // Bản 9.1: tự chọn ngữ cảnh theo câu hỏi, không bắt người dùng bấm xác nhận.
  // Quản lý hỏi ngoài ngữ cảnh thì về Quản lý (xem cả công ty), nhân viên thì về ngữ cảnh đầu tiên lo được câu đó.
  function autoCtx(y, ctx, mgr) {
    const o = ctxFor(y, ctx, mgr);
    if (!o || o === 'none') return o;
    return mgr && CTX.quan_ly.y.includes(y) ? 'quan_ly' : o;
  }

  // ---------- Đoán ý bằng quy tắc (dự phòng, không cần mạng) ----------
  function ruleIntent(masked, ctx = 'ban_hang') {
    const t = norm(masked);
    const out = {};
    const code = t.match(/\bdh\s?0*(\d{1,8})\b/);
    const k = String(masked).match(/\bK\d{1,4}\b/);
    if (k) out.khach = k[0];
    out.ky = /hom nay|today/.test(t) ? 'hom_nay' : /7 ngay|tuan/.test(t) ? '7_ngay' : /thang truoc/.test(t) ? 'thang_truoc' : /quy/.test(t) ? 'quy_nay' : /nam nay|ca nam/.test(t) ? 'nam_nay' : /tat ca|tu truoc/.test(t) ? 'tat_ca' : 'thang_nay';
    if (code) return { y: 'tra_don', ma_don: 'DH' + code[1].padStart(5, '0') };
    if (/lam (duoc )?(nhung )?gi|giup (duoc )?(gi|nhung gi)|biet (lam )?gi|ban la ai|hoi (duoc )?(nhung )?gi|chuc nang/.test(t)) return { y: 'gioi_thieu' };
    if (/^(xin )?chao|^hi\b|^hello|cam on|thank/.test(t)) return { y: 'chao' };
    // Khách mua nhiều nhất / mang lại doanh số lớn nhất
    if (/khach/.test(t) && !/\bno\b|cong no|chua tra/.test(t) && /nhieu nhat|lon nhat|cao nhat|top|kiem (duoc )?nhieu|mua nhieu|doanh so cao|vip|xep hang/.test(t)) return { ...out, y: 'top_khach' };
    if (/lam sao|cach |the nao|o dau|huong dan|bam (nut )?nao/.test(t)) return { y: 'huong_dan' };
    if (/hoa don|xuat hd|\bhd\b/.test(t) && /chua|con|nao/.test(t)) return { y: 'chua_hoa_don' };
    if (/phieu (cho )?xuat|cho xuat|can xuat|chua giao|can giao|cho giao/.test(t) || (ctx === 'kho' && /don (dang )?cho|don chua/.test(t))) return { y: 'cho_xuat' };
    if (/da thu|thu duoc|thu tien|tien ve|phieu thu/.test(t)) return { ...out, y: 'thu_tien' };
    if (/no |cong no|con no|phai thu|chua tra/.test(t + ' ')) return { ...out, y: 'cong_no' };
    // Thống kê linh hoạt (dự phòng khi AI bận): nhóm theo gì, đo gì
    const theo = /tinh|thanh pho|khu vuc|vung/.test(t) ? 'tinh' : /nhan vien|\bsale\b|ai ban|nguoi ban/.test(t) ? 'nhan_vien' : /thuong hieu|nhan hieu/.test(t) ? 'thuong_hieu'
      : /nhom hang|nhom san pham|loai hang|danh muc/.test(t) ? 'nhom_sp' : /tung thang|theo thang|moi thang|cac thang/.test(t) ? 'thang' : /tung ngay|theo ngay|moi ngay|cac ngay/.test(t) ? 'ngay'
      : /san pham|mat hang|hang nao|mua gi|\bsp\b/.test(t) ? 'san_pham' : /khach|ban cho (ai|nhung ai)/.test(t) ? 'khach' : '';
    const doo = /\bno\b|cong no/.test(t) ? 'cong_no' : /da thu|thu duoc|thu tien|tien ve/.test(t) ? 'thu_tien' : /bao nhieu don|so don|may don/.test(t) ? 'so_don' : /so luong|bao nhieu cai|bao nhieu bo|may cai/.test(t) ? 'so_luong' : 'doanh_so';
    if (theo && (theo !== 'khach' || out.khach || /ban cho/.test(t)) && (/nao|nhat|theo|tung|xep hang|\btop\b|nhung|gi\b|ai\b|cac/.test(t) || out.khach)) {
      const asc = /it nhat|thap nhat|kem nhat/.test(t);
      return { ...out, y: 'thong_ke', do: theo === 'san_pham' && doo === 'doanh_so' && !/doanh|tien/.test(t) ? 'so_luong' : doo, theo, ...(asc ? { sap_xep: 'tang' } : {}), ...(/nhat/.test(t) && !/nhung|cac/.test(t) ? { gioi_han: 1 } : {}) };
    }
    if (/ban chay|ban nhieu|chay nhat|top san pham/.test(t)) return { ...out, y: 'ban_chay' };
    if (/doanh so|doanh thu|ban duoc bao nhieu|kpi/.test(t)) return { ...out, y: 'doanh_so' };
    if (/ton|con hang|het hang|sap het|kho/.test(t)) {
      const loc = /sap het|sắp hết/.test(t) ? 'sap_het' : /het hang|da het/.test(t) ? 'het' : 'tat_ca';
      const kw = t.replace(/[?.!,]/g, ' ').replace(/\b(con|ton|kho|bao nhieu|khong|ko|hang|sap|het|da|may|cai|so luong|xem|cho|toi|minh|a|nhe|nha|vay|the|nao|ma|cua)\b/g, ' ').replace(/\s+/g, ' ').trim();
      return { y: 'ton_kho', loc_ton: loc, ...(kw.length >= 2 ? { tu_khoa: kw } : {}) };
    }
    if (/viec|nhac|lich|can lam|goi khach/.test(t)) return { y: 'viec' };
    if (out.khach) return { ...out, y: 'khach' };
    if (/don (cua )?(toi|minh|em|anh)|don dang|don cho/.test(t)) return { y: 'don_cua_toi' };
    return { y: 'khong_ro' };
  }

  // ---------- Khoảng thời gian ----------
  const PERIOD_LABEL = { hom_nay: 'hôm nay', '7_ngay': '7 ngày qua', thang_nay: 'tháng này', thang_truoc: 'tháng trước', quy_nay: 'quý này', nam_nay: 'năm nay', tat_ca: 'từ trước tới nay' };
  function periodRange(ky, now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth(), t = ymd(now);
    switch (ky) {
      case 'hom_nay': return [t, t];
      case '7_ngay': return [ymd(new Date(y, m, now.getDate() - 6)), t];
      case 'thang_truoc': return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
      case 'quy_nay': return [ymd(new Date(y, m - (m % 3), 1)), t];
      case 'nam_nay': return [`${y}-01-01`, t];
      case 'tat_ca': return ['0000-01-01', '9999-12-31'];
      default: return [ymd(new Date(y, m, 1)), t];
    }
  }

  // ---------- Trả lời từ dữ liệu trong app ----------
  const link = (href, text) => `<a href="#/${href}" data-tl-go>${esc(text)}</a>`;
  const ul = rows => `<ul class="tl-list">${rows.map(r => `<li>${r}</li>`).join('')}</ul>`;

  // ---------- Nguồn: các bản ghi đã dùng để tính câu trả lời (bản 9.1) ----------
  // answer() ghi lại từng nhóm bản ghi; khung chat hiện "Nguồn: ..." mở ra xem, bấm từng dòng để mở bản ghi
  let SRC = [];
  const use = (label, rows) => { if (rows && rows.length) SRC.push({ label, rows }); };
  const srcOrder = (o, d) => ({ href: 'ban-hang/' + o.id, t: o.code, s: [o.partner_name, fmtDate(o.order_date), money(o.total)].filter(Boolean).join(' · ') });
  const srcProd = (p, q) => ({ href: 'san-pham/' + p.id, t: p.name, s: `tồn ${num(q)} ${p.unit || ''}`.trim() });
  const srcPick = p => ({ href: 'kho/phieu/' + p.id, t: p.code, s: [p.partner_name, p.src_code, fmtDate(String(p.done_at || p.pick_date || '').slice(0, 10))].filter(Boolean).join(' · ') });
  const srcCust = (c, extra) => ({ href: 'khach-hang/' + c.id, t: c.name, s: extra || '' });
  const SRC_MAX = 60;
  function srcHtml(src, how) {
    if (!src || !src.length) return how ? `<div class="tl-how tl-dim">${how}</div>` : '';
    const n = src.reduce((s, g) => s + g.rows.length, 0);
    const at = new Date();
    const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    return `<details class="tl-src"><summary>Nguồn: ${src.map(g => `${g.rows.length} ${esc(g.label)}`).join(', ')} <span class="tl-dim">· tra lúc ${hm}</span></summary>` +
      src.map(g => `<div class="tl-src-g">${src.length > 1 ? `<div class="tl-dim">${esc(g.label)}</div>` : ''}<ol>${g.rows.slice(0, SRC_MAX).map(r =>
        `<li><a href="#/${r.href}" data-tl-go>${esc(r.t)}</a>${r.s ? ` <span class="tl-dim">${esc(r.s)}</span>` : ''}</li>`).join('')}</ol>${g.rows.length > SRC_MAX ? `<div class="tl-dim">và ${g.rows.length - SRC_MAX} bản ghi khác</div>` : ''}</div>`).join('') +
      `<p class="tl-dim">Tính từ dữ liệu đang tải trong app, theo quyền xem của bạn.${how ? ' ' + how : ''}</p></details>`;
  }

  // Trả lời kèm nguồn: { html, sources }
  function answerFull(intent, map, d = D()) {
    SRC = [];
    const html = answer(intent, map, d);
    const sources = SRC; SRC = [];
    return { html, sources };
  }
  function answer(intent, map, d = D()) {
    const S = d.S, me = S.me || {}, mgr = d.isMgr();
    const OD = d.DOCS.order;
    const counted = o => OD.counted.includes(o.status);
    const custOf = tok => tok && map[tok] ? S.customers.find(c => c.id === map[tok].id) : null;
    switch (intent.y) {
      case 'chao': return esc(intent.tra_loi || 'Chào bạn! Bạn cần tra đơn, tồn kho, công nợ hay doanh số?');
      case 'gioi_thieu': return 'Mình tra số liệu ngay trong LeanDMS, theo quyền xem của bạn. Bạn hỏi kiểu:' + ul([
        '<b>Đơn hàng:</b> "đơn DH00093", "đơn của tôi"', '<b>Kho:</b> "còn máy mài không?", "hàng sắp hết", "phiếu chờ xuất"',
        '<b>Công nợ, tiền:</b> "khách nào còn nợ?", "thu tiền tháng này", "chưa xuất hoá đơn"',
        '<b>Doanh số:</b> "doanh số tháng này", "bán chạy quý này", "khách nào mua nhiều nhất năm nay"',
        '<b>Khách:</b> "khách Minh Phú mua gì gần đây"', '<b>Việc:</b> "việc hôm nay", "làm sao tạo đơn"']) +
        '<span class="tl-dim">Mình không viết văn, không trả lời kiến thức ngoài app.</span>';
      case 'huong_dan': return intent.tra_loi
        ? esc(intent.tra_loi).replace(/\n/g, '<br>')
        : 'Mình chưa trả lời được câu hướng dẫn lúc này (trợ lý AI đang bận). Bạn xem mục Hướng dẫn trong app, hoặc hỏi tra cứu số liệu nhé.';
      case 'tra_don': {
        const o = S.orders.find(x => String(x.code).toUpperCase() === intent.ma_don);
        if (!o) return `Không thấy đơn <b>${esc(intent.ma_don)}</b> (hoặc bạn không có quyền xem đơn này).`;
        use('đơn bán', [srcOrder(o)]);
        const ps = d.calc.payState(OD, o);
        const items = (o.items || []).slice(0, 6).map(i => `${esc(i.product_name)}: ${num(i.qty)} ${esc(i.unit || '')}`);
        return `${link('ban-hang/' + o.id, o.code)} · ${esc(o.partner_name)}<br>Ngày ${fmtDate(o.order_date)} · ${esc(OD.STATUS[o.status]?.label || o.status)} · Tổng <b>${money(o.total)}</b>` +
          (ps ? `<br>${esc(ps.label)}${ps.left > 0 ? `, còn phải thu <b>${money(ps.left)}</b>` : ''}` : '') + (items.length ? ul(items) : '');
      }
      case 'don_cua_toi': {
        const os = S.orders.filter(o => d.salesOf(o) === me.id && o.status !== 'huy')
          .map(o => ({ o, ps: d.calc.payState(OD, o) }))
          .filter(x => !OD.final.includes(x.o.status) || (counted(x.o) && x.ps && x.ps.left > 0))
          .sort((a, b) => String(b.o.order_date).localeCompare(String(a.o.order_date))).slice(0, 8);
        if (!os.length) return 'Bạn không có đơn nào đang dở hay còn nợ. 👍';
        use('đơn bán', os.map(x => srcOrder(x.o)));
        return `Đơn của bạn đang dở hoặc còn phải thu (${os.length}):` + ul(os.map(({ o, ps }) =>
          `${link('ban-hang/' + o.id, o.code)} ${esc(o.partner_name)} · ${esc(OD.STATUS[o.status]?.label || '')}${ps && ps.left > 0 && counted(o) ? ` · còn <b>${money(ps.left)}</b>` : ''}`));
      }
      case 'ton_kho': {
        let ps = S.products.filter(p => d.isGoods(p) && p.active !== false);
        if (intent.tu_khoa) ps = ps.filter(p => d.match(intent.tu_khoa, p.name, p.sku));
        let rows = ps.map(p => ({ p, q: d.calc.qty(p.id), min: Number(p.min_qty) || 0 }));
        const f = intent.loc_ton || 'tat_ca';
        if (f === 'sap_het') rows = rows.filter(r => r.q > 0 && r.min > 0 && r.q <= r.min);
        if (f === 'het') rows = rows.filter(r => r.q <= 0);
        if (!rows.length) return intent.tu_khoa ? `Không thấy sản phẩm khớp "<b>${esc(intent.tu_khoa)}</b>"${f !== 'tat_ca' ? ' trong nhóm này' : ''}.` : f === 'sap_het' ? 'Chưa có mặt hàng nào dưới mức tối thiểu.' : f === 'het' ? 'Không có mặt hàng nào hết hàng.' : 'Chưa có sản phẩm.';
        rows.sort((a, b) => (f === 'tat_ca' && intent.tu_khoa ? b.q - a.q : a.q - b.q));
        use('sản phẩm', rows.map(r => srcProd(r.p, r.q)));
        const head = f === 'sap_het' ? 'Hàng sắp hết (dưới mức tối thiểu)' : f === 'het' ? 'Hàng hết hoặc tồn âm' : 'Tồn kho';
        return `${head}${rows.length > 10 ? ` (10/${rows.length} mặt hàng)` : ''}:` + ul(rows.slice(0, 10).map(r =>
          `${link('san-pham/' + r.p.id, r.p.name)}: <b>${num(r.q)}</b> ${esc(r.p.unit || '')}${r.min ? ` <span class="tl-dim">(tối thiểu ${num(r.min)})</span>` : ''}`));
      }
      case 'cho_xuat': {
        const pk = (S.pickings || []).filter(p => p.type === 'xuat' && (p.status === 'san_sang' || p.status === 'nhap'))
          .sort((a, b) => String(a.pick_date || '').localeCompare(String(b.pick_date || '')));
        if (!pk.length) return 'Không có phiếu xuất nào đang chờ. 👍';
        use('phiếu xuất', pk.map(srcPick));
        return `Có ${pk.length} phiếu xuất đang chờ giao${pk.length > 8 ? ' (8 phiếu cũ nhất)' : ''}:` + ul(pk.slice(0, 8).map(p =>
          `${link('kho/phieu/' + p.id, p.code)} ${esc(p.partner_name || '')}${p.src_code ? ` · ${esc(p.src_code)}` : ''} · ${num((p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0))} sp`));
      }
      case 'thu_tien': {
        const ky = intent.ky || 'thang_nay';
        const [a, b] = periodRange(ky);
        const c = custOf(intent.khach);
        const ps = (S.payments || []).filter(p => p.direction === 'thu' && p.pay_date >= a && p.pay_date <= b && (!c || p.customer_id === c.id));
        const total = ps.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const who = c ? ` từ ${link('khach-hang/' + c.id, c.name)}` : '';
        if (!ps.length) return `Chưa có phiếu thu nào${who} ${PERIOD_LABEL[ky]}.`;
        const all = ps.slice().sort((x, y) => String(y.pay_date).localeCompare(String(x.pay_date)));
        use('phiếu thu', all.map(p => { const cu = p.customer_id && S.customers.find(x => x.id === p.customer_id); return { href: 'cong-no/phieu', t: p.code || fmtDate(p.pay_date), s: [p.code ? fmtDate(p.pay_date) : '', cu ? cu.name : 'Thu khác', money(p.amount)].filter(Boolean).join(' · ') }; }));
        const recent = all.slice(0, 5);
        return `Đã thu${who} ${PERIOD_LABEL[ky]}: <b>${money(total)}</b> (${ps.length} phiếu). Gần nhất:` + ul(recent.map(p => {
          const cu = p.customer_id && S.customers.find(x => x.id === p.customer_id);
          return `${fmtDate(p.pay_date)} · ${cu ? esc(cu.name) : 'Thu khác'} · <b>${money(p.amount)}</b>`;
        }));
      }
      case 'chua_hoa_don': {
        const inv = S.invoices || [];
        const pk = (S.pickings || []).filter(p => p.src_type === 'order' && p.reason === 'ban' && p.status === 'hoan_tat'
          && !inv.some(r => r.picking_id === p.id && r.status !== 'huy') && S.orders.some(o => o.id === p.src_id && o.status !== 'huy'))
          .sort((a, b) => String(b.done_at || b.pick_date || '').localeCompare(String(a.done_at || a.pick_date || '')));
        if (!pk.length) return 'Mọi lần giao đều đã đề nghị xuất hoá đơn. 👍';
        use('phiếu xuất', pk.map(srcPick));
        return `Có ${pk.length} lần giao chưa đề nghị xuất hoá đơn${pk.length > 8 ? ' (8 lần gần nhất)' : ''}:` + ul(pk.slice(0, 8).map(p =>
          `${link('kho/phieu/' + p.id, p.code)} ${esc(p.partner_name || '')} · ${esc(p.src_code || '')} · ${fmtDate(String(p.done_at || p.pick_date || '').slice(0, 10))}`)) + link('hoa-don', 'Mở Đề nghị xuất hoá đơn');
      }
      case 'cong_no': {
        const led = d.calc.ledger('customer');
        const c = custOf(intent.khach);
        if (c) {
          const r = led[c.id];
          if (!r || r.balance <= 0) return `${link('khach-hang/' + c.id, c.name)} không còn nợ.`;
          use('khách', [srcCust(c, 'còn nợ ' + money(r.balance))]);
          const OD2 = d.DOCS.order;
          use('đơn còn phải thu', S.orders.filter(o => o.partner_id === c.id && OD2.counted.includes(o.status)).map(o => ({ o, ps: d.calc.payState(OD2, o) })).filter(x => x.ps && x.ps.left > 0)
            .sort((a, b) => String(a.o.order_date).localeCompare(String(b.o.order_date))).map(x => ({ ...srcOrder(x.o), s: `${fmtDate(x.o.order_date)} · còn ${money(x.ps.left)}` })));
          const ag = d.AGING.map((a, i) => r.aging[i] > 0 ? `${a}: ${money(r.aging[i])}` : '').filter(Boolean);
          return `${link('khach-hang/' + c.id, c.name)} còn nợ <b>${money(r.balance)}</b>.` + (ag.length ? ul(ag.map(esc)) : '');
        }
        const rows = Object.values(led).filter(r => r.balance > 0).sort((a, b) => b.balance - a.balance);
        if (!rows.length) return 'Không có khách nào còn nợ.';
        const total = rows.reduce((s, r) => s + r.balance, 0);
        use('khách còn nợ', rows.map(r => { const cu = S.customers.find(x => x.id === r.id); return cu ? srcCust(cu, 'còn nợ ' + money(r.balance)) : null; }).filter(Boolean));
        return `Tổng phải thu <b>${money(total)}</b> từ ${rows.length} khách. Nợ nhiều nhất:` + ul(rows.slice(0, 8).map(r => {
          const cu = S.customers.find(x => x.id === r.id);
          return `${cu ? link('khach-hang/' + cu.id, cu.name) : 'Khách #' + r.id}: <b>${money(r.balance)}</b>${r.aging[3] > 0 ? ' <span class="tl-warn">có nợ trên 90 ngày</span>' : ''}`;
        }));
      }
      case 'doanh_so': case 'ban_chay': {
        const ky = intent.ky || 'thang_nay';
        const [a, b] = periodRange(ky);
        let os = S.orders.filter(o => counted(o) && o.order_date >= a && o.order_date <= b);
        // Ngữ cảnh Bán hàng: luôn là doanh số của chính mình, kể cả quản lý; Kho/Tài chính/Quản lý thì theo quyền
        const mine = !mgr || intent.ctx === 'ban_hang';
        if (mine) os = os.filter(o => d.salesOf(o) === me.id);
        const who = mine ? ' của bạn' : '';
        use('đơn bán', os.slice().sort((x, y) => String(y.order_date).localeCompare(String(x.order_date))).map(o => srcOrder(o)));
        if (intent.y === 'ban_chay') {
          const m = new Map();
          os.forEach(o => (o.items || []).forEach(i => { const k = i.product_id || i.product_name; const p = i.product_id && S.products.find(z => z.id === i.product_id); const x = m.get(k) || { name: p ? p.name : i.product_name, unit: p ? p.unit : i.unit, q: 0, v: 0 }; x.q += Number(i.qty) || 0; x.v += d.lineAmt(i); m.set(k, x); }));
          const top = [...m.values()].sort((x, y) => y.q - x.q).slice(0, 8);
          if (!top.length) return `Chưa có đơn nào${who} ${PERIOD_LABEL[ky]}.`;
          return `Bán chạy${who} ${PERIOD_LABEL[ky]} (theo số lượng):` + ul(top.map(x => `${esc(x.name)}: <b>${num(x.q)}</b> ${esc(x.unit || '')} · ${money(x.v)}`));
        }
        const total = os.reduce((s, o) => s + Number(o.total), 0);
        let html = `Doanh số${who} ${PERIOD_LABEL[ky]}: <b>${money(total)}</b> (${os.length} đơn).`;
        if (!mine && os.length && intent.y === 'doanh_so') {
          const by = new Map(); os.forEach(o => { const k = d.salesOf(o); by.set(k, (by.get(k) || 0) + Number(o.total)); });
          html += ul([...by.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${esc(d.nameOf(k))}: <b>${money(v)}</b>`));
        }
        return html;
      }
      case 'top_khach': {
        const ky = intent.ky || 'thang_nay';
        const [a, b] = periodRange(ky);
        let os = S.orders.filter(o => counted(o) && o.order_date >= a && o.order_date <= b);
        const mine = !mgr || intent.ctx === 'ban_hang';
        if (mine) os = os.filter(o => d.salesOf(o) === me.id);
        const who = mine ? ' của bạn' : '';
        const m = new Map();
        os.forEach(o => { const x = m.get(o.partner_id) || { id: o.partner_id, name: o.partner_name, v: 0, n: 0 }; x.v += Number(o.total) || 0; x.n++; m.set(o.partner_id, x); });
        const top = [...m.values()].sort((x, y) => y.v - x.v);
        if (!top.length) return `Chưa có đơn nào${who} ${PERIOD_LABEL[ky]}.`;
        const total = top.reduce((s, x) => s + x.v, 0);
        use('khách', top.map(x => { const cu = S.customers.find(c => c.id === x.id); return { href: cu ? 'khach-hang/' + cu.id : 'ban-hang', t: cu ? cu.name : x.name, s: `${money(x.v)} · ${x.n} đơn` }; }));
        return `Khách mua nhiều nhất${who} ${PERIOD_LABEL[ky]} (theo doanh số, ${top.length} khách, tổng ${money(total)}):` + ul(top.slice(0, 8).map(x => {
          const cu = S.customers.find(c => c.id === x.id);
          return `${cu ? link('khach-hang/' + cu.id, cu.name) : esc(x.name)}: <b>${money(x.v)}</b> <span class="tl-dim">${x.n} đơn · ${Math.round(x.v / total * 100)}%</span>`;
        }));
      }
      case 'thong_ke': return thongKe(intent, map, d);
      case 'khach': {
        const c = custOf(intent.khach);
        if (!c) return 'Bạn gõ đúng tên khách giúp mình nhé (vd "khách Minh Phú mua gì gần đây").';
        const st = d.custStats(c);
        const bal = d.calc.balanceOf('customer', c.id);
        const last = (st.orders || []).slice(-3).reverse();
        use('khách', [srcCust(c)]);
        use('đơn bán', (st.orders || []).slice().reverse().map(o => srcOrder(o)));
        return `${link('khach-hang/' + c.id, c.name)}: ${st.n} đơn, tổng ${money(st.revenue)}` + (st.last ? `, lần cuối ${fmtDate(st.last)}` : '') + `. ${bal > 0 ? `Còn nợ <b>${money(bal)}</b>.` : 'Không còn nợ.'}` +
          (last.length ? ul(last.map(o => `${link('ban-hang/' + o.id, o.code)} ${fmtDate(o.order_date)} · ${money(o.total)}`)) : '');
      }
      case 'viec': {
        const t = ymd(new Date());
        const acts = (S.activities || []).filter(a => a.user_id === me.id).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
        if (!acts.length) return 'Bạn không có việc nào đang chờ. 🎉';
        use('việc', acts.map(a => ({ href: 'viec', t: a.summary || d.ACT?.[a.kind]?.label || 'Việc', s: 'hạn ' + fmtDate(a.due_date) })));
        const late = acts.filter(a => a.due_date < t).length;
        return `Bạn có ${acts.length} việc${late ? `, <span class="tl-warn">${late} việc quá hạn</span>` : ''}:` + ul(acts.slice(0, 8).map(a =>
          `${a.due_date < t ? '⚠️ ' : ''}${esc(a.summary || d.ACT?.[a.kind]?.label || 'Việc')} · hạn ${fmtDate(a.due_date)}`)) + link('viec', 'Mở Việc cần làm');
      }
      default:
        return 'Câu này mình chưa hiểu. Bạn hỏi về đơn hàng, tồn kho, phiếu xuất, công nợ, tiền thu, hoá đơn, doanh số, khách mua nhiều nhất, việc cần làm hoặc cách dùng LeanDMS nhé. Gõ "bạn làm được gì" để xem ví dụ.';
    }
  }

  // ---------- Thống kê linh hoạt (bản 9.1.2) ----------
  const DO_LABEL = { doanh_so: 'Doanh số', so_don: 'Số đơn', so_luong: 'Số lượng bán', cong_no: 'Công nợ còn phải thu', thu_tien: 'Tiền đã thu' };
  const THEO_LABEL = { khach: 'khách', san_pham: 'sản phẩm', nhan_vien: 'nhân viên', tinh: 'tỉnh', thuong_hieu: 'thương hiệu', nhom_sp: 'nhóm hàng', thang: 'tháng', ngay: 'ngày' };
  function thongKe(intent, map, d) {
    const S = d.S, me = S.me || {}, mgr = d.isMgr(), OD = d.DOCS.order;
    const ky = intent.ky || (intent.do === 'cong_no' ? 'tat_ca' : 'thang_nay');
    const [a, b] = periodRange(ky);
    const dom = intent.do || 'doanh_so';
    let theo = intent.theo || 'khong';
    const lim = Math.min(Math.max(Number(intent.gioi_han) || 10, 1), 50);
    const asc = intent.sap_xep === 'tang';
    const c = intent.khach && map[intent.khach] ? S.customers.find(x => x.id === map[intent.khach].id) : null;
    const tinh = intent.tinh ? norm(intent.tinh).replace(/^(tinh|thanh pho|tp\.?)\s+/, '') : '';
    // Nhân viên chỉ xem số của chính mình: bỏ lọc theo người khác (chỉ Quản lý lọc được theo nhân viên)
    const nv = mgr && intent.nhan_vien ? (S.profiles || []).filter(p => d.match(intent.nhan_vien, p.full_name)) : null;
    const kw = intent.tu_khoa || '';
    const prodOk = p => !kw || (p && (d.match(kw, p.name, p.sku) || d.match(kw, d.brandOf?.(p)?.name || '') || d.match(kw, d.categLabel?.(p.id) || '')));
    const custOk = cu => (!c || (cu && cu.id === c.id)) && (!tinh || (cu && norm(`${cu.province || ''} ${cu.province_old || ''}`).includes(tinh)));
    const custById = id => S.customers.find(x => x.id === id);
    const mine = ['doanh_so', 'so_don', 'so_luong'].includes(dom) && !nv && (!mgr || intent.ctx === 'ban_hang');
    const desc = [c ? `khách ${c.name}` : '', intent.tinh ? `tỉnh ${intent.tinh}` : '', kw ? `"${kw}"` : '', nv ? `nhân viên ${nv.map(p => p.full_name).join(', ') || intent.nhan_vien}` : ''].filter(Boolean);
    if (nv && !nv.length) return `Không thấy nhân viên tên "<b>${esc(intent.nhan_vien)}</b>".`;
    const groups = new Map(), used = new Map();
    const add = (k, label, href, v, src) => { const g = groups.get(k) || { label, href, v: 0, n: new Set() }; g.v += v; if (src) g.n.add(src.id); groups.set(k, g); if (src) used.set(src.id, src); };
    const dateKey = s => theo === 'thang' ? [String(s).slice(0, 7), `${String(s).slice(5, 7)}/${String(s).slice(0, 4)}`] : [String(s).slice(0, 10), fmtDate(String(s).slice(0, 10))];
    let srcLabel = 'đơn bán', srcRows;
    if (['doanh_so', 'so_don', 'so_luong'].includes(dom)) {
      let os = S.orders.filter(o => OD.counted.includes(o.status) && o.order_date >= a && o.order_date <= b && custOk(custById(o.partner_id)));
      if (mine) os = os.filter(o => d.salesOf(o) === me.id);
      if (nv) os = os.filter(o => nv.some(p => p.id === d.salesOf(o)));
      const lineLevel = kw || dom === 'so_luong' || ['san_pham', 'thuong_hieu', 'nhom_sp'].includes(theo);
      os.forEach(o => {
        const cu = custById(o.partner_id);
        const okey = () => {
          switch (theo) {
            case 'khach': return [o.partner_id, cu ? cu.name : o.partner_name, cu ? 'khach-hang/' + cu.id : ''];
            case 'tinh': return [cu?.province || 'Chưa rõ tỉnh', cu?.province || 'Chưa rõ tỉnh', ''];
            case 'nhan_vien': return [d.salesOf(o), d.nameOf(d.salesOf(o)), ''];
            case 'thang': case 'ngay': { const [k, l] = dateKey(o.order_date); return [k, l, '']; }
            default: return ['all', 'Tổng', ''];
          }
        };
        if (!lineLevel) { const [k, l, h] = okey(); add(k, l, h, dom === 'so_don' ? 1 : Number(o.total) || 0, o); return; }
        (o.items || []).forEach(i => {
          const p = i.product_id && S.products.find(z => z.id === i.product_id);
          if (!prodOk(p || { name: i.product_name })) return;
          let k, l, h = '';
          if (theo === 'san_pham') { k = i.product_id || i.product_name; l = p ? p.name : i.product_name; h = p ? 'san-pham/' + p.id : ''; }
          else if (theo === 'thuong_hieu') { l = (p && d.brandOf?.(p)?.name) || 'Khác'; k = l; }
          else if (theo === 'nhom_sp') { l = (i.product_id && d.categLabel?.(i.product_id)) || 'Khác'; k = l; }
          else [k, l, h] = okey();
          const v = dom === 'so_luong' ? Number(i.qty) || 0 : dom === 'so_don' ? 0 : d.lineAmt(i);
          add(k, l, h, v, o);
        });
      });
      if (dom === 'so_don') groups.forEach(g => { g.v = g.n.size; });
      srcRows = [...used.values()].sort((x, y) => String(y.order_date).localeCompare(String(x.order_date))).map(o => srcOrder(o));
    } else if (dom === 'thu_tien') {
      srcLabel = 'phiếu thu';
      const ps = (S.payments || []).filter(p => p.direction === 'thu' && p.pay_date >= a && p.pay_date <= b && (!c && !tinh || custOk(custById(p.customer_id))) && (!nv || nv.some(x => x.id === p.created_by)));
      ps.forEach(p => {
        const cu = custById(p.customer_id);
        let k = 'all', l = 'Tổng', h = '';
        if (theo === 'khach') { k = p.customer_id || 0; l = cu ? cu.name : 'Thu khác'; h = cu ? 'khach-hang/' + cu.id : ''; }
        else if (theo === 'tinh') { k = l = cu?.province || 'Chưa rõ tỉnh'; }
        else if (theo === 'nhan_vien') { k = p.created_by; l = d.nameOf(p.created_by); }
        else if (theo === 'thang' || theo === 'ngay') [k, l] = dateKey(p.pay_date);
        else theo = 'khong';
        add(k, l, h, Number(p.amount) || 0, p);
      });
      srcRows = [...used.values()].sort((x, y) => String(y.pay_date).localeCompare(String(x.pay_date))).map(p => { const cu = custById(p.customer_id); return { href: 'cong-no/phieu', t: p.code || fmtDate(p.pay_date), s: [p.code ? fmtDate(p.pay_date) : '', cu ? cu.name : 'Thu khác', money(p.amount)].filter(Boolean).join(' · ') }; });
    } else {   // cong_no: số dư hiện tại, không theo kỳ
      srcLabel = 'khách còn nợ';
      const led = d.calc.ledger('customer');
      if (!['khach', 'tinh', 'nhan_vien', 'khong'].includes(theo)) theo = 'khach';
      Object.values(led).filter(r => r.balance > 0).forEach(r => {
        const cu = custById(r.id);
        if (!custOk(cu)) return;
        const sp = cu && (cu.salesperson_id || cu.created_by);
        if (nv && !nv.some(x => x.id === sp)) return;
        const src = { id: r.id, cu, bal: r.balance };
        if (theo === 'khach') add(r.id, cu ? cu.name : 'Khách #' + r.id, cu ? 'khach-hang/' + cu.id : '', r.balance, src);
        else if (theo === 'tinh') add(cu?.province || 'Chưa rõ tỉnh', cu?.province || 'Chưa rõ tỉnh', '', r.balance, src);
        else if (theo === 'nhan_vien') add(sp || '-', sp ? d.nameOf(sp) : 'Chưa gán', '', r.balance, src);
        else add('all', 'Tổng', '', r.balance, src);
      });
      srcRows = [...used.values()].sort((x, y) => y.bal - x.bal).map(x => x.cu ? srcCust(x.cu, 'còn nợ ' + money(x.bal)) : { href: 'cong-no', t: 'Khách #' + x.id, s: money(x.bal) });
    }
    use(srcLabel, srcRows);
    const fmt = v => (dom === 'so_don' ? `${num(v)} đơn` : dom === 'so_luong' ? num(v) : money(v));
    const who = mine ? ' của bạn' : '';
    const when = dom === 'cong_no' ? 'hiện tại' : PERIOD_LABEL[ky];
    const flt = desc.length ? ` (${desc.map(esc).join(', ')})` : '';
    const rows = [...groups.values()];
    if (!rows.length) return `Không có số liệu${who} ${esc(when)}${flt}.`;
    const total = rows.reduce((s, g) => s + g.v, 0);
    if (theo === 'khong') return `${DO_LABEL[dom]}${who} ${esc(when)}${flt}: <b>${fmt(total)}</b>${dom !== 'so_don' && dom !== 'cong_no' ? ` (${used.size} ${srcLabel})` : dom === 'cong_no' ? ` (${used.size} khách)` : ''}.`;
    const timeG = theo === 'thang' || theo === 'ngay';
    const keys = [...groups.keys()];
    rows.forEach((g, i) => { g.k = keys[i]; });
    rows.sort((x, y) => (timeG ? String(x.k).localeCompare(String(y.k)) : asc ? x.v - y.v : y.v - x.v));
    // Hỏi "nhất" (gioi_han 1): nêu thẳng người đứng đầu, vẫn kèm top 5 để so
    const one = lim === 1 && !timeG ? rows[0] : null;
    const shown = timeG ? rows.slice(-Math.max(lim, 12)) : rows.slice(0, one ? 5 : lim);
    const head = `${DO_LABEL[dom]}${who} theo ${THEO_LABEL[theo]} ${esc(when)}${flt}`;
    const tail = rows.length > shown.length ? ` <span class="tl-dim">${shown.length}/${rows.length} ${THEO_LABEL[theo]}${asc ? ', ít nhất trước' : timeG ? '' : ', nhiều nhất trước'}</span>` : '';
    return (one ? `${asc ? 'Ít nhất' : 'Nhiều nhất'} là <b>${esc(one.label)}</b>: <b>${fmt(one.v)}</b>.<br>` : '') + `${head}: tổng <b>${fmt(total)}</b>.${tail}` + ul(shown.map(g =>
      `${g.href ? `<a href="#/${g.href}" data-tl-go>${esc(g.label)}</a>` : esc(g.label)}: <b>${fmt(g.v)}</b>${total > 0 && !timeG && rows.length > 1 ? ` <span class="tl-dim">${Math.round(g.v / total * 100)}%</span>` : ''}`));
  }

  // ---------- Gọi máy chủ ----------
  function token() {
    for (const st of [W.sessionStorage, W.localStorage]) {
      try {
        for (let i = 0; i < st.length; i++) { const k = st.key(i); if (/^sb-.+-auth-token$/.test(k)) { const v = JSON.parse(st.getItem(k)); if (v?.access_token) return v.access_token; } }
      } catch (_) { /* bỏ qua */ }
    }
    return '';
  }
  // Có gọi được AI không (đã đăng nhập Supabase thật, không phải bản demo)
  const aiOn = () => { const C = D().C || {}; return !!(C.supabaseUrl && C.supabaseKey && token() && !/[?&]demo=1/.test(location.search)); };
  async function remoteIntent(masked, ctx) {
    const C = D().C || {};
    const tk = token();
    if (!C.supabaseUrl || !C.supabaseKey || !tk || /[?&]demo=1/.test(location.search)) return null;
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 15000);
    try {
      const r = await fetch(C.supabaseUrl + '/functions/v1/tro-ly', {
        method: 'POST', signal: ac.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk, apikey: C.supabaseKey },
        body: JSON.stringify({ q: masked, ctx })
      });
      if (!r.ok) return null;
      const j = await r.json();
      return j.intent || (j.note && !/^(het_luot|chua_co_khoa|loi)$/.test(j.note) ? { y: 'chao', tra_loi: j.note } : null);
    } catch (_) { return null; } finally { clearTimeout(timer); }
  }

  // Giá vốn, lợi nhuận, biên lợi nhuận: trợ lý không trả lời (chỉ người được cấp quyền xem trong báo cáo). Chặn trước khi gửi câu hỏi đi
  const isMargin = q => /loi nhuan|gia von|bien loi|lai gop|lai rong|margin|gia nhap|gia mua vao/.test(norm(q));
  async function ask(q, ctx = 'ban_hang') {
    const d = D();
    const { text, map } = mask(q, d.S.customers);
    if (isMargin(text)) return { html: 'Trợ lý không trả lời về giá vốn, lợi nhuận hay biên lợi nhuận. Người được cấp quyền xem các số này trong mục Báo cáo.', intent: { y: 'khong_ro' }, viaAi: false, sources: [] };
    let intent = await remoteIntent(text, ctx);
    if (intent && intent.y === 'khong_ro') { const ri = ruleIntent(text, ctx); if (ri.y !== 'khong_ro') intent = ri; }
    const viaAi = !!intent;
    if (!intent) intent = ruleIntent(text, ctx);
    intent.ctx = ctx;
    if (intent.khach && !map[intent.khach]) delete intent.khach;
    if (['khach', 'cong_no'].includes(intent.y) && !intent.khach) { const k = Object.keys(map)[0]; if (k && intent.y === 'khach') intent.khach = k; }
    const other = autoCtx(intent.y, ctx, d.isMgr());
    if (other === 'none') return { html: 'Câu này nằm ngoài phần bạn được xem trong trợ lý.', intent, viaAi, sources: [] };
    if (other) intent.ctx = other;   // nhân viên hỏi kho/tài chính: tự hiểu theo ngữ cảnh lo được câu đó, không hỏi lại
    const r = answerFull(intent, map, d);
    return { html: r.html, sources: r.sources, intent, viaAi, ctx: other || ctx };
  }

  // ---------- Giao diện ----------
  let root, log, input, busy = false, ctx = null;
  // Bản 9.1.2 (Khang 06/12/2026): bỏ hàng nút ngữ cảnh. Phạm vi theo vai trò: Quản lý xem cả công ty, nhân viên xem của mình (RLS giữ nguyên).
  const STAFF_CHIPS = ['Đơn của tôi', 'Còn máy mài không?', 'Khách nào còn nợ?', 'Doanh số tháng này', 'Phiếu chờ xuất', 'Việc hôm nay'];
  function setCtx() {
    const mgr = D().isMgr();
    ctx = mgr ? 'quan_ly' : 'ban_hang';
    try { W.localStorage.removeItem('tl-ctx'); } catch (_) { /* bỏ qua */ }
    if (!root) return;
    root.querySelector('.tl-chips').innerHTML = (mgr ? CTX.quan_ly.chips : STAFF_CHIPS).map(s => `<button type="button" class="tl-chip">${esc(s)}</button>`).join('');
  }
  function build() {
    root = document.createElement('div');
    root.className = 'tl-root';
    root.innerHTML = `
      <button type="button" class="tl-fab" aria-label="Mở trợ lý" title="Trợ lý"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 3C6.9 3 3 6.5 3 10.8c0 2.4 1.2 4.5 3.2 6L5.5 21l4.1-2.4c.8.2 1.6.3 2.4.3 5.1 0 9-3.5 9-7.8S17.1 3 12 3Zm-4 9a1.2 1.2 0 1 1 0-2.4A1.2 1.2 0 0 1 8 12Zm4 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Zm4 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Z"/></svg></button>
      <section class="tl-panel" role="dialog" aria-label="Trợ lý LeanDMS" hidden>
        <header class="tl-head"><b>Trợ lý</b><span class="tl-dim">Đơn, kho, công nợ, doanh số</span><button type="button" class="tl-x tl-big" aria-label="Phóng to khung chat" aria-pressed="false" title="Phóng to"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button><button type="button" class="tl-x tl-close" aria-label="Đóng">✕</button></header>
        <div class="tl-log" aria-live="polite"></div>
        <div class="tl-chips"></div>
        <form class="tl-form"><input name="q" maxlength="300" autocomplete="off" placeholder="Vd: còn máy mài TD100 không?" aria-label="Câu hỏi"><button class="tl-send" aria-label="Gửi">➤</button></form>
        <p class="tl-note">Câu hỏi gửi cho Google Gemini để hiểu ý (tên khách, SĐT đã che). Số liệu tra ngay trong app theo quyền của bạn.</p>
      </section>`;
    document.body.append(root);
    log = root.querySelector('.tl-log'); input = root.querySelector('input');
    const panel = root.querySelector('.tl-panel');
    const open = v => { panel.hidden = !v; root.classList.toggle('open', v); if (v) { if (!log.childElementCount) say('bot', `Chào bạn 👋 Cứ hỏi tự nhiên, vd "tỉnh nào mua nhiều nhất quý này". Mỗi câu trả lời có mục <b>Nguồn</b> để mở xem các bản ghi đã dùng.`); setTimeout(() => input.focus(), 50); } };
    root.querySelector('.tl-fab').onclick = () => open(panel.hidden);
    root.querySelector('.tl-close').onclick = () => open(false);
    const BIG_KEY = 'tl-big', bigBtn = root.querySelector('.tl-big');
    const setBig = v => { panel.classList.toggle('big', v); bigBtn.setAttribute('aria-pressed', String(v)); bigBtn.setAttribute('aria-label', v ? 'Thu nhỏ khung chat' : 'Phóng to khung chat'); bigBtn.title = v ? 'Thu nhỏ' : 'Phóng to'; try { W.localStorage.setItem(BIG_KEY, v ? '1' : ''); } catch (_) { /* bỏ qua */ } };
    bigBtn.onclick = () => setBig(!panel.classList.contains('big'));
    try { if (W.localStorage.getItem(BIG_KEY)) setBig(true); } catch (_) { /* bỏ qua */ }
    root.querySelector('.tl-chips').addEventListener('click', e => { const b = e.target.closest('.tl-chip'); if (b) send(b.textContent); });
    setCtx();
    root.querySelector('.tl-form').onsubmit = e => { e.preventDefault(); send(input.value); };
    log.addEventListener('click', e => {
      if (e.target.closest('[data-tl-go]') && matchMedia('(max-width:899px)').matches) open(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) open(false); });
  }
  function say(who, html) {
    const el = document.createElement('div');
    el.className = 'tl-msg ' + who;
    el.innerHTML = html;
    log.append(el); log.scrollTop = log.scrollHeight;
    return el;
  }
  async function send(q) {
    q = String(q || '').trim();
    if (!q || busy) return;
    busy = true; input.value = '';
    say('me', esc(q));
    const wait = say('bot tl-wait', '<span></span><span></span><span></span>');
    try {
      if (!D().S.loadedAt) await D().loadAll?.();
      const r = await ask(q, ctx);
      wait.remove();
      say('bot', r.html + srcHtml(r.sources, r.viaAi || !aiOn() ? '' : (r.intent && r.intent.y !== 'khong_ro' ? 'AI đang bận, câu này hiểu bằng quy tắc trên máy.' : '')));
    } catch (e) {
      wait.remove(); say('bot', 'Có lỗi khi tra: ' + esc(e.message || e));
    } finally { busy = false; }
  }
  // Chỉ hiện khi đã đăng nhập (D.S.me có), ẩn ở màn đăng nhập
  function sync() {
    const on = !!(D() && D().S && D().S.me);
    if (on && !root) build();
    if (root) root.hidden = !on;
    if (root && on && ctx !== (D().isMgr() ? 'quan_ly' : 'ban_hang')) setCtx();   // đổi vai trò thì đổi phạm vi
  }

  W.DMS_TROLY = { isMargin, ask, mask, ruleIntent, answer, answerFull, thongKe, srcHtml, periodRange, norm, CTX, ctxFor, autoCtx, ctxList };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => { sync(); setInterval(sync, 1500); W.addEventListener('hashchange', sync); });
  }
})();
