// Module Sức khoẻ & Dung lượng hệ thống (#/he-thong) — chỉ tài khoản Admin mới xem được
(() => {
  'use strict';
  const D = window.DMS;
  const { esc, num, S } = D;

  const fmtBytes = b => {
    const n = Number(b || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
  };
  const pct = (a, b) => (b ? Math.min(100, Math.round((Number(a || 0) / Number(b)) * 1000) / 10) : 0);
  const sev = p => (p >= 80 ? 'hot' : p >= 50 ? 'wait' : 'ok');

  D.routes['he-thong'] = async v => {
    if (!D.isAdmin()) {
      v.innerHTML = `<section class="card">${D.empty('Chỉ tài khoản Admin mới được xem module Hệ thống', 'Liên hệ Admin để được cấp quyền nếu cần kiểm tra dung lượng và tải.')}</section>`;
      return;
    }
    v.innerHTML = `<div class="page-head"><div><h1>Dung lượng &amp; Workload hệ thống</h1><p class="sub">Đang đo chỉ số trực tiếp từ Supabase và bộ nhớ trình duyệt...</p></div></div><section class="card"><p class="muted">Đang tải dữ liệu...</p></section>`;

    const m = await D.Store.systemMetrics();
    // Tính chỉ số phía trình duyệt
    const clientTables = Object.keys(S).filter(k => Array.isArray(S[k])).map(k => ({ name: k, rows: S[k].length }));
    const clientRows = clientTables.reduce((s, x) => s + x.rows, 0);
    let lsBytes = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); lsBytes += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch (_) {}
    const urlCacheN = D._chatUrlCache?.size || 0;
    const histCacheN = D._histCache?.size || 0;

    // Nếu SQL 31 chưa chạy trên máy chủ thì fallback ước lượng từ clientTables
    const hasRpc = m && m.ok;
    const dbBytes = hasRpc ? m.db_bytes : clientRows * 512;
    const dbLim = hasRpc ? m.db_limit_bytes : 524288000;
    const stBytes = hasRpc ? m.storage_bytes : 0;
    const stLim = hasRpc ? m.storage_limit_bytes : 1073741824;
    const dbPct = pct(dbBytes, dbLim);
    const stPct = pct(stBytes, stLim);
    const w = hasRpc ? (m.workload || {}) : {};
    const tbls = (hasRpc ? (m.tables || []) : clientTables.sort((a, b) => b.rows - a.rows).slice(0, 16));
    const maxRows = Math.max(1, ...tbls.map(t => Number(t.rows || 0)));
    const bks = hasRpc ? (m.buckets || []) : [];

    v.innerHTML = `<div class="page-head"><div><h1>Dung lượng &amp; Workload hệ thống</h1><p class="sub">Chỉ Admin xem · Bản ${esc(D.APP_VERSION || '')}${m?.demo ? ' (chế độ dùng thử)' : ''}${hasRpc ? ` · Đo lúc ${esc(D.fmtDT(w.measured_at || new Date().toISOString()))}` : ' · Chưa chạy SQL 31 (đang hiển thị ước lượng)'}</p></div>
        <div class="acts"><button type="button" class="btn sm" id="sys-clr">Xoá cache trình duyệt</button><button type="button" class="btn sm primary" id="sys-ref">Đo lại chỉ số</button></div></div>
      ${!hasRpc ? `<div class="banner warn" style="margin-bottom:12px">${D.icon('alert')}<span>Máy chủ chưa chạy file <b>supabase/31-he-thong-chi-so.sql</b>: chưa đọc được dung lượng Postgres &amp; Storage chính xác (${esc(m?.error || 'chưa có hàm system_metrics')}).</span></div>` : ''}
      <div class="gy-kpis">
        <div class="card gy-kpi ${sev(dbPct)}"><span>Dung lượng Database</span><b>${esc(fmtBytes(dbBytes))}</b><small>${String(dbPct).replace('.', ',')}% / ${esc(fmtBytes(dbLim))}</small></div>
        <div class="card gy-kpi ${sev(stPct)}"><span>Dung lượng Storage</span><b>${esc(fmtBytes(stBytes))}</b><small>${String(stPct).replace('.', ',')}% / ${esc(fmtBytes(stLim))}</small></div>
        <div class="card gy-kpi"><span>Dữ liệu nạp trình duyệt</span><b>${num(clientRows)}</b><small>${clientTables.length} bảng trong bộ nhớ</small></div>
        <div class="card gy-kpi ${(m?.pingMs || 0) > 800 ? 'wait' : 'ok'}"><span>Độ trễ máy chủ</span><b>${num(m?.pingMs || 0)} ms</b><small>${S.loadedAt ? 'Nạp lúc ' + esc(D.fmtDT(new Date(S.loadedAt).toISOString())) : 'Chưa nạp'}</small></div>
      </div>

      <div class="gy-rep-grid">
        <section class="card"><h3>Dung lượng gói miễn phí Supabase ($0)</h3><div class="gy-bars">
          <div class="gy-bar-row"><div class="gy-bar-lbl"><span>Database Postgres</span><b>${esc(fmtBytes(dbBytes))} / ${esc(fmtBytes(dbLim))} (${String(dbPct).replace('.', ',')}%)</b></div>
            <div class="gy-bar-track"><i class="${dbPct >= 80 ? 's-cho_xac_nhan' : 's-da_lam'}" style="width:${Math.max(2, dbPct)}%"></i></div></div>
          <div class="gy-bar-row"><div class="gy-bar-lbl"><span>Storage (tệp &amp; ảnh)</span><b>${esc(fmtBytes(stBytes))} / ${esc(fmtBytes(stLim))} (${String(stPct).replace('.', ',')}%)</b></div>
            <div class="gy-bar-track"><i class="s-duyet" style="width:${Math.max(stBytes ? 2 : 0, stPct)}%"></i></div></div>
          ${bks.length ? `<div style="margin-top:8px;display:grid;gap:6px">${bks.map(b => `<div class="gy-bar-lbl"><span>Kho <code>${esc(b.bucket_id)}</code> (${num(b.files)} tệp)</span><b>${esc(fmtBytes(b.bytes))}</b></div>`).join('')}</div>` : '<p class="small muted" style="margin:6px 0 0">Chưa có tệp trong kho hoặc chưa chạy SQL 31.</p>'}
        </div></section>

        <section class="card"><h3>Workload &amp; Lưu lượng hoạt động</h3>
          <dl class="gy-dl" style="margin:0">
            <div><dt>Tài khoản đang hoạt động</dt><dd><b>${num(w.active_users ?? (S.profiles || []).filter(p => p.active).length)}</b> tài khoản</dd></div>
            <div><dt>Đơn bán (24h / 7 ngày)</dt><dd><b>${num(w.orders_24h || 0)}</b> đơn mới · <b>${num(w.orders_7d || 0)}</b> đơn / 7 ngày</dd></div>
            <div><dt>Phiếu kho (24h / 7 ngày)</dt><dd><b>${num(w.pickings_24h || 0)}</b> phiếu mới · <b>${num(w.pickings_7d || 0)}</b> phiếu / 7 ngày</dd></div>
            <div><dt>Thu chi 24h gần nhất</dt><dd><b>${num(w.payments_24h || 0)}</b> phiếu</dd></div>
            <div><dt>Trao đổi / Chat 24h</dt><dd><b>${num(w.messages_24h || 0)}</b> tin chứng từ · <b>${num(w.replies_24h || 0)}</b> phản hồi góp ý</dd></div>
            <div><dt>Góp ý &amp; Thông báo</dt><dd><b>${num(w.feedback_open || 0)}</b>/${num(w.feedback_total || 0)} góp ý mở · <b>${num(w.notifications_unread || 0)}</b> thông báo chưa đọc</dd></div>
            <div><dt>Bộ nhớ đệm tại máy</dt><dd>localStorage <b>${esc(fmtBytes(lsBytes))}</b> · ${urlCacheN} link ảnh · ${histCacheN} lịch sử</dd></div>
          </dl>
        </section>
      </div>

      <section class="card"><h3>Top bảng dữ liệu lớn nhất</h3>
        <div class="gy-bars">${tbls.map(t => {
          const rows = Number(t.rows || 0), wBar = Math.max(2, Math.round((rows / maxRows) * 100));
          const warn = rows >= 5000 ? ' <span class="pill" style="background:#fef3c7;color:#92400e">Nên phân trang</span>' : '';
          return `<div class="gy-bar-row"><div class="gy-bar-lbl"><span><code>${esc(t.name)}</code>${warn}</span><b>${num(rows)} dòng${t.bytes != null ? ' · ' + esc(fmtBytes(t.bytes)) : ''}</b></div>
            <div class="gy-bar-track"><i class="${rows >= 5000 ? 's-cho_xac_nhan' : 's-nguoi_dung_phan_hoi'}" style="width:${wBar}%"></i></div></div>`;
        }).join('')}</div>
      </section>`;

    v.querySelector('#sys-ref')?.addEventListener('click', () => D.routes['he-thong'](v));
    v.querySelector('#sys-clr')?.addEventListener('click', () => {
      D._chatUrlCache?.clear();
      D._histCache?.clear();
      D.toast('Đã xoá bộ nhớ đệm ảnh và lịch sử trên trình duyệt', 'good');
      D.routes['he-thong'](v);
    });
  };
})();
