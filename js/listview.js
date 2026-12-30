// Danh sách kiểu Odoo dùng chung cho mọi trang:
// ô tìm nhiều tiêu chí (facet), Bộ lọc, Nhóm theo (có tổng phụ), dạng Danh sách / Pivot,
// tìm theo từng cột, bấm tiêu đề để sắp xếp, kéo thả đổi thứ tự cột, bật / tắt cột (nhớ theo từng trang), xuất Excel
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, num, norm } = D;

  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* bỏ qua */ } }
  };
  const txt = v => (v == null ? '' : typeof v === 'number' ? String(v) : String(v));
  const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''), 'vi', { numeric: true }));
  // Ô tìm theo cột: số hỗ trợ >, <, >=, <=, =
  const colMatch = (col, r, q) => {
    q = q.trim(); if (!q) return true;
    const v = col.get(r);
    const m = /^(>=|<=|>|<|=)\s*([\d.,]+)$/.exec(q);
    if (m && typeof v === 'number') {
      const n = Number(m[2].replace(/\./g, '').replace(',', '.'));
      return m[1] === '>' ? v > n : m[1] === '<' ? v < n : m[1] === '>=' ? v >= n : m[1] === '<=' ? v <= n : v === n;
    }
    return norm(col.text ? col.text(r) : txt(v)).includes(norm(q));
  };
  // Nhóm theo ngày
  D.dateGroups = (key, label, get) => [
    { key: key + ':thang', label: `${label}: Tháng`, get: r => { const d = get(r); return d ? `Tháng ${+d.slice(5, 7)}/${d.slice(0, 4)}` : 'Không có ngày'; }, sortKey: r => (get(r) || '').slice(0, 7), desc: true },
    { key: key + ':quy', label: `${label}: Quý`, get: r => { const d = get(r); return d ? `Quý ${Math.ceil(+d.slice(5, 7) / 3)}/${d.slice(0, 4)}` : 'Không có ngày'; }, sortKey: r => { const d = get(r) || ''; return d.slice(0, 4) + Math.ceil(+d.slice(5, 7) / 3); }, desc: true },
    { key: key + ':nam', label: `${label}: Năm`, get: r => (get(r) || '').slice(0, 4) || 'Không có ngày', desc: true },
    { key: key + ':ngay', label: `${label}: Ngày`, get: r => D.fmtDate((get(r) || '').slice(0, 10)) || 'Không có ngày', sortKey: r => (get(r) || '').slice(0, 10), desc: true }
  ];
  // Bộ lọc theo thời gian dùng chung. Bản 8.8: thêm hôm nay, tuần, quý, năm trước và 3 tháng cũ hơn ghi đích danh (vd "Tháng 9/2026")
  D.dateFilters = (get, group = 'Thời gian') => {
    const t = new Date(), y = t.getFullYear(), m = t.getMonth();
    const ym = (yy, mm) => D.ymd(new Date(yy, mm, 1)).slice(0, 7);
    const d = r => String(get(r) || '').slice(0, 10);
    const w0 = new Date(y, m, t.getDate() - ((t.getDay() + 6) % 7));
    const wk = off => { const a = new Date(w0); a.setDate(a.getDate() + off * 7); const z = new Date(a); z.setDate(z.getDate() + 6); return [D.ymd(a), D.ymd(z)]; };
    const qOf = mm => Math.floor(mm / 3);
    const inR = ([a, z]) => r => { const x = d(r); return !!x && x >= a && x <= z; };
    const older = [2, 3, 4].map(o => { const dd = new Date(y, m - o, 1); return { key: 'd:m-' + o, group, label: `Tháng ${dd.getMonth() + 1}/${dd.getFullYear()}`, fn: r => d(r).slice(0, 7) === ym(y, m - o) }; });
    return [
      { key: 'd:hom-nay', group, label: 'Hôm nay', fn: r => d(r) === D.today() },
      { key: 'd:tuan', group, label: 'Tuần này', fn: inR(wk(0)) },
      { key: 'd:tuan-truoc', group, label: 'Tuần trước', fn: inR(wk(-1)) },
      { key: 'd:thang', group, label: 'Tháng này', fn: r => d(r).slice(0, 7) === ym(y, m) },
      { key: 'd:thang-truoc', group, label: 'Tháng trước', fn: r => d(r).slice(0, 7) === ym(y, m - 1) },
      ...older,
      { key: 'd:quy', group, label: 'Quý này', fn: r => { const x = d(r); return !!x && +x.slice(0, 4) === y && qOf(+x.slice(5, 7) - 1) === qOf(m); } },
      { key: 'd:quy-truoc', group, label: 'Quý trước', fn: r => { const x = d(r); if (!x) return false; const pq = new Date(y, qOf(m) * 3 - 3, 1); return +x.slice(0, 4) === pq.getFullYear() && qOf(+x.slice(5, 7) - 1) === qOf(pq.getMonth()); } },
      { key: 'd:30', group, label: '30 ngày qua', fn: r => !!get(r) && D.daysSince(get(r)) < 30 },
      { key: 'd:nam', group, label: 'Năm nay', fn: r => d(r).slice(0, 4) === String(y) },
      { key: 'd:nam-truoc', group, label: 'Năm trước', fn: r => d(r).slice(0, 4) === String(y - 1) }
    ];
  };

  // ================= Form bản ghi dùng chung (xem và sửa trên cùng 1 trang, như Odoo) =================
  // cfg: crumbs [[href,label]], titleKey, titleLabel, fields [{key,label,type:'text'|'money'|'qty'|'date'|'select'|'check'|'textarea',options,wide,placeholder}],
  //      record, editable, isNew, actions (html), onSave(vals) => saved|false, onDelete(), avatar(html)
  // Chiều cao hàng tên (--bch) và hàng nút (--abh) để các hàng ghim xếp đúng dưới nhau
  D.doHangDau = host => {
    if (!window.ResizeObserver) return;
    [['.bc', '--bch'], ['.actbar', '--abh']].forEach(([sel, bien]) => {
      const e = $(sel, host); if (!e) return;
      const dat = () => { if (e.offsetHeight) host.style.setProperty(bien, e.offsetHeight + 'px'); };
      dat(); new ResizeObserver(dat).observe(e, { box: 'border-box' });
    });
  };
  D.recordForm = (host, cfg) => {
    const r = cfg.record || {};
    const dis = cfg.editable ? '' : 'disabled';
    const val = f => r[f.key] ?? (f.type === 'check' ? false : '');
    // Bản 9.3: nhóm phụ thu gọn (sec.fold). Mặc định đóng, nhớ lần mở gần nhất theo form; đóng thì đầu nhóm ghi đã điền mấy ô.
    const fkey = 'leandms-fold:' + (cfg.tabKey || cfg.crumbs?.[0]?.[0] || '') + ':';
    const membersOf = sec => { const i = cfg.fields.indexOf(sec), out = []; for (let j = i + 1; j < cfg.fields.length && cfg.fields[j].type !== 'sec'; j++) out.push(cfg.fields[j]); return out; };
    const filled = (f, v) => f.type !== 'check' && v != null && v !== '' && v !== 0 && !(Array.isArray(v) && !v.length) && !(f.type === 'select' && v === (f.options?.[0]?.[0] ?? ''));
    const foldOpen = sec => { try { return localStorage.getItem(fkey + sec.key) === '1'; } catch (_) { return false; } };
    const foldSum = (sec, o = r) => { const ms = membersOf(sec).filter(f => !(f.hideIf && f.hideIf(o))), n = ms.filter(f => filled(f, o[f.key])).length; return n ? `Đã điền ${n}/${ms.length}` : `${ms.length} ô, chưa điền`; };
    const input = f => {
      const v = val(f);
      // f.ro: trường chỉ xem (vd nhân viên xem người phụ trách khách nhưng không đổi được)
      const req = f.req ? 'required aria-required="true"' : '';
      // Bản 9.0: many2one / many2many dùng chung D.REL (m2o.js)
      if (f.type === 'm2o') return `<input type="hidden" name="${f.key}" value="${esc(v ?? '')}" ${dis || (f.ro ? 'disabled' : '')}><input class="m2o-txt" data-m2o="${f.key}" ${req} ${dis || (f.ro ? 'disabled' : '')} aria-label="${esc(f.label)}">`;
      if (f.type === 'm2m') return `<input type="hidden" name="${f.key}" value="${esc(JSON.stringify(Array.isArray(v) ? v : v ? [v] : []))}" ${dis || (f.ro ? 'disabled' : '')}><span class="m2m" data-m2m="${f.key}"></span>`;
      if (f.type === 'select') return `<select name="${f.key}" ${req} ${dis || (f.ro ? 'disabled' : '')}>${f.options.map(([k, t]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      if (f.type === 'check') return `<label class="check"><input type="checkbox" name="${f.key}" ${v ? 'checked' : ''} ${dis}> ${esc(f.checkLabel || '')}</label>`;
      if (f.type === 'textarea') return `<textarea name="${f.key}" rows="2" ${req} ${dis} placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
      if (f.type === 'money') return `<input name="${f.key}" class="money" inputmode="numeric" value="${D.fmtMoneyInput(v)}" placeholder="0" ${dis || (f.ro ? 'disabled' : '')}>`;
      if (f.type === 'qty') return `<input name="${f.key}" class="money qty" inputmode="decimal" value="${esc(String(v ?? '').replace('.', ','))}" ${dis}>`;
      // f.list: gợi ý chọn nhanh nhưng vẫn gõ tự do được (datalist)
      return `<input name="${f.key}" type="${f.type === 'date' ? 'date' : f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : 'text'}" ${f.type === 'int' ? 'inputmode="numeric"' : ''} value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.list ? `list="dl-${f.key}"` : ''} ${req} ${dis || (f.ro ? 'disabled' : '')}>${f.list ? `<datalist id="dl-${f.key}">${(typeof f.list === 'function' ? f.list() : f.list).map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
    };
    host.innerHTML = `<div class="bc">${cfg.crumbs.map(([h, t]) => `<a href="${h}">${esc(t)}</a><span>/</span>`).join('')}<b>${cfg.isNew ? 'Mới' : esc(r[cfg.titleKey])}</b>
        <span class="savebar" ${cfg.isNew ? '' : 'hidden'}><button type="button" class="btn sm primary" data-save>Lưu</button><button type="button" class="btn sm" data-discard>${cfg.isNew ? 'Huỷ bỏ' : 'Bỏ thay đổi'}</button><span class="small muted">${cfg.isNew ? 'Chưa lưu' : 'Có thay đổi chưa lưu'}</span></span></div>
      ${cfg.actions ? `<div class="actbar" style="margin-bottom:12px">${cfg.actions}</div>` : ''}
      ${cfg.tabs && !cfg.isNew ? '<div class="split">' : ''}
      <form class="card doc-sheet rec ${cfg.tabs && !cfg.isNew ? 'split-l' : ''} ${cfg.editable ? '' : 'ro'}" novalidate>
        <div class="rec-title${cfg.crumbs?.[0]?.[0] === '#/san-pham' ? ' rec-sp' : ''}">${cfg.avatar || ''}<textarea class="title-in" rows="1" name="${cfg.titleKey}" placeholder="${esc(cfg.titleLabel)} *" aria-label="${esc(cfg.titleLabel)} (bắt buộc)" required aria-required="true" ${dis}>${esc(r[cfg.titleKey] || '')}</textarea></div>
        ${!cfg.isNew && r.id && D.barcodeBlock ? D.barcodeBlock(cfg.tabKey || '', r.id, r.code || r.sku || '') : ''}
        ${cfg.summary || ''}
        <div class="fgrid">${(() => { let sec = null; return cfg.fields.map(f => {
          if (f.type === 'sec') {
            sec = f.fold ? f : null;
            if (!f.fold) return `<div class="fsec">${esc(f.label)}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</div>`;
            const open = foldOpen(f);
            return `<button type="button" class="fsec fold" data-fold="${f.key}" aria-expanded="${open}"><span class="fold-h"><span>${esc(f.label)}</span><small class="fold-sum">${esc(foldSum(f))}</small></span>${f.hint ? `<small class="fold-hint" ${open ? '' : 'hidden'}>${esc(f.hint)}</small>` : ''}</button>`;
          }
          const inF = sec ? `data-in="${sec.key}"` : '', shut = sec && !foldOpen(sec) ? ' folded' : '';
          return `<label class="frow ${f.wide ? 'wide' : ''}${shut}" data-fk="${f.key}" ${inF} ${f.hideIf && f.hideIf(r) ? 'hidden' : ''}><span>${esc(f.label)}${f.req ? '<i class="req" aria-hidden="true">*</i>' : ''}</span><span class="fval">${input(f)}</span></label>`;
        }).join(''); })()}</div>
      </form>
      ${cfg.tabs && !cfg.isNew ? `<div class="split-r"><nav class="ftabs" role="tablist">${cfg.tabs.map(([k, t]) => `<button type="button" data-tab="${k}">${t}</button>`).join('')}</nav>${cfg.tabs.map(([k]) => `<div class="card fpanel" data-panel="${k}" hidden></div>`).join('')}</div></div>` : ''}`;
    const form = $('form', host), bar = $('.savebar', host);
    let dirty = !!cfg.isNew;
    const mark = () => { if (!cfg.editable || dirty) return; dirty = true; bar.hidden = false; };
    form.addEventListener('input', mark); form.addEventListener('change', mark);
    if (cfg.editable) D.formUndo(form, { bar });
    // Thanh Thao tác dính trên đầu (điện thoại): hàng tab nằm ngay dưới, đo chiều cao thật vì nút có thể xuống 2 hàng
    D.doHangDau(host);
    form.addEventListener('input', e => { e.target.classList?.remove('invalid'); e.target.closest?.('.frow')?.classList.remove('invalid'); });
    const setFold = (k, open) => {
      const b = $(`[data-fold="${k}"]`, form); if (!b) return;
      b.setAttribute('aria-expanded', String(open));
      const h = $('.fold-hint', b); if (h) h.hidden = !open;
      $$(`[data-in="${k}"]`, form).forEach(el => el.classList.toggle('folded', !open));
      if (!open) { const sec = cfg.fields.find(f => f.key === k); $('.fold-sum', b).textContent = foldSum(sec, read()); }
      try { open ? localStorage.setItem(fkey + k, '1') : localStorage.removeItem(fkey + k); } catch (_) {}
    };
    $$('[data-fold]', form).forEach(b => b.onclick = () => setFold(b.dataset.fold, b.getAttribute('aria-expanded') !== 'true'));
    // Ô ẩn / hiện theo giá trị ô khác (vd sản phẩm dịch vụ thì ẩn tồn tối thiểu, theo lô)
    if (cfg.fields.some(f => f.hideIf)) form.addEventListener('change', () => { const o = read(); cfg.fields.filter(f => f.hideIf).forEach(f => { const el = $(`[data-fk="${f.key}"]`, form); if (el) el.hidden = !!f.hideIf(o); }); });
    D.moneyBlur(form);
    cfg.fields.filter(f => f.type === 'm2o').forEach(f => { const t = $(`[data-m2o="${f.key}"]`, form); if (t) D.m2oField(t, form[f.key], f); });
    cfg.fields.filter(f => f.type === 'm2m').forEach(f => { const b = $(`[data-m2m="${f.key}"]`, form); if (b) D.m2m(b, form[f.key], f); });
    cfg.bind?.(form);
    const read = () => {
      const o = { [cfg.titleKey]: form[cfg.titleKey].value.trim() };
      cfg.fields.forEach(f => {
        if (f.type === 'sec') return;
        const el = form[f.key];
        if (f.type === 'm2m') { try { o[f.key] = JSON.parse(el.value || '[]'); } catch (_) { o[f.key] = []; } return; }
        if (f.type === 'm2o') { const rel = D.relOf(f); o[f.key] = el.value === '' ? null : rel.byName ? el.value : Number(el.value) || el.value; return; }
        // Bản 1.1.12 (GY-1226-021): ô ngày để trống gửi null, gửi chuỗi rỗng thì máy chủ báo invalid input syntax for type date
        if (f.type === 'date') { o[f.key] = el.value || null; return; }
        o[f.key] = f.type === 'check' ? el.checked : f.type === 'money' ? D.parseMoney(el.value) : f.type === 'qty' ? D.parseQty(el.value) : f.num || f.type === 'int' ? (el.value ? Number(el.value) : null) : el.value.trim();
      });
      return o;
    };
    const save = async () => {
      const vals = read();
      if (!vals[cfg.titleKey]) { D.toast(`Nhập ${cfg.titleLabel.toLowerCase()}`, 'bad'); form[cfg.titleKey].classList.add('invalid'); form[cfg.titleKey].focus(); return false; }
      // Ô bắt buộc (f.req) còn trống: báo, tô đỏ, đưa con trỏ tới
      const miss = cfg.fields.find(f => f.req && f.type !== 'sec' && !(f.hideIf && f.hideIf(vals)) && (vals[f.key] == null || vals[f.key] === '' || (f.type === 'money' && !Number(vals[f.key])) || (Array.isArray(vals[f.key]) && !vals[f.key].length)));
      if (miss) { D.toast(`Nhập ${miss.label.toLowerCase()}`, 'bad'); const el = $(`[data-fk="${miss.key}"]`, form); if (el?.dataset.in) setFold(el.dataset.in, true); el?.classList.add('invalid'); ($('[data-m2o],input:not([type=hidden]),select,textarea', el) || el)?.focus(); return false; }
      const saved = await cfg.onSave(vals);
      if (saved) { dirty = false; D.formGuard = null; }
      return saved;
    };
    D.formGuard = { dirty: () => dirty && cfg.editable && !cfg.isNew, save };
    // GY_1226_847, 852: tên dài thì ô tự xuống dòng và cao theo chữ, chữ nhỏ bớt khi quá dài
    const ten = $('.title-in', host);
    if (ten) {
      const vua = () => {
        ten.style.removeProperty('font-size');
        const n = ten.value.length;
        if (n > 40) ten.style.setProperty('font-size', (n > 80 ? 16 : 19) + 'px', 'important');
        ten.style.height = 'auto';
        if (ten.scrollHeight) ten.style.height = ten.scrollHeight + 2 + 'px';
      };
      ten.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
      ten.addEventListener('input', () => { if (/[\r\n]/.test(ten.value)) ten.value = ten.value.replace(/[\r\n]+/g, ' '); vua(); });
      vua(); requestAnimationFrame(vua);
      window.addEventListener('resize', function lai() { if (!ten.isConnected) return window.removeEventListener('resize', lai); vua(); });
    }
    $('[data-save]', host).onclick = async e => { e.target.disabled = true; const s = await save(); e.target.disabled = false; if (s) { D.toast(cfg.isNew ? 'Đã tạo' : 'Đã lưu', 'good'); cfg.afterSave ? cfg.afterSave(s) : D.route(); } };
    $('[data-discard]', host).onclick = () => { dirty = false; D.formGuard = null; cfg.isNew ? history.back() : D.route(); };
    if (cfg.isNew) setTimeout(() => form[cfg.titleKey].focus(), 30);
    // Tab bên phải: nội dung vẽ khi mở tab
    const panel = k => $(`[data-panel="${k}"]`, host);
    const showTab = k => {
      if (!cfg.tabs) return;
      if (!cfg.tabs.some(t => t[0] === k)) k = cfg.tabs[0][0];
      const st = D.filter('rtab-' + cfg.tabKey, { t: k }); st.t = k;
      $$('.ftabs button', host).forEach(b => { b.setAttribute('aria-selected', String(b.dataset.tab === k)); if (b.dataset.tab === k) D.tabIntoView(b); });
      $$('.fpanel', host).forEach(p => { p.hidden = p.dataset.panel !== k; });
      cfg.renderTab?.(k, panel(k));
    };
    if (cfg.tabs && !cfg.isNew) { $$('.ftabs button', host).forEach(b => { b.onclick = () => showTab(b.dataset.tab); }); showTab(D.filter('rtab-' + cfg.tabKey, { t: cfg.tabs[0][0] }).t); }
    return { form, save, isDirty: () => dirty, panel };
  };

  // Chạy 1 thao tác cho nhiều dòng: lần lượt từng dòng, gom lỗi, báo kết quả
  D.bulkRun = async (rows, fn, okMsg = 'Đã xong') => {
    let ok = 0; const errs = [];
    for (const r of rows) { try { await fn(r); ok += 1; } catch (e) { errs.push((r.code || r.name || r.summary || '') + ': ' + D.Store.viErr(e)); } }
    if (ok) D.toast(okMsg + ': ' + ok + ' dòng' + (errs.length ? ', ' + errs.length + ' dòng lỗi' : ''), errs.length ? 'bad' : 'good');
    if (errs.length) { console.warn(errs); if (!ok) D.toast(errs[0], 'bad'); else setTimeout(() => D.toast(errs[0], 'bad'), 400); }
  };
  // Bản 1.1.3: breadcrumb nối tiếp như Odoo. Đang ở 1 bản ghi mà mở bản ghi của màn khác (khách -> bảng giá, khách -> đơn)
  // thì breadcrumb thành "Khách hàng / Tên khách / Bảng giá X"; bấm mục nào thì về đúng chỗ đó.
  // Vào từ menu hoặc danh sách thì bắt đầu lại. Lưu bản mới, xem bản trước/sau, đổi tab cùng bản ghi thì giữ đường đi.
  const TRK = 'leandms-trail';
  let trail = { at: '', items: [] };
  try { trail = JSON.parse(sessionStorage.getItem(TRK) || 'null') || trail; } catch (_) { /* giữ mặc định */ }
  const saveTrail = () => { try { sessionStorage.setItem(TRK, JSON.stringify(trail)); } catch (_) { /* bỏ qua */ } };
  const pathOf = raw => '#/' + String(raw || '').replace(/^#?\/?/, '').split('?')[0].replace(/\/$/, '');
  const baseOf = h => h.replace(/\/[^/]*$/, '');
  D.trailStep = (prevRaw, raw) => {
    const np = pathOf(raw), pp = prevRaw == null ? null : pathOf(prevRaw);
    if (pp === null) { if (trail.at !== np) trail.items = []; }
    else if (pp !== np) {
      const j = trail.items.findIndex(x => pathOf(x.h) === np);
      const bc = $('#view .bc');
      if (j >= 0) trail.items = trail.items.slice(0, j);
      else if (!bc) trail.items = [];
      else if (baseOf(pp) !== baseOf(np)) {
        const links = $$(':scope > a', bc).map(a => ({ h: a.getAttribute('href'), t: a.textContent.trim() }));
        const title = $(':scope > b', bc)?.textContent.trim();
        trail.items = title && title !== 'Mới' ? [...links, { h: '#/' + String(prevRaw).replace(/^#?\/?/, ''), t: title }] : links;
      }
    }
    trail.at = np; saveTrail();
  };
  D.trailApply = final => {
    const bc = $('#view .bc');
    if (!bc) { if (final && trail.items.length) { trail.items = []; saveTrail(); } return; }
    if (!trail.items.length || bc.dataset.trail || trail.at !== pathOf(location.hash)) return;
    $$(':scope > a', bc).forEach(a => { const s = a.nextElementSibling; if (s && s.tagName === 'SPAN' && !s.className) s.remove(); a.remove(); });
    bc.insertAdjacentHTML('afterbegin', trail.items.map(x => `<a href="${esc(x.h)}" title="${esc(x.t)}"><span class="bc-t">${esc(x.t)}</span></a><span>/</span>`).join(''));
    bc.dataset.trail = '1';
  };
  D.recPager = () => {
    D.trailApply?.();
    let p = null;
    try { p = JSON.parse(sessionStorage.getItem('leandms-pager') || 'null'); } catch (_) { p = null; }
    const view = $('#view');
    // Form tự vẽ lại (lưu, đổi trạng thái) thì gắn lại nút ngay, không cần chờ debounce hay quét subtree
    if (view && !view._pgObs) { view._pgObs = new MutationObserver(() => D.recPager()); view._pgObs.observe(view, { childList: true }); }
    const bc = $('#view .bc');
    if (!p || !bc || $('.rec-pg', bc)) return;
    const i = p.hrefs.indexOf(location.hash), n = p.hrefs.length;
    if (i < 0 || n < 2) return;
    bc.insertAdjacentHTML('beforeend', `<span class="rec-pg" role="group" aria-label="Xem bản ghi khác"><span class="small">${num(i + 1)} / ${num(n)}</span><button type="button" class="icon-btn" data-pg="-1" aria-label="Bản ghi trước" title="Bản ghi trước (Alt + ←)">‹</button><button type="button" class="icon-btn" data-pg="1" aria-label="Bản ghi sau" title="Bản ghi sau (Alt + →)">›</button></span>`);
    $$('[data-pg]', bc).forEach(b => { b.onclick = () => { location.hash = p.hrefs[(i + Number(b.dataset.pg) + n) % n]; }; });
  };
  // Bản 8.9: điện thoại gom nút phụ của thanh thao tác vào 1 nút "Thao tác" xổ xuống (giữ nút chính, nút tô màu, nút vòng đời)
  const phoneQ = window.matchMedia('(max-width:640px)');
  let actOpen = null;
  const closeActs = () => { if (!actOpen) return; actOpen.menu.hidden = true; actOpen.btn.setAttribute('aria-expanded', 'false'); actOpen = null; };
  D.compactActs = (root = document) => {
    if (!phoneQ.matches) return;
    $$('.actbar', root).forEach(bar => {
      if (bar.dataset.compact || bar.closest('.act-menu')) return;
      const items = [...bar.children].filter(el => el.matches('a.btn,button.btn') && !el.hidden);
      const extra = items.filter(el => !el.matches('.primary,.tint,.life-btn,[data-act-stay]'));
      if (items.length < 3 || extra.length < 2) return;
      bar.dataset.compact = '1';
      const wrap = document.createElement('div'); wrap.className = 'act-more';
      wrap.innerHTML = `<button type="button" class="btn" aria-haspopup="menu" aria-expanded="false">Thao tác <span aria-hidden="true">▾</span></button><div class="act-menu glass-solid" role="menu" hidden></div>`;
      const btn = wrap.firstElementChild, menu = wrap.lastElementChild;
      extra.forEach(el => { el.setAttribute('role', 'menuitem'); menu.append(el); });
      bar.append(wrap);
      btn.onclick = e => { e.stopPropagation(); const open = menu.hidden; closeActs(); if (open) { const lft = btn.getBoundingClientRect().left < window.innerWidth / 2; menu.style.left = lft ? '0' : 'auto'; menu.style.right = lft ? 'auto' : '0'; menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); actOpen = { menu, btn }; } };
      menu.addEventListener('click', () => setTimeout(closeActs, 0));
    });
  };
  document.addEventListener('click', e => { if (actOpen && !e.target.closest('.act-more')) closeActs(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeActs(); });
  // Bản 9.0: màn hẹp (trang chi tiết xếp 1 cột): thanh tab lên đầu trang, tab đầu "Thông tin" là phần form, để đổi tab không phải cuộn qua hết form
  D.phoneTabs = root => {
    if (!matchMedia('(max-width:1000px)').matches) return;
    $$('.split', root).forEach(sp => {
      if (sp._ph) return;
      const l = $(':scope > .split-l', sp), r = $(':scope > .split-r', sp), nav = r && $('.ftabs', r);
      if (!l || !nav || !$('button', nav)) return;
      sp._ph = true; sp.classList.add('ph', 'ph-info');
      const info = document.createElement('button');
      info.type = 'button'; info.className = 'ph-info-btn'; info.textContent = 'Thông tin'; info.setAttribute('aria-selected', 'true');
      nav.prepend(info); sp.insertBefore(nav, l);
      $$('button:not(.ph-info-btn)', nav).forEach(b => b.setAttribute('aria-selected', 'false'));
      info.onclick = () => { sp.classList.add('ph-info'); $$('button', nav).forEach(b => b.setAttribute('aria-selected', String(b === info))); D.tabIntoView?.(info); window.scrollTo({ top: 0 }); };
      // GY_1226_1054: cảnh báo của đơn nằm dưới hàng tab, để tên đơn, nút và tab liền nhau thành một khối đứng yên
      const canh = []; for (let e = sp.previousElementSibling; e && e.matches('.banner,.order-warnings,p.small'); e = e.previousElementSibling) canh.push(e);
      canh.forEach(e => nav.after(e));
      nav.addEventListener('click', e => { const b = e.target.closest('button:not(.ph-info-btn)'); if (!b) return; sp.classList.remove('ph-info'); info.setAttribute('aria-selected', 'false'); b.setAttribute('aria-selected', 'true'); }, true);
    });
  };
  const watchActs = () => { const v = document.getElementById('view'); if (!v || v._actObs) return; v._actObs = new MutationObserver(D.debounce(() => { D.compactActs(v); D.phoneTabs(v); }, 30)); v._actObs.observe(v, { childList: true, subtree: true }); D.compactActs(v); D.phoneTabs(v); };
  // #view có thể chưa có lúc nạp file: thử lại khi nạp xong trang và mỗi lần đổi màn
  watchActs(); window.addEventListener('load', watchActs); window.addEventListener('hashchange', watchActs);
  document.addEventListener('keydown', e => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || /input|textarea|select/i.test(e.target.tagName)) return;
    const b = $(`#view .rec-pg [data-pg="${e.key === 'ArrowLeft' ? -1 : 1}"]`);
    if (b) { e.preventDefault(); b.click(); }
  });
  D.listView = (host, cfg) => {
    const cols = cfg.columns.filter(c => !c.hidden);
    // Bản 9.1: ô tìm mặc định tìm trên mọi trường (lựa chọn "Tất cả" đứng đầu, Enter là dùng nó)
    if (cfg.searchFields?.length && cfg.searchFields[0].key !== '_all') {
      const sfs = cfg.searchFields.slice();
      const colVal = (c, r) => { try { return c.get ? c.get(r) : ''; } catch { return ''; } };
      cfg.searchFields = [{ key: '_all', label: 'Tất cả', get: r => [...sfs.flatMap(f => [].concat(f.get(r))), ...cols.map(c => colVal(c, r))].filter(x => x != null && x !== '').map(String) }, ...sfs];
    }
    // Bản 9.1: lọc theo từng nhân viên (cfg.staff = { of: bản ghi -> id nhân viên, group: tên nhóm lọc })
    if (cfg.staff && !cfg._staffDone) {
      cfg._staffDone = true;
      const ids = new Set(cfg.rows().map(r => cfg.staff.of(r)).filter(Boolean));
      const people = D.S.profiles.filter(p => ids.has(p.id)).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), 'vi'));
      if (people.length > 1 || (people.length === 1 && people[0].id !== D.S.me?.id)) cfg.filters = [...(cfg.filters || []), ...people.map(p => ({ key: 'nv:' + p.id, group: cfg.staff.group || 'Nhân viên', label: p.full_name, fn: r => cfg.staff.of(r) === p.id }))];
    }
    const st = D.filter('lv-' + cfg.key, { view: 'list', facets: [], filters: [...(cfg.defaultFilters || [])], groups: [...(cfg.defaultGroups || [])], sort: cfg.defaultSort || null, colq: {}, open: {}, off: 0, limit: 80, pv: null });
    // Bản 8.8: hàng ô tìm theo từng cột nằm ngay dưới tiêu đề cột, bật sẵn trên máy tính (như AMIS CRM); tắt trong menu ⚙
    st.colqOn ??= !window.matchMedia('(max-width:640px)').matches;
    cfg.init?.(st);
    const prefKey = 'dolthai-lv-' + (D.S.me?.id || '') + '-' + cfg.key;
    const defPrefs = () => ({ order: cols.map(c => c.key), hidden: cols.filter(c => c.optional === 'hide').map(c => c.key) });
    let prefs = ls.get(prefKey) || defPrefs();
    cols.forEach(c => { if (!prefs.order.includes(c.key)) prefs.order.push(c.key); });
    const visCols = () => prefs.order.map(k => cols.find(c => c.key === k)).filter(c => c && !prefs.hidden.includes(c.key));
    const savePrefs = () => ls.set(prefKey, prefs);
    const filterByKey = k => cfg.filters?.find(f => f.key === k);
    const groupByKey = k => cfg.groupBys?.find(g => g.key === k);
    // Chỉ số: cột cộng dồn (sum) hoặc cột tính gộp (agg: bình quân, thấp nhất, cao nhất... tính lại trên từng nhóm dòng)
    const measures = [{ key: '__count', label: 'Số dòng', get: () => 1, fmt: num }, ...cols.filter(c => c.sum || c.agg).map(c => ({ key: c.key, label: c.label, get: c.get, agg: c.agg, fmt: c.fmt || D.money }))];
    const mval = (me, rs) => (me.agg ? (rs.length ? me.agg(rs) : 0) : D.sum(rs, r => Number(me.get(r)) || 0));
    if (!st.pv) st.pv = { m: cfg.pivotMeasure || measures[1]?.key || '__count' };
    if (!st.pv.rows) st.pv.rows = [st.pv.row || cfg.pivotRow || cfg.groupBys?.[0]?.key].filter(Boolean);
    if (!st.pv.cols) st.pv.cols = [st.pv.col || cfg.pivotCol || ''].filter(Boolean);
    if (!st.pv.closed) st.pv.closed = {};
    if (!st.gv) st.gv = { x: cfg.graphX || cfg.pivotRow || cfg.groupBys?.[0]?.key, s: cfg.graphS || '', m: cfg.graphMeasure || cfg.pivotMeasure || measures[1]?.key || '__count', type: cfg.graphType || 'bar' };
    if (cfg.defaultView && st._dv !== cfg.defaultView) { st.view = cfg.defaultView; st._dv = cfg.defaultView; }

    // ---------- Lọc ----------
    const apply = () => {
      let rows = cfg.rows();
      const byGroup = {};
      st.filters.forEach(k => { const f = filterByKey(k); if (f) (byGroup[f.group || k] ||= []).push(f); });
      Object.values(byGroup).forEach(fs => { rows = rows.filter(r => fs.some(f => f.fn(r))); });
      st.facets.forEach(fc => { const sf = cfg.searchFields.find(x => x.key === fc.field); if (sf) rows = rows.filter(r => fc.values.some(q => D.match(q, ...[].concat(sf.get(r))))); });
      visCols().forEach(c => { const q = st.colq[c.key]; if (q) rows = rows.filter(r => colMatch(c, r, q)); });
      if (st.sort) { const c = cols.find(x => x.key === st.sort.key); if (c) rows = rows.slice().sort((a, b) => cmp(c.get(a), c.get(b)) * (st.sort.dir === 'desc' ? -1 : 1)); }
      else if (cfg.defaultOrder) rows = rows.slice().sort(cfg.defaultOrder);
      return rows;
    };

    // ---------- Khung kiểu Odoo ----------
    // Tiêu đề trang (h1 + dòng giải thích) gom vào thanh điều khiển; điều khiển phụ (vd chọn ngày) chuyển xuống dưới
    const ph = host.previousElementSibling?.classList.contains('page-head') ? host.previousElementSibling : null;
    let title = cfg.title || '', hint = '', extra = null;
    if (ph) { title = $('h1', ph)?.textContent || title; hint = $('.sub', ph)?.innerHTML || ''; extra = $('.acts', ph); ph.remove(); }
    const IC = {
      list: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5h10M7 10h10M7 15h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="3.5" cy="5" r="1.3" fill="currentColor"/><circle cx="3.5" cy="10" r="1.3" fill="currentColor"/><circle cx="3.5" cy="15" r="1.3" fill="currentColor"/></svg>',
      graph: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="4" y="9" width="3" height="6" rx="1" fill="currentColor"/><rect x="8.5" y="4" width="3" height="11" rx="1" fill="currentColor"/><rect x="13" y="11" width="3" height="4" rx="1" fill="currentColor"/></svg>',
      kanban: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3" width="6.5" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="11" y="3" width="6.5" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="2.5" y="11" width="6.5" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="11" y="11" width="6.5" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
      pivot: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 7.5h15M7.5 2.5v15M12.5 7.5v10M7.5 12.5h10" stroke="currentColor" stroke-width="1.4"/></svg>',
      gear: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.6 2.5h2.8l.4 2 1.5.9 1.9-.7 1.4 2.4-1.5 1.4v1.8l1.5 1.4-1.4 2.4-1.9-.7-1.5.9-.4 2H8.6l-.4-2-1.5-.9-1.9.7-1.4-2.4 1.5-1.4V9.1L3.4 7.7l1.4-2.4 1.9.7 1.5-.9z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10" cy="10" r="2.4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
      filter: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14l-5.5 6.5V16l-3 1.5v-7z" fill="currentColor"/></svg>',
      group: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 17.5 6 10 9.5 2.5 6z" fill="currentColor"/><path d="M2.5 10 10 13.5 17.5 10M2.5 14 10 17.5 17.5 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
      star: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.2l2.4 5 5.4.6-4 3.7 1.1 5.4L10 14.2 5.1 16.9l1.1-5.4-4-3.7 5.4-.6z" fill="currentColor"/></svg>',
      info: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="6.3" r="1.1" fill="currentColor"/></svg>'
    };
    host.innerHTML = `<div class="lv${cfg.thanhLoc ? ' co-loc' : ''}">
      ${cfg.thanhLoc ? '<div class="lv-loc"></div>' : ''}<div class="cp">
        <div class="cp-l">${cfg.actions ? `<span class="cp-acts">${cfg.actions}</span>` : ''}
          ${title && !cfg.hideTitle ? `<span class="cp-title">${esc(title)}</span>` : ''}
          ${hint ? `<button type="button" class="cp-ic cp-info" aria-label="Giải thích" title="Giải thích" aria-expanded="false">${IC.info}</button>` : ''}
          <span class="cp-gear-w"><button type="button" class="cp-ic cp-gear" aria-label="Thao tác" title="Thao tác">${IC.gear}</button>
            <div class="cp-gmenu" hidden><button type="button" data-xls>Xuất Excel</button><button type="button" data-colq>${st.colqOn ? 'Ẩn ô tìm theo cột' : 'Tìm theo từng cột'}</button><button type="button" data-colreset>Đặt lại cột mặc định</button></div></span>
        </div>
        <div class="sbox">
          <div class="sfield">${D.icon('search', 'sic')}<div class="facets"></div><input class="sq" type="search" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Tìm..." aria-label="Tìm kiếm" autocomplete="off"><button type="button" class="sdrop" aria-label="Bộ lọc, nhóm và yêu thích" aria-expanded="false">${D.icon('down')}</button></div>
          <div class="sugg" hidden></div>
          <div class="spanel" hidden role="group" aria-label="Bộ lọc, nhóm và yêu thích"></div>
          <div class="sp-dim" aria-hidden="true"></div>
        </div>
        <div class="cp-r"><div class="cp-tot small" aria-live="polite"></div><div class="pager"></div>
          <div class="vsw" role="group" aria-label="Kiểu xem">${[...(cfg.card ? [['kanban', 'Thẻ', IC.kanban]] : []), ['list', 'Danh sách', IC.list], ['pivot', 'Pivot', IC.pivot], ['graph', 'Biểu đồ', IC.graph]].map(([k, t, ic]) => `<button type="button" data-v="${k}" aria-pressed="${st.view === k}" title="${t}" aria-label="${t}">${ic}</button>`).join('')}</div></div>
      </div>
      ${hint ? `<p class="cp-hint small" hidden>${hint}</p>` : ''}
      <div class="cp-sub"><div class="cp-extra"></div><div class="cp-sel"></div><div class="cp-grp"></div><div class="cp-meta small"></div></div>
      <div class="colmenu" hidden></div>
      ${cfg.above ? `<div class="lv-above">${cfg.above}</div>` : ''}
      <div class="lv-body"></div></div>`;
    if (extra) $('.cp-extra', host).append(...extra.childNodes);
    const info = $('.cp-info', host);
    if (info) info.onclick = () => { const h = $('.cp-hint', host); h.hidden = !h.hidden; info.setAttribute('aria-expanded', String(!h.hidden)); };
    const gm = $('.cp-gmenu', host);
    // menu bánh răng: sát mép phải màn thì mở sang trái để không bị cắt
    $('.cp-gear', host).onclick = e => { e.stopPropagation(); gm.hidden = !gm.hidden; if (!gm.hidden) { gm.classList.remove('flip'); if (gm.getBoundingClientRect().right > innerWidth - 8) gm.classList.add('flip'); } };
    gm.addEventListener('click', () => { gm.hidden = true; });
    $('[data-colreset]', host).onclick = () => { prefs = defPrefs(); savePrefs(); render(); };
    // Hàng ô tìm theo từng cột: bật sẵn trên máy tính, tắt / bật trong menu ⚙ (đang có điều kiện lọc theo cột thì luôn hiện)
    $('[data-colq]', host).onclick = e => { st.colqOn = !st.colqOn; if (!st.colqOn) st.colq = {}; e.currentTarget.textContent = st.colqOn ? 'Ẩn ô tìm theo cột' : 'Tìm theo từng cột'; render(); };
    // Điện thoại: danh sách dạng thẻ; xoay máy / đổi cỡ cửa sổ qua ngưỡng thì vẽ lại
    const mq = window.matchMedia('(max-width:640px)');
    const onMq = () => { if (!host.isConnected) { mq.removeEventListener?.('change', onMq); return; } render(); };
    mq.addEventListener?.('change', onMq);
    const sq = $('.sq', host), sugg = $('.sugg', host), panel = $('.spanel', host);

    // GY_1226_1123: báo cáo có một dòng nói đang xem kỳ nào, lọc gì; mỗi nhóm lọc chọn một mục
    const veThanhLoc = () => {
      const box = $('.lv-loc', host); if (!box) return;
      if (phoneQ.matches && box.nextElementSibling?.matches('.cp')) $('.cp-l', host).after(box);
      const ten = [...new Set((cfg.filters || []).map(f => f.group || 'Khác'))].sort((a, b) => (b === 'Thời gian') - (a === 'Thời gian'));
      const chon = Object.fromEntries(ten.map((g, i) => ['g' + i, st.filters.find(k => (filterByKey(k)?.group || 'Khác') === g) || '']));
      D.boLoc(box, { tieuDe: 'Lọc báo cáo', phu: `${num(lastRows.length)} dòng`, chon,
        nhom: ten.map((g, i) => { const l = cfg.filters.filter(f => (f.group || 'Khác') === g); return { k: 'g' + i, ten: g, dai: l.length > 14, an: g !== 'Thời gian' && !chon['g' + i], ds: [['', g === 'Thời gian' ? 'Mọi thời gian' : 'Tất cả'], ...l.map(f => [f.key, f.label])] }; }),
        xong: c => { st.filters = Object.values(c).filter(Boolean); st.off = 0; render(); } });
    };
    const renderFacets = () => {
      const chips = [];
      const byGroup = {};
      st.filters.forEach(k => { const f = filterByKey(k); if (f) (byGroup[f.group || k] ||= []).push(f); });
      Object.entries(byGroup).forEach(([g, fs]) => chips.push(`<span class="facet f-filter" data-rm="f:${esc(g)}"><i>${D.icon('down')}</i>${fs.map(f => esc(f.label)).join(' <em>hoặc</em> ')}<button type="button" aria-label="Bỏ">×</button></span>`));
      if (st.groups.length) chips.push(`<span class="facet f-group" data-rm="g"><i>≡</i>${st.groups.map(k => esc(groupByKey(k)?.label || k)).join(' › ')}<button type="button" aria-label="Bỏ">×</button></span>`);
      st.facets.forEach((fc, i) => chips.push(`<span class="facet" data-rm="s:${i}"><b>${esc(cfg.searchFields.find(x => x.key === fc.field)?.label || fc.field)}</b>${fc.values.map(esc).join(' <em>hoặc</em> ')}<button type="button" aria-label="Bỏ">×</button></span>`));
      $('.facets', host).innerHTML = chips.join('');
      // GY_1226_1036: thẻ lọc co chữ cho vừa một hàng, nhỏ nhất 11px; vẫn không vừa thì mới xuống hàng
      const oTim = $('.sfield', host);
      if (oTim && window.matchMedia('(max-width:899px)').matches) requestAnimationFrame(() => {
        oTim.classList.toggle('mot-hang', !!chips.length); oTim.style.removeProperty('--co');
        if (!chips.length) return;
        for (let c = 13; c >= 11 && oTim.scrollWidth > oTim.clientWidth + 1; c--) oTim.style.setProperty('--co', c + 'px');
        if (oTim.scrollWidth > oTim.clientWidth + 1) oTim.classList.remove('mot-hang');
      });
      $$('.facet button', host).forEach(b => { b.onclick = e => {
        e.stopPropagation();
        const k = b.parentElement.dataset.rm;
        if (k === 'g') st.groups = [];
        else if (k.startsWith('s:')) st.facets.splice(+k.slice(2), 1);
        else { const g = k.slice(2); st.filters = st.filters.filter(x => (filterByKey(x)?.group || x) !== g); }
        st.off = 0; render();
      }; });
    };
    const favKey = 'dolthai-fav-' + (D.S.me?.id || '') + '-' + cfg.key;
    const favs = () => ls.get(favKey) || [];
    // Bản 9.1: điện thoại (≤ 700px) mở bảng lọc thành khay trượt từ dưới lên, mỗi nhóm thu gọn được
    const sheetQ = window.matchMedia('(max-width:700px)');
    let spOpen = null;
    const renderPanel = () => {
      const groups = [...new Set((cfg.filters || []).map(f => f.group || ''))];
      const fv = favs();
      const sheet = sheetQ.matches;
      const fItems = g => (cfg.filters || []).filter(f => (f.group || '') === g).map(f => `<button type="button" class="sp-item ${st.filters.includes(f.key) ? 'on' : ''}" data-f="${esc(f.key)}" aria-pressed="${st.filters.includes(f.key)}">${esc(f.label)}</button>`).join('');
      const gItems = (cfg.groupBys || []).map(g => `<button type="button" class="sp-item ${st.groups.includes(g.key) ? 'on' : ''}" data-g="${esc(g.key)}" aria-pressed="${st.groups.includes(g.key)}">${esc(g.label)}${st.groups.includes(g.key) ? ` <small>(${st.groups.indexOf(g.key) + 1})</small>` : ''}</button>`).join('') || '<p class="small sp-empty">Không có</p>';
      const sBody = `${(cfg.presets || []).length ? `<p class="small sp-empty">Báo cáo có sẵn</p>${cfg.presets.map((x, i) => `<button type="button" class="sp-item" data-preset="${i}">${esc(x.label)}</button>`).join('')}<hr>` : ''}
          ${fv.map((x, i) => `<div class="sp-fav"><button type="button" class="sp-item" data-fav="${i}">${esc(x.name)}</button><button type="button" class="sp-x" data-favdel="${i}" aria-label="Xoá ${esc(x.name)}">×</button></div>`).join('')}
          ${fv.length ? '<hr>' : ''}
          <details class="sp-save"><summary class="sp-item">Lưu tìm kiếm hiện tại</summary>
            <div class="sp-save-b"><input class="sp-name" placeholder="Tên" aria-label="Tên tìm kiếm" value="${esc(title)}"><button type="button" class="btn sm primary" data-favsave>Lưu</button></div></details>`;
      const keepTop = ($('.sp-body', panel) || panel).scrollTop;
      if (sheet) {
        if (!spOpen) { const first = groups.includes('Trạng thái') ? 'Trạng thái' : groups[0]; spOpen = first == null ? {} : { ['f:' + first]: true }; }
        const gLabel = g => g || (groups.length > 1 ? 'Khác' : 'Bộ lọc');
        const nOn = g => (cfg.filters || []).filter(f => (f.group || '') === g && st.filters.includes(f.key)).length;
        const sec = (id, label, body, n, cls = '') => `<details class="sp-sec ${cls}" data-sec="${esc(id)}" ${spOpen[id] ? 'open' : ''}><summary><span class="sp-sl">${label}</span>${n ? `<b class="sp-n" aria-label="${n} đang chọn">${n}</b>` : ''}<span class="sp-car" aria-hidden="true">›</span></summary><div class="sp-secb">${body}</div></details>`;
        const nAll = st.filters.length + st.groups.length;
        panel.innerHTML = `<div class="sp-head"><b class="sp-ttl">Lọc và nhóm</b><button type="button" class="sp-close" data-spclose aria-label="Đóng bảng lọc">Đóng</button></div>
          <div class="sp-body">
            ${groups.length && (cfg.filters || []).length ? `<p class="sp-cap sp-f">${IC.filter} Bộ lọc</p>${groups.map(g => sec('f:' + g, esc(gLabel(g)), fItems(g), nOn(g))).join('')}` : ''}
            ${sec('g', `${IC.group} Nhóm theo`, gItems + '<p class="small sp-empty">Chọn nhiều mục để nhóm nhiều cấp.</p>', st.groups.length, 'sp-g')}
            ${sec('s', `${IC.star} Yêu thích`, sBody, 0, 'sp-s')}
          </div>
          <div class="sp-foot"><button type="button" class="btn" data-spclear ${nAll ? '' : 'disabled'}>Bỏ chọn${nAll ? ` (${nAll})` : ''}</button><button type="button" class="btn primary" data-spclose>Áp dụng</button></div>`;
        $$('.sp-sec', panel).forEach(d => d.addEventListener('toggle', () => { spOpen[d.dataset.sec] = d.open; }));
        $$('[data-spclose]', panel).forEach(b => { b.onclick = e => { e.stopPropagation(); togglePanel(false); $('.sdrop', host).focus(); }; });
        $('[data-spclear]', panel).onclick = () => { st.filters = []; st.groups = []; st.open = {}; st.off = 0; render(); renderPanel(); };
      } else {
        panel.innerHTML = `<div class="sp-col sp-f"><h4>${IC.filter} Bộ lọc</h4>${groups.map(fItems).join('<hr>') || '<p class="small sp-empty">Không có bộ lọc</p>'}</div>
        <div class="sp-col sp-g"><h4>${IC.group} Nhóm theo</h4>${gItems}
          <p class="small sp-empty">Chọn nhiều mục để nhóm nhiều cấp.</p></div>
        <div class="sp-col sp-s"><h4>${IC.star} Yêu thích</h4>
          ${sBody}</div>`;
      }
      ($('.sp-body', panel) || panel).scrollTop = keepTop;
      $$('[data-f]', panel).forEach(b => { b.onclick = () => { const k = b.dataset.f; st.filters = st.filters.includes(k) ? st.filters.filter(x => x !== k) : [...st.filters, k]; st.off = 0; render(); renderPanel(); }; });
      $$('[data-g]', panel).forEach(b => { b.onclick = () => { const k = b.dataset.g; st.groups = st.groups.includes(k) ? st.groups.filter(x => x !== k) : [...st.groups, k]; st.open = {}; render(); renderPanel(); }; });
      $$('[data-fav]', panel).forEach(b => { b.onclick = () => { const x = favs()[+b.dataset.fav]; if (!x) return; st.filters = [...x.filters]; st.groups = [...x.groups]; st.facets = JSON.parse(JSON.stringify(x.facets)); if (x.view) st.view = x.view; if (x.pv) st.pv = { ...st.pv, ...x.pv, closed: {} }; if (x.gv) st.gv = { ...st.gv, ...x.gv }; $$('.vsw button', host).forEach(y => y.setAttribute('aria-pressed', String(y.dataset.v === st.view))); st.off = 0; st.open = {}; render(); renderPanel(); }; });
      $$('[data-preset]', panel).forEach(b => { b.onclick = () => {
        const x = cfg.presets[+b.dataset.preset];
        st.filters = [...(x.filters || [])]; st.groups = [...(x.groups || [])]; st.facets = []; st.colq = {}; st.off = 0; st.open = {};
        if (x.pv) st.pv = { ...st.pv, closed: {}, ...x.pv };
        if (x.gv) st.gv = { ...st.gv, s: '', ...x.gv };
        st.view = x.view || st.view;
        $$('.vsw button', host).forEach(y => y.setAttribute('aria-pressed', String(y.dataset.v === st.view)));
        render(); renderPanel();
      }; });
      $$('[data-favdel]', panel).forEach(b => { b.onclick = e => { e.stopPropagation(); const l = favs(); l.splice(+b.dataset.favdel, 1); ls.set(favKey, l); renderPanel(); }; });
      $('[data-favsave]', panel).onclick = () => {
        const name = $('.sp-name', panel).value.trim();
        if (!name) return D.toast('Nhập tên cho tìm kiếm', 'bad');
        const l = favs().filter(x => x.name !== name);
        l.push({ name, filters: [...st.filters], groups: [...st.groups], facets: JSON.parse(JSON.stringify(st.facets)), view: st.view, pv: { rows: st.pv.rows, cols: st.pv.cols, m: st.pv.m }, gv: { ...st.gv } });
        ls.set(favKey, l); D.toast(`Đã lưu "${name}"`, 'good'); renderPanel();
      };
      $('.sp-name', panel).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('[data-favsave]', panel).click(); } });
    };
    const togglePanel = open => {
      panel.hidden = !open; $('.sdrop', host).setAttribute('aria-expanded', String(open));
      // Khay đang mở: body có lớp lv-sheet-open để ẩn nút + nổi, khoá cuộn trang phía sau
      document.body.classList.toggle('lv-sheet-open', open && sheetQ.matches);
      if (open) { sugg.hidden = true; renderPanel(); if (sheetQ.matches) $('.sp-close', panel)?.focus({ preventScroll: true }); }
    };
    $('.sp-dim', host).onclick = e => { e.stopPropagation(); togglePanel(false); };
    panel.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetQ.matches) { e.preventDefault(); togglePanel(false); $('.sdrop', host).focus(); } });
    // Qua ngưỡng điện thoại / máy tính khi khay đang mở: đóng lại cho khỏi lệch kiểu hiển thị
    const onSheetQ = () => { if (!host.isConnected) { sheetQ.removeEventListener?.('change', onSheetQ); return; } if (!panel.hidden) togglePanel(false); };
    sheetQ.addEventListener?.('change', onSheetQ);
    // Chuyển trang khi khay còn mở: bỏ lớp trên body để nút + hiện lại
    const onHash = () => { if (!host.isConnected) window.removeEventListener('hashchange', onHash); document.body.classList.remove('lv-sheet-open'); };
    window.addEventListener('hashchange', onHash);
    $('.sdrop', host).onclick = e => { e.stopPropagation(); togglePanel(panel.hidden); };
    // Dùng đường đi của sự kiện (tính lúc bấm): mục vừa bấm bị vẽ lại vẫn được coi là ở trong bảng lọc
    const outside = e => {
      if (!host.isConnected) { document.removeEventListener('click', outside); document.body.classList.remove('lv-sheet-open'); return; }
      const path = e.composedPath ? e.composedPath() : [e.target];
      if (!path.includes($('.sbox', host))) { if (!panel.hidden) togglePanel(false); sugg.hidden = true; }
      if (!path.some(x => x.classList?.contains('cp-gear-w'))) gm.hidden = true;
      const cmEl = $('.colmenu', host); if (cmEl && !path.includes(cmEl) && !path.some(x => x.classList?.contains('colbtn'))) cmEl.hidden = true;
    };
    document.addEventListener('click', outside);
    const addFacet = (field, q) => {
      const ex = st.facets.find(f => f.field === field);
      if (ex) { if (!ex.values.includes(q)) ex.values.push(q); } else st.facets.push({ field, values: [q] });
      sq.value = ''; sugg.hidden = true; st.off = 0; render();
    };
    sq.addEventListener('input', () => {
      const q = sq.value.trim();
      if (!q) { sugg.hidden = true; return; }
      if (!panel.hidden) togglePanel(false);
      // Bản 1.1.82 (GY_1226_735): có cfg.quick thì gợi ý ngay vài bản ghi khớp, ngắn gọn; bấm là mở
      const nhanh = cfg.quick ? cfg.quick(q).slice(0, 6) : [];
      const sfs = cfg.quick ? cfg.searchFields.slice(0, 1) : cfg.searchFields;
      sugg.innerHTML = nhanh.map(x => `<a class="sugg-q" href="${esc(x.href)}"><b>${esc(x.t)}</b><span>${esc(x.s || '')}</span></a>`).join('')
        + sfs.map((f, i) => `<button type="button" class="${i ? '' : 'act'}" data-sf="${esc(f.key)}">Tìm <b>${esc(f.label)}</b>: ${esc(q)}</button>`).join('');
      sugg.hidden = false;
      $$('[data-sf]', sugg).forEach(b => { b.onclick = () => addFacet(b.dataset.sf, q); });
    });
    sq.addEventListener('keydown', e => {
      const items = $$('[data-sf]', sugg);
      const i = items.findIndex(x => x.classList.contains('act'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!items.length) return; items[i]?.classList.remove('act'); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].classList.add('act'); }
      else if (e.key === 'Enter') { e.preventDefault(); const a = items[i] || items[0]; if (a && sq.value.trim()) addFacet(a.dataset.sf, sq.value.trim()); }
      else if (e.key === 'Backspace' && !sq.value) { if (st.facets.length) st.facets.pop(); else if (st.groups.length) st.groups = []; else st.filters.pop(); render(); }
      else if (e.key === 'Escape') { sugg.hidden = true; if (!panel.hidden) togglePanel(false); }
    });
    $$('.vsw button', host).forEach(b => { b.onclick = () => { st.view = b.dataset.v; $$('.vsw button', host).forEach(x => x.setAttribute('aria-pressed', x === b)); render(); }; });
    $('[data-xls]', host).onclick = () => exportXls();

    // ---------- Danh sách ----------
    const fmtOf = c => c.fmt || (c.sum ? D.money : null); // cột có tính tổng mà chưa khai định dạng: hiện kiểu tiền như dòng Tổng
    const cellHtml = (c, r) => (c.render ? c.render(r) : esc(fmtOf(c) ? fmtOf(c)(c.get(r)) : txt(c.get(r))));
    const sums = (rows, vc) => vc.map(c => (c.agg ? `<td class="r num">${rows.length ? esc((c.fmt || D.money)(c.agg(rows))) : ''}</td>` : c.sum ? `<td class="r num">${esc((c.fmt || D.money)(D.sum(rows, r => Number(c.get(r)) || 0)))}</td>` : '<td></td>'));
    function groupRows(rows, level, path, vc) {
      const g = groupByKey(st.groups[level]);
      const map = new Map();
      rows.forEach(r => { const k = String(g.get(r) ?? 'Không có'); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
      let entries = [...map.entries()];
      entries.sort((a, b) => { const ka = g.sortKey ? g.sortKey(a[1][0]) : a[0], kb = g.sortKey ? g.sortKey(b[1][0]) : b[0]; return cmp(ka, kb) * (g.desc ? -1 : 1); });
      return entries.map(([k, rs]) => {
        const id = path + '/' + k;
        const open = !!st.open[id];
        const head = `<tr class="grp lvl${level}" data-gid="${esc(id)}"><td class="selc"></td><td class="gl" colspan="1"><span class="caret ${open ? 'open' : ''}">›</span>${esc(k)} <span class="muted">(${rs.length})</span></td>${sums(rs, vc).slice(1).join('')}<td></td></tr>`;
        if (!open) return head;
        return head + (level + 1 < st.groups.length ? groupRows(rs, level + 1, id, vc) : rs.map(r => rowHtml(r, vc, level + 1)).join(''));
      }).join('');
    }
    let lastRows = [];
    // Nhớ đúng thứ tự bản ghi đang hiển thị trên màn hình (kể cả khi đang Nhóm theo / Sắp xếp / Lọc)
    const savePager = () => {
      try {
        const bd = $('.lv-body', host);
        const domHrefs = bd ? [...bd.querySelectorAll('[data-href]')].map(el => el.dataset.href).filter(Boolean) : [];
        const hrefs = domHrefs.length ? domHrefs : lastRows.map(r => cfg.rowHref?.(r)).filter(Boolean);
        sessionStorage.setItem('leandms-pager', JSON.stringify({ list: location.hash, title: cfg.title || '', hrefs }));
      } catch (_) { /* bỏ qua */ }
    };
    host.addEventListener('click', e => { if (e.target.closest('.lv-body [data-href], .lv-body a[href^="#/"]')) savePager(); }, true);
    // Chọn dòng (như Odoo): khoá dòng mặc định là id; danh sách dòng hàng truyền rowKey riêng
    const keyOf = r => String(cfg.rowKey ? cfg.rowKey(r) : r.id);
    if (!st.sel) st.sel = {};
    const selRows = () => lastRows.filter(r => st.sel[keyOf(r)]);
    const clearSel = () => { st.sel = {}; };
    const modelOf = r => (typeof cfg.model === 'function' ? cfg.model(r) : cfg.model);
    // Thao tác hàng loạt: của trang (cfg.bulk) + dùng chung (lên lịch hoạt động, theo dõi, xuất Excel)
    const bulkList = () => {
      const page = (cfg.bulk || []).filter(b => !b.mgr || D.isMgr());
      const common = [];
      if (cfg.model && D.activitySheet) {
        common.push({ label: 'Lên lịch hoạt động', run: rs => { D.activitySheet({ targets: rs.map(r => ({ model: modelOf(r), res_id: r.id, res_name: cfg.resName ? cfg.resName(r) : (r.code || r.name || '') })), onDone: () => { clearSel(); D.route(); } }); return 'keep'; } });
        common.push({ label: 'Theo dõi', run: rs => D.bulkRun(rs, r => D.Store.follow(modelOf(r), r.id, true), 'Đã theo dõi') });
      }
      const mass = (cfg.massEdit || []).filter(f => !f.mgr || D.isMgr());
      if (mass.length) common.unshift({ label: 'Cập nhật', run: rs => { massEdit(rs, mass); return 'keep'; } });
      common.push({ label: 'Xuất Excel', run: rs => { exportXls(rs); return 'keep'; } });
      return [...page, ...common];
    };
    // Cập nhật hàng loạt (như sửa nhiều dòng của Odoo): chọn trường, nhập giá trị, áp cho mọi dòng đã chọn hợp lệ
    // field: {key, label, type: text|textarea|date|number|money|check|select|price, options:[[v,t]], only(row), none, apply(row, value)}
    const massEdit = (rows, fields) => {
      const ctl = f => {
        if (f.type === 'select') return `<select name="val">${f.options().map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;
        if (f.type === 'check') return '<select name="val"><option value="1">Có</option><option value="0">Không</option></select>';
        if (f.type === 'textarea') return '<textarea name="val" rows="3"></textarea>';
        if (f.type === 'date') return '<input name="val" type="date">';
        if (f.type === 'money') return '<input name="val" class="money" inputmode="numeric">';
        if (f.type === 'number') return '<input name="val" inputmode="decimal">';
        if (f.type === 'price') return '<span class="mass-price"><select name="mode"><option value="set">Đặt bằng</option><option value="up">Tăng %</option><option value="down">Giảm %</option></select><input name="val" inputmode="decimal" placeholder="Số tiền hoặc %"></span>';
        return '<input name="val">';
      };
      D.sheet({
        title: `Cập nhật ${num(rows.length)} dòng`,
        sub: 'Chọn trường cần đổi và giá trị mới. Dòng không đổi được (đã khoá, không đủ quyền) sẽ bỏ qua và báo lại.',
        body: `<div class="form-grid" style="grid-template-columns:1fr">
          <label class="field"><span>Trường</span><select name="field">${fields.map((f, i) => `<option value="${i}">${esc(f.label)}</option>`).join('')}</select></label>
          <label class="field"><span>Giá trị mới</span><span id="mval"></span></label>
          <p class="small" id="mnote" style="margin:0"></p></div>`,
        submit: 'Cập nhật',
        onOpen: form => {
          const draw = () => {
            const f = fields[+form.field.value];
            $('#mval', form).innerHTML = ctl(f);
            D.moneyBlur?.(form);
            const ok = f.only ? rows.filter(f.only) : rows;
            $('#mnote', form).textContent = ok.length === rows.length ? `Áp cho ${num(ok.length)} dòng.` : `Áp cho ${num(ok.length)} / ${num(rows.length)} dòng. ${f.none || 'Các dòng còn lại không đổi được trường này.'}`;
          };
          form.field.onchange = draw; draw();
        },
        onSubmit: async form => {
          const f = fields[+form.field.value];
          const raw = form.val.value;
          let val = raw;
          if (f.type === 'money') val = D.parseMoney(raw);
          else if (f.type === 'number') val = Number(String(raw).replace(',', '.'));
          else if (f.type === 'check') val = raw === '1';
          else if (f.type === 'price') val = { mode: form.mode.value, n: form.mode.value === 'set' ? D.parseMoney(raw) : Number(String(raw).replace(',', '.')) };
          else if (f.type !== 'textarea' && f.type !== 'select') val = String(raw).trim();
          if ((f.type === 'number' || f.type === 'money') && !(val >= 0)) { D.toast('Nhập số hợp lệ', 'bad'); return false; }
          if (f.type === 'price' && !(val.n >= 0)) { D.toast('Nhập số hợp lệ', 'bad'); return false; }
          if (f.required && !val) { D.toast('Nhập giá trị', 'bad'); return false; }
          const ok = f.only ? rows.filter(f.only) : rows;
          if (!ok.length) { D.toast(f.none || 'Không có dòng nào đổi được trường này', 'bad'); return false; }
          await D.bulkRun(ok, r => f.apply(r, val), 'Đã cập nhật ' + f.label.toLowerCase());
          clearSel(); await D.refresh(true); D.route();
          return true;
        }
      });
    };
    const renderSel = () => {
      const box = $('.cp-sel', host);
      const n = selRows().length;
      if (!n || st.view !== 'list') { box.innerHTML = ''; return; }
      const all = lastRows.length;
      const acts = bulkList();
      box.innerHTML = `<span class="sel-n"><b>${num(n)}</b> đã chọn</span>${n < all ? `<button type="button" class="linkbtn" data-selall-rows>Chọn tất cả ${num(all)}</button>` : ''}<button type="button" class="linkbtn" data-selnone>Bỏ chọn</button>
        <span class="sel-acts">${acts.map((b, i) => `<button type="button" class="btn sm ${b.danger ? 'danger' : i === 0 && cfg.bulk?.length ? 'primary' : ''}" data-bulk="${i}">${esc(b.label)}</button>`).join('')}</span>`;
      $('[data-selnone]', box).onclick = () => { clearSel(); render(); };
      const sa = $('[data-selall-rows]', box); if (sa) sa.onclick = () => { lastRows.forEach(r => { st.sel[keyOf(r)] = true; }); render(); };
      $$('[data-bulk]', box).forEach(btn => { btn.onclick = async () => {
        const b = acts[+btn.dataset.bulk], rs = selRows();
        const ok = b.only ? rs.filter(b.only) : rs;
        if (!ok.length) return D.toast(b.none || 'Không có dòng nào phù hợp với thao tác này', 'bad');
        if (b.confirm) { const [t, x, l] = b.confirm(ok, rs); if (!(await D.confirm(t, x, l || b.label))) return; }
        btn.disabled = true;
        const r = await b.run(ok, rs);
        btn.disabled = false;
        if (r === 'keep') return;
        clearSel(); await D.refresh(true); D.route();
      }; });
    };
    const allGroupIds = (rows, level = 0, path = '', out = []) => {
      if (level >= st.groups.length) return out;
      const g = groupByKey(st.groups[level]);
      const map = new Map();
      rows.forEach(r => { const k = String(g.get(r) ?? 'Không có'); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
      map.forEach((rs, k) => { out.push(path + '/' + k); allGroupIds(rs, level + 1, path + '/' + k, out); });
      return out;
    };
    const renderGrpBtns = rows => {
      const box = $('.cp-grp', host);
      if (!st.groups.length || st.view !== 'list') { box.innerHTML = ''; return; }
      box.innerHTML = `<button type="button" class="btn sm" data-gall="1">Mở hết nhóm</button><button type="button" class="btn sm" data-gall="0">Thu gọn</button>`;
      $$('[data-gall]', box).forEach(b => { b.onclick = () => { st.open = {}; if (b.dataset.gall === '1') allGroupIds(rows).forEach(id => { st.open[id] = true; }); render(); }; });
    };
    const rowHtml = (r, vc, indent = 0) => `<tr class="dr ${r && r.is_trial ? 'is-trial' : ''} ${cfg.rowClass ? cfg.rowClass(r) : ''} ${st.sel[keyOf(r)] ? 'sel' : ''}" data-key="${esc(keyOf(r))}" ${cfg.rowHref && cfg.rowHref(r) ? `data-href="${esc(cfg.rowHref(r))}"` : cfg.onRow ? `data-ri="${lastRows.indexOf(r)}"` : ''}><td class="selc"><input type="checkbox" data-sel aria-label="Chọn dòng" ${st.sel[keyOf(r)] ? 'checked' : ''}></td>${vc.map((c, i) => `<td class="${c.align === 'r' ? 'r num' : ''} ${c.cls || ''}" ${i === 0 && indent ? `style="padding-left:${16 + indent * 18}px"` : ''}>${cellHtml(c, r)}</td>`).join('')}<td></td></tr>`;

    // ---------- Điện thoại: mỗi dòng là 1 thẻ (tên, số tiền, trạng thái, 2 thông tin phụ), không nhóm, "Xem thêm" thay phân trang ----------
    function renderPhone(rows) {
      const vc = visCols();
      // Cột đầu là mã (chứng từ, sản phẩm): lấy tên đối tác / tên sản phẩm làm tiêu đề thẻ, mã chuyển xuống dòng phụ
      const pc = vc[0] && /code|sku/.test(vc[0].key) ? vc.find(c => /^(partner|cust|customer|supplier|name)$/.test(c.key)) : null;
      const c0 = pc || vc[0];
      const amt = (cfg.phoneAmt && vc.find(c => c.key === cfg.phoneAmt)) || vc.find(c => c.sum) || vc.find(c => c.align === 'r' && c !== c0);
      const rest = vc.filter(c => c !== c0 && c !== amt && !c.phoneHide).sort((x, y) => (y.phone ? 1 : 0) - (x.phone ? 1 : 0)); // cột có phone: true lên thẻ điện thoại trước
      const lim = Math.max(st.phoneLim || 40, 40);
      $('.pager', host).innerHTML = '';
      const card = r => {
        // cfg.phoneRow(r): màn tự vẽ cả dòng (vd Khách hàng, GY_1226_794)
        if (cfg.phoneRow) { const h = cfg.rowHref && cfg.rowHref(r); return `<div class="ml-row ml-own ${r && r.is_trial ? 'is-trial' : ''}" ${h ? `data-href="${esc(h)}"` : cfg.onRow ? `data-ri="${lastRows.indexOf(r)}"` : ''} tabindex="0" role="link">${cfg.phoneRow(r)}</div>`; }
        const has = h => h && String(h).replace(/<[^>]*>/g, '').trim();
        const parts = rest.filter(c => !c.phoneAlways).map(c => cellHtml(c, r)).filter(has);
        // Cột phoneAlways (vd nhân viên bán, người phụ trách): luôn có trên thẻ điện thoại, sau 2 ô đầu
        const always = rest.filter(c => c.phoneAlways).map(c => cellHtml(c, r)).filter(has);
        const pills = [...new Map(parts.filter(h => /class="pill/.test(h)).map(h => [h.replace(/<[^>]*>/g, '').trim(), h])).values()].slice(0, 2);
        const meta = typeof cfg.phoneMeta === 'function' ? cfg.phoneMeta(r)
          : cfg.phoneMeta ? cfg.phoneMeta.map(k => vc.find(c => c.key === k) || cfg.columns.find(c => c.key === k)).filter(Boolean).map(c => `${esc(c.label)} ${cellHtml(c, r)}`)
          : [...parts.filter(h => !/class="pill/.test(h)).slice(0, 2), ...always];
        const href = cfg.rowHref && cfg.rowHref(r);
        // cfg.phoneSub(r): dòng nhỏ dưới số tiền (HTML, vd "Nợ quá hạn ..."), chuỗi rỗng thì bỏ
        const sub = cfg.phoneSub ? cfg.phoneSub(r) || '' : '';
        const line = cfg.phoneLine ? cfg.phoneLine(r) || '' : ''; // dòng rỗng thì không chèn khối trống
        const tags = cfg.phoneTags ? cfg.phoneTags(r) : pills.join('');
        const amount = cfg.phoneAmount ? cfg.phoneAmount(r) : amt ? `${cfg.phoneAmt && !cfg.phoneAmtNoLabel ? `<small class="ml-al">${esc(amt.label)}</small>` : ''}<b class="num">${cellHtml(amt, r)}</b>` : '';
        return `<div class="ml-row ${r && r.is_trial ? 'is-trial' : ''} ${cfg.rowClass ? cfg.rowClass(r) : ''}" ${href ? `data-href="${esc(href)}"` : cfg.onRow ? `data-ri="${lastRows.indexOf(r)}"` : ''} tabindex="0" role="${href || cfg.onRow ? 'link' : 'listitem'}">
          <div class="ml-main"><div class="ml-t">${cellHtml(c0, r)}</div>${meta.length ? `<div class="ml-m">${meta.join('<i>·</i>')}</div>` : ''}</div>
          <div class="ml-side">${amount}${sub ? `<span class="ml-sub">${sub}</span>` : ''}</div>${tags ? `<div class="ml-tags">${tags}</div>` : ''}${line ? `<div class="ml-line">${line}</div>` : ''}</div>`;
      };
      const body = $('.lv-body', host);
      body.innerHTML = rows.length ? `<div class="ml">${rows.slice(0, lim).map(card).join('')}</div>${rows.length > lim ? `<button type="button" class="btn ml-more" data-more>Xem thêm ${num(Math.min(40, rows.length - lim))} / còn ${num(rows.length - lim)}</button>` : ''}`
        : D.empty('Không có dòng nào', st.filters.length || st.facets.length ? 'Thử bỏ bớt bộ lọc.' : '');
      const more = $('[data-more]', body); if (more) more.onclick = () => { st.phoneLim = lim + 40; render(); };
      $$('.ml-row[data-href]', body).forEach(c => { c.onclick = e => { if (e.target.closest('a,button,input')) return; savePager(); location.hash = c.dataset.href; }; c.onkeydown = e => { if (e.key === 'Enter' && e.target === c) c.click(); }; });
      $$('.ml-row[data-ri]', body).forEach(c => { c.onclick = e => { if (e.target.closest('a,button,input')) return; cfg.onRow(lastRows[+c.dataset.ri]); }; c.onkeydown = e => { if (e.key === 'Enter' && e.target === c) c.click(); }; });
    }
    // Mở sẵn nhóm đầu tiên (vd tháng gần nhất) để vào danh sách là thấy dữ liệu ngay, không chỉ thấy các dòng nhóm đóng
    const openFirstGroup = rows => {
      if (st._autoOpen === st.groups.join('|') || Object.keys(st.open).length) return;
      st._autoOpen = st.groups.join('|');
      const g = groupByKey(st.groups[0]); if (!g || !rows.length) return;
      const ks = [...new Set(rows.map(r => String(g.get(r) ?? 'Không có')))].map(k => ({ k, sk: g.sortKey ? g.sortKey(rows.find(r => String(g.get(r) ?? 'Không có') === k)) : k }));
      ks.sort((a, b) => cmp(a.sk, b.sk) * (g.desc ? -1 : 1));
      if (ks[0]) st.open['/' + ks[0].k] = true;
    };

    function renderList(rows) {
      const vc = visCols();
      const grouped = st.groups.length > 0;
      if (grouped) openFirstGroup(rows);
      const lim = Math.max(1, st.limit || 80);
      if (st.off >= rows.length) st.off = 0;
      const pageRows = grouped ? rows : rows.slice(st.off, st.off + lim);
      renderPager(grouped ? 0 : rows.length, lim);
      const body = $('.lv-body', host);
      body.innerHTML = `<div class="lvt-wrap"><table class="lvt">
        <thead><tr><th class="selc"><input type="checkbox" data-selpage aria-label="Chọn cả trang"></th>${vc.map(c => `<th draggable="true" data-k="${c.key}" class="${c.align === 'r' ? 'r' : ''}" title="Bấm để sắp xếp, kéo để đổi chỗ">${esc(c.label)}${st.sort?.key === c.key ? (st.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`).join('')}
          <th class="optc"><button type="button" class="icon-btn colbtn" aria-label="Chọn cột" title="Ẩn hiện cột">⋮</button></th></tr>
          ${st.colqOn || Object.values(st.colq || {}).some(Boolean) ? `<tr class="colq"><th class="selc"></th>${vc.map(c => `<th><input data-q="${c.key}" value="${esc(st.colq[c.key] || '')}" placeholder="${c.sum || c.agg || c.type === 'num' ? '> 0' : 'Tìm'}" aria-label="Tìm theo ${esc(c.label)}"></th>`).join('')}<th></th></tr>` : ''}
          ${(() => { if (!vc.some(c => c.sum || c.agg) || !rows.length) return ''; const sr = selRows(); const base = sr.length ? sr : rows; return `<tr class="sumtop ${sr.length ? 'is-sel' : ''}"><td class="selc"></td><td><b>${sr.length ? 'Đã chọn' : 'Tổng'}</b> <span class="muted">(${num(base.length)})</span></td>${sums(base, vc).slice(1).join('')}<td></td></tr>`; })()}</thead>
        <tbody>${rows.length ? (grouped ? groupRows(rows, 0, '', vc) : pageRows.map(r => rowHtml(r, vc)).join('')) : `<tr><td colspan="${vc.length + 2}">${D.empty('Không có dòng nào', 'Thử bỏ bớt bộ lọc.')}</td></tr>`}</tbody>
      </table></div>`;
      // Sắp xếp và kéo thả cột
      $$('thead th[data-k]', body).forEach(th => {
        th.onclick = () => { const k = th.dataset.k; st.sort = st.sort?.key !== k ? { key: k, dir: 'asc' } : st.sort.dir === 'asc' ? { key: k, dir: 'desc' } : null; render(); };
        th.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', th.dataset.k); th.classList.add('drag'); });
        th.addEventListener('dragend', () => th.classList.remove('drag'));
        th.addEventListener('dragover', e => { e.preventDefault(); th.classList.add('over'); });
        th.addEventListener('dragleave', () => th.classList.remove('over'));
        th.addEventListener('drop', e => {
          e.preventDefault(); th.classList.remove('over');
          const from = e.dataTransfer.getData('text/plain'), to = th.dataset.k;
          if (!from || from === to) return;
          const o = prefs.order.filter(k => k !== from);
          o.splice(o.indexOf(to), 0, from);
          prefs.order = o; savePrefs(); render();
        });
      });
      // Tìm theo cột
      $$('[data-q]', body).forEach(inp => {
        inp.addEventListener('input', D.debounce(() => {
          st.colq[inp.dataset.q] = inp.value; st.off = 0;
          const pos = inp.selectionStart, key = inp.dataset.q;
          render();
          const n = $(`[data-q="${key}"]`, host); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* bỏ qua */ } }
        }, 250));
      });
      // Bật / tắt cột
      const cm = $('.colmenu', host);
      $('.colbtn', body).onclick = e => {
        e.stopPropagation();
        cm.hidden = !cm.hidden;
        const br = e.currentTarget.getBoundingClientRect();
        cm.style.top = Math.round(br.bottom + 4) + 'px';
        cm.style.right = Math.round(Math.max(8, window.innerWidth - br.right)) + 'px';
        cm.innerHTML = `${prefs.order.map(k => cols.find(c => c.key === k)).filter(Boolean).map(c => `<label class="check"><input type="checkbox" data-col="${c.key}" ${prefs.hidden.includes(c.key) ? '' : 'checked'} ${c.required ? 'disabled' : ''}> ${esc(c.label)}</label>`).join('')}
          <button type="button" class="linkbtn" data-reset>Đặt lại mặc định</button>`;
        $$('[data-col]', cm).forEach(cb => { cb.onchange = () => { prefs.hidden = cb.checked ? prefs.hidden.filter(k => k !== cb.dataset.col) : [...prefs.hidden, cb.dataset.col]; savePrefs(); render(); $('.colbtn', host)?.click(); }; });
        $('[data-reset]', cm).onclick = () => { prefs = defPrefs(); savePrefs(); render(); };
      };
      cm.onclick = e => e.stopPropagation();
      // Chọn dòng
      // Đang nhóm: chỉ chọn các dòng đang hiện (nhóm đang mở), không chọn ngầm dòng trong nhóm thu gọn
      const pageKeys = grouped ? $$('tr.dr', body).map(tr => tr.dataset.key) : pageRows.map(keyOf);
      const sp = $('[data-selpage]', body);
      if (sp) { const nSel = pageKeys.filter(k => st.sel[k]).length; sp.checked = nSel > 0 && nSel === pageKeys.length; sp.indeterminate = nSel > 0 && nSel < pageKeys.length;
        sp.onchange = () => { pageKeys.forEach(k => { if (sp.checked) st.sel[k] = true; else delete st.sel[k]; }); render(); }; }
      $$('[data-sel]', body).forEach(cb => { cb.onchange = () => { const k = cb.closest('tr').dataset.key; if (cb.checked) st.sel[k] = true; else delete st.sel[k]; render(); }; });
      $$('td.selc', body).forEach(td => { td.onclick = e => { e.stopPropagation(); if (e.target.tagName !== 'INPUT') { const cb = $('input', td); if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); } } }; });
      // Mở nhóm, mở dòng
      $$('tr.grp', body).forEach(tr => { tr.onclick = () => { st.open[tr.dataset.gid] = !st.open[tr.dataset.gid]; render(); }; });
      $$('tr.dr[data-href]', body).forEach(tr => { tr.onclick = e => { if (e.target.closest('a,button,input')) return; savePager(); location.hash = tr.dataset.href; }; });
      $$('tr.dr[data-ri]', body).forEach(tr => { tr.onclick = e => { if (e.target.closest('a,button,input')) return; cfg.onRow(lastRows[+tr.dataset.ri]); }; });
    }

    // ---------- Phân trang: "1-80 / 120", bấm vào khoảng để sửa (vd 1-200), ‹ › quay vòng như Odoo ----------
    function renderPager(total, lim) {
      const pg = $('.pager', host);
      if (!total) { pg.innerHTML = ''; return; }
      const a = st.off + 1, b = Math.min(total, st.off + lim), one = total <= lim && st.off === 0;
      pg.innerHTML = `<span class="pg-txt"><button type="button" class="pg-val" title="Bấm để đổi khoảng hiển thị">${a === b ? a : `${a}-${b}`}</button> / ${num(total)}</span>
        <span class="pg-btns"><button type="button" class="pg" data-pg="-1" aria-label="Trang trước" ${one ? 'disabled' : ''}>‹</button><button type="button" class="pg" data-pg="1" aria-label="Trang sau" ${one ? 'disabled' : ''}>›</button></span>`;
      $$('[data-pg]', pg).forEach(btn => { btn.onclick = () => {
        if (+btn.dataset.pg > 0) st.off = st.off + lim >= total ? 0 : st.off + lim;
        else st.off = st.off === 0 ? Math.floor((total - 1) / lim) * lim : Math.max(0, st.off - lim);
        render();
      }; });
      $('.pg-val', pg).onclick = () => {
        const inp = document.createElement('input');
        inp.className = 'pg-in'; inp.value = `${a}-${b}`; inp.setAttribute('aria-label', 'Khoảng hiển thị');
        $('.pg-val', pg).replaceWith(inp); inp.focus(); inp.select();
        let done = false;
        const commit = ok => {
          if (done) return; done = true;
          const m = inp.value.match(/^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/);
          if (ok && m) { const x = Math.max(1, +m[1]), y = Math.max(x, +(m[2] || m[1])); st.off = Math.min(x - 1, total - 1); st.limit = Math.min(y - x + 1, 5000); }
          render();
        };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(true); } else if (e.key === 'Escape') commit(false); });
        inp.addEventListener('blur', () => commit(true));
      };
    }

    // ---------- Pivot nhiều cấp (giống Odoo): hàng và cột lồng nhau, tổng phụ từng nhánh, bấm tiêu đề hàng để mở / thu ----------
    const gkeyOf = (g, r) => String(g.get(r) ?? 'Không có');
    // Cây nhóm: [{k, id, rows, sk, kids}]
    const tree = (rows, keys, level = 0, path = '') => {
      if (level >= keys.length) return [];
      const g = groupByKey(keys[level]);
      if (!g) return [];
      const m = new Map();
      rows.forEach(r => { const k = gkeyOf(g, r); if (!m.has(k)) m.set(k, { k, id: path + '/' + k, rows: [], sk: g.sortKey ? g.sortKey(r) : k }); m.get(k).rows.push(r); });
      const out = [...m.values()].sort((x, y) => cmp(x.sk, y.sk) * (g.desc ? -1 : 1));
      out.forEach(n => { n.kids = tree(n.rows, keys, level + 1, n.id); });
      return out;
    };
    function renderPivot(rows) {
      $('.pager', host).innerHTML = '';
      const G = cfg.groupBys || [];
      const pv = st.pv;
      pv.rows = pv.rows.filter(k => groupByKey(k)); pv.cols = pv.cols.filter(k => groupByKey(k));
      const me = measures.find(m => m.key === pv.m) || measures[0];
      const f = me.fmt || num;
      const val = rs => mval(me, rs);
      const rtree = tree(rows, pv.rows), ctree = tree(rows, pv.cols);
      // Lá của cây cột (theo thứ tự), mỗi lá có đường dẫn khoá
      const leaves = [];
      const walkC = (ns, path) => ns.forEach(n => { const pth = [...path, n.k]; if (n.kids.length) walkC(n.kids, pth); else leaves.push(pth.join('\u0001')); });
      walkC(ctree, []);
      const cgs = pv.cols.map(groupByKey);
      const ckey = r => cgs.map(g => gkeyOf(g, r)).join('\u0001');
      const cellsOf = rs => {
        if (!cgs.length) return '';
        const m = {};
        if (me.agg) { const g = {}; rs.forEach(r => { (g[ckey(r)] ||= []).push(r); }); Object.keys(g).forEach(k => { m[k] = me.agg(g[k]); }); }
        else rs.forEach(r => { const k = ckey(r); m[k] = (m[k] || 0) + (Number(me.get(r)) || 0); });
        return leaves.map(k => `<td class="r num">${m[k] ? esc(f(m[k])) : '<span class="muted">-</span>'}</td>`).join('');
      };
      // Tiêu đề cột nhiều tầng
      const depth = pv.cols.length;
      const leafCount = n => (n.kids.length ? D.sum(n.kids, leafCount) : 1);
      const levels = []; const walkL = (ns, l) => ns.forEach(n => { (levels[l] ||= []).push(n); walkL(n.kids, l + 1); }); walkL(ctree, 0);
      const head = depth
        ? levels.map((ns, l) => `<tr>${l === 0 ? `<th rowspan="${depth}" class="pv-corner">${esc(pv.rows.map(k => groupByKey(k).label).join(' › ') || 'Tổng')}</th>` : ''}${ns.map(n => `<th class="r pv-ch" colspan="${leafCount(n)}">${esc(n.k)}</th>`).join('')}${l === 0 ? `<th class="r" rowspan="${depth}">Tổng</th>` : ''}</tr>`).join('')
        : `<tr><th class="pv-corner">${esc(pv.rows.map(k => groupByKey(k).label).join(' › ') || 'Tổng')}</th><th class="r">${esc(me.label)}</th></tr>`;
      // Hàng: cây có thể mở / thu
      const body = [];
      const walkR = (ns, lvl) => ns.forEach(n => {
        const has = n.kids.length > 0, closed = !!pv.closed[n.id];
        body.push(`<tr class="pv-r lvl${Math.min(lvl, 3)} ${has ? 'has' : ''}" data-pid="${esc(n.id)}"><td class="pv-h" style="padding-left:${10 + lvl * 18}px">${has ? `<span class="caret ${closed ? '' : 'open'}">›</span>` : '<span class="caret sp"></span>'}${esc(n.k)} <span class="muted">(${num(n.rows.length)})</span></td>${cellsOf(n.rows)}<td class="r num"><b>${esc(f(val(n.rows)))}</b></td></tr>`);
        if (has && !closed) walkR(n.kids, lvl + 1);
      });
      walkR(rtree, 0);
      const chip = (k, ax) => `<span class="pv-chip">${esc(groupByKey(k).label)}<button type="button" data-rm="${ax}:${esc(k)}" aria-label="Bỏ cấp ${esc(groupByKey(k).label)}">×</button></span>`;
      const adder = ax => { const used = [...pv.rows, ...pv.cols]; const left = G.filter(g => !used.includes(g.key)); return left.length ? `<select class="pv-add" data-add="${ax}" aria-label="Thêm cấp"><option value="">+ Thêm cấp</option>${left.map(g => `<option value="${g.key}">${esc(g.label)}</option>`).join('')}</select>` : ''; };
      $('.lv-body', host).innerHTML = `<div class="pv-ctl">
          <div class="pv-ax"><span class="pv-l">Hàng</span>${pv.rows.map(k => chip(k, 'rows')).join('<span class="muted">›</span>')}${adder('rows')}</div>
          <div class="pv-ax"><span class="pv-l">Cột</span>${pv.cols.map(k => chip(k, 'cols')).join('<span class="muted">›</span>')}${adder('cols')}</div>
          <div class="pv-ax"><span class="pv-l">Chỉ số</span><select data-pv="m" aria-label="Chỉ số">${measures.map(m => `<option value="${m.key}">${esc(m.label)}</option>`).join('')}</select></div>
          <div class="pv-ax pv-btns"><button type="button" class="btn sm" data-swap title="Đổi hàng và cột">⇄ Đổi trục</button><button type="button" class="btn sm" data-pall="1">Mở hết</button><button type="button" class="btn sm" data-pall="0">Thu gọn</button></div></div>
        <div class="lvt-wrap"><table class="lvt pvt"><thead>${head}</thead>
          <tbody>${body.join('') || `<tr><td colspan="${leaves.length + 2}">${D.empty('Không có dòng nào')}</td></tr>`}</tbody>
          <tfoot><tr><td><b>Tổng</b> <span class="muted">(${num(rows.length)})</span></td>${cellsOf(rows).replace(/<td class="r num">/g, '<td class="r num"><b>').replace(/<\/td>/g, '</b></td>')}<td class="r num"><b>${esc(f(val(rows)))}</b></td></tr></tfoot></table></div>
        <p class="small">Bấm tiêu đề hàng để mở hoặc thu nhánh. Hàng cuối cùng (không còn cấp con): bấm để xem danh sách đã nhóm.</p>`;
      const b = $('.lv-body', host);
      $('[data-pv="m"]', b).value = me.key;
      $('[data-pv="m"]', b).onchange = e => { pv.m = e.target.value; render(); };
      $$('[data-rm]', b).forEach(x => { x.onclick = () => { const [ax, k] = x.dataset.rm.split(':'); pv[ax] = pv[ax].filter(y => y !== k); pv.closed = {}; render(); }; });
      $$('[data-add]', b).forEach(x => { x.onchange = () => { if (x.value) { pv[x.dataset.add] = [...pv[x.dataset.add], x.value]; pv.closed = {}; render(); } }; });
      $('[data-swap]', b).onclick = () => { [pv.rows, pv.cols] = [pv.cols, pv.rows]; pv.closed = {}; render(); };
      $$('[data-pall]', b).forEach(x => { x.onclick = () => {
        pv.closed = {};
        if (x.dataset.pall === '0') { const walk = ns => ns.forEach(n => { if (n.kids.length) { pv.closed[n.id] = true; walk(n.kids); } }); walk(rtree); }
        render();
      }; });
      $$('tr.pv-r', b).forEach(tr => { tr.onclick = () => {
        const id = tr.dataset.pid;
        if (tr.classList.contains('has')) { pv.closed[id] = !pv.closed[id]; render(); return; }
        // Lá: chuyển sang danh sách đã nhóm theo các cấp hàng, mở đúng nhánh
        const parts = id.split('/').slice(1);
        st.view = 'list'; st.groups = pv.rows.slice(0, parts.length); st.open = {};
        parts.forEach((_, i) => { st.open['/' + parts.slice(0, i + 1).join('/')] = true; });
        $$('.vsw button', host).forEach(y => y.setAttribute('aria-pressed', String(y.dataset.v === 'list')));
        render();
      }; });
      // Xuất Excel: phẳng hoá các hàng đang hiện
      st._pivot = () => {
        const out = [];
        const lab = { [pv.rows.map(k => groupByKey(k).label).join(' › ') || 'Nhóm']: '' };
        const walk = (ns, lvl) => ns.forEach(n => {
          const m = {}; n.rows.forEach(r => { const k = ckey(r); m[k] = (m[k] || 0) + (Number(me.get(r)) || 0); });
          out.push({ ...Object.fromEntries(Object.keys(lab).map(k => [k, '    '.repeat(lvl) + n.k])), ...(cgs.length ? Object.fromEntries(leaves.map(k => [k.split('\u0001').join(' › '), m[k] || 0])) : {}), ['Tổng ' + me.label]: val(n.rows) });
          if (n.kids.length && !pv.closed[n.id]) walk(n.kids, lvl + 1);
        });
        walk(rtree, 0);
        return out;
      };
    }

    // ---------- Biểu đồ (như graph view của Odoo): trục theo 1 nhóm, chia màu theo nhóm thứ 2, chọn chỉ số ----------
    function renderGraph(rows) {
      $('.pager', host).innerHTML = '';
      const G = cfg.groupBys || [], gv = st.gv;
      const gx = groupByKey(gv.x) || G[0], gs = gv.s && gv.s !== gv.x ? groupByKey(gv.s) : null;
      const me = measures.find(m => m.key === gv.m) || measures[0];
      const f = me.fmt || num;
      const val = r => Number(me.get(r)) || 0;
      const body = $('.lv-body', host);
      const ctl = `<div class="pv-ctl gv-ctl">
          <div class="pv-ax"><span class="pv-l">Trục</span><select data-gv="x" aria-label="Trục">${G.map(g => `<option value="${g.key}" ${gx && g.key === gx.key ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select></div>
          <div class="pv-ax"><span class="pv-l">Chia theo</span><select data-gv="s" aria-label="Chia theo"><option value="">(Không chia)</option>${G.filter(g => !gx || g.key !== gx.key).map(g => `<option value="${g.key}" ${gs && g.key === gs.key ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select></div>
          <div class="pv-ax"><span class="pv-l">Chỉ số</span><select data-gv="m" aria-label="Chỉ số">${measures.map(m => `<option value="${m.key}" ${m.key === me.key ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
          <div class="pv-ax seg gv-type" role="group" aria-label="Kiểu biểu đồ">${[['bar', 'Cột'], ['stack', 'Cột chồng'], ['hbar', 'Thanh ngang']].map(([k, t]) => `<button type="button" data-gt="${k}" aria-pressed="${gv.type === k}">${t}</button>`).join('')}</div></div>`;
      if (!gx) { body.innerHTML = ctl + D.empty('Trang này chưa có cách nhóm để vẽ biểu đồ'); return; }
      // Nhóm theo trục
      const map = new Map();
      rows.forEach(r => { const k = gkeyOf(gx, r); if (!map.has(k)) map.set(k, { k, sk: gx.sortKey ? gx.sortKey(r) : k, rows: [] }); map.get(k).rows.push(r); });
      let xs = [...map.values()];
      xs.forEach(x => { x.tot = mval(me, x.rows); });
      const chrono = !!gx.sortKey || /:(thang|quy|nam|ngay)$/.test(gx.key);
      if (chrono) xs.sort((a, b) => cmp(a.sk, b.sk)); else xs.sort((a, b) => b.tot - a.tot);
      const LIM = gv.type === 'hbar' ? 20 : 12;
      let note = '';
      if (chrono && xs.length > 24) { note = `Đang hiện 24 kỳ gần nhất trong ${xs.length} kỳ.`; xs = xs.slice(-24); }
      if (!chrono && xs.length > LIM) { const rest = xs.slice(LIM - 1); note = `Gộp ${rest.length} nhóm nhỏ vào "Khác".`; xs = xs.slice(0, LIM - 1); const rr = rest.flatMap(x => x.rows); xs.push({ k: 'Khác', rows: rr, tot: me.agg ? mval(me, rr) : D.sum(rest, 'tot') }); }
      // Chuỗi màu: tối đa 3 nhóm lớn nhất theo bảng màu cố định, phần còn lại vào "Khác" (xám)
      let series = [{ key: 'v', label: me.label, color: 'var(--series-1)' }], sk = () => 'v';
      if (gs) {
        const tot = new Map(); rows.forEach(r => { const k = gkeyOf(gs, r); tot.set(k, (tot.get(k) || 0) + (me.agg ? 1 : val(r))); });
        const top = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
        const keep = top.slice(0, top.length > 4 ? 3 : 4);
        series = keep.map((k, i) => ({ key: 's' + i, label: k, color: ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--gray)'][i] }));
        if (top.length > keep.length) series.push({ key: 'other', label: `Khác (${top.length - keep.length})`, color: 'var(--gray)' });
        sk = r => { const i = keep.indexOf(gkeyOf(gs, r)); return i >= 0 ? 's' + i : 'other'; };
      }
      const data = xs.map(x => { const values = {};
        if (me.agg) { const g = {}; x.rows.forEach(r => { (g[sk(r)] ||= []).push(r); }); Object.keys(g).forEach(k => { values[k] = me.agg(g[k]); }); }
        else x.rows.forEach(r => { const k = sk(r); values[k] = (values[k] || 0) + val(r); });
        return { label: x.k, values }; });
      const total = mval(me, rows);
      body.innerHTML = `${ctl}<div class="card gv-card"><div class="card-head"><h2>${esc(me.label)} theo ${esc(gx.label.toLowerCase())}${gs ? `, chia theo ${esc(gs.label.toLowerCase())}` : ''}</h2><span class="small">${me.agg ? 'Chung' : 'Tổng'} ${esc(f(total))} · ${num(rows.length)} dòng</span></div><div class="gv-plot"></div>${note ? `<p class="small" style="margin:8px 0 0">${esc(note)}</p>` : ''}</div>`;
      const plot = $('.gv-plot', body);
      if (gv.type === 'hbar' && !gs) plot.innerHTML = D.chart.hbars(xs.map(x => ({ name: x.k, value: x.tot, sub: me.agg ? `${num(x.rows.length)} dòng` : D.pct(x.tot, total) })), { fmt: f, empty: 'Không có số liệu' });
      else D.chart.bars(plot, { data, series, stacked: gv.type === 'stack' || (gv.type === 'hbar' && !!gs), fmt: f, axisFmt: me.fmt === num || me.key === '__count' ? (n => num(n)) : D.short, height: 300, empty: 'Không có số liệu' });
      $$('[data-gv]', body).forEach(x => { x.onchange = () => { gv[x.dataset.gv] = x.value; render(); }; });
      $$('[data-gt]', body).forEach(x => { x.onclick = () => { gv.type = x.dataset.gt; render(); }; });
      st._graph = () => data.map(d => ({ [gx.label]: d.label, ...Object.fromEntries(series.map(s2 => [s2.label, d.values[s2.key] || 0])) }));
    }

    // ---------- Thẻ (kanban): có nhóm thì chia cột theo nhóm cấp 1 ----------
    function renderKanban(rows) {
      const body = $('.lv-body', host);
      const lim = Math.max(1, st.limit || 80);
      const cardHtml = r => `<div class="kb-card${r && r.is_trial ? ' is-trial' : ''}" ${cfg.rowHref && cfg.rowHref(r) ? `data-href="${esc(cfg.rowHref(r))}"` : cfg.onRow ? `data-ri="${lastRows.indexOf(r)}"` : ''} tabindex="0">${cfg.card(r)}</div>`;
      if (st.groups.length) {
        $('.pager', host).innerHTML = '';
        const g = groupByKey(st.groups[0]);
        const m = new Map(); rows.forEach(r => { const k = gkeyOf(g, r); if (!m.has(k)) m.set(k, { k, sk: g.sortKey ? g.sortKey(r) : k, rows: [] }); m.get(k).rows.push(r); });
        const cols2 = [...m.values()].sort((a, b) => cmp(a.sk, b.sk) * (g.desc ? -1 : 1));
        body.innerHTML = `<div class="kb-cols">${cols2.map(c => `<section class="kb-col"><h3>${esc(c.k)} <span class="muted">${num(c.rows.length)}</span></h3>${c.rows.slice(0, 60).map(cardHtml).join('')}${c.rows.length > 60 ? `<p class="small">Còn ${c.rows.length - 60} thẻ, lọc thêm để xem.</p>` : ''}</section>`).join('') || D.empty('Không có dòng nào')}</div>`;
      } else {
        if (st.off >= rows.length) st.off = 0;
        renderPager(rows.length, lim);
        body.innerHTML = `<div class="kb-grid">${rows.slice(st.off, st.off + lim).map(cardHtml).join('') || D.empty('Không có dòng nào', 'Thử bỏ bớt bộ lọc.')}</div>`;
      }
      $$('.kb-card[data-href]', body).forEach(c => { c.onclick = e => { if (e.target.closest('a,button,input')) return; savePager(); location.hash = c.dataset.href; }; c.onkeydown = e => { if (e.key === 'Enter' && e.target === c) c.click(); }; });
      $$('.kb-card[data-ri]', body).forEach(c => { c.onclick = e => { if (e.target.closest('a,button,input')) return; cfg.onRow(lastRows[+c.dataset.ri]); }; c.onkeydown = e => { if (e.key === 'Enter' && e.target === c) c.click(); }; });
    }

    function exportXls(only) {
      if (!only && st.view === 'graph' && typeof st._graph === 'function') { D.writeBook(`${cfg.key}-bieu-do-${D.today()}`, [[cfg.title || 'Biểu đồ', st._graph()]]); return; }
      const rows = only || (selRows().length && st.view === 'list' ? selRows() : apply());
      if (st.view === 'pivot' && typeof st._pivot === 'function') {
        D.writeBook(`${cfg.key}-pivot-${D.today()}`, [[cfg.title || 'Pivot', st._pivot()]]);
        return;
      }
      if (!rows.length) return D.toast('Không có dòng để xuất', 'bad');
      // Bản 1.1.80 (GY_1226_771, 772): hỏi chọn cột trước khi xuất, mặc định là các cột đang hiện
      const dangHien = new Set(visCols().map(c => c.key));
      D.sheet({
        title: 'Xuất Excel', sub: `${num(rows.length)} dòng. Chọn cột cần xuất.`, submit: 'Xuất file',
        body: `<div class="xls-nut"><button type="button" class="btn sm" data-xc="1">Chọn tất cả</button><button type="button" class="btn sm" data-xc="">Bỏ chọn</button></div>
          <div class="xls-cot">${cols.map(c => `<label class="check"><input type="checkbox" name="xc" value="${esc(c.key)}" ${dangHien.has(c.key) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}</div>`,
        onOpen: f => { $$('[data-xc]', f).forEach(b => { b.onclick = () => $$('[name=xc]', f).forEach(i => { i.checked = !!b.dataset.xc; }); }); },
        onSubmit: async f => {
          const chon = new Set($$('[name=xc]:checked', f).map(i => i.value)), vc = cols.filter(c => chon.has(c.key));
          if (!vc.length) { D.toast('Chọn ít nhất một cột', 'bad'); return false; }
          xuatCot(rows, vc);
          return true;
        }
      });
    }
    function xuatCot(rows, vc) {
      D.writeBook(`${cfg.key}-${D.today()}`, [[cfg.title || 'Danh sách', rows.map(r => Object.fromEntries(vc.map(c => { const v = c.get(r); return [c.label, c.exp ? c.exp(r) : typeof v === 'number' ? v : (c.text ? c.text(r) : txt(c.fmt ? c.fmt(v) : v))]; })))]].concat(cfg.extraSheets ? cfg.extraSheets(rows) : []));
    }

    function render() {
      renderFacets();
      const rows = apply();
      lastRows = rows; if (cfg.thanhLoc) veThanhLoc();
      const sumCols = cols.filter(c => c.sum && c.metaSum);
      // Mỗi số là 1 cụm không ngắt giữa chừng, chỉ xuống dòng ở dấu "·". Điện thoại: dòng tổng nằm cùng hàng cụm nút đổi cách xem (.cp-tot), không rớt xuống dưới
      const metaHtml = [`Tổng số: ${num(rows.length)}`, ...sumCols.map(c => `${c.label} ${(c.fmt || D.money)(D.sum(rows, r => Number(c.get(r)) || 0))}`)].map(t => `<span class="cp-mi">${esc(t)}</span>`).join('<i class="cp-dot"> · </i>');
      $('.cp-meta', host).innerHTML = metaHtml;
      $('.cp-tot', host).innerHTML = metaHtml;
      renderGrpBtns(rows);
      $('.colmenu', host).hidden = true;
      const ph = mq.matches;
      host.classList.toggle('lv-phone', ph);
      if (st.view === 'graph') renderGraph(rows);
      else if (st.view === 'pivot' && !ph) renderPivot(rows);
      else if (st.view === 'kanban' && cfg.card && !(ph && !st.groups.length)) renderKanban(rows); // điện thoại: thẻ không chia cột thì dùng thẻ gọn chung
      else if (ph) renderPhone(rows);
      else renderList(rows);
      renderSel();
      cfg.onRender?.(rows, host);
    }
    render();
    return { render, state: st };
  };
})();
