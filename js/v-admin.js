// Thành viên (Quản lý) và Tài khoản
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, fmtDT, S, sum } = D;

  let logins = {};
  async function members(v) {
    if (!D.isMgr()) return D.go('ban-hang');
    const cnt = id => S.orders.filter(o => D.salesOf(o) === id).length;
    logins = Object.fromEntries((await D.Store.memberLogins()).map(x => [x.id, x.last_sign_in_at]));
    const idleNow = Number(S.settings?.idle_logout_minutes ?? 30);
    v.innerHTML = `
      <div class="page-head"><div><h1>Thành viên</h1><p class="sub">Chỉ Quản lý thấy trang này. Người ngoài không tự đăng ký được. Khoá tài khoản thay vì xoá để giữ lịch sử chứng từ.</p></div></div>
      <div id="lv"></div>

      <div class="card" style="margin-top:16px"><h2>Quyền theo vai trò</h2><ul class="perm">
        <li><b>Nhân viên</b>: lập báo giá, đơn bán, đơn mua; cho chiết khấu trong hạn mức ${D.num(D.maxStaffDiscount())}%; sửa chứng từ mình tạo khi chưa đóng; xác nhận phiếu kho của đơn mình; lập nháp phiếu kho khác, kiểm kê; lập phiếu thu tiền khách; thêm sửa khách hàng, nhà cung cấp; xem tồn kho, công nợ, chính sách chiết khấu và hoa hồng của chính mình.</li>
        <li><b>Quản lý</b>: thêm mọi quyền trên, chiết khấu không giới hạn, sửa mọi chứng từ, mở lại / xoá chứng từ, chính sách chiết khấu, hoa hồng, cộng tác viên, chia và chi hoa hồng, phiếu chi, chi phí, xác nhận phiếu kho khác, áp dụng kiểm kê, sản phẩm và giá, lời lỗ, chốt sổ, thành viên, sao lưu.</li>
      </ul></div>
      <div class="card" style="margin-top:16px"><h2>Chính sách bảo mật</h2>
        <ul class="perm">
          <li><b>Mật khẩu</b>: ít nhất ${D.PW_MIN} ký tự, có cả chữ và số, không chứa tên email, không dùng mật khẩu phổ biến. Mật khẩu do Quản lý cấp là mật khẩu tạm, người dùng phải đổi ở lần đăng nhập đầu.</li>
          <li><b>Nhập sai nhiều lần</b>: sai 5 lần liên tiếp thì máy đó bị khoá đăng nhập tạm thời, mỗi lần sai thêm khoá lâu gấp đôi.</li>
          <li><b>Khoá tài khoản</b>: người bị khoá bị đăng xuất ở lần tải dữ liệu kế tiếp và không đọc được dữ liệu nữa.</li>
        </ul>
        <label class="field" style="max-width:360px"><span>Tự đăng xuất khi không dùng</span><select id="idle">${[[0, 'Không tự đăng xuất'], [15, 'Sau 15 phút'], [30, 'Sau 30 phút'], [60, 'Sau 1 giờ'], [120, 'Sau 2 giờ'], [480, 'Sau 8 giờ']].map(([m, t]) => `<option value="${m}" ${m === idleNow ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>`;
    const openAct = id => (S.activities || []).filter(a => a.user_id === id).length;
    D.listView($('#lv', v), {
      key: 'members', title: 'Thành viên',
      bulk: [
        { label: 'Khoá', danger: true, only: p => p.active && p.id !== S.me.id, none: 'Không có tài khoản phù hợp (không tự khoá chính mình)',
          confirm: rs => [`Khoá ${rs.length} tài khoản?`, 'Người bị khoá không đăng nhập được nữa. Chứng từ họ đã tạo vẫn giữ nguyên.', 'Khoá'], run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, active: false }), 'Đã khoá') },
        { label: 'Mở khoá', only: p => !p.active, none: 'Các tài khoản chọn đang hoạt động', run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, active: true }), 'Đã mở khoá') },
        { label: 'Đổi vai trò: Quản lý', only: p => p.role !== 'quan_ly' && p.id !== S.me.id, none: 'Không có tài khoản phù hợp (không đổi vai trò của chính mình)',
          confirm: rs => [`Cho ${rs.length} người làm Quản lý?`, 'Quản lý xem lời lỗ, chi phí, sửa mọi chứng từ, quản lý thành viên.', 'Đổi vai trò'], run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, role: 'quan_ly' }), 'Đã đổi vai trò') },
        { label: 'Đổi vai trò: Nhân viên', only: p => p.role !== 'nhan_vien' && p.id !== S.me.id, none: 'Không có tài khoản phù hợp (không đổi vai trò của chính mình)', run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, role: 'nhan_vien' }), 'Đã đổi vai trò') }
      ],
      actions: '<button type="button" class="btn primary" id="add">Thêm thành viên</button>',
      rows: () => S.profiles,
      defaultOrder: (a, b) => (b.active - a.active) || a.full_name.localeCompare(b.full_name, 'vi'),
      onRow: p => editMember(p, v),
      rowClass: p => (p.active ? '' : 'off'),
      columns: [
        { key: 'name', label: 'Họ tên', get: p => p.full_name, render: p => `<span class="who"><span class="avatar sm" style="${p.active ? '' : 'background:var(--gray)'}">${esc(D.initials(p.full_name))}</span><b>${esc(p.full_name)}${p.id === S.me.id ? ' (bạn)' : ''}</b></span>`, required: true },
        { key: 'email', label: 'Tên đăng nhập', get: p => D.loginName(p.email) },
        { key: 'role', label: 'Vai trò', get: p => D.ROLE[p.role], render: p => D.pill(D.ROLE[p.role], p.role === 'quan_ly' ? 'var(--accent)' : 'var(--gray)') },
        { key: 'active', label: 'Trạng thái', get: p => (p.active ? 'Đang dùng' : 'Đã khoá'), render: p => D.pill(p.active ? 'Đang dùng' : 'Đã khoá', p.active ? 'var(--good)' : 'var(--bad)') },
        { key: 'orders', label: 'Đơn đã bán', get: p => cnt(p.id), align: 'r', fmt: D.num },
        { key: 'login', label: 'Đăng nhập gần nhất', get: p => logins[p.id] || '', render: p => (logins[p.id] ? D.fmtDT(logins[p.id]) : '<span class="muted">Chưa đăng nhập</span>') },
        { key: 'pw', label: 'Mật khẩu', get: p => (p.must_change_password ? 'Đang dùng mật khẩu tạm' : 'Đã tự đặt'), render: p => (p.must_change_password ? D.pill('Mật khẩu tạm', 'var(--warn)') : '<span class="muted">Đã tự đặt</span>'), optional: 'hide' },
        { key: 'acts', label: 'Hoạt động đang mở', get: p => openAct(p.id), align: 'r', fmt: D.num },
        { key: 'created', label: 'Ngày tạo', get: p => (p.created_at || '').slice(0, 10), fmt: D.fmtDate, optional: 'hide' }
      ],
      searchFields: [{ key: 'name', label: 'Họ tên', get: p => p.full_name }, { key: 'email', label: 'Email', get: p => p.email }],
      filters: [
        { key: 'on', group: 'Trạng thái', label: 'Đang dùng', fn: p => p.active }, { key: 'off', group: 'Trạng thái', label: 'Đã khoá', fn: p => !p.active },
        { key: 'mgr', group: 'Vai trò', label: 'Quản lý', fn: p => p.role === 'quan_ly' }, { key: 'staff', group: 'Vai trò', label: 'Nhân viên', fn: p => p.role === 'nhan_vien' }
      ],
      groupBys: [{ key: 'role', label: 'Vai trò', get: p => D.ROLE[p.role] }, { key: 'active', label: 'Trạng thái', get: p => (p.active ? 'Đang dùng' : 'Đã khoá') }],
      pivotRow: 'role', pivotMeasure: '__count'
    });
    $('#idle', v).onchange = e => D.attempt(async () => { await D.Store.saveSetting('idle_logout_minutes', Number(e.target.value)); await D.refresh(true); }, 'Đã lưu chính sách');
    $('#add', v).onclick = () => D.sheet({
      title: 'Thêm thành viên',
      sub: 'App tạo sẵn mật khẩu tạm ngẫu nhiên. Lần đăng nhập đầu, người đó phải đổi sang mật khẩu của riêng mình.',
      body: `<div class="form-grid">
        <label class="field wide"><span>Họ tên</span><input name="full_name" required maxlength="120"></label>
        <label class="field wide"><span>Tên đăng nhập (hoặc email)</span><input name="email" type="text" autocapitalize="off" spellcheck="false" placeholder="vd thaihq" required></label>
        <label class="field wide"><span>Vai trò</span><select name="role"><option value="nhan_vien">Nhân viên</option><option value="quan_ly">Quản lý</option></select></label></div>`,
      submit: 'Tạo tài khoản',
      onSubmit: async form => {
        const m = { full_name: form.full_name.value.trim(), email: D.loginEmail(form.email.value), role: form.role.value, password: D.genPassword() };
        if (!m.full_name || !m.email) { D.toast('Nhập họ tên và tên đăng nhập', 'bad'); return false; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) { D.toast('Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm', 'bad'); return false; }
        const ok = await D.attempt(() => D.Store.createMember(m), 'Đã tạo tài khoản cho ' + m.full_name);
        if (ok) { await D.refresh(true); await members(v); setTimeout(() => D.showTempPassword(m.full_name, D.loginName(m.email), m.password), 0); }
        return false;
      }
    });
  }
  function editMember(p, v) {
    const self = p.id === S.me.id;
    D.sheet({
      title: p.full_name, sub: esc(D.loginName(p.email)),
      body: `<div class="form-grid">
        <label class="field wide"><span>Họ tên</span><input name="full_name" value="${esc(p.full_name)}" required></label>
        <label class="field"><span>Vai trò</span><select name="role" ${self ? 'disabled' : ''}><option value="nhan_vien">Nhân viên</option><option value="quan_ly">Quản lý</option></select></label>
        <label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} ${self ? 'disabled' : ''}> Đang hoạt động</label>
        ${self ? '<p class="small wide" style="margin:0">Không tự đổi vai trò hay khoá chính mình, để luôn còn ít nhất 1 Quản lý. Đổi mật khẩu của bạn ở Tài khoản.</p>' : `<div class="wide"><button type="button" class="btn tint sm" id="resetpw">Cấp mật khẩu tạm mới</button><p class="small" style="margin:6px 0 0">Dùng khi người này quên mật khẩu. Mật khẩu cũ hết hiệu lực ngay, họ phải đổi mật khẩu khi đăng nhập lại.</p></div>`}</div>`,
      onOpen: form => {
        form.role.value = p.role;
        const rb = form.querySelector('#resetpw');
        if (rb) rb.onclick = async () => {
          if (!(await D.confirm(`Cấp mật khẩu tạm mới cho ${p.full_name}?`, 'Mật khẩu hiện tại của họ sẽ không dùng được nữa.', 'Cấp mật khẩu tạm'))) return;
          const pw = D.genPassword();
          if (await D.attempt(() => D.Store.resetMemberPassword(p.id, pw))) { await D.refresh(true); await members(v); D.showTempPassword(p.full_name, D.loginName(p.email), pw); }
        };
      },
      onSubmit: async form => {
        const row = { id: p.id, full_name: form.full_name.value.trim(), role: self ? p.role : form.role.value, active: self ? true : form.active.checked };
        if (!row.full_name) { D.toast('Nhập họ tên', 'bad'); return false; }
        if (!(await D.attempt(() => D.Store.saveProfile(row)))) return false;
        D.toast('Đã lưu', 'good');
        await D.refresh(true);
        if (self) { S.me = await D.Store.me(); D.shell(); D.route(); } else members(v);
        return true;
      }
    });
  }

  function account(v) {
    const demo = D.Store.mode === 'demo';
    v.innerHTML = `
      <div class="page-head"><div><h1>Tài khoản</h1></div></div>
      <div class="grid g2">
        <div class="card"><div style="display:flex;gap:14px;align-items:center;margin-bottom:16px"><span class="avatar lg">${esc(D.initials(S.me.full_name))}</span>
          <div><h2 style="margin:0">${esc(S.me.full_name)}</h2><span class="muted">${esc(D.loginName(S.me.email))} · ${D.ROLE[S.me.role]}</span></div></div>
          <div class="actbar"><button class="btn" id="name">Sửa họ tên</button>${D.isMgr() ? '<a class="btn" href="#/thanh-vien">Thành viên</a>' : ''}<button class="btn danger" id="out">Đăng xuất</button></div></div>
        <div class="card"><h2>Bảo mật</h2>
          <dl class="kv"><dt>Lần đăng nhập</dt><dd>${S.me.last_sign_in_at ? D.fmtDT(S.me.last_sign_in_at) : 'Không rõ'}</dd>
            <dt>Ghi nhớ</dt><dd>${(() => { try { return localStorage.getItem('leandms-remember') !== '0'; } catch (_) { return true; } })() ? 'Có, trên máy này' : 'Không, đóng trình duyệt là đăng xuất'}</dd>
            <dt>Tự đăng xuất</dt><dd>${Number(S.settings?.idle_logout_minutes ?? 30) ? `Sau ${D.num(Number(S.settings?.idle_logout_minutes ?? 30))} phút không dùng` : 'Không'}</dd></dl>
          <div class="actbar" style="margin-top:14px"><button class="btn" id="pw">Đổi mật khẩu</button><button class="btn" id="others">Đăng xuất khỏi máy khác</button></div>
          <p class="small" style="margin:10px 0 0">Nghi lộ mật khẩu: đổi mật khẩu rồi bấm "Đăng xuất khỏi máy khác".</p></div>
        <div class="card"><h2>Cài app lên máy</h2>
          <p class="muted" style="margin-top:0">${D.installState().standalone ? 'Bạn đang dùng LeanDMS dạng app đã cài.' : 'Cài LeanDMS như một ứng dụng: có biểu tượng trên màn hình chính, mở toàn màn hình, mở nhanh hơn. Dữ liệu vẫn lấy trực tiếp từ máy chủ, không lưu dữ liệu khách trên máy.'}</p>
          ${D.installState().standalone ? '' : '<div class="actbar"><button class="btn tint" id="install">Cài ứng dụng</button></div>'}</div>
        <div class="card"><h2>Giao diện</h2><div class="seg" role="group" aria-label="Chế độ màu">${[['auto', 'Theo máy'], ['light', 'Sáng'], ['dark', 'Tối']].map(([k, t]) => `<button type="button" data-t="${k}" aria-pressed="${D.curTheme() === k}">${t}</button>`).join('')}</div></div>
        ${D.isMgr() ? `<div class="card"><h2>Sao lưu dữ liệu</h2><p class="muted" style="margin-top:0">Gói Free của Supabase không tự sao lưu. Nên tải bản sao lưu mỗi tuần và cất vào Google Drive.</p>
          <div class="actbar"><button class="btn tint" id="bk-xlsx">Tải Excel toàn bộ</button><button class="btn" id="bk-json">Tải bản sao lưu (JSON)</button></div></div>` : ''}
        <div class="card"><h2>Kết nối</h2><dl class="kv"><dt>Chế độ</dt><dd>${demo ? 'Chạy thử, dữ liệu mẫu trên trình duyệt này' : 'Dữ liệu thật trên Supabase'}</dd><dt>Phiên bản</dt><dd>6.5.2 (04/12/2026)</dd></dl>
          ${demo ? `<div class="actbar" style="margin-top:14px"><button class="btn" id="switch">Đổi vai trò chạy thử</button><button class="btn danger" id="reset">Tạo lại dữ liệu mẫu</button></div>` : ''}</div>
      </div>`;
    $$('[data-t]', v).forEach(b => { b.onclick = () => { D.setTheme(b.dataset.t); account(v); }; });
    $('#out', v).onclick = async () => { await D.Store.signOut(); };
    const ib = $('#install', v); if (ib) ib.onclick = () => D.installApp();
    $('#others', v).onclick = async () => {
      if (!(await D.confirm('Đăng xuất khỏi mọi máy khác?', 'Máy này vẫn giữ đăng nhập. Các điện thoại, máy tính khác đang đăng nhập tài khoản của bạn sẽ phải đăng nhập lại.', 'Đăng xuất máy khác', false))) return;
      D.attempt(() => D.Store.signOutOthers(), 'Đã đăng xuất các máy khác');
    };
    $('#name', v).onclick = () => D.sheet({
      title: 'Sửa họ tên',
      body: `<label class="field"><span>Họ tên hiển thị</span><input name="full_name" value="${esc(S.me.full_name)}" maxlength="120" required></label>`,
      onSubmit: async form => {
        const n = form.full_name.value.trim();
        if (!n) { D.toast('Nhập họ tên', 'bad'); return false; }
        if (!(await D.attempt(() => D.Store.updateMyName(n), 'Đã lưu họ tên'))) return false;
        S.me = await D.Store.me(); await D.refresh(true); D.shell(); D.route();
        return true;
      }
    });
    if (demo) {
      $('#switch', v).onclick = async () => { await D.Store.signOut(); };
      $('#reset', v).onclick = async () => {
        if (!(await D.confirm('Tạo lại dữ liệu mẫu?', 'Mọi thay đổi trong bản chạy thử sẽ mất.', 'Tạo lại'))) return;
        D.Store.resetDemo(); await D.loadAll(); D.toast('Đã tạo lại dữ liệu mẫu', 'good'); D.go(D.isMgr() ? 'tong-quan' : 'ban-hang');
      };
    }
    $('#pw', v).onclick = () => D.sheet({
      title: 'Đổi mật khẩu',
      sub: 'Nhập mật khẩu đang dùng để xác minh là chính bạn.',
      body: `<input type="email" name="username" value="${esc(S.me.email || '')}" autocomplete="username" hidden>
        <div class="form-grid" style="grid-template-columns:1fr">
        ${D.pwField('p0', 'Mật khẩu hiện tại', { current: true })}
        ${D.pwField('p1', 'Mật khẩu mới', { meter: true })}
        ${D.pwField('p2', 'Nhập lại mật khẩu mới')}</div>`,
      onOpen: form => D.pwBind(form, { email: S.me.email }),
      onSubmit: async form => {
        if (!form.p0.value) { D.toast('Nhập mật khẩu hiện tại', 'bad'); return false; }
        const iss = D.pwIssues(form.p1.value, { email: S.me.email });
        if (iss.length) { D.toast('Mật khẩu mới cần ' + iss.join(', '), 'bad'); return false; }
        if (form.p1.value === form.p0.value) { D.toast('Mật khẩu mới phải khác mật khẩu đang dùng', 'bad'); return false; }
        if (form.p1.value !== form.p2.value) { D.toast('Hai lần nhập không khớp', 'bad'); return false; }
        return D.attempt(() => D.Store.changePassword(form.p0.value, form.p1.value), 'Đã đổi mật khẩu');
      }
    });
    const bx = $('#bk-xlsx', v), bj = $('#bk-json', v);
    const withItems = (heads, items) => heads.map(h => ({ ...h, items: items.filter(i => i.doc_id === h.id).sort((a, b) => a.line_no - b.line_no) }));
    if (bx) bx.onclick = () => D.attempt(async () => {
      const d = await D.Store.exportAll();
      const orders = withItems(d.orders, d.order_items), purchases = withItems(d.purchases, d.purchase_items);
      D.writeBook(`leandms-sao-luu-${D.today()}`, [
        ['Đơn bán', D.docRows(D.DOCS.order, orders)], ['Dòng đơn bán', D.itemRows(orders)],
        ['Đơn mua', D.docRows(D.DOCS.purchase, purchases)], ['Dòng đơn mua', D.itemRows(purchases)],
        ['Phiếu thu chi', d.payments.map(p => ({ 'Mã': p.code, 'Ngày': D.fmtDate(p.pay_date), 'Loại': p.direction === 'thu' ? 'Thu' : 'Chi', 'Nhóm': D.CAT[p.direction][p.category] || '', 'Đối tác': p.partner_name, 'Số tiền': +p.amount, 'Hình thức': D.METHOD[p.method], 'Ghi chú': p.note }))],
        ['Phiếu kho', d.pickings.flatMap(k => d.picking_items.filter(i => i.doc_id === k.id).map(i => ({ 'Mã phiếu': k.code, 'Loại': k.type === 'nhap' ? 'Nhập' : 'Xuất', 'Lý do': D.REASON[k.reason]?.label, 'Chứng từ gốc': k.src_code, 'Trạng thái': D.PICK[k.status].label, 'Ngày': D.fmtDate(k.pick_date), 'Sản phẩm': i.product_name, 'Số lượng': +i.qty, 'Giá vốn': +i.unit_cost })))],
        ['Kiểm kê', d.stock_counts.flatMap(k => d.count_items.filter(i => i.doc_id === k.id).map(i => ({ 'Mã phiếu': k.code, 'Ngày': D.fmtDate(k.count_date), 'Trạng thái': D.COUNT[k.status].label, 'Sản phẩm': i.product_name, 'Hệ thống': +i.system_qty, 'Thực đếm': i.counted_qty, 'Giá vốn': +i.unit_cost })))],
        ['Chốt sổ', d.period_closings.map(c => ({ 'Kỳ': c.label, 'Từ': D.fmtDate(c.from_date), 'Đến': D.fmtDate(c.to_date), 'Doanh thu': c.figures?.revenue, 'Lãi gộp': c.figures?.gross, 'Chi phí': c.figures?.opex, 'Lợi nhuận': c.figures?.net, 'Ghi chú': c.note }))],
        ['Chính sách chiết khấu', (d.discount_rules || []).map(r => ({ 'Tên': r.name, 'Loại': D.DISC_KIND[r.kind], 'Khách': S.customers.find(c => c.id === r.customer_id)?.name || '', 'Sản phẩm': S.products.find(x => x.id === r.product_id)?.name || '', 'Từ SL': +r.min_qty, 'Đơn từ': +r.min_amount, 'CK %': +r.percent, 'Từ ngày': D.fmtDate(r.from_date), 'Đến ngày': D.fmtDate(r.to_date), 'Đang dùng': r.active ? 'Có' : 'Không' }))],
        ['Chính sách hoa hồng', (d.commission_plans || []).map(p => ({ 'Tên': p.name, 'Áp cho': D.COMM_APPLY[p.applies_to], 'Tính trên': D.COMM_BASE[p.base], 'Tỷ lệ %': +p.rate, 'Mặc định': p.is_default ? 'Có' : '', 'Đang dùng': p.active ? 'Có' : 'Không' }))],
        ['Cộng tác viên', (d.agents || []).map(a => ({ 'Họ tên': a.name, 'SĐT': a.phone, 'Email': a.email, 'Tài khoản': a.bank_info, 'Ghi chú': a.note, 'Đang hợp tác': a.active ? 'Có' : 'Không' }))],
        ['Hoa hồng', (d.order_commissions || []).map(l => { const o = d.orders.find(x => x.id === l.doc_id); return { 'Đơn': o?.code || l.doc_id, 'Người hưởng': l.recipient_name, 'Loại': l.recipient_type === 'ctv' ? 'CTV' : 'Nhân viên', 'Tính trên': D.COMM_BASE[l.base], 'Tỷ lệ %': +l.rate, 'Đã chi': l.paid_amount ?? '', 'Ngày chi': l.paid_at ? D.fmtDT(l.paid_at) : '' }; })],
        ['Sổ nhập xuất', d.stock_moves.map(m => ({ 'Thời gian': fmtDT(m.move_date), 'Chứng từ': m.ref_code, 'Sản phẩm': m.product_name, 'Loại': D.MOVE[m.kind], 'Số lượng': +m.qty, 'Giá vốn': +m.unit_cost, 'Ghi chú': m.note }))],
        ['Khách hàng', d.customers.map(c => ({ 'Mã': c.id, 'Tên': c.name, 'SĐT': c.phone, 'Email': c.email, 'Địa chỉ': c.address, 'Ghi chú': c.note }))],
        ['Nhà cung cấp', d.suppliers.map(c => ({ 'Mã': c.id, 'Tên': c.name, 'SĐT': c.phone, 'Email': c.email, 'Địa chỉ': c.address, 'MST': c.tax_code, 'Ghi chú': c.note }))],
        ['Sản phẩm', d.products.map(p => ({ 'Mã': p.sku, 'Tên': p.name, 'Đơn vị': p.unit, 'Giá bán': +p.price, 'Giá vốn': +p.cost, 'Tồn tối thiểu': +p.min_qty, 'Đang bán': p.active ? 'Có' : 'Không' }))],
        ['Thành viên', d.profiles.map(p => ({ 'Họ tên': p.full_name, 'Email': p.email, 'Vai trò': D.ROLE[p.role], 'Hoạt động': p.active ? 'Có' : 'Không' }))]
      ]);
    });
    if (bj) bj.onclick = () => D.attempt(async () => {
      const d = await D.Store.exportAll();
      D.download(`leandms-sao-luu-${D.today()}.json`, new Blob([JSON.stringify({ app: 'LeanDMS', version: 5, exported_at: new Date().toISOString(), ...d }, null, 1)], { type: 'application/json' }));
    }, 'Đã tải bản sao lưu');
  }

  D.routes['thanh-vien'] = v => members(v);
  D.routes['tai-khoan'] = v => account(v);
})();
