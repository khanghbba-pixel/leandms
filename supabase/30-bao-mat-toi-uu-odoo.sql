-- Bản 1.1.44, học bảo mật và tối ưu từ Odoo 19.0, chạy sau 29-gop-y-nguoi-dung-phan-hoi.sql
-- 1. Bảo mật Storage (học ir_attachment.py): đặt whitelist MIME an toàn cho bucket chatter và gop-y (chặn HTML, SVG, JS, XML để chống Stored XSS).
-- 2. Bảo mật Least Privilege (học ir.model.access): thu hồi quyền EXECUTE trực tiếp của public/anon/authenticated trên các hàm trigger security definer mới (SQL 21-29).
-- 3. Tối ưu Index (học index=True Odoo ORM): thêm composite index cho notifications, feedback và orders.

do $$
declare
  safe_mimes text[] := array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf',
    'text/plain', 'text/csv',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip', 'application/x-zip-compressed'
  ];
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets
       set allowed_mime_types = safe_mimes,
           file_size_limit = coalesce(file_size_limit, 10485760)
     where id in ('chatter', 'gop-y');
  end if;
end $$;

do $$
declare
  fn text;
  trig_fns text[] := array[
    'public.feedback_guard()',
    'public.notif_topic()',
    'public.notif_order()',
    'public.notif_payment()',
    'public.notif_feedback()',
    'public.notif_feedback_reply()',
    'public.feedback_reply_auto_status()'
  ];
begin
  foreach fn in array trig_fns loop
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', fn);
    end if;
  end loop;
end $$;

create index if not exists notifications_profile_created_idx on public.notifications (profile_id, created_at desc);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists orders_status_date_idx on public.orders (status, order_date desc);

notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: gọi lại trial_setup() ở cuối file SQL mới
do $$ begin
  if to_regprocedure('public.trial_setup()') is not null then perform public.trial_setup(); end if;
end $$;
