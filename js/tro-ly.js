// LeanDMS: Trợ lý hỏi đáp (nút tròn góc phải dưới).
// Luồng: câu hỏi -> che tên khách thành K1, K2..., che SĐT -> hàm máy chủ "tro-ly" (Gemini gói miễn phí) chỉ trả về Ý ĐỊNH
// -> app tự tra số trong dữ liệu đã tải (đúng quyền RLS của người hỏi) và viết câu trả lời. Không gửi số liệu nào lên Google.
// Máy chủ hết lượt / mất mạng / chạy thử: đoán ý bằng quy tắc ngay trên máy (ruleIntent), vẫn trả lời được.
// Bản 9.4: hiểu câu hỏi TRÊN MÁY trước bằng lớp ontology (js/tro-ly-nlu.js): viết tắt, gõ sai, ngày tháng, tên tỉnh / thương hiệu / sản phẩm,
// câu nối tiếp. Chỉ khi máy chưa chắc mới hỏi Gemini. Mỗi việc trợ lý làm được là 1 KỸ NĂNG khai trong bảng SK (tên, nhóm, ví dụ, hàm trả lời).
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
  const NLU = () => W.DMS_NLU;

  // ---------- Che dữ liệu trước khi gửi ----------
  // Thay tên khách (đủ tên hoặc phần trước dấu " - ") bằng K<n>, tên nhân viên bằng NV<n>; so khớp không dấu, không phân biệt hoa thường.
  // Sổ mã (reg) dùng chung cả cuộc trò chuyện: cùng 1 khách luôn mang cùng 1 mã, để câu nối tiếp và AI hiểu đúng người.
  const newReg = () => ({ n: { K: 0, NV: 0 }, by: {} });
  const CUE_K = ['khach hang', 'khach', 'kh', 'dai ly', 'cua hang', 'tiem', 'shop', 'cong ty', 'cty', 'ben', 'anh', 'chi', 'cua'];
  const CUE_NV = ['nhan vien', 'nv', 'sale', 'sales', 'anh', 'chi'];
  const prefCache = new WeakMap();
  // Tên gọi tắt của khách: từ 2 từ đầu trở lên, chỉ nhận khi đúng 1 khách có tên bắt đầu như vậy
  function prefixes(customers) {
    if (prefCache.has(customers)) return prefCache.get(customers);
    const m = new Map();
    customers.forEach(c => {
      const w = norm(String(c.name || '').split(/\s+-\s+/)[0]).trim().split(/\s+/);
      for (let n = 2; n < w.length; n++) { const k = w.slice(0, n).join(' '); if (k.length >= 6) m.set(k, m.has(k) ? null : c); }
    });
    prefCache.set(customers, m);
    return m;
  }
  function mask(q, customers, opt = {}) {
    let text = String(q ?? '').normalize('NFC').slice(0, 300);
    const reg = opt.reg || newReg();
    const map = {};
    const put = (pre, o, i, len) => {
      const key = pre + ':' + o.id;
      const tok = reg.by[key] || (reg.by[key] = pre + ++reg.n[pre]);
      map[tok] = o;
      text = text.slice(0, i) + tok + text.slice(i + len);
      return tok;
    };
    const keys = [];
    (customers || []).forEach(c => {
      const full = String(c.name || '').trim();
      if (!full) return;
      const short = full.split(/\s+-\s+/)[0].trim();
      [full, short].forEach(k => { if (norm(k).length >= 4) keys.push({ k: norm(k), c, pre: 'K' }); });
    });
    (opt.staff || []).forEach(p => { const k = norm(p.full_name || '').trim(); if (k.length >= 4 && p.id != null) keys.push({ k, c: p, pre: 'NV' }); });
    keys.sort((a, b) => b.k.length - a.k.length);
    for (const { k, c, pre } of keys) {
      let i = norm(text).indexOf(k);
      while (i >= 0) {
        const before = i === 0 ? ' ' : norm(text)[i - 1], after = norm(text)[i + k.length] ?? ' ';
        if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) { i = norm(text).indexOf(k, i + 1); continue; }
        const tok = put(pre, c, i, k.length);
        i = norm(text).indexOf(k, i + tok.length);
      }
    }
    // Tên gọi tắt đứng sau từ chỉ khách ("khách tín làm"), tên riêng nhân viên đứng sau từ chỉ người ("anh Thái", "nv An")
    const cueScan = (cues, lookup) => {
      for (const cue of cues) {
        let from = 0;
        for (;;) {
          const nt = norm(text);
          const i = nt.indexOf(cue + ' ', from);
          if (i < 0) break;
          from = i + cue.length + 1;
          if (i > 0 && /[a-z0-9]/.test(nt[i - 1])) continue;
          const rest = nt.slice(from).match(/^[a-z0-9]+( [a-z0-9]+){0,4}/);
          if (!rest) continue;
          const w = rest[0].split(' ');
          for (let n = w.length; n >= 1; n--) {
            const k = w.slice(0, n).join(' ');
            const hit = lookup(k, n);
            if (hit) { put(hit.pre, hit.o, from, k.length); break; }
          }
        }
      }
    };
    if (customers && customers.length) { const pf = prefixes(customers); cueScan(CUE_K, (k, n) => (n >= 2 && pf.get(k) ? { pre: 'K', o: pf.get(k) } : null)); }
    const given = new Map();
    (opt.staff || []).forEach(p => { const g = norm(p.full_name || '').trim().split(/\s+/).pop(); if (g && g.length >= 2 && p.id != null) given.set(g, given.has(g) ? null : p); });
    if (given.size) {
      cueScan(CUE_NV, (k, n) => (n === 1 && given.get(k) ? { pre: 'NV', o: given.get(k) } : null));
      const m = norm(text).match(/^([a-z]+) (ban|chot|dat) /);   // "Thái bán được bao nhiêu"
      if (m && given.get(m[1])) put('NV', given.get(m[1]), 0, m[1].length);
    }
    text = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/g, '[sđt]');
    return { text, map };
  }

  // ---------- Ngữ cảnh theo bộ phận (1 khoá, nhiều ngữ cảnh; Khang chốt 06/12/2026) ----------
  // Ngữ cảnh = góc nhìn: đổi gợi ý, câu hỏi được trả lời và cách hiểu câu mơ hồ. Quyền xem số liệu vẫn theo vai trò + RLS.
  const CTX = {
    ban_hang: { label: 'Bán hàng', sub: 'Đơn, tồn kho báo khách, công nợ, doanh số',
      y: ['tra_don', 'don_cua_toi', 'ton_kho', 'cong_no', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'ban_chay', 'viec', 'gia_sp', 'ds_don', 'vong_doi', 'hoa_hong', 'chi_tieu', 'vieng_tham', 'bao_hanh', 'tra_phieu'],
      chips: ['Đơn của tôi', 'Còn máy mài không?', 'Khách nào còn nợ?', 'Doanh số tháng này', 'Việc hôm nay'] },
    kho: { label: 'Kho', sub: 'Tồn kho, hàng sắp hết, phiếu chờ xuất',
      y: ['tra_don', 'ton_kho', 'cho_xuat', 'ban_chay', 'thong_ke', 'viec', 'gia_sp', 'tra_phieu', 'bao_hanh'],
      chips: ['Phiếu chờ xuất', 'Hàng sắp hết', 'Hết hàng', 'Bán chạy tháng này', 'Việc hôm nay'] },
    tai_chinh: { label: 'Tài chính', sub: 'Công nợ, tiền đã thu, chưa xuất hoá đơn',
      y: ['tra_don', 'cong_no', 'thu_tien', 'chua_hoa_don', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'viec', 'ds_don', 'hoa_hong'],
      chips: ['Khách nào còn nợ?', 'Thu tiền tháng này', 'Chưa xuất hoá đơn', 'Doanh số tháng này', 'Việc hôm nay'] },
    quan_ly: { label: 'Quản lý', sub: 'Mọi mảng, doanh số cả công ty', mgr: true,
      y: ['tra_don', 'don_cua_toi', 'ton_kho', 'cho_xuat', 'cong_no', 'thu_tien', 'chua_hoa_don', 'khach', 'top_khach', 'thong_ke', 'doanh_so', 'ban_chay', 'viec', 'gia_sp', 'ds_don', 'vong_doi', 'hoa_hong', 'chi_tieu', 'vieng_tham', 'bao_hanh', 'tra_phieu', 'phai_tra'],
      chips: ['Tình hình hôm nay', 'Doanh số tháng này so với tháng trước', 'Khách mua nhiều nhất', 'Doanh số theo tỉnh', 'Nhân viên nào bán nhiều nhất', 'Khách nào còn nợ?', 'Khách lâu rồi chưa mua', 'Phiếu chờ xuất', 'Hàng sắp hết'] }
  };
  const ALWAYS = ['huong_dan', 'chao', 'gioi_thieu', 'khong_ro', 'tong_quan', 'mo_man'];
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

  // ---------- Hiểu ý ngay trên máy (không cần mạng): giao cho lớp ontology js/tro-ly-nlu.js ----------
  // opt: { ix: chỉ mục thực thể từ dữ liệu, prev: ý câu trước, now, meta: giữ phần ghi chú độ chắc }
  function ruleIntent(masked, ctx = 'ban_hang', opt = {}) {
    const r = NLU().understand(masked, { ctx, ...opt });
    if (!opt.meta) delete r.meta;
    return r;
  }

  // ---------- Khoảng thời gian ----------
  const PERIOD_LABEL = { hom_nay: 'hôm nay', hom_qua: 'hôm qua', tuan_nay: 'tuần này', tuan_truoc: 'tuần trước', '7_ngay': '7 ngày qua', '30_ngay': '30 ngày qua', thang_nay: 'tháng này', thang_truoc: 'tháng trước', quy_nay: 'quý này', quy_truoc: 'quý trước', nam_nay: 'năm nay', nam_truoc: 'năm trước', tat_ca: 'từ trước tới nay' };
  const KY_LOAI = { hom_nay: 'ngay', hom_qua: 'ngay', tuan_nay: 'tuan', tuan_truoc: 'tuan', thang_nay: 'thang', thang_truoc: 'thang', quy_nay: 'quy', quy_truoc: 'quy', nam_nay: 'nam', nam_truoc: 'nam', tat_ca: 'tat_ca' };
  function periodRange(ky, now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth(), t = ymd(now);
    switch (ky) {
      case 'hom_nay': return [t, t];
      case 'hom_qua': { const h = ymd(new Date(y, m, now.getDate() - 1)); return [h, h]; }
      case 'tuan_nay': return [ymd(new Date(y, m, now.getDate() - (now.getDay() + 6) % 7)), t];
      case 'tuan_truoc': { const w = (now.getDay() + 6) % 7; return [ymd(new Date(y, m, now.getDate() - w - 7)), ymd(new Date(y, m, now.getDate() - w - 1))]; }
      case '30_ngay': return [ymd(new Date(y, m, now.getDate() - 29)), t];
      case 'quy_truoc': return [ymd(new Date(y, m - (m % 3) - 3, 1)), ymd(new Date(y, m - (m % 3), 0))];
      case 'nam_truoc': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
      case '7_ngay': return [ymd(new Date(y, m, now.getDate() - 6)), t];
      case 'thang_truoc': return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
      case 'quy_nay': return [ymd(new Date(y, m - (m % 3), 1)), t];
      case 'nam_nay': return [`${y}-01-01`, t];
      case 'tat_ca': return ['0000-01-01', '9999-12-31'];
      default: return [ymd(new Date(y, m, 1)), t];
    }
  }
  // Kỳ của 1 ý định: ưu tiên khoảng ngày cụ thể (tu, den) do máy đọc được trong câu; không có thì theo tên kỳ
  const isDay = v => /^\d{4}-\d\d-\d\d$/.test(String(v || ''));
  function rangeOf(intent, dflt = 'thang_nay') {
    if (isDay(intent.tu) && isDay(intent.den)) {
      const [a, b] = intent.tu <= intent.den ? [intent.tu, intent.den] : [intent.den, intent.tu];
      const all = a <= '0001-01-01';
      return { a, b, lbl: intent.nhan_ky || (all ? PERIOD_LABEL.tat_ca : a === b ? `ngày ${fmtDate(a)}` : `từ ${fmtDate(a)} đến ${fmtDate(b)}`), loai: all ? 'tat_ca' : intent.loai_ky || 'khoang' };
    }
    const ky = PERIOD_LABEL[intent.ky] ? intent.ky : dflt;
    const [a, b] = periodRange(ky);
    return { a, b, lbl: PERIOD_LABEL[ky], loai: KY_LOAI[ky] || 'khoang' };
  }
  // Kỳ để so sánh ("so với tháng trước", "cùng kỳ năm ngoái"); null nếu câu không hỏi so sánh
  function cmpOf(intent, r) {
    const ss = intent.so_sanh;
    if (!ss || r.loai === 'tat_ca') return null;
    if (typeof ss === 'object') return isDay(ss.tu) && isDay(ss.den) ? { a: ss.tu, b: ss.den, lbl: ss.nhan || `từ ${fmtDate(ss.tu)} đến ${fmtDate(ss.den)}` } : null;
    const p = NLU().prevRange({ tu: r.a, den: r.b, loai: r.loai }, ss === 'nam' ? 'nam' : '');
    return { a: p.tu, b: p.den, lbl: `${p.nhan} (${fmtDate(p.tu)}${p.tu === p.den ? '' : ' đến ' + fmtDate(p.den)})` };
  }
  const deltaHtml = (cur, old, fmt, lbl) => {
    if (!old) return `<br><span class="tl-dim">So với ${esc(lbl)}: kỳ đó chưa có số nên không tính được phần trăm.</span>`;
    const pc = Math.round((cur - old) / Math.abs(old) * 1000) / 10;
    return `<br>So với ${esc(lbl)}: <b>${fmt(old)}</b>, ${cur >= old ? 'tăng' : 'giảm'} <b>${num(Math.abs(pc))}%</b> (${cur >= old ? '+' : '-'}${fmt(Math.abs(cur - old))}).`;
  };
  // Sản phẩm khớp từ khoá: tên, mã, thương hiệu, nhóm hàng (không dấu, đủ mọi từ)
  const prodMatch = (d, kw, p) => { if (!kw) return true; if (!p) return false; const h = norm([p.name, p.sku, p.id != null && d.brandOf?.(p)?.name, p.id != null && d.categLabel?.(p.id), p.id != null && d.categLabel?.(p.id, false)].filter(Boolean).join(' ')); return norm(kw).split(/\s+/).filter(Boolean).every(w => h.includes(w)); };
  const daysAgo = s => (s ? Math.floor((new Date(ymd(new Date()) + 'T12:00:00') - new Date(String(s).slice(0, 10) + 'T12:00:00')) / 864e5) : null);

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
    const custOf = tok => (tok && /^K\d+$/.test(tok) && map[tok] ? S.customers.find(c => c.id === map[tok].id) : null);
    switch (intent.y) {
      case 'chao': return esc(intent.tra_loi || 'Chào bạn! Bạn cần tra đơn, tồn kho, công nợ hay doanh số?');
      case 'gioi_thieu': {
        const by = new Map();
        Object.values(SK).forEach(k => { if (k.an || (k.mgr && !mgr)) return; const v = by.get(k.nhom) || []; v.push(...k.vd.slice(0, 2)); by.set(k.nhom, v); });
        return 'Mình tra số liệu ngay trong LeanDMS, theo quyền xem của bạn. Cứ hỏi tự nhiên, viết tắt hay không dấu đều được. Ví dụ:' +
          ul([...by].map(([n, v]) => `<b>${esc(n)}:</b> ${v.slice(0, 5).map(x => `"${esc(x)}"`).join(', ')}`)) +
          '<span class="tl-dim">Hỏi tiếp được kiểu "còn tháng trước?", "theo tỉnh thì sao". Mình không viết văn, không trả lời kiến thức ngoài app.</span>';
      }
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
        if (intent.tu_khoa) ps = ps.filter(p => prodMatch(d, intent.tu_khoa, p));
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
        const rg = rangeOf(intent), { a, b, lbl } = rg;
        const c = custOf(intent.khach);
        const ps = (S.payments || []).filter(p => p.direction === 'thu' && p.pay_date >= a && p.pay_date <= b && (!c || p.customer_id === c.id));
        const total = ps.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const who = c ? ` từ ${link('khach-hang/' + c.id, c.name)}` : '';
        if (!ps.length) return `Chưa có phiếu thu nào${who} ${esc(lbl)}.`;
        const all = ps.slice().sort((x, y) => String(y.pay_date).localeCompare(String(x.pay_date)));
        use('phiếu thu', all.map(p => { const cu = p.customer_id && S.customers.find(x => x.id === p.customer_id); return { href: 'cong-no/phieu', t: p.code || fmtDate(p.pay_date), s: [p.code ? fmtDate(p.pay_date) : '', cu ? cu.name : 'Thu khác', money(p.amount)].filter(Boolean).join(' · ') }; }));
        const recent = all.slice(0, 5);
        return `Đã thu${who} ${esc(lbl)}: <b>${money(total)}</b> (${ps.length} phiếu). Gần nhất:` + ul(recent.map(p => {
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
        if (Number(intent.so_ngay) >= 1) {   // "nợ trên 60 ngày": theo tuổi nợ (30 / 60 / 90 ngày)
          const n = intent.so_ngay >= 90 ? 90 : intent.so_ngay >= 60 ? 60 : 30;
          const over = r => (n === 90 ? r.aging[3] : n === 60 ? r.aging[2] + r.aging[3] : r.aging[1] + r.aging[2] + r.aging[3]);
          const rs = Object.values(led).map(r => ({ r, v: over(r), cu: S.customers.find(x => x.id === r.id) })).filter(x => x.v > 0 && x.r.balance > 0).sort((x, y) => y.v - x.v);
          if (!rs.length) return `Không có khách nào nợ trên ${n} ngày. 👍`;
          use(`khách nợ trên ${n} ngày`, rs.filter(x => x.cu).map(x => srcCust(x.cu, `nợ trên ${n} ngày ` + money(x.v))));
          return `Nợ trên ${n} ngày: <b>${money(rs.reduce((x, y) => x + y.v, 0))}</b> từ ${rs.length} khách${rs.length > 8 ? ' (8 khách nợ nhiều nhất)' : ''}:` + ul(rs.slice(0, 8).map(x =>
            `${x.cu ? link('khach-hang/' + x.cu.id, x.cu.name) : 'Khách #' + x.r.id}: <b>${money(x.v)}</b> <span class="tl-dim">tổng nợ ${money(x.r.balance)}</span>`));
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
        const rg = rangeOf(intent), { a, b, lbl } = rg;
        let os = S.orders.filter(o => counted(o) && o.order_date >= a && o.order_date <= b);
        // Ngữ cảnh Bán hàng: luôn là doanh số của chính mình, kể cả quản lý; Kho/Tài chính/Quản lý thì theo quyền
        const mine = !mgr || intent.ctx === 'ban_hang' || !!intent.cua_toi;
        if (mine) os = os.filter(o => d.salesOf(o) === me.id);
        const who = mine ? ' của bạn' : '';
        use('đơn bán', os.slice().sort((x, y) => String(y.order_date).localeCompare(String(x.order_date))).map(o => srcOrder(o)));
        if (intent.y === 'ban_chay') {
          const m = new Map();
          os.forEach(o => (o.items || []).forEach(i => { const k = i.product_id || i.product_name; const p = i.product_id && S.products.find(z => z.id === i.product_id); const x = m.get(k) || { name: p ? p.name : i.product_name, unit: p ? p.unit : i.unit, q: 0, v: 0 }; x.q += Number(i.qty) || 0; x.v += d.lineAmt(i); m.set(k, x); }));
          const top = [...m.values()].sort((x, y) => y.q - x.q).slice(0, Math.min(Number(intent.gioi_han) || 8, 50));
          if (!top.length) return `Chưa có đơn nào${who} ${esc(lbl)}.`;
          return `Bán chạy${who} ${esc(lbl)} (theo số lượng):` + ul(top.map(x => `${esc(x.name)}: <b>${num(x.q)}</b> ${esc(x.unit || '')} · ${money(x.v)}`));
        }
        const total = os.reduce((s, o) => s + Number(o.total), 0);
        let html = `Doanh số${who} ${esc(lbl)}: <b>${money(total)}</b> (${os.length} đơn).`;
        const cp = cmpOf(intent, rg);
        if (cp) { let o2 = S.orders.filter(o => counted(o) && o.order_date >= cp.a && o.order_date <= cp.b); if (mine) o2 = o2.filter(o => d.salesOf(o) === me.id); html += deltaHtml(total, o2.reduce((x, o) => x + Number(o.total), 0), money, cp.lbl); }
        if (!mine && os.length && intent.y === 'doanh_so') {
          const by = new Map(); os.forEach(o => { const k = d.salesOf(o); by.set(k, (by.get(k) || 0) + Number(o.total)); });
          html += ul([...by.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${esc(d.nameOf(k))}: <b>${money(v)}</b>`));
        }
        return html;
      }
      case 'top_khach': {
        const rg = rangeOf(intent), { a, b, lbl } = rg;
        let os = S.orders.filter(o => counted(o) && o.order_date >= a && o.order_date <= b);
        const mine = !mgr || intent.ctx === 'ban_hang' || !!intent.cua_toi;
        if (mine) os = os.filter(o => d.salesOf(o) === me.id);
        const who = mine ? ' của bạn' : '';
        const m = new Map();
        os.forEach(o => { const x = m.get(o.partner_id) || { id: o.partner_id, name: o.partner_name, v: 0, n: 0 }; x.v += Number(o.total) || 0; x.n++; m.set(o.partner_id, x); });
        const top = [...m.values()].sort((x, y) => y.v - x.v);
        if (!top.length) return `Chưa có đơn nào${who} ${esc(lbl)}.`;
        const total = top.reduce((s, x) => s + x.v, 0);
        use('khách', top.map(x => { const cu = S.customers.find(c => c.id === x.id); return { href: cu ? 'khach-hang/' + cu.id : 'ban-hang', t: cu ? cu.name : x.name, s: `${money(x.v)} · ${x.n} đơn` }; }));
        return `Khách mua nhiều nhất${who} ${esc(lbl)} (theo doanh số, ${top.length} khách, tổng ${money(total)}):` + ul(top.slice(0, Math.min(Number(intent.gioi_han) || 8, 50)).map(x => {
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
          (() => { const life = d.LIFE?.[d.lifecycleOf?.(c)]?.label; const info = [c.phone ? 'ĐT ' + c.phone : '', [c.address, c.ward, c.province].filter(Boolean).join(', '), d.ownerName?.(c) ? 'phụ trách: ' + d.ownerName(c) : '', life || '', st.cycle ? `chu kỳ mua khoảng ${st.cycle} ngày` : ''].filter(Boolean); return info.length ? `<br><span class="tl-dim">${info.map(esc).join(' · ')}</span>` : ''; })() +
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
        if (SK[intent.y] && SK[intent.y].run) return SK[intent.y].run(intent, map, d);
        return 'Câu này mình chưa hiểu. Bạn hỏi về đơn hàng, tồn kho, phiếu xuất, công nợ, tiền thu, hoá đơn, doanh số, khách mua nhiều nhất, việc cần làm hoặc cách dùng LeanDMS nhé. Gõ "bạn làm được gì" để xem ví dụ.';
    }
  }

  // ---------- Thống kê linh hoạt (bản 9.1.2) ----------
  const DO_LABEL = { doanh_so: 'Doanh số', so_don: 'Số đơn', so_luong: 'Số lượng bán', cong_no: 'Công nợ còn phải thu', thu_tien: 'Tiền đã thu' };
  const THEO_LABEL = { khach: 'khách', san_pham: 'sản phẩm', nhan_vien: 'nhân viên', tinh: 'tỉnh', thuong_hieu: 'thương hiệu', nhom_sp: 'nhóm hàng', thang: 'tháng', ngay: 'ngày' };
  function thongKe(intent, map, d) {
    const S = d.S, me = S.me || {}, mgr = d.isMgr(), OD = d.DOCS.order;
    const rg = rangeOf(intent, intent.do === 'cong_no' ? 'tat_ca' : 'thang_nay'), { a, b, lbl } = rg;
    const dom = intent.do || 'doanh_so';
    let theo = intent.theo || 'khong';
    const lim = Math.min(Math.max(Number(intent.gioi_han) || 10, 1), 50);
    const asc = intent.sap_xep === 'tang';
    const c = intent.khach && map[intent.khach] ? S.customers.find(x => x.id === map[intent.khach].id) : null;
    const tinh = intent.tinh ? norm(intent.tinh).replace(/^(tinh|thanh pho|tp\.?)\s+/, '') : '';
    // Nhân viên chỉ xem số của chính mình: bỏ lọc theo người khác (chỉ Quản lý lọc được theo nhân viên)
    const nvTok = /^NV\d+$/.test(intent.nhan_vien || '') ? map[intent.nhan_vien] : null;   // tên nhân viên đã che thành NV<n>
    const nv = mgr && intent.nhan_vien ? (S.profiles || []).filter(p => (nvTok ? p.id === nvTok.id : d.match(intent.nhan_vien, p.full_name))) : null;
    const kw = intent.tu_khoa || '';
    const prodOk = p => prodMatch(d, kw, p);
    const custOk = cu => (!c || (cu && cu.id === c.id)) && (!tinh || (cu && norm(`${cu.province || ''} ${cu.province_old || ''}`).includes(tinh)));
    const custById = id => S.customers.find(x => x.id === id);
    const mine = ['doanh_so', 'so_don', 'so_luong'].includes(dom) && !nv && (!mgr || intent.ctx === 'ban_hang' || !!intent.cua_toi);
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
    if (!intent._raw) use(srcLabel, srcRows);
    const fmt = v => (dom === 'so_don' ? `${num(v)} đơn` : dom === 'so_luong' ? num(v) : money(v));
    const who = mine ? ' của bạn' : '';
    const when = dom === 'cong_no' ? 'hiện tại' : lbl;
    const flt = desc.length ? ` (${desc.map(esc).join(', ')})` : '';
    const rows = [...groups.values()];
    if (intent._raw) return rows.reduce((x, g) => x + g.v, 0);   // gọi lại để lấy số của kỳ so sánh
    if (!rows.length) return `Không có số liệu${who} ${esc(when)}${flt}.`;
    const total = rows.reduce((s, g) => s + g.v, 0);
    const cmpTail = () => { const cp = dom !== 'cong_no' && cmpOf(intent, rg); return cp ? deltaHtml(total, thongKe({ ...intent, tu: cp.a, den: cp.b, ky: undefined, nhan_ky: undefined, so_sanh: undefined, _raw: true }, map, d), fmt, cp.lbl) : ''; };
    if (theo === 'khong') return `${DO_LABEL[dom]}${who} ${esc(when)}${flt}: <b>${fmt(total)}</b>${dom !== 'so_don' && dom !== 'cong_no' ? ` (${used.size} ${srcLabel})` : dom === 'cong_no' ? ` (${used.size} khách)` : ''}.` + cmpTail();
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

  // ---------- Kỹ năng mới (bản 9.4) ----------
  const custOfTok = (S, map, tok) => (tok && /^K\d+$/.test(tok) && map[tok] ? S.customers.find(c => c.id === map[tok].id) : null);
  const isMine = (it, d) => !d.isMgr() || it.ctx === 'ban_hang' || !!it.cua_toi;
  const sumTotal = a => a.reduce((x, o) => x + (Number(o.total) || 0), 0);

  // Giá và thông tin sản phẩm (không bao giờ hiện giá vốn)
  function giaSp(it, map, d) {
    const S = d.S, kw = it.tu_khoa || '';
    if (!kw) return 'Bạn gõ tên hoặc mã sản phẩm giúp mình nhé (vd "giá TD100").';
    const ps = S.products.filter(p => p.active !== false && prodMatch(d, kw, p)).map(p => ({ p, q: d.isGoods(p) ? d.calc.qty(p.id) : null })).sort((x, y) => (y.q || 0) - (x.q || 0));
    if (!ps.length) return `Không thấy sản phẩm khớp "<b>${esc(kw)}</b>".`;
    use('sản phẩm', ps.map(x => srcProd(x.p, x.q || 0)));
    const note = '<span class="tl-dim">Giá niêm yết, chưa tính chiết khấu hay bảng giá riêng của khách.</span>';
    if (ps.length === 1) {
      const { p, q } = ps[0];
      const a30 = ymd(new Date(Date.now() - 29 * 864e5));
      let sold = 0;
      S.orders.forEach(o => { if (d.DOCS.order.counted.includes(o.status) && o.order_date >= a30) (o.items || []).forEach(i => { if (i.product_id === p.id) sold += Number(i.qty) || 0; }); });
      const info = [p.sku ? 'Mã ' + p.sku : '', d.brandOf?.(p)?.name, d.categLabel?.(p.id, false)].filter(Boolean);
      return `${link('san-pham/' + p.id, p.name)}${info.length ? `<br><span class="tl-dim">${info.map(esc).join(' · ')}</span>` : ''}<br>Giá bán: <b>${money(p.price)}</b>${p.unit ? ' / ' + esc(p.unit) : ''}` +
        (q == null ? '' : `<br>Tồn kho: <b>${num(q)}</b> ${esc(p.unit || '')}${Number(p.min_qty) > 0 && q <= Number(p.min_qty) ? ' <span class="tl-warn">dưới mức tối thiểu</span>' : ''}`) +
        `<br>${d.isMgr() ? 'Đã bán' : 'Bạn đã bán'} 30 ngày qua: <b>${num(sold)}</b> ${esc(p.unit || '')}<br>` + note;
    }
    return `Có ${ps.length} sản phẩm khớp "${esc(kw)}"${ps.length > 8 ? ' (8 sản phẩm tồn nhiều nhất)' : ''}:` + ul(ps.slice(0, 8).map(({ p, q }) =>
      `${link('san-pham/' + p.id, p.name)}: giá <b>${money(p.price)}</b>${p.unit ? '/' + esc(p.unit) : ''}${q == null ? '' : ` · tồn <b>${num(q)}</b>`}`)) + note;
  }

  // Danh sách đơn theo điều kiện: trạng thái, kỳ, khách, nhân viên, chưa thu đủ
  function dsDon(it, map, d) {
    const S = d.S, OD = d.DOCS.order, me = S.me || {}, mgr = d.isMgr();
    const rg = it.tu || it.ky ? rangeOf(it) : null;
    const c = custOfTok(S, map, it.khach);
    const nvT = mgr && /^NV\d+$/.test(it.nhan_vien || '') ? map[it.nhan_vien] : null;
    let os = S.orders.filter(o => (!rg || (o.order_date >= rg.a && o.order_date <= rg.b)) && (it.trang_thai ? o.status === it.trang_thai : o.status !== 'huy') && (!c || o.partner_id === c.id));
    if (it.cua_toi) os = os.filter(o => d.salesOf(o) === me.id);
    if (nvT) os = os.filter(o => d.salesOf(o) === nvT.id);
    if (it.chua_thu) os = os.filter(o => { const ps = OD.counted.includes(o.status) && d.calc.payState(OD, o); return ps && ps.left > 0; });
    const what = [it.trang_thai ? `đơn "${OD.STATUS[it.trang_thai]?.label || it.trang_thai}"` : 'đơn', it.chua_thu ? 'chưa thu đủ' : '', c ? 'của ' + c.name : '', nvT ? 'do ' + d.nameOf(nvT.id) + ' bán' : it.cua_toi ? 'của bạn' : '', rg ? rg.lbl : ''].filter(Boolean).join(' ');
    if (!os.length) return `Không có ${esc(what)}.`;
    os.sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)));
    use('đơn bán', os.map(o => srcOrder(o)));
    return `Có <b>${os.length}</b> ${esc(what)}, tổng <b>${money(sumTotal(os))}</b>${os.length > 10 ? ' (10 đơn mới nhất)' : ''}:` + ul(os.slice(0, 10).map(o =>
      `${link('ban-hang/' + o.id, o.code)} ${esc(o.partner_name)} · ${fmtDate(o.order_date)} · ${esc(OD.STATUS[o.status]?.label || o.status)} · <b>${money(o.total)}</b>`));
  }

  // Khách theo vòng đời mua hàng: lâu chưa mua, mới, tiềm năng, nguy cơ, ngủ đông, mất (cùng ngưỡng với D.lifecycleCalc)
  const LIFE_TXT = { lau: 'lâu rồi chưa mua (trên 45 ngày)', moi: 'mới (đơn đầu trong 30 ngày)', tiem_nang: 'tiềm năng (chưa có đơn chốt)', nguy_co: 'có nguy cơ (trên 45 ngày không mua)', ngu_dong: 'ngủ đông (trên 60 ngày không mua)', mat: 'mất giao dịch (trên 90 ngày không mua)' };
  function vongDoi(it, map, d) {
    const S = d.S, me = S.me || {}, mgr = d.isMgr();
    const loai = LIFE_TXT[it.loai] ? it.loai : 'lau';
    let cs = (S.customers || []).filter(c => c.active !== false);
    if (!mgr || it.cua_toi) cs = cs.filter(c => (c.salesperson_id || c.created_by) === me.id || S.orders.some(o => o.partner_id === c.id && d.salesOf(o) === me.id));
    const n = Number(it.so_ngay) || 0;
    const rows = cs.map(c => {
      const st = d.custStats(c), since = st.since ?? daysAgo(st.last), sf = st.sinceFirst ?? daysAgo(st.first);
      const life = !st.n ? 'tiem_nang' : since > 90 ? 'mat' : since > 60 ? 'ngu_dong' : sf != null && sf <= 30 ? 'moi' : since > 45 ? 'nguy_co' : 'dang_mua';
      return { c, st, since, life };
    }).filter(x => (loai === 'lau' ? x.st.n && (n ? x.since > n : ['nguy_co', 'ngu_dong', 'mat'].includes(x.life)) : x.life === loai));
    const txt = loai === 'lau' && n ? `trên ${n} ngày chưa mua` : LIFE_TXT[loai];
    if (!rows.length) return `Không có khách nào ${esc(txt)}.`;
    rows.sort((x, y) => (loai === 'moi' ? (x.since ?? 0) - (y.since ?? 0) : loai === 'tiem_nang' ? String(x.c.name).localeCompare(String(y.c.name), 'vi') : (y.since ?? 0) - (x.since ?? 0)));
    use('khách', rows.map(x => srcCust(x.c, x.st.last ? `lần cuối ${fmtDate(x.st.last)}, ${x.since} ngày trước` : 'chưa có đơn')));
    return `Có <b>${rows.length}</b> khách ${esc(txt)}${rows.length > 10 ? ' (10 khách đầu)' : ''}:` + ul(rows.slice(0, 10).map(x =>
      `${link('khach-hang/' + x.c.id, x.c.name)}${x.st.last ? `: lần cuối ${fmtDate(x.st.last)} <span class="tl-dim">(${x.since} ngày trước) · đã mua ${money(x.st.revenue)}</span>` : ''}`)) + link('khach-hang/vong-doi', 'Mở Vòng đời mua hàng');
  }

  // Hoa hồng theo kỳ (tính theo ngày đơn)
  function hoaHong(it, map, d) {
    const S = d.S, me = S.me || {}, rg = rangeOf(it), mine = isMine(it, d);
    const rows = (S.commissions || []).map(l => { const o = S.orders.find(x => x.id === l.doc_id); return o ? { l, o, st: d.commStatus ? d.commStatus(l, o) : 'tam_tinh', v: d.commAmount ? d.commAmount(l, o) : 0 } : null; })
      .filter(x => x && x.st !== 'huy' && x.st !== 'bao_gia' && x.o.order_date >= rg.a && x.o.order_date <= rg.b && (!mine || (x.l.recipient_type !== 'ctv' && x.l.profile_id === me.id)));
    const who = mine ? ' của bạn' : '';
    if (!rows.length) return `Chưa có hoa hồng${who} ${esc(rg.lbl)} (tính theo ngày đơn). ` + link('hoa-hong', 'Mở Hoa hồng');
    const total = rows.reduce((x, r) => x + r.v, 0);
    const bySt = new Map(); rows.forEach(r => bySt.set(r.st, (bySt.get(r.st) || 0) + r.v));
    use('đơn có hoa hồng', [...new Map(rows.map(r => [r.o.id, r.o])).values()].map(o => srcOrder(o)));
    let html = `Hoa hồng${who} ${esc(rg.lbl)}: <b>${money(total)}</b> <span class="tl-dim">(tính theo ngày đơn)</span>` + ul([...bySt].map(([k, v]) => `${esc(d.COMM?.[k]?.label || k)}: <b>${money(v)}</b>`));
    if (!mine) {
      const by = new Map();
      rows.forEach(r => { const k = r.l.recipient_type === 'ctv' ? 'a' + r.l.agent_id : 'u' + r.l.profile_id; const g = by.get(k) || { ten: r.l.recipient_type === 'ctv' ? 'CTV ' + ((S.agents || []).find(a => a.id === r.l.agent_id)?.name || '') : d.nameOf(r.l.profile_id), v: 0 }; g.v += r.v; by.set(k, g); });
      html += 'Theo người hưởng:' + ul([...by.values()].sort((x, y) => y.v - x.v).slice(0, 8).map(g => `${esc(g.ten)}: <b>${money(g.v)}</b>`));
    }
    return html + link('hoa-hong', 'Mở Hoa hồng');
  }

  // Chỉ tiêu doanh số tháng: đã đạt bao nhiêu phần trăm
  function chiTieu(it, map, d) {
    const S = d.S, me = S.me || {}, mgr = d.isMgr(), OD = d.DOCS.order;
    const rg = rangeOf(it), today = ymd(new Date());
    const ym = (rg.loai === 'tat_ca' ? today : rg.a).slice(0, 7), mLbl = `${ym.slice(5)}/${ym.slice(0, 4)}`;
    const mine = !mgr || !!it.cua_toi;
    const ts = (S.sales_targets || []).filter(t => String(t.month).slice(0, 7) === ym && Number(t.revenue_target) > 0 && (!mine || t.profile_id === me.id));
    if (!ts.length) return `Chưa giao chỉ tiêu doanh số tháng ${mLbl}${mine ? ' cho bạn' : ''}. ` + link('luong-thuong/kpi', 'Mở KPI tháng');
    const inM = o => OD.counted.includes(o.status) && String(o.order_date).slice(0, 7) === ym;
    const rows = ts.map(t => { const os = S.orders.filter(o => inM(o) && d.salesOf(o) === t.profile_id), v = sumTotal(os), tg = Number(t.revenue_target); return { t, os, v, tg, pc: Math.round(v / tg * 1000) / 10 }; }).sort((x, y) => y.pc - x.pc);
    const cur = ym === today.slice(0, 7), left = cur ? new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate() - +today.slice(8) : 0;
    use('đơn bán', rows.flatMap(r => r.os).sort((x, y) => String(y.order_date).localeCompare(String(x.order_date))).map(o => srcOrder(o)));
    return `Chỉ tiêu doanh số tháng ${mLbl}:` + ul(rows.map(r =>
      `${mine ? 'Bạn' : esc(d.nameOf(r.t.profile_id))}: <b>${money(r.v)}</b> / ${money(r.tg)}, đạt <b>${num(r.pc)}%</b>${r.v >= r.tg ? ' ✅' : cur ? ` <span class="tl-dim">còn thiếu ${money(r.tg - r.v)}, còn ${left} ngày</span>` : ''}`)) + link('luong-thuong/kpi', 'Mở KPI tháng');
  }

  // Viếng thăm (check-in) theo kỳ
  function viengTham(it, map, d) {
    const S = d.S, me = S.me || {}, rg = rangeOf(it), mine = !d.isMgr() || !!it.cua_toi;
    const c = custOfTok(S, map, it.khach);
    const vs = (S.sales_visits || []).filter(x => x.visit_date >= rg.a && x.visit_date <= rg.b && (!mine || x.profile_id === me.id) && (!c || x.customer_id === c.id))
      .sort((x, y) => String(y.check_in_at || y.visit_date).localeCompare(String(x.check_in_at || x.visit_date)));
    const who = mine ? ' của bạn' : '';
    if (!vs.length) return `Chưa có lượt viếng thăm nào${who} ${esc(rg.lbl)}${c ? ' tại ' + esc(c.name) : ''}.`;
    use('lượt viếng thăm', vs.map(x => ({ href: 'vieng-tham', t: x.partner_name || 'Viếng thăm', s: [fmtDate(x.visit_date), d.nameOf(x.profile_id), d.VISIT_RESULT?.[x.result]].filter(Boolean).join(' · ') })));
    let html = `Viếng thăm${who} ${esc(rg.lbl)}: <b>${vs.length}</b> lượt, <b>${new Set(vs.map(x => x.customer_id)).size}</b> khách.`;
    if (!mine) { const by = new Map(); vs.forEach(x => by.set(x.profile_id, (by.get(x.profile_id) || 0) + 1)); html += ul([...by].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${esc(d.nameOf(k))}: <b>${v}</b> lượt`)); }
    else html += ul(vs.slice(0, 8).map(x => `${esc(x.partner_name || '')} · ${fmtDate(x.visit_date)}${d.VISIT_RESULT?.[x.result] ? ' · ' + esc(d.VISIT_RESULT[x.result]) : ''}`));
    return html + link('vieng-tham', 'Mở Viếng thăm');
  }

  // Phiếu bảo hành đang xử lý
  function baoHanh(it, map, d) {
    const S = d.S, DONE = ['da_tra', 'tu_choi', 'huy'];
    const c = custOfTok(S, map, it.khach);
    const kw = norm(it.tu_khoa || '').split(/\s+/).filter(Boolean);
    const cl = (S.warranty_claims || []).filter(x => !DONE.includes(x.status) && (!c || x.customer_id === c.id || x.partner_name === c.name) && (!kw.length || kw.every(w => norm([x.product_name, x.serial, x.code].join(' ')).includes(w))))
      .sort((x, y) => String(x.received_date || '').localeCompare(String(y.received_date || '')));
    if (!cl.length) return 'Không có phiếu bảo hành nào đang xử lý' + (c ? ' của ' + esc(c.name) : '') + '. ' + link('bao-hanh', 'Mở Bảo hành');
    use('phiếu bảo hành', cl.map(x => ({ href: 'bao-hanh/' + x.id, t: x.code || x.product_name || 'Phiếu', s: [x.product_name, x.partner_name, fmtDate(x.received_date)].filter(Boolean).join(' · ') })));
    return `Có <b>${cl.length}</b> phiếu bảo hành đang xử lý${cl.length > 8 ? ' (8 phiếu lâu nhất)' : ''}:` + ul(cl.slice(0, 8).map(x =>
      `${link('bao-hanh/' + x.id, x.code || 'Phiếu')} ${esc(x.product_name || '')} · ${esc(x.partner_name || '')} · ${esc(d.WST?.[x.status]?.label || x.status)} · ${daysAgo(x.received_date) ?? 0} ngày`)) + link('bao-hanh', 'Mở Bảo hành');
  }

  // Phải trả nhà cung cấp (chỉ Quản lý, xem bảng CTX)
  function phaiTra(it, map, d) {
    const S = d.S;
    const rows = Object.values(d.calc.ledger('supplier')).filter(r => r.balance > 0).sort((a, b) => b.balance - a.balance);
    if (!rows.length) return 'Không còn khoản nào phải trả nhà cung cấp.';
    const ten = id => (S.suppliers || []).find(x => x.id === id)?.name || 'Nhà cung cấp #' + id;
    use('nhà cung cấp còn phải trả', rows.map(r => ({ href: 'nha-cung-cap/' + r.id, t: ten(r.id), s: money(r.balance) })));
    return `Tổng phải trả nhà cung cấp <b>${money(rows.reduce((x, r) => x + r.balance, 0))}</b> (${rows.length} nhà cung cấp):` + ul(rows.slice(0, 8).map(r => `${link('nha-cung-cap/' + r.id, ten(r.id))}: <b>${money(r.balance)}</b>`)) + link('cong-no/phai-tra', 'Mở Phải trả nhà cung cấp');
  }

  // Tra 1 phiếu kho theo mã PX
  function traPhieu(it, map, d) {
    const p = (d.S.pickings || []).find(x => String(x.code).toUpperCase() === it.ma_phieu);
    if (!p) return `Không thấy phiếu <b>${esc(it.ma_phieu)}</b> (hoặc bạn không có quyền xem phiếu này).`;
    use('phiếu kho', [srcPick(p)]);
    const items = (p.items || []).slice(0, 6).map(i => `${esc(i.product_name || '')}: ${num(i.qty)} ${esc(i.unit || '')}`);
    return `${link('kho/phieu/' + p.id, p.code)} · ${esc(p.partner_name || '')}<br>${esc(d.PICK?.[p.status]?.label || p.status)}${p.src_code ? ' · theo ' + esc(p.src_code) : ''} · ${fmtDate(String(p.done_at || p.pick_date || '').slice(0, 10))}` + (items.length ? ul(items) : '');
  }

  // Tình hình chung: gom vài con số chính
  function tongQuan(it, map, d) {
    const S = d.S, me = S.me || {}, OD = d.DOCS.order, mine = isMine(it, d);
    const t = ymd(new Date()), m0 = t.slice(0, 8) + '01';
    const mineO = o => !mine || d.salesOf(o) === me.id;
    const cnt = S.orders.filter(o => OD.counted.includes(o.status) && mineO(o));
    const day = cnt.filter(o => o.order_date === t), mon = cnt.filter(o => o.order_date >= m0 && o.order_date <= t);
    const quote = S.orders.filter(o => o.status === 'moi' && mineO(o));
    const pk = (S.pickings || []).filter(p => p.type === 'xuat' && (p.status === 'san_sang' || p.status === 'nhap'));
    const led = Object.values(d.calc.ledger('customer')).filter(r => r.balance > 0), old = led.filter(r => r.aging && r.aging[3] > 0).length;
    const acts = (S.activities || []).filter(a => a.user_id === me.id), late = acts.filter(a => a.due_date < t).length;
    const low = S.products.filter(p => d.isGoods(p) && p.active !== false && Number(p.min_qty) > 0 && d.calc.qty(p.id) <= Number(p.min_qty)).length;
    use('đơn bán tháng này', mon.slice().sort((x, y) => String(y.order_date).localeCompare(String(x.order_date))).map(o => srcOrder(o)));
    return `Tình hình${mine ? ' của bạn' : ''} lúc này:` + ul([
      `Doanh số hôm nay: <b>${money(sumTotal(day))}</b> (${day.length} đơn); tháng này: <b>${money(sumTotal(mon))}</b> (${mon.length} đơn)`,
      `Báo giá chờ chốt: <b>${quote.length}</b>${quote.length ? ', trị giá ' + money(sumTotal(quote)) : ''}`,
      `Phiếu xuất chờ giao: <b>${pk.length}</b>`,
      `Phải thu: <b>${money(led.reduce((x, r) => x + r.balance, 0))}</b> từ ${led.length} khách${old ? `, <span class="tl-warn">${old} khách nợ trên 90 ngày</span>` : ''}`,
      `Hàng dưới mức tối thiểu: <b>${low}</b> mặt hàng`,
      `Việc của bạn: <b>${acts.length}</b>${late ? `, <span class="tl-warn">${late} quá hạn</span>` : ''}`]);
  }

  // Mở màn hình: chỉ nhận đường dẫn có trong menu của người dùng (D.MODULES), không tin đường dẫn lạ
  function moMan(it, map, d) {
    const ix = indexOf(d);
    const s = ix.man.find(x => x.h === it.man) || (it.tu_khoa ? NLU().findScreen(norm(it.tu_khoa).split(/\s+/), ix) : null);
    if (!s) return 'Mình chưa tìm thấy màn hình đó. Bạn gõ tên mục trên menu giúp mình (vd "mở phiếu thu").';
    return `Mở ${link(s.h, s.path)}`;
  }

  // ---------- Bảng kỹ năng ----------
  // Mỗi việc trợ lý làm được là 1 kỹ năng: ten (tên), nhom (nhóm khi giới thiệu), vd (câu ví dụ), mgr (chỉ Quản lý), an (không hiện khi giới thiệu),
  // run (hàm trả lời; kỹ năng có từ trước trả lời trong answer()). Danh sách mã phải trùng SKILLS ở supabase/functions/tro-ly/logic.ts (kiểm thử so 2 bên).
  const SK = {
    tong_quan: { ten: 'Tình hình chung', nhom: 'Tổng quan', vd: ['tình hình hôm nay'], run: tongQuan },
    tra_don: { ten: 'Tra 1 đơn theo mã', nhom: 'Đơn hàng', vd: ['đơn DH00093 sao rồi'] },
    don_cua_toi: { ten: 'Đơn của tôi đang dở', nhom: 'Đơn hàng', vd: ['đơn của tôi'] },
    ds_don: { ten: 'Danh sách đơn theo điều kiện', nhom: 'Đơn hàng', vd: ['đơn hôm qua', 'báo giá chưa chốt tuần này'], run: dsDon },
    ton_kho: { ten: 'Tồn kho', nhom: 'Kho', vd: ['còn máy mài không', 'hàng sắp hết'] },
    gia_sp: { ten: 'Giá và thông tin sản phẩm', nhom: 'Kho', vd: ['giá TD100'], run: giaSp },
    cho_xuat: { ten: 'Phiếu xuất chờ giao', nhom: 'Kho', vd: ['phiếu chờ xuất'] },
    tra_phieu: { ten: 'Tra 1 phiếu kho theo mã', nhom: 'Kho', vd: [], run: traPhieu },
    cong_no: { ten: 'Công nợ khách', nhom: 'Công nợ, tiền', vd: ['khách nào còn nợ', 'nợ trên 90 ngày'] },
    thu_tien: { ten: 'Tiền đã thu', nhom: 'Công nợ, tiền', vd: ['thu tiền tuần này'] },
    chua_hoa_don: { ten: 'Lần giao chưa đề nghị xuất hoá đơn', nhom: 'Công nợ, tiền', vd: ['chưa xuất hoá đơn'] },
    phai_tra: { ten: 'Phải trả nhà cung cấp', nhom: 'Công nợ, tiền', vd: ['còn nợ nhà cung cấp nào'], mgr: true, run: phaiTra },
    doanh_so: { ten: 'Doanh số', nhom: 'Doanh số', vd: ['doanh số tháng này so với tháng trước'] },
    thong_ke: { ten: 'Thống kê theo điều kiện', nhom: 'Doanh số', vd: ['doanh số theo tỉnh quý 3', 'Bosch bán được bao nhiêu từ 1/11 đến 15/11'] },
    ban_chay: { ten: 'Sản phẩm bán chạy', nhom: 'Doanh số', vd: ['bán chạy năm nay'] },
    top_khach: { ten: 'Khách mua nhiều nhất', nhom: 'Doanh số', vd: [] },
    chi_tieu: { ten: 'Chỉ tiêu doanh số tháng', nhom: 'Chỉ tiêu, hoa hồng', vd: ['đạt bao nhiêu % chỉ tiêu'], run: chiTieu },
    hoa_hong: { ten: 'Hoa hồng', nhom: 'Chỉ tiêu, hoa hồng', vd: ['hoa hồng tháng này'], run: hoaHong },
    khach: { ten: 'Thông tin 1 khách', nhom: 'Khách hàng', vd: ['khách Minh Phú'] },
    vong_doi: { ten: 'Khách theo vòng đời mua hàng', nhom: 'Khách hàng', vd: ['khách nào lâu rồi chưa mua'], run: vongDoi },
    vieng_tham: { ten: 'Viếng thăm', nhom: 'Khách hàng', vd: ['tuần này viếng thăm bao nhiêu khách'], run: viengTham },
    bao_hanh: { ten: 'Phiếu bảo hành đang xử lý', nhom: 'Khách hàng', vd: [], run: baoHanh },
    viec: { ten: 'Việc cần làm', nhom: 'Việc, hướng dẫn', vd: ['việc hôm nay'] },
    huong_dan: { ten: 'Cách dùng LeanDMS', nhom: 'Việc, hướng dẫn', vd: ['làm sao xuất hoá đơn'] },
    mo_man: { ten: 'Mở màn hình', nhom: 'Việc, hướng dẫn', vd: ['mở báo cáo dòng tiền'], run: moMan },
    chao: { ten: 'Chào hỏi', an: true, vd: [] }, gioi_thieu: { ten: 'Giới thiệu trợ lý', an: true, vd: [] }, khong_ro: { ten: 'Chưa rõ', an: true, vd: [] }
  };

  // ---------- Hướng dẫn có sẵn trên máy (không cần AI) ----------
  const GUIDE = [
    { k: ['duyet gia', 'gia thap', 'duoi gia'], t: 'Giá dưới mức cho phép thì đơn chờ Quản lý duyệt giá (duyệt trong app hoặc bấm nút trên Telegram).' },
    { k: ['hoa don', 'xuat hd', 'hddt'], t: 'Hoá đơn điện tử: trên phiếu đã giao bấm Đề nghị xuất hoá đơn (mã DN...). Kế toán xuất xong gửi file XML vào nhóm Telegram Việc kèm mã DN, bot tự gắn vào đơn.', h: 'hoa-don' },
    { k: ['xuat kho', 'giao hang', 'giao thieu'], t: 'Xuất kho, giao hàng: mở đơn, bấm Xuất kho, nhập số thực giao. Giao thiếu thì phần còn lại thành phiếu chờ giao lần sau.', h: 'kho/phieu-xuat' },
    { k: ['thu tien', 'phieu thu', 'khach tra tien'], t: 'Thu tiền: mở đơn, bấm Thu tiền, nhập số tiền và hình thức; hoặc vào Kế toán › Phiếu thu.', h: 'cong-no/phieu?loai=thu' },
    { k: ['tao don', 'len don', 'lap don', 'tao bao gia', 'chot don', 'xac nhan don'], t: 'Tạo đơn: Bán hàng › Đơn bán › + Tạo mới, chọn khách, thêm dòng hàng, Lưu. Báo giá xong bấm Xác nhận đơn (chốt) để giữ hàng và sinh phiếu xuất kho.', h: 'ban-hang' },
    { k: ['check in', 'checkin', 'vieng tham'], t: 'Check-in viếng thăm: bấm nút Check-in trên thanh trên cùng.', h: 'vieng-tham/chon' },
    { k: ['hoa hong', 'doi soat'], t: 'Hoa hồng cộng tác viên: Bán hàng › Hoa hồng › Đối soát cộng tác viên.', h: 'hoa-hong' }
  ];
  function guideOf(text, ix) {
    const t = ' ' + NLU().chuan(text).t + ' ';
    const g = GUIDE.find(x => x.k.some(k => t.includes(' ' + k + ' ')));
    if (g) return esc(g.t) + (g.h ? '<br>' + link(g.h, 'Mở màn hình này') : '');
    const s = ix && NLU().findScreen(t.trim().split(' ').filter(w => !NLU().STOP.has(w)), ix);
    return s ? `Mục này nằm ở: <b>${esc(s.path)}</b>.<br>` + link(s.h, 'Mở màn hình này') : null;
  }

  // ---------- Trí nhớ của cuộc trò chuyện ----------
  // prev: ý câu trước (để hiểu "còn tháng trước?"); reg + map: sổ mã khách / nhân viên; ix: chỉ mục thực thể, dựng lại khi dữ liệu tải lại
  const SES = { prev: null, prevQ: '', reg: newReg(), map: {}, ix: null, ixAt: -1, ixS: null };
  const resetSes = () => Object.assign(SES, { prev: null, prevQ: '', reg: newReg(), map: {} });
  function indexOf(d) {
    const at = d.S.loadedAt || 0;
    if (!SES.ix || SES.ixAt !== at || SES.ixS !== d.S) { SES.ix = NLU().buildIndex(d); SES.ixAt = at; SES.ixS = d.S; }
    return SES.ix;
  }
  const PREV_OK = ['doanh_so', 'top_khach', 'ban_chay', 'cong_no', 'thu_tien', 'thong_ke', 'ton_kho', 'gia_sp', 'ds_don', 'khach', 'vong_doi', 'hoa_hong', 'chi_tieu', 'vieng_tham'];
  // Phần ý câu trước gửi kèm cho AI: chỉ mã và từ khoá, không có tên người
  const slim = it => JSON.stringify(Object.fromEntries(['y', 'do', 'theo', 'ky', 'tu', 'den', 'khach', 'nhan_vien', 'tu_khoa', 'tinh', 'loc_ton', 'trang_thai'].filter(k => it[k] != null && (k !== 'nhan_vien' || /^NV\d+$/.test(it[k]))).map(k => [k, it[k]])));
  // Ghép ý máy tự hiểu với ý AI trả về
  const NEW_SK = ['gia_sp', 'ds_don', 'vong_doi', 'hoa_hong', 'chi_tieu', 'vieng_tham', 'bao_hanh', 'phai_tra', 'tra_phieu', 'tong_quan', 'mo_man'];
  function combine(local, rj) {
    const r = rj.intent;
    // Kỹ năng: theo AI, trừ khi AI không rõ hoặc chỉ chào mà máy đã thấy ý, câu có mã chứng từ, câu nối tiếp, hoặc máy chủ bản cũ chưa biết kỹ năng mới
    if (local.y !== 'khong_ro' && (r.y === 'khong_ro' || r.y === 'chao' || local.y === 'tra_don' || local.y === 'tra_phieu' || (local.meta && local.meta.noi_tiep) || (!(rj.sk >= 2) && NEW_SK.includes(local.y)))) return local;
    const out = { ...r };
    if (isDay(r.tu_ngay) && isDay(r.den_ngay)) { out.tu = r.tu_ngay; out.den = r.den_ngay; }
    delete out.tu_ngay; delete out.den_ngay;
    if (out.so_sanh === true) out.so_sanh = 'truoc';
    // Ngày tháng, khách, nhân viên, tỉnh: phần máy đọc được trong câu thì chắc hơn
    if (local.tu) { Object.assign(out, { tu: local.tu, den: local.den, nhan_ky: local.nhan_ky, loai_ky: local.loai_ky }); if (local.ky) out.ky = local.ky; else delete out.ky; }
    for (const k of ['khach', 'nhan_vien', 'tinh', 'so_ngay', 'so_sanh', 'cua_toi', 'gioi_han', 'tu_khoa']) if (local[k] != null && out[k] == null) out[k] = local[k];
    return out;
  }
  // Khách có tên gần giống phần chưa hiểu của câu (gõ sai, gõ thiếu)
  function nearCustomers(du, d) {
    if (!du || !du.length) return [];
    const N = NLU();
    return (d.S.customers || []).map(c => {
      const w = norm(String(c.name || '').split(/\s+-\s+/)[0]).split(/\s+/).filter(Boolean);
      const hit = du.filter(x => w.some(y => y === x || (x.length >= 3 && N.near1(x, y)))).length;
      return { c, hit, r: w.length ? hit / w.length : 0 };
    }).filter(x => x.hit >= Math.max(1, Math.ceil(du.length * 0.6)) && x.r >= 0.5).sort((a, b) => b.r - a.r || b.hit - a.hit).slice(0, 3).map(x => x.c);
  }
  // Gợi ý hỏi tiếp sau mỗi câu trả lời
  function goiY(it, d) {
    const mgr = d.isMgr();
    switch (it.y) {
      case 'doanh_so': return [it.so_sanh ? '' : 'So với kỳ trước', mgr && !it.cua_toi ? 'Theo nhân viên' : 'Theo khách', 'Theo sản phẩm'].filter(Boolean);
      case 'top_khach': return ['Top 20', 'Năm nay'];
      case 'ban_chay': return ['Top 20', 'Theo thương hiệu'];
      case 'cong_no': return it.khach ? ['Khách này hay mua gì'] : it.so_ngay ? [] : ['Nợ trên 90 ngày', mgr ? 'Công nợ theo nhân viên' : 'Công nợ theo tỉnh'];
      case 'ton_kho': return it.loc_ton === 'sap_het' ? [] : ['Hàng sắp hết'];
      case 'khach': return ['Khách này còn nợ không', 'Khách này hay mua gì'];
      case 'tong_quan': return ['Phiếu chờ xuất', 'Khách nào còn nợ?', 'Hàng sắp hết', 'Việc hôm nay'];
      case 'khong_ro': return mgr ? ['Tình hình hôm nay', 'Doanh số tháng này', 'Bạn làm được gì'] : ['Đơn của tôi', 'Việc hôm nay', 'Bạn làm được gì'];
      default: return [];
    }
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
  async function remoteIntent(masked, ctx, truoc) {
    const C = D().C || {};
    const tk = token();
    if (!C.supabaseUrl || !C.supabaseKey || !tk || /[?&]demo=1/.test(location.search)) return null;
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 15000);
    try {
      const r = await fetch(C.supabaseUrl + '/functions/v1/tro-ly', {
        method: 'POST', signal: ac.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk, apikey: C.supabaseKey },
        body: JSON.stringify({ q: masked, ctx, ...(truoc ? { truoc } : {}) })
      });
      if (!r.ok) return null;
      const j = await r.json();
      const it = j.intent || (j.note && !/^(het_luot|chua_co_khoa|loi)$/.test(j.note) ? { y: 'chao', tra_loi: j.note } : null);
      return it ? { intent: it, sk: Number(j.sk) || 1 } : null;
    } catch (_) { return null; } finally { clearTimeout(timer); }
  }

  // Giá vốn, lợi nhuận, biên lợi nhuận: trợ lý không trả lời (chỉ người được cấp quyền xem trong báo cáo). Chặn trước khi gửi câu hỏi đi
  const isMargin = q => /loi nhuan|gia von|bien loi|lai gop|lai rong|margin|gia nhap|gia mua vao/.test(norm(q));
  async function ask(q, ctx = 'ban_hang') {
    const d = D(), N = NLU();
    const { text, map } = mask(q, d.S.customers, { staff: d.S.profiles, reg: SES.reg });
    Object.assign(SES.map, map);
    if (isMargin(text)) return { html: 'Trợ lý không trả lời về giá vốn, lợi nhuận hay biên lợi nhuận. Người được cấp quyền xem các số này trong mục Báo cáo.', intent: { y: 'khong_ro' }, viaAi: false, sources: [], goi_y: [] };
    const ix = indexOf(d);
    // 1. Hiểu ngay trên máy. 2. Chưa chắc mới hỏi AI (câu đã che), rồi ghép 2 kết quả.
    const local = N.understand(text, { ctx, ix, prev: SES.prev });
    const meta = local.meta || {};
    if (local.y === 'huong_dan') { const g = guideOf(text, ix); if (g) return { html: g, sources: [], intent: { y: 'huong_dan' }, viaAi: false, ctx, goi_y: [] }; }
    let intent = local, viaAi = false, aiFail = false;
    if (!meta.chac) {
      const rj = await remoteIntent(text, ctx, SES.prev ? { q: SES.prevQ, y: slim(SES.prev) } : null);
      if (rj) { intent = combine(local, rj); viaAi = intent !== local; } else aiFail = aiOn();
    }
    intent = { ...intent }; delete intent.meta;
    intent.ctx = ctx;
    if (intent.khach && !(/^K\d+$/.test(intent.khach) && SES.map[intent.khach])) delete intent.khach;
    if (/^NV\d+$/.test(intent.nhan_vien || '') && !SES.map[intent.nhan_vien]) delete intent.nhan_vien;
    if (intent.y === 'khach' && !intent.khach) { const k = Object.keys(map).find(x => /^K\d+$/.test(x)); if (k) intent.khach = k; }
    const other = autoCtx(intent.y, ctx, d.isMgr());
    if (other === 'none') return { html: 'Câu này nằm ngoài phần bạn được xem trong trợ lý.', intent, viaAi, sources: [], goi_y: [] };
    if (other) intent.ctx = other;   // nhân viên hỏi kho/tài chính: tự hiểu theo ngữ cảnh lo được câu đó, không hỏi lại
    if (intent.y === 'khong_ro') {
      const all = N.chuan(text).goc.split(' ').filter(w => !/^(k|nv)\d+$/.test(w));
      const near = nearCustomers(all.length <= 4 ? all : meta.du, d);   // câu ngắn: so cả câu với tên khách ("minh phuu")
      if (near.length) return { html: 'Mình chưa chắc bạn hỏi gì. Có phải bạn hỏi về khách này?', sources: [], intent, viaAi, aiFail, ctx, goi_y: near.map(c => 'Khách ' + String(c.name).split(/\s+-\s+/)[0]) };
    }
    const r = answerFull(intent, SES.map, d);
    if (PREV_OK.includes(intent.y)) { SES.prev = intent; SES.prevQ = text; }
    return { html: r.html, sources: r.sources, intent, viaAi, aiFail, ctx: other || ctx, goi_y: goiY(intent, d) };
  }

  // ---------- Giao diện ----------
  let root, log, input, busy = false, ctx = null, accountCycle = 0;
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
        <p class="tl-note">Câu dễ được hiểu ngay trên máy. Câu khó mới gửi Google Gemini để hiểu ý (tên khách, tên nhân viên, SĐT đã che). Số liệu tra trong app theo quyền của bạn.</p>
      </section>`;
    document.body.append(root);
    log = root.querySelector('.tl-log'); input = root.querySelector('input');
    const panel = root.querySelector('.tl-panel');
    const open = v => { panel.hidden = !v; root.classList.toggle('open', v); if (v) { if (!log.childElementCount) say('bot', `Chào bạn 👋 Cứ hỏi tự nhiên, viết tắt cũng được, vd "ds t10 theo tỉnh", rồi hỏi tiếp "còn tháng trước?". Mỗi câu trả lời có mục <b>Nguồn</b> để mở xem các bản ghi đã dùng.`); setTimeout(() => input.focus(), 50); } };
    root.querySelector('.tl-fab').onclick = () => open(panel.hidden);
    root.querySelector('.tl-close').onclick = () => open(false);
    // GY_1226_800: điện thoại chuyển sang mục khác thì đóng khung trợ lý
    W.addEventListener('hashchange', () => { if (!panel.hidden && matchMedia('(max-width:899px)').matches) open(false); });
    const BIG_KEY = 'tl-big', bigBtn = root.querySelector('.tl-big');
    const setBig = v => { panel.classList.toggle('big', v); bigBtn.setAttribute('aria-pressed', String(v)); bigBtn.setAttribute('aria-label', v ? 'Thu nhỏ khung chat' : 'Phóng to khung chat'); bigBtn.title = v ? 'Thu nhỏ' : 'Phóng to'; try { W.localStorage.setItem(BIG_KEY, v ? '1' : ''); } catch (_) { /* bỏ qua */ } };
    bigBtn.onclick = () => setBig(!panel.classList.contains('big'));
    try { if (W.localStorage.getItem(BIG_KEY)) setBig(true); } catch (_) { /* bỏ qua */ }
    root.querySelector('.tl-chips').addEventListener('click', e => { const b = e.target.closest('.tl-chip'); if (b) send(b.textContent); });
    setCtx();
    root.querySelector('.tl-form').onsubmit = e => { e.preventDefault(); send(input.value); };
    log.addEventListener('click', e => {
      const chip = e.target.closest('.tl-chip');
      if (chip) { send(chip.textContent); return; }
      if (e.target.closest('[data-tl-go]') && matchMedia('(max-width:899px)').matches) open(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) open(false); });
  }
  // Trang chưa khai báo js/tro-ly-nlu.js (bản cũ còn trong bộ nhớ đệm) thì tự nạp
  const ensureNlu = () => (W.DMS_NLU ? Promise.resolve() : new Promise((ok, bad) => { const el = document.createElement('script'); el.src = 'js/tro-ly-nlu.js'; el.onload = () => ok(); el.onerror = () => bad(new Error('không tải được bộ hiểu câu hỏi')); document.head.append(el); }));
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
    const cycle = accountCycle;
    say('me', esc(q));
    const wait = say('bot tl-wait', '<span></span><span></span><span></span>');
    try {
      if (!D().S.loadedAt) await D().loadAll?.();
      await ensureNlu();
      if (cycle !== accountCycle) return;
      const r = await ask(q, ctx);
      if (cycle !== accountCycle) { resetSes(); return; }
      wait.remove();
      say('bot', r.html + srcHtml(r.sources, r.aiFail && r.intent && r.intent.y !== 'khong_ro' ? 'AI đang bận, câu này hiểu bằng quy tắc trên máy.' : '') +
        (r.goi_y && r.goi_y.length ? `<div class="tl-more">${r.goi_y.map(x => `<button type="button" class="tl-chip">${esc(x)}</button>`).join('')}</div>` : ''));
    } catch (e) {
      wait.remove();
      if (cycle === accountCycle) say('bot', 'Có lỗi khi tra: ' + esc(e.message || e));
    } finally { busy = false; }
  }
  // Chỉ hiện khi đã đăng nhập (D.S.me có), ẩn ở màn đăng nhập
  function sync() {
    const on = !!D()?.S?.me && !!document.getElementById('view');
    if (on && !root) build();
    if (root && !on && !root.hidden) {
      accountCycle++;
      root.querySelector('.tl-close').click();
      log.replaceChildren(); input.value = ''; resetSes();
    }
    if (root) root.hidden = !on;
    if (root && on && ctx !== (D().isMgr() ? 'quan_ly' : 'ban_hang')) setCtx();   // đổi vai trò thì đổi phạm vi
  }

  W.DMS_TROLY = { isMargin, ask, mask, ruleIntent, answer, answerFull, thongKe, srcHtml, periodRange, rangeOf, norm, CTX, ctxFor, autoCtx, ctxList, SK, SES, resetSes, combine, guideOf, goiY, nearCustomers, indexOf };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('leandms:account', sync);
  }
})();
