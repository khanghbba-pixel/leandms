// Bản 1.1.82: đầu màn Khách hàng trên điện thoại (GY_1226_794, 795), gợi ý khi tìm (735), Điều phối đơn hàng (777),
// Phân quyền (762), Kế hoạch hành động 8 chỉ số (789).
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  // ================= Khách hàng =================
  D.khGoiY = q => S.customers.filter(c => D.match(q, c.name, c.code, c.phone, c.contact_phone, c.contact_name))
    .slice(0, 6).map(c => ({ href: `#/khach-hang/${c.id}`, t: c.name, s: [c.code, c.phone || c.contact_phone, c.province].filter(Boolean).join(' · ') }));

  const IC = {
    map: '<path d="M9 4 3.5 6v14L9 18l6 2 5.500-2V4L15 6zM9 4v14M15 6v14"/>',
    loc: '<path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/>',
    sap: '<path d="M8 19V5M4.500 8.500 8 5l3.500 3.500M16 5v14M12.500 15.500 16 19l3.500-3.500"/>',
    mic: '<rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
    quet: '<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3M4 12h16"/>',
    them: '<circle cx="12" cy="12" r="9"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.600"/>'
  };
  const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  const XEM = [['', 'Tất cả khách hàng'], ['own:me', 'Khách tôi phụ trách'], ['debt', 'Khách còn nợ'], ['over', 'Khách nợ quá hạn'], ['own:none', 'Chưa giao nhân viên']];
  const SAP = [['', 'Tên A đến Z'], ['balance:desc', 'Công nợ cao trước'], ['last:desc', 'Mua gần đây trước'], ['last:asc', 'Lâu chưa mua trước'], ['created:desc', 'Mới tạo trước']];
  const cach = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };

  function banDo() {
    const ds = S.customers.filter(c => c.lat != null && c.lng != null);
    const ve = (vt) => {
      const list = vt ? ds.slice().sort((a, b) => cach(vt, a) - cach(vt, b)) : ds;
      return list.slice(0, 40).map(c => `<div class="kh-gan"><a href="#/khach-hang/${c.id}"><b>${esc(c.name)}</b><small>${vt ? (Math.round(cach(vt, c) * 10) / 10).toLocaleString('vi-VN') + ' km · ' : ''}${esc([c.ward, c.province].filter(Boolean).join(', '))}</small></a>
        <a class="btn sm tint" href="https://www.google.com/maps/dir/?api=1&destination=${Number(c.lat)},${Number(c.lng)}" target="_blank" rel="noopener">Chỉ đường</a></div>`).join('')
        || '<p class="small muted">Chưa khách nào ghim vị trí cửa hàng. Mở hồ sơ khách, bấm Ghim vị trí khi đứng tại cửa hàng.</p>';
    };
    D.sheet({
      title: 'Khách trên bản đồ', sub: `${num(ds.length)} khách đã ghim vị trí`,
      body: `<div id="kh-gan">${ve(null)}</div>`,
      onOpen: f => {
        $$('a[href^="#/"]', f).forEach(a => a.addEventListener('click', () => { $('#modal').innerHTML = ''; }));
        navigator.geolocation?.getCurrentPosition(p => { const el = $('#kh-gan', f); if (el) el.innerHTML = ve({ lat: p.coords.latitude, lng: p.coords.longitude }); }, () => {}, { timeout: 8000 });
      }
    });
  }

  // Đầu danh sách trên điện thoại theo mẫu app CRM (GY_1226_794, 795; dùng chung cho Đơn bán, Hàng hoá: GY_1226_803, 804).
  // Chỉ đổi phần đầu, danh sách và bộ lọc vẫn là khung dùng chung.
  D.lvDau = (v, o) => {
    const lv = $('#lv', v), top = lv && $('.cp', lv); if (!top) return;
    lv.classList.add('lv-kh');
    const st = D.filter('lv-' + o.key, {});
    const chon = o.xem.find(([k]) => k && st.filters?.includes(k))?.[0] || '';
    const tit = $('.cp-title', top);
    const sel = document.createElement('label');
    sel.className = 'kh-xem';
    sel.innerHTML = `<select aria-label="Xem ${o.ten} nào">${o.xem.map(([k, t]) => `<option value="${k}" ${k === chon ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    if (tit) tit.replaceWith(sel); else $('.cp-l', top)?.prepend(sel);
    $('select', sel).onchange = e => { st.filters = e.target.value ? [e.target.value] : []; st.facets = []; st.off = 0; D.route(); };
    if (o.map) {
      const map = document.createElement('button');
      map.type = 'button'; map.className = 'cp-ic kh-only kh-map'; map.setAttribute('aria-label', 'Khách trên bản đồ'); map.innerHTML = ic('map'); map.onclick = banDo;
      $('.cp-gear-w', top)?.before(map);
    }
    const box = $('.sfield', top), sq = $('.sq', top);
    if (sq) sq.placeholder = o.tim || 'Tìm kiếm thông minh';
    // Đang lọc đúng theo tên màn thì không lặp lại thẻ lọc đó trong ô tìm
    const gon = () => $$('.facet.f-filter', top).forEach(x => { x.hidden = !!chon && st.filters.length === 1; });
    if (box) {
      gon(); new MutationObserver(gon).observe($('.facets', box), { childList: true });
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const tools = document.createElement('span'); tools.className = 'kh-only kh-ai';
      tools.innerHTML = `${o.quet && D.scanQuick ? `<button type="button" class="kh-mic kh-quet" aria-label="Quét mã">${ic('quet')}</button>` : SR ? `<button type="button" class="kh-mic kh-noi" aria-label="Nói để tìm">${ic('mic')}</button>` : ''}<button type="button" class="kh-bot" aria-label="Hỏi trợ lý">AI</button>`;
      box.append(tools);
      $('.kh-bot', tools).onclick = () => D.moTroLy();
      const quet = $('.kh-quet', tools); if (quet) quet.onclick = () => D.scanQuick();
      const mic = $('.kh-noi', tools); if (mic) mic.onclick = () => D.noi(sq);
    }
    const sbox = $('.sbox', top);
    if (sbox) {
      const loc = document.createElement('button'); loc.type = 'button'; loc.className = 'kh-only kh-nut'; loc.setAttribute('aria-label', 'Lọc'); loc.innerHTML = ic('loc');
      loc.onclick = e => { e.stopPropagation(); if (o.loc) o.loc(); else $('.sdrop', top)?.click(); };
      const sap = document.createElement('button'); sap.type = 'button'; sap.className = 'kh-only kh-nut'; sap.setAttribute('aria-label', 'Sắp xếp'); sap.innerHTML = ic('sap');
      sap.onclick = () => {
        const cur = st.sort ? `${st.sort.key}:${st.sort.dir}` : '';
        D.sheet({
          title: 'Sắp xếp ' + o.ten, body: `<div class="qs-list">${o.sap.map(([k, t]) => `<button type="button" class="qs-item${k === cur ? ' on' : ''}" data-sap="${k}"><span>${t}</span></button>`).join('')}</div>`,
          onOpen: f => $$('[data-sap]', f).forEach(b => { b.onclick = () => { const [key, dir] = b.dataset.sap.split(':'); st.sort = key ? { key, dir } : null; $('#modal').innerHTML = ''; D.route(); }; })
        });
      };
      sbox.append(loc, sap);
    }
    const meta = $('.cp-r', top);
    if (meta) {
      const them = document.createElement('button'); them.type = 'button'; them.className = 'kh-only kh-them'; them.setAttribute('aria-label', 'Thêm thao tác'); them.innerHTML = ic('them');
      them.onclick = () => {
        const kieu = $$('.vsw button', top);
        D.sheet({
          title: o.tieuDe,
          body: `${o.so ? `<p class="small muted kh-so">${o.so()}</p>` : ''}<div class="qs-list qs-gon">${o.tao ? '<button type="button" class="qs-item" data-tao><span>Tạo mới</span></button>' : ''}${o.muc.map(([h, t]) => `<a class="qs-item" href="${h}"><span>${t}</span></a>`).join('')}${kieu.map((b, i) => `<button type="button" class="qs-item${b.getAttribute('aria-pressed') === 'true' ? ' on' : ''}" data-kieu="${i}"><span>Xem dạng ${esc((b.getAttribute('aria-label') || b.title || '').toLowerCase())}</span></button>`).join('')}<button type="button" class="qs-item" data-xuat><span>Xuất Excel</span></button></div>`,
          onOpen: f => {
            $('[data-tao]', f)?.addEventListener('click', () => { $('#modal').innerHTML = ''; o.tao(); });
            $$('a.qs-item', f).forEach(a => a.addEventListener('click', () => { $('#modal').innerHTML = ''; }));
            $$('[data-kieu]', f).forEach(b => { b.onclick = () => { $('#modal').innerHTML = ''; kieu[+b.dataset.kieu].click(); }; });
            $('[data-xuat]', f).onclick = () => { $('#modal').innerHTML = ''; $('[data-xls]', top)?.click(); };
          }
        });
      };
      meta.prepend(them);
    }
  };
  D.moTroLy = () => { const f = document.querySelector('.tl-root .tl-fab'); if (f) f.click(); else D.toast('Trợ lý chưa sẵn sàng, anh thử lại giúp em', 'bad'); };
  D.noi = o => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return D.toast('Máy này chưa nghe được giọng nói', 'bad');
    const r = new SR(); r.lang = 'vi-VN'; r.maxAlternatives = 1;
    r.onresult = e => { o.value = e.results[0][0].transcript; o.dispatchEvent(new Event('input', { bubbles: true })); o.focus(); };
    r.onerror = () => D.toast('Máy chưa cho nghe giọng nói. Gõ giúp em nhé.', 'bad');
    try { r.start(); D.toast('Đang nghe, anh nói đi ạ'); } catch (e) { D.toast('Máy không nghe được giọng nói', 'bad'); }
  };
  D.khDau = (v, them) => D.lvDau(v, {
    ...them,
    key: 'customer', ten: 'khách', tieuDe: 'Khách hàng', xem: XEM, sap: SAP, map: true,
    muc: [['#/khach-hang/moi', 'Thêm khách mới'], ['#/khach-hang/giai-doan', 'Khách theo giai đoạn'], ['#/khach-hang/vong-doi', 'Vòng đời mua hàng']]
  });

  // ================= Điều phối đơn hàng (GY_1226_777): đơn đã chốt chưa giao xong =================
  function dieuPhoi(v) {
    D.nav = 'dieu-phoi';
    const mgr = D.isMgr(), me = S.me.id, t = D.today();
    const st = D.filter('dieu-phoi', { tinh: '' });
    const ds = S.orders.filter(o => ['da_xac_nhan', 'dang_giao'].includes(o.status) && (mgr || D.salesOf(o) === me || o.created_by === me)).map(o => {
      const c = S.customers.find(x => x.id === o.partner_id) || {};
      const px = (S.pickings || []).find(k => k.type === 'xuat' && k.src_type === 'order' && k.src_id === o.id && ['nhap', 'san_sang'].includes(k.status));
      return { o, c, px, ngay: px?.pick_date || o.order_date, tinh: c.province || 'Chưa rõ tỉnh' };
    }).sort((a, b) => a.ngay.localeCompare(b.ngay) || a.tinh.localeCompare(b.tinh, 'vi'));
    const tinh = [...new Set(ds.map(x => x.tinh))].sort((a, b) => a.localeCompare(b, 'vi'));
    if (st.tinh && !tinh.includes(st.tinh)) st.tinh = '';
    const loc = ds.filter(x => !st.tinh || x.tinh === st.tinh);
    const nhom = [['Quá hẹn', loc.filter(x => x.ngay < t), 'bad'], ['Hôm nay', loc.filter(x => x.ngay === t), 'warn'], ['Sắp tới', loc.filter(x => x.ngay > t), '']];
    const dong = ({ o, c, px, ngay }) => {
      const dc = o.address || [c.ship_address || c.address, c.ward, c.province].filter(Boolean).join(', '), tel = o.phone || c.phone || c.contact_phone || '';
      return `<article class="dp-r"><a class="dp-m" href="#/ban-hang/${o.id}"><b>${esc(o.partner_name)}</b><span>${esc(o.code)} · hẹn ${fmtDate(ngay)} · ${money(o.total)}</span>
          <span>${esc(dc || 'Chưa có địa chỉ giao')}</span>${c.chanh_name ? `<span>Gửi chành ${esc(c.chanh_name)}${c.chanh_phone ? ' · ' + esc(c.chanh_phone) : ''}</span>` : ''}</a>
        <div class="dp-a">${px ? `<a class="btn sm tint" href="#/kho/phieu/${px.id}">Phiếu xuất ${esc(px.code)}</a>` : ''}${tel ? `<a class="btn sm" href="tel:${esc(String(tel).replace(/[^\d+]/g, ''))}">Gọi</a>` : ''}${dc ? `<a class="btn sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dc)}" target="_blank" rel="noopener">Chỉ đường</a>` : ''}</div></article>`;
    };
    v.innerHTML = `<div class="page-head"><div><h1>Điều phối đơn hàng</h1><p class="sub">Đơn đã chốt, chưa giao xong, xếp theo ngày hẹn giao. Giao xong thì xác nhận phiếu xuất kho.</p></div></div>
      <div class="dp-top">${nhom.map(([ten, l, c]) => `<div class="dp-so ${c}"><b class="num">${num(l.length)}</b><span>${ten}</span></div>`).join('')}
        <label class="field dp-tinh"><span>Tỉnh giao</span><select data-tinh><option value="">Tất cả tỉnh</option>${tinh.map(x => `<option ${x === st.tinh ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
      ${loc.length ? nhom.filter(x => x[1].length).map(([ten, l]) => `<section class="card dp-card"><h2>${ten} <span class="small muted">${num(l.length)} đơn · ${D.short(sum(l, x => Number(x.o.total)))}</span></h2>${l.map(dong).join('')}</section>`).join('')
        : D.empty('Không có đơn chờ giao', 'Đơn được xác nhận sẽ hiện ở đây.')}`;
    $('[data-tinh]', v).onchange = e => { st.tinh = e.target.value; dieuPhoi(v); };
  }

  // ================= Phân quyền (GY_1226_762): chỉ dùng các quyền máy chủ đang kiểm =================
  const QUYEN = [
    ['Lập báo giá, đơn bán, đơn mua, phiếu thu', 1, 1], ['Xem và làm trên khách, đơn của mình', 1, 1], ['Xem khách, đơn, công nợ của mọi người', 0, 1],
    ['Xác nhận đơn (ghi số), duyệt giá', 0, 1], ['Chiết khấu vượt hạn mức, sửa chứng từ người khác, mở lại, xoá', 0, 1], ['Lập phiếu chi, chia và chi hoa hồng', 0, 1],
    ['Sửa sản phẩm, giá, bảng giá, chương trình, giao doanh số', 0, 1], ['Thành viên, phân quyền, cài đặt', 0, 2], ['Giá vốn, lãi gộp, lời lỗ', 0, 3]
  ];
  function phanQuyen(v) {
    D.nav = 'phan-quyen';
    if (!D.canSettings()) return D.go('tai-khoan');
    const ds = S.profiles.slice().sort((a, b) => (b.active - a.active) || a.full_name.localeCompare(b.full_name, 'vi'));
    const sw = (id, k, ten, on, khoa) => `<label class="pq-sw"><span>${ten}</span><input type="checkbox" role="switch" data-u="${esc(id)}" data-k="${k}" ${on ? 'checked' : ''} ${khoa ? 'disabled' : ''}><i></i></label>`;
    const the = p => {
      const self = p.id === S.me.id, admin = p.role === 'admin', khoa = self || admin, ql = p.role !== 'nhan_vien';
      return `<article class="card pq-u ${p.active ? '' : 'off'}"><div class="pq-h"><span class="avatar sm">${esc(D.initials(p.full_name))}</span><div><b>${esc(p.full_name)}</b><span class="small muted">${esc(D.loginName(p.email))}${self ? ' · bạn' : ''}</span></div></div>
        ${admin ? '<p class="small muted">Tài khoản quản trị hệ thống, có mọi quyền.</p>' : `<div class="seg" role="group" aria-label="Vai trò của ${esc(p.full_name)}">${[['nhan_vien', D.vaiTro({ ...p, role: 'nhan_vien' }, true)], ['quan_ly', 'Quản lý']].map(([k, ten]) => `<button type="button" data-u="${esc(p.id)}" data-role="${k}" aria-pressed="${p.role === k}" ${khoa ? 'disabled' : ''}>${ten}</button>`).join('')}</div>
        ${sw(p.id, 'active', 'Được đăng nhập', p.active, khoa)}
        ${ql ? sw(p.id, 'settings', 'Vào Thành viên, Phân quyền, Cài đặt', !p.no_settings, khoa) : ''}
        ${ql && D.canSeeMargin() ? sw(p.id, 'see_margin', 'Xem giá vốn, lợi nhuận', p.see_margin, khoa) : ''}`}</article>`;
    };
    const khoMo = D.Store.mode === 'demo' || S.settings?.ke_hoach_nv === true;   // cờ do SQL 50 bật
    const o = x => (x ? '<b class="pq-co" aria-label="Được">✓</b>' : '<span class="muted" aria-label="Không">–</span>');
    v.innerHTML = `<div class="page-head"><div><h1>Phân quyền</h1><p class="sub">Chọn vai trò và bật tắt quyền cho từng người. Bấm là lưu, người đó mở lại app sẽ thấy đổi. Không tự đổi quyền của chính mình.</p></div>
        <div class="acts"><a class="btn" href="#/thanh-vien">Thêm thành viên, đổi mật khẩu</a></div></div>
      <section class="card pq-kho"><h2>Phụ trách kho, giao hàng, hoá đơn</h2><p class="small muted">Người được chọn xác nhận xuất kho, hoàn thành giao hàng và đề nghị hoá đơn cho mọi đơn. Sales khác chỉ theo dõi, Quản lý làm thay được. Không chọn ai thì người lập đơn tự làm.</p>${khoMo ? '' : '<p class="small"><b>Máy chủ đang chờ cập nhật, chọn được sau khi cập nhật xong.</b></p>'}
        <div class="pq-kho-ds">${ds.filter(p => p.active && p.role !== 'admin').map(p => `<button type="button" data-kho="${esc(p.id)}" aria-pressed="${D.nguoiKho().includes(p.id)}" ${khoMo ? '' : 'disabled'}>${esc(p.full_name)}</button>`).join('')}</div></section>
      <section class="card pq-kho"><h2>Giao chỉ tiêu công ty</h2><p class="small muted">Người được chọn mới đặt, sửa, chia tổng chỉ tiêu công ty. Người khác chỉ xem. Không chọn ai thì mọi Quản lý làm được.</p>
        <div class="pq-kho-ds">${ds.filter(p => p.active && p.role === 'quan_ly').map(p => `<button type="button" data-cty="${esc(p.id)}" aria-pressed="${D.nguoiCty().includes(p.id)}" ${D.giaoCty() || S.me.role === 'admin' ? '' : 'disabled'}>${esc(p.full_name)}</button>`).join('')}</div></section>
      <div class="pq-ds">${ds.map(the).join('')}</div>
      <section class="card pq-bang"><h2>Vai trò nào làm được gì</h2><div class="pq-r pq-d"><span>Việc</span><span>Nhân viên</span><span>Quản lý</span></div>
        ${QUYEN.map(([t, nv, ql]) => `<div class="pq-r"><span>${t}</span><span>${o(nv)}</span><span>${ql === 2 ? o(1) + '<small>khi bật</small>' : ql === 3 ? '<small>khi bật</small>' : o(ql)}</span></div>`).join('')}</section>`;
    const luu = async (id, doi) => {
      const p = S.profiles.find(x => x.id === id); if (!p) return;
      if (await D.attempt(() => D.Store.saveProfileFields(p.id, doi), 'Đã lưu quyền của ' + p.full_name)) await D.refresh(true);
      phanQuyen(v);
    };
    $$('[data-cty]', v).forEach(b => { b.onclick = async () => { const cu = D.nguoiCty(), id = b.dataset.cty, moi = cu.includes(id) ? cu.filter(x => x !== id) : [...cu, id]; if (moi.length && !moi.includes(S.me.id) && S.me.role !== 'admin' && !(await D.confirm('Bỏ quyền của chính mình?', 'Sau khi lưu, bạn chỉ xem được tổng chỉ tiêu công ty và không tự bật lại được.', 'Đồng ý'))) return; if (await D.attempt(() => D.Store.saveSetting('giao_cty', moi), 'Đã lưu người giao chỉ tiêu công ty')) await D.refresh(true); phanQuyen(v); }; });
    $$('[data-kho]', v).forEach(b => { b.onclick = async () => { const cu = D.nguoiKho(), id = b.dataset.kho, moi = cu.includes(id) ? cu.filter(x => x !== id) : [...cu, id]; if (await D.attempt(() => D.Store.saveSetting('phu_trach_kho', moi), 'Đã lưu người phụ trách kho')) await D.refresh(true); phanQuyen(v); }; });
    $$('[data-role]', v).forEach(b => { b.onclick = async () => {
      const p = S.profiles.find(x => x.id === b.dataset.u); if (!p || p.role === b.dataset.role) return;
      if (b.dataset.role === 'quan_ly' && !(await D.confirm(`Cho ${esc(p.full_name)} làm Quản lý?`, 'Quản lý xem doanh số toàn công ty, sửa mọi chứng từ và quản lý thành viên.', 'Đồng ý', false))) return;
      luu(p.id, { role: b.dataset.role });
    }; });
    $$('input[data-k]', v).forEach(i => { i.onchange = () => luu(i.dataset.u, i.dataset.k === 'settings' ? { no_settings: !i.checked } : { [i.dataset.k]: i.checked }); });
  }

  // ================= Kế hoạch hành động: 5 đòn bẩy, 3 chỉ số kết quả (GY_1226_789) =================
  const KY = { tuan: 'Tuần', thang: 'Tháng', quy: 'Quý', nam: 'Năm' };
  const pad = n => String(n).padStart(2, '0');
  const khung = (ky, lech) => {
    const t = D.today(); let a, b;
    const d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), 12);
    if (ky === 'tuan') { a = new Date(d); a.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * lech); b = new Date(a); b.setDate(a.getDate() + 6); }
    else { const n = ky === 'thang' ? 1 : ky === 'quy' ? 3 : 12, m0 = ky === 'nam' ? 0 : ky === 'quy' ? Math.floor(d.getMonth() / 3) * 3 : d.getMonth(); a = new Date(d.getFullYear(), m0 + n * lech, 1, 12); b = new Date(a.getFullYear(), a.getMonth() + n, 0, 12); }
    const ten = ky === 'tuan' ? `Tuần ${a.getDate()}/${a.getMonth() + 1} đến ${b.getDate()}/${b.getMonth() + 1}` : ky === 'thang' ? `Tháng ${a.getMonth() + 1}/${a.getFullYear()}` : ky === 'quy' ? `Quý ${a.getMonth() / 3 + 1}/${a.getFullYear()}` : `Năm ${a.getFullYear()}`;
    return { a: D.ymd(a), b: D.ymd(b), ten };
  };
  // Tính thật từ dữ liệu đang có. KH tiềm năng = khách có chạm trong kỳ (viếng thăm, báo giá, đơn, hoặc mới tạo)
  D.donBay = (a, b, dv, nguoi) => {
    const trong = x => { const d = String(x || '').slice(0, 10); return d >= a && d <= b; };
    const kh = id => S.customers.find(c => c.id === id);
    const dvOk = c => !dv || D.dvOf(c) === dv;
    const os = S.orders.filter(o => o.status !== 'huy' && trong(o.order_date) && (!dv || D.dvOf(o) === dv) && (!nguoi || D.salesOf(o) === nguoi));
    const chot = os.filter(o => D.DOCS.order.counted.includes(o.status));
    const khoa = o => o.partner_id || 'n:' + o.partner_name;
    const tn = new Set(os.map(khoa));
    (S.sales_visits || []).forEach(x => { if (x.customer_id && trong(x.visit_date) && (!nguoi || x.profile_id === nguoi) && dvOk(kh(x.customer_id))) tn.add(x.customer_id); });
    S.customers.forEach(c => { if (trong(c.created_at) && dvOk(c) && (!nguoi || (c.salesperson_id || c.created_by) === nguoi)) tn.add(c.id); });
    const gd = new Set(chot.map(khoa)).size;
    const dt = sum(chot, o => Number(o.total || 0) - Number(o.shipping_fee || 0));
    const von = sum(chot.flatMap(o => o.items || []), i => Number(i.qty || 0) * Number(i.unit_cost ?? S.products.find(p => p.id === i.product_id)?.cost ?? 0));
    // GY_1226_831: doanh số trước VAT 10%, rồi trừ giá vốn và chi phí. Chi phí chưa tách theo công ty, người bán
    const truocVat = sum(chot, o => { const g = Number(o.total || 0) - Number(o.shipping_fee || 0), vat = Number(o.vat_amount || 0); return vat > 0 ? g - vat : g / 1.1; });
    const lnTruoc = truocVat - von;
    const cp = dv || nguoi ? 0 : sum((S.payments || []).filter(p => D.isExpense(p) && trong(p.pay_date)), p => Number(p.amount));
    const ln = lnTruoc - cp;
    // GY_0127_580: tiền khách trả trong kỳ (gồm cả đơn cũ), và lợi nhuận tính theo số tiền đã thu: tiền thu nhân tỷ suất lãi, trừ chi phí. Kỳ chưa bán thì lấy tỷ suất của mọi đơn đã chốt
    const cuaThu = p => { const o = p.order_id && S.orders.find(z => z.id === p.order_id), c = kh(p.customer_id || o?.partner_id); return (!dv || (o ? D.dvOf(o) : D.dvOf(c)) === dv) && (!nguoi || (o ? D.salesOf(o) : c?.salesperson_id) === nguoi); };
    const thu = sum((S.payments || []).filter(p => trong(p.pay_date) && ((p.direction === 'thu' && (p.category || 'ban_hang') === 'ban_hang') || (p.direction === 'chi' && p.category === 'hoan_khach')) && cuaThu(p)), p => Number(p.amount) * (p.direction === 'thu' ? 1 : -1));
    const suat = dt > 0 ? lnTruoc / dt : (() => { const ds = S.orders.filter(o => D.DOCS.order.counted.includes(o.status)), g = sum(ds, o => Number(o.total || 0) - Number(o.shipping_fee || 0)), v = sum(ds.flatMap(o => o.items || []), i => Number(i.qty || 0) * Number(i.unit_cost ?? S.products.find(p => p.id === i.product_id)?.cost ?? 0)); return g > 0 ? (g / 1.1 - v) / g : 0; })();
    const lnThu = thu * suat - cp;
    return { tn: tn.size, gd, tl: tn.size ? gd / tn.size * 100 : 0, gt: chot.length ? dt / chot.length : 0, ts: gd ? chot.length / gd : 0, dt, tln: dt ? ln / dt * 100 : 0, ln, truocVat, von, lnTruoc, cp, thu, lnThu };
  };
  const le = x => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
  const O = [
    { k: 'tn', t: 'KH tiềm năng', n: 'KH TN', f: num, bay: 1, gt: 'khách được ghé, báo giá, lên đơn hoặc mới tạo' },
    { k: 'tl', t: 'Tỷ lệ chuyển đổi', n: 'Chuyển đổi', f: x => le(x) + '%', bay: 1, gt: 'KH giao dịch : KH tiềm năng' },
    { k: 'gd', t: 'KH giao dịch', n: 'KH GD', f: num, gt: 'khách có đơn đã chốt' },
    { k: 'gt', t: 'Giá trị đơn trung bình', n: 'TB / đơn', f: x => D.short(x), bay: 1, gt: 'doanh thu : số đơn' },
    { k: 'ts', t: 'Số lần mua trung bình', n: 'Lần mua', f: x => le(x) + ' lần', bay: 1, gt: 'số đơn : KH giao dịch' },
    { k: 'dt', t: 'Doanh thu', n: 'DT', f: x => D.short(x), gt: 'đơn đã chốt, không tính ship' },
    { k: 'tln', t: 'Tỷ lệ lợi nhuận', n: '% LN', f: x => le(x) + '%', bay: 1, lai: 1, gt: 'lợi nhuận : doanh thu' },
    { k: 'ln', t: 'Lợi nhuận', n: 'LN', f: x => D.short(x), lai: 1, gt: 'doanh số trước VAT - giá vốn - chi phí' }
  ];
  const chiSo = m => Object.fromEntries(['tn', 'tl', 'gt', 'ts', 'tln'].map(k => [k, Number(m?.[k]) || 0]));
  const suyRa = m => { const gd = m.tn && m.tl ? m.tn * m.tl / 100 : 0, dt = gd * (m.gt || 0) * (m.ts || 0); return { ...m, gd: Math.round(gd), dt, ln: dt * (m.tln || 0) / 100 }; };
  // Bản 1.1.86 (GY_1226_831..837): một phễu chọn kỳ, ba thẻ màu có gợi ý chiến lược, form lập kế hoạch kèm việc sẽ làm
  const THE = [
    { kq: 2, tin: [0, 1], v: 'kh', mau: '#4f6ec4', ct: s => `${s(0)} khách tiềm năng × ${s(1)} chuyển đổi`, cl: ['Lọc khách chưa mua hơn 30 ngày, gọi lại ngay trong tuần', 'Lên tuyến viếng thăm, mỗi ngày thêm 1 đến 2 điểm bán mới', 'Khách đã báo giá mà chưa chốt: hẹn ngày chốt cụ thể'] },
    { kq: 5, tin: [3, 4], v: 'dt', mau: '#7560c4', ct: s => `${s(2)} khách × ${s(3)} mỗi đơn × ${s(4)}`, cl: ['Chào theo bộ: máy, pin, sạc, phụ kiện để tăng giá trị đơn', 'Đặt mức đơn để được chiết khấu hoặc quà theo chương trình', 'Hẹn lịch nhập lại theo sức bán của từng khách'] },
    { kq: 7, tin: [6], v: 'ln', mau: '#3e8c5a', ct: s => `Doanh thu ${s(5)} × tỷ suất lợi nhuận ${s(6)} (tạm tính)`, cl: ['Giữ chiết khấu trong khung, vượt khung phải xin duyệt', 'Đẩy nhóm hàng có lãi cao, hạn chế bán phá giá', 'Gộp chuyến giao hàng, thu tiền đúng hạn để giảm chi phí'] }
  ];
  async function donBayPage(v) {
    D.nav = 'ke-hoach-don-bay';
    const st = D.filter('don-bay', { ky: 'thang', lech: 0, dv: '', nv: '' });
    // GY_1226_948..953: trang này hiện lợi nhuận cho cả nhân viên và Quản lý (anh Hai yêu cầu). Màn khác vẫn theo cờ Xem lợi nhuận
    const mgr = D.isMgr(), lai = true;
    // GY_1226_955: Quản lý xem và đặt mục tiêu riêng cho từng nhân viên
    const nvDs = mgr ? S.profiles.filter(p => p.active) : [];
    if (st.nv && !nvDs.some(p => p.id === st.nv)) st.nv = '';
    const nguoi = mgr ? st.nv || '' : S.me.id;
    const cuaNv = (o, nv) => (nv ? o?.nv?.[nv] : o) || null;
    const k = khung(st.ky, st.lech), act = D.donBay(k.a, k.b, st.dv, nguoi);
    const luu = mgr ? await D.Store.donBayList().catch(() => null) : [];
    const coViec = mgr && (await D.Store.hasCol?.('ke_hoach_don_bay', 'viec').catch(() => false));
    if (!location.hash.startsWith('#/ke-hoach-don-bay')) return;
    const tim = (ky, a, dv) => (luu || []).slice().sort((x, y) => Number(!!y.is_trial) - Number(!!x.is_trial)).find(r => r.ky === ky && String(r.tu_ngay).slice(0, 10) === a && (r.don_vi || '') === dv);
    const row = tim(st.ky, k.a, st.dv);
    const mt = row && cuaNv(row.muc_tieu, st.nv) ? suyRa(chiSo(cuaNv(row.muc_tieu, st.nv))) : null;
    const pt = i => { const x = O[i], m = mgr && mt ? mt[x.k] : 0; return m ? Math.round(act[x.k] / m * 100) : null; };
    const mau = p => (p >= 100 ? 'ok' : p < 70 ? 'bad' : 'vua');
    const an = i => O[i].lai && !lai;
    const so = i => (an(i) ? 'Tạm ẩn' : O[i].f(act[O[i].k]));
    // GY_1226_1078..1080: mục tiêu canh trái, không kèm %; % thực đạt đứng bên phải số thực
    const dich = i => (mgr && mt && mt[O[i].k] && !an(i) ? `<small>Mục tiêu ${O[i].f(mt[O[i].k])}</small>` : '');
    // GY_1226_1108, 1109: bỏ % cạnh số; số đạt mục tiêu màu xanh, chưa đạt màu đỏ
    const tt = i => (mgr && mt && mt[O[i].k] && !an(i) ? (pt(i) >= 100 ? 'len' : 'xuong') : '');
    const dong = i => `<div class="db-r"><span>${O[i].t}</span><b class="num ${tt(i)}">${so(i)}</b>${dich(i)}</div>`;
    const tien = x => D.money(Math.round(x));
    const boc = () => `<div class="db-boc">${[['Doanh thu', D.money(Math.round(act.dt))], ['Doanh thu trước VAT 10%', D.money(Math.round(act.truocVat))], ['Trừ giá vốn', tien(act.von)],
      ...(st.dv || nguoi ? [] : [['Trừ chi phí hoạt động', tien(act.cp)]]), ['Lợi nhuận trước chi phí', tien(act.lnTruoc)], ['Lợi nhuận sau chi phí', tien(act.ln)], ['Tiền thực thu', tien(act.thu)], ['Lợi nhuận thực theo tiền thu', tien(act.lnThu)]].map(([t, x]) => `<div><span>${t}</span><b class="num">${x}</b></div>`).join('')}${st.dv ? '<p class="small muted">Chi phí chưa tách theo công ty nên chưa trừ khi lọc TK hoặc TPT.</p>' : nguoi ? '<p class="small muted">Chi phí hoạt động tính chung cả đội, chưa trừ cho từng người.</p>' : ''}</div>`;
    // GY_1226_1283: chiến lược viết theo số thật của phần đang xem
    const baKy = [-1, -2, -3].map(i => { const q = khung(st.ky, st.lech + i); return { a: q.a, b: q.b }; });
    const cl = D.chienLuoc({ ky: st.ky, a: k.a, b: k.b, dv: st.dv, nv: nguoi, truoc: baKy });
    const clMuc = t => (cl[t.v].length ? cl[t.v] : t.cl.map(viec => ({ viec })));
    const the = t => { const viec = String(cuaNv(row?.viec, st.nv)?.[t.v] || '').trim();
      return `<section class="card db-the" style="--m:${t.mau}"><header><span>${O[t.kq].t}</span><b class="num ${tt(t.kq)}">${so(t.kq)}</b><p class="db-ct">${t.ct(so)}</p></header><div class="db-than">${dich(t.kq)}
      ${mgr && mt && mt[O[t.kq].k] && !an(t.kq) ? `<div class="db-thanh"><i class="${mau(pt(t.kq))}" style="width:${Math.min(100, pt(t.kq))}%"></i></div>` : ''}
      ${t.tin.map(dong).join('')}
      ${viec ? `<div class="db-viec"><b>Việc sẽ làm</b><p>${esc(viec)}</p></div>` : ''}
      ${t.v === 'ln' ? boc() : ''}<details class="db-cl" ${st.cl?.[t.v] === false ? '' : 'open'} data-cl="${t.v}"><summary>Chiến lược đòn bẩy</summary>${D.chienLuocMuc(clMuc(t), t.v)}${D.huongDanCl(t.v)}</details></div></section>`; };
    const kyTruoc = [0, -1, -2, -3, -4, -5].map(i => { const q = khung(st.ky, st.lech + i); return { ten: q.ten, ...D.donBay(q.a, q.b, st.dv, nguoi) }; });
    // GY_1226_1176: mỗi chỉ số một dòng, mỗi kỳ một cột cho dễ so
    const le6 = x => O[4].f(x).replace(' lần', ''), KQ = new Set(['gd', 'dt', 'ln']), tenNgan = t => String(t).replace(/^Tháng /, 'T').replace(/^Quý /, 'Q').replace(new RegExp('/' + D.today().slice(0, 4) + '$'), '');
    const cot = O.filter(x => lai || !x.lai);
    // GY_1226_1047: tổng tính lại trên cả 6 kỳ, không cộng dồn, để một khách mua nhiều kỳ chỉ đếm một lần
    const tong6 = D.donBay(khung(st.ky, st.lech - 5).a, k.b, st.dv, nguoi);
    const tenDv = (D.DV_XEM.find(([x]) => x === st.dv) || [])[1] || 'Tất cả';
    // GY_1226_1043: kỳ đã lập thì hiện thẻ khoá, sửa phải bấm Điều chỉnh và có lịch sử; kỳ chưa lập thì gợi ý theo kỳ trước
    const daLap = !!(mgr && row && cuaNv(row.muc_tieu, st.nv) && Object.values(chiSo(cuaNv(row.muc_tieu, st.nv))).some(Boolean));
    const truoc = (() => { const q = khung(st.ky, st.lech - 1); return { ten: q.ten, ...D.donBay(q.a, q.b, st.dv, nguoi) }; })();
    const goi = truoc.tn ? { tn: Math.ceil(truoc.tn * 1.1), tl: Math.round(truoc.tl), gt: Math.round(truoc.gt / 1000) * 1000, ts: Math.round(truoc.ts * 10) / 10, tln: truoc.tln > 0 ? Math.round(truoc.tln) : 0 } : null;
    const khoaSvg = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3m-11 0h12v9H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    const theKh = () => {
      if (!mgr || luu === null) return '';
      if (daLap) return '';   // GY_1226_1081: kế hoạch đã lập không hiện thẻ riêng, nút Điều chỉnh và Lịch sử nằm ở đầu trang
      return `<section class="card db-kh chua"><p><span><b>Chưa lập kế hoạch ${esc(k.ten)}</b><small>${goi ? `Gợi ý từ ${esc(truoc.ten)}: ${num(goi.tn)} khách tiềm năng, chuyển đổi ${goi.tl}%, đơn ${D.short(goi.gt)}, mua ${le(goi.ts)} lần` : 'Kỳ trước chưa có số để gợi ý, anh nhập tay'}</small></span></p>
        <div>${goi ? '<button type="button" class="btn sm primary" data-goi>Lập theo gợi ý</button>' : ''}<button type="button" class="btn sm" data-sua>Tự nhập</button></div></section>`;
    };
    v.innerHTML = `<div class="dinh-dau"><div class="page-head db-dau"><div><h1>Kế hoạch hành động</h1>${mgr ? '' : '<p class="sub">Tính trên khách và đơn của bạn.</p>'}</div>
        <div class="acts">${mgr ? `<button type="button" class="btn primary" data-mt>${daLap ? khoaSvg + ' Điều chỉnh' : 'Lập kế hoạch'}</button>` : ''}${daLap && row.lich_su?.length ? '<button type="button" class="btn" data-ls>Lịch sử</button>' : ''}<button type="button" class="btn" data-xuat>Xuất Excel</button></div></div>
      <button type="button" class="db-loc" data-loc aria-label="Chọn kỳ và công ty"><span><b>${k.ten}</b><small>${esc(st.dv ? 'Công ty ' + tenDv : 'Cả hai công ty')}${mgr ? esc(' · ' + (st.nv ? D.nameOf(st.nv) : 'Cả đội')) : ''}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.500V18l-4 2v-7.500z"/></svg></button></div>
      <a class="kn-the" href="#/viec-hom-nay"><span><b>Việc hôm nay</b><small>${num(D.viecHomNay().length)} khách cần liên hệ để chạy kế hoạch này</small></span>${D.tic('chev', 'chev')}</a>
      ${theKh()}
      ${THE.map(the).join('')}
      ${mgr && !st.nv ? D.chienLuocDoiHtml(D.chienLuocDoi({ ky: st.ky, a: k.a, b: k.b, dv: st.dv, truoc: baKy }), k.ten.replace(/^./, x => x.toLowerCase())) : ''}
      <details class="card db-gt"><summary>Cách tính</summary>${O.filter(x => lai || !x.lai).map(x => `<p><b>${x.t}</b> ${x.gt}</p>`).join('')}
        <p><b>Doanh thu trước VAT</b> trừ đúng tiền VAT trên đơn; đơn không ghi VAT thì chia 1,1</p><p><b>Chi phí</b> phiếu chi thuộc nhóm chi phí trong kỳ</p><p><b>Tiền thực thu</b> tiền khách trả trong kỳ, kể cả trả cho đơn cũ, đã trừ hoàn tiền</p><p><b>Lợi nhuận thực theo tiền thu</b> tiền thực thu nhân tỷ lệ lãi của kỳ, trừ chi phí</p></details>
      <details class="card db-bc"><summary>Các kỳ gần đây</summary><div class="db-cuon"><table class="db-ky6"><thead><tr><th>Chỉ số</th>${kyTruoc.map((r, i) => `<th${i ? '' : ' class="nay"'}>${esc(tenNgan(r.ten))}</th>`).join('')}<th class="tong">Cả 6 kỳ</th></tr></thead>
        <tbody>${cot.map(x => `<tr class="${KQ.has(x.k) ? 'kq' : ''}"><th>${x.n}</th>${kyTruoc.map((r, i) => { const t = kyTruoc[i + 1], c = t && r[x.k] !== t[x.k] && Math.abs(t[x.k]) > 0 ? (r[x.k] > t[x.k] ? 'len' : 'xuong') : ''; return `<td class="num ${i ? '' : 'nay'} ${c}">${x.k === 'ts' ? le6(r[x.k]) : x.f(r[x.k])}</td>`; }).join('')}<td class="num tong">${x.k === 'ts' ? le6(tong6[x.k]) : x.f(tong6[x.k])}</td></tr>`).join('')}</tbody></table></div><p class="small muted db-ky6-g">KH: khách. TN: tiềm năng. GD: giao dịch. TB: trung bình. DT: doanh thu. LN: lợi nhuận. Xanh là tăng, đỏ là giảm so với kỳ liền trước.</p></details>`;
    const chon = (n, l, o, cur) => `<label class="field"><span>${l}</span><select name="${n}">${o.map(([x, t]) => `<option value="${x}" ${String(x) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    const cacKy = (ky, tu, den) => Array.from({ length: den - tu + 1 }, (_, i) => den - i).filter(l => khung(ky, l).a >= '2026-01-01').map(l => [l, khung(ky, l).ten]);   // GY_1226_979
    const dvXem = D.DV_XEM.map(([x, t]) => [x, x ? t : 'Cả hai công ty']);
    const nvXem = [['', 'Cả đội'], ...nvDs.map(p => [p.id, p.full_name])];
    const oNv = () => (mgr ? chon('nv', 'Nhân viên', nvXem, st.nv) : '');
    $('[data-loc]', v).onclick = () => D.sheet({
      title: 'Bộ lọc', submit: 'Xem', body: `<div class="form-grid">${chon('ky', 'Kỳ', Object.entries(KY), st.ky)}${chon('lech', 'Thời gian', cacKy(st.ky, -11, 1), st.lech)}${chon('dv', 'Công ty', dvXem, st.dv)}${oNv()}</div>`,
      onOpen: f => f.ky.addEventListener('change', () => { f.lech.innerHTML = cacKy(f.ky.value, -11, 1).map(([x, t]) => `<option value="${x}" ${x === 0 ? 'selected' : ''}>${t}</option>`).join(''); }),
      onSubmit: f => { Object.assign(st, { ky: f.ky.value, lech: Number(f.lech.value), dv: f.dv.value, nv: f.nv?.value || '' }); donBayPage(v); return true; }
    });
    $('[data-xuat]', v).onclick = () => D.writeBook(`ke-hoach-hanh-dong-${st.ky}-${D.today()}${st.nv ? '-' + D.nameOf(st.nv) : ''}`, [['Ke hoach', kyTruoc.map(r => Object.fromEntries([['Kỳ', r.ten], ...cot.map(x => [x.t, Math.round(r[x.k] * 10) / 10])]))]]);
    $$('[data-cl]', v).forEach(x => x.addEventListener('toggle', e => { if (e.target !== x) return; st.cl = { ...(st.cl || {}), [x.dataset.cl]: x.open }; }));
    $$('[data-cl-giao]', v).forEach(x => { x.onclick = () => { const [k2, i] = x.dataset.clGiao.split(':'); D.chienLuocGiao(clMuc(THE.find(t => t.v === k2))[Number(i)], nguoi); }; });
    $$('[data-cl-nv]', v).forEach(x => { x.onclick = () => { st.nv = x.dataset.clNv; donBayPage(v); window.scrollTo(0, 0); }; });
    const nut = $('[data-mt]', v);
    const moKh = dungGoi => {
      if (luu === null) return D.toast('Máy chủ chưa cập nhật (SQL 42), chưa lưu được mục tiêu', 'bad');
      const NHOM = [['kh', 'Khách giao dịch', ['tn', 'tl']], ['dt', 'Doanh thu', ['gt', 'ts']], ['ln', 'Lợi nhuận', ['tln']]];
      const o = key => O.find(x => x.k === key);
      const oNhap = key => (o(key).lai && !lai ? '' : `<label class="field"><span>${o(key).t}${key === 'tl' || key === 'tln' ? ' (%)' : key === 'gt' ? ' (đ)' : ''}</span><input name="${key}" ${key === 'gt' ? 'class="money"' : ''} inputmode="decimal"></label>`);
      D.sheet({
        title: daLap ? 'Điều chỉnh kế hoạch' : 'Lập kế hoạch', sub: daLap ? 'Sửa xong bấm Lưu, bản cũ được giữ trong Lịch sử.' : 'Chọn kỳ, nhập đòn bẩy, app tự nhân ra 3 chỉ số.', submit: 'Lưu kế hoạch',
        body: `<div class="form-grid">${chon('ky', 'Kế hoạch theo', Object.entries(KY), st.ky)}${chon('lech', 'Thời gian', cacKy(st.ky, -3, 3), st.lech)}${chon('dv', 'Công ty', dvXem, st.dv)}${oNv()}</div>
          ${NHOM.map(([nv, ten, ks], i) => `<fieldset class="db-nhom" style="--m:${THE[i].mau}"><legend>${ten}</legend><div class="form-grid">${ks.map(oNhap).join('')}
            ${coViec ? `<label class="field wide"><span>Việc sẽ làm</span><textarea name="viec_${nv}" rows="3" maxlength="1000" placeholder="${esc(THE[i].cl.slice(0, 2).join('. '))}"></textarea></label>` : ''}</div></fieldset>`).join('')}
          ${coViec ? '' : '<p class="small muted">Ô Việc sẽ làm mở sau khi máy chủ cập nhật.</p>'}<div class="db-xem" id="db-xem" aria-live="polite"></div>`,
        onOpen: f => {
          let cu = chiSo(null);
          const doc = () => Object.fromEntries(O.filter(x => x.bay).map(x => [x.k, f[x.k] ? (x.k === 'gt' ? D.parseMoney(f[x.k].value) : D.parseQty(f[x.k].value) || 0) : cu[x.k] || 0]));
          // GY_1226_1046: 3 chỉ số tính ngay theo số đang gõ, kèm số đang đạt của kỳ để quyết sửa hay lưu
          const xem = () => {
            const r = suyRa(doc()), q = khung(f.ky.value, Number(f.lech.value)), dat = D.donBay(q.a, q.b, f.dv.value, mgr ? f.nv?.value || '' : S.me.id);
            $('#db-xem', f).innerHTML = `<b>Kết quả theo kế hoạch đang nhập</b>${[['Khách giao dịch', r.gd, dat.gd, num], ['Doanh thu', r.dt, dat.dt, x => D.short(x)], ...(lai ? [['Lợi nhuận', r.ln, dat.ln, x => D.short(x)]] : [])]
              .map(([t, kh, dang, fm]) => `<div><span>${t}<small>đang đạt ${fm(dang)}</small></span><b class="num">${fm(kh)}</b></div>`).join('')}`;
          };
          const nap = () => {
            const dong = tim(f.ky.value, khung(f.ky.value, Number(f.lech.value)).a, f.dv.value);
            const nv = f.nv?.value || '';
            cu = chiSo(cuaNv(dong?.muc_tieu, nv));
            O.filter(x => x.bay && f[x.k]).forEach(x => { f[x.k].value = x.k === 'gt' ? D.fmtMoneyInput(cu.gt) : cu[x.k] ? String(cu[x.k]).replace('.', ',') : ''; });
            if (coViec) NHOM.forEach(([n]) => { f['viec_' + n].value = String(cuaNv(dong?.viec, nv)?.[n] || ''); });
            xem();
          };
          f.ky.addEventListener('change', () => { f.lech.innerHTML = cacKy(f.ky.value, -3, 3).map(([x, t]) => `<option value="${x}" ${x === 0 ? 'selected' : ''}>${t}</option>`).join(''); nap(); });
          f.lech.addEventListener('change', nap); f.dv.addEventListener('change', nap); f.nv?.addEventListener('change', nap);
          f.addEventListener('input', xem); D.moneyBlur(f); nap();
          // ô chưa có số thì gợi ý mờ theo kỳ trước; bấm "Lập theo gợi ý" thì điền sẵn
          if (goi) O.filter(x => x.bay && f[x.k]).forEach(x => { if (!f[x.k].value) { const t = x.k === 'gt' ? D.fmtMoneyInput(goi.gt) : String(goi[x.k] || '').replace('.', ','); if (dungGoi) f[x.k].value = t; else if (t) f[x.k].placeholder = 'gợi ý ' + t; } });
          xem();
          f._doc = doc;
        },
        onSubmit: async f => {
          const m = f._doc();
          if (m.tl > 100 || m.tln > 100) { D.toast('Tỷ lệ không quá 100%', 'bad'); return false; }
          const moi = { ky: f.ky.value, lech: Number(f.lech.value), dv: f.dv.value, nv: f.nv?.value || '' };
          const viecMoi = coViec ? Object.fromEntries(NHOM.map(([n]) => [n, f['viec_' + n].value.trim()])) : null;
          // Mục tiêu cả đội và từng người nằm chung một dòng: lưu phần này thì giữ nguyên phần kia
          const cuDong = tim(moi.ky, khung(moi.ky, moi.lech).a, moi.dv);
          const ghep = (cuO, m2) => (moi.nv ? { ...(cuO || {}), nv: { ...(cuO?.nv || {}), [moi.nv]: m2 } } : { ...m2, ...(cuO?.nv ? { nv: cuO.nv } : {}) });
          const muc_tieu = ghep(cuDong?.muc_tieu, m), viec = viecMoi ? ghep(cuDong?.viec, viecMoi) : null;
          const ok = await D.attempt(() => D.Store.donBaySave({ ky: moi.ky, tu_ngay: khung(moi.ky, moi.lech).a, don_vi: moi.dv, muc_tieu, ...(viec ? { viec } : {}) }), 'Đã lưu kế hoạch');
          if (ok) { Object.assign(st, moi); donBayPage(v); }
          return ok;
        }
      });
    };
    if (nut) nut.onclick = () => moKh(false);
    $('[data-sua]', v)?.addEventListener('click', () => moKh(false));
    $('[data-goi]', v)?.addEventListener('click', () => moKh(true));
    $('[data-ls]', v)?.addEventListener('click', () => {
      const so = m => O.filter(x => x.bay).map(x => [x, chiSo(cuaNv(m, st.nv))[x.k]]);
      const ban = [...(row.lich_su || []), { luc: row.updated_at, boi: row.updated_by, muc_tieu: row.muc_tieu, viec: row.viec }];
      const dong = ban.map((b, i) => {
        const cu = i ? so(ban[i - 1].muc_tieu) : null;
        const doi = so(b.muc_tieu).map(([x, gt], j) => (!cu ? `${x.t}: ${x.f(gt)}` : cu[j][1] !== gt ? `${x.t}: ${x.f(cu[j][1])} thành ${x.f(gt)}` : '')).filter(Boolean);
        const viecDoi = i && JSON.stringify(cuaNv(ban[i - 1].viec, st.nv)) !== JSON.stringify(cuaNv(b.viec, st.nv));
        return `<div class="db-ls"><b>${b.luc ? D.fmtDT(b.luc) : 'Bản đầu'}${b.boi ? ' · ' + esc(D.nameOf(b.boi)) : ''}</b><span>${i ? '' : 'Lập lần đầu. '}${esc([...doi, ...(viecDoi ? ['Sửa việc sẽ làm'] : [])].join('; ') || 'Không đổi số của phần đang xem')}</span></div>`;
      }).reverse().join('');
      D.sheet({ title: 'Lịch sử kế hoạch', sub: esc(k.ten), body: dong });
    });
  }

  D.routes['dieu-phoi'] = v => dieuPhoi(v);
  D.routes['phan-quyen'] = v => phanQuyen(v);
  D.routes['ke-hoach-don-bay'] = v => donBayPage(v);

  // ================= Biểu tượng riêng cho từng mục (GY_1226_753): hình chủ đề + dấu nhỏ nói việc làm =================
  const H = {
    chart: '<path d="M4 20h16"/><rect x="6" y="11" width="3" height="6" rx="1"/><rect x="11" y="6" width="3" height="11" rx="1"/><rect x="16" y="13" width="3" height="4" rx="1"/>',
    don: '<path d="M6 7h12l-1.2 12.200a1 1 0 0 1-1 .800H8.200a1 1 0 0 1-1-.800z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>',
    nguoi: '<circle cx="9" cy="8.500" r="3.200"/><path d="M3.500 19a5.500 5.500 0 0 1 11 0"/><path d="M15.500 5.600a3 3 0 0 1 0 5.800M17.500 14.200A5.500 5.500 0 0 1 20.500 19"/>',
    mot: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500a7 7 0 0 1 14 0"/>',
    hop: '<path d="M12 3.500 19.500 7.500v9L12 20.500 4.500 16.500v-9z"/><path d="M4.500 7.500 12 11.500l7.500-4M12 11.500v9"/>',
    vi: '<rect x="3.500" y="6.500" width="17" height="12" rx="2.500"/><path d="M15 12.500h5.500M6.500 6.500V6a2 2 0 0 1 2-2h8"/>',
    tien: '<rect x="3" y="6.500" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.600"/><path d="M6.500 9.500v5M17.500 9.500v5"/>',
    to: '<path d="M6 3.500h8l4 4v13H6z"/><path d="M14 3.500v4h4M9 12h6M9 16h6"/>',
    gio: '<path d="M3 4.500h2.800l2.200 10.500h9.800l2-7.500H6.800"/><circle cx="9.500" cy="19" r="1.400"/><circle cx="16.500" cy="19" r="1.400"/>',
    xe: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.800"/><circle cx="17" cy="18" r="1.800"/>',
    nha: '<path d="M3.500 10 12 4l8.500 6M5 10v10h14V10M9.500 20v-5h5v5"/>',
    the: '<path d="M4 12.500V5a1 1 0 0 1 1-1h7.500l7.500 7.500-8.500 8.500z"/><circle cx="8.500" cy="8.500" r="1.300"/>',
    dich: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.500"/>',
    ghim: '<path d="M12 21s-6.500-5.600-6.500-11A6.500 6.500 0 0 1 18.500 10c0 5.400-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.400"/>',
    khien: '<path d="M12 3.500 19 6v6c0 4.500-3 7.300-7 8.500-4-1.200-7-4-7-8.500V6z"/><path d="m9 12 2.200 2.200L15 10.500"/>',
    chat: '<path d="M5.500 5h13A2.500 2.500 0 0 1 21 7.500v8a2.500 2.500 0 0 1-2.500 2.500H11l-5 3v-3h-.500A2.500 2.500 0 0 1 3 15.500v-8A2.500 2.500 0 0 1 5.500 5zM7 10h10M7 13h6"/>',
    thu: '<rect x="3.500" y="6" width="17" height="12" rx="2"/><path d="m4 7.500 8 6 8-6"/>',
    viec: '<rect x="4.500" y="4.500" width="15" height="15" rx="3"/><path d="m8.500 12 2.500 2.500 4.500-5"/>',
    qr: '<rect x="3.500" y="3.500" width="7" height="7" rx="1"/><rect x="13.500" y="3.500" width="7" height="7" rx="1"/><rect x="3.500" y="13.500" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 14h2.500v6.500H14V19"/>',
    chinh: '<path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10M8 3.500v5m10 1v5m-12 1v5"/>',
    may: '<rect x="4" y="4" width="16" height="6" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/><path d="M7 7h.500m-.500 10h.500M12 7h5m-5 10h5"/>',
    nh: '<path d="M3 9 12 4l9 5M5 9v9M9.500 9v9M14.500 9v9M19 9v9M3 20h18"/>'
  };
  // dấu nhỏ 12x12 ở góc phải dưới, nét trắng
  const B = {
    don: 'M3.500 4.500h5l-.500 5h-4zM4.800 4.500a1.200 1.400 0 0 1 2.400 0', mua: 'M2.500 3h1.500l1 4.500h4l1-3.500H4.500M5.500 9.500h.100M8 9.500h.100', kho: 'M6 2.500 9.500 4.300v3.500L6 9.500 2.500 7.800V4.300zM2.500 4.300 6 6l3.500-1.700', no: 'M6 3v6M7.800 4.200C7.300 3.500 4.400 3.300 4.400 4.800S7.700 6.100 7.700 7.500 4.800 8.800 4.200 7.900',
    tc: 'M2.500 5 6 3l3.500 2M3.500 5v4M6 5v4M8.500 5v4M2.500 9.500h7', them: 'M6 3v6M3 6h6', vao: 'M6 2.500v6M3.500 6 6 8.500 8.500 6', ra: 'M6 9.500v-6M3.500 6 6 3.500 8.500 6', gio: 'M6 3.500V6l2 1.200', dung: 'm3 6.200 2 2 4-4.400',
    ds: 'M4.500 4h5M4.500 6h5M4.500 8h5M2.500 4h.100M2.500 6h.100M2.500 8h.100', so: 'M3.500 9V7M6 9V3.500M8.500 9V5.500', cai: 'M6 4.300a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400M6 2.300v1M6 8.700v1M2.300 6h1M8.700 6h1', chuyen: 'M3 4.500h6L7.500 3M9 7.500H3L4.500 9',
    sao: 'm6 2.600 1 2.200 2.400.3-1.800 1.600.500 2.400L6 7.900 3.900 9.100l.500-2.400-1.8-1.600L5 4.800z', chu: 'M6 3.500v3.500M6 8.800v.100', pt: 'm3.500 8.500 5-5M4 4h.100M8 8h.100', lai: 'M2.500 8.500 5 6l1.500 1.500L9.500 4M9.500 4H7.500M9.500 4v2', ng: 'M6 3.300a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3M3 9.500a3 2.500 0 0 1 6 0',
    lai2: 'M3 5.500a3 3 0 1 1 .800 2.500M3 5.500 2.300 4M3 5.500 4.500 5', web: 'M6 2.800a3.200 3.200 0 1 0 0 6.400 3.200 3.200 0 0 0 0-6.400M2.800 6h6.400M6 2.800c-1.800 2-1.800 4.400 0 6.400 1.800-2 1.800-4.400 0-6.400', T: 'M3.500 3.500h5M6 3.500v5.500', S: 'M8 4C7 2.900 4.200 3 4.200 4.500S8 5.800 8 7.500 5 9.300 4 8', F: 'M4.200 9V3h4M4.200 5.800h3', Y: 'M3.500 3 6 6l2.500-3M6 6v3.500', tim: 'M5.300 3a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600M7 7l2.300 2.300', tuyen: 'M3 4h6L7 6.500V9L5 8V6.500z', tb: 'M3 3.500h6v5H3zM3 5.500h6'
  };
  const M = {
    'tong-quan': ['chart', 'sao'], 'tong-quan/ban-hang': ['chart', 'don'], 'tong-quan/mua-hang': ['chart', 'mua'], 'tong-quan/kho': ['chart', 'kho'], 'tong-quan/cong-no': ['chart', 'no'], 'tong-quan/tai-chinh': ['chart', 'tc'],
    viec: ['viec', 'ds'], 'muc-tieu': ['dich', 'dung'], 'hoat-dong': ['viec', 'gio'], 'hop-thu': ['thu', 'vao'], 'hoat-dong/phan-tich': ['viec', 'so'],
    'lien-he': ['nguoi', 'ds'], 'lien-he/khach-hang': ['nguoi', 'don'], 'lien-he/nha-cung-cap': ['nguoi', 'mua'], 'lien-he/ctv': ['nguoi', 'pt'], 'lien-he/phan-tich': ['nguoi', 'so'],
    'ban-hang/giai-doan': ['don', 'chuyen'], 'ban-hang?status=moi': ['to', 'gio'], 'ban-hang': ['don', 'dung'], 'don-web': ['don', 'web'], 'ban-hang?kenh=tiktok': ['don', 'T'], 'ban-hang?kenh=shopee': ['don', 'S'], 'ban-hang?kenh=fanpage': ['don', 'F'], 'ban-hang?kenh=youtube': ['don', 'Y'],
    'don-web/yeu-cau': ['chat', 'web'], 'ban-hang/chi-tiet': ['don', 'ds'], 'hoa-don': ['to', 'dung'], 'khach-hang': ['mot', 'ds'], 'khach-hang/vong-doi': ['mot', 'lai2'], 'khach-hang/giai-doan': ['mot', 'chuyen'],
    'san-pham': ['hop', 'sao'], 'san-pham/danh-muc': ['hop', 'ds'], 'ban-hang/bang-gia': ['the', 'no'], 'san-pham/brand': ['the', 'sao'], 'chuong-trinh': ['the', 'pt'], 'ke-hoach-hanh-dong': ['dich', 'lai'], 'ke-hoach-don-bay': ['dich', 'chuyen'], 'giao-doanh-so': ['dich', 'them'], 'doi-ban-hang': ['nguoi', 'sao'], 'chuong-trinh/bao-cao': ['the', 'so'],
    'hoa-hong': ['tien', 'ng'], 'hoa-hong/chi-tiet': ['tien', 'ds'], 'doi-soat-ctv': ['tien', 'dung'], 'ban-hang/pheu': ['chart', 'tuyen'], 'vieng-tham/bao-cao': ['ghim', 'so'], 'ban-hang/diem-ket': ['don', 'chu'], 'ban-hang/phan-tich': ['don', 'so'], 'ban-hang/gia': ['the', 'lai'],
    'cau-hinh/danh-muc': ['chinh', 'ng'], 'cau-hinh/cong-no': ['chinh', 'no'], 'chiet-khau': ['the', 'cai'], 'hoa-hong/chinh-sach': ['tien', 'cai'], 'hoa-hong/ctv': ['mot', 'pt'], 'don-web/hang': ['hop', 'web'], 'don-web/cai-dat': ['chinh', 'web'],
    'mua-hang?status=nhap': ['gio', 'gio'], 'mua-hang': ['gio', 'dung'], 'mua-hang/chi-tiet': ['gio', 'ds'], 'mua-hang/phan-tich': ['gio', 'so'], 'mua-hang/gia': ['gio', 'lai'], 'nha-cung-cap': ['nha', 'mua'],
    kho: ['nha', 'kho'], 'kho/phieu-nhap': ['hop', 'vao'], 'kho/phieu-xuat': ['hop', 'ra'], 'kho/chuyen-kho': ['hop', 'chuyen'], 'kho/kiem-ke': ['hop', 'dung'], 'kho/phan-tich': ['hop', 'so'], 'kho/xuat-nhap-ton': ['to', 'kho'], 'kho/ton-kho': ['hop', 'tim'], 'kho/nhap-xuat': ['to', 'chuyen'], 'kho/kiem-ke/lich-su': ['hop', 'lai2'], 'kho/vi-tri': ['ghim', 'kho'],
    'ke-toan': ['nh', 'so'], 'cong-no': ['vi', 'vao'], 'cong-no/nhan-vien': ['vi', 'ng'], 'cong-no/phieu?loai=thu': ['to', 'vao'], 'cong-no/phai-tra': ['vi', 'ra'], 'cong-no/phieu?loai=chi': ['to', 'ra'], 'cong-no/phieu': ['to', 'no'], 'chi-phi': ['tien', 'ra'], 'dong-tien': ['tien', 'chuyen'], 'ke-toan/phan-tich': ['tien', 'so'], 'lai-lo': ['chart', 'lai'], 'so-quy': ['vi', 'ds'],
    'vieng-tham/chon': ['ghim', 'dung'], 'vieng-tham': ['ghim', 'ds'], 'luong-thuong/kpi': ['dich', 'so'], 'luong-thuong': ['tien', 'them'], 'luong-thuong/chi-tieu': ['dich', 'gio'], 'luong-thuong/chinh-sach': ['dich', 'cai'], 'tuyen-dung': ['mot', 'them'],
    'bao-hanh': ['khien', 'dung'], 'bao-hanh/kanban': ['khien', 'ds'], 'bao-hanh/tra-cuu': ['khien', 'tim'], 'bao-hanh/phan-tich': ['khien', 'so'],
    'gop-y': ['chat', 'them'], 'gop-y?tab=bao-cao': ['chat', 'so'], 'quet-ma': ['qr', 'tim'], 'tai-khoan': ['mot', 'cai'], 'thanh-vien': ['nguoi', 'cai'], 'phan-quyen': ['khien', 'ng'], 'nhat-ky': ['to', 'lai2'], 'nhap-du-lieu': ['to', 'them'], 'he-thong': ['may', 'cai'], 'dieu-phoi': ['xe', 'gio']
  };
  D.LEAF_ICON = M;
  D.leafIcon = (h, gon) => {
    const x = M[h]; if (!x) return '';
    const [chu, dau] = x;
    // GY_1226_1005: gọn thì chỉ vẽ hình chính, không kèm dấu nhỏ; vài mục đổi hình để không trùng nhau
    if (gon) return `<svg class="tic" viewBox="0 0 24 24" aria-hidden="true">${H[{ 'cong-no/nhan-vien': 'nguoi', 'luong-thuong/kpi': 'dich', 'tuyen-dung': 'mot' }[h] || chu]}</svg>`;
    return `<svg class="tic" viewBox="0 0 24 24" aria-hidden="true">${dau ? `<g transform="translate(-1 -1) scale(.86)">${H[chu]}</g><circle cx="17.500" cy="17.500" r="6.500" style="fill:currentColor;stroke:none"/><path transform="translate(11.500 11.500)" d="${B[dau]}" style="stroke:#fff;stroke-width:1.300;fill:none"/>` : H[chu]}</svg>`;
  };
  D.APP_HINH = { tc: H.nh, ns: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><circle cx="9" cy="10.500" r="2"/><path d="M6 16a3 2.500 0 0 1 6 0M14.500 10h3.500M14.500 13.500h3.500"/>', dp: H.xe };
})();
