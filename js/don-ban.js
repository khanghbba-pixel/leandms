// Bản 1.1.125: đơn bán đi từng bước (GY_1226_1286, 1287), hàng đặt trước có hẹn giao (GY_1226_1266), phiếu giao đã ký (GY_1226_1288).
// Không thêm cột: hẹn giao là một việc cần làm gắn vào đơn, tiêu đề bắt đầu "Hẹn giao"; đồng ý cho nợ là một dòng ở Trao đổi của đơn.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, S, fmtDate } = D;
  const congNgay = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return D.ymd(x); };

  // ================= Người phụ trách kho, giao hàng, hoá đơn =================
  // Chọn ở Phân quyền. Chưa chọn ai thì quyền như cũ (người lập đơn và Quản lý)
  D.nguoiKho = () => (Array.isArray(S.settings?.phu_trach_kho) ? S.settings.phu_trach_kho : []).filter(id => S.profiles.some(p => p.id === id && p.active));
  // GY_1226_1320: nhân viên phụ trách kho, giao hàng, hoá đơn gọi là Điều phối đơn hàng (GY_0127_570)
  D.vaiTro = (p, dai = false) => (p?.role === 'nhan_vien' && D.nguoiKho().includes(p.id) ? 'Điều phối đơn hàng' : dai && p?.role === 'nhan_vien' ? 'Nhân viên khai thác kinh doanh' : D.ROLE[p?.role] || '');
  D.laKho = () => D.nguoiKho().includes(S.me.id);
  D.tenKho = () => D.nguoiKho().map(D.nameOf).join(', ');
  D.duocGiao = o => !!o && !(D.Store.trial && !o.is_trial) && (D.isMgr() || (D.nguoiKho().length ? D.laKho() : D.canEditDoc(D.DOCS.order, o)));
  // Hàng đã rời kho (kể cả giao một phần) mà có người phụ trách kho: chỉ Quản lý huỷ đơn hoặc sửa số lượng
  D.khoaSl = o => !!o && !D.isMgr() && !!D.nguoiKho().length && (['dang_giao', 'hoan_tat'].includes(o.status) || (S.pickings || []).some(k => k.src_type === 'order' && k.src_id === o.id && k.type === 'xuat' && k.status === 'hoan_tat'));
  D.hoiLamThay = async () => !D.nguoiKho().length || D.laKho() || D.confirm(`Làm thay ${esc(D.tenKho())}?`, `${D.tenKho()} đang phụ trách xuất kho và giao hàng.`, 'Làm thay', false);
  // Trả lời của Quản lý 31/12: chỉ hoàn thành giao hàng mới cần ảnh phiếu có chữ ký
  D.xongGiao = async o => {
    if (!D.coPhieuKy(o.id)) { D.toast('Chụp phiếu giao hàng có chữ ký trước, rồi mới hoàn thành được', 'bad'); $('.ky-card')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return false; }
    if (!(await D.hoiLamThay())) return false;
    const p = D.calc.payState(D.DOCS.order, o);
    if (p.left > 0 && !(await D.confirm('Hoàn thành giao hàng?', `Đơn còn ${money(p.left)} chưa thu, vẫn tính vào công nợ của khách.`, 'Hoàn thành', false))) return false;
    if (await D.attempt(() => D.Store.setDocStatus('order', o.id, 'hoan_tat'), `${o.code}: đã giao xong`)) await D.refresh(true);
    D.route(); return true;
  };

  // ================= Hàng đặt trước =================
  D.henGiao = oid => (S.activities || []).filter(a => a.model === 'order' && a.res_id === oid && !a.done && /^Hẹn giao/.test(a.summary || '')).sort((a, b) => a.due_date.localeCompare(b.due_date))[0] || null;
  D.hangThieu = items => {
    const can = new Map();
    (items || []).forEach(i => { if (i.product_id) can.set(i.product_id, (can.get(i.product_id) || 0) + Number(i.qty || 0)); });
    return [...can].filter(([id]) => { const p = S.products.find(x => x.id === id); return !p || D.isGoods(p); }).map(([id, sl]) => ({ id, sl, ton: D.calc.qty(id), ten: S.products.find(p => p.id === id)?.name || '' })).filter(x => x.ton < x.sl);
  };
  // Đơn mua đang về có ngày dự kiến thì lấy ngày đó, chưa có thì tính theo số ngày hàng về đang chọn ở Gợi ý đặt hàng
  D.ngayHangVe = thieu => {
    const t = D.today(); let tuDon = '';
    const ngay = thieu.map(x => {
      const m = (S.purchases || []).filter(o => o.status === 'da_dat' && o.expected_date >= t && (o.items || []).some(i => i.product_id === x.id)).sort((a, b) => a.expected_date.localeCompare(b.expected_date))[0];
      if (m) { tuDon = m.code; return m.expected_date; }
      let n = 15; try { n = Number(JSON.parse(localStorage.getItem('leandms-dx-ngayve'))) || 15; } catch (_) { /* dùng 15 ngày */ }
      return congNgay(t, n);
    }).sort().pop() || t;
    return { ngay, tuDon };
  };
  D.datTruoc = o => { if (!o || !['moi', 'da_xac_nhan'].includes(o.status)) return null; const h = D.henGiao(o.id); return h ? { h, du: !D.hangThieu(o.items).length } : null; };
  D.datTruocChu = o => { const x = D.datTruoc(o); return x ? (x.du ? 'Đủ hàng, giao được' : `Đặt trước · giao ${fmtDate(x.h.due_date).slice(0, 5)}`) : ''; };
  D.luuHenGiao = async (o, ngay, thieu, nguoi, ghi = '') => {
    const h = D.henGiao(o.id), note = thieu.map(x => `${x.ten}: cần ${num(x.sl)}, tồn ${num(x.ton)}`).join('; ') + (ghi ? `. Ghi chú: ${ghi}` : '');
    if (h && h.due_date === ngay && h.note === note) return;
    await D.Store.saveActivity({ ...(h ? { id: h.id } : {}), model: 'order', res_id: o.id, type: 'todo', summary: 'Hẹn giao hàng đặt trước', note, due_date: ngay, user_id: nguoi || S.me.id });
  };
  D.xongHenGiao = async oid => { const h = D.henGiao(oid); if (h) try { await D.Store.doneActivity(h.id, 'Đã xuất kho'); } catch (_) { /* việc của người khác thì họ tự đóng */ } };
  // GY_1226_1315, 1316: không còn khung hiện sẵn. Dòng nào thiếu hàng thì có nút Đặt trước, chạm mới mở phiếu này
  D.docHen = oid => { const h = oid ? D.henGiao(oid) : null; return h ? { ngay: h.due_date, ghi: String(h.note || '').split('. Ghi chú: ')[1] || '' } : null; };
  D.nutDatTruoc = hen => `<button type="button" class="dt-nut${hen?.ngay ? ' co' : ''}" data-dat-truoc><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.500" width="16" height="14.500" rx="3"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4M12 12.800v4.400M9.800 15h4.400"/></svg>${hen?.ngay ? `Giao ${fmtDate(hen.ngay).slice(0, 5)}` : 'Đặt trước'}</button>`;
  D.phieuDatTruoc = ({ thieu, hen, sua, xong }) => {
    const ve = D.ngayHangVe(thieu), t = D.today();
    const s = D.sheet({
      title: 'Hàng đặt trước', sub: ve.tuDon ? `Hàng về theo đơn mua ${esc(ve.tuDon)}, dự kiến ${fmtDate(ve.ngay)}` : 'Kho hết hàng, hẹn khách ngày giao.', submit: sua ? 'Lưu hẹn' : 'Đóng',
      body: `<div class="dt-ds">${thieu.map(x => `<div><b>${esc(x.ten)}</b><span>Khách đặt ${num(x.sl)} · tồn ${num(x.ton)} · <em>thiếu ${num(x.sl - Math.max(0, x.ton))}</em></span></div>`).join('')}</div>
        <label class="field"><span>Ngày hẹn giao</span><input type="date" name="ngay" min="${hen?.ngay && hen.ngay < t ? hen.ngay : t}" value="${esc(hen?.ngay || ve.ngay)}" ${sua ? '' : 'disabled'}></label>
        ${sua ? `<div class="dt-nhanh">${[3, 7, 15].map(n => `<button type="button" data-dn="${n}">${n} ngày</button>`).join('')}</div>` : ''}
        <label class="field"><span>Ghi chú</span><input name="ghi" maxlength="200" value="${esc(hen?.ghi || '')}" placeholder="Khách nhận trước một phần, đổi màu..." ${sua ? '' : 'disabled'}></label>
        ${sua && D.isMgr() && !ve.tuDon ? '<button type="button" class="dt-mua" data-mua>Đặt mua số thiếu</button>' : ''}`,
      onOpen: f => {
        const sang = () => $$('[data-dn]', f).forEach(b => b.setAttribute('aria-pressed', String(congNgay(t, Number(b.dataset.dn)) === f.ngay.value)));
        $$('[data-dn]', f).forEach(b => { b.onclick = () => { f.ngay.value = congNgay(t, Number(b.dataset.dn)); sang(); }; });
        f.ngay.addEventListener('input', sang); sang();
        // Ghi ngày hẹn đang chọn rồi mới sang phiếu đặt mua, để không mất ngày vừa chọn
        const mua = $('[data-mua]', f); if (mua) mua.onclick = async () => { if (await luu(f)) D.datMuaThieu(thieu, ma => D.toast(`Đã tạo đơn mua ${ma}`, 'good')); };
      },
      onSubmit: f => (sua ? luu(f) : true)
    });
    const luu = async f => {
      if (!f.ngay.value || f.ngay.value < t) { D.toast('Chọn ngày hẹn giao từ hôm nay trở đi', 'bad'); return false; }
      return (await xong({ ngay: f.ngay.value, ghi: f.ghi.value.trim() })) !== false;
    };
    return s;
  };

  // Tạo đơn mua nháp cho số đang thiếu, không rời đơn bán đang lập
  D.datMuaThieu = (thieu, xong) => {
    const ncc = (S.suppliers || []).filter(x => x.active !== false);
    if (!ncc.length) return D.toast('Chưa có nhà cung cấp, thêm ở Mua hàng > Nhà cung cấp', 'bad');
    const cu = (S.purchases || []).filter(o => (o.items || []).some(i => thieu.some(x => x.id === i.product_id))).sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)))[0]?.partner_id;
    D.sheet({
      title: 'Đặt mua số thiếu', sub: 'Tạo đơn mua nháp, xem lại giá rồi mới đặt.', submit: 'Tạo đơn mua nháp',
      body: `<label class="field"><span>Nhà cung cấp</span><select name="ncc"><option value="">Chọn nhà cung cấp</option>${ncc.map(x => `<option value="${x.id}" ${x.id === cu ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        ${thieu.map((x, i) => `<label class="dt-sl"><span>${esc(x.ten)}</span><input name="sl${i}" inputmode="numeric" value="${Math.ceil(x.sl - x.ton)}" aria-label="Số lượng ${esc(x.ten)}"></label>`).join('')}`,
      onSubmit: async f => {
        const s = ncc.find(x => x.id === Number(f.ncc.value)); if (!s) { D.toast('Chọn nhà cung cấp', 'bad'); return false; }
        const items = thieu.map((x, i) => { const p = S.products.find(z => z.id === x.id); return { product_id: x.id, product_name: p.name, unit: p.unit, qty: D.parseQty(f['sl' + i].value), price: Number(p.cost) || 0 }; }).filter(x => x.qty > 0);
        if (!items.length) { D.toast('Nhập số lượng cần mua', 'bad'); return false; }
        const kq = await D.attempt(() => D.Store.saveDoc('purchase', { order_date: D.today(), partner_id: s.id, partner_name: s.name, phone: s.phone || '', address: s.address || '', shipping_fee: 0, discount: 0, note: 'Mua cho đơn đặt trước' }, items), 'Đã tạo đơn mua nháp');
        if (kq === false) return false;
        await D.refresh(true); xong(kq?.code || S.purchases.find(x => x.id === (kq?.id ?? kq))?.code || ''); return true;
      }
    });
  };

  // ================= Từng bước của đơn =================
  const laQl = id => ['quan_ly', 'admin'].includes(S.profiles.find(p => p.id === id)?.role);
  const chuDon = oid => (S.messages || []).filter(m => m.model === 'order' && m.res_id === oid).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  // Chỉ tính lời đồng ý do Quản lý ghi, đúng khách đó và đơn không lớn hơn số đã đồng ý. Đổi khách hoặc tăng tiền thì phải hỏi lại
  const daQuyetNo = o => chuDon(o.id).some(m => { const x = m.values || {}; return x.cho_no === true && laQl(m.author_id) && Number(x.partner_id) === Number(o.partner_id) && Number(o.total || 0) <= Number(x.total) + 0.5; });
  // Đơn nháp còn vướng công nợ: khách vượt hạn mức hoặc nợ quá hạn mà chưa ai quyết
  D.vuongNo = o => !!(o && o.status === 'moi' && o.partner_id && !daQuyetNo(o) && D.debtCheck(S.customers.find(c => c.id === o.partner_id), Number(o.total) || 0, o.id)?.bad);
  // Phiếu ký luôn lưu ở đơn (kho chụp ngay trên phiếu xuất cũng lưu về đơn), máy chủ kiểm người gắn và tệp
  D.coPhieuKy = oid => (S.messages || []).some(m => m.model === 'order' && m.res_id === oid && m.values?.phieu_ky);
  D.buocDon = (o, { canEdit, phieu, conThu, thuDuoc, tuChoi }) => {
    if (!o || o.status === 'huy') return '';
    const mgr = D.isMgr(), st = o.status, sau = ['dang_giao', 'hoan_tat'].includes(st), ds = [], hr = o.help_reason;
    const nut = (chu, thuoc) => `<button type="button" class="btn sm primary" ${thuoc}>${chu}</button>`;
    const cho = `Chờ ${D.nameOf(o.help_to) || 'Quản lý'} xử lý`;
    const xuLy = mgr || o.help_to === S.me.id ? nut('Đã xử lý', 'data-bam="#helpok"') : '';
    ds.push({ t: 'Lập báo giá', x: true });
    if (st === 'moi') {
      const vuong = D.vuongNo(o);
      if (hr === 'cong_no') ds.push({ t: 'Công nợ, bảo lãnh', p: cho, n: mgr ? nut('Đồng ý cho nợ', 'data-cho-no') : xuLy });
      else if (vuong) ds.push({ t: 'Công nợ, bảo lãnh', p: 'Khách vượt hạn nợ', n: mgr ? nut('Đồng ý cho nợ', 'data-cho-no') : canEdit ? nut('Đề xuất', 'data-de-xuat-no') : '' });
      else if (daQuyetNo(o)) ds.push({ t: 'Công nợ, bảo lãnh', x: true });
      if (hr && hr !== 'cong_no') ds.push({ t: `Đề xuất: ${D.HELP[hr] || hr}`, p: cho, n: xuLy });
      const doi = o.approval_state === 'can_duyet';
      ds.push(tuChoi ? { t: 'Sửa lại đơn', p: 'Quản lý trả lại, sửa rồi gửi lại', n: canEdit && !mgr ? nut('Gửi lại', 'data-bam="#req_post"') : '' }
        : { t: 'Ghi số', p: doi ? 'Chờ Quản lý đồng ý' : mgr ? '' : 'Gửi Quản lý xác nhận', n: mgr ? nut('Đồng ý ghi số', 'data-bam="#apv,[data-to=da_xac_nhan]"') : doi || !canEdit ? '' : nut('Đề nghị ghi số', 'data-bam="#req_post"') });
    } else ds.push({ t: 'Ghi số', x: true });
    const dt = D.datTruocChu(o);
    if (hr && st === 'da_xac_nhan') ds.push({ t: `Đề xuất: ${D.HELP[hr] || hr}`, p: cho, n: xuLy });
    ds.push({ t: 'Kho xuất hàng', x: sau, p: dt || (D.nguoiKho().length ? `${D.tenKho()} đang xử lý` : 'Kho xác nhận ở phiếu kho'), n: phieu ? `<a class="btn sm primary" href="#/kho/phieu/${phieu}">Phiếu kho</a>` : '' });
    const giao = D.duocGiao(o), aiKho = D.nguoiKho().length ? `Chờ ${D.tenKho()}` : '';
    ds.push({ t: 'Phiếu giao có chữ ký', x: D.coPhieuKy(o.id) || st === 'hoan_tat', p: 'Đang giao. Chụp phiếu khách ký', n: nut('Tải phiếu', 'data-toi-ky') });
    ds.push({ t: 'Hoàn thành giao hàng', x: st === 'hoan_tat', p: giao ? 'Đủ phiếu ký thì bấm' : aiKho, n: giao ? nut('Hoàn thành', 'data-xong-giao') : '' });
    ds.push({ t: 'Thu đủ tiền', x: sau && conThu <= 0.5, p: conThu > 0.5 ? 'Còn ' + D.short(conThu) : '', n: thuDuoc ? nut('Thu tiền', 'data-bam="#pay"') : '' });
    const i = ds.findIndex(x => !x.x), b = ds[i];
    const o1 = (x, k) => `<li class="${x.x ? 'x' : k === i ? 'nay' : ''}"><i>${x.x ? '✓' : k + 1}</i><span>${esc(x.t)}${k === i && x.p ? `<small>${esc(x.p)}</small>` : ''}</span></li>`;
    return `<div class="buoc${b ? '' : ' het'}"><details><summary><span class="buoc-so">${b ? `${i + 1}/${ds.length}` : '✓'}</span><span class="buoc-t"><b>${b ? esc(b.t) : 'Đơn đã xong hết các bước'}</b>${b?.p ? `<small>${esc(b.p)}</small>` : ''}</span>${D.icon('down', 'chev')}</summary><ol>${ds.map(o1).join('')}</ol></details>${b?.n || ''}</div>`;
  };
  D.ganBuoc = (v, o, { saveFirst, coDon }) => {
    $$('[data-bam]', v).forEach(b => { const dich = () => $(b.dataset.bam, v); if (!dich()) { b.remove(); return; } b.onclick = () => dich()?.click(); });
    $$('[data-xong-giao]', v).forEach(b => { b.onclick = async () => { if (await saveFirst()) D.xongGiao(coDon()); }; });
    $$('[data-toi-ky]', v).forEach(b => { b.onclick = () => { const k = $('.ky-card', v); if (!k) return; const tab = $('.ftabs button[data-tab="hist"]', v); if (k.closest('[hidden]') && tab) tab.click(); setTimeout(() => k.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); }; });
    $$('[data-de-xuat-no]', v).forEach(b => { b.onclick = async () => { if (await saveFirst()) D.helpSheet(coDon(), { title: 'Đề xuất công nợ', sub: 'Quản lý đồng ý rồi mới tới bước ghi số.', reason: 'Nội dung đề xuất', to: 'Gửi cho', submit: 'Gửi đề xuất', chon: 'cong_no', mau: 'Khách hẹn trả ngày nào, ai bảo lãnh' }); }; });
    $$('[data-cho-no]', v).forEach(b => { b.onclick = async () => {
      if (!(await saveFirst())) return;
      const d = coDon(), k = D.debtCheck(S.customers.find(c => c.id === d.partner_id), Number(d.total) || 0, d.id);
      D.sheet({
        title: 'Đồng ý cho nợ đơn này', sub: esc(d.partner_name), submit: 'Đồng ý cho nợ',
        body: `<p class="small">${esc([k?.over ? `Nợ sau đơn này ${money(k.after)}, hạn mức ${money(k.limit)}` : '', k?.late ? `Có đơn nợ ${num(k.oldestDays)} ngày, được nợ ${num(k.days)} ngày` : ''].filter(Boolean).join('. '))}.</p>
          <div class="form-grid"><label class="field"><span>Khách hẹn trả ngày</span><input type="date" name="ngay" min="${D.today()}"></label><label class="field"><span>Người bảo lãnh</span><select name="bl"><option value="">Không có</option>${S.profiles.filter(p => p.active).map(p => `<option>${esc(p.full_name)}</option>`).join('')}</select></label>
          <label class="field wide"><span>Ghi chú</span><input name="note" maxlength="200" placeholder="Không bắt buộc"></label></div>`,
        onSubmit: async f => {
          const chu = ['Đồng ý cho nợ', f.ngay.value && `khách hẹn trả ${fmtDate(f.ngay.value)}`, f.bl.value && `bảo lãnh: ${f.bl.value}`, f.note.value.trim()].filter(Boolean).join(' · ');
          const ok = await D.attempt(async () => {
            await D.Store.postMessage({ model: 'order', res_id: d.id, kind: 'note', body: chu, values: { cho_no: true, partner_id: d.partner_id, total: Number(d.total) || 0 } });
            if (d.help_reason === 'cong_no') await D.Store.resolveHelp(d.id, chu);
          }, 'Đã ghi, chuyển sang bước ghi số');
          if (ok !== false) { await D.refresh(true); D.route(); }
          return ok;
        }
      });
    }; });
    // chạm ra ngoài thì danh sách bước tự đóng
    const dt = $('.buoc details', v); if (dt) dt.addEventListener('toggle', () => { if (!dt.open) return; const tat = e => { if (dt.contains(e.target)) return; dt.open = false; document.removeEventListener('pointerdown', tat); }; document.addEventListener('pointerdown', tat); });
  };

  // ================= Phiếu giao đã ký =================
  const ngayDung = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  D.phieuKyCard = async (v, o, neo) => {
    const anchor = neo || $('#chat', v); if (!anchor) return;
    const box = document.createElement('div'); box.className = 'card ky-card';
    anchor.before(box);
    const duoc = !(D.inTrial?.() && !o.is_trial) && (D.isMgr() || D.laKho() || o.created_by === S.me.id || o.salesperson_id === S.me.id);
    const may = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.500h3.500L9 6h6l1.500 2.500H20v10.500H4z"/><circle cx="12" cy="13.300" r="3.200"/></svg>', tep = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.500V4.500m-4 4 4-4 4 4M5 14.500V19h14v-4.500"/></svg>';
    const ve = async () => {
      const ms = (await D.Store.phieuKy([o.id])).slice().reverse(), tong = D.tepKy(ms).length;
      box.innerHTML = `<div class="ky-dau"><h2>Phiếu giao đã ký</h2><span class="ky-tt ${tong ? 'co' : ''}">${tong ? `Đã có ${num(tong)} tệp` : 'Chưa có'}</span></div>
        ${duoc ? `<div class="ky-nut"><label>${may}<b>Chụp phiếu</b><input type="file" accept="image/*" capture="environment"></label><label>${tep}<b>Chọn ảnh, PDF</b><input type="file" accept="image/*,application/pdf" multiple></label></div>` : ''}
        ${ms.map((m, i) => { const x = m.values || {}; return `<div class="ky-lan"><p><b>${x.nguoi ? esc(String(x.nguoi)) : 'Người nhận chưa ghi'}</b><span>${esc(fmtDate(ngayDung(x.ngay) ? x.ngay : D.ymd(new Date(m.created_at))))}</span>${x.tinh_trang ? `<em class="${x.tinh_trang === 'du' ? 'du' : 'thieu'}">${x.tinh_trang === 'du' ? 'Đủ hàng' : 'Thiếu hoặc hư'}</em>` : ''}</p>${x.ghi_chu ? `<p class="ky-gc">${esc(String(x.ghi_chu))}</p>` : ''}${D.chatFiles.html(D.tepKy([m]), 'ky' + i)}</div>`; }).join('') || '<p class="ky-nhac">Phiếu cần đủ: chữ ký khách, ngày nhận, số lượng thực nhận.</p>'}`;
      D.chatFiles.bind(box, k => { const [a, b] = k.split(':'); return D.tepKy([ms[Number(a.slice(2))]])[Number(b)]; });
      $$('input[type=file]', box).forEach(inp => { inp.onchange = () => { const ds = [...inp.files]; inp.value = ''; if (ds.length) ghi(ds); }; });
    };
    const ghi = ds => {
      const url = ds.map(f => (f.type.startsWith('image/') ? URL.createObjectURL(f) : ''));
      D.sheet({
        title: 'Lưu phiếu giao', sub: `${esc(o.code)} · ${esc(o.partner_name)}`, submit: 'Lưu phiếu',
        body: `<div class="ky-xem">${ds.map((f, i) => (url[i] ? `<img src="${url[i]}" alt="${esc(f.name)}">` : `<span>${esc(f.name)}</span>`)).join('')}</div>
          <div class="form-grid"><label class="field"><span>Người nhận hàng</span><input name="nguoi" maxlength="80" placeholder="Tên người ký"></label><label class="field"><span>Ngày nhận</span><input type="date" name="ngay" value="${D.today()}" max="${D.today()}"></label></div>
          <div class="field"><span>Tình trạng hàng</span><select name="tt"><option value="du">Đủ hàng</option><option value="thieu">Thiếu hoặc hư</option></select></div>
          <label class="field"><span>Ghi chú</span><input name="gc" maxlength="300" placeholder="Thiếu gì, hư gì, hẹn bù khi nào"></label>`,
        onOpen: f => D.oChon(f.tt),
        onSubmit: async f => {
          if (f.tt.value === 'thieu' && !f.gc.value.trim()) { D.toast('Ghi rõ thiếu hoặc hư gì', 'bad'); f.gc.focus(); return false; }
          const x = { nguoi: f.nguoi.value.trim(), ngay: f.ngay.value, tinh_trang: f.tt.value, ghi_chu: f.gc.value.trim() };
          const ok = await D.attempt(async () => {
            const up = []; for (const file of ds) up.push(await D.Store.uploadChatFile(file));
            await D.Store.postMessage({ model: 'order', res_id: o.id, kind: 'note', body: 'Phiếu giao đã ký' + (x.nguoi ? ` · ${x.nguoi} nhận` : '') + (x.tinh_trang === 'thieu' ? ` · thiếu hoặc hư: ${x.ghi_chu}` : ''), values: { files: up, phieu_ky: true, ...x } });
          }, 'Đã lưu phiếu giao');
          if (ok !== false) { url.forEach(u => u && URL.revokeObjectURL(u)); await D.refresh(true); D.route(); }
          return ok;
        }
      });
    };
    await ve();
  };
})();
