// LeanDMS: lớp ONTOLOGY + bộ HIỂU CÂU HỎI tiếng Việt của Trợ lý (bản 9.4). Thuần: không DOM, không gọi mạng.
// 1. ONTO: thực thể nghiệp vụ (khách, sản phẩm, đơn, phiếu...), số đo, cách nhóm, trạng thái, từ người dùng hay gọi, quan hệ.
// 2. Chuẩn hoá câu: bỏ dấu, viết tắt / teencode (ko, dc, bn, sp, kh, t10...), sửa lỗi gõ sai 1 ký tự.
// 3. Thời gian: hôm qua, tuần trước, tháng 10, quý 3/2026, 15 ngày qua, từ 1/11 đến 15/11, năm ngoái...
// 4. Nhận thực thể từ dữ liệu đang tải: tỉnh, thương hiệu, nhóm hàng, sản phẩm, màn hình.
// 5. understand(): dựng khung nghĩa (đo gì, theo gì, lọc gì, kỳ nào, so sánh, top mấy) rồi chọn kỹ năng; hiểu câu hỏi nối tiếp.
// js/tro-ly.js dùng file này trước; chỉ khi chưa chắc mới hỏi Gemini (câu đã che tên khách, tên nhân viên).
(() => {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;
  const norm = s => String(s ?? '').normalize('NFC').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dmy = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  const rxEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ================= 1. ONTOLOGY =================
  // tu: từ người dùng hay gọi (đã bỏ dấu). bang: bảng trong D.S. man: màn hình. che: tiền tố mã che khi gửi AI. qh: quan hệ với thực thể khác.
  const ONTO = {
    thuc_the: {
      khach: { ten: 'Khách hàng', bang: 'customers', man: 'khach-hang', che: 'K', tu: ['khach hang', 'khach', 'dai ly', 'cua hang', 'tiem'],
        qh: { don_ban: 'mua', cong_no: 'còn nợ', phieu_thu: 'trả tiền', tinh: 'ở', nhan_vien: 'do nhân viên phụ trách', vieng_tham: 'được viếng thăm', bao_hanh: 'gửi bảo hành' } },
      nhan_vien: { ten: 'Nhân viên bán hàng', bang: 'profiles', che: 'NV', tu: ['nhan vien', 'sale', 'sales', 'nguoi ban', 'ai ban', 'anh em', 'nhan su'],
        qh: { don_ban: 'lập và bán', khach: 'phụ trách', chi_tieu: 'được giao', hoa_hong: 'hưởng', vieng_tham: 'đi' } },
      san_pham: { ten: 'Sản phẩm', bang: 'products', man: 'san-pham', tu: ['san pham', 'mat hang', 'hang hoa', 'ma hang', 'mon hang', 'model'],
        qh: { thuong_hieu: 'thuộc', nhom_sp: 'thuộc', ton_kho: 'có', don_ban: 'nằm trong dòng hàng của' } },
      thuong_hieu: { ten: 'Thương hiệu', bang: 'brands', man: 'san-pham/brand', tu: ['thuong hieu', 'nhan hieu', 'brand', 'hang san xuat'], qh: { san_pham: 'gồm' } },
      nhom_sp: { ten: 'Nhóm hàng', bang: 'product_categories', man: 'san-pham/danh-muc', tu: ['nhom hang', 'nhom san pham', 'loai hang', 'danh muc', 'nganh hang', 'dong hang'], qh: { san_pham: 'gồm' } },
      tinh: { ten: 'Tỉnh / thành', tu: ['tinh thanh', 'tinh', 'thanh pho', 'khu vuc', 'vung', 'dia ban'], qh: { khach: 'có' } },
      don_ban: { ten: 'Đơn bán', bang: 'orders', man: 'ban-hang', tu: ['don hang', 'don ban', 'don dat', 'don', 'bao gia'],
        qh: { khach: 'của', nhan_vien: 'do ... bán', san_pham: 'gồm', phieu_xuat: 'sinh ra', phieu_thu: 'được trả bằng', hoa_don: 'được xuất' },
        trang_thai: { moi: ['bao gia', 'chua chot', 'dang bao gia', 'don nhap'], da_xac_nhan: ['da chot', 'da xac nhan', 'cho xuat kho', 'moi chot'], dang_giao: ['da xuat kho', 'dang giao', 'dang di giao'], hoan_tat: ['da giao', 'hoan tat', 'giao xong', 'da xong'], huy: ['bi huy', 'da huy', 'huy'] } },
      phieu_xuat: { ten: 'Phiếu xuất kho', bang: 'pickings', man: 'kho/phieu-xuat', tu: ['phieu xuat', 'cho xuat', 'can xuat', 'chua xuat', 'chua giao', 'can giao', 'cho giao', 'soan hang', 'dong hang di', 'giao hang'], qh: { don_ban: 'giao cho', hoa_don: 'làm căn cứ xuất' } },
      phieu_thu: { ten: 'Phiếu thu', bang: 'payments', man: 'cong-no/phieu?loai=thu', tu: ['phieu thu'], qh: { khach: 'thu của', don_ban: 'trừ vào' } },
      hoa_don: { ten: 'Hoá đơn điện tử', bang: 'invoices', man: 'hoa-don', tu: ['hoa don', 'xuat hd', 'hddt', 'hoa don do', 'vat'], qh: { phieu_xuat: 'xuất theo' } },
      ton_kho: { ten: 'Tồn kho', bang: 'moves', man: 'kho/ton-kho', tu: ['ton kho', 'ton', 'con hang', 'het hang', 'sap het', 'trong kho', 'hang con', 'co hang', 'co san', 'san hang', 'hang ton', 'can nhap', 'duoi muc', 'chay hang'], qh: { san_pham: 'của' } },
      gia: { ten: 'Giá bán', bang: 'products', man: 'ban-hang/bang-gia', tu: ['gia ban', 'gia niem yet', 'gia bao nhieu', 'bao nhieu tien', 'bang gia', 'gia'], qh: { san_pham: 'của' } },
      viec: { ten: 'Việc cần làm', bang: 'activities', man: 'viec', tu: ['viec can lam', 'cong viec', 'viec', 'nhac viec', 'nhac', 'lich hen', 'lich goi', 'lich lam viec', 'lich hom nay', 'can lam', 'goi khach', 'nhiem vu', 'todo'], qh: { nhan_vien: 'giao cho' } },
      vieng_tham: { ten: 'Viếng thăm (check-in)', bang: 'sales_visits', man: 'vieng-tham', tu: ['vieng tham', 'check in', 'checkin', 'ghe tham', 'di tuyen', 'tham khach', 'di thi truong'], qh: { khach: 'tại', nhan_vien: 'của' } },
      hoa_hong: { ten: 'Hoa hồng', bang: 'commissions', man: 'hoa-hong', tu: ['hoa hong', 'tien hoa hong', 'hue hong', 'commission'], qh: { don_ban: 'tính trên', nhan_vien: 'trả cho' } },
      chi_tieu: { ten: 'Chỉ tiêu doanh số', bang: 'sales_targets', man: 'luong-thuong/kpi', tu: ['chi tieu', 'target', 'muc tieu', 'dat bao nhieu phan tram', 'dat duoc bao nhieu phan tram', 'tien do', 'dat kpi', 'kpi'], qh: { nhan_vien: 'giao cho' } },
      bao_hanh: { ten: 'Phiếu bảo hành', bang: 'warranty_claims', man: 'bao-hanh', tu: ['bao hanh', 'sua chua'], qh: { khach: 'của', san_pham: 'cho' } },
      ncc: { ten: 'Nhà cung cấp', bang: 'suppliers', man: 'nha-cung-cap', tu: ['nha cung cap', 'ben ban'], qh: { don_mua: 'bán cho mình' } },
      don_mua: { ten: 'Đơn mua', bang: 'purchases', man: 'mua-hang', tu: ['don mua', 'mua hang', 'nhap hang', 'dat hang nha cung cap'], qh: { ncc: 'đặt của' } }
    },
    // Số đo: câu hỏi "đo gì"
    do: {
      doanh_so: { ten: 'Doanh số', tu: ['doanh so', 'doanh thu', 'ban duoc', 'ban ra duoc', 'tien hang', 'tong ban'] },
      so_don: { ten: 'Số đơn', tu: ['bao nhieu don', 'so don', 'may don', 'so luong don'] },
      so_luong: { ten: 'Số lượng bán', tu: ['so luong', 'bao nhieu cai', 'bao nhieu bo', 'bao nhieu chiec', 'bao nhieu thung', 'may cai', 'may bo', 'may chiec'] },
      cong_no: { ten: 'Công nợ', tu: ['cong no', 'con no', 'dang no', 'no', 'phai thu', 'chua tra', 'chua thanh toan', 'thieu tien', 'con thieu', 'no dong', 'no xau', 'no qua han', 'qua han'] },
      thu_tien: { ten: 'Tiền đã thu', tu: ['da thu', 'thu duoc', 'thu tien', 'tien ve', 'thu ve', 'da tra', 'tra tien', 'da thanh toan', 'thu no', 'thu hoi'] }
    },
    // Nhóm theo: câu hỏi "theo gì" (cụm từ gọi thẳng cách nhóm)
    theo: {
      khach: ['khach nao', 'khach hang nao', 'dai ly nao', 'ai mua', 'nhung ai', 'ban cho ai', 'theo khach', 'tung khach', 'top khach', 'cac khach'],
      san_pham: ['mua gi', 'mua nhung gi', 'lay gi', 'lay nhung gi', 'hay mua', 'thuong mua', 'hang nao', 'mat hang nao', 'san pham nao', 'theo san pham', 'tung san pham', 'top san pham', 'ban gi', 'mon nao'],
      nhan_vien: ['nhan vien nao', 'ai ban', 'theo nhan vien', 'tung nhan vien', 'tung nguoi', 'moi nguoi', 'theo sale', 'sale nao'],
      tinh: ['tinh nao', 'tinh thanh nao', 'theo tinh', 'tung tinh', 'cac tinh', 'moi tinh', 'top tinh', 'nhung tinh', 'khu vuc nao', 'theo khu vuc', 'vung nao', 'theo vung', 'o dau mua'],
      thuong_hieu: ['thuong hieu nao', 'theo thuong hieu', 'tung thuong hieu', 'hang nao ban', 'nhan hieu nao', 'theo brand'],
      nhom_sp: ['nhom hang nao', 'theo nhom hang', 'tung nhom hang', 'theo nhom', 'loai hang nao', 'theo danh muc', 'theo loai'],
      thang: ['tung thang', 'theo thang', 'moi thang', 'cac thang', 'hang thang', 'thang nao'],
      ngay: ['tung ngay', 'theo ngay', 'moi ngay', 'cac ngay', 'hang ngay', 'ngay nao']
    },
    // Vòng đời khách (D.LIFE)
    vong_doi: {
      lau: ['lau roi chua mua', 'lau chua mua', 'lau khong mua', 'lau roi khong mua', 'khong mua nua', 'ngung mua', 'chua quay lai', 'lau khong lay hang', 'lau roi khong lay', 'lau chua lay hang', 'bo quen', 'chua mua lai'],
      moi: ['khach moi', 'khach hang moi', 'moi mua lan dau'], tiem_nang: ['tiem nang', 'chua mua lan nao', 'chua co don nao'],
      nguy_co: ['nguy co', 'sap mat', 'co nguy co'], ngu_dong: ['ngu dong'], mat: ['mat giao dich', 'mat khach', 'khach da mat']
    },
    // Dạng câu hỏi
    y: {
      sup: ['nhieu nhat', 'cao nhat', 'lon nhat', 'gioi nhat', 'tot nhat', 'manh nhat', 'dung dau', 'xep hang', 'bang xep hang', 'top', 'vip', 'nhat'],
      asc: ['it nhat', 'thap nhat', 'kem nhat', 'yeu nhat', 'te nhat', 'cham nhat', 'dung bet'],
      which: ['nao', 'ai', 'nhung ai', 'gi', 'nhung gi'],
      group: ['theo', 'tung', 'chia theo', 'phan theo', 'nhom theo'],
      list: ['danh sach', 'liet ke', 'ke ra', 'nhung', 'cac'],
      cmp: ['so voi', 'so sanh', 'tang hay giam', 'tang giam', 'tang truong', 'hon hay kem', 'chenh lech', 'cung ky', 'tang bao nhieu', 'giam bao nhieu', 'tang khong', 'giam khong'],
      ban_chay: ['ban chay', 'chay nhat', 'ban nhieu', 'hot nhat', 'dat khach nhat', 'chay hang nhat'],
      cua_toi: ['cua toi', 'cua minh', 'cua em', 'cua anh', 'cua tui', 'cua chi', 'toi ban', 'em ban', 'minh ban'],
      tong_quan: ['tinh hinh', 'tom tat', 'tong quan', 'bao cao nhanh', 'the nao roi', 'co gi moi', 'can chu y', 'diem tin', 'co gi can lam'],
      huong_dan: ['lam sao', 'lam the nao', 'lam nhu the nao', 'cach', 'huong dan', 'bam nut nao', 'bam vao dau', 'chi cach', 'quy trinh', 'cac buoc', 'thao tac'],
      mo_man: ['mo', 'vao', 'di toi', 'di den', 'chuyen toi', 'chuyen den', 'man hinh', 'trang', 'bao cao'],
      chao: ['xin chao', 'chao', 'hi', 'hello', 'alo', 'cam on', 'thank', 'thanks', 'tks'],
      gioi_thieu: ['lam duoc gi', 'lam duoc nhung gi', 'giup duoc gi', 'giup duoc nhung gi', 'biet lam gi', 'ban la ai', 'hoi duoc gi', 'hoi duoc nhung gi', 'chuc nang', 'co the lam gi', 'co the lam duoc gi', 'lam gi duoc', 'hoi gi duoc'],
      phai_tra: ['phai tra', 'no nha cung cap', 'minh no', 'cong ty no', 'tra nha cung cap'],
      chua: ['chua', 'con', 'nao', 'cho']
    },
    // Viết tắt, teencode (sau khi bỏ dấu)
    viet_tat: { ko: 'khong', k: 'khong', hok: 'khong', khg: 'khong', hem: 'khong', dc: 'duoc', bn: 'bao nhieu', bnh: 'bao nhieu', nhiu: 'nhieu', bnhiu: 'bao nhieu',
      sp: 'san pham', kh: 'khach hang', nv: 'nhan vien', ds: 'doanh so', dt: 'doanh thu', cn: 'cong no', hd: 'hoa don', sl: 'so luong', px: 'phieu xuat', pt: 'phieu thu', bg: 'bao gia',
      ncc: 'nha cung cap', ctv: 'cong tac vien', hnay: 'hom nay', hqua: 'hom qua', j: 'gi', z: 'vay', vs: 'voi', ntn: 'nhu the nao', r: 'roi', hh: 'hoa hong', cty: 'cong ty', tp: 'thanh pho',
      thg: 'thang', sdt: 'so dien thoai', dchi: 'dia chi' },
    // Tên gọi khác của tỉnh / thành
    tinh_khac: [['Hồ Chí Minh', 'ho chi minh', 'tp ho chi minh', 'hcm', 'tp.hcm', 'tphcm', 'sai gon', 'sg'], ['Hà Nội', 'ha noi', 'hn'], ['Bà Rịa - Vũng Tàu', 'ba ria - vung tau', 'ba ria vung tau', 'vung tau', 'brvt'], ['Huế', 'hue', 'thua thien hue']]
  };

  // ---------- Từ điển khái niệm dựng từ ontology ----------
  const LEX = {};
  const addLex = (k, a) => { LEX[k] = (LEX[k] || []).concat(a); };
  Object.entries(ONTO.thuc_the).forEach(([k, v]) => addLex('o_' + k, v.tu));
  Object.entries(ONTO.do).forEach(([k, v]) => addLex('m_' + k, v.tu));
  Object.entries(ONTO.theo).forEach(([k, v]) => addLex('d_' + k, v));
  Object.entries(ONTO.vong_doi).forEach(([k, v]) => addLex('v_' + k, v));
  Object.entries(ONTO.thuc_the.don_ban.trang_thai).forEach(([k, v]) => addLex('s_' + k, v));
  Object.entries(ONTO.y).forEach(([k, v]) => addLex(k, v));
  const RX = {};
  for (const k in LEX) RX[k] = new RegExp('(^| )(' + LEX[k].slice().sort((a, b) => b.length - a.length).map(rxEsc).join('|') + ')(?= |$)', 'g');
  // Mọi cụm đã biết, dài trước: dùng khi tính phần dư (để "hoa don" không bị "don" ăn mất nửa)
  const RX_ALL = new RegExp('(^| )(' + [...new Set(Object.values(LEX).flat())].sort((a, b) => b.length - a.length).map(rxEsc).join('|') + ')(?= |$)', 'g');
  const has = (k, t) => { RX[k].lastIndex = 0; return RX[k].test(t); };
  const VOCAB = new Set(Object.values(LEX).flat().join(' ').split(' ').filter(w => w.length >= 4));
  // Từ đệm: không mang nghĩa nghiệp vụ, bỏ khi tìm tên sản phẩm và khi chấm độ chắc
  const STOP = new Set(('a ah oi nhe nha nhi ha ho di voi giup gium cho toi minh em anh chi ban tui la thi ma cua co khong chua da dang se duoc bi roi the vay sao gi nao ai dau bao nhieu con het va hay hoac nhung cac moi tung theo trong ngoai tren duoi o tai ve den tu luc khi nay do kia ay xem coi kiem tra tim hoi biet muon can xin vui long hien bay gio luon ngay lai them nua qua lam rat cai chiec bo thung hop cuon met tong cong tat ca toan so luong tien vnd dong nhat hon kem bang ra vao len xuong mot hai ba thang nam quy tuan hang ben nguoi ta mua lay duoi muc gium nhe dum voi nao thoi day nhi ne ak uh u oke ok mk t ad shop oi co ay chu thay trieu phieu xuat dat phan tram don ky truoc sau khac than nhau ty nghin ngan vay thi nhu nay kia cung').split(' '));

  const GENERIC = new Set(['may', 'bo', 'hang', 'cai', 'loai', 'con']);   // từ chung chung, đứng một mình không phải tên sản phẩm

  // ================= 2. Chuẩn hoá câu =================
  // Khoảng cách sửa (Damerau) = 1: thay, thêm, bớt 1 ký tự hoặc đảo 2 ký tự liền nhau
  function near1(a, b) {
    if (a === b) return false;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  // Trả { t: câu để dò khái niệm (đã mở viết tắt, sửa lỗi gõ), goc: câu gốc đã bỏ dấu }
  function chuan(q, known) {
    const goc = norm(q).replace(/%/g, ' phan tram ').replace(/[?!,;:"'()\[\]{}…]+/g, ' ').replace(/(\D)\.+(?=\s|$)/g, '$1 ').replace(/\s+/g, ' ').trim();
    const out = goc.split(' ').map(w => {
      let m;
      if ((m = w.match(/^t(\d{1,2})$/)) && +m[1] >= 1 && +m[1] <= 12) return 'thang ' + +m[1];
      if ((m = w.match(/^q([1-4])$/))) return 'quy ' + m[1];
      if (Object.prototype.hasOwnProperty.call(ONTO.viet_tat, w)) return ONTO.viet_tat[w];
      if (w.length >= 4 && /^[a-z]+$/.test(w) && !VOCAB.has(w) && !STOP.has(w) && !(known && known.has(w))) {
        const c = [...VOCAB].filter(v => v.length >= 5 && near1(w, v));
        if (c.length === 1) return c[0];
      }
      return w;
    });
    return { t: out.join(' '), goc };
  }

  // ================= 3. Thời gian =================
  const lastDay = (y, m) => new Date(y, m + 1, 0).getDate();
  function parseTime(t, now = new Date()) {
    const Y = now.getFullYear(), M = now.getMonth(), D0 = now.getDate();
    const day = (y, m, d) => ymd(new Date(y, m, d));
    const today = day(Y, M, D0);
    const yr = s => { const y = +s; return y < 100 ? y + 2000 : y; };
    const R = (tu, den, nhan, loai, src, ky) => ({ tu, den, nhan, loai, src: [].concat(src), ...(ky ? { ky } : {}) });
    const yMod = () => { const m = t.match(/nam ngoai|nam truoc|nam roi|nam vua roi/); if (m) return [Y - 1, m[0]]; const n = t.match(/nam nay/); return n ? [Y, n[0]] : [null, null]; };
    let m;
    // từ d/m[/y] đến d/m[/y]
    if ((m = t.match(/(?:tu )?(?:ngay )?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))? ?(?:den|toi|-) ?(?:het )?(?:ngay )?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/))) {
      const y2 = m[6] ? yr(m[6]) : Y, y1 = m[3] ? yr(m[3]) : y2;
      const a = day(y1, m[2] - 1, +m[1]), b = day(y2, m[5] - 1, +m[4]);
      return R(a, b, `từ ${dmy(a)} đến ${dmy(b)}`, 'khoang', m[0]);
    }
    // từ tháng a đến tháng b [năm y]
    if ((m = t.match(/(?:tu )?thang (\d{1,2}) (?:den|toi|-) (?:het )?thang (\d{1,2})(?:(?: nam |[\/\-])(\d{4}))?/)) && +m[1] <= 12 && +m[2] <= 12) {
      const [ym, ys] = yMod(); const y = m[3] ? +m[3] : ym || Y;
      return R(day(y, m[1] - 1, 1), day(y, m[2] - 1, lastDay(y, m[2] - 1)), `từ tháng ${+m[1]} đến tháng ${+m[2]}/${y}`, 'khoang', [m[0], ys].filter(Boolean));
    }
    // 1 ngày cụ thể: "ngày 5/12", "5/12/2026"
    if ((m = t.match(/(?:ngay |hom )(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?(?= |$)/) || t.match(/(?:^| )(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?= |$)/)) && +m[2] <= 12 && +m[1] <= 31) {
      const a = day(m[3] ? yr(m[3]) : Y, m[2] - 1, +m[1]);
      return R(a, a, `ngày ${dmy(a)}`, 'ngay', m[0].trim());
    }
    if ((m = t.match(/(?:ngay )?hom nay|bua nay|trong ngay/))) return R(today, today, 'hôm nay', 'ngay', m[0], 'hom_nay');
    if ((m = t.match(/(?:ngay )?hom qua|bua qua/))) { const a = day(Y, M, D0 - 1); return R(a, a, 'hôm qua', 'ngay', m[0], 'hom_qua'); }
    if ((m = t.match(/hom kia/))) { const a = day(Y, M, D0 - 2); return R(a, a, 'hôm kia', 'ngay', m[0]); }
    // N ngày / tuần / tháng / năm qua
    if ((m = t.match(/(?:trong )?(?:vong )?(\d{1,3}) (ngay|tuan|thang|nam) (?:qua|gan day|gan nhat|vua qua|vua roi|tro lai day|tro lai)/) || t.match(/(?:^| )(?:trong )?(\d{1,3}) (ngay)(?= |$)/))) {
      const n = Math.max(+m[1], 1), u = m[2];
      const a = u === 'ngay' ? day(Y, M, D0 - n + 1) : u === 'tuan' ? day(Y, M, D0 - 7 * n + 1) : u === 'thang' ? day(Y, M - n, D0 + 1) : day(Y - n, M, D0 + 1);
      const ky = u === 'ngay' && n === 7 ? '7_ngay' : u === 'ngay' && n === 30 ? '30_ngay' : null;
      return R(a, today, `${n} ${{ ngay: 'ngày', tuan: 'tuần', thang: 'tháng', nam: 'năm' }[u]} qua`, 'khoang', m[0].trim(), ky);
    }
    const dow = (now.getDay() + 6) % 7;   // thứ Hai = 0
    if ((m = t.match(/tuan nay/))) return R(day(Y, M, D0 - dow), today, 'tuần này', 'tuan', m[0], 'tuan_nay');
    if ((m = t.match(/tuan truoc|tuan roi|tuan vua roi/))) return R(day(Y, M, D0 - dow - 7), day(Y, M, D0 - dow - 1), 'tuần trước', 'tuan', m[0], 'tuan_truoc');
    if ((m = t.match(/tuan qua|tuan vua qua|7 ngay/))) return R(day(Y, M, D0 - 6), today, '7 ngày qua', 'khoang', m[0], '7_ngay');
    if ((m = t.match(/nua dau nam|6 thang dau nam|sau thang dau nam/))) { const [ym, ys] = yMod(); const y = ym || Y; return R(day(y, 0, 1), day(y, 5, 30), `6 tháng đầu năm ${y}`, 'khoang', [m[0], ys].filter(Boolean)); }
    if ((m = t.match(/nua cuoi nam|6 thang cuoi nam|sau thang cuoi nam/))) { const [ym, ys] = yMod(); const y = ym || Y; return R(day(y, 6, 1), day(y, 11, 31), `6 tháng cuối năm ${y}`, 'khoang', [m[0], ys].filter(Boolean)); }
    if ((m = t.match(/thang nay|dau thang (?:den|toi) (?:nay|gio)/))) return R(day(Y, M, 1), today, 'tháng này', 'thang', m[0], 'thang_nay');
    if ((m = t.match(/thang truoc|thang roi|thang vua roi|thang vua qua|thang qua/))) return R(day(Y, M - 1, 1), day(Y, M, 0), 'tháng trước', 'thang', m[0], 'thang_truoc');
    // tháng N [năm Y]
    if ((m = t.match(/thang (\d{1,2}|gieng|chap)(?:(?: nam |[\/\-])(\d{4}))?(?= |$)/)) && (isNaN(m[1]) || (+m[1] >= 1 && +m[1] <= 12))) {
      const mo = m[1] === 'gieng' ? 0 : m[1] === 'chap' ? 11 : +m[1] - 1;
      const [ym, ys] = m[2] ? [null, null] : yMod();
      const y = m[2] ? +m[2] : ym || (mo > M ? Y - 1 : Y);
      const cur = y === Y && mo === M;
      return R(day(y, mo, 1), cur ? today : day(y, mo, lastDay(y, mo)), `tháng ${mo + 1}/${y}`, 'thang', [m[0], ys].filter(Boolean), cur ? 'thang_nay' : null);
    }
    const q0 = M - (M % 3);
    if ((m = t.match(/quy nay/))) return R(day(Y, q0, 1), today, 'quý này', 'quy', m[0], 'quy_nay');
    if ((m = t.match(/quy truoc|quy roi|quy vua roi|quy vua qua/))) return R(day(Y, q0 - 3, 1), day(Y, q0, 0), 'quý trước', 'quy', m[0], 'quy_truoc');
    if ((m = t.match(/quy (iv|iii|ii|i|[1-4])(?:(?: nam |[\/\-])(\d{4}))?(?= |$)/))) {
      const q = { i: 1, ii: 2, iii: 3, iv: 4 }[m[1]] || +m[1];
      const [ym, ys] = m[2] ? [null, null] : yMod();
      const y = m[2] ? +m[2] : ym || ((q - 1) * 3 > M ? Y - 1 : Y);
      const cur = y === Y && (q - 1) * 3 === q0;
      return R(day(y, (q - 1) * 3, 1), cur ? today : day(y, q * 3, 0), `quý ${q}/${y}`, 'quy', [m[0], ys].filter(Boolean), cur ? 'quy_nay' : null);
    }
    if ((m = t.match(/nam nay|ca nam|tu dau nam|dau nam (?:den|toi) (?:nay|gio)/))) return R(day(Y, 0, 1), today, 'năm nay', 'nam', m[0], 'nam_nay');
    if ((m = t.match(/nam ngoai|nam truoc|nam roi|nam vua roi/))) return R(day(Y - 1, 0, 1), day(Y - 1, 11, 31), `năm ${Y - 1}`, 'nam', m[0], 'nam_truoc');
    if ((m = t.match(/nam (20\d{2})(?= |$)/))) { const y = +m[1]; return y === Y ? R(day(Y, 0, 1), today, 'năm nay', 'nam', m[0], 'nam_nay') : R(day(y, 0, 1), day(y, 11, 31), `năm ${y}`, 'nam', m[0]); }
    if ((m = t.match(/tu truoc (?:den|toi) (?:nay|gio)|tu truoc|xua nay|tat ca thoi gian|toan thoi gian|tu dau den (?:gio|nay)|moi thoi gian/))) return R('0000-01-01', '9999-12-31', 'từ trước tới nay', 'tat_ca', m[0], 'tat_ca');
    if ((m = t.match(/gan day|dao nay|thoi gian qua|moi day|vua qua/))) return R(day(Y, M, D0 - 29), today, '30 ngày qua', 'khoang', m[0], '30_ngay');
    return null;
  }
  // Kỳ liền trước để so sánh (hoặc cùng kỳ năm trước)
  function prevRange(r, mode) {
    const P = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const a = P(r.tu), b = P(r.den);
    const shiftM = (d, n, end) => { const y = d.getFullYear(), m = d.getMonth() + n; const ld = new Date(y, m + 1, 0).getDate(); return new Date(y, m, end ? ld : Math.min(d.getDate(), ld)); };
    const isEnd = d => d.getDate() === lastDay(d.getFullYear(), d.getMonth());
    let pa, pb, nhan;
    if (mode === 'nam') { pa = shiftM(a, -12); pb = shiftM(b, -12, isEnd(b)); nhan = 'cùng kỳ năm trước'; }
    else if (r.loai === 'thang') { pa = shiftM(a, -1); pb = shiftM(b, -1, isEnd(b)); nhan = isEnd(b) ? 'tháng liền trước' : 'cùng kỳ tháng trước'; }
    else if (r.loai === 'quy') { pa = shiftM(a, -3); pb = shiftM(b, -3, isEnd(b)); nhan = isEnd(b) ? 'quý liền trước' : 'cùng kỳ quý trước'; }
    else if (r.loai === 'nam') { pa = shiftM(a, -12); pb = shiftM(b, -12, isEnd(b)); nhan = isEnd(b) && b.getMonth() === 11 ? 'năm liền trước' : 'cùng kỳ năm trước'; }
    else if (r.loai === 'tuan') { pa = new Date(a.getFullYear(), a.getMonth(), a.getDate() - 7); pb = new Date(b.getFullYear(), b.getMonth(), b.getDate() - 7); nhan = 'cùng kỳ tuần trước'; }
    else { const n = Math.round((b - a) / 864e5) + 1; pa = new Date(a.getFullYear(), a.getMonth(), a.getDate() - n); pb = new Date(b.getFullYear(), b.getMonth(), b.getDate() - n); nhan = n === 1 ? 'ngày liền trước' : `${n} ngày liền trước`; }
    return { tu: ymd(pa), den: ymd(pb), nhan };
  }

  // ================= 4. Chỉ mục thực thể từ dữ liệu đang tải =================
  // d: window.DMS (hoặc đối tượng giả trong kiểm thử). Chỉ đọc tên tỉnh, thương hiệu, nhóm hàng, sản phẩm, menu.
  function buildIndex(d) {
    const S = (d && d.S) || {};
    const uniq = a => [...new Map(a.filter(x => x && x.k.length >= 2).map(x => [x.k, x])).values()].sort((x, y) => y.k.length - x.k.length);
    const tinh = uniq([].concat(...(S.customers || []).map(c => [c.province, c.province_old].filter(Boolean).map(v => ({ k: norm(v).replace(/^(tinh|thanh pho|tp\.?)\s+/, ''), v })))));
    // Tên gọi khác (sài gòn, hcm...): trỏ về đúng cách ghi tỉnh đang có trong dữ liệu khách
    ONTO.tinh_khac.forEach(([ten, ...ks]) => { const co = tinh.find(x => ks.includes(x.k)); const v = co ? co.v : ten; ks.forEach(k => { if (!tinh.some(x => x.k === k)) tinh.push({ k, v }); }); });
    tinh.sort((x, y) => y.k.length - x.k.length);
    const brand = uniq((S.brands || []).map(b => ({ k: norm(b.name), v: b.name })));
    const nhom = uniq((S.product_categories || []).map(c => ({ k: norm(c.name), v: c.name })).filter(x => x.k.length >= 4));
    const prod = (S.products || []).filter(p => p.active !== false).map(p => norm([p.name, p.sku, d.brandOf?.(p)?.name, d.categLabel?.(p.id), d.categLabel?.(p.id, false)].filter(Boolean).join(' ')));
    const known = new Set(prod.join(' ').split(/[^a-z0-9]+/).concat(brand.map(b => b.k), (S.customers || []).flatMap(c => norm(c.name).split(/[^a-z0-9]+/))));
    const man = [];
    try {
      (d.MODULES?.() || []).forEach(md => (md.menu || []).forEach(it => {
        const push = (x, path) => { if (x.h) man.push({ k: norm(x.t), t: x.t, h: x.h, path: path.concat(x.t).join(' › ') }); };
        if (it.ch) it.ch.forEach(c => push(c, [md.t, it.t])); else push(it, [md.t]);
      }));
    } catch (_) { /* bỏ qua */ }
    return { tinh, brand, nhom, prod, known, man };
  }
  const findIn = (list, t) => { for (const x of list) { const i = (' ' + t + ' ').indexOf(' ' + x.k + ' '); if (i >= 0) return x; } return null; };
  // Tìm cụm từ khoá sản phẩm dài nhất mà có sản phẩm thật chứa đủ các từ đó
  function prodKw(words, ix) {
    const ws = words.filter(w => w.length >= 2 || /\d/.test(w));
    if (!ws.length) return null;
    if (!ix) return { kw: ws.join(' '), used: ws };
    const ok = a => a.length && ix.prod.some(h => a.every(w => h.includes(w)));
    let cur = ws.slice();
    while (cur.length && !ok(cur)) {
      const i = cur.findIndex((_, j) => ok(cur.filter((__, k) => k !== j)));
      if (i >= 0) { cur.splice(i, 1); break; }
      // bỏ từ không có trong bất kỳ sản phẩm nào trước, không có thì bỏ từ cuối
      const j = cur.findIndex(w => !ix.prod.some(h => h.includes(w)));
      cur.splice(j >= 0 ? j : cur.length - 1, 1);
    }
    if (!cur.length || !ok(cur) || cur.every(w => /^\d+$/.test(w))) return null;
    const code = cur.some(w => /\d/.test(w) && /[a-z]/.test(w)) || (cur.length >= 2 && cur.some(w => /^\d{2,}$/.test(w))), bo = ws.length - cur.length;
    // 1 từ chung chung (vd "may") hoặc phần bỏ đi nhiều hơn phần giữ lại: không coi là tên sản phẩm
    if (cur.every(w => GENERIC.has(w)) || (!code && (cur.length <= bo || (cur.length === 1 && cur[0].length < 4 && bo > 0)))) return null;
    return { kw: cur.join(' '), used: cur };
  }
  // Màn hình khớp nhất với cụm từ
  function findScreen(words, ix) {
    if (!ix || !ix.man.length || !words.length) return null;
    let best = null;
    ix.man.forEach(s => {
      const tw = s.k.split(' ');
      const hit = tw.filter(w => words.includes(w)).length;
      const score = hit / tw.length + hit / words.length;
      if (hit && (hit === tw.length || hit >= 2) && (!best || score > best.score)) best = { ...s, score };
    });
    return best && best.score >= 1.2 ? best : null;
  }

  // ================= 5. Hiểu câu hỏi =================
  const DATA_SKILLS = ['doanh_so', 'top_khach', 'ban_chay', 'cong_no', 'thu_tien', 'thong_ke', 'ton_kho', 'gia_sp', 'ds_don', 'khach', 'vong_doi', 'hoa_hong', 'chi_tieu', 'vieng_tham'];
  const TK_FROM = { doanh_so: { do: 'doanh_so' }, top_khach: { do: 'doanh_so', theo: 'khach' }, ban_chay: { do: 'so_luong', theo: 'san_pham' }, cong_no: { do: 'cong_no', theo: 'khach' }, thu_tien: { do: 'thu_tien' } };

  // q: câu đã che (K1, NV1...). o: { ctx, ix (chỉ mục), prev (ý câu trước), now }
  function understand(q, o = {}) {
    const ix = o.ix || null, prev = o.prev || null, ctx = o.ctx || 'ban_hang';
    const { t: t0, goc } = chuan(q, ix && ix.known);
    let t = t0;
    const it = {};            // ý định
    const eat = [];           // cụm đã hiểu, bỏ khỏi phần dư
    const kTok = String(q).match(/\bK\d{1,4}\b/), nvTok = String(q).match(/\bNV\d{1,3}\b/);
    if (kTok) it.khach = kTok[0];
    if (nvTok) it.nhan_vien = nvTok[0];
    if (/(^| )(cua toi|cua minh|cua em|cua tui|toi ban|em ban|minh ban|toi dat|em dat)( |$)/.test(t)) it.cua_toi = true;
    const done = (y, extra, chac = true) => fin({ ...it, ...extra, y }, chac);
    const fin = (r, chac) => {
      Object.keys(r).forEach(k => r[k] === undefined && delete r[k]);
      const d2 = du().filter(w => !GENERIC.has(w));
      r.meta = { chac: !!chac && r.y !== 'khong_ro' && d2.length === 0, du: d2, ...(r.meta || {}) };
      return r;
    };
    // Phần dư: từ chưa được hiểu
    const du = keepNum => {
      let r = ' ' + t + ' ';
      eat.forEach(s => { r = r.split(' ' + s + ' ').join(' | '); });
      r = r.replace(RX_ALL, ' |').replace(RX_ALL, ' |');
      return r.replace(/\b(k|nv)\d{1,4}\b/g, ' ').split(/[\s|]+/).filter(w => w && !STOP.has(w) && (keepNum ? !/^\d$/.test(w) : !/^\d+([.,\/\-]\d+)*$/.test(w)));
    };

    // Mã chứng từ
    let m;
    if ((m = goc.match(/\bdh\s?0*(\d{1,8})\b/))) return fin({ y: 'tra_don', ma_don: 'DH' + m[1].padStart(5, '0') }, true);
    if ((m = goc.match(/\bpx\s?0*(\d{1,8})\b/))) return fin({ y: 'tra_phieu', ma_phieu: 'PX' + m[1].padStart(5, '0') }, true);

    // Tuổi nợ / số ngày chưa mua: "nợ trên 60 ngày", "hơn 90 ngày chưa mua"
    if ((m = t.match(/(?:tren|qua han|qua|hon|ngoai) (\d{1,3}) ngay/))) { it.so_ngay = +m[1]; eat.push(m[0]); t = t.replace(m[0], ' ').replace(/\s+/g, ' ').trim(); }
    // So sánh: tách vế sau "so với"
    t = t.replace(/tinh hinh/g, 'tong quan');
    let cmpPart = '';
    const cmpOn = has('cmp', t);
    if ((m = t.match(/^(.*?) ?so voi (.+)$/)) || (/so sanh/.test(t) && (m = t.match(/^(.+) voi (.+)$/)))) { cmpPart = m[2]; t = m[1] + ' so voi'; }
    // Thời gian
    const tm = parseTime(t, o.now);
    if (tm) { Object.assign(it, { tu: tm.tu, den: tm.den, nhan_ky: tm.nhan, loai_ky: tm.loai }); if (tm.ky) it.ky = tm.ky; tm.src.forEach(s => eat.push(s)); }
    if (cmpOn) {
      const c2 = cmpPart && parseTime(cmpPart, o.now);
      if (/cung ky nam|nam ngoai|nam truoc/.test(cmpPart) && tm && tm.loai !== 'nam') it.so_sanh = 'nam';
      else if (c2 && tm) it.so_sanh = { thang_nay: 'thang_truoc', quy_nay: 'quy_truoc', nam_nay: 'nam_truoc', tuan_nay: 'tuan_truoc', hom_nay: 'hom_qua' }[tm.ky] === c2.ky && c2.ky ? 'truoc' : { tu: c2.tu, den: c2.den, nhan: c2.nhan };
      else if (c2 && !tm) it.so_sanh = ['thang_truoc', 'quy_truoc', 'nam_truoc', 'tuan_truoc', 'hom_qua'].includes(c2.ky) ? 'truoc' : { tu: c2.tu, den: c2.den, nhan: c2.nhan };   // "so với tháng 10": kỳ chính giữ mặc định hoặc theo câu trước
      else it.so_sanh = 'truoc';
    }
    // Top N
    if ((m = t.match(/top (\d{1,2})/) || t.match(/(?:^| )(\d{1,2}) (?:khach|san pham|mat hang|nhan vien|tinh|don|thuong hieu|mon)/))) { it.gioi_han = Math.min(+m[1], 50); eat.push(m[0].trim()); }

    // Thực thể từ dữ liệu
    const eTinh = ix && findIn(ix.tinh, t), eBrand = ix && findIn(ix.brand, t), eNhom = ix && !eBrand && findIn(ix.nhom, t);
    if (eTinh) { it.tinh = eTinh.v; eat.push(eTinh.k); }
    if (eBrand) eat.push(eBrand.k);
    if (eNhom) eat.push(eNhom.k);

    const f = k => has(k, t);
    const F = { sup: f('sup'), asc: f('asc'), which: f('which'), group: f('group'), list: f('list') };
    if (F.asc) it.sap_xep = 'tang';
    const cue = F.sup || F.asc || F.which || F.group || F.list;
    // Nhóm theo
    const dimOf = () => {
      for (const k of ['tinh', 'nhan_vien', 'thuong_hieu', 'nhom_sp', 'thang', 'ngay', 'san_pham', 'khach']) {
        if (k === 'tinh' && eTinh) continue;
        if (k === 'nhan_vien' && it.nhan_vien) continue;
        if (k === 'khach' && it.khach && !f('d_khach')) continue;
        if (f('d_' + k)) return k;
        if (LEX['o_' + k] && f('o_' + k) && cue && k !== 'khach' && k !== 'tinh' && !(k === 'san_pham' && kwOf())) return k;
        if (k === 'khach' && f('o_khach') && (F.sup || F.asc || F.which || F.group)) return k;
      }
      return '';
    };
    // Từ khoá sản phẩm (thương hiệu, nhóm hàng, hoặc cụm từ có sản phẩm thật khớp)
    let kwMemo;
    const kwOf = () => {
      if (kwMemo !== undefined) return kwMemo;
      if (eBrand) return (kwMemo = eBrand.v);
      if (eNhom) return (kwMemo = eNhom.v);
      const r = ix ? prodKw(du(true), ix) : null;
      if (r) { r.used.forEach(w => eat.push(w)); return (kwMemo = r.kw); }
      return (kwMemo = '');
    };
    const kwLoose = () => kwOf() || (ix ? '' : du().join(' '));   // chưa có dữ liệu (kiểm thử): lấy phần dư làm từ khoá

    // "khách này", "bên đó", "sản phẩm này": lấy lại khách / sản phẩm của câu trước
    if (prev) {
      if (!it.khach && prev.khach && (m = t.match(/(khach hang|khach|ben|dai ly|shop|cua hang|anh|chi) (nay|do|ay)|(^| )ho(?= |$)/))) { it.khach = prev.khach; eat.push(m[0].trim()); }
      if (!eBrand && !eNhom && prev.tu_khoa && (m = t.match(/(san pham|mat hang|ma hang|ma|cai|loai|mon) (nay|do|ay)/))) { kwMemo = prev.tu_khoa; eat.push(m[0]); }
    }
    // Mở màn hình: có động từ "mở", "vào", "đi tới" đứng đầu câu
    if (ix && /^(mo|vao|di toi|di den|chuyen toi|chuyen den|chuyen sang) /.test(t)) { const s = findScreen(t.split(' ').filter(w => !STOP.has(w)), ix); if (s) return done('mo_man', { man: s.h, ten_man: s.path }); }

    // ----- Câu nối tiếp: "còn tháng trước?", "thế Bosch thì sao", "theo tỉnh", "top 20" -----
    const skillWords = ['m_doanh_so', 'm_so_don', 'm_cong_no', 'm_thu_tien', 'o_ton_kho', 'o_gia', 'o_phieu_xuat', 'o_hoa_don', 'o_viec', 'o_vieng_tham', 'o_hoa_hong', 'o_chi_tieu', 'o_bao_hanh', 'o_don_ban', 'huong_dan', 'tong_quan', 'gioi_thieu', 'ban_chay', 'phai_tra', 'v_lau', 'v_moi', 'v_tiem_nang', 'v_nguy_co', 'v_ngu_dong', 'v_mat'];
    const duY = /(^| )(ban|mua|lay|tieu thu)( |$)/.test(t) || /bao nhieu/.test(t);
    const noi = /^(con|the|vay|roi|ua)( |$)/.test(t) || /thi sao$/.test(t);
    if (prev && DATA_SKILLS.includes(prev.y) && !skillWords.some(f) && !/(^| )con( .*)? khong( |$)/.test(t) && (!duY || noi)) {
      const dim = dimOf(), kw = kwOf();
      const ov = {};
      if (tm) Object.assign(ov, { tu: it.tu, den: it.den, nhan_ky: it.nhan_ky, loai_ky: it.loai_ky, ky: it.ky });
      if (it.khach) ov.khach = it.khach;
      if (it.nhan_vien) ov.nhan_vien = it.nhan_vien;
      if (it.tinh) ov.tinh = it.tinh;
      if (kw) ov.tu_khoa = kw;
      if (dim) ov.theo = dim;
      if (it.gioi_han) ov.gioi_han = it.gioi_han;
      if (it.so_sanh) ov.so_sanh = it.so_sanh;
      if (it.sap_xep) ov.sap_xep = it.sap_xep;
      if ((m = t.match(/chi tiet hon|chi tiet|xem them|them nua|day du|xem het|tat ca/))) { ov.gioi_han = 50; eat.push(m[0]); }
      if (Object.keys(ov).length && du().length <= 1) {
        const r = { ...prev, ...ov }; delete r.meta; delete r.ctx;
        if (tm && !tm.ky) delete r.ky;
        // đổi sang thống kê khi câu trước là kỹ năng đơn giản mà câu này thêm cách nhóm hoặc điều kiện lọc
        if (TK_FROM[r.y] && (ov.theo || ov.tu_khoa || ov.tinh || ov.nhan_vien || (ov.khach && r.y !== 'cong_no' && r.y !== 'thu_tien'))) { const b = TK_FROM[r.y]; r.do = b.do; r.theo = ov.theo || b.theo || 'khong'; r.y = 'thong_ke'; }
        if (r.y === 'gia_sp' || r.y === 'ton_kho') { if (!ov.tu_khoa && !kw) return fin({ ...it, y: 'khong_ro' }, false); }
        r.meta = { noi_tiep: true };
        return fin(r, true);
      }
    }

    // ----- Chọn kỹ năng -----
    const nWords = t.split(' ').length;
    if (f('gioi_thieu')) return done('gioi_thieu', {});
    const domain = ['m_doanh_so', 'm_cong_no', 'm_thu_tien', 'o_ton_kho', 'o_don_ban', 'o_khach', 'o_viec', 'o_hoa_don', 'o_phieu_xuat'].some(f);
    if (f('chao') && !domain && nWords <= 6 && !it.khach) return done('chao', {});
    if (f('huong_dan') && !/gia cach/.test(t)) return done('huong_dan', {}, false);
    if (f('o_bao_hanh')) return done('bao_hanh', { tu_khoa: kwOf() || undefined });
    if (f('o_hoa_hong')) return done('hoa_hong', {});
    if (f('o_chi_tieu') && !f('m_cong_no')) return done('chi_tieu', {});
    if (f('o_vieng_tham')) return done('vieng_tham', {});
    if (f('phai_tra') || (f('o_ncc') && f('m_cong_no'))) return done('phai_tra', {});
    for (const k of ['lau', 'moi', 'tiem_nang', 'nguy_co', 'ngu_dong', 'mat']) if (f('v_' + k) && (k !== 'nguy_co' || f('o_khach'))) return done('vong_doi', { loai: k });
    if (it.so_ngay && /chua mua|khong mua|chua lay|khong lay/.test(t)) return done('vong_doi', { loai: 'lau' });
    if (f('o_hoa_don')) return done('chua_hoa_don', {}, f('chua'));
    if (f('o_phieu_xuat') || (ctx === 'kho' && /don (dang )?cho|don chua/.test(t))) return done('cho_xuat', {});
    if (f('tong_quan') && !['m_doanh_so', 'm_cong_no', 'm_thu_tien', 'o_ton_kho', 'o_don_ban'].some(f)) return done('tong_quan', {});

    const dom = f('m_thu_tien') ? 'thu_tien' : f('m_cong_no') ? 'cong_no' : f('m_so_don') ? 'so_don' : f('m_doanh_so') ? 'doanh_so' : f('m_so_luong') && !f('o_ton_kho') && !/(^| )con( |$)/.test(t) ? 'so_luong' : '';
    const stockQ = f('o_ton_kho') || ((/(^| )con( .*)? (khong|bao nhieu|may)( |$)/.test(t) || /(^| )(con|co) .+ khong$/.test(t)) && !['o_don_ban', 'o_viec', 'o_khach', 'o_hoa_don'].some(f));
    const theo = dimOf();
    const sold = /(^| )(ban|mua|lay|tieu thu)( |$)/.test(t);
    const lim = it.gioi_han || (F.sup || F.asc ? (/nhung|cac|top|xep hang/.test(t) ? undefined : 1) : undefined);

    if (dom === 'cong_no') {
      if (theo === 'tinh' || theo === 'nhan_vien' || it.tinh || it.nhan_vien) return done('thong_ke', { do: 'cong_no', theo: theo === 'tinh' || theo === 'nhan_vien' ? theo : 'khach', gioi_han: lim });
      return done('cong_no', {});
    }
    if (dom === 'thu_tien') {
      if (theo || it.tinh || it.nhan_vien) return done('thong_ke', { do: 'thu_tien', theo: ['khach', 'tinh', 'nhan_vien', 'thang', 'ngay'].includes(theo) ? theo : 'khong', gioi_han: lim });
      return done('thu_tien', {});
    }
    if (!dom && stockQ && !sold) {
      const loc = /sap het|can nhap|duoi muc/.test(t) ? 'sap_het' : /het hang|da het|chay hang/.test(t) ? 'het' : 'tat_ca';
      return done('ton_kho', { loc_ton: loc, tu_khoa: kwLoose() || undefined });
    }
    const habit = /hay mua|thuong mua|hay lay|thuong lay/.test(t);
    if (dom || theo || f('ban_chay') || (sold && (kwOf() || it.khach || it.tinh || it.nhan_vien) && (F.which || /bao nhieu/.test(t)))) {
      const kw = kwOf();
      const flt = !!(kw || it.khach || it.tinh || it.nhan_vien);
      const tk = extra => done('thong_ke', { ...(habit && !tm ? { ky: 'tat_ca' } : {}), tu_khoa: kw || undefined, gioi_han: lim, ...extra });
      if (f('ban_chay') && !dom && (!theo || theo === 'san_pham')) return flt ? tk({ do: 'so_luong', theo: 'san_pham', gioi_han: it.gioi_han }) : done('ban_chay', {});
      if (dom === 'doanh_so' && !theo && !flt) return done('doanh_so', {});
      if (theo === 'khach' && (!dom || dom === 'doanh_so') && !flt && (F.sup || F.asc || F.which)) return F.asc ? tk({ do: 'doanh_so', theo: 'khach' }) : done('top_khach', {});
      return tk({ do: dom || (theo === 'san_pham' || (kw && theo === 'khach') ? 'so_luong' : 'doanh_so'), theo: theo || 'khong' });
    }
    if (f('o_gia') && !/bao gia/.test(t)) { const kw = kwLoose(); if (kw) return done('gia_sp', { tu_khoa: kw }); }
    if (f('o_viec')) return done('viec', {});
    if (f('o_don_ban')) {
      const st = ['moi', 'da_xac_nhan', 'dang_giao', 'hoan_tat', 'huy'].find(k => f('s_' + k));
      const chuaThu = /chua thu|chua tra|con no|chua thanh toan/.test(t);
      if (!st && !tm && !it.khach && !it.nhan_vien && !chuaThu && !F.list) return done('don_cua_toi', {});
      if (f('cua_toi') && !st && !tm && !it.khach) return done('don_cua_toi', {});
      return done('ds_don', { trang_thai: st, chua_thu: chuaThu || undefined, cua_toi: f('cua_toi') || undefined });
    }
    // Thông tin liên hệ của khách: số điện thoại, địa chỉ, ai phụ trách
    if (it.khach) return done('khach', {});
    // Mở màn hình
    if (ix && f('mo_man')) { const s = findScreen(t.split(' '), ix); if (s) return done('mo_man', { man: s.h, ten_man: s.path }); }
    const kw = kwOf();
    if (kw) return done('gia_sp', { tu_khoa: kw }, du().length === 0);
    if (it.nhan_vien) return done('thong_ke', { do: 'doanh_so', theo: 'khong' });
    if (it.tinh) return done('thong_ke', { do: 'doanh_so', theo: 'khach' });
    if (ix) { const s = findScreen(t.split(' ').filter(w => !STOP.has(w)), ix); if (s && s.score >= 1.6) return done('mo_man', { man: s.h, ten_man: s.path }, false); }
    return fin({ ...it, y: 'khong_ro' }, false);
  }

  W.DMS_NLU = { ONTO, LEX, norm, chuan, near1, parseTime, prevRange, buildIndex, prodKw, findScreen, understand, STOP };
})();
