// Bản 1.1.4: Chế độ dùng thử. Bật trên từng máy (localStorage leandms-trial), máy chủ lo đánh dấu, chặn, ẩn
// (supabase/17-che-do-dung-thu.sql). File này chỉ lo giao diện: dải cảnh báo, bật / tắt, xoá dữ liệu thử.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, esc, num } = D;
  const on = () => D.Store?.mode === 'supabase' && !!D.Store.trial;
  D.inTrial = on;
  // Bản 1.1.5: Quản lý bật dùng thử cho 1 người (app_settings.trial_force = [id...]), áp trên mọi máy người đó đăng nhập.
  // Máy được bật theo cách này ghi dấu leandms-trial-by = 'ql' để khi Quản lý bỏ chọn thì tự tắt (giữ dữ liệu thử).
  const BY_K = 'leandms-trial-by';
  const forcedIds = () => (Array.isArray(D.S?.settings?.trial_force) ? D.S.settings.trial_force.map(String) : []);
  const forced = () => D.Store?.mode === 'supabase' && !!D.S?.me && forcedIds().includes(String(D.S.me.id));
  D.trialForced = forced;
  D.trialForcedIds = forcedIds;

  // Dải trên cùng khi đang dùng thử
  D.trialBand = () => (on() ? `<div class="trial-band" role="status"><div>
      <span class="trial-dot" aria-hidden="true"></span><b>Đang dùng thử</b>
      <span class="long">Mọi thứ bạn tạo được đánh dấu "Thử", không vào báo cáo và bị ẩn khi tắt. Dữ liệu thật chỉ xem, không sửa được.</span>
      ${forced() ? '<span class="small">Quản lý bật cho bạn</span>' : '<button type="button" class="btn sm" data-trial-off>Tắt dùng thử</button>'}</div></div>` : '');

  // Cảnh báo trên form bản ghi thật
  D.trialRealNote = (rec, what = 'chứng từ') => (on() && rec && !rec.is_trial
    ? `<div class="trial-note" role="note"><b>Dữ liệu thật, chỉ xem.</b> Đang dùng thử nên không sửa, chuyển trạng thái hay xoá được ${esc(what)} này. Tắt dùng thử để làm trên dữ liệu thật.</div>` : '');

  async function turnOn() {
    const ok = await D.confirm('Bật chế độ dùng thử?',
      'Bạn vẫn xem được đơn, khách, tồn kho thật. Mọi thứ tạo ra khi dùng thử (đơn, phiếu thu, phiếu kho, khách...) được đánh dấu "Thử", không vào báo cáo, không gửi Telegram, và bị ẩn khi tắt. Không sửa, xoá được dữ liệu thật. Chỉ bật trên máy này.',
      'Bật dùng thử', false);
    if (!ok) return;
    // Máy chủ chưa chạy supabase/17-che-do-dung-thu.sql thì header bị bỏ qua, thao tác sẽ ghi thẳng vào dữ liệu thật: không cho bật
    try { await D.Store.trialStats(); } catch (_) { D.toast('Máy chủ chưa cài chế độ dùng thử. Báo Quản lý chạy SQL 17 rồi thử lại.', 'bad'); return; }
    D.Store.setTrial(true);
    location.reload();
  }

  async function turnOff() {
    if (forced()) { D.toast('Quản lý đang bật dùng thử cho tài khoản của bạn. Nhờ Quản lý tắt trong Thành viên.', 'bad'); return; }
    let st = { mine: 0, all: 0 };
    try { st = await D.Store.trialStats(); } catch (e) { D.toast(e.message, 'bad'); }
    const mine = Number(st.mine) || 0, all = Number(st.all) || 0, mgr = D.isMgr();
    D.sheet({
      title: 'Tắt chế độ dùng thử',
      sub: mine ? `Bạn có ${num(mine)} dòng dữ liệu dùng thử. Khi tắt, dữ liệu này bị ẩn và không vào báo cáo.` : 'Bạn không có dữ liệu dùng thử nào.',
      body: `<div class="trial-opts" role="radiogroup" aria-label="Dữ liệu dùng thử">
          <label class="trial-opt"><input type="radio" name="keep" value="xoa" ${mine ? 'checked' : ''} ${mine ? '' : 'disabled'}> Xoá dữ liệu dùng thử của tôi</label>
          <label class="trial-opt"><input type="radio" name="keep" value="giu" ${mine ? '' : 'checked'}> Giữ lại, lần sau bật dùng thử vẫn thấy</label>
          ${mgr && all > mine ? `<label class="trial-opt"><input type="radio" name="keep" value="xoa_het"> Xoá dữ liệu dùng thử của mọi người (${num(all)} dòng)</label>` : ''}
        </div>`,
      submit: 'Tắt dùng thử',
      onSubmit: async form => {
        const v = form.keep.value;
        if (v === 'xoa' || v === 'xoa_het') {
          let r;
          try { r = await D.Store.clearTrial(v === 'xoa_het'); } catch (e) { D.toast(e.message, 'bad'); return false; }
          if (Number(r.left)) { D.toast(`Còn ${num(r.left)} dòng chưa xoá được: ${r.error || ''}`, 'bad'); return false; }
          D.toast(`Đã xoá ${num(r.deleted)} dòng dùng thử`, 'good');
        }
        D.Store.setTrial(false);
        setTimeout(() => location.reload(), 400);
        return true;
      }
    });
  }
  D.trialToggle = () => (on() ? turnOff() : turnOn());

  // Thẻ trong trang Tài khoản
  D.trialCard = () => (D.Store?.mode !== 'supabase' ? '' : `<div class="card trial-card${on() ? ' is-on' : ''}"><h2>Chế độ dùng thử</h2>
      <p class="muted" style="margin-top:0">${on()
        ? 'Đang bật trên máy này. Dữ liệu bạn tạo được đánh dấu "Thử", không vào báo cáo. Dữ liệu thật chỉ xem.'
        : 'Tập dùng app trên dữ liệu thật mà không sợ làm sai: thấy đơn, khách, tồn kho thật nhưng chỉ xem; đơn, phiếu tạo ra được đánh dấu "Thử", tắt là ẩn, xoá được.'}</p>
      ${forced() ? '<p class="small" style="margin:0">Quản lý đang bật dùng thử cho tài khoản này, trên mọi máy bạn đăng nhập.</p>' : `<div class="actbar"><button type="button" class="btn ${on() ? '' : 'tint'}" data-trial-toggle>${on() ? 'Tắt dùng thử' : 'Bật dùng thử'}</button></div>`}</div>`);

  document.addEventListener('click', e => {
    if (e.target.closest('[data-trial-off]')) turnOff();
    else if (e.target.closest('[data-trial-toggle]')) D.trialToggle();
  });
  let checked = false;
  let autoTried = false;
  const byMgr = () => { try { return localStorage.getItem(BY_K) === 'ql'; } catch (_) { return false; } };
  const setBy = v => { try { if (v) localStorage.setItem(BY_K, 'ql'); else localStorage.removeItem(BY_K); } catch (_) { /* bỏ qua */ } };
  const mark = () => {
    // Quản lý bật cho mình mà máy này chưa bật: bật (chỉ khi máy chủ đã có chế độ dùng thử) rồi tải lại
    if (!autoTried && forced() && !on()) {
      autoTried = true;
      D.Store.trialStats().then(() => { D.Store.setTrial(true); setBy(true); location.reload(); }).catch(() => { /* máy chủ chưa chạy SQL 17: giữ nguyên */ });
    } else if (!autoTried && on() && !forced() && byMgr() && D.S?.me) {
      // Quản lý đã bỏ chọn: tắt, dữ liệu thử giữ lại (ẩn)
      autoTried = true; D.Store.setTrial(false); setBy(false); location.reload(); return;
    }
    document.body.classList.toggle('trial-on', on());
    // Đang bật mà máy chủ không nhận chế độ dùng thử: tắt ngay, tránh ghi nhầm vào dữ liệu thật
    if (on() && !checked) {
      checked = true;
      D.Store.trialStats().catch(() => { D.Store.setTrial(false); alert('Máy chủ chưa hỗ trợ chế độ dùng thử nên app đã tắt chế độ này. Không có gì được ghi.'); location.reload(); });
    }
  };
  D.trialMark = mark;
})();
