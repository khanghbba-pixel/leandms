// Lớp dữ liệu: cùng một bộ hàm cho 2 chế độ
// - supabase: dữ liệu thật, bảo vệ bằng đăng nhập + RLS (quy tắc nằm trong supabase/01-tao-bang.sql)
// - demo: dữ liệu mẫu trong trình duyệt, mô phỏng đúng quy tắc: phiếu kho, giá vốn bình quân, kiểm kê, chốt sổ, phân quyền
(() => {
  'use strict';
  const C = window.DMS_CONFIG || {};
  // Mở bằng file trên máy (file://) luôn chạy thử: xem dữ liệu NTK cục bộ, không đụng Supabase. Trên https dùng Supabase khi có key
  const forceDemo = /[?&]demo=1\b/.test(location.search) || location.protocol === 'file:';
  const key = String(C.supabaseKey || '').trim();
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const pendingAuthType = hashParams.get('type');

  const DENY = 'Bạn không có quyền thực hiện thao tác này';
  // Chứng từ gốc và phiếu kho tương ứng (như Odoo: đơn bán sinh phiếu xuất, đơn mua sinh phiếu nhập)
  const DOC = {
    order: {
      table: 'orders', items: 'order_items', final: ['hoan_tat', 'huy'], first: 'moi', prefix: 'DH', sign: -1,
      stockOn: ['dang_giao', 'hoan_tat'], wait: ['da_xac_nhan'], done: 'dang_giao', counted: ['da_xac_nhan', 'dang_giao', 'hoan_tat'],
      main: { type: 'xuat', reason: 'ban' }, rev: { type: 'nhap', reason: 'tra_ban' }, flow: ['moi', 'da_xac_nhan', 'dang_giao', 'hoan_tat']
    },
    purchase: {
      table: 'purchases', items: 'purchase_items', final: ['da_nhan', 'huy'], first: 'nhap', prefix: 'MH', sign: 1,
      stockOn: ['da_nhan'], wait: ['da_dat'], done: 'da_nhan', counted: ['da_nhan'],
      main: { type: 'nhap', reason: 'mua' }, rev: { type: 'xuat', reason: 'tra_mua' }, flow: ['nhap', 'da_dat', 'da_nhan']
    }
  };
  const FIELDS = {
    customers: ['name', 'phone', 'email', 'address', 'note', 'province', 'pricelist_id', 'tax_code', 'salesperson_id', 'lat', 'lng',
      // Bản 8.8: hồ sơ khách kiểu AMIS (supabase/09-ho-so-khach.sql)
      'code', 'party_type', 'cust_group', 'source', 'contact_name', 'contact_phone', 'website', 'ward', 'province_old', 'bill_name', 'bill_address', 'bill_email',
      'ship_address', 'ship_contact', 'ship_phone', 'chanh_name', 'chanh_phone', 'chanh_address', 'debt_limit', 'debt_days', 'bank_account', 'bank_name',
      'birth_date', // bản 9.0
      'tiktok', 'facebook', 'youtube', 'don_vi', 'nhom_nganh', 'he_so_no'], // don_vi: 1.1.74 (SQL 39); bản 9.1 (supabase/12-ma-khach-loai-hinh.sql)
    // Bản 9.0 (supabase/11-ke-hoach-ban-hang.sql)
    master_items: ['kind', 'name', 'seq', 'active', 'data', 'note'],
    customer_markets: ['customer_id', 'supplier_name', 'brand_name', 'product_name', 'price', 'qty', 'unit', 'period', 'share_pct', 'pay_days', 'seen_date', 'note'],
    customer_photos: ['customer_id', 'photo', 'kind', 'taken_at', 'note'],
    sales_programs: ['code', 'name', 'kind', 'state', 'from_date', 'to_date', 'apply', 'brand_id', 'categ_id', 'product_id', 'min_qty', 'min_amount', 'reward_percent', 'reward_amount',
      'gift_product_id', 'gift_qty', 'cust_groups', 'provinces', 'customer_ids', 'budget', 'target_revenue', 'description', 'note'],
    program_joins: ['program_id', 'customer_id', 'order_id', 'profile_id', 'join_date', 'sales_amount', 'reward_value', 'note'],
    sales_teams: ['name', 'leader_id', 'active', 'note'],
    sales_team_members: ['team_id', 'profile_id'],
    sales_goals: ['period_type', 'date_from', 'date_to', 'parent_id', 'scope', 'team_id', 'profile_id', 'dim', 'nhom_sp', 'brand_id', 'categ_id', 'product_id', 'province', 'customer_id',
      'revenue_target', 'qty_target', 'orders_target', 'new_customers', 'note', 'cust_seg', 'don_vi', 'nganh'],
    suppliers: ['name', 'phone', 'email', 'address', 'tax_code', 'note'],
    products: ['sku', 'name', 'unit', 'price', 'cost', 'min_qty', 'active', 'tracking', 'brand_id', 'categ_id', 'image', 'invoice_name', 'category', 'warranty_months', 'kind', 'nhom_sp'],
    product_categories: ['name', 'parent_id', 'note'],
    sales_visits: ['profile_id', 'customer_id', 'partner_name', 'visit_date', 'check_in_at', 'in_lat', 'in_lng', 'in_acc', 'photo', 'check_out_at', 'out_lat', 'out_lng', 'result', 'note', 'dist_m'],
    sales_targets: ['profile_id', 'month', 'revenue_target', 'base_salary', 'allowance', 'work_days', 'update_score', 'adjust', 'note'],
    payroll_runs: ['month', 'status', 'lines', 'note'],
    inventory_counts: ['product_id', 'location_id', 'lot', 'counted_qty', 'assigned_to', 'scheduled_date', 'note'],
    warranty_claims: ['customer_id', 'partner_name', 'phone', 'product_id', 'product_name', 'order_id', 'serial', 'qty', 'issue', 'received_date', 'status', 'resolution', 'assigned_to', 'supplier_id', 'cost', 'note', 'done_date', 'returned_date', 'in_warranty', 'warranty_end', 'picking_id', 'payment_id'],
    feedback: ['node', 'title', 'body', 'status', 'reply'],
    brands: ['name', 'code_prefix', 'logo', 'note', 'active'],
    pricelists: ['name', 'note', 'active', 'is_default'],
    pricelist_items: ['pricelist_id', 'apply', 'brand_id', 'categ_id', 'product_id', 'min_qty', 'from_date', 'to_date', 'compute', 'value', 'buy_qty', 'free_qty', 'note', 'sequence'],
    locations: ['code', 'name', 'active', 'note', 'don_vi'], // don_vi: 1.1.74 (SQL 39)
    payments: ['pay_date', 'direction', 'category', 'customer_id', 'supplier_id', 'order_id', 'purchase_id', 'partner_name', 'amount', 'method', 'note',
      'transfer_date', 'proof_path'], // 1.1.19 (SQL 22): chỉ gửi khi máy chủ đã có cột (hasCol)
    discount_rules: ['name', 'kind', 'customer_id', 'product_id', 'min_qty', 'min_amount', 'percent', 'from_date', 'to_date', 'active', 'note'],
    agents: ['name', 'phone', 'email', 'bank_info', 'note', 'active', 'pricelist_id'],
    commission_plans: ['name', 'applies_to', 'base', 'rate', 'is_default', 'active', 'note']
  };
  const MGR_TABLES = ['products', 'discount_rules', 'agents', 'commission_plans', 'locations', 'brands', 'pricelists', 'pricelist_items', 'product_categories', 'sales_targets', 'payroll_runs', 'sales_programs', 'sales_teams', 'sales_team_members', 'sales_goals'];
  const T90L = ['master_items', 'customer_markets', 'customer_photos', 'sales_programs', 'program_joins', 'sales_teams', 'sales_team_members', 'sales_goals', 'ke_hoach_chot', 'ke_hoach_tuan'];
  // Giai đoạn bán hàng của đơn: tính từ trạng thái + giai đoạn trước chốt (Báo giá / Đàm phán) + duyệt giá
  const stageKey = d => (d.status === 'moi' ? (d.approval_state === 'can_duyet' ? 'cho_duyet' : d.stage || 'bao_gia')
    : d.status === 'da_xac_nhan' ? 'don_ban' : d.status === 'dang_giao' ? 'xuat_kho' : d.status === 'hoan_tat' ? 'da_giao' : 'huy');
  const STAGE_LBL = { bao_gia: 'BG mục tiêu', dam_phan: 'Đàm phán', cho_duyet: 'Chờ duyệt giá', don_ban: 'Đã chốt', xuat_kho: 'Đang giao', da_giao: 'Đã giao', thu_du: 'Đã thu đủ', huy: 'Huỷ / mất đơn' };
  const HELP_LBL = { gia: 'Giá, chiết khấu', ton_kho: 'Tồn kho, hàng về', giao_hang: 'Giao hàng', cong_no: 'Công nợ khách', ky_thuat: 'Kỹ thuật, sản phẩm', khac: 'Khác' };
  const priceSig = (items, disc) => JSON.stringify([items.map(i => [i.product_id || i.product_name, Number(i.price), Number(i.discount || 0)]).sort(), Number(disc || 0)]);
  // Tiền 1 dòng hàng sau chiết khấu %
  const lineAmt = (qty, price, disc) => Math.round(Number(qty) * Number(price) * (1 - (Number(disc) || 0) / 100));
  // Hoa hồng: cơ sở tính là doanh thu hàng (sau chiết khấu, không gồm phí ship) hoặc lãi gộp
  const commBase = (o, items, base) => {
    const rev = Number(o.total) - Number(o.shipping_fee || 0);
    if (base !== 'lai_gop') return rev;
    return rev - items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_cost || 0), 0);
  };
  const commAmt = (l, o, items) => (l.payment_id ? Number(l.paid_amount) : Math.max(0, Math.round(commBase(o, items, l.base) * Number(l.rate) / 100)));
  const pickFields = (t, row) => Object.fromEntries(FIELDS[t].filter(f => f in row).map(f => [f, row[f]]));
  // Bản 1.1.17 (GY-1226-031): cột máy chủ bắt buộc có giá trị (not null, có mặc định). Ô bỏ trống gửi lên null thì máy chủ báo
  // "null value in column ... violates not-null constraint" (bản chạy thử không có ràng buộc này nên kiểm thử không bắt được).
  // Bảng dưới đọc từ máy chủ 06/12/2026 (information_schema, chỉ đọc) cộng cột của SQL chưa chạy (19); tests/sql/kich-ban-1.1.17.mjs báo khi thiếu: ô trống thay bằng mặc định; mặc định là hàm (now, ngày hôm nay) thì bỏ hẳn ô để máy chủ tự điền.
  // Thêm cột not null mới trong SQL thì thêm vào đây.
  const NN = {"activities":{"note":"","res_name":"","summary":"","type":"todo"},"agents":{"active":true,"bank_info":"","email":"","note":"","phone":""},"brands":{"active":true,"code_prefix":"","logo":"","note":""},"commission_plans":{"active":true,"applies_to":"nhan_vien","base":"doanh_thu","is_default":false,"note":""},"count_items":{"line_no":1,"lot":"","product_name":"","system_qty":0,"unit":"","unit_cost":0},"customer_markets":{"brand_name":"","note":"","period":"thang","product_name":"","seen_date":null,"supplier_name":"","unit":""},"customer_photos":{"kind":"mat_tien","note":"","taken_at":null},"customers":{"address":"","bank_account":"","bank_name":"","bill_address":"","bill_email":"","bill_name":"","chanh_address":"","chanh_name":"","chanh_phone":"","code":"","contact_name":"","contact_phone":"","cust_group":"","email":"","facebook":"","lifecycle_manual":false,"note":"","party_type":"ho_kinh_doanh","phone":"","province":"","province_old":"","ship_address":"","ship_contact":"","ship_phone":"","source":"","tax_code":"","tiktok":"","ward":"","website":"","youtube":""},"discount_rules":{"active":true,"min_amount":0,"min_qty":0,"note":""},"feedback":{"reply":"","status":"moi","title":""},"inventory_counts":{"lot":"","note":""},"invoice_requests":{"address":"","amount_untaxed":0,"attached_via":"","inv_no":"","inv_series":"","inv_tax_code":"","lines":[],"match_note":"","note":"","partner_name":"","pdf_path":"","requested_at":null,"status":"cho_xuat","tax_code":"","total":0,"vat_amount":0,"xml_path":""},"locations":{"active":true,"name":"","note":""},"master_items":{"active":true,"data":{},"note":"","seq":10},"messages":{"body":"","res_name":""},"notifications":{"body":"","read":false,"res_name":""},"order_commissions":{"base":"doanh_thu","note":"","recipient_name":""},"order_items":{"discount":0,"line_no":1,"price":0,"price_rule":"","unit":"","unit_cost":0},"orders":{"address":"","approval_note":"","discount":0,"help_note":"","lost_reason":"","note":"","order_date":null,"phone":"","shipping_fee":0,"stage":"bao_gia","status":"moi","subtotal":0,"total":0},"payments":{"category":"ban_hang","method":"chuyen_khoan","note":"","partner_name":"","pay_date":null,"proof_path":""},"payroll_runs":{"lines":[],"note":"","status":"chot"},"period_closings":{"closed_at":null,"figures":{},"label":"","note":""},"picking_items":{"line_no":1,"product_name":"","unit":"","unit_cost":0},"picking_ops":{"lot":""},"pickings":{"note":"","partner_name":"","pick_date":null,"src_code":"","status":"nhap"},"pricelist_items":{"apply":"all","buy_qty":0,"compute":"pct","free_qty":0,"min_qty":0,"note":"","sequence":10,"value":0},"pricelists":{"active":true,"is_default":false,"note":""},"product_categories":{"note":""},"products":{"active":true,"category":"","cost":0,"image":"","invoice_name":"","kind":"hang_hoa","min_qty":0,"price":0,"sku":"","tracking":"none","unit":"cái","warranty_months":0},"profiles":{"active":true,"full_name":"","must_change_password":false,"no_settings":false,"role":"nhan_vien","see_margin":false},"program_joins":{"join_date":null,"note":"","reward_value":0,"sales_amount":0},"purchase_items":{"discount":0,"line_no":1,"price":0,"unit":"","unit_cost":0},"purchases":{"address":"","discount":0,"note":"","order_date":null,"phone":"","shipping_fee":0,"status":"nhap","subtotal":0,"total":0,"vat_amount":0,"vat_rate":0},"sales_goals":{"cust_seg":"","dim":"tong","note":"","province":"","revenue_target":0,"scope":"cong_ty"},"sales_programs":{"apply":"all","code":"","cust_groups":[],"customer_ids":[],"description":"","kind":"chiet_khau","min_amount":0,"min_qty":0,"note":"","provinces":[],"state":"nhap"},"sales_targets":{"adjust":0,"allowance":true,"note":"","revenue_target":0},"sales_teams":{"active":true,"note":""},"sales_visits":{"check_in_at":null,"note":"","partner_name":"","photo":"","profile_id":null,"visit_date":null},"stock_counts":{"count_date":null,"note":"","status":"nhap"},"stock_moves":{"lot":"","move_date":null,"note":"","product_name":"","ref_code":"","src_code":"","unit_cost":0},"suppliers":{"address":"","email":"","note":"","phone":"","tax_code":""},"warranty_claims":{"cost":0,"in_warranty":false,"issue":"","note":"","partner_name":"","phone":"","product_name":"","qty":1,"received_date":null,"serial":"","status":"tiep_nhan"}};
  // Cột kiểu ngày, số, mã liên kết: ô để trống gửi chuỗi rỗng thì máy chủ báo "invalid input syntax", nên đổi thành để trống (null)
  const NT = {"agents":["pricelist_id"],"commission_plans":["rate"],"customer_markets":["customer_id","price","qty","seen_date","share_pct"],"customer_photos":["customer_id","taken_at"],"customers":["birth_date","debt_days","debt_limit","lat","lifecycle_at","lng","loc_at","loc_by","pricelist_id","salesperson_id","don_vi"],"locations":["don_vi"],"discount_rules":["customer_id","from_date","min_amount","min_qty","percent","product_id","to_date"],"inventory_counts":["assigned_to","counted_qty","location_id","product_id","scheduled_date"],"master_items":["seq"],"payments":["amount","customer_id","order_id","pay_date","purchase_id","supplier_id","transfer_date"],"pricelist_items":["brand_id","buy_qty","categ_id","free_qty","from_date","min_qty","pricelist_id","product_id","sequence","to_date","value"],"product_categories":["parent_id"],"products":["brand_id","categ_id","cost","min_qty","price","warranty_months"],"program_joins":["customer_id","join_date","order_id","profile_id","program_id","reward_value","sales_amount"],"sales_goals":["brand_id","categ_id","customer_id","date_from","date_to","new_customers","orders_target","parent_id","product_id","profile_id","qty_target","revenue_target","team_id"],"sales_programs":["brand_id","budget","categ_id","from_date","gift_product_id","gift_qty","min_amount","min_qty","product_id","reward_amount","reward_percent","target_revenue","to_date"],"sales_targets":["adjust","base_salary","profile_id","revenue_target","update_score","work_days"],"sales_team_members":["profile_id","team_id"],"sales_teams":["leader_id"],"sales_visits":["check_in_at","check_out_at","customer_id","dist_m","in_acc","in_lat","in_lng","out_lat","out_lng","profile_id","visit_date"],"warranty_claims":["assigned_to","cost","customer_id","done_date","order_id","payment_id","picking_id","product_id","qty","received_date","returned_date","supplier_id","warranty_end"]};
  const fillNN = (t, r) => {
    (NT[t] || []).forEach(k => { if (r[k] === '') r[k] = null; });
    const m = NN[t]; if (!m) return r;
    Object.keys(r).forEach(k => {
      if (!(k in m)) return;
      const v = r[k];
      if (v == null || (v === '' && typeof m[k] === 'number')) { if (m[k] === null) delete r[k]; else r[k] = typeof m[k] === 'object' ? JSON.parse(JSON.stringify(m[k])) : m[k]; }
    });
    return r;
  };
  // Khoảng cách 2 điểm GPS (mét), cùng công thức với geo_dist_m (supabase/08)
  const geoDistM = (lat1, lng1, lat2, lng2) => { const r = x => Number(x) * Math.PI / 180, h = Math.sin((r(lat2) - r(lat1)) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin((r(lng2) - r(lng1)) / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  const fmtD = s => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

  function viErr(e) {
    const m = String(e?.message || e || '');
    if (/Invalid login credentials/i.test(m)) return 'Sai email hoặc mật khẩu';
    if (/Email not confirmed/i.test(m)) return 'Email chưa được xác nhận';
    if (/row-level security|permission denied|violates row-level/i.test(m)) return DENY;
    if (/JSON object requested|0 rows|multiple \(or no\) rows/i.test(m)) return DENY + ' (hoặc dữ liệu không còn)';
    if (/Password should be at least/i.test(m)) return 'Mật khẩu quá ngắn';
    if (/same.*password|should be different/i.test(m)) return 'Mật khẩu mới phải khác mật khẩu cũ';
    if (/rate limit|too many/i.test(m)) return 'Thao tác quá nhanh, thử lại sau ít phút';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Không kết nối được máy chủ, kiểm tra mạng';
    if (/foreign key/i.test(m)) return 'Dữ liệu đang được dùng ở nơi khác, không xoá được';
    if (/customers_code_uq/i.test(m)) return 'Mã khách đã có, chọn mã khác';
    if (/customers_party_type_chk/i.test(m)) return 'Loại hình khách không hợp lệ';
    if (/debt_days_check/i.test(m)) return 'Số ngày được nợ từ 0 đến 365';
    if (/master_items_uq/i.test(m)) return 'Tên này đã có trong danh mục';
    if (/sales_programs_code_uq/i.test(m)) return 'Mã chương trình đã có, chọn mã khác';
    if (/sales_team_members_profile_id_key/i.test(m)) return 'Nhân viên này đã thuộc 1 đội khác';
    if (/sales_teams_name_uq/i.test(m)) return 'Tên đội đã có';
    if (/program_joins_(order|cust)_uq/i.test(m)) return 'Đã gắn vào chương trình này rồi';
    if (/customer_markets_check/i.test(m)) return 'Ghi ít nhất NCC, brand hoặc sản phẩm';
    if (/customer_markets_period_check/i.test(m) || /pay_days/i.test(m)) return 'Máy chủ chưa cập nhật cho kỳ "lần", "ngày" và Số ngày thanh toán (SQL 20). Tạm chọn tuần, tháng, quý, năm và để trống Số ngày thanh toán.';
    if (/cust_seg/i.test(m)) return 'Máy chủ chưa cập nhật cho nhóm khách Đại lý / Dự án (SQL 19). Tạm giao kế hoạch cho Mọi khách.';
    if (/sales_goals_check/i.test(m)) return 'Chỉ tiêu thiếu thông tin: chọn đúng đội / nhân viên và nhóm sản phẩm / tỉnh / khách theo loại chỉ tiêu';
    return m;
  }
  const attachItems = (heads, items) => {
    const by = {};
    items.forEach(i => { (by[i.doc_id] ||= []).push(i); });
    return heads.map(h => ({ ...h, items: (by[h.id] || []).sort((a, b) => a.line_no - b.line_no) }));
  };

  const TRIAL_K = 'leandms-trial';
  // ===================== SUPABASE =====================
  function supabaseAdapter() {
    if (!window.supabase?.createClient) throw new Error('Không tải được thư viện Supabase. Kiểm tra mạng rồi tải lại trang.');
    // Không ghi nhớ: phiên chỉ nằm trong tab (sessionStorage), đóng trình duyệt là phải đăng nhập lại
    const pick = () => (rememberMe() ? localStorage : sessionStorage);
    const storage = {
      getItem: k => { try { return pick().getItem(k); } catch (_) { return null; } },
      setItem: (k, v) => { try { pick().setItem(k, v); } catch (_) { /* bỏ qua */ } },
      removeItem: k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) { /* bỏ qua */ } }
    };
    // Chế độ dùng thử (1.1.4): bật trên máy này thì mọi yêu cầu gửi kèm header x-leandms-trial; máy chủ đánh dấu dòng tạo ra,
    // chặn sửa / xoá dữ liệu thật và ẩn dòng dùng thử khỏi phiên thường (supabase/17-che-do-dung-thu.sql)
    const trial = (() => { try { return localStorage.getItem(TRIAL_K) === '1'; } catch (_) { return false; } })();
    const storageKey = `sb-${new URL(C.supabaseUrl).hostname.split('.')[0]}-auth-token`;
    const sb = window.supabase.createClient(C.supabaseUrl, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage, storageKey },
      global: { headers: trial ? { 'x-leandms-trial': '1' } : {} } });
    const chk = ({ data, error }) => { if (error) throw new Error(viErr(error)); return data; };
    const appUrl = () => location.origin + location.pathname;
    // Hàm app_snapshot dùng được không (xem loadAll). Thử thất bại thì nhớ 1 giờ, khỏi tốn thêm một lượt gọi hỏng mỗi lần mở app
    const SNAP_K = 'leandms-nosnap';
    let snapOk = (() => { try { return Date.now() - Number(localStorage.getItem(SNAP_K) || 0) > 3600e3; } catch (_) { return true; } })();
    async function all(table, order = 'id') {
      let out = [], from = 0;
      for (;;) {
        const d = chk(await sb.from(table).select('*').order(order).range(from, from + 999));
        out = out.concat(d);
        if (d.length < 1000) break;
        from += 1000;
      }
      return out;
    }
    async function callFn(body) {
      if (trial) throw new Error('Đang ở chế độ dùng thử: không thêm, sửa thành viên được. Tắt dùng thử để làm việc này.');
      const { data, error } = await sb.functions.invoke('quan-ly-thanh-vien', { body });
      if (error) {
        let msg = '';
        try { msg = (await error.context?.json?.())?.error || ''; } catch (_) { /* bỏ qua */ }
        if (!msg && /FunctionsFetchError|FunctionsRelayError|404|not found/i.test(String(error.name) + error.message))
          msg = 'Chưa cài hàm "quan-ly-thanh-vien" trên Supabase (xem HUONG-DAN.md mục 4), hoặc thêm tài khoản trong Supabase > Authentication > Users.';
        throw new Error(msg || viErr(error));
      }
      if (data?.error) throw new Error(data.error);
      return data;
    }
    const T90 = ['master_items', 'customer_markets', 'customer_photos', 'sales_programs', 'program_joins', 'sales_teams', 'sales_team_members', 'sales_goals', 'ke_hoach_chot', 'ke_hoach_tuan'];
    const TABLES = ['profiles', 'customers', 'suppliers', 'products', 'orders', 'order_items', 'purchases', 'purchase_items', 'pickings', 'picking_items', 'stock_counts', 'count_items', 'stock_moves', 'payments', 'period_closings', 'doc_history', 'discount_rules', 'agents', 'commission_plans', 'order_commissions', 'app_settings', 'locations', 'picking_ops'];
    return {
      mode: 'supabase', pendingAuthType,
      client: sb,   // bản 1.1.16: js/gop-y.js dùng chung kết nối (bảng feedback, kho ảnh gop-y)
      trial,
      setTrial(on) { try { if (on) localStorage.setItem(TRIAL_K, '1'); else localStorage.removeItem(TRIAL_K); } catch (_) { /* bỏ qua */ } },
      async trialStats() { return chk(await sb.rpc('trial_stats')); },
      // Bản 1.1.16 (GY-1226-029): máy chủ đã có cột này chưa (SQL mới chạy chưa). Chưa có thì màn hình ẩn lựa chọn cần cột đó, không để người dùng bấm rồi mới báo lỗi
      hasCol: (() => { const c = {}; return async (t, col) => { const k = t + '.' + col; if (!(k in c)) { const r = await sb.from(t).select(col).limit(1); const e = r.error; if (e && (e.code === 'PGRST002' || !/column|schema cache|42703/i.test(`${e.message} ${e.code}`))) return true; c[k] = !e; } return c[k]; }; })(),
      async clearTrial(all = false) { return chk(await sb.rpc('clear_trial', { p_all: !!all })); },
      async user() { const { data } = await sb.auth.getSession(); return data.session?.user || null; },
      onAuth(cb) { sb.auth.onAuthStateChange(ev => cb(ev)); },
      async signIn(email, password, remember = true) { setRemember(remember); chk(await sb.auth.signInWithPassword({ email: email.trim(), password })); this.logEvent('dang_nhap'); },
      async signOut({ revoked = false } = {}) {
        if (!revoked) {
          const abort = new AbortController();
          const cleanup = Promise.allSettled([
            sb.rpc('log_event', { p_action: 'dang_xuat', p_detail: null }).abortSignal(abort.signal),
            (async () => {
              const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
              const sub = await reg?.pushManager?.getSubscription();
              if (sub && !abort.signal.aborted) {
                await sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint }).abortSignal(abort.signal);
                if (!abort.signal.aborted) await sub.unsubscribe();
              }
            })()
          ]);
          let timer;
          await Promise.race([cleanup, new Promise(resolve => { timer = setTimeout(resolve, 1200); })]);
          clearTimeout(timer);
          abort.abort();
        }
        const { error } = await sb.auth.signOut({ scope: 'local' });
        if (!error) return;
        if (revoked) {
          storage.removeItem(storageKey);
          storage.removeItem(`${storageKey}-code-verifier`);
          location.reload();
          return;
        }
        throw new Error('Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.');
      },
      async sessionRevoked() {
        const { error } = await sb.from('profiles').select('id').limit(1);
        return error?.code === 'PT401' && error.message === 'Phiên đăng nhập đã kết thúc';
      },
      async signOutEveryone() {
        const { error } = await sb.rpc('sign_out_all_members');
        if (error?.code === 'PGRST202') throw new Error('Máy chủ chưa bật đăng xuất tất cả. Báo quản trị viên chạy SQL 33 rồi thử lại.');
        chk({ error });
        await this.signOut({ revoked: true });
      },
      // ----- Nhật ký hệ thống: dòng thay đổi dữ liệu do trigger trong cơ sở dữ liệu ghi; ở đây chỉ đọc và ghi sự kiện giao diện -----
      async auditList({ limit = 500, before } = {}) { let q = sb.from('audit_log').select('*').order('id', { ascending: false }).limit(limit); if (before) q = q.lt('id', before); return chk(await q); },
      // Lịch sử của vài dòng trong một bảng (vd chỉ tiêu bán hàng); chỉ Quản lý đọc được
      async auditOf(model, ids) { return ids.length ? chk(await sb.from('audit_log').select('*').eq('model', model).in('res_id', ids.slice(0, 200)).order('id', { ascending: false }).limit(200)) : []; },
      async logEvent(action, detail) { try { await sb.rpc('log_event', { p_action: action, p_detail: detail || null }); } catch (_) { /* chưa tạo bảng nhật ký thì bỏ qua, không chặn thao tác */ } },
      async auditPurge(days) { return chk(await sb.rpc('audit_purge', { p_days: Math.floor(Number(days)) })); },
      async sendReset(email) { chk(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: appUrl() })); },
      async setPassword(password) { chk(await sb.auth.updateUser({ password })); },
      // Đổi mật khẩu: xác minh lại mật khẩu đang dùng trước (người khác cầm máy đang mở sẵn cũng không đổi được)
      async changePassword(current, next) {
        const u = await this.user(); if (!u) throw new Error('Phiên đăng nhập đã hết');
        const r = await sb.auth.signInWithPassword({ email: u.email, password: current });
        if (r.error) throw new Error(/Invalid login/i.test(r.error.message) ? 'Mật khẩu hiện tại không đúng' : viErr(r.error));
        chk(await sb.auth.updateUser({ password: next }));
      },
      async signOutOthers() { const { error } = await sb.auth.signOut({ scope: 'others' }); if (error) throw new Error(viErr(error)); },
      async updateMyName(name) { chk(await sb.rpc('update_my_profile', { p_full_name: name })); },
      async clearMustChange() { chk(await sb.rpc('clear_must_change_password')); },
      async memberLogins() { try { return (await callFn({ action: 'dang_nhap' }))?.users || []; } catch (_) { return []; } },
      // Telegram đã liên kết (Quản lý đọc được của mọi người qua RLS). Chưa chạy 03-telegram.sql thì coi như chưa ai liên kết.
      async tgLinks() { const { data, error } = await sb.from('tg_links').select('profile_id, tg_username, linked_at'); return error ? null : data || []; },
      async tgUnlink(profileId) { return chk(await sb.rpc('tg_unlink', { p_profile: profileId })); },
      async me() {
        const u = await this.user(); if (!u) return null;
        const p = chk(await sb.from('profiles').select('*').eq('id', u.id).maybeSingle());
        return p ? { ...p, last_sign_in_at: u.last_sign_in_at || null } : null;
      },

      async loadAll() {
        // Cách nhanh: MỘT lượt gọi hàm app_snapshot (SQL bản 6.9.2) lấy đủ mọi bảng, RLS áp như gọi lẻ.
        // Hàm chưa có / lỗi / thiếu bảng chính: dùng cách cũ (gọi từng bảng song song) cho tới khi tải lại trang
        if (snapOk) {
          try {
            const [{ data, error }, session] = await Promise.all([sb.rpc('app_snapshot'), sb.auth.getSession()]);
            if (error) throw error;
            if (!data || !Array.isArray(data.orders) || !Array.isArray(data.profiles)) throw new Error('app_snapshot trả về thiếu dữ liệu');
            const g = k => (Array.isArray(data[k]) ? data[k] : []);
            const uidNow = session.data.session?.user?.id;
            return {
              profiles: g('profiles'), customers: g('customers'), suppliers: g('suppliers'), products: g('products'), payments: g('payments'), moves: g('stock_moves'),
              closings: g('period_closings'), discount_rules: g('discount_rules'), agents: g('agents'), commission_plans: g('commission_plans'), commissions: g('order_commissions'),
              locations: g('locations'), picking_ops: g('picking_ops'), brands: g('brands'), pricelists: g('pricelists'), pricelist_items: g('pricelist_items'),
              order_stages: g('order_stages'), customer_stages: g('customer_stages'), warranty_claims: g('warranty_claims'), feedback: g('feedback'), product_categories: g('product_categories'),
              sales_visits: g('sales_visits'), sales_targets: g('sales_targets'), payroll_runs: g('payroll_runs'), inventory_counts: g('inventory_counts'),
              activities: g('activities'), messages: g('messages'), followers: g('followers'), notifications: g('notifications').filter(n => n.profile_id === uidNow), invoices: g('invoice_requests'),
              ...Object.fromEntries(T90.map(k => [k, g(k)])),
              settings: Object.fromEntries(g('app_settings').map(x => [x.key, x.value])),
              orders: attachItems(g('orders'), g('order_items')), purchases: attachItems(g('purchases'), g('purchase_items')),
              pickings: attachItems(g('pickings'), g('picking_items')), counts: attachItems(g('stock_counts'), g('count_items'))
            };
          } catch (e) {
            snapOk = false;
            try { localStorage.setItem(SNAP_K, String(Date.now())); } catch (_) { /* bỏ qua */ }
            console.info('LeanDMS: chưa dùng được app_snapshot, tải theo từng bảng.', e?.message || e);
          }
        }
        // Tải mọi bảng trong MỘT lượt song song (trước đây 5 lượt nối tiếp nhau: mỗi lượt chờ thêm một nhịp tới máy chủ Tokyo)
        // Bảng của các bản sau (vị trí, bảng giá, hoạt động, trao đổi...): chưa tạo thì coi như rỗng, không chặn mở app
        const opt = (t, o) => all(t, o).catch(() => []);
        const [profiles, customers, suppliers, products, orders, order_items, purchases, purchase_items, pickings, picking_items, stock_counts, count_items, payments, moves, closings, discount_rules, agents, commission_plans, commissions, settings,
          locations, picking_ops, brands, pricelists, pricelist_items, order_stages, customer_stages, warranty_claims, feedback, product_categories, sales_visits, sales_targets, payroll_runs, inventory_counts, activities, messages, followers, notifications, invoices, session] = await Promise.all([
          all('profiles', 'created_at'), all('customers', 'name'), all('suppliers', 'name'), all('products', 'name'),
          all('orders'), all('order_items'), all('purchases'), all('purchase_items'), all('pickings'), all('picking_items'),
          all('stock_counts'), all('count_items'), all('payments'), all('stock_moves'), all('period_closings', 'to_date'),
          all('discount_rules'), all('agents', 'name'), all('commission_plans'), all('order_commissions'), all('app_settings', 'key'),
          opt('locations', 'code'), opt('picking_ops'), opt('brands', 'name'), opt('pricelists', 'name'), opt('pricelist_items'), opt('order_stages', 'at'), opt('customer_stages', 'at'),
          opt('warranty_claims'), opt('feedback', 'created_at'), opt('product_categories', 'name'), opt('sales_visits', 'check_in_at'), opt('sales_targets', 'month'), opt('payroll_runs', 'month'), opt('inventory_counts'),
          opt('activities', 'due_date'), opt('messages', 'created_at'), opt('followers'), opt('notifications', 'created_at'), opt('invoice_requests'),
          sb.auth.getSession()
        ]);
        const uidNow = session.data.session?.user?.id;
        const ext = Object.fromEntries(await Promise.all(T90.map(async k => [k, await opt(k)])));
        return {
          ...ext,
          profiles, customers, suppliers, products, payments, moves, closings, discount_rules, agents, commission_plans, commissions, locations, picking_ops,
          brands, pricelists, pricelist_items, order_stages, customer_stages, warranty_claims, feedback, product_categories, sales_visits, sales_targets, payroll_runs, inventory_counts,
          activities, messages, followers, notifications: notifications.filter(n => n.profile_id === uidNow), invoices,
          settings: Object.fromEntries(settings.map(x => [x.key, x.value])),
          orders: attachItems(orders, order_items), purchases: attachItems(purchases, purchase_items),
          pickings: attachItems(pickings, picking_items), counts: attachItems(stock_counts, count_items)
        };
      },
      async saveRow(t, row) {
        const r = fillNN(t, pickFields(t, row));
        return row.id ? chk(await sb.from(t).update(r).eq('id', row.id).select().single()) : chk(await sb.from(t).insert(r).select().single());
      },
      async deleteRow(t, id) { if (t === 'customers') throw new Error('Khách hàng không được xoá, để giữ sổ công nợ'); chk(await sb.from(t).delete().eq('id', id).select().single()); },
      async saveProfileFields(id, doi) {
        const upd = Object.fromEntries(Object.entries(doi).filter(([k]) => ['role', 'active', 'see_margin', 'no_settings'].includes(k)));
        return chk(await sb.from('profiles').update(upd).eq('id', id).select().single());
      },
      async saveProfile(p) {
        const upd = { full_name: p.full_name, role: p.role, active: p.active };
        if ('see_margin' in p) upd.see_margin = !!p.see_margin;   // bản 9.2: cột có sau SQL 13
        if ('no_settings' in p) upd.no_settings = !!p.no_settings;   // bản 9.6: cột có sau SQL 14
        return chk(await sb.from('profiles').update(upd).eq('id', p.id).select().single());
      },
      createMember: m => callFn({ action: 'tao', ...m }),
      // Giai đoạn, duyệt giá, cần hỗ trợ, lý do mất đơn, vòng đời khách: hàm máy chủ kiểm quyền và ghi nhật ký
      async setStage(id, stage) { chk(await sb.rpc('set_order_stage', { p_id: id, p_stage: stage })); },
      async approvePrice(id, ok, note) { chk(await sb.rpc('approve_order_price', { p_id: id, p_ok: !!ok, p_note: note || '' })); },
      async reviewOrderRecording(id, action, note) { chk(await sb.rpc('review_order_recording', { p_id: id, p_action: action, p_note: note || '' })); },
      async requestHelp(id, h) { chk(await sb.rpc('request_order_help', { p_id: id, p_reason: h.reason, p_note: h.note || '', p_to: h.to || null })); },
      async resolveHelp(id, note) { chk(await sb.rpc('resolve_order_help', { p_id: id, p_note: note || '' })); },
      async setLostReason(id, reason) { chk(await sb.rpc('set_lost_reason', { p_id: id, p_reason: reason })); },
      async setLifecycle(cid, state, manual, note) { if (manual) throw new Error('Vòng đời khách do app tự tính, không đổi tay được'); chk(await sb.rpc('set_customer_lifecycle', { p_id: cid, p_state: state, p_manual: false, p_note: note || '' })); },
      async uploadImage(folder, dataUrl) {
        // Tự giải mã ảnh data: thành tệp. Không dùng fetch(dataUrl): CSP connect-src không cho data:, Safari báo "Load failed", Chrome "Failed to fetch"
        const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(String(dataUrl || ''));
        if (!m) throw new Error('Ảnh không hợp lệ, chụp hoặc chọn lại ảnh');
        const mime = m[1].toLowerCase();
        if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error('Chỉ nhận ảnh JPG, PNG, WebP hoặc GIF');
        const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
        if (raw.length > 10 * 1024 * 1024) throw new Error('Ảnh vượt quá 10 MB');
        const bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const blob = new Blob([bytes], { type: mime });
        const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg'}`;
        const { error } = await sb.storage.from('media').upload(path, blob, { contentType: mime, upsert: false });
        if (error) throw new Error(/not found|bucket/i.test(error.message) ? 'Chưa tạo kho ảnh "media" trên Supabase (xem HUONG-DAN.md mục 4d)' : viErr(error));
        return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
      },
      resetMemberPassword: (id, password) => callFn({ action: 'dat_mat_khau', id, password }),

      async saveDoc(type, head, items) { return chk(await sb.rpc('save_doc', { p_type: type, p_head: head, p_items: items })); },
      // 1.1.19 (GY-1226-030, 037; SQL 22): thông tin xuất hoá đơn của đơn bán, trả về mốc sửa mới
      async saveOrderInfo(id, bill) { return chk(await sb.rpc('save_order_info', { p_id: id, p_bill: bill })); },
      // 1.1.19 (GY-1226-036): ảnh CK/UNC ở kho riêng tư "chung-tu-ck", thư mục của người tải; xem bằng link ký 5 phút
      async uploadProof(blob) {
        const mime = (blob?.type || 'image/jpeg').toLowerCase();
        if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error('Chỉ nhận ảnh JPG, PNG, WebP hoặc GIF');
        if (blob.size > 10 * 1024 * 1024) throw new Error('Ảnh vượt quá 10 MB');
        const path = `${(await sb.auth.getUser()).data.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg'}`;
        const { error } = await sb.storage.from('chung-tu-ck').upload(path, blob, { contentType: mime, upsert: false });
        if (error) throw new Error(/not found|bucket/i.test(error.message) ? 'Máy chủ chưa cập nhật kho ảnh chuyển khoản (chờ chạy SQL 22)' : viErr(error));
        return path;
      },
      async proofUrl(path) { const { data, error } = await sb.storage.from('chung-tu-ck').createSignedUrl(path, 300); if (error) throw new Error(viErr(error)); return data.signedUrl; },
      // Bản 7.0: đổi trạng thái qua hàm máy chủ (kiểm quyền, thứ tự trạng thái, khoá kỳ, hoa hồng đã chi); nhân viên không ghi thẳng bảng đơn
      async setDocStatus(type, id, status) { return chk(await sb.rpc('set_doc_status', { p_type: type, p_id: id, p_status: status })); },
      async deleteDoc(type, id) { chk(await sb.from(DOC[type].table).delete().eq('id', id).select().single()); },
      async history(type, id) { return chk(await sb.from('doc_history').select('*').eq('doc_type', type).eq('doc_id', id).order('changed_at')); },

      async savePicking(head, items) { return chk(await sb.rpc('save_picking', { p_head: head, p_items: items })); },
      // Bản 1.1.82 (SQL 42): nguồn đơn, kế hoạch 8 chỉ số, phiếu giao đã ký (tệp trong Trao đổi của đơn)
      async keHoachChuyen(nguoi, nam, viec, ghi, so, moc, ep) { return chk(await sb.rpc('ke_hoach_chuyen', { p_nguoi: nguoi, p_nam: nam, p_viec: viec, p_ghi: ghi || '', p_so: so ?? null, p_moc: moc || null, p_ep: !!ep })); },
      async keHoachTuan(nguoi, tuan, viec, ghi, so, moc) { return chk(await sb.rpc('ke_hoach_tuan_chuyen', { p_nguoi: nguoi, p_tuan: tuan, p_viec: viec, p_ghi: ghi || '', p_so: so ?? null, p_moc: moc || null })); },
      async setKenh(id, kenh) { chk(await sb.rpc('dat_nguon_don', { p_id: id, p_kenh: kenh || '' })); },
      async donBayList() { const { data, error } = await sb.from('ke_hoach_don_bay').select('*'); return error ? null : data || []; },
      async donBaySave(r) { chk(await sb.from('ke_hoach_don_bay').upsert({ ky: r.ky, tu_ngay: r.tu_ngay, don_vi: r.don_vi || '', muc_tieu: r.muc_tieu, ...(r.viec ? { viec: r.viec } : {}), updated_at: new Date().toISOString() }, { onConflict: 'ky,tu_ngay,don_vi,is_trial' }).select().single()); },
      async phieuKy(ids) {
        if (!ids.length) return [];
        const { data, error } = await sb.from('messages').select('id, res_id, values, created_at').eq('model', 'order').in('res_id', ids).not('values->phieu_ky', 'is', null).order('created_at');
        return error ? [] : data || [];
      },
      async pickingAction(id, action) { chk(await sb.rpc('picking_action', { p_id: id, p_action: action })); },
      // 8.4: giao theo lần, đề nghị xuất hoá đơn, hoá đơn điện tử (file ở kho riêng tư "hddt", xem bằng link ký 5 phút)
      async deliverPartial(id, lines) { return chk(await sb.rpc('deliver_partial', { p_id: id, p_lines: lines })); },
      async requestInvoice(pickingId, note) { return chk(await sb.rpc('request_invoice', { p_picking: pickingId, p_note: note || '' })); },
      async cancelInvoice(id, reason) { chk(await sb.rpc('cancel_invoice_request', { p_id: id, p_reason: reason || '' })); },
      async attachInvoice(id, meta, files) {
        const p = { ...meta, via: 'app' };
        for (const k of ['xml', 'pdf']) {
          const f = files?.[k];
          if (!f) continue;
          const path = `${id}/${Date.now()}-${k}.${k}`;
          const { error } = await sb.storage.from('hddt').upload(path, f, { contentType: k === 'xml' ? 'text/xml' : 'application/pdf', upsert: false });
          if (error) throw new Error(viErr(error));
          p[k + '_path'] = path;
        }
        return chk(await sb.rpc('invoice_attach', { p_id: id, p }));
      },
      async invoiceFileUrl(path) { const { data, error } = await sb.storage.from('hddt').createSignedUrl(path, 300); if (error) throw new Error(viErr(error)); return data.signedUrl; },
      async saveCount(head, items) { return chk(await sb.rpc('save_count', { p_head: head, p_items: items })); },
      async countAction(id, action) { chk(await sb.rpc('count_action', { p_id: id, p_action: action })); },
      async closePeriod(row) { return chk(await sb.from('period_closings').insert(row).select().single()); },
      async saveCommissions(orderId, lines) { chk(await sb.rpc('save_commissions', { p_order_id: orderId, p_lines: lines })); },
      async savePickingOps(id, ops) { chk(await sb.rpc('save_picking_ops', { p_id: id, p_ops: ops })); },
      async payCommissions(lineIds, head) { return chk(await sb.rpc('pay_commissions', { p_line_ids: lineIds, p_head: head })); },
      async saveSetting(key, value) { chk(await sb.from('app_settings').upsert({ key, value }).select().single()); },
      // Bản 9.1: xem trước mã khách sẽ tự sinh (không tăng bộ đếm)
      async custCodeSuggest(name, provOld, prov) { return chk(await sb.rpc('customer_code_suggest', { p_name: name || '', p_prov_old: provOld || '', p_prov: prov || '' })); },
      async deleteCount(id) { chk(await sb.from('stock_counts').delete().eq('id', id).select().single()); },
      // Hoạt động, trao đổi, thông báo: ghi bảng; người nhận thông báo do trigger trong SQL bản 6.0 tạo
      async saveActivity(a) { const { id, ...r } = a; fillNN('activities', r); return id ? chk(await sb.from('activities').update(r).eq('id', id).select().single()) : chk(await sb.from('activities').insert(r).select().single()); },
      async doneActivity(id, feedback) { chk(await sb.rpc('done_activity', { p_id: id, p_feedback: feedback || '' })); },
      async deleteActivity(id) { chk(await sb.from('activities').delete().eq('id', id).select().single()); },
      async postMessage(m) {
        const row = { model: m.model, res_id: m.res_id, kind: m.kind, body: m.body || '' };
        if (m.values) row.values = m.values;
        return chk(await sb.from('messages').insert(row).select().single());
      },
      async uploadChatFile(file) {
        if (!file || file.size > 10 * 1024 * 1024) throw new Error('Tệp tối đa 10 MB');
        const u = (await sb.auth.getSession()).data.session?.user?.id;
        if (!u) throw new Error('Chưa đăng nhập');
        const safe = (file.name || 'tep').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-60) || 'tep';
        const path = `${u}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
        const { error } = await sb.storage.from('chatter').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (error) throw new Error(viErr(error));
        return { path, name: file.name || safe, type: file.type || 'application/octet-stream', size: file.size || 0 };
      },
      async chatFileUrl(path) {
        if (!path || /^(https:\/\/|data:)/.test(path)) return path || '';
        const cache = ((window.DMS ||= {})._chatUrlCache ||= new Map()), c = cache.get(path);
        if (c && c.exp > Date.now()) return c.url;
        const { data, error } = await sb.storage.from('chatter').createSignedUrl(path, 600);
        if (error) throw new Error(viErr(error));
        cache.set(path, { url: data.signedUrl, exp: Date.now() + 480e3 });
        return data.signedUrl;
      },
      async follow(model, res_id, on, profile_id) {
        const u = profile_id || (await sb.auth.getSession()).data.session?.user?.id;
        if (on) chk(await sb.from('followers').upsert({ model, res_id, profile_id: u }, { onConflict: 'model,res_id,profile_id' }).select());
        else chk(await sb.from('followers').delete().match({ model, res_id, profile_id: u }).select());
      },
      async markRead(ids) { const q = sb.from('notifications').update({ read: true }); chk(await (ids ? q.in('id', ids) : q.eq('read', false)).select()); },
      // 1.1.24 (SQL 24): chọn chủ đề nhận, máy nhận thông báo đẩy
      async notifyPrefs() { const r = await sb.from('notify_prefs').select('topic, in_app, push'); if (r.error) return null; return r.data; },
      async setNotifyPref(topic, in_app, push) { chk(await sb.from('notify_prefs').upsert({ topic, in_app, push, updated_at: new Date().toISOString() }, { onConflict: 'profile_id,topic' }).select()); },
      async pushDevices() { const r = await sb.from('push_subs').select('endpoint, device, created_at, last_ok_at'); return r.error ? [] : r.data; },
      async pushSubscribe(sub, device) { const k = sub.keys || {}; chk(await sb.rpc('push_subscribe', { p_endpoint: sub.endpoint, p_p256dh: k.p256dh || '', p_auth: k.auth || '', p_device: device || '' })); },
      async pushUnsubscribe(endpoint) { chk(await sb.rpc('push_unsubscribe', { p_endpoint: endpoint })); },
      async pushTest() { chk(await sb.rpc('push_test')); },
      async systemMetrics() {
        const t0 = performance.now();
        const r = await sb.rpc('system_metrics');
        const pingMs = Math.round(performance.now() - t0);
        if (r.error) return { ok: false, pingMs, error: r.error.message || '' };
        return { ok: true, pingMs, ...r.data };
      },
      async touchSession(info) {
        if (!info?.device_id) return;
        const now = Date.now();
        if (now - (D._touchAt || 0) < 180e3) return;
        D._touchAt = now;
        try {
          const r = await sb.rpc('touch_session', {
            p_device_id: info.device_id, p_device_label: info.device_label || '', p_platform: info.platform || '',
            p_browser: info.browser || '', p_screen: info.screen || '', p_app_version: info.app_version || ''
          });
          if (r?.error) D._touchAt = 0;
        } catch (_) { D._touchAt = 0; }
      },
      async listSessions(userId) {
        let q = sb.from('user_sessions').select('*').order('last_seen_at', { ascending: false }).limit(500);
        if (userId) q = q.eq('user_id', userId);
        const r = await q;
        return r.error ? [] : (r.data || []);
      },
      async removeSession(id) { chk(await sb.from('user_sessions').delete().eq('id', id).select()); },
      async reopenPeriod(id) { chk(await sb.from('period_closings').delete().eq('id', id).select().single()); },

      async exportAll() {
        // Tải song song (trước đây từng bảng một). Bảng chưa tạo thì bỏ qua
        const out = {};
        await Promise.all([...TABLES, 'activities', 'messages', 'followers'].map(async n => { try { out[n] = await all(n, n === 'profiles' ? 'created_at' : 'id'); } catch (_) { if (TABLES.includes(n)) out[n] = []; } }));
        this.logEvent('xuat_du_lieu', { label: 'Sao lưu toàn bộ dữ liệu' });
        return out;
      }
    };
  }

  // ===================== CHẠY THỬ =====================
  function demoAdapter() {
    const KEY = 'dolthai-demo-v5', SKEY = 'dolthai-demo-user';
    const REVOKE_KEY = 'leandms-demo-signout-all';
    // Bộ dữ liệu: 'ntk' = dữ liệu thật của NTK (file js/ntk-data.js chỉ có trên máy), 'sample' = dữ liệu mẫu cho kiểm thử, 'empty' = trống
    const DATASET = (() => { try { if (localStorage.getItem('leandms-sample') === '1') return 'sample'; } catch (_) { /* bỏ qua */ } return window.DMS_NTK_DATA ? 'ntk' : 'empty'; })();
    const ls = {
      get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
      set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* bỏ qua */ } },
      del(k) { try { localStorage.removeItem(k); } catch (_) { /* bỏ qua */ } }
    };
    let db, uid = ls.get(SKEY) || (() => { try { return sessionStorage.getItem(SKEY); } catch (_) { return null; } })();
    const save = () => ls.set(KEY, JSON.stringify(db));
    const clone = x => JSON.parse(JSON.stringify(x));
    const nowIso = () => new Date().toISOString();
    const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const nextId = t => (db.seq[t] = (db.seq[t] || 0) + 1);
    const me = () => db.profiles.find(p => p.id === uid && p.active);
    const isMgr = () => ['quan_ly', 'admin'].includes(me()?.role);
    const need = ok => { if (!me()) throw new Error('Phiên đăng nhập đã hết'); if (!ok) throw new Error(DENY); };
    const delay = v => new Promise(r => setTimeout(() => r(clone(v)), 40));
    const pad = n => String(n).padStart(5, '0');
    const canEditDoc = (type, d) => isMgr() || (d.created_by === uid && !DOC[type].final.includes(d.status));
    // Tồn theo sản phẩm, và (nếu truyền) theo vị trí, lô
    const onHand = (pid, loc, lot) => db.stock_moves.filter(m => m.product_id === pid && (loc == null || m.location_id === loc) && (lot == null || (m.lot || '') === lot)).reduce((s, m) => s + Number(m.qty), 0);
    const defLoc = () => Number(db.settings.default_location_id) || db.locations.find(l => l.active)?.id || 1;
    const quants = pid => {
      const m = new Map();
      db.stock_moves.filter(x => x.product_id === pid).forEach(x => { const k = x.location_id + '|' + (x.lot || ''); m.set(k, (m.get(k) || 0) + Number(x.qty)); });
      return [...m.entries()].map(([k, q]) => ({ location_id: Number(k.split('|')[0]), lot: k.split('|').slice(1).join('|'), qty: q }));
    };
    let authCb = () => {};

    // ----- Chốt sổ: ngày khoá = ngày cuối của kỳ chốt gần nhất -----
    const lockDate = () => db.period_closings.reduce((m, c) => (c.to_date > m ? c.to_date : m), '');
    const lockErr = () => new Error(`Sổ đã chốt đến ${fmtD(lockDate())}. Chứng từ trong kỳ đã chốt không sửa được, Quản lý mở lại kỳ nếu cần.`);
    const locked = date => !!date && !!lockDate() && String(date).slice(0, 10) <= lockDate();

    // ----- Trao đổi, người theo dõi, thông báo (giống mail.thread của Odoo) -----
    const TRACK = {
      order: { partner_name: 'Khách hàng', salesperson_id: 'Nhân viên bán hàng', order_date: 'Ngày đơn', total: 'Tổng tiền', note: 'Ghi chú' },
      purchase: { partner_name: 'Nhà cung cấp', order_date: 'Ngày đặt', expected_date: 'Dự kiến nhận', total: 'Tổng tiền', note: 'Ghi chú' },
      customer: { name: 'Tên', phone: 'Điện thoại', email: 'Email', address: 'Địa chỉ', note: 'Ghi chú' },
      supplier: { name: 'Tên', phone: 'Điện thoại', email: 'Email', address: 'Địa chỉ', tax_code: 'Mã số thuế', note: 'Ghi chú' },
      product: { name: 'Tên', sku: 'Mã', unit: 'Đơn vị', price: 'Giá bán', min_qty: 'Tồn tối thiểu', active: 'Đang bán', tracking: 'Theo dõi', categ_id: 'Danh mục', brand_id: 'Brand' }
    };
    const TABLE_MODEL = { customers: 'customer', suppliers: 'supplier', products: 'product', sales_programs: 'program' };
    // Bản 9.1: mã khách tự sinh <TỈNH>_<TÊN><STT><MM><YY>, STT đếm lại mỗi tháng (như trigger customers_auto_code, supabase/12)
    const codeTaken = v => db.customers.some(c => String(c.code || '').toLowerCase() === v.toLowerCase());
    function nextCustCode(c = {}, peek = false) {
      const [ym, mmyy] = vnYm(), base = custCodeBase(c.name, c.province_old, c.province);
      db.code_counters ||= {};
      let n = db.code_counters[ym] || 0, v;
      do { n++; v = custCodeFmt(base, n, mmyy); } while (codeTaken(v));
      if (!peek) db.code_counters[ym] = n;
      return v;
    }
    // Công nợ khách và tuổi đơn nợ cũ nhất (như customer_debt_state, supabase/11)
    function debtState(cid, skip) {
      const paid = db.payments.filter(p => p.customer_id === cid && ['ban_hang', 'hoan_khach'].includes(p.category)).reduce((s, p) => s + (p.direction === 'thu' ? 1 : -1) * Number(p.amount), 0);
      let run = 0, total = 0, oldest = null;
      db.orders.filter(o => o.partner_id === cid && o.id !== skip && DOC.order.counted.includes(o.status)).sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id)
        .forEach(o => { total += Number(o.total); run += Number(o.total); if (!oldest && run > paid + 0.5) oldest = o.order_date; });
      return { balance: total - paid, oldest, oldest_days: oldest ? Math.round((new Date(today()) - new Date(oldest)) / 864e5) : 0 };
    }
    function debtTerms(cid) {
      const pol = db.settings.debt_policy || {}, c = db.customers.find(x => x.id === cid) || {};
      const g = db.master_items.find(m => m.kind === 'nhom_khach' && m.name === c.cust_group)?.data || {};
      const pick = (...a) => a.find(x => x !== null && x !== undefined && x !== ''), thap = (v, tran) => (tran == null ? v : v == null || Number(tran) < Number(v) ? Number(tran) : v);
      return { mode: pol.mode || 'canh_bao', limit: pick(c.debt_limit, thap(pick(g.debt_limit, pol.limit), c.tran_no_tien)) ?? null, days: pick(c.debt_days, thap(pick(g.debt_days, pol.days), c.tran_no_ngay)) ?? null };
    }
    function programFits(p, c) {
      return (!(p.customer_ids || []).length || p.customer_ids.includes(c.id)) && (!(p.cust_groups || []).length || p.cust_groups.includes(c.cust_group))
        && (!(p.provinces || []).length || p.provinces.includes(c.province));
    }
    const resName = (model, id) => {
      if (!model) return '';
      const t = { order: 'orders', purchase: 'purchases', customer: 'customers', supplier: 'suppliers', product: 'products', picking: 'pickings', count: 'stock_counts', warranty: 'warranty_claims', program: 'sales_programs' }[model];
      const r = t && db[t].find(x => x.id === id);
      if (!r) return '';
      if (model === 'order' || model === 'purchase') return `${r.code} · ${r.partner_name}`;
      if (model === 'product') return `[${r.sku}] ${r.name}`;
      return r.code || r.name || '';
    };
    const followRaw = (model, res_id, pid) => {
      if (!model || !pid) return;
      if (!db.followers.some(f => f.model === model && f.res_id === res_id && f.profile_id === pid)) db.followers.push({ id: nextId('followers'), model, res_id, profile_id: pid });
    };
    const followersOf = (model, res_id) => db.followers.filter(f => f.model === model && f.res_id === res_id).map(f => f.profile_id);
    const mentionIds = body => db.profiles.filter(p => p.active && String(body || '').includes('@' + p.full_name)).map(p => p.id);
    const notifyRaw = (to, n) => [...new Set(to)].filter(pid => pid && pid !== n.author_id).forEach(pid =>
      db.notifications.push({ id: nextId('notifications'), profile_id: pid, read: false, ...n }));
    // Tin nhắn: comment báo cho người theo dõi + người được nhắc; ghi chú chỉ báo người được nhắc; thay đổi (tracking) báo người theo dõi
    function postRaw({ model, res_id, kind, body = '', values = null, at, by, to }) {
      const m = { id: nextId('messages'), model: model || null, res_id: res_id || null, res_name: resName(model, res_id), kind, body, values, author_id: by || uid, created_at: at || nowIso() };
      db.messages.push(m);
      const ment = mentionIds(body);
      const rcpt = to || (kind === 'note' ? ment : [...followersOf(model, res_id), ...ment]);
      notifyRaw(rcpt, { model: m.model, res_id: m.res_id, res_name: m.res_name, kind, body, values, author_id: m.author_id, created_at: m.created_at, message_id: m.id });
      return m;
    }
    const statusLabel = (type, st) => window.DMS?.DOCS?.[type]?.STATUS?.[st]?.label || st;
    const categFull = id => { const out = []; let c = db.product_categories.find(x => x.id === id), n = 0; while (c && n++ < 20) { out.unshift(c.name); c = c.parent_id ? db.product_categories.find(x => x.id === c.parent_id) : null; } return out.join(' / '); };
    const trackV = (k, v) => (k === 'salesperson_id' ? (db.profiles.find(p => p.id === v)?.full_name || '') : k === 'categ_id' ? (v ? categFull(v) : '') : k === 'brand_id' ? (v ? db.brands.find(b => b.id === v)?.name || '' : '') : v ?? '');
    const diffVals = (model, before, after) => Object.entries(TRACK[model] || {}).filter(([k]) => k in after && String(before[k] ?? '') !== String(after[k] ?? '')).map(([k, label]) => ({ f: k, label, old: trackV(k, before[k]), new: trackV(k, after[k]) }));

    // ----- Phiếu kho -----
    function newPicking(h, lines, status, at, by) {
      const id = nextId('pickings');
      const pk = {
        id, code: (h.type === 'nhap' ? 'PN' : h.type === 'noi_bo' ? 'CK' : 'PX') + pad(id), type: h.type, reason: h.reason,
        location_id: h.location_id || null, dest_location_id: h.dest_location_id || null,
        src_type: h.src_type || null, src_id: h.src_id || null, src_code: h.src_code || '', partner_name: h.partner_name || '',
        pick_date: h.pick_date || (at || nowIso()).slice(0, 10), status, done_at: null, note: h.note || '',
        created_by: by || uid, created_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso()
      };
      db.pickings.push(pk);
      followRaw('picking', id, by || uid);
      setPickingLines(pk, lines);
      return pk;
    }
    // Đặt lại dòng nhu cầu; nếu số lượng từng sản phẩm đổi thì bỏ chi tiết thao tác cũ (sẽ phân bổ lại)
    function setPickingLines(pk, lines) {
      const sig = arr => JSON.stringify(Object.entries(arr.reduce((m, l) => { if (l.product_id) m[l.product_id] = (m[l.product_id] || 0) + Number(l.qty); return m; }, {})).sort());
      const old = db.picking_items.filter(i => i.doc_id === pk.id);
      if (db.picking_ops && sig(old) !== sig(lines)) db.picking_ops = db.picking_ops.filter(o => o.doc_id !== pk.id);
      db.picking_items = db.picking_items.filter(i => i.doc_id !== pk.id);
      lines.forEach((l, k) => {
        const p = db.products.find(x => x.id === l.product_id);
        db.picking_items.push({ id: nextId('picking_items'), doc_id: pk.id, line_no: k + 1, product_id: l.product_id || null, product_name: l.product_name || p?.name || '', unit: l.unit || p?.unit || '', qty: Number(l.qty), unit_cost: Number(l.unit_cost || 0) });
      });
    }
    // ----- Chi tiết thao tác (như stock.move.line của Odoo): mỗi dòng = sản phẩm + vị trí + lô + số lượng -----
    const opsOf = pk => db.picking_ops.filter(o => o.doc_id === pk.id);
    function setOps(pk, ops) {
      db.picking_ops = db.picking_ops.filter(o => o.doc_id !== pk.id);
      ops.filter(o => Number(o.qty) > 0).forEach(o => db.picking_ops.push({ id: nextId('picking_ops'), doc_id: pk.id, product_id: Number(o.product_id), location_id: Number(o.location_id) || defLoc(), dest_location_id: o.dest_location_id ? Number(o.dest_location_id) : null, lot: String(o.lot || '').trim(), qty: Number(o.qty) }));
    }
    // Tự phân bổ: nhập vào vị trí mặc định (hàng theo lô lấy mã phiếu làm số lô);
    // xuất lấy từ các vị trí / lô đang còn hàng, lô cũ trước (FIFO); trả hàng thì đi ngược đúng vị trí, lô đã xuất / nhập
    function autoOps(pk) {
      const items = db.picking_items.filter(i => i.doc_id === pk.id && i.product_id);
      const out = [];
      items.forEach(it => {
        const p = db.products.find(x => x.id === it.product_id);
        let need = Number(it.qty);
        if (pk.type === 'noi_bo') { out.push({ product_id: it.product_id, location_id: pk.location_id || defLoc(), dest_location_id: pk.dest_location_id || defLoc(), lot: '', qty: need }); return; }
        if ((pk.reason === 'tra_ban' || pk.reason === 'tra_mua') && pk.src_type) {
          const sign = pk.reason === 'tra_ban' ? -1 : 1;
          const src = new Map();
          db.stock_moves.filter(m => m.src_type === pk.src_type && m.src_id === pk.src_id && m.product_id === it.product_id && Math.sign(m.qty) === sign).forEach(m => { const k = m.location_id + '|' + (m.lot || ''); src.set(k, (src.get(k) || 0) + Math.abs(m.qty)); });
          for (const [k, q] of src) { if (need <= 0) break; const take = Math.min(q, need); need -= take; out.push({ product_id: it.product_id, location_id: Number(k.split('|')[0]), lot: k.split('|').slice(1).join('|'), qty: take }); }
        }
        if (need > 0 && pk.type === 'nhap') { out.push({ product_id: it.product_id, location_id: pk.location_id || defLoc(), lot: p?.tracking === 'lot' ? pk.code : '', qty: need }); return; }
        if (need > 0) {
          const qs = quants(it.product_id).filter(q => q.qty > 0 && (!pk.location_id || q.location_id === pk.location_id)).sort((a, b) => a.lot.localeCompare(b.lot) || a.location_id - b.location_id);
          for (const q of qs) { if (need <= 1e-9) break; const take = Math.min(q.qty, need); need -= take; out.push({ product_id: it.product_id, location_id: q.location_id, lot: q.lot, qty: take }); }
          if (need > 1e-9) out.push({ product_id: it.product_id, location_id: pk.location_id || defLoc(), lot: '', qty: need });
        }
      });
      return out;
    }
    function checkOps(pk, ops) {
      const items = db.picking_items.filter(i => i.doc_id === pk.id && i.product_id);
      for (const it of items) {
        const got = ops.filter(o => o.product_id === it.product_id).reduce((a, o) => a + Number(o.qty), 0);
        if (Math.abs(got - Number(it.qty)) > 1e-9) throw new Error(`Chi tiết thao tác của "${it.product_name}" là ${got}, khác nhu cầu ${it.qty}. Sửa lại cho khớp hoặc bấm "Tự phân bổ".`);
        const p = db.products.find(x => x.id === it.product_id);
        if (p?.tracking === 'lot' && ops.some(o => o.product_id === it.product_id && !o.lot)) throw new Error(`"${it.product_name}" theo dõi theo lô: nhập số lô cho từng dòng chi tiết.`);
      }
      if (pk.type === 'noi_bo' && ops.some(o => !o.dest_location_id || o.dest_location_id === o.location_id)) throw new Error('Chuyển kho cần vị trí đi và vị trí đến khác nhau');
    }
    // Xác nhận phiếu: ghi sổ kho theo chi tiết thao tác; hàng nhập cập nhật giá vốn bình quân gia quyền (Odoo AVCO)
    function validatePicking(pk, at, by) {
      let ops = opsOf(pk);
      if (!ops.length) { setOps(pk, autoOps(pk)); ops = opsOf(pk); }
      checkOps(pk, ops);
      const items = db.picking_items.filter(i => i.doc_id === pk.id && i.product_id);
      items.forEach(l => {
        const p = db.products.find(x => x.id === l.product_id);
        if (!p) return;
        const q = Number(l.qty);
        let cost;
        if (pk.type === 'nhap') {
          cost = l.unit_cost > 0 ? Number(l.unit_cost) : p.cost;
          const oh = onHand(p.id);
          p.cost = Math.round(oh > 0 && oh + q > 0 ? (oh * p.cost + q * cost) / (oh + q) : cost);
        } else cost = p.cost;
        l.unit_cost = Math.round(cost);
        // Giá vốn trên dòng đơn bán = giá vốn lúc xuất kho thật (không phải lúc lập báo giá)
        if (pk.src_type === 'order' && pk.reason === 'ban') db.order_items.forEach(i => { if (i.doc_id === pk.src_id && i.product_id === p.id) i.unit_cost = Math.round(cost); });
        const mv = (qty, loc, lot) => db.stock_moves.push({
          id: nextId('stock_moves'), move_date: at || nowIso(), product_id: p.id, product_name: p.name, qty, unit_cost: Math.round(cost), location_id: loc, lot: lot || '',
          kind: pk.reason, picking_id: pk.id, count_id: null, ref_code: pk.code, src_type: pk.src_type, src_id: pk.src_id, src_code: pk.src_code, note: pk.note || '', created_by: by || uid
        });
        ops.filter(o => o.product_id === p.id).forEach(o => {
          if (pk.type === 'nhap') mv(Number(o.qty), o.location_id, o.lot);
          else if (pk.type === 'xuat') mv(-Number(o.qty), o.location_id, o.lot);
          else { mv(-Number(o.qty), o.location_id, o.lot); mv(Number(o.qty), o.dest_location_id, o.lot); }
        });
      });
      Object.assign(pk, { status: 'hoan_tat', done_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso() });
    }
    // Cân phiếu kho theo trạng thái chứng từ gốc (giống public.sync_doc_stock trong SQL)
    // Dịch vụ (bảo hành, lắp đặt, vận chuyển...) không có tồn kho: không sinh phiếu kho, không vào sổ kho
    const isSvc = pid => db.products.find(p => p.id === Number(pid))?.kind === 'dich_vu';
    const noSvc = (items, what) => { const x = items.find(i => i.product_id && isSvc(i.product_id)); if (x) throw new Error(`"${x.product_name || db.products.find(p => p.id === Number(x.product_id))?.name}" là dịch vụ, không có tồn kho nên không đưa vào ${what}.`); };
    function syncDoc(type, d, at, by) {
      const cfg = DOC[type];
      const items = db[cfg.items].filter(i => i.doc_id === d.id && i.product_id && !isSvc(i.product_id));
      const want = {}, val = {};
      // Đơn mua: phí ship và chiết khấu cả đơn chia theo giá trị từng dòng vào giá nhập (giá vốn = đúng số tiền phải trả)
      const allSub = db[cfg.items].filter(i => i.doc_id === d.id).reduce((s, i) => s + lineAmt(i.qty, i.price, i.discount), 0);
      // Thuế GTGT vào giá vốn khi không được khấu trừ (cài đặt vat_in_cost, mặc định có)
      const vatIn = db.settings.vat_in_cost !== false ? Number(d.vat_amount || 0) : 0;
      const k = type === 'purchase' && allSub > 0 ? (allSub + Number(d.shipping_fee || 0) - Number(d.discount || 0) + vatIn) / allSub : 1;
      items.forEach(i => { want[i.product_id] = (want[i.product_id] || 0) + Number(i.qty); val[i.product_id] = (val[i.product_id] || 0) + lineAmt(i.qty, i.price, i.discount) * k; });
      const have = {};
      db.stock_moves.filter(m => m.src_type === type && m.src_id === d.id).forEach(m => { have[m.product_id] = (have[m.product_id] || 0) + Number(m.qty); });
      const active = cfg.stockOn.includes(d.status);
      // Đơn bán "Đã xác nhận" đã giao 1 phần: giữ nguyên phần đã giao (giao theo lần, 8.4)
      const hold = type === 'order' && cfg.wait.includes(d.status);
      const main = [], rev = [];
      new Set([...Object.keys(want), ...Object.keys(have)].map(Number)).forEach(pid => {
        const diff = (active ? (want[pid] || 0) : 0) * cfg.sign - (have[pid] || 0);
        if (hold || Math.abs(diff) < 1e-9) return;
        const line = { product_id: pid, qty: Math.abs(diff), unit_cost: type === 'purchase' && want[pid] ? val[pid] / want[pid] : 0 };
        (diff * cfg.sign > 0 ? main : rev).push(line);
      });
      const src = { src_type: type, src_id: d.id, src_code: d.code, partner_name: d.partner_name, location_id: d.location_id || null };
      const pending = () => db.pickings.find(pk => pk.src_type === type && pk.src_id === d.id && pk.status === 'san_sang');
      if (main.length) {
        let pk = pending();
        if (pk) setPickingLines(pk, main); else pk = newPicking({ ...cfg.main, ...src }, main, 'san_sang', at, by);
        validatePicking(pk, at, by);
      }
      if (rev.length) validatePicking(newPicking({ ...cfg.rev, ...src, note: d.status === 'huy' ? 'Hoàn kho do huỷ ' + d.code : 'Điều chỉnh theo ' + d.code }, rev, 'san_sang', at, by), at, by);
      const pk = pending();
      if (cfg.wait.includes(d.status) && items.length) {
        // Phiếu chờ của đơn bán = phần còn lại (đặt - đã giao)
        const lines = Object.keys(want).map(pid => ({ product_id: +pid, qty: hold ? want[pid] + (have[pid] || 0) : want[pid], unit_cost: type === 'purchase' ? val[pid] / want[pid] : 0 })).filter(l => l.qty > 1e-9);
        if (!lines.length) { if (pk) Object.assign(pk, { status: 'huy', updated_by: by || uid, updated_at: at || nowIso() }); }
        else if (pk) setPickingLines(pk, lines);
        else newPicking({ ...cfg.main, ...src, pick_date: type === 'purchase' ? (d.expected_date || d.order_date) : d.order_date }, lines, 'san_sang', at, by);
      } else if (pk) Object.assign(pk, { status: 'huy', updated_by: by || uid, updated_at: at || nowIso() });
    }
    // ----- Hoa hồng -----
    const nameOfProfile = id => db.profiles.find(p => p.id === id)?.full_name || '';
    function defaultComm(profileId) {
      const plan = db.commission_plans.find(p => p.active && p.is_default && p.applies_to !== 'ctv');
      return plan ? [{ recipient_type: 'nhan_vien', profile_id: profileId, base: plan.base, rate: plan.rate, plan_id: plan.id }] : [];
    }
    function setCommLines(o, lines) {
      const keep = db.order_commissions.filter(l => l.doc_id === o.id && l.payment_id);
      db.order_commissions = db.order_commissions.filter(l => l.doc_id !== o.id || l.payment_id);
      (lines || []).filter(l => !l.payment_id).forEach(l => {
        if (!(Number(l.rate) >= 0 && Number(l.rate) <= 100)) throw new Error('Tỷ lệ hoa hồng phải từ 0 đến 100%');
        const ag = l.recipient_type === 'ctv' ? db.agents.find(a => a.id === Number(l.agent_id)) : null;
        if (l.recipient_type === 'ctv' && !ag) throw new Error('Chọn cộng tác viên hưởng hoa hồng');
        if (l.recipient_type !== 'ctv' && !db.profiles.find(p => p.id === l.profile_id)) throw new Error('Chọn nhân viên hưởng hoa hồng');
        db.order_commissions.push({
          id: nextId('order_commissions'), doc_id: o.id, recipient_type: l.recipient_type === 'ctv' ? 'ctv' : 'nhan_vien',
          profile_id: l.recipient_type === 'ctv' ? null : l.profile_id, agent_id: ag ? ag.id : null,
          recipient_name: ag ? ag.name : nameOfProfile(l.profile_id), base: l.base === 'lai_gop' ? 'lai_gop' : 'doanh_thu', rate: Number(l.rate),
          plan_id: l.plan_id || null, note: l.note || '', payment_id: null, paid_amount: null, paid_at: null
        });
      });
      return keep;
    }
    function payCommRaw(ids, head, at, by) {
      const lines = db.order_commissions.filter(l => ids.includes(l.id));
      if (!lines.length) throw new Error('Chưa chọn dòng hoa hồng nào');
      const key = l => l.recipient_type + ':' + (l.profile_id || l.agent_id);
      if (new Set(lines.map(key)).size > 1) throw new Error('Mỗi lần chi cho 1 người hưởng');
      let total = 0;
      lines.forEach(l => {
        const o = db.orders.find(x => x.id === l.doc_id);
        if (l.payment_id) throw new Error('Có dòng đã chi rồi');
        if (!o || o.status === 'huy' || !DOC.order.counted.includes(o.status)) throw new Error('Có dòng thuộc đơn chưa xác nhận hoặc đã huỷ');
        const paid = window.DMS?.allocPaid ? (window.DMS.allocPaid('customer', db.orders, db.payments, DOC.order.counted)[o.id] || 0) : db.payments.filter(x => x.order_id === o.id).reduce((a, x) => a + Number(x.amount), 0);
        if (paid < Number(o.total) - 0.5) throw new Error(`Đơn ${o.code} chưa thu đủ tiền, chưa chi hoa hồng được`);
        l._amt = commAmt(l, o, db.order_items.filter(i => i.doc_id === o.id));
        total += l._amt;
      });
      if (!(total > 0)) throw new Error('Tổng hoa hồng bằng 0');
      const pay = addPaymentRaw({ pay_date: head.pay_date || (at || nowIso()).slice(0, 10), direction: 'chi', category: 'hoa_hong', partner_name: lines[0].recipient_name, amount: total, method: head.method || 'chuyen_khoan', note: head.note || `Chi hoa hồng ${lines.length} đơn` }, at, by);
      lines.forEach(l => { l.payment_id = pay.id; l.paid_amount = l._amt; l.paid_at = at || nowIso(); delete l._amt; });
      return pay;
    }
    const log = (type, doc_id, action, from_status, to_status, at, by) => {
      db.doc_history.push({ id: nextId('doc_history'), doc_type: type, doc_id, action, from_status, to_status, changed_by: by || uid, changed_at: at || nowIso() });
      if (action === 'tao') followRaw(type, doc_id, by || uid);
      if (at === undefined && action === 'doi_trang_thai' && from_status !== to_status) {
        const nm = resName(type, doc_id);
        notifyRaw(followersOf(type, doc_id), { model: type, res_id: doc_id, res_name: nm, kind: 'tracking', body: '', values: [{ f: 'status', label: 'Trạng thái', old: statusLabel(type, from_status), new: statusLabel(type, to_status) }], author_id: by || uid, created_at: nowIso() });
      }
    };

    function saveDocRaw(type, head, items, at, by) {
      const cfg = DOC[type];
      if (!items.length) throw new Error('Chứng từ cần ít nhất 1 dòng hàng');
      if (items.some(i => !(Number(i.qty) > 0))) throw new Error('Số lượng phải lớn hơn 0');
      if (items.some(i => !(Number(i.price) >= 0))) throw new Error('Đơn giá không được âm');
      if (items.some(i => !(Number(i.discount || 0) >= 0 && Number(i.discount || 0) <= 100))) throw new Error('Chiết khấu dòng phải từ 0 đến 100%');
      const sub = items.reduce((s, i) => s + lineAmt(i.qty, i.price, i.discount), 0);
      const ship = +head.shipping_fee || 0, disc = +head.discount || 0;
      // Hạn mức chiết khấu nhân viên được tự cho (Quản lý không giới hạn)
      let needApproval = '';
      if (type === 'order' && by === undefined && !isMgr()) {
        const max = Number(db.settings.staff_max_discount ?? 10);
        // Cùng một hàm với khung cảnh báo trên màn đơn (D.discountCheck ở core.js): chiết khấu theo bảng giá / chính sách không tính vào hạn mức.
        // Vượt hạn mức: không chặn mà đánh dấu chờ Quản lý duyệt giá; chưa duyệt thì không chốt đơn được
        const chk = window.DMS.discountCheck(head.partner_id || null, items, head.order_date, disc, max);
        if (chk.over) needApproval = `Chiết khấu ${window.DMS.pctTxt(chk.totalPct)}% vượt mức được phép ${window.DMS.pctTxt(chk.allowedPct)}% (hạn mức nhân viên ${max}%, ngoài bảng giá và chính sách)`;
      }
      const h = {
        order_date: head.order_date, partner_id: head.partner_id || null, partner_name: String(head.partner_name).trim(),
        phone: head.phone || '', address: head.address || '', subtotal: sub, shipping_fee: ship, discount: disc,
        total: Math.max(sub + ship - disc, 0), note: head.note || '', location_id: head.location_id ? Number(head.location_id) : null
      };
      // Như trigger orders_don_vi (supabase/39)
      if (type === 'order') { const c = db.customers.find(x => x.id === h.partner_id); h.don_vi = c?.don_vi || null; if (!h.location_id && h.don_vi) h.location_id = db.locations.find(l => l.active && l.don_vi === h.don_vi)?.id || null; }
      // Đơn mua: thuế GTGT ghi riêng (số tiền thuế theo hoá đơn), tổng phải trả = tiền hàng + ship - CK + thuế
      if (type === 'purchase') { const vat = Math.max(0, Math.round(Number(head.vat_amount) || 0)); h.vat_rate = Number(head.vat_rate) || 0; h.vat_amount = vat; h.total = Math.max(sub + ship - disc + vat, 0); }
      if (type === 'purchase') h.expected_date = head.expected_date || null;
      if (type === 'order') {
        const cur = head.id ? db.orders.find(x => x.id === head.id) : null;
        const was = cur ? (cur.salesperson_id || cur.created_by) : (by || uid);
        // Bản 8.9: Quản lý tạo đơn không chọn nhân viên thì ghi cho người phụ trách khách (như guard_salesperson, supabase/10)
        const cs = !cur && (by !== undefined || isMgr()) ? db.customers.find(c => c.id === Number(head.partner_id))?.salesperson_id : null;
        const sp = head.salesperson_id || cs || was;
        if (sp !== was && by === undefined && !isMgr()) throw new Error('Chỉ Quản lý đổi được nhân viên bán hàng');
        if (!db.profiles.some(p => p.id === sp && (p.active || sp === was))) throw new Error('Nhân viên bán hàng không hợp lệ hoặc đã bị khoá');
        h.salesperson_id = sp;
      }
      let d; const keepCost = {}, keepNotes = {};
      if (head.id) {
        d = db[cfg.table].find(x => x.id === head.id);
        if (!d) throw new Error('Không tìm thấy chứng từ');
        // Hai người cùng sửa: người lưu sau phải tải lại (giống save_doc bản 7.0)
        if (head.expected_updated_at && d.updated_at && head.expected_updated_at !== d.updated_at) throw new Error('Chứng từ vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.');
        if (d.status !== cfg.first && (locked(d.order_date) || locked(h.order_date))) throw lockErr();
        // Đổi khách / NCC khi đơn đã có phiếu thu chi: công nợ 2 bên sẽ lệch, phải xử lý phiếu trước
        const fkPay = type === 'order' ? 'order_id' : 'purchase_id';
        if ((d.partner_id || null) !== (h.partner_id || null) && db.payments.some(x => x[fkPay] === d.id)) throw new Error(`Đơn đã có phiếu ${type === 'order' ? 'thu' : 'chi'}, không đổi ${type === 'order' ? 'khách hàng' : 'nhà cung cấp'} được. Xoá hoặc chuyển phiếu trước.`);
        // Đơn bán đã chốt: giá, chiết khấu chỉ Quản lý sửa (giống save_doc bản 7.0)
        if (type === 'order' && by === undefined && !isMgr() && d.status !== cfg.first && priceSig(db.order_items.filter(i => i.doc_id === d.id), d.discount) !== priceSig(items, disc))
          throw new Error('Đơn đã chốt: giá, chiết khấu chỉ Quản lý sửa được. Cần đổi thì nhờ Quản lý hoặc huỷ đơn rồi lập lại.');
        if (type === 'purchase' && by === undefined && !isMgr() && d.status !== cfg.first) {
          const old = db[cfg.items].filter(i => i.doc_id === d.id);
          const sig = arr => JSON.stringify(arr.map(i => [i.product_id || i.product_name, Number(i.price), Number(i.discount || 0)]).sort());
          if (sig(old) !== sig(items) || Number(d.shipping_fee || 0) !== ship || Number(d.discount || 0) !== disc) throw new Error('Đơn mua đã đặt hàng: giá, chiết khấu, phí ship chỉ Quản lý sửa được (ảnh hưởng giá vốn).');
        }
        const changed = diffVals(type, d, h);
        Object.assign(d, h, { updated_by: by || uid, updated_at: at || nowIso() });
        if (changed.length && at === undefined) postRaw({ model: type, res_id: d.id, kind: 'tracking', values: changed, by });
        // Đơn đã xuất kho: giữ giá vốn đã ghi của từng sản phẩm, không lấy lại theo giá vốn hôm sửa
        if (type === 'order' && cfg.stockOn.includes(d.status)) db[cfg.items].forEach(i => { if (i.doc_id === d.id && i.product_id) keepCost[i.product_id] = i.unit_cost; });
        if (type === 'order') db.order_items.forEach(i => { if (i.doc_id === d.id && i.note) keepNotes[i.line_no] = i; });
        db[cfg.items] = db[cfg.items].filter(i => i.doc_id !== d.id);
        log(type, d.id, 'sua', d.status, d.status, at, by);
      } else {
        const id = nextId(cfg.table);
        d = { id, code: cfg.prefix + pad(id), status: cfg.first, ...h, created_by: by || uid, created_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso() };
        db[cfg.table].push(d);
        log(type, id, 'tao', null, cfg.first, at, by);
      }
      items.forEach((i, k) => {
        const p = db.products.find(x => x.id === i.product_id);
        const previous = keepNotes[k + 1];
        const sameProduct = previous && (previous.product_id || previous.product_name) === (i.product_id || i.product_name);
        const note = 'note' in i ? String(i.note ?? '').trim().slice(0, 500) : sameProduct ? previous.note : '';
        db[cfg.items].push({
          ...(type === 'order' ? { note } : {}),
          id: nextId(cfg.items), doc_id: d.id, line_no: k + 1, product_id: i.product_id || null, product_name: i.product_name, unit: i.unit || '',
          qty: Number(i.qty), price: Number(i.price), discount: Math.round(Number(i.discount || 0) * 1e8) / 1e8, price_rule: String(i.price_rule || '').slice(0, 200),
          unit_cost: type === 'order' ? (keepCost[i.product_id] ?? (p?.cost || 0)) : Math.round(Number(i.price) * (1 - (Number(i.discount) || 0) / 100) * (sub > 0 ? (sub + ship - disc + (db.settings.vat_in_cost !== false ? Number(h.vat_amount || 0) : 0)) / sub : 1)), amount: lineAmt(i.qty, i.price, i.discount)
        });
      });
      if (type === 'order') {
        // Giá ngoài chính sách: giữ "đã duyệt" nếu giá không đổi so với lúc duyệt, đổi giá thì phải duyệt lại
        const sig = priceSig(items, disc);
        if (needApproval && d.status === 'moi' && !(d.approval_state === 'duyet' && d.approval_sig === sig)) {
          if (d.approval_state !== 'can_duyet') {
            Object.assign(d, { approval_state: 'can_duyet', approval_note: needApproval, approval_sig: sig });
            postRaw({ model: 'order', res_id: d.id, kind: 'note', body: 'Gửi Quản lý duyệt giá: ' + needApproval, to: db.profiles.filter(p => p.role === 'quan_ly' && p.active).map(p => p.id) });
          } else d.approval_sig = sig;
        } else if (!needApproval && d.approval_state === 'can_duyet' && d.approval_note !== 'Đề nghị ghi số') Object.assign(d, { approval_state: null, approval_note: '' });
        stageLog(d, at, by);
        const creator = d.salesperson_id || by || d.created_by;
        if (!head.id && (head.commissions === undefined || (by === undefined && !isMgr()))) setCommLines(d, defaultComm(creator));
        else if (head.commissions !== undefined && (by !== undefined || isMgr())) setCommLines(d, head.commissions);
      }
      if (head.id) syncDoc(type, d, at, by);
      return d;
    }
    function setStatusRaw(type, d, status, at, by) {
      const cfg = DOC[type];
      if (locked(d.order_date) && cfg.counted.includes(d.status) !== cfg.counted.includes(status)) throw lockErr();
      if (type === 'order' && cfg.counted.includes(d.status) && !cfg.counted.includes(status) && db.order_commissions.some(l => l.doc_id === d.id && l.payment_id))
        throw new Error('Đơn đã chi hoa hồng, không huỷ hay mở lại được. Thu hồi hoa hồng trước (xoá phiếu chi hoa hồng ở Phiếu thu chi) rồi làm lại.');
      if (type === 'order' && d.status === 'moi' && !['moi', 'huy'].includes(status)) {
        if (d.approval_state === 'can_duyet' && d.approval_note === 'Đề nghị ghi số') throw new Error('Đơn đang chờ Quản lý xác nhận ghi số.');
        if (d.approval_state === 'tu_choi' && /^(Yêu cầu sửa đơn|Từ chối ghi số): /.test(d.approval_note)) throw new Error('Đơn cần sửa hoặc đã bị từ chối. Gửi lại đề nghị ghi số sau khi xử lý.');
      }
      if (type === 'order' && d.status === 'moi' && !['moi', 'huy'].includes(status) && d.approval_state === 'can_duyet') {
        if (by === undefined && !isMgr()) throw new Error('Đơn có giá ngoài chính sách đang chờ Quản lý duyệt, chưa chốt được.');
        Object.assign(d, { approval_state: 'duyet', approval_by: by || uid, approval_at: at || nowIso() });
      }
      const from = d.status;
      Object.assign(d, { status, updated_by: by || uid, updated_at: at || nowIso() });
      if (type === 'order' && status !== 'huy') d.lost_reason = d.lost_reason && status === from ? d.lost_reason : '';
      log(type, d.id, 'doi_trang_thai', from, status, at, by);
      syncDoc(type, d, at, by);
      if (type === 'order') stageLog(d, at, by);
    }
    // Nhật ký giai đoạn: mỗi lần đổi giai đoạn ghi 1 dòng (giờ vào, ai chuyển); không ai sửa được
    function stageLog(d, at, by) {
      const k = stageKey(d), last = db.order_stages.filter(x => x.doc_id === d.id).pop();
      if (last && last.stage === k) return;
      db.order_stages.push({ id: nextId('order_stages'), doc_id: d.id, stage: k, at: at || nowIso(), by: by || uid });
    }
    function addPaymentRaw(row, at, by) {
      if (!(Number(row.amount) > 0)) throw new Error('Số tiền phải lớn hơn 0');
      if (locked(row.pay_date)) throw lockErr();
      const id = nextId('payments');
      const p = { id, code: (row.direction === 'thu' ? 'PT' : 'PC') + pad(id), category: row.direction === 'thu' ? 'ban_hang' : 'mua_hang', ...pickFields('payments', row), created_by: by || uid, created_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso() };
      db.payments.push(p);
      return p;
    }
    function manualPickingRaw(head, items, status, at, by) {
      if (!items.length) throw new Error('Phiếu cần ít nhất 1 dòng hàng');
      noSvc(items, 'phiếu kho');
      const pk = newPicking({ type: head.type, reason: head.reason, partner_name: head.partner_name, pick_date: head.pick_date, note: head.note, location_id: head.location_id, dest_location_id: head.dest_location_id }, items, status || 'nhap', at, by);
      if (head.ops) setOps(pk, head.ops);
      return pk;
    }
    function countRaw(head, items, at, by) {
      const id = nextId('stock_counts');
      const c = { id, code: 'KK' + pad(id), count_date: head.count_date || (at || nowIso()).slice(0, 10), status: 'nhap', note: head.note || '', applied_at: null, created_by: by || uid, created_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso() };
      db.stock_counts.push(c);
      setCountLines(c, items);
      return c;
    }
    function setCountLines(c, items) {
      noSvc(items, 'phiếu kiểm kê');
      const old = db.count_items.filter(i => i.doc_id === c.id);
      db.count_items = db.count_items.filter(i => i.doc_id !== c.id);
      items.forEach((l, k) => {
        const p = db.products.find(x => x.id === l.product_id);
        const loc = Number(l.location_id) || defLoc(), lot = String(l.lot || '').trim();
        const cq = l.counted_qty == null || l.counted_qty === '' ? null : Number(l.counted_qty);
        // Số đếm không đổi so với lần lưu trước: giữ số tồn hệ thống của lúc đếm
        const o = old.find(x => x.product_id === l.product_id && x.location_id === loc && (x.lot || '') === lot);
        const sys = o && cq != null && o.counted_qty === cq && o.counted_at ? o.system_qty : onHand(l.product_id, loc, lot);
        db.count_items.push({ id: nextId('count_items'), doc_id: c.id, line_no: k + 1, product_id: l.product_id, product_name: p?.name || l.product_name || '', unit: p?.unit || '', location_id: loc, lot, system_qty: sys, counted_qty: cq, counted_at: cq == null ? null : (o && o.counted_qty === cq && o.counted_at) || nowIso(), unit_cost: p?.cost || 0 });
      });
    }
    function applyCountRaw(c, at, by) {
      db.count_items.filter(i => i.doc_id === c.id && i.counted_qty != null).forEach(l => {
        const p = db.products.find(x => x.id === l.product_id);
        if (!p) return;
        // Chênh lệch = số đếm - tồn hệ thống lúc đếm; giao dịch phát sinh sau lúc đếm giữ nguyên
        if (!l.counted_at) l.system_qty = onHand(p.id, l.location_id, l.lot || '');
        l.unit_cost = p.cost;
        const diff = l.counted_qty - l.system_qty;
        if (Math.abs(diff) < 1e-9) return;
        db.stock_moves.push({ id: nextId('stock_moves'), move_date: at || nowIso(), product_id: p.id, product_name: p.name, qty: diff, unit_cost: p.cost, location_id: l.location_id, lot: l.lot || '', kind: 'kiem_ke', picking_id: null, count_id: c.id, ref_code: c.code, src_type: null, src_id: null, src_code: '', note: c.note || '', created_by: by || uid });
      });
      Object.assign(c, { status: 'da_ap_dung', applied_at: at || nowIso(), updated_by: by || uid, updated_at: at || nowIso() });
    }
    const engine = {
      saveDoc: saveDocRaw, setStatus: setStatusRaw, addPayment: addPaymentRaw,
      picking: (h, items, at, by) => { const pk = manualPickingRaw(h, items, 'nhap', at, by); validatePicking(pk, at, by); return pk; },
      quants, onHand,
      count: (h, items, apply, at, by) => { const c = countRaw(h, items, at, by); if (apply) applyCountRaw(c, at, by); return c; },
      payComm: (ids, head, at, by) => payCommRaw(ids, head, at, by),
      lineAmt, commAmt, nextId,
      note: (model, res_id, body, at, by) => postRaw({ model, res_id, kind: 'note', body, at, by }),
      close: row => db.period_closings.push({ id: nextId('period_closings'), ...row })
    };

    function seedMail() {
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
      const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
      const act = (model, res_id, type, summary, due, user, by, note = '') => {
        db.activities.push({ id: nextId('activities'), model, res_id, res_name: resName(model, res_id), type, summary, note, due_date: due, user_id: user, created_by: by, created_at: ago(30) });
        followRaw(model, res_id, user);
      };
      const ords = db.orders.slice().sort((a, b) => b.id - a.id);
      const o1 = ords.find(o => o.status === 'da_xac_nhan') || ords[0];
      const o2 = ords.find(o => o.status === 'dang_giao') || ords[1];
      const o3 = ords.find(o => o.status === 'hoan_tat') || ords[2];
      const pu = db.purchases.slice().sort((a, b) => b.id - a.id).find(x => x.status === 'da_dat') || db.purchases[0];
      const low = db.products.find(x => x.active);
      if (o1) act('order', o1.id, 'call', 'Gọi khách xác nhận giờ giao', day(0), o1.created_by, 'u1');
      if (o2) act('order', o2.id, 'todo', 'Kiểm tra đơn vị vận chuyển đã lấy hàng', day(-2), o2.created_by, 'u1');
      if (o3) act('order', o3.id, 'call', 'Nhắc khách thanh toán phần còn lại', day(-4), 'u1', 'u1');
      if (pu) act('purchase', pu.id, 'email', 'Hỏi NCC lịch giao hàng', day(2), 'u1', 'u1');
      if (low) act('product', low.id, 'todo', 'Đặt thêm hàng trước đợt khuyến mãi', day(5), 'u1', 'u2');
      act(null, null, 'remind', 'Chốt sổ tháng trước', day(1), 'u1', 'u1');
      act(null, null, 'meeting', 'Họp đầu tuần với nhóm bán hàng', day(3), 'u2', 'u1');
      if (o1) {
        followRaw('order', o1.id, 'u1');
        postRaw({ model: 'order', res_id: o1.id, kind: 'note', body: '@Nguyễn Minh Quân khách xin giảm thêm 5% nếu lấy thêm 2 cái, anh duyệt giúp em.', at: ago(5), by: o1.created_by === 'u1' ? 'u2' : o1.created_by });
        postRaw({ model: 'order', res_id: o1.id, kind: 'comment', body: 'Đã gọi khách, hẹn giao chiều mai.', at: ago(2), by: o1.created_by === 'u1' ? 'u3' : o1.created_by });
      }
      if (pu) postRaw({ model: 'purchase', res_id: pu.id, kind: 'comment', body: 'NCC báo hàng về trễ 2 ngày do kẹt xe ở cảng.', at: ago(20), by: 'u1' });
      if (o2) notifyRaw(['u1', 'u2', 'u3'], { model: 'order', res_id: o2.id, res_name: resName('order', o2.id), kind: 'tracking', body: '', values: [{ f: 'status', label: 'Trạng thái', old: statusLabel('order', 'da_xac_nhan'), new: statusLabel('order', 'dang_giao') }], author_id: 'u3', created_at: ago(8) });
    }
    const MAIL = ['activities', 'messages', 'followers', 'notifications'];

    // Gắn danh mục cho sản phẩm chưa có (all = phân lại cả sản phẩm đã có danh mục)
    function autoCateg(all = false) {
      const C = window.DMS_CATEG; if (!C) return 0;
      db.product_categories ||= [];
      const at = nowIso();
      const make = r => ({ id: nextId('product_categories'), ...r, created_by: 'u1', created_at: at, updated_by: 'u1', updated_at: at });
      let n = 0;
      db.products.forEach(p => { if (all || !p.categ_id) { const id = C.ensurePathSync(db.product_categories, C.classify(p), make); if (p.categ_id !== id) { p.categ_id = id; n++; } } });
      return n;
    }
    function fresh() {
      db = { version: 5, dataset: DATASET, seedRev: 4, warranty_claims: [], feedback: [], product_categories: [], brands: [], pricelists: [], pricelist_items: [], order_stages: [], customer_stages: [], activities: [], messages: [], followers: [], notifications: [], seq: {}, profiles: [], customers: [], suppliers: [], products: [], orders: [], order_items: [], purchases: [], purchase_items: [], pickings: [], picking_items: [], stock_counts: [], count_items: [], stock_moves: [], payments: [], period_closings: [], doc_history: [], discount_rules: [], agents: [], commission_plans: [], order_commissions: [], locations: [], picking_ops: [], settings: { staff_max_discount: 10, default_location_id: 1 } };
      window.DMS_DEMO_SEED(db, engine, DATASET);
      // Dữ liệu mẫu (kiểm thử) mới có brand, bảng giá, trao đổi mẫu; dữ liệu thật không thêm gì tự chế
      if (DATASET === 'sample') { window.DMS_DEMO_CATALOG?.(db, { nextId }); seedMail(); }
      else [['order', 'orders'], ['purchase', 'purchases'], ['customer', 'customers'], ['supplier', 'suppliers'], ['product', 'products']].forEach(([m, t]) => db[t].forEach(r => followRaw(m, r.id, r.created_by)));
      autoCateg();
      save();
    }
    try { db = JSON.parse(ls.get(KEY) || 'null'); } catch (_) { db = null; }
    if (!db || db.version !== 5 || (db.dataset || 'sample') !== DATASET) fresh();
    else if (db.orders.some(o => !o.salesperson_id)) { db.orders.forEach(o => { o.salesperson_id ||= o.created_by; }); save(); }
    // Dữ liệu NTK nạp lại từ file khi đổi seedRev: 2 = tách mã dịch vụ (bản 6.5); 3 = bản 8.8, chỉ dữ liệu Excel + người phụ trách bản thật, bỏ đơn làm thử trên máy; 4 = bản 8.9, đơn ghi cho người phụ trách khách
    if (db && DATASET === 'ntk' && db.seedRev !== 4) fresh();
    // Bản 8.8: tỉnh cũ → tỉnh mới (giữ tên cũ ở province_old), như trigger customers_chuan_tinh (supabase/09)
    if (db && !db.tinh88 && window.DMS?.chuanTinh) { db.customers.forEach(c => Object.assign(c, window.DMS.chuanTinh(c.province, c.province_old || (window.DMS.tinhMoiCua(c.province) ? c.province : '')))); db.tinh88 = 1; save(); }
    if (db) { db.warranty_claims ||= []; db.feedback ||= []; if (db.products.some(p => !p.kind)) { db.products.forEach(p => { p.kind ||= 'hang_hoa'; }); save(); } }
    // Bản 6.3: brand, bảng giá, nhật ký giai đoạn đơn, vòng đời khách
    if (db && !db.order_stages) {
      ['brands', 'pricelists', 'pricelist_items', 'order_stages', 'customer_stages'].forEach(k => { db[k] ||= []; });
      const map = { tao: 'bao_gia', moi: 'bao_gia', da_xac_nhan: 'don_ban', dang_giao: 'xuat_kho', hoan_tat: 'da_giao', huy: 'huy' };
      db.doc_history.filter(h => h.doc_type === 'order').sort((a, b) => a.changed_at.localeCompare(b.changed_at)).forEach(h => {
        const k = h.action === 'tao' ? 'bao_gia' : h.action === 'doi_trang_thai' ? map[h.to_status] : null;
        const last = db.order_stages.filter(x => x.doc_id === h.doc_id).pop();
        if (k && (!last || last.stage !== k)) db.order_stages.push({ id: nextId('order_stages'), doc_id: h.doc_id, stage: k, at: h.changed_at, by: h.changed_by });
      });
      window.DMS_DEMO_CATALOG?.(db, { nextId });
      save();
    }
    // Bản 9.2: dữ liệu chạy thử cũ chưa có cờ Xem lợi nhuận: cấp cho Quản lý mẫu đầu tiên để thử đủ tính năng
    if (db && db.profiles && !db.profiles.some(p => 'see_margin' in p)) { const u1 = db.profiles.find(p => p.role === 'quan_ly'); if (u1) { u1.see_margin = true; save(); } }
    // Bản chạy thử cũ còn tên mẫu: đổi sang danh sách người dùng của nhóm, giữ nguyên dữ liệu
    if (db && window.DMS_DEMO_USERS && !db.profiles.some(p => p.id === 'u5')) {
      window.DMS_DEMO_USERS.forEach(u => { const p = db.profiles.find(x => x.id === u.id); if (p) Object.assign(p, { full_name: u.full_name, email: u.email, role: u.role }); else db.profiles.push({ ...u, active: true, created_at: new Date().toISOString() }); });
      db.seq.profiles = Math.max(db.seq.profiles || 0, db.profiles.length);
      ['order_commissions'].forEach(t => (db[t] || []).forEach(l => { if (l.profile_id) l.recipient_name = db.profiles.find(p => p.id === l.profile_id)?.full_name || l.recipient_name; }));
      save();
    }
    else if (MAIL.some(k => !db[k])) {
      MAIL.forEach(k => { db[k] ||= []; });
      [['order', 'orders'], ['purchase', 'purchases'], ['picking', 'pickings'], ['customer', 'customers'], ['supplier', 'suppliers'], ['product', 'products']].forEach(([m, t]) => db[t].forEach(r => followRaw(m, r.id, r.created_by)));
      seedMail(); save();
    }
    const demoAdmin = window.DMS_DEMO_USERS?.find(u => u.id === 'demo-admin');
    if (demoAdmin && !db.profiles.some(p => p.id === demoAdmin.id || p.email === demoAdmin.email)) {
      db.profiles.push({ ...demoAdmin, active: true, created_at: nowIso() });
      save();
    }
    // Bản 6.6: danh mục sản phẩm cha / con kiểu Odoo; dữ liệu cũ tự phân nhóm 1 lần theo tên sản phẩm
    if (db && !db.product_categories) { db.product_categories = []; autoCateg(); save(); }
    // Bản 6.8: lương thưởng Sales (viếng thăm, chỉ tiêu tháng, bảng lương)
    if (db) ['sales_visits', 'sales_targets', 'payroll_runs', 'inventory_counts'].forEach(k => { db[k] ||= []; });
    // Bản 9.0: như supabase/11 (loại hình 3 giá trị, mã khách tự sinh, danh mục cấu hình được, chính sách công nợ)
    if (db && !db.v90) {
      T90L.forEach(k => { db[k] ||= []; });
      db.customers.forEach(c => { if (!c.party_type || c.party_type === 'to_chuc') c.party_type = c.tax_code ? 'cong_ty' : 'ho_kinh_doanh'; });
      // Như supabase/11: khách cũ chưa có mã nhận mã KH00001... (bản 9.1 chỉ đổi cách sinh mã cho khách mới)
      let kn = Math.max(0, ...db.customers.map(c => Number((/^KH(\d+)$/.exec(c.code || '') || [])[1] || 0)));
      db.customers.slice().sort((a, b) => a.id - b.id).forEach(c => { if (!String(c.code || '').trim()) { let v; do { v = 'KH' + String(++kn).padStart(5, '0'); } while (codeTaken(v)); c.code = v; } });
      const addM = (kind, name, seq, data = {}) => { name = String(name || '').trim(); if (name && !db.master_items.some(m => m.kind === kind && m.name.toLowerCase() === name.toLowerCase())) db.master_items.push({ id: nextId('master_items'), kind, name, seq, active: true, data, note: '', created_at: nowIso() }); };
      ['Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng', 'Thợ / đội thi công', 'Công trình', 'Khách lẻ'].forEach((n, i) => addM('nhom_khach', n, (i + 1) * 10));
      ['Sales tự tìm', 'Khách cũ giới thiệu', 'Hãng giới thiệu', 'Facebook', 'Zalo', 'Website', 'Hội chợ', 'Khác'].forEach((n, i) => addM('nguon_khach', n, (i + 1) * 10));
      db.customers.forEach(c => { addM('nhom_khach', c.cust_group, 90); addM('nguon_khach', c.source, 90); addM('chanh_xe', c.chanh_name, 90, { phone: c.chanh_phone || '', address: c.chanh_address || '' }); });
      db.settings.debt_policy ||= { mode: 'canh_bao', limit: null, days: 30 };
      db.v90 = 1; save();
    }
    // Bản 9.1: như supabase/12 (loại hình 4 giá trị, mã khách theo tỉnh + tên + tháng, nhóm khách DLA ... LE)
    if (db && !db.v91) {
      db.code_counters ||= {};
      const addG = (name, seq) => { if (!db.master_items.some(m => m.kind === 'nhom_khach' && m.name.toLowerCase() === name.toLowerCase())) db.master_items.push({ id: nextId('master_items'), kind: 'nhom_khach', name, seq, active: true, data: {}, note: '', created_at: nowIso() }); };
      ['DLA', 'DLB', 'DLC', 'DLD', 'DLE', 'DA1', 'DA2', 'DA3', 'LE'].forEach((n, i) => addG(n, (i + 1) * 10));
      const OLD = ['Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng', 'Thợ / đội thi công', 'Công trình', 'Khách lẻ'];
      db.master_items.forEach(m => { if (m.kind === 'nhom_khach' && m.active !== false && OLD.includes(m.name) && !db.customers.some(c => c.cust_group === m.name)) m.active = false; });
      db.v91 = 1; save();
    }
    ['dolthai-demo-v1', 'dolthai-demo-v2', 'dolthai-demo-v3', 'dolthai-demo-v4'].forEach(k => ls.del(k));

    function upsert(t, row) {
      const r = pickFields(t, row);
      const model = TABLE_MODEL[t];
      if (t === 'inventory_counts') {
        const cur = row.id ? db.inventory_counts.find(x => x.id === row.id) : null;
        const k = x => `${x.product_id}|${x.location_id}|${x.lot || ''}`;
        const nk = k({ ...(cur || {}), ...r });
        if (db.inventory_counts.some(x => x.id !== row.id && k(x) === nk)) throw new Error('Dòng kiểm kê này đã có, sửa số đếm trên dòng đó');
        if (r.counted_qty != null && r.counted_qty !== '' && Number(r.counted_qty) < 0) throw new Error('Số đếm không âm');
        if (cur && !isMgr() && cur.assigned_to && cur.assigned_to !== uid) throw new Error('Dòng này đã giao cho người khác đếm');
        if (!isMgr() && ('assigned_to' in r) && (cur?.assigned_to || null) !== (r.assigned_to || null)) throw new Error('Chỉ Quản lý giao việc đếm');
      }
      if (t === 'sales_visits') {
        const cur = row.id ? db.sales_visits.find(x => x.id === row.id) : null;
        const owner = cur ? cur.profile_id : r.profile_id;
        if (owner !== uid && !isMgr()) throw new Error('Chỉ sửa được lượt viếng thăm của mình');
        // Bản 8.7: như trigger visit_check_distance / visit_pin_customer (supabase/08)
        if (!cur && r.customer_id && r.in_lat != null) {
          const c = db.customers.find(x => x.id === Number(r.customer_id));
          if (c && c.lat != null) {
            r.dist_m = Math.round(geoDistM(c.lat, c.lng, r.in_lat, r.in_lng) * 10) / 10;
            const allowed = Number(db.settings.sales_policy?.visit_radius_m ?? 10) + Math.min(Math.max(Number(r.in_acc) || 0, 0), 50);
            if (r.dist_m > allowed) throw new Error(`Bạn đang cách cửa hàng ${c.name} khoảng ${Math.round(r.dist_m)} m (cho phép ${Math.round(allowed)} m). Tới đúng cửa hàng rồi lấy lại vị trí.`);
          } else if (c) { r.dist_m = null; Object.assign(c, { lat: r.in_lat, lng: r.in_lng, loc_by: uid, loc_at: nowIso() }); }
        }
      }
      // Bản 8.7: như trigger guard_customer_owner (supabase/08)
      if (t === 'customers') {
        // Bản 8.8: như trigger customers_chuan_tinh và ràng buộc của supabase/09
        if (('province' in r) || ('province_old' in r)) { const cur0 = row.id ? db.customers.find(x => x.id === row.id) : null; Object.assign(r, window.DMS.chuanTinh(r.province ?? cur0?.province, r.province_old ?? cur0?.province_old)); }
        if (r.code && db.customers.some(x => x.id !== row.id && String(x.code || '').toLowerCase() === String(r.code).trim().toLowerCase())) throw new Error('Mã khách đã có, chọn mã khác');
        if (r.debt_days != null && r.debt_days !== '' && (Number(r.debt_days) < 0 || Number(r.debt_days) > 365)) throw new Error('Số ngày được nợ từ 0 đến 365');
        if (!isMgr() && 'debt_limit' in r) { const c0 = row.id ? db.customers.find(x => x.id === row.id) : null; if (!c0) r.debt_limit = null; else if ((r.debt_limit ?? null) !== (c0.debt_limit ?? null)) throw new Error('Chỉ Quản lý đặt hạn mức nợ của khách'); }
        const cur = row.id ? db.customers.find(x => x.id === row.id) : null;
        if ((('lat' in r) || ('lng' in r)) && ((r.lat ?? cur?.lat ?? null) == null) !== ((r.lng ?? cur?.lng ?? null) == null)) throw new Error('Vị trí cửa hàng cần đủ vĩ độ và kinh độ');
        if (!isMgr()) {
          if (!cur) r.salesperson_id = uid;
          else {
            if ('salesperson_id' in r && (r.salesperson_id || null) !== (cur.salesperson_id || null)) throw new Error('Chỉ Quản lý giao khách cho nhân viên');
            if (cur.lat != null && (('lat' in r && r.lat !== cur.lat) || ('lng' in r && r.lng !== cur.lng))) throw new Error('Vị trí cửa hàng đã ghim, chỉ Quản lý sửa được');
          }
        }
        if (('lat' in r && r.lat !== (cur?.lat ?? null)) || ('lng' in r && r.lng !== (cur?.lng ?? null))) Object.assign(r, { loc_by: uid, loc_at: nowIso() });
      }
      if (t === 'sales_targets' && db.sales_targets.some(x => x.id !== row.id && x.profile_id === (r.profile_id ?? db.sales_targets.find(y => y.id === row.id)?.profile_id) && x.month === (r.month ?? db.sales_targets.find(y => y.id === row.id)?.month))) throw new Error('Sales này đã có chỉ tiêu trong tháng');
      if (t === 'sales_targets' && db.payroll_runs.some(x => x.month === (r.month ?? db.sales_targets.find(y => y.id === row.id)?.month))) throw new Error('Bảng lương tháng này đã chốt, mở lại bảng lương rồi mới sửa chỉ tiêu');
      if (t === 'payroll_runs' && !row.id && db.payroll_runs.some(x => x.month === r.month)) throw new Error('Tháng này đã có bảng lương chốt');
      // ----- Bản 9.0: như ràng buộc, trigger của supabase/11 -----
      if (t === 'customers') {
        if ('party_type' in r && r.party_type && !['cong_ty', 'ho_kinh_doanh', 'ca_nhan_kd', 'ca_nhan'].includes(r.party_type)) throw new Error('Loại hình khách không hợp lệ');
        if (!row.id) { r.party_type ||= 'ho_kinh_doanh'; r.code = String(r.code || '').trim() || nextCustCode(r); }
      }
      if (t === 'master_items') {
        const cur = row.id ? db.master_items.find(x => x.id === row.id) : null;
        if (!isMgr() && (cur || (r.kind !== 'chanh_xe'))) throw new Error(DENY);
        const kind = r.kind ?? cur?.kind, name = String(r.name ?? cur?.name ?? '').trim();
        if (!name) throw new Error('Nhập tên');
        if (db.master_items.some(x => x.id !== row.id && x.kind === kind && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Tên này đã có trong danh mục');
        if (cur && name !== cur.name) {
          const f = { nhom_khach: 'cust_group', nguon_khach: 'source', chanh_xe: 'chanh_name' }[kind];
          db.customers.forEach(c => { if (c[f] === cur.name) c[f] = name; });
          if (kind === 'nhom_khach') db.sales_programs.forEach(p => { p.cust_groups = (p.cust_groups || []).map(g => (g === cur.name ? name : g)); });
        }
        r.name = name; if (!cur) { r.data ||= {}; r.seq ??= 10; r.active ??= true; }
      }
      if (t === 'customer_markets' || t === 'customer_photos' || t === 'program_joins') {
        const cur = row.id ? db[t].find(x => x.id === row.id) : null;
        if (cur && !isMgr() && cur.created_by !== uid) throw new Error(DENY);
        if (cur && !isMgr() && 'customer_id' in r && r.customer_id !== cur.customer_id) throw new Error('Không đổi được khách của bản ghi này');
        if (t === 'customer_markets') { const m = { ...(cur || {}), ...r }; if (!String((m.supplier_name || '') + (m.brand_name || '') + (m.product_name || '')).trim()) throw new Error('Ghi ít nhất NCC, brand hoặc sản phẩm'); if (!cur) { r.period ||= 'thang'; r.seen_date ||= today(); } }
        if (t === 'customer_photos') { if (cur && !isMgr() && 'photo' in r && r.photo !== cur.photo) throw new Error('Không thay ảnh đã lưu, xoá rồi chụp lại'); if (!cur) { r.kind ||= 'mat_tien'; r.taken_at ||= nowIso(); } }
        if (t === 'program_joins') {
          const j = { ...(cur || {}), ...r }, p = db.sales_programs.find(x => x.id === Number(j.program_id)), c = db.customers.find(x => x.id === Number(j.customer_id));
          if (!p || !c) throw new Error('Thiếu chương trình hoặc khách');
          j.join_date ||= today();
          if (j.order_id) {
            const o = db.orders.find(x => x.id === Number(j.order_id));
            if (!o || o.partner_id !== c.id) throw new Error('Đơn không phải của khách này');
            if (!isMgr() && (o.salesperson_id || o.created_by) !== uid) throw new Error('Chỉ gắn chương trình cho đơn của mình');
          }
          if (db.program_joins.some(x => x.id !== row.id && x.program_id === p.id && (j.order_id ? x.order_id === Number(j.order_id) : (!x.order_id && x.customer_id === c.id)))) throw new Error('Đã gắn vào chương trình này rồi');
          if (!isMgr()) {
            if (!cur) r.profile_id = uid;
            if (p.state !== 'dang_chay' || (p.from_date && j.join_date < p.from_date) || (p.to_date && j.join_date > p.to_date)) throw new Error(`Chương trình "${p.name}" không chạy vào ngày này`);
            if (!programFits(p, c)) throw new Error(`Khách ${c.name} không thuộc đối tượng của chương trình "${p.name}"`);
          } else if (!cur) r.profile_id ||= uid;
          if (!cur) { r.join_date = j.join_date; r.sales_amount ??= 0; r.reward_value ??= 0; }
        }
      }
      if (t === 'sales_programs') {
        const code = String(r.code ?? '').trim();
        if (code && db.sales_programs.some(x => x.id !== row.id && String(x.code || '').toLowerCase() === code.toLowerCase())) throw new Error('Mã chương trình đã có, chọn mã khác');
        if (r.from_date && r.to_date && r.to_date < r.from_date) throw new Error('Ngày kết thúc phải sau ngày bắt đầu');
        if (!row.id) { r.state ||= 'nhap'; r.kind ||= 'chiet_khau'; r.apply ||= 'all'; r.cust_groups ||= []; r.provinces ||= []; r.customer_ids ||= []; r.min_qty ??= 0; r.min_amount ??= 0; }
      }
      if (t === 'sales_teams') { const nm = String(r.name ?? '').trim(); if ('name' in r && !nm) throw new Error('Nhập tên đội'); if (nm && db.sales_teams.some(x => x.id !== row.id && x.name.toLowerCase() === nm.toLowerCase())) throw new Error('Tên đội đã có'); if (!row.id) r.active ??= true; }
      if (t === 'sales_team_members' && db.sales_team_members.some(x => x.id !== row.id && x.profile_id === r.profile_id)) throw new Error('Nhân viên này đã thuộc 1 đội khác');
      if (t === 'sales_goals') {
        const cur = row.id ? db.sales_goals.find(x => x.id === row.id) : null, g = { scope: 'cong_ty', dim: 'tong', ...(cur || {}), ...r };
        const okScope = (g.scope === 'cong_ty' && !g.team_id && !g.profile_id) || (g.scope === 'nhom' && g.team_id && !g.profile_id) || (g.scope === 'nhan_vien' && g.profile_id);
        const okDim = g.dim === 'tong' || (g.dim === 'brand' && g.brand_id) || (g.dim === 'categ' && g.categ_id) || (g.dim === 'product' && g.product_id) || (g.dim === 'tinh' && g.province) || (g.dim === 'khach' && g.customer_id) || (g.dim === 'nhom_sp' && g.nhom_sp);
        if (!okScope || !okDim || !g.date_from || !g.date_to || g.date_to < g.date_from || !['nam', 'quy', 'thang', 'tuan'].includes(g.period_type)) throw new Error('Chỉ tiêu thiếu thông tin: chọn đúng đội / nhân viên và nhóm sản phẩm / tỉnh / khách theo loại chỉ tiêu');
        const giu = db.settings?.giao_cty || [], cty = x => x?.scope === 'cong_ty' && x?.dim === 'tong'; if (giu.length && !giu.includes(uid) && (cty(g) || cty(cur))) throw new Error('Chỉ người được chọn mới đổi tổng chỉ tiêu công ty');
        if (Number(g.revenue_target || 0) < 0) throw new Error('Doanh số không âm');
        if (!cur) { r.scope ||= 'cong_ty'; r.dim ||= 'tong'; r.province ||= ''; r.cust_seg ||= ''; r.revenue_target ??= 0; }
        if (g.cust_seg && !['dai_ly', 'dai_ly_nc', 'du_an'].includes(g.cust_seg)) throw new Error('Nhóm khách không hợp lệ');
        // Như goal_to_payroll: chỉ tiêu tháng tổng của nhân viên sang trang KPI lương (tháng chưa chốt, không đè số Quản lý nhập tay)
        if (g.period_type === 'thang' && g.scope === 'nhan_vien' && g.dim === 'tong' && !g.cust_seg) {
          const m = String(g.date_from).slice(0, 7);
          if (!db.payroll_runs.some(x => x.month === m)) {
            const st = db.sales_targets.find(x => x.profile_id === g.profile_id && x.month === m), v = Number(g.revenue_target || 0);
            if (!st) db.sales_targets.push({ id: nextId('sales_targets'), profile_id: g.profile_id, month: m, revenue_target: v, base_salary: null, allowance: true, work_days: null, update_score: null, adjust: 0, note: '', created_by: uid, created_at: nowIso() });
            else if (!Number(st.revenue_target) || (cur && Number(st.revenue_target) === Number(cur.revenue_target))) st.revenue_target = v;
          }
        }
      }
      if (t === 'product_categories') {
        if ('name' in r) { r.name = String(r.name || '').trim(); if (!r.name) throw new Error('Nhập tên danh mục'); }
        const pid = 'parent_id' in r ? r.parent_id || null : (row.id ? db.product_categories.find(x => x.id === row.id)?.parent_id || null : null);
        const nm = r.name ?? db.product_categories.find(x => x.id === row.id)?.name;
        if (db.product_categories.some(x => x.id !== row.id && (x.parent_id || null) === pid && String(x.name).toLowerCase() === String(nm).toLowerCase())) throw new Error('Đã có danh mục cùng tên trong cùng danh mục cha');
        // Không cho chọn danh mục cha là chính nó hoặc danh mục con của nó (vòng lặp)
        for (let c = pid, n = 0; c && n < 50; n++) { if (row.id && c === row.id) throw new Error('Danh mục cha không được là chính nó hoặc danh mục con của nó'); c = db.product_categories.find(x => x.id === c)?.parent_id || null; }
      }
      if (row.id) {
        const cur = db[t].find(x => x.id === row.id);
        if (!cur) throw new Error('Không tìm thấy dữ liệu');
        if (t === 'products' && r.kind === 'dich_vu' && cur.kind !== 'dich_vu' && db.stock_moves.some(m => m.product_id === cur.id)) throw new Error('Sản phẩm đã có nhập xuất kho nên không đổi sang dịch vụ được. Tạo mã dịch vụ mới và ngừng bán mã này.');
        if (t === 'products' && r.kind === 'dich_vu') Object.assign(r, { tracking: 'none', min_qty: 0 });
        if (t === 'products' && r.tracking === 'lot' && cur.tracking !== 'lot' && quants(cur.id).some(q => !q.lot && q.qty > 1e-9)) throw new Error('Sản phẩm đang có tồn chưa gắn lô. Kiểm kê gắn lô cho số tồn này (hoặc xuất hết) rồi mới chuyển sang theo dõi theo lô.');
        if (t === 'locations' && r.active === false && cur.active !== false) {
          if (Number(db.settings.default_location_id) === cur.id) throw new Error('Đây là vị trí mặc định, đổi vị trí mặc định trước rồi mới ngừng dùng');
          if (db.stock_moves.some(m => m.location_id === cur.id) && db.products.some(p => Math.abs(onHand(p.id, cur.id)) > 1e-9)) throw new Error('Vị trí còn hàng, chuyển hết hàng đi rồi mới ngừng dùng');
        }
        const changed = model ? diffVals(model, cur, r) : [];
        Object.assign(cur, r, { updated_by: uid, updated_at: nowIso() });
        if (changed.length) postRaw({ model, res_id: cur.id, kind: 'tracking', values: changed });
        return cur;
      }
      const n = { id: nextId(t), ...r, created_by: uid, created_at: nowIso(), updated_by: uid, updated_at: nowIso() };
      if (t === 'products') { n.cost = n.cost || 0; n.kind ||= 'hang_hoa'; if (n.kind === 'dich_vu') Object.assign(n, { tracking: 'none', min_qty: 0 }); }
      if (t === 'warranty_claims') { n.code = 'BH' + String(n.id).padStart(5, '0'); n.status ||= 'tiep_nhan'; }
      if (t === 'feedback') n.status ||= 'moi';
      db[t].push(n);
      if (model) followRaw(model, n.id, uid);
      return n;
    }
    const findPk = id => { const pk = db.pickings.find(x => x.id === id); if (!pk) throw new Error('Không tìm thấy phiếu kho'); return pk; };
    // Xoá bản ghi thì xoá kèm hoạt động, người theo dõi, thông báo, trao đổi của nó (không để lại tên khách trong tin cũ)
    const dropMail = (model, id) => {
      const hit = x => x.model === model && x.res_id === id;
      ['activities', 'followers', 'notifications', 'messages'].forEach(k => { db[k] = (db[k] || []).filter(x => !hit(x)); });
    };

    // ===== Nhật ký hệ thống (chạy thử): mỗi thao tác ghi dữ liệu để lại 1 dòng: ai, lúc nào, làm gì, đổi gì =====
    // Chỉ thêm, không sửa hay xoá từng dòng. Trên Supabase phần này do trigger trong cơ sở dữ liệu ghi (người dùng không bỏ qua được).
    const AUD_MAX = 5000;
    const AUD_SKIP = new Set(['notifications', 'followers', 'messages', 'activities', 'order_stages', 'customer_stages', 'feedback']);
    const AUD_IGNORE = new Set(['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'items', 'image', 'logo', 'photo', 'approval_sig', 'last_sign_in_at']);
    const AUD_EVENTS = ['dang_nhap', 'dang_xuat', 'xuat_excel', 'xuat_du_lieu', 'nhap_du_lieu', 'doi_mat_khau'];
    const audLabel = r => (r ? String(r.code || r.name || r.full_name || r.partner_name || r.key || '') : '');
    const audDiff = (a, b, only) => (only || Object.keys(b || {})).filter(k => !AUD_IGNORE.has(k) && JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null)).map(k => ({ f: k, old: a?.[k] ?? null, new: b?.[k] ?? null }));
    const audPush = (action, model, res_id, label, detail, who) => {
      const by = who || uid, p = db.profiles.find(x => x.id === by);
      (db.audit_log ||= []).push({ id: nextId('audit_log'), at: nowIso(), actor_id: by || null, actor_name: p?.full_name || '', action, model: model || '', res_id: typeof res_id === 'number' ? res_id : null, label: String(label || '').slice(0, 200), detail: Array.isArray(detail) && detail.length ? detail : null });
      if (db.audit_log.length > AUD_MAX) db.audit_log.splice(0, db.audit_log.length - AUD_MAX);
      save();
    };
    const audRow = (t, id) => { const r = (db[t] || []).find(x => x.id === id); return r ? clone(r) : null; };
    const audDoc = (type, id) => { const d = audRow(DOC[type].table, id); if (d) d._n = db[DOC[type].items].filter(i => i.doc_id === id).length; return d; };
    const audSaved = (t, b, r, only) => { if (!r) return; if (!b) return audPush('tao', t, r.id, audLabel(r)); const d = audDiff(b, r, only); if (d.length) audPush(d.some(x => x.f === 'status') ? 'trang_thai' : 'sua', t, r.id, audLabel(r), d); };
    const DOC_F = ['partner_name', 'order_date', 'expected_date', 'subtotal', 'discount', 'shipping_fee', 'vat_amount', 'total', 'note', 'salesperson_id', 'location_id', 'status'];
    // tên hàm của lớp dữ liệu → { pre: chụp trạng thái trước khi ghi, post: ghi 1 dòng nhật ký sau khi ghi xong }
    const AUD = {
      signIn: { post: () => audPush('dang_nhap') },
      signOut: { pre: () => uid, post: b => { if (b) audPush('dang_xuat', '', null, '', null, b); } },
      changePassword: { post: () => audPush('doi_mat_khau') },
      setPassword: { post: () => audPush('doi_mat_khau') },
      saveRow: { pre: (t, row) => (row.id ? audRow(t, row.id) : null), post: (b, r, t) => { if (!AUD_SKIP.has(t)) audSaved(t, b, r); } },
      deleteRow: { pre: (t, id) => audRow(t, id), post: (b, r, t, id) => { if (!AUD_SKIP.has(t)) audPush('xoa', t, id, audLabel(b)); } },
      saveProfile: { pre: p => audRow('profiles', p.id), post: (b, r, p) => audSaved('profiles', b, audRow('profiles', p.id), ['full_name', 'role', 'active', 'see_margin', 'no_settings']) },
      createMember: { post: (b, r, m) => audPush('tao', 'profiles', null, m.full_name || m.email || '') },
      resetMemberPassword: { post: (b, r, id) => audPush('dat_lai_mat_khau', 'profiles', null, audLabel(audRow('profiles', id))) },
      saveDoc: { pre: (type, head) => (head.id ? audDoc(type, head.id) : null), post: (b, r, type) => {
        if (!r) return; const t = DOC[type].table;
        if (!b) return audPush('tao', t, r.id, r.code, [{ f: 'total', old: null, new: r.total }]);
        const a = audDoc(type, r.id), d = audDiff(b, a, DOC_F); if (b._n !== a._n) d.push({ f: 'so_dong', old: b._n, new: a._n });
        if (d.length) audPush('sua', t, r.id, r.code, d);
      } },
      setDocStatus: { pre: (type, id) => audDoc(type, id), post: (b, r, type, id) => { const a = audDoc(type, id); if (b && a && b.status !== a.status) audPush('trang_thai', DOC[type].table, id, a.code, [{ f: 'status', old: b.status, new: a.status }]); } },
      deleteDoc: { pre: (type, id) => audDoc(type, id), post: (b, r, type, id) => audPush('xoa', DOC[type].table, id, b?.code, [{ f: 'total', old: b?.total ?? null, new: null }]) },
      approvePrice: { post: (b, r, id, ok, note) => audPush(ok ? 'duyet_gia' : 'tu_choi_gia', 'orders', id, audRow('orders', id)?.code, note ? [{ f: 'note', old: null, new: note }] : null) },
      savePicking: { pre: head => (head.id ? audRow('pickings', head.id) : null), post: (b, r) => audSaved('pickings', b, r && audRow('pickings', r.id), ['pick_date', 'note', 'status', 'partner_name']) },
      pickingAction: { pre: id => audRow('pickings', id), post: (b, r, id) => audSaved('pickings', b, audRow('pickings', id), ['status']) },
      saveCount: { pre: head => (head.id ? audRow('stock_counts', head.id) : null), post: (b, r) => audSaved('stock_counts', b, r && audRow('stock_counts', r.id), ['count_date', 'note', 'status']) },
      countAction: { pre: id => audRow('stock_counts', id), post: (b, r, id) => audSaved('stock_counts', b, audRow('stock_counts', id), ['status']) },
      deleteCount: { pre: id => audRow('stock_counts', id), post: (b, r, id) => audPush('xoa', 'stock_counts', id, audLabel(b)) },
      saveSetting: { pre: key => clone(db.settings[key] ?? null), post: (b, r, key, value) => { if (JSON.stringify(b) !== JSON.stringify(value ?? null)) audPush('cai_dat', 'app_settings', null, key, [{ f: key, old: b, new: value ?? null }]); } },
      closePeriod: { post: (b, r, row) => audPush('chot_so', 'period_closings', r?.id, 'Chốt sổ đến ' + (row?.to_date || '')) },
      reopenPeriod: { pre: id => audRow('period_closings', id), post: (b, r, id) => audPush('mo_so', 'period_closings', id, 'Mở lại kỳ chốt đến ' + (b?.to_date || '')) },
      saveCommissions: { post: (b, r, orderId) => audPush('sua', 'order_commissions', orderId, audRow('orders', orderId)?.code) },
      payCommissions: { post: (b, r, ids) => audPush('chi_hoa_hong', 'order_commissions', null, `${(ids || []).length} dòng hoa hồng`) },
      // Xoá sạch dữ liệu: nhật ký được giữ lại (đây chính là thao tác cần lưu vết nhất)
      clearData: { pre: () => ({ log: db.audit_log || [], seq: db.seq.audit_log || 0 }), post: b => { db.audit_log = b.log; db.seq.audit_log = b.seq; audPush('xoa_du_lieu', '', null, 'Xoá toàn bộ dữ liệu nghiệp vụ'); } },
      importData: { post: () => audPush('nhap_du_lieu', '', null, 'Nhập dữ liệu từ Excel') },
      exportAll: { post: () => audPush('xuat_du_lieu', '', null, 'Sao lưu toàn bộ dữ liệu') }
    };
    const audited = api => {
      Object.entries(AUD).forEach(([name, h]) => {
        const fn = api[name]; if (typeof fn !== 'function') return;
        api[name] = async function (...args) {
          let before; try { before = h.pre ? h.pre(...args) : undefined; } catch (_) { before = undefined; }
          const res = await fn.apply(api, args);
          try { h.post(before, res, ...args); } catch (e) { console.error('Không ghi được nhật ký', e); }
          return res;
        };
      });
      // Đọc nhật ký: chỉ Quản lý. Mới nhất trước; before = id của dòng cũ nhất đã có để tải tiếp
      api.auditOf = async (model, ids) => { need(isMgr()); return delay((db.audit_log || []).filter(r => r.model === model && ids.includes(r.res_id)).sort((x, y) => y.id - x.id).slice(0, 200)); };
      api.auditList = async ({ limit = 500, before } = {}) => { need(isMgr()); return delay((db.audit_log || []).filter(r => !before || r.id < before).sort((x, y) => y.id - x.id).slice(0, limit)); };
      // Sự kiện phía giao diện (xuất Excel...): chỉ nhận các hành động trong danh sách
      api.logEvent = async (action, detail) => { if (!me() || !AUD_EVENTS.includes(action)) return; audPush(action, String(detail?.model || '').slice(0, 60), null, detail?.label || ''); };
      // Dọn nhật ký cũ: chỉ Quản lý, giữ tối thiểu 30 ngày, việc dọn cũng được ghi lại
      api.auditPurge = async days => {
        need(isMgr()); days = Math.floor(Number(days)); if (!(days >= 30)) throw new Error('Giữ nhật ký ít nhất 30 ngày');
        const cut = new Date(Date.now() - days * 864e5).toISOString(), n0 = (db.audit_log || []).length;
        db.audit_log = (db.audit_log || []).filter(r => r.at >= cut);
        const n = n0 - db.audit_log.length;
        audPush('don_nhat_ky', 'audit_log', null, `Xoá nhật ký cũ hơn ${days} ngày`, [{ f: 'so_dong', old: n, new: 0 }]);
        return delay(n);
      };
      // Như SQL 58 ở bản chạy thử: đồng bộ nhóm theo ngành, tự cấp hạn mức nợ
      const capNo = id => { const D = window.DMS, c = db.customers.find(x => x.id === id), y = D.today().slice(0, 4); if (!c || db.settings.kh_nhieu_nganh !== true) return; const gs = db.sales_goals.filter(g => g.dim === 'khach' && !g.parent_id && g.period_type === 'nam' && g.customer_id === id && g.date_from.slice(0, 4) === y), ng = g => g.nganh || D.nganhNhom(c.cust_group) || 'dc', giu = db.settings.giao_cty || [], giaoC = x => db.profiles.some(p => p.id === x && p.active && p.role !== 'nhan_vien') && (!giu.length || giu.includes(x)), duyet = g => g.scope === 'cong_ty' || giaoC(g.created_by) || (db.ke_hoach_chot || []).some(k => k.profile_id === g.profile_id && k.nam === Number(y) && k.trang_thai === 'da_chot'), m = gs.filter(duyet).filter(g => g.scope === 'nhan_vien' || !gs.some(z => z.scope === 'nhan_vien' && ng(z) === ng(g))).reduce((t, g) => t + Number(g.revenue_target || 0), 0), h = D.hanMucTu(m, Number(c.debt_days), c.he_so_no); if (h != null) { if (!c.han_muc_tu) c.han_muc_tay = c.debt_limit; c.debt_limit = h; c.han_muc_tu = true; } else if (c.han_muc_tu && !gs.length) { c.debt_limit = c.han_muc_tay; c.han_muc_tu = false; } };
      const luu0 = api.saveRow, xoa0 = api.deleteRow, cai0 = api.saveSetting;
      api.saveRow = async (t, row) => { const mo = db.settings.kh_nhieu_nganh === true; if (!mo || !['customers', 'sales_goals'].includes(t)) return luu0(t, row);
        if (t === 'customers') { const cu = clone(db.customers.find(x => x.id === row.id) || null), giu = db.settings.giao_cty || [], giao = isMgr() && (!giu.length || giu.includes(uid)); row = { ...row };
          if ('debt_limit' in row && !giao) { if (cu && (row.debt_limit ?? null) !== (cu.debt_limit ?? null)) throw new Error('Hạn mức tiền nợ do app tự cấp, chỉ người giao chỉ tiêu đổi được'); delete row.debt_limit; }
          if (cu && !giao && 'debt_days' in row && cu.debt_days != null && (row.debt_days == null || Number(row.debt_days) > Number(cu.debt_days))) throw new Error('Chỉ người giao chỉ tiêu tăng được số ngày được nợ');
          if ('he_so_no' in row && !giao) { if (cu && (Number(row.he_so_no) || null) !== (Number(cu.he_so_no) || null)) throw new Error('Chỉ người giao chỉ tiêu đổi được hệ số uy tín (K)'); delete row.he_so_no; }
          if (row.nhom_nganh) { row.nhom_nganh = Object.fromEntries(Object.entries(row.nhom_nganh).filter(([, v]) => v)); const n = row.nhom_nganh; row.cust_group = n.dc || n.nc || n.mh || n.da || ''; }
          const no0 = cu && debtTerms(cu.id), kq0 = await luu0(t, row), moi = cu && db.customers.find(x => x.id === row.id);
          if (moi && moi.cust_group !== cu.cust_group) { if (giao) { moi.tran_no_tien = moi.tran_no_ngay = null; } else { const no1 = debtTerms(moi.id); if (no0.limit != null && (no1.limit == null || Number(no1.limit) > Number(no0.limit))) moi.tran_no_tien = Number(no0.limit); if (no0.days != null && (no1.days == null || Number(no1.days) > Number(no0.days))) moi.tran_no_ngay = Number(no0.days); } save(); }
          const kq = kq0; if (cu && (('debt_days' in row && Number(row.debt_days) !== Number(cu.debt_days)) || ('he_so_no' in row && (Number(row.he_so_no) || null) !== (Number(cu.he_so_no) || null))) && (!('debt_limit' in row) || Number(row.debt_limit) === Number(cu.debt_limit))) { capNo(row.id); save(); } return kq; }
        const kq = await luu0(t, row), g = db.sales_goals.find(x => x.id === (row.id || kq?.id)); if (g?.dim === 'khach') { capNo(g.customer_id); save(); } return kq; };
      api.deleteRow = async (t, id) => { const g = t === 'sales_goals' ? clone(db.sales_goals.find(x => x.id === id) || null) : null, kq = await xoa0(t, id); if (g?.dim === 'khach') { capNo(g.customer_id); save(); } return kq; };
      const chot0 = api.keHoachChuyen; api.keHoachChuyen = async (...x) => { const kq = await chot0(...x); if (x[2] === 'chot' && db.settings.kh_nhieu_nganh === true) { [...new Set(db.sales_goals.filter(g => g.dim === 'khach' && g.profile_id === x[0]).map(g => g.customer_id))].forEach(capNo); save(); } return kq; };
      // Như SQL 59: cất mức Điện cơ cũ mỗi lần chiết khấu đổi
      api.saveSetting = async (k, v) => { if (k === 'hang_nganh' && db.settings.hang_dc_mo === true) { const D = window.DMS, cu = clone(db.settings.hang_nganh || {}), dc = cu.dc || clone(D.hangDc()), ck = x => JSON.stringify(Object.keys(x).sort().map(h => [h, x[h][2] ?? null, x[h][3] ?? null])); v = { ...clone(v), dc: v.dc || dc }; delete v.dc_cu; const ds = [...(cu.dc_cu || []), ...(ck(v.dc) !== ck(dc) ? [{ den: new Date().toISOString(), dc }] : [])]; if (ds.length) v.dc_cu = ds; } return cai0(k, v); };
      return api;
    };

    const api = {
      mode: 'demo', pendingAuthType: null, dataset: DATASET,
      async hasCol() { return true; },
      async setKenh(id, kenh) {
        const o = db.orders.find(x => x.id === Number(id)); need(o && (isMgr() || o.created_by === uid || o.salesperson_id === uid));
        o.kenh = kenh || ''; save(); return delay(true);
      },
      // Như ke_hoach_tuan_chuyen (SQL 56), bản chạy thử
      async keHoachTuan(nguoi, tuan, viec, ghi = '', so = null, moc = null) {
        const giu = db.settings?.giao_cty || [], giao = isMgr() && (!giu.length || giu.includes(uid)); need(['gui', 'rut'].includes(viec) ? nguoi === uid : giao);
        const ds = (db.ke_hoach_tuan ||= []), loi = t => { throw new Error(t); }; let k = ds.find(x => x.profile_id === nguoi && x.tuan === tuan);
        if (viec === 'gui') { if (k && !['dang_lap', 'can_sua'].includes(k.trang_thai)) loi('Kế hoạch tuần này đã gửi rồi'); if (!(Number(so) > 0)) loi('Nhập doanh số tuần'); if (!k) ds.push(k = { id: nextId('ke_hoach_tuan'), profile_id: nguoi, tuan, lich_su: [] }); k.so = Number(so); k.viec = ghi.trim(); }
        else if (!k) loi('Sales chưa lập kế hoạch tuần này');
        if (viec === 'chot') { if (k.trang_thai !== 'cho_chot') loi('Kế hoạch tuần này chưa gửi duyệt'); if (k.updated_at !== moc) loi('Kế hoạch tuần vừa thay đổi, mở lại xem bản mới rồi chốt'); }
        if (viec === 'yeu_cau' && !ghi.trim()) loi('Ghi rõ chỗ cần sửa');
        k.trang_thai = { gui: 'cho_chot', rut: 'dang_lap', yeu_cau: 'can_sua', chot: 'da_chot', mo: 'can_sua' }[viec]; k.ghi_chu = viec === 'yeu_cau' ? ghi.trim() : ''; k.updated_at = nowIso(); k.updated_by = uid; k.lich_su.push({ luc: k.updated_at, boi: uid, viec, ghi: viec === 'yeu_cau' ? ghi : '', so }); save(); return clone(k);
      },
      // Như ke_hoach_chuyen (SQL 56), bản chạy thử
      async keHoachChuyen(nguoi, nam, viec, ghi = '', so = null, moc = null, ep = false) {
        const giu = db.settings?.giao_cty || [], giao = isMgr() && (!giu.length || giu.includes(uid)), toi = ['gui', 'rut', 'de_xuat'].includes(viec); need(toi ? nguoi === uid : giao);
        const ds = (db.ke_hoach_chot ||= []); let k = ds.find(x => x.profile_id === nguoi && x.nam === nam); const cuMoc = k?.updated_at || null; if (!k) ds.push(k = { id: nextId('ke_hoach_chot'), profile_id: nguoi, nam, trang_thai: 'dang_lap', de_xuat: null, ghi_chu: '', lich_su: [] });
        const tt = k.trang_thai, loi = t => { throw new Error(t); };
        if (['gui', 'de_xuat'].includes(viec) && !['dang_lap', 'can_sua'].includes(tt)) loi('Kế hoạch đã gửi rồi'); if (viec === 'rut' && tt !== 'cho_chot') loi('Kế hoạch không ở trạng thái chờ chốt');
        if (viec === 'yeu_cau' && !ghi.trim()) loi('Ghi rõ chỗ cần sửa'); if (viec === 'chot' && !db.sales_goals.some(g => g.scope === 'nhan_vien' && g.profile_id === nguoi && g.dim === 'tong' && Number(g.revenue_target) > 0 && g.date_from.slice(0, 4) === String(nam))) loi('Chưa giao chỉ tiêu nên chưa chốt được');
        if (viec === 'chot' && cuMoc !== (moc || null)) loi('Kế hoạch vừa thay đổi, mở lại xem bản mới rồi chốt'); if (viec === 'chot' && tt !== 'cho_chot' && !ep) loi('Sales chưa gửi đề nghị chốt');
        if (viec === 'nhan_so') { if (!k.de_xuat || Number(so) !== Number(k.de_xuat)) loi('Số đề xuất vừa thay đổi, mở lại xem số mới'); const g = db.sales_goals.find(x => !x.parent_id && x.scope === 'nhan_vien' && x.profile_id === nguoi && x.dim === 'tong' && !x.cust_seg && x.period_type === 'nam' && x.date_from === nam + '-01-01'); if (g) g.revenue_target = k.de_xuat; else db.sales_goals.push({ id: nextId('sales_goals'), period_type: 'nam', date_from: nam + '-01-01', date_to: nam + '-12-31', scope: 'nhan_vien', profile_id: nguoi, team_id: null, don_vi: '', dim: 'tong', cust_seg: '', province: '', revenue_target: k.de_xuat, note: 'Nhận số sales đề xuất', created_by: uid, created_at: nowIso() }); }
        if (viec === 'gui' || (viec === 'chot' && tt !== 'cho_chot')) k.thoi_vu = clone(db.settings['thoi_vu:' + nguoi] || []); else if (['rut', 'mo', 'yeu_cau'].includes(viec)) k.thoi_vu = null;
        k.trang_thai = { gui: 'cho_chot', rut: 'dang_lap', yeu_cau: 'can_sua', chot: 'da_chot', mo: 'dang_lap' }[viec] || tt; if (viec === 'de_xuat') k.de_xuat = so; if (['chot', 'nhan_so'].includes(viec)) k.de_xuat = null;
        if (['yeu_cau', 'gui'].includes(viec)) k.ghi_chu = ghi.trim(); else if (['chot', 'mo', 'rut'].includes(viec)) k.ghi_chu = '';
        k.updated_at = nowIso(); k.updated_by = uid; k.lich_su.push({ luc: k.updated_at, boi: uid, viec, ghi, so }); save(); return clone(k);
      },
      async donBayList() { return clone(db.ke_hoach_don_bay || []); },
      async donBaySave(r) {
        need(isMgr()); const list = (db.ke_hoach_don_bay ||= []);
        const cur = list.find(x => x.ky === r.ky && x.tu_ngay === r.tu_ngay && x.don_vi === (r.don_vi || ''));
        const gio = new Date().toISOString(), ai = me()?.id;
        // Như SQL 48: mỗi lần đổi số hoặc việc thì giữ lại bản trước, tối đa 20 lần
        if (cur) {
          if (JSON.stringify([cur.muc_tieu, cur.viec]) !== JSON.stringify([r.muc_tieu, r.viec || cur.viec])) cur.lich_su = [...(cur.lich_su || []), { luc: cur.updated_at, boi: cur.updated_by, muc_tieu: cur.muc_tieu, viec: cur.viec }].slice(-20);
          Object.assign(cur, { muc_tieu: r.muc_tieu, updated_at: gio, updated_by: ai }, r.viec ? { viec: r.viec } : {});
        } else list.push({ ky: r.ky, tu_ngay: r.tu_ngay, don_vi: r.don_vi || '', muc_tieu: r.muc_tieu, viec: r.viec || {}, lich_su: [], updated_at: gio, updated_by: ai });
        save(); return delay(true);
      },
      async phieuKy(ids) { return clone((db.messages || []).filter(m => m.model === 'order' && ids.includes(m.res_id) && m.values?.phieu_ky)); },
      async touchSession(info) {
        if (!info?.device_id) return;
        const u = me(); if (!u) return;
        db.user_sessions ||= [];
        const ex = db.user_sessions.find(x => x.user_id === u.id && x.device_id === info.device_id);
        const now = new Date().toISOString();
        if (ex) Object.assign(ex, { ...info, last_seen_at: now });
        else db.user_sessions.push({ id: nextId('user_sessions'), user_id: u.id, ...info, last_seen_at: now, created_at: now });
        save();
      },
      async listSessions(userId) {
        const rows = (db.user_sessions || []).slice().sort((a, b) => String(b.last_seen_at).localeCompare(String(a.last_seen_at)));
        return userId ? rows.filter(x => x.user_id === userId) : rows;
      },
      async removeSession(id) { db.user_sessions = (db.user_sessions || []).filter(x => x.id !== id); save(); },
      async systemMetrics() {
        const tables = Object.keys(db).filter(k => Array.isArray(db[k])).map(name => ({ name, rows: db[name].length, bytes: JSON.stringify(db[name]).length * 2 })).sort((a, b) => b.bytes - a.bytes).slice(0, 16);
        const dbBytes = tables.reduce((s, x) => s + x.bytes, 0);
        return { ok: true, demo: true, pingMs: 1, db_bytes: dbBytes, db_limit_bytes: 524288000, storage_bytes: 0, storage_limit_bytes: 1073741824, buckets: [], tables,
          workload: { active_users: (db.profiles || []).filter(p => p.active).length, orders_24h: (db.orders || []).length, orders_7d: (db.orders || []).length, pickings_24h: (db.pickings || []).length, pickings_7d: (db.pickings || []).length, payments_24h: (db.payments || []).length, feedback_total: 0, feedback_open: 0, replies_24h: 0, messages_24h: (db.messages || []).length, notifications_unread: (db.notifications || []).filter(n => !n.read).length, measured_at: new Date().toISOString() } };
      },
      demoUsers: () => clone(db.profiles.filter(p => p.active)),
      resetDemo() { fresh(); },
      async user() { return me() ? { id: uid, email: me().email } : null; },
      onAuth(cb) {
        authCb = cb;
        window.addEventListener('storage', e => {
          if (e.key === REVOKE_KEY && e.newValue && uid) api.signOut();
        });
      },
      async signIn(email, password, remember = true) {
        const p = db.profiles.find(x => x.email.toLowerCase() === String(email).trim().toLowerCase());
        if (!p || !password) throw new Error('Sai email hoặc mật khẩu');
        if (!p.active) throw new Error('Tài khoản đã bị khoá');
        uid = p.id; setRemember(remember);
        if (remember) ls.set(SKEY, uid); else { ls.del(SKEY); try { sessionStorage.setItem(SKEY, uid); } catch (_) { /* bỏ qua */ } }
        p.last_sign_in_at = nowIso(); save();
      },
      async signOut() { uid = null; ls.del(SKEY); try { sessionStorage.removeItem(SKEY); } catch (_) { /* bỏ qua */ } authCb('SIGNED_OUT'); },
      async signOutEveryone() {
        need(me()?.role === 'admin');
        ls.set(REVOKE_KEY, String(Date.now()));
        await this.signOut();
      },
      async sendReset() { /* chạy thử: không gửi email */ },
      async setPassword(pw) { need(true); checkPw(pw, me().email); me().must_change_password = false; save(); },
      async changePassword(current, next) { need(true); if (!current) throw new Error('Mật khẩu hiện tại không đúng'); checkPw(next, me().email); },
      async signOutOthers() { need(true); },
      async updateMyName(name) { need(true); const n = String(name || '').trim(); if (!n || n.length > 120) throw new Error('Họ tên từ 1 đến 120 ký tự'); me().full_name = n; save(); },
      async clearMustChange() { need(true); me().must_change_password = false; save(); },
      async memberLogins() { need(isMgr()); return db.profiles.map(p => ({ id: p.id, last_sign_in_at: p.last_sign_in_at || null })); },
      async tgLinks() { need(isMgr()); return clone(db.tg_links || []); },
      async tgUnlink(profileId) { need(isMgr() || profileId === me().id); const n = (db.tg_links || []).length; db.tg_links = (db.tg_links || []).filter(l => l.profile_id !== profileId); save(); return db.tg_links.length < n; },
      async me() { return me() ? clone(me()) : null; },

      async loadAll() {
        need(true);
        const s = (a, f = 'name') => a.slice().sort((x, y) => String(x[f]).localeCompare(String(y[f]), 'vi'));
        return delay({
          profiles: db.profiles, customers: s(db.customers), suppliers: s(db.suppliers), products: s(db.products),
          orders: attachItems(db.orders, db.order_items), purchases: attachItems(db.purchases, db.purchase_items),
          pickings: attachItems(db.pickings, db.picking_items), counts: attachItems(db.stock_counts, db.count_items),
          payments: db.payments, moves: db.stock_moves, closings: db.period_closings,
          discount_rules: db.discount_rules, agents: s(db.agents), commission_plans: db.commission_plans, commissions: db.order_commissions, settings: db.settings,
          locations: db.locations.slice().sort((a, b) => a.code.localeCompare(b.code)), picking_ops: db.picking_ops,
          activities: db.activities, messages: db.messages, followers: db.followers, notifications: db.notifications.filter(n => n.profile_id === uid),
          brands: s(db.brands), pricelists: s(db.pricelists), pricelist_items: db.pricelist_items, order_stages: db.order_stages, customer_stages: db.customer_stages,
          warranty_claims: db.warranty_claims || [], feedback: db.feedback || [], invoices: db.invoice_requests || [],
          product_categories: s(db.product_categories || []),
          sales_visits: db.sales_visits || [], sales_targets: db.sales_targets || [], payroll_runs: db.payroll_runs || [], inventory_counts: db.inventory_counts || [],
          ...Object.fromEntries(T90L.map(k => [k, db[k] || []]))
        });
      },
      async saveRow(t, row) {
        // Nhân viên tự lập kế hoạch khách, sản phẩm của mình khi đã mở (như SQL 50, 51)
        const cuaToi = t === 'sales_goals' && db.settings.ke_hoach_nv === true && (g => g && g.scope === 'nhan_vien' && g.profile_id === uid && ['khach', 'product', 'nhom_sp'].includes(g.dim))(row.id ? db.sales_goals.find(x => x.id === row.id) : row);
        if (MGR_TABLES.includes(t)) need(isMgr() || cuaToi);
        else if (t === 'payments') {
          need(row.id ? isMgr() : ((row.direction === 'thu' && (row.category || 'ban_hang') === 'ban_hang') || isMgr()));
          // Nhân viên chỉ lập phiếu thu trên đơn của mình (giống policy payments_insert bản 7.0)
          if (!row.id && !isMgr() && row.order_id) { const o = db.orders.find(x => x.id === Number(row.order_id)); need(o && (o.created_by === uid || o.salesperson_id === uid)); }
        }
        else need(true);
        if (t === 'payments' && row.id) {
          const cur = db.payments.find(x => x.id === row.id);
          if (locked(cur.pay_date) || locked(row.pay_date)) throw lockErr();
          if (!(Number(row.amount) > 0)) throw new Error('Số tiền phải lớn hơn 0');
          Object.assign(cur, pickFields('payments', row), { updated_by: uid, updated_at: nowIso() });
          save(); return delay(cur);
        }
        const r = t === 'payments' ? addPaymentRaw(row) : upsert(t, row);
        save(); return delay(r);
      },
      async deleteRow(t, id) {
        if (t === 'customers') throw new Error('Khách hàng không được xoá, để giữ sổ công nợ');
        // Bản 9.0: thị trường, ảnh, khách tham gia chương trình: người ghi tự xoá được
        if (['customer_markets', 'customer_photos', 'program_joins'].includes(t)) need(isMgr() || db[t].find(x => x.id === id)?.created_by === uid); else need(isMgr());
        if (t === 'sales_programs') db.program_joins = db.program_joins.filter(j => j.program_id !== id);
        if (t === 'sales_teams') { db.sales_team_members = db.sales_team_members.filter(m => m.team_id !== id); db.sales_goals = db.sales_goals.filter(g => g.team_id !== id); }
        if (t === 'sales_goals') { const kill = new Set([id]); let more = true; while (more) { more = false; db.sales_goals.forEach(g => { if (g.parent_id && kill.has(g.parent_id) && !kill.has(g.id)) { kill.add(g.id); more = true; } }); } db.sales_goals = db.sales_goals.filter(g => g.id === id || !kill.has(g.id)); }
        if (t === 'customers') ['customer_markets', 'customer_photos', 'program_joins'].forEach(k => { db[k] = db[k].filter(x => x.customer_id !== id); });
        if (t === 'payments' && locked(db.payments.find(x => x.id === id)?.pay_date)) throw lockErr();
        if (t === 'payments') db.order_commissions.forEach(l => { if (l.payment_id === id) Object.assign(l, { payment_id: null, paid_amount: null, paid_at: null }); });
        if (t === 'agents' && db.order_commissions.some(l => l.agent_id === id)) throw new Error('Cộng tác viên đã có hoa hồng trên đơn, không xoá được. Bỏ chọn "Đang hợp tác" thay vì xoá.');
        if (t === 'commission_plans') db.order_commissions.forEach(l => { if (l.plan_id === id) l.plan_id = null; });
        if (t === 'locations' && (db.stock_moves.some(m => m.location_id === id) || db.picking_ops.some(o => o.location_id === id || o.dest_location_id === id))) throw new Error('Vị trí đã có hàng nhập xuất, không xoá được. Bỏ chọn "Đang dùng" thay vì xoá.');
        if (t === 'customers' && (db.orders.some(o => o.partner_id === id && DOC.order.counted.includes(o.status)) || db.payments.some(p => p.customer_id === id))) throw new Error('Khách đã có đơn ghi nợ hoặc phiếu thu, xoá sẽ làm mất công nợ. Giữ hồ sơ (có thể ghi chú "ngừng giao dịch") thay vì xoá.');
        if (t === 'suppliers' && (db.purchases.some(o => o.partner_id === id && DOC.purchase.counted.includes(o.status)) || db.payments.some(p => p.supplier_id === id))) throw new Error('Nhà cung cấp đã có đơn nhận hàng hoặc phiếu chi, xoá sẽ làm mất công nợ. Giữ hồ sơ thay vì xoá.');
        if (t === 'products' && db.stock_moves.some(m => m.product_id === id)) throw new Error('Sản phẩm đã có nhập xuất kho, xoá sẽ làm sai báo cáo kho và lời lỗ các kỳ trước. Bỏ chọn "Đang bán" thay vì xoá.');
        if (t === 'payroll_runs' && db.payroll_runs.find(x => x.id === id)?.status === 'da_chi') throw new Error('Bảng lương đã chi, không mở lại được. Muốn sửa thì ghi điều chỉnh vào tháng sau.');
        if (t === 'sales_targets' && db.payroll_runs.some(x => x.month === db.sales_targets.find(y => y.id === id)?.month)) throw new Error('Bảng lương tháng này đã chốt, mở lại bảng lương rồi mới sửa chỉ tiêu');
        if (t === 'product_categories' && db.products.some(p => p.categ_id === id)) throw new Error('Danh mục đang gắn với sản phẩm. Chuyển các sản phẩm sang danh mục khác rồi mới xoá.');
        if (t === 'product_categories' && db.product_categories.some(c => c.parent_id === id)) throw new Error('Danh mục còn danh mục con. Xoá hoặc chuyển danh mục con trước.');
        if (t === 'product_categories') db.pricelist_items = db.pricelist_items.filter(r => r.categ_id !== id);
        if (t === 'customers') db.discount_rules = db.discount_rules.filter(r => r.customer_id !== id);
        if (t === 'products') db.discount_rules = db.discount_rules.filter(r => !(r.product_id === id && r.kind === 'san_pham'));
        db[t] = db[t].filter(x => x.id !== id);
        if (t === 'customers') { db.orders.forEach(o => { if (o.partner_id === id) o.partner_id = null; }); db.payments.forEach(p => { if (p.customer_id === id) p.customer_id = null; }); }
        if (t === 'suppliers') { db.purchases.forEach(o => { if (o.partner_id === id) o.partner_id = null; }); db.payments.forEach(p => { if (p.supplier_id === id) p.supplier_id = null; }); }
        if (t === 'products') {
          db.stock_moves = db.stock_moves.filter(m => m.product_id !== id);
          [db.order_items, db.purchase_items, db.picking_items].forEach(a => a.forEach(i => { if (i.product_id === id) i.product_id = null; }));
          db.count_items = db.count_items.filter(i => i.product_id !== id);
        }
        if (TABLE_MODEL[t]) dropMail(TABLE_MODEL[t], id);
        save();
      },
      async saveProfileFields(id, doi) {
        const cur = db.profiles.find(x => x.id === id);
        if (!cur) throw new Error('Không tìm thấy thành viên');
        const p = { id, full_name: cur.full_name, role: 'role' in doi ? doi.role : cur.role, active: 'active' in doi ? doi.active : cur.active };
        if ('see_margin' in doi) p.see_margin = doi.see_margin;
        if ('no_settings' in doi) p.no_settings = doi.no_settings;
        return this.saveProfile(p);
      },
      async saveProfile(p) {
        need(isMgr());
        const cur = db.profiles.find(x => x.id === p.id);
        if (!cur) throw new Error('Không tìm thấy thành viên');
        const left = db.profiles.filter(x => x.active && x.role === 'quan_ly' && x.id !== cur.id).length + (p.active && p.role === 'quan_ly' ? 1 : 0);
        if (!left) throw new Error('Cần ít nhất 1 Quản lý đang hoạt động');
        Object.assign(cur, { full_name: p.full_name, role: p.role, active: p.active });
        if ('see_margin' in p) { if (!me().see_margin) throw new Error('Chỉ người đang có quyền Xem lợi nhuận mới bật, tắt quyền này'); cur.see_margin = !!p.see_margin; }
        if ('no_settings' in p) { if (me().no_settings) throw new Error('Tài khoản của bạn không có quyền Cài đặt'); cur.no_settings = !!p.no_settings; }
        save(); return delay(cur);
      },
      async createMember(m) {
        need(isMgr());
        const email = String(m.email).trim().toLowerCase();
        if (db.profiles.some(p => p.email === email)) throw new Error('Email này đã có tài khoản');
        checkPw(m.password, email);
        db.profiles.push({ id: 'u' + nextId('profiles'), email, full_name: m.full_name, role: m.role, active: true, must_change_password: true, created_at: nowIso() });
        save(); return delay({ ok: true });
      },
      async resetMemberPassword(id, password) {
        need(isMgr());
        const p = db.profiles.find(x => x.id === id);
        if (!p) throw new Error('Không tìm thấy thành viên');
        checkPw(password, p.email);
        p.must_change_password = true; save();
        return delay({ ok: true });
      },

      // ----- Giai đoạn bán hàng, duyệt giá, cần hỗ trợ, mất đơn, vòng đời khách -----
      async setStage(id, stage) {
        const d = db.orders.find(x => x.id === id);
        if (!d) throw new Error('Không tìm thấy đơn');
        need(canEditDoc('order', d));
        if (d.status !== 'moi') throw new Error('Chỉ báo giá mới chuyển giữa Báo giá và Đàm phán');
        if (!['bao_gia', 'dam_phan'].includes(stage)) throw new Error('Giai đoạn không hợp lệ');
        if (d.approval_state === 'can_duyet') throw new Error('Đơn đang chờ duyệt giá');
        const from = stageKey(d);
        d.stage = stage; stageLog(d);
        if (from !== stage) postRaw({ model: 'order', res_id: d.id, kind: 'tracking', values: [{ f: 'stage', label: 'Giai đoạn', old: STAGE_LBL[from] || from, new: STAGE_LBL[stage] }] });
        save(); return delay(d);
      },
      async approvePrice(id, ok, note) {
        need(isMgr());
        const d = db.orders.find(x => x.id === id);
        if (!d || d.approval_state !== 'can_duyet') throw new Error('Đơn không ở trạng thái chờ duyệt giá');
        Object.assign(d, { approval_state: ok ? 'duyet' : 'tu_choi', approval_by: uid, approval_at: nowIso(), approval_note: note || d.approval_note });
        if (!ok) d.stage = 'dam_phan';
        stageLog(d);
        postRaw({ model: 'order', res_id: d.id, kind: 'note', body: (ok ? 'Đã duyệt giá' : 'Từ chối giá, sửa lại giá theo chính sách') + (note ? ': ' + note : ''), to: [d.salesperson_id || d.created_by] });
        save(); return delay(d);
      },
      async reviewOrderRecording(id, action, note) {
        const d = db.orders.find(x => x.id === id);
        need(d && canEditDoc('order', d));
        if (d.status !== 'moi') throw new Error('Chỉ thao tác ghi số trên đơn nháp');
        if (action === 'request') {
          if (d.approval_state === 'can_duyet') throw new Error('Đơn đã chờ Quản lý');
          Object.assign(d, { approval_state: 'can_duyet', approval_note: 'Đề nghị ghi số', approval_by: null, approval_at: null, updated_at: nowIso() });
          stageLog(d);
          postRaw({ model: 'order', res_id: d.id, kind: 'note', body: 'Đề nghị ghi số', to: db.profiles.filter(p => p.active && ['admin', 'quan_ly'].includes(p.role)).map(p => p.id) });
          save(); return delay(d);
        }
        const reason = String(note || '').trim().slice(0, 500);
        if (action === 'approve') {
          await api.approvePrice(id, true, reason);
          return api.setDocStatus('order', id, 'da_xac_nhan');
        }
        if (!['reject', 'revise'].includes(action)) throw new Error('Thao tác ghi số không hợp lệ');
        if (!reason) throw new Error('Ghi lý do hoặc nội dung cần sửa');
        return api.approvePrice(id, false, (action === 'revise' ? 'Yêu cầu sửa đơn: ' : 'Từ chối ghi số: ') + reason);
      },
      async requestHelp(id, h) {
        const d = db.orders.find(x => x.id === id);
        if (!d) throw new Error('Không tìm thấy đơn');
        // Chỉ người lập, nhân viên bán hàng của đơn, Quản lý (giống request_order_help bản 7.0)
        need(isMgr() || d.created_by === uid || d.salesperson_id === uid);
        if (!h.reason) throw new Error('Chọn vướng mắc');
        const to = h.to || db.profiles.find(p => p.role === 'quan_ly' && p.active)?.id;
        Object.assign(d, { help_reason: h.reason, help_note: h.note || '', help_to: to, help_at: nowIso(), help_by: uid });
        const lbl = HELP_LBL[h.reason] || h.reason;
        db.activities.push({ id: nextId('activities'), model: 'order', res_id: d.id, res_name: resName('order', d.id), type: 'todo', summary: 'Hỗ trợ: ' + lbl, note: h.note || '', due_date: new Date().toISOString().slice(0, 10), user_id: to, created_by: uid, created_at: nowIso() });
        followRaw('order', d.id, to);
        postRaw({ model: 'order', res_id: d.id, kind: 'note', body: `Cần hỗ trợ (${lbl})${h.note ? ': ' + h.note : ''}`, to: [to] });
        save(); return delay(d);
      },
      async resolveHelp(id, note) {
        const d = db.orders.find(x => x.id === id);
        if (!d || !d.help_reason) throw new Error('Đơn không có yêu cầu hỗ trợ');
        need(isMgr() || d.help_to === uid || d.help_by === uid);
        const lbl = HELP_LBL[d.help_reason] || d.help_reason;
        db.activities = db.activities.filter(a => !(a.model === 'order' && a.res_id === d.id && String(a.summary).startsWith('Hỗ trợ:')));
        postRaw({ model: 'order', res_id: d.id, kind: 'note', body: `Đã hỗ trợ xong (${lbl})${note ? ': ' + note : ''}`, to: [d.help_by] });
        Object.assign(d, { help_reason: null, help_note: '', help_to: null, help_at: null, help_by: null });
        save(); return delay(d);
      },
      async setLostReason(id, reason) {
        const d = db.orders.find(x => x.id === id);
        if (!d) throw new Error('Không tìm thấy đơn');
        need(canEditDoc('order', d) || isMgr());
        d.lost_reason = reason || '';
        save(); return delay(d);
      },
      // Vòng đời chỉ do app tự tính: không nhận đặt tay (manual luôn false)
      async setLifecycle(cid, state, manual, note) {
        need(true);
        if (manual) throw new Error('Vòng đời khách do app tự tính, không đổi tay được');
        const c = db.customers.find(x => x.id === cid);
        if (!c) throw new Error('Không tìm thấy khách');
        if (c.lifecycle === state && !c.lifecycle_manual) return delay(c);
        c.lifecycle = state; c.lifecycle_manual = false; c.lifecycle_at = nowIso();
        db.customer_stages.push({ id: nextId('customer_stages'), customer_id: cid, state, manual: false, note: note || '', at: nowIso(), by: uid });
        save(); return delay(c);
      },
      async uploadImage(folder, dataUrl) { need(true); return dataUrl; },
      // Chạy thử: xoá hết dữ liệu nghiệp vụ, giữ người dùng và cài đặt (để nhập dữ liệu thật của nhóm xem thử)
      async clearData() {
        need(isMgr());
        const keep = { version: db.version, profiles: db.profiles, settings: db.settings, seq: { profiles: db.seq.profiles } };
        Object.keys(db).forEach(k => { if (!(k in keep)) db[k] = Array.isArray(db[k]) ? [] : db[k]; });
        db.seq = keep.seq; db.settings.default_location_id = 1;
        db.locations = [{ id: 1, code: 'KHO', name: 'Kho chính', active: true, note: '', created_by: uid, created_at: nowIso() }]; db.seq.locations = 1;
        save(); return delay(true);
      },
      // Nhập dữ liệu từ Excel (chạy thử): ghi theo đúng ngày chứng từ để tồn kho, giá vốn, lời lỗ đúng kỳ
      async importData(plan, onStep) {
        need(isMgr());
        const ids = { customers: {}, suppliers: {}, products: {}, brands: {} };
        const out = { created: {}, errors: [] };
        const inc = k => { out.created[k] = (out.created[k] || 0) + 1; };
        plan.brands.forEach(b => { const ex = db.brands.find(x => x.name.toLowerCase() === b.name.toLowerCase()); ids.brands[b.key] = ex ? ex.id : upsert('brands', { name: b.name, code_prefix: b.prefix, logo: '', note: 'Nhập từ Excel', active: true }).id; if (!ex) inc('brands'); });
        plan.products.forEach(p => {
          const ex = db.products.find(x => x.sku === p.sku);
          if (ex) { ids.products[p.sku] = ex.id; if (!ex.invoice_name && p.invoice_name) ex.invoice_name = p.invoice_name; if (!ex.brand_id && p.brand) ex.brand_id = ids.brands[p.brand]; if (!ex.categ_id && window.DMS_CATEG) ex.categ_id = window.DMS_CATEG.ensurePathSync(db.product_categories, window.DMS_CATEG.classify(ex), r => upsert('product_categories', r)); return; }
          ids.products[p.sku] = upsert('products', { sku: p.sku, name: p.name, unit: p.unit || 'cái', price: p.price || 0, cost: 0, min_qty: 0, active: true, tracking: 'none', brand_id: ids.brands[p.brand] || null, image: '', invoice_name: p.invoice_name || '', category: p.category || '', kind: (/^bảo hành$|^phí |^dịch vụ|^vận chuyển|^lắp đặt/i.test(p.name) ? 'dich_vu' : 'hang_hoa') }).id; inc('products');
          { const np = db.products.find(x => x.id === ids.products[p.sku]); if (np && window.DMS_CATEG) np.categ_id = window.DMS_CATEG.ensurePathSync(db.product_categories, window.DMS_CATEG.classify(np), r => upsert('product_categories', r)); }
        });
        const party = (t, x) => { const ex = db[t].find(y => y.name.toLowerCase() === x.name.toLowerCase()); if (ex) return ex.id; inc(t); return upsert(t, { name: x.name, phone: x.phone || '', email: '', address: x.address || '', note: x.note || '', ...(t === 'customers' ? { province: x.province || '' } : { tax_code: x.tax_code || '' }) }).id; };
        plan.customers.forEach(c => { ids.customers[c.key] = party('customers', c); });
        plan.suppliers.forEach(c => { ids.suppliers[c.key] = party('suppliers', c); });
        const docs = [...plan.purchases.map(d => ({ ...d, t: 'purchase' })), ...plan.orders.map(d => ({ ...d, t: 'order' }))].sort((a, b) => a.date.localeCompare(b.date) || (a.t === 'purchase' ? -1 : 1));
        let n = 0;
        for (const dd of docs) {
          try {
            const at = dd.date + 'T09:00:00.000Z';
            const pid = dd.t === 'order' ? ids.customers[dd.partner] : ids.suppliers[dd.partner];
            const partner = db[dd.t === 'order' ? 'customers' : 'suppliers'].find(x => x.id === pid);
            const items = dd.lines.map(l => { const p = db.products.find(x => x.id === ids.products[l.sku]); return { product_id: p?.id || null, product_name: p?.name || l.name, unit: p?.unit || 'cái', qty: l.qty, price: l.price, discount: l.discount || 0 }; });
            const d = saveDocRaw(dd.t, { order_date: dd.date, partner_id: pid, partner_name: partner.name, phone: partner.phone, address: partner.address, shipping_fee: 0, discount: dd.discount || 0, note: dd.note || '', salesperson_id: uid }, items, at, uid);
            if (dd.ref) d.note = (d.note ? d.note + ' · ' : '') + 'Số CT gốc ' + dd.ref;
            if (dd.t === 'order') { setStatusRaw('order', d, 'da_xac_nhan', at, uid); setStatusRaw('order', d, 'dang_giao', at, uid); setStatusRaw('order', d, 'hoan_tat', at, uid); if (plan.paid) addPaymentRaw({ pay_date: dd.date, direction: 'thu', category: 'ban_hang', customer_id: pid, order_id: d.id, partner_name: partner.name, amount: d.total, method: 'chuyen_khoan', note: 'Nhập từ Excel' }, at, uid); }
            else { setStatusRaw('purchase', d, 'da_dat', at, uid); setStatusRaw('purchase', d, 'da_nhan', at, uid); if (plan.paid) addPaymentRaw({ pay_date: dd.date, direction: 'chi', category: 'mua_hang', supplier_id: pid, purchase_id: d.id, partner_name: partner.name, amount: d.total, method: 'chuyen_khoan', note: 'Nhập từ Excel' }, at, uid); }
            inc(dd.t === 'order' ? 'orders' : 'purchases');
          } catch (e) { out.errors.push(`${dd.ref || dd.date} ${dd.partner}: ${e.message}`); }
          if (++n % 20 === 0) { onStep?.(n, docs.length); await new Promise(r => setTimeout(r, 0)); }
        }
        save(); return delay(out);
      },
      async saveOrderInfo(id, bill) {
        const d = db.orders.find(x => x.id === id); need(d && canEditDoc('order', d));
        const k = ['need', 'name', 'tax_code', 'address', 'email', 'note'];
        d.bill_info = Object.fromEntries(Object.entries(bill || {}).filter(([x]) => k.includes(x)).map(([x, v]) => [x, x === 'need' ? !!v : String(v ?? '').slice(0, 300)]));
        d.updated_at = new Date().toISOString(); save(); return delay(d.updated_at);
      },
      // Bản chạy thử: ảnh CK lưu thẳng dạng data: (đã thu nhỏ) trong proof_path
      async uploadProof(blob) { need(true); return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); }); },
      async proofUrl(path) { return path; },
      async uploadChatFile(file) {
        need(true);
        if (!file || file.size > 10 * 1024 * 1024) throw new Error('Tệp tối đa 10 MB');
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
        return { path: data, name: file.name || 'tep', type: file.type || 'application/octet-stream', size: file.size || 0 };
      },
      async chatFileUrl(path) { return path || ''; },
      async saveDoc(type, head, items) {
        need(true);
        if (head.id) { const d = db[DOC[type].table].find(x => x.id === head.id); need(d && canEditDoc(type, d)); }
        const d = saveDocRaw(type, head, items);
        save(); return delay(d);
      },
      async setDocStatus(type, id, status) {
        const d = db[DOC[type].table].find(x => x.id === id);
        if (!d) throw new Error('Không tìm thấy chứng từ');
        const kho = db.settings?.phu_trach_kho || [], buocKho = type === 'order' && ['dang_giao', 'hoan_tat'].includes(status) && ['da_xac_nhan', 'dang_giao'].includes(d.status);
        need(buocKho && kho.length ? isMgr() || kho.includes(uid) : canEditDoc(type, d));
        if (type === 'order' && status === 'huy' && (d.status === 'dang_giao' || db.pickings.some(k => k.src_type === 'order' && k.src_id === id && k.type === 'xuat' && k.status === 'hoan_tat')) && kho.length && !isMgr()) throw new Error('Hàng đã xuất kho, nhờ Quản lý huỷ đơn.');
        if (type === 'order' && status === 'hoan_tat' && d.status !== 'hoan_tat' && !(db.messages || []).some(m => m.model === 'order' && m.res_id === id && m.values?.phieu_ky)) throw new Error('Cần ảnh phiếu giao hàng có chữ ký rồi mới hoàn thành giao hàng được.');
        const fl = DOC[type].flow, a = fl.indexOf(d.status), b = fl.indexOf(status);
        // Như trigger orders_chi_quan_ly_xac_nhan (supabase/41)
        if (type === 'order' && d.status === 'moi' && !['moi', 'huy'].includes(status) && !isMgr()) throw new Error('Chỉ Quản lý xác nhận đơn. Dùng Đề nghị ghi số.');
        if (!(status === 'huy' || (a >= 0 && b > a) || isMgr())) throw new Error('Chỉ Quản lý được đưa chứng từ về trạng thái trước');
        if (d.status === 'huy' && status !== 'huy' && !isMgr()) throw new Error('Chỉ Quản lý được mở lại chứng từ đã huỷ');
        // Bản 9.0: như orders_debt_guard (supabase/11), chế độ "chặn"
        if (type === 'order' && d.status === 'moi' && status === 'da_xac_nhan' && !isMgr() && d.partner_id) {
          const tm = debtTerms(d.partner_id);
          if (tm.mode === 'chan') {
            const s = debtState(d.partner_id, d.id), f = x => Number(x).toLocaleString('vi-VN');
            if (tm.limit != null && s.balance + Number(d.total) > Number(tm.limit)) throw new Error(`Khách vượt hạn mức nợ ${f(tm.limit)} ₫ (đang nợ ${f(s.balance)} ₫, đơn này ${f(d.total)} ₫). Thu bớt nợ hoặc nhờ Quản lý chốt đơn.`);
            if (tm.days != null && s.balance > 0.5 && s.oldest_days > Number(tm.days)) throw new Error(`Khách có nợ quá hạn (đơn nợ cũ nhất ${s.oldest_days} ngày, được nợ ${tm.days} ngày). Thu nợ trước hoặc nhờ Quản lý chốt đơn.`);
          }
        }
        setStatusRaw(type, d, status);
        save(); return delay(d);
      },
      async deleteDoc(type, id) {
        need(isMgr());
        const cfg = DOC[type];
        const d = db[cfg.table].find(x => x.id === id);
        if (d && cfg.stockOn.includes(d.status)) throw new Error('Chứng từ đã xuất/nhập kho, hãy Huỷ trước rồi mới xoá');
        if (type === 'order' && db.order_commissions.some(l => l.doc_id === id && l.payment_id)) throw new Error('Đơn đã chi hoa hồng, không xoá được');
        if (d && d.status !== cfg.first && locked(d.order_date)) throw lockErr();
        if (type === 'order') db.order_commissions = db.order_commissions.filter(l => l.doc_id !== id);
        dropMail(type, id);
        db[cfg.table] = db[cfg.table].filter(x => x.id !== id);
        db[cfg.items] = db[cfg.items].filter(i => i.doc_id !== id);
        db.pickings.forEach(pk => { if (pk.src_type === type && pk.src_id === id && pk.status === 'san_sang') pk.status = 'huy'; });
        const fk = type === 'order' ? 'order_id' : 'purchase_id';
        db.payments.forEach(p => { if (p[fk] === id) p[fk] = null; });
        save();
      },
      async history(type, id) { return delay(db.doc_history.filter(h => h.doc_type === type && h.doc_id === id).sort((a, b) => a.changed_at.localeCompare(b.changed_at))); },

      // ----- Phiếu nhập / xuất khác (không gắn chứng từ) -----
      async savePicking(head, items) {
        need(true);
        // Gộp các dòng cùng sản phẩm (2 dòng trùng sẽ không xác nhận được và ghi sổ gấp đôi)
        { const m = new Map(); items.forEach(i => { const k = i.product_id || 'n:' + i.product_name; const x = m.get(k); if (x) { const q = Number(x.qty) + Number(i.qty); x.unit_cost = q ? (Number(x.unit_cost || 0) * Number(x.qty) + Number(i.unit_cost || 0) * Number(i.qty)) / q : 0; x.qty = q; } else m.set(k, { ...i }); }); items = [...m.values()]; }
        if (head.id) {
          const pk = findPk(head.id);
          if (pk.src_type) throw new Error('Phiếu sinh từ đơn hàng, sửa ở đơn gốc');
          if (pk.status !== 'nhap') throw new Error('Chỉ sửa được phiếu nháp');
          need(isMgr() || pk.created_by === uid);
          Object.assign(pk, { reason: head.reason, partner_name: head.partner_name || '', pick_date: head.pick_date, note: head.note || '', location_id: head.location_id || null, dest_location_id: head.dest_location_id || null, updated_by: uid, updated_at: nowIso() });
          noSvc(items, 'phiếu kho');
          setPickingLines(pk, items);
          if (head.ops) setOps(pk, head.ops);
          save(); return delay(pk);
        }
        const pk = manualPickingRaw(head, items, 'nhap');
        save(); return delay(pk);
      },
      async savePickingOps(id, ops) {
        const pk = findPk(id);
        if (!['nhap', 'san_sang'].includes(pk.status)) throw new Error('Phiếu đã xử lý, không sửa chi tiết được');
        if (pk.src_type) { const d = db[DOC[pk.src_type].table].find(x => x.id === pk.src_id); need(d && canEditDoc(pk.src_type, d)); }
        else need(isMgr() || pk.created_by === uid);
        setOps(pk, ops === 'auto' ? autoOps(pk) : ops);
        save();
      },
      async pickingAction(id, action) {
        const pk = findPk(id);
        const st0 = pk.status;
        const done = () => { if (action !== 'delete' && pk.status !== st0) { const L = window.DMS?.PICK || {}; postRaw({ model: 'picking', res_id: pk.id, kind: 'tracking', values: [{ f: 'status', label: 'Trạng thái', old: L[st0]?.label || st0, new: L[pk.status]?.label || pk.status }] }); } };
        if (pk.src_type) {
          const cfg = DOC[pk.src_type];
          const d = db[cfg.table].find(x => x.id === pk.src_id);
          if (!d) throw new Error('Không tìm thấy chứng từ gốc');
          { const kho = db.settings?.phu_trach_kho || []; need(pk.src_type === 'order' && kho.length ? isMgr() || kho.includes(uid) : canEditDoc(pk.src_type, d)); }
          if (action === 'validate') { if (pk.status !== 'san_sang') throw new Error('Phiếu không ở trạng thái chờ'); setStatusRaw(pk.src_type, d, cfg.done); }
          else throw new Error('Phiếu sinh từ đơn hàng: huỷ ở đơn gốc');
        } else {
          if (action === 'validate') { need(isMgr()); if (pk.status !== 'nhap' && pk.status !== 'san_sang') throw new Error('Phiếu đã xử lý'); validatePicking(pk); }
          else if (action === 'cancel') { need(isMgr() || pk.created_by === uid); if (pk.status === 'hoan_tat') throw new Error('Phiếu đã ghi sổ, không huỷ được. Lập phiếu ngược lại nếu cần.'); pk.status = 'huy'; }
          else if (action === 'delete') { need(isMgr()); if (pk.status === 'hoan_tat') throw new Error('Phiếu đã ghi sổ, không xoá được'); db.pickings = db.pickings.filter(x => x.id !== id); db.picking_items = db.picking_items.filter(i => i.doc_id !== id); db.picking_ops = db.picking_ops.filter(o => o.doc_id !== id); dropMail('picking', id); }
        }
        done();
        save();
      },
      // ----- Giao theo lần, đề nghị xuất hoá đơn, hoá đơn điện tử (giống supabase/06-giao-hoa-don-ctv.sql) -----
      async deliverPartial(id, lines) {
        const pk = findPk(id);
        if (pk.src_type !== 'order' || pk.reason !== 'ban') throw new Error('Chỉ giao theo lần với phiếu xuất của đơn bán');
        if (pk.status !== 'san_sang') throw new Error('Phiếu không ở trạng thái chờ');
        const d = db.orders.find(x => x.id === pk.src_id);
        need(d && canEditDoc('order', d));
        if (d.status !== 'da_xac_nhan') throw new Error('Đơn phải ở trạng thái Đã xác nhận mới giao theo lần');
        const want = {}, nm = {}, got = {};
        db.picking_items.filter(i => i.doc_id === pk.id && i.product_id).forEach(i => { want[i.product_id] = (want[i.product_id] || 0) + Number(i.qty); nm[i.product_id] = i.product_name; });
        (lines || []).forEach(l => { got[l.product_id] = (got[l.product_id] || 0) + (Number(l.qty) || 0); });
        Object.entries(got).forEach(([pid, q]) => {
          if (!(pid in want)) throw new Error('Có mặt hàng không nằm trên phiếu');
          if (q < 0 || q > want[pid] + 1e-9) throw new Error(`Số giao của "${nm[pid]}" phải từ 0 tới ${want[pid]}`);
        });
        const done = Object.keys(want).filter(pid => (got[pid] || 0) > 0).map(pid => ({ product_id: +pid, qty: got[pid], unit_cost: 0 }));
        const left = Object.keys(want).filter(pid => want[pid] - (got[pid] || 0) > 1e-9).map(pid => ({ product_id: +pid, qty: want[pid] - (got[pid] || 0), unit_cost: 0 }));
        if (!done.length) throw new Error('Nhập số thực giao cho ít nhất 1 dòng');
        const lan = db.pickings.filter(x => x.src_type === 'order' && x.src_id === d.id && x.reason === 'ban' && x.status === 'hoan_tat').length + 1;
        if (!left.length) { setStatusRaw('order', d, 'dang_giao'); save(); return { done: pk.id, back: null, lan, full: true }; }
        setPickingLines(pk, done);
        Object.assign(pk, { note: ((pk.note || '') + ' Giao lần ' + lan).trim(), pick_date: nowIso().slice(0, 10) });
        validatePicking(pk);
        const back = newPicking({ ...DOC.order.main, src_type: 'order', src_id: d.id, src_code: d.code, partner_name: d.partner_name, location_id: d.location_id || null, note: `Phần còn lại sau lần giao ${lan} (${pk.code})` }, left, 'san_sang');
        postRaw({ model: 'order', res_id: d.id, kind: 'note', body: `Giao lần ${lan} (${pk.code}). Phần còn lại chờ giao ở phiếu ${back.code}.` });
        save();
        return { done: pk.id, back: back.id, lan, full: false };
      },
      async requestInvoice(pickingId, note) {
        const pk = findPk(pickingId);
        if (pk.src_type !== 'order' || pk.reason !== 'ban') throw new Error('Chỉ đề nghị xuất hoá đơn cho phiếu xuất bán hàng');
        if (pk.status !== 'hoan_tat') throw new Error('Phiếu chưa xuất kho: giao xong mới đề nghị xuất hoá đơn');
        const o = db.orders.find(x => x.id === pk.src_id);
        need(o && (isMgr() || o.created_by === uid || o.salesperson_id === uid));
        if (o.status === 'huy') throw new Error('Đơn đã huỷ');
        db.invoice_requests = db.invoice_requests || [];
        if (db.invoice_requests.some(r => r.picking_id === pk.id && r.status !== 'huy')) throw new Error('Lần giao này đã có đề nghị xuất hoá đơn');
        const c = db.customers.find(x => x.id === o.partner_id) || {};
        const day = (pk.done_at || nowIso()).slice(0, 10);
        const rate = db.settings.vat_out_rate != null && db.settings.vat_out_rate !== '' ? Number(db.settings.vat_out_rate) : (day < '2027-01-01' ? 8 : 10);
        const k = Number(o.subtotal) > 0 ? Math.max(Number(o.subtotal) - Number(o.discount || 0), 0) / Number(o.subtotal) : 1;
        const first = !db.invoice_requests.some(r => r.order_id === o.id && r.status !== 'huy');
        const ois = db.order_items.filter(i => i.doc_id === o.id);
        const out = [];
        const qn = {};
        db.picking_items.filter(i => i.doc_id === pk.id && i.product_id).forEach(i => { qn[i.product_id] = (qn[i.product_id] || 0) + Number(i.qty); });
        const byP = {};
        ois.filter(i => i.product_id && !isSvc(i.product_id)).forEach(i => { const b = byP[i.product_id] = byP[i.product_id] || { ln: i.line_no || 0, nm: i.product_name, un: i.unit || '', a: 0, q: 0 }; b.a += lineAmt(i.qty, i.price, i.discount); b.q += Number(i.qty); });
        Object.entries(qn).forEach(([pid, q]) => { const b = byP[pid]; if (b) out.push({ ln: b.ln, product_id: +pid, product_name: b.nm, unit: b.un, qty: q, price: Math.round(b.a / b.q * k) }); });
        if (first) {
          ois.filter(i => !i.product_id || isSvc(i.product_id)).forEach(i => out.push({ ln: i.line_no || 0, product_id: i.product_id || null, product_name: i.product_name, unit: i.unit || '', qty: Number(i.qty), price: Math.round(lineAmt(i.qty, i.price, i.discount) / Number(i.qty) * k) }));
          if (Number(o.shipping_fee) > 0) out.push({ ln: 100000, product_id: null, product_name: 'Phí vận chuyển', unit: '', qty: 1, price: Number(o.shipping_fee) });
        }
        if (!out.length) throw new Error('Phiếu không có dòng hàng nào để xuất hoá đơn');
        const incl = db.settings.price_incl_vat === true;
        const L = out.sort((a, b) => a.ln - b.ln).map(({ ln, ...l }) => { const gross = Math.round(l.qty * l.price); const amount = incl ? Math.round(gross * 100 / (100 + rate)) : gross;
          return { ...l, price: incl ? Math.round(l.price * 100 / (100 + rate)) : l.price, amount, vat_rate: rate, vat: incl ? gross - amount : Math.round(amount * rate / 100) }; });
        const u = L.reduce((x, l) => x + l.amount, 0), v = L.reduce((x, l) => x + l.vat, 0);
        const id = nextId('invoice_requests');
        const r = { id, code: 'DN' + String(id).padStart(4, '0'), order_id: o.id, picking_id: pk.id, partner_id: o.partner_id, partner_name: o.partner_name, tax_code: c.tax_code || '', address: c.address || o.address || '',
          lines: L, amount_untaxed: u, vat_amount: v, total: u + v, status: 'cho_xuat', note: String(note || '').slice(0, 500), inv_no: '', inv_series: '', inv_date: null, inv_tax_code: '', inv_untaxed: null, inv_vat: null, inv_total: null,
          xml_path: '', pdf_path: '', match_note: '', attached_via: '', requested_by: uid, requested_at: nowIso(), done_by: null, done_at: null, updated_at: nowIso() };
        db.invoice_requests.push(r);
        postRaw({ model: 'order', res_id: o.id, kind: 'note', body: `Đề nghị xuất hoá đơn ${r.code} cho lần giao ${pk.code}: ${Number(r.total).toLocaleString('vi-VN')} đ` });
        save();
        return clone(r);
      },
      async cancelInvoice(id, reason) {
        const r = (db.invoice_requests || []).find(x => x.id === id);
        if (!r) throw new Error('Không tìm thấy đề nghị');
        need(isMgr() || (r.requested_by === uid && r.status === 'cho_xuat'));
        if (r.status === 'huy') return;
        Object.assign(r, { status: 'huy', match_note: (r.match_note + ' Huỷ: ' + (reason || '')).trim(), updated_at: nowIso() });
        postRaw({ model: 'order', res_id: r.order_id, kind: 'note', body: `Huỷ đề nghị xuất hoá đơn ${r.code}${reason ? ': ' + reason : ''}` });
        save();
      },
      // Chạy trên máy: file HĐĐT giữ trong trình duyệt dưới dạng data URL (chỉ để thử luồng)
      async attachInvoice(id, meta, files) {
        need(true);
        const r = (db.invoice_requests || []).find(x => x.id === id);
        if (!r) throw new Error('Không tìm thấy đề nghị');
        if (r.status === 'huy') throw new Error('Đề nghị đã huỷ');
        if (r.status === 'da_xuat' && !isMgr() && ((meta?.inv_no && meta.inv_no !== r.inv_no) || (files?.xml && r.xml_path) || (files?.pdf && r.pdf_path))) throw new Error(`Đề nghị đã có hoá đơn số ${r.inv_no}, chỉ Quản lý sửa được`);
        db.invoice_files = db.invoice_files || {};
        const read = f => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => no(new Error('Không đọc được file')); fr.readAsDataURL(f); });
        for (const k of ['xml', 'pdf']) { const f = files?.[k]; if (!f) continue; const path = `${id}/${Date.now()}-${k}.${k}`; db.invoice_files[path] = await read(f); r[k + '_path'] = path; }
        const m = meta || {};
        const was = r.status;
        Object.assign(r, { inv_no: m.inv_no || r.inv_no, inv_series: m.inv_series || r.inv_series, inv_date: m.inv_date || r.inv_date, inv_tax_code: m.tax_code || r.inv_tax_code,
          inv_untaxed: m.untaxed ?? r.inv_untaxed, inv_vat: m.vat ?? r.inv_vat, inv_total: m.total ?? r.inv_total, match_note: m.note || r.match_note, attached_via: 'app', updated_at: nowIso() });
        if (r.status === 'cho_xuat' && (r.inv_no || r.xml_path || r.pdf_path)) Object.assign(r, { status: 'da_xuat', done_at: nowIso(), done_by: uid });
        if (was === 'cho_xuat' && r.status === 'da_xuat') postRaw({ model: 'order', res_id: r.order_id, kind: 'note', body: `Đã nhận hoá đơn ${[r.inv_series, r.inv_no || '(chưa rõ số)'].filter(Boolean).join(' ')} cho ${r.code}` });
        save();
        return clone(r);
      },
      async invoiceFileUrl(path) { const u = db.invoice_files?.[path]; if (!u) throw new Error('Không tìm thấy file'); return u; },
      // ----- Kiểm kê -----
      async saveCount(head, items) {
        need(true);
        if (head.id) {
          const c = db.stock_counts.find(x => x.id === head.id);
          if (!c || c.status !== 'nhap') throw new Error('Chỉ sửa được phiếu kiểm kê nháp');
          need(isMgr() || c.created_by === uid);
          Object.assign(c, { count_date: head.count_date || c.count_date, note: head.note || '', updated_by: uid, updated_at: nowIso() });
          setCountLines(c, items);
          save(); return delay(c);
        }
        const c = countRaw(head, items);
        save(); return delay(c);
      },
      async countAction(id, action) {
        const c = db.stock_counts.find(x => x.id === id);
        if (!c) throw new Error('Không tìm thấy phiếu kiểm kê');
        if (c.status !== 'nhap') throw new Error('Phiếu đã xử lý');
        if (action === 'apply') { need(isMgr()); applyCountRaw(c); }
        else if (action === 'cancel') { need(isMgr() || c.created_by === uid); c.status = 'huy'; }
        save();
      },
      async deleteCount(id) {
        need(isMgr());
        const c = db.stock_counts.find(x => x.id === id);
        if (!c) throw new Error('Không tìm thấy phiếu kiểm kê');
        if (c.status === 'da_ap_dung') throw new Error('Phiếu đã áp dụng vào sổ kho, không xoá được');
        db.stock_counts = db.stock_counts.filter(x => x.id !== id); db.count_items = db.count_items.filter(i => i.doc_id !== id); dropMail('count', id);
        save();
      },
      // ----- Hoa hồng, cài đặt -----
      async saveCommissions(orderId, lines) {
        need(isMgr());
        const o = db.orders.find(x => x.id === orderId);
        if (!o) throw new Error('Không tìm thấy đơn');
        if (o.status !== 'moi' && locked(o.order_date)) throw lockErr();
        setCommLines(o, lines); save();
      },
      async payCommissions(ids, head) { need(isMgr()); const p = payCommRaw(ids, head); save(); return delay(p); },
      async saveSetting(key, value) { need(isMgr() || (key === 'thoi_vu:' + me().id && db.settings.thoi_vu_tu_dien === true)); db.settings[key] = value; save(); },
      async custCodeSuggest(name, provOld, prov) { return nextCustCode({ name, province_old: provOld, province: prov }, true); },
      // ----- Chốt sổ -----
      async closePeriod(row) {
        need(isMgr());
        if (lockDate() && row.from_date <= lockDate()) throw new Error('Kỳ này đã nằm trong phần đã chốt');
        if (row.to_date > nowIso().slice(0, 10)) throw new Error('Chưa hết kỳ, chưa chốt được');
        if (lockDate()) { const nx = new Date(lockDate() + 'T00:00:00'); nx.setDate(nx.getDate() + 1); const want = `${nx.getFullYear()}-${String(nx.getMonth() + 1).padStart(2, '0')}-${String(nx.getDate()).padStart(2, '0')}`; if (row.from_date > want) throw new Error(`Chốt lần lượt từng kỳ: kỳ tiếp theo phải bắt đầu từ ${fmtD(want)}`); }
        const c = { id: nextId('period_closings'), ...row, closed_by: uid, closed_at: nowIso() };
        db.period_closings.push(c); save(); return delay(c);
      },
      async reopenPeriod(id) {
        need(isMgr());
        const c = db.period_closings.find(x => x.id === id);
        if (!c) throw new Error('Không tìm thấy kỳ');
        if (c.to_date !== lockDate()) throw new Error('Chỉ mở lại được kỳ chốt gần nhất');
        db.period_closings = db.period_closings.filter(x => x.id !== id); save();
      },
      // ----- Hoạt động (mail.activity), trao đổi (mail.message), người theo dõi, thông báo -----
      async saveActivity(a) {
        need(true);
        if (!String(a.summary || '').trim() && !a.type) throw new Error('Nhập nội dung hoạt động');
        if (!a.due_date) throw new Error('Chọn hạn');
        const f = { model: a.model || null, res_id: a.res_id || null, type: a.type || 'todo', summary: String(a.summary || '').trim(), note: a.note || '', due_date: a.due_date, user_id: a.user_id || uid };
        if (a.id) {
          const cur = db.activities.find(x => x.id === a.id);
          if (!cur) throw new Error('Không tìm thấy hoạt động');
          need(isMgr() || cur.user_id === uid || cur.created_by === uid);
          const reassigned = cur.user_id !== f.user_id;
          Object.assign(cur, f, { res_name: resName(f.model, f.res_id) });
          if (reassigned) { followRaw(f.model, f.res_id, f.user_id); notifyRaw([f.user_id], { model: f.model, res_id: f.res_id, res_name: cur.res_name, kind: 'activity', body: f.summary, values: [{ f: 'type', label: 'Loại', old: '', new: f.type }, { f: 'due', label: 'Hạn', old: '', new: f.due_date }], author_id: uid, created_at: nowIso() }); }
          save(); return delay(cur);
        }
        const n = { id: nextId('activities'), ...f, res_name: resName(f.model, f.res_id), created_by: uid, created_at: nowIso() };
        db.activities.push(n);
        followRaw(f.model, f.res_id, f.user_id);
        notifyRaw([f.user_id], { model: f.model, res_id: f.res_id, res_name: n.res_name, kind: 'activity', body: f.summary, values: [{ f: 'type', label: 'Loại', old: '', new: f.type }, { f: 'due', label: 'Hạn', old: '', new: f.due_date }], author_id: uid, created_at: nowIso() });
        save(); return delay(n);
      },
      async doneActivity(id, feedback) {
        const a = db.activities.find(x => x.id === id);
        if (!a) throw new Error('Không tìm thấy hoạt động');
        need(isMgr() || a.user_id === uid || a.created_by === uid);
        db.activities = db.activities.filter(x => x.id !== id);
        postRaw({ model: a.model, res_id: a.res_id, kind: 'activity_done', body: feedback || '', values: [{ f: 'type', label: a.type, old: '', new: a.summary }], to: a.model ? [...followersOf(a.model, a.res_id), a.created_by] : [a.created_by] });
        save();
      },
      async deleteActivity(id) {
        const a = db.activities.find(x => x.id === id);
        if (!a) throw new Error('Không tìm thấy hoạt động');
        need(isMgr() || a.user_id === uid || a.created_by === uid);
        db.activities = db.activities.filter(x => x.id !== id); save();
      },
      async postMessage(m) {
        need(true);
        const hasFiles = Array.isArray(m.values?.files) && m.values.files.length > 0;
        if (!String(m.body || '').trim() && !hasFiles) throw new Error('Nhập nội dung hoặc đính kèm tệp');
        if (m.kind === 'comment') followRaw(m.model, m.res_id, uid);
        const r = postRaw({ model: m.model, res_id: m.res_id, kind: m.kind === 'note' ? 'note' : 'comment', body: String(m.body || '').trim(), values: m.values || [] });
        save(); return delay(r);
      },
      async follow(model, res_id, on, profile_id) {
        need(!profile_id || profile_id === uid || isMgr());
        const pid = profile_id || uid;
        if (on) followRaw(model, res_id, pid); else db.followers = db.followers.filter(f => !(f.model === model && f.res_id === res_id && f.profile_id === pid));
        save();
      },
      async markRead(ids) { need(true); db.notifications.forEach(n => { if (n.profile_id === uid && (!ids || ids.includes(n.id))) n.read = true; }); save(); },
      async notifyPrefs() { return (db.notify_prefs || []).filter(x => x.profile_id === uid); },
      async setNotifyPref(topic, in_app, push) { need(true); db.notify_prefs = (db.notify_prefs || []).filter(x => !(x.profile_id === uid && x.topic === topic)); db.notify_prefs.push({ profile_id: uid, topic, in_app, push }); save(); },
      async pushDevices() { return []; },
      async pushSubscribe() { throw new Error('Bản chạy thử không gửi thông báo đẩy. Mở app thật để bật.'); },
      async pushUnsubscribe() {},
      async pushTest() { throw new Error('Bản chạy thử không gửi thông báo đẩy.'); },
      async exportAll() { need(isMgr()); const { seq, version, ...rest } = db; return clone(rest); }
    };
    return audited(api);
  }

  // Ghi nhớ đăng nhập trên máy này (mặc định có). Máy dùng chung thì bỏ chọn
  function rememberMe() { try { return localStorage.getItem('leandms-remember') !== '0'; } catch (_) { return true; } }
  function setRemember(on) { try { localStorage.setItem('leandms-remember', on ? '1' : '0'); } catch (_) { /* bỏ qua */ } }
  // Kiểm mật khẩu ở tầng dữ liệu (giao diện cũng kiểm, hàm máy chủ kiểm lần nữa)
  function checkPw(pw, email) {
    const iss = window.DMS?.pwIssues ? window.DMS.pwIssues(pw, { email }) : (String(pw || '').length < 10 ? ['ít nhất 10 ký tự'] : []);
    if (iss.length) throw new Error('Mật khẩu cần ' + iss.join(', '));
  }

  function looksSecret(k) {
    if (/^sb_secret_/i.test(k)) return true;
    if (k.split('.').length === 3) {
      try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch (_) { return false; }
    }
    return false;
  }

  // ----- Bản 9.1: mã khách <TỈNH>_<TÊN><STT><MM><YY> (như customer_code_prov / customer_code_name, supabase/12) -----
  const asciiUp = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase();
  const CODE_PRE = ['CONG TY TNHH', 'CTY TNHH', 'NHA PHAN PHOI', 'HO KINH DOANH', 'CUA HANG', 'DAI LY', 'CONG TY', 'TNHH', 'CTY', 'HKD', 'TIEM', 'SHOP', 'NPP', 'CH', 'DL'];
  function custCodeProv(provOld, prov) {
    let x = asciiUp(String(provOld || '').trim() || String(prov || '').trim());
    if (!x) return 'KH';
    if (['TPHCM', 'HCM', 'HOCHIMINH', 'TPHOCHIMINH', 'THANHPHOHOCHIMINH'].includes(x.replace(/[^A-Z0-9]/g, ''))) return 'HCM';
    x = x.replace(/^\s*(THANH PHO\s+|TP\.?\s*)/, '').replace(/[^A-Z0-9]+/g, ' ').trim();
    // Bản 9.6 (anh Thái chốt): chữ đầu của từ thứ nhất + chữ đầu và chữ cuối của từ thứ 2 trở đi; vần cuối NG, NH, CH lấy chữ đầu của vần
    //   Tiền Giang = T + G + N = TGN, Cần Thơ = CTO, Long An = LAN. Tỉnh 1 từ: chữ đầu + chữ cuối
    const last = w => (w.length > 2 && /(NG|NH|CH)$/.test(w) ? w[w.length - 2] : w[w.length - 1]);
    const ws = x.split(' ').filter(Boolean);
    if (!ws.length) return 'KH';
    return ws.length === 1 ? ws[0][0] + (ws[0].length > 1 ? last(ws[0]) : '') : ws[0][0] + ws.slice(1).map(w => w[0] + (w.length > 1 ? last(w) : '')).join('');
  }
  function custCodeName(name) {
    let x = String(name || ''); const i = x.indexOf(' - '); if (i >= 0) x = x.slice(0, i);
    x = asciiUp(x).replace(/[^A-Z0-9]+/g, ' ').trim();
    for (let again = true; again;) { again = false; for (const p of CODE_PRE) if (x.startsWith(p + ' ')) { x = x.slice(p.length + 1).trim(); again = true; break; } }
    return x.replace(/ /g, '').slice(0, 10) || 'KH';
  }
  const custCodeBase = (name, provOld, prov) => custCodeProv(provOld, prov) + '_' + custCodeName(name);
  // Tháng theo giờ Việt Nam: [YYYY-MM, MMYY]
  const vnYm = (at = new Date()) => { const d = new Date(new Date(at).getTime() + 7 * 3600e3).toISOString(); return [d.slice(0, 7), d.slice(5, 7) + d.slice(2, 4)]; };
  const custCodeFmt = (base, n, mmyy) => base + (n < 10 ? '0' + n : String(n)) + mmyy;

  window.Store = {
    viErr, DOC, custCodeBase,
    create() {
      if (key && looksSecret(key)) throw new Error('js/config.js đang chứa SECRET key. Xoá ngay, chỉ dùng Publishable key (sb_publishable_...), và vào Supabase tạo lại secret key mới.');
      const a = !key || forceDemo ? demoAdapter() : supabaseAdapter();
      a.viErr = viErr;
      return a;
    }
  };
})();
