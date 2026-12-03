// Chạy trước khi vẽ trang: áp chế độ sáng / tối đã chọn, chặn bị nhúng vào trang lạ (chống clickjacking)
(function () {
  try { var t = localStorage.getItem('dolthai-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
  if (window.top !== window.self) {
    var same = false;
    try { same = window.top.location.origin === window.location.origin; } catch (e) { same = false; }
    if (!same) { document.documentElement.style.display = 'none'; try { window.top.location = window.location.href; } catch (e) {} }
  }
  // Dữ liệu thật NTK chỉ nằm trên máy (đã chặn khỏi Git). Chỉ nạp khi mở tại máy; trên web không gọi nữa
  // (trước đây mỗi lần mở trang web đều tốn 1 lượt gọi file không tồn tại)
  var h = location.hostname;
  if (location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '[::1]') document.write('<script src="js/ntk-data.js" defer><\/script>');
})();
