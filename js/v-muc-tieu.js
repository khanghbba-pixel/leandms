// Tiện ích Mục tiêu & công việc (bản 1.1.75, GY_1226_728): theo bảng tính anh Hai gửi, gồm việc theo mục tiêu, các bước thực hiện, tổng quan.
// Hoàn thành hành động và đạt điều kiện đầu ra là hai việc khác nhau, nên tính riêng hai tỷ lệ. Quy tắc cảnh báo giữ đúng thứ tự như bảng tính.
// Dữ liệu tải riêng khi mở màn (supabase/40-muc-tieu-cong-viec.sql), không nằm trong app_snapshot. Chạy thử thì lưu trong máy.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, num, S, fmtDate } = D;
  const BANG = 'muc_tieu_viec', KHO = 'leandms-demo-muc-tieu';
  const TT = { chua: ['Chưa thực hiện', 'var(--gray)'], dang: ['Đang thực hiện', 'var(--accent)'], phoi_hop: ['Chờ phối hợp', 'var(--orange)'], danh_gia: ['Chờ đánh giá', 'var(--indigo)'], xong: ['Hoàn thành', 'var(--good)'], dung: ['Tạm dừng', 'var(--gray)'], huy: ['Hủy', 'var(--gray)'] };
  const TTB = { chua: 'Chưa thực hiện', dang: 'Đang thực hiện', phoi_hop: 'Chờ phối hợp', xong: 'Hoàn thành' };
  const UT = { lam_ngay: ['Quan trọng, gấp', 'Làm ngay', 'var(--bad)'], lap_kh: ['Quan trọng, không gấp', 'Lập kế hoạch', 'var(--accent)'], uy_quyen: ['Không quan trọng, gấp', 'Ủy quyền', 'var(--orange)'], cat_giam: ['Không quan trọng, không gấp', 'Cắt giảm', 'var(--gray)'] };
  const DAT = { dat: 'Đạt', mot_phan: 'Đạt một phần', chua_dat: 'Chưa đạt' };
  const DON_VI = ['Cty YMS', 'NPP TPT', 'NPP TK', 'Cty KT'];
  const PHOI_HOP = [...DON_VI, 'Khách hàng', 'NPP khác', 'Đơn vị khác', 'Không áp dụng'];
  const DAU_MOI = ['Tự xử lý', 'NVKD', 'Telesales', 'TP.KD', 'BGĐ', 'Chủ NPP / Chủ DN', 'Quản lý NPP', 'Kế toán', 'Sales Admin', 'Kho / giao vận', 'Kỹ thuật / bảo hành', 'Marketing / Online', 'Khách hàng', 'NPP', 'Khác'];
  const NHOM = ['Mở KH mới', 'Chăm sóc KH', 'Phát triển NPP', 'Kế hoạch / doanh số', 'Công nợ / tiền thu', 'Giá / chính sách', 'Đơn hàng / giao hàng', 'Bảo hành / kỹ thuật', 'Báo cáo / dữ liệu', 'Phối hợp nội bộ', 'Đào tạo / Phát triển năng lực', 'Cá nhân', 'Khác'];
  const VUONG = ['Không có', 'KH/NPP chưa đồng thuận', 'Giá / chính sách', 'Công nợ / hạn mức', 'Tồn kho / giao vận', 'Bảo hành / kỹ thuật', 'Thiếu dữ liệu', 'Chờ phê duyệt', 'Thiếu nguồn lực', 'Chưa thống nhất phối hợp', 'Khác'];
  const ds = (l, v, trong = 'Chọn') => [['', trong], ...(v && !l.includes(v) ? [v, ...l] : l).map(x => [x, x])];

  const M = (D.mucTieu = { at: 0, viec: [], off: false });
  // Các bước là dữ liệu tự do (jsonb): chỉ nhận đúng ô, đúng kiểu, để một dòng hỏng hay cố ý ghi bậy không phá màn của người khác
  const O_BUOC = { viec: 300, dieu_kien: 300, han: 10, tt: 10, dat: 10, phoi_hop: 60, dau_moi: 60, nguon_luc: 300, ket_qua: 1000 };
  const sachBuoc = L => (Array.isArray(L) ? L : []).filter(b => b && typeof b === 'object' && !Array.isArray(b)).slice(0, 50).map(b => {
    const o = Object.fromEntries(Object.entries(O_BUOC).map(([k, n]) => [k, typeof b[k] === 'string' ? b[k].slice(0, n) : '']));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.han)) o.han = '';
    if (!Object.hasOwn(TTB, o.tt)) o.tt = 'chua';
    if (!['dat', 'chua_dat'].includes(o.dat)) o.dat = '';
    return o;
  });
  const sach = x => ({ ...x, buoc: sachBuoc(x.buoc) });
  M.sach = sach;
  const cuaToi = x => x.user_id === S.me.id;
  const buocCo = x => (x.buoc || []).filter(b => String(b.viec || '').trim());
  // Tỷ lệ theo bước: null = việc chưa có bước nào (bảng tính ghi n.a.)
  M.tienDo = x => { const b = buocCo(x); return b.length ? b.filter(i => i.tt === 'xong').length / b.length : null; };
  M.dieuKien = x => { const b = buocCo(x); return b.length ? b.filter(i => String(i.dieu_kien || '').trim() && i.dat === 'dat').length / b.length : null; };
  const cach = d => Math.round((new Date(d + 'T00:00:00') - new Date(D.today() + 'T00:00:00')) / 864e5);
  M.canhBao = x => {
    if (x.trang_thai === 'huy') return ['huy', 'Đã hủy', 'var(--gray)'];
    if (x.trang_thai === 'xong') return M.tienDo(x) === 1 && M.dieuKien(x) === 1 ? ['du', 'Đã hoàn thành', 'var(--good)'] : ['kiem', 'Kiểm tra mục tiêu', 'var(--orange)'];
    if (!x.deadline) return ['thieu', 'Thiếu deadline', 'var(--orange)'];
    if (x.bat_dau && x.bat_dau > x.deadline) return ['sai', 'Ngày bắt đầu sau deadline', 'var(--bad)'];
    const n = cach(x.deadline);
    return n < 0 ? ['qua', `Quá hạn ${-n} ngày`, 'var(--bad)'] : n === 0 ? ['nay', 'Đến hạn hôm nay', 'var(--orange)'] : n <= 3 ? ['gan', `Còn ${n} ngày`, 'var(--orange)'] : ['trong', 'Trong hạn', 'var(--good)'];
  };
  const conMo = x => !['xong', 'huy'].includes(x.trang_thai);
  const thieuBuoc = b => !String(b.viec || '').trim() || !String(b.dieu_kien || '').trim();
  const pt = v => (v == null ? 'Chưa có bước' : Math.round(v * 100) + '%');
  const thanh = (v, c = 'var(--accent)') => `<span class="mt-bar"><i style="width:${Math.round((v || 0) * 100)}%;background:${c}"></i></span>`;

  // ================= Dữ liệu =================
  const demo = () => D.Store.mode === 'demo';
  const ngay = n => D.ymd(new Date(Date.now() + n * 864e5));
  const COT = ['noi_dung', 'don_vi', 'phoi_hop', 'dau_moi', 'nhom', 'deadline', 'bat_dau', 'gio_du_kien', 'uu_tien', 'trang_thai', 'muc_dich', 'muc_tieu', 'cach_lam', 'nguon_luc', 'nhom_vuong', 'vuong_mac', 'ket_qua', 'dat_muc_dich', 'bai_hoc', 'buoc'];
  const luuMay = () => { try { localStorage.setItem(KHO, JSON.stringify(M.goc)); } catch (_) { /* bỏ qua */ } };
  function mau() {
    const b = (viec, dieu_kien, han, tt, dat = '') => ({ viec, dieu_kien, han: ngay(han), tt, dat, phoi_hop: '', dau_moi: '', nguon_luc: '', ket_qua: '' });
    const v = (id, x) => ({ id, user_id: S.me.id, ma: 'CV-' + String(id).padStart(3, '0'), ...Object.fromEntries(COT.map(k => [k, k === 'buoc' ? [] : ['deadline', 'bat_dau', 'gio_du_kien'].includes(k) ? null : ''])), trang_thai: 'chua', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...x });
    return [
      v(1, { noi_dung: 'Chuyển nhóm khách tỉnh về nhà phân phối', don_vi: 'Cty YMS', nhom: 'Phát triển NPP', deadline: ngay(34), bat_dau: ngay(-4), uu_tien: 'lap_kh', trang_thai: 'dang', muc_dich: 'Phát triển kênh bền vững, tránh chồng khách.', muc_tieu: 'Chốt danh sách khách đồng ý, nhóm hàng chủ lực và lịch chăm sóc.', buoc: [b('Tổng hợp dữ liệu khách', 'Có danh sách khách, sản lượng', -2, 'xong', 'dat'), b('Gửi thông báo, gọi hẹn lịch', 'Khách nhận tin và có lịch hẹn', 1, 'dang'), b('Trình bày kế hoạch, đàm phán', 'Chốt nhóm hàng, sản lượng', 18, 'chua'), b('Lập lịch chăm sóc tuần', 'Có lịch và người theo dõi', 34, 'chua')] }),
      v(2, { noi_dung: 'Chốt kế hoạch thu tiền tuần', don_vi: 'NPP TK', phoi_hop: 'Cty YMS', dau_moi: 'Kế toán', nhom: 'Công nợ / tiền thu', deadline: ngay(-2), bat_dau: ngay(-4), uu_tien: 'lam_ngay', trang_thai: 'dang', buoc: [b('Thu thập kế hoạch từng người', 'Đủ kế hoạch của cả đội', -4, 'xong', 'dat'), b('Đối chiếu công nợ', 'Thống nhất phương án', -2, 'dang')] }),
      v(3, { noi_dung: 'Tổng hợp dữ liệu khách cho kế hoạch năm sau', don_vi: 'NPP TPT', nhom: 'Báo cáo / dữ liệu', deadline: ngay(-5), uu_tien: 'lam_ngay', trang_thai: 'xong', dat_muc_dich: 'dat', buoc: [b('Xuất dữ liệu, phân nhóm khách', 'Danh sách đã chuẩn hóa', -5, 'xong', 'dat')] }),
      v(4, { noi_dung: 'Sắp xếp tài liệu tham khảo', nhom: 'Cá nhân', deadline: ngay(9), uu_tien: 'cat_giam', trang_thai: 'dung' })
    ];
  }
  M.nap = async force => {
    if (!force && M.uid === S.me.id && Date.now() - M.at < 60000) return;
    if (demo()) {
      if (!M.goc) { try { M.goc = JSON.parse(localStorage.getItem(KHO)); } catch (_) { /* dữ liệu hỏng thì tạo lại */ } }
      if (!Array.isArray(M.goc)) { M.goc = mau(); luuMay(); }
      M.goc = M.goc.map(sach);
      M.viec = M.goc.filter(x => D.isMgr() || cuaToi(x));
    } else {
      const { data, error } = await D.Store.client.from(BANG).select('*').order('created_at', { ascending: false }).limit(2000);
      if (error) { if (/42P01|PGRST205|does not exist|Could not find the table/i.test(`${error.code} ${error.message}`)) { M.off = true; return; } throw new Error(D.Store.viErr(error)); }
      M.viec = (data || []).map(sach);
    }
    M.off = false; M.at = Date.now(); M.uid = S.me.id;
  };
  const luu = async (id, vals) => {
    const r = Object.fromEntries(COT.filter(k => k in vals).map(k => [k, vals[k]]));
    let x;
    if (demo()) {
      if (id) { x = M.goc.find(g => g.id === id); if (!x || !cuaToi(x)) throw new Error('Chỉ người ghi việc này sửa được'); Object.assign(x, r, { updated_at: new Date().toISOString() }); }
      else { const so = Math.max(0, ...M.goc.filter(cuaToi).map(g => +g.ma.slice(3))) + 1; x = { ...mau()[3], ...Object.fromEntries(COT.map(k => [k, k === 'buoc' ? [] : ['deadline', 'bat_dau', 'gio_du_kien'].includes(k) ? null : ''])), ...r, id: Math.max(0, ...M.goc.map(g => g.id)) + 1, user_id: S.me.id, ma: 'CV-' + String(so).padStart(3, '0'), created_at: new Date().toISOString() }; M.goc.unshift(x); }
      luuMay();
    } else {
      const q = D.Store.client.from(BANG), { data, error } = await (id ? q.update(r).eq('id', id) : q.insert(r)).select().single();
      if (error) throw new Error(D.Store.viErr(error)); x = sach(data);
    }
    const i = M.viec.findIndex(g => g.id === x.id); if (i < 0) M.viec.unshift(x); else M.viec[i] = x;
    return x;
  };
  const xoa = async id => {
    if (demo()) { M.goc = M.goc.filter(x => x.id !== id); luuMay(); } else { const { error } = await D.Store.client.from(BANG).delete().eq('id', id).select().single(); if (error) throw new Error(D.Store.viErr(error)); }
    M.viec = M.viec.filter(x => x.id !== id);
  };

  // Phần 2 (GY_1226_843): các ô bổ sung sau.
  const P2 = ['muc_tieu', 'cach_lam', 'nguon_luc', 'gio_du_kien', 'phoi_hop', 'dau_moi', 'nhom_vuong', 'vuong_mac', 'ket_qua', 'dat_muc_dich', 'bai_hoc'];
  const soP2 = x => P2.filter(k => x[k] != null && x[k] !== '').length;
  const chuP2 = x => (soP2(x) ? `Đã điền ${soP2(x)}/${P2.length} ô` : 'Chưa bổ sung');

  // ================= Danh sách =================
  const muc = (cur, them = '') => `<div class="mt-dau"><div class="seg dw-seg" role="navigation" aria-label="Quản lý công việc">${[['muc-tieu', 'Công việc'], ['muc-tieu/tong-quan', 'Tổng quan']].map(([h, t]) => `<a href="#/${h}" aria-current="${h === cur ? 'page' : 'false'}">${t}</a>`).join('')}</div>${them}</div>`;
  const utP = x => (UT[x.uu_tien] ? D.pill(UT[x.uu_tien][1], UT[x.uu_tien][2]) : '');
  const cbP = x => { const c = M.canhBao(x); return D.pill(c[1], c[2]); };
  function danhSach(v, params) {
    D.nav = 'muc-tieu';
    const mgr = D.isMgr(), loc = params?.get?.('loc');
    const cua = M.viec.filter(x => !mgr || cuaToi(x)), mo = cua.filter(conMo);
    const oSo = [['Đang mở', mo.length, 'mo', 'xanh'], ['Quá hạn', mo.filter(x => M.canhBao(x)[0] === 'qua').length, 'cb:qua', 'do'], ['Đến hạn gần', mo.filter(x => ['nay', 'gan'].includes(M.canhBao(x)[0])).length, 'cb:nay,cb:gan', 'cam'], ['Đã xong', cua.filter(x => x.trang_thai === 'xong').length, 'tt:xong', 'luc']];
    v.innerHTML = `${muc('muc-tieu')}<div class="mt-o">${oSo.map(([t, n, k, c]) => `<button type="button" class="${c}" data-o="${k}"><b class="num">${num(n)}</b><span>${t}</span></button>`).join('')}</div><form class="mt-nhanh" novalidate><div><input name="ten" maxlength="300" placeholder="Thêm việc nhanh, vd: Gọi chị Lan chốt đơn" autocomplete="off" aria-label="Tên việc mới"><button type="submit" class="btn primary">Thêm</button></div>
      <div class="mt-khi" role="group" aria-label="Hạn">${[[0, 'Hôm nay'], [1, 'Mai'], [7, 'Tuần này'], ['', 'Không hạn']].map(([n, t]) => `<button type="button" data-khi="${n}" aria-pressed="${n === 0}">${t}</button>`).join('')}</div></form><div id="lv" class="mt-lv"></div>`;
    // GY_1226_1038: gõ tên, chọn hạn, bấm Thêm là xong; chi tiết mở việc ra điền sau
    const nhanh = $('.mt-nhanh', v); let khi = '0';
    $$('[data-khi]', nhanh).forEach(b => { b.onclick = () => { khi = b.dataset.khi; $$('[data-khi]', nhanh).forEach(x => x.setAttribute('aria-pressed', String(x === b))); }; });
    nhanh.onsubmit = async e => {
      e.preventDefault();
      const ten = nhanh.ten.value.trim(); if (!ten) return nhanh.ten.focus();
      const han = khi === '' ? null : khi === '7' ? ngay((7 - new Date().getDay()) % 7) : ngay(Number(khi));
      const nut = $('button[type=submit]', nhanh); nut.disabled = true;
      const ok = await D.attempt(() => luu(null, { noi_dung: ten, deadline: han, trang_thai: 'chua' }), 'Đã thêm việc');
      nut.disabled = false;
      if (ok) danhSach(v, params);
    };
    // Mở từ Tổng quan (?loc=) thì đổi bộ lọc phải bỏ tham số đó đi, không thì màn vẽ lại lọc như cũ
    const locTheo = filters => { const st = D.filter('lv-muc-tieu', {}); st.filters = filters; st.facets = []; st.off = 0; if (params?.get?.('loc')) D.go('muc-tieu'); else D.route(); };
    $$('[data-o]', v).forEach(b => { b.onclick = () => locTheo([...b.dataset.o.split(','), ...(mgr ? ['toi'] : [])]); });
    // GY_1226_1148: việc xếp theo lúc phải làm: Quá hạn, Hôm nay, 7 ngày tới, Sau đó, Chưa có hạn, Đã xong
    let nhomCu = '', dangVe = false;
    const nhomCua = x => { if (!conMo(x)) return 'Đã xong'; if (!x.deadline) return 'Chưa có hạn'; const h = D.today(); return x.deadline < h ? 'Quá hạn' : x.deadline === h ? 'Hôm nay' : x.deadline <= ngay(7) ? '7 ngày tới' : 'Sau đó'; };
    const dauNhom = x => { const n = nhomCua(x), st = D.filter('lv-muc-tieu', {}); if (st.sort?.length || st.sort?.key) return ''; if (!dangVe) { dangVe = true; nhomCu = ''; queueMicrotask(() => { dangVe = false; }); } const moi = n !== nhomCu; nhomCu = n; return moi ? `<h3 class="mt-nh ${n === 'Quá hạn' ? 'do' : ''}">${n}</h3>` : ''; };
    D.listView($('#lv', v), {
      key: 'muc-tieu', title: 'Quản lý công việc', rows: () => M.viec, rowHref: x => '#/muc-tieu/' + x.id,
      actions: '<a class="btn sm primary mt-add-btn" href="#/muc-tieu/moi" aria-label="Thêm việc">+ Thêm</a>',
      defaultFilters: ['mo', ...(mgr ? ['toi'] : [])],
      init: st => { if (loc) st.filters = [...loc.split(',').filter(Boolean), ...(mgr ? ['toi'] : [])]; },
      defaultOrder: (a, b) => conMo(b) - conMo(a) || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')) || b.id - a.id,
      phoneRow: x => {
        const td = M.tienDo(x), c = M.canhBao(x), b = buocCo(x);
        const xong = x.trang_thai === 'xong';
        const phu = [b.length ? `${b.filter(i => i.tt === 'xong').length}/${b.length} bước` : '', x.don_vi, x.phoi_hop || x.dau_moi, cuaToi(x) ? '' : D.nameOf(x.user_id)].filter(Boolean).map(esc).join(' · ');
        return `${dauNhom(x)}<div class="mt-v3${xong ? ' xong' : ''}" style="--c:${UT[x.uu_tien]?.[2] || 'var(--gray)'}">
          ${cuaToi(x) ? `<button type="button" class="mt-xong" data-mt-xong="${x.id}" aria-pressed="${xong}" aria-label="${xong ? 'Mở lại việc' : 'Đánh dấu xong'}">✓</button>` : '<span class="mt-xong mt-khac"></span>'}
          <div class="mt-than"><b>${esc(x.noi_dung)}</b><small><em style="color:${c[2]}">${x.deadline ? `${esc(c[1])} · ${fmtDate(x.deadline).slice(0, 5)}` : 'Chưa có hạn'}</em>${UT[x.uu_tien] ? `<i>${esc(UT[x.uu_tien][1])}</i>` : ''}${phu ? `<span>${phu}</span>` : ''}</small>
          ${b.length ? thanh(td) : ''}</div>
          ${cuaToi(x) ? `<button type="button" class="mt-ghi" data-mt-upd="${x.id}" aria-label="Cập nhật ${esc(x.ma)}">Ghi</button>` : ''}</div>`;
      },
      phoneAmount: x => `<small class="ml-al">Tiến độ</small><b class="num">${M.tienDo(x) == null ? '-' : pt(M.tienDo(x))}</b>`,
      phoneMeta: x => [x.ma, x.deadline ? 'Hạn ' + fmtDate(x.deadline) : 'Chưa có hạn', ...(cuaToi(x) ? [] : [D.nameOf(x.user_id)])].map(esc),
      phoneTags: x => utP(x) + cbP(x),
      card: x => `<div class="kc"><div class="kc-h"><b>${esc(x.noi_dung)}</b></div><div class="kc-p">${esc(x.ma)} · ${x.deadline ? 'Hạn ' + fmtDate(x.deadline) : 'Chưa có hạn'}</div>${thanh(M.tienDo(x))}<div class="kc-f">${utP(x)}${cbP(x)}</div></div>`,
      columns: [
        { key: 'viec', label: 'Nội dung công việc', get: x => x.noi_dung, required: true, render: x => `<b>${esc(x.noi_dung)}</b>` }, { key: 'ma', label: 'Mã CV', get: x => x.ma },
        { key: 'ut', label: 'Ưu tiên', get: x => UT[x.uu_tien]?.[1] || '', render: utP }, { key: 'han', label: 'Deadline', get: x => x.deadline || '', fmt: fmtDate },
        { key: 'tt', label: 'Trạng thái', get: x => TT[x.trang_thai][0] }, { key: 'td', label: 'Tiến độ', get: x => (M.tienDo(x) == null ? '' : Math.round(M.tienDo(x) * 100)), align: 'r', fmt: n => (n === '' ? '' : n + '%') },
        { key: 'dk', label: 'Điều kiện đạt', get: x => (M.dieuKien(x) == null ? '' : Math.round(M.dieuKien(x) * 100)), align: 'r', fmt: n => (n === '' ? '' : n + '%') }, { key: 'cb', label: 'Cảnh báo', get: x => M.canhBao(x)[1], render: cbP },
        { key: 'dv', label: 'Đơn vị', get: x => x.don_vi, optional: 'hide' }, { key: 'nhom', label: 'Nhóm công việc', get: x => x.nhom, optional: 'hide' }, { key: 'ph', label: 'Đơn vị phối hợp', get: x => x.phoi_hop, optional: 'hide' }, { key: 'dm', label: 'Đầu mối xử lý, duyệt', get: x => x.dau_moi, optional: 'hide' },
        ...[['muc_dich', 'Mục đích'], ['muc_tieu', 'Mục tiêu, điều kiện đạt'], ['cach_lam', 'Cách làm'], ['nguon_luc', 'Nguồn lực'], ['nhom_vuong', 'Nhóm vướng mắc'], ['vuong_mac', 'Vướng mắc và giải pháp'], ['ket_qua', 'Kết quả'], ['bai_hoc', 'Bài học']].map(([k, label]) => ({ key: k, label, get: x => x[k] || '', optional: 'hide', cls: 'clip' })),
        { key: 'dmd', label: 'Đánh giá mục đích', get: x => DAT[x.dat_muc_dich] || 'Chưa đánh giá', optional: 'hide' }, ...(mgr ? [{ key: 'ai', label: 'Người ghi', get: x => D.nameOf(x.user_id) }] : [])
      ],
      searchFields: [{ key: 'viec', label: 'Nội dung', get: x => [x.noi_dung, x.ma] }, { key: 'buoc', label: 'Bước làm', get: x => buocCo(x).map(b => b.viec) }],
      filters: [
        { key: 'mo', group: 'Tình trạng', label: 'Còn mở', fn: conMo }, ...Object.entries(TT).map(([k, t]) => ({ key: 'tt:' + k, group: 'Tình trạng', label: t[0], fn: x => x.trang_thai === k })),
        ...(mgr ? [{ key: 'toi', group: 'Của ai', label: 'Việc của tôi', fn: cuaToi }] : []),
        { key: 'p2', group: 'Phần 2', label: 'Chưa bổ sung phần 2', fn: x => !soP2(x) },
        ...[['qua', 'Quá hạn'], ['nay', 'Đến hạn hôm nay'], ['gan', 'Còn 3 ngày trở xuống'], ['thieu', 'Thiếu deadline'], ['kiem', 'Kiểm tra mục tiêu'], ['sai', 'Ngày bắt đầu sau deadline']].map(([k, label]) => ({ key: 'cb:' + k, group: 'Cảnh báo', label, fn: x => M.canhBao(x)[0] === k })),
        ...Object.entries(UT).map(([k, t]) => ({ key: 'ut:' + k, group: 'Ưu tiên', label: `${t[1]} (${t[0].toLowerCase()})`, fn: x => x.uu_tien === k })), { key: 'ut:0', group: 'Ưu tiên', label: 'Chưa xếp ưu tiên', fn: x => !x.uu_tien },
        ...DON_VI.map(k => ({ key: 'dv:' + k, group: 'Đơn vị', label: k, fn: x => x.don_vi === k }))
      ],
      groupBys: [{ key: 'ut', label: 'Ưu tiên', get: x => UT[x.uu_tien]?.[1] || 'Chưa xếp ưu tiên', sortKey: x => (Object.keys(UT).indexOf(x.uu_tien) + 5) % 5 }, { key: 'tt', label: 'Trạng thái', get: x => TT[x.trang_thai][0] }, { key: 'dv', label: 'Đơn vị', get: x => x.don_vi || 'Cá nhân' }, { key: 'nhom', label: 'Nhóm công việc', get: x => x.nhom || 'Chưa chọn nhóm' }, ...(mgr ? [{ key: 'ai', label: 'Người ghi', get: x => D.nameOf(x.user_id) }] : [])]
    });
    dauDs(v, mgr, locTheo);
    // GY_1226_887, 928: bấm nút Update trên thẻ việc để cập nhật nhanh tiến độ / kết quả lần 2, 3...
    // danh sách vẽ lại nhiều lần trên cùng một khung: chỉ gắn một lần nghe bấm
    if (v._mtBam) v.removeEventListener('click', v._mtBam);
    v.addEventListener('click', v._mtBam = async e => {
      const tick = e.target.closest('[data-mt-xong]');
      if (tick) {
        e.preventDefault(); e.stopPropagation();
        const viec = M.viec.find(i => i.id === Number(tick.dataset.mtXong)); if (!viec) return;
        const xong = viec.trang_thai !== 'xong';
        if (await D.attempt(() => luu(viec.id, { trang_thai: xong ? 'xong' : 'dang' }), xong ? 'Đã xong ' + viec.ma : 'Đã mở lại ' + viec.ma)) danhSach(v, params);
        return;
      }
      const btn = e.target.closest('[data-mt-upd]'); if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      const x = M.viec.find(i => i.id === Number(btn.dataset.mtUpd)); if (!x) return;
      const oldKq = String(x.ket_qua || '').trim();
      const lan = oldKq ? (oldKq.match(/\n?\[Lần \d+/g) || []).length + 2 : 1;
      D.sheet({
        title: `Cập nhật ${x.ma}`, sub: esc(x.noi_dung), submit: 'Lưu cập nhật',
        body: `<div class="form-grid">
          <label class="field wide"><span>Trạng thái</span><select name="tt">${Object.entries(TT).map(([k, t]) => `<option value="${k}" ${x.trang_thai === k ? 'selected' : ''}>${t[0]}</option>`).join('')}</select></label>
          <label class="field wide"><span>Tiến độ / kết quả lần ${lan}</span><textarea name="kq" rows="3" placeholder="Ghi nhanh kết quả mới, vướng mắc hoặc bước tiếp theo..."></textarea></label>
          ${oldKq ? `<div class="field wide"><span class="small muted">Lịch sử trước đó</span><p class="small" style="white-space:pre-line;margin:0;color:var(--muted)">${esc(oldKq)}</p></div>` : ''}
        </div>`,
        onSubmit: async f => {
          const note = f.kq.value.trim(), stamp = fmtDate(D.today());
          const patch = { trang_thai: f.tt.value };
          if (note) patch.ket_qua = oldKq ? `${oldKq}\n[Lần ${lan} · ${stamp}] ${note}` : `[Lần 1 · ${stamp}] ${note}`;
          const ok = await D.attempt(() => luu(x.id, patch), 'Đã cập nhật ' + x.ma);
          if (ok) danhSach(v, params);
          return ok;
        }
      });
    });
  }
  // GY_1226_842, 848: đầu danh sách gọn theo mẫu app CRM, dùng chung khung D.lvDau (chỉ đổi phần đầu)
  function dauDs(v, mgr, locTheo) {
    const toi = mgr ? ',toi' : '';
    const xem = [...(mgr ? [['mo,toi', 'Việc của tôi'], ['mo', 'Cả đội']] : [['mo', 'Đang mở']]), ['cb:qua' + toi, 'Quá hạn'], ['cb:nay,cb:gan' + toi, 'Đến hạn gần'], ['tt:xong' + toi, 'Đã xong'], ['', 'Tất cả việc']];
    D.lvDau?.(v, {
      key: 'muc-tieu', ten: 'việc', tieuDe: 'Quản lý công việc', xem,
      sap: [['', 'Còn mở, hạn gần trước'], ['han:desc', 'Hạn xa trước'], ['viec:asc', 'Tên A đến Z'], ['td:asc', 'Tiến độ thấp trước']],
      muc: [['#/muc-tieu/moi', 'Thêm việc mới'], ['#/muc-tieu/tong-quan', 'Tổng quan công việc']]
    });
    const lv = $('#lv', v), sel = lv && $('.kh-xem select', lv), facets = lv && $('.facets', lv);
    if (!sel || !facets) return;
    sel.insertAdjacentHTML('beforeend', '<option value="*" hidden>Đang lọc</option>');
    const khoa = a => [...a].sort().join(','), st = D.filter('lv-muc-tieu', {});
    // Bộ lọc trùng đúng một mục trong ô chọn thì không lặp lại thẻ lọc trong ô tìm
    const dong = () => { const o = xem.find(([k]) => khoa(k ? k.split(',') : []) === khoa(st.filters || [])); sel.value = o ? o[0] : '*'; lv.classList.toggle('mt-gon', !!o); };
    sel.onchange = () => locTheo(sel.value ? sel.value.split(',') : []);
    dong(); new MutationObserver(dong).observe(facets, { childList: true });
  }

  // ================= Chọn việc đã tạo để bổ sung phần 2 =================
  function chonViec(v) {
    D.nav = 'muc-tieu';
    const L = M.viec.filter(x => cuaToi(x) && x.trang_thai !== 'huy').sort((a, b) => Math.sign(soP2(a)) - Math.sign(soP2(b)) || conMo(b) - conMo(a) || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')) || b.id - a.id);
    v.innerHTML = `<div class="bc"><a href="#/muc-tieu">Công việc</a><span>/</span><b>Bổ sung phần 2</b></div>
      <section class="card mt-chon">${L.length ? `<p class="muted">Chọn việc đã tạo để điền tiếp mục tiêu, cách làm, phối hợp và kết quả.</p>
        ${L.length > 5 ? '<input type="search" class="mt-tim" placeholder="Tìm theo tên hoặc mã việc" aria-label="Tìm việc">' : ''}
        <div class="mt-cl">${L.map(x => `<a href="#/muc-tieu/${x.id}" data-id="${x.id}"><span><b>${esc(x.noi_dung)}</b><small>${esc(x.ma)} · ${esc(TT[x.trang_thai][0])}${x.deadline ? ' · Hạn ' + esc(fmtDate(x.deadline)) : ''}</small></span><em class="${soP2(x) ? 'co' : ''}">${chuP2(x)}</em></a>`).join('')}</div>`
      : `${D.empty('Chưa có việc nào', 'Thêm việc trước, sau đó quay lại bổ sung phần 2.')}<p class="mt-giua"><a class="btn primary" href="#/muc-tieu/moi">+ Thêm việc</a></p>`}</section>`;
    $$('[data-id]', v).forEach(a => a.addEventListener('click', () => { M.can2 = +a.dataset.id; }));
    const tim = $('.mt-tim', v); if (tim) tim.oninput = () => $$('[data-id]', v).forEach(a => { const x = L.find(g => g.id === +a.dataset.id); a.hidden = !D.match(tim.value, x.noi_dung, x.ma); });
  }

  // ================= Biểu mẫu =================
  // Ưu tiên chọn bằng 4 nút màu; ô chọn gốc vẫn giữ giá trị
  function chipUuTien(form, sua) {
    const o = form.uu_tien, cu = o.closest('.frow'), hang = document.createElement('div');
    [...cu.attributes].forEach(a => hang.setAttribute(a.name, a.value));
    hang.append(...cu.childNodes); cu.replaceWith(hang);
    o.classList.add('mt-an');
    const g = document.createElement('div');
    g.className = 'mt-chips'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Ưu tiên');
    g.innerHTML = Object.entries(UT).map(([k, u]) => `<button type="button" data-ut="${k}" style="--c:${u[2]}" ${sua ? '' : 'disabled'}><b>${u[1]}</b><small>${u[0]}</small></button>`).join('');
    o.after(g);
    const to = () => $$('button', g).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ut === o.value)));
    $$('button', g).forEach(b => { b.onclick = () => { o.value = o.value === b.dataset.ut ? '' : b.dataset.ut; o.dispatchEvent(new Event('change', { bubbles: true })); }; });
    form.addEventListener('change', to); to();
  }
  // GY_1226_846: mỗi nhóm ô thành một thẻ có số, chia rõ Phần 1 và Phần 2
  function veThe(form) {
    const luoi = $('.fgrid', form);
    let the = null, n = 0;
    [...luoi.children].forEach(el => {
      if (!el.classList.contains('fsec')) { the?.append(el); return; }
      n += 1;
      the = document.createElement('section'); the.className = 'mt-card mt-c' + n;
      luoi.insertBefore(the, el); the.append(el);
      el.insertAdjacentHTML('afterbegin', `<i class="mt-num" aria-hidden="true">${n}</i>`);
    });
    return $$('.mt-card', luoi);
  }

  // ================= Một việc =================
  function motViec(v, id) {
    D.nav = 'muc-tieu';
    const moi = !id, x = moi ? { trang_thai: 'chua', bat_dau: D.today(), buoc: [] } : M.viec.find(g => g.id === id);
    if (!x) { v.innerHTML = `<div class="card">${D.empty('Không thấy việc này', 'Việc đã xoá, hoặc là việc riêng của người khác.')}</div>`; return; }
    const sua = moi || cuaToi(x), area = (key, label, placeholder) => ({ key, label, type: 'textarea', wide: true, placeholder });
    const tomTat = () => { const cb = M.canhBao(x), a = M.tienDo(x), b = M.dieuKien(x);
      return `<div class="mt-tt"><b>${esc(x.ma)}</b>${D.pill(cb[1], cb[2])}${cuaToi(x) ? '' : `<span class="small">Việc của ${esc(D.nameOf(x.user_id))}, chỉ xem</span>`}</div>
        <div class="mt-tl"><div><span>Bước đã xong</span><b>${pt(a)}</b>${thanh(a)}</div><div><span>Điều kiện đạt</span><b>${pt(b)}</b>${thanh(b, 'var(--good)')}</div></div>${cb[0] === 'kiem' ? '<p class="small mt-nhac">Việc đã báo hoàn thành nhưng còn bước chưa xong hoặc điều kiện đầu ra chưa đạt.</p>' : ''}
        <div class="mt-p2"><span><b>Phần 2</b><small>${chuP2(x)}</small></span><button type="button" class="btn tint" data-p2>${!sua ? 'Xem phần 2' : soP2(x) ? 'Điền tiếp phần 2' : 'Bổ sung phần 2'}</button></div>`; };
    // Phần 1 điền lúc tạo việc. Phần 2 (GY_1226_843, 844) bổ sung sau, việc nào đã tạo cũng điền được.
    const phan1 = [
      { type: 'sec', key: '_viec', label: 'Hạn và mức ưu tiên', hint: 'Bao giờ cần xong, gấp tới đâu' },
      { key: 'bat_dau', label: 'Ngày bắt đầu', type: 'date' }, { key: 'deadline', label: 'Deadline', type: 'date' }, { key: 'uu_tien', label: 'Ưu tiên', type: 'select', options: [['', 'Chọn mức ưu tiên'], ...Object.entries(UT).map(([k, t]) => [k, `${t[0]} (${t[1].toLowerCase()})`])] },
      { type: 'sec', key: '_loai', label: 'Phân loại', hint: 'Việc đang ở đâu, thuộc đơn vị nào' },
      { key: 'trang_thai', label: 'Trạng thái', type: 'select', options: Object.entries(TT).map(([k, t]) => [k, t[0]]) }, { key: 'don_vi', label: 'Thuộc đơn vị', type: 'select', options: ds(DON_VI, x.don_vi, 'Cá nhân') }, { key: 'nhom', label: 'Nhóm công việc', type: 'select', options: ds(NHOM, x.nhom, 'Chọn nhóm') },
      { type: 'sec', key: '_md', label: 'Mục đích', hint: 'Một hai câu là đủ' },
      area('muc_dich', 'Mục đích', 'Làm việc này để được gì?')
    ];
    const phan2 = [
      { type: 'sec', key: '_kh', label: 'Mục tiêu và cách làm', fold: true, hint: 'Thế nào là đạt, làm ra sao' }, area('muc_tieu', 'Mục tiêu, điều kiện đạt', 'Thế nào là xong việc này?'), area('cach_lam', 'Cách làm, triển khai', 'Làm theo thứ tự nào?'), area('nguon_luc', 'Nguồn lực cần thiết', 'Người, dữ liệu, chính sách...'), { key: 'gio_du_kien', label: 'Dự kiến (giờ)', type: 'qty' },
      { type: 'sec', key: '_ph', label: 'Phối hợp và vướng mắc', fold: true, hint: 'Cần ai giúp, đang kẹt gì' }, { key: 'phoi_hop', label: 'Đơn vị cần phối hợp', type: 'select', options: ds(PHOI_HOP, x.phoi_hop) }, { key: 'dau_moi', label: 'Đầu mối xử lý, duyệt', type: 'select', options: ds(DAU_MOI, x.dau_moi) }, { key: 'nhom_vuong', label: 'Nhóm vướng mắc', type: 'select', options: ds(VUONG, x.nhom_vuong) }, area('vuong_mac', 'Vướng mắc và giải pháp', 'Đang kẹt gì, đề xuất gỡ thế nào?'),
      { type: 'sec', key: '_kq', label: 'Kết quả và bài học', fold: true, hint: 'Cuối tuần đối chiếu mục đích với kết quả rồi ghi bài học' }, area('ket_qua', 'Kết quả', 'Đã làm được gì?'), { key: 'dat_muc_dich', label: 'Đánh giá mục đích', type: 'select', options: [['', 'Chưa đánh giá'], ...Object.entries(DAT)] }, area('bai_hoc', 'Bài học, cải tiến', 'Lần sau nên làm khác gì?')
    ];
    const rf = D.recordForm(v, {
      crumbs: [['#/muc-tieu', 'Công việc']], titleKey: 'noi_dung', titleLabel: 'Nội dung công việc', record: x, isNew: moi, editable: sua, tabKey: 'muc-tieu',
      actions: sua && !moi ? `${conMo(x) ? '<button type="button" class="btn primary" data-xong>Hoàn thành</button>' : ''}<button type="button" class="btn danger" data-xoa>Xoá</button>` : '',
      summary: moi ? '' : `<div class="mt-sum">${tomTat()}</div>`,
      fields: moi ? phan1 : [...phan1, ...phan2],
      tabs: [['buoc', 'Các bước thực hiện']], renderTab: (k, el) => veBuoc(el),
      onSave: async vals => { if ('gio_du_kien' in vals) vals.gio_du_kien = vals.gio_du_kien || null; let s = null; await D.attempt(async () => { s = await luu(moi ? null : id, vals); }); return s; },
      afterSave: s => { moi ? D.go('muc-tieu/' + s.id) : D.route(); }
    });
    const form = rf.form;
    form.classList.add('mt-form');
    const the = veThe(form);
    chipUuTien(form, sua);
    D.tuGian(form);
    const phanMot = '<h2 class="mt-phan">Phần 1<small>Điền khi tạo việc</small></h2>';
    if (moi) $('.rec-title', form).insertAdjacentHTML('beforebegin', phanMot); else the[0].insertAdjacentHTML('beforebegin', phanMot);
    const moPhan2 = () => {
      $$('[data-fold][aria-expanded="false"]', form).forEach(b => b.click());
      $('.mt-phan.p2', form)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    if (moi) {
      $('.fgrid', form).insertAdjacentHTML('beforeend', `<div class="mt-sau"><b>Phần 2 bổ sung sau</b><p>Mục tiêu, cách làm, phối hợp, kết quả. Lưu phần 1 trước, lúc nào rảnh mở việc ra điền tiếp.</p>${M.viec.some(cuaToi) ? '<a class="btn tint" href="#/muc-tieu/bo-sung">Bổ sung phần 2 cho việc đã tạo</a>' : ''}</div>`);
      const a = $('.mt-sau a', form); if (a) a.onclick = async e => { if (!form.noi_dung.value.trim()) return; e.preventDefault(); if (await D.confirm('Bỏ việc đang ghi dở?', 'Việc này chưa lưu.', 'Bỏ')) D.go('muc-tieu/bo-sung'); };
    } else {
      the[3].insertAdjacentHTML('beforebegin', '<h2 class="mt-phan p2">Phần 2<small>Bổ sung sau, không bắt buộc</small></h2>');
      $('.mt-sum', v).addEventListener('click', e => { if (e.target.closest('[data-p2]')) moPhan2(); });
      if (M.can2 === id) setTimeout(moPhan2, 150);
    }
    M.can2 = null;
    const veTom = () => { const el = $('.mt-sum', v); if (el) el.innerHTML = tomTat(); };
    const luuBuoc = async (buoc, msg) => { const ok = await D.attempt(async () => { Object.assign(x, await luu(id, { buoc })); return true; }, msg); if (ok) { veTom(); veBuoc(rf.panel('buoc')); } return !!ok; };
    function veBuoc(el) {
      const L = x.buoc || [];
      el.innerHTML = `${L.length ? `<ol class="mt-buoc">${L.map((b, i) => `<li class="${b.tt === 'xong' ? 'xong' : ''}"><label class="mt-tick"><input type="checkbox" data-tick="${i}" ${b.tt === 'xong' ? 'checked' : ''} ${sua ? '' : 'disabled'} aria-label="Xong bước ${i + 1}"></label>
          <button type="button" data-b="${i}"><b>${i + 1}. ${esc(b.viec || 'Chưa ghi hành động')}</b><span>${b.dieu_kien ? 'Cần đạt: ' + esc(b.dieu_kien) : 'Chưa ghi điều kiện đầu ra'}</span>
          <small>${[b.han ? `${b.tt !== 'xong' && b.han < D.today() ? '<em class="owe">Trễ, hạn ' + esc(fmtDate(b.han)) + '</em>' : 'Hạn ' + esc(fmtDate(b.han))}` : '', b.tt && b.tt !== 'xong' ? TTB[b.tt] : '', b.dat ? DAT[b.dat] : b.tt === 'xong' ? '<em class="mt-cho">Chưa đánh giá đầu ra</em>' : '', esc(b.dau_moi || '')].filter(Boolean).join(' · ')}</small></button></li>`).join('')}</ol>` : `<p class="muted">Chưa có bước nào. Chia việc thành các bước nhỏ thì app tính được tiến độ.</p>`}
        ${sua && L.length < 50 ? '<button type="button" class="btn tint" data-them>+ Thêm bước</button>' : ''}`;
      $$('[data-tick]', el).forEach(c => { c.onchange = async () => { c.disabled = true; const i = +c.dataset.tick; if (!(await luuBuoc(L.map((b, j) => (j === i ? { ...b, tt: c.checked ? 'xong' : 'dang' } : b))))) { c.checked = !c.checked; c.disabled = false; } }; });
      $$('[data-b]', el).forEach(b => { b.onclick = () => motBuoc(+b.dataset.b); });
      const them = $('[data-them]', el); if (them) them.onclick = () => motBuoc(-1);
    }
    function motBuoc(i) {
      const L = x.buoc || [], b = L[i] || { tt: 'chua' }, sel = (n, l, o, cur) => `<label class="field"><span>${l}</span><select name="${n}">${o.map(([k, t]) => `<option value="${esc(k)}" ${k === (cur || '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      const doi = d => { const n = [...L]; [n[i], n[i + d]] = [n[i + d], n[i]]; return luuBuoc(n); };
      const s = D.sheet({
        title: i < 0 ? 'Thêm bước' : `Bước ${i + 1}`, submit: 'Lưu bước',
        body: `<fieldset class="mt-fs" ${sua ? '' : 'disabled'}><div class="form-grid">
          <label class="field wide"><span>Bước làm, hành động cụ thể</span><input name="viec" maxlength="300" required value="${esc(b.viec || '')}"></label>
          <label class="field wide"><span>Điều kiện đầu ra</span><input name="dieu_kien" maxlength="300" value="${esc(b.dieu_kien || '')}" placeholder="Làm xong bước này phải có gì?"></label>
          <label class="field"><span>Deadline bước</span><input name="han" type="date" value="${esc(b.han || '')}"></label>${sel('tt', 'Trạng thái', Object.entries(TTB), b.tt)}
          ${sel('dat', 'Đánh giá đầu ra', [['', 'Chưa đánh giá'], ['dat', 'Đạt'], ['chua_dat', 'Chưa đạt']], b.dat)}${sel('phoi_hop', 'Đơn vị cần phối hợp', ds(PHOI_HOP, b.phoi_hop), b.phoi_hop)}${sel('dau_moi', 'Đầu mối xử lý, duyệt', ds(DAU_MOI, b.dau_moi), b.dau_moi)}
          <label class="field"><span>Nguồn lực cần thiết</span><input name="nguon_luc" maxlength="300" value="${esc(b.nguon_luc || '')}"></label>
          <label class="field wide"><span>Kết quả, minh chứng</span><textarea name="ket_qua" rows="2" maxlength="1000">${esc(b.ket_qua || '')}</textarea></label></div></fieldset>
          ${sua && i >= 0 ? `<div class="mt-doi"><button type="button" class="btn sm" data-len ${i ? '' : 'disabled'}>Đưa lên trước</button><button type="button" class="btn sm" data-xuong ${i < L.length - 1 ? '' : 'disabled'}>Đưa xuống sau</button></div>` : ''}`,
        danger: sua && i >= 0 ? { label: 'Xoá bước', run: async () => (await D.confirm('Xoá bước này?', b.viec || '', 'Xoá')) && luuBuoc(L.filter((_, j) => j !== i), 'Đã xoá bước') } : null,
        onSubmit: !sua ? undefined : f => {
          const m = Object.fromEntries(['viec', 'dieu_kien', 'han', 'tt', 'dat', 'phoi_hop', 'dau_moi', 'nguon_luc', 'ket_qua'].map(k => [k, f[k].value.trim()]));
          if (!m.viec) { D.toast('Nhập bước làm', 'bad'); f.viec.focus(); return false; }
          return luuBuoc(i < 0 ? [...L, m] : L.map((g, j) => (j === i ? m : g)), 'Đã lưu bước');
        }
      });
      const f = s.form; $('[data-len]', f)?.addEventListener('click', async () => { if (await doi(-1)) s.close(); }); $('[data-xuong]', f)?.addEventListener('click', async () => { if (await doi(1)) s.close(); });
    }
    const nx = $('[data-xong]', v); if (nx) nx.onclick = async () => {
      if (rf.isDirty() && !(await rf.save())) return;
      const chuaDu = M.tienDo(x) !== 1 || M.dieuKien(x) !== 1;
      if (chuaDu && !(await D.confirm('Báo hoàn thành việc này?', 'Còn bước chưa xong hoặc điều kiện đầu ra chưa đánh giá Đạt. Việc vẫn đóng, app sẽ nhắc Kiểm tra mục tiêu.', 'Hoàn thành'))) return;
      if (await D.attempt(async () => { await luu(id, { trang_thai: 'xong' }); return true; }, 'Đã hoàn thành')) D.route();
    };
    const nd = $('[data-xoa]', v); if (nd) nd.onclick = async () => { if (!(await D.confirm(`Xoá ${x.ma}?`, 'Mất luôn các bước và kết quả đã ghi. Không khôi phục được.', 'Xoá'))) return; if (await D.attempt(async () => { await xoa(id); return true; }, 'Đã xoá')) { D.formGuard = null; D.go('muc-tieu'); } };
  }

  // ================= Tổng quan =================
  M.tong = L => {
    const khongHuy = L.filter(x => x.trang_thai !== 'huy'), xong = L.filter(x => x.trang_thai === 'xong'), mo = L.filter(conMo);
    const tb = f => { const a = khongHuy.map(f).filter(n => n != null); return a.length ? a.reduce((s, n) => s + n, 0) / a.length : null; };
    return { tong: L.length, xong: xong.length, du: xong.filter(x => M.canhBao(x)[0] === 'du').length, mo, tyLe: khongHuy.length ? xong.length / khongHuy.length : null, tienDo: tb(M.tienDo), dieuKien: tb(M.dieuKien) };
  };
  function tongQuan(v) {
    D.nav = 'muc-tieu/tong-quan';
    const mgr = D.isMgr(), f = D.filter('muc-tieu-tq', { ai: 'toi' });
    const nguoi = [...new Set(M.viec.map(x => x.user_id))].filter(u => u !== S.me.id);
    const L = M.viec.filter(x => !mgr || f.ai === 'tat' || (f.ai === 'toi' ? cuaToi(x) : x.user_id === f.ai)), t = M.tong(L), dem = k => L.filter(x => M.canhBao(x)[0] === k).length;
    const mo = (loc, trong) => (f.ai === 'toi' || !mgr ? `<a href="#/muc-tieu?loc=${encodeURIComponent(loc)}">${trong}</a>` : `<div>${trong}</div>`);
    const dong = (ten, n, loc, xau) => mo(loc, `<span>${esc(ten)}</span><b class="${n && xau ? 'owe' : ''}">${num(n)}</b>`);
    // GY_1226_860: Quản lý thấy mọi người, nhân viên chỉ thấy mình
    const theoNguoi = (mgr ? [...new Set([...S.profiles.filter(p => p.active).map(p => p.id), ...M.viec.map(x => x.user_id)])] : [S.me.id])
      .map(u => { const l = M.viec.filter(x => x.user_id === u); return { ten: D.nameOf(u), mo: l.filter(conMo).length, n: l.length }; })
      .sort((a, b) => b.mo - a.mo || b.n - a.n || String(a.ten).localeCompare(String(b.ten), 'vi'));
    v.innerHTML = `${muc('muc-tieu/tong-quan')}<div class="page-head"><div><h1>Tổng quan công việc</h1></div>${mgr && nguoi.length ? `<div class="acts"><select id="mt-ai" aria-label="Xem việc của ai"><option value="toi">Việc của tôi</option><option value="tat" ${f.ai === 'tat' ? 'selected' : ''}>Cả đội</option>${nguoi.map(u => `<option value="${esc(u)}" ${f.ai === u ? 'selected' : ''}>${esc(D.nameOf(u))}</option>`).join('')}</select></div>` : ''}</div>
      ${L.length ? '' : `<section class="card">${D.empty('Chưa có việc nào', 'Thêm việc đầu tiên, chia thành vài bước là có tổng quan.')}<p class="mt-giua"><a class="btn primary" href="#/muc-tieu/moi">+ Thêm việc</a></p></section>`}
      <div class="mt-kpi">${[['Còn mở', num(t.mo.length)], ['Hoàn thành', `${num(t.xong)}/${num(t.tong)}`, `${num(t.du)} việc đủ điều kiện`], ['Tỷ lệ hoàn thành', t.tyLe == null ? '-' : pt(t.tyLe), 'không tính việc hủy'], ['Tiến độ bình quân', t.tienDo == null ? '-' : pt(t.tienDo), 'việc có chia bước'], ['Điều kiện đạt', t.dieuKien == null ? '-' : pt(t.dieuKien), 'bình quân']].map(([k, n, s]) => `<div class="card"><span>${k}</span><b>${n}</b><small>${s || 'việc cần theo dõi'}</small></div>`).join('')}</div>
      <section class="card"><h2>Việc còn mở theo ưu tiên</h2><div class="mt-ma mt-ma-gon">${Object.entries(UT).map(([k, u]) => { const l = t.mo.filter(x => x.uu_tien === k); return `<a class="mt-ma-o" style="--c:${u[2]}" href="#/muc-tieu?loc=${encodeURIComponent('mo,ut:' + k)}"><b class="num">${num(l.length)}</b><span>${u[1]}</span><small>${u[0]}</small></a>`; }).join('')}</div>${t.mo.some(x => !x.uu_tien) ? `<p class="small">${mo('mo,ut:0', `${num(t.mo.filter(x => !x.uu_tien).length)} việc chưa xếp ưu tiên`)}</p>` : ''}</section>
      <div class="mt-hai"><section class="card"><h2>Cảnh báo</h2><div class="mt-ds">${[['Quá hạn', 'qua'], ['Đến hạn hôm nay', 'nay'], ['Còn 3 ngày trở xuống', 'gan'], ['Thiếu deadline', 'thieu'], ['Ngày bắt đầu sau deadline', 'sai'], ['Kiểm tra mục tiêu', 'kiem']].map(([n, k]) => dong(n, dem(k), 'cb:' + k, true)).join('')}<div><span>Bước thiếu điều kiện đầu ra</span><b>${num(L.reduce((a, x) => a + (x.buoc || []).filter(thieuBuoc).length, 0))}</b></div></div></section>
      <section class="card"><h2>Trạng thái</h2><div class="mt-ds">${Object.entries(TT).map(([k, n]) => dong(n[0], L.filter(x => x.trang_thai === k).length, 'tt:' + k)).join('')}</div></section>
      <section class="card"><h2>Theo đơn vị</h2><div class="mt-ds">${[...DON_VI, ''].map(k => { const l = L.filter(x => (DON_VI.includes(x.don_vi) ? x.don_vi : '') === k); return `<div><span>${esc(k || 'Cá nhân')}</span><b>${num(l.filter(conMo).length)} <small>còn mở / ${num(l.length)}</small></b></div>`; }).join('')}</div></section>
      <section class="card mt-nv"><h2>Theo nhân viên</h2><div class="mt-ds">${theoNguoi.map(p => `<div><span>${esc(p.ten)}</span><b>${num(p.mo)} <small>còn mở / ${num(p.n)}</small></b></div>`).join('')}</div></section>
      <section class="card"><h2>Cách dùng hằng ngày</h2><ol class="mt-cach"><li>Đầu ngày xem deadline và ưu tiên, chọn việc quan trọng nhất làm trước.</li><li>Làm xong bước nào thì đánh dấu bước đó, rồi đánh giá điều kiện đầu ra.</li><li>Cuối tuần đối chiếu mục đích với kết quả và ghi bài học.</li></ol></section></div>`;
    const a = $('#mt-ai', v); if (a) a.onchange = () => { f.ai = a.value; tongQuan(v); };
  }

  // ================= Đường dẫn =================
  D.routes['muc-tieu'] = async (v, p, params) => {
    try { await M.nap(); } catch (e) { v.innerHTML = `<section class="card">${D.empty('Chưa tải được công việc', e.message)}</section>`; return; }
    if (M.off) { v.innerHTML = `<section class="card">${D.empty('Quản lý công việc sắp mở', 'Màn hình đã có, đang chờ cập nhật máy chủ.')}</section>`; return; }
    if (p[0] === 'tong-quan') return tongQuan(v);
    if (p[0] === 'moi') return motViec(v, null);
    if (p[0] === 'bo-sung') return chonViec(v);
    if (/^\d+$/.test(p[0] || '')) { if (!M.viec.some(x => x.id === +p[0])) await M.nap(true); return motViec(v, +p[0]); }
    danhSach(v, params);
  };
})();
