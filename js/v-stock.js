// Kho vận (theo luồng Odoo Inventory): tổng quan kho, phiếu nhập kho, phiếu xuất kho, kiểm kê, sổ nhập xuất; Sản phẩm
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, fmtDT, S, sum } = D;

  const stockState = p => {
    if (D.isService(p)) return { label: 'Dịch vụ', c: 'var(--gray)', k: 'dv' };
    const q = D.calc.qty(p.id);
    if (q <= 0) return { label: 'Hết hàng', c: 'var(--bad)', k: 'het' };
    if (q < p.min_qty) return { label: 'Sắp hết', c: 'var(--orange)', k: 'sap' };
    return { label: 'Còn hàng', c: 'var(--good)', k: 'con' };
  };
  D.stockState = stockState;
  // Bản 9.6.1 (GY-1226-003): dòng vị trí còn tồn trên thẻ, vd "KHO 6 · CH1 4"
  const locLine = p => D.calc.locs(p.id).map(x => `${esc(D.locName(x.location_id))} <b>${num(x.qty)}</b>`).join(' · ');
  const srcHref = pk => (pk.src_type === 'order' ? `#/ban-hang/${pk.src_id}` : pk.src_type === 'purchase' ? `#/mua-hang/${pk.src_id}` : '');
  const moveRef = m => (m.picking_id ? `#/kho/phieu/${m.picking_id}` : m.count_id ? `#/kho/kiem-ke/${m.count_id}` : '');
  const pickPill = pk => D.pill(D.PICK[pk.status].label, D.PICK[pk.status].c);
  const typeName = t => (t === 'nhap' ? 'Phiếu nhập kho' : t === 'noi_bo' ? 'Phiếu chuyển kho' : 'Phiếu xuất kho');
  const navOf = t => (t === 'noi_bo' ? 'kho/chuyen-kho' : 'kho/phieu-' + t);
  const locOpts = (sel, withAuto) => `${withAuto ? `<option value="">${esc(withAuto)}</option>` : ''}${S.locations.filter(l => l.active || l.id === sel).map(l => `<option value="${l.id}" ${l.id === sel ? 'selected' : ''}>${esc(l.code)} · ${esc(l.name)}</option>`).join('')}`;
  // Bản 1.1.74: khai báo kho, mở được từ Vị trí kho và từ bảng tồn của sản phẩm
  const khoSheet = l => {
    const isNew = !l; l = l || { code: '', name: '', active: true, note: '' };
    const isDef = !isNew && Number(S.settings.default_location_id) === l.id;
    D.sheet({
      title: isNew ? 'Thêm kho' : 'Sửa kho',
      body: `<div class="form-grid"><label class="field"><span>Mã</span><input name="code" value="${esc(l.code)}" placeholder="vd TPT"></label><label class="field"><span>Tên</span><input name="name" value="${esc(l.name)}" placeholder="vd Kho Trường Phú Thành"></label>
        ${D.coDonVi() ? `<label class="field wide"><span>Đơn vị</span><select name="don_vi">${D.donViOpts('Dùng chung').map(([k, t]) => `<option value="${k}" ${k === (l.don_vi || '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}
        <label class="field wide"><span>Ghi chú</span><input name="note" value="${esc(l.note)}"></label>
        <label class="check"><input type="checkbox" name="active" ${l.active ? 'checked' : ''}> Đang dùng</label><label class="check"><input type="checkbox" name="def" ${isDef ? 'checked' : ''}> Kho mặc định khi nhập</label></div>`,
      danger: !isNew ? { label: 'Xoá', run: async () => {
        if (isDef) { D.toast('Đang là vị trí mặc định, chọn vị trí khác làm mặc định trước', 'bad'); return false; }
        if (!(await D.confirm(`Xoá ${l.code}?`, 'Chỉ xoá được khi chưa có hàng nhập xuất ở vị trí này.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('locations', l.id), 'Đã xoá');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      } } : null,
      onSubmit: async form => {
        const row = { id: l.id, code: form.code.value.trim(), name: form.name.value.trim(), note: form.note.value.trim(), active: form.active.checked };
        if (form.don_vi) row.don_vi = form.don_vi.value || null;
        if (!row.code || !row.name) { D.toast('Nhập mã và tên', 'bad'); return false; }
        if (S.locations.some(x => x.code.toLowerCase() === row.code.toLowerCase() && x.id !== l.id)) { D.toast('Mã vị trí đã có', 'bad'); return false; }
        const sv = await D.attempt(() => D.Store.saveRow('locations', row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (!sv) return false;
        if (form.def.checked && !isDef) await D.attempt(() => D.Store.saveSetting('default_location_id', sv.id));
        await D.refresh(true); D.route();
        return true;
      }
    });
  };

  // ================= Tổng quan kho =================
  function overview(v) {
    const prods = S.products.filter(p => p.active && D.isGoods(p));
    const waitIn = S.pickings.filter(p => p.type === 'nhap' && (p.status === 'san_sang' || p.status === 'nhap'));
    const waitOut = S.pickings.filter(p => p.type === 'xuat' && (p.status === 'san_sang' || p.status === 'nhap'));
    const lateIn = waitIn.filter(p => p.pick_date < D.today());
    const low = prods.filter(p => stockState(p).k !== 'con');
    const drafts = S.counts.filter(c => c.status === 'nhap');
    const f = D.filter('kho', { q: '', st: '' });
    v.innerHTML = `${D.subnav(D.SUB.kho, 'kho')}
      <div class="page-head"><div><h1>Tổng quan kho</h1><p class="sub">Tồn kho chỉ thay đổi qua phiếu nhập, phiếu xuất và kiểm kê. Đơn bán xác nhận tự sinh phiếu xuất, đơn mua đặt hàng tự sinh phiếu nhập.</p></div>
        <div class="acts"><a class="btn" href="#/kho/kiem-ke/moi">Kiểm kê</a><a class="btn" href="#/kho/phieu/moi?type=xuat">+ Phiếu xuất khác</a><a class="btn primary" href="#/kho/phieu/moi?type=nhap">+ Phiếu nhập khác</a></div></div>
      <div class="ops">
        <a class="op" href="#/kho/phieu-xuat?st=cho"><span class="ic-wrap">${D.icon('truck')}</span><span><b>${waitOut.length}</b> phiếu xuất chờ xử lý</span><small>${num(sum(waitOut, p => sum(p.items, 'qty')))} đơn vị hàng cần giao</small></a>
        <a class="op" href="#/kho/phieu-nhap?st=cho"><span class="ic-wrap">${D.icon('inbox')}</span><span><b>${waitIn.length}</b> phiếu nhập chờ nhận</span><small>${lateIn.length ? `<span class="owe">${lateIn.length} trễ hẹn</span>` : 'Không có phiếu trễ'}</small></a>
        <a class="op" href="#/kho/kiem-ke"><span class="ic-wrap">${D.icon('box')}</span><span><b>${drafts.length}</b> phiếu kiểm kê đang đếm</span><small>${S.counts.filter(c => c.status === 'da_ap_dung').length} phiếu đã áp dụng</small></a>
        <button class="op" type="button" id="lowbtn"><span class="ic-wrap warn">${D.icon('alert')}</span><span><b>${low.length}</b> mặt hàng sắp hết / hết</span><small>Dưới mức tồn tối thiểu</small></button>
      </div>
      <div class="kpis">
        ${D.isMgr() ? `<div class="kpi hero"><div class="k">Giá trị tồn kho (theo giá vốn)</div><div class="v">${money(D.calc.stockValue())}</div><div class="d">${prods.length} mặt hàng đang bán</div></div>` : ''}
        <div class="kpi"><div class="k">Tổng số lượng tồn</div><div class="v">${num(sum(prods, p => Math.max(D.calc.qty(p.id), 0)))}</div><div class="d">các đơn vị tính cộng lại</div></div>
        <div class="kpi"><div class="k">Nhập 30 ngày</div><div class="v">${num(sum(S.moves.filter(m => m.qty > 0 && m.kind !== 'kiem_ke' && m.kind !== 'chuyen_kho' && D.daysSince(m.move_date) < 30), 'qty'))}</div><div class="d">đơn vị, không tính chuyển kho</div></div>
        <div class="kpi"><div class="k">Xuất 30 ngày</div><div class="v">${num(-sum(S.moves.filter(m => m.qty < 0 && m.kind !== 'kiem_ke' && m.kind !== 'chuyen_kho' && D.daysSince(m.move_date) < 30), 'qty'))}</div><div class="d">đơn vị, không tính chuyển kho</div></div>
      </div>
      <div class="filters">${D.searchBox('q', 'Tìm mã, tên sản phẩm', f.q)}
        <div class="seg" id="st">${[['', 'Tất cả'], ['sap', 'Sắp hết'], ['het', 'Hết hàng']].map(([k, t]) => `<button type="button" data-s="${k}" aria-pressed="${f.st === k}">${t}</button>`).join('')}</div></div>
      <div id="tbl"></div>`;
    const draw = () => {
      const l = prods.filter(p => D.match(f.q, p.sku, p.name) && (!f.st || stockState(p).k === f.st || (f.st === 'sap' && stockState(p).k === 'het')));
      $('#tbl', v).innerHTML = `<div class="rows stock">
        <div class="head"><span>Mã</span><span>Sản phẩm</span><span class="r">Tồn</span><span class="r">Tối thiểu</span><span class="r cc">Giá vốn</span><span class="r cc">Giá trị</span><span>Tình trạng</span></div>
        ${l.map(p => { const st = stockState(p), q = D.calc.qty(p.id); return `<a class="row" href="#/san-pham/${p.id}"><span class="code">${esc(p.sku)}</span><span class="cust"><b>${esc(p.name)}</b><span>${esc(p.unit)}</span></span><span class="r num ${q < 0 ? 'owe' : ''}"><b>${num(q)}</b></span><span class="r num muted">${num(p.min_qty)}</span><span class="r num cc">${money(p.cost)}</span><span class="r num cc">${money(Math.max(q, 0) * p.cost)}</span><span>${D.pill(st.label, st.c)}</span></a>`; }).join('') || D.empty('Không có sản phẩm')}</div>`;
      $$('#st button', v).forEach(b => b.setAttribute('aria-pressed', b.dataset.s === f.st));
    };
    $('#q', v).oninput = D.debounce(e => { f.q = e.target.value; draw(); });
    $$('#st button', v).forEach(b => { b.onclick = () => { f.st = b.dataset.s; draw(); }; });
    $('#lowbtn', v).onclick = () => { f.st = 'sap'; draw(); $('#tbl', v).scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    draw();
  }

  // ================= Danh sách phiếu nhập / xuất (kiểu Odoo) =================
  function pickings(v, type, params) {
    D.nav = navOf(type);
    const stOf = p => (p.status === 'nhap' || p.status === 'san_sang' ? 'cho' : p.status);
    const val = p => Math.round(sum(p.items, i => i.qty * (i.unit_cost || S.products.find(x => x.id === i.product_id)?.cost || 0)));
    const dateOf = p => (p.status === 'hoan_tat' ? p.done_at?.slice(0, 10) : p.pick_date);
    v.innerHTML = `<div class="page-head"><div><h1>${typeName(type)}</h1><p class="sub">${type === 'nhap' ? 'Đơn mua đặt hàng tự sinh phiếu nhập; xác nhận phiếu là nhận hàng vào kho. Phiếu nhập khác: tồn đầu kỳ, hàng được tặng.' : 'Đơn bán xác nhận tự sinh phiếu xuất; xác nhận phiếu là xuất kho. Phiếu xuất khác: hàng hỏng, quà tặng, dùng nội bộ (tính vào lời lỗ).'}</p></div></div><div id="lv"></div>`;
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'pk-' + type, title: typeName(type),
      model: 'picking', resName: p => p.code,
      bulk: [
        { label: 'Xác nhận', only: p => ['nhap', 'san_sang'].includes(p.status), none: 'Chỉ xác nhận được phiếu nháp hoặc đang chờ', run: rs => D.bulkRun(rs, p => D.Store.pickingAction(p.id, 'validate'), 'Đã xác nhận') },
        { label: 'Huỷ', danger: true, only: p => !p.src_type && !['hoan_tat', 'huy'].includes(p.status), none: 'Chỉ huỷ được phiếu khác chưa ghi sổ (phiếu của đơn thì huỷ ở đơn gốc)',
          confirm: rs => [`Huỷ ${rs.length} phiếu?`, 'Phiếu chuyển sang Đã huỷ, không ghi sổ kho.', 'Huỷ phiếu'], run: rs => D.bulkRun(rs, p => D.Store.pickingAction(p.id, 'cancel'), 'Đã huỷ') },
        { label: 'Xoá', mgr: true, danger: true, only: p => !p.src_type && p.status !== 'hoan_tat', none: 'Chỉ xoá được phiếu khác chưa ghi sổ',
          confirm: rs => [`Xoá ${rs.length} phiếu?`, 'Xoá hẳn phiếu và dòng hàng, không khôi phục được.', 'Xoá'], run: rs => D.bulkRun(rs, p => D.Store.pickingAction(p.id, 'delete'), 'Đã xoá') }
      ],
      actions: `<a class="btn primary" href="#/kho/phieu/moi?type=${type}">+ Tạo mới</a>`,
      rows: () => S.pickings.filter(p => p.type === type),
      defaultFilters: S.pickings.some(p => p.type === type && stOf(p) === 'cho') ? ['st:cho'] : [],
      defaultGroups: ['date:thang'],
      defaultOrder: (a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))) || b.id - a.id,
      rowHref: p => `#/kho/phieu/${p.id}`,
      rowClass: p => (stOf(p) === 'cho' && p.pick_date < D.today() ? 'late' : ''),
      columns: [
        { key: 'code', label: 'Mã phiếu', get: p => p.code, render: p => `<b>${esc(p.code)}</b>`, required: true },
        { key: 'date', label: 'Ngày', get: dateOf, fmt: fmtDate },
        { key: 'partner', label: 'Đối tác', get: p => p.partner_name || '' },
        { key: 'src', label: 'Chứng từ gốc', get: p => p.src_code || '' },
        { key: 'reason', label: 'Lý do', get: p => D.REASON[p.reason].label },
        { key: 'products', label: 'Sản phẩm', get: p => p.items.map(i => i.product_name).join(', '), cls: 'clip' },
        { key: 'qty', label: 'Số lượng', get: p => sum(p.items, 'qty'), align: 'r', sum: true, fmt: num },
        ...(D.isMgr() ? [{ key: 'value', label: 'Giá trị', get: val, align: 'r', sum: true, optional: 'hide' }] : []),
        { key: 'status', label: 'Trạng thái', get: p => D.PICK[p.status].label, render: p => pickPill(p) },
        { key: 'note', label: 'Ghi chú', get: p => p.note, optional: 'hide', cls: 'clip' },
        { key: 'by', label: 'Người tạo', get: p => D.nameOf(p.created_by), optional: 'hide' }
      ],
      searchFields: [{ key: 'code', label: 'Mã phiếu', get: p => p.code }, { key: 'src', label: 'Chứng từ gốc', get: p => p.src_code }, { key: 'partner', label: 'Đối tác', get: p => p.partner_name }, { key: 'product', label: 'Sản phẩm', get: p => p.items.map(i => i.product_name) }],
      filters: [
        { key: 'st:cho', group: 'Trạng thái', label: 'Chờ xử lý', fn: p => stOf(p) === 'cho' },
        { key: 'st:hoan_tat', group: 'Trạng thái', label: 'Hoàn tất', fn: p => p.status === 'hoan_tat' },
        { key: 'st:huy', group: 'Trạng thái', label: 'Đã huỷ', fn: p => p.status === 'huy' },
        { key: 'late', group: 'Trễ', label: 'Trễ hẹn', fn: p => stOf(p) === 'cho' && p.pick_date < D.today() },
        ...Object.entries(D.REASON).filter(([, r]) => r.t === type).map(([k, r]) => ({ key: 'r:' + k, group: 'Lý do', label: r.label, fn: p => p.reason === k })),
        ...D.dateFilters(dateOf)
      ],
      groupBys: [{ key: 'reason', label: 'Lý do', get: p => D.REASON[p.reason].label }, { key: 'status', label: 'Trạng thái', get: p => D.PICK[p.status].label }, { key: 'partner', label: 'Đối tác', get: p => p.partner_name || 'Không có' }, ...D.dateGroups('date', 'Ngày', dateOf)],
      pivotRow: 'date:thang', pivotCol: 'reason', pivotMeasure: 'qty',
      init: st => { if (params.get('st')) st.filters = ['st:' + params.get('st')]; }
    });
    // GY_1226_856, 857: đầu danh sách gọn, lọc bằng phễu
    D.lvDau?.(v, {
      key: 'pk-' + type, ten: 'phiếu', tieuDe: typeName(type), tim: 'Tìm kiếm', quet: true,
      xem: [['', 'Tất cả phiếu ' + (type === 'nhap' ? 'nhập' : 'xuất')], ['st:cho', 'Phiếu chờ xử lý'], ['st:hoan_tat', 'Phiếu hoàn tất'], ['late', 'Phiếu trễ hẹn'], ['st:huy', 'Phiếu đã huỷ']],
      sap: [['', 'Ngày mới trước'], ['date:asc', 'Ngày cũ trước'], ['qty:desc', 'Số lượng nhiều trước'], ['partner:asc', 'Đối tác A đến Z']],
      muc: [[`#/kho/phieu/moi?type=${type}`, 'Tạo phiếu'], ['#/kho', 'Tổng quan kho']]
    });
  }

  // ================= Chi tiết phiếu =================
  // ================= Phiếu kho (nhập / xuất / chuyển): 1 form theo design system =================
  // Như đơn mua: xem = sửa, Lưu / Bỏ thay đổi, tự lưu khi rời trang; trái: thông tin phiếu; phải: tab Dòng hàng, Chi tiết thao tác, Trao đổi.
  // Chỉ phiếu khác (không sinh từ đơn) đang nháp mới sửa được; phiếu sinh từ đơn / đã ghi sổ / đã huỷ chỉ xem.
  function pickingDoc(v, id, params) {
    const isNew = !id;
    const tp = params?.get?.('type');
    const p = isNew ? { type: ['xuat', 'noi_bo'].includes(tp) ? tp : 'nhap', reason: '', status: 'nhap', partner_name: '', pick_date: D.today(), note: '', items: [], location_id: null, dest_location_id: null }
      : S.pickings.find(x => x.id === id);
    if (!p) { v.innerHTML = `<div class="card">${D.empty('Không tìm thấy phiếu kho')}</div>`; return; }
    D.nav = navOf(p.type);
    const mgr = D.isMgr();
    const linked = !!p.src_type;
    const cfg = linked ? D.DOCS[p.src_type] : null;
    const src = linked ? S[cfg.listKey].find(d => d.id === p.src_id) : null;
    const pending = p.status === 'nhap' || p.status === 'san_sang';
    // GY_1226_1287: đơn còn đề xuất chưa xử lý thì kho chưa xuất
    const doiXuLy = !isNew && pending && p.src_type === 'order' && !!src?.help_reason;
    const canValidate = !isNew && pending && !doiXuLy && (linked ? src && (p.src_type === 'order' ? D.duocGiao(src) : D.canEditDoc(cfg, src)) : mgr);
    // Đã xuất kho, đơn đang giao: người phụ trách đính phiếu ký rồi bấm Hoàn thành giao hàng ngay ở đây
    const dangGiao = !isNew && p.status === 'hoan_tat' && p.type === 'xuat' && p.src_type === 'order' && src?.status === 'dang_giao';
    const editable = isNew || (!linked && p.status === 'nhap' && (mgr || p.created_by === S.me.id));
    const dis = editable ? '' : 'disabled';
    const reasons = Object.entries(D.REASON).filter(([, r]) => r.t === p.type && (r.manual || r === D.REASON[p.reason]));
    // Bản 1.1.82 (GY_1226_773, 774): ô lý do chia nhóm cho dễ tìm
    const lyDoChon = (ds, chon) => {
      const o = ([k, r]) => `<option value="${k}" ${k === chon ? 'selected' : ''}>${esc(r.label)}</option>`;
      return ds.filter(x => !x[1].g).map(o).join('') + [...new Set(ds.map(x => x[1].g).filter(Boolean))].map(g => `<optgroup label="${esc(g)}">${ds.filter(x => x[1].g === g).map(o).join('')}</optgroup>`).join('');
    };
    if (!p.reason) p.reason = reasons[0][0];
    const noi = p.type === 'noi_bo';
    const moves = isNew ? [] : S.moves.filter(m => m.picking_id === p.id);
    // Phiếu đã chọn kho thì so với tồn của đúng kho đó
    const tonPhieu = pid => (p.location_id ? D.qtyAt(pid, p.location_id) : D.calc.qty(pid));
    const short = p.type === 'xuat' && pending && !isNew ? p.items.filter(i => i.product_id && tonPhieu(i.product_id) < i.qty) : [];
    const costOf = i => i.unit_cost || S.products.find(x => x.id === i.product_id)?.cost || 0;
    const val = p.status === 'hoan_tat' ? sum(moves, m => Math.abs(m.qty) * m.unit_cost) : sum(p.items, i => i.qty * costOf(i));
    const pnl = D.REASON[p.reason]?.pnl;
    const nOps = isNew ? 0 : (p.status === 'hoan_tat' ? moves.length : S.picking_ops.filter(o => o.doc_id === p.id).length);
    const nChat = isNew ? 0 : (S.messages || []).filter(m => m.model === 'picking' && m.res_id === p.id).length;
    const steps = ['nhap', 'san_sang', 'hoan_tat'].filter(s => (linked ? s !== 'nhap' : s !== 'san_sang'));
    v.innerHTML = `${D.subnav(D.SUB.kho, 'kho/phieu-' + p.type)}
      <div class="bc"><a href="#/${navOf(p.type)}">${typeName(p.type)}</a><span>/</span><b>${isNew ? 'Mới' : esc(p.code)}</b>
        <span class="savebar" ${isNew ? '' : 'hidden'}><button type="button" class="btn sm primary" id="save">${isNew ? 'Lưu nháp' : 'Lưu'}</button><button type="button" class="btn sm" id="discard">${isNew ? 'Huỷ bỏ' : 'Bỏ thay đổi'}</button><span class="small muted">${isNew ? 'Chưa lưu' : 'Có thay đổi chưa lưu'}</span></span></div>
      ${!isNew ? `<div class="doc-top"><div class="actbar">
          ${canValidate ? `<button class="btn primary" id="ok">${p.type === 'nhap' ? 'Xác nhận nhập kho' : noi ? 'Xác nhận chuyển kho' : 'Xác nhận xuất kho'}</button>` : ''}
          ${dangGiao && D.duocGiao(src) ? '<button type="button" class="btn primary" id="xonggiao">Hoàn thành giao hàng</button>' : ''}
          ${src ? `<a class="btn tint" href="${srcHref(p)}">Mở ${esc(p.src_code)}</a>` : ''}
          ${!linked && pending && (mgr || p.created_by === S.me.id) ? '<button class="btn danger" id="cancel">Huỷ phiếu</button>' : ''}
          ${D.pickExtraBtns ? D.pickExtraBtns(p) : ''}
          <button type="button" class="btn" id="print">In</button>
          ${!linked && p.status !== 'hoan_tat' && mgr ? '<button class="btn" id="del">Xoá</button>' : ''}
        </div>
        <div class="statusbar">${p.status === 'huy' ? '<span class="cur cancel">Đã huỷ</span>' : steps.map((s2, k) => `<span class="${steps.indexOf(p.status) > k ? 'done' : s2 === p.status ? 'cur' : ''}">${D.PICK[s2].label}</span>`).join('')}</div></div>` : ''}
      ${short.length ? `<details class="order-warning warn px-thieu"><summary>${D.icon('alert')}<span>Thiếu ${num(short.length)} mặt hàng</span>${D.icon('down', 'chev')}</summary><div class="order-warning-text"><p>${esc(short.map(i => `${i.product_name} (tồn${p.location_id ? ' ' + D.locName(p.location_id) : ''} ${num(tonPhieu(i.product_id))}, cần ${num(i.qty)})`).join('; '))}. Xác nhận vẫn được nhưng tồn sẽ âm.</p>${src && D.datTruoc?.(src) ? `<p>${esc(D.datTruocChu(src))}</p>` : ''}</div></details>` : ''}
      ${doiXuLy ? `<div class="banner warn">${D.icon('lock')}<span>Đơn ${esc(p.src_code)} còn đề xuất chưa xử lý xong (${esc(D.HELP[src.help_reason] || '')}), chưa xuất kho được.</span></div>` : ''}
      ${!isNew && linked && pending && !canValidate && !doiXuLy ? `<div class="banner">${D.icon('lock')}<span>Phiếu sinh từ ${esc(p.src_code)}: ${p.src_type === 'order' && D.nguoiKho().length ? `${esc(D.tenKho())} phụ trách xuất kho.` : 'chỉ người tạo đơn hoặc Quản lý xác nhận được.'}</span></div>` : ''}
      ${!linked && pending && !mgr ? `<div class="banner">${D.icon('lock')}<span>Phiếu ${p.type === 'nhap' ? 'nhập' : noi ? 'chuyển' : 'xuất'} khác cần Quản lý xác nhận vì ảnh hưởng giá trị kho${pnl ? ' và lời lỗ' : ''}.</span></div>` : ''}
      <form id="pkf" class="split ${editable ? '' : 'ro'}" novalidate>
        <div class="card split-l doc-sheet ${editable ? '' : 'ro'}">
          <div class="doc-title"><span class="small">${typeName(p.type)}${isNew ? '' : ' · ' + pickPill(p)}</span><h1>${isNew ? 'Mới' : esc(p.code)}</h1></div>
          ${!isNew && D.barcodeBlock ? D.barcodeBlock('kho/phieu', p.id, p.code) : ''}
          <div class="smart col">
            <div><span class="k">Số lượng</span><b id="sq">${num(sum(p.items, 'qty'))}</b></div>
            <div class="cc"><span class="k">Giá trị${p.status === 'hoan_tat' ? '' : ' (ước tính)'}</span><b id="sv">${money(val)}</b></div>
            ${src ? `<a href="${srcHref(p)}"><span class="k">Chứng từ gốc</span><b>${esc(p.src_code)}</b></a>` : ''}
            <div id="spnl" class="gm" ${pnl ? '' : 'hidden'}><span class="k">Tính vào chi phí</span><b class="owe">${money(val)}</b></div>
          </div>
          <fieldset class="fs"><legend>Thông tin phiếu</legend>
            <label class="frow"><span>Lý do</span><span class="fval"><select name="reason" ${editable && !linked ? '' : 'disabled'}>${lyDoChon(reasons, p.reason)}</select></span></label>
            ${noi ? `<label class="frow"><span>Từ kho</span><span class="fval"><select name="loc" ${dis}>${locOpts(p.location_id || Number(S.settings.default_location_id))}</select></span></label>
              <label class="frow"><span>Đến kho</span><span class="fval"><select name="dest" ${dis}>${locOpts(p.dest_location_id || S.locations.find(l => l.id !== Number(S.settings.default_location_id))?.id)}</select></span></label>`
              : `<label class="frow"><span>${p.type === 'nhap' ? 'Nhập vào kho' : 'Xuất từ kho'}</span><span class="fval"><select name="loc" ${dis}>${locOpts(p.location_id || (isNew && p.type === 'nhap' ? D.khoMacDinh() : null), p.type === 'nhap' ? (isNew ? '' : 'Kho mặc định') : 'Tự chọn theo tồn (lô cũ trước)')}</select></span></label>`}
            ${pending || isNew ? `<label class="frow"><span>Ngày dự kiến</span><span class="fval"><input name="pick_date" type="date" value="${esc(p.pick_date || D.today())}" ${dis}></span></label>`
              : `<div class="frow"><span>Ngày ghi sổ</span><span class="fval ro-val">${p.done_at ? D.fmtDT(p.done_at) : fmtDate(p.pick_date)}</span></div>`}
            ${editable && !linked && !noi ? `<label class="frow"><span>Đối tượng</span><span class="fval"><select name="doi_tuong">${[['suppliers', 'Nhà cung cấp'], ['customers', 'Khách hàng']].map(([k, t]) => `<option value="${k}" ${(p.partner_name && S.customers.some(c => c.name === p.partner_name) ? 'customers' : p.type === 'nhap' ? 'suppliers' : 'customers') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></span></label>` : ''}
            <label class="frow"><span data-dt-nhan>${p.type === 'nhap' ? 'Nhà cung cấp / người giao' : 'Đối tác / người nhận'}</span><span class="fval"><input name="partner_name" value="${esc(p.partner_name || '')}" list="pk-ds" autocomplete="off" placeholder="Không bắt buộc" ${dis}><datalist id="pk-ds"></datalist></span></label>
            ${(() => { const ord = p.src_type === 'order' ? S.orders.find(x => x.id === p.src_id) : null; const cus = ord ? S.customers.find(x => x.id === ord.partner_id) : null; return ord ? `<div class="frow"><span>SĐT khách</span><span class="fval ro-val">${esc(cus?.phone || 'Chưa có')}</span></div><div class="frow"><span>Điểm giao</span><span class="fval ro-val">${esc(ord.delivery_address || cus?.address || 'Chưa có')}</span></div><div class="frow"><span>NV bán hàng</span><span class="fval ro-val">${esc(D.nameOf(D.salesOf?.(ord) || ord.salesperson_id) || 'Chưa giao')}</span></div>${ord.note ? `<div class="frow"><span>Ghi chú đơn</span><span class="fval ro-val">${esc(ord.note)}</span></div>` : ''}` : ''; })()}
            ${!isNew ? `<div class="frow"><span>Người tạo</span><span class="fval ro-val">${esc(D.nameOf(p.created_by))}</span></div>` : ''}
            ${!isNew && p.updated_at ? `<div class="frow"><span>Sửa lần cuối</span><span class="fval ro-val">${D.fmtDT(p.updated_at)}</span></div>` : ''}
            <label class="frow"><span>Ghi chú</span><span class="fval"><textarea name="note" rows="2" ${dis} placeholder="${p.type === 'xuat' ? 'Hàng lỗi, tặng khách...' : 'Tồn đầu kỳ, hàng mẫu được tặng...'}">${esc(p.note || '')}</textarea></span></label>
          </fieldset>
          ${editable && !isNew ? `<p class="small muted" style="margin:10px 2px 0">Lưu là nháp; ${mgr ? 'bấm "Xác nhận"' : 'Quản lý bấm "Xác nhận"'} thì mới ghi sổ kho.</p>` : ''}
        </div>
        <div class="split-r">
          <nav class="ftabs" role="tablist">
            <button type="button" data-tab="lines">Dòng hàng<span class="c">${p.items.length || ''}</span></button>
            ${!isNew ? `<button type="button" data-tab="chat">Trao đổi<span class="c">${nChat || ''}</span></button>` : ''}
          </nav>
          <div class="card fpanel" data-panel="lines">
            ${editable ? `<div class="li-head pk"><span>Sản phẩm</span><span>SL</span>${p.type === 'nhap' ? '<span>Giá vốn / đơn vị</span>' : '<span></span>'}<span style="text-align:right">Tồn hiện tại</span><span></span></div>
              <div id="lines"></div><button type="button" class="btn tint sm" id="addline" style="margin-top:10px">+ Thêm dòng</button>`
              : `<div class="tbl-scroll"><table class="lines"><thead><tr><th>Sản phẩm</th><th class="r">Số lượng</th><th class="r">Tồn hiện tại</th><th class="r cc">Giá vốn</th><th class="r cc">Giá trị</th></tr></thead><tbody>
                ${p.items.map(i => `<tr><td>${i.product_id ? `<a href="#/san-pham/${i.product_id}">${esc(i.product_name)}</a>` : esc(i.product_name)}<small>${esc(i.unit || '')}</small></td><td class="r"><b>${p.type === 'nhap' ? '+' : p.type === 'xuat' ? '-' : ''}${num(i.qty)}</b></td><td class="r muted">${i.product_id ? num(D.calc.qty(i.product_id)) : ''}</td><td class="r cc muted">${money(costOf(i))}</td><td class="r cc">${money(i.qty * costOf(i))}</td></tr>`).join('')}
              </tbody></table></div>`}
          </div>
          ${!isNew ? '<div class="card fpanel" data-panel="chat" hidden><div id="chat"></div></div>' : ''}
        </div>
      </form>`;
    // Tab bên phải
    const ft = D.filter('ftab-picking', { t: 'lines' });
    let opsDrawn = false, chatDrawn = false;
    const showTab = t => {
      if (!$(`[data-panel="${t}"]`, v)) t = 'lines';
      ft.t = t;
      $$('.ftabs button', v).forEach(b => { b.setAttribute('aria-selected', String(b.dataset.tab === t)); if (b.dataset.tab === t) D.tabIntoView(b); });
      $$('.fpanel', v).forEach(x => { x.hidden = x.dataset.panel !== t; });
      if (t === 'ops' && !opsDrawn) { opsDrawn = true; drawOps($('[data-panel="ops"]', v), p, pending && (canValidate || (!linked && p.created_by === S.me.id))); }
      if (t === 'chat' && !chatDrawn) { chatDrawn = true; D.chatter($('#chat', v), 'picking', p.id, p.code); }
    };
    $$('.ftabs button', v).forEach(b => { b.onclick = () => showTab(b.dataset.tab); });
    showTab(ft.t);

    const f = $('#pkf', v);
    // Bản 1.1.80 (GY_1226_775, 776): đổi đối tượng thì danh sách gợi ý đổi theo
    if (f.doi_tuong) {
      const napDs = () => {
        const bang = f.doi_tuong.value, kh = bang === 'customers';
        $('#pk-ds', f).innerHTML = (S[bang] || []).map(x => `<option value="${esc(x.name)}">${esc(x.phone || '')}</option>`).join('');
        $('[data-dt-nhan]', f).textContent = kh ? 'Khách hàng' : 'Nhà cung cấp';
        f.partner_name.placeholder = kh ? 'Gõ tên khách' : 'Gõ tên nhà cung cấp';
      };
      f.doi_tuong.addEventListener('change', () => { f.partner_name.value = ''; napDs(); });
      napDs();
    }
    let dirty = isNew;
    const savebar = $('.savebar', v);
    const markDirty = () => { if (!editable || dirty) return; dirty = true; savebar.hidden = false; };
    const calc = () => {
      if (!editable) return;
      let tv = 0, tq = 0;
      $$('.li', $('#lines', v)).forEach(r => {
        const x = S.products.find(y => y.id === +r.dataset.pid);
        const q = D.parseQty($('.qty', r).value);
        $('.amt', r).textContent = x ? `${num(D.calc.qty(x.id))} ${x.unit}` : '';
        tv += q * (x ? ($('.pr', r) && D.parseMoney($('.pr', r).value)) || x.cost : 0); tq += q;
      });
      $('#sq', v).textContent = num(tq); $('#sv', v).textContent = money(tv);
      const pl = D.REASON[f.reason.value]?.pnl;
      $('#spnl', v).hidden = !pl; if (pl) $('#spnl b', v).textContent = money(tv);
    };
    let read = () => [];
    if (editable) {
      const lines = $('#lines', v);
      const lt = D.lineTools({ head: $('.li-head.pk', v), lines, addLine: it => addLine(it), onChange: () => { markDirty(); calc(); },
        read: r => ({ product_id: +r.dataset.pid || null, product_name: $('.nm', r).value.trim(), qty: D.parseQty($('.qty', r).value), unit_cost: $('.pr', r) ? D.parseMoney($('.pr', r).value) : undefined }) });
      const addLine = (it = {}) => {
        const row = document.createElement('div');
        row.className = 'li pk'; row.dataset.pid = it.product_id || '';
        row.innerHTML = `<input class="nm" placeholder="Tên sản phẩm" aria-label="Sản phẩm" value="${esc(it.product_name || '')}">
          <input class="qty money" inputmode="decimal" aria-label="Số lượng" value="${esc(String(it.qty ?? 1).replace('.', ','))}">
          ${p.type === 'nhap' ? `<input class="pr money" inputmode="numeric" aria-label="Giá vốn" value="${D.fmtMoneyInput(it.unit_cost)}" placeholder="Giá vốn hiện tại">` : '<span></span>'}
          <div class="amt muted"></div><button type="button" class="icon-btn" aria-label="Xoá dòng">×</button>`;
        D.m2oProduct($('.nm', row), { value: it.product_id, goodsOnly: true, onPick: x => { row.dataset.pid = x ? x.id : ''; markDirty(); calc(); },
          onPickMany: ps => { let after = row; ps.forEach(x => { const nr = addLine({ product_id: x.id, product_name: x.name, qty: 1 }); after.after(nr); after = nr; }); markDirty(); calc(); } });
        $('.icon-btn', row).onclick = () => { row.remove(); if (!lines.children.length) addLine(); markDirty(); calc(); };
        lt.decorate(row); lines.append(row); return row;
      };
      (p.items.length ? p.items : [{}]).forEach(addLine);
      $('#addline', v).onclick = () => $('.nm', addLine()).focus();
      read = () => $$('.li', lines).map(r => ({ product_id: +r.dataset.pid || null, product_name: $('.nm', r).value.trim(), qty: D.parseQty($('.qty', r).value), unit_cost: $('.pr', r) ? D.parseMoney($('.pr', r).value) : 0 }));
      f.addEventListener('input', () => { markDirty(); calc(); }); f.addEventListener('change', () => { markDirty(); calc(); });
      D.moneyBlur(f); calc();
    }
    const save = async () => {
      const items = read().filter(i => i.product_name);
      if (!items.length) { D.toast('Thêm ít nhất 1 dòng hàng', 'bad'); showTab('lines'); return false; }
      if (items.some(i => !i.product_id)) { D.toast('Chọn sản phẩm có trong danh mục (gõ rồi chọn từ danh sách)', 'bad'); showTab('lines'); return false; }
      if (items.some(i => !(i.qty > 0))) { D.toast('Số lượng phải lớn hơn 0', 'bad'); showTab('lines'); return false; }
      if (noi && f.loc.value === f.dest.value) { D.toast('Vị trí đi và đến phải khác nhau', 'bad'); return false; }
      const saved = await D.attempt(() => D.Store.savePicking({ id: id || null, type: p.type, reason: f.reason.value, partner_name: f.partner_name.value.trim(), pick_date: f.pick_date?.value || D.today(), note: f.note.value.trim(), location_id: Number(f.loc.value) || null, dest_location_id: f.dest ? Number(f.dest.value) : null }, items), isNew ? 'Đã tạo phiếu nháp' : 'Đã lưu');
      if (saved) { dirty = false; D.formGuard = null; await D.refresh(true); }
      return saved;
    };
    if (editable) {
      D.formGuard = { dirty: () => dirty && !isNew, save };
      $('#save', v).onclick = async e => { e.target.disabled = true; const sv = await save(); e.target.disabled = false; if (sv) { if (isNew) D.go('kho/phieu/' + sv.id); else D.route(); } };
      $('#discard', v).onclick = () => { dirty = false; D.formGuard = null; isNew ? history.back() : D.route(); };
      f.onsubmit = e => { e.preventDefault(); $('#save', v).click(); };
    } else f.onsubmit = e => e.preventDefault();
    if (isNew) setTimeout(() => $('.nm', v)?.focus(), 30);

    const ok = $('#ok', v);
    if (ok) ok.onclick = async () => {
      if (dirty && !(await save())) return;
      if (D.opsDirty && !(await D.opsDirty())) return;
      const live = S.pickings.find(x => x.id === p.id) || p;
      if (p.type === 'xuat' && p.src_type !== 'order' && !(S.messages || []).some(m => m.model === 'picking' && m.res_id === p.id && m.values?.files?.length)) {
        D.toast('Cần đính kèm ảnh phiếu giao nhận có ký của KH hoặc chành xe trong tab Trao đổi trước khi Hoàn tất', 'bad');
        showTab('chat'); return;
      }
      if (p.src_type === 'order' && !(await D.hoiLamThay())) return;
      if (!(await D.confirm(p.type === 'nhap' ? 'Nhập kho?' : noi ? 'Chuyển kho?' : 'Xuất kho?', `${p.type === 'nhap' ? 'Cộng' : noi ? 'Chuyển' : 'Trừ'} ${num(sum(live.items, 'qty'))} đơn vị ${p.type === 'nhap' ? 'vào' : noi ? 'giữa các vị trí trong' : 'khỏi'} tồn kho${linked ? ` và chuyển ${p.src_code} sang "${cfg.STATUS[cfg.stockOn[0]].label}"` : ''}. Phiếu đã ghi sổ không sửa được.`, 'Xác nhận', false))) return;
      if (await D.attempt(() => D.Store.pickingAction(p.id, 'validate'), `${p.code}: đã ${p.type === 'nhap' ? 'nhập' : noi ? 'chuyển' : 'xuất'} kho`)) { if (p.src_type === 'order') await D.xongHenGiao?.(p.src_id); await D.refresh(true); }
      D.route();
    };
    const xg = $('#xonggiao', v); if (xg) xg.onclick = () => D.xongGiao(src);
    if (!isNew && p.type === 'xuat' && p.src_type === 'order' && ['dang_giao', 'hoan_tat'].includes(src?.status)) { const n = document.createElement('div'); $('#pkf', v).before(n); D.phieuKyCard(v, src, n); }
    const cn = $('#cancel', v);
    if (cn) cn.onclick = async () => { if (await D.confirm(`Huỷ ${p.code}?`, 'Phiếu chưa ghi sổ nên tồn kho không đổi.', 'Huỷ phiếu')) { dirty = false; D.formGuard = null; if (await D.attempt(() => D.Store.pickingAction(p.id, 'cancel'), 'Đã huỷ phiếu')) await D.refresh(true); D.route(); } };
    $('#print', v)?.addEventListener('click', () => D.printPicking(p));
    D.pickExtraBind?.(v, p);
    const dl = $('#del', v);
    if (dl) dl.onclick = async () => { if (await D.confirm(`Xoá ${p.code}?`, 'Không khôi phục được.', 'Xoá')) { dirty = false; D.formGuard = null; if (await D.attempt(() => D.Store.pickingAction(p.id, 'delete'), 'Đã xoá')) { await D.refresh(true); D.go(navOf(p.type)); } } };
  }

  // ================= Chi tiết thao tác (như stock.move.line của Odoo) =================
  function drawOps(box, pk, editable) {
    const done = pk.status === 'hoan_tat';
    const noi = pk.type === 'noi_bo';
    let ops;
    if (done) {
      const m = new Map();
      S.moves.filter(x => x.picking_id === pk.id && (!noi || x.qty < 0)).forEach(x => {
        const dest = noi ? S.moves.find(y => y.picking_id === pk.id && y.qty > 0 && y.product_id === x.product_id && (y.lot || '') === (x.lot || ''))?.location_id : null;
        const k = [x.product_id, x.location_id, dest, x.lot || ''].join('|');
        const o = m.get(k) || { product_id: x.product_id, location_id: x.location_id, dest_location_id: dest, lot: x.lot || '', qty: 0 };
        o.qty += Math.abs(x.qty); m.set(k, o);
      });
      ops = [...m.values()];
    } else ops = S.picking_ops.filter(o => o.doc_id === pk.id).map(o => ({ ...o }));
    const prods = pk.items.filter(i => i.product_id);
    let dirty = false;
    const tracked = pid => S.products.find(x => x.id === pid)?.tracking === 'lot';
    const row = (o, i) => `<tr data-i="${i}">
      <td>${editable ? `<select class="op-p" aria-label="Sản phẩm">${prods.map(it => `<option value="${it.product_id}" ${it.product_id === o.product_id ? 'selected' : ''}>${esc(it.product_name)}</option>`).join('')}</select>` : esc(S.products.find(x => x.id === o.product_id)?.name || '')}</td>
      <td>${editable ? `<select class="op-l" aria-label="Vị trí">${locOpts(o.location_id)}</select>` : esc(D.locFull(o.location_id))}${pk.type === 'xuat' || noi ? `<small>còn ${num(D.qtyAt(o.product_id, o.location_id, o.lot || ''))}</small>` : ''}</td>
      ${noi ? `<td>${editable ? `<select class="op-d" aria-label="Đến vị trí">${locOpts(o.dest_location_id)}</select>` : esc(D.locFull(o.dest_location_id))}</td>` : ''}
      <td>${editable ? `<input class="op-lot" list="dl-lot-${o.product_id}" value="${esc(o.lot || '')}" placeholder="${tracked(o.product_id) ? 'Bắt buộc' : 'Không theo lô'}" aria-label="Số lô">` : esc(o.lot || '-')}</td>
      <td class="r">${editable ? `<input class="op-q money qty" inputmode="decimal" value="${String(o.qty).replace('.', ',')}" aria-label="Số lượng">` : `<b>${num(o.qty)}</b>`}</td>
      ${editable ? '<td><button type="button" class="icon-btn op-x" aria-label="Bỏ dòng">×</button></td>' : ''}</tr>`;
    const lotLists = prods.map(it => `<datalist id="dl-lot-${it.product_id}">${[...new Set(D.quants().filter(q => q.product_id === it.product_id && q.lot && q.qty > 0).map(q => q.lot))].map(l => `<option value="${esc(l)}">`).join('')}</datalist>`).join('');
    const check = () => prods.map(it => { const got = D.sum(ops.filter(o => o.product_id === it.product_id), 'qty'); return { it, got, ok: Math.abs(got - it.qty) < 1e-9 }; });
    const draw = () => {
      const ck = check();
      box.innerHTML = `<div class="card-head"><h2>Chi tiết thao tác</h2><span class="small">${noi ? 'Từng dòng: sản phẩm, lô, đi từ vị trí nào đến vị trí nào' : `Từng dòng: sản phẩm ${pk.type === 'nhap' ? 'nhập vào' : 'lấy từ'} vị trí nào, lô nào, bao nhiêu`}</span></div>
        ${lotLists}
        ${ops.length ? `<div class="tbl-scroll" style="margin-top:4px"><table class="lines ops"><thead><tr><th>Sản phẩm</th><th>${noi ? 'Từ kho' : pk.type === 'nhap' ? 'Nhập vào kho' : 'Xuất từ kho'}</th>${noi ? '<th>Đến kho</th>' : ''}<th>Số lô</th><th class="r">Số lượng</th>${editable ? '<th></th>' : ''}</tr></thead><tbody>${ops.map(row).join('')}</tbody></table></div>`
          : `<p class="muted" style="margin:0">${done ? 'Không có dòng.' : 'Chưa nhập chi tiết. Khi xác nhận, hệ thống tự phân bổ: nhập vào vị trí mặc định; xuất lấy từ vị trí, lô đang còn hàng, lô cũ trước.'}</p>`}
        ${!done ? `<div class="ops-check">${ck.map(x => `<span class="${x.ok ? 'pos' : ops.length ? 'owe' : 'muted'}">${esc(x.it.product_name)}: ${num(x.got)}/${num(x.it.qty)}</span>`).join('')}</div>` : ''}
        ${editable ? `<div class="actbar" style="margin-top:10px"><button type="button" class="btn sm tint" data-op="add">+ Thêm dòng</button><button type="button" class="btn sm" data-op="auto">Tự phân bổ</button>${ops.length ? '<button type="button" class="btn sm" data-op="clear">Xoá hết</button>' : ''}<button type="button" class="btn sm primary" data-op="save" ${dirty ? '' : 'hidden'}>Lưu chi tiết</button></div>` : ''}`;
      if (!editable) return;
      const read = () => $$('tbody tr', box).forEach(tr => { const o = ops[+tr.dataset.i]; o.product_id = +$('.op-p', tr).value; o.location_id = +$('.op-l', tr).value; if (noi) o.dest_location_id = +$('.op-d', tr).value; o.lot = $('.op-lot', tr).value.trim(); o.qty = D.parseQty($('.op-q', tr).value); });
      box.oninput = box.onchange = e => { if (e.target.closest('tbody')) { read(); dirty = true; $('[data-op="save"]', box).hidden = false; const ck2 = check(); $$('.ops-check span', box).forEach((sp, k) => { sp.className = ck2[k].ok ? 'pos' : 'owe'; sp.textContent = `${ck2[k].it.product_name}: ${num(ck2[k].got)}/${num(ck2[k].it.qty)}`; }); } };
      $$('.op-x', box).forEach(b => { b.onclick = () => { read(); ops.splice(+b.closest('tr').dataset.i, 1); dirty = true; draw(); }; });
      $$('[data-op]', box).forEach(b => { b.onclick = async () => {
        const a = b.dataset.op;
        if (a === 'add') { read(); const it = prods.find(x => D.sum(ops.filter(o => o.product_id === x.product_id), 'qty') < x.qty) || prods[0]; ops.push({ product_id: it.product_id, location_id: pk.location_id || Number(S.settings.default_location_id) || S.locations[0]?.id, dest_location_id: pk.dest_location_id || null, lot: '', qty: Math.max(0, it.qty - D.sum(ops.filter(o => o.product_id === it.product_id), 'qty')) }); dirty = true; draw(); }
        else if (a === 'clear') { ops = []; dirty = true; draw(); }
        else if (a === 'auto') { if (await D.attempt(() => D.Store.savePickingOps(pk.id, 'auto'), 'Đã tự phân bổ')) { dirty = false; await D.refresh(true); D.route(); } }
        else if (a === 'save') { read(); if (await D.attempt(() => D.Store.savePickingOps(pk.id, ops), 'Đã lưu chi tiết')) { dirty = false; await D.refresh(true); D.route(); } }
      }; });
    };
    draw();
    D.opsDirty = async () => { if (!dirty) return true; $$('tbody tr', box).length; const ok = await D.attempt(() => D.Store.savePickingOps(pk.id, ops)); if (ok) dirty = false; return !!ok; };
  }

  // ================= Kiểm kê =================
  // ================= Danh sách kiểm kê =================
  function counts(v) {
    D.nav = 'kho/kiem-ke';
    const diffOf = c => Math.round(c.status === 'da_ap_dung' ? sum(S.moves.filter(m => m.count_id === c.id), m => m.qty * m.unit_cost) : sum(c.items.filter(i => i.counted_qty != null), i => (i.counted_qty - D.calc.qty(i.product_id)) * (S.products.find(p => p.id === i.product_id)?.cost || 0)));
    v.innerHTML = `<div class="page-head"><div><h1>Lịch sử kiểm kê</h1><p class="sub">Mỗi lần bấm "Áp dụng" ở màn Kiểm kê sinh 1 phiếu ở đây, kèm chênh lệch đã ghi vào sổ kho. Phiếu nháp cũ (trước bản 6.9.1) vẫn mở, áp dụng hoặc huỷ được.</p></div></div><div id="lv"></div>`;
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'counts', title: 'Lịch sử kiểm kê',
      model: 'count', resName: c => c.code,
      bulk: [
        { label: 'Áp dụng', mgr: true, only: c => c.status === 'nhap', none: 'Chỉ áp dụng được phiếu nháp',
          confirm: rs => [`Áp dụng ${rs.length} phiếu kiểm kê?`, 'Tồn kho được cân theo số đếm thực tế; chênh lệch tính vào lời lỗ theo giá vốn. Dòng chưa nhập số đếm được bỏ qua.', 'Áp dụng'], run: rs => D.bulkRun(rs, c => D.Store.countAction(c.id, 'apply'), 'Đã áp dụng') },
        { label: 'Huỷ', danger: true, only: c => c.status === 'nhap', none: 'Chỉ huỷ được phiếu nháp',
          confirm: rs => [`Huỷ ${rs.length} phiếu kiểm kê?`, 'Phiếu chuyển sang Đã huỷ, tồn kho không đổi.', 'Huỷ phiếu'], run: rs => D.bulkRun(rs, c => D.Store.countAction(c.id, 'cancel'), 'Đã huỷ') },
        { label: 'Xoá', mgr: true, danger: true, only: c => c.status !== 'da_ap_dung', none: 'Phiếu đã áp dụng vào sổ kho, không xoá được',
          confirm: rs => [`Xoá ${rs.length} phiếu kiểm kê?`, 'Xoá hẳn phiếu, không khôi phục được.', 'Xoá'], run: rs => D.bulkRun(rs, c => D.Store.deleteCount(c.id), 'Đã xoá') }
      ],
      actions: '<a class="btn primary" href="#/kho/kiem-ke">Kiểm kê</a>',
      rows: () => S.counts,
      defaultGroups: ['date:thang'],
      defaultOrder: (a, b) => b.count_date.localeCompare(a.count_date) || b.id - a.id,
      rowHref: c => `#/kho/kiem-ke/${c.id}`,
      columns: [
        { key: 'code', label: 'Mã phiếu', get: c => c.code, render: c => `<b>${esc(c.code)}</b>`, required: true },
        { key: 'date', label: 'Ngày', get: c => c.count_date, fmt: fmtDate },
        { key: 'note', label: 'Ghi chú', get: c => c.note || 'Kiểm kê' },
        { key: 'items', label: 'Mặt hàng', get: c => c.items.length, align: 'r', fmt: num },
        { key: 'done', label: 'Đã đếm', get: c => c.items.filter(i => i.counted_qty != null).length, align: 'r', fmt: num },
        { key: 'diff', label: 'Chênh lệch giá trị', get: diffOf, align: 'r', sum: true, render: c => { const d = diffOf(c); return `<span class="${d < 0 ? 'neg' : d > 0 ? 'pos' : 'muted'}">${d > 0 ? '+' : ''}${money(d)}</span>`; } },
        { key: 'status', label: 'Trạng thái', get: c => D.COUNT[c.status].label, render: c => D.pill(D.COUNT[c.status].label, D.COUNT[c.status].c) },
        { key: 'by', label: 'Người tạo', get: c => D.nameOf(c.created_by) }
      ],
      searchFields: [{ key: 'code', label: 'Mã phiếu', get: c => c.code }, { key: 'note', label: 'Ghi chú', get: c => c.note }, { key: 'product', label: 'Sản phẩm', get: c => c.items.map(i => i.product_name) }],
      filters: Object.entries(D.COUNT).map(([k, x]) => ({ key: 'st:' + k, group: 'Trạng thái', label: x.label, fn: c => c.status === k })).concat(D.dateFilters(c => c.count_date)),
      groupBys: [{ key: 'status', label: 'Trạng thái', get: c => D.COUNT[c.status].label }, { key: 'by', label: 'Người tạo', get: c => D.nameOf(c.created_by) }, ...D.dateGroups('date', 'Ngày', c => c.count_date)],
      pivotRow: 'date:thang', pivotMeasure: 'diff'
    });
  }

  function countNew(v, params) {
    D.nav = 'kho/kiem-ke';
    const only = Number(params.get('sp'));
    const prods = S.products.filter(p => p.active && D.isGoods(p));
    D.sheet({
      title: 'Tạo phiếu kiểm kê',
      sub: 'Chọn phạm vi cần đếm. Số trên hệ thống được chụp lại lúc tạo phiếu và cập nhật lại khi áp dụng.',
      body: `<div class="form-grid">
        <label class="field wide"><span>Phạm vi</span><select name="scope"><option value="all">Toàn bộ ${prods.length} mặt hàng đang bán</option><option value="low">Hàng sắp hết / hết (${prods.filter(p => D.stockState(p).k !== 'con').length})</option><option value="pick">Chọn từng mặt hàng</option></select></label>
        <div class="wide count-pick" hidden>${prods.map(p => `<label class="check"><input type="checkbox" value="${p.id}" ${p.id === only ? 'checked' : ''}> ${esc(p.name)} <span class="muted">· tồn ${num(D.calc.qty(p.id))}</span></label>`).join('')}</div>
        <label class="field wide"><span>Vị trí</span><select name="loc"><option value="">Tất cả vị trí</option>${S.locations.filter(l => l.active).map(l => `<option value="${l.id}">${esc(l.code)} · ${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Ngày kiểm kê</span><input name="count_date" type="date" value="${D.today()}"></label>
        <label class="field"><span>Ghi chú</span><input name="note" placeholder="Kiểm kê cuối tháng..."></label></div>`,
      submit: 'Tạo phiếu',
      onOpen: form => {
        const sync = () => { $('.count-pick', form).hidden = form.scope.value !== 'pick'; };
        if (only) form.scope.value = 'pick';
        form.scope.onchange = sync; sync();
      },
      onSubmit: async form => {
        let ids = form.scope.value === 'all' ? prods.map(p => p.id) : form.scope.value === 'low' ? prods.filter(p => D.stockState(p).k !== 'con').map(p => p.id) : $$('.count-pick input:checked', form).map(i => +i.value);
        if (!ids.length) { D.toast('Chưa chọn mặt hàng nào', 'bad'); return false; }
        // Mỗi dòng = sản phẩm × vị trí × lô đang có; sản phẩm chưa có ở vị trí nào thì thêm 1 dòng ở vị trí được chọn / mặc định
        const locSel = Number(form.loc.value) || null;
        const qs = D.quants().filter(q => ids.includes(q.product_id) && Math.abs(q.qty) > 1e-9 && (!locSel || q.location_id === locSel));
        const rows = qs.map(q => ({ product_id: q.product_id, location_id: q.location_id, lot: q.lot, counted_qty: null }));
        ids.filter(id => !qs.some(q => q.product_id === id)).forEach(id => rows.push({ product_id: id, location_id: locSel || Number(S.settings.default_location_id), lot: '', counted_qty: null }));
        rows.sort((a, b) => a.location_id - b.location_id || a.product_id - b.product_id || a.lot.localeCompare(b.lot));
        const c = await D.attempt(() => D.Store.saveCount({ count_date: form.count_date.value, note: form.note.value.trim() }, rows), 'Đã tạo phiếu kiểm kê');
        if (!c) return false;
        await D.refresh(true); D.go('kho/kiem-ke/' + c.id);
        return true;
      }
    });
    if (!v.innerHTML.trim()) counts(v);
  }

  function countDetail(v, id) {
    D.nav = 'kho/kiem-ke';
    const c = S.counts.find(x => x.id === id);
    if (!c) { v.innerHTML = `<div class="card">${D.empty('Không tìm thấy phiếu kiểm kê')}</div>`; return; }
    const draft = c.status === 'nhap';
    const moves = S.moves.filter(m => m.count_id === c.id);
    v.innerHTML = `${D.subnav(D.SUB.kho, 'kho/kiem-ke')}
      <div class="bc"><a href="#/kho/kiem-ke/lich-su">Lịch sử kiểm kê</a><span>/</span><b>${esc(c.code)}</b></div>
      <div class="doc-top"><div class="actbar">
          ${draft ? '<button class="btn" id="save">Lưu số đếm</button>' : ''}
          ${draft && D.isMgr() ? '<button class="btn primary" id="apply">Áp dụng</button>' : ''}
          ${draft && (D.isMgr() || c.created_by === S.me.id) ? '<button class="btn danger" id="cancel">Huỷ phiếu</button>' : ''}
          ${c.status !== 'da_ap_dung' && D.isMgr() ? '<button class="btn" id="delc">Xoá</button>' : ''}
        </div>
        <div class="statusbar">${c.status === 'huy' ? '<span class="cur cancel">Đã huỷ</span>' : ['nhap', 'da_ap_dung'].map((s, k) => `<span class="${s === c.status ? 'cur' : k === 0 && !draft ? 'done' : ''}">${D.COUNT[s].label}</span>`).join('')}</div></div>
      ${draft && !D.isMgr() ? '<p class="small" style="margin:0 0 12px">Nhập số đếm rồi bấm "Lưu số đếm". Quản lý sẽ kiểm tra và áp dụng.</p>' : ''}
      <div class="card doc-sheet">
        <div class="smart"><div><span class="k">Mặt hàng</span><b>${c.items.length}</b></div><div><span class="k">Đã đếm</span><b id="cnt">0</b></div><div><span class="k">Chênh lệch giá trị</span><b id="dv">0 ₫</b></div></div>
        <div class="doc-title"><span class="small">Phiếu kiểm kê · ${fmtDate(c.count_date)} · ${esc(D.nameOf(c.created_by))}</span><h1>${esc(c.code)}</h1></div>
        ${D.barcodeBlock ? D.barcodeBlock('kiem-ke', c.id, c.code) : ''}
        ${c.note ? `<p class="muted" style="margin-top:-6px">${esc(c.note)}</p>` : ''}
        <div class="tbl-scroll"><table class="lines count-tbl"><thead><tr><th>Sản phẩm</th><th>Vị trí</th><th>Lô</th><th class="r">Hệ thống</th><th class="r">Thực đếm</th><th class="r">Chênh lệch</th><th class="r cc">Giá trị</th></tr></thead><tbody>
          ${c.items.map((i, idx) => {
            const sys = draft && !i.counted_at ? D.qtyAt(i.product_id, i.location_id, i.lot || '') : i.system_qty;
            return `<tr data-idx="${idx}" data-pid="${i.product_id}" data-loc="${i.location_id}" data-lot="${esc(i.lot || '')}" data-sys="${sys}" data-cost="${draft ? (S.products.find(p => p.id === i.product_id)?.cost || 0) : i.unit_cost}"><td><a href="#/san-pham/${i.product_id}">${esc(i.product_name)}</a><small>${esc(i.unit)}</small></td><td>${esc(D.locName(i.location_id))}</td><td>${esc(i.lot || '-')}</td><td class="r">${num(sys)}</td>
              <td class="r">${draft ? `<input class="money qty cnt-in" inputmode="decimal" aria-label="Thực đếm ${esc(i.product_name)}" value="${i.counted_qty == null ? '' : String(i.counted_qty).replace('.', ',')}" placeholder="chưa đếm">` : (i.counted_qty == null ? '<span class="muted">không đếm</span>' : num(i.counted_qty))}</td>
              <td class="r d"></td><td class="r v cc"></td></tr>`;
          }).join('')}</tbody></table></div>
        ${moves.length ? `<p class="small">Đã ghi ${moves.length} dòng điều chỉnh vào sổ nhập xuất lúc ${fmtDT(c.applied_at)}.</p>` : ''}
      </div>`;
    const calc = () => {
      let n = 0, dv = 0;
      $$('tbody tr', v).forEach(tr => {
        const inp = $('.cnt-in', tr);
        const raw = inp ? inp.value.trim() : (c.items[+tr.dataset.idx].counted_qty ?? '');
        const has = raw !== '' && raw != null;
        const q = has ? (inp ? D.parseQty(raw) : +raw) : null;
        const d = has ? q - Number(tr.dataset.sys) : 0;
        if (has) n++;
        dv += d * Number(tr.dataset.cost);
        $('.d', tr).innerHTML = has ? `<b class="${d < 0 ? 'neg' : d > 0 ? 'pos' : 'muted'}">${d > 0 ? '+' : ''}${num(d)}</b>` : '';
        $('.v', tr).innerHTML = has && d ? `<span class="${d < 0 ? 'neg' : 'pos'}">${money(d * tr.dataset.cost)}</span>` : '';
      });
      $('#cnt', v).textContent = n; $('#dv', v).innerHTML = `<span class="${dv < 0 ? 'neg' : dv > 0 ? 'pos' : ''}">${dv > 0 ? '+' : ''}${money(dv)}</span>`;
    };
    $('.count-tbl', v).addEventListener('input', calc); calc();
    const readItems = () => $$('.count-tbl tbody tr', v).map(tr => { const s = $('.cnt-in', tr).value.trim(); return { product_id: +tr.dataset.pid, location_id: +tr.dataset.loc, lot: tr.dataset.lot || '', counted_qty: s === '' ? null : D.parseQty(s) }; });
    const saveCounts = async () => {
      const items = readItems();
      if (items.some(i => i.counted_qty != null && i.counted_qty < 0)) { D.toast('Số đếm không được âm', 'bad'); return false; }
      return D.attempt(() => D.Store.saveCount({ id: c.id, count_date: c.count_date, note: c.note }, items));
    };
    const sv = $('#save', v); if (sv) sv.onclick = async () => { if (await saveCounts()) { D.toast('Đã lưu số đếm', 'good'); await D.refresh(true); D.route(); } };
    const ap = $('#apply', v);
    if (ap) ap.onclick = async () => {
      const items = readItems(); const n = items.filter(i => i.counted_qty != null).length;
      if (!n) return D.toast('Chưa nhập số đếm nào', 'bad');
      if (!(await D.confirm('Áp dụng kiểm kê?', `Cân tồn kho theo ${n} dòng đã đếm (dòng để trống bỏ qua). Chênh lệch ${$('#dv', v).textContent} sẽ tính vào lời lỗ. Không hoàn tác được.`, 'Áp dụng', false))) return;
      if (!(await saveCounts())) return;
      if (await D.attempt(() => D.Store.countAction(c.id, 'apply'), 'Đã áp dụng kiểm kê')) await D.refresh(true);
      D.route();
    };
    const cn = $('#cancel', v); if (cn) cn.onclick = async () => { if (await D.confirm(`Huỷ ${c.code}?`, 'Tồn kho không thay đổi.', 'Huỷ phiếu')) { if (await D.attempt(() => D.Store.countAction(c.id, 'cancel'), 'Đã huỷ')) await D.refresh(true); D.route(); } };
    const dc = $('#delc', v); if (dc) dc.onclick = async () => { if (await D.confirm(`Xoá ${c.code}?`, 'Phiếu chưa áp dụng nên tồn kho không đổi. Không khôi phục được.', 'Xoá')) { if (await D.attempt(() => D.Store.deleteCount(c.id), 'Đã xoá phiếu')) { await D.refresh(true); D.go('kho/kiem-ke'); } } };
  }

  // ================= Báo cáo Xuất nhập tồn theo kỳ (theo sản phẩm, vị trí, lô) =================
  function stockReport(v) {
    D.nav = 'kho/xuat-nhap-ton';
    const st = D.filter('xnt', { from: D.today().slice(0, 8) + '01', to: D.today() });
    v.innerHTML = `<div class="page-head"><div><h1>Xuất nhập tồn</h1><p class="sub">Tồn đầu kỳ + Nhập - Xuất = Tồn cuối kỳ, theo từng sản phẩm, vị trí, lô. Giá trị theo giá vốn lúc ghi sổ. Nhóm theo Vị trí hoặc Sản phẩm để xem tổng.</p></div>
        <div class="acts"><span class="dates"><input type="date" id="f1" value="${esc(st.from)}" aria-label="Từ ngày"><span class="muted">đến</span><input type="date" id="f2" value="${esc(st.to)}" aria-label="Đến ngày"></span></div></div><div id="lv"></div>`;
    const rows = () => {
      const m = new Map();
      S.moves.forEach(x => {
        const d = x.move_date.slice(0, 10);
        if (d > st.to) return;
        const k = x.product_id + '|' + x.location_id + '|' + (x.lot || '');
        const r = m.get(k) || { product_id: x.product_id, location_id: x.location_id, lot: x.lot || '', open: 0, openV: 0, inQ: 0, inV: 0, outQ: 0, outV: 0 };
        const q = Number(x.qty), val = q * Number(x.unit_cost);
        if (d < st.from) { r.open += q; r.openV += val; }
        else if (q > 0) { r.inQ += q; r.inV += val; }
        else { r.outQ -= q; r.outV -= val; }
        m.set(k, r);
      });
      return [...m.values()].filter(r => Math.abs(r.open) + r.inQ + r.outQ > 1e-9).map(r => ({ ...r, close: r.open + r.inQ - r.outQ, closeV: r.openV + r.inV - r.outV }));
    };
    const pn = r => S.products.find(p => p.id === r.product_id)?.name || '';
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'xnt', title: 'Xuất nhập tồn', phoneAmt: 'close', phoneMeta: ['open', 'in', 'out'],
      rowKey: r => `${r.product_id}|${r.location_id}|${r.lot || ''}`,
      rows,
      defaultOrder: (a, b) => pn(a).localeCompare(pn(b), 'vi') || a.location_id - b.location_id,
      rowHref: r => `#/san-pham/${r.product_id}`,
      columns: [
        { key: 'product', label: 'Sản phẩm', get: pn, render: r => `<b>${esc(pn(r))}</b>`, required: true },
        { key: 'sku', label: 'Mã', get: r => S.products.find(p => p.id === r.product_id)?.sku || '', optional: 'hide' },
        { key: 'categ', label: 'Danh mục', get: r => D.categLabel(r.product_id, false), optional: 'hide', cls: 'clip' },
        { key: 'loc', label: 'Vị trí', get: r => D.locName(r.location_id) },
        { key: 'lot', label: 'Lô', get: r => r.lot || '', render: r => (r.lot ? esc(r.lot) : '<span class="muted">-</span>') },
        { key: 'open', label: 'Tồn đầu', get: r => r.open, align: 'r', sum: true, fmt: num },
        { key: 'in', label: 'Nhập', get: r => r.inQ, align: 'r', sum: true, fmt: num },
        { key: 'out', label: 'Xuất', get: r => r.outQ, align: 'r', sum: true, fmt: num },
        { key: 'close', label: 'Tồn cuối', get: r => r.close, align: 'r', sum: true, fmt: num, render: r => `<b class="${r.close < 0 ? 'owe' : ''}">${num(r.close)}</b>` },
        ...(D.isMgr() ? [
          { key: 'openV', label: 'Giá trị đầu', get: r => Math.round(r.openV), align: 'r', sum: true, optional: 'hide' },
          { key: 'inV', label: 'Giá trị nhập', get: r => Math.round(r.inV), align: 'r', sum: true, optional: 'hide' },
          { key: 'outV', label: 'Giá trị xuất', get: r => Math.round(r.outV), align: 'r', sum: true, optional: 'hide' },
          { key: 'closeV', label: 'Giá trị cuối', get: r => Math.round(r.closeV), align: 'r', sum: true, metaSum: true }] : [])
      ],
      searchFields: [{ key: 'product', label: 'Sản phẩm', get: pn }, { key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }, { key: 'lot', label: 'Lô', get: r => r.lot }],
      filters: [
        { key: 'mv', group: 'Phát sinh', label: 'Có nhập xuất trong kỳ', fn: r => r.inQ + r.outQ > 0 },
        { key: 'neg', group: 'Tồn', label: 'Tồn cuối âm', fn: r => r.close < 0 },
        ...S.locations.map(l => ({ key: 'loc:' + l.id, group: 'Vị trí', label: l.code + ' · ' + l.name, fn: r => r.location_id === l.id }))
      ],
      groupBys: [{ key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }, { key: 'cgr', label: 'Danh mục cha', get: r => D.categLabel(r.product_id) }, { key: 'categ', label: 'Danh mục', get: r => D.categLabel(r.product_id, false) }, { key: 'product', label: 'Sản phẩm', get: pn }, { key: 'lot', label: 'Lô', get: r => r.lot || 'Không theo lô' }],
      pivotRow: 'product', pivotCol: 'loc', pivotMeasure: 'close'
    });
    $('#f1', v).onchange = e => { st.from = e.target.value || st.from; stockReport(v); };
    $('#f2', v).onchange = e => { st.to = e.target.value || st.to; stockReport(v); };
  }

  // ================= Tồn kho chi tiết (quant: sản phẩm × vị trí × lô) =================
  function quantsView(v) {
    D.nav = 'kho/ton-kho';
    v.innerHTML = `<div class="page-head"><div><h1>Tồn kho chi tiết</h1><p class="sub">Số lượng đang có theo từng vị trí và lô. Chuyển hàng giữa vị trí bằng phiếu chuyển kho; sai lệch thì kiểm kê.</p></div></div><div id="lv"></div>`;
    const pn = r => S.products.find(p => p.id === r.product_id);
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'quants', title: 'Tồn kho chi tiết',
      rowKey: q => `${q.product_id}|${q.location_id}|${q.lot || ''}`,
      actions: '<a class="btn" href="#/kho/phieu/moi?type=noi_bo">Chuyển kho</a><a class="btn" href="#/kho/kiem-ke/moi">Kiểm kê</a>',
      rows: () => D.quants().filter(q => Math.abs(q.qty) > 1e-9),
      defaultFilters: ['pos'],
      defaultOrder: (a, b) => (pn(a)?.name || '').localeCompare(pn(b)?.name || '', 'vi') || a.location_id - b.location_id,
      rowHref: r => `#/san-pham/${r.product_id}`,
      columns: [
        { key: 'product', label: 'Sản phẩm', get: r => pn(r)?.name || '', render: r => `<b>${esc(pn(r)?.name || '')}</b>`, required: true },
        { key: 'sku', label: 'Mã', get: r => pn(r)?.sku || '' },
        { key: 'loc', label: 'Vị trí', get: r => D.locName(r.location_id) },
        { key: 'lot', label: 'Lô', get: r => r.lot || '-' },
        { key: 'qty', label: 'Số lượng', get: r => r.qty, align: 'r', sum: true, fmt: num, render: r => `<b class="${r.qty < 0 ? 'owe' : ''}">${num(r.qty)}</b>` },
        { key: 'unit', label: 'Đơn vị', get: r => pn(r)?.unit || '' },
        ...(D.isMgr() ? [{ key: 'cost', label: 'Giá vốn', get: r => Number(pn(r)?.cost || 0), align: 'r', fmt: money, cls: 'muted' },
          { key: 'value', label: 'Giá trị', get: r => D.calc.value(pn(r), r.qty), align: 'r', sum: true, metaSum: true }] : [])
      ],
      searchFields: [{ key: 'product', label: 'Sản phẩm', get: r => pn(r)?.name }, { key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }, { key: 'lot', label: 'Lô', get: r => r.lot }],
      filters: [
        { key: 'pos', group: 'Số lượng', label: 'Còn hàng', fn: r => r.qty > 0 }, { key: 'neg', group: 'Số lượng', label: 'Âm (cần kiểm tra)', fn: r => r.qty < 0 },
        { key: 'lot', group: 'Lô', label: 'Có số lô', fn: r => !!r.lot },
        ...S.locations.map(l => ({ key: 'loc:' + l.id, group: 'Vị trí', label: l.code + ' · ' + l.name, fn: r => r.location_id === l.id }))
      ],
      groupBys: [{ key: 'loc', label: 'Vị trí', get: r => D.locFull(r.location_id) }, { key: 'product', label: 'Sản phẩm', get: r => pn(r)?.name || '' }],
      pivotRow: 'product', pivotCol: 'loc', pivotMeasure: 'qty'
    });
  }

  // ================= Vị trí kho (đủ thêm, xem, sửa, xoá) =================
  function locationsView(v) {
    D.nav = 'kho/vi-tri';
    const mgr = D.isMgr();
    v.innerHTML = `<div class="page-head"><div><h1>Vị trí kho</h1><p class="sub">Khu, kệ, cửa hàng... Mỗi dòng nhập xuất ghi rõ vị trí. Vị trí mặc định nhận hàng khi không chọn: <b>${esc(D.locFull(Number(S.settings.default_location_id)))}</b>.</p></div></div><div id="lv"></div>`;
    const edit = l => khoSheet(l);
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'locations', title: 'Vị trí kho',
      bulk: [
        { label: 'Ngừng dùng', mgr: true, only: r => r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('locations', { id: r.id, active: false }), 'Đã ngừng dùng') },
        { label: 'Dùng lại', mgr: true, only: r => !r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('locations', { id: r.id, active: true }), 'Đã dùng lại') },
        { label: 'Xoá', mgr: true, danger: true, confirm: rs => [`Xoá ${rs.length} vị trí?`, 'Vị trí đã có hàng nhập xuất sẽ không xoá được (bỏ qua và báo lỗi).', 'Xoá'], run: rs => D.bulkRun(rs, l => D.Store.deleteRow('locations', l.id), 'Đã xoá') }
      ],
      actions: mgr ? '<button type="button" class="btn primary" id="addloc">+ Tạo mới</button>' : '',
      rows: () => S.locations,
      defaultOrder: (a, b) => a.code.localeCompare(b.code),
      onRow: mgr ? edit : null,
      columns: [
        { key: 'code', label: 'Mã', get: l => l.code, render: l => `<b>${esc(l.code)}</b>`, required: true },
        { key: 'name', label: 'Tên', get: l => l.name },
        { key: 'skus', label: 'Số mặt hàng', get: l => new Set(D.quants().filter(q => q.location_id === l.id && q.qty > 0).map(q => q.product_id)).size, align: 'r', fmt: num },
        { key: 'qty', label: 'Số lượng tồn', get: l => D.sum(D.quants().filter(q => q.location_id === l.id), 'qty'), align: 'r', sum: true, fmt: num },
        ...(D.isMgr() ? [{ key: 'value', label: 'Giá trị tồn', get: l => D.sum(D.quants().filter(q => q.location_id === l.id), q => D.calc.value(q.product_id, q.qty)), align: 'r', sum: true }] : []),
        { key: 'def', label: 'Mặc định', get: l => (Number(S.settings.default_location_id) === l.id ? 'Mặc định' : ''), render: l => (Number(S.settings.default_location_id) === l.id ? D.pill('Mặc định', 'var(--accent)') : '') },
        { key: 'active', label: 'Trạng thái', get: l => (l.active ? 'Đang dùng' : 'Ngừng dùng') },
        { key: 'note', label: 'Ghi chú', get: l => l.note, cls: 'clip' }
      ],
      searchFields: [{ key: 'code', label: 'Mã', get: l => l.code }, { key: 'name', label: 'Tên', get: l => l.name }],
      filters: [{ key: 'a1', group: 'Trạng thái', label: 'Đang dùng', fn: l => l.active }, { key: 'a0', group: 'Trạng thái', label: 'Ngừng dùng', fn: l => !l.active }],
      groupBys: [{ key: 'active', label: 'Trạng thái', get: l => (l.active ? 'Đang dùng' : 'Ngừng dùng') }]
    });
    const a = $('#addloc', v); if (a) a.onclick = () => edit(null);
  }

  // ================= Sổ nhập xuất =================
  function moves(v, params) {
    D.nav = 'kho/nhap-xuat';
    v.innerHTML = `<div class="page-head"><div><h1>Sổ nhập xuất</h1><p class="sub">Mọi biến động tồn kho, ghi tự động khi xác nhận phiếu nhập, phiếu xuất hoặc áp dụng kiểm kê. Không sửa tay được.</p></div></div><div id="lv"></div>`;
    const pendOutOf = pid => S.orders.filter(o => o.status === 'da_xac_nhan').reduce((s, o) => s + (o.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    const retOf = pid => (S.pickings || []).filter(k => k.reason === 'tra_hang' && k.status !== 'huy').reduce((s, k) => s + (k.items || []).filter(i => i.product_id === pid).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
    D.listView($('#lv', v), {
      key: 'moves', title: 'Sổ nhập xuất',
      rows: () => S.moves,
      defaultGroups: ['date:thang'],
      defaultOrder: (a, b) => b.move_date.localeCompare(a.move_date) || b.id - a.id,
      rowHref: m => moveRef(m) || `#/san-pham/${m.product_id}`,
      columns: [
        { key: 'date', label: 'Thời gian', get: m => m.move_date, fmt: fmtDT, required: true },
        { key: 'ref', label: 'Phiếu', get: m => m.ref_code, render: m => `<b>${esc(m.ref_code)}</b>` },
        { key: 'src', label: 'Chứng từ gốc', get: m => m.src_code || '' },
        { key: 'product', label: 'Sản phẩm', get: m => m.product_name },
        { key: 'loc', label: 'Vị trí', get: m => D.locName(m.location_id) },
        { key: 'lot', label: 'Lô', get: m => m.lot || '' },
        { key: 'kind', label: 'Loại', get: m => D.MOVE[m.kind] || m.kind, render: m => D.pill(D.MOVE[m.kind] || m.kind, m.qty > 0 ? 'var(--good)' : 'var(--orange)') },
        { key: 'qty', label: 'Số lượng', get: m => Number(m.qty), align: 'r', sum: true, fmt: n => (n > 0 ? '+' : '') + num(n), render: m => `<b class="${m.qty < 0 ? 'neg' : 'pos'}">${m.qty > 0 ? '+' : ''}${num(m.qty)}</b>` },
        ...(D.canSeeMargin() ? [{ key: 'cost', label: 'Giá vốn', get: m => Number(m.unit_cost), align: 'r', fmt: money, cls: 'muted' },
          { key: 'value', label: 'Giá trị', get: m => Math.round(m.qty * m.unit_cost), align: 'r', sum: true }] : []),
        { key: 'note', label: 'Ghi chú', get: m => m.note, optional: 'hide', cls: 'clip' },
        { key: 'by', label: 'Người làm', get: m => D.nameOf(m.created_by), optional: 'hide' }
      ],
      searchFields: [{ key: 'product', label: 'Sản phẩm', get: m => m.product_name }, { key: 'ref', label: 'Phiếu', get: m => m.ref_code }, { key: 'src', label: 'Chứng từ gốc', get: m => m.src_code }, { key: 'note', label: 'Ghi chú', get: m => m.note }],
      filters: [
        { key: 'in', group: 'Chiều', label: 'Nhập', fn: m => m.qty > 0 }, { key: 'out', group: 'Chiều', label: 'Xuất', fn: m => m.qty < 0 },
        ...Object.entries(D.MOVE).map(([k, t]) => ({ key: 'k:' + k, group: 'Loại', label: t, fn: m => m.kind === k })),
        ...D.dateFilters(m => m.move_date.slice(0, 10))
      ],
      groupBys: [{ key: 'product', label: 'Sản phẩm', get: m => m.product_name }, { key: 'loc', label: 'Vị trí', get: m => D.locFull(m.location_id) }, { key: 'lot', label: 'Lô', get: m => m.lot || 'Không theo lô' }, { key: 'kind', label: 'Loại', get: m => D.MOVE[m.kind] || m.kind }, { key: 'by', label: 'Người làm', get: m => D.nameOf(m.created_by) }, ...D.dateGroups('date', 'Ngày', m => m.move_date.slice(0, 10))],
      pivotRow: 'product', pivotCol: 'date:thang', pivotMeasure: 'qty',
      init: st => { if (params.get('ref')) st.facets = [{ field: 'ref', values: [params.get('ref')] }]; }
    });
  }

  // ================= Sản phẩm =================
  const stockMetrics = {
    qty: { label: 'Tồn', title: 'Tồn theo vị trí kho', empty: 'Chưa khai báo kho nào' },
    pend: { label: 'Đặt trước', title: 'Đặt trước theo đơn vị', empty: 'Sản phẩm chưa có đơn đặt trước' },
    avail: { label: 'Khả dụng', title: 'Khả dụng theo đơn vị', empty: 'Chưa có dữ liệu tồn kho' },
    retq: { label: 'Hàng trả', title: 'Phiếu hàng trả', empty: 'Sản phẩm chưa có phiếu hàng trả' }
  };

  function products(v) {
    const mgr = D.isMgr();
    const sold30 = {};
    S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && D.daysSince(o.order_date) < 30).forEach(o => o.items.forEach(i => { if (i.product_id) sold30[i.product_id] = (sold30[i.product_id] || 0) + Number(i.qty); }));
    const docsByProduct = docs => {
      const index = new Map();
      for (const doc of docs) {
        const quantities = new Map();
        for (const { product_id, qty } of doc.items || []) {
          if (product_id) quantities.set(product_id, (quantities.get(product_id) || 0) + Number(qty || 0));
        }
        for (const [pid, qty] of quantities) {
          if (!qty) continue;
          if (!index.has(pid)) index.set(pid, []);
          index.get(pid).push({ doc, qty });
        }
      }
      return index;
    };
    const reserved = docsByProduct(S.orders.filter(o => o.status === 'da_xac_nhan'));
    const returned = docsByProduct(S.pickings.filter(k => ['tra_ban', 'tra_hang'].includes(k.reason) && k.status !== 'huy'));
    const pendOutOf = pid => sum(reserved.get(pid) || [], 'qty');
    const retOf = pid => sum(returned.get(pid) || [], 'qty');
    const quantities = { qty: D.calc.qty, pend: pendOutOf, avail: D.calc.avail, retq: retOf };
    const metric = (p, key, label = stockMetrics[key].label, stacked = false) => {
      const qty = quantities[key](p.id);
      return `<button type="button" class="product-stock-link${stacked ? ' product-stock-stack' : ''}" data-stock-metric="${key}" data-pid="${esc(p.id)}" aria-haspopup="dialog" aria-label="${stockMetrics[key].label} ${num(qty)}">${label ? `<span>${label}</span> ` : ''}<b class="${key === 'qty' ? 'stock-number' : ''}${qty < 0 ? ' stock-negative' : ''}">${num(qty)}</b></button>`;
    };
    const item = (main, qty, sub = '') => `<div class="item"><span class="main"><b>${main}</b>${sub ? `<span>${sub}</span>` : ''}</span><span class="side"><b class="stock-number${qty < 0 ? ' stock-negative' : ''}">${num(qty)}</b></span></div>`;
    const docLink = (href, name) => `<a href="${esc(href)}">${esc(name)}</a>`;
    // Bản 1.1.74 (GY_1226_722, 723): bấm Tổng tồn ra bảng theo từng kho (Có thể đặt, Tồn), có tab Theo lô và phiếu hàng trả
    const openTon = p => {
      const khos = S.locations.filter(l => l.active !== false), q = new Map(), lo = new Map(), giu = new Map();
      let treo = 0;
      D.quants().filter(x => x.product_id === p.id).forEach(x => { q.set(x.location_id, (q.get(x.location_id) || 0) + x.qty); const k = x.lot || 'Không theo lô'; lo.set(k, (lo.get(k) || 0) + x.qty); });
      (S.pickings || []).filter(k => k.type === 'xuat' && k.status === 'san_sang').forEach(k => {
        const n = sum((k.items || []).filter(i => i.product_id === p.id), 'qty'), kho = k.location_id || (khos.length === 1 ? khos[0].id : null);
        if (n && kho) giu.set(kho, (giu.get(kho) || 0) + n); else treo += n;
      });
      const lam = n => Math.round(n * 100) / 100, so = n => `<td class="r"><b class="stock-number${n < 0 ? ' stock-negative' : ''}">${num(lam(n))}</b></td>`;
      const ids = [...new Set([...khos.map(l => l.id), ...[...q].filter(([, n]) => lam(n) !== 0).map(([id]) => id), ...giu.keys()])];
      const ten = id => S.locations.find(l => l.id === id)?.name || D.locFull(id);
      const theoKho = ids.map(id => [ten(id), q.get(id) || 0, (q.get(id) || 0) - (giu.get(id) || 0)]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
      const theoLo = [...lo].filter(([, n]) => lam(n) !== 0).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
      const coLo = theoLo.some(([k]) => k !== 'Không theo lô'), tra = returned.get(p.id) || [];
      const bang = (dau, dong, cuoi) => `<table class="ton-kho"><thead><tr><th>${dau}</th>${cuoi.length > 1 ? '<th class="r">Có thể đặt</th>' : ''}<th class="r">Tồn</th></tr></thead><tbody>${dong}</tbody><tfoot><tr><th>Tổng tồn</th>${cuoi.map(so).join('')}</tr></tfoot></table>`;
      const sheet = D.sheet({ title: 'Tồn theo vị trí kho', sub: `${esc(p.name)} · ${esc(p.unit || '')}`,
        body: `${coLo ? '<div class="seg ton-tab"><button type="button" data-ton="kho" aria-pressed="true">Theo kho</button><button type="button" data-ton="lo" aria-pressed="false">Theo lô</button></div>' : ''}
          <div data-bang="kho">${bang('Kho', theoKho.map(([t, n, dat]) => `<tr><td>${esc(t)}</td>${so(dat)}${so(n)}</tr>`).join(''), [D.calc.avail(p.id), D.calc.qty(p.id)])}
            ${treo ? `<p class="small muted">Tổng có thể đặt đã trừ ${num(lam(treo))} đang giữ cho đơn chưa chọn kho.</p>` : ''}</div>
          ${coLo ? `<div data-bang="lo" hidden>${bang('Lô', theoLo.map(([t, n]) => `<tr><td>${esc(t)}</td>${so(n)}</tr>`).join(''), [D.calc.qty(p.id)])}</div>` : ''}
          ${mgr ? '<button type="button" class="btn sm" data-them-kho>+ Thêm kho</button>' : ''}
          ${tra.length ? `<h3 class="ton-h">Phiếu hàng trả (${num(sum(tra, 'qty'))})</h3><div class="list">${dongTra(p)}</div>` : ''}` });
      sheet.form.parentElement.classList.add('product-stock-scrim');
      sheet.form.addEventListener('click', e => {
        const tab = e.target.closest('[data-ton]');
        if (tab) { $$('[data-ton]', sheet.form).forEach(x => x.setAttribute('aria-pressed', String(x === tab))); $$('[data-bang]', sheet.form).forEach(x => { x.hidden = x.dataset.bang !== tab.dataset.ton; }); return; }
        if (e.target.closest('[data-them-kho]')) { sheet.close(); khoSheet(null); return; }
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.target.closest('a[href]')) sheet.close();
      });
      $('[data-close]', sheet.form)?.focus();
    };
    const dongTra = p => (returned.get(p.id) || []).map(({ doc, qty }) => {
      const order = doc.src_type === 'order' && S.orders.find(o => o.id === doc.src_id);
      const sub = [esc(doc.pick_date ? fmtDate(doc.pick_date) : ''), esc(D.PICK[doc.status]?.label || ''), order && docLink(srcHref(doc), `Đơn ${order.code}`)].filter(Boolean).join(' · ');
      return item(docLink(`#/kho/phieu/${doc.id}`, doc.code), qty, sub);
    }).join('');
    const openMetric = (p, key) => {
      let rows, headHtml = '';
      if (key === 'qty') return openTon(p);
      const lam = n => Math.round(n * 100) / 100;
      const so = n => `<td class="r"><b class="stock-number${n < 0 ? ' stock-negative' : ''}">${num(lam(n))}</b></td>`;
      const dvOfLoc = id => { const l = S.locations.find(x => x.id === id); return D.dvOf?.(l) || 'TK'; };
      if (key === 'pend') {
        const res = reserved.get(p.id) || [];
        let pTK = 0, pTPT = 0;
        res.forEach(({ doc, qty }) => { if (D.dvOf?.(doc) === 'TPT') pTPT += qty; else pTK += qty; });
        headHtml = `<table class="ton-kho" style="margin-bottom:12px"><thead><tr><th>Đơn vị</th><th class="r">Đặt trước</th></tr></thead><tbody><tr><td>Kho đặt trước TK</td>${so(pTK)}</tr><tr><td>Kho đặt trước TPT</td>${so(pTPT)}</tr></tbody><tfoot><tr><th>Tổng kho đặt trước</th>${so(pTK + pTPT)}</tr></tfoot></table>`;
        // GY_1226_963, 964: danh sách đơn cũng là bảng như phần tổng phía trên để cột số canh thẳng nhau
        if (res.length) headHtml += `<table class="ton-kho"><thead><tr><th>Đơn hàng</th><th class="r">Đặt trước</th></tr></thead><tbody>${res.map(({ doc, qty }) => `<tr><td>${docLink(`#/ban-hang/${doc.id}`, doc.code)}<div class="small muted">${esc([D.dvOf?.(doc) || 'TK', doc.partner_name, doc.order_date && fmtDate(doc.order_date)].filter(Boolean).join(' · '))}</div></td>${so(qty)}</tr>`).join('')}</tbody></table>`;
        rows = [];
      } else if (key === 'avail') {
        const q = { TK: 0, TPT: 0 }, giu = { TK: 0, TPT: 0 };
        D.quants().filter(x => x.product_id === p.id).forEach(x => { const dv = dvOfLoc(x.location_id); q[dv] = (q[dv] || 0) + x.qty; });
        (reserved.get(p.id) || []).forEach(({ doc, qty }) => { const dv = D.dvOf?.(doc) === 'TPT' ? 'TPT' : 'TK'; giu[dv] = (giu[dv] || 0) + qty; });
        const aTK = q.TK - giu.TK, aTPT = q.TPT - giu.TPT;
        headHtml = `<table class="ton-kho" style="margin-bottom:12px"><thead><tr><th>Đơn vị</th><th class="r">Tồn</th><th class="r">Đặt trước</th><th class="r">Khả dụng</th></tr></thead><tbody><tr><td>Khả dụng TK</td>${so(q.TK)}${so(giu.TK)}${so(aTK)}</tr><tr><td>Khả dụng TPT</td>${so(q.TPT)}${so(giu.TPT)}${so(aTPT)}</tr></tbody><tfoot><tr><th>Tổng khả dụng</th>${so(q.TK + q.TPT)}${so(giu.TK + giu.TPT)}${so(aTK + aTPT)}</tr></tfoot></table>`;
        rows = [];
      } else {
        rows = [dongTra(p)].filter(Boolean);
      }
      const { title, empty } = stockMetrics[key];
      const sheet = D.sheet({ title, sub: `${esc(p.name)} · ${num(quantities[key](p.id))} ${esc(p.unit || '')}`,
        body: `${headHtml}${rows.length ? `<div class="list">${rows.join('')}</div>` : headHtml ? '' : D.empty(empty)}` });
      sheet.form.parentElement.classList.add('product-stock-scrim');
      sheet.form.addEventListener('click', e => {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.target.closest('a[href]')) sheet.close();
      });
      $('a[href], [data-close]', sheet.form)?.focus();
    };
    v.innerHTML = '<div id="lv" class="product-list"></div>';
    const list = $('#lv', v);
    D.listView(list, {
      key: 'products_all', title: 'Sản phẩm',
      model: 'product', resName: p => `[${p.sku}] ${p.name}`,
      massEdit: [
        { key: 'price', label: 'Giá bán', type: 'price', mgr: true, apply: (r, x) => D.Store.saveRow('products', { id: r.id, price: Math.max(0, Math.round(x.mode === 'set' ? x.n : Number(r.price) * (1 + (x.mode === 'up' ? 1 : -1) * x.n / 100))) }) },
        { key: 'kind', label: 'Loại', type: 'select', mgr: true, options: () => Object.entries(D.PKIND), apply: (r, x) => D.Store.saveRow('products', { id: r.id, kind: x }) },
        { key: 'min_qty', label: 'Tồn tối thiểu', type: 'number', mgr: true, apply: (r, x) => D.Store.saveRow('products', { id: r.id, min_qty: x }) },
        { key: 'unit', label: 'Đơn vị tính', type: 'text', required: true, mgr: true, apply: (r, x) => D.Store.saveRow('products', { id: r.id, unit: x }) },
        { key: 'brand', label: 'Brand', type: 'select', mgr: true, options: () => [['', 'Không gắn brand'], ...S.brands.map(b => [b.id, b.name])], apply: (r, x) => D.Store.saveRow('products', { id: r.id, brand_id: x ? Number(x) : null }) },
        { key: 'categ', label: 'Danh mục', type: 'select', mgr: true, options: () => [['', 'Chưa có danh mục'], ...D.categOptions()], apply: (r, x) => D.Store.saveRow('products', { id: r.id, categ_id: x ? Number(x) : null }) },
        { key: 'warranty', label: 'Thời hạn bảo hành (tháng)', type: 'number', mgr: true, apply: (r, x) => D.Store.saveRow('products', { id: r.id, warranty_months: x }) },
        { key: 'active', label: 'Đang bán', type: 'check', mgr: true, apply: (r, x) => D.Store.saveRow('products', { id: r.id, active: x }) }
      ],
      bulk: [
        { label: 'Ngừng bán', mgr: true, only: r => r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('products', { id: r.id, active: false }), 'Đã ngừng bán') },
        { label: 'Bán lại', mgr: true, only: r => !r.active, none: 'Các dòng chọn đã ở trạng thái này', run: rs => D.bulkRun(rs, r => D.Store.saveRow('products', { id: r.id, active: true }), 'Đã bán lại') },
        { label: 'Xoá', mgr: true, danger: true,
          confirm: rs => [`Xoá ${rs.length} sản phẩm?`, `${rs.filter(p => S.moves.some(m => m.product_id === p.id)).length} sản phẩm đã có nhập xuất: xoá sẽ mất luôn sổ kho của chúng. Nên chọn "Ngừng bán" thay vì xoá. Chứng từ cũ vẫn giữ tên đã ghi.`, 'Xoá'],
          run: rs => D.bulkRun(rs, p => D.Store.deleteRow('products', p.id), 'Đã xoá') }
      ],
      actions: mgr ? '<a class="btn primary" href="#/san-pham/moi">+ Tạo mới</a>' : '',
      rows: () => S.products,
      defaultFilters: ['act:1'],
      defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      rowHref: p => `#/san-pham/${p.id}`,
      phoneAmt: 'qty',
      phoneAmount: p => D.isService(p) ? '' : metric(p, 'qty', 'Tổng tồn', true),
      phoneTags: p => {
        const st = stockState(p), status = D.pill(st.label, st.c);
        if (D.isService(p)) return status;
        const avail = D.calc.avail(p.id);
        return `${status}${metric(p, 'avail', 'Khả dụng')}${metric(p, 'pend')}`;
      },
      card: p => {
        const st = stockState(p), goods = D.isGoods(p);
        return `<div class="ct-card">${p.image ? D.thumb(p.image, p.name, 56, 'ct-av') : ''}<div class="ct-b"><b class="ct-n">${esc(p.name)}</b><span class="small">[${esc(p.sku)}] · ${esc(p.unit)}</span><span class="ct-tags">${D.pill(st.label, st.c)}${p.active ? '' : D.pill('Ngừng bán', 'var(--gray)')}</span><span class="small ct-foot">Giá ${money(p.price)}${goods ? ` · Khả dụng <b>${num(D.calc.avail(p.id))}</b>` : ' · dịch vụ'}</span>${goods ? `<span class="product-stock-metrics">${metric(p, 'qty', 'Tổng tồn')}${metric(p, 'pend')}</span>` : ''}</div></div>`;
      },
      columns: [
        { key: 'sku', label: 'Mã', get: p => p.sku, render: p => `<b>${esc(p.sku)}</b>` },
        { key: 'name', label: 'Tên sản phẩm', get: p => p.name, required: true, render: p => `<span class="who">${p.image ? D.thumb(p.image, p.name, 28) : ''}<span>${esc(p.name)}</span></span>` },
        { key: 'kind', label: 'Loại', get: p => D.PKIND[p.kind] || 'Hàng hoá', optional: 'hide' },
        { key: 'brand', label: 'Brand', get: p => D.brandOf(p)?.name || '' },
        { key: 'cat', label: 'Danh mục', get: p => D.categName(p), cls: 'clip' },
        { key: 'wm', label: 'Bảo hành', get: p => Number(p.warranty_months || 0), align: 'r', fmt: x => (x ? D.num(x) + ' tháng' : ''), optional: 'hide' },
        { key: 'toa', label: 'Tên trên toa', get: p => p.invoice_name || '', optional: 'hide', cls: 'clip' },
        { key: 'unit', label: 'Đơn vị', get: p => p.unit, optional: 'hide' },
        { key: 'price', label: 'Giá bán', get: p => Number(p.price), align: 'r', fmt: money },
        ...(D.canSeeMargin() ? [{ key: 'cost', label: 'Giá vốn', get: p => Number(p.cost), align: 'r', fmt: money, cls: 'muted' }, { key: 'margin', label: 'Biên lãi', get: p => (p.price ? Math.round((p.price - p.cost) / p.price * 1000) / 10 : 0), align: 'r', fmt: n => String(n).replace('.', ',') + '%', optional: 'hide' }] : []),
        { key: 'qty', label: 'Tồn', get: p => (D.isService(p) ? 0 : D.calc.qty(p.id)), align: 'r', sum: true, fmt: num, render: p => (D.isService(p) ? '<span class="muted">-</span>' : metric(p, 'qty', '')) },
        { key: 'avail', label: 'Khả dụng', get: p => (D.isService(p) ? 0 : D.calc.avail(p.id)), align: 'r', fmt: num, render: p => (D.isService(p) ? '<span class="muted">-</span>' : metric(p, 'avail', '')) },
        { key: 'pend', label: 'Đặt trước', get: p => (D.isService(p) ? 0 : pendOutOf(p.id)), align: 'r', fmt: num, optional: 'hide', render: p => D.isService(p) ? '0' : metric(p, 'pend', '') },
        { key: 'retq', label: 'Hàng trả', get: p => (D.isService(p) ? 0 : retOf(p.id)), align: 'r', fmt: num, optional: 'hide', render: p => D.isService(p) ? '0' : metric(p, 'retq', '') },
        { key: 'locs', label: 'Vị trí còn tồn', get: p => D.calc.locs(p.id).map(x => D.locName(x.location_id) + ' ' + num(x.qty)).join(', '), render: p => (D.isService(p) ? '' : locLine(p)), optional: 'hide', cls: 'clip' },
        { key: 'min', label: 'Tối thiểu', get: p => Number(p.min_qty), align: 'r', fmt: num, cls: 'muted', render: p => (D.isService(p) ? '' : num(p.min_qty)) },
        ...(D.isMgr() ? [{ key: 'value', label: 'Giá trị tồn', get: p => D.calc.value(p, D.calc.qty(p.id)), align: 'r', sum: true, metaSum: true }] : []),
        { key: 'sold', label: 'Bán 30 ngày', get: p => sold30[p.id] || 0, align: 'r', fmt: num },
        { key: 'state', label: 'Tình trạng', get: p => stockState(p).label, render: p => D.pill(stockState(p).label, stockState(p).c) },
        { key: 'active', label: 'Đang bán', get: p => (p.active ? 'Có' : 'Ngừng bán'), optional: 'hide' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: p => [p.name, p.invoice_name || ''] }, { key: 'sku', label: 'Mã', get: p => p.sku }, { key: 'brand', label: 'Brand', get: p => D.brandOf(p)?.name || '' }, { key: 'cat', label: 'Danh mục', get: p => D.categName(p) }],
      filters: [
        { key: 'k:hh', group: 'Loại', label: 'Hàng hoá', fn: D.isGoods }, { key: 'k:dv', group: 'Loại', label: 'Dịch vụ', fn: D.isService },
        { key: 'act:1', group: 'Đang bán', label: 'Đang bán', fn: p => p.active }, { key: 'act:0', group: 'Đang bán', label: 'Ngừng bán', fn: p => !p.active },
        { key: 'st:sap', group: 'Tồn kho', label: 'Sắp hết', fn: p => stockState(p).k === 'sap' }, { key: 'st:het', group: 'Tồn kho', label: 'Hết hàng', fn: p => stockState(p).k === 'het' }, { key: 'st:con', group: 'Tồn kho', label: 'Còn hàng', fn: p => stockState(p).k === 'con' },
        { key: 'st:ton', group: 'Tồn kho', label: 'Còn tồn', fn: p => D.isGoods(p) && D.calc.qty(p.id) > 0 }, { key: 'st:dat', group: 'Tồn kho', label: 'Đặt trước', fn: p => pendOutOf(p.id) > 0 }, { key: 'st:tra', group: 'Tồn kho', label: 'Hàng trả', fn: p => retOf(p.id) > 0 },
        { key: 'slow', group: 'Bán', label: 'Không bán 30 ngày', fn: p => !sold30[p.id] },
        ...(S.product_categories || []).filter(c => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name, 'vi')).map(c => ({ key: 'cg:' + c.id, group: 'Danh mục', label: c.name, fn: p => D.inCateg(p, c.id) })),
        ...S.brands.map(b => ({ key: 'br:' + b.id, group: 'Brand', label: b.name, fn: p => p.brand_id === b.id })),
        { key: 'noimg', group: 'Thiếu thông tin', label: 'Chưa có ảnh', fn: p => !p.image }, { key: 'nobr', group: 'Thiếu thông tin', label: 'Chưa gắn brand', fn: p => !p.brand_id }, { key: 'nocg', group: 'Thiếu thông tin', label: 'Chưa có danh mục', fn: p => !p.categ_id }
      ],
      groupBys: [...(D.nhomSp().length ? [{ key: 'nhom', label: 'Nhóm kế hoạch', get: p => D.nhomCua(p) || 'Chưa có nhóm' }] : []), { key: 'kind', label: 'Loại', get: p => D.PKIND[p.kind] || 'Hàng hoá' }, { key: 'brand', label: 'Brand', get: p => D.brandOf(p)?.name || 'Chưa gắn brand' }, { key: 'cgr', label: 'Danh mục cha', get: p => D.categRootName(p) || 'Chưa có danh mục' }, { key: 'cat', label: 'Danh mục', get: p => D.categName(p) || 'Chưa có danh mục' }, { key: 'state', label: 'Tình trạng tồn', get: p => stockState(p).label }, { key: 'unit', label: 'Đơn vị', get: p => p.unit }, { key: 'active', label: 'Đang bán', get: p => (p.active ? 'Đang bán' : 'Ngừng bán') }],
      pivotRow: 'state', pivotMeasure: 'value'
    });
    D.lvDau?.(v, {
      key: 'products_all', ten: 'hàng hóa', tieuDe: 'Hàng hóa', tim: 'Tìm kiếm', quet: true,
      xem: [['act:1', 'Tất cả hàng hóa'], ['st:sap', 'Hàng sắp hết'], ['st:het', 'Hàng hết'], ['st:ton', 'Hàng còn tồn'], ['st:dat', 'Hàng khách đặt trước'], ['act:0', 'Hàng ngừng bán']],
      sap: [['', 'Tên A đến Z'], ['qty:desc', 'Tồn nhiều trước'], ['qty:asc', 'Tồn ít trước'], ['price:desc', 'Giá bán cao trước'], ['sold:desc', 'Bán nhiều 30 ngày']],
      muc: [...(mgr ? [['#/san-pham/moi', 'Thêm sản phẩm']] : []), ['#/san-pham/danh-muc', 'Danh mục'], ['#/san-pham/brand', 'Brand']]
    });
    list.addEventListener('click', e => {
      const button = e.target.closest('button[data-stock-metric]');
      if (!button) return;
      const p = S.products.find(x => x.id === Number(button.dataset.pid));
      if (p) openMetric(p, button.dataset.stockMetric);
    });
  }

  // Lịch sử giá 1 sản phẩm: mỗi lần bán, mỗi lần mua, mỗi lần đổi giá niêm yết; so với lần trước cùng loại
  function priceHistory(el, p) {
    const mgr = D.isMgr();
    const net = i => (Number(i.qty) ? D.lineAmt(i) / Number(i.qty) : 0);
    const ev = [
      ...S.orders.filter(o => D.DOCS.order.counted.includes(o.status)).flatMap(o => o.items.filter(i => i.product_id === p.id && Number(i.qty) > 0).map(i => ({ kind: 'ban', date: o.order_date, at: o.order_date + 'T' + String(o.id).padStart(8, '0'), code: o.code, href: '#/ban-hang/' + o.id, who: o.partner_name, qty: Number(i.qty), price: Number(i.price), disc: Number(i.discount || 0), net: net(i) }))),
      ...S.purchases.filter(o => D.DOCS.purchase.counted.includes(o.status)).flatMap(o => o.items.filter(i => i.product_id === p.id && Number(i.qty) > 0).map(i => ({ kind: 'mua', date: o.order_date, at: o.order_date + 'T' + String(o.id).padStart(8, '0'), code: o.code, href: '#/mua-hang/' + o.id, who: o.partner_name, qty: Number(i.qty), price: Number(i.price), disc: Number(i.discount || 0), net: net(i) }))),
      ...(S.messages || []).filter(m => m.model === 'product' && m.res_id === p.id && m.kind === 'tracking').flatMap(m => (m.values || []).filter(x => x.f === 'price').map(x => ({ kind: 'niem_yet', date: m.created_at.slice(0, 10), at: m.created_at, who: D.nameOf(m.author_id), old: Number(x.old) || 0, net: Number(x.new) || 0 })))
    ].sort((a, b) => a.at.localeCompare(b.at));
    // So với lần trước cùng loại
    const prev = {}; ev.forEach(e => { const pv = e.kind === 'niem_yet' ? e.old : prev[e.kind]; e.chg = pv ? (e.net / pv - 1) * 100 : null; if (e.kind !== 'niem_yet') prev[e.kind] = e.net; });
    const KIND = { ban: ['Bán', 'var(--series-1)'], mua: ['Mua', 'var(--series-2)'], niem_yet: ['Đổi giá niêm yết', 'var(--gray)'] };
    const sales = ev.filter(e => e.kind === 'ban'), buys = ev.filter(e => e.kind === 'mua');
    const wavg = xs => { const q = D.sum(xs, 'qty'); return q ? D.sum(xs, e => e.net * e.qty) / q : 0; };
    const since = d => D.ymd(new Date(Date.now() - d * 864e5));
    const s90 = sales.filter(e => e.date >= since(90));
    const last = xs => xs[xs.length - 1];
    const chip = (k, v, sub = '') => `<div><span class="k">${k}</span><b>${v}</b>${sub ? `<small class="muted">${sub}</small>` : ''}</div>`;
    const pct = x => (x == null ? '' : `<span class="${Math.abs(x) < 0.05 ? 'muted' : x > 0 ? 'pos' : 'owe'}">${x > 0.05 ? '+' : ''}${D.num(Math.round(x * 10) / 10)}%</span>`);
    el.innerHTML = `<div class="smart ph-kpi">
        ${chip('Giá niêm yết', money(p.price))}
        ${chip('Bán bình quân 90 ngày', s90.length ? money(wavg(s90)) : '-', s90.length ? `${num(s90.length)} lần · ${num(D.sum(s90, 'qty'))} ${esc(p.unit)}` : 'chưa bán')}
        ${chip('Bán gần nhất', sales.length ? money(last(sales).net) : '-', sales.length ? fmtDate(last(sales).date) : '')}
        ${chip('Mua gần nhất', buys.length ? money(last(buys).net) : '-', buys.length ? fmtDate(last(buys).date) : '')}
        ${D.canSeeMargin() ? chip('Giá vốn hiện tại', money(p.cost)) : ''}
      </div>
      <h2 style="margin-top:16px">Giá bình quân theo tháng</h2><div class="phchart"></div>
      <h2 style="margin-top:18px">Từng lần thay đổi</h2>
      ${ev.length ? `<div class="tbl-scroll"><table class="lines ph-tbl"><thead><tr><th>Ngày</th><th>Loại</th><th>Chứng từ</th><th>Khách / NCC / người đổi</th><th class="r">SL</th><th class="r">Đơn giá</th><th class="r">CK</th><th class="r">Giá sau CK</th><th class="r">So với lần trước</th></tr></thead><tbody>
        ${ev.slice().reverse().slice(0, 100).map(e => `<tr><td>${fmtDate(e.date)}</td><td>${D.pill(KIND[e.kind][0], KIND[e.kind][1])}</td>
          <td>${e.href ? `<a href="${e.href}">${esc(e.code)}</a>` : '<span class="muted">-</span>'}</td><td>${esc(e.who || '')}</td>
          <td class="r">${e.qty ? num(e.qty) : ''}</td><td class="r">${e.kind === 'niem_yet' ? `<span class="muted">${money(e.old)} →</span>` : money(e.price)}</td>
          <td class="r">${e.disc ? D.num(e.disc) + '%' : ''}</td><td class="r"><b>${money(e.net)}</b></td><td class="r">${pct(e.chg)}</td></tr>`).join('')}</tbody></table></div>
        ${ev.length > 100 ? `<p class="small" style="margin-top:8px">Đang hiện 100 lần gần nhất. Xem đủ ở Bán hàng → Báo cáo → Phân tích giá bán.</p>` : ''}`
        : D.empty('Chưa có lần bán, mua hay đổi giá nào')}`;
    // Biểu đồ: giá bán và giá mua bình quân theo tháng (12 tháng gần nhất có số liệu)
    const months = [...new Set([...sales, ...buys].map(e => e.date.slice(0, 7)))].sort().slice(-12);
    const data = months.map(mo => { const sm = sales.filter(e => e.date.startsWith(mo)), bm = buys.filter(e => e.date.startsWith(mo)); return { label: 'T' + Number(mo.slice(5)) + '/' + mo.slice(2, 4), values: { b: sm.length ? wavg(sm) : 0, m: bm.length ? wavg(bm) : 0 } }; });
    D.chart.bars($('.phchart', el), { data, series: [{ key: 'b', label: 'Giá bán bình quân', color: 'var(--series-1)' }, { key: 'm', label: 'Giá mua bình quân', color: 'var(--series-2)' }], height: 200, empty: 'Chưa có lần bán hay mua nào' });
  }

  function productDetail(v, id) {
    const isNew = !id, mgr = D.isMgr();
    const p = isNew ? null : S.products.find(x => x.id === id);
    if (!isNew && !p) { v.innerHTML = `<div class="card">${D.empty('Không tìm thấy sản phẩm')}</div>`; return; }
    if (isNew && !mgr) return D.go('san-pham');
    v.innerHTML = '<div id="rf"></div>';
    const used = !isNew && S.moves.some(m => m.product_id === id);
    const svc = !isNew && D.isService(p);
    // Số liệu (chỉ khi đã có sản phẩm): hiện thành ô tóm tắt bên trái, chi tiết ở tab bên phải
    let summary = '', renderTab = null;
    if (!isNew) {
      const q = D.calc.qty(id), st = stockState(p);
      const mv = S.moves.filter(m => m.product_id === id).sort((a, b) => b.move_date.localeCompare(a.move_date));
      const sales = S.orders.filter(o => D.DOCS.order.counted.includes(o.status)).flatMap(o => o.items.filter(i => i.product_id === id).map(i => ({ o, i })));
      const rev = sum(sales, x => D.lineAmt(x.i)), cogs = sum(sales, x => x.i.qty * x.i.unit_cost);
      const pendIn = sum(S.pickings.filter(k => k.type === 'nhap' && k.status === 'san_sang').flatMap(k => k.items.filter(i => i.product_id === id)), 'qty');
      const pendOut = sum(S.pickings.filter(k => k.type === 'xuat' && k.status === 'san_sang').flatMap(k => k.items.filter(i => i.product_id === id)), 'qty');
      summary = svc ? `<div class="smart col"><div><span class="k">Loại</span><b>Dịch vụ</b><small class="muted">không có tồn kho, không vào phiếu kho</small></div>${mgr ? `<div><span class="k">Doanh số</span><b>${money(rev)}</b><small class="muted">${num(sales.length)} lần bán</small></div>` : ''}</div>` : `<div class="smart col">
        <div><span class="k">Tồn hiện tại · ${esc(st.label)}</span><b>${num(q)} ${esc(p.unit)}</b></div>
        <div><span class="k">Khả dụng đặt</span><b>${num(q - pendOut)}</b><small class="muted">${D.calc.locs(id).map(x => esc(D.locName(x.location_id)) + ' ' + num(x.qty)).join(' · ') || 'chưa có vị trí còn hàng'}</small></div>
        <div><span class="k">Dự báo</span><b>${num(q - pendOut + pendIn)}</b><small class="muted">chờ xuất ${num(pendOut)} · chờ nhập ${num(pendIn)}</small></div>
        <div class="cc"><span class="k">Giá trị tồn</span><b>${money(D.calc.value(p, q))}</b></div>
        ${mgr ? `<div><span class="k">Doanh số</span><b>${money(rev)}</b>${D.canSeeMargin() ? `<small class="muted">lãi gộp ${money(rev - cogs)}</small>` : ''}</div>` : ''}
      </div>`;
      renderTab = (k, el) => {
        if (k === 'chat') { D.chatter(el, 'product', id, `[${p.sku}] ${p.name}`); return; }
        if (k === 'price') { priceHistory(el, p); return; }
        if (k === 'moves') {
          el.classList.add('flush');
          el.innerHTML = mv.length ? `<div class="list">${mv.slice(0, 60).map(m => `<a class="item" href="${moveRef(m) || '#/kho/nhap-xuat'}"><span class="main"><b>${D.MOVE[m.kind] || m.kind}${m.ref_code ? ' · ' + esc(m.ref_code) : ''}${m.src_code ? ` <span class="muted">(${esc(m.src_code)})</span>` : ''}</b><span>${fmtDT(m.move_date)} · ${esc(D.locName(m.location_id))}${m.lot ? ' · lô ' + esc(m.lot) : ''} · ${esc(D.nameOf(m.created_by))}</span></span><span class="side ${m.qty < 0 ? 'neg' : 'pos'}"><b>${m.qty > 0 ? '+' : ''}${num(m.qty)}</b><small class="cc">${money(m.unit_cost)}</small></span></a>`).join('')}</div>
            ${mv.length > 60 ? `<p class="small" style="padding:10px 14px">Đang hiện 60 dòng mới nhất. <a href="#/kho/nhap-xuat">Mở Sổ nhập xuất</a> để lọc đủ.</p>` : ''}` : D.empty('Chưa có biến động');
          return;
        }
        const qs = D.quants().filter(x => x.product_id === id && Math.abs(x.qty) > 1e-9);
        el.innerHTML = `<h2>Tồn theo vị trí và lô</h2>${qs.length ? `<table class="lines"><thead><tr><th>Vị trí</th><th>Lô</th><th class="r">Số lượng</th></tr></thead><tbody>${qs.map(x => `<tr><td>${esc(D.locFull(x.location_id))}</td><td>${esc(x.lot || '-')}</td><td class="r"><b class="${x.qty < 0 ? 'owe' : ''}">${num(x.qty)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Chưa có tồn.</p>'}
          <h2 style="margin-top:18px">Tồn kho 60 ngày</h2><div class="pchart"></div>`;
        const days = D.chart.buckets(D.ymd(new Date(Date.now() - 59 * 864e5)), D.today(), 'day');
        let base = sum(S.moves.filter(m => m.product_id === id && m.move_date.slice(0, 10) < days[0].k), 'qty');
        const series = days.map(d => { base += sum(mv.filter(m => m.move_date.slice(0, 10) === d.k), 'qty'); return { label: d.label, values: { q: Math.max(base, 0) } }; });
        D.chart.bars($('.pchart', el), { data: series, series: [{ key: 'q', label: 'Tồn cuối ngày', color: 'var(--series-1)' }], fmt: n => `${D.num(n)} ${p.unit}`, axisFmt: n => D.num(n), height: 180 });
      };
    }
    D.recordForm($('#rf', v), {
      crumbs: [['#/san-pham', 'Sản phẩm']], titleKey: 'name', titleLabel: 'Tên sản phẩm',
      record: p ? { ...p, kind: p.kind || 'hang_hoa' } : { unit: 'cái', price: 0, cost: 0, min_qty: 0, active: true, tracking: 'none', kind: 'hang_hoa' }, isNew, editable: mgr,
      avatar: `<button type="button" class="img-pick" id="pimg" ${mgr ? '' : 'disabled'} title="${mgr ? 'Đổi ảnh sản phẩm' : ''}">${D.thumb(p?.image, p?.name || '?', 64)}</button>`,
      actions: isNew ? '' : `${svc ? '' : `<a class="btn" href="#/kho/kiem-ke?sp=${id}">Kiểm kê</a>`}<a class="btn tint" href="#/mua-hang/moi?sp=${id}">Đặt mua thêm</a>${mgr ? '<button class="btn" id="delsp">Xoá</button>' : ''}`,
      summary,
      fields: [
        { key: 'kind', label: 'Loại', type: 'select', options: [['hang_hoa', 'Hàng hoá (có tồn kho)'], ['dich_vu', 'Dịch vụ (không tồn kho)']] },
        { key: 'sku', label: 'Mã sản phẩm', placeholder: 'SP011' }, { key: 'unit', label: 'Đơn vị tính' },
        { key: 'brand_id', label: 'Brand', type: 'select', num: true, options: [['', 'Chưa gắn brand'], ...S.brands.filter(b => b.active !== false || b.id === p?.brand_id).map(b => [b.id, b.name])] },
        { key: 'categ_id', label: 'Danh mục', type: 'select', num: true, options: [['', 'Chưa có danh mục'], ...D.categOptions()] },
        ...(Array.isArray(S.settings?.nhom_sp) ? [{ key: 'nhom_sp', label: 'Nhóm kế hoạch', type: 'select', options: [['', 'Chưa có nhóm'], ...[...new Set([...D.nhomSp().map(x => x.ten), p?.nhom_sp].filter(Boolean))].map(x => [x, x])] }] : []),
        { key: 'price', label: 'Giá bán', type: 'money' },
        ...(D.canSeeMargin() ? [{ key: 'cost', label: used ? 'Giá vốn (tự tính)' : 'Giá vốn', type: 'money' }] : []),
        { key: 'active', label: 'Trạng thái', type: 'check', checkLabel: 'Đang bán' },
        { type: 'sec', key: '_them', label: 'Tên trên toa, tồn kho, bảo hành', fold: true },
        { key: 'invoice_name', label: 'Tên trên toa', wide: true, placeholder: 'Tên in trên toa hàng, hoá đơn' },
        { key: 'min_qty', label: 'Tồn tối thiểu', type: 'qty', hideIf: r => r.kind === 'dich_vu' }, { key: 'tracking', label: 'Theo dõi', type: 'select', options: [['none', 'Không theo lô / số serial'], ['lot', 'Theo số lô / số serial']], hideIf: r => r.kind === 'dich_vu' },
        { key: 'warranty_months', label: 'Bảo hành (tháng)', type: 'qty', placeholder: '0 = không bảo hành', hideIf: r => r.kind === 'dich_vu' }
      ],
      ...(renderTab ? { tabKey: 'product', tabs: svc ? [['price', 'Lịch sử giá'], ['chat', 'Trao đổi']] : [['stock', 'Tồn kho'], ['moves', `Nhập xuất <span class="c">${S.moves.filter(m => m.product_id === id).length}</span>`], ['price', 'Lịch sử giá'], ['chat', 'Trao đổi']], renderTab } : {}),
      onSave: vals => D.attempt(async () => { const sv = await D.Store.saveRow('products', { id, ...vals, cost: vals.cost ?? p?.cost ?? 0, ...(newImg !== null ? { image: newImg } : {}) }); await D.refresh(true); return sv; }),
      afterSave: sv => (isNew ? D.go(`san-pham/${sv.id}`) : D.route())
    });
    // Ảnh sản phẩm: sản phẩm đã có thì lưu ngay, sản phẩm mới thì lưu cùng lúc bấm Lưu
    let newImg = null;
    const pi = $('#pimg', v);
    if (pi && mgr) pi.onclick = async () => {
      try {
        const raw = await D.pickImage(900); pi.disabled = true;
        const url = await D.saveImage('products', raw, 320);
        if (isNew) { newImg = url; pi.innerHTML = D.thumb(url, '', 64); return; }
        await D.Store.saveRow('products', { id, image: url }); await D.refresh(true); D.toast('Đã đổi ảnh', 'good'); pi.innerHTML = D.thumb(url, '', 64);
      } catch (e) { D.toast(e.message, 'bad'); } finally { pi.disabled = false; }
    };
    const ds = $('#delsp', v);
    if (ds) ds.onclick = async () => {
      if (!(await D.confirm(`Xoá ${p.name}?`, used ? 'Sản phẩm đã có nhập xuất: xoá sẽ mất luôn sổ kho của nó. Nên bỏ chọn "Đang bán" thay vì xoá.' : 'Chứng từ cũ vẫn giữ tên đã ghi.', 'Xoá'))) return;
      D.formGuard = null;
      if (await D.attempt(() => D.Store.deleteRow('products', id), 'Đã xoá')) { await D.refresh(true); D.go('san-pham'); }
    };
  }

  function editProduct(p, after, afterDelete) {
    const isNew = !p; p = p || { sku: '', name: '', unit: 'cái', price: 0, cost: 0, min_qty: 0, active: true };
    const used = !isNew && (S.moves.some(m => m.product_id === p.id));
    D.sheet({
      title: isNew ? 'Thêm sản phẩm' : 'Sửa sản phẩm',
      body: `<div class="form-grid">
        <label class="field"><span>Mã sản phẩm</span><input name="sku" value="${esc(p.sku)}" placeholder="SP011"></label>
        <label class="field"><span>Đơn vị tính</span><input name="unit" value="${esc(p.unit)}" placeholder="cái, hộp, kg..."></label>
        <label class="field wide"><span>Tên sản phẩm</span><input name="name" required value="${esc(p.name)}"></label>
        <label class="field"><span>Giá bán</span><input name="price" class="money" inputmode="numeric" value="${D.fmtMoneyInput(p.price)}" placeholder="0"></label>
        <label class="field gm"><span>Giá vốn${used ? ' (tự tính, chỉ sửa khi cần)' : ''}</span><input name="cost" class="money" inputmode="numeric" value="${D.fmtMoneyInput(p.cost)}" placeholder="0"></label>
        <label class="field"><span>Tồn tối thiểu (cảnh báo)</span><input name="min_qty" class="money qty" inputmode="decimal" value="${esc(String(p.min_qty).replace('.', ','))}"></label>
        <label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Đang bán</label>
        ${isNew ? '<p class="small wide" style="margin:0">Có sẵn hàng tồn? Sau khi lưu, lập "Phiếu nhập khác" lý do tồn đầu kỳ để đưa số lượng vào kho.</p>' : ''}</div>`,
      danger: !isNew ? { label: 'Xoá', run: async () => {
        if (!(await D.confirm(`Xoá ${p.name}?`, used ? 'Sản phẩm đã có nhập xuất: xoá sẽ mất luôn sổ kho của nó. Nên bỏ chọn "Đang bán" thay vì xoá.' : 'Chứng từ cũ vẫn giữ tên đã ghi.', 'Xoá'))) return false;
        const ok = await D.attempt(() => D.Store.deleteRow('products', p.id), 'Đã xoá');
        if (ok) { await D.refresh(true); afterDelete?.(); }
        return ok;
      } } : null,
      onOpen: form => D.moneyBlur(form),
      onSubmit: async form => {
        const row = { id: p.id, sku: form.sku.value.trim(), name: form.name.value.trim(), unit: form.unit.value.trim(), price: D.parseMoney(form.price.value), cost: D.parseMoney(form.cost.value), min_qty: D.parseQty(form.min_qty.value), active: form.active.checked };
        if (!row.name) { D.toast('Nhập tên sản phẩm', 'bad'); return false; }
        const saved = await D.attempt(() => D.Store.saveRow('products', row), isNew ? 'Đã thêm' : 'Đã lưu');
        if (!saved) return false;
        await D.refresh(true); after?.(saved);
        return true;
      }
    });
  }

  D.routes.kho = (v, [b, c, d], params) => {
    if (b === 'nhap-xuat') return moves(v, params);
    if (b === 'phan-tich') return D.stockAnalysis(v);
    if (b === 'chuyen-kho') return pickings(v, 'noi_bo', params);
    if (b === 'xuat-nhap-ton') return stockReport(v);
    if (b === 'ton-kho') return quantsView(v);
    if (b === 'vi-tri') return locationsView(v);
    if (b === 'phieu-nhap') return pickings(v, 'nhap', params);
    if (b === 'phieu-xuat') return pickings(v, 'xuat', params);
    if (b === 'phieu' && c === 'moi') return pickingDoc(v, null, params);
    if (b === 'phieu' && c && d === 'sua') return D.go('kho/phieu/' + c);
    if (b === 'phieu' && c) return pickingDoc(v, Number(c), params);
    if (b === 'kiem-ke' && c === 'moi') { counts(v); return countNew(v, params); }
    if (b === 'kiem-ke' && c) return countDetail(v, Number(c));
    if (b === 'kiem-ke') return counts(v);
    return overview(v);
  };
  D.routes['san-pham'] = (v, [b], params) => (b === 'brand' ? D.brandsPage(v) : b === 'danh-muc' ? D.categsPage(v) : b === 'thu-vien' ? D.go('san-pham') : b === 'moi' ? productDetail(v, null) : b ? productDetail(v, Number(b)) : products(v));
})();
