-- Bản 1.1.83: siết hai quyền sau soát bảo mật, chạy sau 42. Chạy lại được. Không sửa, không xoá dòng dữ liệu nào.

-- 1. "Phiếu giao đã ký" chỉ Quản lý, người lập đơn hoặc người bán đơn đó được gắn; tệp phải do chính người gắn tải lên
create or replace function public.messages_phieu_ky_guard() returns trigger language plpgsql set search_path = public as $$
declare f jsonb;
begin
  if jsonb_typeof(new.values) is distinct from 'object' or not (new.values ? 'phieu_ky') then return new; end if;
  if new.model is distinct from 'order' or not (public.is_manager()
       or exists (select 1 from orders o where o.id = new.res_id and (o.created_by = auth.uid() or o.salesperson_id = auth.uid()))) then
    raise exception 'Chỉ Quản lý hoặc người bán đơn này được gắn phiếu giao đã ký';
  end if;
  if jsonb_typeof(new.values->'files') is distinct from 'array' or jsonb_array_length(new.values->'files') not between 1 and 10 then
    raise exception 'Phiếu giao cần từ 1 đến 10 tệp';
  end if;
  for f in select * from jsonb_array_elements(new.values->'files') loop
    if jsonb_typeof(f) <> 'object' or jsonb_typeof(f->'path') is distinct from 'string'
       or (f->>'path') !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
       or jsonb_typeof(f->'name') is distinct from 'string' or coalesce(jsonb_typeof(f->'size'), 'number') <> 'number' then
      raise exception 'Tệp phiếu giao không hợp lệ';
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public.messages_phieu_ky_guard() from public, anon, authenticated;
drop trigger if exists messages_phieu_ky_guard on public.messages;
create trigger messages_phieu_ky_guard before insert or update on public.messages for each row execute function public.messages_phieu_ky_guard();

-- 2. Mục tiêu 8 chỉ số (có tỷ lệ lợi nhuận) chỉ Quản lý đọc; nhân viên không được hiện mục tiêu trong app
drop policy if exists ke_hoach_don_bay_xem on public.ke_hoach_don_bay;
create policy ke_hoach_don_bay_xem on public.ke_hoach_don_bay for select to authenticated using (public.is_manager());

notify pgrst, 'reload schema';
