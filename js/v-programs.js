// Bản 9.0: Chương trình bán hàng / khuyến mãi (học Odoo Loyalty & Promotions).
// Quản lý tạo chương trình: thời gian chạy, điều kiện (áp cho brand / danh mục / sản phẩm, mua tối thiểu), phần thưởng, đối tượng khách.
// Sales đưa khách vào chương trình và gắn đơn áp dụng (program_joins). Báo cáo: chương trình nào, Sales nào, khách nào tham gia.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  D.PRG_KIND = {
    chiet_khau: { label: 'Chiết khấu %', hint: 'Giảm theo % giá trị hàng trong chương trình' },
    giam_tien: { label: 'Giảm tiền', hint: 'Giảm 1 số tiền cố định mỗi đơn đạt điều kiện' },
    tang_hang: { label: 'Tặng hàng', hint: 'Mua đủ điều kiện thì tặng sản phẩm' },
    tich_luy: { label: 'Tích luỹ doanh số', hint: 'Cộng dồn doanh số trong kỳ, cuối kỳ thưởng theo % hoặc số tiền' },
    trung_bay: { label: 'Thưởng trưng bày', hint: 'Khách trưng bày hàng đúng chuẩn thì được thưởng tiền' }
  };
  D.PRG_STATE = {
    nhap: { label: 'Nháp', c: 'var(--gray)' }, dang_chay: { label: 'Đang chạy', c: 'var(--good)' },
    tam_dung: { label: 'Tạm dừng', c: 'var(--orange)' }, ket_thuc: { label: 'Kết thúc', c: 'var(--s-huy)' }
  };
  const APPLY = { all: 'Mọi sản phẩm', brand: 'Theo brand', categ: 'Theo danh mục', product: 'Một sản phẩm' };

  const progs = () => S.sales_programs || [];
  const joinsOf = id => (S.program_joins || []).filter(j => j.program_id === id);
  const orderOf = id => (id ? S.orders.find(o => o.id === id) : null);
  const counted = o => !!o && D.DOCS.order.counted.includes(o.status);
  // Doanh số 1 dòng tham gia: có gắn đơn thì lấy tổng đơn (đơn đã chốt), không thì số Sales ghi tay
  const joinRev = j => { const o = orderOf(j.order_id); return o ? (counted(o) ? Number(o.total) : 0) : Number(j.sales_amount || 0); };
  const progRev = p => sum(joinsOf(p.id), joinRev);
  const progReward = p => sum(joinsOf(p.id), j => Number(j.reward_value || 0));
  const progCusts = p => new Set(joinsOf(p.id).map(j => j.customer_id)).size;
  const expired = p => p.state === 'dang_chay' && p.to_date && p.to_date < D.today();
  const notYet = p => p.state === 'dang_chay' && p.from_date && p.from_date > D.today();
  const period = p => (p.from_date || p.to_date ? `${p.from_date ? fmtDate(p.from_date) : '...'} - ${p.to_date ? fmtDate(p.to_date) : 'không hạn'}` : 'Chưa đặt ngày');
  const stPill = p => `${D.pill(D.PRG_STATE[p.state]?.label || p.state, D.PRG_STATE[p.state]?.c)}${expired(p) ? ' <span class="kc-flag warn">hết hạn</span>' : notYet(p) ? ' <span class="kc-flag">chưa tới ngày</span>' : ''}`;

  // Khách có thuộc đối tượng chương trình không (như programFits ở store.js)
  D.programFits = (p, c) => !!c && (!(p.customer_ids || []).length || p.customer_ids.includes(c.id)) && (!(p.cust_groups || []).length || p.cust_groups.includes(c.cust_group))
    && (!(p.provinces || []).length || p.provinces.includes(c.province));
  // Dòng hàng thuộc phạm vi chương trình
  const itemFits = (p, i) => {
    if (p.apply === 'all' || !p.apply) return true;
    const pr = S.products.find(x => x.id === i.product_id);
    if (!pr) return false;
    if (p.apply === 'brand') return pr.brand_id === p.brand_id;
    if (p.apply === 'categ') { let c = (S.product_categories || []).find(x => x.id === pr.categ_id); while (c) { if (c.id === p.categ_id) return true; c = (S.product_categories || []).find(x => x.id === c.parent_id); } return false; }
    return pr.id === p.product_id;
  };
  // Đơn có đạt điều kiện không: SL và giá trị hàng trong phạm vi
  D.programCheck = (p, o) => {
    const its = (o.items || []).filter(i => itemFits(p, i));
    const qty = sum(its, i => Number(i.qty) || 0), amt = sum(its, D.lineAmt);
    const ok = its.length > 0 && qty >= Number(p.min_qty || 0) && amt >= Number(p.min_amount || 0);
    return { ok, qty, amt };
  };
  // Gợi ý thưởng theo loại chương trình
  const suggestReward = (p, amt) => {
    if ((p.kind === 'chiet_khau' || p.kind === 'tich_luy') && p.reward_percent) return Math.round(amt * Number(p.reward_percent) / 100);
    if (p.kind === 'tang_hang' && p.gift_product_id) { const g = S.products.find(x => x.id === p.gift_product_id); return Math.round(Number(p.gift_qty || 1) * Number(g?.cost || g?.price || 0)); }
    return Number(p.reward_amount || 0);
  };
  const rewardText = p => {
    if (p.kind === 'chiet_khau') return p.reward_percent ? `Giảm ${D.pctTxt(p.reward_percent)}%` : 'Chưa đặt % giảm';
    if (p.kind === 'tang_hang') { const g = S.products.find(x => x.id === p.gift_product_id); return g ? `Tặng ${num(p.gift_qty || 1)} ${esc(g.unit || '')} ${esc(g.name)}`.replace(/\s+/g, ' ') : 'Chưa chọn hàng tặng'; }
    if (p.kind === 'tich_luy') return p.reward_percent ? `Thưởng ${D.pctTxt(p.reward_percent)}% doanh số tích luỹ` : p.reward_amount ? `Thưởng ${money(p.reward_amount)} khi đạt` : 'Chưa đặt mức thưởng';
    return p.reward_amount ? `${p.kind === 'giam_tien' ? 'Giảm' : 'Thưởng'} ${money(p.reward_amount)}` : 'Chưa đặt số tiền';
  };
  const condText = p => {
    const sc = p.apply === 'brand' ? `hàng brand ${(S.brands || []).find(b => b.id === p.brand_id)?.name || '?'}` : p.apply === 'categ' ? `hàng danh mục ${D.categFull ? D.categFull(p.categ_id) : '?'}` : p.apply === 'product' ? `sản phẩm ${S.products.find(x => x.id === p.product_id)?.name || '?'}` : 'mọi sản phẩm';
    const mins = [Number(p.min_qty) ? `từ ${num(p.min_qty)} cái` : '', Number(p.min_amount) ? `từ ${money(p.min_amount)}` : ''].filter(Boolean).join(' và ');
    return `Mua ${sc}${mins ? ' ' + mins : ''}`;
  };
  // Bản 1.1.11 (GY-1226-018): Chiến dịch tách 2 form. CTKM nhóm sản phẩm là chương trình áp cho cả 1 danh mục hoặc 1 brand, mã bắt đầu bằng KM
  const isKM = p => /^KM/i.test(String(p.code || '').trim());
  const FORM_T = { ct: 'Chiến dịch bán hàng', km: 'CTKM nhóm sản phẩm' };
  const KM_KIND = ['chiet_khau', 'giam_tien', 'tang_hang'];
  const KM_APPLY = { categ: 'Theo danh mục (nhóm hàng)', brand: 'Theo brand' };
  const nextCode = (pre = 'CT') => { const re = new RegExp('^' + pre + '(\\d+)$', 'i'); const n = Math.max(0, ...progs().map(p => Number((re.exec(p.code || '') || [])[1] || 0))) + 1; return pre + String(n).padStart(3, '0'); };
  // Nút Chiến dịch ở Trang chủ / nút +: chọn 1 trong 2 form
  D.campaignPick = () => {
    const ds = [['ke-hoach-don-bay', 'chart', '5 đòn bẩy tạo 3 kết quả kinh doanh', ''],
      ...(D.isMgr() ? [['chuong-trinh/moi', 'target', FORM_T.ct, 'Khuyến mãi, tích luỹ, trưng bày cho mọi sản phẩm hoặc 1 sản phẩm'], ['chuong-trinh/moi-km', 'tag', FORM_T.km, 'Chương trình bán hàng']]
        : [['chuong-trinh', 'tag', 'CT bán hàng', 'Chương trình đang chạy']])];
    D.sheet({ title: 'KH Hành động', body: `<div class="qs-list">${ds.map(([h, i, t, s]) => `<button type="button" class="qs-item" data-cp="${h}">${D.tic(i)}<span>${esc(t)}${s ? `<small>${esc(s)}</small>` : ''}</span>${D.tic('chev', 'chev')}</button>`).join('')}</div>` });
    $$('#modal [data-cp]').forEach(b => { b.onclick = () => { $('#modal').innerHTML = ''; location.hash = '#/' + b.dataset.cp; }; });
  };

  // ================= Danh sách chương trình =================
  function list(v) {
    D.nav = 'chuong-trinh';
    const mgr = D.isMgr();
    v.innerHTML = `<div class="page-head"><div><h1>Chương trình bán hàng</h1><p class="sub">Khuyến mãi, chiết khấu, tặng hàng, tích luỹ, trưng bày. Sales đưa khách vào chương trình đang chạy và gắn đơn áp dụng để tính doanh số, thưởng.</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'programs', title: 'Chương trình bán hàng',
      actions: `${mgr ? '<a class="btn" href="#/chuong-trinh/moi-km">+ CTKM nhóm sản phẩm</a><a class="btn primary" href="#/chuong-trinh/moi">+ Tạo chương trình</a>' : ''}<a class="btn" href="#/chuong-trinh/bao-cao">Báo cáo</a>`,
      rows: progs, rowHref: p => '#/chuong-trinh/' + p.id, phoneAmt: 'rev',
      defaultOrder: (a, b) => Object.keys(D.PRG_STATE).indexOf(a.state) - Object.keys(D.PRG_STATE).indexOf(b.state) || String(b.from_date || '').localeCompare(String(a.from_date || '')) || b.id - a.id,
      defaultFilters: ['run'],
      columns: [
        { key: 'name', label: 'Chương trình', get: p => p.name, render: p => `<b>${esc(p.name)}</b>` },
        { key: 'code', label: 'Mã', get: p => p.code || '' },
        { key: 'form', label: 'Form', get: p => FORM_T[isKM(p) ? 'km' : 'ct'] },
        { key: 'kind', label: 'Loại', get: p => D.PRG_KIND[p.kind]?.label || '' },
        { key: 'st', label: 'Trạng thái', get: p => D.PRG_STATE[p.state]?.label, render: stPill },
        { key: 'per', label: 'Thời gian chạy', get: p => p.from_date || '', render: p => esc(period(p)), text: period, phone: true },
        { key: 'rw', label: 'Phần thưởng', get: rewardText, cls: 'clip', optional: 'hide' },
        { key: 'cust', label: 'Số khách', get: progCusts, align: 'r', fmt: num, sum: true },
        { key: 'rev', label: 'Doanh số', get: progRev, align: 'r', sum: true },
        { key: 'rwv', label: 'Thưởng đã ghi', get: progReward, align: 'r', sum: true, optional: 'hide' },
        { key: 'budget', label: 'Ngân sách', get: p => Number(p.budget || 0), align: 'r', sum: true, optional: 'hide' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: p => [p.name, p.code] }, { key: 'desc', label: 'Mô tả', get: p => p.description }],
      filters: [
        { key: 'run', group: 'Trạng thái', label: 'Đang chạy', fn: p => p.state === 'dang_chay' },
        ...Object.entries(D.PRG_STATE).filter(([k]) => k !== 'dang_chay').map(([k, x]) => ({ key: 'st:' + k, group: 'Trạng thái', label: x.label, fn: p => p.state === k })),
        { key: 'exp', group: 'Thời gian', label: 'Đang chạy nhưng đã hết hạn', fn: expired },
        { key: 'f:ct', group: 'Form', label: FORM_T.ct, fn: p => !isKM(p) }, { key: 'f:km', group: 'Form', label: FORM_T.km, fn: isKM },
        ...Object.entries(D.PRG_KIND).map(([k, x]) => ({ key: 'k:' + k, group: 'Loại', label: x.label, fn: p => p.kind === k })),
        ...D.dateFilters(p => p.from_date, 'Ngày bắt đầu')
      ],
      groupBys: [{ key: 'form', label: 'Form', get: p => FORM_T[isKM(p) ? 'km' : 'ct'] }, { key: 'st', label: 'Trạng thái', get: p => D.PRG_STATE[p.state]?.label, sortKey: p => Object.keys(D.PRG_STATE).indexOf(p.state) }, { key: 'kind', label: 'Loại', get: p => D.PRG_KIND[p.kind]?.label || '' }, ...D.dateGroups('from', 'Ngày bắt đầu', p => p.from_date)]
    });
  }

  // ================= Form chương trình =================
  function form(v, id, km0) {
    D.nav = 'chuong-trinh';
    const mgr = D.isMgr(), isNew = !id;
    if (isNew && !mgr) { v.innerHTML = D.empty('Chỉ Quản lý tạo chương trình', 'Nhờ Quản lý tạo, bạn đưa khách vào chương trình khi nó đang chạy.'); return; }
    const p0 = isNew ? { code: nextCode(km0 ? 'KM' : 'CT'), kind: 'chiet_khau', state: 'nhap', apply: km0 ? 'categ' : 'all', from_date: D.today(), min_qty: 0, min_amount: 0, cust_groups: [], provinces: [], customer_ids: [] } : progs().find(x => x.id === id);
    if (!p0) { v.innerHTML = D.empty('Không tìm thấy chương trình'); return; }
    const p = { ...p0 };
    const km = isNew ? !!km0 : isKM(p);
    const js = isNew ? [] : joinsOf(p.id);
    const kindIn = ks => r => !ks.includes(r.kind);
    const fields = [
      { type: 'sec', key: '_tt', label: 'Thông tin' },
      { key: 'code', label: km ? 'Mã CTKM' : 'Mã chương trình', placeholder: km ? 'vd KM001' : 'vd CT001' },
      { key: 'kind', label: km ? 'Hình thức khuyến mãi' : 'Loại chương trình', type: 'select', options: Object.entries(D.PRG_KIND).filter(([k]) => !km || KM_KIND.includes(k)).map(([k, x]) => [k, x.label]) },
      { key: 'from_date', label: 'Ngày bắt đầu', type: 'date' },
      { key: 'to_date', label: 'Ngày kết thúc', type: 'date', placeholder: 'Để trống nếu không hạn' },
      { key: 'description', label: 'Mô tả cho Sales', type: 'textarea', wide: true, placeholder: 'Nội dung nói với khách, cách áp dụng, giấy tờ cần chụp...' },
      { type: 'sec', key: '_dk', label: km ? 'Nhóm sản phẩm và điều kiện' : 'Điều kiện', hint: km ? 'Chọn nhóm hàng được khuyến mãi (danh mục gồm cả danh mục con). Đơn mua hàng trong nhóm đạt cả số lượng và giá trị tối thiểu mới được hưởng.' : 'Đơn đạt cả số lượng và giá trị tối thiểu (tính trên hàng thuộc phạm vi) mới được hưởng.' },
      { key: 'apply', label: km ? 'Nhóm sản phẩm' : 'Áp cho', type: 'select', options: Object.entries(km ? KM_APPLY : APPLY) },
      { key: 'brand_id', label: 'Brand', type: 'm2o', rel: 'brands', noCreate: true, hideIf: r => r.apply !== 'brand' },
      { key: 'categ_id', label: 'Danh mục sản phẩm', type: 'm2o', rel: 'product_categories', noCreate: true, hideIf: r => r.apply !== 'categ' },
      { key: 'product_id', label: 'Sản phẩm', type: 'm2o', rel: 'products', noCreate: true, hideIf: r => r.apply !== 'product' },
      { key: 'min_qty', label: 'Số lượng tối thiểu', type: 'qty' },
      { key: 'min_amount', label: 'Giá trị tối thiểu', type: 'money' },
      { type: 'sec', key: '_pt', label: 'Phần thưởng' },
      { key: 'reward_percent', label: 'Giảm / thưởng theo %', type: 'qty', hideIf: kindIn(['chiet_khau', 'tich_luy']) },
      { key: 'reward_amount', label: 'Số tiền giảm / thưởng', type: 'money', hideIf: kindIn(['giam_tien', 'tich_luy', 'trung_bay']) },
      { key: 'gift_product_id', label: 'Hàng tặng', type: 'm2o', rel: 'products', noCreate: true, hideIf: kindIn(['tang_hang']) },
      { key: 'gift_qty', label: 'Số lượng tặng', type: 'qty', hideIf: kindIn(['tang_hang']) },
      { type: 'sec', key: '_dt', label: 'Đối tượng khách', fold: true, hint: 'Để trống tất cả là mọi khách đều tham gia được. Chọn khách chỉ định thì chỉ những khách đó.' },
      { key: 'cust_groups', label: 'Nhóm khách', type: 'm2m', rel: 'nhom_khach', noCreate: true, wide: true },
      { key: 'provinces', label: 'Tỉnh / thành', type: 'm2m', rel: 'provinces', noCreate: true, wide: true },
      { key: 'customer_ids', label: 'Khách chỉ định', type: 'm2m', rel: 'customers', noCreate: true, wide: true },
      { type: 'sec', key: '_ns', label: 'Ngân sách và mục tiêu', fold: true },
      { key: 'budget', label: 'Ngân sách thưởng', type: 'money' },
      { key: 'target_revenue', label: 'Doanh số mục tiêu', type: 'money' },
      { key: 'note', label: 'Ghi chú nội bộ', type: 'textarea', wide: true }
    ];
    // Thanh thời gian chạy + số liệu nhanh
    const summary = isNew ? '' : (() => {
      const rev = progRev(p), rw = progReward(p);
      let bar = '';
      if (p.from_date && p.to_date) {
        const all = Math.max(1, (new Date(p.to_date) - new Date(p.from_date)) / 864e5 + 1), done = Math.min(all, Math.max(0, (new Date(D.today()) - new Date(p.from_date)) / 864e5 + 1));
        const left = Math.round(all - done);
        bar = `<div class="pg-run" role="img" aria-label="Đã chạy ${num(Math.round(done))} trên ${num(Math.round(all))} ngày"><div class="pg-run-bar"><i style="width:${(done / all) * 100}%"></i></div><div class="pg-run-t"><span>${fmtDate(p.from_date)}</span><b>${done <= 0 ? 'Chưa bắt đầu' : left > 0 ? `Còn ${num(left)} ngày` : 'Đã hết thời gian'}</b><span>${fmtDate(p.to_date)}</span></div></div>`;
      }
      const k = (t, x, d = '') => `<div class="pg-k"><span>${t}</span><b>${x}</b>${d ? `<small>${d}</small>` : ''}</div>`;
      return `<div class="pg-sum"><div class="pg-sum-h">${stPill(p)}<span class="small">${esc(D.PRG_KIND[p.kind]?.label || '')} · ${esc(condText(p))} · ${rewardText(p)}</span></div>${bar}
        <div class="pg-ks">${k('Khách tham gia', num(progCusts(p)), `${num(js.length)} lượt`)}${k('Doanh số', money(rev), p.target_revenue ? `${D.pct(rev, p.target_revenue)} mục tiêu` : '')}${k('Thưởng đã ghi', money(rw), p.budget ? `${D.pct(rw, p.budget)} ngân sách` : '')}</div></div>`;
    })();
    const acts = [];
    if (!isNew && mgr) {
      if (['nhap', 'tam_dung'].includes(p.state)) acts.push(`<button type="button" class="btn primary" data-pst="dang_chay">${p.state === 'nhap' ? 'Bắt đầu chạy' : 'Chạy tiếp'}</button>`);
      if (p.state === 'dang_chay') acts.push('<button type="button" class="btn" data-pst="tam_dung">Tạm dừng</button>');
      if (p.state !== 'ket_thuc') acts.push('<button type="button" class="btn" data-pst="ket_thuc">Kết thúc</button>');
      else acts.push('<button type="button" class="btn" data-pst="dang_chay">Mở lại</button>');
      acts.push('<button type="button" class="btn danger" data-pdel>Xoá</button>');
    }
    if (isNew && km) {
      const kmRows = [];
      const nextKmCode = i => nextCode('KM').replace(/\d+$/, m => String(Number(m) + i).padStart(m.length, '0'));
      const cats = (S.product_categories || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      const brands = (S.brands || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      const grpOpts = [...new Set(['Tất cả', 'DLA', 'DLB', 'DLC', 'DLD', 'DLE', 'DA', ...(S.master_items || []).filter(x => x.kind === 'nhom_khach').map(x => x.name)])];
      const groups = D.REL.nhom_khach;
      const targets = [...new Set(['Tất cả', ...groups.items().map(groups.label)])];
      // Bản 1.1.82 (GY_1226_748): được chọn nhiều đối tượng áp dụng; không chọn gì = tất cả
      const nhomKm = targets.filter(x => x !== 'Tất cả');
      const dsNhom = x => String(x || '').split(',').map(t => t.trim()).filter(t => t && t !== 'Tất cả');
      const tenNhom = x => dsNhom(x).join(', ') || 'Tất cả';
      const chonNhom = (value, row) => {
        const on = dsNhom(value), ds = [...new Set([...nhomKm, ...on])];
        return `<details class="km-nhieu" ${row == null ? 'id="kq-target"' : `data-kt="${row}"`}><summary>${esc(tenNhom(value))}</summary><div class="km-nhieu-ds">${ds.length
          ? ds.map(n => `<label class="check"><input type="checkbox" value="${esc(n)}" ${on.includes(n) ? 'checked' : ''}> ${esc(n)}</label>`).join('')
          : '<p class="small muted">Chưa có nhóm khách nào. Thêm ở Cấu hình > Danh mục khách hàng.</p>'}</div></details>`;
      };
      const layNhom = el => $$('input:checked', el).map(i => i.value).join(', ') || 'Tất cả';
      const unitOf = k => (k === 'chiet_khau' ? '%' : k === 'giam_tien' ? 'đ' : 'SL tặng');
      const modelOpts = cid => {
        const list = (S.products || []).filter(p => p.active && (!cid || D.inCateg(p, Number(cid))));
        return `<option value="">Tất cả model trong nhóm</option>` + list.slice(0, 200).map(p => `<option value="${p.id}">${esc(p.sku ? `[${p.sku}] ${p.name}` : p.name)}</option>`).join('');
      };
      v.innerHTML = `<div class="bc"><a href="#/chuong-trinh">Chương trình bán hàng</a><span>/</span><b>${esc(FORM_T.km)}</b></div>
        <div class="page-head"><div><h1>Tạo CTKM nhóm sản phẩm</h1><p class="sub">Nhập đầy đủ thông tin bên dưới ra bảng CTKM để chỉnh sửa trực tiếp, hoặc dán link Google Sheet; xuất được Excel, PDF.</p></div>
</div>
        <div class="card km-gsheet" style="margin-bottom:14px"><label class="field"><span>Lấy bảng từ Google Sheet</span><input id="km-link" type="url" inputmode="url" autocomplete="off" placeholder="Dán link Google Sheet vào đây, app tự đọc"></label>
          <p class="small muted" id="km-link-tt" aria-live="polite">Sheet cần mở quyền "Bất kỳ ai có đường liên kết đều xem được". <button type="button" class="lnk" id="km-gs">Hoặc dán thẳng các ô đã sao chép</button></p></div>
        <div class="card doc-sheet" style="margin-bottom:14px">
          <h3 style="margin:0 0 10px;font-size:15px">1. Nhập thông tin CTKM</h3>
          <div id="km-qform">
            <label class="field"><span>Mã CTKM</span><input id="kq-code" value="${esc(nextKmCode(0))}" style="font-size:16px"></label>
            <label class="field"><span>Tên CTKM *</span><input id="kq-name" placeholder="vd KM Máy cân mực Laser" style="font-size:16px"></label>
            <div class="field km-category"><select id="kq-cat" aria-label="Nhóm sản phẩm"><option value="">Nhóm sản phẩm</option>${cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
            <label class="field"><span>Brand (nếu theo Brand)</span><select id="kq-brand" style="font-size:16px"><option value="">-- Tất cả Brand --</option>${brands.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label>
            <label class="field"><span>Model (nếu có)</span><select id="kq-model" style="font-size:16px">${modelOpts('')}</select></label>
            <label class="field"><span>SL tối thiểu (Min)</span><input id="kq-min" type="number" min="0" value="0" style="font-size:16px"></label>
            <label class="field"><span>SL tối đa (Max)</span><input id="kq-max" type="number" min="0" placeholder="Không giới hạn" style="font-size:16px"></label>
            <label class="field"><span>Hình thức KM</span><select id="kq-kind" style="font-size:16px"><option value="chiet_khau">Chiết khấu (%)</option><option value="giam_tien">Giảm tiền (đ)</option><option value="tang_hang">Tặng hàng (SL)</option></select></label>
            <div class="km-reward-fields">
              <label class="field"><span>Giá trị (<b id="kq-unit">%</b>)</span><input id="kq-val" type="number" min="0" placeholder="0"></label>
              <div class="field"><span>Đối tượng áp dụng (chọn được nhiều)</span>${chonNhom('')}</div>
            </div>
            <label class="field" style="text-align:center"><span>Từ ngày</span><input id="kq-from" type="date" value="${D.today()}" style="font-size:16px;text-align:center"></label>
            <label class="field" style="text-align:center"><span>Đến ngày</span><input id="kq-to" type="date" value="" style="font-size:16px;text-align:center"></label>
            <label class="field"><span>Đối tượng loại trừ</span><input id="kq-excl" list="kq-grps" placeholder="vd DLE, DA (nếu có)" style="font-size:16px"></label>
          </div>
          <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn primary" id="kq-add">+ Thêm vào bảng CT</button></div>
          <datalist id="kq-grps">${grpOpts.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        </div>
        <div class="card" style="padding:14px 16px"><h3 style="margin:0 0 10px;font-size:15px">2. Bảng CTKM đang soạn <span class="muted small" style="font-weight:400">(sửa trực tiếp trong bảng)</span></h3><div id="km-tbl"><p class="muted small">Chưa có dòng nào. Nhập ở trên hoặc lấy từ Google Sheet.</p></div></div>`;
      $('#kq-cat', v)?.addEventListener('change', e => { const m = $('#kq-model', v); if (m) m.innerHTML = modelOpts(e.target.value); });
      $('#kq-kind', v)?.addEventListener('change', e => { const u = $('#kq-unit', v); if (u) u.textContent = unitOf(e.target.value); });
      const renderKmTbl = () => {
        const box = $('#km-tbl', v);
        if (!kmRows.length) { box.innerHTML = '<p class="muted small">Chưa có dòng nào. Nhập ở trên hoặc lấy từ Google Sheet.</p>'; return; }
        box.innerHTML = `<div class="tbl-wrap" style="margin:8px 0"><table class="tbl"><thead><tr><th>Mã</th><th>Tên CTKM</th><th>Nhóm / Brand</th><th>Model</th><th>SL Min-Max</th><th>Hình thức</th><th>Giá trị</th><th>Thời gian</th><th>Áp dụng</th><th>Loại trừ</th><th></th></tr></thead><tbody>${kmRows.map((r, i) => `
          <tr data-ki="${i}">
            <td><input data-kf="code" value="${esc(r.code)}" style="min-width:72px;font-size:13.5px"></td>
            <td><input data-kf="name" value="${esc(r.name)}" style="min-width:140px;font-size:13.5px"></td>
            <td><input data-kf="obj" value="${esc(r.obj)}" style="min-width:110px;font-size:13.5px"></td>
            <td><input data-kf="model_name" value="${esc(r.model_name || '')}" placeholder="Tất cả" style="min-width:110px;font-size:13.5px"></td>
            <td style="white-space:nowrap"><input data-kf="min_qty" type="number" min="0" value="${Number(r.min_qty || 0)}" style="width:54px;font-size:13.5px"> - <input data-kf="max_qty" type="number" min="0" value="${r.max_qty || ''}" placeholder="∞" style="width:54px;font-size:13.5px"></td>
            <td><select data-kf="kind" style="font-size:13.5px"><option value="chiet_khau" ${r.kind === 'chiet_khau' ? 'selected' : ''}>CK (%)</option><option value="giam_tien" ${r.kind === 'giam_tien' ? 'selected' : ''}>Giảm tiền (đ)</option><option value="tang_hang" ${r.kind === 'tang_hang' ? 'selected' : ''}>Tặng (SL)</option></select></td>
            <td style="white-space:nowrap"><input data-kf="val" type="number" min="0" value="${Number(r.val || 0)}" style="width:76px;text-align:right;font-size:13.5px"> <small class="muted">${esc(unitOf(r.kind))}</small></td>
            <td style="white-space:nowrap"><input data-kf="from_date" type="date" value="${esc(r.from_date || '')}" style="font-size:13px"> → <input data-kf="to_date" type="date" value="${esc(r.to_date || '')}" style="font-size:13px"></td>
            <td>${chonNhom(r.target, i)}</td>
            <td><input data-kf="excl" value="${esc(r.excl || '')}" list="kq-grps" style="min-width:90px;font-size:13.5px"></td>
            <td><button type="button" class="btn sm" data-krm="${i}">Xoá</button></td>
          </tr>`).join('')}</tbody></table></div>
          <div class="km-table-actions">
            <button type="button" class="btn" id="km-exp">Xuất Excel</button>
            <button type="button" class="btn" id="km-pdf">Xuất PDF</button>
            <button type="button" class="btn primary" id="km-saveall">Lưu tất cả (${kmRows.length} CTKM)</button>
          </div>`;
        box.querySelectorAll('[data-kf]').forEach(el => {
          el.onchange = () => {
            const i = Number(el.closest('tr').dataset.ki), k = el.dataset.kf;
            kmRows[i][k] = ['val', 'min_qty', 'max_qty'].includes(k) ? (el.value === '' ? '' : Number(el.value)) : el.value.trim();
            if (k === 'kind') renderKmTbl();
          };
        });
        box.querySelectorAll('[data-kt]').forEach(el => { el.onchange = () => { kmRows[Number(el.dataset.kt)].target = layNhom(el); $('summary', el).textContent = kmRows[Number(el.dataset.kt)].target; }; });
        box.querySelectorAll('[data-krm]').forEach(b => { b.onclick = () => { kmRows.splice(Number(b.dataset.krm), 1); renderKmTbl(); }; });
        $('#km-exp', box)?.addEventListener('click', async () => {
          try { await D.loadXLSX(); }
          catch (err) { return D.toast(err.message, 'bad'); }
          const ws = window.XLSX.utils.json_to_sheet(kmRows.map(r => ({ 'Mã CTKM': r.code, 'Tên CTKM': r.name, 'Nhóm SP / Brand': r.obj, 'Model': r.model_name || 'Tất cả', 'SL Min': r.min_qty || 0, 'SL Max': r.max_qty || '', 'Hình thức': r.kind, 'Giá trị': r.val, 'Đơn vị': unitOf(r.kind), 'Từ ngày': r.from_date, 'Đến ngày': r.to_date, 'Đối tượng áp dụng': r.target, 'Đối tượng loại trừ': r.excl })));
          const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, 'CTKM');
          D.Store.logEvent?.('xuat_excel', { label: `CTKM-nhom-sp (${D.num(kmRows.length)} dòng)` });
          window.XLSX.writeFile(wb, `CTKM-nhom-sp-${D.today()}.xlsx`);
        });
        $('#km-pdf', box)?.addEventListener('click', () => {
          const tblHtml = `<h1>CHƯƠNG TRÌNH KHUYẾN MÃI NHÓM SẢN PHẨM</h1><p class="pr-sub">Ngày lập: ${fmtDate(D.today())}</p>
            <table class="pr-tbl"><thead><tr><th>Mã</th><th>Tên CTKM</th><th>Nhóm / Brand</th><th>Model</th><th>SL Min-Max</th><th>Ưu đãi</th><th>Thời gian</th><th>Áp dụng</th><th>Loại trừ</th></tr></thead>
            <tbody>${kmRows.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.obj)}</td><td>${esc(r.model_name || 'Tất cả')}</td><td>${num(r.min_qty || 0)} - ${r.max_qty ? num(r.max_qty) : '∞'}</td><td>${num(r.val)} ${esc(unitOf(r.kind))}</td><td>${esc(r.from_date || '')} - ${esc(r.to_date || '')}</td><td>${esc(r.target || 'Tất cả')}</td><td>${esc(r.excl || '')}</td></tr>`).join('')}</tbody></table>`;
          D.printHtml(tblHtml, `CTKM-nhom-sp-${D.today()}`);
        });
        $('#km-saveall', box)?.addEventListener('click', async () => {
          if (kmRows.some(r => !r.name)) return D.toast('Tên CTKM không được để trống', 'bad');
          let n = 0;
          for (const r of kmRows) {
            const notes = [r.model_name && `Model: ${r.model_name}`, r.max_qty && `SL tối đa: ${r.max_qty}`, r.target && r.target !== 'Tất cả' && `Áp dụng: ${r.target}`, r.excl && `Loại trừ: ${r.excl}`].filter(Boolean).join(' · ');
            await D.Store.saveRow('sales_programs', {
              code: r.code || nextKmCode(n), name: r.name, cust_groups: dsNhom(r.target),
              apply: r.product_id ? 'product' : r.categ_id ? 'categ' : 'brand',
              categ_id: r.categ_id || null, brand_id: r.brand_id || null, product_id: r.product_id || null,
              kind: r.kind, reward_percent: r.kind === 'chiet_khau' ? r.val : null,
              reward_amount: r.kind === 'giam_tien' ? r.val : null, gift_qty: r.kind === 'tang_hang' ? r.val : null,
              from_date: r.from_date || null, to_date: r.to_date || null,
              state: 'nhap', min_qty: Number(r.min_qty || 0), min_amount: 0, note: notes
            });
            n++;
          }
          D.toast(`Đã lưu ${n} CTKM`, 'good'); await D.refresh(true); D.go('chuong-trinh');
        });
      };
      $('#kq-target', v)?.addEventListener('change', e => { const el = e.currentTarget; $('summary', el).textContent = layNhom(el); });
      $('#kq-add', v)?.addEventListener('click', () => {
        const name = ($('#kq-name', v)?.value || '').trim(); if (!name) return D.toast('Nhập tên CTKM', 'bad');
        const cid = Number($('#kq-cat', v)?.value || 0) || null;
        const bid = Number($('#kq-brand', v)?.value || 0) || null;
        const pid = Number($('#kq-model', v)?.value || 0) || null;
        const cName = cid ? cats.find(c => c.id === cid)?.name : '';
        const bName = bid ? brands.find(b => b.id === bid)?.name : '';
        const prd = pid ? S.products.find(p => p.id === pid) : null;
        kmRows.push({
          code: ($('#kq-code', v)?.value || '').trim() || nextKmCode(kmRows.length), name,
          categ_id: cid, brand_id: bid, product_id: pid,
          obj: [cName, bName].filter(Boolean).join(' / ') || 'Tất cả',
          model_name: prd ? prd.name : '',
          min_qty: Number($('#kq-min', v)?.value || 0),
          max_qty: $('#kq-max', v)?.value === '' ? '' : Number($('#kq-max', v)?.value || 0),
          kind: $('#kq-kind', v)?.value || 'chiet_khau',
          val: Number($('#kq-val', v)?.value || 0),
          from_date: $('#kq-from', v)?.value || D.today(), to_date: $('#kq-to', v)?.value || '',
          target: layNhom($('#kq-target', v)), excl: ($('#kq-excl', v)?.value || '').trim()
        });
        $('#kq-code', v).value = nextKmCode(kmRows.length); $('#kq-name', v).value = ''; $('#kq-val', v).value = '';
        renderKmTbl();
      });
      // Một bộ đọc dùng chung cho link Google Sheet và ô dán tay. Cột: Mã | Tên | Nhóm SP/Brand | Model | SL Min | SL Max | Hình thức | Giá trị | Từ ngày | Đến ngày | Đối tượng | Loại trừ
      const ngayIso = x => { const t = String(x || '').trim(), m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ''; };
      const soKm = x => { const t = String(x || '').replace(/[^\d.,-]/g, ''); return Number(/^\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, '') : t.replace(',', '.')) || 0; };
      const HT = { 'chiết khấu': 'chiet_khau', 'ck': 'chiet_khau', 'giảm tiền': 'giam_tien', 'tặng hàng': 'tang_hang' };
      const napDong = dong => {
        let n = 0, bo = 0;
        const coCotMa = /^mã/i.test(String(dong[0]?.[0] || '').trim());   // hàng tiêu đề có cột Mã thì mọi dòng theo đó
        dong.forEach(c => {
          const o0 = String(c[0] || '').trim(), hasCode = coCotMa || /^KM/i.test(o0) || (!o0 && !!String(c[1] || '').trim()), o = hasCode ? 1 : 0;
          const name = String(c[o] || '').trim(); if (/^(tên|mã)/i.test(name) || /^mã/i.test(o0)) return;
          if (!name) { if (c.some(x => String(x || '').trim())) bo++; return; }
          const obj = String(c[o + 1] || '').trim(), ht = String(c[o + 5] || '').trim().toLowerCase();
          const cHit = cats.find(x => x.name.toLowerCase() === obj.toLowerCase()), bHit = brands.find(x => x.name.toLowerCase() === obj.toLowerCase());
          kmRows.push({
            code: (hasCode && o0) || nextKmCode(kmRows.length), name, obj, categ_id: cHit?.id || null, brand_id: bHit?.id || null, product_id: null,
            model_name: String(c[o + 2] || '').trim(), min_qty: soKm(c[o + 3]), max_qty: String(c[o + 4] || '').trim() ? soKm(c[o + 4]) : '',
            kind: KM_KIND.includes(ht) ? ht : HT[ht.replace(/\s*\(.*$/, '')] || 'chiet_khau', val: soKm(c[o + 6]), from_date: ngayIso(c[o + 7]) || D.today(), to_date: ngayIso(c[o + 8]),
            target: String(c[o + 9] || 'Tất cả').trim(), excl: String(c[o + 10] || '').trim()
          });
          n++;
        });
        renderKmTbl();
        if (bo) D.toast(`Bỏ qua ${bo} dòng không có tên CTKM`, 'bad');
        return n;
      };
      const linkBox = $('#km-link', v), linkTt = $('#km-link-tt', v);
      let dangDoc = '';
      const docLink = async () => {
        const url = (linkBox.value || '').trim(); if (!url || url === dangDoc) return;
        const src = D.gsheetCsv(url);
        if (!src) { linkTt.textContent = 'Link này không phải link Google Sheet (dạng docs.google.com/spreadsheets/d/...).'; return; }
        dangDoc = url; linkTt.textContent = 'Đang đọc bảng...';
        try {
          const r = await fetch(src, { credentials: 'omit' });
          const txt = await r.text();
          if (!r.ok || /^\s*</.test(txt)) throw new Error('khoa');
          const n = napDong(D.csvRows(txt));
          linkTt.textContent = n ? `Đã lấy ${n} dòng vào bảng bên dưới.` : 'Đọc được sheet nhưng không thấy dòng nào đúng cột Mã, Tên, Nhóm...';
        } catch (e) {
          dangDoc = '';
          linkTt.textContent = 'Không đọc được sheet. Mở sheet, bấm Chia sẻ, chọn "Bất kỳ ai có đường liên kết" (Người xem), rồi dán lại link.';
        }
      };
      linkBox?.addEventListener('input', docLink);
      linkBox?.addEventListener('change', docLink);
      $('#km-gs', v)?.addEventListener('click', () => D.sheet({
        title: 'Dán các ô từ Google Sheet, Excel',
        body: `<p class="small muted">Dán các dòng theo cột: <b>Mã CTKM | Tên CTKM | Nhóm SP/Brand | Model | SL Min | SL Max | Hình thức | Giá trị | Từ ngày | Đến ngày | Đối tượng | Loại trừ</b>.</p>
          <label class="field"><span>Dữ liệu</span><textarea name="tsv" rows="8" placeholder="Bôi đen các ô trong sheet, sao chép rồi dán vào đây"></textarea></label>`,
        submit: 'Nạp vào bảng',
        onSubmit: fm => { napDong((fm.tsv.value || '').split(/\r?\n/).filter(s => s.trim()).map(ln => (ln.includes('\t') ? ln.split('\t') : D.csvRows(ln)[0] || []))); return true; }
      }));
      return;
    }
    D.recordForm(v, {
      crumbs: [['#/chuong-trinh', 'Chương trình bán hàng']].concat(km ? [['#/chuong-trinh', FORM_T.km]] : []), titleKey: 'name', titleLabel: km ? 'Tên CTKM nhóm sản phẩm' : 'Tên chương trình', record: p, isNew, editable: mgr,
      fields, summary, actions: acts.join(''), tabKey: 'program',
      tabs: [['joins', `Khách tham gia <span class="c">${num(js.length)}</span>`], ['act', 'Hoạt động'], ['chat', 'Trao đổi']],
      renderTab: (k, el) => {
        if (k === 'joins') joinsTab(el, p);
        else if (k === 'act') D.activityTab(el, 'program', p.id, p.name);
        else D.chatter(el, 'program', p.id, p.name, { noActs: true });
      },
      onSave: async vals => {
        const row = { ...vals, id: p.id };
        row.code = String(row.code || '').trim() || (isNew || km ? nextCode(km ? 'KM' : 'CT') : '');
        if (km !== isKM(row)) { D.toast(km ? 'Mã CTKM nhóm sản phẩm bắt đầu bằng KM, vd KM001' : 'Mã bắt đầu bằng KM dành cho CTKM nhóm sản phẩm, đặt mã khác (vd CT001)', 'bad'); return false; }
        if (km && !['categ', 'brand'].includes(row.apply)) { D.toast('Chọn nhóm sản phẩm: theo danh mục hoặc theo brand', 'bad'); return false; }
        if (km && !KM_KIND.includes(row.kind)) { D.toast('CTKM nhóm sản phẩm chỉ có giảm %, giảm tiền hoặc tặng hàng', 'bad'); return false; }
        if (!row.to_date) row.to_date = null; if (!row.from_date) row.from_date = null;
        if (row.from_date && row.to_date && row.to_date < row.from_date) { D.toast('Ngày kết thúc phải sau ngày bắt đầu', 'bad'); return false; }
        if (row.apply !== 'brand') row.brand_id = null; if (row.apply !== 'categ') row.categ_id = null; if (row.apply !== 'product') row.product_id = null;
        if (row.apply === 'brand' && !row.brand_id) { D.toast('Chọn brand áp dụng', 'bad'); return false; }
        if (row.apply === 'categ' && !row.categ_id) { D.toast('Chọn danh mục áp dụng', 'bad'); return false; }
        if (row.apply === 'product' && !row.product_id) { D.toast('Chọn sản phẩm áp dụng', 'bad'); return false; }
        if (row.reward_percent != null && (row.reward_percent < 0 || row.reward_percent > 100)) { D.toast('% thưởng từ 0 đến 100', 'bad'); return false; }
        ['reward_percent', 'reward_amount', 'gift_qty', 'budget', 'target_revenue'].forEach(k => { if (!row[k]) row[k] = null; });
        if (!['chiet_khau', 'tich_luy'].includes(row.kind)) row.reward_percent = null;
        if (row.kind !== 'tang_hang') { row.gift_product_id = null; row.gift_qty = null; }
        row.min_qty = Number(row.min_qty || 0); row.min_amount = Number(row.min_amount || 0);
        if (isNew) { delete row.id; row.state = 'nhap'; }
        const sv = await D.attempt(() => D.Store.saveRow('sales_programs', row));
        if (!sv) return false;
        await D.refresh(true);
        return sv;
      },
      afterSave: sv => (isNew ? D.go('chuong-trinh/' + sv.id) : D.route())
    });
    $$('[data-pst]', v).forEach(b => { b.onclick = async () => {
      const to = b.dataset.pst;
      if (to === 'dang_chay' && p.to_date && p.to_date < D.today()) return D.toast('Ngày kết thúc đã qua, sửa ngày kết thúc rồi chạy lại', 'bad');
      if (await D.attempt(async () => {
        await D.Store.saveRow('sales_programs', { id: p.id, state: to });
        await D.Store.postMessage({ model: 'program', res_id: p.id, kind: 'note', body: `Trạng thái: ${D.PRG_STATE[p.state].label} → ${D.PRG_STATE[to].label}` });
      }, `${p.name}: ${D.PRG_STATE[to].label}`)) { await D.refresh(true); D.route(); }
    }; });
    const del = $('[data-pdel]', v);
    if (del) del.onclick = () => D.sheet({ title: `Xoá chương trình ${p.name}?`, sub: `${num(js.length)} lượt khách tham gia sẽ mất theo. Chương trình đã chạy nên chọn Kết thúc thay vì xoá.`, submit: 'Xoá',
      onSubmit: async () => { const ok = await D.attempt(() => D.Store.deleteRow('sales_programs', p.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.go('chuong-trinh'); } return ok; } });
    const kmRows = [];
    const renderKmTbl = () => {
      const box = $('#km-tbl', v); if (!box) return;
      if (!kmRows.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="tbl-wrap" style="margin:8px 0"><table class="tbl"><thead><tr><th>Mã</th><th>Tên CTKM</th><th>Áp dụng</th><th>Đối tượng</th><th>Hình thức</th><th class="r">Giá trị</th><th></th></tr></thead><tbody>${kmRows.map((r, i) => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${r.apply === 'categ' ? 'Danh mục' : 'Brand'}</td><td>${esc(r.obj)}</td><td>${esc(r.kind)}</td><td class="r">${num(r.val)}</td><td><button type="button" class="btn sm" data-krm="${i}">Xoá</button></td></tr>`).join('')}</tbody></table></div>
        <button type="button" class="btn primary sm" id="km-saveall">Lưu tất cả (${kmRows.length} CTKM)</button>`;
      box.querySelectorAll('[data-krm]').forEach(b => { b.onclick = () => { kmRows.splice(Number(b.dataset.krm), 1); renderKmTbl(); }; });
      $('#km-saveall', box)?.addEventListener('click', async () => {
        let n = 0;
        for (const r of kmRows) {
          const obj = r.obj.toLowerCase();
          const brand_id = r.apply === 'brand' ? (S.brands.find(b => b.name.toLowerCase() === obj)?.id || null) : null;
          const categ_id = r.apply === 'categ' ? (S.product_categories.find(c => c.name.toLowerCase() === obj)?.id || null) : null;
          await D.Store.saveRow('sales_programs', { code: r.code, name: r.name, apply: r.apply, brand_id, categ_id, kind: r.kind, reward_percent: r.kind === 'chiet_khau' ? r.val : null, reward_amount: r.kind === 'giam_tien' ? r.val : null, from_date: D.today(), to_date: null, state: 'nhap', min_qty: 0, min_amount: 0 });
          n++;
        }
        D.toast(`Đã lưu ${n} CTKM`, 'good'); await D.refresh(true); D.go('chuong-trinh');
      });
    };
    $('#kq-add', v)?.addEventListener('click', () => {
      const name = ($('#kq-name', v)?.value || '').trim(); if (!name) return D.toast('Nhập tên CTKM', 'bad');
      kmRows.push({ code: nextCode('KM').replace(/\d+$/, m => String(Number(m) + kmRows.length).padStart(m.length, '0')), name, apply: $('#kq-apply', v)?.value || 'brand', obj: ($('#kq-obj', v)?.value || '').trim(), kind: $('#kq-kind', v)?.value || 'chiet_khau', val: Number($('#kq-val', v)?.value || 0) });
      $('#kq-name', v).value = ''; $('#kq-obj', v).value = ''; $('#kq-val', v).value = '';
      renderKmTbl();
    });
    $('#km-gs', v)?.addEventListener('click', () => D.sheet({
      title: 'Dán bảng từ Google Sheet / Excel',
      body: `<p class="small muted">Dán các dòng theo thứ tự cột: <b>Tên CTKM | brand/categ | Tên đối tượng | chiet_khau/giam_tien/tang_hang | Giá trị</b> (ngăn cách bằng Tab hoặc dấu phẩy).</p><textarea name="tsv" rows="6" placeholder="KM Pin M21&#9;brand&#9;YMS&#9;chiet_khau&#9;3"></textarea>`,
      submit: 'Nạp vào bảng',
      onSubmit: fm => {
        const lines = (fm.tsv.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        lines.forEach(ln => {
          const c = ln.includes('\t') ? ln.split('\t') : ln.split(',');
          const name = (c[0] || '').trim(); if (!name || /^tên/i.test(name)) return;
          kmRows.push({ code: nextCode('KM').replace(/\d+$/, m => String(Number(m) + kmRows.length).padStart(m.length, '0')), name, apply: (c[1] || 'brand').trim() === 'categ' ? 'categ' : 'brand', obj: (c[2] || '').trim(), kind: KM_KIND.includes((c[3] || '').trim()) ? (c[3] || '').trim() : 'chiet_khau', val: Number(c[4] || 0) });
        });
        renderKmTbl(); return true;
      }
    }));
    $('#km-xls', v)?.addEventListener('change', async e => {
      const file = e.target.files?.[0]; if (!file || !window.XLSX) return;
      try {
        const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]] || {});
        if (!rows.length) return D.toast('File Excel trống', 'bad');
        let n = 0;
        for (const r of rows) {
          const name = String(r['Tên CTKM'] || r.name || '').trim(); if (!name) continue;
          const apply = String(r['Áp dụng (brand/categ)'] || r.apply || 'brand').trim();
          const kind = String(r['Hình thức (chiet_khau/giam_tien/tang_hang)'] || r.kind || 'chiet_khau').trim();
          const val = Number(r['Giá trị (% hoặc đ)'] || r.value || 0);
          const obj = String(r['Tên đối tượng'] || '').trim().toLowerCase();
          const brand_id = apply === 'brand' ? (S.brands.find(b => b.name.toLowerCase() === obj)?.id || null) : null;
          const categ_id = apply === 'categ' ? (S.product_categories.find(c => c.name.toLowerCase() === obj)?.id || null) : null;
          await D.Store.saveRow('sales_programs', { code: String(r['Mã CTKM'] || nextCode('KM')).trim(), name, apply, brand_id, categ_id, kind, reward_percent: kind === 'chiet_khau' ? val : null, reward_amount: kind === 'giam_tien' ? val : null, from_date: String(r['Từ ngày'] || '').slice(0, 10) || null, to_date: String(r['Đến ngày'] || '').slice(0, 10) || null, state: 'nhap', min_qty: 0, min_amount: 0 });
          n++;
        }
        D.toast(`Đã nạp ${n} CTKM từ Excel`, 'good'); await D.refresh(true); D.go('chuong-trinh');
      } catch (err) { D.toast(err?.message || 'Không đọc được file Excel', 'bad'); }
    });
  }

  // ================= Tab Khách tham gia =================
  function joinsTab(el, p) {
    const mgr = D.isMgr(), me = S.me.id;
    const js = joinsOf(p.id).slice().sort((a, b) => String(b.join_date).localeCompare(String(a.join_date)) || b.id - a.id);
    const canRun = p.state === 'dang_chay' && !expired(p) && !notYet(p);
    const canAdd = mgr || canRun;
    const mine = j => mgr || j.created_by === me;
    // Gợi ý: đơn đã chốt trong kỳ của khách thuộc đối tượng, đạt điều kiện, chưa gắn
    const linked = new Set(js.map(j => j.order_id).filter(Boolean));
    const sugg = !canAdd ? [] : S.orders.filter(o => counted(o) && !linked.has(o.id) && (!p.from_date || o.order_date >= p.from_date) && (!p.to_date || o.order_date <= p.to_date)
      && (mgr || D.salesOf(o) === me) && D.programFits(p, S.customers.find(c => c.id === o.partner_id)) && D.programCheck(p, o).ok)
      .sort((a, b) => b.order_date.localeCompare(a.order_date)).slice(0, 8);
    el.innerHTML = `<div class="pg-joins">
      <div class="pg-jh"><p class="small">${canRun ? 'Đưa khách vào chương trình, gắn đơn áp dụng để tính doanh số và thưởng.' : p.state === 'dang_chay' ? 'Chương trình chưa tới ngày hoặc đã hết hạn.' : `Chương trình đang ở trạng thái ${D.PRG_STATE[p.state].label.toLowerCase()}${mgr ? '' : ', chỉ thêm khách khi đang chạy'}.`}</p>
        ${canAdd ? '<button type="button" class="btn primary sm" data-jadd>+ Thêm khách tham gia</button>' : ''}</div>
      ${sugg.length ? `<div class="pg-sugg"><h3>Đơn đạt điều kiện, chưa gắn <span class="c">${num(sugg.length)}</span></h3>${sugg.map(o => `<div class="pg-srow"><span><b>${esc(o.partner_name)}</b><small>${esc(o.code)} · ${fmtDate(o.order_date)} · ${money(o.total)}</small></span><button type="button" class="btn sm" data-jo="${o.id}">Gắn</button></div>`).join('')}</div>` : ''}
      ${js.length ? `<div class="pg-jl">${js.map(j => { const c = S.customers.find(x => x.id === j.customer_id), o = orderOf(j.order_id); return `<div class="pg-j">
          <div class="pg-j-m"><a href="#/khach-hang/${j.customer_id}"><b>${esc(c?.name || 'Khách đã xoá')}</b></a>
            <small>${o ? `<a href="#/ban-hang/${o.id}">${esc(o.code)}</a>${counted(o) ? '' : ' (chưa chốt)'}` : 'Chưa gắn đơn'} · ${fmtDate(j.join_date)} · ${esc(D.nameOf(j.profile_id) || '')}</small>${j.note ? `<small class="muted">${esc(j.note)}</small>` : ''}</div>
          <div class="pg-j-n"><b class="num">${money(joinRev(j))}</b>${Number(j.reward_value) ? `<small>Thưởng ${money(j.reward_value)}</small>` : ''}</div>
          ${mine(j) ? `<button type="button" class="btn sm ghost" data-jed="${j.id}" aria-label="Sửa dòng tham gia">Sửa</button>` : ''}</div>`; }).join('')}</div>` : '<p class="muted">Chưa có khách tham gia.</p>'}
    </div>`;
    // Màn hẹp (tab lên đầu trang): chỉ vẽ lại tab này để không bị đẩy về tab Thông tin
    const redraw = async () => {
      await D.refresh(true);
      if (!matchMedia('(max-width:1000px)').matches) return D.route();
      const np = progs().find(x => x.id === p.id) || p;
      const c = el.closest('.split')?.querySelector('[data-tab="joins"] .c'); if (c) c.textContent = num(joinsOf(p.id).length);
      joinsTab(el, np);
    };
    const add = $('[data-jadd]', el); if (add) add.onclick = () => joinSheet(p, null, null, redraw);
    $$('[data-jo]', el).forEach(b => { b.onclick = () => { const o = orderOf(Number(b.dataset.jo)); joinSheet(p, null, o, redraw); }; });
    $$('[data-jed]', el).forEach(b => { b.onclick = () => joinSheet(p, js.find(j => j.id === Number(b.dataset.jed)), null, redraw); });
  }

  // Thêm / sửa 1 dòng khách tham gia
  function joinSheet(p, j, preOrder, done) {
    const mgr = D.isMgr();
    let custId = j?.customer_id || preOrder?.partner_id || null;
    D.sheet({
      title: j ? 'Sửa khách tham gia' : 'Thêm khách tham gia', sub: `${esc(p.name)} · ${esc(condText(p))} · ${rewardText(p)}`,
      body: `<div class="form-grid">
        <label class="field wide"><span>Khách hàng</span><input name="cust" placeholder="Gõ tên, mã hoặc số điện thoại" ${j && !mgr ? 'disabled' : ''}></label>
        <p class="small wide pg-fit" hidden></p>
        <label class="field wide"><span>Đơn áp dụng</span><select name="order"></select></label>
        <p class="small wide pg-chk" hidden></p>
        <label class="field"><span>Ngày tham gia</span><input name="jd" type="date" value="${esc(j?.join_date || preOrder?.order_date || D.today())}"></label>
        <label class="field"><span>Doanh số (khi chưa gắn đơn)</span><input name="amt" class="money" inputmode="numeric" value="${D.fmtMoneyInput(j?.sales_amount || 0)}"></label>
        <label class="field"><span>Thưởng / giá trị khuyến mãi</span><input name="rw" class="money" inputmode="numeric" value="${D.fmtMoneyInput(j?.reward_value || 0)}"></label>
        <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" placeholder="vd đã chụp ảnh trưng bày, khách nhận quà ngày...">${esc(j?.note || '')}</textarea></label></div>`,
      submit: j ? 'Lưu' : 'Thêm vào chương trình',
      danger: j ? { label: 'Bỏ khỏi chương trình', run: async () => { const ok = await D.attempt(() => D.Store.deleteRow('program_joins', j.id), 'Đã bỏ khỏi chương trình'); if (ok) await done(); return ok; } } : null,
      onOpen: f => {
        D.moneyBlur(f);
        const fill = () => {
          const c = S.customers.find(x => x.id === custId);
          const fitEl = $('.pg-fit', f);
          fitEl.hidden = !c || D.programFits(p, c);
          fitEl.textContent = c && !D.programFits(p, c) ? `${c.name} không thuộc đối tượng chương trình${mgr ? ' (Quản lý vẫn thêm được)' : ''}.` : '';
          const os = !custId ? [] : S.orders.filter(o => o.partner_id === custId && o.status !== 'huy' && (!p.from_date || o.order_date >= p.from_date) && (!p.to_date || o.order_date <= p.to_date)).sort((a, b) => b.order_date.localeCompare(a.order_date));
          const sel = j?.order_id || preOrder?.id || '';
          f.order.innerHTML = `<option value="">Không gắn đơn (ghi doanh số tay)</option>${os.map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.code)} · ${fmtDate(o.order_date)} · ${money(o.total)}${counted(o) ? '' : ' · chưa chốt'}</option>`).join('')}`;
          check();
        };
        const check = () => {
          const o = orderOf(Number(f.order.value)), el = $('.pg-chk', f);
          f.amt.closest('.field').hidden = !!o;
          if (!o) { el.hidden = true; return; }
          const r = D.programCheck(p, o);
          el.hidden = false; el.classList.toggle('bad', !r.ok);
          el.textContent = r.ok ? `Đạt điều kiện: ${num(r.qty)} cái, ${money(r.amt)} hàng trong phạm vi. Gợi ý thưởng ${money(suggestReward(p, r.amt))}.` : `Chưa đạt điều kiện: mới ${num(r.qty)} cái, ${money(r.amt)} hàng trong phạm vi.`;
          if (!j && r.ok && !D.parseMoney(f.rw.value)) f.rw.value = D.fmtMoneyInput(suggestReward(p, r.amt));
        };
        D.m2o(f.cust, { ...D.REL.customers, items: () => S.customers, value: custId, placeholder: 'Gõ tên, mã hoặc số điện thoại', onPick: c => { custId = c ? c.id : null; fill(); } });
        f.order.onchange = check;
        fill();
      },
      onSubmit: async f => {
        if (!custId) { D.toast('Chọn khách hàng', 'bad'); return false; }
        const oid = Number(f.order.value) || null;
        const row = { id: j?.id, program_id: p.id, customer_id: custId, order_id: oid, join_date: f.jd.value || D.today(), sales_amount: oid ? Number(orderOf(oid)?.total || 0) : D.parseMoney(f.amt.value), reward_value: D.parseMoney(f.rw.value), note: f.note.value.trim() };
        if (!row.id) delete row.id;
        const ok = await D.attempt(() => D.Store.saveRow('program_joins', row), j ? 'Đã lưu' : 'Đã thêm khách vào chương trình');
        if (ok) await done();
        return ok;
      }
    });
  }

  // ================= Báo cáo: chương trình × Sales × khách =================
  function report(v) {
    D.nav = 'chuong-trinh/bao-cao';
    const rows = (S.program_joins || []).map(j => ({ j, p: progs().find(x => x.id === j.program_id), c: S.customers.find(x => x.id === j.customer_id), o: orderOf(j.order_id) })).filter(r => r.p);
    const all = progs();
    const kpi = (k, x, d = '') => `<div class="kpi"><div class="k">${k}</div><div class="v">${x}</div><div class="d">${d}</div></div>`;
    const running = all.filter(p => p.state === 'dang_chay');
    v.innerHTML = `<div class="page-head"><div><h1>Báo cáo chương trình</h1><p class="sub">Sales nào đưa khách nào vào chương trình nào, doanh số và thưởng. Mỗi dòng là 1 lượt tham gia (1 khách hoặc 1 đơn).</p></div><div class="acts"><a class="btn" href="#/chuong-trinh">Danh sách chương trình</a></div></div>
      <div class="kpis">${kpi('Đang chạy', num(running.length), `${num(all.length)} chương trình`)}${kpi('Khách tham gia', num(new Set(rows.map(r => r.j.customer_id)).size), `${num(rows.length)} lượt`)}${kpi('Doanh số', money(sum(rows, r => joinRev(r.j))), 'đơn đã chốt và số ghi tay')}${kpi('Thưởng đã ghi', money(sum(rows, r => Number(r.j.reward_value || 0))), '')}</div>
      <div id="lv" style="margin-top:16px"></div>`;
    const custN = rs => new Set(rs.map(r => r.j.customer_id)).size;
    D.listView($('#lv', v), {
      key: 'program-report', title: 'Báo cáo chương trình', rows: () => rows, rowKey: r => r.j.id,
      rowHref: r => '#/chuong-trinh/' + r.p.id,
      defaultOrder: (a, b) => String(b.j.join_date).localeCompare(String(a.j.join_date)),
      columns: [
        { key: 'prog', label: 'Chương trình', get: r => r.p.name, render: r => `<b>${esc(r.p.name)}</b>` },
        { key: 'cust', label: 'Khách hàng', get: r => r.c?.name || '' },
        { key: 'sales', label: 'Sales', get: r => D.nameOf(r.j.profile_id) || 'Chưa rõ', phoneAlways: true },
        { key: 'order', label: 'Đơn', get: r => r.o?.code || '' },
        { key: 'date', label: 'Ngày', get: r => r.j.join_date, fmt: fmtDate },
        { key: 'ncust', label: 'Số khách', get: () => 1, align: 'r', fmt: num, agg: custN },
        { key: 'rev', label: 'Doanh số', get: r => joinRev(r.j), align: 'r', sum: true },
        { key: 'rw', label: 'Thưởng', get: r => Number(r.j.reward_value || 0), align: 'r', sum: true },
        { key: 'grp', label: 'Nhóm khách', get: r => r.c?.cust_group || '', optional: 'hide' },
        { key: 'prov', label: 'Tỉnh', get: r => r.c?.province || '', optional: 'hide' }
      ],
      searchFields: [{ key: 'prog', label: 'Chương trình', get: r => [r.p.name, r.p.code] }, { key: 'cust', label: 'Khách', get: r => [r.c?.name, r.c?.code] }, { key: 'sales', label: 'Sales', get: r => D.nameOf(r.j.profile_id) }],
      staff: { of: r => r.j.profile_id, group: 'Sales' },
      filters: [
        { key: 'run', group: 'Chương trình', label: 'Chương trình đang chạy', fn: r => r.p.state === 'dang_chay' },
        ...all.map(p => ({ key: 'p:' + p.id, group: 'Chương trình', label: p.name, fn: r => r.p.id === p.id })),
        { key: 'o', group: 'Đơn', label: 'Có gắn đơn', fn: r => !!r.o }, { key: 'no', group: 'Đơn', label: 'Chưa gắn đơn', fn: r => !r.o },
        ...D.dateFilters(r => r.j.join_date)
      ],
      groupBys: [{ key: 'prog', label: 'Chương trình', get: r => r.p.name }, { key: 'sales', label: 'Sales', get: r => D.nameOf(r.j.profile_id) || 'Chưa rõ' }, { key: 'cust', label: 'Khách hàng', get: r => r.c?.name || '' },
        { key: 'grp', label: 'Nhóm khách', get: r => r.c?.cust_group || 'Chưa phân nhóm' }, { key: 'prov', label: 'Tỉnh', get: r => r.c?.province || 'Chưa rõ' }, ...D.dateGroups('date', 'Ngày tham gia', r => r.j.join_date)],
      presets: [
        { label: 'Doanh số theo chương trình', view: 'graph', gv: { x: 'prog', m: 'rev', type: 'hbar' } },
        { label: 'Doanh số theo Sales', view: 'graph', gv: { x: 'sales', m: 'rev', type: 'hbar' } },
        { label: 'Chương trình × Sales', view: 'pivot', pv: { rows: ['prog'], cols: ['sales'], m: 'rev' } },
        { label: 'Số khách theo chương trình và Sales', view: 'pivot', pv: { rows: ['prog'], cols: ['sales'], m: 'ncust' } }
      ],
      pivotRow: 'prog', pivotCol: 'sales', pivotMeasure: 'rev', graphX: 'prog', graphType: 'hbar'
    });
  }

  D.routes['chuong-trinh'] = (v, [b]) => (b === 'moi' ? form(v, null, false) : b === 'moi-km' ? form(v, null, true) : b === 'bao-cao' ? report(v) : b ? form(v, Number(b)) : list(v));
})();
