-- 41 (GY_1226_792): chỉ Quản lý được chuyển đơn bán từ Báo giá sang đã chốt. Nhân viên dùng "Đề nghị ghi số".
-- Chặn ở máy chủ nên áp cả cho danh sách, Kanban, Mini App Telegram. Huỷ báo giá vẫn làm như cũ. Chạy lại được, không đụng dữ liệu.
create or replace function public.orders_chi_quan_ly_xac_nhan() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and new.status not in ('moi', 'huy') and not public.is_manager() then
    -- Mọi đường vào trạng thái đã chốt: tạo thẳng, từ báo giá, hoặc vòng qua đơn đã huỷ
    if tg_op = 'INSERT' then
      raise exception 'Chỉ Quản lý xác nhận đơn. Dùng Đề nghị ghi số.' using errcode = '42501';
    elsif old.status in ('moi', 'huy') then
      raise exception 'Chỉ Quản lý xác nhận đơn. Dùng Đề nghị ghi số.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.orders_chi_quan_ly_xac_nhan() from public, anon, authenticated;
drop trigger if exists orders_chi_quan_ly_xac_nhan on public.orders;
create trigger orders_chi_quan_ly_xac_nhan before insert or update on public.orders for each row execute function public.orders_chi_quan_ly_xac_nhan();
notify pgrst, 'reload schema';
