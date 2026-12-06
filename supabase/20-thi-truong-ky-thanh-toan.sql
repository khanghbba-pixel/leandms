-- Bản 1.1.8: ghi nhận thị trường (ticket GY-1226-014). Chạy sau 01..19, chạy lại nhiều lần không sao. Không xoá dữ liệu.
--
-- 1. Sản lượng có thêm kỳ 'lan' (mỗi lần nhập hàng) và 'ngay' (mỗi ngày), bên cạnh tuần, tháng, quý, năm.
-- 2. Thêm "Số ngày thanh toán": NCC cho khách nợ bao nhiêu ngày (ghi chung cho 1 lần ghi nhận, lưu trên từng dòng sản phẩm).

alter table public.customer_markets drop constraint if exists customer_markets_period_check;
alter table public.customer_markets add constraint customer_markets_period_check check (period in ('lan','ngay','tuan','thang','quy','nam'));

alter table public.customer_markets add column if not exists pay_days integer;
alter table public.customer_markets drop constraint if exists customer_markets_pay_days_chk;
alter table public.customer_markets add constraint customer_markets_pay_days_chk check (pay_days is null or pay_days between 0 and 3650);

notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: file SQL mới đổi bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
