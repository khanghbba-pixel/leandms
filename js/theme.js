// Chạy trước khi vẽ trang: áp chế độ sáng / tối đã chọn, chặn bị nhúng vào trang lạ (chống clickjacking)
(function () {
  try { var t = localStorage.getItem('dolthai-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
  if (window.top !== window.self) {
    var same = false;
    try { same = window.top.location.origin === window.location.origin; } catch (e) { same = false; }
    if (!same) { document.documentElement.style.display = 'none'; try { window.top.location = window.location.href; } catch (e) {} }
  }
})();
