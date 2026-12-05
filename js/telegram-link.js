// Trang Liên kết Telegram (telegram.html): tạo mã liên kết 1 lần cho bot LeanDMS.
// Dùng lại phiên đăng nhập của app nếu có (localStorage khi "Ghi nhớ", sessionStorage khi mở từ app trong cùng tab);
// không có thì đăng nhập ngay trên trang, phiên chỉ giữ trong tab này.
// Tên bot đọc từ DMS_CONFIG.telegramBot (vd 'leandms_ntk_bot'); để trống thì chỉ hiện mã để gõ /start MÃ.
(function () {
  'use strict';
  const C = window.DMS_CONFIG || {};
  const $ = id => document.getElementById(id);
  const show = (id, on = true) => { $(id).hidden = !on; };
  const fail = (id, e) => { $(id).textContent = (e && e.message) || String(e); show(id); };

  if (!C.supabaseKey || !window.supabase?.createClient) {
    $('statusTitle').textContent = 'Chưa dùng được';
    $('statusText').textContent = 'Liên kết Telegram chỉ chạy với dữ liệu thật trên Supabase, không chạy ở chế độ chạy thử.';
    show('status');
    return;
  }

  // Đọc phiên ở cả 2 nơi app có thể lưu; ghi mới thì chỉ vào sessionStorage của tab này
  const storage = {
    getItem: k => { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch (_) { return null; } },
    setItem: (k, v) => { try { if (localStorage.getItem(k) !== null) localStorage.setItem(k, v); else sessionStorage.setItem(k, v); } catch (_) { /* bỏ qua */ } },
    removeItem: k => { try { sessionStorage.removeItem(k); } catch (_) { /* bỏ qua */ } }
  };
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storage } });
  const viErr = e => {
    const m = (e && e.message) || String(e);
    if (/Invalid login/i.test(m)) return new Error('Sai tên đăng nhập hoặc mật khẩu');
    if (/Failed to fetch|NetworkError/i.test(m)) return new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
    return new Error(m);
  };

  async function refresh() {
    show('login', false); show('status', false); show('link', false);
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    if (!user) { show('login'); return; }
    const { data: links, error } = await sb.from('tg_links').select('tg_username, linked_at').eq('profile_id', user.id);
    if (error) {
      $('statusTitle').textContent = 'Máy chủ chưa bật Telegram';
      $('statusText').textContent = 'Quản lý cần chạy file supabase/03-telegram.sql trước. Chi tiết lỗi: ' + error.message;
      show('status'); return;
    }
    const l = links && links[0];
    if (l) {
      const ok = document.createElement('span'); ok.className = 'ok'; ok.textContent = 'Đã liên kết';
      $('statusTitle').replaceChildren(ok);
      $('statusText').textContent = (l.tg_username ? '@' + l.tg_username + ' · ' : '') + 'từ ' + new Date(l.linked_at).toLocaleString('vi-VN') +
        '. Tạo mã mới bên dưới nếu muốn chuyển sang tài khoản Telegram khác.';
      show('unlinkBtn');
      show('status');
    }
    show('link');
  }

  $('loginForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    show('loginErr', false);
    const u = $('user').value.trim();
    const email = u.includes('@') ? u : u.toLowerCase() + '@' + (C.loginDomain || 'dolthai.local');
    const { error } = await sb.auth.signInWithPassword({ email, password: $('pw').value });
    $('pw').value = '';
    if (error) { fail('loginErr', viErr(error)); return; }
    refresh();
  });

  $('makeBtn').addEventListener('click', async () => {
    show('linkErr', false);
    $('makeBtn').disabled = true;
    try {
      const { data: code, error } = await sb.rpc('tg_link_code');
      if (error) throw viErr(error);
      $('code').textContent = code;
      if (C.telegramBot) {
        const a = $('openTg');
        a.href = 'https://t.me/' + encodeURIComponent(C.telegramBot) + '?start=' + encodeURIComponent(code);
        show('openTg');
      } else {
        $('code').textContent = '/start ' + code;
      }
      show('codeBox');
      $('makeBtn').textContent = 'Tạo mã khác';
    } catch (e) { fail('linkErr', e); }
    finally { $('makeBtn').disabled = false; }
  });

  $('unlinkBtn').addEventListener('click', async () => {
    $('unlinkBtn').disabled = true;
    const { error } = await sb.rpc('tg_unlink');
    $('unlinkBtn').disabled = false;
    if (error) { fail('linkErr', viErr(error)); return; }
    show('unlinkBtn', false);
    refresh();
  });

  refresh().catch(e => fail('linkErr', viErr(e)));
})();
