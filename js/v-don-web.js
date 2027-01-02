// Đơn web: đơn và yêu cầu khách gửi từ trang bán hàng (Thành Khang), nhận qua supabase/38-web-nhan-don.sql.
// Gọi khách, ghi đủ nơi giao và giá, bấm Tạo đơn bán. Từ đó đơn bán là gốc, trang tra đơn của khách tự đổi theo.
// Dữ liệu tải riêng (không nằm trong app_snapshot) để app không chậm thêm. Chế độ chạy thử dùng dữ liệu giả trong máy.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, S } = D;
  const LINK = 'https://khanghbba-pixel.github.io/leandms/thanh-khang/';
  const TT = {
    cho: { label: 'Chờ gọi khách', c: 'var(--orange)' }, bao_gia: { label: 'Đã báo giá', c: 'var(--indigo)' }, chot: { label: 'Đã chốt', c: 'var(--s-xn)' },
    giao: { label: 'Đang giao', c: 'var(--s-giao)' }, xong: { label: 'Đã giao', c: 'var(--s-ht)' }, huy: { label: 'Đã huỷ', c: 'var(--s-huy)' }
  };
  const YC = { goi_lai: 'Nhờ gọi lại', dai_ly: 'Xin làm đại lý', bao_hanh: 'Bảo hành', bao_hang: 'Báo khi có hàng', hoi: 'Câu hỏi' };
  const TRA = { cod: 'Trả tiền khi nhận hàng', ck: 'Chuyển khoản', no: 'Xin ghi công nợ' };
  const CACH = { bao_gia: 'Shop báo giá', danh_muc: 'Theo giá danh mục', rieng: 'Giá riêng cho web' };
  const W = (D.web = { at: 0, don: [], yc: [], sp: [], cfg: null, off: false });
  const chua = x => x.trang_thai === 'cho' || (x.trang_thai === 'chot' && !x.order_id);
  const tt = x => (x.trang_thai === 'cho' && x.loai === 'si' ? { ...TT.cho, label: 'Chờ báo giá' } : x.trang_thai === 'chot' && !x.order_id ? { label: 'Chờ tạo đơn bán', c: 'var(--orange)' } : TT[x.trang_thai]);
  const tenKh = x => x.cua_hang || x.ten || 'Khách chưa ghi tên';
  const sdt = s => { const d = String(s || '').replace(/\D/g, ''); return d.startsWith('84') && d.length === 11 ? '0' + d.slice(2) : d; };
  const tachSo = s => (s.length === 10 ? `${s.slice(0, 4)} ${s.slice(4, 7)} ${s.slice(7)}` : s);
  const gio = s => new Date(s).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  const noiNhan = x => (x.nhan === 'lay' ? 'Khách tới lấy' : [x.dia_chi, x.xa, x.tinh].filter(Boolean).join(', ') || 'Hỏi khi gọi');
  const soTien = v => { const n = D.parseMoney(v); return String(v ?? '').trim() === '' ? '' : String(Math.max(0, Math.round(n || 0))); };

  // Ô tiền chung của app xoá trắng số 0; ở đây 0 nghĩa là không thu phí, khác với chưa ghi
  const oTien = root => {
    const L = $$('input.money', root); let khong = false;
    L.forEach(el => el.addEventListener('blur', () => { khong = /^\s*0+\s*$/.test(el.value); }));
    D.moneyBlur(root);
    L.forEach(el => el.addEventListener('blur', () => { if (khong) el.value = '0'; }));
  };

  // ================= Dữ liệu =================
  const COT = 'id,site,ma,loai,trang_thai,ten,sdt,cua_hang,email,nhan,tinh,xa,dia_chi,thanh_toan,hoa_don,ghi_chu,noi_bo,mon,tam,giam,phi,tong,thieu_gia,tin_shop,van_don,nhat_ky,phu_trach,order_id,created_at,updated_at';
  async function that() {
    const sb = D.Store.client;
    const r = await Promise.all([
      sb.from('web_don').select(COT).order('created_at', { ascending: false }).limit(1000), sb.from('web_yeu_cau').select('*').order('created_at', { ascending: false }).limit(1000),
      sb.from('web_san_pham').select('*').eq('site', 'tk').order('ten'), sb.from('web_cau_hinh').select('*').eq('site', 'tk').maybeSingle()
    ]);
    const e = r.find(x => x.error)?.error;
    if (e) { if (/42P01|PGRST205|schema cache|does not exist/i.test(`${e.code} ${e.message}`)) { W.off = true; return; } throw new Error(D.Store.viErr(e)); }
    W.off = false; [W.don, W.yc, W.sp] = r.map(x => x.data || []); W.cfg = r[3].data;
  }
  const rpc = async (f, a) => { const { data, error } = await D.Store.client.rpc(f, a); if (error) throw new Error(D.Store.viErr(error)); return data; };

  // Chế độ chạy thử: cùng quy tắc với các hàm máy chủ, rút gọn
  const KHO = 'leandms-demo-web';
  const demo = {
    nap() {
      let o = null; try { o = JSON.parse(localStorage.getItem(KHO)); } catch (_) { /* bỏ qua */ }
      if (!o) {
        const P = S.products.filter(p => p.active !== false && !D.isService(p)).slice(0, 6), luc = p => new Date(Date.now() - p * 6e4).toISOString();
        const sp = P.map((p, i) => ({ site: 'tk', ma: 'mau' + (i + 1), ten: p.name, product_id: p.id, cach_gia: i < 4 ? 'danh_muc' : 'bao_gia', gia: 0, giam: i === 1 ? 10 : 0, ban: true }));
        const mon = (i, n, g) => ({ ma: sp[i]?.ma, ten: sp[i]?.ten, n, gia: g ?? Number(P[i]?.price || 0), product_id: P[i]?.id });
        const don = (id, p, x) => { const tam = x.mon.reduce((a, m) => a + m.gia * m.n, 0); return { id, site: 'tk', ma: 'TK-2612-00000' + id, loai: 'le', trang_thai: 'cho', ten: '', cua_hang: '', email: '', nhan: 'giao', tinh: '', xa: '', dia_chi: '', thanh_toan: 'cod', hoa_don: null, ghi_chu: '', noi_bo: '', tam, giam: 0, phi: null, tong: tam, thieu_gia: x.mon.some(m => !m.gia), tin_shop: '', van_don: '', nhat_ky: [['cho', luc(p)]], phu_trach: null, order_id: null, created_at: luc(p), updated_at: luc(p), ...x }; };
        o = { sp, don: P.length < 3 ? [] : [don(1, 12, { sdt: '0900000011', mon: [mon(0, 1)] }), don(2, 95, { loai: 'si', cua_hang: 'Cửa hàng Mẫu Một', ten: 'Khách Mẫu', sdt: '0900000012', tinh: 'Tỉnh Cà Mau', xa: 'Phường Mẫu', dia_chi: 'Số 1 đường Mẫu', thanh_toan: 'no', mon: [mon(0, 5, 0), mon(2, 3, 0)] }), don(3, 1500, { ten: 'Khách Mẫu Hai', sdt: '0900000013', tinh: 'Tỉnh Đồng Tháp', dia_chi: 'Ấp Mẫu', phi: 25000, ghi_chu: 'Giao sau 17 giờ', mon: [mon(1, 2)] })],
          yc: [{ id: 1, site: 'tk', loai: 'goi_lai', sdt: '0900000014', ten: '', noi_dung: 'Khoan tường treo kệ', ma: '', xong: false, ket_qua: '', phu_trach: null, created_at: luc(40) }, { id: 2, site: 'tk', loai: 'dai_ly', sdt: '0900000015', ten: 'Cửa hàng Mẫu Hai', noi_dung: 'Khu vực Cà Mau', ma: '', xong: false, ket_qua: '', phu_trach: null, created_at: luc(300) }],
          cfg: { site: 'tk', che_do: 'thu', lien_he: {}, ngan_hang: {}, phi_giao: null, phi_vung: [], mien_phi_tu: null, si_toi_thieu: 0, giam_het: null, hien_het_hang: false } };
      }
      // Như trigger web_theo_don_ban: đơn bán đổi thì đơn web đổi theo
      o.don.forEach(d => {
        if (!d.order_id) return;
        const b = S.orders.find(x => x.id === d.order_id); if (!b) { if (D.isMgr()) d.order_id = null; return; }
        const v = { dang_giao: 'giao', hoan_tat: 'xong', huy: 'huy' }[b.status] || 'chot';
        if (v !== d.trang_thai) { d.trang_thai = v; d.nhat_ky.push([v, new Date().toISOString()]); }
        d.tong = Number(b.total); d.phi = Number(b.shipping_fee); d.giam = Number(b.discount);
      });
      Object.assign(W, o, { off: false }); demo.luu();
    },
    luu() { try { localStorage.setItem(KHO, JSON.stringify({ don: W.don, yc: W.yc, sp: W.sp, cfg: W.cfg })); } catch (_) { /* bỏ qua */ } },
    ghi(id, p) {
      const d = W.don.find(x => x.id === id);
      if (d.order_id && ['ten', 'dia_chi', 'gia', 'phi', 'giam', 'tin', 'nhan'].some(k => k in p)) throw new Error('Đơn này đã thành đơn bán, sửa ở đơn bán');
      const { gia, tin, ...r } = p;
      if ('phi' in r) r.phi = r.phi === '' ? null : Number(r.phi); if ('giam' in r) r.giam = Number(r.giam || 0); if ('phu_trach' in r) r.phu_trach ||= null;
      if (tin !== undefined) r.tin_shop = tin; Object.assign(d, r, { updated_at: new Date().toISOString() });
      if (gia) d.mon.forEach(m => { if (gia[m.ma] !== undefined && gia[m.ma] !== '') m.gia = Number(gia[m.ma]); });
      d.tam = d.mon.reduce((a, m) => a + m.gia * m.n, 0); d.thieu_gia = d.mon.some(m => !m.gia); if (d.giam > d.tam) throw new Error('Số tiền giảm lớn hơn tiền hàng'); d.tong = d.tam - d.giam + (d.phi || 0); demo.luu();
    },
    doi(id, t) {
      const d = W.don.find(x => x.id === id);
      if (t === 'bao_gia' && d.thieu_gia) throw new Error('Ghi đủ giá cho mọi món'); if (t === 'bao_gia' && d.phi == null) throw new Error('Ghi phí giao, không thu phí thì ghi 0');
      d.trang_thai = t; d.nhat_ky.push([t, new Date().toISOString()]); demo.luu();
    },
    async tao(id, khach) {
      const d = W.don.find(x => x.id === id);
      if (d.thieu_gia) throw new Error('Ghi đủ giá cho mọi món trước'); if (d.phi == null) throw new Error('Ghi phí giao, không thu phí thì ghi 0');
      if (!d.ten && !d.cua_hang) throw new Error('Ghi tên khách trước'); if (d.nhan === 'giao' && d.dia_chi.length < 4) throw new Error('Ghi nơi giao hàng trước');
      let k = S.customers.find(c => c.id === khach) || (khach ? null : khachCu(d)[0]);
      k ||= await D.Store.saveRow('customers', { name: tenKh(d), phone: d.sdt, address: noiNhan(d), province: d.tinh.replace(/^(Tỉnh|Thành phố) /, ''), source: 'Web Thành Khang', party_type: d.loai === 'si' ? 'ho_kinh_doanh' : 'ca_nhan' });
      const o = await D.Store.saveDoc('order', { order_date: D.today(), partner_id: k.id, partner_name: k.name, phone: d.sdt, address: d.nhan === 'lay' ? '' : noiNhan(d), shipping_fee: d.phi, discount: d.giam, salesperson_id: d.phu_trach || undefined, note: `Web Thành Khang ${d.ma}. ${TRA[d.thanh_toan]}${d.ghi_chu ? '. Khách dặn: ' + d.ghi_chu : ''}` },
        d.mon.map(m => ({ product_id: m.product_id, product_name: m.ten, unit: S.products.find(p => p.id === m.product_id)?.unit || '', qty: m.n, price: m.gia, discount: 0, price_rule: 'Đơn web ' + d.ma })));
      d.order_id = o.id; if (d.trang_thai !== 'chot') { d.trang_thai = 'chot'; d.nhat_ky.push(['chot', new Date().toISOString()]); } demo.luu(); return { order_id: o.id, code: o.code };
    }
  };
  const laThu = () => D.Store.mode === 'demo';
  const ghiDon = (id, p) => (laThu() ? demo.ghi(id, p) : rpc('web_ghi_don', { p_id: id, p }));
  const doiDon = async (id, t, p = {}) => { if (!laThu()) return rpc('web_doi_don', { p_id: id, p_trang_thai: t, p }); demo.ghi(id, p); demo.doi(id, t); };
  const taoDon = (id, khach) => (laThu() ? demo.tao(id, khach) : rpc('web_tao_don_ban', { p_id: id, p_khach: khach || null }));
  const xongYc = (id, xong, kq, ai) => { if (!laThu()) return rpc('web_xong_yeu_cau', { p_id: id, p_xong: xong, p_ket_qua: kq, p_phu_trach: ai || null }); Object.assign(W.yc.find(x => x.id === id), { xong, ket_qua: kq, ...(ai ? { phu_trach: ai } : {}) }); demo.luu(); };
  async function luuCfg(r) {
    if (laThu()) { if (r.che_do && r.che_do !== 'thu' && !(W.cfg.lien_he.ten && W.cfg.lien_he.dien_thoai && W.cfg.lien_he.dia_chi && W.cfg.lien_he.mst)) throw new Error('Điền đủ tên công ty, mã số thuế, điện thoại, địa chỉ rồi mới mở bán'); Object.assign(W.cfg, r); return demo.luu(); }
    const { data, error } = await D.Store.client.from('web_cau_hinh').update(r).eq('site', 'tk').select(); if (error) throw new Error(D.Store.viErr(error)); if (!data?.length) throw new Error('Chỉ Quản lý sửa được cài đặt trang web');
  }
  async function luuSp(ma, r) {
    const L = [].concat(ma); if (laThu()) { W.sp.forEach(x => { if (L.includes(x.ma)) Object.assign(x, r); }); return demo.luu(); }
    const { data, error } = await D.Store.client.from('web_san_pham').update({ ...r, updated_at: new Date().toISOString() }).eq('site', 'tk').in('ma', L).select('ma'); if (error) throw new Error(D.Store.viErr(error)); if (data?.length !== L.length) throw new Error('Chỉ Quản lý sửa được hàng trên web');
  }
  W.nap = async ep => { if (!ep && Date.now() - W.at < 15000) return; if (laThu()) demo.nap(); else await that(); W.at = Date.now(); };
  // Ghi xong thì tải lại và vẽ lại màn đang xem
  const lam = async (fn, ok) => { if (!(await D.attempt(fn, ok))) return false; D.formGuard = null; await D.attempt(() => W.nap(true)); D.route(); return true; };

  // ================= Khách và giá =================
  const khopSo = (c, s) => [c.phone, c.contact_phone, c.ship_phone].some(p => p && (sdt(p) === s || String(p).replace(/\D/g, '').includes(s)));
  const khachCu = x => S.customers.filter(c => khopSo(c, x.sdt)).sort((a, b) => a.id - b.id);
  // Giá gợi ý cho đại lý: theo nhóm khách (CK1), không thì theo bảng giá, không thì giá danh mục
  function giaGoiY(x, m, c) {
    const pid = m.product_id || W.sp.find(s => s.ma === m.ma)?.product_id, p = S.products.find(q => q.id === pid), g = Number(p?.price || 0); if (!g) return 0;
    if (c && Object.hasOwn(D.DEALER_CK, D.hangCk(c.cust_group))) return Math.round(g * (1 - D.DEALER_CK[D.hangCk(c.cust_group)][0] / 100));
    return (x.loai === 'si' && D.priceRule(c?.id, pid, m.n, D.today())?.net) || g;
  }
  const giaWeb = s => (s.cach_gia === 'rieng' ? Number(s.gia) : s.cach_gia === 'danh_muc' ? Number(S.products.find(p => p.id === s.product_id)?.price || 0) : 0);
  const giamCon = () => !!W.cfg?.giam_het && new Date(W.cfg.giam_het) > new Date();

  // ================= Khung chung =================
  const MUC = [['don-web', 'Đơn web', () => W.don.filter(chua).length], ['don-web/yeu-cau', 'Khách nhờ gọi', () => W.yc.filter(y => !y.xong).length], ['don-web/hang', 'Hàng trên web', null, 1], ['don-web/cai-dat', 'Cài đặt trang', null, 1]];
  const thanh = cur => `<div class="seg dw-seg" role="navigation" aria-label="Trang web">${MUC.filter(m => !m[3] || D.isMgr()).map(([h, t, n]) => { const c = n?.() || 0; return `<a href="#/${h}" aria-current="${h === cur ? 'page' : 'false'}">${t}${c ? `<b class="dw-n">${num(c)}</b>` : ''}</a>`; }).join('')}</div>`;
  const nhac = () => (!W.cfg || W.cfg.che_do === 'mo' ? '' : `<div class="banner dw-nhac"><span>${W.cfg.che_do === 'nghi' ? '<b>Trang đang tạm ngừng nhận đơn.</b> Khách vẫn xem được máy và tra đơn cũ.' : '<b>Trang chưa mở bán.</b> Đơn khách đặt lúc này chỉ là đơn thử trên máy của khách, chưa về đây.'}${D.isMgr() ? ' <a href="#/don-web/cai-dat">Mở cài đặt</a>' : ''}</span></div>`);
  const tat = v => { v.innerHTML = `<div class="page-head"><div><h1>Đơn web</h1></div></div><div class="card">${D.empty('Máy chủ chưa bật nhận đơn web', 'Báo Khang chạy tệp SQL số 38 rồi mở lại màn này.')}</div>`; };

  // ================= Danh sách đơn =================
  function dsDon(v) {
    D.nav = 'don-web';
    v.innerHTML = thanh('don-web') + nhac() + '<div class="page-head"><div><h1>Đơn web</h1><p class="sub">Đơn khách đặt trên trang Thành Khang. Gọi khách, ghi đủ nơi giao và giá rồi bấm Tạo đơn bán.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'don-web', title: 'Đơn web', rows: () => W.don, rowHref: x => '#/don-web/' + x.id, defaultFilters: ['chua'],
      defaultOrder: (a, b) => (chua(b) - chua(a)) || b.created_at.localeCompare(a.created_at),
      card: x => `<div class="kc"><div class="kc-h"><b>${esc(tenKh(x))}</b>${D.pill(tt(x).label, tt(x).c)}</div><div class="kc-p">${esc(x.mon.map(m => `${m.n} ${m.ten}`).join(', '))}</div><div class="kc-f"><span>${esc(tachSo(x.sdt))} · ${esc(gio(x.created_at))}</span><b>${x.thieu_gia ? 'Chưa có giá' : money(x.tong)}</b></div></div>`,
      columns: [
        { key: 'ma', label: 'Mã đơn', get: x => x.ma, render: x => `<b>${esc(x.ma)}</b>` }, { key: 'luc', label: 'Lúc đặt', get: x => x.created_at, fmt: gio },
        { key: 'kh', label: 'Khách', get: tenKh }, { key: 'sdt', label: 'Điện thoại', get: x => tachSo(x.sdt) }, { key: 'loai', label: 'Loại', get: x => (x.loai === 'si' ? 'Đại lý' : 'Mua lẻ') },
        { key: 'mon', label: 'Hàng', get: x => x.mon.map(m => `${m.n} ${m.ten}`).join(', '), cls: 'clip' }, { key: 'noi', label: 'Nơi nhận', get: noiNhan, cls: 'clip', optional: 'hide' },
        { key: 'tong', label: 'Tổng tiền', get: x => (x.thieu_gia ? 0 : Number(x.tong)), align: 'r', sum: true, render: x => (x.thieu_gia ? '<span class="muted">Chưa có giá</span>' : money(x.tong)) },
        { key: 'tt', label: 'Trạng thái', get: x => tt(x).label, render: x => D.pill(tt(x).label, tt(x).c) }, { key: 'ai', label: 'Phụ trách', get: x => (x.phu_trach ? D.nameOf(x.phu_trach) : '') }
      ],
      searchFields: [{ key: 'kh', label: 'Khách', get: x => [x.ten, x.cua_hang, x.sdt, tachSo(x.sdt)] }, { key: 'ma', label: 'Mã đơn', get: x => x.ma }, { key: 'mon', label: 'Hàng', get: x => x.mon.map(m => m.ten) }],
      filters: [{ key: 'chua', group: 'Việc', label: 'Cần xử lý', fn: chua }, ...Object.entries(TT).map(([k, t]) => ({ key: 'tt:' + k, group: 'Trạng thái', label: t.label, fn: x => x.trang_thai === k })),
        { key: 'le', group: 'Loại', label: 'Mua lẻ', fn: x => x.loai === 'le' }, { key: 'si', group: 'Loại', label: 'Đại lý', fn: x => x.loai === 'si' }, { key: 'toi', group: 'Phụ trách', label: 'Giao cho tôi', fn: x => x.phu_trach === S.me.id }, ...D.dateFilters(x => x.created_at.slice(0, 10))],
      groupBys: [{ key: 'tt', label: 'Trạng thái', get: x => tt(x).label }, { key: 'loai', label: 'Loại', get: x => (x.loai === 'si' ? 'Đại lý' : 'Mua lẻ') }, { key: 'ai', label: 'Phụ trách', get: x => (x.phu_trach ? D.nameOf(x.phu_trach) : 'Chưa giao') }]
    });
  }

  // ================= Một đơn =================
  const tinKhach = (x, b) => { const chao = `Chào ${x.ten || (x.cua_hang ? x.cua_hang : 'bạn')}, Thành Khang`; return `${chao} ${{ cho: 'đã nhận đơn và sẽ gọi xác nhận', bao_gia: `báo giá đơn tổng ${money(x.tong)}, đã gồm phí giao. Bạn mở trang đơn hàng bấm Đồng ý, hoặc nhắn lại đây`, chot: `đã chốt đơn tổng ${money(x.tong)}, đang chuẩn bị hàng`, giao: x.nhan === 'lay' ? 'đã để sẵn hàng, mời bạn tới lấy' : `đã gửi hàng${x.van_don ? `, mã vận đơn ${x.van_don}` : ''}`, xong: 'cảm ơn bạn đã nhận hàng. Máy có gì chưa ổn cứ nhắn lại', huy: 'đã huỷ đơn' }[x.trang_thai]}. Mã đơn ${x.ma}.${b ? `\nXem đơn: ${LINK}#/don` : ''}`; };
  function motDon(v, id) {
    const x = W.don.find(d => d.id === id); D.nav = 'don-web';
    if (!x) { v.innerHTML = thanh('don-web') + `<div class="card">${D.empty('Không thấy đơn này', 'Đơn đã giao cho người khác, hoặc bạn chưa được giao.')}</div>`; return; }
    const ban = x.order_id && S.orders.find(o => o.id === x.order_id), mo = !x.order_id && ['cho', 'bao_gia', 'chot'].includes(x.trang_thai), suaGia = mo && !(x.loai === 'si' && x.trang_thai === 'chot');
    const KH = khachCu(x), o = (n, l, val, a = '') => `<label class="field"><span>${l}</span><input name="${n}" value="${esc(val ?? '')}" ${a} ${mo ? '' : 'disabled'}></label>`;
    const chinh = x.order_id ? `<a class="btn primary" href="#/ban-hang/${x.order_id}">Mở đơn bán${ban ? ' ' + esc(ban.code) : ''}</a>`
      : x.loai === 'le' && mo || x.trang_thai === 'chot' ? '<button class="btn primary" data-v="tao">Tạo đơn bán</button>'
      : x.trang_thai === 'bao_gia' ? '<button class="btn primary" data-v="dong_y">Khách đã đồng ý</button><button class="btn" data-act-stay data-v="bao_gia">Gửi lại báo giá</button>'
      : mo ? '<button class="btn primary" data-v="bao_gia">Gửi báo giá</button>' : '';
    const viec = x.order_id ? (ban ? `Đơn bán ${esc(ban.code)}: ${esc(D.DOCS.order.STATUS[ban.status]?.label || '')}. Chốt, xuất kho, giao hàng làm ở đơn bán, khách tự thấy trạng thái mới.` : 'Đơn đã thành đơn bán.')
      : { cho: x.loai === 'si' ? 'Gọi cửa hàng nếu cần, ghi giá từng món và phí giao rồi bấm Gửi báo giá.' : 'Gọi khách hỏi tên, nơi giao, hẹn ngày. Ghi đủ rồi bấm Tạo đơn bán.', bao_gia: 'Đang chờ cửa hàng đồng ý trên web. Đồng ý qua điện thoại thì bấm Khách đã đồng ý.', chot: 'Giá đã chốt. Bấm Tạo đơn bán để giữ hàng và xuất kho.', huy: 'Đơn đã huỷ.' }[x.trang_thai] || '';
    v.innerHTML = thanh('') + `<form id="dw" novalidate><div class="page-head"><div><p class="dw-lui"><a href="#/don-web">Đơn web</a> <span>${esc(x.ma)}</span> ${D.pill(tt(x).label, tt(x).c)}</p><h1>${esc(tenKh(x))}</h1><p class="dw-phu">${x.loai === 'si' ? 'Đại lý' : 'Mua lẻ'}, đặt lúc ${esc(gio(x.created_at))}</p></div>
      <div class="acts"><a class="btn tint" href="tel:${esc(x.sdt)}">Gọi ${esc(tachSo(x.sdt))}</a><a class="btn" href="https://zalo.me/${esc(x.sdt)}" target="_blank" rel="noopener noreferrer">Zalo</a><button type="button" class="btn" data-v="chep">Chép tin báo khách</button></div></div>
      ${viec ? `<div class="banner dw-nhac"><span>${viec}</span></div>` : ''}
      <div class="dw-hai"><section class="card"><h2>Hàng đặt</h2><div class="dw-mon">${x.mon.map(m => { const c = KH[0], sp = W.sp.find(s => s.ma === m.ma), pid = m.product_id || sp?.product_id, p = S.products.find(q => q.id === pid), av = p && !D.isService(p) ? D.calc.avail(p.id) : null, g = m.gia || (suaGia ? giaGoiY(x, m, c) : 0);
        return `<div class="dw-d"><div><b>${esc(m.ten)}</b><small>${p ? `${esc(p.sku || '')}${av == null ? '' : ` · ${av >= m.n ? `kho còn ${num(av)}` : `<span class="dw-thieu">kho chỉ còn ${num(Math.max(0, av))}</span>`}`}` : '<span class="dw-thieu">Chưa nối với hàng trong kho</span>'}</small></div><span class="dw-sl">${num(m.n)} ×</span>${suaGia ? `<input class="money" inputmode="numeric" data-gia="${esc(m.ma)}" value="${g ? D.fmtMoneyInput(g) : ''}" placeholder="Giá" aria-label="Giá ${esc(m.ten)}">` : `<span class="dw-g">${money(m.gia)}</span>`}</div>`; }).join('')}</div>
        <div class="form-grid dw-phi">${suaGia ? `<label class="field"><span>Giảm cả đơn</span><input name="giam" class="money" inputmode="numeric" value="${x.giam ? D.fmtMoneyInput(x.giam) : ''}" placeholder="0"></label><label class="field"><span>Phí giao (không thu thì ghi 0)</span><input name="phi" class="money" inputmode="numeric" value="${x.phi == null ? '' : D.fmtMoneyInput(x.phi) || '0'}" placeholder="Chưa ghi"></label>` : ''}</div>
        <dl class="kv plain dw-tong"><dt>Tiền hàng</dt><dd id="t-tam"></dd>${suaGia ? '' : `<dt>Giảm</dt><dd>${money(x.giam)}</dd><dt>Phí giao</dt><dd>${x.phi == null ? 'Chưa ghi' : money(x.phi)}</dd>`}<dt><b>Tổng</b></dt><dd><b id="t-tong"></b></dd></dl>
        ${suaGia && x.loai === 'si' ? `<label class="field"><span>Lời nhắn kèm báo giá (khách thấy)</span><input name="tin" maxlength="200" value="${esc(x.tin_shop)}" placeholder="Vd: giao thứ Hai, giá giữ 7 ngày"></label>` : ''}</section>
      <section class="card"><h2>Khách và nơi giao</h2><div class="form-grid">${x.loai === 'si' ? o('cua_hang', 'Tên cửa hàng', x.cua_hang) : ''}${o('ten', x.loai === 'si' ? 'Người liên hệ' : 'Tên người nhận', x.ten)}
        <label class="field"><span>Cách nhận</span><select name="nhan" ${mo ? '' : 'disabled'}><option value="giao">Giao tận nơi</option><option value="lay" ${x.nhan === 'lay' ? 'selected' : ''}>Khách tới lấy</option></select></label>
        ${o('dia_chi', 'Số nhà, đường, ấp', x.dia_chi)}${o('xa', 'Phường, xã', x.xa)}${o('tinh', 'Tỉnh, thành', x.tinh, 'list="dw-tinh"')}<datalist id="dw-tinh">${D.TINH_MOI.map(t => `<option value="${esc(t)}">`).join('')}</datalist></div>
        ${mo ? `<label class="field dw-kh"><span>Lưu vào hồ sơ khách</span><select name="khach">${KH.map(c => `<option value="${c.id}">${esc(c.name)}${c.code ? ' · ' + esc(c.code) : ''}</option>`).join('')}<option value="moi">${KH.length ? 'Khách khác, chọn ở ô dưới' : 'Thêm khách mới theo tên và số này'}</option>${KH.length ? '' : '<option value="chon">Khách đã có trong app, chọn ở ô dưới</option>'}</select></label><div id="dw-chon" hidden><input name="kh_chon" aria-label="Chọn khách đã có"></div>${KH.length ? `<p class="small">Số này đã có trong hồ sơ khách.</p>` : ''}` : ''}
        <dl class="kv plain"><dt>Thanh toán</dt><dd>${TRA[x.thanh_toan]}</dd>${x.email ? `<dt>Email</dt><dd>${esc(x.email)}</dd>` : ''}${x.hoa_don ? `<dt>Hoá đơn</dt><dd>${esc([x.hoa_don.ten, 'MST ' + x.hoa_don.mst, x.hoa_don.dc].join(', '))}</dd>` : ''}${x.ghi_chu ? `<dt>Khách dặn</dt><dd>${esc(x.ghi_chu)}</dd>` : ''}</dl></section>
      <section class="card"><h2>Nội bộ</h2><div class="form-grid">${D.isMgr() ? `<label class="field"><span>Giao cho</span><select name="phu_trach"><option value="">Chưa giao</option>${S.profiles.filter(p => p.active || p.id === x.phu_trach).map(p => `<option value="${esc(p.id)}" ${p.id === x.phu_trach ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}<label class="field"><span>Mã vận đơn (khách thấy)</span><input name="van_don" maxlength="80" value="${esc(x.van_don)}"></label><label class="field wide"><span>Ghi chú nội bộ</span><textarea name="noi_bo" maxlength="600" placeholder="Vd: hẹn gọi lại 15 giờ">${esc(x.noi_bo)}</textarea></label></div></section>
      <section class="card"><h2>Diễn biến</h2><ul class="dw-dien">${x.nhat_ky.map(([t, l]) => `<li><b>${t === 'cho' && x.loai === 'si' ? 'Chờ báo giá' : TT[t]?.label || esc(t)}</b><span>${esc(gio(l))}</span></li>`).join('')}</ul></section></div>
      <div class="actbar dw-nut">${chinh}<button type="button" class="btn" data-act-stay data-v="luu">Lưu</button>${mo ? '<button type="button" class="btn danger" data-act-stay data-v="huy">Huỷ đơn</button>' : ''}</div></form>`;
    const f = $('#dw', v); f.onsubmit = e => e.preventDefault(); oTien(f);
    const tinh = () => { const tam = suaGia ? D.sum(x.mon, m => (D.parseMoney($(`[data-gia="${CSS.escape(m.ma)}"]`, f)?.value) || 0) * m.n) : Number(x.tam), thieu = suaGia && x.mon.some(m => !(D.parseMoney($(`[data-gia="${CSS.escape(m.ma)}"]`, f)?.value) > 0));
      $('#t-tam', f).textContent = money(tam); $('#t-tong', f).textContent = thieu ? 'Chưa đủ giá' : money(suaGia ? Math.max(0, tam - (D.parseMoney(f.giam.value) || 0)) + (D.parseMoney(f.phi.value) || 0) : x.tong); };
    tinh(); f.addEventListener('input', tinh);
    let chon = null; if (f.khach) { D.m2o(f.kh_chon, { ...D.REL.customers, items: () => S.customers, placeholder: 'Gõ tên, mã hoặc số điện thoại', onPick: c => { chon = c?.id || null; } }); f.khach.onchange = () => { $('#dw-chon', f).hidden = !(f.khach.value === 'chon' || (KH.length && f.khach.value === 'moi')); }; }
    const goi = () => { const p = { van_don: f.van_don.value.trim(), noi_bo: f.noi_bo.value.trim() }; if (f.phu_trach && f.phu_trach.value !== (x.phu_trach || '')) p.phu_trach = f.phu_trach.value;
      if (mo) { ['cua_hang', 'ten', 'nhan', 'dia_chi', 'xa', 'tinh'].forEach(k => { if (f[k]) p[k] = f[k].value.trim(); }); if (f.tin) p.tin = f.tin.value.trim(); }
      if (suaGia) { p.gia = Object.fromEntries($$('[data-gia]', f).map(i => [i.dataset.gia, soTien(i.value)])); p.giam = soTien(f.giam.value); p.phi = soTien(f.phi.value); } return p; };
    // Đang ghi dở mà rời màn thì app tự lưu, dữ liệu mới về nền không đè lên chữ đang gõ
    const goc = JSON.stringify(goi()); D.formGuard = { dirty: () => f.isConnected && JSON.stringify(goi()) !== goc, save: () => D.attempt(async () => { await ghiDon(id, goi()); await W.nap(true); }) };
    $$('[data-v]', f).forEach(b => { b.onclick = async e => {
      e.preventDefault(); const k = b.dataset.v;
      if (k === 'chep') { try { await navigator.clipboard.writeText(tinKhach(x, true)); D.toast('Đã chép tin. Dán vào Zalo gửi khách.', 'good'); } catch (_) { D.toast('Máy chưa cho chép tự động', 'bad'); } return; }
      if (k === 'huy' && !(await D.confirm('Huỷ đơn web này?', 'Khách tra đơn sẽ thấy đã huỷ. Không mở lại được.', 'Huỷ đơn'))) return;
      let khach = null; if (k === 'tao') { const c = f.khach.value; if (/^\d+$/.test(c)) khach = Number(c); else if (!$('#dw-chon', f).hidden) { if (!chon) return D.toast('Chọn khách đã có trong app', 'bad'); khach = chon; } }
      b.disabled = true;
      try {
        if (k === 'luu') return void await lam(() => ghiDon(id, goi()), 'Đã lưu');
        if (k === 'huy') return void await lam(() => doiDon(id, 'huy'), 'Đã huỷ đơn');
        if (k === 'bao_gia') return void await lam(() => doiDon(id, 'bao_gia', goi()), 'Đã gửi báo giá. Khách thấy trên trang đơn hàng.');
        if (k === 'dong_y') return void await lam(() => doiDon(id, 'chot', goi()), 'Đã chốt giá');
        const r = await D.attempt(async () => { await ghiDon(id, goi()); return taoDon(id, khach); }, 'Đã tạo đơn bán'); if (!r) return;
        D.formGuard = null; await D.attempt(async () => { await D.refresh(true); await W.nap(true); }); D.go('ban-hang/' + r.order_id);
      } finally { b.disabled = false; }
    }; });
  }

  // ================= Khách nhờ gọi =================
  function dsYc(v) {
    D.nav = 'don-web/yeu-cau';
    v.innerHTML = thanh('don-web/yeu-cau') + nhac() + '<div class="page-head"><div><h1>Khách nhờ gọi</h1><p class="sub">Khách để lại số điện thoại trên trang web. Bấm vào dòng để gọi và ghi kết quả.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'web-yc', title: 'Khách nhờ gọi', rows: () => W.yc, rowHref: y => '#/don-web/yeu-cau/' + y.id, defaultFilters: ['chua'], defaultOrder: (a, b) => b.created_at.localeCompare(a.created_at),
      card: y => `<div class="kc"><div class="kc-h"><b>${esc(tachSo(y.sdt))}</b>${y.xong ? D.pill('Đã gọi', 'var(--good)') : D.pill(YC[y.loai], 'var(--orange)')}</div><div class="kc-p">${esc([y.ten, y.noi_dung].filter(Boolean).join(': ') || 'Không ghi nội dung')}</div><div class="kc-f"><span>${esc(gio(y.created_at))}</span><span>${esc(y.ket_qua)}</span></div></div>`,
      columns: [{ key: 'luc', label: 'Lúc gửi', get: y => y.created_at, fmt: gio }, { key: 'sdt', label: 'Điện thoại', get: y => tachSo(y.sdt), render: y => `<b>${esc(tachSo(y.sdt))}</b>` }, { key: 'loai', label: 'Việc', get: y => YC[y.loai] }, { key: 'nd', label: 'Nội dung', get: y => [y.ten, y.noi_dung].filter(Boolean).join(': '), cls: 'clip' },
        { key: 'tt', label: 'Trạng thái', get: y => (y.xong ? 'Đã gọi' : 'Chưa gọi'), render: y => (y.xong ? D.pill('Đã gọi', 'var(--good)') : D.pill('Chưa gọi', 'var(--orange)')) }, { key: 'ai', label: 'Phụ trách', get: y => (y.phu_trach ? D.nameOf(y.phu_trach) : '') }, { key: 'kq', label: 'Kết quả', get: y => y.ket_qua, cls: 'clip' }],
      searchFields: [{ key: 'sdt', label: 'Điện thoại', get: y => [y.sdt, tachSo(y.sdt)] }, { key: 'nd', label: 'Nội dung', get: y => [y.ten, y.noi_dung, y.ket_qua] }],
      filters: [{ key: 'chua', group: 'Trạng thái', label: 'Chưa gọi', fn: y => !y.xong }, { key: 'roi', group: 'Trạng thái', label: 'Đã gọi', fn: y => y.xong }, ...Object.entries(YC).map(([k, t]) => ({ key: 'l:' + k, group: 'Việc', label: t, fn: y => y.loai === k }))],
      groupBys: [{ key: 'loai', label: 'Việc', get: y => YC[y.loai] }]
    });
  }
  function motYc(id) {
    const y = W.yc.find(z => z.id === id); if (!y) return D.go('don-web/yeu-cau');
    const kh = khachCu(y);
    const s = D.sheet({
      title: YC[y.loai], sub: `${esc(y.ten ? y.ten + ' · ' : '')}${esc(tachSo(y.sdt))} · gửi lúc ${esc(gio(y.created_at))}`, submit: y.xong ? 'Lưu' : 'Đã gọi xong',
      body: `<div class="form-grid">${y.noi_dung ? `<p class="wide dw-nd">${esc(y.noi_dung)}</p>` : ''}<div class="actbar wide"><a class="btn tint" href="tel:${esc(y.sdt)}">Gọi ${esc(tachSo(y.sdt))}</a><a class="btn" href="https://zalo.me/${esc(y.sdt)}" target="_blank" rel="noopener noreferrer">Zalo</a>${kh.length ? `<a class="btn" href="#/khach-hang/${kh[0].id}">Hồ sơ ${esc(kh[0].name)}</a>` : ''}${y.loai === 'bao_hanh' ? '<a class="btn" href="#/bao-hanh/moi">Lập phiếu bảo hành</a>' : ''}</div>
        ${D.isMgr() ? `<label class="field wide"><span>Giao cho</span><select name="ai"><option value="">Chưa giao</option>${S.profiles.filter(p => p.active).map(p => `<option value="${esc(p.id)}" ${p.id === y.phu_trach ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : ''}<label class="field wide"><span>Kết quả cuộc gọi</span><textarea name="kq" maxlength="600" placeholder="Vd: mua DX600, đã tạo đơn">${esc(y.ket_qua)}</textarea></label>${y.xong ? '<label class="check wide"><input type="checkbox" name="lai"> Mở lại, cần gọi tiếp</label>' : '<label class="check wide"><input type="checkbox" name="chi_luu"> Chỉ lưu, chưa gọi xong</label>'}</div>`,
      onSubmit: async f => { const xong = y.xong ? !f.lai.checked : !f.chi_luu.checked; if (!(await D.attempt(() => xongYc(id, xong, f.kq.value.trim(), f.ai?.value), xong ? 'Đã ghi kết quả' : 'Đã lưu'))) return false; await D.attempt(() => W.nap(true)); return true; }
    });
    // Đóng bảng thì về danh sách
    const ob = new MutationObserver(() => { if (!s.form.isConnected) { ob.disconnect(); if (location.hash === '#/don-web/yeu-cau/' + id) D.go('don-web/yeu-cau'); } }); ob.observe($('#modal'), { childList: true });
  }

  // ================= Hàng trên web =================
  function hang(v) {
    D.nav = 'don-web/hang'; if (!D.isMgr()) return D.go('don-web');
    const chuaNoi = W.sp.filter(s => s.ban && !s.product_id).length, chuaGia = W.sp.filter(s => s.ban && !giaWeb(s)).length;
    v.innerHTML = thanh('don-web/hang') + `<div class="page-head"><div><h1>Hàng trên web</h1><p class="sub">${num(W.sp.filter(s => s.ban).length)} món đang bán${chuaGia ? `, ${num(chuaGia)} món để shop báo giá` : ''}${chuaNoi ? `, ${num(chuaNoi)} món chưa nối với kho` : ''}. Khách chỉ thấy giá bán lẻ, đại lý luôn chờ báo giá.</p></div><div class="acts"><button class="btn" id="dm">Dùng giá danh mục cho tất cả</button></div></div><div id="lv"></div>`;
    $('#dm', v).onclick = async () => { const L = W.sp.filter(s => s.product_id && Number(S.products.find(p => p.id === s.product_id)?.price) > 0).map(s => s.ma); if (!L.length) return D.toast('Chưa món nào có giá trong danh mục', 'bad');
      if (await D.confirm('Dùng giá danh mục làm giá bán lẻ?', `${L.length} món sẽ hiện giá bán đang ghi trong danh mục sản phẩm cho mọi khách xem trang. Đổi giá trong danh mục thì web đổi theo.`, 'Dùng giá này', false)) await lam(() => luuSp(L, { cach_gia: 'danh_muc' }), `Đã áp cho ${L.length} món`); };
    D.listView($('#lv', v), {
      key: 'web-sp', title: 'Hàng trên web', rows: () => W.sp, rowHref: s => '#/don-web/hang/' + s.ma, defaultOrder: (a, b) => a.ten.localeCompare(b.ten, 'vi'),
      card: s => `<div class="kc"><div class="kc-h"><b>${esc(s.ten)}</b>${s.ban ? '' : D.pill('Đang ẩn', 'var(--gray)')}</div><div class="kc-f"><span>${CACH[s.cach_gia]}</span><b>${giaWeb(s) ? money(giaWeb(s)) : ''}${s.giam > 0 ? ` -${num(s.giam)}%` : ''}</b></div></div>`,
      columns: [{ key: 'ten', label: 'Món trên web', get: s => s.ten, render: s => `<b>${esc(s.ten)}</b>` }, { key: 'kho', label: 'Hàng trong kho', get: s => { const p = S.products.find(q => q.id === s.product_id); return p ? `${p.sku || ''} ${p.name}`.trim() : ''; }, cls: 'clip', render: s => { const p = S.products.find(q => q.id === s.product_id); return p ? esc(`${p.sku || ''} · ${p.name}`) : '<span class="dw-thieu">Chưa nối</span>'; } },
        { key: 'cach', label: 'Cách tính giá', get: s => CACH[s.cach_gia] }, { key: 'gia', label: 'Giá bán lẻ', get: giaWeb, align: 'r', render: s => (giaWeb(s) ? money(giaWeb(s)) : '<span class="muted">Shop báo giá</span>') }, { key: 'giam', label: 'Giảm %', get: s => Number(s.giam), align: 'r', render: s => (s.giam > 0 ? num(s.giam) + '%' : '') },
        { key: 'ton', label: 'Kho còn', get: s => (s.product_id ? D.calc.avail(s.product_id) : 0), align: 'r', fmt: num }, { key: 'ban', label: 'Hiện trên web', get: s => (s.ban ? 'Đang bán' : 'Đang ẩn') }],
      searchFields: [{ key: 'ten', label: 'Món', get: s => [s.ten, s.ma] }],
      filters: [{ key: 'cg', group: 'Giá', label: 'Chưa có giá', fn: s => !giaWeb(s) }, { key: 'cn', group: 'Kho', label: 'Chưa nối với kho', fn: s => !s.product_id }, { key: 'an', group: 'Hiện', label: 'Đang ẩn', fn: s => !s.ban }],
      groupBys: [{ key: 'cach', label: 'Cách tính giá', get: s => CACH[s.cach_gia] }]
    });
  }
  function motSp(ma) {
    const s = W.sp.find(x => x.ma === ma); if (!s) return D.go('don-web/hang'); let pid = s.product_id;
    const h = D.sheet({
      title: s.ten, sub: 'Giá và cách bán trên trang web',
      body: `<div class="form-grid"><label class="field wide"><span>Hàng trong kho LeanDMS</span><input name="kho"></label><label class="field"><span>Cách tính giá</span><select name="cach">${Object.entries(CACH).map(([k, t]) => `<option value="${k}" ${k === s.cach_gia ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="field"><span>Giá riêng cho web</span><input name="gia" class="money" inputmode="numeric" value="${s.gia > 0 ? D.fmtMoneyInput(s.gia) : ''}" placeholder="0"></label><label class="field"><span>Giảm % (theo đợt ở Cài đặt trang)</span><input name="giam" type="number" inputmode="numeric" min="0" max="70" value="${Number(s.giam) || ''}" placeholder="0"></label><label class="check wide"><input type="checkbox" name="ban" ${s.ban ? 'checked' : ''}> Bán trên web</label></div>`,
      onOpen: f => { oTien(f); D.m2o(f.kho, { items: () => S.products.filter(p => p.active !== false), label: p => p.name, sub: p => [p.sku, p.price > 0 ? money(p.price) : 'chưa có giá'].filter(Boolean).join(' · '), value: pid, placeholder: 'Gõ tên hoặc mã hàng', onPick: p => { pid = p?.id || null; } }); },
      onSubmit: async f => { const gia = D.parseMoney(f.gia.value) || 0, giam = Number(f.giam.value || 0); if (f.cach.value === 'rieng' && !gia) { D.toast('Ghi giá riêng cho web', 'bad'); return false; } if (!(giam >= 0 && giam <= 70)) { D.toast('Giảm từ 0 đến 70%', 'bad'); return false; }
        if (f.cach.value === 'danh_muc' && !(Number(S.products.find(p => p.id === pid)?.price) > 0)) { D.toast('Hàng này chưa có giá trong danh mục', 'bad'); return false; }
        if (!(await D.attempt(() => luuSp(ma, { product_id: pid, cach_gia: f.cach.value, gia, giam, ban: f.ban.checked }), 'Đã lưu'))) return false; await D.attempt(() => W.nap(true)); return true; }
    });
    const ob = new MutationObserver(() => { if (!h.form.isConnected) { ob.disconnect(); if (location.hash === '#/don-web/hang/' + ma) D.go('don-web/hang'); } }); ob.observe($('#modal'), { childList: true });
  }

  // ================= Cài đặt trang =================
  const tinhWeb = t => { const c = D.chuanTinh(t, '').province; return D.TINH_MOI.includes(c) ? (c === 'TP.HCM' ? 'Hồ Chí Minh' : c) : ''; };
  function caiDat(v) {
    D.nav = 'don-web/cai-dat'; if (!D.isMgr()) return D.go('don-web');
    const c = W.cfg; if (!c) return tat(v);
    const L = c.lien_he || {}, N = c.ngan_hang || {}, vung = (c.phi_vung || []).filter(x => x.tinh !== '*'), khac = (c.phi_vung || []).find(x => x.tinh === '*')?.phi;
    const o = (n, l, val, a = '') => `<label class="field"><span>${l}</span><input name="${n}" value="${esc(val ?? '')}" ${a}></label>`, dongV = (x = {}) => `<div class="dw-vung"><input data-ten placeholder="Tên vùng, vd Miền Tây" aria-label="Tên vùng" value="${esc(x.ten || '')}"><input data-tinh placeholder="Các tỉnh, cách nhau dấu phẩy" aria-label="Các tỉnh" value="${esc((x.tinh || []).join(', '))}"><input data-phi class="money" inputmode="numeric" placeholder="Phí" aria-label="Phí giao" value="${x.phi != null ? D.fmtMoneyInput(x.phi) || '0' : ''}"><button type="button" class="btn sm danger" data-bo aria-label="Bỏ vùng này">Bỏ</button></div>`;
    const du = L.ten && L.mst && L.dien_thoai && L.dia_chi, gia = W.sp.filter(s => s.ban && giaWeb(s)).length, ban = W.sp.filter(s => s.ban).length;
    const viec = [[!!du, 'Tên công ty, mã số thuế, điện thoại, địa chỉ'], [!!(N.ma && N.so_tk && N.chu_tk), 'Tài khoản ngân hàng để khách chuyển khoản'], [(c.phi_vung || []).length > 0 || c.phi_giao != null, 'Phí giao hàng (bỏ trống thì trang ghi "báo khi gọi")'], [gia > 0, `Giá bán lẻ: ${num(gia)} trên ${num(ban)} món đã có giá, món còn lại hiện "báo giá"`], [!W.sp.some(s => s.ban && !s.product_id), 'Mọi món đã nối với hàng trong kho']];
    v.innerHTML = thanh('don-web/cai-dat') + `<div class="page-head"><div><h1>Cài đặt trang</h1><p class="sub">Trang bán hàng Thành Khang. Lưu ở đây là trang đổi ngay lần khách mở kế tiếp. <a href="${LINK}" target="_blank" rel="noopener noreferrer">Xem trang</a></p></div></div>
      <section class="card dw-mo"><h2>Trạng thái trang</h2><div class="seg" role="group" aria-label="Trạng thái trang">${[['thu', 'Bản xem thử'], ['mo', 'Mở bán'], ['nghi', 'Tạm ngừng']].map(([k, t]) => `<button type="button" data-cd="${k}" aria-pressed="${k === c.che_do}">${t}</button>`).join('')}</div>
        <p class="small">${{ thu: 'Khách thấy số mẫu và chữ "Bản xem thử". Đơn chưa về LeanDMS.', mo: 'Đang bán thật. Đơn về màn Đơn web, Quản lý nhận thông báo.', nghi: 'Khách xem được máy và giá, tra được đơn cũ, chưa đặt được đơn mới.' }[c.che_do]}</p>
        <ul class="dw-viec">${viec.map(([x, t]) => `<li class="${x ? 'co' : ''}">${x ? D.icon('check') : '<i></i>'}<span>${t}</span></li>`).join('')}</ul></section>
      <form id="cd" novalidate><section class="card"><h2>Công ty (hiện trên trang)</h2><div class="form-grid">${o('ten', 'Tên công ty trên giấy phép', L.ten)}${o('mst', 'Mã số thuế', L.mst, 'inputmode="numeric"')}${o('dien_thoai', 'Điện thoại', L.dien_thoai, 'type="tel"')}${o('zalo', 'Zalo', L.zalo, 'type="tel"')}${o('email', 'Email', L.email, 'type="email"')}${o('gio_mo', 'Giờ mở cửa', L.gio_mo, 'placeholder="Vd: 7:30 đến 17:30, nghỉ Chủ nhật"')}<label class="field wide"><span>Địa chỉ, nơi nhận hàng</span><input name="dia_chi" value="${esc(L.dia_chi || '')}"></label></div></section>
      <section class="card"><h2>Tài khoản nhận tiền</h2><div class="form-grid">${o('nh_ma', 'Mã ngân hàng (vd VCB, ACB)', N.ma, 'autocapitalize="characters"')}${o('nh_so', 'Số tài khoản', N.so_tk, 'inputmode="numeric"')}${o('nh_chu', 'Chủ tài khoản (không dấu)', N.chu_tk, 'autocapitalize="characters"')}</div><p class="small">Khách chọn chuyển khoản sẽ thấy số này và mã QR đúng số tiền của đơn.</p></section>
      <section class="card"><h2>Giao hàng và đơn đại lý</h2><div id="vung">${vung.map(dongV).join('')}</div><button type="button" class="btn sm" id="them-v">Thêm vùng</button><div class="form-grid dw-phi">${o('khac', 'Phí các tỉnh còn lại', khac == null ? '' : D.fmtMoneyInput(khac) || '0', 'class="money" inputmode="numeric" placeholder="Báo khi gọi"')}${o('mien', 'Miễn phí giao cho đơn lẻ từ', c.mien_phi_tu ? D.fmtMoneyInput(c.mien_phi_tu) : '', 'class="money" inputmode="numeric" placeholder="Không miễn"')}${o('toi_thieu', 'Đơn đại lý ít nhất mấy cái', c.si_toi_thieu || '', 'type="number" min="0" max="9999" inputmode="numeric" placeholder="Không giới hạn"')}</div></section>
      <section class="card"><h2>Khuyến mãi và tồn kho</h2><div class="form-grid">${o('giam_het', 'Đợt giảm giá kết thúc lúc', c.giam_het ? new Date(new Date(c.giam_het) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '', 'type="datetime-local"')}<label class="check"><input type="checkbox" name="het" ${c.hien_het_hang ? 'checked' : ''}> Hiện "Hết hàng" khi kho hết</label></div><p class="small">${giamCon() ? `Đang giảm ${num(W.sp.filter(s => s.giam > 0).length)} món.` : 'Chưa có đợt giảm nào đang chạy.'} Mức giảm từng món ghi ở Hàng trên web. Chỉ bật "Hết hàng" khi tồn kho trong app đã đúng, khách không bao giờ thấy số tồn.</p></section>
      <div class="actbar dw-nut"><button class="btn primary">Lưu cài đặt</button></div></form>`;
    const f = $('#cd', v), VG = $('#vung', f); oTien(f); $('#them-v', f).onclick = () => { VG.insertAdjacentHTML('beforeend', dongV()); oTien(VG.lastElementChild); $('.dw-vung:last-child input', VG).focus(); }; VG.onclick = e => { if (e.target.closest('[data-bo]')) e.target.closest('.dw-vung').remove(); };
    $$('[data-cd]', v).forEach(b => { b.onclick = async () => { const k = b.dataset.cd; if (k === c.che_do) return;
      if (k === 'mo' && !(await D.confirm('Mở bán thật trên web?', `Khách nào có link cũng đặt được đơn thật. ${gia ? num(gia) + ' món đang hiện giá.' : 'Chưa món nào có giá, khách sẽ thấy "Shop báo giá".'}`, 'Mở bán', false))) return;
      if (k === 'thu' && !(await D.confirm('Đưa trang về bản xem thử?', 'Khách sẽ thấy lại số mẫu và không gửi được đơn thật. Muốn nghỉ bán vài hôm thì chọn Tạm ngừng.', 'Về bản xem thử'))) return;
      await lam(() => luuCfg({ che_do: k }), k === 'mo' ? 'Trang đã mở bán' : k === 'nghi' ? 'Trang đã tạm ngừng nhận đơn' : 'Trang về bản xem thử'); }; });
    const chup = () => JSON.stringify($$('input,select', f).map(i => (i.type === 'checkbox' ? i.checked : i.value))), goc = chup();
    D.formGuard = { dirty: () => f.isConnected && chup() !== goc, save: async () => { D.toast('Cài đặt trang chưa lưu. Bấm Lưu cài đặt rồi hãy rời màn.', 'bad'); return false; } };
    f.onsubmit = async e => {
      e.preventDefault(); const g = n => f[n].value.trim(), V = [];
      for (const d of $$('.dw-vung', f)) { const ten = $('[data-ten]', d).value.trim(), T = $('[data-tinh]', d).value.split(/[,;\n]/).map(t => t.trim()).filter(Boolean), phi = soTien($('[data-phi]', d).value); if (!ten && !T.length && phi === '') continue;
        const sai = T.find(t => !tinhWeb(t)); if (sai) return D.toast(`Không nhận ra tỉnh "${sai}"`, 'bad'); if (!T.length || phi === '') return D.toast(`Vùng "${ten || 'chưa đặt tên'}" cần ghi tỉnh và phí`, 'bad'); V.push({ ten: ten || T.join(', '), tinh: [...new Set(T.map(tinhWeb))], phi: Number(phi) }); }
      if (soTien(f.khac.value) !== '') V.push({ ten: 'Các tỉnh còn lại', tinh: '*', phi: Number(soTien(f.khac.value)) });
      if (g('dien_thoai') && !/^0\d{9,10}$/.test(sdt(g('dien_thoai')))) return D.toast('Điện thoại công ty chưa đúng', 'bad'); if (g('mst') && !/^(\d{10}(-?\d{3})?|\d{12})$/.test(g('mst'))) return D.toast('Mã số thuế có 10, 12 hoặc 13 số', 'bad');
      await lam(() => luuCfg({ lien_he: { ten: g('ten'), mst: g('mst'), dien_thoai: g('dien_thoai'), zalo: g('zalo'), email: g('email'), dia_chi: g('dia_chi'), gio_mo: g('gio_mo') }, ngan_hang: { ma: g('nh_ma').toUpperCase(), so_tk: g('nh_so').replace(/\s/g, ''), chu_tk: g('nh_chu').toUpperCase() }, phi_vung: V, phi_giao: null, mien_phi_tu: Number(soTien(f.mien.value)) || null, si_toi_thieu: Math.max(0, Math.min(9999, parseInt(g('toi_thieu'), 10) || 0)), giam_het: g('giam_het') ? new Date(g('giam_het')).toISOString() : null, hien_het_hang: f.het.checked }), 'Đã lưu cài đặt trang');
    };
  }

  // ================= Đường dẫn =================
  D.MODELS.web_don = { label: 'Đơn web', href: 'don-web/' }; D.MODELS.web_yeu_cau = { label: 'Khách web', href: 'don-web/yeu-cau/' };
  D.routes['don-web'] = async (v, p) => {
    await W.nap(); if (W.off) return tat(v);
    if (p[0] === 'yeu-cau') { dsYc(v); if (p[1]) motYc(Number(p[1])); return; }
    if (p[0] === 'hang') { hang(v); if (p[1] && D.isMgr()) motSp(p[1]); return; }
    if (p[0] === 'cai-dat') return caiDat(v);
    if (/^\d+$/.test(p[0] || '')) { if (!W.don.some(d => d.id === Number(p[0]))) await W.nap(true); return motDon(v, Number(p[0])); }
    dsDon(v);
  };
  // Đang mở danh sách thì mỗi phút xem có đơn mới không, có mới vẽ lại
  setInterval(async () => {
    if (document.hidden || !/^#\/don-web(\/yeu-cau)?$/.test(location.hash) || $('#modal')?.innerHTML.trim() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    const dau = () => JSON.stringify([W.don.map(d => d.updated_at), W.yc.map(y => y.updated_at || y.xong)]), cu = dau(), so = W.don.length + W.yc.length;
    try { await W.nap(true); } catch (_) { return; }
    if (dau() === cu) return; if (W.don.length + W.yc.length > so) D.toast('Có khách mới từ trang web', 'good'); D.route();
  }, 60000);
})();
