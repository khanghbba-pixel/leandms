// Chạy trước khi vẽ trang: áp chế độ sáng / tối đã chọn, chặn bị nhúng vào trang lạ (chống clickjacking)
(function () {
  // Bản 8.0: luôn dùng giao diện sáng (Khang chốt 05/12/2026), bỏ chế độ tối và lựa chọn cũ đã lưu
  document.documentElement.dataset.theme = 'light';
  try { localStorage.removeItem('dolthai-theme'); } catch (e) {}
  // GY_1226_1029: phối màu "Dịu mắt" chọn ở Tài khoản, nhớ riêng từng máy; mặc định giữ màu hiện tại
  try { if (localStorage.getItem('leandms-mau') === 'diu') document.documentElement.dataset.mau = 'diu'; } catch (e) {}
  if (window.top !== window.self) {
    var same = false;
    try { same = window.top.location.origin === window.location.origin; } catch (e) { same = false; }
    if (!same) { document.documentElement.style.display = 'none'; try { window.top.location = window.location.href; } catch (e) {} }
  }
  // Dữ liệu thật NTK chỉ nằm trên máy (đã chặn khỏi Git). Chỉ nạp khi mở tại máy; trên web không gọi nữa
  // (trước đây mỗi lần mở trang web đều tốn 1 lượt gọi file không tồn tại)
  var h = location.hostname;
  if (location.protocol !== 'file:') {
    var manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = 'manifest.webmanifest';
    document.head.appendChild(manifest);
  }
  if (location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '[::1]') {
    document.title = 'LeanDMS Dev';
    var sample = false;
    try { sample = localStorage.getItem('leandms-sample') === '1'; } catch (e) {}
    if (!sample) document.write('<script src="js/ntk-data.js" defer><\/script>');
  }
})();
