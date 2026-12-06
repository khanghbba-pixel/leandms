-- Bản 9.5: Quản lý không có quyền Cài đặt (cờ profiles.no_settings)
--   Tài khoản Quản lý có cờ này vẫn làm được mọi việc nghiệp vụ như Quản lý (bán, mua, kho, công nợ, kế toán, lương thưởng, chính sách),
--   nhưng không vào được Cài đặt: Thành viên (đổi vai trò, khoá tài khoản), Nhật ký hệ thống, Nhập dữ liệu từ Excel, Thông tin công ty.
--   App ẩn các mục đó theo cờ; máy chủ chặn tài khoản có cờ sửa hồ sơ người khác và tự đổi vai trò, cờ của mình.
-- Chạy 1 lần trong Supabase SQL editor. Chạy lại không sao.

alter table public.profiles add column if not exists no_settings boolean not null default false;

create or replace function public.guard_no_settings() returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := (select auth.uid()); v_lock boolean;
begin
  -- SQL editor / máy chủ (không có người đăng nhập): cho đổi
  if v_uid is null then return new; end if;
  select no_settings into v_lock from public.profiles where id = v_uid;
  if coalesce(v_lock, false) then
    if new.id <> v_uid then raise exception 'Tài khoản của bạn không có quyền Cài đặt nên không sửa được thành viên khác'; end if;
    if new.role is distinct from old.role or new.active is distinct from old.active or new.no_settings is distinct from old.no_settings then
      raise exception 'Tài khoản của bạn không có quyền Cài đặt nên không tự đổi vai trò, trạng thái được';
    end if;
  elsif new.no_settings is distinct from old.no_settings
        and not exists (select 1 from public.profiles where id = v_uid and active and role = 'quan_ly') then
    raise exception 'Chỉ Quản lý mới bật, tắt quyền Cài đặt';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_no_settings on public.profiles;
create trigger profiles_guard_no_settings before update on public.profiles for each row execute function public.guard_no_settings();

-- Ví dụ cấp cho 1 người: Quản lý, xem lợi nhuận, không có quyền Cài đặt
-- update public.profiles set role = 'quan_ly', see_margin = true, no_settings = true where lower(email) = 'EMAIL_NGUOI_DUOC_CAP';

select email, full_name, role, see_margin, no_settings from public.profiles order by created_at;
