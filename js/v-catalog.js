// Thư viện: Brand (có logo), Bảng giá kiểu Odoo (pricelist + quy tắc + khuyến mãi tặng hàng),
// Nhập dữ liệu từ Excel theo mẫu Nhập - Bán - Tồn (3 sheet) có xem trước và báo lỗi trước khi ghi.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum, norm } = D;

  // ================= Brand =================
  function brands(v) {
    D.nav = 'san-pham/brand';
    const mgr = D.isMgr();
    const nProd = b => S.products.filter(p => p.brand_id === b.id).length;
    const rev = b => sum(S.orders.filter(o => D.DOCS.order.counted.includes(o.status)).flatMap(o => o.items.filter(i => S.products.find(p => p.id === i.product_id)?.brand_id === b.id)), i => D.lineAmt(i));
    v.innerHTML = '<div class="page-head"><div><h1>Brand</h1><p class="sub">Thương hiệu hàng hoá, có logo. Gắn brand cho sản phẩm để lọc thư viện, đặt bảng giá theo brand và xem doanh số theo brand.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'brands', title: 'Brand',
      actions: mgr ? '<button type="button" class="btn primary" id="newb">+ Tạo mới</button>' : '',
      rows: () => S.brands, defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      onRow: b => brandSheet(b), card: b => `<div class="ct-card">${D.thumb(b.logo, b.name, 56, 'logo')}<div class="ct-b"><b class="ct-n">${esc(b.name)}</b><span class="small">${num(nProd(b))} sản phẩm${b.code_prefix ? ' · mã ' + esc(b.code_prefix) : ''}</span>${b.active === false ? D.pill('Ngừng', 'var(--gray)') : ''}</div></div>`,
      columns: [
        { key: 'name', label: 'Brand', get: b => b.name, render: b => `<span class="who">${D.thumb(b.logo, b.name, 28, 'logo')}<b>${esc(b.name)}</b></span>`, required: true },
        { key: 'code', label: 'Tiền tố mã', get: b => b.code_prefix || '' },
        { key: 'n', label: 'Số sản phẩm', get: nProd, align: 'r', fmt: num, sum: true },
        ...(mgr ? [{ key: 'rev', label: 'Doanh số', get: rev, align: 'r', sum: true, agg: rs => sum(rs, rev) }] : []),
        { key: 'active', label: 'Trạng thái', get: b => (b.active === false ? 'Ngừng' : 'Đang dùng') },
        { key: 'note', label: 'Ghi chú', get: b => b.note || '', optional: 'hide', cls: 'clip' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: b => b.name }],
      filters: [{ key: 'on', group: 'Trạng thái', label: 'Đang dùng', fn: b => b.active !== false }],
      groupBys: [{ key: 'active', label: 'Trạng thái', get: b => (b.active === false ? 'Ngừng' : 'Đang dùng') }]
    });
    const nb = $('#newb', v); if (nb) nb.onclick = () => brandSheet(null);
  }
  function brandSheet(b) {
    const mgr = D.isMgr(), isNew = !b;
    let logo = b?.logo || '';
    D.sheet({
      title: isNew ? 'Brand mới' : b.name,
      body: `<div class="form-grid">
        <div class="field wide img-field"><span>Logo</span><div class="img-row"><span id="lg">${D.thumb(logo, b?.name || '?', 72, 'logo')}</span>${mgr ? '<button type="button" class="btn sm" id="pick">Chọn ảnh</button><button type="button" class="btn sm" id="clr">Bỏ ảnh</button>' : ''}</div></div>
        <label class="field"><span>Tên brand</span><input name="name" required value="${esc(b?.name || '')}" ${mgr ? '' : 'disabled'}></label>
        <label class="field"><span>Tiền tố mã sản phẩm</span><input name="code_prefix" value="${esc(b?.code_prefix || '')}" placeholder="YMS" ${mgr ? '' : 'disabled'}></label>
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(b?.note || '')}" ${mgr ? '' : 'disabled'}></label>
        <label class="check"><input type="checkbox" name="active" ${b?.active === false ? '' : 'checked'} ${mgr ? '' : 'disabled'}> Đang dùng</label>
        ${!isNew ? `<p class="small wide" style="margin:0"><a href="#/san-pham">${num(S.products.filter(p => p.brand_id === b.id).length)} sản phẩm thuộc brand này (lọc "Brand" trong danh sách sản phẩm)</a></p>` : ''}</div>`,
      danger: !isNew && mgr ? { label: 'Xoá', run: async () => {
        if (S.products.some(p => p.brand_id === b.id)) { D.toast('Brand đang gắn với sản phẩm, bỏ chọn "Đang dùng" thay vì xoá', 'bad'); return false; }
        if (!(await D.confirm(`Xoá brand ${b.name}?`, 'Không khôi phục được.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('brands', b.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.route(); } return ok;
      } } : null,
      onOpen: form => {
        const pk = $('#pick', form), cl = $('#clr', form);
        if (pk) pk.onclick = async () => { try { const raw = await D.pickImage(400); pk.disabled = true; logo = await D.saveImage('brands', raw, 160); $('#lg', form).innerHTML = D.thumb(logo, form.name.value, 72, 'logo'); } catch (e) { D.toast(e.message, 'bad'); } finally { pk.disabled = false; } };
        if (cl) cl.onclick = () => { logo = ''; $('#lg', form).innerHTML = D.thumb('', form.name.value, 72, 'logo'); };
      },
      onSubmit: mgr ? async form => {
        const row = { id: b?.id, name: form.name.value.trim(), code_prefix: form.code_prefix.value.trim().toUpperCase(), note: form.note.value.trim(), active: form.active.checked, logo };
        if (!row.name) { D.toast('Nhập tên brand', 'bad'); return false; }
        if (S.brands.some(x => x.id !== b?.id && norm(x.name) === norm(row.name))) { D.toast('Đã có brand cùng tên', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.saveRow('brands', row), 'Đã lưu brand');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } : null
    });
  }


  // ================= Danh mục sản phẩm (cha / con như Odoo) =================
  function categs(v) {
    D.nav = 'san-pham/danh-muc';
    const mgr = D.isMgr();
    const cats = () => S.product_categories || [];
    // Số sản phẩm và doanh số tính cả danh mục con, như Odoo đếm product_count
    const inTree = c => { const ids = D.categDescendants(c.id); return S.products.filter(p => p.categ_id && ids.has(p.categ_id)); };
    const nOwn = c => S.products.filter(p => p.categ_id === c.id).length;
    const rev = c => { const ids = new Set(inTree(c).map(p => p.id)); return sum(S.orders.filter(o => D.DOCS.order.counted.includes(o.status)).flatMap(o => o.items.filter(i => ids.has(i.product_id))), i => D.lineAmt(i)); };
    const noCat = S.products.filter(p => !p.categ_id).length;
    v.innerHTML = `<div class="page-head"><div><h1>Danh mục sản phẩm</h1><p class="sub">Phân nhóm sản phẩm theo cây cha / con như Odoo, ví dụ "Dụng cụ cầm tay / Máy khoan". Dùng để lọc, nhóm báo cáo và đặt bảng giá theo danh mục (áp cho cả danh mục con).${noCat ? ` Còn <b>${num(noCat)}</b> sản phẩm chưa có danh mục.` : ''}</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: 'categs', title: 'Danh mục sản phẩm',
      actions: mgr ? '<button type="button" class="btn" id="autoc">Tự động phân nhóm</button><button type="button" class="btn primary" id="newc">+ Tạo mới</button>' : '',
      rows: cats, defaultOrder: (a, b) => D.categFull(a.id).localeCompare(D.categFull(b.id), 'vi'),
      onRow: c => categSheet(c),
      card: c => `<div class="ct-card"><div class="ct-b"><b class="ct-n">${esc(D.categFull(c.id))}</b><span class="small">${num(inTree(c).length)} sản phẩm</span></div></div>`,
      columns: [
        { key: 'full', label: 'Danh mục', get: c => D.categFull(c.id), required: true, render: c => { const ch = D.categChain(c.id); return `<span class="cg-name" style="--lv:${ch.length - 1}">${ch.length > 1 ? `<span class="muted">${esc(ch.slice(0, -1).map(x => x.name).join(' / '))} / </span>` : ''}<b>${esc(c.name)}</b></span>`; } },
        { key: 'parent', label: 'Danh mục cha', get: c => (c.parent_id ? D.categFull(c.parent_id) : ''), optional: 'hide' },
        { key: 'n', label: 'Số sản phẩm', get: c => inTree(c).length, align: 'r', fmt: num },
        { key: 'own', label: 'Gắn trực tiếp', get: nOwn, align: 'r', fmt: num, optional: 'hide' },
        ...(mgr ? [{ key: 'rev', label: 'Doanh số', get: rev, align: 'r', fmt: money }] : []),
        { key: 'note', label: 'Ghi chú', get: c => c.note || '', optional: 'hide', cls: 'clip' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: c => D.categFull(c.id) }],
      filters: [{ key: 'root', group: 'Cấp', label: 'Danh mục gốc', fn: c => !c.parent_id }, { key: 'child', group: 'Cấp', label: 'Danh mục con', fn: c => !!c.parent_id }, { key: 'empty', group: 'Sản phẩm', label: 'Chưa có sản phẩm', fn: c => !inTree(c).length }],
      groupBys: [{ key: 'root', label: 'Danh mục gốc', get: c => D.categChain(c.id)[0]?.name || '' }]
    });
    const nc = $('#newc', v); if (nc) nc.onclick = () => categSheet(null);
    const ac = $('#autoc', v); if (ac) ac.onclick = () => autoSheet();
  }
  function categSheet(c) {
    const mgr = D.isMgr(), isNew = !c, dis = mgr ? '' : 'disabled';
    const prods = c ? S.products.filter(p => p.categ_id && D.categDescendants(c.id).has(p.categ_id)) : [];
    const kids = c ? (S.product_categories || []).filter(x => x.parent_id === c.id) : [];
    D.sheet({
      title: isNew ? 'Danh mục mới' : D.categFull(c.id),
      body: `<div class="form-grid">
        <label class="field"><span>Tên danh mục</span><input name="name" required value="${esc(c?.name || '')}" placeholder="Máy khoan" ${dis}></label>
        <label class="field"><span>Danh mục cha</span><select name="parent_id" ${dis}><option value="">Không có (danh mục gốc)</option>${D.categOptions(c?.id).map(([id, n]) => `<option value="${id}" ${c?.parent_id === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(c?.note || '')}" ${dis}></label>
        ${kids.length ? `<p class="small wide" style="margin:0">Danh mục con: ${kids.map(k => esc(k.name)).join(', ')}</p>` : ''}
        ${!isNew ? `<div class="wide"><h3 style="margin:6px 0">${num(prods.length)} sản phẩm (tính cả danh mục con)</h3>${prods.length ? `<div class="list">${prods.slice(0, 12).map(p => `<a class="item" href="#/san-pham/${p.id}"><span class="main"><b>${esc(p.name)}</b><span>[${esc(p.sku)}] · ${esc(D.categName(p))}</span></span></a>`).join('')}</div>${prods.length > 12 ? `<p class="small" style="margin:6px 0 0">Xem đủ ở Sản phẩm, lọc hoặc nhóm theo "Danh mục".</p>` : ''}` : '<p class="muted" style="margin:0">Chưa có sản phẩm.</p>'}</div>` : ''}</div>`,
      danger: !isNew && mgr ? { label: 'Xoá', run: async () => {
        if (kids.length) { D.toast('Danh mục còn danh mục con, xoá hoặc chuyển danh mục con trước', 'bad'); return false; }
        if (S.products.some(p => p.categ_id === c.id)) { D.toast('Danh mục đang gắn với sản phẩm, chuyển sản phẩm sang danh mục khác trước', 'bad'); return false; }
        if (!(await D.confirm(`Xoá danh mục ${D.categFull(c.id)}?`, 'Quy tắc bảng giá theo danh mục này cũng bị xoá. Không khôi phục được.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('product_categories', c.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.route(); } return ok;
      } } : null,
      onSubmit: mgr ? async form => {
        const row = { id: c?.id, name: form.name.value.trim(), parent_id: Number(form.parent_id.value) || null, note: form.note.value.trim() };
        if (!row.name) { D.toast('Nhập tên danh mục', 'bad'); return false; }
        if (/\//.test(row.name)) { D.toast('Tên danh mục không chứa dấu "/" (dấu này dùng để nối tên cha / con)', 'bad'); return false; }
        if ((S.product_categories || []).some(x => x.id !== c?.id && (x.parent_id || null) === row.parent_id && norm(x.name) === norm(row.name))) { D.toast('Đã có danh mục cùng tên trong cùng danh mục cha', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.saveRow('product_categories', row), 'Đã lưu danh mục');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } : null
    });
  }
  // Tự động phân nhóm: theo tên sản phẩm (quy tắc ở js/categories.js), xem trước rồi mới ghi
  function autoSheet() {
    const C = window.DMS_CATEG;
    if (!C) return D.toast('Thiếu bộ quy tắc phân nhóm (js/categories.js)', 'bad');
    const plan = all => S.products.filter(p => all || !p.categ_id).map(p => ({ p, path: C.classify(p) })).filter(x => (x.path.join(' / ') !== D.categName(x.p)));
    const preview = all => {
      const rs = plan(all), by = {};
      rs.forEach(x => { const k = x.path.join(' / '); (by[k] ||= []).push(x.p); });
      return rs.length ? `<p class="small" style="margin:0 0 8px">${num(rs.length)} sản phẩm sẽ được gắn danh mục:</p><div class="list">${Object.entries(by).sort((a, b) => a[0].localeCompare(b[0], 'vi')).map(([k, ps]) => `<div class="item static"><span class="main"><b>${esc(k)}</b><span>${ps.slice(0, 4).map(p => esc(p.name)).join(' · ')}${ps.length > 4 ? ` và ${num(ps.length - 4)} sản phẩm khác` : ''}</span></span><span class="side"><b>${num(ps.length)}</b></span></div>`).join('')}</div>` : '<p class="muted" style="margin:0">Không có sản phẩm nào cần gắn thêm.</p>';
    };
    D.sheet({
      title: 'Tự động phân nhóm sản phẩm',
      body: `<p class="small" style="margin:0 0 10px">App đọc tên sản phẩm để xếp vào danh mục cha / con (ví dụ "Máy khoan vít pin" vào "Dụng cụ cầm tay / Máy khoan"). Danh mục chưa có sẽ được tạo. Sản phẩm không khớp quy tắc nào dùng "Nhóm hàng" cũ, không có thì vào "Khác". Sau đó vẫn sửa tay được từng sản phẩm.</p>
        <label class="check" style="margin-bottom:10px"><input type="checkbox" name="all"> Phân lại cả sản phẩm đã có danh mục</label><div id="apv">${preview(false)}</div>`,
      submit: 'Phân nhóm',
      onOpen: form => { form.all.onchange = () => { $('#apv', form).innerHTML = preview(form.all.checked); }; },
      onSubmit: async form => {
        const rs = plan(form.all.checked); if (!rs.length) return true;
        const cats = (S.product_categories || []).slice();
        const ok = await D.attempt(async () => {
          for (const x of rs) {
            const id = await C.ensurePath(cats, x.path, r => D.Store.saveRow('product_categories', r));
            if (x.p.categ_id !== id) await D.Store.saveRow('products', { id: x.p.id, categ_id: id });
          }
        }, `Đã gắn danh mục cho ${num(rs.length)} sản phẩm`);
        if (ok !== false) { await D.refresh(true); D.route(); }
        return true;
      }
    });
  }

  // ================= Bảng giá (pricelist) =================
  // Bản 1.1.11 (GY-1226-019): anh Hai chỉnh lại mức: DLA 10+5, DLB 15+3, DLC 20+3, DLD 20+5, DLE 25+3, LE 5+5
  const DEALER_PL = [['DLA', '10+5'], ['DLB', '15+3'], ['DLC', '20+3'], ['DLD', '20+5'], ['DLE', '25+3'], ['LE', '5+5']];
  const ckNote = ck => 'CK ' + ck.split('+').join('%+') + '%';
  // Việc cần làm cho từng bảng đại lý: tạo mới, thêm quy tắc giảm % cho tất cả, hoặc sửa mức của quy tắc đó cho đúng
  const dealerTodo = () => DEALER_PL.map(([n, ck]) => {
    const c = D.chainPct(ck), pl = S.pricelists.find(x => x.name.trim().toUpperCase() === n);
    if (!pl) return { n, ck, c, act: 'new' };
    const r = S.pricelist_items.filter(i => i.pricelist_id === pl.id && i.apply === 'all' && i.compute === 'pct').sort((a, b) => (a.sequence || 10) - (b.sequence || 10) || a.id - b.id)[0];
    if (!r) return { n, ck, c, pl, act: 'rule' };
    return Math.abs(Number(r.value) - c.eff) > 1e-6 || r.note !== ckNote(ck) ? { n, ck, c, pl, r, act: 'fix' } : null;
  }).filter(Boolean);
  function pricelists(v) {
    D.nav = 'ban-hang/bang-gia';
    const mgr = D.isMgr();
    const nCust = pl => S.customers.filter(c => c.pricelist_id === pl.id || (!c.pricelist_id && pl.is_default)).length;
    // Bản 1.1.10 (GY-1226-016): bộ bảng giá đại lý theo mức chiết khấu của NTK, tạo 1 lần bằng 1 nút (bảng nào đã có tên thì bỏ qua)
    const todo = dealerTodo();
    v.innerHTML = '<div class="page-head"><div><h1>Bảng giá</h1><p class="sub">Như Pricelist của Odoo: mỗi khách gắn 1 bảng giá; khi lập báo giá, đơn giá và chiết khấu tự lấy theo quy tắc. Giá thấp hơn bảng giá (vượt hạn mức nhân viên) phải được Quản lý duyệt.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'pricelists', title: 'Bảng giá',
      actions: mgr ? `${todo.length ? `<button type="button" class="btn" id="plset">${todo.every(x => x.act === 'new') ? '+ Bảng giá đại lý' : 'Cập nhật CK đại lý'} (${todo.map(x => esc(x.n)).join(', ')})</button>` : ''}<a class="btn primary" href="#/ban-hang/bang-gia/moi">+ Tạo mới</a>` : '',
      rows: () => S.pricelists, defaultOrder: (a, b) => (b.is_default - a.is_default) || a.name.localeCompare(b.name, 'vi'),
      rowHref: pl => `#/ban-hang/bang-gia/${pl.id}`,
      columns: [
        { key: 'name', label: 'Tên bảng giá', get: pl => pl.name, render: pl => `<b>${esc(pl.name)}</b>${pl.is_default ? ' ' + D.pill('Mặc định', 'var(--accent)') : ''}`, required: true },
        { key: 'rules', label: 'Số quy tắc', get: pl => S.pricelist_items.filter(r => r.pricelist_id === pl.id).length, align: 'r', fmt: num },
        { key: 'cust', label: 'Số khách áp dụng', get: nCust, align: 'r', fmt: num },
        { key: 'note', label: 'Ghi chú', get: pl => pl.note || '', cls: 'clip' },
        { key: 'active', label: 'Trạng thái', get: pl => (pl.active === false ? 'Ngừng' : 'Đang dùng') }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: pl => pl.name }],
      filters: [{ key: 'on', group: 'Trạng thái', label: 'Đang dùng', fn: pl => pl.active !== false }]
    });
    const b = $('#plset', v);
    if (b) b.onclick = async () => {
      const pc = ck => ck.split('+').join('% + ') + '%';
      const line = x => (x.act === 'new' ? `${x.n}: tạo mới, chiết khấu ${pc(x.ck)}` : x.act === 'rule' ? `${x.n}: thêm quy tắc chiết khấu ${pc(x.ck)}` : `${x.n}: ${D.pctTxt(x.r.value)}% thành ${pc(x.ck)}`);
      if (!(await D.confirm('Áp mức chiết khấu đại lý?', todo.map(line).join('; ') + '. Mỗi bảng 1 quy tắc giảm % cho tất cả sản phẩm; quy tắc riêng theo sản phẩm, brand, danh mục giữ nguyên. Khách đang gắn bảng giá nào thì báo giá mới lấy mức mới, đơn cũ không đổi.', 'Áp dụng', false))) return;
      const ok = await D.attempt(async () => {
        for (const x of todo) {
          const pl = x.pl || await D.Store.saveRow('pricelists', { name: x.n, note: `Đại lý chiết khấu ${pc(x.ck)}`, active: true, is_default: false });
          if (x.r) await D.Store.saveRow('pricelist_items', { id: x.r.id, value: x.c.eff, note: ckNote(x.ck) });
          else await D.Store.saveRow('pricelist_items', { pricelist_id: pl.id, apply: 'all', compute: 'pct', value: x.c.eff, min_qty: 0, buy_qty: 0, free_qty: 0, from_date: null, to_date: null, note: ckNote(x.ck), sequence: 10 });
        }
      }, `Đã áp mức chiết khấu cho ${num(todo.length)} bảng giá`);
      if (ok) { await D.refresh(true); D.route(); }
    };
  }
  function pricelistPage(v, id) {
    D.nav = 'ban-hang/bang-gia';
    const mgr = D.isMgr();
    const pl = id ? S.pricelists.find(x => x.id === id) : { name: '', note: '', active: true, is_default: false };
    if (!pl) { v.innerHTML = D.empty('Không tìm thấy bảng giá'); return; }
    const items = id ? S.pricelist_items.filter(r => r.pricelist_id === id).sort((a, b) => (a.sequence || 10) - (b.sequence || 10) || a.id - b.id).map(r => ({ ...r })) : [];
    const custs = id ? S.customers.filter(c => c.pricelist_id === id) : [];
    const dis = mgr ? '' : 'disabled';
    // Nhãn ngắn cho cột Cách tính (nhãn dài ở D.PL_COMPUTE dùng cho mô tả)
    const fmtMoneyIn = D.fmtMoneyInput;
    const CP_SHORT = { pct: 'Giảm %', fixed: 'Giá cố định', minus: 'Giảm tiền/đv', promo: 'Mua X tặng Y' };
    // Chỉ xem: hiện chữ, không hiện ô nhập và chữ gợi ý (placeholder) để khỏi tưởng là dữ liệu
    // Chiết khấu chồng lưu % thực tế ở value, chuỗi gốc lưu ở ghi chú "CK 20%+5%"; khớp thì hiện lại 20+5
    const chainOf = r => { const m = /CK\s*([\d.,]+%?(?:\s*\+\s*[\d.,]+%?)+)/i.exec(r.note || ''); const c = m && D.chainPct(m[1]); return c && Math.abs(c.eff - Number(r.value)) < 1e-6 ? c.txt : ''; };
    const pctIn = r => chainOf(r) || D.pctTxt(r.value);
    const valTxt = r => (r.compute === 'promo' ? `Mua ${num(r.buy_qty)} tặng ${num(r.free_qty)}` : r.compute === 'pct' ? (chainOf(r) ? `${chainOf(r).split('+').join('% + ')}% <small>(= ${D.pctTxt(r.value)}%)</small>` : `${D.pctTxt(r.value)}%`) : money(r.value));
    const tgTxt = r => {
      if (r.apply === 'product') { const p = S.products.find(x => x.id === r.product_id); return p ? `<a href="#/san-pham/${p.id}">[${esc(p.sku)}] ${esc(p.name)}</a>` : '<span class="muted">Sản phẩm đã xoá</span>'; }
      if (r.apply === 'brand') return esc(S.brands.find(b => b.id === r.brand_id)?.name || '');
      if (r.apply === 'categ') return esc(r.categ_id ? D.categFull(r.categ_id) : '');
      return '';
    };
    const rowRo = r => `<tr class="pl-r ro"><td><b>${esc(D.PL_APPLY[r.apply] || '')}</b>${tgTxt(r) ? `<small>${tgTxt(r)}</small>` : ''}</td>
      <td data-l="Cách tính">${esc(CP_SHORT[r.compute] || '')}</td><td class="r" data-l="Giá trị">${valTxt(r)}</td><td class="r" data-l="Từ số lượng">${Number(r.min_qty) ? num(r.min_qty) : ''}</td>
      <td data-l="Từ ngày">${r.from_date ? fmtDate(r.from_date) : ''}</td><td data-l="Đến ngày">${r.to_date ? fmtDate(r.to_date) : ''}</td><td data-l="Ghi chú" class="wide">${esc(r.note || '')}</td><td></td></tr>`;
    const rowHtml = r => (!mgr ? rowRo(r) : `<tr class="pl-r" data-id="${r.id || ''}" data-pid="${r.product_id || ''}" data-bid="${r.brand_id || ''}" data-cid="${r.categ_id || ''}">
      <td><select class="ap" ${dis}>${Object.entries(D.PL_APPLY).map(([k, t]) => `<option value="${k}" ${r.apply === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="pl-tg tg-b" ${r.apply === 'brand' ? '' : 'hidden'}><input class="tg-bi" placeholder="Gõ tên brand" aria-label="Brand" ${dis}></div>
        <div class="pl-tg tg-c" ${r.apply === 'categ' ? '' : 'hidden'}><input class="tg-ci" placeholder="Gõ tên danh mục" aria-label="Danh mục" ${dis}></div>
        <div class="pl-tg tg-p" ${r.apply === 'product' ? '' : 'hidden'}><input class="tg-pi" placeholder="Gõ tên hoặc mã sản phẩm" aria-label="Sản phẩm" ${dis}></div></td>
      <td data-l="Cách tính"><select class="pl-cp" aria-label="Cách tính" ${dis}>${Object.entries(CP_SHORT).map(([k, t]) => `<option value="${k}" ${r.compute === k ? 'selected' : ''} title="${esc(D.PL_COMPUTE[k])}">${t}</option>`).join('')}</select></td>
      <td data-l="Giá trị"><span class="v1"><input class="val money" inputmode="decimal" value="${r.compute === 'promo' || r.value === '' || r.value == null ? '' : r.compute === 'pct' ? esc(pctIn(r)) : fmtMoneyIn(r.value)}" placeholder="${r.compute === 'pct' ? '%, vd 15 hoặc 20+5' : '₫'}" ${dis}></span>
        <span class="v2" ${r.compute === 'promo' ? '' : 'hidden'}>Mua <input class="buy money qty" inputmode="numeric" value="${esc(r.buy_qty || '')}" ${dis}> tặng <input class="free money qty" inputmode="numeric" value="${esc(r.free_qty || '')}" ${dis}></span></td>
      <td data-l="Từ số lượng"><input class="mq money qty" inputmode="decimal" value="${Number(r.min_qty) ? esc(String(r.min_qty)) : ''}" placeholder="0" ${dis}></td>
      <td data-l="Từ ngày"><input class="fd" type="date" value="${esc(r.from_date || '')}" ${dis}></td><td data-l="Đến ngày"><input class="td" type="date" value="${esc(r.to_date || '')}" ${dis}></td>
      <td data-l="Ghi chú" class="wide"><input class="nt" value="${esc(r.note || '')}" placeholder="Ví dụ: CT tháng 10" ${dis}></td>
      <td>${mgr ? '<button type="button" class="icon-btn" aria-label="Bỏ quy tắc">×</button>' : ''}</td></tr>`);
    v.innerHTML = `<div class="bc"><a href="#/ban-hang/bang-gia">Bảng giá</a><span>/</span><b>${id ? esc(pl.name) : 'Mới'}</b></div>
      <form id="plf" class="card doc-sheet ${mgr ? '' : 'ro'}" novalidate>
        <div class="rec-title"><span class="avatar lg sq">${D.icon('tag')}</span><input class="title-in" name="name" value="${esc(pl.name)}" placeholder="Tên bảng giá, ví dụ Đại lý cấp 1" aria-label="Tên bảng giá" ${dis}></div>
        ${id && D.barcodeBlock ? D.barcodeBlock('bang-gia', id, `BG-${id}`) : ''}
        <div class="fgrid">
          <label class="frow wide"><span>Ghi chú</span><span class="fval"><input name="note" value="${esc(pl.note || '')}" ${dis}></span></label>
          <label class="frow"><span>Mặc định</span><span class="fval"><label class="check"><input type="checkbox" name="is_default" ${pl.is_default ? 'checked' : ''} ${dis}> Dùng cho khách chưa gắn bảng giá</label></span></label>
          <label class="frow"><span>Trạng thái</span><span class="fval"><label class="check"><input type="checkbox" name="active" ${pl.active === false ? '' : 'checked'} ${dis}> Đang dùng</label></span></label>
        </div>
        <h2 style="margin-top:18px">Quy tắc giá</h2>
        <p class="small" style="margin:0 0 8px">Ưu tiên quy tắc theo sản phẩm, rồi theo danh mục (danh mục con trước danh mục cha, áp cho cả sản phẩm trong danh mục con), rồi theo brand, rồi tất cả; cùng mức thì quy tắc có số lượng tối thiểu lớn hơn thắng. "Mua X tặng Y" hiện gợi ý thêm hàng tặng trên báo giá. Giảm % chồng nhiều mức thì ghi 20+5 (giảm 20% rồi giảm tiếp 5%, tức 24%).</p>
        <div class="sp-wrap"><table class="lines prl-tbl"><thead><tr><th>Áp cho</th><th>Cách tính</th><th>Giá trị</th><th>Từ SL</th><th>Từ ngày</th><th>Đến ngày</th><th>Ghi chú</th><th></th></tr></thead>
          <tbody id="plr">${items.map(rowHtml).join('')}</tbody></table></div>
        ${mgr ? '<button type="button" class="btn tint sm" id="addr" style="margin-top:10px">+ Thêm quy tắc</button>' : ''}
        ${mgr ? `<div class="actbar" style="margin-top:16px"><button type="submit" class="btn primary">Lưu bảng giá</button>${id ? '<button type="button" class="btn" id="delpl">Xoá</button>' : ''}</div>` : ''}
      </form>
      ${id ? `<div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-head"><h2>Khách đang dùng</h2>${mgr ? '<button type="button" class="btn sm" id="asg">Gắn khách</button>' : ''}</div>
          ${custs.length ? `<div class="list">${custs.map(c => `<a class="item" href="#/khach-hang/${c.id}"><span class="main"><b>${esc(c.name)}</b><span>${esc(c.province || c.phone || '')}</span></span></a>`).join('')}</div>` : `<p class="muted" style="margin:0">${pl.is_default ? 'Mọi khách chưa gắn bảng giá đều dùng bảng này.' : 'Chưa gắn khách nào.'}</p>`}</div>
        <div class="card"><div class="card-head"><h2>Thử giá</h2><span class="small">theo quy tắc đã lưu</span></div>
          <div class="pl-try"><input id="tp" placeholder="Chọn sản phẩm để thử" aria-label="Sản phẩm thử giá">
            <label class="pl-try-n"><span>SL</span><input id="tq" class="money qty" inputmode="decimal" value="1" aria-label="Số lượng thử"></label>
            <input id="tdt" type="date" value="${D.today()}" aria-label="Ngày thử"></div>
          <div class="list" id="tlist"></div></div>
      </div>` : ''}`;
    const tb = $('#plr', v);
    const bindRow = tr => {
      const ap = $('.ap', tr), cp = $('.pl-cp', tr), val = $('.val', tr);
      ap.onchange = () => { $('.tg-b', tr).hidden = ap.value !== 'brand'; $('.tg-c', tr).hidden = ap.value !== 'categ'; $('.tg-p', tr).hidden = ap.value !== 'product'; ($('.tg-' + ({ brand: 'b', categ: 'c' }[ap.value] || 'p') + ' input, .tg-' + ({ brand: 'b', categ: 'c' }[ap.value] || 'p') + ' select', tr) || {}).focus?.(); };
      // Không tạo nhanh sản phẩm từ màn bảng giá (dễ bấm nhầm sinh sản phẩm rác); cần sản phẩm mới thì tạo ở Sản phẩm
      D.m2oProduct($('.tg-pi', tr), { value: tr.dataset.pid, create: null, createEdit: null, onPick: p => { tr.dataset.pid = p ? p.id : ''; } });
      D.m2o($('.tg-ci', tr), {
        items: () => (S.product_categories || []).slice().sort((x, y) => D.categFull(x.id).localeCompare(D.categFull(y.id), 'vi')), value: tr.dataset.cid,
        label: c => D.categFull(c.id),
        sub: c => { const ids = D.categDescendants(c.id); return `${num(S.products.filter(p => p.categ_id && ids.has(p.categ_id)).length)} sản phẩm (cả danh mục con)`; },
        onPick: c => { tr.dataset.cid = c ? c.id : ''; }
      });
      D.m2o($('.tg-bi', tr), {
        items: () => S.brands.filter(b => b.active !== false || String(b.id) === tr.dataset.bid), value: tr.dataset.bid,
        sub: b => `${num(S.products.filter(p => p.brand_id === b.id).length)} sản phẩm`,
        onPick: b => { tr.dataset.bid = b ? b.id : ''; }
      });
      cp.onchange = () => { $('.v2', tr).hidden = cp.value !== 'promo'; $('.v1', tr).hidden = cp.value === 'promo'; val.placeholder = cp.value === 'pct' ? '%, vd 15 hoặc 20+5' : '₫'; };
      // Giá trị tiền định dạng 20.000; % giữ dạng 12,5
      val.addEventListener('blur', () => { if (cp.value !== 'pct' && val.value.trim()) val.value = fmtMoneyIn(D.parseMoney(val.value)); });
      $('.v1', tr).hidden = cp.value === 'promo';
      const x = $('.icon-btn', tr); if (x) x.onclick = () => tr.remove();
    };
    if (mgr) $$('.pl-r', tb).forEach(bindRow);
    const ar = $('#addr', v); if (ar) ar.onclick = () => { tb.insertAdjacentHTML('beforeend', rowHtml({ apply: 'all', compute: 'pct', value: '' })); bindRow(tb.lastElementChild); };
    const f = $('#plf', v);
    f.onsubmit = async e => {
      e.preventDefault(); if (!mgr) return;
      const name = f.name.value.trim(); if (!name) return D.toast('Nhập tên bảng giá', 'bad');
      const rows = [];
      for (const [i, tr] of $$('.pl-r', tb).entries()) {
        const cpv = $('.pl-cp', tr).value, vtxt = $('.val', tr).value.trim(), ch = cpv === 'pct' ? D.chainPct(vtxt) : null;
        const r = { id: Number(tr.dataset.id) || undefined, apply: $('.ap', tr).value, compute: cpv, sequence: (i + 1) * 10,
          brand_id: $('.ap', tr).value === 'brand' ? Number(tr.dataset.bid) || null : null, categ_id: $('.ap', tr).value === 'categ' ? Number(tr.dataset.cid) || null : null, product_id: $('.ap', tr).value === 'product' ? Number(tr.dataset.pid) || null : null,
          value: cpv === 'promo' ? 0 : vtxt === '' ? NaN : cpv === 'pct' ? (ch ? ch.eff : NaN) : D.parseMoney(vtxt), buy_qty: D.parseQty($('.buy', tr).value), free_qty: D.parseQty($('.free', tr).value), min_qty: D.parseQty($('.mq', tr).value),
          from_date: $('.fd', tr).value || null, to_date: $('.td', tr).value || null, note: $('.nt', tr).value.trim() };
        // Chiết khấu chồng: ghi lại chuỗi gốc vào ghi chú (thay chuỗi CK cũ nếu có) để lần sau hiện lại 20+5
        if (ch) { const old = /CK\s*[\d.,]+%?(?:\s*\+\s*[\d.,]+%?)+/i; const tag = ch.txt ? 'CK ' + ch.txt.split('+').join('%+') + '%' : ''; r.note = tag ? (old.test(r.note) ? r.note.replace(old, tag) : (r.note ? tag + ' · ' + r.note : tag)) : r.note.replace(old, '').replace(/^\s*·\s*|\s*·\s*$/g, '').trim(); }
        if (r.compute === 'pct' && vtxt !== '' && !ch) return D.toast(`Quy tắc ${i + 1}: giảm % ghi dạng 15 hoặc 20+5`, 'bad');
        if (r.apply === 'brand' && !r.brand_id) return D.toast(`Quy tắc ${i + 1}: chọn brand`, 'bad');
        if (r.apply === 'categ' && !r.categ_id) return D.toast(`Quy tắc ${i + 1}: chọn danh mục`, 'bad');
        if (r.apply === 'product' && !r.product_id) return D.toast(`Quy tắc ${i + 1}: chọn sản phẩm`, 'bad');
        if (r.compute === 'promo' && !(r.buy_qty > 0 && r.free_qty > 0)) return D.toast(`Quy tắc ${i + 1}: nhập số lượng mua và tặng`, 'bad');
        if (r.compute === 'pct' && !(r.value >= 0 && r.value <= 100)) return D.toast(`Quy tắc ${i + 1}: giảm % từ 0 đến 100`, 'bad');
        if (r.compute !== 'promo' && !(r.value >= 0)) return D.toast(`Quy tắc ${i + 1}: nhập giá trị`, 'bad');
        if (r.from_date && r.to_date && r.to_date < r.from_date) return D.toast(`Quy tắc ${i + 1}: đến ngày trước từ ngày`, 'bad');
        rows.push(r);
      }
      const ok = await D.attempt(async () => {
        if (f.is_default.checked) for (const x of S.pricelists.filter(x => x.is_default && x.id !== id)) await D.Store.saveRow('pricelists', { id: x.id, is_default: false });
        const sv = await D.Store.saveRow('pricelists', { id, name, note: f.note.value.trim(), active: f.active.checked, is_default: f.is_default.checked });
        const keep = new Set(rows.filter(r => r.id).map(r => r.id));
        for (const old of S.pricelist_items.filter(r => r.pricelist_id === sv.id && !keep.has(r.id))) await D.Store.deleteRow('pricelist_items', old.id);
        for (const r of rows) await D.Store.saveRow('pricelist_items', { ...r, pricelist_id: sv.id });
        return sv;
      }, 'Đã lưu bảng giá');
      if (ok) { await D.refresh(true); if (!id) D.go('ban-hang/bang-gia/' + ok.id); else D.route(); }
    };
    const dp = $('#delpl', v);
    if (dp) dp.onclick = async () => {
      if (S.customers.some(c => c.pricelist_id === id)) return D.toast('Bảng giá đang gắn với khách, bỏ gắn hoặc chọn "Ngừng dùng"', 'bad');
      if (!(await D.confirm(`Xoá bảng giá ${pl.name}?`, 'Xoá luôn các quy tắc. Đơn đã lập giữ nguyên giá.', 'Xoá'))) return;
      if (await D.attempt(async () => { for (const r of S.pricelist_items.filter(r => r.pricelist_id === id)) await D.Store.deleteRow('pricelist_items', r.id); await D.Store.deleteRow('pricelists', id); }, 'Đã xoá')) { await D.refresh(true); D.go('ban-hang/bang-gia'); }
    };
    // Thử giá: chọn 1 sản phẩm + SL + ngày; chưa chọn thì hiện sản phẩm có quy tắc riêng trước
    const tlist = $('#tlist', v);
    if (tlist) {
      let pick = null;
      const own = [...new Set(items.filter(r => r.apply === 'product').map(r => r.product_id))];
      const pool = () => { const act = S.products.filter(p => p.active !== false); return [...own.map(i => act.find(p => p.id === i)).filter(Boolean), ...act.filter(p => !own.includes(p.id))]; };
      const draw = () => {
        const q = D.parseQty($('#tq', v).value) || 1, dt = $('#tdt', v).value || D.today();
        tlist.innerHTML = (pick ? [pick] : pool().slice(0, 8)).map(p => {
          const r = previewPrice(pl, p, q, dt), net = r ? r.net : p.price, tot = r ? r.total : Math.round(p.price * q);
          const why = r ? D.plItemText(r.item) + (r.promo && r.item !== r.promo.rule ? ' · ' + D.plItemText(r.promo.rule) : '') : 'Không có quy tắc, giá niêm yết';
          return `<div class="item static"><span class="main"><b>${esc(p.name)}</b><span>${esc(why)}${r?.promo?.free ? ` · <span class="pos">được tặng ${num(r.promo.free)}</span>` : ''}</span></span>
            <span class="side"><b>${money(net)}</b>${net !== Number(p.price) ? `<small><s>${money(p.price)}</s></small>` : ''}${q !== 1 ? `<small>${num(q)} ${esc(p.unit || '')}: ${money(tot)}</small>` : ''}</span></div>`;
        }).join('') + (pick ? '' : '<p class="small" style="margin:8px 0 0">Sản phẩm có quy tắc riêng hiện trước. Chọn 1 sản phẩm để thử theo số lượng và ngày.</p>');
      };
      D.m2oProduct($('#tp', v), { create: null, createEdit: null, onPick: p => { pick = p; draw(); } });
      $('#tq', v).addEventListener('input', draw);
      $('#tdt', v).addEventListener('change', draw);
      draw();
    }
    const asg = $('#asg', v);
    if (asg) asg.onclick = () => D.sheet({
      title: `Gắn khách vào "${pl.name}"`, sub: 'Tick khách dùng bảng giá này. Bỏ tick là trả khách về bảng giá mặc định.', wide: true,
      body: `<input type="search" class="asg-q" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Tìm khách" aria-label="Tìm khách"><div class="asg-list">${S.customers.slice().sort((a, b) => a.name.localeCompare(b.name, 'vi')).map(c => `<label class="check" data-n="${esc(norm(c.name + ' ' + (c.province || '')))}"><input type="checkbox" value="${c.id}" ${c.pricelist_id === id ? 'checked' : ''}> ${esc(c.name)} <span class="small">${esc(c.province || '')}${c.pricelist_id && c.pricelist_id !== id ? ' · đang ở ' + esc(S.pricelists.find(x => x.id === c.pricelist_id)?.name || '') : ''}</span></label>`).join('')}</div>`,
      onOpen: form => { const q = $('.asg-q', form); q.oninput = () => { const k = norm(q.value); $$('.asg-list label', form).forEach(l => { l.hidden = k && !l.dataset.n.includes(k); }); }; },
      onSubmit: async form => {
        const on = new Set($$('.asg-list input:checked', form).map(x => Number(x.value)));
        const ch = S.customers.filter(c => on.has(c.id) !== (c.pricelist_id === id));
        await D.bulkRun(ch, c => D.Store.saveRow('customers', { id: c.id, pricelist_id: on.has(c.id) ? id : null }), 'Đã gắn bảng giá');
        await D.refresh(true); D.route(); return true;
      }
    });
  }
  // Giá thử của 1 sản phẩm theo bảng giá: đơn giá sau giảm, thành tiền theo SL (cùng cách tính với dòng đơn), hàng tặng
  function previewPrice(pl, p, qty = 1, date = D.today()) {
    const fake = { id: -1, pricelist_id: pl.id };
    const save = S.customers; S.customers = [...S.customers, fake];
    try {
      const r = D.priceRule(-1, p.id, qty, date), promo = D.promoFor(-1, p.id, qty, date);
      if (!r && !promo) return null;
      const pct = r ? r.percent : 0;
      return { item: r ? r.item : promo.rule, promo, net: Math.round(p.price * (1 - pct / 100)), total: D.lineAmt({ qty, price: p.price, discount: pct }) };
    } finally { S.customers = save; }
  }

  // ================= Nhập dữ liệu từ Excel (mẫu Nhập - Bán - Tồn) =================
  const PROV = s => { const t = String(s || '').trim(); if (/^(tp\.?\s*)?(hcm|hồ chí minh|sài gòn|sg)$/i.test(t) || /^tp\.?hcm$/i.test(t)) return 'TP.HCM'; if (/\(bd\)|bình dương/i.test(t)) return 'Bình Dương'; if (/vũng tàu|brvt/i.test(t)) return 'Bà Rịa - Vũng Tàu'; return t; };
  const toDate = x => { if (x instanceof Date && !isNaN(x)) return D.ymd(new Date(x.getTime() + 12 * 3600e3)); if (typeof x === 'number') return D.ymd(new Date(Math.round((x - 25569) * 864e5) + 12 * 3600e3)); const m = String(x || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
  const n0 = x => (typeof x === 'number' ? x : Number(String(x ?? '').replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.')) || 0);
  const findSheet = (wb, re) => wb.SheetNames.find(n => re.test(norm(n)));
  // Đọc 1 sheet thành mảng object theo dòng tiêu đề (tìm dòng có cột khớp tên)
  const readSheet = (wb, name, must) => {
    if (!name) return [];
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    const hi = rows.findIndex(r => r && r.some(c => norm(c) === norm(must)));
    if (hi < 0) return [];
    const head = rows[hi].map(h => norm(String(h || '').trim()));
    return rows.slice(hi + 1).filter(r => r && r.some(c => c !== null && c !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  };
  const col = (r, ...ks) => { for (const k of ks) { const v = r[norm(k)]; if (v !== undefined && v !== null && v !== '') return v; } return null; };

  function buildPlan(wb, opt) {
    const N = readSheet(wb, findSheet(wb, /nhap/), 'Số chứng từ');
    const B = readSheet(wb, findSheet(wb, /ban/), 'Tên khách hàng');
    const T = readSheet(wb, findSheet(wb, /ton/), 'Mã hàng');
    const issues = [];
    const prefixOf = sku => String(sku).split(/[-_.]/)[0].toUpperCase();
    // Sản phẩm
    const prods = new Map();
    const addP = (sku, name, unit) => { sku = String(sku || '').trim(); if (!sku) return; if (!prods.has(sku)) prods.set(sku, { sku, name: String(name || sku).trim(), unit: String(unit || 'cái').trim().toLowerCase(), price: 0, invoice_name: '', brand: prefixOf(sku) }); };
    T.forEach(r => addP(col(r, 'Mã hàng'), col(r, 'Tên hàng'), col(r, 'ĐVT')));
    N.forEach(r => addP(col(r, 'Mã hàng'), col(r, 'Tên hàng'), col(r, 'ĐVT')));
    B.forEach(r => addP(col(r, 'Mã hàng (CRM)', 'Mã hàng'), col(r, 'Tên hàng hóa (CRM)', 'Tên hàng'), col(r, 'ĐVT')));
    // Giá niêm yết = đơn giá gần nhất trên sổ bán; tên trên toa = tên xuất hiện nhiều nhất
    const toa = {};
    B.slice().sort((a, b) => toDate(col(a, 'Ngày bán')).localeCompare(toDate(col(b, 'Ngày bán')))).forEach(r => {
      const p = prods.get(String(col(r, 'Mã hàng (CRM)', 'Mã hàng') || '').trim()); if (!p) return;
      if (n0(col(r, 'Đơn giá'))) p.price = n0(col(r, 'Đơn giá'));
      const t = String(col(r, 'Tên sản phẩm (Trên toa hàng)') || '').trim(); if (t) { (toa[p.sku] ||= {}); toa[p.sku][t] = (toa[p.sku][t] || 0) + 1; }
    });
    prods.forEach(p => { const m = toa[p.sku]; if (m) p.invoice_name = Object.entries(m).sort((a, b) => b[1] - a[1])[0][0]; });
    // Brand theo tiền tố mã (người dùng đổi tên được ở bước xem trước)
    const prefixes = {}; prods.forEach(p => { prefixes[p.brand] = (prefixes[p.brand] || 0) + 1; });
    // Mặc định: tiền tố có từ 3 mã trở lên là brand; tiền tố lẻ bắt đầu bằng brand lớn thì gộp vào (YA400 vào YA), còn lại để trống
    const majors = Object.keys(prefixes).filter(k => prefixes[k] >= 3).sort((a, b) => b.length - a.length);
    const guess = k => (prefixes[k] >= 3 ? k : majors.find(m => k.startsWith(m)) || '');
    const brandName = k => opt.brandMap?.[k] ?? guess(k);
    const brands = [...new Set(Object.keys(prefixes).map(brandName).filter(Boolean))].map(name => ({ key: name, name, prefix: Object.keys(prefixes).filter(k => brandName(k) === name).join(', ') }));
    prods.forEach(p => { p.brand = brandName(p.brand) || ''; });
    // Khách: "Tên - Tỉnh" tách tên và tỉnh
    const custs = new Map();
    B.forEach(r => { const raw = String(col(r, 'Tên khách hàng') || '').trim(); if (!raw || custs.has(raw)) return; custs.set(raw, { key: raw, name: raw, province: PROV(col(r, 'Tỉnh/TP', 'Tỉnh/Thành phố') || raw.split(' - ').slice(1).pop() || '') }); });
    // NCC: gom theo mã số thuế (cột Mã KH dạng "<mã số thuế> - <mã NCC>")
    const sups = new Map(), supKey = r => { const code = String(col(r, 'Mã KH') || '').split(' - ')[0].trim(); return code || String(col(r, 'Tên KH') || '').trim(); };
    const supNames = {};
    N.forEach(r => { const k = supKey(r); if (!k) return; const nm = String(col(r, 'Tên KH') || k).trim(); (supNames[k] ||= {}); supNames[k][nm] = (supNames[k][nm] || 0) + 1; if (!sups.has(k)) sups.set(k, { key: k, name: nm, tax_code: /^\d{8,14}$/.test(k) ? k : '', address: col(r, 'Tỉnh/Thành phố') || '' }); });
    sups.forEach(s => { s.name = Object.entries(supNames[s.key]).sort((a, b) => b[1] - a[1])[0][0]; });
    // Đơn mua: theo Số chứng từ
    const pur = new Map();
    N.forEach((r, i) => {
      const ref = String(col(r, 'Số chứng từ') || `DONG${i + 3}`).trim(), sku = String(col(r, 'Mã hàng') || '').trim();
      let qty = n0(col(r, 'SL nhập'));
      // Ô số lượng bị ghi chữ: suy từ Thành tiền / Đơn giá
      if (!(qty > 0) && typeof col(r, 'SL nhập') === 'string' && n0(col(r, 'Thành tiền')) && n0(col(r, 'Đơn giá nhập'))) { qty = Math.round(n0(col(r, 'Thành tiền')) / n0(col(r, 'Đơn giá nhập'))); issues.push({ k: 'sl', t: `Sổ nhập dòng ${i + 3} (${ref}, ${sku}): ô SL nhập ghi chữ, app suy ra ${qty} từ Thành tiền / Đơn giá` }); }
      if (!sku || !(qty > 0)) { issues.push({ k: 'nhap', t: `Sổ nhập dòng ${i + 3}: thiếu mã hàng hoặc số lượng, bỏ qua` }); return; }
      const d = pur.get(ref) || { ref, date: toDate(col(r, 'Ngày chứng từ', 'Ngày hạch toán')), partner: supKey(r), lines: [] };
      const amt = n0(col(r, 'Thành tiền')) || qty * n0(col(r, 'Đơn giá nhập')), ck = n0(col(r, 'Chiết khấu')), vat = n0(col(r, 'Thuế GTGT'));
      const unit = opt.vatInCost ? (n0(col(r, 'Tổng thanh toán')) || amt - ck + vat) / qty : n0(col(r, 'Đơn giá nhập'));
      d.lines.push({ sku, qty, price: Math.round(unit), discount: !opt.vatInCost && amt ? Math.round(ck / amt * 10000) / 100 : 0 });
      pur.set(ref, d);
    });
    // Đơn bán: không có số đơn nên gom theo ngày + khách
    const ord = new Map(); let mis = 0, promo = 0, ret = 0, noKho = 0;
    B.forEach((r, i) => {
      const date = toDate(col(r, 'Ngày bán')), cust = String(col(r, 'Tên khách hàng') || '').trim(), sku = String(col(r, 'Mã hàng (CRM)', 'Mã hàng') || '').trim(), qty = n0(col(r, 'Số lượng'));
      if (!date || !cust || !sku || !(qty > 0)) { issues.push({ k: 'ban', t: `Sổ bán dòng ${i + 3}: thiếu ngày, khách, mã hàng hoặc số lượng, bỏ qua` }); return; }
      const key = date + '|' + cust;
      const d = ord.get(key) || { ref: '', date, partner: cust, lines: [], notes: new Set() };
      const price = n0(col(r, 'Đơn giá')), c1 = n0(col(r, 'CK1')), c2 = n0(col(r, 'CK2')), fin = n0(col(r, 'Giá bán cuối'));
      const k1 = c1 > 1 ? c1 / 100 : c1, k2 = c2 > 1 ? c2 / 100 : c2;
      let disc = (1 - (1 - k1) * (1 - k2)) * 100;
      if (price && fin && Math.abs(price * (1 - disc / 100) - fin) > 1) { disc = (1 - fin / price) * 100; mis++; }
      const note = String(col(r, 'Ghi chú') || '').trim();
      if (note) d.notes.add(note);
      if (/tặng|tang\b/i.test(note)) promo++;
      if (n0(col(r, 'Giảm trừ SL hàng trả'))) ret++;
      if (!col(r, 'Kho')) noKho++;
      d.lines.push({ sku, qty, price: Math.round(price || fin), discount: Math.max(0, Math.min(100, Math.round(disc * 100) / 100)) });
      ord.set(key, d);
    });
    const orders = [...ord.values()].map(d => ({ ...d, note: [...d.notes].join('; ') }));
    if (mis) issues.push({ k: 'gia', t: `${num(mis)} dòng bán có "Giá bán cuối" không khớp CK1, CK2 (giá net, giảm tiền tay): app lấy theo Giá bán cuối` });
    if (promo) issues.push({ k: 'tang', t: `${num(promo)} dòng ghi khuyến mãi tặng hàng trong ghi chú: hàng tặng không có dòng riêng nên tồn kho có thể lệch, kiểm lại sau khi nhập` });
    if (ret) issues.push({ k: 'tra', t: `${num(ret)} dòng có hàng trả: chưa nhập tự động, lập phiếu nhập trả hàng sau` });
    if (noKho) issues.push({ k: 'kho', t: `${num(noKho)} dòng bán không ghi kho: nhập vào kho mặc định` });
    // Tồn dự kiến sau khi nhập
    const bal = {}; pur.forEach(d => d.lines.forEach(l => { bal[l.sku] = (bal[l.sku] || 0) + l.qty; })); orders.forEach(d => d.lines.forEach(l => { bal[l.sku] = (bal[l.sku] || 0) - l.qty; }));
    const neg = Object.entries(bal).filter(([, q]) => q < 0);
    if (neg.length) issues.push({ k: 'am', t: `${num(neg.length)} mã sẽ tồn âm (bán nhiều hơn nhập): ${neg.slice(0, 8).map(([k, q]) => `${k} (${num(q)})`).join(', ')}${neg.length > 8 ? '...' : ''}` });
    return { products: [...prods.values()], brands, prefixes, customers: [...custs.values()], suppliers: [...sups.values()], purchases: [...pur.values()], orders, issues, paid: !!opt.paid,
      totals: { sales: sum(orders.flatMap(d => d.lines), l => l.qty * l.price * (1 - l.discount / 100)), buys: sum([...pur.values()].flatMap(d => d.lines), l => l.qty * l.price * (1 - l.discount / 100)), saleLines: B.length, buyLines: N.length } };
  }

  // Bản thật: nhập qua các hàm thường (ngày chứng từ đúng, phiếu kho ghi theo ngày nhập)
  async function importViaApi(plan, onStep) {
    const St = D.Store, out = { created: {}, errors: [] }, inc = k => { out.created[k] = (out.created[k] || 0) + 1; };
    const bid = {}, pid = {}, cid = {}, sid = {};
    for (const b of plan.brands) { const ex = S.brands.find(x => norm(x.name) === norm(b.name)); bid[b.key] = ex ? ex.id : (inc('brands'), (await St.saveRow('brands', { name: b.name, code_prefix: b.prefix, logo: '', note: 'Nhập từ Excel', active: true })).id); }
    // Danh mục sản phẩm: tự phân nhóm theo tên (quy tắc ở js/categories.js), thiếu danh mục thì tạo
    const cats = (S.product_categories || []).slice();
    const categFor = async p => (window.DMS_CATEG ? window.DMS_CATEG.ensurePath(cats, window.DMS_CATEG.classify(p), r => St.saveRow('product_categories', r)) : null);
    for (const p of plan.products) {
      const ex = S.products.find(x => x.sku === p.sku);
      if (ex) { pid[p.sku] = ex.id; if (!ex.categ_id) await St.saveRow('products', { id: ex.id, categ_id: await categFor(ex) }); continue; }
      const kind = /^bảo hành$|^phí |^dịch vụ|^vận chuyển|^lắp đặt/i.test(p.name) ? 'dich_vu' : 'hang_hoa';
      inc('products');
      pid[p.sku] = (await St.saveRow('products', { sku: p.sku, name: p.name, unit: p.unit, price: p.price, cost: 0, min_qty: 0, active: true, tracking: 'none', brand_id: bid[p.brand] || null, categ_id: await categFor({ name: p.name, kind }), image: '', invoice_name: p.invoice_name, category: '', kind })).id;
    }
    for (const c of plan.customers) { const ex = S.customers.find(x => norm(x.name) === norm(c.name)); cid[c.key] = ex ? ex.id : (inc('customers'), (await St.saveRow('customers', { name: c.name, phone: '', email: '', address: '', note: '', province: c.province })).id); }
    for (const c of plan.suppliers) { const ex = S.suppliers.find(x => norm(x.name) === norm(c.name)); sid[c.key] = ex ? ex.id : (inc('suppliers'), (await St.saveRow('suppliers', { name: c.name, phone: '', email: '', address: c.address || '', tax_code: c.tax_code || '', note: '' })).id); }
    await D.refresh(true);
    const docs = [...plan.purchases.map(d => ({ ...d, t: 'purchase' })), ...plan.orders.map(d => ({ ...d, t: 'order' }))].sort((a, b) => a.date.localeCompare(b.date) || (a.t === 'purchase' ? -1 : 1));
    let n = 0;
    for (const dd of docs) {
      try {
        const pId = dd.t === 'order' ? cid[dd.partner] : sid[dd.partner];
        const partner = S[dd.t === 'order' ? 'customers' : 'suppliers'].find(x => x.id === pId);
        const items = dd.lines.map(l => { const p = S.products.find(x => x.id === pid[l.sku]); return { product_id: p?.id || null, product_name: p?.name || l.sku, unit: p?.unit || 'cái', qty: l.qty, price: l.price, discount: l.discount }; });
        const d = await St.saveDoc(dd.t, { order_date: dd.date, partner_id: pId, partner_name: partner.name, phone: '', address: '', shipping_fee: 0, discount: 0, note: [dd.note, dd.ref ? 'Số CT gốc ' + dd.ref : ''].filter(Boolean).join(' · ') }, items);
        for (const s2 of (dd.t === 'order' ? ['da_xac_nhan', 'dang_giao', 'hoan_tat'] : ['da_dat', 'da_nhan'])) await St.setDocStatus(dd.t, d.id, s2);
        if (plan.paid) await St.saveRow('payments', dd.t === 'order' ? { pay_date: dd.date, direction: 'thu', category: 'ban_hang', customer_id: pId, order_id: d.id, partner_name: partner.name, amount: d.total, method: 'chuyen_khoan', note: 'Nhập từ Excel' } : { pay_date: dd.date, direction: 'chi', category: 'mua_hang', supplier_id: pId, purchase_id: d.id, partner_name: partner.name, amount: d.total, method: 'chuyen_khoan', note: 'Nhập từ Excel' });
        inc(dd.t === 'order' ? 'orders' : 'purchases');
      } catch (e) { out.errors.push(`${dd.ref || dd.date} ${dd.partner}: ${D.Store.viErr(e)}`); }
      onStep?.(++n, docs.length);
    }
    return out;
  }

  function importPage(v) {
    if (!D.canSettings()) return D.go('');
    D.nav = 'nhap-du-lieu';
    let wb = null, plan = null;
    const opt = D.filter('imp', { paid: false, vatInCost: true, brandMap: {} });
    v.innerHTML = `<div class="page-head"><div><h1>Nhập dữ liệu từ Excel</h1><p class="sub">Dùng file theo mẫu Nhập - Bán - Tồn (3 sheet: Sổ nhập hàng, Sổ bán hàng, Tồn kho). App đọc, gom đơn, chuẩn hoá tỉnh và brand, báo lỗi trước; bấm "Ghi vào hệ thống" mới ghi.</p></div>
        <div class="acts"><button type="button" class="btn" id="tpl">Tải file mẫu</button></div></div>
      <div class="card"><div class="imp-drop" id="drop" tabindex="0" role="button" aria-label="Chọn file Excel">${D.icon('upload')}<b>Chọn hoặc kéo file Excel (.xlsx) vào đây</b><span class="small">File chỉ được đọc trên máy này, không gửi đi đâu cho tới khi bạn bấm Ghi.</span></div>
        <input type="file" id="file" accept=".xlsx,.xls" hidden></div>
      <div id="prev"></div>`;
    const file = $('#file', v), drop = $('#drop', v);
    const load = async f => {
      if (!f) return;
      drop.classList.add('busy');
      try {
        await D.loadXLSX();
        wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        render(f.name);
      } catch (e) { D.toast('Không đọc được file: ' + e.message, 'bad'); } finally { drop.classList.remove('busy'); }
    };
    drop.onclick = () => file.click();
    drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
    file.onchange = () => load(file.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); };
    $('#tpl', v).onclick = () => D.writeBook('mau-nhap-ban-ton', [
      ['SỔ NHẬP HÀNG', [{ 'Ngày hạch toán': '', 'Ngày chứng từ': '', 'Số chứng từ': '', 'Mã KH': '', 'Tên KH': '', 'Mã hàng': '', 'Tên hàng': '', 'ĐVT': '', 'SL nhập': '', 'Đơn giá nhập': '', 'Thành tiền': '', 'Chiết khấu': '', 'Thuế GTGT': '', 'Tổng thanh toán': '', 'Tỉnh/Thành phố': '' }]],
      ['SỔ BÁN HÀNG', [{ 'Ngày bán': '', 'Tên khách hàng': '', 'Tỉnh/TP': '', 'Kho': '', 'Mã hàng (CRM)': '', 'Tên hàng hóa (CRM)': '', 'Tên sản phẩm (Trên toa hàng)': '', 'ĐVT': '', 'Số lượng': '', 'Đơn giá': '', 'CK1': '', 'CK2': '', 'Giá bán cuối': '', 'Thành tiền': '', 'Ghi chú': '' }]],
      ['TỒN KHO', [{ 'Mã hàng': '', 'Tên hàng': '', 'ĐVT': '' }]]
    ]);
    const render = fname => {
      plan = buildPlan(wb, opt);
      const ex = { p: plan.products.filter(p => S.products.some(x => x.sku === p.sku)).length, c: plan.customers.filter(c => S.customers.some(x => norm(x.name) === norm(c.name))).length };
      const lock = D.lockDate();
      const lockedN = lock ? [...plan.orders, ...plan.purchases].filter(d => d.date <= lock).length : 0;
      $('#prev', v).innerHTML = `<div class="card mt16"><div class="card-head"><h2>Xem trước: ${esc(fname || '')}</h2><span class="small">${num(plan.totals.buyLines)} dòng nhập · ${num(plan.totals.saleLines)} dòng bán</span></div>
        <div class="imp-kpi">
          <div><b>${num(plan.products.length)}</b><span>sản phẩm (${num(ex.p)} đã có)</span></div><div><b>${num(plan.brands.length)}</b><span>brand</span></div>
          <div><b>${num(plan.customers.length)}</b><span>khách (${num(ex.c)} đã có)</span></div><div><b>${num(plan.suppliers.length)}</b><span>nhà cung cấp</span></div>
          <div><b>${num(plan.purchases.length)}</b><span>đơn mua · ${D.short(plan.totals.buys)}</span></div><div><b>${num(plan.orders.length)}</b><span>đơn bán · ${D.short(plan.totals.sales)}</span></div></div>
        <h3>Brand theo tiền tố mã</h3><p class="small" style="margin:0 0 8px">Sửa tên brand cho đúng; nhiều tiền tố cùng tên thì gộp thành 1 brand (ví dụ LS và PKLS là Laisai). Để trống thì sản phẩm không gắn brand.</p>
        <div class="imp-brands">${Object.entries(plan.prefixes).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<label class="field"><span>${esc(k)} · ${num(n)} mã</span><input data-pf="${esc(k)}" value="${esc(opt.brandMap[k] ?? k)}"></label>`).join('')}</div>
        <h3>Tuỳ chọn</h3>
        <label class="check"><input type="checkbox" id="vat" ${opt.vatInCost ? 'checked' : ''}> Giá nhập gồm thuế GTGT (giá vốn = tổng thanh toán / số lượng). Bỏ chọn nếu được khấu trừ thuế.</label>
        <label class="check"><input type="checkbox" id="paid" ${opt.paid ? 'checked' : ''}> Coi như đã thanh toán hết (tạo phiếu thu, phiếu chi). Không chọn thì toàn bộ đơn thành công nợ.</label>
        ${D.Store.mode === 'demo' ? `<label class="check"><input type="checkbox" id="clean" ${opt.clean ? 'checked' : ''}> Xoá dữ liệu mẫu trước khi nhập (giữ người dùng), để xem riêng dữ liệu của nhóm</label>` : ''}
        ${lockedN && !(D.Store.mode === 'demo' && opt.clean) ? `<div class="banner warn">${D.icon('lock')}<span>${num(lockedN)} chứng từ có ngày trong kỳ đã chốt sổ (đến ${fmtDate(lock)}) sẽ không ghi được. Mở lại các kỳ đã chốt ở Kế toán > Khoá sổ trước khi nhập.</span></div>` : ''}
        <h3>Cần chú ý (${num(plan.issues.length)})</h3>
        ${plan.issues.length ? `<ul class="imp-iss">${plan.issues.map(x => `<li>${esc(x.t)}</li>`).join('')}</ul>` : '<p class="muted">Không thấy vấn đề.</p>'}
        <h3>Vài đơn bán đầu tiên</h3>
        <div class="list">${plan.orders.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map(d => `<div class="item static"><span class="main"><b>${fmtDate(d.date)} · ${esc(d.partner)}</b><span>${d.lines.map(l => `${esc(l.sku)} x${num(l.qty)}${l.discount ? ` (CK ${String(l.discount).replace('.', ',')}%)` : ''}`).join(', ')}${d.note ? ' · ' + esc(d.note) : ''}</span></span><span class="side"><b>${money(sum(d.lines, l => l.qty * l.price * (1 - l.discount / 100)))}</b></span></div>`).join('')}</div>
        <div class="actbar" style="margin-top:16px"><button type="button" class="btn primary" id="run">Ghi vào hệ thống</button><span class="small" id="prog"></span></div>
        <p class="small" style="margin:8px 0 0">${D.Store.mode === 'demo' ? 'Bản chạy thử: dữ liệu chỉ nằm trên trình duyệt này.' : 'Dữ liệu thật: ghi lên Supabase, có thể mất vài phút. Đừng đóng trang.'} Đơn được ghi theo đúng ngày trên file, đơn bán ở trạng thái Đã giao, đơn mua Đã nhận hàng.</p></div>`;
      $$('[data-pf]', v).forEach(i => { i.onchange = () => { opt.brandMap[i.dataset.pf] = i.value.trim(); render(fname); }; });
      $('#vat', v).onchange = e => { opt.vatInCost = e.target.checked; render(fname); };
      $('#paid', v).onchange = e => { opt.paid = e.target.checked; render(fname); };
      const cl = $('#clean', v); if (cl) cl.onchange = e => { opt.clean = e.target.checked; render(fname); };
      $('#run', v).onclick = async e => {
        if (!(await D.confirm('Ghi dữ liệu vào hệ thống?', `${num(plan.products.length - ex.p)} sản phẩm mới, ${num(plan.customers.length - ex.c)} khách mới, ${num(plan.purchases.length)} đơn mua, ${num(plan.orders.length)} đơn bán. Muốn làm lại thì phải xoá tay, nên tải bản sao lưu trước.`, 'Ghi dữ liệu', false))) return;
        e.target.disabled = true;
        const prog = $('#prog', v), step = (i, n) => { prog.textContent = `Đang ghi ${num(i)} / ${num(n)} chứng từ...`; };
        const res = await D.attempt(async () => {
          if (D.Store.mode === 'demo' && opt.clean) { await D.Store.clearData(); await D.refresh(true); }
          return D.Store.importData ? D.Store.importData(plan, step) : importViaApi(plan, step);
        });
        e.target.disabled = false;
        if (!res) return;
        await D.refresh(true);
        prog.textContent = '';
        D.sheet({ title: 'Đã nhập xong', body: `<ul class="imp-iss">${Object.entries(res.created).map(([k, n]) => `<li>${{ brands: 'Brand', products: 'Sản phẩm', customers: 'Khách hàng', suppliers: 'Nhà cung cấp', purchases: 'Đơn mua', orders: 'Đơn bán' }[k] || k}: ${num(n)}</li>`).join('')}</ul>${res.errors.length ? `<h3>Lỗi (${num(res.errors.length)})</h3><ul class="imp-iss">${res.errors.slice(0, 30).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, submit: 'Xem tồn kho', onSubmit: () => { D.go('kho/xuat-nhap-ton'); return true; } });
      };
    };
  }

  D.brandsPage = brands;
  D.categsPage = categs;
  D.pricelistsPage = pricelists;
  D.pricelistPage = pricelistPage;
  D.routes['nhap-du-lieu'] = importPage;
  D.buildImportPlan = buildPlan;
})();
