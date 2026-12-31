// Giai đoạn bán hàng (Kanban đơn bán, như CRM nhưng gắn thẳng vào đơn), vòng đời khách (thay module CRM),
// cần hỗ trợ, lý do mất đơn, duyệt giá ngoài chính sách, hạn từng giai đoạn và tự nhắc việc.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, S, sum } = D;

  // ================= Bảng Kanban dùng chung: kéo thả (máy tính), menu "Chuyển" (điện thoại) =================
  // cfg: {cols:[{k,label,c,sub}], items, colOf(item), key(item), card(item), canMove(item,to) => true|'lý do', onMove(item,to)}
  D.board = (host, cfg) => {
    const by = Object.fromEntries(cfg.cols.map(c => [c.k, []]));
    cfg.items.forEach(it => { const k = cfg.colOf(it); (by[k] ||= []).push(it); });
    host.innerHTML = `<div class="kb-board" role="list">${cfg.cols.map(c => {
      const list = by[c.k] || [];
      return `<section class="kb-lane" data-col="${c.k}" role="listitem" aria-label="${esc(c.label)}">
        <header class="kb-lane-h" style="--c:${c.c}"><span class="kb-dot"></span><b>${esc(c.label)}</b><span class="kb-n">${num(list.length)}</span>
          ${c.sub ? `<span class="kb-sub small">${c.sub(list)}</span>` : ''}</header>
        <div class="kb-drop">${list.map(it => `<article class="kb-item" draggable="${cfg.canDrag ? cfg.canDrag(it) : true}" data-k="${esc(cfg.key(it))}" tabindex="0">${cfg.card(it)}
          ${cfg.onMove ? `<label class="kb-mv"><span class="sr">Chuyển sang</span><select aria-label="Chuyển sang giai đoạn"><option value="">Chuyển...</option>${cfg.cols.filter(x => x.k !== c.k && (!x.noDrop)).map(x => `<option value="${x.k}">${esc(x.label)}</option>`).join('')}</select></label>` : ''}</article>`).join('') || '<p class="kb-empty small">Trống</p>'}</div></section>`;
    }).join('')}</div>`;
    const find = k => cfg.items.find(it => String(cfg.key(it)) === k);
    const move = async (it, to) => {
      if (!it || !to || cfg.colOf(it) === to) return;
      const ok = cfg.canMove ? cfg.canMove(it, to) : true;
      if (ok !== true) { D.toast(ok || 'Không chuyển được sang cột này', 'bad'); return; }
      await cfg.onMove(it, to);
    };
    let dragK = null;
    $$('.kb-item', host).forEach(el => {
      el.addEventListener('dragstart', e => { dragK = el.dataset.k; el.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragK); } catch (_) { /* bỏ qua */ } });
      el.addEventListener('dragend', () => { el.classList.remove('drag'); $$('.kb-lane.over', host).forEach(x => x.classList.remove('over')); });
      el.addEventListener('click', e => { if (e.target.closest('select,button,a,label')) return; cfg.open?.(find(el.dataset.k)); });
      el.addEventListener('keydown', e => { if (e.key === 'Enter') cfg.open?.(find(el.dataset.k)); });
      const sel = $('.kb-mv select', el); if (sel) sel.onchange = () => { const to = sel.value; sel.value = ''; move(find(el.dataset.k), to); };
    });
    $$('.kb-lane', host).forEach(l => {
      l.addEventListener('dragover', e => { if (!dragK) return; e.preventDefault(); l.classList.add('over'); });
      l.addEventListener('dragleave', e => { if (!l.contains(e.relatedTarget)) l.classList.remove('over'); });
      l.addEventListener('drop', e => { e.preventDefault(); l.classList.remove('over'); const k = dragK; dragK = null; move(find(k), l.dataset.col); });
    });
  };

  // Bản 9.1: thanh chip tên cột (có số đếm) cho điện thoại; bấm chip nhảy tới cột.
  // Mở trang trên điện thoại thì tự cuộn tới cột đầu tiên có thẻ, tránh cảm giác "không có đơn".
  D.boardChips = (nav, host) => {
    const board = $('.kb-board', host); if (!nav || !board) return;
    const lanes = $$('.kb-lane', board);
    nav.innerHTML = lanes.map(l => { const h = $('.kb-lane-h', l); const n = $('.kb-n', h).textContent;
      return `<button type="button" class="kb-chip ${n === '0' ? 'zero' : ''}" data-go="${esc(l.dataset.col)}" style="${esc(h.getAttribute('style') || '')}"><span class="kb-dot"></span>${esc($('b', h).textContent)}<span class="kb-cn">${esc(n)}</span></button>`; }).join('');
    const chips = $$('.kb-chip', nav);
    const go = (l, smooth) => board.scrollTo({ left: l.offsetLeft - board.offsetLeft, behavior: smooth ? 'smooth' : 'auto' });
    const mark = () => {
      const x = board.scrollLeft + 4;
      let i = 0; lanes.forEach((l, j) => { if (l.offsetLeft - board.offsetLeft <= x) i = j; });
      chips.forEach((c, j) => { const on = j === i; c.classList.toggle('on', on); c.setAttribute('aria-current', on ? 'true' : 'false'); });
      const c = chips[i]; if (c) nav.scrollTo({ left: c.offsetLeft - nav.offsetLeft - 12, behavior: 'auto' });
    };
    chips.forEach((c, j) => { c.onclick = () => go(lanes[j], true); });
    board.addEventListener('scroll', D.debounce(mark, 80), { passive: true });
    if (matchMedia('(max-width:700px)').matches) {
      const first = lanes.find(l => $('.kb-item', l));
      if (first) go(first, false);
    }
    mark();
  };

  const daysTxt = n => (n < 1 ? 'hôm nay' : `${num(n)} ngày`);
  const salesName = o => D.nameOf(D.salesOf(o));

  // ================= Chuyển giai đoạn đơn bán =================
  // Báo giá <-> Đàm phán: chỉ đổi giai đoạn; sang Đã chốt / Xuất kho / Đã giao: đổi trạng thái đơn như nút trên form
  const STATUS_OF = { don_ban: 'da_xac_nhan', xuat_kho: 'dang_giao', da_giao: 'hoan_tat', huy: 'huy' };
  D.moveOrderStage = async (o, to) => {
    const from = D.stageOf(o);
    if (from === to) return;
    if (to === 'cho_duyet') return D.toast('Đơn tự sang "Chờ duyệt giá" khi giá vượt chính sách', 'bad');
    if (to === 'thu_du') return D.toast('Đơn tự sang "Đã thu đủ" khi thu đủ tiền. Bấm Thu tiền trên đơn.', 'bad');
    if (['bao_gia', 'dam_phan'].includes(to)) {
      if (o.status !== 'moi') return D.toast('Đơn đã chốt, muốn quay lại báo giá thì Quản lý mở lại đơn', 'bad');
      if (await D.attempt(() => D.Store.setStage(o.id, to), `${o.code}: ${D.STAGES[to].label}`)) { await D.refresh(true); D.route(); }
      return;
    }
    if (to === 'huy') return D.lostSheet(o);
    const st = STATUS_OF[to];
    const flow = D.DOCS.order.flow, a = flow.indexOf(o.status), b = flow.indexOf(st);
    // Bản 1.1.81 (GY_1226_792): chỉ Quản lý chốt đơn từ báo giá, kể cả kéo thẻ Kanban
    if (o.status === 'moi' && !D.isMgr()) return D.toast('Chỉ Quản lý xác nhận đơn. Mở đơn rồi bấm Đề nghị ghi số.', 'bad');
    // Đi tuần tự như nút trên form (xác nhận rồi mới xuất kho...)
    if (b > a + 1 && o.status !== 'moi') return D.toast(`Chuyển lần lượt từng bước: ${D.DOCS.order.next[o.status]?.[1] || ''}`, 'bad');
    if (o.status === 'moi' && b > 1) return D.toast('Chốt đơn trước, rồi mới xuất kho', 'bad');
    if (to === 'don_ban' && D.vuongNo(o)) return D.toast('Khách vượt hạn nợ. Mở đơn, xử lý bước Công nợ, bảo lãnh trước.', 'bad');
    if (to === 'xuat_kho' && !(D.duocGiao(o) && (D.isMgr() || D.laKho()))) return D.toast('Kho xác nhận xuất ở phiếu kho', 'bad');
    if (to === 'da_giao' && o.status === 'dang_giao') return D.duocGiao(o) ? D.xongGiao(o) : D.toast(`${D.tenKho() || 'Kho'} hoàn thành giao hàng`, 'bad');
    if (to === 'don_ban' && o.approval_state === 'can_duyet' && !D.isMgr()) return D.toast('Đơn đang chờ Quản lý duyệt giá', 'bad');
    if (await D.attempt(() => D.Store.setDocStatus('order', o.id, st), `${o.code}: ${D.STAGES[to].label}`)) { await D.refresh(true); D.route(); }
  };

  // ================= Mất đơn: bắt buộc lý do =================
  D.lostSheet = (o, after) => D.sheet({
    title: `Huỷ / mất đơn ${o.code}`,
    sub: 'Chọn lý do để biết vì sao mất đơn. Hàng đã xuất (nếu có) tự hoàn kho.',
    body: `<div class="form-grid" style="grid-template-columns:1fr">
      <label class="field"><span>Lý do</span><select name="reason">${Object.entries(D.LOST).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label class="field"><span>Ghi chú (không bắt buộc)</span><textarea name="note" rows="2"></textarea></label></div>`,
    submit: 'Huỷ đơn',
    onSubmit: async form => {
      const ok = await D.attempt(async () => {
        await D.Store.setDocStatus('order', o.id, 'huy');
        await D.Store.setLostReason(o.id, form.reason.value);
        if (form.note.value.trim()) await D.Store.postMessage({ model: 'order', res_id: o.id, kind: 'note', body: `Mất đơn (${D.LOST[form.reason.value]}): ${form.note.value.trim()}` });
      }, `Đã huỷ ${o.code}`);
      if (ok) { await D.refresh(true); after ? after() : D.route(); }
      return ok;
    }
  });

  // ================= Cần hỗ trợ: tạo hoạt động cho người hỗ trợ, gắn cờ trên đơn =================
  D.helpSheet = (o, copy = {}) => {
    const mgrs = S.profiles.filter(p => p.active && p.id !== S.me.id);
    D.sheet({
      title: copy.title ? `${copy.title} ${o.code}` : `Cần hỗ trợ: ${o.code}`,
      sub: copy.sub || 'Báo đang vướng ở đâu. App tạo việc cho người hỗ trợ, đơn gắn cờ đỏ trên bảng giai đoạn cho tới khi xử lý xong.',
      body: `<div class="form-grid" style="grid-template-columns:1fr">
        <label class="field"><span>${copy.reason || 'Đang vướng'}</span><select name="reason">${Object.entries(D.HELP).map(([k, t]) => `<option value="${k}" ${k === copy.chon ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field"><span>${copy.to || 'Nhờ ai'}</span><select name="to">${mgrs.sort((a, b) => (b.role === 'quan_ly') - (a.role === 'quan_ly')).map(p => `<option value="${esc(p.id)}">${esc(p.full_name)}${p.role === 'quan_ly' ? ' (Quản lý)' : ''}</option>`).join('')}</select></label>
        <label class="field"><span>Mô tả ngắn</span><textarea name="note" rows="3" placeholder="${copy.mau || 'Khách xin giá 25% thay vì 20%, hẹn trả lời trước 5h chiều'}"></textarea></label></div>`,
      submit: copy.submit || 'Gửi yêu cầu',
      onSubmit: async form => {
        const ok = await D.attempt(() => D.Store.requestHelp(o.id, { reason: form.reason.value, to: form.to.value, note: form.note.value.trim() }), copy.submit ? 'Đã gửi đề xuất' : 'Đã gửi yêu cầu hỗ trợ');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      }
    });
  };
  D.resolveHelpSheet = o => D.sheet({
    title: 'Đã hỗ trợ xong?',
    sub: `${o.code} · vướng: ${D.HELP[o.help_reason] || o.help_reason}${o.help_note ? ' · ' + esc(o.help_note) : ''}`,
    body: '<label class="field"><span>Cách đã xử lý (không bắt buộc)</span><textarea name="note" rows="3"></textarea></label>',
    submit: 'Đánh dấu đã xong',
    onSubmit: async form => {
      const ok = await D.attempt(() => D.Store.resolveHelp(o.id, form.note.value.trim()), 'Đã gỡ cờ cần hỗ trợ');
      if (ok) { await D.refresh(true); D.route(); }
      return ok;
    }
  });
  D.approveSheet = (o, ok) => D.sheet({
    title: ok ? `Duyệt giá ${o.code}` : `Từ chối giá ${o.code}`,
    sub: esc(o.approval_note || ''),
    body: `<label class="field"><span>${ok ? 'Ghi chú cho nhân viên (không bắt buộc)' : 'Lý do / hướng sửa'}</span><textarea name="note" rows="3" ${ok ? '' : 'required'}></textarea></label>`,
    submit: ok ? 'Duyệt' : 'Từ chối',
    onSubmit: async form => {
      if (!ok && !form.note.value.trim()) { D.toast('Ghi lý do từ chối', 'bad'); return false; }
      const r = await D.attempt(() => D.Store.approvePrice(o.id, ok, form.note.value.trim()), ok ? 'Đã duyệt giá' : 'Đã từ chối');
      if (r) { await D.refresh(true); D.route(); }
      return r;
    }
  });

  // ================= Bảng giai đoạn đơn bán =================
  function pipeline(v) {
    D.nav = 'ban-hang/giai-doan';
    const mgr = D.isMgr();
    const st = D.filter('pipe', { who: mgr ? '' : S.me.id, q: '', days: '90' });
    const since = st.days === 'all' ? '' : D.ymd(new Date(Date.now() - Number(st.days) * 864e5));
    const shown = S.orders.filter(o => {
      const k = D.stageOf(o);
      if (st.who && D.salesOf(o) !== st.who) return false;
      if (st.q && !D.match([o.code, o.partner_name, salesName(o)].join(' '), st.q)) return false;
      // Giai đoạn đang mở luôn hiện; đơn đã xong / huỷ chỉ hiện trong khoảng ngày đã chọn
      if (['thu_du', 'huy'].includes(k)) return !since || o.order_date >= since;
      return true;
    });
    const open = shown.filter(o => !['thu_du', 'huy'].includes(D.stageOf(o)));
    const over = open.filter(D.isOverdue), help = open.filter(o => o.help_reason), wait = open.filter(o => o.approval_state === 'can_duyet');
    v.innerHTML = `<div class="pipe-tools pipe-tim">${D.searchBox('pq', 'Tìm mã đơn, khách, nhân viên', st.q)}</div>
      <div class="page-head"><div><h1>Giai đoạn đơn bán</h1><p class="sub">Kéo thẻ sang cột khác để chuyển giai đoạn. Mỗi thẻ ghi số ngày đã nằm ở giai đoạn hiện tại; quá hạn thì viền đỏ và app tự giao việc nhắc.</p></div>
        <div class="acts"><a class="btn primary" href="#/ban-hang/moi">Báo giá mới</a>${mgr ? '<button type="button" class="btn" id="sla">Hạn giai đoạn</button>' : ''}</div></div>
      <div class="pipe-kpi">
        <button type="button" class="pk" data-f="all"><b>${num(open.length)}</b><span>đơn đang mở · ${D.short(sum(open, 'total'))}</span></button>
        <button type="button" class="pk ${over.length ? 'bad' : ''}" data-f="over"><b>${num(over.length)}</b><span>quá hạn giai đoạn</span></button>
        <button type="button" class="pk ${help.length ? 'bad' : ''}" data-f="help"><b>${num(help.length)}</b><span>cần hỗ trợ</span></button>
        <button type="button" class="pk ${wait.length ? 'warn' : ''}" data-f="wait"><b>${num(wait.length)}</b><span>chờ duyệt giá</span></button>
      </div>
      <div class="pipe-tools">
        ${mgr ? `<select id="pwho" aria-label="Nhân viên bán hàng"><option value="">Tất cả nhân viên</option>${S.profiles.map(p => `<option value="${esc(p.id)}" ${st.who === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` : ''}
        <select id="pdays" aria-label="Đơn đã xong trong"><option value="30" ${st.days === '30' ? 'selected' : ''}>Đơn xong 30 ngày</option><option value="90" ${st.days === '90' ? 'selected' : ''}>Đơn xong 90 ngày</option><option value="all" ${st.days === 'all' ? 'selected' : ''}>Tất cả đơn xong</option></select>
        <a class="btn sm" href="#/ban-hang/diem-ket">Điểm kẹt</a>
      </div>
      <nav class="kb-chips" id="kbchips" aria-label="Các cột giai đoạn"></nav>
      <div id="board"></div>`;
    const fk = st.flt || 'all';
    const items = shown.filter(o => fk === 'over' ? D.isOverdue(o) : fk === 'help' ? !!o.help_reason : fk === 'wait' ? o.approval_state === 'can_duyet' : true);
    $$('.pk', v).forEach(b => { b.classList.toggle('on', b.dataset.f === fk); b.onclick = () => { st.flt = b.dataset.f === fk ? 'all' : b.dataset.f; pipeline(v); }; });
    const cols = [...D.STAGE_ORDER, 'huy'].map(k => ({ k, label: D.STAGES[k].label, c: D.STAGES[k].c, noDrop: ['cho_duyet', 'thu_du'].includes(k),
      sub: l => `${D.short(sum(l, 'total'))}${D.slaDays(k) && !['thu_du', 'huy'].includes(k) ? ` · hạn ${D.slaDays(k)} ngày` : ''}` }));
    D.board($('#board', v), {
      cols, items, key: o => o.id, colOf: D.stageOf,
      canDrag: o => D.canEditDoc(D.DOCS.order, o) && !['thu_du', 'huy'].includes(D.stageOf(o)),
      canMove: (o, to) => (D.canEditDoc(D.DOCS.order, o) ? true : 'Đơn của người khác hoặc đã đóng, bạn chỉ xem'),
      onMove: (o, to) => D.moveOrderStage(o, to),
      open: o => D.go('ban-hang/' + o.id),
      card: o => {
        const k = D.stageOf(o), d = D.stageDays(o), late = D.isOverdue(o);
        return `<div class="kc ${late ? 'late' : ''}">
          <div class="kc-h"><b>${esc(o.code)}</b><span class="kc-amt">${money(o.total)}</span></div>
          <div class="kc-p">${esc(o.partner_name)}</div>
          <div class="kc-f"><span class="avatar xs" title="${esc(salesName(o))}">${esc(D.initials(salesName(o)))}</span><span class="small">${esc(String(salesName(o) || 'Chưa giao').split(' ').slice(-2).join(' '))}</span>
            ${['thu_du', 'huy'].includes(k) ? `<span class="small">${fmtDate(o.order_date)}</span>` : `<span class="kc-days ${late ? 'bad' : ''}" title="Vào giai đoạn ${D.fmtDT(D.stageSince(o))}">${daysTxt(d)}${late ? ' · quá hạn' : ''}</span>`}
            ${o.help_reason ? `<span class="kc-flag" title="${esc(D.HELP[o.help_reason] || '')}">Cần hỗ trợ</span>` : ''}
            ${o.approval_state === 'tu_choi' && o.status === 'moi' ? '<span class="kc-flag warn">Giá bị từ chối</span>' : ''}
            ${k === 'huy' && o.lost_reason ? `<span class="small">${esc(D.LOST[o.lost_reason] || '')}</span>` : ''}</div></div>`;
      }
    });
    D.boardChips($('#kbchips', v), $('#board', v));
    const pq = $('#pq', v); pq.oninput = D.debounce(() => { st.q = pq.value; const pos = pq.selectionStart; pipeline(v); const n = $('#pq', v); n.focus(); n.setSelectionRange(pos, pos); }, 250);
    const pw = $('#pwho', v); if (pw) pw.onchange = () => { st.who = pw.value; pipeline(v); };
    $('#pdays', v).onchange = e => { st.days = e.target.value; pipeline(v); };
    const sb = $('#sla', v); if (sb) sb.onclick = slaSheet;
  }

  function slaSheet() {
    const cur = k => D.slaDays(k);
    const ks = ['bao_gia', 'dam_phan', 'cho_duyet', 'don_ban', 'xuat_kho', 'da_giao'];
    D.sheet({
      title: 'Hạn của từng giai đoạn',
      sub: 'Số ngày tối đa một đơn được nằm ở mỗi giai đoạn. Quá hạn: thẻ viền đỏ. Để 0 là không đặt hạn.',
      body: `<div class="form-grid">${ks.map(k => `<label class="field"><span>${D.STAGES[k].label}</span><input name="${k}" inputmode="numeric" value="${cur(k)}"></label>`).join('')}</div>`,
      onSubmit: async form => {
        const v = {}; for (const k of ks) { const n = Number(form[k].value); if (!(n >= 0 && n <= 365)) { D.toast('Số ngày từ 0 đến 365', 'bad'); return false; } v[k] = Math.round(n); }
        const ok = await D.attempt(() => D.Store.saveSetting('stage_sla', v), 'Đã lưu hạn giai đoạn');
        if (ok) { await D.refresh(true); D.route(); }
        return ok;
      }
    });
  }

  // ================= Điểm kẹt: thời gian từng giai đoạn, quá hạn, cần hỗ trợ, lý do mất đơn =================
  function stuck(v) {
    D.nav = 'ban-hang/diem-ket';
    const mgr = D.isMgr();
    const st = D.filter('stuck', { p: '90', kenh: '' });
    // Bản 1.1.82 (GY_1226_768, 769): đại lý, cửa hàng đi luồng ngắn hơn dự án
    const dung = o => !st.kenh || D.custSeg?.(S.customers.find(c => c.id === o.partner_id)) === st.kenh;
    const { from, to } = D.chart.periodRange(st.p);
    const inP = d => d >= from && d <= to;
    const mine = o => (mgr || D.salesOf(o) === S.me.id) && dung(o);
    const os = S.orders.filter(o => mine(o) && inP(o.order_date));
    // Thời gian trung bình (ngày) mỗi giai đoạn, chỉ tính lần đã rời giai đoạn
    const agg = {}, per = {};
    const NHOM = st.kenh === 'dai_ly'
      ? [['dat', 'Nhận đơn, chờ chốt', ['bao_gia', 'dam_phan', 'cho_duyet']], ['giao', 'Đã chốt, chờ giao', ['don_ban', 'xuat_kho']], ['thu', 'Đã giao, chờ thu tiền', ['da_giao']]]
      : ['bao_gia', 'dam_phan', 'cho_duyet', 'don_ban', 'xuat_kho', 'da_giao'].map(k => [k, D.STAGES[k].label, [k]]);
    const nhomCua = k => NHOM.find(x => x[2].includes(k))?.[0];
    const slaCua = k => NHOM.find(x => x[0] === k)[2].reduce((s, x) => s + (D.slaDays(x) || 0), 0);
    const tenCua = k => NHOM.find(x => x[0] === k)[1];
    os.forEach(o => { const cong = {}; D.stageTimeline(o).forEach(t => {
      if (!t.to || ['huy', 'thu_du'].includes(t.stage)) return;
      const g = nhomCua(t.stage); if (!g) return;
      (cong[g] ||= []).push(t.days);
    });
      // Gộp các bước cùng nhóm của một đơn thành một số ngày
      Object.entries(cong).forEach(([g, l]) => { const d = l.reduce((s, x) => s + x, 0); (agg[g] ||= []).push(d); const who = D.salesOf(o); ((per[who] ||= {})[g] ||= []).push(d); });
    });
    const avg = a => (a && a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
    const d1 = x => (Math.round(x * 10) / 10).toString().replace('.', ',');
    const open = S.orders.filter(o => mine(o) && !['thu_du', 'huy'].includes(D.stageOf(o)));
    const late = open.filter(D.isOverdue).sort((a, b) => D.stageDays(b) - D.stageDays(a));
    const helps = S.orders.filter(o => mine(o) && o.help_reason);
    const lost = os.filter(o => o.status === 'huy');
    const lostBy = {}; lost.forEach(o => { const k = o.lost_reason || 'chua_ghi'; (lostBy[k] ||= []).push(o); });
    const ks = NHOM.map(x => x[0]);
    const pLabel = (D.PERIODS.find(([k]) => k === st.p) || D.PERIODS[0])[1];
    const kLabel = ({ '': 'Tất cả khách', dai_ly: 'Đại lý, cửa hàng', du_an: 'Dự án' })[st.kenh] || 'Tất cả khách';
    v.innerHTML = `<div class="page-head kx-head"><div><h1>Điểm kẹt bán hàng</h1><p class="sub">${esc(pLabel)} · ${esc(kLabel)} · ${fmtDate(from)} đến ${fmtDate(to)}${mgr ? '' : ' của bạn'}</p></div>
        <button type="button" class="btn lg-pheu kx-pheu" data-kx-loc aria-label="Lọc mốc thời gian và kênh"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6 7.5V19l-4-2v-4.5z"/></svg></button></div>
      <details class="kx-luong-wrap" open><summary class="kx-luong-h"><span>Quy trình ${st.kenh === 'dai_ly' ? 'đại lý' : 'bán hàng'} (${NHOM.length} bước)</span>${D.tic('chev', 'chev')}</summary>
        <div class="kx-luong">${NHOM.map(x => `<span>${x[1]}</span>`).join('<i>›</i>')}</div></details>
      <div class="grid g2">
        <div class="card"><div class="card-head"><h2>Số ngày trung bình mỗi giai đoạn</h2><span class="small">so với hạn</span></div>
          ${D.chart.hbars(ks.filter(k => agg[k]).map(k => { const a = avg(agg[k]), s = slaCua(k); return { name: tenCua(k), value: a, sub: `${agg[k].length} lượt${s ? ` · hạn ${s} ngày` : ''}`, color: s && a > s ? 'var(--bad)' : D.STAGES[NHOM.find(x => x[0] === k)[2][0]].c }; }), { fmt: x => d1(x) + ' ngày', empty: 'Chưa có đơn chuyển giai đoạn trong kỳ' })}</div>
        <div class="card"><div class="card-head"><h2>Lý do mất đơn</h2><span class="small">${num(lost.length)} đơn huỷ · ${D.short(sum(lost, 'total'))}</span></div>
          ${D.chart.hbars(Object.entries(lostBy).map(([k, l]) => ({ name: D.LOST[k] || 'Chưa ghi lý do', value: l.length, sub: D.short(sum(l, 'total')), color: 'var(--series-2)' })).sort((a, b) => b.value - a.value), { fmt: n => num(n) + ' đơn', empty: 'Không mất đơn nào trong kỳ' })}</div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-head"><h2>Đang quá hạn</h2><a class="small" href="#/ban-hang/giai-doan">Bảng giai đoạn</a></div>
          ${late.length ? `<div class="list">${late.slice(0, 15).map(o => `<a class="item" href="#/ban-hang/${o.id}"><span class="main"><b>${esc(o.code)} · ${esc(o.partner_name)}</b><span>${D.STAGES[D.stageOf(o)].label} · ${esc(salesName(o))}</span></span><span class="side"><b class="owe">${num(D.stageDays(o))} ngày</b><small>hạn ${D.slaDays(D.stageOf(o))} ngày</small></span></a>`).join('')}</div>` : D.empty('Không có đơn quá hạn')}</div>
        <div class="card"><div class="card-head"><h2>Đang cần hỗ trợ</h2><span class="small">${num(helps.length)} đơn</span></div>
          ${helps.length ? `<div class="list">${helps.map(o => `<a class="item" href="#/ban-hang/${o.id}"><span class="main"><b>${esc(o.code)} · ${esc(D.HELP[o.help_reason] || '')}</b><span>${esc(o.help_note || '')} · nhờ ${esc(D.nameOf(o.help_to))}</span></span><span class="side"><small>${D.fmtDT(o.help_at)}</small></span></a>`).join('')}</div>` : D.empty('Không ai đang cần hỗ trợ')}</div>
      </div>
      ${mgr ? `<div class="card mt16"><div class="card-head"><h2>Theo nhân viên bán hàng</h2><span class="small">số ngày trung bình mỗi giai đoạn</span></div>
        <div class="sp-wrap"><table class="lines sp-tbl kx-nv-tbl"><thead><tr><th>Nhân viên</th>${ks.map(k => `<th class="r">${tenCua(k)}</th>`).join('')}<th class="r">Đang quá hạn</th><th class="r">Cần hỗ trợ</th></tr></thead>
        <tbody>${Object.keys({ ...per, ...Object.fromEntries(open.map(o => [D.salesOf(o), 1])) }).map(id => `<tr><td><b>${esc(D.nameOf(id) || 'Không rõ')}</b></td>${ks.map(k => { const a = per[id]?.[k]; const x = avg(a), s = slaCua(k); return `<td class="r ${a && s && x > s ? 'owe' : ''}">${a ? d1(x) : '<span class="muted">-</span>'}</td>`; }).join('')}<td class="r">${num(late.filter(o => D.salesOf(o) === id).length)}</td><td class="r">${num(helps.filter(o => D.salesOf(o) === id).length)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
    $('[data-kx-loc]', v).onclick = () => D.sheet({
      title: 'Bộ lọc điểm kẹt', submit: 'Xem',
      body: `<div class="form-grid">
        <label class="field wide"><span>Khoảng thời gian</span><select name="p">${D.PERIODS.map(([k, x]) => `<option value="${k}" ${st.p === k ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="field wide"><span>Kênh khách</span><select name="kenh">${[['', 'Tất cả khách'], ['dai_ly', 'Đại lý, cửa hàng'], ['du_an', 'Dự án']].map(([k, t]) => `<option value="${k}" ${st.kenh === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      </div>`,
      onSubmit: f => { st.p = f.p.value; st.kenh = f.kenh.value; stuck(v); return true; }
    });
  }

  // ================= Vòng đời khách: bảng Kanban theo trạng thái =================
  // Vòng đời tự động: bảng giải thích vì sao khách đang ở trạng thái này (không cho đổi tay)
  D.lifeSheet = c => {
    const k = D.lifecycleOf(c), s = D.custStats(c);
    const rule = {
      tiem_nang: 'Chưa có đơn bán nào được chốt',
      mat: 'Lần mua gần nhất cách đây trên 90 ngày',
      ngu_dong: 'Lần mua gần nhất cách đây trên 60 ngày',
      moi: 'Đơn đầu tiên trong 30 ngày gần đây',
      nguy_co: 'Lần mua gần nhất cách đây trên 45 ngày',
      dang_mua: 'Các trường hợp còn lại: đang mua đều theo chu kỳ'
    };
    const order = ['tiem_nang', 'mat', 'ngu_dong', 'moi', 'nguy_co', 'dang_mua'];
    D.sheet({
      title: `Vòng đời: ${c.name}`,
      sub: 'App tự tính từ lịch sử mua, cập nhật mỗi lần mở app. Không đổi tay được: muốn khách lên "Đang mua" thì chốt đơn mới.',
      body: `<div class="life-facts"><div><span class="small">Số đơn</span><b>${D.num(s.n)}</b></div><div><span class="small">Mua gần nhất</span><b>${s.last ? D.num(s.since) + ' ngày trước' : '-'}</b></div><div><span class="small">Chu kỳ mua</span><b>${s.cycle ? D.num(s.cycle) + ' ngày' : '-'}</b></div></div>
        <ol class="life-rules">${order.map(x => `<li class="${x === k ? 'on' : ''}" style="--c:${D.LIFE[x].c}"><b>${D.LIFE[x].label}</b><span class="small">${rule[x]}</span></li>`).join('')}</ol>
        <p class="small muted">Xét theo thứ tự từ trên xuống, gặp điều kiện đúng đầu tiên thì dừng. Khách chuyển sang "Có nguy cơ" hoặc "Ngủ đông" thì app tự giao việc gọi chăm sóc cho nhân viên bán.</p>`
    });
  };
  function lifeBoard(v) {
    D.nav = 'khach-hang/vong-doi';
    const mgr = D.isMgr();
    const mine = c => mgr || S.orders.some(o => o.partner_id === c.id && D.salesOf(o) === S.me.id);
    const cs = S.customers.filter(mine);
    v.innerHTML = `<div class="page-head"><div><h1>Vòng đời mua hàng</h1><p class="sub">App tự xếp khách theo số ngày từ lần mua gần nhất, không kéo đổi tay được. Khách chuyển sang "Có nguy cơ" hoặc "Ngủ đông" thì app tự giao việc gọi chăm sóc.</p></div>
      <div class="acts"><a class="btn" href="#/khach-hang">Danh sách khách</a></div></div><div id="board"></div>`;
    D.board($('#board', v), {
      cols: Object.entries(D.LIFE).map(([k, x]) => ({ k, label: x.label, c: x.c, sub: l => x.d })),
      items: cs, key: c => c.id, colOf: D.lifecycleOf,
      canDrag: () => false, onMove: null,
      open: c => D.go('khach-hang/' + c.id),
      card: c => {
        const s = D.custStats(c), b = D.calc.ledger('customer')[c.id]?.balance || 0, st = D.lifecycleOf(c);
        // Bản 9.1: khách cần chăm sóc (nguy cơ, ngủ đông, mất) có viền màu trạng thái và số ngày tô màu để thấy ngay
        const hot = ['nguy_co', 'ngu_dong', 'mat'].includes(st);
        return `<div class="kc${hot ? ' kc-hot kc-' + st : ''}" style="--lc:${D.LIFE[st].c}"><div class="kc-h"><b>${esc(c.name)}</b></div>
          <div class="kc-p">${esc(c.province || c.phone || '')}</div>
          <div class="kc-f"><span class="small">${s.n ? `${num(s.n)} đơn · ${D.short(s.revenue)}` : 'Chưa mua'}</span>${s.last ? `<span class="small kc-since">mua ${num(s.since)} ngày trước</span>` : ''}${b > 0 ? `<span class="kc-flag">nợ ${D.short(b)}</span>` : ''}</div></div>`;
      }
    });
  }

  // ================= Tự động: cập nhật vòng đời khách =================
  // Chạy sau khi tải dữ liệu (tối đa 30 phút 1 lần mỗi máy). Chỉ xử lý khách của mình, Quản lý xử lý tất cả.
  let lastSweep = 0;
  D.autoSweep = async (force) => {
    if (!S.me || D.Store.trial || (!force && Date.now() - lastSweep < 30 * 60000)) return;
    lastSweep = Date.now();
    const mgr = D.isMgr();
    let changed = false;
    try {
      // Từ 1.1.1 app không tự giao việc nữa (quá hạn giai đoạn, chăm sóc khách, quá hạn bảo hành): mọi người tự tạo việc. Đơn quá hạn vẫn viền đỏ trên bảng.
      for (const c of S.customers) {
        const calc = D.lifecycleCalc(c);
        if (c.lifecycle === calc && !c.lifecycle_manual) continue;
        const last = S.orders.filter(o => o.partner_id === c.id && o.status !== 'huy').sort((a, b) => b.order_date.localeCompare(a.order_date))[0];
        const owner = c.salesperson_id || (last ? D.salesOf(last) : null);
        if (!(mgr || owner === S.me.id)) continue;
        const first = !c.lifecycle;
        await D.Store.setLifecycle(c.id, calc, false, first ? 'Tính lần đầu' : 'Tự cập nhật');
        changed = true;
      }
    } catch (e) { console.warn('autoSweep', e); }
    if (changed) { await D.loadAll(); D.systray?.(); }
  };

  D.routes['ban-hang-giai-doan'] = pipeline;
  D.pipelinePage = pipeline;
  D.stuckPage = stuck;
  D.lifeBoardPage = lifeBoard;
})();
