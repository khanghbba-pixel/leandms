// LeanDMS: khởi động, đăng nhập, khung menu, điều hướng
(() => {
  'use strict';
  // Chữ bị cắt bằng dấu "..." (text-overflow: ellipsis): rê chuột vào thì hiện đủ nội dung
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('td, span, b, div, a, li');
    if (!el || el.title || el.dataset.tipOff) return;
    const cs = getComputedStyle(el);
    const cut = (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1);
    if (cut) el.title = el.textContent.trim().replace(/\s+/g, ' ');
  }, { passive: true });
  const D = window.DMS;
  const { $, $$, esc, S } = D;
  const C = D.C, APP = D.APP;

  // Menu theo phân hệ (giống các app trong Odoo)
  const MENU = () => [
    ...(D.isMgr() ? [{ k: 'tong-quan', t: 'Tổng quan', i: 'chart' }] : []),
    { k: 'ban', t: 'Bán hàng', i: 'order', ch: D.SUB.ban },
    { k: 'mua', t: 'Mua hàng', i: 'cart', ch: D.SUB.mua },
    { k: 'kho', t: 'Kho vận', i: 'box', ch: D.SUB.kho },
    { k: 'no', t: 'Công nợ', i: 'wallet', ch: D.SUB.no },
    ...(D.isMgr() ? [{ k: 'tc', t: 'Tài chính', i: 'coins', ch: D.SUB.tc }] : [])
  ];
  const groupOf = page => {
    if (page === 'don-hang') page = 'ban-hang';
    const m = MENU().find(g => g.k === page || (g.ch || []).some(([h]) => h.split('/')[0] === page));
    return m?.k;
  };

  async function boot() {
    try { D.Store = window.Store.create(); }
    catch (e) { $('#app').innerHTML = `<div class="card fatal"><h2>Không khởi động được</h2><p>${esc(e.message)}</p></div>`; return; }
    D.Store.onAuth(ev => {
      if (ev === 'PASSWORD_RECOVERY') viewSetPassword('recovery');
      if (ev === 'SIGNED_OUT') { D.wipe(); idle.stop(); viewLogin(idle.msg || ''); idle.msg = ''; }
    });
    let u = null;
    try { u = await D.Store.user(); if (u && await leaveRevokedSession()) return; } catch (_) { u = null; }
    if (u && (D.Store.pendingAuthType === 'recovery' || D.Store.pendingAuthType === 'invite')) return viewSetPassword(D.Store.pendingAuthType);
    if (u) return enter();
    viewLogin();
  }

  async function enter() {
    // Tải dữ liệu song song với việc đọc hồ sơ người dùng (bớt một nhịp chờ khi mở app); tài khoản bị khoá thì RLS trả rỗng và kết quả bị bỏ
    const pre = D.Store.loadAll(); pre.catch(() => {});
    try { S.me = await D.Store.me(); } catch (e) { S.me = null; }
    if (!S.me || !S.me.active) {
      await D.Store.signOut().catch(() => {});
      return viewLogin('Tài khoản chưa được cấp quyền hoặc đã bị khoá. Liên hệ Quản lý.');
    }
    // Mật khẩu tạm do Quản lý cấp: bắt đổi trước khi vào
    if (S.me.must_change_password) return viewSetPassword('force');
    if (!(await D.attempt(() => D.loadAll(pre)))) return;
    idle.start();
    shell();
    if (!S.routed) { window.addEventListener('hashchange', route); S.routed = true; }
    // Chỉ dọn token đăng nhập Supabase (#access_token=...&type=recovery|invite|signup...), không xoá đường dẫn app có ?type= (vd kho/phieu/moi?type=nhap)
    if (/access_token=|[#&]type=(recovery|invite|signup|magiclink|email_change)\b/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    route();
    // Tự nhắc quá hạn giai đoạn, cập nhật vòng đời khách (chạy nền, không chặn mở app)
    setTimeout(() => D.autoSweep?.(), 1500);
  }

  // ---------- Đăng nhập ----------
  function viewLogin(msg = '') {
    $('#modal').innerHTML = '';
    const demo = D.Store.mode === 'demo';
    const users = demo ? D.Store.demoUsers() : [];
    $('#app').innerHTML = `<div class="auth"><div class="card">
      <div class="logo-wrap">${D.logo(64)}</div>
      <h1>${esc(APP)}</h1>
      <p class="sub">${esc(C.appSubtitle || 'Quản lý bán hàng')}${demo ? ' · bản chạy thử' : ''}</p>
      <form id="login" novalidate>
        <label class="field"><span>Tên đăng nhập</span><input name="email" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="vd khanghb" required></label>
        ${D.pwField('password', 'Mật khẩu', { current: true })}
        <label class="check remember"><input type="checkbox" name="remember" ${rememberOn() ? 'checked' : ''}> Ghi nhớ đăng nhập trên máy này</label>
        <div class="err" role="alert">${esc(msg)}</div>
        <button class="btn primary block" type="submit">Đăng nhập</button>
        <div class="alt"><button type="button" class="linkbtn" id="forgot">Quên mật khẩu?</button><span class="muted">Chưa có tài khoản? Nhờ Quản lý thêm.</span></div>
      </form>
      <p class="sub" style="margin-top:16px"><a href="landing/">Xem sản phẩm Yamasu và chính sách tuyển Sales</a></p>
      ${demo ? `<div class="demo-users"><p>Chạy thử: bấm để vào nhanh với vai trò</p>${users.map(u => `
        <button type="button" data-email="${esc(u.email)}"><span class="avatar">${esc(D.initials(u.full_name))}</span><span><b>${esc(u.full_name)}</b><span>${D.ROLE[u.role]} · ${esc(u.email)}</span></span></button>`).join('')}</div>` : ''}
    </div></div>`;
    document.dispatchEvent(new Event('leandms:account'));
    const f = $('#login'), err = $('.err', f);
    D.pwBind(f);
    const doLogin = async (email, password) => {
      err.textContent = '';
      const wait = throttle.wait();
      if (wait) { err.textContent = `Nhập sai nhiều lần. Thử lại sau ${wait} giây.`; return; }
      const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Đang đăng nhập...';
      try { await D.Store.signIn(email, password, f.remember.checked); throttle.ok(); await enter(); }
      catch (e) { const m = D.Store.viErr(e); if (/Sai email/.test(m)) throttle.fail(); err.textContent = m + (throttle.wait() ? ` Tạm khoá ${throttle.wait()} giây.` : ''); }
      finally { b.disabled = false; b.textContent = 'Đăng nhập'; }
    };
    f.onsubmit = e => {
      e.preventDefault();
      const email = D.loginEmail(f.email.value), pw = f.password.value;
      if (!email || !pw) { err.textContent = 'Nhập tên đăng nhập và mật khẩu'; return; }
      doLogin(email, pw);
    };
    $$('.demo-users button').forEach(b => { b.onclick = () => doLogin(b.dataset.email, 'demo'); });
    $('#forgot').onclick = () => D.sheet({
      title: 'Quên mật khẩu',
      sub: demo ? 'Bản chạy thử không gửi email.' : 'Hệ thống gửi đường dẫn đặt lại mật khẩu vào email. Nếu không nhận được sau vài phút, nhờ Quản lý đặt lại mật khẩu trong mục Thành viên.',
      body: `<label class="field"><span>Email</span><input name="email" type="email" value="${esc(f.email.value)}" required></label>`,
      submit: 'Gửi email',
      onSubmit: async form => {
        const em = form.email.value.trim();
        if (!em) { D.toast('Nhập email', 'bad'); return false; }
        if (!em.includes('@') || em.endsWith('@' + D.LOGIN_DOMAIN)) { D.toast('Tài khoản đăng nhập bằng tên không nhận được email. Nhờ Quản lý đặt lại mật khẩu trong mục Thành viên.', 'bad'); return false; }
        return D.attempt(() => D.Store.sendReset(em), 'Đã gửi, kiểm tra hộp thư (cả mục Spam)');
      }
    });
  }

  function viewSetPassword(type) {
    $('#app').innerHTML = `<div class="auth"><div class="card">
      <div class="logo-wrap">${D.logo(64)}</div>
      <h1>${type === 'invite' ? 'Tạo mật khẩu' : type === 'force' ? 'Đổi mật khẩu tạm' : 'Đặt mật khẩu mới'}</h1>
      <p class="sub">${type === 'force' ? 'Bạn đang dùng mật khẩu tạm do Quản lý cấp. Đặt mật khẩu của riêng bạn để tiếp tục.' : 'Đặt mật khẩu chỉ mình bạn biết.'}</p>
      <form id="setpw" novalidate>
        ${D.pwField('p1', 'Mật khẩu mới', { meter: true })}
        ${D.pwField('p2', 'Nhập lại')}
        <div class="err" role="alert"></div>
        <button class="btn primary block" type="submit">Lưu mật khẩu</button>
        ${type === 'force' ? '<div class="alt"><button type="button" class="linkbtn" id="spout">Đăng xuất</button></div>' : ''}
      </form></div></div>`;
    const f = $('#setpw');
    const ctx = { email: S.me?.email || '' };
    D.pwBind(f, ctx);
    const so = $('#spout'); if (so) so.onclick = () => D.signOut();
    f.onsubmit = async e => {
      e.preventDefault();
      const err = $('.err', f);
      const iss = D.pwIssues(f.p1.value, ctx);
      if (iss.length) { err.textContent = 'Mật khẩu cần ' + iss.join(', '); return; }
      if (f.p1.value !== f.p2.value) { err.textContent = 'Hai lần nhập không khớp'; return; }
      try {
        await D.Store.setPassword(f.p1.value);
        if (type === 'force') await D.Store.clearMustChange();
        D.toast('Đã lưu mật khẩu', 'good'); await enter();
      } catch (x) { err.textContent = D.Store.viErr(x); }
    };
  }

  // ---------- Menu tài khoản dùng chung cho thanh trên và Trang chủ điện thoại ----------
  let signingOut = false;
  D.signOut = async (all = false) => {
    if (signingOut || (all && S.me?.role !== 'admin')) return;
    signingOut = true;
    try {
      if (all && !(await D.confirm('Đăng xuất tất cả người dùng?',
        D.Store.mode === 'demo'
          ? 'Các tab đang chạy thử trên trình duyệt này, kể cả tab của bạn, sẽ phải đăng nhập lại.'
          : 'Mọi thành viên, kể cả bạn, sẽ bị đăng xuất khỏi LeanDMS trên toàn bộ điện thoại và máy tính. Sau đó mọi người có thể đăng nhập lại.',
        'Đăng xuất tất cả'))) return;
      await D.Store[all ? 'signOutEveryone' : 'signOut']();
    } catch (e) { D.toast(D.Store.viErr(e), 'bad'); }
    finally { signingOut = false; }
  };
  D.profileMenu = mobile => {
    const { full_name, email, role } = S.me;
    const name = esc(full_name || D.loginName(email));
    const avatar = `<span class="avatar" aria-hidden="true">${esc(D.initials(full_name))}</span>`;
    const id = mobile ? 'home-profile-panel' : 'top-profile-panel';
    return `<div class="profile-menu${mobile ? ' home-profile' : ''}">
      <button type="button" class="${mobile ? 'home-ic av' : 'me-btn'}" data-profile-toggle
        aria-label="Menu tài khoản" aria-expanded="false" aria-controls="${id}">${avatar}${mobile ? '' : `<span class="nm">${name}</span>`}</button>
      <div id="${id}" class="profile-panel" hidden>
        <a class="profile-account" href="#/tai-khoan">${avatar}<span><strong>${name}</strong>
          <small>${esc(D.loginName(email))} · ${esc(D.ROLE[role])}</small><span class="profile-link">Tài khoản</span></span></a>
        <button type="button" class="profile-action" data-profile-out="self">Đăng xuất</button>
        ${role === 'admin' ? '<button type="button" class="profile-action profile-danger" data-profile-out="all">Đăng xuất tất cả người dùng</button>' : ''}
      </div>
    </div>`;
  };
  function setProfileMenu(toggle, open) {
    toggle.setAttribute('aria-expanded', String(open));
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    panel.hidden = !open;
    const all = $('[data-profile-out="all"]', panel);
    if (all) all.hidden = S.me?.role !== 'admin';
  }
  const openProfile = () => $('[data-profile-toggle][aria-expanded="true"]');
  function closeProfile() { const toggle = openProfile(); if (toggle) setProfileMenu(toggle, false); }
  document.addEventListener('click', e => { if (!e.target.closest('.profile-menu')) closeProfile(); }, true);
  document.addEventListener('click', e => {
    const toggle = e.target.closest('[data-profile-toggle]');
    if (toggle) {
      const open = toggle.getAttribute('aria-expanded') === 'false';
      closeProfile();
      setProfileMenu(toggle, open);
      return;
    }
    const action = e.target.closest('[data-profile-out]');
    if (action || e.target.closest('.profile-account')) closeProfile();
    if (action) D.signOut(action.dataset.profileOut === 'all');
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const toggle = openProfile();
    if (toggle) { closeProfile(); toggle.focus(); }
  });

  // ---------- Khung: thanh trên cùng theo module (như Odoo) ----------
  function shell() {
    $('#app').innerHTML = `
      <header class="mtop"><div class="mbar glass">
        <a class="apps-btn" href="#/" title="Ứng dụng" aria-label="Về trang ứng dụng"><svg viewBox="0 0 24 24" aria-hidden="true">${[4, 10.5, 17].flatMap(y => [4, 10.5, 17].map(x => `<rect x="${x}" y="${y}" width="4" height="4" rx="1.2"/>`)).join('')}</svg></a>
        <a class="mname" href="#/"><span class="mic"></span><b>${esc(APP)}</b></a>
        <nav class="mmenu" aria-label="Menu module"></nav>
        <button type="button" class="mburger" aria-label="Mở menu module"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
        <div class="systray"></div>
        ${D.profileMenu(false)}
      </div></header>
      <div class="app-main">
        ${D.Store.mode === 'demo' ? `<div class="demo-band"><div><b>${D.Store.dataset === 'ntk' ? 'Dữ liệu thật NTK (trên máy)' : 'Bản chạy thử'}</b> <span class="long">${D.Store.dataset === 'ntk' ? 'Nạp từ file Nhập - Bán - Tồn, chỉ lưu trên trình duyệt này, chưa lên Supabase.' : D.Store.dataset === 'empty' ? 'Chưa có dữ liệu: vào Cài đặt > Nhập dữ liệu từ Excel.' : 'Dữ liệu mẫu chỉ lưu trên trình duyệt này.'}</span> Đang đăng nhập: ${esc(S.me.full_name)} (${D.ROLE[S.me.role]}). <a href="#/tai-khoan">Đổi vai trò</a></div></div>` : ''}
        ${D.trialBand?.() || ''}
        <nav class="msub" aria-label="Chức năng trong module" hidden></nav>
        <main id="view"></main>
      </div>
      <nav class="dock glass" aria-label="Điều hướng chính"></nav>
      <button type="button" class="fab" aria-label="Tạo nhanh: đơn bán, check-in, thu tiền, thêm khách">${D.tic('plus')}</button>`;
    $('.fab').onclick = () => D.quickSheet();
    document.dispatchEvent(new Event('leandms:account'));
    D.trialMark?.();
    if (!S.ddBound) { document.addEventListener('click', () => $$('.dd.open').forEach(x => x.classList.remove('open'))); S.ddBound = true; }
  }
  // Vẽ menu của module đang mở
  function moduleBar(mod) {
    const nav = $('.mmenu'), mic = $('.mname .mic'), mn = $('.mname b'), mname = $('.mname');
    if (!nav) return;
    mic.innerHTML = mod ? D.appIcon(mod.g, mod.c, 26) : D.logo(28);
    mn.textContent = mod ? mod.t : APP;
    mname.href = mod ? '#/' + mod.home : '#/';
    nav.innerHTML = mod ? mod.menu.map(i => i.ch
      ? `<div class="dd"><button type="button" class="dd-btn" aria-haspopup="true" aria-expanded="false">${esc(i.t)}${D.icon('down', 'chev')}</button>
          <div class="dd-menu" role="menu">${i.ch.map(c => `<a role="menuitem" href="#/${c.h}" data-nav="${c.h}">${esc(c.t)}</a>`).join('')}</div></div>`
      : `<a href="#/${i.h}" data-nav="${i.h}">${esc(i.t)}</a>`).join('') : '';
    $$('.dd', nav).forEach(dd => {
      const btn = $('.dd-btn', dd);
      btn.onclick = e => {
        e.stopPropagation();
        const open = !dd.classList.contains('open');
        $$('.dd.open').forEach(x => x.classList.remove('open'));
        dd.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
      };
    });
    const bg = $('.mburger');
    bg.hidden = !mod;
    bg.onclick = () => D.moreSheet(mod);
    subBar(mod);
  }
  // Bản 1.1.13 (GY-1226-025, anh Hai): điện thoại không có thanh trên, nên vào một module (vd Kho vận) thì hiện hàng chức năng con
  // (Phiếu nhập, Phiếu xuất...) ngay đầu trang; thanh dưới 5 mục vẫn cố định. Mục ít dùng (báo cáo, cấu hình) nằm trong nút "Thêm".
  D.subTabs = mod => {
    if (!mod) return [];
    const out = [], skip = /^(Báo cáo|Cấu hình)$/;
    let grp = 0;
    for (const i of mod.menu) {
      if (!i.ch) out.push(i);
      else if (!skip.test(i.t) && grp++ === 0) out.push(...i.ch);
    }
    const seen = new Set();
    return out.filter(i => !seen.has(i.h) && seen.add(i.h)).slice(0, 6);
  };
  function subBar(mod) {
    const nav = $('.msub'); if (!nav) return;
    const tabs = D.subTabs(mod);
    nav.hidden = !tabs.length;
    if (!tabs.length) { nav.innerHTML = ''; return; }
    nav.innerHTML = `<div class="msub-in">${tabs.map(t => `<a href="#/${t.h}" data-sub="${esc(t.h)}">${esc(t.t)}</a>`).join('')}<button type="button" class="msub-more">Thêm${D.icon('down', 'chev')}</button></div>`;
    $('.msub-more', nav).onclick = () => D.moreSheet(mod);
    markSub();
  }
  // Sáng chức năng con đang xem: khớp đủ cả điều kiện lọc trước, rồi đường dẫn, rồi mục cha gần nhất
  function markSub(key) {
    const nav = $('.msub'); if (!nav || nav.hidden) return;
    const raw = key || location.hash.replace(/^#\/?/, ''), path = raw.split('?')[0];
    const as = $$('[data-sub]', nav);
    const hit = as.find(a => a.dataset.sub === raw) || as.find(a => a.dataset.sub === path)
      || as.filter(a => path.startsWith(a.dataset.sub.split('?')[0] + '/')).sort((x, y) => y.dataset.sub.length - x.dataset.sub.length)[0];
    as.forEach(a => { a.classList.toggle('on', a === hit); if (a === hit) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (hit) {
      // GY_1226_1221: dừng đúng đầu một mục, không để mục bên trái bị cắt nửa chữ
      const box = $('.msub-in', nav), dau = as[0].offsetLeft; box.style.paddingRight = '';
      const muon = Math.max(0, hit.offsetLeft - (box.clientWidth - hit.offsetWidth) / 2), moc = muon ? (as.find(a => a.offsetLeft - dau >= Math.min(muon, box.scrollWidth - box.clientWidth)) || hit).offsetLeft - dau : 0;
      const thieu = moc + 6 - (box.scrollWidth - box.clientWidth); if (thieu > 0) box.style.paddingRight = `${parseFloat(getComputedStyle(box).paddingRight) + thieu}px`;
      box.scrollLeft = moc && moc + 6;
    }
  }
  // Thanh dưới (điện thoại): Trang chủ + 3 mục của phân hệ đang mở + Khác (bản 1.1.24, D.TABS trong modules.js).
  // Sáng mục có đường dẫn khớp dài nhất; không khớp mục nào thì sáng "Khác".
  function markTab(mod) {
    const dock = $('.dock'); if (!dock) return;
    const path = location.hash.replace(/^#\/?/, '').split('?')[0];
    const tabs = D.TABS(mod, path);
    let on = -1, len = -1;
    tabs.forEach((t, i) => { if (t.last) return;
      [t.h, ...(t.m || [])].forEach(h => { const hit = h === '' ? path === '' : path === h || path.startsWith(h + '/'); if (hit && h.length > len) { on = i; len = h.length; } }); });
    if (on < 0) on = tabs.length - 1;
    const al = D.myAlerts(), n = al.due + al.unread;
    // Bản 9.2: tab Khách hàng / Đơn hàng có chấm đỏ khi có việc gấp (nợ quá hạn, đơn quá hạn), số = việc gấp
    let fi = []; try { fi = D.focusItems ? D.focusItems() : []; } catch (e) { fi = []; }
    const tabN = k => D.sum(fi.filter(x => x.tab === k && x.sev !== 'info'), 'n');
    dock.style.gridTemplateColumns = `repeat(${tabs.length},1fr)`;
    // Bản 1.1.26 (GY-1226-506): mỗi mục một màu (dc0..dc4), mục đang mở có nền màu nhạt
    dock.innerHTML = tabs.map((t, i) => `<a href="#/${t.h}" class="dc${t.last ? 4 : Math.min(i, 3)} ${i === on ? 'on' : ''}" ${i === on ? 'aria-current="page"' : ''}>${D.tic(t.i)}${i === 0 && n && on !== 0 ? `<i class="dock-n">${n > 99 ? '99+' : n}</i>` : ''}${t.k && i !== on && tabN(t.k) ? `<i class="dock-n">${tabN(t.k) > 99 ? '99+' : tabN(t.k)}</i>` : ''}<span>${esc(t.t)}</span></a>`).join('');
    // Đang ở form sửa / tạo bản ghi thì ẩn nút + để không che nút Lưu
    document.body.classList.toggle('in-form', /\/(moi|\d+)(\/|$|\?)/.test(location.hash));
  }
  function markNav(key) {
    $$('.mmenu [data-nav]').forEach(x => x.classList.toggle('on', x.dataset.nav === key));
    $$('.mmenu .dd').forEach(dd => dd.classList.toggle('on', !!$('[data-nav].on', dd)));
  }

  async function route() {
    if (!S.me) return;
    const raw = location.hash.replace(/^#\/?/, '');
    if (/access_token=/.test(raw)) return;
    // Như Odoo: rời form đang sửa thì tự lưu; lưu lỗi thì ở lại trang
    if (D.formGuard && D.formGuard.dirty() && raw !== route.last) {
      const g = D.formGuard; D.formGuard = null;
      const ok = await g.save();
      if (!ok) { D.formGuard = g; history.replaceState(null, '', '#/' + route.last); return; }
      D.toast('Đã tự lưu thay đổi', 'good');
    }
    if (raw !== route.last) D.formGuard = null;
    const [path, qs] = raw.split('?');
    const params = new URLSearchParams(qs || '');
    const parts = path.split('/').filter(Boolean);
    const page = parts[0] || '';
    const mod = D.moduleOf(page);
    moduleBar(mod);
    markTab(mod);
    document.body.classList.toggle('at-home', !page);
    document.body.classList.toggle('at-khac', page === 'khac');
    const two = parts.slice(0, 2).join('/');
    // Bản 9.1: màn chọn khách check-in đã có nút trên từng thẻ, bỏ nút + nổi (che nút Check-in)
    // Màn cấu hình riêng (chỉ tiêu, chính sách, giao doanh số...): nút + nổi mở "Tạo nhanh" không đúng ngữ cảnh nên ẩn
    document.body.classList.toggle('no-fab', ['vieng-tham/chon', 'luong-thuong/chi-tieu', 'luong-thuong/chinh-sach', 'giao-doanh-so', 'doi-ban-hang', 'cau-hinh/danh-muc', 'cau-hinh/cong-no'].includes(two) || page === 'giao-doanh-so' || page === 'doi-ban-hang' || page === 'ke-hoach-hanh-dong');
    markNav(qs && params.get('status') ? raw : ['kho', 'cong-no', 'hoa-hong', 'tong-quan', 'lien-he', 'ke-toan', 'hoat-dong'].includes(page) ? two : page);
    $$('.dd.open').forEach(x => x.classList.remove('open'));
    closeProfile();
    $('#modal').innerHTML = '';
    const v = $('#view');
    if (!v) return;
    const fn = D.routes[page];
    if (!fn || (mod && mod.mgr && !D.isMgr())) return D.go('');
    if (route.last !== raw) window.scrollTo(0, 0);
    D.trailStep?.(route.last, raw);
    if (route.last != null && route.last !== raw) route.truoc = route.last;
    route.last = raw;
    try {
      // Chưa có dữ liệu thì chờ tải; đã có thì vẽ ngay và làm mới dữ liệu cũ ở nền.
      // (trước đây mỗi lần đổi màn phải chờ tải lại toàn bộ 35-40 bảng: 0,4-2 giây đứng hình)
      if (!S.loadedAt) await D.refresh();
      D.nav = null;
      await fn(v, parts.slice(1), params);
      if (D.nav) markNav(D.nav);
      markSub();
      D.trailApply?.(true);
      nutQuayLai(v);
      D.recPager?.();
      D.systray?.();
      document.dispatchEvent(new Event('leandms:view'));
      D.revalidate().then(changed => { if (changed && route.last === raw && quiet(v)) repaint(v, fn, parts, params); });
    } catch (e) {
      console.error(e);
      v.innerHTML = `<div class="card"><h2>Có lỗi khi tải trang</h2><p class="muted">${esc(D.Store.viErr(e))}</p><button class="btn" id="reload">Tải lại</button></div>`;
      $('#reload', v).onclick = () => location.reload();
    }
  }

  // GY_1226_1052: trang mở từ chỗ khác (không phải tab ở thanh dưới, không có đường dẫn trên đầu) có nút về trang xem trước đó
  const TRANG_PHU = ['viec-hom-nay', 'thu-no', 'ho-so-thieu', 'so-gia', 'goi-y-dat', 'ke-hoach-don-bay', 'ke-hoach-hanh-dong', 'giao-doanh-so', 'muc-tieu', 'tai-khoan', 'phan-quyen', 'thanh-vien', 'chuong-trinh', 'hoat-dong'];
  function nutQuayLai(v) {
    const page = (route.last || '').split(/[/?]/)[0];
    // trang tự vẽ lại (đổi bộ lọc, lưu xong) thì gắn nút lại
    if (!v._quayLai) { v._quayLai = new MutationObserver(() => nutQuayLai(v)); v._quayLai.observe(v, { childList: true }); }
    if (route.truoc == null || !TRANG_PHU.includes(page) || v.querySelector('.bc, .nut-quaylai')) return;
    const dau = v.querySelector('.page-head h1, h1'); if (!dau) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'nut-quaylai'; b.setAttribute('aria-label', 'Đóng, quay lại trang trước'); b.title = 'Quay lại trang trước';
    b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.onclick = () => history.back();
    const hang = document.createElement('div'); hang.className = 'hang-quaylai';
    dau.before(hang); hang.append(b, dau);
  }

  // Có thể vẽ lại màn đang xem mà không làm mất việc người dùng đang làm dở không
  function quiet(v) {
    if (D.formGuard && D.formGuard.dirty()) return false;              // đang sửa biểu mẫu chưa lưu
    if (/(^|\/)moi(\/|$|\?)/.test(route.last || '')) return false;     // đang tạo bản ghi mới (formGuard không tính bản ghi mới)
    if (v.querySelector('.savebar:not([hidden])')) return false;         // có thay đổi chưa lưu (thanh Lưu đang hiện)
    if ($('#modal').innerHTML.trim()) return false;                     // đang mở bảng trượt / hộp thoại
    if (openProfile() || document.querySelector('.m2o-menu, .dd.open')) return false;
    const a = document.activeElement;                                   // đang gõ trong ô nhập
    if (a && v.contains(a) && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return false;
    if (v.querySelector('tr.sel, .kb-card.sel, input[type=checkbox]:checked[data-sel], .ck-row:checked')) return false; // đang chọn dòng để làm hàng loạt
    return true;
  }
  // Vẽ lại màn đang xem với dữ liệu mới, giữ nguyên vị trí cuộn
  async function repaint(v, fn, parts, params) {
    const y = window.scrollY;
    try {
      D.nav = null;
      await fn(v, parts.slice(1), params);
      if (D.nav) markNav(D.nav);
      D.trailApply?.(true);
      nutQuayLai(v);
      D.recPager?.();
      D.systray?.();
      document.dispatchEvent(new Event('leandms:view'));
      window.scrollTo(0, y);
    } catch (e) { console.error(e); }
  }

  // ---------- Ghi nhớ đăng nhập ----------
  function rememberOn() { try { return localStorage.getItem('leandms-remember') !== '0'; } catch (_) { return true; } }

  // ---------- Chặn đoán mật khẩu: sai 5 lần thì khoá tạm, mỗi lần sai thêm khoá gấp đôi (tối đa 15 phút) ----------
  // Supabase cũng tự giới hạn ở máy chủ; phần này chặn sớm ngay trên trình duyệt
  const throttle = (() => {
    const K = 'leandms-login-fail';
    const get = () => { try { return JSON.parse(localStorage.getItem(K) || '{"n":0,"until":0}'); } catch (_) { return { n: 0, until: 0 }; } };
    const set = v => { try { localStorage.setItem(K, JSON.stringify(v)); } catch (_) { /* bỏ qua */ } };
    return {
      wait: () => Math.max(0, Math.ceil((get().until - Date.now()) / 1000)),
      fail: () => { const s = get(); s.n++; if (s.n >= 5) s.until = Date.now() + Math.min(30000 * 2 ** (s.n - 5), 900000); set(s); },
      ok: () => set({ n: 0, until: 0 })
    };
  })();

  let checkingSession = false;
  async function leaveRevokedSession() {
    if (!D.Store.sessionRevoked || checkingSession) return false;
    checkingSession = true;
    try {
      if (!(await D.Store.sessionRevoked())) return false;
      idle.msg = 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.';
      await D.Store.signOut({ revoked: true });
      return true;
    } finally { checkingSession = false; }
  }

  // ---------- Tự đăng xuất khi không dùng (Quản lý đặt số phút ở Thành viên > Chính sách bảo mật) ----------
  const idle = (() => {
    const K = 'leandms-last-active';
    let timer = null, warned = false;
    const mins = () => Number(S.settings?.idle_logout_minutes ?? 30);
    const touch = () => { try { localStorage.setItem(K, String(Date.now())); } catch (_) { /* bỏ qua */ } warned = false; };
    let last = 0;
    const onAct = () => { const n = Date.now(); if (n - last > 15000) { last = n; touch(); } };
    const EV = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const check = async () => {
      if (!S.me || document.hidden || await leaveRevokedSession().catch(() => false) || !S.me) return;
      const m = mins(); if (!m) return;
      let t = Date.now(); try { t = Number(localStorage.getItem(K)) || t; } catch (_) { /* bỏ qua */ }
      const left = m * 60000 - (Date.now() - t);
      if (left <= 0) { api.msg = `Đã tự đăng xuất sau ${m} phút không dùng để bảo vệ dữ liệu.`; await D.Store.signOut().catch(() => {}); }
      else if (left < 60000 && !warned) { warned = true; D.toast('Sắp tự đăng xuất vì lâu không dùng. Chạm vào màn hình để tiếp tục.'); }
    };
    const api = {
      msg: '',
      start() { api.stop(); touch(); EV.forEach(e => document.addEventListener(e, onAct, { passive: true })); document.addEventListener('visibilitychange', check); timer = setInterval(check, 20000); },
      stop() { clearInterval(timer); timer = null; EV.forEach(e => document.removeEventListener(e, onAct)); document.removeEventListener('visibilitychange', check); }
    };
    return api;
  })();

  // ---------- Cài app (PWA) ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; document.body.classList.add('can-install'); });
  window.addEventListener('appinstalled', () => { installEvt = null; document.body.classList.remove('can-install'); D.toast('Đã cài LeanDMS lên máy', 'good'); });
  D.installState = () => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return { standalone, ios, canPrompt: !!installEvt };
  };
  D.installApp = async () => {
    const st = D.installState();
    if (st.standalone) return D.toast('LeanDMS đã được cài trên máy này', 'good');
    if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); installEvt = null; document.body.classList.remove('can-install'); if (r?.outcome === 'accepted') D.toast('Đang cài LeanDMS', 'good'); return; }
    D.sheet({
      title: 'Cài LeanDMS lên máy',
      body: st.ios
        ? '<ol class="steps"><li>Mở trang này bằng <b>Safari</b>.</li><li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên).</li><li>Chọn <b>Thêm vào MH chính</b> rồi bấm <b>Thêm</b>.</li><li>Mở LeanDMS từ biểu tượng trên màn hình chính.</li></ol>'
        : '<ol class="steps"><li>Mở trang này bằng <b>Chrome</b> hoặc <b>Edge</b>.</li><li>Bấm menu <b>⋮</b> góc trên bên phải.</li><li>Chọn <b>Cài đặt ứng dụng</b> (hoặc <b>Thêm vào màn hình chính</b>).</li><li>Mở LeanDMS từ biểu tượng trên màn hình chính hoặc thanh tác vụ.</li></ol>'
    });
  };
  // Chỉ bật trên https (GitHub Pages); chạy thử tại máy qua http thì không cache để luôn thấy code mới
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      const hadCtrl = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => { /* không có service worker vẫn chạy bình thường */ });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadCtrl || reloaded || (D.formGuard && D.formGuard.dirty())) return;
        reloaded = true; if (S.me) D.toast('Đã có bản mới của LeanDMS, đang tải lại'); setTimeout(() => location.reload(), 800);
      });
    });
  }

  // Bản 9.6.2: báo có bản mới, người dùng bấm "Cập nhật" là tải bản mới ngay (không phải tắt mở app nhiều lần).
  // Số bản đang chạy lấy từ ?v= của chính file app.js; số bản mới đọc từ sw.js trên máy chủ (VERSION = 'leandms-x.y.z').
  // Từ bản 1.1.0 (06/12/2026) đánh số lại: 9.x cũ coi là giai đoạn 1.0. Số trên máy chủ khác số đang chạy là có bản mới, không so lớn nhỏ.
  D.APP_VERSION = (() => { try { return new URL(document.querySelector('script[src*="js/app.js"]').src).searchParams.get('v') || ''; } catch (_) { return ''; } })();
  const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
  D.newVersion = null;
  D.applyUpdate = async () => {
    if (D.formGuard && D.formGuard.dirty() && !confirm('Đang có thay đổi chưa lưu. Cập nhật bây giờ sẽ mất phần chưa lưu. Vẫn cập nhật?')) return;
    D.toast('Đang tải bản mới...');
    try { const r = await navigator.serviceWorker?.getRegistration(); if (r) await r.update(); } catch (_) { /* vẫn xoá bộ nhớ đệm bên dưới */ }
    try { const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('leandms-')).map(k => caches.delete(k))); } catch (_) { /* bỏ qua */ }
    location.reload();
  };
  D.updCard = () => (D.newVersion ? `<section class="card upd-card"><div><b>Đã có phiên bản mới ${esc(D.newVersion)}</b><p class="small muted">Máy bạn đang chạy bản ${esc(D.APP_VERSION)}. Bấm để cập nhật, mất vài giây.</p></div><button type="button" class="btn primary" data-upd>Cập nhật</button></section>` : '');
  const showUpd = () => {
    let bar = document.getElementById('upd-bar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'upd-bar'; bar.className = 'upd-bar'; bar.setAttribute('role', 'status');
      document.body.append(bar);
    }
    bar.innerHTML = `<span>Đã có phiên bản mới ${esc(D.newVersion)}</span><button type="button" class="btn primary" data-upd>Cập nhật</button>`;
    bar.hidden = false;
    if (document.body.classList.contains('at-home') && !document.querySelector('#view .upd-card')) document.getElementById('view')?.insertAdjacentHTML('afterbegin', D.updCard());
  };
  document.addEventListener('click', e => { if (e.target.closest('[data-upd]')) D.applyUpdate(); });
  const checkVersion = async () => {
    if (location.protocol !== 'https:' || !D.APP_VERSION) return;
    try {
      const t = await (await fetch('sw.js?chk=' + Date.now(), { cache: 'no-store' })).text();
      const m = t.match(/VERSION\s*=\s*'leandms-(\d+(?:\.\d+)*)'/);
      if (m && verCmp(m[1], D.APP_VERSION) !== 0) { D.newVersion = m[1]; showUpd(); }
    } catch (_) { /* mất mạng thì thôi, lần sau kiểm tra lại */ }
  };
  window.addEventListener('load', () => setTimeout(checkVersion, 4000));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
  setInterval(checkVersion, 15 * 60 * 1000);

  Object.assign(D, { route, shell, viewLogin, enter });
  document.addEventListener('DOMContentLoaded', boot);
  // Điện thoại: không cho kéo quá đầu hay quá cuối trang, để đầu trang và thanh dưới đứng yên (GY_1226_793, 819, 822).
  // Vùng cuộn riêng bên trong còn cuộn được, và vuốt ngang, thì để nguyên.
  let x0 = 0, y0 = 0;
  addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  addEventListener('touchmove', e => {
    if (e.touches.length !== 1 || !e.cancelable || !matchMedia('(max-width:899px)').matches) return;
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    if (!dy || Math.abs(dx) > Math.abs(dy)) return;
    const het = el => (dy > 0 ? el.scrollTop <= 0 : el.scrollTop + el.clientHeight >= el.scrollHeight - 1);
    for (let el = e.target; el instanceof Element && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { if (het(el)) e.preventDefault(); return; }
    }
    if (het(document.scrollingElement)) e.preventDefault();
  }, { passive: false });
})();
