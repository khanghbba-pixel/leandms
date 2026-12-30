// Bản 9.1: các tab mới của trang khách hàng: Thị trường, Hình ảnh, Timeline, Hoạt động; ô KPI tốc độ thanh toán.
// Gắn từ v-partners.js: tabs = [...tabs, ...D.c360Tabs(c)]; renderTab: if (D.c360Render(k, el, c)) return;
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S } = D;
  const fmtDT = x => (x ? D.fmtDT(x) : '');
  const mgr = () => D.isMgr();
  const mine = r => mgr() || r.created_by === S.me?.id;
  // Bản 1.1.8 (GY-1226-014): thêm kỳ 'lần' (mỗi lần nhập hàng) và 'ngày' (cần SQL 20). Kỳ 'lần' không quy được ra tháng nên không cộng vào sản lượng ước.
  const PERIOD = { lan: 'lần', ngay: 'ngày', tuan: 'tuần', thang: 'tháng', quy: 'quý', nam: 'năm' };
  const PER_MONTH = { ngay: 30, tuan: 52 / 12, thang: 1, quy: 1 / 3, nam: 1 / 12 };
  D.PHOTO_KIND = { mat_tien: 'Mặt tiền', ke_hang: 'Kệ hàng', trung_bay: 'Trưng bày', kho: 'Kho', san_pham_doi_thu: 'Sản phẩm đối thủ', khac: 'Khác', checkin: 'Check-in' };
  const qtyTxt = x => String(Number(x)).replace('.', ',');
  const nccTxt = s => (/^(ncc\b|nhà cung cấp)/i.test(s) ? s : 'NCC ' + s);

  const markets = c => (S.customer_markets || []).filter(m => m.customer_id === c.id).sort((a, b) => String(b.seen_date).localeCompare(String(a.seen_date)) || b.id - a.id);
  const photos = c => [
    ...(S.customer_photos || []).filter(p => p.customer_id === c.id).map(p => ({ id: p.id, src: p.photo, kind: p.kind || 'khac', at: p.taken_at || p.created_at, by: p.created_by, note: p.note || '', row: p })),
    ...(S.sales_visits || []).filter(x => x.customer_id === c.id && x.photo).map(x => ({ id: 'v' + x.id, src: x.photo, kind: 'checkin', at: x.check_in_at || x.visit_date, by: x.profile_id, note: [D.VISIT_RESULT?.[x.result], x.note].filter(Boolean).join(' · '), visit: x }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));

  D.c360Tabs = c => {
    const nm = markets(c).length, np = photos(c).length;
    const na = (S.activities || []).filter(a => a.model === 'customer' && a.res_id === c.id).length;
    return [['market', `Thị trường${nm ? ` <span class="c">${nm}</span>` : ''}`], ['photos', `Hình ảnh${np ? ` <span class="c">${np}</span>` : ''}`], ['timeline', 'Timeline'], ['acts', `Hoạt động${na ? ` <span class="c">${na}</span>` : ''}`]];
  };

  D.c360Render = (key, el, c) => {
    if (key === 'market') { marketTab(el, c); return true; }
    if (key === 'photos') { photoTab(el, c); return true; }
    if (key === 'timeline') { timelineTab(el, c); return true; }
    if (key === 'acts') { D.activityTab(el, 'customer', c.id, c.name); return true; }
    return false;
  };

  // Ô KPI "Tốc độ thanh toán" cho Tổng quan 360
  D.c360PayKpi = c => {
    const s = D.payStats ? D.payStats(c.id) : null;
    if (!s || !s.n) return '<div><span class="k">Tốc độ thanh toán</span><b class="muted">Chưa có đơn trả đủ</b><small>tính khi khách trả đủ ít nhất 1 đơn</small></div>';
    const late = s.limit != null && s.avg > s.limit;
    return `<div><span class="k">Tốc độ thanh toán</span><b class="${late ? 'owe' : ''}">TB ${num(s.avg)} ngày trả đủ</b><small>${s.onTime != null ? `${Math.round(s.onTime * 100)}% đúng hạn ${num(s.limit)} ngày · ` : ''}${num(s.n)} đơn</small></div>`;
  };

  // ================= Thị trường =================
  // Bản 9.6 (góp ý anh Thái): 1 lần ghi nhận = 1 NCC + danh sách sản phẩm chủ lực theo thứ tự, mỗi dòng có giá net đang mua và sản lượng.
  // Lưu mỗi sản phẩm 1 dòng customer_markets; các dòng cùng khách, NCC, ngày, người ghi là 1 lần ghi nhận (không cần đổi bảng). Bỏ Brand khỏi màn hình.
  const gkey = m => [m.supplier_name || '', m.seen_date || '', m.created_by || ''].join('|');
  const groupsOf = rows => {
    const g = new Map();
    rows.forEach(m => { const k = gkey(m); if (!g.has(k)) g.set(k, []); g.get(k).push(m); });
    return [...g.values()].map(list => list.sort((x, y) => x.id - y.id));
  };
  const qtyCell = m => (m.qty != null && m.qty !== '' ? `${qtyTxt(m.qty)} ${m.unit || ''}/${PERIOD[m.period] || 'tháng'}`.replace(' /', '/') : '');
  // Bản 1.1.86 (GY_1226_868): mỗi NCC một thẻ màu riêng, gộp luôn sản phẩm chủ lực; bấm một lần ghi để mở sửa
  const NCC_MAU = ['var(--accent)', 'var(--good)', 'var(--orange)', 'var(--indigo)', 'var(--series-3)'];
  const noteLine = (note, tag) => (String(note || '').match(new RegExp('(?:^|\\n)' + tag + ':\\s*([^\\n]+)'))?.[1] || '').trim();
  const lanGhi = list => {
    const h = list[0], prods = list.filter(m => m.product_name || m.price != null || m.qty != null);
    const extra = [['ct', 'CT khác', noteLine(h.note, 'CT khác')], ['kh', 'Kế hoạch', noteLine(h.note, 'Kế hoạch')], ['gc', 'Ghi chú', String(h.note || '').replace(/(?:^|\n)(?:Kế hoạch|CT khác):\s*[^\n]+/g, '').trim()]].filter(x => x[2]);
    return `<div class="mk-lan" data-mk="${h.id}" tabindex="0" role="button" aria-label="Mở ghi nhận ${esc(h.supplier_name || h.product_name || '')} ngày ${fmtDate(h.seen_date)}">
      ${prods.length ? `<ol class="mk-sp">${prods.map(m => `<li><span class="mk-ten">${esc(m.product_name || 'Chưa ghi tên sản phẩm')}</span><span class="mk-so">${m.price != null && m.price !== '' ? `<b>${money(m.price)}</b>` : '<span class="muted">chưa có giá</span>'}${qtyCell(m) ? `<small>${esc(qtyCell(m))}</small>` : ''}</span></li>`).join('')}</ol>` : '<p class="muted small">Chưa ghi sản phẩm.</p>'}
      ${extra.map(([k, t, x]) => `<p class="mk-gc mk-${k}"><b>${t}:</b> ${esc(x)}</p>`).join('')}
      <span class="mk-ai"><span>${fmtDate(h.seen_date)} · ${esc(D.nameOf(h.created_by))}</span><span class="mk-open" aria-hidden="true">Mở ›</span></span></div>`;
  };
  function supCard(name, lans, est, i) {
    const last = k => lans.map(g => g[0][k]).find(x => x != null && x !== '');
    const pct = last('share_pct'), pay = last('pay_days');
    const byUnit = {}; let val = 0;
    est.forEach(m => { const q = Number(m.qty) * (PER_MONTH[m.period] || 1), u = m.unit || ''; byUnit[u] = (byUnit[u] || 0) + q; if (m.price != null && m.price !== '') val += q * Number(m.price); });
    // Chỉ ghi sản lượng khi các sản phẩm cùng đơn vị tính, khác đơn vị thì cộng lại không có nghĩa
    const units = Object.entries(byUnit), sl = units.length === 1 ? `${qtyTxt(Math.round(units[0][1] * 10) / 10)}${units[0][0] ? ' ' + units[0][0] : ''}` : '';
    const chips = [pay != null ? `Thanh toán ${num(pay)} ngày` : '', sl ? `Ước ${sl} mỗi tháng` : '', val ? `Khoảng ${money(Math.round(val))} mỗi tháng` : ''].filter(Boolean);
    return `<article class="mk-ncc" style="--c:${NCC_MAU[i % NCC_MAU.length]}">
      <header><h4>${esc(name ? nccTxt(name) : 'Chưa ghi NCC')}</h4><span class="mk-pct">${pct != null ? `Chiếm ${num(pct)}%` : 'Chưa ghi %'}</span></header>
      ${pct != null ? `<div class="mk-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%"></i></div>` : ''}
      ${chips.length ? `<div class="mk-chips">${chips.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
      ${lanGhi(lans[0])}
      ${lans.length > 1 ? `<details class="mk-cu"><summary>Các lần ghi trước (${num(lans.length - 1)})</summary>${lans.slice(1).map(lanGhi).join('')}</details>` : ''}
    </article>`;
  }

  // GY_1226_983, 1018: việc làm tiếp chỉ suy từ thông tin nhà cung cấp đã ghi và giá niêm yết của mình, không bịa số
  function goiYThiTruong(latest, supList, rows) {
    const gia = m => m.price != null && m.price !== '';
    const luong = m => Number(m.qty || 0) * (PER_MONTH[m.period || 'thang'] || 1);
    const sp = Object.values(latest).filter(m => m.product_name).sort((a, b) => luong(b) * Number(b.price || 0) - luong(a) * Number(a.price || 0));
    const chu = sp[0], [ncc, pct] = supList[0] || [];
    const pay = rows.map(r => r.pay_days).find(x => x != null && x !== '');
    const dong = ten => rows.map(r => (r.note || '').match(new RegExp('(?:^|\\n)' + ten + ':\\s*([^\\n]+)'))?.[1]).find(Boolean);
    const kh = dong('Kế hoạch'), ct = dong('CT khác');
    const moiNhat = rows.map(r => String(r.seen_date || '')).sort().pop();
    const cu = moiNhat && (Date.parse(D.today()) - Date.parse(moiNhat)) / 864e5 > 30;
    const soGia = sp.filter(gia).slice(0, 2).map(m => {
      const p = D.maCuaMinh?.(m.product_name), khach = Number(m.price);
      if (!p || !(Number(p.price) > 0)) return `Chào mã tương đương ${m.product_name}, kèm bảng so sánh. Khách đang mua ${money(khach)}.`;
      const l = khach - Number(p.price);
      return l > 0 ? `Chào ${p.name} trước: giá niêm yết thấp hơn giá khách đang mua ${money(l)}.`
        : l < 0 ? `Nêu bảo hành, giao hàng khi chào ${p.name}, hoặc xin quản lý mức giá: mình cao hơn ${money(-l)}.`
          : `Chào ${p.name} bằng giao hàng và bảo hành: giá ngang giá khách đang mua.`;
    });
    const viec = [
      kh ? `Làm theo kế hoạch đã ghi: ${kh}` : '',
      ...soGia,
      ncc && pct >= 50 ? `Xin khách đặt thử 1 đơn nhỏ: ${nccTxt(ncc)} đang chiếm ${num(pct)}%.` : '',
      supList.filter(x => x[0]).length > 1 ? `Chào gom vài mã về một mối: khách đang lấy hàng ${num(supList.filter(x => x[0]).length)} nơi.` : '',
      chu && chu.qty ? `Báo giá theo lượng cả tháng: khách dùng khoảng ${qtyTxt(Math.round(luong(chu) * 10) / 10)}${chu.unit ? ' ' + chu.unit : ''} ${chu.product_name}.` : '',
      pay ? `Hỏi quản lý mức nợ mình chào được: NCC đang cho khách nợ ${num(pay)} ngày.` : '',
      ct ? `Mang chương trình của mình theo để so với "${ct}" khách đang hưởng.` : '',
      !chu ? 'Ghi thêm mã bán chạy và giá net để có gợi ý chào hàng.' : !gia(chu) ? `Lần ghé tới hỏi giá net của ${chu.product_name}.` : !chu.qty ? `Lần ghé tới hỏi số lượng ${chu.product_name} mỗi tháng.` : '',
      cu ? 'Ghi nhận đã quá 30 ngày: ghé lại cập nhật giá.' : ''
    ];
    return viec.filter(Boolean).slice(0, 5);
  }

  function marketTab(el, c) {
    const rows = markets(c);
    const sup = {};
    rows.forEach(m => { if (m.supplier_name) sup[m.supplier_name] = Math.max(sup[m.supplier_name] || 0, Number(m.share_pct) || 0); });
    // Sản lượng ước theo tháng: mỗi sản phẩm lấy ghi nhận mới nhất, quy về tháng
    const latest = {};
    rows.forEach(m => { const k = [m.supplier_name, m.product_name].join('|').toLowerCase(); if (!latest[k]) latest[k] = m; });
    const est = Object.values(latest).filter(m => m.qty != null && m.qty !== '' && PER_MONTH[m.period || 'thang']);
    const byUnit = {}; let val = 0, totalQty = 0;
    est.forEach(m => { const q = Number(m.qty) * (PER_MONTH[m.period] || 1); totalQty += q; const u = m.unit || 'đv'; byUnit[u] = (byUnit[u] || 0) + q; if (m.price != null && m.price !== '') val += q * Number(m.price); });
    const supList = Object.entries(sup).sort((a, b) => b[1] - a[1]);
    if (rows.some(m => !m.supplier_name)) supList.push(['', 0]);
    const topProds = Object.values(latest).map(m => ({ name: m.product_name, v: (Number(m.qty || 0) * (PER_MONTH[m.period || 'thang'] || 1)) * Number(m.price || 0) })).filter(x => x.name).sort((a, b) => b.v - a.v).slice(0, 4);
    const goiY = goiYThiTruong(latest, supList, rows);
    const groups = groupsOf(rows);
    el.innerHTML = `<div class="mk-head"><div><h2>Thị trường của khách</h2><p class="small">Khách đang lấy hàng của NCC nào, sản phẩm nào bán chạy, giá net bao nhiêu. Sales ghi khi đi thị trường.</p></div>
        <div class="acts">${rows.length ? '<button type="button" class="btn" data-mkxls>Xuất Excel</button>' : ''}<button type="button" class="btn primary" data-mknew>Ghi mới</button></div></div>
      ${rows.length ? `<section class="mk-ds" aria-label="Nhà cung cấp và sản phẩm chủ lực"><h3>Nhà cung cấp và sản phẩm chủ lực</h3>
      ${totalQty ? `<div class="mk-uoc"><div><span>Sản lượng ước mỗi tháng</span><b class="num">${qtyTxt(Math.round(totalQty * 10) / 10)}</b></div>${val ? `<div><span>Giá trị ước mỗi tháng</span><b class="num">${money(Math.round(val))}</b></div>` : ''}</div>` : ''}
      <div class="mk-goiy"><span>Việc cần làm tiếp (gợi ý)</span><ol>${goiY.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="mk-cards">${supList.map(([name], i) => supCard(name, groups.filter(g => (g[0].supplier_name || '') === name), est.filter(m => (m.supplier_name || '') === name), i)).join('')}</div></section>`
        : `<div class="mk-empty">${D.empty('Chưa có ghi nhận thị trường')}<p class="small muted">Ví dụ: khách lấy hàng của NCC Minh Phát, bán chạy máy khoan pin 20V khoảng 20 cái mỗi tháng, giá net 1.200.000 ₫.</p></div>`}`;
    $('[data-mknew]', el).onclick = () => marketSheet(c, null, () => marketTab(el, c));
    $('[data-mkxls]', el)?.addEventListener('click', () => {
      if (!window.XLSX) return D.toast('Chưa tải được thư viện Excel', 'bad');
      const ws = window.XLSX.utils.json_to_sheet(rows.map(r => ({ 'Nhà cung cấp': r.supplier_name, 'Sản phẩm': r.product_name, 'Giá net': r.price, 'Sản lượng': r.qty, 'Kỳ': PERIOD[r.period] || r.period, 'Tỉ trọng %': r.share_pct, 'Ngày ghi': r.seen_date, 'Ghi chú': r.note })));
      const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, 'ThiTruong');
      window.XLSX.writeFile(wb, `thi-truong-${c.code || c.id}.xlsx`);
    });
    $$('[data-mk]', el).forEach(b => {
      b.onclick = () => { const m = rows.find(x => x.id === Number(b.dataset.mk)); marketSheet(c, rows.filter(x => gkey(x) === gkey(m)).sort((x, y) => x.id - y.id), () => marketTab(el, c)); };
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
    });
  }

  // Việc gợi ý theo những gì vừa ghi ở phần 1 và 2, hiện làm chữ mờ trong ô Kế hoạch (GY_1226_826)
  function marketAction(form) {
    const supplier = form.supplier_name.value.trim();
    const payDays = form.pay_days.value.trim();
    const share = Number(form.share_pct.value.trim().replace(',', '.'));
    const products = $$('.mk-ln', form).map(row => ({
      name: $('[name=p]', row).value.trim(),
      price: D.parseMoney($('[name=g]', row).value),
      qty: Number($('[name=q]', row).value.trim().replace(',', '.')),
      period: PERIOD[$('[name=k]', row).value]
    })).filter(product => product.name);
    const item = products.find(product => product.price > 0 && product.qty > 0) || products[0];
    const steps = [];
    if (item) {
      const hasQty = Number.isFinite(item.qty) && item.qty > 0;
      const volume = hasQty && item.period ? ` ở mức ${qtyTxt(item.qty)} mỗi ${item.period}` : '';
      steps.push(item.price > 0
        ? `Đối chiếu giá chào ${item.name}${volume} với giá khách đang mua (${money(item.price)}).`
        : `Hỏi giá khách đang mua ${item.name}${volume} để chuẩn bị báo giá.`);
      if (!hasQty) steps.push('Hỏi số lượng khách thường nhập.');
    } else {
      steps.push(supplier ? `Hỏi khách đang lấy sản phẩm nào nhiều nhất từ ${nccTxt(supplier)}, số lượng và giá đang mua.` : 'Hỏi khách đang lấy hàng từ đâu và mặt hàng nào bán chạy để chọn sản phẩm chào.');
    }
    if (payDays && Number.isInteger(Number(payDays)) && Number(payDays) >= 0) {
      steps.push(Number(payDays) ? `Đối chiếu thời hạn thanh toán ${Number(payDays)} ngày trước khi chào.` : 'Xác nhận điều kiện thanh toán ngay.');
    }
    if (form.other_prog.value.trim()) steps.push('Hỏi điều kiện của chương trình khách đang hưởng để đối chiếu phương án chào.');
    if (supplier && share > 0 && share <= 100) steps.push(`Hỏi khách có thể nhập thử bao nhiêu khi ${nccTxt(supplier)} đang chiếm ${num(share)}% tại cửa hàng.`);
    if (!form.share_pct.value.trim() && supplier) steps.push(`Hỏi ${nccTxt(supplier)} đang chiếm bao nhiêu phần trăm hàng trong cửa hàng.`);
    steps.push('Hẹn ngày gặp lại và gửi báo giá.');
    return steps;
  }

  // list: các dòng của 1 lần ghi nhận (null = ghi mới)
  function marketSheet(c, list, after) {
    // Bản 1.1.16 (GY-1226-029): máy chủ chưa chạy SQL 20 thì ẩn kỳ "lần", "ngày" và khoá ô Số ngày thanh toán, khỏi bấm rồi mới báo lỗi
    if (D.cap20 === undefined && D.Store.hasCol) { D.Store.hasCol('customer_markets', 'pay_days').then(v => { D.cap20 = v; marketSheet(c, list, after); }).catch(() => { D.cap20 = true; marketSheet(c, list, after); }); return; }
    const per = D.cap20 === false ? Object.fromEntries(Object.entries(PERIOD).filter(([k]) => !['lan', 'ngay'].includes(k))) : PERIOD;
    const isNew = !list || !list.length, h = isNew ? null : list[0];
    const can = isNew || list.every(mine), dis = can ? '' : 'disabled';
    const all = S.customer_markets || [];
    const dl = (id, xs) => `<datalist id="${id}">${[...new Set(xs.filter(Boolean))].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
    // Mỗi sản phẩm có một hàng riêng cho giá, sản lượng và kỳ.
    const line = (m = {}) => `<div class="mk-ln" data-id="${m.id || ''}" data-u="${esc(m.unit || '')}">
        <div class="mk-l1"><input name="p" list="mk-pr" value="${esc(m.product_name || '')}" placeholder="vd Máy khoan pin 20V" aria-label="Sản phẩm chủ lực" ${dis}>${can ? '<button type="button" class="btn sm ghost mk-del" aria-label="Bỏ sản phẩm này">×</button>' : ''}</div>
        <div class="mk-l2">
          <label class="mk-f"><span>Giá net đang mua</span><input name="g" class="money" inputmode="numeric" value="${D.fmtMoneyInput(m.price ?? '')}" placeholder="vd 1.200.000" ${dis}></label>
          <label class="mk-f"><span>Sản lượng</span><input name="q" inputmode="decimal" value="${esc(m.qty != null ? qtyTxt(m.qty) : '')}" placeholder="vd 20" ${dis}></label>
          <label class="mk-f"><span>Mỗi</span><select name="k" ${dis}>${Object.entries(m.period && !per[m.period] ? { ...per, [m.period]: PERIOD[m.period] } : per).map(([k, t]) => `<option value="${k}" ${(m.period || 'thang') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        </div></div>`;
    const rawNote = h?.note || '', apMatch = rawNote.match(/(?:^|\n)Kế hoạch:\s*([^\n]+)/), ctMatch = rawNote.match(/(?:^|\n)CT khác:\s*([^\n]+)/);
    const initAction = apMatch ? apMatch[1].trim() : '';
    const initCt = ctMatch ? ctMatch[1].trim() : '';
    const initNote = rawNote.replace(/(?:^|\n)(?:Kế hoạch|CT khác):\s*[^\n]+/g, '').trim();
    D.sheet({
      title: isNew ? 'Ghi nhận thị trường' : 'Thị trường: ' + (h.supplier_name ? nccTxt(h.supplier_name) : 'chưa ghi NCC'),
      sub: isNew ? esc(c.name) : `${esc(D.nameOf(h.created_by))} ghi ${fmtDate(h.seen_date)}${can ? '' : '. Chỉ người ghi hoặc Quản lý sửa được.'}`,
      submit: can ? 'Lưu' : 'Đóng',
      wide: true,
      body: `<section class="mk-section form-grid" data-market-info aria-labelledby="mk-s1">
        <h3 id="mk-s1" class="mk-step mk-s1 wide">1. Nhà cung cấp</h3>
        <label class="field wide"><span>NCC khách đang lấy hàng</span><input name="supplier_name" list="mk-sup" value="${esc(h?.supplier_name || '')}" placeholder="Tên NCC, đối thủ hoặc mình" ${dis}>${dl('mk-sup', all.map(x => x.supplier_name))}</label>
        <label class="field"><span>Số ngày thanh toán</span><input name="pay_days" inputmode="numeric" value="${esc(h?.pay_days ?? '')}" placeholder="${D.cap20 === false ? 'Chờ cập nhật máy chủ' : 'vd 30'}" ${D.cap20 === false ? 'disabled' : dis}></label>
        <label class="field wide"><span>Chương trình khác (nếu có)</span><input name="other_prog" value="${esc(initCt)}" placeholder="vd 300tr/tháng tặng vé" ${dis}></label>
        </section>
        <section class="mk-section form-grid" data-market-info aria-labelledby="mk-s2">
        <h3 id="mk-s2" class="mk-step mk-s2 wide">2. Sản phẩm KD chủ lực</h3>
        <div class="field wide"><div class="mk-lines">${(isNew ? [{}] : list).map(line).join('')}</div>
          ${dl('mk-pr', [...all.map(x => x.product_name), ...(S.products || []).map(p => p.name)])}</div>
        <label class="field"><span>Tỉ trọng NCC này trong cửa hàng (%)</span><input name="share_pct" inputmode="decimal" value="${esc(h?.share_pct ?? '')}" placeholder="vd 40" ${dis}></label>
        ${can ? '<div class="field wide mk-actions-row"><button type="button" class="btn sm mk-add">+ Thêm sản phẩm</button><button type="button" class="btn sm mk-chup">Chụp hình / tải ảnh</button></div><div class="field wide"><div class="mk-anh"></div></div>' : ''}
        </section>
        <section class="mk-section form-grid" aria-labelledby="mk-s3">
        <h3 id="mk-s3" class="mk-step mk-s3 wide">3. Kế hoạch hành động (nếu có)</h3>
        <label class="field wide"><span>Kế hoạch tiếp theo</span><textarea name="action_plan" rows="3" placeholder="vd gửi báo giá, hẹn gặp tuần sau..." ${dis}>${esc(initAction)}</textarea></label>
        </section>
        <section class="mk-section form-grid" aria-labelledby="mk-s4">
        <h3 id="mk-s4" class="mk-step mk-s4 wide">4. Ngày và ghi chú</h3>
        <label class="field"><span>Ngày ghi nhận</span><input name="seen_date" type="date" value="${esc(h?.seen_date || D.today())}" ${dis}></label>
        <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" placeholder="vd khách sắp đổi NCC, đang chê giá, cần chương trình..." ${dis}>${esc(initNote)}</textarea></label>
        </section>`,
      onOpen: form => {
        D.vuaChu(form);
        D.moneyBlur?.(form);
        D.micAttach?.(form.note);
        if (!can) return;
        const plan = form.action_plan;
        const updateAction = () => {
          plan.placeholder = 'Gợi ý hành động SMART (cụ thể, đo được, có hạn):\n' + marketAction(form).map(x => '• ' + x).join('\n');
          if (plan.value) return;
          // Cao ô theo chữ gợi ý để đọc được hết: đo bằng cách đặt tạm vào ô rồi xoá
          plan.style.height = ''; plan.value = plan.placeholder;
          const h = plan.scrollHeight; plan.value = '';
          if (h) plan.style.height = h + 2 + 'px';
        };
        $$('[data-market-info]', form).forEach(section => {
          section.addEventListener('input', updateAction);
          section.addEventListener('change', updateAction);
        });
        // GY_1226_740: ảnh chụp lúc ghi nhận, lưu cùng ảnh cửa hàng của khách khi bấm Lưu
        const anh = $('.mk-anh', form);
        const veAnh = () => { anh.innerHTML = form._anh.map((u, i) => `<span><img src="${esc(u)}" alt="Ảnh ${i + 1}"><button type="button" data-bo="${i}" aria-label="Bỏ ảnh">×</button></span>`).join(''); };
        form._anh = [];
        anh.addEventListener('click', ev => { const b = ev.target.closest('[data-bo]'); if (b) { form._anh.splice(+b.dataset.bo, 1); veAnh(); } });
        $('.mk-chup', form).onclick = async () => {
          if (form._anh.length >= 6) return D.toast('Tối đa 6 ảnh mỗi lần ghi nhận', 'bad');
          try { form._anh.push(await D.pickImage(1600)); veAnh(); } catch (err) { if (!/Chưa chọn/.test(err.message)) D.toast(err.message, 'bad'); }
        };
        const tb = $('.mk-lines', form);
        const wire = r => {
          $('.mk-del', r).onclick = () => {
            if ($$('.mk-ln', tb).length > 1) r.remove();
            else $$('input', r).forEach(input => { input.value = ''; });
            updateAction();
          };
        };
        $$('.mk-ln', tb).forEach(wire);
        $('.mk-add', form).onclick = () => { tb.insertAdjacentHTML('beforeend', line()); const r = tb.lastElementChild; wire(r); D.moneyBlur?.(r); $('input', r).focus(); };
        updateAction();
      },
      danger: !isNew && can ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm('Xoá lần ghi nhận này?', `Xoá ${list.length} dòng sản phẩm. Không lấy lại được.`, 'Xoá'))) return false;
        const ok = await D.attempt(async () => { for (const m of list) await D.Store.deleteRow('customer_markets', m.id); }, 'Đã xoá');
        if (ok) { await D.refresh(true); after?.(); }
        return ok;
      } } : null,
      onSubmit: async form => {
        if (!can) return true;
        const n = x => { const s = String(x || '').trim().replace(',', '.'); return s === '' ? null : Number(s); };
        const ap = form.action_plan.value.trim().replace(/\s*\n\s*/g, ' '), ct = form.other_prog.value.trim(), nt = form.note.value.trim();
        const fullNote = [nt, ct ? `CT khác: ${ct}` : '', ap ? `Kế hoạch: ${ap}` : ''].filter(Boolean).join('\n');
        const head = { customer_id: c.id, supplier_name: form.supplier_name.value.trim(), brand_name: '', share_pct: n(form.share_pct.value), seen_date: form.seen_date.value || D.today(), note: fullNote };
        // Số ngày thanh toán (cột mới ở SQL 20): chỉ gửi khi có nhập hoặc trước đó đã có, để chưa chạy SQL 20 vẫn lưu được như cũ
        const pd = n(form.pay_days.value);
        if (pd != null || (h && h.pay_days != null)) head.pay_days = pd;
        const lines = $$('.mk-ln', form).map(r => ({ id: Number(r.dataset.id) || undefined, product_name: $('[name=p]', r).value.trim(), price: $('[name=g]', r).value.trim() ? D.parseMoney($('[name=g]', r).value) : null, qty: n($('[name=q]', r).value), unit: r.dataset.u || '', period: $('[name=k]', r).value }))
          .filter(l => l.product_name || l.price != null || l.qty != null);
        if (!head.supplier_name && !lines.some(l => l.product_name)) { D.toast('Ghi ít nhất NCC hoặc 1 sản phẩm', 'bad'); form.supplier_name.focus(); return false; }
        if ([head.share_pct, head.pay_days, ...lines.map(l => l.qty)].some(x => x != null && !Number.isFinite(x))) { D.toast('Sản lượng, tỉ trọng, số ngày thanh toán phải là số', 'bad'); return false; }
        if (head.pay_days != null && (head.pay_days < 0 || !Number.isInteger(head.pay_days))) { D.toast('Số ngày thanh toán là số ngày nguyên, từ 0', 'bad'); form.pay_days.focus(); return false; }
        if (head.share_pct != null && (head.share_pct < 0 || head.share_pct > 100)) { D.toast('Tỉ trọng từ 0 tới 100%', 'bad'); form.share_pct.focus(); return false; }
        const keep = new Set(lines.map(l => l.id).filter(Boolean));
        const ok = await D.attempt(async () => {
          // Dòng chưa có sản phẩm thì vẫn lưu NCC (1 dòng) để không mất ghi nhận
          const out = lines.length ? lines : [{ id: list?.[0]?.id, product_name: '', price: null, qty: null, unit: '', period: 'thang' }];
          if (!lines.length && out[0].id) keep.add(out[0].id);
          for (const l of out) await D.Store.saveRow('customer_markets', { ...head, ...l, id: l.id });
          for (const m of list || []) if (!keep.has(m.id)) await D.Store.deleteRow('customer_markets', m.id);
          while (form._anh?.length) {
            const url = await D.saveImage('customers', form._anh[0], 1200);
            await D.Store.saveRow('customer_photos', { customer_id: c.id, photo: url, kind: 'khac', note: ('Ghi nhận thị trường ' + head.supplier_name).trim(), taken_at: new Date().toISOString() });
            form._anh.shift();
          }
        }, isNew ? 'Đã ghi nhận' : 'Đã lưu');
        if (!ok) return false;
        await D.refresh(true); after?.();
        return true;
      }
    });
  }

  // ================= Hình ảnh =================
  function photoTab(el, c, kindSel) {
    const all = photos(c);
    const k = kindSel || el._pk || '';
    el._pk = k;
    const list = k ? all.filter(p => p.kind === k) : all;
    const kinds = Object.keys(D.PHOTO_KIND).filter(x => all.some(p => p.kind === x));
    let last = '';
    el.innerHTML = `<div class="mk-head"><div><h2>Hình ảnh cửa hàng</h2><p class="small">Ảnh Sales chụp và ảnh lúc check-in, mới nhất ở trên.</p></div>
        <button type="button" class="btn primary" data-phnew>${D.icon('image')} Chụp / tải ảnh</button></div>
      ${kinds.length > 1 ? `<div class="c3-chips ph-chips" role="group" aria-label="Lọc loại ảnh"><button type="button" class="chip" data-pk="" aria-pressed="${!k}">Tất cả ${num(all.length)}</button>${kinds.map(x => `<button type="button" class="chip" data-pk="${x}" aria-pressed="${k === x}">${esc(D.PHOTO_KIND[x])} ${num(all.filter(p => p.kind === x).length)}</button>`).join('')}</div>` : ''}
      ${list.length ? `<div class="ph-tl">${list.map((p, i) => {
        const day = String(p.at).slice(0, 10), head = day !== last ? `${last ? '</div>' : ''}<div class="tl-day"><span>${fmtDate(day)}</span></div><div class="ph-grid">` : '';
        last = day;
        return `${head}<button type="button" class="ph-it" data-ph="${i}" aria-label="Xem ảnh ${esc(D.PHOTO_KIND[p.kind] || '')} ngày ${fmtDate(day)}"><img src="${esc(p.src)}" alt="" width="160" height="160" loading="lazy"><span class="ph-k">${esc(D.PHOTO_KIND[p.kind] || 'Khác')}</span></button>`;
      }).join('')}</div></div>` : `<div class="mk-empty">${D.empty('Chưa có ảnh')}<p class="small muted">Chụp mặt tiền, kệ hàng, khu trưng bày để lần sau biết cửa hàng thay đổi ra sao.</p></div>`}`;
    $('[data-phnew]', el).onclick = () => newPhoto(c, () => photoTab(el, c));
    $$('[data-pk]', el).forEach(b => { b.onclick = () => { el._pk = b.dataset.pk; photoTab(el, c, b.dataset.pk); }; });
    $$('[data-ph]', el).forEach(b => { b.onclick = () => viewPhoto(c, list[Number(b.dataset.ph)], () => photoTab(el, c)); });
  }

  async function newPhoto(c, after) {
    let raw;
    try { raw = await D.pickImage(1600); } catch (e) { if (!/Chưa chọn/.test(e.message)) D.toast(e.message, 'bad'); return; }
    D.sheet({
      title: 'Lưu ảnh cửa hàng', sub: esc(c.name),
      body: `<img class="ph-big" src="${esc(raw)}" alt="Ảnh vừa chọn" width="600" height="400">
        <div class="form-grid">
          <label class="field"><span>Loại ảnh</span><select name="kind">${Object.entries(D.PHOTO_KIND).filter(([x]) => x !== 'checkin').map(([x, t]) => `<option value="${x}">${esc(t)}</option>`).join('')}</select></label>
          <label class="field wide"><span>Ghi chú</span><input name="note" placeholder="vd kệ loa mới, trưng bày brand đối thủ"></label></div>`,
      onSubmit: async form => {
        const ok = await D.attempt(async () => {
          const url = await D.saveImage('customers', raw, 1200);
          return D.Store.saveRow('customer_photos', { customer_id: c.id, photo: url, kind: form.kind.value, note: form.note.value.trim(), taken_at: new Date().toISOString() });
        }, 'Đã lưu ảnh');
        if (!ok) return false;
        await D.refresh(true); after?.();
        return true;
      }
    });
  }

  function viewPhoto(c, p, after) {
    const can = p.row && mine(p.row);
    D.sheet({
      title: `${D.PHOTO_KIND[p.kind] || 'Ảnh'} · ${fmtDate(String(p.at).slice(0, 10))}`,
      sub: `${esc(D.nameOf(p.by))} · ${esc(fmtDT(p.at))}`, wide: true,
      body: `<img class="ph-big" src="${esc(p.src)}" alt="${esc(D.PHOTO_KIND[p.kind] || 'Ảnh')} của ${esc(c.name)}" width="900" height="600">${p.note ? `<p>${esc(p.note)}</p>` : ''}${p.visit ? '<p class="small muted">Ảnh chụp lúc check-in viếng thăm.</p>' : ''}`,
      danger: can ? { label: 'Xoá ảnh', run: async () => {
        if (!(await D.confirm('Xoá ảnh này?', 'Không lấy lại được.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('customer_photos', p.row.id), 'Đã xoá ảnh');
        if (ok) { await D.refresh(true); after?.(); }
        return ok;
      } } : null
    });
  }

  // ================= Timeline =================
  const TL = {
    order: { t: 'Đơn hàng', i: 'order', c: 'var(--accent)' }, pay: { t: 'Thu tiền', i: 'wallet', c: 'var(--good)' },
    visit: { t: 'Viếng thăm', i: 'people', c: 'var(--indigo)' }, photo: { t: 'Hình ảnh', i: 'image', c: 'var(--series-3)' },
    market: { t: 'Thị trường', i: 'chart', c: 'var(--orange)' }, act: { t: 'Hoạt động', i: 'clock', c: 'var(--s-moi)' },
    note: { t: 'Ghi chú', i: 'inbox', c: 'var(--muted)' }, life: { t: 'Vòng đời', i: 'tag', c: 'var(--indigo)' }, prog: { t: 'Chương trình', i: 'coins', c: 'var(--orange)' }
  };
  // Bản 1.1.2: mỗi mục có tiêu đề (t, đã escape), số tiền (amt), chuỗi giai đoạn (stg), dòng phụ (sub), ghi chú (note)
  function timelineItems(c) {
    const out = [];
    const add = (k, at, by, t, o = {}) => { if (at) out.push({ k, at: String(at), by, t, ...o }); };
    const code = s => (s ? ` <b>${esc(s)}</b>` : '');
    const ords = S.orders.filter(o => o.partner_id === c.id), oid = new Set(ords.map(o => o.id));
    ords.forEach(o => add('order', o.created_at || o.order_date, o.created_by, `Tạo ${o.status === 'moi' ? 'báo giá' : 'đơn'}${code(o.code)}`, { amt: o.total, href: '#/ban-hang/' + o.id }));
    (S.order_stages || []).filter(x => oid.has(x.doc_id) && x.stage !== 'bao_gia').forEach(x => { const o = ords.find(y => y.id === x.doc_id); add('order', x.at, x.by, `Đơn${code(o.code)}`, { stg: [x.stage], oid: o.id, href: '#/ban-hang/' + o.id }); });
    S.payments.filter(p => p.customer_id === c.id).forEach(p => add('pay', p.created_at || p.pay_date, p.created_by, `${p.direction === 'thu' ? 'Thu tiền' : 'Hoàn tiền'}${code(p.code)}`, { amt: p.amount, sign: p.direction === 'thu' ? '+' : '-', sub: p.method ? D.METHOD[p.method] || '' : '', href: '#/cong-no/phieu?loai=thu' }));
    (S.sales_visits || []).filter(x => x.customer_id === c.id).forEach(x => add('visit', x.check_in_at || x.visit_date, x.profile_id, `Check-in${x.result ? ': ' + esc(D.VISIT_RESULT?.[x.result] || x.result) : ''}`, { note: x.note, href: '#/vieng-tham' }));
    (S.customer_photos || []).filter(p => p.customer_id === c.id).forEach(p => add('photo', p.taken_at || p.created_at, p.created_by, `Chụp ảnh ${esc((D.PHOTO_KIND[p.kind] || '').toLowerCase())}`, { note: p.note }));
    markets(c).forEach(m => add('market', m.created_at || m.seen_date, m.created_by, `Ghi thị trường: ${esc([m.product_name, m.brand_name, m.supplier_name ? nccTxt(m.supplier_name) : ''].filter(Boolean).join(' · '))}`));
    (S.activities || []).filter(a => a.model === 'customer' && a.res_id === c.id).forEach(a => add('act', a.created_at || a.due_date, a.created_by || a.user_id, `Lên lịch ${esc((D.ACT?.[a.type]?.label || 'việc').toLowerCase())}${a.summary ? ': ' + esc(a.summary) : ''}`, { sub: `Hạn ${fmtDate(a.due_date)} · giao ${D.nameOf(a.user_id)}` }));
    (S.messages || []).filter(m => m.model === 'customer' && m.res_id === c.id).forEach(m => {
      if (m.kind === 'activity_done') { const v = m.values?.[0] || {}; add('act', m.created_at, m.author_id, `Đã xong ${esc((D.ACT?.[v.label]?.label || 'hoạt động').toLowerCase())}${v.new ? ': ' + esc(v.new) : ''}`, { note: m.body }); }
      else if ((m.kind === 'note' || m.kind === 'comment') && m.body) add('note', m.created_at, m.author_id, 'Ghi chú', { note: String(m.body).replace(/<[^>]*>/g, '') });
    });
    (S.customer_stages || []).filter(x => x.customer_id === c.id).forEach(x => add('life', x.at, x.by, `Vòng đời: <b>${esc(D.LIFE?.[x.state]?.label || x.state)}</b>`, { sub: x.note || '' }));
    (S.program_joins || []).filter(j => j.customer_id === c.id).forEach(j => { const p = (S.sales_programs || []).find(x => x.id === j.program_id); add('prog', j.created_at || j.join_date, j.profile_id || j.created_by, `Tham gia ${p ? '<b>' + esc(p.name) + '</b>' : 'chương trình'}`, { amt: Number(j.sales_amount) || 0, href: p ? '#/chuong-trinh/' + p.id : '' }); });
    out.sort((a, b) => b.at.localeCompare(a.at));
    // Gộp các bước chuyển giai đoạn của cùng một đơn trong cùng ngày thành một dòng: Đã chốt › Đã xuất kho › Đã giao
    const res = [];
    for (const x of out) {
      const p = res[res.length - 1];
      if (x.stg && p && p.stg && p.oid === x.oid && p.at.slice(0, 10) === x.at.slice(0, 10)) { p.stg.unshift(x.stg[0]); continue; }
      res.push(x.stg ? { ...x, stg: [...x.stg] } : x);
    }
    return res;
  }

  const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const dayN = s => Math.round(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 864e5);
  const ago = s => { const n = dayN(D.today()) - dayN(s); return n <= 0 ? 'Hôm nay' : n === 1 ? 'Hôm qua' : n < 30 ? n + ' ngày trước' : n < 365 ? Math.floor(n / 30) + ' tháng trước' : Math.floor(n / 365) + ' năm trước'; };
  const hhmm = s => (s.length > 10 ? new Date(s).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');

  function timelineTab(el, c) {
    const all = timelineItems(c), k = el._tk || '';
    const pool = k ? all.filter(x => x.k === k) : all, list = pool.slice(0, el._tn || 60);
    const has = Object.keys(TL).filter(x => all.some(y => y.k === x));
    const n30 = all.filter(x => dayN(D.today()) - dayN(x.at) <= 30).length, first = all[all.length - 1];
    const sum = all.length ? `<div class="ctl-sum">
        <div><span>Giao dịch đầu</span><b>${esc(fmtDate(first.at.slice(0, 10)))}</b><small>${esc(ago(first.at))}</small></div>
        <div><span>Gần nhất</span><b>${esc(ago(all[0].at))}</b><small>${esc(TL[all[0].k].t)}</small></div>
        <div><span>30 ngày qua</span><b class="num">${num(n30)}</b><small>sự kiện</small></div>
      </div>` : '';
    let last = '';
    const rows = list.map(x => {
      const day = x.at.slice(0, 10);
      let head = '';
      if (day !== last) {
        const gap = last ? dayN(last) - dayN(day) : 0;
        if (gap > 14) head += `<li class="ctl-gap"><span>Không có tương tác ${num(gap)} ngày</span></li>`;
        const rel = ago(day), wd = WD[new Date(day + 'T00:00:00').getDay()];
        head += `<li class="ctl-day"><b>${esc(rel === 'Hôm nay' || rel === 'Hôm qua' ? rel : wd)}</b><span>${esc(fmtDate(day))}</span></li>`;
        last = day;
      }
      const tl = TL[x.k];
      const stg = x.stg ? `<span class="ctl-stg">${x.stg.map(s => `<span class="ctl-pill" style="--c:${D.STAGES?.[s]?.c || 'var(--gray)'}">${esc(D.STAGES?.[s]?.label || s)}</span>`).join('<span class="ctl-arr" aria-hidden="true">›</span>')}</span>` : '';
      const sub = [tl.t, D.nameOf(x.by), x.sub].filter(Boolean).map(esc).join(' · ');
      const amt = x.amt ? `<b class="num ctl-amt${x.sign === '+' ? ' plus' : ''}">${x.sign || ''}${esc(money(x.amt))}</b>` : '';
      const inner = `<span class="ctl-main"><span class="ctl-t"><span>${x.t}</span>${stg}</span>${x.note ? `<span class="ctl-note">${esc(x.note)}</span>` : ''}<span class="ctl-sub">${sub}</span></span><span class="ctl-r">${amt}<time>${esc(hhmm(x.at))}</time></span>`;
      return `${head}<li class="ctl-it" style="--c:${tl.c}"><span class="ctl-ic">${D.icon(tl.i)}</span>${x.href ? `<a class="ctl-card" href="${esc(x.href)}">${inner}</a>` : `<div class="ctl-card">${inner}</div>`}</li>`;
    }).join('');
    el.innerHTML = `<div class="ctl-wrap"><h2>Timeline</h2>${sum}
      ${has.length > 1 ? `<div class="c3-chips tl-chips" role="group" aria-label="Lọc loại"><button type="button" class="chip" data-tk="" aria-pressed="${!k}">Tất cả <span class="c">${num(all.length)}</span></button>${has.map(x => `<button type="button" class="chip" data-tk="${x}" aria-pressed="${k === x}">${esc(TL[x].t)} <span class="c">${num(all.filter(y => y.k === x).length)}</span></button>`).join('')}</div>` : ''}
      ${list.length ? `<ol class="ctl">${rows}</ol>${pool.length > list.length ? `<button type="button" class="btn ml-more" data-tlmore>Xem thêm (còn ${num(pool.length - list.length)})</button>` : ''}` : D.empty('Chưa có gì')}</div>`;
    $$('[data-tk]', el).forEach(b => { b.onclick = () => { el._tk = b.dataset.tk; el._tn = 60; timelineTab(el, c); }; });
    const mb = $('[data-tlmore]', el); if (mb) mb.onclick = () => { el._tn = (el._tn || 60) + 60; timelineTab(el, c); };
  }
})();
