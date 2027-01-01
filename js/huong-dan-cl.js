// Bản 1.1.141 (GY_1226_1337): hướng triển khai và cách gỡ khi sales bị vướng, cho từng đòn bẩy ở Kế hoạch hành động.
// Mỗi cách gỡ chỉ dùng việc app đang có (Đề xuất giá và công nợ, Đặt trước, So giá, Việc hôm nay...), không hứa giảm giá thay Quản lý.
(() => {
  'use strict';
  const D = window.DMS, { esc } = D;
  const HD = {
    kh: { ten: 'Tăng số khách giao dịch', lam: [
      ['Giữ khách cũ trước', 'Mỗi sáng gọi 5 khách trong Việc hôm nay. Hỏi ba câu: hàng còn mấy cái, món nào hết nhanh, khi nào nhập lại.', '#/viec-hom-nay', 'Việc hôm nay'],
      ['Chốt báo giá trong 3 ngày', 'Ngày đầu gửi giá, ngày hai hỏi còn vướng gì, ngày ba hẹn giao hoặc ghi lý do khách không lấy.', '#/ban-hang?status=moi', 'Báo giá'],
      ['Mở điểm mới theo tuyến', 'Chọn một huyện đang có khách mua, ghé 5 cửa hàng gần đó. Lần đầu chỉ xin đơn nhỏ một, hai món dễ bán.', '#/vieng-tham', 'Viếng thăm'],
      ['Giành khách đang lấy hãng khác', 'Hỏi giá họ đang mua, ghi vào hồ sơ khách. Chào đúng một món mình có lợi thế, đừng chào cả danh mục.']],
      vuong: [
        ['Khách nói giá cao hơn chỗ khác', 'Hỏi rõ món nào, giá bao nhiêu, đã có VAT và bảo hành chưa. So trên giá sau chiết khấu. Vẫn còn chênh thì bấm Đề xuất giá, công nợ trên đơn, chờ Quản lý trả lời rồi mới báo khách.'],
        ['Khách còn nhiều hàng hãng khác', 'Xin đặt một, hai món họ chưa có để bán thử. Hỏi khoảng khi nào hàng cũ hết rồi đặt lịch gọi lại đúng lúc đó.'],
        ['Khách đang nợ, không lên đơn được', 'Hẹn thu một phần trước, đơn mới lấy ít và trả tiền ngay. Cần cho nợ thêm thì gửi Đề xuất kèm ngày khách hẹn trả.'],
        ['Kho hết món khách cần', 'Bấm Đặt trước trên dòng hàng và hẹn ngày giao. Chào thêm món cùng loại đang còn.'],
        ['Ghé mà không gặp chủ', 'Xin số điện thoại và giờ chủ có mặt, ghi vào Trao đổi của khách. Quay lại đúng giờ. Ba lần không gặp thì chuyển sang điểm khác.']] },
    dt: { ten: 'Tăng doanh thu mỗi khách', lam: [
      ['Bán theo bộ', 'Khách lấy máy thì hỏi thêm pin, sạc, mũi khoan, lưỡi cắt. Mỗi đơn cố thêm ít nhất một món đi kèm.'],
      ['Nâng lên mức đơn được ưu đãi', 'Nói cho khách biết mua thêm bao nhiêu nữa thì đạt mức chiết khấu hoặc quà của chương trình đang chạy.', '#/chuong-trinh', 'Chương trình'],
      ['Hẹn lịch nhập đều', 'Giao hàng xong là hẹn luôn ngày nhập lần tới. Khách mua nhiều đợt nhỏ dễ giữ hơn một đợt lớn.'],
      ['Mỗi tháng thêm một nhóm hàng', 'Xem khách chưa lấy nhóm nào trong kế hoạch, chọn một nhóm ưu tiên để chào trong tháng.', '#/ke-hoach-hanh-dong', 'Kế hoạch']],
      vuong: [
        ['Khách chỉ lấy một món quen', 'Đưa món đang bán chạy ở cửa hàng cùng tỉnh, kể họ bán được bao nhiêu. Xin đặt một cái để thử.'],
        ['Khách sợ tồn hàng', 'Giảm số lượng mỗi món, chia làm hai lần giao, ưu tiên món xoay nhanh.'],
        ['Khách đòi thêm chiết khấu mới tăng đơn', 'Áp đúng chương trình đang chạy. Muốn vượt khung thì gửi Đề xuất, ghi rõ khách cam kết lấy bao nhiêu.'],
        ['Tháng thấp điểm, khách nhập ít', 'Hỏi cửa hàng món nào vẫn bán được mùa này rồi chào món đó. Tranh thủ ghé khách mới và dọn nợ cũ.']] },
    ln: { ten: 'Giữ lợi nhuận', lam: [
      ['Giữ chiết khấu trong khung', 'Báo giá theo bảng trước. Chỉ nói tới chiết khấu khi khách đã chốt số lượng.'],
      ['Chào hàng nên ưu tiên trước', 'Mở đầu bằng món trong danh sách gợi ý ở trên, để món hay bị ép giá xuống cuối.'],
      ['Thu tiền đúng hạn', 'Nhắc trước hạn 3 ngày. Khách quá hạn thì thu trước, giao thêm sau.', '#/thu-no', 'Thu nợ'],
      ['Gom chuyến giao', 'Xếp đơn cùng tuyến đi chung ngày, đơn nhỏ ở xa thì gửi chành.']],
      vuong: [
        ['Khách ép giá sâu', 'Hỏi khách cần giá đó cho số lượng nào. Đổi bằng giao nhanh hoặc món kèm trong chương trình, đừng trừ thẳng vào giá. Ngoài khung thì gửi Đề xuất.'],
        ['Khách xin trả chậm', 'Chốt ngày trả cụ thể và bấm Hẹn trả để app nhắc. Khách vượt hạn nợ phải chờ Quản lý đồng ý.'],
        ['Đơn nhỏ mà ở xa', 'Rủ thêm khách gần đó lấy chung chuyến, hoặc hẹn gộp với đơn lần tới.'],
        ['Phải bán món ít lãi để giữ khách', 'Bán kèm ít nhất một món khác trong cùng đơn, và giới hạn số lượng món đó.']] }
  };
  D.huongDanCl = v => { const h = HD[v]; if (!h) return '';
    return `<details class="hd-cl"><summary>Cách triển khai</summary><ol>${h.lam.map(([t, c, link, chu]) => `<li><b>${esc(t)}</b><p>${esc(c)}</p>${link ? `<a href="${link}">${esc(chu)}</a>` : ''}</li>`).join('')}</ol></details>
      <details class="hd-cl vuong"><summary>Khi bị vướng</summary>${h.vuong.map(([t, c]) => `<details><summary>${esc(t)}</summary><p>${esc(c)}</p></details>`).join('')}</details>`; };
})();
