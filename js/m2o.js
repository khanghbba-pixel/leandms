// Ô chọn kiểu many2one của Odoo: gõ để tìm, gợi ý tối đa 8 dòng, "Tìm thêm...", "Tạo "xxx"" (tạo nhanh), "Tạo và sửa..." (mở biểu mẫu nhỏ)
// Dùng: D.m2o(input, { items, label, sub, value, onPick, create, createEdit, href, allowFree, placeholder })
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, norm } = D;
  const LIMIT = 8;
  let openMenu = null; // chỉ 1 danh sách mở cùng lúc

  const hit = (q, text) => { q = norm(q).trim(); if (!q) return true; const h = norm(text); return q.split(/\s+/).every(w => h.includes(w)); };

  // Hộp thoại riêng (không dùng #modal vì ô chọn có thể nằm sẵn trong 1 bảng trượt)
  function dialog({ title, body, submit = 'Lưu', onSubmit, onOpen, wide = false, xl = false }) {
    const wrap = document.createElement('div');
    wrap.className = 'scrim m2o-scrim';
    wrap.innerHTML = `<form class="sheet ${wide ? 'wide' : ''} ${xl ? 'm2o-xl' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <h2>${esc(title)}</h2><div style="height:12px"></div>${body}
      <div class="foot"><button type="button" class="btn" data-close>Huỷ bỏ</button>${onSubmit ? `<button class="btn primary" type="submit">${esc(submit)}</button>` : ''}</div></form>`;
    document.body.append(wrap);
    const form = $('form', wrap);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    $('[data-close]', wrap).onclick = close;
    form.onsubmit = async e => {
      e.preventDefault(); e.stopPropagation();
      if (!onSubmit) return;
      const btn = $('button[type=submit]', form); btn.disabled = true;
      try { if (await onSubmit(form)) close(); } finally { btn.disabled = false; }
    };
    onOpen?.(form, close);
    setTimeout(() => $('input:not([type=checkbox]):not([type=hidden]),select,textarea', form)?.focus(), 30);
    return { form, close };
  }
  D.m2oDialog = dialog;

  const fieldHtml = (f, val) => {
    const v = val ?? '';
    const cls = `field ${f.wide ? 'wide' : ''}`;
    if (f.type === 'select') return `<label class="${cls}"><span>${esc(f.label)}</span><select name="${f.key}">${f.options.map(([k, t]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    if (f.type === 'money') return `<label class="${cls}"><span>${esc(f.label)}</span><input name="${f.key}" class="money" inputmode="numeric" value="${D.fmtMoneyInput(v)}" placeholder="0"></label>`;
    if (f.type === 'textarea') return `<label class="${cls}"><span>${esc(f.label)}</span><textarea name="${f.key}" rows="2">${esc(v)}</textarea></label>`;
    return `<label class="${cls}"><span>${esc(f.label)}${f.required ? ' *' : ''}</span><input name="${f.key}" ${f.type === 'tel' ? 'type="tel" inputmode="tel"' : f.type === 'email' ? 'type="email"' : ''} value="${esc(v)}"></label>`;
  };
  const readFields = (form, fields) => Object.fromEntries(fields.map(f => {
    const el = form[f.key];
    const raw = el ? el.value.trim() : '';
    return [f.key, f.type === 'money' ? D.parseMoney(raw) : raw];
  }));

  D.m2o = (input, o) => {
    const label = o.label || (r => r.name);
    const sub = o.sub || (() => '');
    const find = id => (id == null || id === '' ? null : o.items().find(r => String(r.id) === String(id)) || null);
    let cur = find(o.value);
    if (cur && !input.value) input.value = label(cur);
    input.autocomplete = 'off';
    input.removeAttribute('list');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    if (o.placeholder) input.placeholder = o.placeholder;
    const ro = input.disabled || input.readOnly;

    // Khung: ô nhập + nút mở danh sách + nút mở hồ sơ
    const box = document.createElement('span');
    box.className = 'm2o' + (ro ? ' ro' : '');
    input.replaceWith(box);
    box.append(input);
    const caret = document.createElement('button');
    caret.type = 'button'; caret.className = 'm2o-caret'; caret.tabIndex = -1; caret.setAttribute('aria-label', 'Mở danh sách');
    caret.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const link = document.createElement('a');
    link.className = 'm2o-open'; link.title = 'Mở hồ sơ'; link.setAttribute('aria-label', 'Mở hồ sơ');
    // Bản 9.1: nút chữ "Xem" + mũi tên thay icon mở cửa sổ (icon nhỏ khó hiểu, khó bấm trên điện thoại)
    link.innerHTML = '<span class="m2o-open-t">Xem</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (!ro) box.append(caret);
    if (o.href) box.append(link);
    const syncLink = () => { if (!o.href) return; link.hidden = !cur; if (cur) link.href = o.href(cur); };
    syncLink();
    if (ro) return { get value() { return cur; }, set() {}, el: box };

    const menu = document.createElement('ul');
    menu.className = 'm2o-menu glass-solid';
    menu.setAttribute('role', 'listbox');
    let opts = [], active = -1, silent = false;

    // Bản 9.1: điện thoại luôn mở danh sách phía dưới ô nhập, không lật lên/xuống khi bàn phím đang trượt (gây giật)
    const touchUI = matchMedia('(pointer:coarse) and (max-width:900px)').matches;
    let raf = 0;
    const placeSoon = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; if (menu.isConnected) place(); }); };
    const place = () => {
      if (menu.parentElement?.classList.contains('m2o-bang')) { menu.removeAttribute('style'); return; }
      const r = input.getBoundingClientRect();
      if (touchUI) {
        const vv = window.visualViewport, vh = vv ? vv.height + vv.offsetTop : window.innerHeight;
        menu.style.bottom = ''; menu.style.top = (r.bottom + 4) + 'px';
        menu.style.maxHeight = Math.max(140, Math.min(320, vh - r.bottom - 12)) + 'px';
        menu.style.minWidth = r.width + 'px'; menu.style.left = Math.max(8, r.left) + 'px';
        return;
      }
      // iPhone: bàn phím không làm innerHeight nhỏ lại, phải lấy vùng nhìn thấy (visualViewport) để danh sách không chui dưới bàn phím
      const vv = window.visualViewport, vh = vv ? vv.height + vv.offsetTop : window.innerHeight;
      const below = vh - r.bottom;
      menu.style.maxHeight = Math.min(320, Math.max(160, (below < 260 && r.top > below ? r.top : below) - 12)) + 'px';
      menu.style.minWidth = Math.max(r.width, 240) + 'px';
      menu.style.left = Math.min(r.left, window.innerWidth - Math.max(r.width, 240) - 8) + 'px';
      if (below < 260 && r.top > below) { menu.style.top = ''; menu.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
      else { menu.style.bottom = ''; menu.style.top = (r.bottom + 4) + 'px'; }
    };
    // GY_1226_1014: ô chọn khách, NCC trên điện thoại mở bảng riêng, danh sách đứng yên, không chạy theo bàn phím
    const coDinh = !!o.coDinh && touchUI;
    let bang = null;
    if (coDinh) input.inputMode = 'none';
    const close = () => {
      if (!bang && !menu.isConnected) return;
      menu.remove();
      if (bang) { bang.remove(); bang = null; }
      input.setAttribute('aria-expanded', 'false'); if (openMenu === api) openMenu = null;
    };
    const moBang = () => {
      if (bang) return;
      bang = document.createElement('div');
      bang.className = 'm2o-bang';
      bang.innerHTML = `<div class="m2o-bang-dau"><input type="text" autocomplete="off" aria-label="Tìm" placeholder="${esc(input.placeholder)}"><button type="button" class="btn">Đóng</button></div>${o.demTen ? `<div class="m2o-bang-so"><span data-so></span>${o.createEdit ? '<button type="button" data-moi>Thêm mới</button>' : ''}</div>` : ''}`;
      document.body.append(bang);
      const q = $('input', bang);
      q.value = cur ? '' : input.value;
      bang.append(menu);
      render(!q.value);
      if (!o.xemDs) q.focus();   // GY_1226_1094, 1095: danh sách ngắn thì mở ra là chọn, chạm ô tìm mới bật bàn phím
      q.addEventListener('input', () => { input.value = q.value; input.dispatchEvent(new Event('input', { bubbles: true })); });
      q.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); if (active >= 0) choose(active); }
        else if (e.key === 'Escape') { e.stopPropagation(); close(); settle(); }
      });
      $('button', bang).onclick = () => { close(); settle(); };
      const moi = $('[data-moi]', bang); if (moi) moi.onclick = () => { const t = q.value.trim(); close(); createEdit(t); };
      $('.m2o-it.cur', menu)?.scrollIntoView({ block: 'center' });
    };
    const pick = r => {
      cur = r; input.value = r ? label(r) : ''; syncLink(); close();
      o.onPick?.(r);
      silent = true; input.dispatchEvent(new Event('input', { bubbles: true })); silent = false;
    };
    const render = (all = false) => {
      const q = all ? '' : input.value;
      const list = o.items().filter(r => hit(q, label(r) + ' ' + sub(r) + ' ' + (o.searchText ? o.searchText(r) : '')));
      // GY_1226_1056, 1060: bảng riêng trên điện thoại hiện nhiều dòng; chưa gõ gì thì xếp dòng cần dùng nhất lên đầu
      if (o.uuTien && !q) list.sort(o.uuTien);
      const toiDa = bang ? o.toiDa || 60 : LIMIT;
      const shown = list.slice(0, toiDa);
      const qt = input.value.trim();
      const exact = qt && list.some(r => norm(label(r)) === norm(qt));
      opts = shown.map(r => ({ kind: 'rec', r }));
      const du = bang && o.demTen;   // GY_1226_1314: bảng đã hiện đủ, có dòng đếm và nút Thêm mới ở trên
      if (du) $('[data-so]', bang).textContent = q ? `${list.length} kết quả` : `Tất cả ${list.length} ${o.demTen}`;
      if (list.length > toiDa || (o.list && list.length && !du)) opts.push({ kind: 'more', q });
      if (o.create && qt && !exact) opts.push({ kind: 'create', q: qt });
      if (o.createEdit && !du) opts.push({ kind: 'edit', q: qt });
      if (!opts.length) opts.push({ kind: 'none' });
      active = opts.findIndex(x => x.kind !== 'none');
      if (cur && !all) { const k = opts.findIndex(x => x.r === cur); if (k >= 0 && !qt) active = k; }
      menu.innerHTML = opts.map((x, k) => {
        const on = k === active ? ' on' : '';
        if (x.kind === 'rec') { const phai = o.right?.(x.r) || ''; return `<li role="option" data-k="${k}" class="m2o-it${phai ? ' co-phai' : ''}${on}${x.r === cur ? ' cur' : ''}"><b>${esc(label(x.r))}</b>${sub(x.r) ? `<small>${esc(sub(x.r))}</small>` : ''}${phai ? `<i class="m2o-r">${esc(phai)}</i>` : ''}</li>`; }
        if (x.kind === 'more') return `<li role="option" data-k="${k}" class="m2o-it m2o-act${on}">Tìm thêm... <small>${list.length} kết quả</small></li>`;
        if (x.kind === 'create') return `<li role="option" data-k="${k}" class="m2o-it m2o-act m2o-new${on}">Tạo "<b>${esc(x.q)}</b>"</li>`;
        if (x.kind === 'edit') return `<li role="option" data-k="${k}" class="m2o-it m2o-act${on}">Tạo và sửa...</li>`;
        return '<li class="m2o-it m2o-none">Không tìm thấy</li>';
      }).join('');
      if (!menu.isConnected) { document.body.append(menu); input.setAttribute('aria-expanded', 'true'); }
      if (openMenu && openMenu !== api) openMenu.close();
      openMenu = api;
      place();
    };
    const setActive = k => {
      if (!opts.length) return;
      const n = opts.length;
      for (let i = 0; i < n; i++) { k = (k + n) % n; if (opts[k].kind !== 'none') break; k += 1; }
      active = k;
      $$('.m2o-it', menu).forEach(li => li.classList.toggle('on', Number(li.dataset.k) === active));
      $(`.m2o-it[data-k="${active}"]`, menu)?.scrollIntoView({ block: 'nearest' });
    };
    const choose = async k => {
      const x = opts[k]; if (!x) return;
      if (x.kind === 'rec') return pick(x.r);
      close();
      if (x.kind === 'more') return searchMore(x.q);
      if (x.kind === 'create') {
        const r = await D.attempt(() => o.create(x.q), `Đã tạo "${x.q}"`);
        if (r && r.id) pick(find(r.id) || r);
        return;
      }
      if (x.kind === 'edit') return createEdit(x.q);
    };
    const createEdit = q => {
      const ce = o.createEdit;
      const rec = ce.defaults ? ce.defaults(q) : { name: q };
      dialog({
        title: ce.title || 'Tạo mới', wide: true,
        body: `<div class="form-grid">${ce.fields.map(f => fieldHtml(f, rec[f.key])).join('')}</div>`,
        onOpen: form => D.moneyBlur(form),
        onSubmit: async form => {
          const data = readFields(form, ce.fields);
          const miss = ce.fields.find(f => f.required && !String(data[f.key] ?? '').trim());
          if (miss) { D.toast(`Nhập ${miss.label.toLowerCase()}`, 'bad'); form[miss.key].focus(); return false; }
          const r = await D.attempt(() => ce.save({ ...rec, ...data }), 'Đã tạo');
          if (!r || !r.id) return false;
          pick(find(r.id) || r);
          input.focus();
          return true;
        }
      });
    };
    const searchMore = q => {
      const lc = o.list || {};
      const first = lc.searchFields?.[0]?.key;
      const multi = !!o.onPickMany;
      dialog({
        title: o.searchTitle || 'Tìm kiếm', xl: true,
        body: '<div class="m2o-lv"></div>',
        onOpen: (form, closeD) => {
          // Nút Chọn ở chân hộp (như Odoo): tick dòng rồi bấm Chọn. Ô nhiều dòng (dòng hàng) nhận nhiều sản phẩm một lúc.
          const foot = $('.foot', form);
          const okBtn = document.createElement('button');
          okBtn.type = 'button'; okBtn.className = 'btn primary'; okBtn.disabled = true; okBtn.textContent = 'Chọn';
          foot.append(okBtn);
          let lv = null;
          const picked = () => (lv ? o.items().filter(r => lv.state.sel[String(r.id)]) : []);
          const syncOk = () => {
            const n = picked().length;
            okBtn.disabled = !n || (!multi && n > 1);
            okBtn.textContent = n > 1 && multi ? `Chọn (${n})` : 'Chọn';
            okBtn.title = !multi && n > 1 ? 'Ô này chỉ nhận 1 dòng, bỏ bớt dòng đã tick' : '';
          };
          okBtn.onclick = () => {
            const rs = picked();
            if (!rs.length) return;
            if (!multi && rs.length > 1) return D.toast('Ô này chỉ nhận 1 dòng, bỏ bớt dòng đã tick', 'bad');
            closeD(); pick(rs[0]);
            if (multi && rs.length > 1) o.onPickMany(rs.slice(1));
            input.focus();
          };
          lv = D.listView($('.m2o-lv', form), {
            key: 'm2o-' + (lc.key || 'x'), title: o.searchTitle || 'Tìm kiếm', hideTitle: true,
            rows: o.items,
            columns: lc.columns || [{ key: 'name', label: 'Tên', get: label, required: true }, { key: 'sub', label: 'Thông tin', get: sub }],
            searchFields: lc.searchFields || [{ key: 'name', label: 'Tên', get: r => label(r) + ' ' + sub(r) }],
            filters: lc.filters || [], groupBys: lc.groupBys || [],
            defaultOrder: lc.defaultOrder, pivotRow: lc.pivotRow, pivotMeasure: lc.pivotMeasure,
            // Mở hộp: chỉ giữ điều kiện tìm theo chữ vừa gõ, bỏ bộ lọc / nhóm của lần trước
            init: st => { st.view = 'list'; st.page = 0; st.colq = {}; st.filters = []; st.groups = []; st.sel = {}; st.facets = q && first ? [{ field: first, values: [q] }] : []; },
            actions: o.createEdit ? '<button type="button" class="btn primary" data-m2o-new>+ Tạo mới</button>' : '',
            onRow: r => { closeD(); pick(r); input.focus(); },
            onRender: () => syncOk()
          });
          syncOk();
          const nb = $('[data-m2o-new]', form);
          if (nb) nb.onclick = () => { closeD(); createEdit(q); };
        }
      });
    };

    // Khi rời ô mà chưa chọn: khớp đúng tên thì tự chọn; không cho gõ tự do thì trả lại giá trị cũ
    const settle = () => {
      const qt = input.value.trim();
      if (cur && qt === label(cur)) return;
      if (!qt) { if (cur) { cur = null; syncLink(); o.onPick?.(null); } return; }
      const ex = o.items().filter(r => norm(label(r)) === norm(qt) || (o.matchExact && o.matchExact(r, qt)));
      if (ex.length === 1) { pick(ex[0]); return; }
      if (!o.allowFree) { input.value = cur ? label(cur) : ''; silent = true; input.dispatchEvent(new Event('input', { bubbles: true })); silent = false; }
    };

    input.addEventListener('click', () => { if (coDinh) return moBang(); if (!menu.isConnected) render(true); });
    input.addEventListener('input', e => {
      if (silent) return; // sự kiện do chính ô chọn phát ra
      if (cur && input.value.trim() !== label(cur)) { cur = null; syncLink(); o.onPick?.(null); }
      render();
    });
    input.addEventListener('keydown', e => {
      const isOpen = menu.isConnected;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!isOpen) render(true); else setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (isOpen) setActive(active - 1); }
      else if (e.key === 'Enter') { if (isOpen && active >= 0) { e.preventDefault(); choose(active); } }
      else if (e.key === 'Escape') { if (isOpen) { e.preventDefault(); e.stopPropagation(); close(); } }
      else if (e.key === 'Tab') { if (isOpen && input.value.trim() && opts[active]?.kind === 'rec') pick(opts[active].r); }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (!bang && document.activeElement !== input) { close(); settle(); } }, 120));
    menu.addEventListener('mousedown', e => e.preventDefault()); // giữ focus ở ô nhập
    menu.addEventListener('click', e => { const li = e.target.closest('[data-k]'); if (li) choose(Number(li.dataset.k)); });
    caret.addEventListener('mousedown', e => e.preventDefault());
    caret.addEventListener('click', () => { if (coDinh) return moBang(); if (menu.isConnected) close(); else { input.focus(); render(true); } });
    window.addEventListener('resize', () => { if (menu.isConnected) placeSoon(); });
    window.visualViewport?.addEventListener('resize', () => { if (menu.isConnected) placeSoon(); });
    window.visualViewport?.addEventListener('scroll', () => { if (menu.isConnected) placeSoon(); });
    document.addEventListener('scroll', e => { if (menu.isConnected && !menu.contains(e.target)) placeSoon(); }, true);

    const api = {
      el: box,
      get value() { return cur; },
      set(id) { cur = find(id); input.value = cur ? label(cur) : ''; syncLink(); },
      close
    };
    return api;
  };

  // Đóng danh sách khi chuyển trang
  window.addEventListener('hashchange', () => openMenu?.close());

  // ===== Cấu hình sẵn cho các danh mục hay dùng =====
  const reload = async () => { await D.loadAll(); };
  D.m2oPartner = (input, kind, opts = {}) => {
    const key = kind === 'customer' ? 'customers' : 'suppliers';
    const route = kind === 'customer' ? 'khach-hang' : 'nha-cung-cap';
    const fields = [
      { key: 'name', label: kind === 'customer' ? 'Tên khách hàng' : 'Tên nhà cung cấp', required: true, wide: true },
      { key: 'phone', label: 'Điện thoại', type: 'tel' }, { key: 'email', label: 'Email', type: 'email' },
      { key: 'address', label: 'Địa chỉ', wide: true },
      ...(kind === 'supplier' ? [{ key: 'tax_code', label: 'Mã số thuế' }] : []),
      { key: 'note', label: 'Ghi chú', wide: true }
    ];
    const save = async row => { const r = await D.Store.saveRow(key, { email: '', note: '', address: '', phone: '', tax_code: '', ...row }); await reload(); return r; };
    const dk = kind === 'customer' ? D.DOCS.order : D.DOCS.purchase;
    const R = p => D.calc.ledger(kind)[p.id] || { debit: 0, balance: 0, aging: [0, 0, 0, 0] };
    const docsOf = p => D.S[dk.listKey].filter(d => d.partner_id === p.id && d.status !== 'huy');
    const lastOf = p => docsOf(p).reduce((m, d) => (d.order_date > m ? d.order_date : m), '');
    const area = p => (p.address || '').split(',').map(x => x.trim()).filter(Boolean).slice(-2, -1)[0] || 'Chưa rõ';
    const list = {
      key: kind,
      defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      columns: [
        { key: 'name', label: 'Tên', get: p => p.name, render: p => `<b>${esc(p.name)}</b>`, required: true },
        { key: 'phone', label: 'Điện thoại', get: p => p.phone },
        { key: 'email', label: 'Email', get: p => p.email, optional: 'hide' },
        { key: 'address', label: 'Địa chỉ', get: p => p.address, cls: 'clip' },
        ...(kind === 'supplier' ? [{ key: 'tax', label: 'Mã số thuế', get: p => p.tax_code, optional: 'hide' }] : []),
        { key: 'last', label: 'Giao dịch gần nhất', get: lastOf, fmt: D.fmtDate },
        { key: 'balance', label: 'Công nợ', get: p => R(p).balance, align: 'r', sum: true, render: p => { const b = R(p).balance; return b > 0 ? `<b class="owe">${D.money(b)}</b>` : `<span class="muted">${D.money(b)}</span>`; } }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: p => p.name }, { key: 'phone', label: 'Điện thoại', get: p => p.phone }, { key: 'address', label: 'Địa chỉ', get: p => p.address }],
      filters: [
        { key: 'debt', group: 'Công nợ', label: kind === 'customer' ? 'Còn nợ' : 'Mình còn nợ', fn: p => R(p).balance > 0 },
        { key: 'over', group: 'Công nợ', get label() { return 'Nợ ' + D.agingLateTxt(); }, fn: p => D.agingLate(R(p)) > 0 },
        { key: 'act', group: 'Giao dịch', label: 'Có giao dịch', fn: p => docsOf(p).length > 0 },
        { key: 'recent', group: 'Giao dịch', label: 'Giao dịch trong 30 ngày', fn: p => lastOf(p) && D.daysSince(lastOf(p)) < 30 }
      ],
      groupBys: [{ key: 'area', label: 'Khu vực', get: area }, { key: 'by', label: 'Người tạo', get: p => D.nameOf(p.created_by) }],
      pivotRow: 'area', pivotMeasure: 'balance'
    };
    return D.m2o(input, {
      items: () => S()[key],
      label: p => p.name,
      sub: p => [p.phone, p.address].filter(Boolean).join(' · '),
      matchExact: (p, q) => p.phone && norm(q).replace(/\D/g, '') === String(p.phone).replace(/\D/g, ''),
      href: p => `#/${route}/${p.id}`, list, coDinh: true,
      // GY_1226_1314: chạm là thấy toàn bộ danh sách theo tên, chạm ô tìm mới bật bàn phím
      xemDs: true, toiDa: 2000, demTen: kind === 'customer' ? 'khách hàng' : 'nhà cung cấp', uuTien: (a, b) => a.name.localeCompare(b.name, 'vi'),
      searchTitle: kind === 'customer' ? 'Tìm khách hàng' : 'Tìm nhà cung cấp',
      create: name => save({ name }),
      createEdit: { title: kind === 'customer' ? 'Tạo khách hàng' : 'Tạo nhà cung cấp', fields, defaults: q => (/^[\d\s+.]{8,}$/.test(q) ? { phone: q.replace(/\s/g, '') } : { name: q }), save },
      ...opts
    });
  };
  const nextSku = () => {
    const used = new Set(S().products.map(p => String(p.sku).toUpperCase()));
    let n = S().products.length + 1, s;
    do { s = 'SP' + String(n).padStart(3, '0'); n += 1; } while (used.has(s));
    return s;
  };
  D.m2oProduct = (input, opts = {}) => {
    const mgr = D.isMgr();
    const fields = [
      { key: 'name', label: 'Tên sản phẩm', required: true, wide: true },
      { key: 'sku', label: 'Mã', required: true }, { key: 'unit', label: 'Đơn vị', required: true },
      { key: 'price', label: 'Giá bán', type: 'money' }, ...(D.canSeeMargin() ? [{ key: 'cost', label: 'Giá vốn', type: 'money' }] : []),
      { key: 'kind', label: 'Loại', type: 'select', options: [['hang_hoa', 'Hàng hoá (có tồn kho)'], ['dich_vu', 'Dịch vụ (không tồn kho)']] },
      { key: 'tracking', label: 'Theo dõi', type: 'select', options: [['none', 'Không theo lô'], ['lot', 'Theo số lô']] }
    ];
    const save = async row => {
      const r = await D.Store.saveRow('products', { unit: 'cái', price: 0, cost: 0, min_qty: 0, active: true, tracking: 'none', ...row, sku: row.sku || nextSku() });
      await reload(); return r;
    };
    return D.m2o(input, {
      items: () => S().products.filter(p => (p.active || String(p.id) === String(opts.value)) && (!opts.goodsOnly || D.isGoods(p))),
      label: p => p.name,
      sub: p => `${p.sku} · ${D.isService(p) ? 'dịch vụ' : `tồn ${D.num(D.calc.qty(p.id))} ${p.unit}`}`,
      right: p => D.money(opts.price ? opts.price(p) : p.price), coDinh: true,
      searchText: p => p.sku,
      matchExact: (p, q) => norm(p.sku) === norm(q),
      href: p => `#/san-pham/${p.id}`,
      list: {
        key: 'product',
        defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
        columns: [
          { key: 'sku', label: 'Mã', get: p => p.sku },
          { key: 'name', label: 'Tên sản phẩm', get: p => p.name, render: p => `<b>${esc(p.name)}</b>`, required: true },
          { key: 'unit', label: 'Đơn vị', get: p => p.unit },
          { key: 'price', label: opts.price ? 'Giá' : 'Giá bán', get: p => (opts.price ? opts.price(p) : p.price), align: 'r', fmt: D.money },
          ...(D.canSeeMargin() ? [{ key: 'cost', label: 'Giá vốn', get: p => p.cost, align: 'r', fmt: D.money, optional: 'hide' }] : []),
          { key: 'kind', label: 'Loại', get: p => D.PKIND[p.kind] || 'Hàng hoá', optional: 'hide' },
          { key: 'qty', label: 'Tồn', get: p => (D.isService(p) ? 0 : D.calc.qty(p.id)), align: 'r', fmt: D.num, sum: true },
          { key: 'tracking', label: 'Theo dõi', get: p => (p.tracking === 'lot' ? 'Theo số lô' : 'Không theo lô'), optional: 'hide' }
        ],
        searchFields: [{ key: 'name', label: 'Tên', get: p => p.name }, { key: 'sku', label: 'Mã', get: p => p.sku }],
        filters: [
          { key: 'hh', group: 'Loại', label: 'Hàng hoá', fn: D.isGoods }, { key: 'dv', group: 'Loại', label: 'Dịch vụ', fn: D.isService },
          { key: 'con', group: 'Tồn kho', label: 'Còn hàng', fn: p => D.calc.qty(p.id) > 0 },
          { key: 'sap', group: 'Tồn kho', label: 'Dưới tồn tối thiểu', fn: p => D.calc.qty(p.id) <= Number(p.min_qty || 0) },
          { key: 'lot', group: 'Theo dõi', label: 'Theo số lô', fn: p => p.tracking === 'lot' }
        ],
        groupBys: [{ key: 'kind', label: 'Loại', get: p => D.PKIND[p.kind] || 'Hàng hoá' }, { key: 'unit', label: 'Đơn vị', get: p => p.unit }, { key: 'tracking', label: 'Theo dõi', get: p => (p.tracking === 'lot' ? 'Theo số lô' : 'Không theo lô') }],
        pivotRow: 'unit', pivotMeasure: 'qty'
      },
      searchTitle: 'Tìm sản phẩm',
      ...(mgr ? { create: name => save({ name }), createEdit: { title: 'Tạo sản phẩm', fields, defaults: q => ({ name: q, sku: nextSku(), unit: 'cái', price: 0, cost: 0, kind: 'hang_hoa', tracking: 'none' }), save } } : {}),
      ...opts
    });
  };
  const S = () => D.S;

  // ===== Bản 9.0: nguồn chung cho mọi ô chọn bản ghi (many2one / many2many), để mọi form chọn giống nhau =====
  // Mỗi nguồn: items(), label(r), sub(r), href(r), create(name) nếu được tạo nhanh. byName: giá trị lưu là tên (danh mục cũ lưu chữ)
  const MK = { nhom_khach: 'Nhóm khách', nguon_khach: 'Nguồn khách', chanh_xe: 'Chành xe' };
  // GY_1226_1102: chữ mờ nói rõ tiêu chí từng nhóm đại lý; danh mục có ghi data.tieu_chi thì dùng theo danh mục
  const TIEU_CHI = { DLA: '150 tr/năm, chiết khấu tối đa 10+5%', DLB: '200 tr/năm, tối đa 15+5%', DLC: '300 tr/năm, tối đa 20+5%', DLD: '500 tr/năm, tối đa 25+3%', DLE: 'từ 1 tỷ/năm, chiết khấu riêng' };
  const tieuChi = m => m.data?.tieu_chi || TIEU_CHI[String(m.name || '').trim().toUpperCase().replace(/^DC([A-E])$/, 'DL$1').match(/^DL[A-E](?![A-Z0-9])/)?.[0]] || '';
  const master = kind => ({
    items: () => (S().master_items || []).filter(m => m.kind === kind && m.active !== false).sort((a, b) => (a.seq || 0) - (b.seq || 0) || a.name.localeCompare(b.name, 'vi')),
    label: m => m.name, sub: m => (kind === 'nhom_khach' && tieuChi(m) ? tieuChi(m) : kind === 'chanh_xe' ? [m.data?.phone, m.data?.address].filter(Boolean).join(' · ') : kind === 'nhom_khach' && (m.data?.debt_limit || m.data?.debt_days) ? `Hạn mức ${m.data.debt_limit ? D.money(m.data.debt_limit) : '-'} · ${m.data.debt_days ?? '-'} ngày` : ''),
    byName: true, href: () => '#/cau-hinh/danh-muc?k=' + kind,
    create: D.isMgr() ? async name => { const r = await D.Store.saveRow('master_items', { kind, name, seq: 90, data: {} }); await relReload(); return r; } : null,
    title: MK[kind]
  });
  const relReload = async () => { if (D.loadAll) await D.loadAll(); };
  const sim = list => list.map(n => ({ id: n, name: n }));
  D.REL = {
    profiles: { items: () => (S().profiles || []).filter(p => p.active !== false), label: p => p.full_name, sub: p => (p.role === 'quan_ly' ? 'Quản lý' : 'Nhân viên'), title: 'Nhân viên' },
    customers: { items: () => S().customers, label: c => c.name, sub: c => [c.code, D.tinhText?.(c), D.ownerName?.(c)].filter(Boolean).join(' · '), href: c => '#/khach-hang/' + c.id, title: 'Khách hàng' },
    suppliers: { items: () => S().suppliers, label: c => c.name, sub: c => c.phone || '', href: c => '#/nha-cung-cap/' + c.id, title: 'Nhà cung cấp' },
    products: { items: () => S().products.filter(p => p.active !== false), label: p => `[${p.sku}] ${p.name}`, sub: p => D.money(p.price), href: p => '#/san-pham/' + p.id, title: 'Sản phẩm' },
    brands: { items: () => (S().brands || []).filter(b => b.active !== false), label: b => b.name, href: b => '#/san-pham/brand/' + b.id, title: 'Brand' },
    product_categories: { items: () => S().product_categories || [], label: c => (D.categFull ? D.categFull(c.id) : c.name), title: 'Danh mục sản phẩm' },
    pricelists: { items: () => (S().pricelists || []).filter(p => p.active !== false), label: p => p.name, sub: p => (p.is_default ? 'Mặc định' : ''), href: p => '#/ban-hang/bang-gia/' + p.id, title: 'Bảng giá' },
    locations: { items: () => (S().locations || []).filter(l => l.active !== false), label: l => `${l.code} · ${l.name}`, title: 'Vị trí kho' },
    sales_teams: { items: () => (S().sales_teams || []).filter(t => t.active !== false), label: t => t.name, sub: t => D.nameOf(t.leader_id) || '', href: t => '#/doi-ban-hang/' + t.id, title: 'Đội bán hàng' },
    sales_programs: { items: () => S().sales_programs || [], label: p => (p.code ? p.code + ' · ' : '') + p.name, href: p => '#/chuong-trinh/' + p.id, title: 'Chương trình' },
    provinces: { items: () => sim(D.TINH_MOI || []), label: x => x.name, byName: true, title: 'Tỉnh / thành (mới)' },
    provinces_old: { items: () => sim(D.TINH_CU || []), label: x => x.name, sub: x => (D.tinhMoiCua?.(x.name) && D.tinhMoiCua(x.name) !== x.name ? 'nay là ' + D.tinhMoiCua(x.name) : ''), byName: true, title: 'Tỉnh cũ' },
    nhom_khach: master('nhom_khach'), nguon_khach: master('nguon_khach'), chanh_xe: master('chanh_xe')
  };
  D.relOf = f => (typeof f.rel === 'string' ? D.REL[f.rel] : f.rel) || f;
  D.relKey = (rel, r) => (rel.byName ? rel.label(r) : r.id);
  D.relFind = (rel, v) => (v == null || v === '' ? null : rel.items().find(r => String(D.relKey(rel, r)) === String(v)) || null);
  D.relText = (relName, v) => { const rel = D.REL[relName]; const r = rel && D.relFind(rel, v); return r ? rel.label(r) : (v ?? ''); };

  // Ô many2one gắn với 1 ô ẩn (giá trị id hoặc tên): dùng trong recordForm và các bảng trượt
  D.m2oField = (text, hidden, f, opts = {}) => {
    const rel = D.relOf(f);
    // Bản 9.1: giữ tay cầm trên ô chữ, để form khác đặt lại giá trị (vd chọn tỉnh cũ thì tự điền tỉnh mới)
    return (text._m2o = D.m2o(text, {
      items: rel.items, label: rel.label, sub: rel.sub, href: rel.href, value: rel.byName ? D.relFind(rel, hidden.value)?.id ?? hidden.value : hidden.value,
      create: f.noCreate ? null : rel.create, placeholder: f.placeholder || 'Gõ để tìm...',
      onPick: r => { hidden.value = r ? D.relKey(rel, r) : ''; hidden.dispatchEvent(new Event('change', { bubbles: true })); opts.onPick?.(r); f.onPick?.(r, hidden.form); },
      ...(f.m2oOpts || {})
    }));
  };

  // Ô many2many: các thẻ đã chọn + ô gõ để thêm (cùng kiểu tìm với many2one). Giá trị: mảng id hoặc tên, lưu JSON trong ô ẩn
  D.m2m = (box, hidden, f) => {
    const rel = D.relOf(f);
    const get = () => { try { return JSON.parse(hidden.value || '[]'); } catch (_) { return []; } };
    const set = v => { hidden.value = JSON.stringify(v); hidden.dispatchEvent(new Event('change', { bubbles: true })); draw(); };
    const ro = hidden.disabled;
    const draw = () => {
      const v = get();
      box.innerHTML = `<span class="m2m-tags">${v.map(x => { const r = D.relFind(rel, x); return `<span class="m2m-tag">${esc(r ? rel.label(r) : String(x))}${ro ? '' : `<button type="button" data-rm="${esc(String(x))}" aria-label="Bỏ ${esc(r ? rel.label(r) : String(x))}">×</button>`}</span>`; }).join('')}</span>${ro ? (v.length ? '' : '<span class="muted small">Chưa chọn</span>') : `<input class="m2m-in" placeholder="${esc(f.placeholder || (v.length ? 'Thêm...' : 'Gõ để chọn...'))}" aria-label="${esc(f.label || rel.title || 'Thêm')}">`}`;
      $$('[data-rm]', box).forEach(b => { b.onclick = () => set(get().filter(x => String(x) !== b.dataset.rm)); });
      const inp = $('.m2m-in', box);
      if (inp) D.m2o(inp, { items: () => rel.items().filter(r => !get().some(x => String(x) === String(D.relKey(rel, r)))), label: rel.label, sub: rel.sub, create: f.noCreate ? null : rel.create,
        onPick: r => { if (r) set([...get(), D.relKey(rel, r)]); setTimeout(() => $('.m2m-in', box)?.focus(), 0); } });
    };
    draw();
    return { get, set };
  };
})();
