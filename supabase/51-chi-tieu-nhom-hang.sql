-- Bản 1.1.136, chạy sau file 50. Chạy lại được.
-- Đặt chỉ tiêu theo nhóm hàng lập kế hoạch (anh Hai trả lời câu 4 ngày 31/12/2026). Mỗi sản phẩm thuộc một nhóm; danh sách nhóm ở app_settings.nhom_sp.

alter table public.products add column if not exists nhom_sp text not null default '';
alter table public.sales_goals add column if not exists nhom_sp text not null default '';
create index if not exists products_nhom_sp_idx on public.products (nhom_sp);

-- Thêm chiều "nhom_sp" vào hai ràng buộc cũ của bảng chỉ tiêu (tên do Postgres tự đặt nên tìm theo nội dung)
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.sales_goals'::regclass and contype = 'c'
    and (pg_get_constraintdef(oid) ~ 'dim = ANY' or pg_get_constraintdef(oid) ~ 'categ_id IS NOT NULL') loop
    execute format('alter table public.sales_goals drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.sales_goals add constraint sales_goals_dim_check check (dim in ('tong','brand','categ','product','nhom_sp','tinh','khach'));
alter table public.sales_goals add constraint sales_goals_check_dim check (
  dim = 'tong' or (dim = 'brand' and brand_id is not null) or (dim = 'categ' and categ_id is not null) or (dim = 'product' and product_id is not null)
  or (dim = 'nhom_sp' and nhom_sp <> '') or (dim = 'tinh' and province <> '') or (dim = 'khach' and customer_id is not null));

-- Nhân viên tự đặt được mục tiêu nhóm hàng của chính mình, như khách và sản phẩm.
-- Siết thêm so với file 50: kỳ nhỏ chỉ được nằm dưới mục tiêu do CHÍNH người đó lập, đúng cùng khách, sản phẩm, nhóm hàng. Không chen vào mục tiêu Quản lý giao.
create or replace function public.ke_hoach_cua_toi(p_scope text, p_profile uuid, p_dim text, p_customer bigint, p_product bigint, p_nhom text, p_parent bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_member() and p_scope = 'nhan_vien' and p_profile = auth.uid() and p_dim in ('khach','product','nhom_sp')
     and (p_dim <> 'khach' or exists (select 1 from customers c where c.id = p_customer and c.salesperson_id = auth.uid()))
     and (p_parent is null or exists (select 1 from sales_goals g where g.id = p_parent and g.created_by = auth.uid() and g.scope = 'nhan_vien' and g.profile_id = auth.uid() and g.dim = p_dim
       and g.customer_id is not distinct from p_customer and g.product_id is not distinct from p_product and g.nhom_sp = p_nhom)) $$;
revoke execute on function public.ke_hoach_cua_toi(text, uuid, text, bigint, bigint, text, bigint) from public, anon;
grant execute on function public.ke_hoach_cua_toi(text, uuid, text, bigint, bigint, text, bigint) to authenticated;
drop policy if exists sales_goals_nv_them on public.sales_goals;
create policy sales_goals_nv_them on public.sales_goals for insert to authenticated
  with check (created_by = auth.uid() and public.ke_hoach_cua_toi(scope, profile_id, dim, customer_id, product_id, nhom_sp, parent_id));
drop policy if exists sales_goals_nv_sua on public.sales_goals;
create policy sales_goals_nv_sua on public.sales_goals for update to authenticated
  using (created_by = auth.uid() and scope = 'nhan_vien' and profile_id = auth.uid() and dim in ('khach','product','nhom_sp'))
  with check (created_by = auth.uid() and public.ke_hoach_cua_toi(scope, profile_id, dim, customer_id, product_id, nhom_sp, parent_id));
drop policy if exists sales_goals_nv_xoa on public.sales_goals;
create policy sales_goals_nv_xoa on public.sales_goals for delete to authenticated using (created_by = auth.uid() and scope = 'nhan_vien' and profile_id = auth.uid() and dim in ('khach','product','nhom_sp'));
-- Hàm bản cũ (5 tham số, file 50) không còn chính sách nào dùng
drop function if exists public.ke_hoach_cua_toi(text, uuid, text, bigint, bigint);

select public.trial_setup();
