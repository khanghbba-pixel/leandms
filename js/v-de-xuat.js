// Bản 1.1.90: 5 đề xuất anh Hai duyệt 29/12 (đề xuất 5, khuyến mãi trong đơn, nằm ở js/v-ctkm.js).
// 1 Hồ sơ còn thiếu, 2 Việc hôm nay, 3 Thu nợ và hẹn trả, 4 Gợi ý đặt hàng, 6 So giá đối thủ.
// Không thêm bảng hay cột: hẹn trả là hoạt động có tiêu đề bắt đầu "Hẹn trả", liên hệ xong ghi vào Trao đổi của khách.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  const demCau = k => { try { return JSON.parse(localStorage.getItem('leandms-dx-' + k)); } catch (_) { return null; } };
  const ghiCau = (k, v) => localStorage.setItem('leandms-dx-' + k, JSON.stringify(v));
  const cuaToi = c => D.isMgr() || c.salesperson_id === S.me.id || c.created_by === S.me.id;
  const khachXem = () => S.customers.filter(c => c.active !== false && cuaToi(c));
  const soDt = c => String(c?.phone || c?.contact_phone || '').replace(/[^\d+]/g, '');
  const soZalo = c => soDt(c).replace(/^\+?84/, '0').replace(/\D/g, '');
  const no = () => D.calc.ledger('customer');
  const tre = r => (r && r.balance > 0 ? D.agingLate(r) : 0);
  const henTra = () => (S.activities || []).filter(a => a.model === 'customer' && /^Hẹn trả/.test(a.summary || '') && !a.done);
  const congNgay = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return D.ymd(x); };
  const nutLienHe = (c, them = '') => {
    const t = soDt(c), z = soZalo(c);
    return `<div class="tc-nut">${t ? `<a class="m-goi" href="tel:${esc(t)}">${hinh('goi')}Gọi</a>` : ''}${z ? `<a class="m-tin" href="https://zalo.me/${z}" target="_blank" rel="noopener noreferrer">${hinh('tin')}Zalo</a>` : ''}${!t ? `<button type="button" class="m-hen" data-them-so="${c.id}">${hinh('sua')}Thêm số</button>` : ''}${them}</div>`;
  };
  const dau = (ten, phu, phai = '') => `<div class="page-head dx-dau"><div><h1>${ten}</h1><p class="sub">${phu}</p></div>${phai ? `<div class="acts">${phai}</div>` : ''}</div>`;
  const chon = (n, ds, cur, nhan) => `<span class="dx-chon-w"><span aria-hidden="true">${esc((ds.find(([k]) => String(k) === String(cur)) || ds[0])[1])}</span>${D.icon('down')}<select class="dx-chon" data-${n} aria-label="${nhan}">${ds.map(([k, t]) => `<option value="${k}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></span>`;
  const luuKhach = async (vals, loi) => {
    const ok = await D.attempt(() => D.Store.saveRow('customers', vals), loi);
    if (ok) await D.refresh(true);
    return ok;
  };

  // Hình nhỏ và chữ đầu tên dùng chung cho các trang chăm sóc khách
  const HINH = { goi: 'M6.500 3.500 9 4l1 4-2 1.500a11 11 0 0 0 6.500 6.500L16 14l4 1 .5 2.500c0 1.700-1.300 3-3 3C10 20 4 14 3.500 6.500c0-1.700 1.300-3 3-3z', tin: 'M4 5.500h16v11H11l-4.500 3.500v-3.500H4z', hen: 'M5 6h14v14H5zM5 10h14M9 3.500V7M15 3.500V7', so: 'M6 3.500h12v17l-3-2-3 2-3-2-3 2zM9 8.500h6M9 12.500h6', thu: 'M3.500 7h17v11h-17zM12 10a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5', xong: 'm5 12.500 4.500 4.500L19 7.500', ghim: 'M12 21c4-4.500 6-7.700 6-10.500a6 6 0 1 0-12 0C6 13.300 8 16.500 12 21zM12 8.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4', sua: 'M4.500 19.500h4L19 9l-4-4L4.500 15.500zM13 7l4 4' };
  const hinh = k => `<svg class="dx-h" viewBox="0 0 24 24" aria-hidden="true"><path d="${HINH[k]}"/></svg>`;

  // ---------- Điền nhanh hồ sơ một khách ----------
  function dienKhach(c, sau) {
    const mgr = D.isMgr();
    D.sheet({
      title: 'Bổ sung hồ sơ', sub: esc(c.name), submit: 'Lưu',
      body: `<div class="form-grid">
        <label class="field wide"><span>Điện thoại</span><input name="phone" type="tel" inputmode="tel" value="${esc(c.phone || '')}" placeholder="Vd 0912 345 678"></label>
        ${mgr ? `<label class="field"><span>Hạn mức tiền nợ</span><input name="debt_limit" class="money" inputmode="numeric" value="${D.fmtMoneyInput(c.debt_limit || '')}"></label>
        <label class="field"><span>Số ngày được nợ</span><input name="debt_days" inputmode="numeric" value="${esc(c.debt_days ?? '')}"></label>` : ''}
        ${D.coDonVi?.() ? `<label class="field wide"><span>Thuộc công ty</span><select name="don_vi"><option value="">Chưa chọn</option>${['TK', 'TPT'].map(x => `<option ${c.don_vi === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}</div>
        ${c.lat == null ? '<p class="small muted">Vị trí cửa hàng: bấm Ghim ở danh sách khi đang đứng tại cửa hàng.</p>' : ''}`,
      onOpen: f => D.moneyBlur(f),
      onSubmit: async f => {
        const v = { id: c.id };
        const p = f.phone.value.trim();
        if (p && p !== (c.phone || '')) v.phone = p;
        if (f.debt_limit && D.parseMoney(f.debt_limit.value) > 0) v.debt_limit = D.parseMoney(f.debt_limit.value);
        if (f.debt_days && f.debt_days.value.trim() !== '') v.debt_days = Math.max(0, Math.round(Number(f.debt_days.value) || 0));
        if (f.don_vi && f.don_vi.value) v.don_vi = f.don_vi.value;
        if (Object.keys(v).length === 1) return true;
        const ok = await luuKhach(v, 'Đã bổ sung hồ sơ');
        if (ok) sau();
        return ok;
      }
    });
  }
  const gan = (v, sau) => {
    $$('[data-them-so]', v).forEach(b => { b.onclick = () => dienKhach(S.customers.find(c => c.id === Number(b.dataset.themSo)), sau); });
  };

  // GY_0127_582, 585: phễu góc phải, lọc theo nhân viên và khách hàng
  const nutLoc = st => `<button type="button" class="btn vh-loc${st.nv || st.kh ? ' tint' : ''}" data-vh-loc aria-label="Lọc nhân viên, khách hàng"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6 7.500V19l-4-2v-4.500z"/></svg></button>`;
  const dangLoc = st => { const t = [st.nv ? (st.nv === '-' ? 'Chưa giao sales' : D.nameOf(st.nv)) : '', st.kh ? S.customers.find(c => String(c.id) === String(st.kh))?.name : ''].filter(Boolean).join(' · '); return t ? `<p class="vh-dang">Đang xem ${esc(t)} <button type="button" class="kt-link" data-vh-bo>Bỏ lọc</button></p>` : ''; };
  const quaLoc = (st, c) => (!st.nv || (st.nv === '-' ? !c.salesperson_id : c.salesperson_id === st.nv)) && (!st.kh || String(c.id) === String(st.kh));
  const ganLoc = (v, st, tieuDe, khach, ve) => {
    $('[data-vh-bo]', v)?.addEventListener('click', () => { st.nv = ''; st.kh = ''; ve(); });
    const n = $('[data-vh-loc]', v); if (n) n.onclick = () => D.moLoc({ tieuDe, chon: { nv: st.nv, kh: st.kh }, goc: { nv: '', kh: '' }, xong: c => { st.nv = c.nv; st.kh = c.kh; ve(); },
      nhom: [...(D.isMgr() ? [{ k: 'nv', ten: 'Nhân viên', dai: true, ds: [['', 'Tất cả nhân viên'], ...S.profiles.filter(p => p.active && p.role !== 'admin').map(p => [p.id, p.full_name]), ['-', 'Chưa giao sales']] }] : []), { k: 'kh', ten: 'Khách hàng', dai: true, ds: [['', 'Tất cả khách'], ...[...khach].sort((a, b) => a.name.localeCompare(b.name, 'vi')).map(c => [c.id, c.name])] }] });
  };

  // ================= 1. Hồ sơ còn thiếu =================
  const thieuKhach = c => [!soDt(c) && 'điện thoại', D.isMgr() && !Number(c.debt_limit) && 'hạn mức', D.coDonVi?.() && !c.don_vi && 'công ty', c.lat == null && 'vị trí'].filter(Boolean);
  function hoSo(v) {
    D.nav = 'ho-so-thieu';
    const st = D.filter('dx-hoso', { loai: 'khach', thieu: '', nv: '', kh: '' }); st.nv ??= ''; st.kh ??= '';
    const trongLoc = () => khachXem().filter(c => quaLoc(st, c));
    const ve = () => hoSo(v);
    const dsKh = trongLoc().map(c => ({ c, t: thieuKhach(c) })).filter(x => x.t.length && (!st.thieu || x.t.includes(st.thieu)))
      .sort((a, b) => (no()[b.c.id]?.balance || 0) - (no()[a.c.id]?.balance || 0));
    const dem = k => trongLoc().filter(c => thieuKhach(c).includes(k)).length;
    const TEN_HS = { 'điện thoại': 'Số điện thoại', 'hạn mức': 'Hạn mức nợ', 'công ty': 'Công ty', 'vị trí': 'Vị trí' }, MUC_HS = ['điện thoại', ...(D.isMgr() ? ['hạn mức'] : []), ...(D.coDonVi?.() ? ['công ty'] : []), 'vị trí'];
    const hang = S.products.filter(p => p.active && D.isGoods(p)).map(p => ({ p, t: [!p.image && 'ảnh', !Number(p.min_qty) && 'tồn tối thiểu', !Number(p.warranty_months) && 'bảo hành'].filter(Boolean) })).filter(x => x.t.length);
    v.innerHTML = `${dau('Hồ sơ còn thiếu', '', st.loai === 'khach' ? nutLoc(st) : '')}${st.loai === 'khach' ? dangLoc(st) : ''}
      <div class="seg dx-seg" role="group" aria-label="Loại">${[['khach', `Khách (${num(trongLoc().filter(c => thieuKhach(c).length).length)})`], ['hang', `Hàng (${num(hang.length)})`]].map(([k, t]) => `<button type="button" data-loai="${k}" aria-pressed="${st.loai === k}">${t}</button>`).join('')}</div>
      ${st.loai === 'khach' ? `<div class="dx-so">${[['điện thoại', 'Thiếu SĐT'], ...(D.isMgr() ? [['hạn mức', 'Thiếu hạn mức']] : []), ...(D.coDonVi?.() ? [['công ty', 'Chưa chọn công ty']] : []), ['vị trí', 'Chưa ghim']].map(([k, t]) => `<button type="button" data-thieu="${k}" aria-pressed="${st.thieu === k}"><b class="num">${num(dem(k))}</b><span>${t}</span></button>`).join('')}</div>
        <div class="dx-hang-nut"><button type="button" class="btn sm" data-xuat>Tải Excel để điền</button>${D.isMgr() ? '<label class="btn sm">Tải lên tệp đã điền<input type="file" accept=".xlsx,.xls,.csv" data-nap hidden></label>' : ''}</div>
        ${dsKh.length ? `<section class="tc-ds">${dsKh.slice(0, 100).map(({ c, t }) => { const co = MUC_HS.length - t.length; return `<article class="tc hs"><a href="#/khach-hang/${c.id}"><i class="tc-a" style="--p:${Math.round(co / MUC_HS.length * 100)}%"><span>${co}/${MUC_HS.length}</span></i><span class="tc-t"><b>${esc(c.name)}</b><small>${esc([c.province || c.province_old || 'Chưa ghi tỉnh', c.salesperson_id ? D.nameOf(c.salesperson_id) : 'Chưa giao sales'].join(' · '))}</small><span class="hs-thieu">${t.map(x => `<em>${esc(TEN_HS[x])}</em>`).join('')}</span></span></a><div class="tc-nut"><button type="button" class="m-thu" data-dien="${c.id}">${hinh('sua')}Điền</button>${c.lat == null ? `<button type="button" class="m-tin" data-ghim="${c.id}">${hinh('ghim')}Ghim vị trí</button>` : ''}</div></article>`; }).join('')}</section>` : D.empty('Hồ sơ khách đã đủ', 'Không còn khách nào thiếu thông tin này.')}`
        : (hang.length ? `<section class="tc-ds">${hang.slice(0, 120).map(({ p, t }) => `<article class="tc hs"><a href="#/san-pham/${p.id}"><i class="tc-a" style="--p:${Math.round((3 - t.length) / 3 * 100)}%"><span>${3 - t.length}/3</span></i><span class="tc-t"><b>${esc(p.name)}</b><span class="hs-thieu">${t.map(x => `<em>${esc(x[0].toUpperCase() + x.slice(1))}</em>`).join('')}</span></span></a><div class="tc-nut"><a class="m-thu" href="#/san-pham/${p.id}">${hinh('sua')}Điền</a></div></article>`).join('')}</section>` : D.empty('Hồ sơ hàng đã đủ'))}`;
    ganLoc(v, st, 'Lọc hồ sơ còn thiếu', khachXem().filter(c => thieuKhach(c).length), ve);
    $$('[data-loai]', v).forEach(b => { b.onclick = () => { st.loai = b.dataset.loai; ve(); }; });
    $$('[data-thieu]', v).forEach(b => { b.onclick = () => { st.thieu = st.thieu === b.dataset.thieu ? '' : b.dataset.thieu; ve(); }; });
    $$('[data-dien]', v).forEach(b => { b.onclick = () => dienKhach(S.customers.find(c => c.id === Number(b.dataset.dien)), ve); });
    $$('[data-ghim]', v).forEach(b => { b.onclick = () => D.pinStoreSheet?.(S.customers.find(c => c.id === Number(b.dataset.ghim))); });
    const xuat = $('[data-xuat]', v); if (xuat) xuat.onclick = () => D.writeBook(`ho-so-khach-con-thieu-${D.today()}`, [['Bo sung', dsKh.map(({ c }) => ({ 'Số hồ sơ': c.id, 'Mã khách': c.code || '', 'Tên khách': c.name, 'Điện thoại': c.phone || '', 'Hạn mức tiền nợ': c.debt_limit || '', 'Số ngày được nợ': c.debt_days ?? '', 'Công ty (TK/TPT)': c.don_vi || '' }))]]);
    const nap = $('[data-nap]', v); if (nap) nap.onchange = async () => {
      const f = nap.files[0]; nap.value = ''; if (!f) return;
      try {
        await D.loadXLSX();
        const wb = window.XLSX.read(await f.arrayBuffer());
        const sua = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false }).map(r => {
          const c = S.customers.find(x => x.id === Number(r['Số hồ sơ'])); if (!c) return null;
          const m = { id: c.id }, p = String(r['Điện thoại'] || '').trim(), hm = D.parseMoney(String(r['Hạn mức tiền nợ'] || '')), ng = String(r['Số ngày được nợ'] || '').trim(), dv = String(r['Công ty (TK/TPT)'] || '').trim().toUpperCase();
          if (p && p !== (c.phone || '')) m.phone = p;
          if (hm > 0 && hm !== Number(c.debt_limit || 0)) m.debt_limit = hm;
          if (/^\d{1,3}$/.test(ng) && Number(ng) !== Number(c.debt_days ?? -1)) m.debt_days = Number(ng);
          if (['TK', 'TPT'].includes(dv) && D.coDonVi?.() && dv !== c.don_vi) m.don_vi = dv;
          return Object.keys(m).length > 1 ? m : null;
        }).filter(Boolean);
        if (!sua.length) return D.toast('Tệp không có ô nào mới so với hồ sơ đang có', 'bad');
        if (!(await D.confirm(`Cập nhật ${sua.length} khách?`, 'Chỉ ghi những ô có điền và khác hồ sơ đang có. Ô để trống không xoá gì.', 'Cập nhật', false))) return;
        let xong = 0;
        for (const m of sua) { try { await D.Store.saveRow('customers', m); xong++; } catch (e) { D.toast(`Dừng ở khách số ${m.id}: ${e.message}`, 'bad'); break; } }
        D.Store.logEvent?.('nhap_du_lieu', { label: `Bổ sung hồ sơ khách từ Excel (${xong} khách)` });
        await D.refresh(true); D.toast(`Đã cập nhật ${xong} khách`, 'good'); ve();
      } catch (e) { D.toast('Không đọc được tệp: ' + (e.message || e), 'bad'); }
    };
  }

  // ================= 2. Việc hôm nay =================
  const daLienHe = () => new Set(demCau('lh-' + D.today()) || []);
  const NGUONG = [['nhip', 'Theo nhịp mua từng khách'], ['30', 'Quá 30 ngày chưa mua'], ['45', 'Quá 45 ngày chưa mua'], ['60', 'Quá 60 ngày chưa mua']];
  D.viecHomNay = () => {
    const t = D.today(), nguong = demCau('nguong') || 'nhip', xong = daLienHe(), so = no(), hen = henTra();
    return khachXem().filter(c => !xong.has(c.id)).map(c => {
      const ly = [], r = so[c.id], l = D.custStats(c);
      let diem = 0;
      const h = hen.filter(a => a.res_id === c.id && a.due_date <= t).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
      if (h) { ly.push(['do', `${h.due_date < t ? 'Lỡ hẹn trả ' + fmtDate(h.due_date) : 'Hẹn trả hôm nay'}: ${h.summary.replace(/^Hẹn trả( nợ)?\s*/, '')}`]); diem += 100; }
      const qh = tre(r);
      if (qh > 0 && !hen.some(a => a.res_id === c.id && a.due_date > t)) { ly.push(['do', `Nợ quá hạn ${money(qh)}`]); diem += 80 + Math.min(19, qh / 1e6); }
      const con = D.sapHan(c); if (con != null && con <= 3 && !(qh > 0)) { ly.push(['cam', con ? `Còn ${con} ngày tới hạn nợ ${money(r.balance)}` : `Hôm nay tới hạn nợ ${money(r.balance)}`]); diem += 70; }
      const bg = S.orders.filter(o => o.partner_id === c.id && o.status === 'moi' && D.daysSince(o.order_date) >= 3);
      if (bg.length) { ly.push(['cam', `Báo giá ${D.daysSince(bg[0].order_date)} ngày chưa chốt`]); diem += 60; }
      const vc = (S.activities || []).filter(a => a.model === 'customer' && a.res_id === c.id && !a.done && a.due_date <= t && a.user_id === S.me.id && !/^Hẹn trả/.test(a.summary || ''));
      if (vc.length) { ly.push(['cam', vc[0].summary || 'Việc đã hẹn']); diem += 50; }
      if (l.since != null) {
        const moc = nguong === 'nhip' ? (l.n >= 3 && l.cycle ? Math.max(14, Math.round(l.cycle * 1.5)) : 30) : Number(nguong);
        if (l.since > moc) { ly.push(['xam', `${num(l.since)} ngày chưa mua${nguong === 'nhip' && l.n >= 3 && l.cycle ? `, thường ${num(Math.max(1, Math.round(l.cycle)))} ngày một lần` : ''}`]); diem += 30 + Math.min(19, l.since / 10); }
      }
      return ly.length ? { c, ly, diem, no: r?.balance || 0 } : null;
    }).filter(Boolean).sort((a, b) => b.diem - a.diem || b.no - a.no);
  };
  let viTri = null;
  const km = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };
  // GY_1226_1049: chọn kết quả, ghi chú, hẹn việc tiếp theo; tất cả nằm trong hồ sơ khách (Trao đổi, Hoạt động)
  const KQ_LH = ['Sẽ đặt hàng', 'Cần báo giá', 'Hẹn lại', 'Chưa cần', 'Không nghe máy'];
  const VIEC_TIEP = [['', 'Không hẹn'], ['call', 'Gọi lại'], ['zalo', 'Gửi Zalo'], ['visit', 'Đi thăm'], ['todo', 'Gửi báo giá']];
  function ghiLienHe(c, sau) {
    let kqChon = '', viec = '';
    const nut = (ds, loai) => ds.map(([k, t]) => `<button type="button" data-${loai}="${esc(k)}" aria-pressed="${k === ''}">${esc(t)}</button>`).join('');
    D.sheet({
      title: 'Đã liên hệ', sub: esc(c.name), submit: 'Lưu',
      body: `<div class="lk-nhom"><span>Kết quả</span><div>${KQ_LH.map(t => `<button type="button" data-kq="${t}" aria-pressed="false">${t}</button>`).join('')}</div></div>
        <label class="field" style="margin-top:10px"><span>Khách nói gì</span><textarea name="kq" rows="3" maxlength="500" placeholder="Vd: hẹn lấy thêm 5 máy khoan tuần sau"></textarea></label>
        <div class="lk-nhom"><span>Việc làm tiếp</span><div>${nut(VIEC_TIEP, 'vt')}</div></div>
        <div class="lk-hen" hidden><div class="lk-nhom"><span>Khi nào</span><div>${[[1, 'Mai'], [3, '3 ngày'], [7, '1 tuần'], [30, '1 tháng']].map(([n, t]) => `<button type="button" data-ng="${n}" aria-pressed="false">${t}</button>`).join('')}</div></div>
        <label class="field" style="margin-top:8px"><span>Ngày hẹn</span><input name="ngay" type="date" min="${D.today()}"></label></div>`,
      onOpen: f => {
        const bat = (ds, b) => ds.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        const hen = () => { $('.lk-hen', f).hidden = !viec; if (viec && !f.ngay.value) $('[data-ng="3"]', f).click(); };
        $$('[data-kq]', f).forEach(b => { b.onclick = () => { kqChon = kqChon === b.dataset.kq ? '' : b.dataset.kq; bat($$('[data-kq]', f), kqChon ? b : null); if (!viec && kqChon === 'Cần báo giá') $('[data-vt="todo"]', f).click(); if (!viec && (kqChon === 'Hẹn lại' || kqChon === 'Không nghe máy')) $('[data-vt="call"]', f).click(); }; });
        $$('[data-vt]', f).forEach(b => { b.onclick = () => { viec = b.dataset.vt; bat($$('[data-vt]', f), b); hen(); }; });
        $$('[data-ng]', f).forEach(b => { b.onclick = () => { f.ngay.value = congNgay(D.today(), Number(b.dataset.ng)); bat($$('[data-ng]', f), b); }; });
        f.ngay.addEventListener('input', () => bat($$('[data-ng]', f), null));
      },
      onSubmit: async f => {
        const ghi = f.kq.value.trim();
        if (!kqChon && !ghi) { D.toast('Chọn kết quả hoặc ghi khách nói gì', 'bad'); return false; }
        const ten = VIEC_TIEP.find(x => x[0] === viec)?.[1] || '';
        const ngay = viec ? f.ngay.value : '';
        const chu = 'Đã liên hệ' + (kqChon ? ' · ' + kqChon : '') + (ghi ? ': ' + ghi : '') + (ngay ? `. ${ten} ngày ${fmtDate(ngay)}` : '');
        const ok = await D.attempt(async () => {
          await D.Store.postMessage({ model: 'customer', res_id: c.id, kind: 'note', body: chu, values: {} });
          if (ngay) await D.Store.saveActivity({ model: 'customer', res_id: c.id, type: viec, summary: `${ten} ${c.name}`, note: ghi, due_date: ngay, user_id: S.me.id });
          return true;
        }, 'Đã lưu vào hồ sơ khách');
        if (!ok) return false;
        ghiCau('lh-' + D.today(), [...daLienHe(), c.id]);
        await D.refresh(true); sau();
        return true;
      }
    });
  }
  // Những khách đã liên hệ hôm nay: kết quả đọc lại từ hồ sơ, bấm vào là mở hồ sơ
  const daGhiHomNay = () => (S.messages || []).filter(m => m.model === 'customer' && /^Đã liên hệ/.test(m.body || '') && D.ymd(new Date(m.created_at)) === D.today() && (D.isMgr() || m.author_id === S.me.id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map(m => ({ m, c: S.customers.find(x => x.id === m.res_id) })).filter(x => x.c);
  function homNay(v) {
    D.nav = 'viec-hom-nay';
    const st = D.filter('dx-homnay', { gan: false, nv: '', kh: '' }); st.nv ??= ''; st.kh ??= '';
    // GY_0127_583: khách nằm trong Kế hoạch hành động tháng này (khách mục tiêu chưa mua đủ) thì gắn nhãn và đưa vào danh sách
    const ngay = D.today(), dauThang = ngay.slice(0, 8) + '01', cuoiThang = D.ymd(new Date(Number(ngay.slice(0, 4)), Number(ngay.slice(5, 7)), 0, 12));
    const nvXem = D.isMgr() ? st.nv : S.me.id, khMuc = new Map(D.gopMuc('khach', dauThang, cuoiThang, { nv: D.xemTong() ? nvXem : S.me.id }).map(x => [x.id, x.m]));
    const daMua = id => sum(S.orders.filter(o => o.partner_id === id && D.DOCS.order.counted.includes(o.status) && o.order_date >= dauThang && o.order_date <= cuoiThang), o => Number(o.total || 0) - Number(o.shipping_fee || 0));
    const thieuMuc = c => Math.max(0, (khMuc.get(c.id) || 0) - daMua(c.id)), lienHe = daLienHe(), goc = D.viecHomNay(), coRoi = new Set(goc.map(x => x.c.id));
    let ds = [...goc, ...khachXem().filter(c => !coRoi.has(c.id) && !lienHe.has(c.id) && thieuMuc(c) > 1000).map(c => ({ c, ly: [], diem: 20 }))].map(x => { const t = thieuMuc(x.c); return t > 1000 ? { ...x, ly: [...x.ly, ['xanh', `KH hành động: còn thiếu ${D.short(t)} tháng này`]] } : x; });
    const tatCa = ds; ds = ds.filter(x => quaLoc(st, x.c));
    if (st.gan && viTri) ds = ds.map(x => ({ ...x, xa: x.c.lat != null ? km(viTri, x.c) : null })).sort((a, b) => (a.xa ?? 1e9) - (b.xa ?? 1e9));
    const ve = () => homNay(v), nguong = demCau('nguong') || 'nhip';
    const db = D.donBay(dauThang, cuoiThang, '', nvXem === '-' ? '' : nvXem);
    v.innerHTML = `${dau('Việc hôm nay', '', `<a class="vh-kh" href="#/ke-hoach-don-bay" aria-label="Mở Kế hoạch hành động tháng ${Number(ngay.slice(5, 7))}"><b>KH hành động</b><small>T${Number(ngay.slice(5, 7))}: ${num(db.gd)} khách, ${D.short(db.dt)}</small></a>${nutLoc(st)}`)}
      ${dangLoc(st)}
      <div class="tc-tien"><p><b>${num(daLienHe().size)}</b> đã xong <span>còn ${num(ds.length)} khách</span></p><i><s style="width:${Math.round(daLienHe().size / Math.max(1, daLienHe().size + ds.length) * 100)}%"></s></i></div>
      <div class="dx-loc">${chon('nguong', NGUONG, nguong, 'Khi nào coi là lâu chưa mua')}<button type="button" class="btn sm${st.gan ? ' tint' : ''}" data-gan>Gần tôi trước</button></div>
      ${ds.length ? `<section class="tc-ds">${ds.slice(0, 60).map(({ c, ly, xa }) => `<article class="tc ${ly[0][0] === 'do' ? 'gap' : ly[0][0] === 'cam' ? 'vua' : ''}"><a href="#/khach-hang/${c.id}"><span class="tc-t"><b>${esc(c.name)}</b><small>${esc([c.salesperson_id ? D.nameOf(c.salesperson_id) : 'Chưa giao', c.province || c.province_old, D.coDonVi?.() && c.don_vi].filter(Boolean).join(' · '))}${xa != null ? ` · cách ${(Math.round(xa * 10) / 10).toLocaleString('vi-VN')} km` : ''}</small><span class="tc-ly">${ly.map(([m, t]) => `<em class="${m}">${esc(t)}</em>`).join('')}</span></span></a>${nutLienHe(c, `<button type="button" class="m-so" data-xong="${c.id}">${hinh('xong')}Đã liên hệ</button>`)}</article>`).join('')}</section>` : D.empty('Hôm nay không còn khách nào cần liên hệ', 'Không có nợ quá hạn, lời hẹn hay khách lâu chưa mua.')}`;
    const xong = daGhiHomNay();
    if (xong.length) v.insertAdjacentHTML('beforeend', `<section class="card dx-ds dx-xong"><h2>Đã liên hệ hôm nay (${num(xong.length)})</h2>${xong.slice(0, 30).map(({ m, c }) => `<div class="dx-viec"><a href="#/khach-hang/${c.id}"><b>${esc(c.name)}</b><span>${esc(String(m.body).replace(/^Đã liên hệ( · |: )?/, '') || 'Đã liên hệ')}</span></a></div>`).join('')}</section>`);
    $('[data-nguong]', v).onchange = e => { ghiCau('nguong', e.target.value); ve(); };
    ganLoc(v, st, 'Lọc việc hôm nay', tatCa.map(x => x.c), ve);
    $('[data-gan]', v).onclick = () => {
      if (st.gan) { st.gan = false; return ve(); }
      if (!navigator.geolocation) return D.toast('Máy không hỗ trợ định vị', 'bad');
      navigator.geolocation.getCurrentPosition(p => { viTri = { lat: p.coords.latitude, lng: p.coords.longitude }; st.gan = true; ve(); }, () => D.toast('Máy chưa cho lấy vị trí', 'bad'), { timeout: 8000 });
    };
    $$('[data-xong]', v).forEach(b => { b.onclick = () => ghiLienHe(S.customers.find(c => c.id === Number(b.dataset.xong)), ve); });
    gan(v, ve);
  }

  // ================= 3. Thu nợ, hẹn ngày trả =================
  // GY_1226_1305: còn mấy ngày thì đơn nợ cũ nhất tới hạn (null: chưa đặt hạn hoặc đã quá hạn)
  D.sapHan = c => { const t = D.debtTerms?.(c), s = D.debtState?.(c.id); if (!t || t.days == null || !s || s.balance <= 0.5 || !s.oldest) return null; const con = Number(t.days) - s.oldestDays; return con >= 0 ? con : null; };
  const daNhac = c => (S.messages || []).filter(m => m.model === 'customer' && m.res_id === c.id && /^Nhắc nợ qua Zalo/.test(m.body || '')).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
  D.dsThuNo = () => {
    const so = no(), hen = henTra();
    return khachXem().map(c => {
      const r = so[c.id]; if (!r || r.balance <= 0.5) return null;
      const h = hen.filter(a => a.res_id === c.id).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
      const con = D.sapHan(c); return { c, no: r.balance, qh: tre(r), h, sap: con != null && con <= 3 && !(tre(r) > 0) ? con : null };
    }).filter(Boolean).sort((a, b) => Number(!!b.h && b.h.due_date <= D.today()) - Number(!!a.h && a.h.due_date <= D.today()) || b.qh - a.qh || b.no - a.no);
  };
  // GY_1226_1119: đúng câu chữ của Quản lý; số ngày là tuổi của đơn nợ cũ nhất
  const soanTin = x => { const n = D.debtState?.(x.c.id)?.oldestDays || 0;
    return `Dạ, Em xin phép gửi số công nợ của ${x.c.name} đến ngày ${fmtDate(D.today())}: ${num(x.no)}₫${x.qh > 0 ? ` (trong đó: ${num(x.qh)}₫ là ${n} ngày nợ)` : ''}. Bên mình xem qua trước và cho em xin ngày thanh toán nhé. Em cảm ơn!`; };
  // GY_1226_1305: chạm Soạn Zalo là tin được chép sẵn; mở Zalo chỉ việc dán. Zalo cá nhân không cho app tự bấm gửi
  const chep = async tin => { try { await navigator.clipboard.writeText(tin); return true; } catch (_) { return false; } };
  function tinSheet(x, sau) {
    const goc = soanTin(x), co = soZalo(x.c), san = chep(goc);
    D.sheet({
      title: 'Soạn Zalo', sub: esc(x.c.name), submit: co ? 'Mở Zalo' : 'Chép tin',
      body: `<p class="tin-san" data-san>Đang chép tin...</p><label class="field"><span>Nội dung, sửa được</span><textarea name="tin" rows="6">${esc(goc)}</textarea></label>
        ${co ? '' : `<p class="small muted">Khách chưa có số điện thoại nên chưa mở được Zalo.</p>`}`,
      onOpen: f => { san.then(ok => { const e = $('[data-san]', f); if (e) { e.textContent = ok ? 'Tin đã chép sẵn. Mở Zalo, dán vào khung chat rồi gửi.' : 'Máy chưa cho chép sẵn, bấm nút bên dưới để chép.'; e.classList.toggle('ok', ok); } }); f.tin.addEventListener('input', () => { const e = $('[data-san]', f); e.textContent = 'Đã sửa. Bấm nút bên dưới, app chép lại bản mới.'; e.classList.remove('ok'); }); },
      onSubmit: async f => {
        if (!(await chep(f.tin.value))) { D.toast('Máy không cho sao chép, giữ tay vào ô để chép', 'bad'); return false; }
        if (co) window.open('https://zalo.me/' + co, '_blank', 'noopener');
        D.toast(co ? 'Tin đã chép, dán vào Zalo' : 'Đã chép tin', 'good');
        if (co) D.Store.postMessage({ model: 'customer', res_id: x.c.id, kind: 'note', body: `Nhắc nợ qua Zalo, đang nợ ${money(x.no)}`, values: {} }).then(() => D.refresh(true)).then(() => sau?.()).catch(() => {});
        return true;
      }
    });
  }
  function henSheet(x, sau) {
    D.sheet({
      title: 'Khách hẹn trả', sub: esc(x.c.name) + ' · đang nợ ' + money(x.no), submit: 'Lưu lời hẹn',
      body: `<div class="form-grid"><label class="field"><span>Ngày hẹn</span><input name="ngay" type="date" required min="${D.today()}" value="${esc(x.h?.due_date >= D.today() ? x.h.due_date : congNgay(D.today(), 3))}"></label>
        <label class="field"><span>Số tiền hẹn</span><input name="tien" class="money" inputmode="numeric" value="${D.fmtMoneyInput(Math.round(x.qh > 0 ? x.qh : x.no))}"></label>
        <label class="field wide"><span>Ghi chú</span><input name="note" maxlength="200" value="${esc(x.h?.note || '')}"></label></div>`,
      onOpen: f => D.moneyBlur(f),
      onSubmit: async f => {
        const tien = D.parseMoney(f.tien.value);
        if (!f.ngay.value || !(tien > 0)) { D.toast('Chọn ngày và nhập số tiền hẹn', 'bad'); return false; }
        const ok = await D.attempt(async () => {
          await D.Store.saveActivity({ ...(x.h ? { id: x.h.id } : {}), model: 'customer', res_id: x.c.id, type: 'todo', summary: `Hẹn trả nợ ${money(tien)}`, note: f.note.value.trim(), due_date: f.ngay.value, user_id: x.c.salesperson_id || S.me.id });
          return true;
        }, 'Đã lưu lời hẹn, tới ngày app nhắc');
        if (ok) { await D.refresh(true); sau(); }
        return ok;
      }
    });
  }
  // Mở thẳng thẻ Sổ công nợ của khách (điện thoại mặc định đứng ở thẻ Thông tin nên phải bấm thẻ)
  function moSo(id) {
    D.filter('rtab-customer', { t: 'ledger' }).t = 'ledger';
    location.hash = '#/khach-hang/' + id;
    let lan = 0;
    const bam = () => { const b = document.querySelector('#view .ftabs button[data-tab="ledger"]'); if (b && b.getAttribute('aria-selected') !== 'true') b.click(); if ((!b || b.getAttribute('aria-selected') !== 'true') && ++lan < 20) setTimeout(bam, 100); };
    setTimeout(bam, 120);
  }
  function thuNo(v) {
    D.nav = 'thu-no';
    const st = D.filter('dx-thuno', { loc: '', q: '', sp: '', dv: '', kh: '', nk: '', ti: '', muc: '' }), t = D.today(), tuan = congNgay(t, 7);
    // GY_1226_1296: lọc theo sales, công ty; tìm theo tên khách, số điện thoại hoặc tên sales
    const hop = c => (!st.sp || (st.sp === '-' ? !c.salesperson_id : c.salesperson_id === st.sp)) && (!st.dv || D.dvOf(c) === st.dv) && (!st.kh || String(c.id) === String(st.kh)) && (!st.nk || (c.cust_group || '') === st.nk) && (!st.ti || (c.province || '') === st.ti);
    const MUC = [['', 'Tất cả'], ['1', 'Dưới 10 triệu', 0, 1e7], ['2', '10 tới 50 triệu', 1e7, 5e7], ['3', 'Từ 50 triệu', 5e7, Infinity]], hopNo = x => { const m = MUC.find(z => z[0] === String(st.muc)); return !m?.[0] || (x.no >= m[2] && x.no < m[3]); };
    const goc = D.dsThuNo(), all = goc.filter(x => hop(x.c) && hopNo(x)), ve = () => thuNo(v);
    const dsSales = [...new Set(goc.map(x => x.c.salesperson_id || '-'))].map(id => [id, id === '-' ? 'Chưa giao' : D.nameOf(id)]).sort((a, b) => a[1].localeCompare(b[1], 'vi'));
    // GY_1226_1313: phễu bên phải ô tìm, chọn theo nhân viên, khách, công ty, mức nợ, nhóm khách, tỉnh
    const dem1 = lay => [...new Set(goc.map(x => lay(x.c)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')).map(x => [x, x]);
    const nhomK = dem1(c => c.cust_group), tinh = dem1(c => c.province), GOC = { sp: '', kh: '', dv: '', muc: '', nk: '', ti: '' };
    const nhom = [...(D.isMgr() ? [{ k: 'sp', ten: 'Nhân viên', dai: true, ds: [['', 'Tất cả nhân viên'], ...dsSales] }] : []),
      { k: 'kh', ten: 'Khách hàng', dai: true, ds: [['', 'Tất cả khách hàng'], ...goc.map(x => [String(x.c.id), x.c.name]).sort((a, b) => a[1].localeCompare(b[1], 'vi'))] },
      ...(D.coDonVi?.() ? [{ k: 'dv', ten: 'Công ty', ds: [['', 'Cả hai'], ['TK', 'TK'], ['TPT', 'TPT']] }] : []),
      { k: 'muc', ten: 'Số tiền nợ', ds: MUC },
      ...(nhomK.length > 1 ? [{ k: 'nk', ten: 'Nhóm khách', dai: true, ds: [['', 'Tất cả nhóm'], ...nhomK] }] : []),
      ...(tinh.length > 1 ? [{ k: 'ti', ten: 'Tỉnh thành', dai: true, ds: [['', 'Tất cả tỉnh'], ...tinh] }] : [])];
    nhom.forEach(g => { if (!g.ds.some(([x]) => x === String(st[g.k]))) g.ds.push([String(st[g.k]), g.k === 'sp' ? D.nameOf(st.sp) : g.k === 'kh' ? S.customers.find(c => String(c.id) === String(st.kh))?.name || 'Khách đã hết nợ' : String(st[g.k])]); });
    const dangLoc = nhom.filter(g => st[g.k]);
    const coHen = all.filter(x => x.h && x.h.due_date <= tuan);
    const tienHen = sum(coHen, x => D.parseMoney(String(x.h.summary).replace(/^Hẹn trả( nợ)?/, '')) || 0);
    const sap = all.filter(x => x.sap != null), ds = st.loc === 'sap' ? sap : st.loc === 'qh' ? all.filter(x => x.qh > 0) : st.loc === 'hen' ? coHen : st.loc === 'chua' ? all.filter(x => !x.h) : all;
    // GY_1226_1275, 1276: đầu trang nói đã thu được bao nhiêu trong tháng, mỗi khách một thẻ, nút có màu theo việc
    const dau1 = t.slice(0, 7) + '-01', cua = new Set((st.muc ? all.map(x => x.c) : khachXem().filter(hop)).map(c => c.id));
    const daThu = sum((S.payments || []).filter(p => p.direction === 'thu' && cua.has(p.customer_id) && String(p.pay_date).slice(0, 10) >= dau1 && String(p.pay_date).slice(0, 10) <= t), p => Number(p.amount));
    const tongNo = sum(all, x => x.no), pt = daThu + tongNo > 0 ? Math.round(daThu / (daThu + tongNo) * 100) : 0;
    v.innerHTML = `${dau('Thu nợ', '', `<button type="button" class="tn-pheu${dangLoc.length ? ' co' : ''}" data-pheu aria-label="Bộ lọc${dangLoc.length ? `, đang lọc ${dangLoc.length} mục` : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg>${dangLoc.length ? `<i>${dangLoc.length}</i>` : ''}</button>`)}
      <section class="tn-dau"><div class="tn-vong" style="--p:${pt}%"><span><b>${pt}%</b></span></div><p><small>Đã thu tháng này</small><b class="num">${money(daThu)}</b></p><p><small>Còn phải thu</small><b class="num">${money(tongNo)}</b></p></section>
      <div class="tn-tim">${D.searchBox('tnq', 'Tìm khách, số điện thoại, sales', st.q)}
        ${dangLoc.length ? `<div class="tn-dang">${dangLoc.map(g => `<button type="button" data-bo="${g.k}" aria-label="Bỏ lọc ${esc(g.ten)}"><span>${esc(g.ds.find(([x]) => x === String(st[g.k]))[1])}</span><b aria-hidden="true">×</b></button>`).join('')}</div>` : ''}</div>
      <div class="tn-loc" role="group" aria-label="Lọc">${[['', 'Tất cả', num(all.length)], ['qh', 'Quá hạn', num(all.filter(x => x.qh > 0).length)], ['sap', 'Sắp hạn', num(sap.length)], ['hen', 'Có hẹn', num(coHen.length)], ['chua', 'Chưa hẹn', num(all.filter(x => !x.h).length)]].map(([k, n, s2]) => `<button type="button" data-loc="${k}" aria-pressed="${st.loc === k}"><b>${s2}</b>${n}</button>`).join('')}</div>
      ${sap.length && st.loc !== 'sap' ? `<button type="button" class="tn-sap" data-loc="sap"><b>${num(sap.length)} khách còn dưới 3 ngày tới hạn</b><span>Nhắc ngay</span></button>` : ''}
      ${st.loc === 'hen' && tienHen ? `<p class="tn-hen">Khách hẹn trả <b class="num">${money(tienHen)}</b> trong 7 ngày tới</p>` : ''}
      ${ds.length ? `<section class="tc-ds">${ds.slice(0, 200).map(x => { const n = D.debtState?.(x.c.id)?.oldestDays || 0; return `<article class="tc ${x.qh > 0 ? 'gap' : ''}" data-tk="${esc(D.norm([x.c.name, x.c.code, soDt(x.c), x.c.salesperson_id ? D.nameOf(x.c.salesperson_id) : 'Chưa giao'].join(' ')))}"><a href="#/khach-hang/${x.c.id}"><span class="tc-t"><b>${esc(x.c.name)}</b><small>${esc(D.chuKhach(x.c))}</small></span><span class="tc-so"><b class="num">${money(x.no)}</b>${x.qh > 0 ? `<em>${x.qh < x.no - 1 ? `Quá hạn ${D.short(x.qh)}` : `Quá hạn ${num(n)} ngày`}</em>` : x.sap != null ? `<em class="cam">${x.sap ? `Còn ${x.sap} ngày tới hạn` : 'Hôm nay tới hạn'}</em>` : '<em class="xanh">Trong hạn</em>'}</span></a>${daNhac(x.c) ? `<p class="tc-nhac">Nhắc gần nhất ${fmtDate(D.ymd(new Date(daNhac(x.c).created_at)))}</p>` : ''}${x.h ? `<p class="tc-hen ${x.h.due_date < t ? 'lo' : ''}">${hinh('hen')}${esc(x.h.summary)} · ${x.h.due_date < t ? 'lỡ hẹn ' : ''}${fmtDate(x.h.due_date)}</p>` : ''}
        <div class="tc-nut bon"><button type="button" class="m-tin" data-tin="${x.c.id}">${hinh('tin')}Soạn Zalo</button><button type="button" class="m-hen" data-hen="${x.c.id}">${hinh('hen')}${x.h ? 'Đổi hẹn' : 'Hẹn trả'}</button><button type="button" class="m-so" data-dc="${x.c.id}">${hinh('so')}Đối chiếu</button><button type="button" class="m-thu" data-thu="${x.c.id}">${hinh('thu')}Thu tiền</button></div></article>`; }).join('')}</section>` : D.empty('Không có khách nào trong mục này')}<p class="small muted tn-ko" hidden>Không có khách nào khớp ô tìm.</p>`;
    const tim = b => all.find(x => x.c.id === Number(b));
    // Tìm thì ẩn hiện thẻ tại chỗ, không vẽ lại trang nên bàn phím không bị đóng
    const timKh = () => { const w = D.norm(st.q).trim().split(/\s+/).filter(Boolean); let n = 0; $$('[data-tk]', v).forEach(e => { e.hidden = !w.every(k => e.dataset.tk.includes(k)); if (!e.hidden) n++; }); $('.tn-ko', v).hidden = !!n || !ds.length; };
    $('#tnq', v).oninput = e => { st.q = e.target.value; timKh(); };
    $('[data-pheu]', v).onclick = () => D.moLoc({ tieuDe: 'Lọc khách nợ', nhom, chon: st, goc: GOC, xong: c => { Object.keys(GOC).forEach(k => { st[k] = c[k] || ''; }); ve(); } });
    $$('[data-bo]', v).forEach(b => { b.onclick = () => { st[b.dataset.bo] = ''; ve(); }; });
    timKh();
    $$('[data-loc]', v).forEach(b => { b.onclick = () => { st.loc = st.loc === b.dataset.loc ? '' : b.dataset.loc; ve(); }; });
    $$('[data-tin]', v).forEach(b => { b.onclick = () => tinSheet(tim(b.dataset.tin), ve); });
    $$('[data-hen]', v).forEach(b => { b.onclick = () => henSheet(tim(b.dataset.hen), ve); });
    $$('[data-dc]', v).forEach(b => { b.onclick = () => moSo(b.dataset.dc); });
    $$('[data-thu]', v).forEach(b => { b.onclick = () => D.paymentSheet?.({ direction: 'thu', partnerId: Number(b.dataset.thu), quick: true }); });
  }

  // ================= 4. Gợi ý đặt hàng =================
  D.goiYDat = ngayVe => {
    const t = D.today(), tu30 = congNgay(t, -30), tu90 = congNgay(t, -90), ban30 = {}, ban90 = {}, dangVe = {};
    S.orders.filter(o => D.DOCS.order.counted.includes(o.status) && o.order_date >= tu90).forEach(o => (o.items || []).forEach(i => {
      if (!i.product_id) return;
      ban90[i.product_id] = (ban90[i.product_id] || 0) + Number(i.qty);
      if (o.order_date >= tu30) ban30[i.product_id] = (ban30[i.product_id] || 0) + Number(i.qty);
    }));
    (S.purchases || []).filter(o => o.status === 'da_dat').forEach(o => (o.items || []).forEach(i => { if (i.product_id) dangVe[i.product_id] = (dangVe[i.product_id] || 0) + Number(i.qty); }));
    return S.products.filter(p => p.active && D.isGoods(p)).map(p => {
      const moiNgay = Math.max((ban30[p.id] || 0) / 30, (ban90[p.id] || 0) / 90), con = D.calc.avail(p.id), ve = dangVe[p.id] || 0;
      // đủ bán trong lúc chờ hàng về, thêm 15 ngày dự phòng; khách đã đặt mà thiếu thì phải bù
      const can = Math.max(Math.ceil(moiNgay * (ngayVe + 15) - con - ve), Math.ceil(-(con + ve)), Number(p.min_qty) > 0 ? Math.ceil(Number(p.min_qty) - con - ve) : 0);
      return { p, con, ve, ban: ban30[p.id] || 0, conNgay: moiNgay > 0 ? Math.max(0, Math.floor(con / moiNgay)) : null, can };
    }).filter(x => x.can > 0).sort((a, b) => (a.conNgay ?? 999) - (b.conNgay ?? 999) || b.ban - a.ban);
  };
  function datHang(v) {
    D.nav = 'goi-y-dat';
    if (!D.isMgr()) return D.go('san-pham');
    const ngayVe = Number(demCau('ngayve')) || 15, ds = D.goiYDat(ngayVe), ve = () => datHang(v);
    v.innerHTML = `${dau('Gợi ý đặt hàng', `${num(ds.length)} mặt hàng nên đặt, tính từ sức bán 30 và 90 ngày, đã trừ hàng khách đặt và cộng hàng đang về.`)}
      <div class="dx-loc">${chon('ngayve', [[7, 'Hàng về sau 7 ngày'], [15, 'Hàng về sau 15 ngày'], [30, 'Hàng về sau 30 ngày']], ngayVe, 'Hàng đặt bao lâu thì về')}</div>
      ${ds.length ? `<section class="card dx-ds">${ds.slice(0, 80).map(x => `<label class="dx-dat"><input type="checkbox" data-chon="${x.p.id}" ${x.conNgay != null && x.conNgay <= ngayVe ? 'checked' : ''}><span class="dx-dat-t"><b>${esc(x.p.name)}</b><span>Còn <em class="${x.con <= 0 ? 'dx-do' : 'dx-cam'}">${num(x.con)}</em> · bán 30 ngày ${num(x.ban)}${x.ve ? ` · đang về ${num(x.ve)}` : ''}${x.conNgay != null ? ` · đủ bán ${num(x.conNgay)} ngày` : ''}</span></span><input type="number" inputmode="numeric" min="1" step="1" data-sl="${x.p.id}" value="${x.can}" aria-label="Số lượng đặt ${esc(x.p.name)}"></label>`).join('')}</section>
        <div class="dx-duoi"><button type="button" class="btn primary" data-tao>Tạo đơn mua nháp</button></div>` : D.empty('Chưa có mặt hàng nào cần đặt', 'Tồn đang đủ bán theo sức bán gần đây.')}`;
    $('[data-ngayve]', v).onchange = e => { ghiCau('ngayve', Number(e.target.value)); ve(); };
    const tao = $('[data-tao]', v); if (tao) tao.onclick = () => {
      const chonDs = $$('[data-chon]', v).filter(c => c.checked).map(c => { const id = Number(c.dataset.chon), p = S.products.find(x => x.id === id); return { product_id: id, product_name: p.name, qty: Math.max(1, Math.round(Number($(`[data-sl="${id}"]`, v).value) || 0)), price: Number(p.cost) || 0 }; });
      if (!chonDs.length) return D.toast('Chọn ít nhất một mặt hàng', 'bad');
      const ncc = (S.suppliers || []).filter(x => x.active !== false);
      if (!ncc.length) return D.toast('Chưa có nhà cung cấp, thêm ở Mua hàng > Nhà cung cấp', 'bad');
      D.sheet({
        title: 'Tạo đơn mua nháp', sub: `${num(chonDs.length)} mặt hàng. Đơn chỉ là nháp, anh xem giá và số lượng rồi mới đặt.`, submit: 'Tạo nháp',
        body: `<label class="field"><span>Nhà cung cấp</span><select name="ncc" required><option value="">Chọn nhà cung cấp</option>${ncc.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>`,
        onSubmit: async f => {
          const s = ncc.find(x => x.id === Number(f.ncc.value)); if (!s) { D.toast('Chọn nhà cung cấp', 'bad'); return false; }
          let kq;
          const ok = await D.attempt(async () => { kq = await D.Store.saveDoc('purchase', { order_date: D.today(), partner_id: s.id, partner_name: s.name, phone: s.phone || '', address: s.address || '', shipping_fee: 0, discount: 0, note: 'Từ Gợi ý đặt hàng' }, chonDs); return true; }, 'Đã tạo đơn mua nháp');
          if (!ok) return false;
          await D.refresh(true);
          const id = typeof kq === 'object' ? kq?.id : kq;
          D.go(id ? 'mua-hang/' + id : 'mua-hang');
          return true;
        }
      });
    };
  }

  // ================= 6. So giá đối thủ =================
  // Mã của mình ứng với tên hàng Sales ghi ngoài thị trường (trùng tên, hoặc tên mình chứa tên đã ghi)
  D.maCuaMinh = ten => {
    const k = D.norm(String(ten || '')).trim();
    return k ? S.products.find(p => D.norm(p.name).trim() === k) || (k.length >= 6 ? S.products.find(p => D.norm(p.name).includes(k)) : null) : null;
  };
  D.soGia = () => {
    const nhom = new Map();
    (S.customer_markets || []).filter(m => String(m.product_name || '').trim() && Number(m.price) > 0).forEach(m => {
      const k = D.norm(m.product_name).trim();
      if (!nhom.has(k)) nhom.set(k, { ten: m.product_name.trim(), dong: [] });
      nhom.get(k).dong.push(m);
    });
    const giua = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
    return [...nhom.entries()].map(([k, g]) => {
      const minh = S.products.find(p => p.id === Number(S.settings?.so_gia_khop?.[k])) || D.maCuaMinh(k);   // GY_1226_1193: ưu tiên mã anh Hai tự chọn
      const hang = new Map();
      g.dong.forEach(m => { const h = String(m.supplier_name || m.brand_name || 'Chưa ghi NCC').trim(); if (!hang.has(h)) hang.set(h, []); hang.get(h).push(m); });
      return { k, ten: g.ten, minh, ncc: [...hang.entries()].map(([ten, l]) => ({ ten, gia: giua(l.map(m => Number(m.price))), khach: new Set(l.map(m => m.customer_id)).size, moi: l.map(m => m.seen_date || '').sort().pop() })).sort((a, b) => a.gia - b.gia), so: new Set(g.dong.map(m => m.customer_id)).size };
    }).sort((a, b) => b.so - a.so || a.ten.localeCompare(b.ten, 'vi'));
  };
  const le1 = x => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
  // GY_1226_1193, 1194: chọn sản phẩm của mình để so với mã của họ, giá hiện ngay bên phải; lựa chọn lưu chung cho cả đội
  function chonMa(g, ck, xong) {
    const gia = p => Math.round(Number(p.price) * (1 - ck / 100)), khop = S.settings?.so_gia_khop || {};
    const sh = D.sheet({ title: 'Sản phẩm của mình', sub: `So với: ${esc(g.ten)}`, body: `<label class="field"><input type="search" data-tim placeholder="Tìm tên hoặc mã" autocomplete="off" aria-label="Tìm sản phẩm"></label><div class="dx-ds"></div>` });
    const f = sh.form, ve = () => {
      const q = D.norm($('[data-tim]', f).value).trim().split(/\s+/).filter(Boolean);
      const ds = S.products.filter(p => p.active !== false && Number(p.price) > 0 && q.every(w => D.norm(`${p.name} ${p.sku || ''}`).includes(w))).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      $('.dx-ds', f).innerHTML = (khop[g.k] ? '<button type="button" data-p="0"><span>Để app tự khớp theo tên</span></button>' : '') + (ds.slice(0, 80).map(p => `<button type="button" data-p="${p.id}" aria-pressed="${g.minh?.id === p.id}"><span>${esc(p.name)}<small>${esc(p.sku || '')}</small></span><b class="num">${money(gia(p))}</b></button>`).join('') || '<p class="small muted">Không có sản phẩm nào khớp.</p>') + (ds.length > 80 ? `<p class="small muted">Còn ${num(ds.length - 80)} sản phẩm, gõ thêm để lọc.</p>` : '');
    };
    ve(); $('[data-tim]', f).oninput = ve;
    $('.dx-ds', f).onclick = async e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      const moi = { ...(S.settings?.so_gia_khop || {}) }; if (Number(b.dataset.p)) moi[g.k] = Number(b.dataset.p); else delete moi[g.k];
      if (await D.attempt(() => D.Store.saveSetting('so_gia_khop', moi), 'Đã lưu')) { sh.close(); await D.refresh(true); xong(); }
    };
  }
  function soGiaTrang(v) {
    D.nav = 'so-gia';
    if (!D.isMgr()) return D.go('khach-hang');
    const ck = Number(demCau('ck')) || 0, loc = demCau('sgloc') || '', ve = () => soGiaTrang(v);
    // GY_1226_1053: mỗi mã một thẻ gọn; phần chênh giá là số to nhất; mã đang thua giá nhiều nhất xếp đầu
    const tatCa = D.soGia().map(g => { const gia = g.minh ? Math.round(Number(g.minh.price) * (1 - ck / 100)) : 0;
      const re = gia ? Math.max(0, ...g.ncc.map(n => gia - n.gia)) : 0;
      return { ...g, gia, re, loai: !gia ? 'xam' : re > 0 ? 'do' : 'xanh' }; })
      .sort((a, b) => ['do', 'xanh', 'xam'].indexOf(a.loai) - ['do', 'xanh', 'xam'].indexOf(b.loai) || b.re - a.re);
    const ds = loc ? tatCa.filter(g => g.loai === loc) : tatCa;
    const dem = k => tatCa.filter(g => g.loai === k).length;
    const MUC = [0, 5, 10, 15, 20, 25];
    const dsMuc = [...MUC, ...(MUC.includes(ck) ? [] : [ck])].sort((a, b) => a - b).map(x => [x, x ? `Trừ CK ${String(x).replace('.', ',')}%` : 'Giá niêm yết']);
    v.innerHTML = `<div class="sg-dau">${dau('So giá với đối thủ', 'Giá net khách đang mua, lấy từ Ghi nhận thị trường. Giá của mình là giá niêm yết trừ mức chiết khấu đang chọn.')}${chon('ck', [...dsMuc, ['khac', 'Nhập mức khác…']], ck, 'Mức chiết khấu dùng để so')}</div>
      ${tatCa.length ? `<div class="dx-tong" role="group" aria-label="Lọc theo kết quả">${[['do', 'Họ rẻ hơn'], ['xanh', 'Mình giữ giá'], ['xam', 'Chưa khớp mã']].map(([k, t]) => `<button type="button" class="${k}" data-sg="${k}" aria-pressed="${loc === k}"><b>${num(dem(k))}</b><span>${t}</span></button>`).join('')}</div>` : ''}
      ${ds.length ? ds.slice(0, 60).map(g => { const nhat = g.ncc[0], kc = g.gia - nhat.gia;
          return `<section class="card dx-gia ${g.loai}"><header><h2>${esc(g.ten)}</h2><small>${num(g.so)} khách báo giá</small></header>
          <button type="button" class="dx-minh" data-chon="${esc(g.k)}"><span><small>Sản phẩm của mình</small>${g.minh ? esc(g.minh.name) : '<i>Chọn sản phẩm để so</i>'}</span>${g.minh ? `<b class="num">${money(g.gia)}</b>` : ''}${D.icon('down')}</button>
          <ul>${g.ncc.map(n => { const l = g.gia ? g.gia - n.gia : 0; return `<li><span class="dx-g-ten">${esc(n.ten)}<small>${n.moi ? fmtDate(n.moi) + ' · ' : ''}${num(n.khach)} khách</small></span><span class="dx-g-gia"><b class="num">${money(n.gia)}</b>${!g.gia ? '' : l > 0 ? `<em class="do">rẻ hơn mình ${D.short(l)}</em>` : l < 0 ? `<em class="xanh">đắt hơn mình ${D.short(-l)}</em>` : '<em>ngang giá</em>'}</span></li>`; }).join('')}</ul>
          ${g.gia ? `<p class="dx-ket ${kc > 0 ? 'do' : 'xanh'}">${kc > 0 ? `Muốn bằng giá rẻ nhất phải giảm thêm <b>${D.short(kc)}</b> (${le1(kc / g.gia * 100)}%)` : kc < 0 ? `Mình rẻ nhất, còn cách họ <b>${D.short(-kc)}</b>` : 'Mình đang bằng giá rẻ nhất'}</p>` : ''}</section>`; }).join('')
        : tatCa.length ? D.empty('Không có mã nào ở mục này') : D.empty('Chưa có giá đối thủ nào', 'Vào hồ sơ khách, bấm Ghi nhận thị trường, ghi sản phẩm và giá net khách đang mua.')}`;
    $$('[data-chon]', v).forEach(x => { x.onclick = () => chonMa(tatCa.find(g => g.k === x.dataset.chon), ck, ve); });
    $$('[data-sg]', v).forEach(x => { x.onclick = () => { ghiCau('sgloc', loc === x.dataset.sg ? '' : x.dataset.sg); ve(); }; });
    // GY_1226_1116: cho nhập mức chiết khấu bất kỳ
    $('[data-ck]', v).onchange = e => {
      if (e.target.value !== 'khac') { ghiCau('ck', Number(e.target.value)); return ve(); }
      e.target.value = String(ck);
      // GY_1226_1271: một ô số to, nút bớt thêm hai bên, mức hay dùng chạm là điền
      D.sheet({ title: 'Mức chiết khấu dùng để so', submit: 'Áp dụng', body: `<div class="sg-muc"><button type="button" data-b="-1" aria-label="Bớt 1%">−</button><label><input name="muc" inputmode="decimal" maxlength="5" placeholder="0" value="${ck ? String(ck).replace('.', ',') : ''}" aria-label="Chiết khấu phần trăm"><span>%</span></label><button type="button" data-b="1" aria-label="Thêm 1%">+</button></div><div class="oc sg-nhanh">${MUC.filter(Boolean).map(x => `<button type="button" data-m="${x}">${x}%</button>`).join('')}</div>`,
        onOpen: f => {
          const doc = () => Number(String(f.muc.value).trim().replace(',', '.')) || 0, sang = () => $$('[data-m]', f).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.m) === doc())));
          const dat = x => { f.muc.value = String(Math.round(Math.min(99, Math.max(0, x)) * 100) / 100).replace('.', ','); sang(); };
          $$('[data-b]', f).forEach(b => { b.onclick = () => dat(doc() + Number(b.dataset.b)); }); $$('[data-m]', f).forEach(b => { b.onclick = () => dat(Number(b.dataset.m)); });
          f.muc.addEventListener('input', () => { f.muc.value = f.muc.value.replace(/[^\d.,]/g, ''); sang(); }); f.muc.addEventListener('focus', () => f.muc.select()); sang();
        },
        onSubmit: async f => { const x = Number(String(f.muc.value).trim().replace(',', '.')); if (!(x >= 0 && x < 100)) { D.toast('Nhập số từ 0 đến dưới 100', 'bad'); return false; } ghiCau('ck', x); ve(); return true; } });
    };
  }

  // ---------- Trang chủ: hai lối vào ----------
  D.homeDeXuat = () => {
    const a = D.viecHomNay().length, b = D.dsThuNo();
    const qh = b.filter(x => x.qh > 0).length;
    return `<div class="dx-home"><a href="#/viec-hom-nay"><b class="num">${num(a)}</b><span>Gọi hôm nay<small>khách cần liên hệ</small></span></a><a href="#/thu-no" class="do"><b class="num">${num(b.length)}</b><span>Thu nợ<small>${qh ? num(qh) + ' khách quá hạn' : 'khách còn nợ'}</small></span></a></div>`;
  };

  D.routes['ho-so-thieu'] = v => hoSo(v);
  D.routes['viec-hom-nay'] = v => homNay(v);
  D.routes['thu-no'] = v => thuNo(v);
  D.routes['goi-y-dat'] = v => datHang(v);
  D.routes['so-gia'] = v => soGiaTrang(v);
})();
