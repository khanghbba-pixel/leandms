// Kiểm kê kiểu Odoo "Physical Inventory" (Inventory > Operations > Physical Inventory):
// không tạo phiếu trước; màn chính là danh sách tồn theo sản phẩm × vị trí × lô, nhập "Số đếm" ngay trên dòng (tự lưu),
// thấy chênh lệch tức thì; chọn dòng để Áp dụng, Đặt bằng tồn hệ thống, Xoá số đếm, Giao việc đếm; "Áp dụng tất cả"; "Thêm dòng"
// cho hàng chưa có ở vị trí. Áp dụng = sinh 1 phiếu kiểm kê (KK) đã áp dụng, ghi điều chỉnh vào sổ nhập xuất (lịch sử ở "Lịch sử kiểm kê").
// Số đếm đang dở lưu ở bảng inventory_counts (như inventory_quantity trên stock.quant của Odoo), nhiều người đếm dần nhiều ngày được.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum, today } = D;

  const keyOf = (pid, loc, lot) => `${pid}|${loc}|${lot || ''}`;
  const pending = () => S.inventory_counts || [];
  const prodOf = id => S.products.find(p => p.id === id);
  const fmtQ = n => String(n).replace('.', ',');
  const hasCount = r => r.ic && r.ic.counted_qty != null && r.ic.counted_qty !== '';
  const diffOf = r => (hasCount(r) ? Math.round((Number(r.ic.counted_qty) - r.sys) * 100) / 100 : 0);
  const costOf = r => Number(prodOf(r.product_id)?.cost || 0);

  // Dòng = mọi tồn khác 0 (sản phẩm × vị trí × lô) + dòng đang có số đếm / được giao đếm (kể cả chưa có tồn)
  const buildRows = () => {
    const m = new Map();
    D.quants().forEach(q => {
      const p = prodOf(q.product_id); if (!p || !D.isGoods(p) || Math.abs(q.qty) < 1e-9) return;
      m.set(keyOf(q.product_id, q.location_id, q.lot), { product_id: q.product_id, location_id: q.location_id, lot: q.lot || '', sys: q.qty, ic: null });
    });
    pending().forEach(ic => {
      const k = keyOf(ic.product_id, ic.location_id, ic.lot);
      const r = m.get(k) || { product_id: ic.product_id, location_id: ic.location_id, lot: ic.lot || '', sys: D.qtyAt(ic.product_id, ic.location_id, ic.lot || ''), ic: null };
      r.ic = ic; m.set(k, r);
    });
    return [...m.values()].map(r => ({ ...r, key: keyOf(r.product_id, r.location_id, r.lot) }));
  };

  // Lưu số đếm của 1 dòng (tạo mới hoặc sửa dòng inventory_counts)
  async function saveCount(r, patch) {
    const row = { id: r.ic?.id, product_id: r.product_id, location_id: r.location_id, lot: r.lot || '', ...patch };
    const sv = await D.Store.saveRow('inventory_counts', row);
    const arr = (S.inventory_counts ||= []);
    const i = arr.findIndex(x => x.id === sv.id);
    if (i >= 0) arr[i] = { ...arr[i], ...sv }; else arr.push(sv);
    r.ic = arr.find(x => x.id === sv.id);
    return sv;
  }

  // Áp dụng: sinh phiếu kiểm kê, áp dụng ngay, xoá số đếm đã dùng (như "Apply" + "Inventory Adjustment Reference / Reason" của Odoo)
  function applySheet(rows) {
    const rs = rows.filter(hasCount);
    if (!rs.length) return D.toast('Chưa có dòng nào nhập số đếm', 'bad');
    const dq = sum(rs, diffOf), dv = Math.round(sum(rs, r => diffOf(r) * costOf(r)));
    const changed = rs.filter(r => Math.abs(diffOf(r)) > 1e-9).length;
    D.sheet({
      title: 'Áp dụng kiểm kê', submit: 'Áp dụng',
      body: `<div class="iv-sum"><div><span>Dòng có số đếm</span><b>${num(rs.length)}</b></div><div><span>Dòng chênh lệch</span><b>${num(changed)}</b></div>
          <div><span>Chênh lệch số lượng</span><b class="${dq < 0 ? 'neg' : dq > 0 ? 'pos' : ''}">${dq > 0 ? '+' : ''}${num(dq)}</b></div><div><span>Chênh lệch giá trị (giá vốn)</span><b class="${dv < 0 ? 'neg' : dv > 0 ? 'pos' : ''}">${dv > 0 ? '+' : ''}${money(dv)}</b></div></div>
        <label class="field wide" style="margin-top:12px"><span>Lý do điều chỉnh</span><input name="reason" value="Kiểm kê ngày ${esc(fmtDate(today()))}"></label>
        <p class="small" style="margin:8px 0 0">Tồn kho được cân bằng số đếm; chênh lệch ghi vào Sổ nhập xuất (lý do "Kiểm kê") và tính vào lời lỗ theo giá vốn. Xem lại ở "Lịch sử kiểm kê".</p>`,
      onSubmit: async form => {
        const reason = form.reason.value.trim() || 'Kiểm kê';
        let items = rs.map(r => ({ product_id: r.product_id, location_id: r.location_id, lot: r.lot || '', counted_qty: Number(r.ic.counted_qty) }));
        // Supabase: hàm kiểm kê tính theo sản phẩm (chưa theo vị trí / lô) nên gộp theo sản phẩm,
        // vị trí / lô chưa đếm của cùng sản phẩm giữ nguyên số hệ thống
        if (D.Store.mode !== 'demo') {
          const all = buildRows(), byP = {};
          [...new Set(rs.map(r => r.product_id))].forEach(pid => { byP[pid] = sum(all.filter(r => r.product_id === pid), r => (hasCount(r) && rs.includes(r) ? Number(r.ic.counted_qty) : r.sys)); });
          items = Object.entries(byP).map(([pid, q]) => ({ product_id: Number(pid), counted_qty: Math.max(0, Math.round(q * 100) / 100) }));
        }
        const ok = await D.attempt(async () => {
          const c = await D.Store.saveCount({ count_date: today(), note: reason }, items);
          await D.Store.countAction(c.id, 'apply');
          for (const r of rs) await D.Store.deleteRow('inventory_counts', r.ic.id);
        }, `Đã áp dụng ${num(rs.length)} dòng kiểm kê`);
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  // Giao việc đếm: chọn người, ngày (như "Request a Count"); tạo luôn hoạt động cho người được giao
  function assignSheet(rows) {
    const users = S.profiles.filter(p => p.active !== false);
    D.sheet({
      title: 'Giao việc đếm', submit: 'Giao việc',
      body: `<p class="small" style="margin:0 0 10px">${num(rows.length)} dòng. Người được giao thấy ở bộ lọc "Việc đếm của tôi" và nhận 1 hoạt động nhắc việc.</p>
        <div class="form-grid"><label class="field"><span>Người đếm</span><select name="u">${users.map(p => `<option value="${esc(p.id)}" ${p.id === S.me.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>
        <label class="field"><span>Ngày kiểm kê</span><input type="date" name="d" value="${esc(today())}"></label></div>`,
      onSubmit: async form => {
        const u = form.u.value, d = form.d.value || today();
        const ok = await D.attempt(async () => {
          for (const r of rows) await saveCount(r, { assigned_to: u, scheduled_date: d });
          const names = [...new Set(rows.map(r => prodOf(r.product_id)?.name).filter(Boolean))];
          await D.Store.saveActivity({ type: 'todo', summary: `Kiểm kê ${num(rows.length)} dòng: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '...' : ''}`, note: 'Mở Kho vận > Kiểm kê, lọc "Việc đếm của tôi" và nhập số đếm.', due_date: d, user_id: u });
        }, 'Đã giao việc đếm');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  // Thêm dòng: hàng chưa có ở vị trí (hoặc lô mới), nhập số đếm luôn
  function addLineSheet() {
    let pid = null;
    const locs = (S.locations || []).filter(l => l.active !== false);
    D.sheet({
      title: 'Thêm dòng kiểm kê', submit: 'Thêm',
      body: `<div class="form-grid"><label class="field wide"><span>Sản phẩm</span><input name="p" placeholder="Gõ tên hoặc mã"></label>
        <label class="field"><span>Vị trí</span><select name="l">${locs.map(l => `<option value="${l.id}" ${l.id === Number(S.settings.default_location_id) ? 'selected' : ''}>${esc(l.code)} · ${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Số lô (nếu có)</span><input name="lot" placeholder="Không theo lô"></label>
        <label class="field"><span>Số đếm</span><input name="q" class="money qty" inputmode="decimal" placeholder="0"></label></div>`,
      onOpen: form => D.m2oProduct(form.p, { goodsOnly: true, onPick: x => { pid = x ? x.id : null; } }),
      onSubmit: async form => {
        if (!pid) { D.toast('Chọn sản phẩm có trong danh mục', 'bad'); return false; }
        const loc = Number(form.l.value), lot = form.lot.value.trim();
        if (prodOf(pid)?.tracking === 'lot' && !lot) { D.toast('Sản phẩm theo lô: nhập số lô', 'bad'); return false; }
        const q = form.q.value.trim() === '' ? null : D.parseQty(form.q.value);
        if (q != null && q < 0) { D.toast('Số đếm không âm', 'bad'); return false; }
        const r = buildRows().find(x => x.key === keyOf(pid, loc, lot)) || { product_id: pid, location_id: loc, lot, sys: D.qtyAt(pid, loc, lot), ic: null };
        const ok = await D.attempt(() => saveCount(r, { counted_qty: q, scheduled_date: r.ic?.scheduled_date || today() }), 'Đã thêm dòng');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }

  function inventoryPage(v, params) {
    D.nav = 'kho/kiem-ke';
    const mgr = D.isMgr(), me = S.me.id;
    const multiLoc = (S.locations || []).filter(l => l.active !== false).length > 1;
    const anyLot = D.quants().some(q => q.lot);
    // Mở từ sản phẩm: lọc sẵn sản phẩm đó
    const sp = Number(params?.get?.('sp'));
    if (sp && prodOf(sp)) { const st = D.filter('lv-inventory', { view: 'list', facets: [], filters: [], groups: [] }); st.facets = [{ field: 'product', values: [prodOf(sp).name] }]; st.filters = []; }
    v.innerHTML = `<div class="page-head"><div><h1>Kiểm kê</h1><p class="sub">Như Physical Inventory của Odoo: nhập "Số đếm" ngay trên dòng (tự lưu), chênh lệch hiện ngay. Chọn dòng để Áp dụng, Đặt bằng tồn hệ thống, Xoá số đếm hoặc Giao việc đếm. ${mgr ? 'Áp dụng xong, chênh lệch ghi vào Sổ nhập xuất và lời lỗ theo giá vốn.' : 'Quản lý kiểm tra và áp dụng.'}</p></div></div><div id="lv"></div>`;
    const canEdit = r => mgr || !r.ic?.assigned_to || r.ic.assigned_to === me;
    D.listView($('#lv', v), {
      key: 'inventory', title: 'Kiểm kê',
      actions: `${mgr ? '<button type="button" class="btn primary" id="ivall" title="Áp dụng mọi dòng đã nhập số đếm">Áp dụng</button>' : ''}<button type="button" class="btn iv-add" id="ivadd" title="Thêm dòng kiểm kê (hàng chưa có ở vị trí, lô mới)" aria-label="Thêm dòng kiểm kê">+</button>`,
      rows: buildRows,
      rowKey: r => r.key,
      defaultOrder: (a, b) => a.location_id - b.location_id || (prodOf(a.product_id)?.name || '').localeCompare(prodOf(b.product_id)?.name || '', 'vi') || a.lot.localeCompare(b.lot),
      columns: [
        ...(multiLoc ? [{ key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }] : []),
        { key: 'product', label: 'Sản phẩm', required: true, get: r => prodOf(r.product_id)?.name || '', render: r => { const p = prodOf(r.product_id); return `<b>${esc(p?.name || '')}</b> <span class="small muted">${esc(p?.sku || '')}</span>`; }, cls: 'clip' },
        { key: 'categ', label: 'Danh mục', get: r => D.categName?.(prodOf(r.product_id)) || '', optional: 'hide', cls: 'clip' },
        ...(anyLot ? [{ key: 'lot', label: 'Lô', get: r => r.lot || '' }] : [{ key: 'lot', label: 'Lô', get: r => r.lot || '', optional: 'hide' }]),
        { key: 'cnt', label: 'Số đếm', get: r => (hasCount(r) ? Number(r.ic.counted_qty) : null), align: 'r', fmt: n => (n == null ? '' : num(n)),
          render: r => (canEdit(r) ? `<input class="iv-in money qty" data-k="${esc(r.key)}" inputmode="decimal" value="${hasCount(r) ? esc(fmtQ(r.ic.counted_qty)) : ''}" placeholder="" aria-label="Số đếm ${esc(prodOf(r.product_id)?.name || '')}">` : (hasCount(r) ? `<b>${num(r.ic.counted_qty)}</b>` : '<span class="muted">-</span>')) },
        { key: 'sys', label: 'Tồn hệ thống', get: r => r.sys, align: 'r', fmt: num, sum: true, render: r => `<span class="${r.sys < 0 ? 'owe' : ''}">${num(r.sys)}</span>` },
        { key: 'diff', label: 'Chênh lệch', get: diffOf, align: 'r', fmt: num, sum: true, render: r => { if (!hasCount(r)) return '<b class="iv-d"></b>'; const d = diffOf(r); return `<b class="iv-d ${d < 0 ? 'neg' : d > 0 ? 'pos' : 'muted'}">${d > 0 ? '+' : ''}${num(d)}</b>`; } },
        ...(mgr ? [{ key: 'val', label: 'Giá trị chênh lệch', get: r => Math.round(diffOf(r) * costOf(r)), align: 'r', sum: true }] : []),
        { key: 'unit', label: 'Đơn vị', get: r => prodOf(r.product_id)?.unit || '', optional: 'hide' },
        { key: 'date', label: 'Ngày kiểm kê', get: r => r.ic?.scheduled_date || '', fmt: fmtDate },
        { key: 'who', label: 'Người đếm', get: r => (r.ic?.assigned_to ? D.nameOf(r.ic.assigned_to) : '') },
        { key: 'upd', label: 'Đếm lúc', get: r => (hasCount(r) ? r.ic.updated_at || r.ic.created_at || '' : ''), fmt: D.fmtDT, optional: 'hide' }
      ],
      searchFields: [{ key: 'product', label: 'Sản phẩm', get: r => [prodOf(r.product_id)?.name || '', prodOf(r.product_id)?.sku || ''] }, { key: 'lot', label: 'Lô', get: r => r.lot }, ...(multiLoc ? [{ key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }] : [])],
      filters: [
        { key: 'todo', group: 'Kiểm kê', label: 'Cần đếm (đến ngày kiểm kê)', fn: r => !!r.ic?.scheduled_date && r.ic.scheduled_date <= today() && !hasCount(r) },
        { key: 'mine', group: 'Kiểm kê', label: 'Việc đếm của tôi', fn: r => r.ic?.assigned_to === me },
        { key: 'set', group: 'Kiểm kê', label: 'Đã nhập số đếm (chờ áp dụng)', fn: hasCount },
        { key: 'diff', group: 'Kiểm kê', label: 'Có chênh lệch', fn: r => hasCount(r) && Math.abs(diffOf(r)) > 1e-9 },
        { key: 'neg', group: 'Tồn', label: 'Tồn âm', fn: r => r.sys < 0 },
        { key: 'pos', group: 'Tồn', label: 'Còn hàng', fn: r => r.sys > 0 },
        ...(S.product_categories || []).filter(c => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name, 'vi')).map(c => ({ key: 'cg:' + c.id, group: 'Danh mục', label: c.name, fn: r => D.inCateg?.(prodOf(r.product_id), c.id) }))
      ],
      groupBys: [
        ...(multiLoc ? [{ key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }] : []),
        { key: 'cgr', label: 'Danh mục cha', get: r => D.categRootName?.(prodOf(r.product_id)) || 'Chưa có danh mục' },
        { key: 'product', label: 'Sản phẩm', get: r => prodOf(r.product_id)?.name || '' },
        { key: 'who', label: 'Người đếm', get: r => (r.ic?.assigned_to ? D.nameOf(r.ic.assigned_to) : 'Chưa giao') },
        { key: 'state', label: 'Tình trạng đếm', get: r => (!hasCount(r) ? 'Chưa đếm' : Math.abs(diffOf(r)) > 1e-9 ? 'Lệch' : 'Khớp') }
      ],
      bulk: [
        { label: 'Áp dụng', mgr: true, only: hasCount, none: 'Các dòng chọn chưa nhập số đếm', run: rs => applySheet(rs) },
        { label: 'Đặt bằng tồn hệ thống', only: canEdit, none: 'Dòng đã giao cho người khác đếm', run: rs => D.bulkRun(rs, r => saveCount(r, { counted_qty: Math.max(0, r.sys) }), 'Đã đặt số đếm').then(() => D.route()) },
        { label: 'Xoá số đếm', only: r => hasCount(r) && canEdit(r), none: 'Các dòng chọn chưa có số đếm', run: rs => D.bulkRun(rs, r => saveCount(r, { counted_qty: null }), 'Đã xoá số đếm').then(() => D.route()) },
        { label: 'Giao việc đếm', mgr: true, run: rs => assignSheet(rs) }
      ],
      pivotRow: 'cgr', pivotMeasure: mgr ? 'val' : 'diff'
    });
    const lv = $('#lv', v);
    // Nhập số đếm: lưu khi rời ô / bấm Enter, Enter nhảy xuống dòng dưới (như sửa trực tiếp trên danh sách của Odoo)
    const rowByKey = k => buildRows().find(r => r.key === k);
    const commit = async inp => {
      const r = rowByKey(inp.dataset.k); if (!r) return;
      const raw = inp.value.trim(), q = raw === '' ? null : D.parseQty(raw);
      const cur = hasCount(r) ? Number(r.ic.counted_qty) : null;
      if (q === cur) return;
      if (q != null && q < 0) { D.toast('Số đếm không âm', 'bad'); inp.value = cur == null ? '' : fmtQ(cur); return; }
      inp.classList.add('saving');
      const ok = await D.attempt(() => saveCount(r, { counted_qty: q, ...(q != null && !r.ic?.scheduled_date ? { scheduled_date: today() } : {}) }));
      inp.classList.remove('saving');
      if (!ok) return;
      // Cập nhật chênh lệch ngay trên dòng, không vẽ lại cả bảng (giữ chỗ con trỏ để nhập tiếp)
      const d = q == null ? null : Math.round((q - r.sys) * 100) / 100, dEl = $('.iv-d', inp.closest('tr'));
      if (dEl) { dEl.textContent = d == null ? '' : (d > 0 ? '+' : '') + num(d); dEl.className = 'iv-d ' + (d == null ? '' : d < 0 ? 'neg' : d > 0 ? 'pos' : 'muted'); }
      inp.classList.add('saved'); setTimeout(() => inp.classList.remove('saved'), 900);
    };
    lv.addEventListener('change', e => { if (e.target.matches('.iv-in')) commit(e.target); }, true);
    lv.addEventListener('keydown', e => {
      if (!e.target.matches('.iv-in') || e.key !== 'Enter') return;
      e.preventDefault();
      const ins = $$('.iv-in', lv), i = ins.indexOf(e.target);
      e.target.blur();
      (ins[i + 1] || e.target).focus(); ins[i + 1]?.select();
    }, true);
    lv.addEventListener('click', e => { if (e.target.matches('.iv-in')) e.stopPropagation(); }, true);
    const all = $('#ivall', v); if (all) all.onclick = () => applySheet(buildRows());
    $('#ivadd', v).onclick = () => addLineSheet();
  }

  // Lịch sử kiểm kê: danh sách phiếu KK đã áp dụng (và phiếu cũ còn nháp)
  const baseKho = D.routes.kho;
  D.routes.kho = (v, segs, params) => {
    const [b, c] = segs;
    if (b === 'kiem-ke' && (!c || c === 'moi')) return inventoryPage(v, params);
    if (b === 'kiem-ke' && c === 'lich-su') { const r = baseKho(v, ['kiem-ke'], params); D.nav = 'kho/kiem-ke/lich-su'; return r; }
    return baseKho(v, segs, params);
  };
  D.inventoryPage = inventoryPage;
})();
