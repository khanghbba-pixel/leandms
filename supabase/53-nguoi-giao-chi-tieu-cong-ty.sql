-- Bản 1.1.144 (GY_0127_510), chạy sau file 52. Chạy lại được. Không sửa dữ liệu chỉ tiêu.
-- Chỉ người được chọn (app_settings.giao_cty = ["<id>", ...]) tạo, sửa, chia, xoá tổng chỉ tiêu công ty. Chưa chọn ai thì mọi Quản lý như cũ. Người khác vẫn xem được.

create or replace function public.duoc_giao_cty() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_manager() and coalesce((
    select jsonb_typeof(s.value) <> 'array' or jsonb_array_length(s.value) = 0 or s.value ? (auth.uid())::text
    from app_settings s where s.key = 'giao_cty'), true) $$;
revoke execute on function public.duoc_giao_cty() from public, anon;
grant execute on function public.duoc_giao_cty() to authenticated;

-- Chính sách siết thêm (restrictive): cộng với quyền đang có, không nới gì. Dòng dùng thử và việc dọn dùng thử của hệ thống thì bỏ qua
drop policy if exists sales_goals_cty_them on public.sales_goals;
create policy sales_goals_cty_them on public.sales_goals as restrictive for insert to authenticated
  with check (not (scope = 'cong_ty' and dim = 'tong') or is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty()));
drop policy if exists sales_goals_cty_sua on public.sales_goals;
create policy sales_goals_cty_sua on public.sales_goals as restrictive for update to authenticated
  using (not (scope = 'cong_ty' and dim = 'tong') or is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty()))
  with check (not (scope = 'cong_ty' and dim = 'tong') or is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty()));
drop policy if exists sales_goals_cty_xoa on public.sales_goals;
create policy sales_goals_cty_xoa on public.sales_goals as restrictive for delete to authenticated
  using (not (scope = 'cong_ty' and dim = 'tong') or is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty()));

-- Danh sách này chỉ người trong danh sách hoặc tài khoản quản trị đổi được, kẻo Quản lý khác tự thêm mình vào
create or replace function public.khoa_giao_cty() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and ((tg_op <> 'INSERT' and old.key = 'giao_cty') or (tg_op <> 'DELETE' and new.key = 'giao_cty'))
     and not exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin' and p.active)   -- quản trị luôn đổi được, kể cả khi bị bật nhầm cờ
     and (not public.duoc_giao_cty() or coalesce((select p.no_settings from profiles p where p.id = auth.uid()), false)) then   -- Quản lý bị tắt quyền Cài đặt thì không đổi được mục này
    raise exception 'Chỉ người đang giao chỉ tiêu công ty mới đổi được mục này';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.khoa_giao_cty() from public, anon, authenticated;
drop trigger if exists app_settings_khoa_giao_cty on public.app_settings;
create trigger app_settings_khoa_giao_cty before insert or update or delete on public.app_settings for each row execute function public.khoa_giao_cty();

-- Vai trò quản trị: chỉ quản trị đang hoạt động mới trao, gỡ, khoá tài khoản hoặc đổi quyền Cài đặt của tài khoản quản trị. Trước đây Quản lý nào cũng tự đổi mình thành quản trị được, lách qua mọi khoá dựa trên vai trò này
create or replace function public.khoa_vai_quan_tri() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and ((new.role is distinct from old.role and 'admin' in (new.role, old.role))
       or (old.role = 'admin' and (new.active, new.no_settings, new.id) is distinct from (old.active, old.no_settings, old.id)))
     and not exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin' and p.active) then
    raise exception 'Chỉ tài khoản quản trị mới trao, gỡ vai trò quản trị hoặc khoá tài khoản quản trị';
  end if;
  return new;
end $$;
revoke execute on function public.khoa_vai_quan_tri() from public, anon, authenticated;
drop trigger if exists profiles_khoa_quan_tri on public.profiles;
create trigger profiles_khoa_quan_tri before update on public.profiles for each row execute function public.khoa_vai_quan_tri();

select public.trial_setup();
