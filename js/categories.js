// Danh mục sản phẩm kiểu Odoo (product.category): cây cha / con, tên đầy đủ "Cha / Con".
// File này chỉ chứa quy tắc tự phân nhóm theo tên sản phẩm, dùng chung cho: dữ liệu chạy thử, nhập Excel,
// nút "Tự động phân nhóm" ở trang Danh mục sản phẩm. Thứ tự quy tắc quan trọng: quy tắc trên thắng quy tắc dưới.
(() => {
  'use strict';
  const SVC = /^bảo hành$|^phí |^dịch vụ|^vận chuyển|^lắp đặt/i;
  // [danh mục cha, danh mục con (null = gắn thẳng vào cha), mẫu tên]
  const RULES = [
    ['Máy đo laser', 'Phụ kiện laser', /chân máy laser/],
    ['Pin, sạc', 'Sạc', /^(bộ )?sạc|cấp nguồn/],
    ['Pin, sạc', 'Pin', /^pin\b/],
    ['Phụ kiện, linh kiện', 'Lưỡi, xích, thanh dẫn', /^lưỡi|^xích|^thanh lam/],
    ['Máy đo laser', 'Máy cân bằng laser', /laser/],
    ['Máy bơm nước', 'Rơ le, phụ kiện bơm', /rơ le/],
    ['Máy bơm nước', 'Máy bơm', /bơm/],
    ['Máy rửa xe, nén khí', 'Máy rửa xe', /rửa xe/],
    ['Máy rửa xe, nén khí', 'Máy nén khí', /nén khí/],
    ['Làm vườn', 'Máy cắt cỏ', /cắt cỏ/],
    ['Làm vườn', 'Kéo cắt cành', /cắt cành/],
    ['Làm vườn', 'Máy hái chè', /hái chè/],
    ['Dụng cụ cầm tay', 'Máy khoan', /khoan/],
    ['Dụng cụ cầm tay', 'Máy siết ốc', /siết ốc/],
    ['Dụng cụ cầm tay', 'Máy mài', /máy mài/],
    ['Dụng cụ cầm tay', 'Máy cưa', /máy cưa/],
    ['Dụng cụ cầm tay', 'Máy cắt gạch, đá', /cắt gạch|cắt đá/],
    ['Dụng cụ cầm tay', 'Máy đục bê tông', /đục bê tông/],
    ['Dụng cụ cầm tay', 'Máy hoàn thiện xây dựng', /chà tường|xoa vữa|ốp lát/],
    ['Dụng cụ cầm tay', 'Máy thổi bụi', /thổi/],
    ['Phụ kiện, linh kiện', 'Quạt, đèn', /quạt|đèn/],
    ['Phụ kiện, linh kiện', 'Vật phẩm trưng bày', /kệ trưng|^nón/]
  ];

  // Đường dẫn danh mục cho 1 sản phẩm, ví dụ ['Dụng cụ cầm tay', 'Máy khoan']
  const classify = p => {
    const name = String(p.name || '').trim().toLowerCase();
    if (p.kind === 'dich_vu' || SVC.test(name)) return ['Dịch vụ'];
    const hit = RULES.find(r => r[2].test(name));
    if (hit) return hit[1] ? [hit[0], hit[1]] : [hit[0]];
    // Không khớp quy tắc: dùng "Nhóm hàng" cũ (ô chữ tự do) làm danh mục, không có thì vào "Khác"
    const old = String(p.category || '').trim();
    return [old || 'Khác'];
  };

  const norm = s => String(s || '').trim().toLowerCase();
  // Tìm danh mục theo đường dẫn; thiếu thì gọi create({ name, parent_id }) (đồng bộ hoặc trả Promise) để tạo
  async function ensurePath(cats, path, create) {
    let parent = null;
    for (const name of path) {
      let c = cats.find(x => norm(x.name) === norm(name) && (x.parent_id || null) === parent);
      if (!c) { c = await create({ name, parent_id: parent, note: 'Tạo khi tự động phân nhóm' }); if (!cats.includes(c)) cats.push(c); }
      parent = c.id;
    }
    return parent;
  }
  // Bản đồng bộ cho dữ liệu chạy thử trong trình duyệt
  function ensurePathSync(cats, path, create) {
    let parent = null;
    for (const name of path) {
      let c = cats.find(x => norm(x.name) === norm(name) && (x.parent_id || null) === parent);
      if (!c) { c = create({ name, parent_id: parent, note: 'Tạo khi tự động phân nhóm' }); if (!cats.includes(c)) cats.push(c); }
      parent = c.id;
    }
    return parent;
  }

  window.DMS_CATEG = { RULES, classify, ensurePath, ensurePathSync };
})();
