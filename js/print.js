// Bản in chứng từ (bố cục theo báo cáo in của Odoo: đầu trang công ty, khối đối tác, dãy thông tin, bảng dòng hàng, khối tổng, ghi chú, chữ ký)
// và in trang báo cáo đang mở. Không mở cửa sổ mới: dựng vào #print-root rồi gọi hộp thoại in của trình duyệt (in giấy hoặc lưu PDF).
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S } = D;

  // ---- Số tiền bằng chữ ----
  const DIGIT = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const three = (n, full) => {
    const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10; const out = [];
    if (h || full) out.push(DIGIT[h], 'trăm');
    if (t > 1) { out.push(DIGIT[t], 'mươi'); if (u === 1) out.push('mốt'); else if (u === 5) out.push('lăm'); else if (u) out.push(DIGIT[u]); }
    else if (t === 1) { out.push('mười'); if (u === 5) out.push('lăm'); else if (u) out.push(DIGIT[u]); }
    else if (u) { if (h || full) out.push('lẻ'); out.push(DIGIT[u]); }
    return out.join(' ');
  };
  D.moneyWords = x => {
    let n = Math.round(Math.abs(Number(x) || 0)); if (!n) return 'Không đồng';
    const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']; const parts = []; let i = 0;
    while (n > 0) { const g = n % 1000; n = Math.floor(n / 1000); if (g) parts.unshift(`${three(g, n > 0)} ${units[i]}`.trim()); i++; }
    const s = (Number(x) < 0 ? 'âm ' : '') + parts.join(' ') + ' đồng';
    return s[0].toUpperCase() + s.slice(1);
  };

  // ---- Thông tin công ty in trên chứng từ (Cài đặt > Tài khoản > Thông tin công ty) ----
  D.company = () => ({ name: window.DMS_CONFIG?.appName || 'LeanDMS', address: '', phone: '', tax: '', bank: '', ...(S.settings?.company || {}) });
  D.companySheet = after => {
    const c = D.company();
    D.sheet({
      title: 'Thông tin công ty',
      sub: 'In ở đầu mọi chứng từ: báo giá, đơn hàng, phiếu kho, phiếu thu chi.',
      body: `<div class="form-grid" style="grid-template-columns:1fr">
        <label class="field"><span>Tên công ty</span><input name="name" required value="${esc(S.settings?.company?.name || '')}" placeholder="vd Công ty TNHH ..."></label>
        <label class="field"><span>Địa chỉ</span><input name="address" value="${esc(c.address)}"></label>
        <label class="field"><span>Điện thoại</span><input name="phone" inputmode="tel" value="${esc(c.phone)}"></label>
        <label class="field"><span>Mã số thuế</span><input name="tax" inputmode="numeric" value="${esc(c.tax)}"></label>
        <label class="field"><span>Tài khoản ngân hàng (in dưới báo giá, đơn hàng)</span><input name="bank" value="${esc(c.bank)}" placeholder="Số tài khoản, ngân hàng, chủ tài khoản"></label></div>`,
      submit: 'Lưu',
      onSubmit: async f => {
        const v = { name: f.name.value.trim(), address: f.address.value.trim(), phone: f.phone.value.trim(), tax: f.tax.value.trim(), bank: f.bank.value.trim() };
        const ok = await D.attempt(() => D.Store.saveSetting('company', v), 'Đã lưu thông tin công ty');
        if (ok) { await D.refresh(true); after ? after() : D.route(); }
        return ok;
      }
    });
  };

  // ---- Khung in ----
  const fire = name => {
    document.body.classList.add('printing');
    const t0 = document.title, tStart = Date.now(); if (name) document.title = name;
    // Bản 1.1.73: iPhone có lúc không báo "in xong", trạng thái in kẹt lại làm mất nút Góp ý. Chạm lại vào trang hoặc đổi màn thì coi như in xong
    const back = () => { if (Date.now() - tStart > 1000) done(); };
    const done = () => {
      ['pointerdown', 'hashchange'].forEach(e => window.removeEventListener(e, back, true));
      document.title = t0; document.body.classList.remove('printing', 'print-page'); document.getElementById('print-root')?.remove(); window.removeEventListener('afterprint', done);
      if (Date.now() - tStart < 150 && /iPhone|iPad|iPod/i.test(navigator.userAgent)) D.toast('Trên iPhone, nếu máy chưa mở chọn máy in anh bấm "Xuất PDF" rồi chọn Chia sẻ › In nhé');
    };
    window.addEventListener('afterprint', done);
    ['pointerdown', 'hashchange'].forEach(e => window.addEventListener(e, back, true));
    window.print();
  };
  D.printHtml = (html, name, k) => {
    document.getElementById('print-root')?.remove();
    const root = document.createElement('div'); root.id = 'print-root'; root.innerHTML = `<div class="pr"${k?.rong > 760 ? ` style="zoom:${(741 / k.rong).toFixed(3)}"` : ''}>${html}</div>`;
    if (k) root.className = 'kho-in' + (k.gon ? ' gon' : '');
    document.body.appendChild(root); fire(name);
  };
  // Bản 1.1.15 (GY-1226-028, anh Hai: "thiếu xuất pdf"): khung xem trước có 2 nút riêng In và Xuất PDF; Xuất PDF đặt sẵn tên file theo loại, khách, kỳ
  const printStamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
  const cleanName = (...parts) => [...parts.filter(Boolean), printStamp()].join(' - ').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
  const pdfName = (kind, o) => cleanName(kind, o.partner?.name, o.period);
  // Bản 1.1.82 (GY_1226_578): trong bản xem trước, mã đơn nào đã có phiếu giao ký thì có link mở (không in ra giấy)
  const gapPhieuKy = async f => {
    const cho = [...f.querySelectorAll('[data-ky]')], ids = cho.map(x => Number(x.dataset.ky)).filter(Boolean);
    if (!ids.length || !D.Store.phieuKy) return;
    const ds = await D.Store.phieuKy(ids).catch(() => []);
    cho.forEach(el => {
      const files = D.tepKy(ds.filter(m => m.res_id === Number(el.dataset.ky)));
      if (!files.length) return;
      el.innerHTML = files.map((x, i) => ` <button type="button" class="pr-ky-b" data-i="${i}">Phiếu đã ký${files.length > 1 ? ' ' + (i + 1) : ''}</button>`).join('');
      el.querySelectorAll('button').forEach(b => { b.onclick = async () => {
        try { const u = await D.Store.chatFileUrl(files[Number(b.dataset.i)].path); const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.click(); }
        catch (e) { D.toast(e.message || 'Không mở được tệp', 'bad'); }
      }; });
    });
  };
  const preview = (title, kind, o, html) => {
    const g = D.goiPdf(html, pdfName(kind, o));
    return D.sheet({ title, sub: `${esc(o.partner?.name || '')} · ${esc(o.period)}`, wide: true, submit: 'Xuất PDF',
      body: `<div class="pr-paper"><div class="pr">${html}</div></div><p class="small muted">Điện thoại: bấm In hoặc Xuất PDF sẽ mở bảng Chia sẻ, chọn In (máy in đã nối với điện thoại), Lưu vào Tệp hoặc Zalo.</p>`,
      onOpen: f => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'In'; b.onclick = () => g.in();
        f.querySelector('.foot button[type=submit]').before(b); gapPhieuKy(f); setTimeout(g.san, 350); },
      onSubmit: async () => { await g.xuat(); return false; } });
  };
  // In nguyên trang báo cáo đang mở (ẩn menu, nút bấm; thêm đầu trang công ty)
  D.printPage = title => {
    document.getElementById('print-root')?.remove();
    const root = document.createElement('div'); root.id = 'print-root'; root.innerHTML = `<div class="pr">${head()}<h1 class="pr-title">${esc(title)}</h1><p class="pr-sub">In lúc ${D.fmtDT(new Date().toISOString())} bởi ${esc(S.me?.full_name || '')}</p></div>`;
    document.body.insertBefore(root, document.body.firstChild);
    document.body.classList.add('print-page'); fire(cleanName(title || 'Bao cao'));
  };

  const head = () => { const c = D.company(), coName = S.settings?.company?.name || ''; if (!coName && !c.address && !c.phone && !c.tax) return ''; return `<header class="pr-co"><div>${coName ? `<b>${esc(coName)}</b>` : ''}${c.address ? `<span>${esc(c.address)}</span>` : ''}<span>${[c.phone && 'Điện thoại: ' + esc(c.phone), c.tax && 'Mã số thuế: ' + esc(c.tax)].filter(Boolean).join(' · ')}</span></div></header>`; };
  const info = pairs => `<dl class="pr-info">${pairs.filter(p => p && p[1]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  const party = (label, name, lines) => `<div class="pr-party"><span>${esc(label)}</span><b>${esc(name || '')}</b>${lines.filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</div>`;
  const signs = names => `<div class="pr-sign">${names.map(n => `<div><b>${esc(n)}</b><span>(Ký, ghi rõ họ tên)</span></div>`).join('')}</div>`;
  const foot = () => '';
  const skuOf = id => S.products.find(p => p.id === id)?.sku || '';
  const fullAddr = p => [p?.address, p?.ward, p?.province].filter(Boolean).join(', ') || p?.bill_address || '';
  const partnerOf = p => { const base = (p?.id ? (S.customers.find(x => x.id === p.id) || S.suppliers.find(x => x.id === p.id)) : null) || {}; return { ...base, ...p }; };

  // ---- Báo giá / Đơn bán / Đơn mua ----
  D.printDoc = (cfg, o) => {
    const thu = cfg.type === 'order';
    const quote = thu && o.status === 'moi';
    const partner = (thu ? S.customers : S.suppliers).find(x => x.id === o.partner_id) || {};
    const title = quote ? 'BÁO GIÁ' : thu ? 'ĐƠN BÁN HÀNG' : 'ĐƠN MUA HÀNG';
    const items = (o.items || []).slice().sort((a, b) => (a.line_no || 0) - (b.line_no || 0));
    const hasDisc = items.some(i => Number(i.discount) > 0);
    const list = items.reduce((s, i) => s + Math.round(Number(i.qty) * Number(i.price)), 0);
    const ps = cfg.counted.includes(o.status) ? D.calc.payState(cfg, o) : null;
    const c = D.company();
    const tot = (k, v, cls = '') => `<div class="${cls}"><span>${esc(k)}</span><b>${money(v)}</b></div>`;
    D.printHtml(`${head()}
      <div class="pr-top">${party(thu ? 'Khách hàng' : 'Nhà cung cấp', o.partner_name, [o.address || partner.address, (o.phone || partner.phone) && 'Điện thoại: ' + (o.phone || partner.phone), partner.tax_code && 'Mã số thuế: ' + partner.tax_code])}
        <div class="pr-doc"><h1>${title}</h1><b>${esc(o.code)}</b>${D.barcodeSvg?.(o.code, { height: 24, width: 156 }) || ''}</div></div>
      ${info([[quote ? 'Ngày báo giá' : thu ? 'Ngày đơn' : 'Ngày đặt', fmtDate(o.order_date)], [thu ? 'Ngày giao dự kiến' : 'Ngày nhận dự kiến', o.expected_date && fmtDate(o.expected_date)],
        [thu ? 'Nhân viên bán hàng' : 'Người mua', D.nameOf(thu ? D.salesOf(o) : o.created_by)], ['Trạng thái', cfg.STATUS[o.status]?.label],
        thu && o.bill_info?.need ? ['Xuất hoá đơn', [o.bill_info.name, o.bill_info.tax_code && 'MST ' + o.bill_info.tax_code, o.bill_info.address, o.bill_info.email].filter(Boolean).join(' · ') || 'Có'] : null])}
      <table class="pr-tbl"><thead><tr><th class="c">STT</th><th>Mã hàng</th><th>Tên hàng</th><th class="c">ĐVT</th><th class="r">Số lượng</th><th class="r">Đơn giá</th>${hasDisc ? '<th class="r">CK %</th>' : ''}<th class="r">Thành tiền</th></tr></thead>
        <tbody>${items.map((i, k) => `<tr><td class="c">${k + 1}</td><td>${esc(skuOf(i.product_id))}</td><td>${esc(i.product_name)}</td><td class="c">${esc(i.unit || '')}</td><td class="r">${num(i.qty)}</td><td class="r">${money(i.price)}</td>${hasDisc ? `<td class="r">${Number(i.discount) ? num(Math.round(i.discount * 100) / 100) : ''}</td>` : ''}<td class="r">${money(D.lineAmt(i))}</td></tr>`).join('')}</tbody></table>
      <div class="pr-bot"><div class="pr-note">${o.note ? `<b>Ghi chú</b><p>${esc(o.note)}</p>` : ''}${thu && c.bank ? `<b>Thông tin chuyển khoản</b><p>${esc(c.bank)}</p>` : ''}</div>
        <div class="pr-tot">${hasDisc ? tot('Tiền hàng theo giá niêm yết', list) + tot('Chiết khấu dòng hàng', -(list - Number(o.subtotal))) : ''}${tot('Tiền hàng', o.subtotal)}
          ${Number(o.discount) ? tot('Chiết khấu đơn', -Number(o.discount)) : ''}${Number(o.shipping_fee) ? tot('Phí vận chuyển', o.shipping_fee) : ''}
          ${Number(o.vat_amount) ? tot(`Thuế GTGT${Number(o.vat_rate) ? ' ' + num(o.vat_rate) + '%' : ''}`, o.vat_amount) : ''}${tot('Tổng cộng', o.total, 'sum')}
          ${ps && ps.paid ? tot(thu ? 'Đã thu' : 'Đã trả', ps.paid) + tot(thu ? 'Nợ còn lại phải thu' : 'Còn phải trả', ps.left) : ''}</div></div>
      <p class="pr-words">Bằng chữ: <i>${esc(D.moneyWords(o.total))}</i></p>
      ${quote ? '<p class="pr-words">Báo giá có hiệu lực 7 ngày kể từ ngày báo giá, trừ khi có thoả thuận khác.</p>' : ''}
      ${signs(thu ? ['Khách hàng', 'Người giao hàng', 'Người lập'] : ['Nhà cung cấp', 'Người nhận hàng', 'Người lập'])}${foot()}`, cleanName(o.code || title, o.partner_name));
  };

  // ---- Sổ công nợ / đối chiếu công nợ (bản 9.6, góp ý anh Thái: xem toa trước rồi xuất PDF) ----
  // o: { cus, partner, period, open, hasOpen, rows: [{ date, code, kind, text, inc, dec, bal }], inc, dec, close }
  // Bản 1.1.8 (GY-1226-013): bố cục biên bản đối chiếu công nợ như AMIS: Bên A (bên bán), Bên B (bên mua), số dư đầu kỳ,
  // phát sinh trong kỳ (mỗi đơn, mỗi lần thu trả 1 dòng ngắn), số dư cuối kỳ, kết luận bằng chữ, chữ ký đại diện hai bên.
  D.ledgerHtml = o => {
    const p = o.partner || {}, c = D.company(), now = new Date();
    const side = (lab, name, addr, phone, tax) => `<div class="pr-side"><span class="pr-side-h">${esc(lab)}</span><b>${esc(name || '')}</b>
      ${addr ? `<span>Địa chỉ: ${esc(addr)}</span>` : ''}${phone ? `<span>Điện thoại: ${esc(phone)}</span>` : ''}${tax ? `<span>Mã số thuế: ${esc(tax)}</span>` : ''}
      <span>Đại diện: ..............................</span><span>Chức vụ: ..............................</span></div>`;
    const me = ['Bên A (bên bán)', c.name, c.address, c.phone, c.tax], them = ['Bên B (bên mua)', p.name, p.address, p.phone, p.tax_code];
    const [A, Bn] = o.cus ? [me, them] : [['Bên A (bên bán)', p.name, p.address, p.phone, p.tax_code], ['Bên B (bên mua)', c.name, c.address, c.phone, c.tax]];
    const amt = x => (x ? num(x) : '');
    const end = o.close > 0 ? `Bên B còn phải thanh toán cho Bên A: <b>${money(o.close)}</b>` : o.close < 0 ? `Bên A còn phải trả lại (hoặc trừ vào lần mua sau) cho Bên B: <b>${money(-o.close)}</b>` : 'Hai bên không còn công nợ';
    return `${head()}
      <div class="pr-title"><h1>BIÊN BẢN ĐỐI CHIẾU CÔNG NỢ</h1><span>${esc(o.period)}</span></div>
      <p class="pr-words">Hôm nay, ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}, chúng tôi gồm:</p>
      <div class="pr-sides">${side(...A)}${side(...Bn)}</div>
      <p class="pr-words">Cùng thống nhất đối chiếu công nợ như sau:</p>
      <p class="pr-words"><b>1. Số dư đầu kỳ:</b> ${money(o.hasOpen ? o.open : 0)}</p>
      <p class="pr-words"><b>2. Phát sinh trong kỳ:</b></p>
      <table class="pr-tbl pr-ledger"><thead><tr><th class="c">STT</th><th>Ngày</th><th>Số chứng từ</th><th>Diễn giải</th><th class="r">Phát sinh nợ (đ)</th><th class="r">Đã thanh toán (đ)</th></tr></thead>
        <tbody>${o.rows.map((r, i) => `<tr><td class="c">${i + 1}</td><td>${fmtDate(r.date)}</td><td>${esc(r.code)}</td><td>${esc(r.text)}</td><td class="r">${amt(r.inc)}</td><td class="r">${amt(r.dec)}</td></tr>`).join('') || '<tr><td colspan="6">Không có phát sinh trong kỳ.</td></tr>'}
        <tr class="pr-sumrow"><td></td><td colspan="3"><b>Cộng phát sinh</b></td><td class="r"><b>${num(o.inc)}</b></td><td class="r"><b>${num(o.dec)}</b></td></tr></tbody></table>
      <p class="pr-words"><b>3. Số dư cuối kỳ:</b> ${money(o.close)}</p>
      <p class="pr-words"><b>Kết luận:</b> ${end}${o.close ? `. Bằng chữ: <i>${esc(D.moneyWords(Math.abs(o.close)))}</i>` : ''}.</p>
      <p class="pr-words">Nếu có sai lệch, đề nghị ${o.cus ? 'Quý khách' : 'Quý công ty'} báo lại trong 7 ngày kể từ ngày nhận biên bản. Quá hạn trên, hai bên coi như đã xác nhận số liệu.</p>
      <div class="pr-sign">${['ĐẠI DIỆN BÊN A', 'ĐẠI DIỆN BÊN B'].map(n => `<div><b>${n}</b><span>(Ký, ghi rõ họ tên, đóng dấu)</span></div>`).join('')}</div>${foot()}`;
  };
  // Đầu toa theo công ty. Địa chỉ, điện thoại, mã số thuế chỉ lấy từ "Thông tin công ty" trong Cài đặt và chỉ in khi đúng công ty:
  // tên trong Cài đặt ghi Trường Phú Thành thì thuộc TPT, còn lại thuộc TK (công ty gốc). Không đúng công ty thì chỉ in tên công ty
  const toaHead = (dv, period) => {
    const c = D.company(), ten = String(S.settings?.company?.name || '').normalize('NFC'), thuong = x => x.toLocaleLowerCase('vi');
    const dung = (dv === 'TPT') === thuong(ten).includes(thuong(D.DON_VI.TPT));
    const dong = dung ? [thuong(ten) === thuong(D.DON_VI[dv]) ? '' : ten, c.address, [c.phone && 'Điện thoại: ' + c.phone, c.tax && 'Mã số thuế: ' + c.tax].filter(Boolean).join(' · ')].filter(Boolean) : [];
    return `<header class="pr-dv pr-dv-center"><div class="pr-dv-co">${dong.map(x => `<span>${esc(x)}</span>`).join('')}</div>
      <div class="pr-dv-t"><h1>TOA HÀNG</h1><b>${esc(period)}</b></div></header>`;
  };

  const giaToa = i => Math.round(D.lineAmt(i) / (Number(i.qty) || 1));
  const phuThu = d => [Number(d.discount) ? ['Chiết khấu đơn', -Number(d.discount)] : null, Number(d.shipping_fee) ? ['Phí vận chuyển', Number(d.shipping_fee)] : null, Number(d.vat_amount) ? ['Thuế GTGT', Number(d.vat_amount)] : null].filter(Boolean);
  // Bản 1.1.12 (GY-1226-023): Toa hàng: mọi đơn bán trong kỳ (chọn 1 ngày là toa hàng ngày), mỗi đơn kê từng dòng hàng,
  // cuối toa: tiền hàng trong kỳ, nợ cũ trước kỳ, đã thu trong kỳ, còn phải thu. o: { partner, period, open, docs: [đơn], paid, close }
  // 1.1.114 (GY_1226_1195..1207): ngày đơn đậm ở cột trái, bỏ số đơn, tên công ty trên cột STT; coMa: có in cột Mã hàng không
  D.toaHtml = (o, coMa = false) => {
    const p = partnerOf(o.partner);
    // Bản 1.1.78 (GY_1226_734): hồ sơ khách thiếu ô nào thì lấy từ đơn gần nhất của khách
    const donGan = [...(o.docs || []), ...(S.orders || []).filter(d => p.id && d.partner_id === p.id && d.status !== 'huy')].sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)));
    const lay = k => donGan.find(d => String(d[k] || '').trim())?.[k] || '';
    const pAddr = fullAddr(p) && (p.address || p.bill_address) ? fullAddr(p) : lay('address') || fullAddr(p);
    const tot = (k, v, cls = '') => `<div class="${cls}"><span>${esc(k)}</span><b>${money(v)}</b></div>`;
    const goods = o.docs.reduce((s, d) => s + Number(d.total), 0);
    // 1.1.18 (GY-1226-034): NVBH không ghi trong từng đơn của toa, gom 1 dòng. 1.1.22 (GY-1226-039): đổi thành "Phụ trách", chữ nhỏ mờ; tiêu đề TOA HÀNG canh giữa
    // Bản 1.1.86 (GY_1226_865): 2 mẫu toa theo công ty của khách (TK, TPT). Máy chủ chưa có cột đơn vị thì giữ mẫu cũ
    const dv = D.coDonVi?.() ? D.dvOf({ don_vi: p.don_vi || o.docs?.[0]?.don_vi }) : '';
    const mau = D.DON_VI?.[dv] ? dv : '';
    let n = 0;
    const body = o.docs.map(d => {
      const its = (d.items || []).slice().sort((a, b) => (a.line_no || 0) - (b.line_no || 0));
      const extra = phuThu(d);
      const ngay = `<b class="pr-ngay">${fmtDate(d.order_date)}</b>`, ky = `<span class="pr-ky" data-ky="${Number(d.id) || 0}"></span>`;
      return `<tr class="pr-sumrow">${coMa ? `<td></td><td>${ngay}</td><td colspan="4">${ky}</td>` : `<td colspan="5">${ngay}${ky}</td>`}<td class="r"><b>${num(d.total)}</b></td></tr>`
        + its.map(i => `<tr><td class="c">${++n}</td>${coMa ? `<td>${esc(skuOf(i.product_id))}</td>` : ''}<td><span class="pr-pname">${esc(i.product_name)}</span>${i.note ? `<small class="pr-dn">${esc(i.note)}</small>` : ''}</td><td class="c">${esc(i.unit || '')}</td><td class="r">${num(i.qty)}</td><td class="r">${num(giaToa(i))}</td><td class="r">${num(D.lineAmt(i))}</td></tr>`).join('')
        + extra.map(([k, v]) => `<tr class="pr-x"><td></td><td colspan="${coMa ? 5 : 4}">${esc(k)}</td><td class="r">${num(v)}</td></tr>`).join('');
    }).join('');
    return `<div class="pr-toa-wrap"${mau ? ` data-dv="${mau}"` : ''}>${mau ? toaHead(mau, o.period) : `<div class="pr-head-nologo"><b>${esc(D.company().name || '')}</b></div>
      <div class="pr-toa-h pr-toa-h-center"><h1>TOA HÀNG</h1><b>${esc(o.period)}</b></div>`}
      <div class="pr-top"><div class="pr-party"><span class="pr-khach">Khách hàng: <b>${esc(p.name || '')}</b></span><span>Địa chỉ: ${esc(pAddr || '............')}</span></div></div>
      <table class="pr-tbl pr-toa"><thead>${mau ? `<tr class="pr-dvh"><th colspan="${coMa ? 7 : 6}">${mau}</th></tr>` : ''}<tr class="pr-cot"><th class="c">STT</th>${coMa ? '<th>Mã hàng</th>' : ''}<th>Tên hàng</th><th class="c">ĐVT</th><th class="r">SL</th><th class="r">${mau === 'TPT' ? 'Giá net' : 'Giá cuối'}</th><th class="r">Thành tiền</th></tr></thead>
        <tbody>${body || '<tr><td colspan="7">Không có đơn bán trong kỳ.</td></tr>'}</tbody></table>
      <div class="pr-bot pr-toa-bot">
        <div class="pr-tot">${tot('Tiền hàng trong kỳ', goods)}${tot('Nợ cũ trước kỳ', o.open)}${tot('Cộng', goods + o.open)}${o.paid ? tot('Đã thu trong kỳ', -o.paid) : ''}${tot(o.close >= 0 ? 'Tổng nợ' : 'Dư', Math.abs(o.close), o.close >= 0 ? 'sum red' : 'sum')}</div></div>
      <p class="pr-words">Bằng chữ: <i>${esc(D.moneyWords(Math.abs(o.close)))}</i></p>
      ${signs(['Khách hàng', 'Người lập'])}<div class="pr-pg"></div></div>`;
  };
  // Xem trước đúng khổ A5 ngang như tờ sẽ xuất; bấm Xuất toa mới hỏi loại file (Hình, PDF, Excel cho Quản lý)
  const MA = 'leandms-toa-ma';
  const toaExcel = (o, ten) => {
    const dong = o.docs.flatMap(d => [...(d.items || []).map(i => ({ 'Ngày': fmtDate(d.order_date), 'Số đơn': d.code, 'Mã hàng': skuOf(i.product_id), 'Tên hàng': i.product_name, 'ĐVT': i.unit || '', 'Số lượng': Number(i.qty), 'Giá': giaToa(i), 'Thành tiền': Math.round(D.lineAmt(i)), 'Ghi chú': i.note || '' })),
      ...phuThu(d).map(([k, v]) => ({ 'Ngày': fmtDate(d.order_date), 'Số đơn': d.code, 'Tên hàng': k, 'Thành tiền': v }))]);
    const hang = o.docs.reduce((s, d) => s + Number(d.total), 0);
    return D.writeBook(ten, [['Toa hang', dong], ['Tong', [['Khách hàng', o.partner?.name || ''], ['Kỳ', o.period], ['Tiền hàng trong kỳ', hang], ['Nợ cũ trước kỳ', o.open], ['Đã thu trong kỳ', o.paid], [o.close >= 0 ? 'Tổng nợ' : 'Dư', Math.abs(o.close)]].map(([k, v]) => ({ 'Mục': k, 'Giá trị': v }))]]);
  };
  D.toaPreview = o => {
    let coMa = false; try { coMa = localStorage.getItem(MA) === '1'; } catch (_) { /* máy chặn lưu thì mặc định không in mã */ }
    const ten = o.ten || pdfName('Toa hang', o);
    let g = null, cach = '';
    return D.sheet({ title: 'Xem trước toa hàng', sub: `${esc(o.partner?.name || '')} · ${esc(o.period)}`, wide: true, submit: 'Xuất toa',
      body: `<div class="toa-cong"><label class="check"><input type="checkbox" data-ma ${coMa ? 'checked' : ''}> Có mã hàng</label><button type="button" class="btn sm" data-to aria-pressed="false">Phóng to</button></div>
        <div class="toa-khung"></div>
        <div class="toa-chon" hidden><p><b>Xuất toa này?</b> <span></span></p><div class="toa-cach" role="group" aria-label="Số trang" hidden><button type="button" class="btn" data-c="mot">Dồn 1 trang</button><button type="button" class="btn" data-c="nhieu"></button></div><div><button type="button" class="btn primary" data-x="hinh">Hình</button><button type="button" class="btn" data-x="pdf">PDF</button>${D.isMgr() ? '<button type="button" class="btn" data-x="excel">Excel</button>' : ''}</div></div>`,
      onOpen: f => {
        const kh = $('.toa-khung', f), nutTo = $('[data-to]', f), chon = $('.toa-chon', f);
        const in1 = document.createElement('button'); in1.type = 'button'; in1.className = 'btn'; in1.textContent = 'In'; in1.onclick = () => g.in();
        $('.foot button[type=submit]', f).before(in1);
        const co = () => { const t = $('.toa-to', kh); if (!t) return; const to = nutTo.getAttribute('aria-pressed') === 'true', z = to ? 1 : Math.min(1, (kh.clientWidth - 2) / t.offsetWidth);
          t.style.transform = `scale(${z})`; $('.toa-vua', kh).style.cssText = `width:${t.offsetWidth * z}px;height:${t.offsetHeight * z}px`; };
        const ve = () => {
          const html = D.toaHtml(o, coMa), k = D.khoToa(html, cach), nhieu = k.chon ? D.khoToa(html, 'nhieu').trang : 1;
          kh.innerHTML = `<div class="toa-vua"><div class="toa-to kho-in${k.gon ? ' gon' : ''}" style="width:${k.giay}px;min-height:${k.giayCao}px;padding:${k.lePx}px"><div class="pr">${html}</div>${k.cat.map((y, i) => `<div class="toa-ngat" style="top:${k.lePx + y}px"><span>Trang ${i + 2}</span></div>`).join('')}</div></div>`;
          $('.toa-chon span', f).textContent = `Khổ A5 ngang, ${k.trang} trang.${k.chon ? k.trang === 1 ? ' Chữ sẽ nhỏ hơn bình thường.' : ' Chữ cỡ bình thường.' : ''}`;
          const oc = $('.toa-cach', f); oc.hidden = !k.chon; $('[data-c="nhieu"]', oc).textContent = `Tách ${nhieu} trang`; $$('[data-c]', oc).forEach(b => b.setAttribute('aria-pressed', String((b.dataset.c === 'mot') === (k.trang === 1))));
          g = D.goiPdf(html, ten, cach); gapPhieuKy(f); co(); setTimeout(g.san, 350);
        };
        $('[data-ma]', f).onchange = e => { coMa = e.target.checked; try { localStorage.setItem(MA, coMa ? '1' : '0'); } catch (_) { /* bỏ qua */ } ve(); };
        const doiTo = () => { const to = nutTo.getAttribute('aria-pressed') !== 'true'; nutTo.setAttribute('aria-pressed', to); nutTo.textContent = to ? 'Thu nhỏ' : 'Phóng to'; co(); };
        nutTo.onclick = doiTo;
        chon.onclick = async e => { const c = e.target.closest('[data-c]')?.dataset.c; if (c) { cach = c; return ve(); } const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; if (x === 'excel') { try { await toaExcel(o, ten); } catch (er) { D.toast(er.message || 'Chưa xuất được Excel', 'bad'); } } else if (x === 'pdf') await g.xuat(); else await g.hinh(); };
        const doiCo = () => (kh.isConnected ? co() : window.removeEventListener('resize', doiCo)); window.addEventListener('resize', doiCo);
        ve();
      },
      onSubmit: async f => { const c = $('.toa-chon', f); c.hidden = !c.hidden; if (!c.hidden) c.scrollIntoView({ block: 'nearest' }); return false; } });
  };
  D.printOrderToa = (order, pdf = false) => {
    const customer = S.customers.find(x => x.id === order.partner_id) || {};
    const paid = D.calc.docPaid('order', order.id);
    const toa = {
      partner: { ...customer, don_vi: order.don_vi || customer.don_vi, name: order.partner_name || customer.name, phone: order.phone || customer.phone || customer.contact_phone, address: order.address || fullAddr(customer), ship_address: order.address || customer.ship_address },
      period: `Ngày ${fmtDate(order.order_date)}`, open: 0, docs: [order], paid, close: Number(order.total) - paid, single: true
    };
    toa.ten = cleanName('Toa hang', order.code, order.partner_name);
    if (pdf) return D.toaPreview(toa);
    D.goiPdf(D.toaHtml(toa), toa.ten).in();
  };
  D.ledgerPreview = o => preview('Xem trước bản đối chiếu công nợ', 'Doi chieu cong no', o, D.ledgerHtml(o));

  // ---- Phiếu nhập / xuất / chuyển kho ----
  D.printPicking = p => {
    const title = p.type === 'nhap' ? 'PHIẾU NHẬP KHO' : p.type === 'xuat' ? 'PHIẾU XUẤT KHO' : 'PHIẾU CHUYỂN KHO';
    const items = p.items || [];
    const loc = id => (S.locations || []).find(l => l.id === id)?.name || '';
    D.printHtml(`${head()}
      <div class="pr-top">${party(p.type === 'nhap' ? 'Giao bởi' : 'Giao cho', p.partner_name || '', [p.address])}
        <div class="pr-doc"><h1>${title}</h1><b>${esc(p.code)}</b>${D.barcodeSvg?.(p.code, { height: 24, width: 156 }) || ''}</div></div>
      ${info([['Ngày', fmtDate(p.pick_date)], ['Chứng từ gốc', p.src_code], ['Lý do', D.REASON[p.reason]?.label], ['Kho', loc(p.location_id)], ['Kho đến', loc(p.dest_location_id)], ['Trạng thái', D.PICK[p.status]?.label]])}
      <table class="pr-tbl"><thead><tr><th class="c">STT</th><th>Mã hàng</th><th>Tên hàng</th><th class="c">ĐVT</th><th class="r">Số lượng</th><th class="r">Thực ${p.type === 'nhap' ? 'nhập' : 'xuất'}</th><th>Ghi chú</th></tr></thead>
        <tbody>${items.map((i, k) => `<tr><td class="c">${k + 1}</td><td>${esc(skuOf(i.product_id))}</td><td>${esc(i.product_name)}</td><td class="c">${esc(i.unit || S.products.find(x => x.id === i.product_id)?.unit || '')}</td><td class="r">${num(i.qty)}</td><td></td><td>${esc(i.lot || '')}</td></tr>`).join('')}
        <tr class="sum"><td colspan="4" class="r">Tổng số lượng</td><td class="r">${num(items.reduce((s, i) => s + Number(i.qty), 0))}</td><td></td><td></td></tr></tbody></table>
      ${p.note ? `<div class="pr-note"><b>Ghi chú</b><p>${esc(p.note)}</p></div>` : ''}
      ${signs(['Người lập phiếu', p.type === 'nhap' ? 'Người giao hàng' : 'Người nhận hàng', 'Thủ kho'])}${foot()}`, cleanName(p.code || title, p.partner_name));
  };

  // ---- Phiếu thu / phiếu chi ----
  D.printPayment = p => {
    const thu = p.direction === 'thu';
    const doc = p.order_id ? S.orders.find(o => o.id === p.order_id) : p.purchase_id ? S.purchases.find(o => o.id === p.purchase_id) : null;
    const partner = p.customer_id ? S.customers.find(x => x.id === p.customer_id) : p.supplier_id ? S.suppliers.find(x => x.id === p.supplier_id) : null;
    D.printHtml(`${head()}
      <div class="pr-top">${party(thu ? 'Người nộp tiền' : 'Người nhận tiền', p.partner_name || '', [partner?.address, partner?.phone && 'Điện thoại: ' + partner.phone])}
        <div class="pr-doc"><h1>${thu ? 'PHIẾU THU' : 'PHIẾU CHI'}</h1><b>${esc(p.code)}</b>${D.barcodeSvg?.(p.code, { height: 24, width: 156 }) || ''}</div></div>
      ${info([['Ngày', fmtDate(p.pay_date)], ['Hình thức', D.METHOD[p.method]], ['Lý do', D.CAT[p.direction]?.[p.category]], ['Chứng từ', doc?.code]])}
      <div class="pr-amount"><span>Số tiền</span><b>${money(p.amount)}</b></div>
      <p class="pr-words">Bằng chữ: <i>${esc(D.moneyWords(p.amount))}</i></p>
      ${p.note ? `<div class="pr-note"><b>Diễn giải</b><p>${esc(p.note)}</p></div>` : ''}
      ${signs(thu ? ['Người nộp tiền', 'Người lập phiếu', 'Thủ quỹ'] : ['Người nhận tiền', 'Người lập phiếu', 'Thủ quỹ'])}${foot()}`, cleanName(p.code || (thu ? 'Phieu thu' : 'Phieu chi'), p.partner_name));
  };

  // ---- Đề nghị xuất hoá đơn (8.4) ----
  D.printInvoiceRequest = r => {
    const o = S.orders.find(x => x.id === r.order_id), pk = S.pickings.find(x => x.id === r.picking_id);
    const L = r.lines || [];
    D.printHtml(`${head()}
      <div class="pr-top">${party('Người mua', r.partner_name, [r.tax_code && 'Mã số thuế: ' + r.tax_code, r.address])}
        <div class="pr-doc"><h1>ĐỀ NGHỊ XUẤT HOÁ ĐƠN</h1><b>${esc(r.code)}</b>${D.barcodeSvg?.(r.code, { height: 24, width: 156 }) || ''}</div></div>
      ${info([['Ngày đề nghị', fmtDate(String(r.requested_at || '').slice(0, 10))], ['Đơn hàng', o?.code], ['Lần giao', pk?.code], ['Người đề nghị', D.nameOf(r.requested_by)], ['Số hoá đơn', [r.inv_series, r.inv_no].filter(Boolean).join(' ')]])}
      <table class="pr-tbl"><thead><tr><th class="c">STT</th><th>Mã hàng</th><th>Tên hàng hoá, dịch vụ</th><th class="c">ĐVT</th><th class="r">Số lượng</th><th class="r">Đơn giá</th><th class="r">Thành tiền</th><th class="r">Thuế suất</th><th class="r">Tiền thuế</th></tr></thead>
        <tbody>${L.map((l, k) => `<tr><td class="c">${k + 1}</td><td>${esc(skuOf(l.product_id))}</td><td>${esc(l.product_name)}</td><td class="c">${esc(l.unit || '')}</td><td class="r">${num(l.qty)}</td><td class="r">${money(l.price)}</td><td class="r">${money(l.amount)}</td><td class="r">${num(l.vat_rate)}%</td><td class="r">${money(l.vat)}</td></tr>`).join('')}
        <tr class="sum"><td colspan="6" class="r">Cộng tiền hàng</td><td class="r">${money(r.amount_untaxed)}</td><td></td><td class="r">${money(r.vat_amount)}</td></tr>
        <tr class="sum"><td colspan="6" class="r">Tổng cộng thanh toán</td><td class="r" colspan="3"><b>${money(r.total)}</b></td></tr></tbody></table>
      <p class="pr-words">Bằng chữ: <i>${esc(D.moneyWords(r.total))}</i></p>
      ${r.note ? `<div class="pr-note"><b>Ghi chú</b><p>${esc(r.note)}</p></div>` : ''}
      ${signs(['Người đề nghị', 'Kế toán'])}${foot()}`, cleanName(r.code || 'De nghi xuat hoa don', r.partner_name));
  };
})();
