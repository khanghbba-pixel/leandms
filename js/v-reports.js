// Báo cáo chuyên sâu theo module (như menu Báo cáo của từng app Odoo): mở sẵn dạng Biểu đồ, có Pivot,
// các mẫu báo cáo dựng sẵn trong cột Yêu thích. Bán hàng / Mua hàng dùng trang dòng hàng (v-docs.js, ?phan-tich).
(() => {
  'use strict';
  const D = window.DMS;
  const { $, esc, money, num, fmtDate, S } = D;

  // ================= Kho: phân tích nhập xuất =================
  D.stockAnalysis = v => {
    D.nav = 'kho/phan-tich';
    const dir = m => (m.kind === 'kiem_ke' ? 'Kiểm kê' : m.kind === 'chuyen_kho' ? 'Chuyển kho' : m.qty > 0 ? 'Nhập' : 'Xuất');
    const mgrS = D.isMgr();
    const val = m => Math.round(Math.abs(Number(m.qty) * Number(m.unit_cost || 0)));
    v.innerHTML = '<div class="page-head"><div><h1>Phân tích nhập xuất</h1><p class="sub">Mọi biến động kho theo sản phẩm, vị trí, lý do và thời gian. Giá trị theo giá vốn lúc ghi sổ. Chọn báo cáo có sẵn trong ô tìm → Yêu thích.</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'an-stock', thanhLoc: true, title: 'Phân tích nhập xuất',
      rows: () => S.moves,
      defaultView: 'graph', graphX: 'date:thang', graphS: 'dir', graphMeasure: mgrS ? 'val' : 'qin', graphType: 'bar',
      defaultOrder: (a, b) => b.move_date.localeCompare(a.move_date),
      columns: [
        { key: 'date', label: 'Thời gian', get: m => m.move_date, fmt: D.fmtDT, required: true },
        { key: 'ref', label: 'Phiếu', get: m => m.ref_code },
        { key: 'product', label: 'Sản phẩm', get: m => m.product_name, render: m => `<b>${esc(m.product_name)}</b>` },
        { key: 'loc', label: 'Vị trí', get: m => D.locName(m.location_id) },
        { key: 'kind', label: 'Lý do', get: m => D.MOVE[m.kind] || m.kind },
        { key: 'qin', label: 'SL nhập', get: m => (m.qty > 0 ? Number(m.qty) : 0), align: 'r', fmt: num, sum: true },
        { key: 'qout', label: 'SL xuất', get: m => (m.qty < 0 ? -Number(m.qty) : 0), align: 'r', fmt: num, sum: true },
        ...(mgrS ? [{ key: 'val', label: 'Giá trị', get: val, align: 'r', sum: true, metaSum: true },
          { key: 'net', label: 'Giá trị thuần (nhập - xuất)', get: m => Math.round(Number(m.qty) * Number(m.unit_cost || 0)), align: 'r', sum: true, optional: 'hide' }] : [])
      ],
      searchFields: [{ key: 'product', label: 'Sản phẩm', get: m => m.product_name }, { key: 'ref', label: 'Phiếu', get: m => [m.ref_code, m.src_code] }],
      filters: [
        { key: 'in', group: 'Chiều', label: 'Nhập', fn: m => dir(m) === 'Nhập' }, { key: 'out', group: 'Chiều', label: 'Xuất', fn: m => dir(m) === 'Xuất' }, { key: 'kk', group: 'Chiều', label: 'Kiểm kê', fn: m => m.kind === 'kiem_ke' },
        { key: 'sale', group: 'Lý do', label: 'Bán hàng và trả hàng', fn: m => ['ban', 'tra_ban'].includes(m.kind) }, { key: 'buy', group: 'Lý do', label: 'Mua hàng và trả NCC', fn: m => ['mua', 'tra_mua'].includes(m.kind) },
        { key: 'other', group: 'Lý do', label: 'Xuất khác (hỏng, tặng, dùng nội bộ)', fn: m => m.qty < 0 && !['ban', 'tra_mua', 'kiem_ke', 'chuyen_kho', 'cho_muon', 'sua_co_phi', 'sua_khong_phi'].includes(m.kind) },
        { key: 'loss', group: 'Lý do', label: 'Hao hụt, xuất khác và chênh lệch kiểm kê', fn: m => m.kind === 'kiem_ke' || (m.qty < 0 && !['ban', 'tra_mua', 'chuyen_kho', 'cho_muon', 'sua_co_phi', 'sua_khong_phi'].includes(m.kind)) },
        ...D.dateFilters(m => m.move_date.slice(0, 10))
      ],
      groupBys: [
        { key: 'dir', label: 'Chiều', get: dir }, { key: 'kind', label: 'Lý do', get: m => D.MOVE[m.kind] || m.kind },
        { key: 'product', label: 'Sản phẩm', get: m => m.product_name }, { key: 'cgr', label: 'Danh mục cha', get: m => D.categLabel(m.product_id) }, { key: 'categ', label: 'Danh mục', get: m => D.categLabel(m.product_id, false) }, { key: 'loc', label: 'Vị trí', get: m => D.locFull(m.location_id) },
        { key: 'by', label: 'Người ghi', get: m => D.nameOf(m.created_by) },
        ...D.dateGroups('date', 'Thời gian', m => m.move_date.slice(0, 10))
      ],
      pivotRow: 'product', pivotCol: 'dir', pivotMeasure: 'val',
      presets: [
        { label: 'Giá trị nhập / xuất theo tháng', view: 'graph', gv: { x: 'date:thang', s: 'dir', m: 'val', type: 'bar' } },
        { label: 'Số lượng xuất theo sản phẩm', view: 'graph', filters: ['out'], gv: { x: 'product', m: 'qout', type: 'hbar' } },
        { label: 'Số lượng xuất theo danh mục cha', view: 'graph', filters: ['out'], gv: { x: 'cgr', m: 'qout', type: 'hbar' } },
        { label: 'Số lượng nhập theo sản phẩm', view: 'graph', filters: ['in'], gv: { x: 'product', m: 'qin', type: 'hbar' } },
        { label: 'Hao hụt, xuất khác theo lý do', view: 'graph', filters: ['loss'], gv: { x: 'kind', m: 'val', type: 'hbar' } },
        { label: 'Biến động theo vị trí', view: 'graph', gv: { x: 'loc', s: 'dir', m: 'val', type: 'stack' } },
        { label: 'Pivot: sản phẩm × tháng (SL xuất)', view: 'pivot', filters: ['out'], pv: { rows: ['product'], cols: ['date:thang'], m: 'qout' } }
      ]
    });
  };

  // ================= Kế toán: phân tích thu chi =================
  D.accountAnalysis = v => {
    if (!D.isMgr()) return D.go('ke-toan');
    D.nav = 'ke-toan/phan-tich';
    const cat = p => D.CAT[p.direction]?.[p.category] || '';
    v.innerHTML = '<div class="page-head"><div><h1>Phân tích thu chi</h1><p class="sub">Tiền thực thu, thực chi theo nhóm, quỹ, đối tác và thời gian (khác lời lỗ: lời lỗ tính theo ngày bán hàng, đây là tiền đã vào ra).</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'an-pay', thanhLoc: true, title: 'Phân tích thu chi',
      rows: () => S.payments,
      defaultView: 'graph', graphX: 'date:thang', graphS: 'dir', graphMeasure: 'amt', graphType: 'bar',
      defaultOrder: (a, b) => b.pay_date.localeCompare(a.pay_date),
      onRow: p => D.paymentSheet({ edit: p }),
      columns: [
        { key: 'date', label: 'Ngày', get: p => p.pay_date, fmt: fmtDate, required: true },
        { key: 'code', label: 'Số phiếu', get: p => p.code },
        { key: 'dir', label: 'Loại', get: p => (p.direction === 'thu' ? 'Thu' : 'Chi') },
        { key: 'cat', label: 'Nhóm', get: cat },
        { key: 'partner', label: 'Đối tác', get: p => p.partner_name, cls: 'clip' },
        { key: 'fund', label: 'Quỹ', get: p => (D.FUND || {})[p.method] || p.method },
        { key: 'amt', label: 'Số tiền', get: p => Number(p.amount), align: 'r', sum: true },
        { key: 'in', label: 'Thu', get: p => (p.direction === 'thu' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, optional: 'hide' },
        { key: 'out', label: 'Chi', get: p => (p.direction === 'chi' ? Number(p.amount) : 0), align: 'r', sum: true, metaSum: true, optional: 'hide' },
        { key: 'net', label: 'Dòng tiền ròng', get: p => (p.direction === 'thu' ? 1 : -1) * Number(p.amount), align: 'r', sum: true }
      ],
      searchFields: [{ key: 'partner', label: 'Đối tác', get: p => p.partner_name }, { key: 'note', label: 'Ghi chú', get: p => p.note }],
      filters: [
        { key: 'thu', group: 'Loại', label: 'Thu', fn: p => p.direction === 'thu' }, { key: 'chi', group: 'Loại', label: 'Chi', fn: p => p.direction === 'chi' },
        { key: 'exp', group: 'Nhóm', label: 'Chi phí hoạt động', fn: p => D.isExpense(p) },
        ...D.dateFilters(p => p.pay_date)
      ],
      groupBys: [
        { key: 'dir', label: 'Loại', get: p => (p.direction === 'thu' ? 'Thu' : 'Chi') }, { key: 'cat', label: 'Nhóm', get: cat },
        { key: 'fund', label: 'Quỹ', get: p => (D.FUND || {})[p.method] || p.method }, { key: 'partner', label: 'Đối tác', get: p => p.partner_name || '(Không tên)' },
        { key: 'by', label: 'Người lập', get: p => D.nameOf(p.created_by) },
        ...D.dateGroups('date', 'Ngày', p => p.pay_date)
      ],
      pivotRow: 'cat', pivotCol: 'date:thang', pivotMeasure: 'amt',
      presets: [
        { label: 'Thu và chi theo tháng', view: 'graph', gv: { x: 'date:thang', s: 'dir', m: 'amt', type: 'bar' } },
        { label: 'Dòng tiền ròng theo tháng', view: 'graph', gv: { x: 'date:thang', m: 'net', type: 'bar' } },
        { label: 'Chi phí theo nhóm', view: 'graph', filters: ['exp'], gv: { x: 'cat', m: 'amt', type: 'hbar' } },
        { label: 'Chi phí theo nhóm, từng tháng', view: 'graph', filters: ['exp'], gv: { x: 'date:thang', s: 'cat', m: 'amt', type: 'stack' } },
        { label: 'Khách trả nhiều nhất', view: 'graph', filters: ['thu'], gv: { x: 'partner', m: 'amt', type: 'hbar' } },
        { label: 'Pivot: nhóm × tháng', view: 'pivot', pv: { rows: ['dir', 'cat'], cols: ['date:thang'], m: 'net' } }
      ]
    });
  };

  // ================= Công việc: phân tích hoạt động (đang mở + đã xong) =================
  D.activityAnalysis = v => {
    D.nav = 'hoat-dong/phan-tich';
    const rows = () => [
      ...(S.activities || []).map(a => ({ id: 'a' + a.id, st: D.actState(a) === 'overdue' ? 'Quá hạn' : 'Đang mở', type: a.type, who: a.user_id, model: a.model, date: a.due_date, summary: a.summary, res: a.res_name })),
      ...(S.messages || []).filter(m => m.kind === 'activity_done').map(m => ({ id: 'm' + m.id, st: 'Đã xong', type: m.values?.[0]?.label, who: m.author_id, model: m.model, date: m.created_at.slice(0, 10), summary: m.values?.[0]?.new || '', res: m.res_name }))
    ];
    v.innerHTML = '<div class="page-head"><div><h1>Phân tích hoạt động</h1><p class="sub">Việc đang mở, quá hạn và đã xong theo người làm, loại, chứng từ và thời gian (việc đã xong tính theo ngày đánh dấu xong).</p></div></div><div id="lv"></div>';
    D.listView($('#lv', v), {
      key: 'an-act', thanhLoc: true, title: 'Phân tích hoạt động',
      rows,
      defaultView: 'graph', graphX: 'who', graphS: 'st', graphMeasure: '__count', graphType: 'stack',
      defaultOrder: (a, b) => b.date.localeCompare(a.date),
      columns: [
        { key: 'date', label: 'Ngày (hạn / xong)', get: r => r.date, fmt: fmtDate, required: true },
        { key: 'st', label: 'Tình trạng', get: r => r.st },
        { key: 'type', label: 'Loại', get: r => D.ACT[r.type]?.label || r.type },
        { key: 'summary', label: 'Nội dung', get: r => r.summary, cls: 'clip' },
        { key: 'res', label: 'Chứng từ', get: r => r.res || 'Việc chung' },
        { key: 'who', label: 'Người làm', get: r => D.nameOf(r.who) }
      ],
      searchFields: [{ key: 'summary', label: 'Nội dung', get: r => r.summary }, { key: 'who', label: 'Người làm', get: r => D.nameOf(r.who) }],
      filters: [
        { key: 'open', group: 'Tình trạng', label: 'Đang mở', fn: r => r.st !== 'Đã xong' }, { key: 'late', group: 'Tình trạng', label: 'Quá hạn', fn: r => r.st === 'Quá hạn' }, { key: 'done', group: 'Tình trạng', label: 'Đã xong', fn: r => r.st === 'Đã xong' },
        ...D.dateFilters(r => r.date)
      ],
      groupBys: [
        { key: 'who', label: 'Người làm', get: r => D.nameOf(r.who) }, { key: 'st', label: 'Tình trạng', get: r => r.st },
        { key: 'type', label: 'Loại', get: r => D.ACT[r.type]?.label || r.type || 'Khác' }, { key: 'model', label: 'Loại chứng từ', get: r => (r.model ? D.MODELS[r.model]?.label : 'Việc chung') },
        ...D.dateGroups('date', 'Ngày', r => r.date)
      ],
      pivotRow: 'who', pivotCol: 'st',
      presets: [
        { label: 'Theo người làm và tình trạng', view: 'graph', gv: { x: 'who', s: 'st', m: '__count', type: 'stack' } },
        { label: 'Việc đã xong theo tháng', view: 'graph', filters: ['done'], gv: { x: 'date:thang', s: 'who', m: '__count', type: 'stack' } },
        { label: 'Theo loại hoạt động', view: 'graph', gv: { x: 'type', s: 'st', m: '__count', type: 'stack' } },
        { label: 'Quá hạn theo người', view: 'graph', filters: ['late'], gv: { x: 'who', m: '__count', type: 'hbar' } },
        { label: 'Pivot: người làm × loại chứng từ', view: 'pivot', pv: { rows: ['who'], cols: ['model'], m: '__count' } }
      ]
    });
  };
})();
