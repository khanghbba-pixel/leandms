// Thanh lọc dùng chung cho các trang báo cáo (GY_1226_1121..1123, 1132, 1134): một dòng nói đang xem gì, chạm phễu mở bảng chọn.
// D.boLoc(khung, { tieuDe, nhom: [{ k, ten, ds: [[giá trị, chữ]], dai }], chon: {k: giá trị}, phu, xong(chon) })
(() => {
  const D = window.DMS, { esc, $, $$ } = D;
  D.boLoc = (host, { tieuDe = 'Bộ lọc', nhom, chon, phu = '', xong }) => {
    const ten = g => (g.ds.find(([x]) => String(x) === String(chon[g.k] ?? '')) || g.ds[0] || ['', ''])[1];
    host.innerHTML = `<button type="button" class="db-loc" aria-label="${esc(tieuDe)}"><span><b>${nhom.filter(g => !g.an).map(g => esc(String(ten(g)).replace(/ \(.*\)$/, ''))).join(' · ')}</b>${phu ? `<small>${esc(phu)}</small>` : ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button>`;
    $('button', host).onclick = () => D.moLoc({ tieuDe, nhom, chon, xong });
  };
  // Bảng chọn của bộ lọc. Có `goc` (giá trị lúc chưa lọc) thì thêm nút Bỏ lọc
  D.moLoc = ({ tieuDe = 'Bộ lọc', nhom, chon, xong, goc = null }) => {
    const c = { ...chon }, dangLoc = goc && nhom.some(g => String(c[g.k] ?? '') !== String(goc[g.k] ?? ''));
    D.sheet({
      title: tieuDe, submit: 'Xem', danger: dangLoc ? { label: 'Bỏ lọc', run: () => { setTimeout(() => xong({ ...c, ...goc })); return true; } } : null,
      body: nhom.map(g => (g.dai ? `<label class="field lk-nhom"><span>${esc(g.ten)}</span><select data-s="${g.k}">${g.ds.map(([x, t]) => `<option value="${esc(x)}" ${String(c[g.k] ?? '') === String(x) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`
        : `<div class="lk-nhom"><span>${esc(g.ten)}</span><div>${g.ds.map(([x, t]) => `<button type="button" data-k="${g.k}" data-x="${esc(x)}" aria-pressed="${String(c[g.k] ?? '') === String(x)}">${esc(t)}</button>`).join('')}</div></div>`)).join(''),
      onOpen: f => {
        $$('[data-k]', f).forEach(b => { b.onclick = () => { c[b.dataset.k] = b.dataset.x; $$(`[data-k="${b.dataset.k}"]`, f).forEach(z => z.setAttribute('aria-pressed', String(z === b))); }; });
        $$('[data-s]', f).forEach(s => { s.onchange = () => { c[s.dataset.s] = s.value; }; });
      },
      onSubmit: () => { setTimeout(() => xong(c)); return true; }
    });
  };
  // GY_1226_1257: ô chọn thành hàng nút, chạm một lần là xong; ô select vẫn còn phía sau để form đọc như cũ
  D.oChon = (sel, kieu = '') => {
    if (!sel || sel._ve) return;
    const w = document.createElement('div'); w.className = 'oc ' + kieu; w.setAttribute('role', 'group');
    w.setAttribute('aria-label', sel.getAttribute('aria-label') || sel.closest('.field')?.querySelector('span')?.textContent || '');
    const buoc = kieu === 'buoc' && !sel.disabled;
    const ve = sel._ve = () => { const i = sel.selectedIndex, n = sel.options.length; w.innerHTML = buoc ? `<button type="button" data-v="${esc(sel.options[Math.max(0, i - 1)]?.value)}" ${i <= 0 ? 'disabled' : ''} aria-label="Lùi">‹</button><b>${esc(sel.options[i]?.text || '')}</b><button type="button" data-v="${esc(sel.options[Math.min(n - 1, i + 1)]?.value)}" ${i >= n - 1 ? 'disabled' : ''} aria-label="Tới">›</button>` : [...sel.options].filter(o => !sel.disabled || o.selected).map(o => `<button type="button" data-v="${esc(o.value)}" aria-pressed="${o.selected}" ${sel.disabled ? 'disabled' : ''}>${esc(o.text)}</button>`).join(''); };
    w.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; e.preventDefault(); if (b.getAttribute('aria-pressed') === 'true') return; sel.value = b.dataset.v; ve(); sel.dispatchEvent(new Event('change', { bubbles: true })); };
    sel.classList.add('oc-an'); sel.tabIndex = -1; sel.after(w); ve();
  };
  // Ô số giãn theo số chữ đang gõ
  D.oGian = (inp, min = 9) => { const g = () => { inp.style.width = `calc(${Math.max(min, (inp.value || inp.placeholder || '').length + 1)}ch + 20px)`; }; inp.addEventListener('input', g); inp.addEventListener('blur', () => setTimeout(g)); g(); return g; };
  // GY_1226_1236, 1237: bảng xếp hạng: thứ tự, tên, tỷ trọng trên tổng, số tiền
  D.xepHang = (ds, toi = 6) => {
    const xep = ds.filter(x => x.v > 0).sort((a, b) => b.v - a.v), tong = xep.reduce((s, x) => s + x.v, 0);
    if (!xep.length) return '<p class="small muted">Chưa mua</p>';
    return `<ol class="xh">${xep.slice(0, toi).map((x, i) => { const p = x.v / tong * 100, pt = p < 1 ? 'dưới 1%' : Math.round(p) + '%'; const than = `<i>${i + 1}</i><span class="xh-t">${esc(x.ten)}<small>${x.phu ? esc(x.phu) + ' · ' : ''}${pt}</small></span><b class="num">${D.money(x.v)}</b><span class="xh-v"><s style="width:${Math.max(2, Math.round(x.v / xep[0].v * 100))}%"></s></span>`; return `<li>${x.href ? `<a href="${x.href}">${than}</a>` : `<div>${than}</div>`}</li>`; }).join('')}</ol>${xep.length > toi ? `<p class="small muted xh-c">Còn ${D.num(xep.length - toi)} mục khác</p>` : ''}`;
  };
  // GY_1226_1245: anh Hai tự chọn bộ màu cho bốn ô ở Trang chủ, nhớ trên từng máy
  const BO = { pro: 'Chuyên nghiệp', navy: 'Xanh navy', keo: 'Kẹo ngọt', ngoc: 'Ngọc', bien: 'Biển', hoang: 'Hoàng hôn', kem: 'Kem dịu', tuoi: 'Tươi đậm' }, KHOA = 'leandms-mau-o', goc = document.documentElement;
  const dangO = () => { try { const x = localStorage.getItem(KHOA); return BO[x] ? x : ''; } catch (_) { return ''; } };
  const datO = () => { const x = dangO() || (goc.dataset.mau === 'diu' ? '' : 'pro'); if (x) goc.dataset.o = x; else delete goc.dataset.o; };
  datO(); new MutationObserver(datO).observe(goc, { attributes: true, attributeFilter: ['data-mau'] });
  D.chonMauO = () => D.sheet({
    title: 'Màu bốn ô', sub: 'Chạm để xem thử ngay, chỉ đổi trên máy này.',
    body: `<div class="mo-ds">${Object.entries(BO).map(([k, t]) => `<button type="button" data-mo="${k}" aria-pressed="${goc.dataset.o === k}"><span class="mo-o" data-o="${k}"><i></i><i></i><i></i><i></i></span>${t}</button>`).join('')}</div>`,
    onOpen: f => { $$('[data-mo]', f).forEach(b => { b.onclick = () => { try { localStorage.setItem(KHOA, b.dataset.mo); } catch (_) { goc.dataset.o = b.dataset.mo; return; } datO(); $$('[data-mo]', f).forEach(x => x.setAttribute('aria-pressed', String(x === b))); }; }); }
  });
  // Ô số tóm tắt: [[nhãn, số, dòng phụ, màu]]
  D.oSo = ds => `<div class="o-so" style="--n:${ds.length}">${ds.map(([t, n, p, m]) => `<div${m ? ` class="${m}"` : ''}><span>${esc(t)}</span><b class="num">${n}</b>${p ? `<small>${esc(p)}</small>` : ''}</div>`).join('')}</div>`;
})();
