-- Bản 1.1.5: check-in phải có check-out (ticket GY-1226-005). Chạy sau 01..17, chạy lại nhiều lần không sao.
--
-- Trước đây (03/12/2026) chỉ check-in, máy chủ chặn mọi thay đổi giờ check-out. Từ bản này:
-- - Nhân viên check-out lượt của mình đúng 1 lần: giờ check-out lấy giờ máy chủ, kèm toạ độ lúc rời đi (nếu có).
-- - Đã check-out thì không đổi giờ / vị trí check-out nữa; kết quả và ghi chú vẫn sửa được như cũ.
-- - Không sửa giờ, GPS, ảnh, khách của lần check-in (như cũ). Quản lý sửa được hết (như cũ).
-- Không bắt buộc check-out mới tính KPI: lượt hợp lệ vẫn là lượt check-in có GPS và ảnh.

create or replace function public.guard_sales_visit() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() then return new; end if;
  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then raise exception 'Chỉ ghi được viếng thăm của chính mình'; end if;
    new.check_in_at := now(); new.visit_date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
    new.check_out_at := null; new.out_lat := null; new.out_lng := null;
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id or new.customer_id is distinct from old.customer_id or new.check_in_at is distinct from old.check_in_at
     or new.in_lat is distinct from old.in_lat or new.in_lng is distinct from old.in_lng or new.photo is distinct from old.photo or new.visit_date is distinct from old.visit_date then
    raise exception 'Chỉ sửa được kết quả, ghi chú và check-out của lượt check-in';
  end if;
  if old.check_out_at is not null then
    if new.check_out_at is distinct from old.check_out_at or new.out_lat is distinct from old.out_lat or new.out_lng is distinct from old.out_lng then
      raise exception 'Lượt này đã check-out lúc %, không check-out lại được', to_char(old.check_out_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM');
    end if;
  elsif new.check_out_at is not null then
    new.check_out_at := now();                       -- giờ máy chủ, không tin giờ trên máy
  else
    new.out_lat := null; new.out_lng := null;        -- chưa check-out thì chưa có vị trí rời đi
  end if;
  if (new.out_lat is null) <> (new.out_lng is null) then raise exception 'Vị trí check-out cần đủ vĩ độ và kinh độ'; end if;
  return new;
end $$;

-- ===== Quản lý bật dùng thử cho từng người (app_settings.trial_force = ["<id>", ...]) =====
-- App tự bật trên máy người đó; máy chủ cũng coi họ là đang dùng thử dù yêu cầu không kèm header,
-- nên xoá cài đặt trên máy cũng không ghi được vào dữ liệu thật. app_settings chỉ Quản lý ghi được (như cũ).
create or replace function public.in_trial() returns boolean language sql stable set search_path = public as $$
  select coalesce((nullif(current_setting('request.headers', true), '')::json ->> 'x-leandms-trial') = '1', false)
      or (auth.uid() is not null and exists (
            select 1 from public.app_settings s, jsonb_array_elements_text(case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) v
            where s.key = 'trial_force' and v = auth.uid()::text))
$$;
grant execute on function public.in_trial() to anon, authenticated, service_role;

-- Quy tắc từ bản 1.1.4: file SQL mới tạo bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
