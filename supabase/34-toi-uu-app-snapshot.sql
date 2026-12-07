-- Bản 1.1.66, gom ảnh chụp dữ liệu một lượt, chạy sau 33-dang-xuat-toan-bo.sql.
create or replace function public.app_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  tabs text[] := array['profiles','customers','suppliers','products','orders','order_items','purchases','purchase_items','pickings','picking_items',
                       'stock_counts','count_items','payments','stock_moves','period_closings','discount_rules','agents','commission_plans','order_commissions','app_settings',
                       'locations','picking_ops','brands','pricelists','pricelist_items','order_stages','customer_stages','warranty_claims','feedback','product_categories',
                       'sales_visits','sales_targets','payroll_runs','inventory_counts','activities','messages','followers','notifications','invoice_requests',
                       'customer_markets','customer_photos','sales_programs','program_joins','sales_teams','sales_team_members','sales_goals','master_items'];
  ords text[] := array['created_at','name','name','name','id','id','id','id','id','id',
                       'id','id','id','id','to_date','id','name','id','id','key',
                       'code','id','name','name','id','at','at','id','created_at','name',
                       'check_in_at','month','month','id','due_date','created_at','id','created_at','id',
                       'seen_date','taken_at','id','id','name','id','date_from','seq'];
  statement text;
  snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập'; end if;
  -- Chỉ tham chiếu bảng đã cài. Mỗi nhánh vẫn sắp xếp như bản cũ và chịu RLS của người gọi.
  select string_agg(format(
    'select %L as k, coalesce(jsonb_agg(to_jsonb(x) order by x.%I nulls last, x.%I), ''[]''::jsonb) as v from public.%I x',
    t, o, case when t = 'app_settings' then 'key' else 'id' end, t
  ), ' union all ' order by n)
  into statement
  from unnest(tabs, ords) with ordinality as src(t, o, n)
  where to_regclass('public.' || t) is not null;

  if statement is null then return '{}'::jsonb; end if;
  execute 'select jsonb_object_agg(k, v) from (' || statement || ') snapshot_tables' into snapshot;
  return snapshot;
end $$;

revoke execute on function public.app_snapshot() from public, anon;
grant execute on function public.app_snapshot() to authenticated;
notify pgrst, 'reload schema';
