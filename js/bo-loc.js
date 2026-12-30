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
  // GY_1226_1236, 1237: bảng xếp hạng: thứ tự, tên, tỷ trọng trên tổng, số tiền
  D.xepHang = (ds, toi = 6) => {
    const xep = ds.filter(x => x.v > 0).sort((a, b) => b.v - a.v), tong = xep.reduce((s, x) => s + x.v, 0);
    if (!xep.length) return '<p class="small muted">Chưa mua</p>';
    return `<ol class="xh">${xep.slice(0, toi).map((x, i) => { const p = x.v / tong * 100, pt = p < 1 ? 'dưới 1%' : Math.round(p) + '%'; const than = `<i>${i + 1}</i><span class="xh-t">${esc(x.ten)}<small>${x.phu ? esc(x.phu) + ' · ' : ''}${pt}</small></span><b class="num">${D.money(x.v)}</b><span class="xh-v"><s style="width:${Math.max(2, Math.round(x.v / xep[0].v * 100))}%"></s></span>`; return `<li>${x.href ? `<a href="${x.href}">${than}</a>` : `<div>${than}</div>`}</li>`; }).join('')}</ol>${xep.length > toi ? `<p class="small muted xh-c">Còn ${D.num(xep.length - toi)} mục khác</p>` : ''}`;
  };
  // Ô số tóm tắt: [[nhãn, số, dòng phụ, màu]]
  D.oSo = ds => `<div class="o-so" style="--n:${ds.length}">${ds.map(([t, n, p, m]) => `<div${m ? ` class="${m}"` : ''}><span>${esc(t)}</span><b class="num">${n}</b>${p ? `<small>${esc(p)}</small>` : ''}</div>`).join('')}</div>`;
})();
