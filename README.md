# LeanDMS

Web app quản lý bán hàng, kho, công nợ cho đội kinh doanh nhỏ (3 đến 5 người). Luồng nghiệp vụ học theo Odoo (Báo giá, Đơn bán, Xuất kho; Đơn mua, Nhận hàng; Phiếu thu chi), giao diện tối giản, ưu tiên điện thoại. Chi phí vận hành $0: giao diện chạy trên GitHub Pages, dữ liệu và đăng nhập trên Supabase gói Free.

Bản đang chạy: xem dòng `VERSION` trong `sw.js`.

## Tính năng chính

- Bán hàng: báo giá, đơn bán, giai đoạn đơn (Kanban), duyệt giá, chiết khấu theo chính sách và hạn mức, bảng giá kiểu Odoo, chương trình khuyến mãi.
- Mua hàng và kho: đơn mua, phiếu nhập / xuất kho, vị trí và lô, kiểm kê, giá vốn bình quân.
- Công nợ và kế toán: phải thu (tuổi nợ, hạn nợ), phải trả, phiếu thu chi, sổ quỹ, dòng tiền, lời lỗ theo kỳ, khoá sổ.
- Khách hàng 360: hồ sơ, timeline, thị trường, hình ảnh, vòng đời khách, đối chiếu công nợ in được.
- Đội bán: viếng thăm khách có check-in / check-out GPS, chỉ tiêu doanh số, kế hoạch và hành động, hoa hồng, lương thưởng Sales.
- Bảo hành, giao hàng theo lần, đề nghị xuất hoá đơn.
- Hoạt động, trao đổi trên chứng từ, thông báo.
- Danh sách kiểu Odoo: lọc, nhóm nhiều cấp, pivot, biểu đồ, xuất Excel, thao tác hàng loạt; trên điện thoại tự thành thẻ.
- Chế độ dùng thử: tập dùng trên dữ liệu thật mà không sửa được dữ liệu thật; dữ liệu thử được đánh dấu, không vào báo cáo, xoá được.
- Trợ lý hỏi đáp trong app (hiểu câu hỏi tiếng Việt ngay trên máy, số liệu do app tra).
- Bot Telegram: bản tin, việc cần duyệt, Mini App tạo đơn.
- Cài được như app trên điện thoại và máy tính (PWA).

## Kiến trúc

- HTML, CSS, JavaScript thuần. Không có bước build, không framework. Thư viện ngoài: `supabase-js` (CDN, có SRI) và SheetJS (`js/vendor/`).
- Hai chế độ dữ liệu, cùng một bộ hàm trong `js/store.js`:
  - Chạy thử: dữ liệu mẫu lưu trong trình duyệt. Tự bật khi mở bằng `file://` hoặc thêm `?demo=1` vào địa chỉ.
  - Supabase: khi chạy trên https và `js/config.js` có địa chỉ project và khoá publishable.
- Máy chủ là chuẩn của mọi quy tắc: phân quyền bằng Row Level Security, nghiệp vụ (lưu chứng từ, đổi trạng thái, tồn kho, công nợ, hoa hồng) bằng hàm và trigger SQL. Giao diện chỉ ẩn bớt cho gọn, không phải lớp bảo vệ.
- Hàm máy chủ (Supabase Edge Functions) cho những việc cần khoá bí mật: thêm thành viên, bot Telegram, Mini App, trợ lý.

## Cấu trúc thư mục

- `index.html`: trang app, nạp JS/CSS kèm `?v=<số bản>`.
- `sw.js`: service worker, giữ giao diện để mở nhanh và báo có bản mới.
- `manifest.webmanifest`, `icons/`: thông tin cài app.
- `js/`:
  - `theme.js`, `config.js`, `store.js`, `core.js`, `trial.js`, `app.js`, `modules.js`: nền tảng (cấu hình, lớp dữ liệu, tiện ích chung, chế độ dùng thử, khởi động và điều hướng, menu module).
  - `listview.js`, `m2o.js`, `lines.js`, `charts.js`, `print.js`, `categories.js`, `vn-tinh.js`: thành phần dùng chung (danh sách, ô chọn, dòng hàng, biểu đồ, bản in, danh mục, tỉnh thành).
  - `v-*.js`: từng màn hình (`v-docs` đơn bán và đơn mua, `v-partners` khách và NCC, `v-stock` kho, `v-debt` công nợ, `v-account` kế toán, `v-payroll` viếng thăm và lương thưởng...).
  - `tro-ly-nlu.js`, `tro-ly.js`: trợ lý hỏi đáp.
  - `demo-data.js`: dữ liệu mẫu cho chế độ chạy thử.
- `css/`: `app.css` dùng chung, các file còn lại theo tính năng.
- `supabase/`:
  - `01-tao-bang.sql` đến các file số tiếp theo: cấu trúc database, chạy theo đúng thứ tự số. Mỗi file chạy lại nhiều lần không lỗi và không xoá dữ liệu.
  - `functions/`: Edge Functions (`quan-ly-thanh-vien`, `telegram-bot`, `telegram-app`, `tro-ly`).
- `tests/`: kiểm thử SQL và kiểm thử trợ lý.
- `telegram.html`, `telegram-app.html`: trang liên kết Telegram và Mini App.
- `landing/`: trang giới thiệu công khai.
- `thanh-khang/`, `truong-phu-thanh/`: hai trang bán hàng bản xem thử (Trường Phú Thành: máy nông cơ; Thành Khang: máy cầm tay), không nối với dữ liệu của app.

## Chạy thử trên máy

Không cần tài khoản nào:

```
python3 -m http.server 8765
```

Mở `http://localhost:8765/index.html?demo=1` rồi chọn một vai có sẵn trên màn đăng nhập. Dữ liệu là dữ liệu mẫu, lưu trong trình duyệt.

## Cài lên Supabase

1. Tạo project Supabase (gói Free). Tắt tự đăng ký, đặt Site URL là địa chỉ GitHub Pages.
2. Mở SQL Editor, chạy lần lượt các file trong `supabase/` theo thứ tự số.
3. Điền địa chỉ project và khoá publishable vào `js/config.js`. Không bao giờ đặt khoá service_role vào giao diện.
4. Deploy hàm `quan-ly-thanh-vien` để Quản lý thêm thành viên ngay trong app. Bot Telegram và trợ lý là tuỳ chọn.

## Kiểm thử

Cần Node 20 trở lên.

- SQL, chạy trên Postgres nhúng (PGlite), không cần Supabase:

  ```
  cd tests/sql
  npm install
  node kich-ban-7.0.mjs
  ```

  Mỗi bản có thay đổi SQL có một file `kich-ban-<số bản>.mjs`; danh sách ở `tests/sql/package.json`. Mọi bộ phải in `Kết quả: N đạt, 0 hỏng`.
- Trợ lý: `node tests/tro-ly.test.mjs`.
- Giao diện: chạy thử ở bề rộng 390px (điện thoại) và 1280px, không lỗi JavaScript, không tràn ngang.

## Quy ước phát triển

- Làm việc và kiểm thử đầy đủ trên máy (local) trước, đạt hết kiểm thử rồi mới commit và push lên `main` để phát hành (deploy). Không sửa hoặc phát hành từ bản sao thiếu tệp hướng dẫn và kiểm thử trên GitHub khi đã có thư mục làm việc trên máy.
- Đánh số bản `1.1.x`, mỗi lần phát hành tăng số cuối. Sửa cùng lúc `VERSION` trong `sw.js` và mọi `?v=` trong `index.html`.
- Tiêu đề commit bắt đầu bằng số bản, kể thay đổi bằng lời người dùng.
- File SQL mới: đánh số tiếp theo, ghi ở dòng đầu chạy sau file nào; viết để chạy lại được. File nào tạo bảng hoặc hàm `security definer` thì cuối file gọi `select public.trial_setup();` để bảng mới có chế độ dùng thử.
- App phải chịu được lúc SQL mới chưa chạy trên máy chủ.
- Luôn escape dữ liệu người dùng khi chèn vào HTML.
- Nhãn giao diện và thông báo bằng tiếng Việt, câu đời thường.

## Bảo mật

- Dữ liệu được bảo vệ bằng đăng nhập và Row Level Security; code giao diện công khai không làm lộ dữ liệu.
- Trang có Content Security Policy, chặn bị nhúng vào trang lạ, chặn đoán mật khẩu, tự đăng xuất khi để lâu.
- Dữ liệu khách thật và tài liệu nội bộ không nằm trong repo này.
