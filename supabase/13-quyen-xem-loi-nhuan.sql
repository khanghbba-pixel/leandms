-- =====================================================================
-- LeanDMS bản 9.2 (06/12/2026): quyền "Xem lợi nhuận"
--   Khang chốt: Quản lý KHÔNG thấy giá vốn, lãi gộp, biên lợi nhuận, lời lỗ, giá trị tồn kho theo giá vốn.
--   Chỉ tài khoản Quản lý có cờ profiles.see_margin = true mới thấy (app ẩn theo cờ này).
--   Cờ chỉ người ĐANG có cờ bật / tắt cho người khác; không ai tự cấp cho mình qua app hay API.
--   Chạy trong SQL editor (không có phiên đăng nhập) thì được đổi tự do: dùng để cấp cờ lần đầu.
-- Chạy SAU 01 → 12. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Lưu ý: đây là ẩn trên giao diện. Bảng products.cost, order_items.unit_cost vẫn đọc được qua API
--   với mọi thành viên (như trước); muốn khoá hẳn ở máy chủ cần tách cột giá vốn sang bảng riêng (việc sau).
-- =====================================================================

alter table public.profiles add column if not exists see_margin boolean not null default false;

create or replace function public.guard_see_margin() returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := (select auth.uid());
begin
  if new.see_margin is not distinct from old.see_margin then return new; end if;
  -- SQL editor / máy chủ (không có người đăng nhập): cho đổi
  if v_uid is null then return new; end if;
  -- Tự tắt cờ của mình thì được; tự bật thì không
  if new.id = v_uid and new.see_margin = false then return new; end if;
  if new.id = v_uid then raise exception 'Không tự cấp quyền Xem lợi nhuận cho chính mình'; end if;
  if not exists (select 1 from public.profiles where id = v_uid and active and role = 'quan_ly' and see_margin) then
    raise exception 'Chỉ người đang có quyền Xem lợi nhuận mới bật, tắt quyền này';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_see_margin on public.profiles;
create trigger profiles_guard_see_margin before update on public.profiles for each row execute function public.guard_see_margin();

-- Cấp cờ lần đầu: sửa email rồi bỏ dấu -- ở dòng dưới, chạy 1 lần trong SQL editor.
-- update public.profiles set see_margin = true where email = 'EMAIL_CHU_DOANH_NGHIEP';

select email, full_name, role, see_margin from public.profiles order by created_at;
