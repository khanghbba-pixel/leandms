-- Bản 1.1.24 (06/12/2026): thông báo theo chủ đề + đẩy thông báo lên điện thoại (Web Push, miễn phí).
-- Chạy sau 01..23. Chạy lại nhiều lần không sao. Không xoá dữ liệu.
--
-- 1. Mỗi thông báo có chủ đề (cột topic):
--      viec      Việc của tôi: giao việc, nhắc tên, duyệt giá, báo xong việc
--      theo_doi  Chứng từ tôi theo dõi: tin nhắn, thay đổi trên chứng từ mình tạo, mình theo dõi
--      don_hang  Đơn hàng toàn công ty: đơn chốt, xuất kho, đã giao, huỷ (chỉ Quản lý)
--      gop_y     Góp ý: góp ý mới (Quản lý), đổi trạng thái, trả lời (người góp ý và Quản lý)
--      thu_chi   Thu chi: phiếu thu, phiếu chi mới (chỉ Quản lý)
--      he_thong  Tin hệ thống (gửi thử), luôn bật
-- 2. notify_prefs: mỗi người tự bật, tắt từng chủ đề, riêng "trong app" và "đẩy lên điện thoại". Chưa chọn thì theo mặc định ở trên.
--    Tắt "trong app" thì không tạo thông báo, nên cũng không đẩy.
-- 3. push_subs: máy nào bật nhận thông báo đẩy thì lưu địa chỉ nhận ở đây (chỉ máy chủ thông báo của Google, Apple, Mozilla, Microsoft).
-- 4. Có thông báo mới mà người nhận có máy đã bật và chủ đề cho phép đẩy: gọi ngay hàm máy chủ day-thong-bao (pg_net),
--    dùng khoá leandms_cron_secret trong vault như cron Telegram. Hàm gửi bằng khoá VAPID (biến môi trường của hàm).

-- ===== 1. Cột chủ đề =====
alter table public.notifications add column if not exists topic text not null default '';
create index if not exists notifications_profile_at_idx on public.notifications (profile_id, created_at desc);

-- ===== 2. Lựa chọn của từng người =====
create table if not exists public.notify_prefs (
  profile_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  topic text not null check (topic in ('viec', 'theo_doi', 'don_hang', 'gop_y', 'thu_chi')),
  in_app boolean not null default true,
  push boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (profile_id, topic)
);
alter table public.notify_prefs enable row level security;
drop policy if exists notify_prefs_own on public.notify_prefs;
create policy notify_prefs_own on public.notify_prefs for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid() and public.is_member());

-- ===== 3. Máy nhận thông báo đẩy =====
create table if not exists public.push_subs (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text not null default '',
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);
create index if not exists push_subs_profile_idx on public.push_subs (profile_id);
alter table public.push_subs enable row level security;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for select to authenticated using (profile_id = auth.uid());
revoke insert, update, delete on public.push_subs from anon, authenticated;

-- Hàm máy chủ chạy bằng leandms_app (SQL 17) vẫn đọc ghi được 2 bảng mới
do $$ declare t text; begin
  if exists (select 1 from pg_roles where rolname = 'leandms_app') then
    foreach t in array array['notify_prefs', 'push_subs'] loop
      execute format('grant all on public.%I to leandms_app', t);
      if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'app_all') then
        execute format('create policy app_all on public.%I for all to leandms_app using (true) with check (true)', t);
      end if;
    end loop;
  end if;
end $$;

-- ===== 4. Có nhận chủ đề này không =====
create or replace function public.notify_on(p_profile uuid, p_topic text, p_channel text) returns boolean
language sql stable security definer set search_path = public as $$
  -- Đơn hàng toàn công ty, Thu chi: chỉ Quản lý nhận (nhân viên tự bật cũng không nhận)
  select case when p_topic in ('don_hang', 'thu_chi') and not exists (select 1 from profiles p where p.id = p_profile and p.role = 'quan_ly') then false
    else coalesce((select case when p_channel = 'push' then n.in_app and n.push else n.in_app end from notify_prefs n where n.profile_id = p_profile and n.topic = p_topic), true) end
$$;
revoke execute on function public.notify_on(uuid, text, text) from public, anon;
grant execute on function public.notify_on(uuid, text, text) to authenticated;

-- Gắn chủ đề, bỏ thông báo người nhận đã tắt
create or replace function public.notif_topic() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.topic, '') = '' then
    new.topic := case
      when new.kind in ('activity', 'activity_done', 'note') then 'viec'
      when new.model = 'feedback' then 'gop_y'
      when new.model = 'payment' then 'thu_chi'
      else 'theo_doi' end;
  end if;
  if not public.notify_on(new.profile_id, new.topic, 'app') then return null; end if;
  return new;
end $$;
drop trigger if exists notif_topic_b on public.notifications;
create trigger notif_topic_b before insert on public.notifications for each row execute function public.notif_topic();

update public.notifications set topic = case
    when kind in ('activity', 'activity_done', 'note') then 'viec'
    when model = 'feedback' then 'gop_y'
    when model = 'payment' then 'thu_chi'
    else 'theo_doi' end
  where topic = '';

-- ===== 5. Nguồn thông báo mới =====
create or replace function public.vnd(p numeric) returns text language sql immutable as $$
  select replace(to_char(coalesce(p, 0), 'FM999,999,999,999,990'), ',', '.') || 'đ'
$$;

-- Đơn hàng toàn công ty: chốt, xuất kho, đã giao, huỷ. Người theo dõi đơn đã nhận tin thay đổi (chủ đề theo_doi) thì không gửi trùng.
create or replace function public.notif_order() returns trigger language plpgsql security definer set search_path = public as $$
declare v_txt text; v_actor uuid; v_sales text;
begin
  if new.is_trial then return null; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  v_txt := case new.status when 'da_xac_nhan' then 'Đã chốt đơn' when 'dang_giao' then 'Đã xuất kho' when 'hoan_tat' then 'Đã giao xong'
    when 'huy' then 'Đã huỷ đơn' end;
  if v_txt is null then return null; end if;
  v_actor := coalesce(auth.uid(), new.updated_by, new.created_by);
  select full_name into v_sales from profiles where id = coalesce(new.salesperson_id, new.created_by);
  insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id, topic)
  select p.id, 'order', new.id, new.code || ' · ' || new.partner_name, 'order',
         v_txt || ' · ' || public.vnd(new.total) || coalesce(' · NV ' || nullif(v_sales, ''), ''), v_actor, 'don_hang'
  from profiles p
  where p.active and p.role = 'quan_ly' and p.id is distinct from v_actor and public.notify_on(p.id, 'don_hang', 'app')
    and not exists (select 1 from followers f where f.model = 'order' and f.res_id = new.id and f.profile_id = p.id);
  return null;
end $$;
drop trigger if exists notif_order_a on public.orders;
create trigger notif_order_a after insert or update of status on public.orders for each row execute function public.notif_order();

-- Thu chi: phiếu mới
create or replace function public.notif_payment() returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid := coalesce(auth.uid(), new.created_by);
begin
  if new.is_trial then return null; end if;
  insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id, topic)
  select p.id, 'payment', new.id, coalesce(nullif(new.code, ''), 'Phiếu') || coalesce(' · ' || nullif(new.partner_name, ''), ''), 'payment',
         case when new.direction = 'chi' then 'Phiếu chi ' else 'Phiếu thu ' end || public.vnd(new.amount)
           || case new.method when 'tien_mat' then ' · Tiền mặt' when 'chuyen_khoan' then ' · Chuyển khoản' else '' end, v_actor, 'thu_chi'
  from profiles p
  where p.active and p.role = 'quan_ly' and p.id is distinct from v_actor and public.notify_on(p.id, 'thu_chi', 'app');
  return null;
end $$;
drop trigger if exists notif_payment_a on public.payments;
create trigger notif_payment_a after insert on public.payments for each row execute function public.notif_payment();

-- Góp ý: mới (Quản lý), đổi trạng thái (người góp ý + Quản lý), trả lời (người góp ý + Quản lý). Nạp dữ liệu cũ từ SQL Editor (không có người đăng nhập) thì không báo.
create or replace function public.notif_feedback() returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid := auth.uid(); v_txt text; v_name text;
begin
  if v_actor is null or new.is_trial then return null; end if;
  if tg_op = 'INSERT' then
    v_txt := 'Góp ý mới: ' || coalesce(nullif(new.title, ''), left(new.body, 80));
  elsif new.status is distinct from old.status then
    v_txt := case new.status when 'da_lam' then 'Đã thực hiện' when 'tu_choi' then 'Không duyệt' when 'duyet' then 'Đã duyệt' else 'Mở lại' end
      || ': ' || coalesce(nullif(new.title, ''), left(new.body, 80));
  else return null; end if;
  v_name := coalesce(nullif(new.code, ''), 'Góp ý #' || new.id) || coalesce(' · ' || nullif(new.module, ''), '');
  insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id, topic)
  select p.id, 'feedback', new.id, v_name, 'feedback', v_txt, v_actor, 'gop_y'
  from profiles p
  where p.active and p.id <> v_actor and (p.role = 'quan_ly' or (tg_op = 'UPDATE' and p.id = new.created_by));
  return null;
end $$;
drop trigger if exists notif_feedback_a on public.feedback;
create trigger notif_feedback_a after insert or update of status on public.feedback for each row execute function public.notif_feedback();

create or replace function public.notif_feedback_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid := auth.uid(); f feedback;
begin
  if v_actor is null then return null; end if;
  select * into f from feedback where id = new.feedback_id;
  if not found or f.is_trial then return null; end if;
  insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id, topic)
  select p.id, 'feedback', f.id, coalesce(nullif(f.code, ''), 'Góp ý #' || f.id) || coalesce(' · ' || nullif(f.module, ''), ''), 'feedback',
         'Trả lời: ' || left(new.body, 200), v_actor, 'gop_y'
  from profiles p
  where p.active and p.id <> v_actor and (p.role = 'quan_ly' or p.id = f.created_by);
  return null;
end $$;
drop trigger if exists notif_feedback_reply_a on public.feedback_replies;
create trigger notif_feedback_reply_a after insert on public.feedback_replies for each row execute function public.notif_feedback_reply();

-- ===== 6. Đẩy lên điện thoại =====
-- Gọi hàm máy chủ day-thong-bao ngay khi có thông báo (gửi sau khi giao dịch ghi xong). Lỗi gọi thì bỏ qua, không làm hỏng thao tác chính.
create or replace function public.notif_push() returns trigger language plpgsql security definer set search_path = public as $$
declare v_secret text;
begin
  if new.is_trial then return null; end if;
  if not exists (select 1 from push_subs s join profiles p on p.id = s.profile_id and p.active where s.profile_id = new.profile_id) then return null; end if;
  if new.topic <> 'he_thong' and not public.notify_on(new.profile_id, new.topic, 'push') then return null; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'leandms_cron_secret';
  if v_secret is null then return null; end if;
  perform net.http_post(
    url := 'https://seqagrlkabpgmbdrewvw.supabase.co/functions/v1/day-thong-bao',
    body := jsonb_build_object('id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-leandms-cron', v_secret),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  return null;
end $$;
drop trigger if exists notif_push_a on public.notifications;
create trigger notif_push_a after insert on public.notifications for each row execute function public.notif_push();

-- Bật / tắt nhận trên máy này. Chỉ nhận địa chỉ của máy chủ thông báo chính thức (không cho hàm gửi đi nơi khác).
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
     or length(p_endpoint) > 1000 then
    raise exception 'Trình duyệt này không hỗ trợ nhận thông báo đẩy';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,30}$' then
    raise exception 'Khoá nhận thông báo không hợp lệ';
  end if;
  insert into push_subs (profile_id, endpoint, p256dh, auth, device) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_device, ''), 120))
  on conflict (endpoint) do update set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
    device = excluded.device, fail_count = 0;
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and profile_id = auth.uid();
$$;

-- Gửi thử cho chính mình
create or replace function public.push_test() returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  insert into notifications (profile_id, kind, body, author_id, topic, res_name)
  values (auth.uid(), 'test', 'Thông báo đẩy đã chạy trên máy này.', auth.uid(), 'he_thong', 'Gửi thử');
end $$;

do $$ declare f text; begin
  foreach f in array array['public.push_subscribe(text, text, text, text)', 'public.push_unsubscribe(text)', 'public.push_test()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.notif_push() from public, anon, authenticated;

-- Kiểm tra: phải ra 3 dòng true
select to_regclass('public.notify_prefs') is not null as co_bang_chon,
       to_regclass('public.push_subs') is not null as co_bang_may,
       exists (select 1 from pg_trigger where tgname = 'notif_push_a') as co_trigger_day;
