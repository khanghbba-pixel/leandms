// Thao tác hàng loạt trên dòng hàng của đơn bán, đơn mua, phiếu kho:
// tick dòng rồi Đặt số lượng (mặc định chép từ dòng đầu), Đặt CK %, Nhân bản, Gộp dòng trùng, Tách dòng, Xoá.
// Dùng: const lt = D.lineTools({ head, lines, addLine, read, onChange, disc }); gọi lt.decorate(row) trong addLine.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, num } = D;
  const fq = q => String(Math.round(q * 1000) / 1000).replace('.', ',');

  D.lineTools = o => {
    const { head, lines } = o;
    head.classList.add('sel');
    head.insertAdjacentHTML('afterbegin', '<span class="lsel-h"><input type="checkbox" aria-label="Chọn tất cả dòng"></span>');
    const all = $('input', head);
    const bar = document.createElement('div');
    bar.className = 'lbar'; bar.hidden = true;
    lines.before(bar);

    const rows = () => $$('.li', lines);
    const picked = () => rows().filter(r => $('.lsel', r)?.checked);
    const qtyOf = r => D.parseQty($('.qty', r).value);
    const done = msg => { rows().forEach(r => { const c = $('.lsel', r); if (c) c.checked = false; r.classList.remove('on'); }); sync(); o.onChange(); if (msg) D.toast(msg); };

    const askNum = (title, sub, label, val, apply) => D.m2oDialog({
      title, submit: 'Áp dụng',
      body: `<p class="muted" style="margin:-4px 0 12px">${esc(sub)}</p><label class="field"><span>${esc(label)}</span><input name="v" class="money" inputmode="decimal" value="${esc(val)}"></label>`,
      onOpen: f => setTimeout(() => f.v.select(), 40),
      onSubmit: f => { const x = D.parseQty(f.v.value); if (!(x >= 0)) { D.toast('Nhập một số hợp lệ', 'bad'); return false; } return apply(x) !== false; }
    });

    const acts = [
      { k: 'qty', t: 'Đặt số lượng', run: ps => askNum('Đặt số lượng', `Áp cho ${ps.length} dòng đã chọn. Mặc định lấy số lượng của dòng đầu tiên.`, 'Số lượng', fq(qtyOf(ps[0])), x => {
        if (!x) { D.toast('Số lượng phải lớn hơn 0', 'bad'); return false; }
        ps.forEach(r => { $('.qty', r).value = fq(x); o.onQty?.(r); }); done(`Đã đặt số lượng ${fq(x)} cho ${ps.length} dòng`);
      }) },
      ...(o.disc ? [{ k: 'ck', t: 'Đặt CK %', run: ps => askNum('Đặt chiết khấu dòng', `Áp cho ${ps.length} dòng đã chọn. Để 0 để bỏ chiết khấu.`, 'Chiết khấu %', fq(D.parseQty($('.ck', ps[0]).value) || 0), x => {
        if (x > 100) { D.toast('Chiết khấu tối đa 100%', 'bad'); return false; }
        ps.forEach(r => {
          if (o.onDiscount) o.onDiscount(r, x);
          else { $('.ck', r).value = x ? fq(x) : ''; r.dataset.manual = '1'; r.dataset.rule = ''; r.dataset.ckx = ''; }
        }); done(`Đã đặt chiết khấu ${fq(x)}% cho ${ps.length} dòng`);
      }) }] : []),
      { k: 'dup', t: 'Nhân bản', run: ps => {
        ps.forEach(r => { const nr = o.addLine(o.read(r)); r.after(nr); });
        done(`Đã nhân bản ${ps.length} dòng`);
      } },
      { k: 'merge', t: 'Gộp dòng trùng', run: ps => {
        // Gộp dòng cùng sản phẩm, cùng giá, cùng chiết khấu: cộng số lượng vào dòng đầu
        const keyOf = it => [it.product_id || 'n:' + (it.product_name || '').trim().toLowerCase(), it.price ?? it.unit_cost ?? '', it.discount || 0].join('|');
        const groups = new Map();
        ps.forEach(r => { const it = o.read(r); if (!it.product_id && !(it.product_name || '').trim()) return; const baseKey = keyOf(it), k = o.mergeKey?.(r, baseKey, it) || baseKey; (groups.get(k) || groups.set(k, []).get(k)).push(r); });
        let n = 0;
        groups.forEach(g => { if (g.length < 2) return; const tot = g.reduce((s, r) => s + qtyOf(r), 0); $('.qty', g[0]).value = fq(tot); o.onQty?.(g[0]); g.slice(1).forEach(r => { r.remove(); n++; }); });
        if (!n) return D.toast('Các dòng đã chọn không có sản phẩm trùng (cùng giá, cùng chiết khấu) để gộp', 'bad');
        done(`Đã gộp, bớt ${n} dòng trùng`);
      } },
      { k: 'split', t: 'Tách dòng', run: ps => {
        if (ps.length !== 1) return D.toast('Chọn đúng 1 dòng để tách', 'bad');
        const r = ps[0], q = qtyOf(r);
        if (!(q > 1)) return D.toast('Dòng cần số lượng lớn hơn 1 mới tách được', 'bad');
        askNum('Tách dòng', `Dòng hiện có ${fq(q)}. Nhập số lượng chuyển sang dòng mới, phần còn lại giữ ở dòng cũ.`, 'Số lượng dòng mới', fq(Math.floor(q / 2)), x => {
          if (!(x > 0 && x < q)) { D.toast(`Nhập số lớn hơn 0 và nhỏ hơn ${fq(q)}`, 'bad'); return false; }
          $('.qty', r).value = fq(q - x); o.onQty?.(r);
          const nr = o.addLine({ ...(o.onSplit ? o.onSplit(r, q, x) : o.read(r)), qty: x }); r.after(nr); o.onQty?.(nr);
          done(`Đã tách thành ${fq(q - x)} và ${fq(x)}`);
        });
      } },
      { k: 'del', t: 'Xoá', danger: true, run: ps => {
        ps.forEach(r => r.remove());
        if (!rows().length) o.addLine({});
        done(`Đã xoá ${ps.length} dòng`);
      } }
    ];

    function sync() {
      const ps = picked(), n = ps.length, total = rows().length;
      all.checked = n > 0 && n === total; all.indeterminate = n > 0 && n < total;
      rows().forEach(r => r.classList.toggle('on', !!$('.lsel', r)?.checked));
      bar.hidden = !n;
      if (!n) { bar.innerHTML = ''; return; }
      const sumQ = ps.reduce((s, r) => s + qtyOf(r), 0);
      bar.innerHTML = `<span class="sel-n"><b>${num(n)}</b> dòng · SL ${fq(sumQ)}</span><button type="button" class="linkbtn" data-lnone>Bỏ chọn</button>
        <span class="sel-acts">${acts.map((a, i) => `<button type="button" class="btn sm ${a.danger ? 'danger' : i === 0 ? 'primary' : ''}" data-la="${i}">${a.t}</button>`).join('')}</span>`;
      $('[data-lnone]', bar).onclick = () => done();
      $$('[data-la]', bar).forEach(b => { b.onclick = () => acts[+b.dataset.la].run(picked()); });
    }
    all.onchange = () => { rows().forEach(r => { const c = $('.lsel', r); if (c) c.checked = all.checked; }); sync(); };

    return {
      decorate: row => {
        row.classList.add('sel');
        row.insertAdjacentHTML('afterbegin', '<input type="checkbox" class="lsel" aria-label="Chọn dòng">');
        $('.lsel', row).onchange = sync;
        return row;
      },
      sync
    };
  };
})();
