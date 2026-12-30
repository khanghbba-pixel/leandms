// Bản in chứng từ (bố cục theo báo cáo in của Odoo: đầu trang công ty, khối đối tác, dãy thông tin, bảng dòng hàng, khối tổng, ghi chú, chữ ký)
// và in trang báo cáo đang mở. Không mở cửa sổ mới: dựng vào #print-root rồi gọi hộp thoại in của trình duyệt (in giấy hoặc lưu PDF).
(() => {
  'use strict';
  const D = window.DMS;
  const { esc, money, num, fmtDate, S } = D;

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
  D.printHtml = (html, name) => {
    document.getElementById('print-root')?.remove();
    const root = document.createElement('div'); root.id = 'print-root'; root.innerHTML = `<div class="pr">${html}</div>`;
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
  const preview = (title, kind, o, html) => D.sheet({ title, sub: `${esc(o.partner?.name || '')} · ${esc(o.period)}`, wide: true, submit: 'Xuất PDF',
    body: `<div class="pr-paper"><div class="pr">${html}</div></div><p class="small muted">Xuất PDF: trên máy tính chọn "Lưu dưới dạng PDF"; trên iPhone bấm nút Chia sẻ rồi chọn Lưu vào Tệp hoặc gửi Zalo. In: chọn máy in như thường.</p>`,
    onOpen: f => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'In';
      b.onclick = () => { f.closest('#modal').innerHTML = ''; D.printHtml(html, pdfName(kind, o)); };
      f.querySelector('.foot button[type=submit]').before(b); gapPhieuKy(f); },
    onSubmit: () => { D.toast('Chế độ Xuất PDF: chọn "Lưu dưới dạng PDF" hoặc Chia sẻ › Lưu vào Tệp'); D.printHtml(html, pdfName(kind, o)); return true; } });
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

  // Bản 1.1.12 (GY-1226-023): Toa hàng: mọi đơn bán trong kỳ (chọn 1 ngày là toa hàng ngày), mỗi đơn kê từng dòng hàng,
  // cuối toa: tiền hàng trong kỳ, nợ cũ trước kỳ, đã thu trong kỳ, còn phải thu. o: { partner, period, open, docs: [đơn], paid, close }
  D.toaHtml = o => {
    const p = partnerOf(o.partner);
    // Bản 1.1.78 (GY_1226_734): hồ sơ khách thiếu ô nào thì lấy từ đơn gần nhất của khách
    const donGan = [...(o.docs || []), ...(S.orders || []).filter(d => p.id && d.partner_id === p.id && d.status !== 'huy')].sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)));
    const lay = k => donGan.find(d => String(d[k] || '').trim())?.[k] || '';
    const pAddr = fullAddr(p) && (p.address || p.bill_address) ? fullAddr(p) : lay('address') || fullAddr(p), pPhone = p.phone || p.contact_phone || p.ship_phone || lay('phone');
    const tot = (k, v, cls = '') => `<div class="${cls}"><span>${esc(k)}</span><b>${money(v)}</b></div>`;
    const goods = o.docs.reduce((s, d) => s + Number(d.total), 0);
    // 1.1.18 (GY-1226-034): NVBH không ghi trong từng đơn của toa, gom 1 dòng. 1.1.22 (GY-1226-039): đổi thành "Phụ trách", chữ nhỏ mờ; tiêu đề TOA HÀNG canh giữa
    const shipTo = p.chanh_name ? `Qua chành ${p.chanh_name}${p.chanh_address ? ' · ' + p.chanh_address : ''}` : (p.ship_address || p.address || '');
    let n = 0;
    const body = o.docs.map(d => {
      const its = (d.items || []).slice().sort((a, b) => (a.line_no || 0) - (b.line_no || 0));
      const extra = [Number(d.discount) ? ['Chiết khấu đơn', -Number(d.discount)] : null, Number(d.shipping_fee) ? ['Phí vận chuyển', Number(d.shipping_fee)] : null, Number(d.vat_amount) ? ['Thuế GTGT', Number(d.vat_amount)] : null].filter(Boolean);
      return `<tr class="pr-sumrow"><td colspan="2" class="pr-cs"></td><td colspan="4"><b>${esc(d.code)}</b> · ${fmtDate(d.order_date)}<span class="pr-ky" data-ky="${Number(d.id) || 0}"></span></td><td class="r"><b>${num(d.total)}</b></td></tr>`
        + its.map(i => `<tr><td class="c">${++n}</td><td>${esc(skuOf(i.product_id))}</td><td><span class="pr-pname">${esc(i.product_name)}</span>${i.note ? `<small class="pr-dn">${esc(i.note)}</small>` : ''}</td><td class="c">${esc(i.unit || '')}</td><td class="r">${num(i.qty)}</td><td class="r">${num(Math.round(D.lineAmt(i) / (Number(i.qty) || 1)))}</td><td class="r">${num(D.lineAmt(i))}</td></tr>`).join('')
        + extra.map(([k, v]) => `<tr class="pr-x"><td colspan="2" class="pr-cs"></td><td colspan="4">${esc(k)}</td><td class="r">${num(v)}</td></tr>`).join('');
    }).join('');
    // Bản 1.1.86 (GY_1226_865): 2 mẫu toa theo công ty của khách (TK, TPT). Máy chủ chưa có cột đơn vị thì giữ mẫu cũ
    const dv = D.coDonVi?.() ? D.dvOf({ don_vi: p.don_vi || o.docs?.[0]?.don_vi }) : '';
    const mau = D.DON_VI?.[dv] ? dv : '';
    return `<div class="pr-toa-wrap"${mau ? ` data-dv="${mau}"` : ''}>${mau ? toaHead(mau, o.period) : `<div class="pr-head-nologo"><b>${esc(D.company().name || '')}</b></div>
      <div class="pr-toa-h pr-toa-h-center"><h1>TOA HÀNG</h1><b>${esc(o.period)}</b></div>`}
      <div class="pr-top"><div class="pr-party"><span class="pr-khach">Khách hàng: <b>${esc(p.name || '')}</b></span><span>Địa chỉ: ${esc(pAddr || '............')}</span><span>SĐT liên hệ: ${esc(pPhone || '............')}</span><span>Đại diện: ${esc(p.contact_name || p.ship_contact || p.bill_name || '............')}</span>${mau ? `<span class="pr-kho">${mau}</span>` : ''}</div></div>
      ${shipTo ? `<p class="pr-pt">Điểm giao, nhận hàng: ${esc(shipTo)}</p>` : ''}
      <table class="pr-tbl pr-toa"><thead><tr><th class="c">STT</th><th>Mã hàng</th><th>Tên hàng</th><th class="c">ĐVT</th><th class="r">SL</th><th class="r">Giá cuối</th><th class="r">Thành tiền</th></tr></thead>
        <tbody>${body || '<tr><td colspan="7">Không có đơn bán trong kỳ.</td></tr>'}</tbody></table>
      <div class="pr-bot pr-toa-bot">
        <div class="pr-tot">${tot('Tiền hàng trong kỳ', goods)}${tot('Nợ cũ trước kỳ', o.open)}${tot('Cộng', goods + o.open)}${o.paid ? tot('Đã thu trong kỳ', -o.paid) : ''}${tot(o.close >= 0 ? 'Tổng nợ' : 'Dư', Math.abs(o.close), o.close >= 0 ? 'sum red' : 'sum')}</div></div>
      <p class="pr-words">Bằng chữ: <i>${esc(D.moneyWords(Math.abs(o.close)))}</i></p>
      ${signs(['Khách hàng', 'Người lập'])}<div class="pr-pg"></div></div>`;
  };
  D.toaPreview = o => preview('Xem trước toa hàng', 'Toa hang', o, D.toaHtml(o));
  D.printOrderToa = (order, pdf = false) => {
    const customer = S.customers.find(x => x.id === order.partner_id) || {};
    const paid = D.calc.docPaid('order', order.id);
    const toa = {
      partner: { ...customer, don_vi: order.don_vi || customer.don_vi, name: order.partner_name || customer.name, phone: order.phone || customer.phone || customer.contact_phone, address: order.address || fullAddr(customer), ship_address: order.address || customer.ship_address },
      period: `Ngày ${fmtDate(order.order_date)}`, open: 0, docs: [order], paid, close: Number(order.total) - paid, single: true
    };
    const html = D.toaHtml(toa);
    const name = cleanName('Toa hang', order.code, order.partner_name);
    if (pdf) D.toast('Chọn “Lưu dưới dạng PDF” hoặc Chia sẻ › Lưu vào Tệp');
    D.printHtml(html, name);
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
