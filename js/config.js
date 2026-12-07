// Cấu hình LeanDMS
// - Để trống supabaseKey: app chạy thử với dữ liệu mẫu lưu trên trình duyệt (không cần mạng).
// - Dán Publishable key (bắt đầu bằng sb_publishable_) vào supabaseKey: app dùng dữ liệu thật trên Supabase.
// - Tuyệt đối không dán secret key (sb_secret_...) hay service_role key vào đây: file này công khai trên GitHub Pages.
// - Thêm ?demo=1 vào cuối địa chỉ để ép chạy thử kể cả khi đã có key.
const IS_LOCAL = typeof location !== 'undefined' && (location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]');
if (IS_LOCAL && typeof document !== 'undefined') document.title = 'LeanDMS Dev';

window.DMS_CONFIG = {
  appName: IS_LOCAL ? 'LeanDMS Dev' : 'LeanDMS',
  appSubtitle: 'Bán hàng, kho, công nợ',
  loginDomain: 'dolthai.local', // tên đăng nhập ngắn được lưu thành <tên>@dolthai.local
  telegramBot: 'leandms_ntk_bot', // username bot Telegram (không có @), không phải bí mật. Điền 'leandms_ntk_bot' khi bot đã nối vào project thật (đợt 2)
  vapidPublicKey: 'BGZS0YjiKOIzJH-1tOmKs-nB19P70N7oenz5xZTQ3A5RNJVEsRXw2bbQb3hTYjpbbQYpRXntsB9aYQyXhMB23Ng', // khoá công khai Web Push (1.1.24), không phải bí mật
  supabaseUrl: 'https://seqagrlkabpgmbdrewvw.supabase.co',
  supabaseKey: 'sb_publishable_fSZsh7JHUA51vl0t75wyCQ_4duWP3dQ'
};
