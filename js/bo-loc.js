// Thanh lọc dùng chung cho các trang báo cáo (GY_1226_1121..1123, 1132, 1134): một dòng nói đang xem gì, chạm phễu mở bảng chọn.
// D.boLoc(khung, { tieuDe, nhom: [{ k, ten, ds: [[giá trị, chữ]], dai }], chon: {k: giá trị}, phu, xong(chon) })
(() => {
  const D = window.DMS, { esc, $, $$ } = D;
  D.boLoc = (host, { tieuDe = 'Bộ lọc', nhom, chon, phu = '', xong }) => {
    const ten = g => (g.ds.find(([x]) => String(x) === String(chon[g.k] ?? '')) || g.ds[0] || ['', ''])[1];
    host.innerHTML = `<button type="button" class="db-loc" aria-label="${esc(tieuDe)}"><span><b>${nhom.filter(g => !g.an).map(g => esc(String(ten(g)).replace(/ \(.*\)$/, ''))).join(' · ')}</b>${phu ? `<small>${esc(phu)}</small>` : ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button>`;
    $('button', host).onclick = () => {
      const c = { ...chon };
      D.sheet({
        title: tieuDe, submit: 'Xem',
        body: nhom.map(g => (g.dai ? `<label class="field lk-nhom"><span>${esc(g.ten)}</span><select data-s="${g.k}">${g.ds.map(([x, t]) => `<option value="${esc(x)}" ${String(c[g.k] ?? '') === String(x) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`
          : `<div class="lk-nhom"><span>${esc(g.ten)}</span><div>${g.ds.map(([x, t]) => `<button type="button" data-k="${g.k}" data-x="${esc(x)}" aria-pressed="${String(c[g.k] ?? '') === String(x)}">${esc(t)}</button>`).join('')}</div></div>`)).join(''),
        onOpen: f => {
          $$('[data-k]', f).forEach(b => { b.onclick = () => { c[b.dataset.k] = b.dataset.x; $$(`[data-k="${b.dataset.k}"]`, f).forEach(z => z.setAttribute('aria-pressed', String(z === b))); }; });
          $$('[data-s]', f).forEach(s => { s.onchange = () => { c[s.dataset.s] = s.value; }; });
        },
        onSubmit: () => { setTimeout(() => xong(c)); return true; }
      });
    };
  };
  // Ô số tóm tắt: [[nhãn, số, dòng phụ, màu]]
  D.oSo = ds => `<div class="o-so" style="--n:${ds.length}">${ds.map(([t, n, p, m]) => `<div${m ? ` class="${m}"` : ''}><span>${esc(t)}</span><b class="num">${n}</b>${p ? `<small>${esc(p)}</small>` : ''}</div>`).join('')}</div>`;
})();
