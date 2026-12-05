-- =====================================================================
-- LeanDMS bản 9.0 (05/12/2026): khách hàng 360 mở rộng, chính sách công nợ, chương trình bán hàng, đội bán hàng, giao doanh số
--   1. customer_markets: thông tin thị trường do Sales ghi (khách đang mua của NCC nào, brand nào, sản phẩm chủ lực, giá, số lượng theo kỳ)
--   2. customer_photos: ảnh cửa hàng theo dòng thời gian (ngoài ảnh check-in)
--   3. Chính sách công nợ (app_settings.debt_policy): hạn mức, số ngày được nợ mặc định và theo nhóm khách;
--      chế độ "chan": nhân viên không chốt được đơn khi khách vượt hạn mức hoặc có nợ quá hạn (Quản lý vẫn chốt được)
--   4. sales_programs + program_joins: chương trình bán hàng / khuyến mãi (kiểu Odoo), khách tham gia, đơn áp dụng.
--      Chiết khấu của chương trình đang chạy được tính là "được phép" khi xét duyệt giá
--   5. sales_teams + sales_team_members: đội bán hàng
--   6. sales_goals: giao doanh số năm > quý > tháng > tuần, cho công ty / đội / nhân viên,
--      theo tổng, brand, danh mục, sản phẩm, thị trường (tỉnh) hoặc khách hàng mục tiêu.
--      Chỉ tiêu tháng tổng của 1 nhân viên tự ghi sang sales_targets (bảng lương) nếu tháng chưa chốt lương
--      và Quản lý chưa nhập tay số khác ở trang KPI
--   0. Khách: loại hình Cá nhân / Hộ kinh doanh / Công ty, ngày sinh, mã khách tự sinh KH00001;
--      master_items: danh mục cấu hình được (nhóm khách kèm hạn mức nợ, nguồn khách, chành xe kèm SĐT, địa chỉ)
--   7. app_snapshot thêm các bảng mới; res_name hiểu 'program'
-- Chạy SAU 01 → 10. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 0. Hồ sơ khách: loại hình 3 giá trị, ngày sinh, mã khách tự sinh, danh mục cấu hình được ----------
alter table public.customers add column if not exists birth_date date;
alter table public.customers drop constraint if exists customers_party_type_chk;
do $$ begin
  perform set_config('app.bypass', 'on', true);
  -- Tổ chức (bản 8.8) → Công ty nếu có MST, không thì Hộ kinh doanh
  update public.customers set party_type = case when coalesce(tax_code, '') <> '' then 'cong_ty' else 'ho_kinh_doanh' end where party_type = 'to_chuc';
  perform set_config('app.bypass', 'off', true);
end $$;
alter table public.customers alter column party_type set default 'ho_kinh_doanh';
alter table public.customers add constraint customers_party_type_chk check (party_type in ('ca_nhan','ho_kinh_doanh','cong_ty'));

-- Mã khách tự sinh KH00001... khi để trống (vẫn nhập tay được)
create sequence if not exists public.customers_code_seq;
create or replace function public.customers_auto_code() returns trigger language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if coalesce(trim(new.code), '') <> '' then new.code := trim(new.code); return new; end if;
  loop
    v := 'KH' || lpad(nextval('public.customers_code_seq')::text, 5, '0');
    exit when not exists (select 1 from customers where lower(code) = lower(v));
  end loop;
  new.code := v;
  return new;
end $$;
drop trigger if exists customers_auto_code on public.customers;
create trigger customers_auto_code before insert on public.customers for each row execute function public.customers_auto_code();
do $$
declare r record; v text;
begin
  perform setval('public.customers_code_seq', greatest(1, coalesce((select max(substring(code from '^KH(\d+)$')::bigint) from public.customers), 0) + 1), false);
  perform set_config('app.bypass', 'on', true);
  for r in select id from public.customers where coalesce(code, '') = '' order by id loop
    loop
      v := 'KH' || lpad(nextval('public.customers_code_seq')::text, 5, '0');
      exit when not exists (select 1 from public.customers where lower(code) = lower(v));
    end loop;
    update public.customers set code = v where id = r.id;
  end loop;
  perform set_config('app.bypass', 'off', true);
end $$;

-- Danh mục cấu hình được (master data): nhóm khách, nguồn khách, chành xe
--   data: nhóm khách {debt_limit, debt_days}; chành xe {phone, address}
create table if not exists public.master_items (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('nhom_khach','nguon_khach','chanh_xe')),
  name text not null check (length(trim(name)) > 0),
  seq integer not null default 10,
  active boolean not null default true,
  data jsonb not null default '{}'::jsonb,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create unique index if not exists master_items_uq on public.master_items (kind, lower(name));
insert into public.master_items (kind, name, seq)
select 'nhom_khach', n, s from (values ('Đại lý cấp 1', 10), ('Đại lý cấp 2', 20), ('Cửa hàng', 30), ('Thợ / đội thi công', 40), ('Công trình', 50), ('Khách lẻ', 60)) x(n, s)
where not exists (select 1 from public.master_items where kind = 'nhom_khach');
insert into public.master_items (kind, name, seq)
select 'nguon_khach', n, s from (values ('Sales tự tìm', 10), ('Khách cũ giới thiệu', 20), ('Hãng giới thiệu', 30), ('Facebook', 40), ('Zalo', 50), ('Website', 60), ('Hội chợ', 70), ('Khác', 80)) x(n, s)
where not exists (select 1 from public.master_items where kind = 'nguon_khach');
-- Giá trị đang có trên khách cũng vào danh mục
insert into public.master_items (kind, name, seq) select distinct 'nhom_khach', trim(cust_group), 90 from public.customers where trim(cust_group) <> '' on conflict do nothing;
insert into public.master_items (kind, name, seq) select distinct 'nguon_khach', trim(source), 90 from public.customers where trim(source) <> '' on conflict do nothing;
insert into public.master_items (kind, name, seq, data)
select distinct on (lower(trim(chanh_name))) 'chanh_xe', trim(chanh_name), 90, jsonb_build_object('phone', chanh_phone, 'address', chanh_address)
from public.customers where trim(chanh_name) <> '' order by lower(trim(chanh_name)), id on conflict do nothing;
-- Đổi tên mục danh mục: khách đang dùng tên cũ đổi theo
create or replace function public.master_items_rename() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    perform set_config('app.bypass', 'on', true);
    if new.kind = 'nhom_khach' then update customers set cust_group = new.name where cust_group = old.name;
    elsif new.kind = 'nguon_khach' then update customers set source = new.name where source = old.name;
    elsif new.kind = 'chanh_xe' then update customers set chanh_name = new.name where chanh_name = old.name; end if;
    if new.kind = 'nhom_khach' then update sales_programs set cust_groups = array_replace(cust_groups, old.name, new.name) where old.name = any(cust_groups); end if;
    perform set_config('app.bypass', 'off', true);
  end if;
  return null;
end $$;

-- ---------- 1. Thông tin thị trường của khách ----------
create table if not exists public.customer_markets (
  id bigint generated always as identity primary key,
  customer_id bigint not null references public.customers(id) on delete cascade,
  supplier_name text not null default '',   -- NCC khách đang lấy hàng (đối thủ hoặc mình)
  brand_name text not null default '',
  product_name text not null default '',    -- sản phẩm kinh doanh chủ lực
  price numeric check (price is null or price >= 0),
  qty numeric check (qty is null or qty >= 0),
  unit text not null default '',
  period text not null default 'thang' check (period in ('tuan','thang','quy','nam')),
  share_pct numeric check (share_pct is null or (share_pct >= 0 and share_pct <= 100)),
  seen_date date not null default current_date,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (length(trim(supplier_name || brand_name || product_name)) > 0)
);
create index if not exists customer_markets_cust_idx on public.customer_markets (customer_id, seen_date);

-- ---------- 2. Ảnh cửa hàng ----------
create table if not exists public.customer_photos (
  id bigint generated always as identity primary key,
  customer_id bigint not null references public.customers(id) on delete cascade,
  photo text not null check (length(photo) > 0),
  kind text not null default 'mat_tien' check (kind in ('mat_tien','ke_hang','trung_bay','kho','san_pham_doi_thu','khac')),
  taken_at timestamptz not null default now(),
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create index if not exists customer_photos_cust_idx on public.customer_photos (customer_id, taken_at);

-- ---------- 4. Chương trình bán hàng / khuyến mãi ----------
create table if not exists public.sales_programs (
  id bigint generated always as identity primary key,
  code text not null default '',
  name text not null check (length(trim(name)) > 0),
  kind text not null default 'chiet_khau' check (kind in ('chiet_khau','giam_tien','tang_hang','tich_luy','trung_bay')),
  state text not null default 'nhap' check (state in ('nhap','dang_chay','tam_dung','ket_thuc')),
  from_date date, to_date date,
  apply text not null default 'all' check (apply in ('all','brand','categ','product')),
  brand_id bigint references public.brands(id) on delete set null,
  categ_id bigint references public.product_categories(id) on delete set null,
  product_id bigint references public.products(id) on delete set null,
  min_qty numeric not null default 0 check (min_qty >= 0),
  min_amount numeric not null default 0 check (min_amount >= 0),
  reward_percent numeric check (reward_percent is null or (reward_percent >= 0 and reward_percent <= 100)),
  reward_amount numeric check (reward_amount is null or reward_amount >= 0),
  gift_product_id bigint references public.products(id) on delete set null,
  gift_qty numeric check (gift_qty is null or gift_qty >= 0),
  cust_groups text[] not null default '{}',     -- nhóm khách được tham gia (trống = tất cả)
  provinces text[] not null default '{}',       -- tỉnh mới được tham gia (trống = tất cả)
  customer_ids bigint[] not null default '{}',  -- khách chỉ định (trống = theo nhóm / tỉnh)
  budget numeric check (budget is null or budget >= 0),
  target_revenue numeric check (target_revenue is null or target_revenue >= 0),
  description text not null default '', note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (from_date is null or to_date is null or to_date >= from_date)
);
create unique index if not exists sales_programs_code_uq on public.sales_programs (lower(code)) where code <> '';

create table if not exists public.program_joins (
  id bigint generated always as identity primary key,
  program_id bigint not null references public.sales_programs(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete cascade,
  order_id bigint references public.orders(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null default auth.uid(),  -- Sales đưa khách vào chương trình
  join_date date not null default current_date,
  sales_amount numeric not null default 0 check (sales_amount >= 0),
  reward_value numeric not null default 0 check (reward_value >= 0),
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create unique index if not exists program_joins_order_uq on public.program_joins (program_id, order_id) where order_id is not null;
create unique index if not exists program_joins_cust_uq on public.program_joins (program_id, customer_id) where order_id is null;
create index if not exists program_joins_prog_idx on public.program_joins (program_id);

-- ---------- 5. Đội bán hàng ----------
create table if not exists public.sales_teams (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  leader_id uuid references public.profiles(id) on delete set null,
  active boolean not null default true, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create unique index if not exists sales_teams_name_uq on public.sales_teams (lower(name));
create table if not exists public.sales_team_members (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.sales_teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  unique (profile_id)   -- mỗi nhân viên thuộc 1 đội
);

-- ---------- 6. Giao doanh số ----------
create table if not exists public.sales_goals (
  id bigint generated always as identity primary key,
  period_type text not null check (period_type in ('nam','quy','thang','tuan')),
  date_from date not null, date_to date not null,
  parent_id bigint references public.sales_goals(id) on delete cascade,
  scope text not null default 'cong_ty' check (scope in ('cong_ty','nhom','nhan_vien')),
  team_id bigint references public.sales_teams(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  dim text not null default 'tong' check (dim in ('tong','brand','categ','product','tinh','khach')),
  brand_id bigint references public.brands(id) on delete cascade,
  categ_id bigint references public.product_categories(id) on delete cascade,
  product_id bigint references public.products(id) on delete cascade,
  province text not null default '',
  customer_id bigint references public.customers(id) on delete cascade,
  revenue_target numeric not null default 0 check (revenue_target >= 0),
  qty_target numeric check (qty_target is null or qty_target >= 0),
  orders_target integer check (orders_target is null or orders_target >= 0),
  new_customers integer check (new_customers is null or new_customers >= 0),
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (date_to >= date_from),
  check ((scope = 'cong_ty' and team_id is null and profile_id is null) or (scope = 'nhom' and team_id is not null and profile_id is null) or (scope = 'nhan_vien' and profile_id is not null)),
  check ((dim = 'tong') or (dim = 'brand' and brand_id is not null) or (dim = 'categ' and categ_id is not null) or (dim = 'product' and product_id is not null)
      or (dim = 'tinh' and province <> '') or (dim = 'khach' and customer_id is not null))
);
create index if not exists sales_goals_period_idx on public.sales_goals (period_type, date_from);
create index if not exists sales_goals_parent_idx on public.sales_goals (parent_id);

-- ---------- Audit, nhật ký, RLS cho bảng mới ----------
do $$ declare t text; begin
  foreach t in array array['master_items','customer_markets','customer_photos','sales_programs','program_joins','sales_teams','sales_team_members','sales_goals'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
    if to_regprocedure('public.audit_row()') is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_nhatky', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_nhatky', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t || '_select', t);
  end loop;
  -- Sales ghi được: thị trường, ảnh, khách tham gia chương trình. Sửa / xoá: người ghi hoặc Quản lý
  foreach t in array array['customer_markets','customer_photos','program_joins'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_member())', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_manager() or (public.is_member() and created_by = auth.uid())) with check (public.is_member())', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_manager() or (public.is_member() and created_by = auth.uid()))', t || '_delete', t);
  end loop;
  -- Chỉ Quản lý: chương trình, đội, giao doanh số
  foreach t in array array['master_items','sales_programs','sales_teams','sales_team_members','sales_goals'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())', t || '_write', t);
  end loop;
end $$;

-- Nhân viên tạo nhanh được chành xe mới khi nhập hồ sơ khách
drop policy if exists master_items_insert_staff on public.master_items;
create policy master_items_insert_staff on public.master_items for insert to authenticated with check (public.is_member() and kind = 'chanh_xe');
drop trigger if exists master_items_rename on public.master_items;
create trigger master_items_rename after update of name on public.master_items for each row execute function public.master_items_rename();

-- Ảnh, thị trường: nhân viên không đổi được người ghi, khách, ảnh của bản ghi đã có
create or replace function public.guard_customer_note() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() or current_setting('app.bypass', true) = 'on' then return new; end if;
  if new.customer_id is distinct from old.customer_id then raise exception 'Không đổi được khách của bản ghi này'; end if;
  if tg_table_name = 'customer_photos' and new.photo is distinct from old.photo then raise exception 'Không thay ảnh đã lưu, xoá rồi chụp lại'; end if;
  return new;
end $$;
drop trigger if exists customer_markets_guard on public.customer_markets;
create trigger customer_markets_guard before update on public.customer_markets for each row execute function public.guard_customer_note();
drop trigger if exists customer_photos_guard on public.customer_photos;
create trigger customer_photos_guard before update on public.customer_photos for each row execute function public.guard_customer_note();

-- Khách tham gia chương trình: nhân viên chỉ ghi cho mình, chương trình phải đang chạy, khách phải hợp điều kiện
create or replace function public.program_fits(p sales_programs, c customers) returns boolean language sql stable set search_path = public as $$
  select (cardinality(p.customer_ids) = 0 or c.id = any(p.customer_ids))
     and (cardinality(p.cust_groups) = 0 or c.cust_group = any(p.cust_groups))
     and (cardinality(p.provinces) = 0 or c.province = any(p.provinces));
$$;
create or replace function public.guard_program_join() returns trigger language plpgsql set search_path = public as $$
declare p sales_programs; c customers; o orders;
begin
  if current_setting('app.bypass', true) = 'on' then return new; end if;
  select * into p from sales_programs where id = new.program_id;
  select * into c from customers where id = new.customer_id;
  if new.order_id is not null then
    select * into o from orders where id = new.order_id;
    if o.partner_id is distinct from new.customer_id then raise exception 'Đơn không phải của khách này'; end if;
    if not public.is_manager() and coalesce(o.salesperson_id, o.created_by) is distinct from auth.uid() then raise exception 'Chỉ gắn chương trình cho đơn của mình'; end if;
  end if;
  if public.is_manager() then return new; end if;
  if tg_op = 'INSERT' then new.profile_id := auth.uid(); elsif new.profile_id is distinct from old.profile_id then raise exception 'Không đổi được Sales của lượt tham gia'; end if;
  if p.state <> 'dang_chay' or (p.from_date is not null and new.join_date < p.from_date) or (p.to_date is not null and new.join_date > p.to_date) then
    raise exception 'Chương trình "%" không chạy vào ngày này', p.name;
  end if;
  if not public.program_fits(p, c) then raise exception 'Khách % không thuộc đối tượng của chương trình "%"', c.name, p.name; end if;
  return new;
end $$;
drop trigger if exists program_joins_guard on public.program_joins;
create trigger program_joins_guard before insert or update on public.program_joins for each row execute function public.guard_program_join();

-- Chiết khấu chương trình đang chạy cho 1 dòng (dùng khi xét duyệt giá)
create or replace function public.program_line_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  with recursive pr as (select id, brand_id, categ_id from products where id = p_product),
  anc as (
    select c.id, c.parent_id, 1 as up from product_categories c join pr on c.id = pr.categ_id
    union all
    select c.id, c.parent_id, anc.up + 1 from product_categories c join anc on c.id = anc.parent_id where anc.up < 50
  )
  select coalesce(max(s.reward_percent), 0) from sales_programs s cross join pr
    left join customers c on c.id = p_customer
  where s.kind = 'chiet_khau' and s.state = 'dang_chay' and s.reward_percent is not null and p_qty >= s.min_qty
    and (s.from_date is null or p_date >= s.from_date) and (s.to_date is null or p_date <= s.to_date)
    and (s.apply = 'all' or (s.apply = 'brand' and s.brand_id = pr.brand_id) or (s.apply = 'product' and s.product_id = pr.id)
         or (s.apply = 'categ' and exists (select 1 from anc where anc.id = s.categ_id)))
    and (c.id is null and cardinality(s.customer_ids) = 0 and cardinality(s.cust_groups) = 0 and cardinality(s.provinces) = 0
         or c.id is not null and public.program_fits(s, c));
$$;
create or replace function public.line_rule_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(coalesce(public.pricelist_hit_pct(p_customer, p_product, p_qty, p_date),
    (select max(percent) from discount_rules r where r.active and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date)
       and ((r.kind = 'khach' and p_customer is not null and r.customer_id = p_customer)
         or (r.kind = 'san_pham' and p_product is not null and r.product_id = p_product)
         or (r.kind = 'so_luong' and p_product is not null and (r.product_id is null or r.product_id = p_product) and p_qty >= r.min_qty))), 0),
    case when p_product is null then 0 else public.program_line_pct(p_customer, p_product, p_qty, p_date) end);
$$;

-- ---------- 3. Chính sách công nợ ----------
insert into public.app_settings (key, value) values ('debt_policy', '{"mode":"canh_bao","limit":null,"days":30}'::jsonb) on conflict (key) do nothing;

-- Hạn mức, số ngày được nợ áp cho 1 khách: ô trên hồ sơ khách > theo nhóm khách > mặc định
create or replace function public.customer_debt_terms(p_id bigint) returns jsonb language sql stable security definer set search_path = public as $$
  with pol as (select coalesce((select value from app_settings where key = 'debt_policy'), '{}'::jsonb) v),
       c as (select * from customers where id = p_id),
       g as (select m.data from master_items m, c where m.kind = 'nhom_khach' and m.name = c.cust_group limit 1)
  select jsonb_build_object(
    'mode', coalesce(pol.v->>'mode', 'canh_bao'),
    'limit', coalesce(c.debt_limit, nullif((select data->>'debt_limit' from g), '')::numeric, nullif(pol.v->>'limit', '')::numeric),
    'days', coalesce(c.debt_days, nullif((select data->>'debt_days' from g), '')::int, nullif(pol.v->>'days', '')::int))
  from pol, c;
$$;
-- Công nợ hiện tại và số ngày của đơn nợ cũ nhất (tiền thu trừ vào đơn cũ nhất trước)
create or replace function public.customer_debt_state(p_id bigint, p_skip_order bigint default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_paid numeric; v_run numeric := 0; v_total numeric := 0; v_oldest date; r record;
begin
  select coalesce(sum(case when p.direction = 'thu' then p.amount else -p.amount end), 0) into v_paid
    from payments p where p.customer_id = p_id and p.category in ('ban_hang','hoan_khach');
  for r in select order_date, total from orders where partner_id = p_id and status in ('da_xac_nhan','dang_giao','hoan_tat')
             and (p_skip_order is null or id <> p_skip_order) order by order_date, id loop
    v_total := v_total + r.total; v_run := v_run + r.total;
    if v_oldest is null and v_run > v_paid + 0.5 then v_oldest := r.order_date; end if;
  end loop;
  return jsonb_build_object('balance', v_total - v_paid, 'oldest', v_oldest,
    'oldest_days', case when v_oldest is null then 0 else (now() at time zone 'Asia/Ho_Chi_Minh')::date - v_oldest end);
end $$;
create or replace function public.orders_debt_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare t jsonb; s jsonb;
begin
  if current_setting('app.bypass', true) = 'on' or public.is_manager() then return new; end if;
  if not (old.status = 'moi' and new.status = 'da_xac_nhan') or new.partner_id is null then return new; end if;
  t := public.customer_debt_terms(new.partner_id);
  if coalesce(t->>'mode', 'canh_bao') <> 'chan' then return new; end if;
  s := public.customer_debt_state(new.partner_id, new.id);
  if (t->>'limit') is not null and (s->>'balance')::numeric + new.total > (t->>'limit')::numeric then
    raise exception 'Khách vượt hạn mức nợ % ₫ (đang nợ % ₫, đơn này % ₫). Thu bớt nợ hoặc nhờ Quản lý chốt đơn.',
      to_char((t->>'limit')::numeric, 'FM999G999G999G999'), to_char((s->>'balance')::numeric, 'FM999G999G999G999'), to_char(new.total, 'FM999G999G999G999');
  end if;
  if (t->>'days') is not null and (s->>'balance')::numeric > 0.5 and (s->>'oldest_days')::int > (t->>'days')::int then
    raise exception 'Khách có nợ quá hạn (đơn nợ cũ nhất % ngày, được nợ % ngày). Thu nợ trước hoặc nhờ Quản lý chốt đơn.', s->>'oldest_days', t->>'days';
  end if;
  return new;
end $$;
drop trigger if exists orders_debt_guard on public.orders;
create trigger orders_debt_guard before update of status on public.orders for each row execute function public.orders_debt_guard();
revoke execute on function public.customer_debt_state(bigint, bigint) from public, anon;
grant execute on function public.customer_debt_state(bigint, bigint) to authenticated;
revoke execute on function public.customer_debt_terms(bigint) from public, anon;
grant execute on function public.customer_debt_terms(bigint) to authenticated;

-- ---------- 6b. Chỉ tiêu tháng tổng của nhân viên → bảng lương (sales_targets) ----------
create or replace function public.goal_to_payroll() returns trigger language plpgsql security definer set search_path = public as $$
declare m text; v_old numeric;
begin
  if new.period_type <> 'thang' or new.scope <> 'nhan_vien' or new.dim <> 'tong' then return null; end if;
  m := to_char(new.date_from, 'YYYY-MM');
  if exists (select 1 from payroll_runs where month = m) then return null; end if;
  v_old := case when tg_op = 'UPDATE' then old.revenue_target else null end;
  begin
    insert into sales_targets (profile_id, month, revenue_target) values (new.profile_id, m, new.revenue_target)
    on conflict (profile_id, month) do update set revenue_target = excluded.revenue_target
      where sales_targets.revenue_target = 0 or sales_targets.revenue_target = v_old;
  exception when others then null;  -- tháng đã chốt lương hoặc lỗi khác: bỏ qua, không chặn việc giao doanh số
  end;
  return null;
end $$;
drop trigger if exists sales_goals_payroll on public.sales_goals;
create trigger sales_goals_payroll after insert or update on public.sales_goals for each row execute function public.goal_to_payroll();

-- ---------- 7. Tên bản ghi cho trao đổi, app_snapshot ----------
create or replace function public.res_name(p_model text, p_id bigint) returns text language sql stable security definer set search_path = public as $$
  select coalesce(case p_model
    when 'order' then (select code || ' · ' || partner_name from orders where id = p_id)
    when 'purchase' then (select code || ' · ' || partner_name from purchases where id = p_id)
    when 'customer' then (select name from customers where id = p_id)
    when 'supplier' then (select name from suppliers where id = p_id)
    when 'product' then (select '[' || sku || '] ' || name from products where id = p_id)
    when 'picking' then (select code from pickings where id = p_id)
    when 'count' then (select code from stock_counts where id = p_id)
    when 'program' then (select coalesce(nullif(code, '') || ' · ', '') || name from sales_programs where id = p_id) end, '');
$$;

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
  out jsonb := '{}'::jsonb;
  v jsonb;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập'; end if;
  for i in 1 .. array_length(tabs, 1) loop
    if to_regclass('public.' || tabs[i]) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.%I nulls last, x.%I), ''[]''::jsonb) from public.%I x',
                   ords[i], case when tabs[i] = 'app_settings' then 'key' else 'id' end, tabs[i])
      into v;
    out := out || jsonb_build_object(tabs[i], v);
  end loop;
  return out;
end $$;
revoke execute on function public.app_snapshot() from public, anon;
grant execute on function public.app_snapshot() to authenticated;
