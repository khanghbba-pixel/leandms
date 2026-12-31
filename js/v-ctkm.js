// Bản 1.1.90: khuyến mãi áp vào đơn bán (đề xuất 5 anh Hai duyệt 29/12)
// Khung "Chương trình áp được" trong form đơn nháp. Không đổi gì nếu người dùng chưa bấm.
// Áp bằng đúng cơ chế sẵn có của dòng hàng: % CK, Giảm tiền (trên giá niêm yết trước, rồi CK1, CK2), dòng Hàng tặng giá 0.
// Dấu chương trình lưu ở ghi chú dòng "[KM001: giảm 100.000 ₫/cái]" và ở nguồn giá; không thêm cột dữ liệu.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num } = D;

  const KINDS = ['chiet_khau', 'giam_tien', 'tang_hang'];
  // Chương trình chỉ có 1 con số giảm / tặng; "mỗi cái" suy từ chữ trong tên, mô tả, ghi chú. Không ghi thì tính 1 lần cho cả đơn
  const PER_UNIT = /\/\s*(cái|chiếc|máy|sản phẩm|sp|bộ|cây|đôi)(?![\p{L}])|mỗi\s+(cái|chiếc|máy|sản phẩm|bộ|cây|đôi)(?![\p{L}])|cứ\s+mua/iu;
  // Giảm tiền nhập tay trên dòng không phải đại lý (chuỗi do nút "Giảm tiền" ghi)
  const HAND_OFF = /(^|\+ )giảm [\d.]+\s*₫(\/| cả dòng)/i;

  const round8 = x => Math.round(x * 1e8) / 1e8;
  const near = (a, b, d = 0.01) => Math.abs(a - b) <= d;
  const fq = q => String(Math.round(q * 1000) / 1000).replace('.', ',');
  const low = s => String(s || '').trim().toLowerCase();
  const tagOf = p => String(p.code || '').replace(/[[\]():·+]/g, '').trim() || 'CT' + p.id;
  const noteField = (p, key) => (new RegExp('(?:^|· )' + key + ': ([^·]+)').exec(p.note || '') || [])[1]?.trim() || '';
  const words = p => `${p.name || ''} ${p.description || ''} ${p.note || ''}`;
  const giftOf = (row, tag) => row.dataset.gift === tag || String(row.dataset.gift || '').startsWith(tag + ' · ');

  D.ctkm = { mount };

  function mount(api) {
    const { lines } = api;
    const box = document.createElement('section');
    box.className = 'ctkm'; box.hidden = true;
    box.setAttribute('aria-label', 'Chương trình áp được');
    const foot = lines.parentElement.querySelector('.doc-foot');
    foot.before(box);
    let canNote = false, last = '';

    const progs = () => (D.S.sales_programs || []).filter(p => KINDS.includes(p.kind));
    const byTag = () => new Map(progs().map(p => [tagOf(p), p]));
    const productOf = id => D.S.products.find(x => x.id === id);

    // ----- Điều kiện chương trình -----
    function inScope(p, pid) {
      const pr = productOf(pid);
      const model = low(noteField(p, 'Model'));
      const hasModel = model && model !== 'tất cả';
      // Nhóm hàng không đọc được (vd tên brand trên sheet không khớp) thì chỉ còn dựa vào model; không có model thì không áp cho dòng nào
      const lost = (p.apply === 'brand' && !p.brand_id) || (p.apply === 'categ' && !p.categ_id) || (p.apply === 'product' && !p.product_id);
      if (lost && !hasModel) return false;
      if (hasModel && p.apply !== 'product' && !(pr && (low(pr.sku) === model || low(pr.name).includes(model)))) return false;
      if (lost) return true;
      if (p.apply === 'categ' && p.brand_id && pr?.brand_id !== p.brand_id) return false;
      return D.programCheck({ ...p, min_qty: 0, min_amount: 0 }, { items: [{ product_id: pid, qty: 1, price: 0 }] }).ok;
    }
    function open(p) {
      const date = api.date();
      const c = D.S.customers.find(x => x.id === api.partnerId());
      if (p.state !== 'dang_chay' || (p.from_date && date < p.from_date) || (p.to_date && date > p.to_date) || !D.programFits(p, c)) return false;
      const excl = noteField(p, 'Loại trừ').split(/[,;]/).map(low).filter(Boolean);
      return !excl.includes(low(c.cust_group));
    }
    const perUnit = p => PER_UNIT.test(words(p));
    const value = p => (p.kind === 'chiet_khau' ? Number(p.reward_percent || 0) : p.kind === 'giam_tien' ? Number(p.reward_amount || 0) : Number(p.gift_qty || 1));

    // ----- Đọc dòng hàng -----
    const rowsAll = () => $$('.li', lines);
    function tagsOf(r) {
      if (r.dataset.km) { try { return JSON.parse(r.dataset.km); } catch (_) { /* đọc lại từ ghi chú */ } }
      const known = byTag(), out = {};
      const note = $('.line-note', r)?.value || '';
      for (const [, tag, desc] of note.matchAll(/\[([^[\]:]+): ([^\]]*)\]/g)) {
        if (!known.has(tag)) continue;
        if (/^CK /.test(desc)) out.ck = { t: tag, v: Number(desc.slice(3).replace('%', '').replace(',', '.')) || 0 };
        else if (/^giảm /.test(desc)) out.off = { t: tag, v: D.parseMoney(desc), mode: / cả dòng$/.test(desc) ? 'dong' : 'cai' };
      }
      // Máy chủ chưa lưu được ghi chú dòng: đọc từ nguồn giá
      const rule = r.dataset.rule || '';
      const c = /^([^:+]+): CK ([\d,]+)%/.exec(rule);
      if (!out.ck && c && known.has(c[1])) out.ck = { t: c[1], v: Number(c[2].replace(',', '.')) };
      const o = /[Gg]iảm ([\d.]+)\s*₫(\/[^()+]*| cả dòng) \(([^()]+)\)$/.exec(rule);
      if (!out.off && o && known.has(o[3])) out.off = { t: o[3], v: D.parseMoney(o[1]), mode: o[2] === ' cả dòng' ? 'dong' : 'cai' };
      return out;
    }
    function read(r) {
      const pid = Number(r.dataset.pid) || null;
      const qty = D.parseQty($('.qty', r).value), price = D.parseMoney($('.pr', r).value);
      const field = api.ckOf(r) || 0, tags = tagsOf(r), rule = r.dataset.rule || '';
      const policy = pid && api.dealerPolicy(api.dealerGroup());
      const group = r.dataset.group;
      const dealer = !!group || !!(policy && price > 0);
      const L = { r, pid, qty, price, dealer, tags, unit: r.dataset.unit || 'cái', name: $('.nm', r).value.trim(), field, ck: field, offAmt: 0, offMode: 'cai', hand: false };
      if (dealer) {
        const [ck1, cap] = group ? [Number(r.dataset.ck1), (api.dealerPolicy(group) || [0, 0])[1]] : policy;
        L.list = group ? Number(r.dataset.listPrice) : Math.round(price / (1 - ck1 / 100));
        L.cap = cap; L.group = group || api.dealerGroup();
        L.offAmt = Number(r.dataset.off) || 0; L.offMode = r.dataset.offMode === 'dong' ? 'dong' : 'cai';
        L.hand = L.offAmt > 0 && !tags.off;
      } else {
        L.list = price;
        const t = tags.off;
        if (t && rule.endsWith(`(${t.t})`) && price > 0 && qty > 0) {
          // CK trước khi giảm tiền: đang nhớ trên dòng, hoặc (đơn mới mở lại) suy ngược 1 lần từ số tiền ghi ở dấu chương trình rồi nhớ lại
          const each = t.mode === 'dong' ? t.v / qty : t.v;
          if (r.dataset.ckb == null || r.dataset.ckb === '') {
            const x = each >= price ? 0 : 100 - (100 - field) * price / (price - each);
            r.dataset.ckb = String(x < 0.001 ? 0 : round8(x));
          }
          const ck0 = Number(r.dataset.ckb);
          const money1 = ck0 >= 100 ? 0 : price * (1 - (100 - field) / (100 - ck0));
          L.ck = ck0; L.offMode = t.mode; L.offAmt = Math.round(t.mode === 'dong' ? money1 * qty : money1);
        } else if (HAND_OFF.test(rule)) L.hand = true;
      }
      L.gross = qty * L.list;
      return L;
    }

    // Dấu chương trình không còn đúng với số trên dòng (đổi sản phẩm, sửa tay) thì gỡ, để đơn in không ghi sai
    function cleanStale(r) {
      const L = read(r), t = L.tags, keep = { ...t };
      let drop = false;
      if (t.ck && !(near(L.ck, t.ck.v) && t.ck.v > 0)) { delete keep.ck; drop = true; }
      if (t.off) {
        const ok = L.dealer ? L.offAmt > 0 && near(L.offAmt, t.off.v, 1) && L.offMode === t.off.mode : (r.dataset.rule || '').endsWith(`(${t.off.t})`);
        if (!ok) { delete keep.off; drop = true; }
      }
      if (drop) { if (t.ck && !keep.ck) writeNote(r, t.ck.t, 'ck'); if (t.off && !keep.off) writeNote(r, t.off.t, 'off'); r.dataset.km = JSON.stringify(keep); }
      // Đổi số lượng / đơn giá: giữ đúng số tiền đã bấm áp (dòng thường lưu bằng % nên phải tính lại %; dòng đại lý đã lưu bằng tiền)
      const o = keep.off;
      if (o && !L.dealer && L.qty > 0 && (r.dataset.rule || '').endsWith(`(${o.t})`) && !near(L.offAmt, o.v, 1) && (o.mode === 'dong' ? o.v / L.qty : o.v) <= L.price) {
        write(read(r), { off: { amt: o.v, mode: o.mode, unit: L.unit, tag: o.t } });
      }
    }
    // Gọi đầu mỗi lần tính lại đơn, trước khi cộng tiền
    const sync = () => rowsAll().filter(r => !r.dataset.gift).forEach(cleanStale);
    function writeNote(r, tag, slot, desc) {
      const el = $('.line-note', r); if (!el) return;
      const head = slot === 'ck' ? 'CK ' : 'giảm ';
      const esc1 = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let s = el.value.replace(new RegExp(`\\s*\\[${esc1}: ${head}[^\\]]*\\]`, 'g'), '').trim();
      if (desc && canNote) s = `${s} [${tag}: ${desc}]`.trim();
      if (desc && s.length > 500) return;
      el.value = s; el.title = s;
    }

    // ----- Ghi vào dòng -----
    // Đổi ô CK (CK2 với đại lý) và / hoặc tiền giảm của 1 dòng. ck: số % hoặc null (không đổi). off: {amt, mode, tag} | null (bỏ) | undefined (không đổi)
    function write(L, { ck = null, ckTag = null, off }) {
      const r = L.r;
      if (L.dealer) {
        api.activateDealer(r);
        if (ck != null) api.editLineCk(r, ck);
        if (off === null) { delete r.dataset.off; delete r.dataset.offMode; }
        else if (off) { r.dataset.off = String(Math.round(off.amt)); r.dataset.offMode = off.mode; }
        r.dataset.manual = '1';
        return;
      }
      const ck0 = ck != null ? ck : L.ck;
      const old = r.dataset.rule || '';
      let part = old.replace(/(^| \+ )[Gg]iảm [^+]*$/, '');
      if (ck != null) part = ckTag ? `${ckTag}: CK ${D.pctTxt(ck)}%` : '';
      let o = off;
      if (o === undefined) o = L.tags.off && L.offAmt ? { amt: L.offAmt, mode: L.offMode, tag: L.tags.off.t } : null;
      let pct = ck0, offTxt = '';
      if (o) {
        const each = o.mode === 'dong' ? o.amt / L.qty : o.amt;
        pct = 100 - (L.price - each) / L.price * (100 - ck0);
        offTxt = `${part ? 'giảm' : 'Giảm'} ${money(o.amt)}${o.mode === 'dong' ? ' cả dòng' : '/' + L.unit} (${o.tag})`;
        r.dataset.ckb = String(ck0);
      } else delete r.dataset.ckb;
      api.setCk(r, round8(pct));
      r.dataset.rule = [part, offTxt].filter(Boolean).join(' + ');
      r.dataset.manual = '1';
      // Không còn gì của chương trình: trả dòng về chiết khấu theo bảng giá / chính sách
      if (!r.dataset.rule && !pct) { delete r.dataset.manual; api.applyRule(r); }
    }
    const offDesc = o => `giảm ${money(o.amt)}${o.mode === 'dong' ? ' cả dòng' : '/' + o.unit}`;

    // ----- Tính xem bấm Áp dụng thì đổi gì -----
    const capOk = (L, ck2, each) => !L.dealer || (L.list > 0 && ck2 + each / L.list * (100 - ck2) <= L.cap + 1e-6);
    const capMsg = L => `Vượt mức giảm thêm tối đa ${num(L.cap)}% của nhóm ${L.group}`;
    function plan(p, ls) {
      const tag = tagOf(p), v = value(p), changes = [], why = [];
      let gift = null;
      // GY_1226_1267: chương trình đã quy ra tiền giảm trên dòng thì không áp thêm lần nữa
      if (p.kind !== 'giam_tien' && ls.some(L => L.tags.off?.t === tag)) return { changes, gift, why };
      if (p.kind === 'chiet_khau') {
        ls.forEach(L => {
          const mine = L.tags.ck?.t === tag;
          const base = L.tags.ck ? Number(L.tags.ck.base || 0) : L.ck;
          if (mine && near(L.ck, v)) return;
          if (!mine && (L.tags.ck ? L.ck >= v : base >= v - 1e-9)) { why.push(`${L.name} đang CK ${D.pctTxt(L.ck)}%, không thấp hơn`); return; }
          if (!L.dealer && L.hand) { why.push(`${L.name} đang giảm tiền nhập tay, xoá ô % CK trước`); return; }
          const each = L.offMode === 'dong' ? L.offAmt / (L.qty || 1) : L.offAmt;
          if (!capOk(L, v, each)) { why.push(capMsg(L)); return; }
          changes.push({ L, ck: v, base });
        });
      } else if (p.kind === 'giam_tien') {
        const each = perUnit(p), total = ls.reduce((s, L) => s + L.gross, 0);
        // Cả đơn đang giảm đúng số tiền rồi thì thôi, dù chia lại theo dòng có khác
        if (!each && near(ls.reduce((s, L) => s + (L.tags.off?.t === tag ? L.offAmt : 0), 0), v, 2)) return { changes, gift, why };
        let rest = v, blocked = false;
        ls.forEach((L, i) => {
          const share = each ? v : i === ls.length - 1 ? rest : Math.round(v * L.gross / (total || 1));
          rest -= share;
          const o = { amt: share, mode: each ? 'cai' : 'dong', unit: L.unit, tag };
          const perOne = each ? share : share / (L.qty || 1);
          let err = '';
          if (L.hand) err = `${L.name} đã giảm tiền nhập tay, bỏ giảm tiền đó trước`;
          else if (perOne > L.list) err = `${L.name}: tiền giảm lớn hơn đơn giá`;
          else if (!capOk(L, L.dealer ? L.ck : 0, perOne)) err = capMsg(L);
          if (err) { why.push(err); blocked = true; return; }
          if (L.tags.off?.t === tag && L.offMode === o.mode && near(L.offAmt, share, 1)) return;
          if (share > 0) changes.push({ L, off: o });
        });
        // Số tiền giảm cả đơn thì áp đủ hoặc không áp
        if (!each && blocked) changes.length = 0;
      } else {
        const qty = ls.reduce((s, L) => s + L.qty, 0);
        const need = perUnit(p) ? Math.floor(qty / Math.max(1, Number(p.min_qty || 1))) * v : v;
        const have = rowsAll().filter(r => giftOf(r, tag)).reduce((s, r) => s + D.parseQty($('.qty', r).value), 0);
        if (need > 0 && !near(have, need, 0.001)) gift = { need, have };
      }
      return { changes, gift, why: [...new Set(why)] };
    }

    // ----- Bấm -----
    function apply(p, ls) {
      const tag = tagOf(p), pl = plan(p, ls);
      pl.changes.forEach(c => {
        const keep = { ...c.L.tags };
        if (c.ck != null) {
          if (keep.ck) writeNote(c.L.r, keep.ck.t, 'ck');
          keep.ck = { t: tag, v: c.ck, base: c.base };
          write(c.L, { ck: c.ck, ckTag: tag });
          writeNote(c.L.r, tag, 'ck', `CK ${D.pctTxt(c.ck)}%`);
        } else {
          if (keep.off) writeNote(c.L.r, keep.off.t, 'off');
          keep.off = { t: tag, v: Math.round(c.off.amt), mode: c.off.mode };
          write(c.L, { off: c.off });
          writeNote(c.L.r, tag, 'off', offDesc(c.off));
        }
        c.L.r.dataset.km = JSON.stringify(keep);
      });
      if (pl.gift) addGift(p, ls, pl.gift.need);
      api.changed();
    }
    function addGift(p, ls, need) {
      const tag = tagOf(p), had = rowsAll().filter(r => giftOf(r, tag));
      if (had.length) { $('.qty', had[0]).value = fq(need); had.slice(1).forEach(r => r.remove()); return; }
      const g = p.gift_product_id && productOf(p.gift_product_id);
      const nr = api.addLine({ ...(g ? { product_id: g.id, product_name: g.name, unit: g.unit } : {}), qty: need, price: 0, discount: 0, gift: `${tag} · ${p.name}` });
      ls[ls.length - 1].r.after(nr);
      // Chương trình không ghi sẵn hàng tặng: dòng quà chọn sản phẩm xong vẫn giá 0
      if (!g) { nr.dataset.gk = '1'; setTimeout(() => $('.nm', nr)?.focus(), 30); D.toast('Chọn hàng tặng ở dòng vừa thêm'); }
    }
    function remove(tag) {
      rowsAll().forEach(r => {
        if (giftOf(r, tag)) { r.remove(); return; }
        const t = tagsOf(r);
        if (t.ck?.t !== tag && t.off?.t !== tag) return;
        const keep = { ...t };
        if (t.off?.t === tag) { write(read(r), { off: null }); writeNote(r, tag, 'off'); delete keep.off; r.dataset.km = JSON.stringify(keep); }
        if (t.ck?.t === tag) {
          write(read(r), { ck: Number(t.ck.base || 0), ckTag: null });
          writeNote(r, tag, 'ck'); delete keep.ck; r.dataset.km = JSON.stringify(keep);
        }
      });
      if (!rowsAll().length) api.addLine({});
      api.changed();
    }
    function addQty(ls, n) {
      const L = ls.slice().sort((a, b) => b.qty - a.qty)[0];
      const q = $('.qty', L.r);
      q.value = fq(L.qty + n);
      q.dispatchEvent(new Event('input', { bubbles: true }));
      q.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ----- Vẽ khung -----
    function benefit(p) {
      if (p.kind === 'chiet_khau') return `chiết khấu ${D.pctTxt(p.reward_percent)}%`;
      if (p.kind === 'giam_tien') return `giảm ${money(p.reward_amount)}${perUnit(p) ? ' mỗi cái' : ' trên đơn'}`;
      const g = p.gift_product_id && productOf(p.gift_product_id);
      return `tặng ${num(value(p))} ${g ? `${g.unit || ''} ${g.name}` : 'hàng (tự chọn)'}${perUnit(p) && Number(p.min_qty) > 0 ? ` mỗi ${num(p.min_qty)} cái` : ''}`;
    }
    function cond(p) {
      const max = D.parseQty(noteField(p, 'SL tối đa'));
      const q = Number(p.min_qty) ? (max ? `mua ${num(p.min_qty)} đến ${num(max)}` : `mua từ ${num(p.min_qty)}`) : max ? `mua tối đa ${num(max)}` : '';
      return [q, Number(p.min_amount) ? `từ ${money(p.min_amount)}` : ''].filter(Boolean).join(', ');
    }
    function items() {
      const all = rowsAll();
      const read1 = all.filter(r => !r.dataset.gift).map(read).filter(L => L.pid && L.qty > 0 && L.price > 0);
      const used = new Set();
      all.forEach(r => {
        if (r.dataset.gift) { const t = String(r.dataset.gift).split(' · ')[0]; used.add(t); return; }
        const t = tagsOf(r); if (t.ck) used.add(t.ck.t); if (t.off) used.add(t.off.t);
      });
      return progs().map(p => {
        const tag = tagOf(p), applied = used.has(tag);
        const ls = read1.filter(L => inScope(p, L.pid));
        const it = { p, tag, applied, ls, ok: false, near: null };
        if (!(value(p) > 0) || !open(p) || !ls.length) return applied ? it : null;
        const qty = ls.reduce((s, L) => s + L.qty, 0);
        // Giá trị hàng tính trước khuyến mãi của chính chương trình này, để áp xong không tự rớt điều kiện
        const amt = ls.reduce((s, L) => s + Math.round(L.gross * (1 - (L.tags.ck?.t === tag ? Number(L.tags.ck.base || 0) : L.ck) / 100)), 0);
        const max = D.parseQty(noteField(p, 'SL tối đa'));
        const thieuSl = Math.max(0, Number(p.min_qty || 0) - qty), thieuTien = Math.max(0, Number(p.min_amount || 0) - amt);
        if (max && qty > max) return applied ? it : null;
        if (thieuSl || thieuTien) { it.near = { sl: thieuSl, tien: thieuTien, unit: ls[0].unit }; return it; }
        it.ok = true; it.plan = plan(p, ls);
        return it;
      }).filter(Boolean).sort((a, b) => b.applied - a.applied || b.ok - a.ok || String(a.tag).localeCompare(String(b.tag)));
    }
    function rowHtml(it, i) {
      const { p, applied, ok, plan: pl, near: n } = it;
      const can = ok && (pl.changes.length || pl.gift);
      let st = '', cls = '';
      if (applied && !ok) { st = 'Đang áp nhưng đơn không còn đủ điều kiện'; cls = 'warn'; }
      else if (applied) { st = can ? 'Đơn đã đổi, bấm Cập nhật để tính lại' : 'Đã áp vào đơn'; cls = can ? 'warn' : 'good'; if (pl.why.length) st += '. ' + pl.why.join('. '); }
      else if (n) st = `Mua thêm ${[n.sl ? `${num(n.sl)} ${n.unit}` : '', n.tien ? `${money(n.tien)} hàng` : ''].filter(Boolean).join(' và ')} để được ${benefit(p)}`;
      else if (pl.why.length) { st = pl.why.join('. '); cls = 'warn'; }
      else if (!can) st = 'Đơn đã có đủ ưu đãi này';
      const btn = [
        can ? `<button type="button" class="btn sm primary" data-km-ap="${i}">${applied ? 'Cập nhật' : 'Áp dụng'}</button>` : '',
        applied ? `<button type="button" class="btn sm" data-km-bo="${i}">Bỏ</button>` : '',
        !applied && n?.sl ? `<button type="button" class="btn sm tint" data-km-sl="${i}">Thêm ${num(n.sl)}</button>` : ''
      ].join('');
      const sub = [p.code, benefit(p), cond(p)].filter(Boolean).join(' · ');
      return `<div class="ctkm-row${applied ? ' on' : ''}"><div class="ctkm-m"><b>${esc(p.name)}</b><span class="ctkm-sub">${esc(sub)}</span>${st ? `<span class="ctkm-st ${cls}">${esc(st)}</span>` : ''}</div>${btn ? `<div class="ctkm-a">${btn}</div>` : ''}</div>`;
    }

    // ----- GY_1226_1267: bảng Giảm tiền của một dòng, mỗi chương trình tự quy ra số tiền giảm -----
    // Mua tặng: số lượng trên dòng đã gồm hàng tặng, tiền giảm bằng giá của số hàng tặng đó
    function choDong(r) {
      const L = read(r); if (!L.pid || !(L.qty > 0) || !(L.price > 0)) return [];
      return progs().filter(p => value(p) > 0 && open(p) && inScope(p, L.pid)).map(p => {
        const v = value(p), per = perUnit(p), min = Math.max(p.kind === 'tang_hang' ? 1 : 0, Number(p.min_qty) || 0), max = D.parseQty(noteField(p, 'SL tối đa'));
        const it = { tag: tagOf(p), ten: p.name, phu: [p.code, benefit(p), cond(p)].filter(Boolean).join(' · '), ok: false, chu: '' };
        const thieu = min - L.qty, tien = Number(p.min_amount || 0) - L.gross;
        if (thieu > 0) { it.chu = `Mua thêm ${num(thieu)} ${L.unit} để được áp`; it.them = min; return it; }
        if (tien > 0) { it.chu = `Mua thêm ${money(tien)} để được áp`; return it; }
        if (max && L.qty > max) { it.chu = `Chỉ áp khi mua tối đa ${num(max)}`; return it; }
        it.ok = true; it.sl = L.qty; it.mode = 'cai';
        if (p.kind === 'giam_tien') { it.amt = v; if (!per) it.mode = 'dong'; it.chu = per ? `${num(L.qty)} × ${money(v)} = ${money(v * L.qty)}` : `Giảm ${money(v)} cho cả dòng`; }
        else if (p.kind === 'chiet_khau') { it.amt = Math.round(L.list * v / 100); it.chu = `${D.pctTxt(v)}% của ${money(L.list)} = ${money(it.amt)} mỗi ${L.unit}`; }
        else {
          const g = p.gift_product_id && productOf(p.gift_product_id), cung = !g || g.id === L.pid;
          let so;
          if (cung) { const goi = min + v; it.sl = Math.max(L.qty, goi); so = per ? Math.floor(it.sl / goi) * v : v; }
          else so = per ? Math.floor(L.qty / min) * v : v;
          const gia = cung ? L.list : Number(g.price) || 0;
          it.mode = 'dong'; it.amt = so * gia;
          it.chu = `${cung ? (it.sl !== L.qty ? `Số lượng thành ${num(it.sl)}, trong đó tặng ${num(so)}` : `Trong ${num(it.sl)} ${L.unit} có ${num(so)} tặng`) : `Quà ${num(so)} ${g.name}`}: giảm ${num(so)} × ${money(gia)} = ${money(it.amt)}`;
        }
        return it;
      }).sort((a, b) => b.ok - a.ok);
    }
    function apDong(r, it) {
      const L = read(r), keep = { ...L.tags };
      if (L.hand && !L.dealer) L.ck = Number(r.dataset.ckb) || 0;
      if (keep.off) writeNote(r, keep.off.t, 'off');
      const o = { amt: it.amt, mode: it.mode, unit: L.unit, tag: it.tag };
      keep.off = { t: it.tag, v: it.amt, mode: it.mode };
      write(L, { off: o }); writeNote(r, it.tag, 'off', offDesc(o));
      r.dataset.km = JSON.stringify(keep);
      api.changed();
    }

    let shown = [];
    function refresh() {
      if (!box.isConnected) return;
      shown = api.partnerId() ? items() : [];
      const html = shown.length ? `<h3>Chương trình áp được <span class="c">${num(shown.length)}</span></h3>${shown.map(rowHtml).join('')}` : '';
      box.hidden = !html;
      if (html !== last) { box.innerHTML = html; last = html; }
    }
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      // Đọc lại dòng hàng lúc bấm, không dùng số đã vẽ
      const tag = shown[Number(d.kmAp ?? d.kmBo ?? d.kmSl)]?.tag;
      const it = items().find(x => x.tag === tag); if (!it) return refresh();
      if (d.kmAp != null && it.ok) apply(it.p, it.ls);
      else if (d.kmBo != null) remove(it.tag);
      else if (d.kmSl != null && it.near?.sl) addQty(it.ls, it.near.sl);
    });
    D.Store.hasCol('order_items', 'note').then(c => { canNote = c; }).catch(() => {});

    return { refresh, sync, choDong, apDong };
  }
})();
