// Bản 9.1: Danh mục cấu hình được (nhóm khách, nguồn khách, chành xe), chính sách công nợ,
// hạn mức / số ngày nợ áp cho từng khách (giống hàm SQL customer_debt_terms + customer_debt_state ở supabase/11),
// tốc độ thanh toán của khách.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S } = D;

  D.MASTER_KIND = {
    nhom_khach: { label: 'Nhóm khách', one: 'nhóm khách', field: 'cust_group', hint: 'Mỗi nhóm có thể có hạn mức nợ và số ngày được nợ riêng. Ô trên hồ sơ khách vẫn ghi đè được.' },
    nguon_khach: { label: 'Nguồn khách', one: 'nguồn khách', field: 'source', hint: 'Khách đến từ đâu, để biết kênh nào mang về nhiều khách.' },
    chanh_xe: { label: 'Chành xe', one: 'chành xe', field: 'chanh_name', hint: 'Chọn chành trên hồ sơ khách thì app tự điền SĐT và chỗ gửi hàng.' }
  };
  const pick = (...a) => a.find(x => x !== null && x !== undefined && x !== '');

  // Hạn mức, số ngày được nợ: ô trên hồ sơ khách > nhóm khách > mặc định
  D.debtTerms = c => {
    const pol = S.settings?.debt_policy || {};
    const g = (S.master_items || []).find(m => m.kind === 'nhom_khach' && m.name === c?.cust_group)?.data || {};
    // Trần: sales đổi nhóm cho khách thì giữ mức nợ cũ nếu nhóm mới được nợ nhiều hơn (SQL 58)
    const thap = (v, tran) => (tran == null ? v : v == null || Number(tran) < Number(v) ? Number(tran) : v);
    const limN = pick(g.debt_limit, pol.limit), daysN = pick(g.debt_days, pol.days), lim = pick(c?.debt_limit, thap(limN, c?.tran_no_tien)), days = pick(c?.debt_days, thap(daysN, c?.tran_no_ngay));
    const giuL = c?.debt_limit == null && lim != null && lim !== limN, giuD = c?.debt_days == null && days != null && days !== daysN;
    const from = v => giuL ? 'giữ mức trước khi đổi nhóm' : (v === undefined ? '' : c?.debt_limit != null && v === c.debt_limit ? 'hồ sơ khách' : g.debt_limit != null && v === g.debt_limit ? 'nhóm ' + c.cust_group : 'mặc định');
    return {
      mode: pol.mode || 'canh_bao', limit: lim == null ? null : Number(lim), days: days == null ? null : Number(days),
      limitFrom: lim == null ? '' : from(lim),
      daysFrom: days == null ? '' : giuD ? 'giữ mức trước khi đổi nhóm' : c?.debt_days != null && days === c.debt_days ? 'hồ sơ khách' : g.debt_days != null && days === g.debt_days ? 'nhóm ' + c.cust_group : 'mặc định'
    };
  };

  // Công nợ hiện tại + đơn nợ cũ nhất (tiền thu trừ vào đơn cũ nhất trước), bỏ qua 1 đơn (đơn đang sửa)
  D.debtState = (cid, skipId) => {
    const r = D.calc.ledger('customer')[cid];
    if (!r) return { balance: 0, oldest: null, oldestDays: 0 };
    let paid = r.credit, run = 0, total = 0, oldest = null;
    r.docs.filter(d => d.id !== skipId).slice().sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id).forEach(d => {
      total += Number(d.total); run += Number(d.total);
      if (!oldest && run > paid + 0.5) oldest = d.order_date;
    });
    return { balance: total - paid, oldest, oldestDays: oldest ? D.daysSince(oldest) : 0 };
  };

  // Kiểm 1 khách khi chốt thêm 1 đơn số tiền add: vượt hạn mức? có nợ quá hạn?
  D.debtCheck = (c, add = 0, skipId = null) => {
    if (!c) return null;
    const t = D.debtTerms(c), s = D.debtState(c.id, skipId);
    const after = s.balance + Number(add || 0);
    const over = t.limit != null && t.limit > 0 && after > t.limit + 0.5;
    const late = t.days != null && s.balance > 0.5 && s.oldestDays > t.days;
    return { ...t, ...s, after, over, late, bad: over || late };
  };

  // Tốc độ thanh toán: mỗi đơn đã trả đủ mất bao nhiêu ngày (tiền thu trừ vào đơn cũ nhất trước)
  D.payStats = cid => {
    const r = D.calc.ledger('customer')[cid];
    if (!r || !r.docs.length) return { n: 0, avg: null, onTime: null };
    const docs = r.docs.slice().sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id).map(d => ({ d, left: Number(d.total) }));
    const pays = r.pays.map(p => ({ date: String(p.pay_date).slice(0, 10), amt: Number(p.amount) * D.paySign(p, 'customer') })).sort((a, b) => a.date.localeCompare(b.date));
    const days = [];
    let i = 0;
    pays.forEach(p => {
      let a = p.amt;
      if (a <= 0) return;
      while (a > 0.5 && i < docs.length) {
        const x = docs[i], k = Math.min(a, x.left);
        x.left -= k; a -= k;
        if (x.left <= 0.5) { x.so = Math.max(0, Math.round((new Date(p.date) - new Date(x.d.order_date)) / 864e5)); days.push(x.so); i++; }
      }
    });
    const lim = D.debtTerms(S.customers.find(c => c.id === cid)).days;
    return { n: days.length, avg: days.length ? Math.round(days.reduce((s, x) => s + x, 0) / days.length) : null, onTime: days.length && lim != null ? days.filter(x => x <= lim).length / days.length : null, limit: lim, ds: docs.map(x => ({ ngay: x.d.order_date, so: x.so ?? null })) };
  };
  // Đề nghị hệ số K theo lịch sử mua và trả trong app (12 tháng gần nhất). K = 5 là quyết định riêng, app không tự đề nghị
  D.goiYK = c => {
    const s = D.payStats(c.id), ds = s.ds || []; if (!ds.length) return { k: 0.5, vi: 'Chưa có đơn trong app' };
    const dau = ds.reduce((m, x) => (x.ngay < m ? x.ngay : m), ds[0].ngay), lui = n => { const d = new Date(D.today() + 'T12:00:00'); d.setMonth(d.getMonth() - n); return D.ymd(d); }, tu = `mua từ ${dau.slice(5, 7)}/${dau.slice(0, 4)}`;
    if (dau > lui(6)) return { k: 0.5, vi: `Chưa đủ 6 tháng, ${tu}` };
    if (!s.n && !ds.some(x => x.so == null && D.daysSince(x.ngay) > (s.limit ?? 0))) return { k: 0.5, vi: `Chưa trả đủ đơn nào, ${tu}` };
    if (s.limit == null) return { k: 0.5, vi: 'Chưa ghi số ngày được nợ nên chưa xét được' };
    const moi = ds.filter(x => x.so == null || x.ngay >= lui(12)), gan = moi.length ? moi : ds, tre = Math.max(0, ...gan.map(x => (x.so ?? D.daysSince(x.ngay)) - s.limit));
    return { k: tre <= 7 ? 3 : tre <= 15 ? 1 : 0.5, vi: `${tu[0].toUpperCase() + tu.slice(1)}, ${tre ? `trễ nhiều nhất ${num(tre)} ngày` : 'trả đúng hạn'}` };
  };

  // Khung báo nợ dùng chung (form đơn, hồ sơ khách)
  // GY_1226_1209: câu cảnh báo nợ ngắn trong đơn bán
  D.debtGon = (c, add = 0, skipId = null) => {
    const k = D.debtCheck(c, add, skipId); if (!k || !k.bad) return '';
    const vi = [k.late ? `Nợ ${num(k.oldestDays)} ngày (hạn ${num(k.days)} ngày)` : '', k.over ? `${add ? 'Cộng đơn này n' : 'N'}ợ ${money(add ? k.after : k.balance)}, hạn mức ${money(k.limit)}` : ''].filter(Boolean).join('. ');
    return `${vi}. ${k.mode !== 'chan' ? 'Xin ý kiến quản lý hoặc ghi bảo lãnh nợ trước khi chốt.' : D.isMgr() ? 'Nhân viên không chốt được, Quản lý chốt được.' : 'Thu bớt nợ hoặc nhờ Quản lý chốt.'}`;
  };
  D.debtBanner = (c, add = 0, skipId = null) => {
    const k = D.debtCheck(c, add, skipId);
    if (!k || !k.bad) return '';
    const why = [
      k.over ? `vượt hạn mức nợ ${money(k.limit)} (đang nợ ${money(k.balance)}${add ? `, cộng đơn này thành ${money(k.after)}` : ''})` : '',
      k.late ? `có đơn nợ ${num(k.oldestDays)} ngày, quá ${num(k.days)} ngày được nợ` : ''
    ].filter(Boolean).join('; ');
    const block = k.mode === 'chan' && !D.isMgr();
    return `<div class="banner ${block ? 'bad' : 'warn'}">${D.icon ? D.icon('alert') : ''}<span><b>Khách ${esc(why)}.</b> ${block ? 'Bạn không chốt được đơn này. Thu bớt nợ trước hoặc nhờ Quản lý chốt.' : k.mode === 'chan' ? 'Nhân viên sẽ không chốt được đơn, Quản lý vẫn chốt được.' : 'Xử lý trước khi lưu đơn xuất bán mới: đề xuất với quản lý trực tiếp để xin ý kiến, hoặc ghi bảo lãnh nợ cho khách kèm lịch thanh toán bạn chấp nhận được.'}</span></div>`;
  };

  const usedBy = (kind, name) => S.customers.filter(c => c[D.MASTER_KIND[kind].field] === name).length;

  // ================= Danh mục khách hàng =================
  function masterPage(v, params) {
    D.nav = 'cau-hinh/danh-muc';
    const mgr = D.isMgr();
    const f = D.filter('mst', { k: 'nhom_khach' });
    if (params?.get('k') && D.MASTER_KIND[params.get('k')]) f.k = params.get('k');
    const K = D.MASTER_KIND[f.k];
    v.innerHTML = `<div class="page-head"><div><h1>Danh mục khách hàng</h1><p class="sub">Các lựa chọn dùng trên hồ sơ khách. ${esc(K.hint)}${mgr ? '' : ' Chỉ Quản lý sửa được danh mục.'}</p></div></div>
      <div class="seg mst-seg" role="group" aria-label="Danh mục và danh sách khách">
        ${Object.entries(D.MASTER_KIND).map(([k, x]) => `<button type="button" data-k="${k}" aria-pressed="${f.k === k}">${esc(x.label)}</button>`).join('')}
        <a href="#/khach-hang">Danh sách khách</a></div>
      <div id="lv"></div>`;
    $$('[data-k]', v).forEach(b => { b.onclick = () => { f.k = b.dataset.k; history.replaceState(null, '', '#/cau-hinh/danh-muc?k=' + f.k); masterPage(v); }; });
    const rows = () => (S.master_items || []).filter(m => m.kind === f.k);
    const cols = [
      { key: 'name', label: 'Tên', get: m => m.name, render: m => `<b>${esc(m.name)}</b>${m.active === false ? ' ' + D.pill('Ngừng dùng', 'var(--gray)') : ''}`, required: true },
      ...(f.k === 'nhom_khach' ? [
        { key: 'lim', label: 'Hạn mức tiền nợ', get: m => Number(m.data?.debt_limit) || 0, align: 'r', render: m => (m.data?.debt_limit ? money(m.data.debt_limit) : '<span class="muted">theo mặc định</span>') },
        { key: 'days', label: 'Số ngày được nợ', get: m => Number(m.data?.debt_days) || 0, align: 'r', render: m => (m.data?.debt_days != null && m.data.debt_days !== '' ? num(m.data.debt_days) + ' ngày' : '<span class="muted">theo mặc định</span>') }] : []),
      ...(f.k === 'chanh_xe' ? [{ key: 'ph', label: 'SĐT', get: m => m.data?.phone || '' }, { key: 'ad', label: 'Chỗ gửi hàng', get: m => m.data?.address || '', cls: 'clip' }] : []),
      { key: 'used', label: 'Số khách', get: m => usedBy(f.k, m.name), align: 'r', fmt: num },
      { key: 'seq', label: 'Thứ tự', get: m => m.seq || 0, align: 'r', optional: 'hide' }
    ];
    D.listView($('#lv', v), {
      key: 'mst-' + f.k, title: K.label, hideTitle: true,
      actions: mgr ? `<button type="button" class="btn primary" id="mnew">+ Thêm ${esc(K.one)}</button>` : '',
      rows, columns: cols, onRow: m => itemSheet(f.k, m, () => masterPage(v)),
      defaultOrder: (a, b) => (a.seq || 0) - (b.seq || 0) || a.name.localeCompare(b.name, 'vi'),
      searchFields: [{ key: 'name', label: 'Tên', get: m => m.name }],
      filters: [{ key: 'on', group: 'Trạng thái', label: 'Đang dùng', fn: m => m.active !== false }, { key: 'off', group: 'Trạng thái', label: 'Ngừng dùng', fn: m => m.active === false }],
      defaultFilters: ['on']
    });
    const nb = $('#mnew', v); if (nb) nb.onclick = () => itemSheet(f.k, null, () => masterPage(v));
  }

  function itemSheet(kind, m, after) {
    const K = D.MASTER_KIND[kind], mgr = D.isMgr(), isNew = !m, d = m?.data || {};
    const dis = mgr ? '' : 'disabled';
    D.sheet({
      title: isNew ? `Thêm ${K.one}` : m.name,
      sub: isNew ? '' : `${num(usedBy(kind, m.name))} khách đang dùng. Đổi tên thì hồ sơ các khách này đổi theo.`,
      submit: mgr ? 'Lưu' : 'Đóng',
      body: `<div class="form-grid">
        <label class="field wide"><span>Tên<i class="req" aria-hidden="true">*</i></span><input name="name" required value="${esc(m?.name || '')}" ${dis}></label>
        ${kind === 'nhom_khach' ? `<label class="field"><span>Hạn mức tiền nợ</span><input name="lim" class="money" inputmode="numeric" value="${D.fmtMoneyInput(d.debt_limit ?? '')}" placeholder="theo mặc định" ${dis}></label>
          <label class="field"><span>Số ngày được nợ</span><input name="days" inputmode="numeric" value="${esc(d.debt_days ?? '')}" placeholder="theo mặc định" ${dis}></label>` : ''}
        ${kind === 'chanh_xe' ? `<label class="field"><span>SĐT chành</span><input name="phone" type="tel" inputmode="tel" value="${esc(d.phone || '')}" ${dis}></label>
          <label class="field wide"><span>Chỗ gửi hàng</span><input name="address" value="${esc(d.address || '')}" placeholder="Bến xe, kho chành" ${dis}></label>` : ''}
        <label class="field"><span>Thứ tự hiện</span><input name="seq" inputmode="numeric" value="${esc(m?.seq ?? 10)}" ${dis}></label>
        ${isNew ? '' : `<label class="check field"><input type="checkbox" name="active" ${m.active !== false ? 'checked' : ''} ${dis}> Đang dùng</label>`}
        <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" ${dis}>${esc(m?.note || '')}</textarea></label></div>`,
      danger: mgr && !isNew && !usedBy(kind, m.name) ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá "${m.name}"?`, 'Chưa khách nào dùng mục này.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('master_items', m.id), 'Đã xoá');
        if (ok) { await D.refresh(true); after?.(); }
        return ok;
      } } : null,
      onSubmit: async form => {
        if (!mgr) return true;
        const name = form.name.value.trim();
        if (!name) { D.toast('Nhập tên', 'bad'); form.name.focus(); return false; }
        const data = { ...d };
        if (kind === 'nhom_khach') {
          const lim = D.parseMoney(form.lim.value), dd = form.days.value.trim();
          data.debt_limit = form.lim.value.trim() && lim > 0 ? lim : null;
          data.debt_days = dd === '' ? null : Math.max(0, parseInt(dd, 10) || 0);
        }
        if (kind === 'chanh_xe') { data.phone = form.phone.value.trim(); data.address = form.address.value.trim(); }
        const row = { id: m?.id, kind, name, seq: parseInt(form.seq.value, 10) || 10, data, note: form.note.value.trim(), active: isNew ? true : form.active.checked };
        const ok = await D.attempt(() => D.Store.saveRow('master_items', row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (!ok) return false;
        await D.refresh(true); after?.();
        return true;
      }
    });
  }

  // ================= Chính sách công nợ =================
  function debtPolicyPage(v) {
    D.nav = 'cau-hinh/cong-no';
    const pol = { mode: 'canh_bao', limit: null, days: 30, ...(S.settings?.debt_policy || {}) };
    const groups = (S.master_items || []).filter(m => m.kind === 'nhom_khach' && m.active !== false).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    // Khách chưa đặt K, rồi khách có K khác đề nghị, rồi tới khách còn lại
    const thuTu = x => (!x.c.he_so_no ? 0 : Number(x.c.he_so_no) !== x.g.k ? 1 : 2), dsK = D.nhieuNganh() ? S.customers.filter(c => c.active !== false).map(c => ({ c, g: D.goiYK(c) })).sort((a, b) => thuTu(a) - thuTu(b) || b.g.k - a.g.k || a.c.name.localeCompare(b.c.name, 'vi')) : [];
    const custs = S.customers.map(c => ({ c, k: D.debtCheck(c) })).filter(x => x.k.bad).sort((a, b) => b.k.balance - a.k.balance);
    v.innerHTML = `<div class="page-head"><div><h1>Chính sách công nợ</h1><p class="sub">Mỗi khách được nợ tối đa bao nhiêu và trong bao nhiêu ngày. App lấy theo thứ tự: ô trên hồ sơ khách, rồi theo nhóm khách, cuối cùng là mức mặc định dưới đây.</p></div></div>
      <form class="card dp-form" novalidate>
        <h2>Mức mặc định</h2>
        <div class="form-grid">
          <label class="field"><span>Hạn mức tiền nợ mặc định</span><input name="limit" class="money" inputmode="numeric" value="${D.fmtMoneyInput(pol.limit ?? '')}" placeholder="Không giới hạn"></label>
          <label class="field"><span>Số ngày được nợ mặc định</span><input name="days" inputmode="numeric" value="${esc(pol.days ?? '')}" placeholder="Không giới hạn"></label>
        </div>
        <fieldset class="dp-mode"><legend>Khi khách vượt hạn mức hoặc có nợ quá hạn</legend>
          <label class="radio"><input type="radio" name="mode" value="canh_bao" ${pol.mode !== 'chan' ? 'checked' : ''}><span><b>Chỉ nhắc</b><small>Form đơn hiện khung cảnh báo, vẫn chốt đơn được.</small></span></label>
          <label class="radio"><input type="radio" name="mode" value="chan" ${pol.mode === 'chan' ? 'checked' : ''}><span><b>Chặn nhân viên chốt đơn</b><small>Nhân viên không xác nhận được đơn. Quản lý vẫn chốt được.</small></span></label>
        </fieldset>
        <div class="actbar"><button type="submit" class="btn primary">Lưu chính sách</button></div>
      </form>
      ${D.nhieuNganh() ? `<form class="card dp-form dp-ct" novalidate><h2>Hạn mức tiền nợ app tự cấp</h2><p class="small muted">Mục tiêu năm : 360 x số ngày được nợ x hệ số uy tín (K). Ví dụ mục tiêu 500 triệu, nợ 30 ngày, K = 1: hạn mức ${money(D.hanMucTu(500e6, 30, 1))}. App cấp khi kế hoạch năm của sales đã chốt, hoặc khi chính người giao chỉ tiêu đặt mục tiêu cho khách.</p>
        <ul class="k-nghia">${D.K_NO.map(([, t, g]) => `<li><b>${t}</b>${esc(g)}</li>`).join('')}</ul>
        <h3>Hệ số uy tín (K) từng khách</h3><p class="small muted">App đề nghị theo lịch sử mua và trả trong app. Khách quen từ trước khi dùng app thì chọn lại cho đúng. Chưa đặt thì tính 0,5.</p>
        <div class="k-ds">${dsK.map(({ c, g }) => `<label data-kid="${c.id}"><span><b>${esc(c.name)}</b><small>${esc(g.vi)}. Đề nghị ${String(g.k).replace('.', ',')}</small></span><select aria-label="Hệ số uy tín (K) ${esc(c.name)}" ${D.giaoCty() ? '' : 'disabled'}><option value="">Chưa đặt</option>${D.K_NO.map(([k, t]) => `<option value="${k}" ${Number(c.he_so_no) === Number(k) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('') || '<p class="muted">Chưa có khách.</p>'}</div>
        ${D.giaoCty() ? '<div class="actbar"><button type="button" class="btn" data-k-goi>Điền đề nghị cho khách chưa đặt</button><button type="submit" class="btn primary">Lưu hệ số uy tín (K)</button></div>' : `<p class="small muted">${esc(D.chuCty())} hệ số uy tín (K).</p>`}</form>` : ''}
      <div class="card"><h2>Theo nhóm khách</h2>${groups.length ? `<div class="list">${groups.map(g => `<a class="item" href="#/cau-hinh/danh-muc?k=nhom_khach"><span class="main"><b>${esc(g.name)}</b><span>${num(usedBy('nhom_khach', g.name))} khách</span></span><span class="side"><b>${g.data?.debt_limit ? money(g.data.debt_limit) : '<span class="muted">mặc định</span>'}</b><small>${g.data?.debt_days != null && g.data.debt_days !== '' ? num(g.data.debt_days) + ' ngày' : 'mặc định'}</small></span></a>`).join('')}</div>` : '<p class="muted">Chưa có nhóm khách.</p>'}
        <p class="small">Sửa hạn mức từng nhóm ở <a href="#/cau-hinh/danh-muc?k=nhom_khach">Danh mục khách hàng</a>.</p></div>
      <div class="card"><h2>Khách đang vượt (${num(custs.length)})</h2>${custs.length ? `<div class="list">${custs.slice(0, 50).map(({ c, k }) => `<a class="item" href="#/khach-hang/${c.id}"><span class="main"><b>${esc(c.name)}</b><span>${[k.over ? `vượt hạn mức ${money(k.limit)}` : '', k.late ? `nợ cũ ${num(k.oldestDays)} ngày (được ${num(k.days)})` : ''].filter(Boolean).join(' · ')}</span></span><span class="side"><b class="owe">${money(k.balance)}</b><small>${esc(D.ownerName(c) || '')}</small></span></a>`).join('')}</div>` : '<p class="muted">Không khách nào vượt.</p>'}</div>`;
    const ct = $('.dp-ct', v); if (ct && D.giaoCty()) {
      const hang = () => $$('[data-kid]', ct).map(h => ({ h, o: $('select', h), x: dsK.find(z => z.c.id === Number(h.dataset.kid)) })), doi = () => hang().filter(r => (Number(r.o.value) || null) !== (Number(r.x.c.he_so_no) || null));
      const danh = () => hang().forEach(r => r.h.classList.toggle('doi', (Number(r.o.value) || null) !== (Number(r.x.c.he_so_no) || null)));
      ct.onchange = danh;
      $('[data-k-goi]', ct).onclick = () => { const t = hang().filter(r => !r.o.value); t.forEach(r => { r.o.value = String(r.x.g.k); }); danh(); D.toast(t.length ? `Đã điền ${num(t.length)} khách, xem lại rồi bấm Lưu` : 'Khách nào cũng đã có hệ số uy tín (K)'); };
      ct.onsubmit = async e => { e.preventDefault(); const t = doi(); if (!t.length) return D.toast('Chưa đổi hệ số uy tín (K) của khách nào');
        if (!(await D.confirm(`Lưu hệ số uy tín (K) cho ${num(t.length)} khách?`, 'Khách đã có mục tiêu năm được duyệt thì hạn mức tiền nợ tính lại ngay. Khách khác giữ nguyên.', 'Lưu hệ số uy tín (K)', false))) return;
        if (await D.attempt(async () => { for (const r of t) await D.Store.saveRow('customers', { id: r.x.c.id, he_so_no: Number(r.o.value) || null }); return true; }, `Đã lưu ${num(t.length)} khách`)) { await D.refresh(true); D.route(); } else await D.refresh(true); };
    }
    const form = $('.dp-form:not(.dp-ct)', v);
    // Từ SQL 58 chỉ người giao chỉ tiêu đổi chính sách nợ
    if (D.nhieuNganh() && !D.giaoCty()) { $$('input,button', form).forEach(x => { x.disabled = true; }); $('.actbar', form).innerHTML = `<p class="small muted">${esc(D.chuCty())} chính sách nợ.</p>`; return; }
    D.moneyBlur?.(form);
    form.onsubmit = async e => {
      e.preventDefault();
      const lim = D.parseMoney(form.limit.value), dd = form.days.value.trim();
      const val = { mode: form.mode.value, limit: form.limit.value.trim() && lim > 0 ? lim : null, days: dd === '' ? null : Math.max(0, parseInt(dd, 10) || 0) };
      if (await D.attempt(() => D.Store.saveSetting('debt_policy', val), 'Đã lưu chính sách công nợ')) { await D.refresh(true); debtPolicyPage(v); }
    };
  }

  D.routes['cau-hinh'] = (v, [b], params) => (b === 'cong-no' ? (D.isMgr() ? debtPolicyPage(v) : D.go('cau-hinh/danh-muc')) : masterPage(v, params));
})();
