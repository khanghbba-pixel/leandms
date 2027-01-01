-- Bản 1.1.147 (GY_0127_515 đến 518), chạy sau file 53. Chạy lại được. Không sửa dữ liệu.
-- 1. Giao chỉ tiêu (của công ty, đội, sales) chỉ người trong app_settings.giao_cty. Người khác, kể cả Quản lý, chỉ lập kế hoạch khách, sản phẩm, nhóm hàng của chính mình. Chưa chọn ai thì mọi Quản lý như cũ.
-- Phần tự lập theo đúng luật của nhân viên (file 51): dòng do chính mình tạo, khách mình phụ trách, không gắn vào dưới chỉ tiêu người khác.
-- Còn chỉ tiêu gắn vào đội, sản phẩm, hãng, danh mục hay không: chạy bằng quyền máy chủ để thấy cả dòng người gọi không được xem
create or replace function public.con_chi_tieu(p_cot text, p_id bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sales_goals g where not g.is_trial and p_id = case p_cot when 'team_id' then g.team_id when 'product_id' then g.product_id when 'brand_id' then g.brand_id when 'categ_id' then g.categ_id end) $$;
revoke execute on function public.con_chi_tieu(text, bigint) from public, anon;
grant execute on function public.con_chi_tieu(text, bigint) to authenticated;
do $$ declare
  mo text := $c$is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty())$c$;
  cua text := $c$(created_by = (select auth.uid()) and scope = 'nhan_vien' and profile_id = (select auth.uid()) and dim in ('khach','product','nhom_sp'))$c$;
  ghi text := $c$(created_by = (select auth.uid()) and public.ke_hoach_cua_toi(scope, profile_id, dim, customer_id, product_id, nhom_sp, parent_id))$c$;
  b text; cot text;
begin
  drop policy if exists sales_goals_cty_them on public.sales_goals; drop policy if exists sales_goals_cty_sua on public.sales_goals; drop policy if exists sales_goals_cty_xoa on public.sales_goals;
  execute format('create policy sales_goals_cty_them on public.sales_goals as restrictive for insert to authenticated with check (%s or %s)', mo, ghi);
  execute format('create policy sales_goals_cty_sua on public.sales_goals as restrictive for update to authenticated using (%s or %s) with check (%s or %s)', mo, cua, mo, ghi);
  execute format('create policy sales_goals_cty_xoa on public.sales_goals as restrictive for delete to authenticated using (%s or %s)', mo, cua);
  -- Xoá đội, sản phẩm, hãng, danh mục thì chỉ tiêu gắn vào nó mất theo, nên khi còn chỉ tiêu thì chỉ người được giao mới xoá được
  foreach b in array array['sales_teams:team_id','products:product_id','brands:brand_id','product_categories:categ_id'] loop
    cot := split_part(b, ':', 2); b := split_part(b, ':', 1);
    execute format('drop policy if exists %I on public.%I', b || '_con_chi_tieu', b);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (current_user = ''leandms_app'' or (select public.duoc_giao_cty()) or not public.con_chi_tieu(%L, id))', b || '_con_chi_tieu', b, cot);
  end loop;
end $$;
-- 2. Cả đội xem được tổng chỉ tiêu của nhau, chỉ xem. Khách và sản phẩm mục tiêu của từng sales thì chỉ chính họ, người trong giao_cty và quản trị đọc được. Thay giới hạn đọc ở file 52 theo yêu cầu của người giao chỉ tiêu.
drop policy if exists sales_goals_select on public.sales_goals;
create policy sales_goals_select on public.sales_goals for select to authenticated using ((select public.is_member()));
-- Quy tắc ghi cũ của Quản lý (for all) cũng mở quyền đọc, nên phần chi tiết phải chặn bằng chính sách siết thêm
drop policy if exists sales_goals_khach_xem on public.sales_goals;
create policy sales_goals_khach_xem on public.sales_goals as restrictive for select to authenticated using (
  dim = 'tong' or is_trial or current_user = 'leandms_app' or (select public.duoc_giao_cty())
  or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
  or (scope = 'nhan_vien' and profile_id = (select auth.uid()))
  or (scope <> 'nhan_vien' and (dim <> 'khach' or exists (select 1 from public.customers c where c.id = sales_goals.customer_id and c.salesperson_id = (select auth.uid())))));
insert into public.app_settings (key, value) values ('xem_ke_hoach_chung', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
-- 3. Nhật ký chỉnh sửa của chỉ tiêu cũng chỉ người xem được chỉ tiêu đó mới đọc được
drop policy if exists audit_log_chi_tieu on public.audit_log;
create policy audit_log_chi_tieu on public.audit_log as restrictive for select to authenticated using (
  model <> 'sales_goals' or current_user = 'leandms_app' or (select public.duoc_giao_cty())
  or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
  or exists (select 1 from public.sales_goals g where g.id = audit_log.res_id));
select public.trial_setup();
