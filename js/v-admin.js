// Thành viên (Quản lý) và Tài khoản
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, fmtDT, S, sum } = D;

  // "Đăng nhập gần nhất" lấy qua hàm máy chủ (0,5-0,8 giây). Không bắt trang chờ: vẽ ngay bằng số đã có,
  // lấy số mới ở nền (tối đa 1 lần / 60 giây), có số mới thì vẽ lại trang nếu người dùng không đang thao tác dở
  let logins = {}, loginsAt = 0, loginsP = null;
  const fetchLogins = () => (loginsP ||= D.Store.memberLogins()
    .then(rs => { const nx = Object.fromEntries((rs || []).map(x => [x.id, x.last_sign_in_at])); const ch = !loginsAt || JSON.stringify(nx) !== JSON.stringify(logins); logins = nx; loginsAt = Date.now(); return ch; })
    .catch(() => false).finally(() => { loginsP = null; }));
  // Telegram đã liên kết: profile_id -> { tg_username, linked_at }. null = chưa có bảng (chưa chạy 03-telegram.sql)
  let tgl = {}, tglOk = false, tglAt = 0;
  const fetchTg = () => D.Store.tgLinks().then(rs => {
    const nx = rs ? Object.fromEntries(rs.map(x => [x.profile_id, x])) : {};
    const ch = !tglAt || JSON.stringify(nx) !== JSON.stringify(tgl) || tglOk !== !!rs; tgl = nx; tglOk = !!rs; tglAt = Date.now(); return ch;
  }).catch(() => false);
  const tgName = l => (l.tg_username ? '@' + l.tg_username : 'Đã liên kết');
  async function unlinkTg(p, v) {
    if (!(await D.confirm(`Huỷ liên kết Telegram của ${p.full_name}?`, 'Bot sẽ không trả lời Telegram này nữa. Người đó tạo mã mới trong trang Tài khoản để liên kết lại. Dùng khi mất điện thoại, đổi máy, nghỉ việc.', 'Huỷ liên kết'))) return false;
    const ok = await D.attempt(() => D.Store.tgUnlink(p.id), 'Đã huỷ liên kết Telegram của ' + p.full_name);
    if (ok) { tglAt = 0; await fetchTg(); members(v); }
    return ok;
  }
  let sess = {}, sessAt = 0;
  const fetchSess = () => (D.Store.listSessions ? D.Store.listSessions().then(rs => {
    const nx = {};
    (rs || []).forEach(x => { (nx[x.user_id] ||= []).push(x); });
    const ch = !sessAt || JSON.stringify(nx) !== JSON.stringify(sess); sess = nx; sessAt = Date.now(); return ch;
  }).catch(() => false) : Promise.resolve(false));
  const isOnline = iso => iso && (Date.now() - new Date(iso).getTime()) < 300e3;
  const latestSess = id => (sess[id] || [])[0] || null;
  const idleUi = v => v.isConnected && location.hash.replace(/^#\/?/, '').split('?')[0] === 'thanh-vien' && !$('#modal').innerHTML.trim()
    && !(document.activeElement && v.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) && !v.querySelector('tr.sel');
  async function members(v) {
    if (!D.canSettings()) return D.go('tai-khoan');
    const isAdmin = D.isAdmin();
    const cnt = id => S.orders.filter(o => D.salesOf(o) === id).length;
    if (Date.now() - loginsAt > 60000) fetchLogins().then(ch => { if (ch && idleUi(v)) members(v); });
    if (Date.now() - tglAt > 60000) fetchTg().then(ch => { if (ch && idleUi(v)) members(v); });
    if (isAdmin && Date.now() - sessAt > 30000) fetchSess().then(ch => { if (ch && idleUi(v)) members(v); });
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
          confirm: rs => [`Cho ${rs.length} người làm Quản lý?`, 'Quản lý xem doanh số toàn công ty, sửa mọi chứng từ, quản lý thành viên. Giá vốn, lợi nhuận chỉ hiện khi được bật thêm Xem lợi nhuận.', 'Đổi vai trò'], run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, role: 'quan_ly' }), 'Đã đổi vai trò') },
        { label: 'Huỷ liên kết Telegram', danger: true, only: p => !!tgl[p.id], none: 'Các tài khoản chọn chưa liên kết Telegram',
          confirm: rs => [`Huỷ liên kết Telegram của ${rs.length} người?`, 'Bot sẽ không trả lời các Telegram này nữa. Muốn dùng lại thì người đó tạo mã mới trong trang Tài khoản.', 'Huỷ liên kết'],
          run: async rs => { await D.bulkRun(rs, p => D.Store.tgUnlink(p.id), 'Đã huỷ liên kết'); tglAt = 0; await fetchTg(); members(v); } },
        { label: 'Đổi vai trò: Nhân viên', only: p => p.role !== 'nhan_vien' && p.id !== S.me.id, none: 'Không có tài khoản phù hợp (không đổi vai trò của chính mình)', run: rs => D.bulkRun(rs, p => D.Store.saveProfile({ ...p, role: 'nhan_vien' }), 'Đã đổi vai trò') }
      ],
      actions: '<button type="button" class="btn primary" id="add">+ Thêm thành viên</button>',
      rows: () => S.profiles,
      defaultOrder: (a, b) => (b.active - a.active) || a.full_name.localeCompare(b.full_name, 'vi'),
      onRow: p => editMember(p, v),
      rowClass: p => (p.active ? '' : 'off'),
      columns: [
        { key: 'name', label: 'Họ tên', get: p => p.full_name, render: p => `<span class="who"><span class="avatar sm" style="${p.active ? '' : 'background:var(--gray)'}">${esc(D.initials(p.full_name))}</span><b>${esc(p.full_name)}${p.id === S.me.id ? ' (bạn)' : ''}</b></span>`, required: true },
        { key: 'email', label: 'Tên đăng nhập', get: p => D.loginName(p.email) },
        { key: 'role', label: 'Vai trò', get: p => D.ROLE[p.role], render: p => D.pill(D.ROLE[p.role], p.role === 'quan_ly' ? 'var(--accent)' : 'var(--gray)') + (D.canSeeMargin() && p.see_margin && p.role === 'quan_ly' ? ' ' + D.pill('Xem lợi nhuận', 'var(--good)') : '') + (p.no_settings && p.role === 'quan_ly' ? ' ' + D.pill('Không vào Cài đặt', 'var(--gray)') : '') + (D.trialForcedIds?.().includes(String(p.id)) ? ' ' + D.pill('Dùng thử', 'var(--warn)') : '') },
        { key: 'active', label: 'Trạng thái', get: p => (p.active ? 'Đang dùng' : 'Đã khoá'), render: p => D.pill(p.active ? 'Đang dùng' : 'Đã khoá', p.active ? 'var(--good)' : 'var(--bad)') },
        { key: 'orders', label: 'Đơn đã bán', get: p => cnt(p.id), align: 'r', fmt: D.num },
        { key: 'login', label: 'Đăng nhập gần nhất', get: p => logins[p.id] || '', render: p => (logins[p.id] ? D.fmtDT(logins[p.id]) : `<span class="muted">${loginsAt ? 'Chưa đăng nhập' : 'Đang lấy...'}</span>`) },
        ...(isAdmin ? [
          { key: 'seen', label: 'Hoạt động gần nhất', get: p => latestSess(p.id)?.last_seen_at || '',
            render: p => { const s = latestSess(p.id); return !s ? `<span class="muted">${sessAt ? 'Chưa ghi nhận' : 'Đang lấy...'}</span>` : isOnline(s.last_seen_at) ? D.pill('Đang online', 'var(--good)') : esc(D.fmtDT(s.last_seen_at)); } },
          { key: 'dev', label: 'Thiết bị', phone: true, get: p => (sess[p.id] || []).map(x => x.device_label).join(', '),
            render: p => {
              const ls = sess[p.id] || [];
              if (!ls.length) return `<span class="muted">${sessAt ? 'Chưa ghi nhận' : 'Đang lấy...'}</span>`;
              return `<div><b>${ls.length} thiết bị</b></div><div class="small muted" style="display:grid;gap:2px;margin-top:2px">${ls.map(s => `<div>• ${esc(s.device_label || s.platform || 'Thiết bị')} · ${isOnline(s.last_seen_at) ? '<span style="color:var(--good);font-weight:600">Online</span>' : esc(D.fmtDT(s.last_seen_at))}</div>`).join('')}</div>`;
            } }
        ] : []),
        { key: 'tg', label: 'Telegram', phone: true, get: p => (tgl[p.id] ? tgName(tgl[p.id]) : ''),
          render: p => (tgl[p.id] ? `<b>${esc(tgName(tgl[p.id]))}</b>` : `<span class="muted">${!tglAt ? 'Đang lấy...' : tglOk ? 'Chưa liên kết' : 'Chưa bật bot'}</span>`) },
        { key: 'tgAt', label: 'Ngày liên kết Telegram', get: p => tgl[p.id]?.linked_at || '', render: p => (tgl[p.id] ? D.fmtDT(tgl[p.id].linked_at) : '') },
        { key: 'pw', label: 'Mật khẩu', get: p => (p.must_change_password ? 'Đang dùng mật khẩu tạm' : 'Đã tự đặt'), render: p => (p.must_change_password ? D.pill('Mật khẩu tạm', 'var(--warn)') : '<span class="muted">Đã tự đặt</span>'), optional: 'hide' },
        { key: 'acts', label: 'Hoạt động đang mở', get: p => openAct(p.id), align: 'r', fmt: D.num },
        { key: 'created', label: 'Ngày tạo', get: p => (p.created_at || '').slice(0, 10), fmt: D.fmtDate, optional: 'hide' }
      ],
      searchFields: [{ key: 'name', label: 'Họ tên', get: p => p.full_name }, { key: 'email', label: 'Email', get: p => p.email }],
      filters: [
        { key: 'on', group: 'Trạng thái', label: 'Đang dùng', fn: p => p.active }, { key: 'off', group: 'Trạng thái', label: 'Đã khoá', fn: p => !p.active },
        ...(isAdmin ? [
          { key: 'online', group: 'Thiết bị', label: 'Đang online', fn: p => isOnline(latestSess(p.id)?.last_seen_at) },
          { key: 'multi', group: 'Thiết bị', label: 'Từ 2 thiết bị', fn: p => (sess[p.id] || []).length >= 2 }
        ] : []),
        { key: 'tgy', group: 'Telegram', label: 'Đã liên kết Telegram', fn: p => !!tgl[p.id] }, { key: 'tgn', group: 'Telegram', label: 'Chưa liên kết Telegram', fn: p => !tgl[p.id] },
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
        if (ok) { loginsAt = 0; await D.refresh(true); await members(v); setTimeout(() => D.showTempPassword(m.full_name, D.loginName(m.email), m.password), 0); }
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
        ${D.canSeeMargin() && !self ? `<label class="check wide"><input type="checkbox" name="see_margin" ${p.see_margin ? 'checked' : ''}> Xem lợi nhuận: giá vốn, lãi gộp, biên lợi nhuận, lời lỗ, giá trị tồn kho (chỉ có tác dụng với Quản lý)</label>` : ''}
        ${!self ? `<label class="check wide"><input type="checkbox" name="no_settings" ${p.no_settings ? 'checked' : ''}> Không có quyền Cài đặt: vẫn làm mọi việc của Quản lý nhưng không vào Thành viên, Nhật ký hệ thống, Nhập dữ liệu, Thông tin công ty (chỉ có tác dụng với Quản lý)</label>` : ''}
        ${!self && D.Store.mode === 'supabase' ? `<label class="check wide"><input type="checkbox" name="trial_force" ${D.trialForcedIds?.().includes(String(p.id)) ? 'checked' : ''}> Bật chế độ dùng thử cho người này: mọi máy họ đăng nhập đều ở chế độ dùng thử, họ không tự tắt được. Bỏ chọn thì máy họ tự tắt, dữ liệu thử được giữ (ẩn).</label>` : ''}
        <div class="wide tg-row"><span class="small">Telegram</span> ${tgl[p.id] ? `<b>${esc(tgName(tgl[p.id]))}</b> <span class="small">liên kết ${esc(D.fmtDT(tgl[p.id].linked_at))}</span> <button type="button" class="btn danger sm" id="tgun">Huỷ liên kết</button>` : `<span class="muted">${tglOk ? 'Chưa liên kết' : 'Chưa bật bot'}</span>`}</div>
        ${D.isAdmin() || self ? `<div class="wide" id="mem-sess"><span class="small muted">Thiết bị &amp; phiên đăng nhập (${(sess[p.id] || []).length})</span>
          ${(sess[p.id] || []).length ? `<div style="display:grid;gap:6px;margin-top:6px">${(sess[p.id] || []).map(s => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:13px">
            <div><b>${esc(s.device_label || s.platform || 'Thiết bị')}</b>${s.app_version ? ` <small class="muted">v${esc(s.app_version)}</small>` : ''}<div class="small muted">${isOnline(s.last_seen_at) ? '<span style="color:var(--good);font-weight:600">Đang online</span>' : 'Hoạt động: ' + esc(D.fmtDT(s.last_seen_at))}${s.created_at ? ' · Lần đầu: ' + esc(D.fmtDT(s.created_at)) : ''}</div></div>
            ${D.isAdmin() ? `<button type="button" class="btn sm" data-srm="${s.id}">Xoá phiên</button>` : ''}</div>`).join('')}</div>`
            : '<p class="small muted" style="margin:4px 0 0">Chưa ghi nhận thiết bị nào (người dùng mở lại app để ghi nhận).</p>'}</div>` : ''}
        ${self ? '<p class="small wide" style="margin:0">Không tự đổi vai trò hay khoá chính mình, để luôn còn ít nhất 1 Quản lý. Đổi mật khẩu của bạn ở Tài khoản.</p>' : `<div class="wide"><button type="button" class="btn tint sm" id="resetpw">Cấp mật khẩu tạm mới</button><p class="small" style="margin:6px 0 0">Dùng khi người này quên mật khẩu. Mật khẩu cũ hết hiệu lực ngay, họ phải đổi mật khẩu khi đăng nhập lại.</p></div>`}</div>`,
      onOpen: form => {
        form.role.value = p.role;
        const tb = form.querySelector('#tgun');
        if (tb) tb.onclick = () => unlinkTg(p, v);   // hộp xác nhận thay chỗ bảng này, xong thì trang tự vẽ lại
        form.querySelectorAll('[data-srm]').forEach(b => {
          b.onclick = async () => {
            if (await D.attempt(() => D.Store.removeSession(Number(b.dataset.srm)), 'Đã xoá phiên thiết bị')) {
              sessAt = 0; await fetchSess(); b.closest('div[style]')?.remove();
            }
          };
        });
        const rb = form.querySelector('#resetpw');
        if (rb) rb.onclick = async () => {
          if (!(await D.confirm(`Cấp mật khẩu tạm mới cho ${p.full_name}?`, 'Mật khẩu hiện tại của họ sẽ không dùng được nữa.', 'Cấp mật khẩu tạm'))) return;
          const pw = D.genPassword();
          if (await D.attempt(() => D.Store.resetMemberPassword(p.id, pw))) { await D.refresh(true); await members(v); D.showTempPassword(p.full_name, D.loginName(p.email), pw); }
        };
      },
      onSubmit: async form => {
        const row = { id: p.id, full_name: form.full_name.value.trim(), role: self ? p.role : form.role.value, active: self ? true : form.active.checked };
        if (form.see_margin) row.see_margin = form.see_margin.checked;
        if (form.no_settings && (!!p.no_settings) !== form.no_settings.checked) row.no_settings = form.no_settings.checked;
        if (!row.full_name) { D.toast('Nhập họ tên', 'bad'); return false; }
        if (!(await D.attempt(() => D.Store.saveProfile(row)))) return false;
        if (form.trial_force) {
          const ids = D.trialForcedIds?.() || [], has = ids.includes(String(p.id));
          if (has !== form.trial_force.checked) {
            const next = form.trial_force.checked ? [...ids, String(p.id)] : ids.filter(x => x !== String(p.id));
            if (!(await D.attempt(() => D.Store.saveSetting('trial_force', next)))) return false;
          }
        }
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
        <div class="card tk-dau"><div style="display:flex;gap:14px;align-items:center;margin-bottom:16px"><span class="avatar lg">${esc(D.initials(S.me.full_name))}</span>
          <div><h2 style="margin:0">${esc(S.me.full_name)}</h2><span class="muted">${esc(D.loginName(S.me.email))} · ${D.ROLE[S.me.role]}</span></div></div>
          <div class="actbar"><button class="btn" id="name">Sửa họ tên</button>${D.canSettings() ? '<a class="btn" href="#/thanh-vien">Thành viên</a><button class="btn" id="co">Thông tin công ty</button>' : ''}<button class="btn danger" id="out" data-act-stay>Đăng xuất</button></div></div>
        <div class="card"><h2>Bảo mật</h2>
          <dl class="kv"><dt>Lần đăng nhập</dt><dd>${S.me.last_sign_in_at ? D.fmtDT(S.me.last_sign_in_at) : 'Không rõ'}</dd>
            <dt>Ghi nhớ</dt><dd>${(() => { try { return localStorage.getItem('leandms-remember') !== '0'; } catch (_) { return true; } })() ? 'Có, trên máy này' : 'Không, đóng trình duyệt là đăng xuất'}</dd>
            <dt>Tự đăng xuất</dt><dd>${Number(S.settings?.idle_logout_minutes ?? 30) ? `Sau ${D.num(Number(S.settings?.idle_logout_minutes ?? 30))} phút không dùng` : 'Không'}</dd></dl>
          <div class="actbar" style="margin-top:14px"><button class="btn" id="pw">Đổi mật khẩu</button><button class="btn" id="others">Đăng xuất khỏi máy khác</button>${window.DMS_CONFIG?.telegramBot ? '<a class="btn" href="telegram.html">Liên kết Telegram</a>' : ''}</div>
          <p class="small" style="margin:10px 0 0">Nghi lộ mật khẩu: đổi mật khẩu rồi bấm "Đăng xuất khỏi máy khác".</p></div>
        <div class="card"><h2>Màu sắc</h2><p class="small muted">Chọn kiểu dễ nhìn hơn cho riêng máy này. Muốn đổi lại lúc nào cũng được.</p>
          <div class="seg chon-mau" role="group" aria-label="Phối màu">${[['', 'Hiện tại'], ['diu', 'Dịu mắt']].map(([k, t]) => `<button type="button" data-mau-k="${k}" aria-pressed="${(document.documentElement.dataset.mau || '') === k}">${t}</button>`).join('')}</div></div>
        <div class="card"><h2>Cài app lên máy</h2>
          <p class="muted" style="margin-top:0">${D.installState().standalone ? 'Bạn đang dùng LeanDMS dạng app đã cài.' : 'Cài LeanDMS như một ứng dụng: có biểu tượng trên màn hình chính, mở toàn màn hình, mở nhanh hơn. Dữ liệu vẫn lấy trực tiếp từ máy chủ, không lưu dữ liệu khách trên máy.'}</p>
          ${D.installState().standalone ? '' : '<div class="actbar"><button class="btn tint" id="install">Cài ứng dụng</button></div>'}</div>
        ${D.canSeeMargin() ? `<div class="card"><h2>Sao lưu dữ liệu</h2><p class="muted" style="margin-top:0">Gói Free của Supabase không tự sao lưu. Nên tải bản sao lưu mỗi tuần và cất vào Google Drive.</p>
          <div class="actbar"><button class="btn tint" id="bk-xlsx">Tải Excel toàn bộ</button><button class="btn" id="bk-json">Tải bản sao lưu (JSON)</button></div></div>` : ''}
        ${D.trialCard?.() || ''}
        <div class="card"><h2>Kết nối</h2><dl class="kv"><dt>Chế độ</dt><dd>${demo ? 'Chạy thử, dữ liệu mẫu trên trình duyệt này' : 'Dữ liệu thật trên Supabase'}</dd><dt>Phiên bản</dt><dd>${esc(D.APP_VERSION || '')}${D.newVersion ? ` · <button type="button" class="linkbtn" data-upd>có bản ${esc(D.newVersion)}, bấm để cập nhật</button>` : ''}</dd></dl>
          ${demo ? `<div class="actbar" style="margin-top:14px"><button class="btn" id="switch">Đổi vai trò chạy thử</button><button class="btn danger" id="reset">Tạo lại dữ liệu mẫu</button></div>` : ''}</div>
        <div class="card" id="acc-sess"><h2>Thiết bị đang đăng nhập</h2><p class="small muted">Đang tải danh sách thiết bị...</p></div>
      </div>`;
    $$('[data-mau-k]', v).forEach(b => { b.onclick = () => {
      const m = b.dataset.mauK;
      if (m) document.documentElement.dataset.mau = m; else delete document.documentElement.dataset.mau;
      try { m ? localStorage.setItem('leandms-mau', m) : localStorage.removeItem('leandms-mau'); } catch (_) { /* máy chặn lưu thì chỉ đổi lần này */ }
      $$('[data-mau-k]', v).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    }; });
    const curDid = D.deviceInfo?.().device_id;
    D.Store.listSessions?.(S.me.id).then(ls => {
      const box = $('#acc-sess', v); if (!box || !box.isConnected) return;
      box.innerHTML = `<h2>Thiết bị đang đăng nhập (${ls.length})</h2>${ls.length ? `<div style="display:grid;gap:8px">${ls.map(s => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:13px">
        <div><b>${esc(s.device_label || 'Thiết bị')}</b> ${s.device_id === curDid ? D.pill('Máy này', 'var(--good)') : ''}<div class="small muted">${isOnline(s.last_seen_at) ? 'Đang online' : 'Hoạt động: ' + esc(D.fmtDT(s.last_seen_at))}${s.app_version ? ' · bản ' + esc(s.app_version) : ''}</div></div></div>`).join('')}</div>` : '<p class="small muted">Chưa ghi nhận thiết bị nào (chạy SQL 32 hoặc tải lại app).</p>'}`;
    }).catch(() => {});
    $('#out', v).onclick = () => D.signOut();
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
      $('#switch', v).onclick = () => D.signOut();
      $('#reset', v).onclick = async () => {
        if (!(await D.confirm('Tạo lại dữ liệu mẫu?', 'Mọi thay đổi trong bản chạy thử sẽ mất.', 'Tạo lại'))) return;
        D.Store.resetDemo(); await D.loadAll(); D.toast('Đã tạo lại dữ liệu mẫu', 'good'); D.go(D.isMgr() ? 'tong-quan' : 'ban-hang');
      };
    }
    $('#co', v)?.addEventListener('click', () => D.companySheet());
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

  // ================= Nhật ký hệ thống (chỉ Quản lý) =================
  // Ai, lúc nào, làm gì, đổi gì. Dữ liệu chỉ thêm, không sửa / xoá từng dòng; chỉ dọn theo tuổi (giữ ít nhất 30 ngày).
  const AUD_ACT = {
    tao: ['Tạo mới', 'var(--good)'], sua: ['Sửa', 'var(--accent)'], xoa: ['Xoá', 'var(--bad)'], trang_thai: ['Đổi trạng thái', 'var(--indigo)'],
    duyet_gia: ['Duyệt giá', 'var(--good)'], tu_choi_gia: ['Từ chối giá', 'var(--warn)'], cai_dat: ['Đổi cài đặt', 'var(--warn)'],
    chot_so: ['Chốt sổ', 'var(--indigo)'], mo_so: ['Mở lại sổ', 'var(--warn)'], chi_hoa_hong: ['Chi hoa hồng', 'var(--accent)'],
    dang_nhap: ['Đăng nhập', 'var(--gray)'], dang_xuat: ['Đăng xuất', 'var(--gray)'], doi_mat_khau: ['Đổi mật khẩu', 'var(--warn)'], dat_lai_mat_khau: ['Đặt lại mật khẩu', 'var(--warn)'],
    xuat_excel: ['Xuất Excel', 'var(--warn)'], xuat_du_lieu: ['Sao lưu dữ liệu', 'var(--warn)'], nhap_du_lieu: ['Nhập dữ liệu', 'var(--warn)'],
    xoa_du_lieu: ['Xoá toàn bộ dữ liệu', 'var(--bad)'], don_nhat_ky: ['Dọn nhật ký', 'var(--bad)']
  };
  const AUD_GROUP = [
    ['Tạo, sửa', ['tao', 'sua', 'trang_thai']], ['Xoá', ['xoa', 'xoa_du_lieu', 'don_nhat_ky']], ['Đưa dữ liệu ra / vào', ['xuat_excel', 'xuat_du_lieu', 'nhap_du_lieu']],
    ['Đăng nhập, mật khẩu', ['dang_nhap', 'dang_xuat', 'doi_mat_khau', 'dat_lai_mat_khau']], ['Duyệt, chốt sổ, cài đặt', ['duyet_gia', 'tu_choi_gia', 'cai_dat', 'chot_so', 'mo_so', 'chi_hoa_hong']]
  ];
  const AUD_MODEL = {
    orders: ['Đơn bán', 'ban-hang'], purchases: ['Đơn mua', 'mua-hang'], customers: ['Khách hàng', 'khach-hang'], suppliers: ['Nhà cung cấp', 'nha-cung-cap'],
    products: ['Sản phẩm', 'san-pham'], pickings: ['Phiếu kho', 'kho/phieu'], pricelists: ['Bảng giá', 'ban-hang/bang-gia'],
    product_categories: ['Danh mục sản phẩm'], brands: ['Brand'], pricelist_items: ['Quy tắc giá'], discount_rules: ['Chính sách chiết khấu'], stock_counts: ['Phiếu kiểm kê'],
    payments: ['Phiếu thu chi'], period_closings: ['Chốt sổ'], app_settings: ['Cài đặt'], agents: ['Cộng tác viên'], commission_plans: ['Chính sách hoa hồng'],
    order_commissions: ['Hoa hồng'], locations: ['Vị trí kho'], warranty_claims: ['Phiếu bảo hành'], profiles: ['Thành viên'], audit_log: ['Nhật ký'],
    sales_visits: ['Viếng thăm khách'], sales_targets: ['Chỉ tiêu bán hàng'], payroll_runs: ['Bảng lương thưởng']
  };
  const AUD_F = {
    name: 'Tên', code: 'Mã', sku: 'Mã sản phẩm', phone: 'Điện thoại', address: 'Địa chỉ', province: 'Tỉnh', note: 'Ghi chú', unit: 'Đơn vị',
    price: 'Giá bán', cost: 'Giá vốn', see_margin: 'Xem lợi nhuận', min_qty: 'Tồn tối thiểu', status: 'Trạng thái', stage: 'Giai đoạn', total: 'Tổng tiền', subtotal: 'Tạm tính',
    discount: 'Chiết khấu', shipping_fee: 'Phí ship', vat_amount: 'Thuế GTGT', partner_name: 'Đối tác', order_date: 'Ngày chứng từ', expected_date: 'Dự kiến nhận',
    pick_date: 'Ngày phiếu', count_date: 'Ngày kiểm', pay_date: 'Ngày thu chi', amount: 'Số tiền', method: 'Hình thức', role: 'Vai trò', active: 'Đang dùng',
    full_name: 'Họ tên', pricelist_id: 'Bảng giá', salesperson_id: 'Nhân viên bán hàng', location_id: 'Kho', brand_id: 'Brand', categ_id: 'Danh mục',
    is_default: 'Mặc định', value: 'Giá trị', so_dong: 'Số dòng', from_date: 'Từ ngày', to_date: 'Đến ngày', approval_state: 'Duyệt giá', approval_note: 'Ghi chú duyệt giá',
    must_change_password: 'Mật khẩu tạm', staff_max_discount: 'Hạn mức chiết khấu nhân viên (%)', idle_logout_minutes: 'Tự đăng xuất sau (phút)', kind: 'Loại', tracking: 'Theo dõi lô',
    compute: 'Cách tính', apply: 'Áp cho', percent: 'Phần trăm', rate: 'Tỉ lệ', email: 'Tên đăng nhập', lifecycle: 'Vòng đời', help_reason: 'Cần hỗ trợ', lost_reason: 'Lý do mất đơn'
  };
  const AUD_MONEY = new Set(['price', 'cost', 'total', 'subtotal', 'discount', 'shipping_fee', 'vat_amount', 'amount']);
  const audAct = r => AUD_ACT[r.action]?.[0] || r.action;
  const audModel = r => AUD_MODEL[r.model]?.[0] || r.model || '';
  const audWho = r => r.actor_name || (r.actor_id ? D.nameOf(r.actor_id) : 'Hệ thống');
  const audDay = r => D.ymd(new Date(r.at));
  // Tên bản ghi; cài đặt thì hiện tên dễ đọc thay cho khoá kỹ thuật
  const audRec = r => (r.model === 'app_settings' ? (AUD_F[r.label] || r.label || '') : (r.label || ''));
  // Giá trị cũ / mới thành chữ dễ đọc (luôn là chữ thuần, nơi hiển thị tự esc)
  const audVal = (f, v, r) => {
    if (v === null || v === undefined || v === '') return '(trống)';
    if (typeof v === 'boolean') return v ? 'Có' : 'Không';
    if (f === 'status') { const st = D.DOCS.order.STATUS[v] || D.DOCS.purchase.STATUS[v] || D.PICK?.[v]; return st?.label || String(v); }
    if (f === 'role') return D.ROLE[v] || String(v);
    if (f === 'method') return D.METHOD[v] || String(v);
    if (f === 'salesperson_id') return D.nameOf(v);
    if (f === 'pricelist_id') return S.pricelists.find(x => x.id === v)?.name || '#' + v;
    if (f === 'brand_id') return S.brands.find(x => x.id === v)?.name || '#' + v;
    if (f === 'categ_id') return D.categFull ? (D.categFull(v) || '#' + v) : '#' + v;
    if (typeof v === 'number') return AUD_MONEY.has(f) && !(r?.model === 'order_items') ? money(v) : D.num(v);
    if (typeof v === 'object') { const t = JSON.stringify(v); return t.length > 120 ? t.slice(0, 120) + '...' : t; }
    const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? D.fmtDate(v) : String(v);
    return t.length > 120 ? t.slice(0, 120) + '...' : t;
  };
  const audText = r => (Array.isArray(r.detail) ? r.detail.map(d => `${AUD_F[d.f] || d.f}: ${audVal(d.f, d.old, r)} → ${audVal(d.f, d.new, r)}`).join('; ') : '');
  // Đường dẫn tới bản ghi nếu bản ghi còn tồn tại
  const audHref = r => {
    const path = AUD_MODEL[r.model]?.[1], key = { orders: 'orders', purchases: 'purchases', customers: 'customers', suppliers: 'suppliers', products: 'products', pickings: 'pickings', pricelists: 'pricelists' }[r.model];
    return path && r.res_id && (S[key] || []).some(x => x.id === r.res_id) ? `#/${path}/${r.res_id}` : '';
  };
  let audRows = [], audMore = false, audAt = 0;
  const AUD_PAGE = 500;
  async function auditPage(v) {
    if (!D.canSettings()) return D.go('tai-khoan');
    D.nav = 'nhat-ky';
    v.innerHTML = `<div id="aud"><p class="muted">Đang tải nhật ký</p></div>`;
    // Đã tải trước đó: hiện ngay, lấy dòng mới ở nền rồi vẽ lại nếu có thay đổi và người dùng không đang thao tác
    if (audAt) {
      draw(v);
      D.Store.auditList({ limit: AUD_PAGE }).then(rs => {
        if (!rs || (rs[0]?.id === audRows[0]?.id && rs.length === Math.min(audRows.length, AUD_PAGE))) return;
        audRows = rs; audMore = rs.length === AUD_PAGE; audAt = Date.now();
        const a = document.activeElement;
        if (v.isConnected && location.hash.startsWith('#/nhat-ky') && !$('#modal').innerHTML.trim() && !(a && v.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) && !v.querySelector('tr.sel')) draw(v);
      }).catch(() => {});
      return;
    }
    try { audRows = await D.Store.auditList({ limit: AUD_PAGE }); audMore = audRows.length === AUD_PAGE; audAt = Date.now(); }
    catch (e) {
      $('#aud', v).innerHTML = `<div class="banner warn">${D.icon('alert')}<span><b>Chưa đọc được nhật ký.</b> ${esc(D.Store.viErr(e))}. Nếu đang dùng Supabase: chạy khối "Bản 6.7" ở cuối file supabase/01-tao-bang.sql để tạo bảng nhật ký.</span></div>`;
      return;
    }
    draw(v);
  }
  function draw(v) {
    const today = D.today(), within = (r, n) => D.daysSince(audDay(r)) < n;
    const kpi = (k, n, d) => `<div class="kpi"><div class="k">${k}</div><div class="v">${D.num(n)}</div><div class="d">${d}</div></div>`;
    const t = audRows.filter(r => audDay(r) === today), w = audRows.filter(r => within(r, 7));
    const inSet = (rs, g) => rs.filter(r => AUD_GROUP[g][1].includes(r.action)).length;
    const host = $('#aud', v);
    host.innerHTML = '<div id="lv"></div>';
    D.listView($('#lv', host), {
      key: 'audit', title: 'Nhật ký hệ thống',
      above: `<div class="kpis aud-kpis">${kpi('Hôm nay', t.length, `${D.num(new Set(t.map(r => r.actor_id)).size)} người thao tác`)}${kpi('Xoá trong 7 ngày', inSet(w, 1), 'bản ghi, dữ liệu, nhật ký')}${kpi('Đưa dữ liệu ra / vào, 7 ngày', inSet(w, 2), 'xuất Excel, sao lưu, nhập file')}${kpi('Đăng nhập trong 7 ngày', w.filter(r => r.action === 'dang_nhap').length, `${D.num(new Set(w.filter(r => r.action === 'dang_nhap').map(r => r.actor_id)).size)} tài khoản`)}</div>`,
      actions: `${audMore ? '<button type="button" class="btn" id="audmore">Tải thêm dòng cũ hơn</button>' : ''}<button type="button" class="btn" id="audpurge">Dọn nhật ký cũ</button>`,
      rows: () => audRows, rowKey: r => r.id,
      defaultOrder: (a, b) => b.id - a.id,
      onRow: r => audSheet(r),
      columns: [
        { key: 'at', label: 'Thời gian', get: r => r.at, render: r => esc(fmtDT(r.at)), exp: r => fmtDT(r.at), required: true },
        { key: 'who', label: 'Người thực hiện', get: audWho, render: r => `<span class="who"><span class="avatar sm">${esc(D.initials(audWho(r)))}</span>${esc(audWho(r))}</span>` },
        { key: 'act', label: 'Hành động', get: audAct, render: r => D.pill(audAct(r), AUD_ACT[r.action]?.[1] || 'var(--gray)') },
        { key: 'model', label: 'Đối tượng', get: audModel },
        { key: 'label', label: 'Bản ghi', get: audRec, render: r => (audHref(r) ? `<a href="${audHref(r)}">${esc(audRec(r) || '#' + r.res_id)}</a>` : esc(audRec(r))) },
        { key: 'detail', label: 'Thay đổi', get: audText, cls: 'clip' },
        { key: 'day', label: 'Ngày', get: audDay, fmt: D.fmtDate, optional: 'hide' }
      ],
      searchFields: [{ key: 'label', label: 'Bản ghi', get: audRec }, { key: 'who', label: 'Người thực hiện', get: audWho }, { key: 'detail', label: 'Thay đổi', get: audText }],
      filters: [
        { key: 't0', group: 'Thời gian', label: 'Hôm nay', fn: r => audDay(r) === today }, { key: 't7', group: 'Thời gian', label: '7 ngày qua', fn: r => within(r, 7) },
        ...D.dateFilters(audDay).filter(x => x.key !== 'd:nam'),
        ...AUD_GROUP.map(([label, acts], i) => ({ key: 'g' + i, group: 'Hành động', label, fn: r => acts.includes(r.action) })),
        { key: 'me', group: 'Người', label: 'Của tôi', fn: r => r.actor_id === S.me.id }, { key: 'sys', group: 'Người', label: 'Hệ thống', fn: r => !r.actor_id }
      ],
      groupBys: [{ key: 'who', label: 'Người thực hiện', get: audWho }, { key: 'act', label: 'Hành động', get: audAct }, { key: 'model', label: 'Đối tượng', get: r => audModel(r) || 'Không gắn bản ghi' },
        { key: 'day', label: 'Ngày', get: r => D.fmtDate(audDay(r)), sortKey: audDay, desc: true }],
      pivotRow: 'who', pivotCol: 'act', pivotMeasure: '__count'
    });
    const more = $('#audmore', host);
    if (more) more.onclick = async () => {
      more.disabled = true;
      const older = await D.attempt(() => D.Store.auditList({ limit: AUD_PAGE, before: Math.min(...audRows.map(r => r.id)) }));
      if (older) { audRows = audRows.concat(older); audMore = older.length === AUD_PAGE; draw(v); if (!older.length) D.toast('Đã tải hết nhật ký'); } else more.disabled = false;
    };
    $('#audpurge', host).onclick = () => D.sheet({
      title: 'Dọn nhật ký cũ', submit: 'Xoá nhật ký cũ',
      sub: 'Xoá hẳn các dòng cũ hơn số ngày bạn chọn để nhẹ cơ sở dữ liệu. Không khôi phục được; nên bấm "Xuất Excel" trên danh sách để lưu lại trước. Việc dọn cũng được ghi vào nhật ký.',
      body: `<label class="field"><span>Giữ lại nhật ký trong</span><select name="days">${[[90, '90 ngày gần nhất'], [180, '180 ngày gần nhất'], [365, '1 năm gần nhất'], [730, '2 năm gần nhất']].map(([d, t2]) => `<option value="${d}" ${d === 365 ? 'selected' : ''}>${t2}</option>`).join('')}</select></label>`,
      onSubmit: async form => {
        const days = Number(form.days.value);
        if (!(await D.confirm(`Xoá nhật ký cũ hơn ${days} ngày?`, 'Các dòng bị xoá không khôi phục được.', 'Xoá'))) return false;
        const n = await D.attempt(() => D.Store.auditPurge(days));
        if (n === false) return false;
        D.toast(`Đã xoá ${D.num(n === true ? 0 : n)} dòng nhật ký cũ`, 'good'); audAt = 0; auditPage(v); return true;
      }
    });
  }
  function audSheet(r) {
    const href = audHref(r), ds = Array.isArray(r.detail) ? r.detail : [];
    D.sheet({
      title: `${audAct(r)}${audModel(r) ? ': ' + audModel(r) : ''}`, wide: ds.length > 0,
      body: `<div class="aud-meta">
          <div><span class="k">Thời gian</span><b>${esc(fmtDT(r.at))}</b></div>
          <div><span class="k">Người thực hiện</span><b>${esc(audWho(r))}</b></div>
          ${audRec(r) ? `<div><span class="k">Bản ghi</span><b>${href ? `<a href="${href}" data-close-go>${esc(audRec(r))}</a>` : esc(audRec(r))}</b></div>` : ''}
        </div>
        ${ds.length ? `<div class="sp-wrap"><table class="lines aud-diff"><thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead><tbody>${ds.map(d => `<tr><td>${esc(AUD_F[d.f] || d.f)}</td><td class="old">${esc(audVal(d.f, d.old, r))}</td><td class="new">${esc(audVal(d.f, d.new, r))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:12px 0 0">Thao tác này không có chi tiết thay đổi.</p>'}
        ${r.res_id && !href && AUD_MODEL[r.model]?.[1] ? '<p class="small" style="margin:10px 0 0">Bản ghi này đã bị xoá nên không mở được.</p>' : ''}`,
      onOpen: form => { const a = $('[data-close-go]', form); if (a) a.onclick = () => $('[data-close]', form).click(); }
    });
  }

  D.routes['thanh-vien'] = v => members(v);
  D.routes['nhat-ky'] = v => auditPage(v);
  D.routes['tai-khoan'] = v => account(v);
})();
