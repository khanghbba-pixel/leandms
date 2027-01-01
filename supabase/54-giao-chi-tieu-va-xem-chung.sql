-- Bản 1.1.147 (GY_0127_515, 516), chạy sau file 53. Chạy lại được. Không sửa dữ liệu.
-- 1. Giao chỉ tiêu (của công ty, đội, sales) chỉ người trong app_settings.giao_cty. Người khác, kể cả Quản lý, chỉ lập kế hoạch khách, sản phẩm, nhóm hàng của chính mình. Chưa chọn ai thì mọi Quản lý như cũ.
do $$ declare c text := $c$(is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty()) or (scope = 'nhan_vien' and profile_id = (select auth.uid()) and dim in ('khach','product','nhom_sp')))$c$; begin
  drop policy if exists sales_goals_cty_them on public.sales_goals; drop policy if exists sales_goals_cty_sua on public.sales_goals; drop policy if exists sales_goals_cty_xoa on public.sales_goals;
  execute 'create policy sales_goals_cty_them on public.sales_goals as restrictive for insert to authenticated with check ' || c;
  execute 'create policy sales_goals_cty_sua on public.sales_goals as restrictive for update to authenticated using ' || c || ' with check ' || c;
  execute 'create policy sales_goals_cty_xoa on public.sales_goals as restrictive for delete to authenticated using ' || c;
end $$;
-- 2. Cả đội xem được kế hoạch của nhau, chỉ xem. Thay giới hạn đọc ở file 52 theo yêu cầu của người giao chỉ tiêu.
drop policy if exists sales_goals_select on public.sales_goals;
create policy sales_goals_select on public.sales_goals for select to authenticated using ((select public.is_member()));
insert into public.app_settings (key, value) values ('xem_ke_hoach_chung', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
