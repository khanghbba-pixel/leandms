-- Bản 1.1.66, thu hồi phiên toàn hệ thống, chạy sau 32-phien-dang-nhap.sql.
begin;

-- Tách truy cập auth.sessions khỏi schema API và giữ quyền chủ khi trial_setup chạy lại.
create schema if not exists leandms_session;
revoke all on schema leandms_session from public;
grant usage on schema leandms_session to authenticated;

create or replace function leandms_session.is_live()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = auth.uid()
  );
$$;

revoke all on function leandms_session.is_live() from public, anon;
grant execute on function leandms_session.is_live() to authenticated;

-- PostgREST gọi trước khi đọc/ghi để chặn cả access token chưa hết hạn.
create or replace function public.require_live_session()
returns void
language plpgsql stable security invoker
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' and not leandms_session.is_live() then
    raise sqlstate 'PT401' using message = 'Phiên đăng nhập đã kết thúc';
  end if;
end;
$$;

revoke all on function public.require_live_session() from public;
grant execute on function public.require_live_session() to anon, authenticated, service_role;

create or replace function leandms_session.revoke_members()
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Hai yêu cầu đồng thời: yêu cầu sau phải kiểm tra lại phiên của người bấm.
  perform pg_advisory_xact_lock(121326, 33);
  perform public.require_live_session();
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active) then
    raise sqlstate '42501' using message = 'Chỉ quản trị viên được đăng xuất tất cả người dùng';
  end if;
  if public.in_trial() then
    raise sqlstate '42501' using message = 'Tắt chế độ dùng thử trước khi đăng xuất tất cả người dùng';
  end if;

  -- Supabase xoá refresh token theo khoá ngoại của phiên.
  delete from auth.sessions where user_id in (select id from public.profiles);
  delete from public.user_sessions where user_id in (select id from public.profiles);
  delete from public.push_subs where profile_id in (select id from public.profiles);
end;
$$;

revoke all on function leandms_session.revoke_members() from public, anon;
grant execute on function leandms_session.revoke_members() to authenticated;

create or replace function public.sign_out_all_members()
returns void
language sql security invoker
set search_path = ''
as $$ select leandms_session.revoke_members(); $$;

revoke all on function public.sign_out_all_members() from public, anon, service_role;
grant execute on function public.sign_out_all_members() to authenticated;

-- Kho tệp đi qua Storage, không đi qua PostgREST.
drop policy if exists leandms_live_session on storage.objects;
create policy leandms_live_session on storage.objects as restrictive for all to authenticated
  using ((select leandms_session.is_live())) with check ((select leandms_session.is_live()));

alter role authenticator set pgrst.db_pre_request = 'public.require_live_session';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

select public.trial_setup();
commit;
