-- Bản 1.1.61, quản lý phiên đăng nhập và thiết bị của từng thành viên, chạy sau 31-he-thong-chi-so.sql
create table if not exists public.user_sessions (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_id text not null,
  device_label text not null default '',
  platform text not null default '',
  browser text not null default '',
  screen text not null default '',
  app_version text not null default '',
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  is_trial boolean not null default false,
  unique (user_id, device_id)
);

create index if not exists idx_user_sessions_user_last on public.user_sessions (user_id, last_seen_at desc);

alter table public.user_sessions enable row level security;

drop policy if exists user_sessions_select on public.user_sessions;
create policy user_sessions_select on public.user_sessions
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active)
  );

drop policy if exists user_sessions_insert on public.user_sessions;
create policy user_sessions_insert on public.user_sessions
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists user_sessions_update on public.user_sessions;
create policy user_sessions_update on public.user_sessions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists user_sessions_delete on public.user_sessions;
create policy user_sessions_delete on public.user_sessions
  for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active)
  );

create or replace function public.touch_session(
  p_device_id text,
  p_device_label text default '',
  p_platform text default '',
  p_browser text default '',
  p_screen text default '',
  p_app_version text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or coalesce(trim(p_device_id), '') = '' then
    return;
  end if;
  insert into public.user_sessions (user_id, device_id, device_label, platform, browser, screen, app_version, last_seen_at)
  values (v_uid, left(trim(p_device_id), 80), left(coalesce(p_device_label, ''), 160), left(coalesce(p_platform, ''), 60), left(coalesce(p_browser, ''), 60), left(coalesce(p_screen, ''), 40), left(coalesce(p_app_version, ''), 30), now())
  on conflict (user_id, device_id) do update set
    device_label = excluded.device_label,
    platform = excluded.platform,
    browser = excluded.browser,
    screen = excluded.screen,
    app_version = excluded.app_version,
    last_seen_at = now();
end;
$$;

revoke all on function public.touch_session(text, text, text, text, text, text) from public;
grant execute on function public.touch_session(text, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

select public.trial_setup();
