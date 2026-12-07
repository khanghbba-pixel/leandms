-- Bản 1.1.49, module Sức khoẻ & Dung lượng hệ thống chỉ dành cho Admin, chạy sau 30-bao-mat-toi-uu-odoo.sql
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'quan_ly', 'nhan_vien'));

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('admin', 'quan_ly')
  );
$$;

create or replace function public.system_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public, storage, pg_catalog
as $$
declare
  v_is_admin boolean;
  v_db_bytes bigint;
  v_st_bytes bigint;
  v_buckets jsonb;
  v_tables jsonb;
  v_workload jsonb;
begin
  select exists(
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and active
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Chỉ Admin mới được xem chỉ số hệ thống';
  end if;

  select pg_database_size(current_database()) into v_db_bytes;

  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0)
  into v_st_bytes
  from storage.objects;

  select coalesce(jsonb_agg(row_to_json(b) order by b.bytes desc), '[]'::jsonb)
  into v_buckets
  from (
    select
      bucket_id,
      count(*)::bigint as files,
      coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0)::bigint as bytes
    from storage.objects
    group by bucket_id
  ) b;

  select coalesce(jsonb_agg(row_to_json(t) order by t.bytes desc), '[]'::jsonb)
  into v_tables
  from (
    select
      relname as name,
      greatest(n_live_tup, 0)::bigint as rows,
      pg_total_relation_size(relid)::bigint as bytes
    from pg_stat_user_tables
    where schemaname = 'public'
    order by pg_total_relation_size(relid) desc
    limit 16
  ) t;

  select jsonb_build_object(
    'active_users', (select count(*) from public.profiles where active),
    'orders_24h', (select count(*) from public.orders where created_at >= now() - interval '24 hours'),
    'orders_7d', (select count(*) from public.orders where created_at >= now() - interval '7 days'),
    'pickings_24h', (select count(*) from public.pickings where created_at >= now() - interval '24 hours'),
    'pickings_7d', (select count(*) from public.pickings where created_at >= now() - interval '7 days'),
    'payments_24h', (select count(*) from public.payments where created_at >= now() - interval '24 hours'),
    'feedback_total', (select count(*) from public.feedback),
    'feedback_open', (select count(*) from public.feedback where status in ('moi','duyet','cho_xac_nhan','nguoi_dung_phan_hoi')),
    'replies_24h', (select count(*) from public.feedback_replies where created_at >= now() - interval '24 hours'),
    'messages_24h', (select count(*) from public.messages where created_at >= now() - interval '24 hours'),
    'notifications_unread', (select count(*) from public.notifications where not read),
    'measured_at', now()
  ) into v_workload;

  return jsonb_build_object(
    'db_bytes', coalesce(v_db_bytes, 0),
    'db_limit_bytes', 524288000,
    'storage_bytes', coalesce(v_st_bytes, 0),
    'storage_limit_bytes', 1073741824,
    'buckets', v_buckets,
    'tables', v_tables,
    'workload', v_workload
  );
end;
$$;

revoke all on function public.system_metrics() from public;
grant execute on function public.system_metrics() to authenticated;

select public.trial_setup();
