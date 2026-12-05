-- =====================================================================
-- Dolthai DMS 4.0: bán hàng, mua hàng, kho vận (phiếu nhập / xuất / kiểm kê),
-- công nợ, chi phí, lời lỗ theo kỳ, chốt sổ, chiết khấu, hoa hồng ăn chia
-- Cách chạy: Supabase > SQL Editor > New query > dán toàn bộ file > Run.
-- Chạy lại nhiều lần vẫn an toàn (không xoá dữ liệu đã có).
-- Tài khoản đầu tiên có trong hệ thống tự thành Quản lý.
-- Luồng tham khảo Odoo:
--   Báo giá > Đơn bán (tự sinh phiếu xuất) > Xác nhận phiếu xuất (trừ tồn) > Thu tiền
--   Đơn mua > Đặt hàng (tự sinh phiếu nhập) > Xác nhận phiếu nhập (cộng tồn, giá vốn bình quân) > Trả tiền NCC
--   Phiếu nhập / xuất khác, kiểm kê; chốt sổ khoá kỳ (như "lock date")
-- =====================================================================

-- ---------- 1. Thành viên ----------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  full_name  text not null default '',
  role       text not null default 'nhan_vien' check (role in ('quan_ly','nhan_vien')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profiles) then 'nhan_vien' else 'quan_ly' end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

insert into public.profiles (id, email, full_name, role)
select u.id, u.email, split_part(u.email, '@', 1),
       case when row_number() over (order by u.created_at) = 1 and not exists (select 1 from public.profiles) then 'quan_ly' else 'nhan_vien' end
from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);

create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active); $$;
create or replace function public.is_manager() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'quan_ly'); $$;

-- ---------- 2. Danh mục ----------
create table if not exists public.customers (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  phone text not null default '', email text not null default '', address text not null default '', note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.suppliers (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  phone text not null default '', email text not null default '', address text not null default '', tax_code text not null default '', note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.products (
  id bigint generated always as identity primary key,
  sku text not null default '',
  name text not null check (length(trim(name)) > 0),
  unit text not null default 'cái',
  price numeric(14,0) not null default 0 check (price >= 0),       -- giá bán gợi ý
  cost numeric(14,0) not null default 0 check (cost >= 0),         -- giá vốn bình quân, tự cập nhật khi nhập kho
  min_qty numeric(12,2) not null default 0 check (min_qty >= 0),   -- tồn tối thiểu
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);

-- ---------- 3. Đơn bán, đơn mua ----------
-- Đơn bán: moi (Báo giá) > da_xac_nhan (Đơn bán) > dang_giao (Đã xuất kho) > hoan_tat (Đã giao) | huy
create table if not exists public.orders (
  id bigint generated always as identity primary key, code text unique,
  order_date date not null default current_date,
  partner_id bigint references public.customers(id) on delete set null,
  partner_name text not null check (length(trim(partner_name)) > 0),
  phone text not null default '', address text not null default '',
  status text not null default 'moi' check (status in ('moi','da_xac_nhan','dang_giao','hoan_tat','huy')),
  subtotal numeric(14,0) not null default 0, shipping_fee numeric(14,0) not null default 0 check (shipping_fee >= 0),
  discount numeric(14,0) not null default 0 check (discount >= 0), total numeric(14,0) not null default 0,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
-- Nhân viên bán hàng (bản 6.2): mặc định người lập đơn, Quản lý đổi được; doanh số và hoa hồng mặc định tính theo người này
alter table public.orders add column if not exists salesperson_id uuid references public.profiles(id) on delete set null;
update public.orders set salesperson_id = created_by where salesperson_id is null;
create index if not exists orders_salesperson_idx on public.orders (salesperson_id);
create index if not exists orders_date_idx on public.orders (order_date);
create index if not exists orders_partner_idx on public.orders (partner_id);
create table if not exists public.order_items (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.orders(id) on delete cascade,
  line_no int not null default 1,
  product_id bigint references public.products(id) on delete set null,
  product_name text not null check (length(trim(product_name)) > 0), unit text not null default '',
  qty numeric(12,2) not null check (qty > 0), price numeric(14,0) not null default 0 check (price >= 0),
  discount numeric(12,8) not null default 0 check (discount between 0 and 100),   -- chiết khấu % trên dòng, 8 chữ số để giá cố định / giảm tiền theo bảng giá ra đúng tới đồng
  price_rule text not null default '',   -- nguồn giá: quy tắc bảng giá / chính sách, hoặc "Hàng tặng · ..."
  unit_cost numeric(14,0) not null default 0,   -- giá vốn lúc bán, để tính lãi gộp
  amount numeric(16,0) generated always as (round(qty * price * (1 - discount / 100))) stored
);
create index if not exists order_items_doc_idx on public.order_items (doc_id);

-- Đơn mua: nhap (Nháp) > da_dat (Đã đặt) > da_nhan (Đã nhận hàng) | huy
create table if not exists public.purchases (
  id bigint generated always as identity primary key, code text unique,
  order_date date not null default current_date, expected_date date,
  partner_id bigint references public.suppliers(id) on delete set null,
  partner_name text not null check (length(trim(partner_name)) > 0),
  phone text not null default '', address text not null default '',
  status text not null default 'nhap' check (status in ('nhap','da_dat','da_nhan','huy')),
  subtotal numeric(14,0) not null default 0, shipping_fee numeric(14,0) not null default 0 check (shipping_fee >= 0),
  discount numeric(14,0) not null default 0 check (discount >= 0), total numeric(14,0) not null default 0,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create index if not exists purchases_partner_idx on public.purchases (partner_id);
create table if not exists public.purchase_items (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.purchases(id) on delete cascade,
  line_no int not null default 1,
  product_id bigint references public.products(id) on delete set null,
  product_name text not null check (length(trim(product_name)) > 0), unit text not null default '',
  qty numeric(12,2) not null check (qty > 0), price numeric(14,0) not null default 0 check (price >= 0),
  discount numeric(12,8) not null default 0 check (discount between 0 and 100),
  unit_cost numeric(14,0) not null default 0,
  amount numeric(16,0) generated always as (round(qty * price * (1 - discount / 100))) stored
);
create index if not exists purchase_items_doc_idx on public.purchase_items (doc_id);

-- ---------- 4. Kho: phiếu nhập / xuất, kiểm kê, sổ nhập xuất ----------
-- Lý do: nhập (mua, tra_ban, nhap_khac); xuất (ban, tra_mua, hang_hong, qua_tang, noi_bo, xuat_khac)
create table if not exists public.pickings (
  id bigint generated always as identity primary key, code text unique,
  type text not null check (type in ('nhap','xuat')),
  reason text not null check (reason in ('mua','tra_ban','nhap_khac','ban','tra_mua','hang_hong','qua_tang','noi_bo','xuat_khac')),
  src_type text check (src_type in ('order','purchase')), src_id bigint, src_code text not null default '',
  partner_name text not null default '',
  pick_date date not null default current_date,
  status text not null default 'nhap' check (status in ('nhap','san_sang','hoan_tat','huy')),
  done_at timestamptz, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create index if not exists pickings_src_idx on public.pickings (src_type, src_id);
create table if not exists public.picking_items (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.pickings(id) on delete cascade,
  line_no int not null default 1,
  product_id bigint references public.products(id) on delete set null,
  product_name text not null default '', unit text not null default '',
  qty numeric(12,2) not null check (qty > 0),
  unit_cost numeric(14,0) not null default 0
);
create index if not exists picking_items_doc_idx on public.picking_items (doc_id);

create table if not exists public.stock_counts (
  id bigint generated always as identity primary key, code text unique,
  count_date date not null default current_date,
  status text not null default 'nhap' check (status in ('nhap','da_ap_dung','huy')),
  note text not null default '', applied_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.count_items (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.stock_counts(id) on delete cascade,
  line_no int not null default 1,
  product_id bigint not null references public.products(id) on delete cascade,
  product_name text not null default '', unit text not null default '',
  system_qty numeric(12,2) not null default 0,
  counted_qty numeric(12,2) check (counted_qty is null or counted_qty >= 0),
  unit_cost numeric(14,0) not null default 0
);
create index if not exists count_items_doc_idx on public.count_items (doc_id);

create table if not exists public.stock_moves (
  id bigint generated always as identity primary key,
  move_date timestamptz not null default now(),
  product_id bigint not null references public.products(id) on delete cascade,
  product_name text not null default '',
  qty numeric(12,2) not null,                       -- dương = nhập, âm = xuất
  unit_cost numeric(14,0) not null default 0,
  kind text not null,
  picking_id bigint references public.pickings(id) on delete set null,
  count_id bigint references public.stock_counts(id) on delete set null,
  ref_code text not null default '',
  src_type text, src_id bigint, src_code text not null default '',
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null
);
-- Nâng cấp từ bản 2.0 (nếu đã chạy file cũ)
alter table public.stock_moves add column if not exists picking_id bigint references public.pickings(id) on delete set null;
alter table public.stock_moves add column if not exists count_id bigint references public.stock_counts(id) on delete set null;
alter table public.stock_moves add column if not exists src_type text;
alter table public.stock_moves add column if not exists src_id bigint;
alter table public.stock_moves add column if not exists src_code text not null default '';
alter table public.stock_moves drop constraint if exists stock_moves_kind_check;
alter table public.stock_moves drop constraint if exists stock_moves_ref_type_check;
create index if not exists stock_moves_product_idx on public.stock_moves (product_id);
create index if not exists stock_moves_src_idx on public.stock_moves (src_type, src_id);

-- ---------- 5. Phiếu thu / chi, chốt sổ, lịch sử ----------
create table if not exists public.payments (
  id bigint generated always as identity primary key, code text unique,
  pay_date date not null default current_date,
  direction text not null check (direction in ('thu','chi')),
  category text not null default 'ban_hang',
  customer_id bigint references public.customers(id) on delete set null,
  supplier_id bigint references public.suppliers(id) on delete set null,
  order_id bigint references public.orders(id) on delete set null,
  purchase_id bigint references public.purchases(id) on delete set null,
  partner_name text not null default '',
  amount numeric(14,0) not null check (amount > 0),
  method text not null default 'chuyen_khoan' check (method in ('tien_mat','chuyen_khoan','khac')),
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
alter table public.payments add column if not exists category text not null default 'ban_hang';
alter table public.payments drop constraint if exists payments_category_check;
alter table public.payments add constraint payments_category_check check (
  (direction = 'thu' and category in ('ban_hang','thu_khac') and supplier_id is null and purchase_id is null)
  or (direction = 'chi' and category in ('mua_hang','hoa_hong','mat_bang','luong','van_chuyen','marketing','dien_nuoc','thue_phi','bao_hanh','chi_khac') and customer_id is null and order_id is null)
  -- Hoàn tiền (bản 6.1): hoàn tiền khách là phiếu chi gắn khách; NCC hoàn tiền là phiếu thu gắn NCC. Chỉ tác động công nợ
  or (direction = 'chi' and category = 'hoan_khach' and supplier_id is null and purchase_id is null)
  or (direction = 'thu' and category = 'ncc_hoan' and customer_id is null and order_id is null));
create index if not exists payments_customer_idx on public.payments (customer_id);
create index if not exists payments_supplier_idx on public.payments (supplier_id);
create index if not exists payments_date_idx on public.payments (pay_date);

-- Chốt sổ: lưu số liệu lời lỗ của kỳ; ngày khoá = ngày cuối của kỳ chốt gần nhất
create table if not exists public.period_closings (
  id bigint generated always as identity primary key,
  period_key text not null, label text not null default '',
  from_date date not null, to_date date not null check (to_date >= from_date),
  figures jsonb not null default '{}'::jsonb, note text not null default '',
  closed_by uuid references public.profiles(id) on delete set null default auth.uid(),
  closed_at timestamptz not null default now()
);

create table if not exists public.doc_history (
  id bigint generated always as identity primary key,
  doc_type text not null check (doc_type in ('order','purchase')), doc_id bigint not null,
  action text not null check (action in ('tao','sua','doi_trang_thai')),
  from_status text, to_status text,
  changed_by uuid references public.profiles(id) on delete set null, changed_at timestamptz not null default now()
);
create index if not exists doc_history_doc_idx on public.doc_history (doc_type, doc_id);

-- ---------- 6. Trigger: người tạo / sửa, mã chứng từ ----------
create or replace function public.set_audit() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.created_by := coalesce(auth.uid(), new.created_by); new.created_at := now();
  else new.created_by := old.created_by; new.created_at := old.created_at; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['customers','suppliers','products','orders','purchases','payments','pickings','stock_counts'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
  end loop;
end $$;

-- Hàm dùng chung cho nhiều bảng: đọc cột riêng (type, direction) qua jsonb, vì PL/pgSQL dịch cả biểu thức CASE
-- nên viết new.type sẽ lỗi "record new has no field type" ở bảng không có cột đó (đơn hàng, đơn mua...)
create or replace function public.set_code() returns trigger language plpgsql set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' then new.code := old.code; return new; end if;
  new.code := (case tg_table_name
      when 'orders' then 'DH' when 'purchases' then 'MH' when 'stock_counts' then 'KK' when 'warranty_claims' then 'BH'
      when 'pickings' then (case j->>'type' when 'nhap' then 'PN' when 'noi_bo' then 'CK' else 'PX' end)
      else (case when j->>'direction' = 'thu' then 'PT' else 'PC' end) end) || lpad(new.id::text, 5, '0');
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['orders','purchases','payments','pickings','stock_counts'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_code', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_code()', t || '_code', t);
  end loop;
end $$;

-- ---------- 7. Khoá kỳ đã chốt ----------
create or replace function public.lock_date() returns date language sql stable security definer set search_path = public as $$
  select max(to_date) from public.period_closings; $$;
create or replace function public.check_lock(p_date date) returns void language plpgsql stable set search_path = public as $$
begin
  if p_date is not null and public.lock_date() is not null and p_date <= public.lock_date() then
    raise exception 'Sổ đã chốt đến %. Chứng từ trong kỳ đã chốt không sửa được, Quản lý mở lại kỳ nếu cần.', to_char(public.lock_date(), 'DD/MM/YYYY');
  end if;
end $$;

-- Đơn bán trong kỳ đã chốt: không đổi doanh thu (xác nhận, huỷ, mở lại, sửa số tiền); vẫn xuất kho, giao hàng được
create or replace function public.orders_lock() returns trigger language plpgsql set search_path = public as $$
declare cnt text[] := array['da_xac_nhan','dang_giao','hoan_tat'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'moi' then perform public.check_lock(old.order_date); end if;
    return old;
  end if;
  if (old.status = any(cnt)) <> (new.status = any(cnt)) then
    perform public.check_lock(old.order_date); perform public.check_lock(new.order_date);
  end if;
  if old.status <> 'moi' and (old.total is distinct from new.total or old.order_date is distinct from new.order_date) then
    perform public.check_lock(old.order_date); perform public.check_lock(new.order_date);
  end if;
  return new;
end $$;
drop trigger if exists orders_lock on public.orders;
create trigger orders_lock before update or delete on public.orders for each row execute function public.orders_lock();

create or replace function public.payments_lock() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then perform public.check_lock(old.pay_date); end if;
  if tg_op in ('INSERT','UPDATE') then perform public.check_lock(new.pay_date); return new; end if;
  return old;
end $$;
drop trigger if exists payments_lock on public.payments;
create trigger payments_lock before insert or update or delete on public.payments for each row execute function public.payments_lock();

create or replace function public.closings_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if public.lock_date() is not null and new.from_date <= public.lock_date() then raise exception 'Kỳ này đã nằm trong phần đã chốt'; end if;
    new.closed_by := auth.uid(); new.closed_at := now();
    return new;
  end if;
  if old.to_date <> public.lock_date() then raise exception 'Chỉ mở lại được kỳ chốt gần nhất'; end if;
  return old;
end $$;
drop trigger if exists closings_guard on public.period_closings;
create trigger closings_guard before insert or delete on public.period_closings for each row execute function public.closings_guard();

-- ---------- 8. Phiếu kho và giá vốn ----------
create or replace function public.new_picking(p_type text, p_reason text, p_src_type text, p_src_id bigint, p_src_code text,
  p_partner text, p_date date, p_status text, p_note text default '')
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into pickings (type, reason, src_type, src_id, src_code, partner_name, pick_date, status, note)
  values (p_type, p_reason, p_src_type, p_src_id, coalesce(p_src_code, ''), coalesce(p_partner, ''), coalesce(p_date, current_date), p_status, coalesce(p_note, ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_picking_lines(p_id bigint, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from picking_items where doc_id = p_id;
  insert into picking_items (doc_id, line_no, product_id, product_name, unit, qty, unit_cost)
  select p_id, t.ord::int, (t.l->>'product_id')::bigint, coalesce(p.name, t.l->>'product_name', ''), coalesce(p.unit, ''),
         (t.l->>'qty')::numeric, round(coalesce(nullif(t.l->>'unit_cost', '')::numeric, 0))
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as t(l, ord)
  left join products p on p.id = (t.l->>'product_id')::bigint;
end $$;

-- Xác nhận phiếu: ghi sổ kho; hàng nhập cập nhật giá vốn bình quân gia quyền (Odoo AVCO)
create or replace function public.validate_picking(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare pk record; it record; v_onhand numeric; v_old numeric; v_cost numeric;
begin
  select * into pk from pickings where id = p_id for update;
  if pk.status not in ('nhap','san_sang') then raise exception 'Phiếu đã được xử lý'; end if;
  for it in select * from picking_items where doc_id = p_id and product_id is not null order by line_no loop
    select cost into v_old from products where id = it.product_id for update;
    select coalesce(sum(qty), 0) into v_onhand from stock_moves where product_id = it.product_id;
    if pk.type = 'nhap' then
      v_cost := case when it.unit_cost > 0 then it.unit_cost else v_old end;
      update products set cost = round(case when v_onhand > 0 and v_onhand + it.qty > 0
          then (v_onhand * v_old + it.qty * v_cost) / (v_onhand + it.qty) else v_cost end)
       where id = it.product_id;
    else
      v_cost := v_old;
    end if;
    update picking_items set unit_cost = round(v_cost) where id = it.id;
    insert into stock_moves (product_id, product_name, qty, unit_cost, kind, picking_id, ref_code, src_type, src_id, src_code, note, created_by)
    values (it.product_id, it.product_name, case when pk.type = 'nhap' then it.qty else -it.qty end, round(v_cost), pk.reason,
            pk.id, pk.code, pk.src_type, pk.src_id, pk.src_code, pk.note, auth.uid());
  end loop;
  update pickings set status = 'hoan_tat', done_at = now() where id = p_id;
end $$;

-- Cân phiếu kho theo trạng thái chứng từ gốc:
-- đơn ở trạng thái chờ (đơn bán đã xác nhận / đơn mua đã đặt) có 1 phiếu "Sẵn sàng";
-- đơn ở trạng thái đã xuất / đã nhận thì phiếu được ghi sổ; huỷ hoặc lùi trạng thái thì sinh phiếu ngược để hoàn kho
create or replace function public.sync_doc_stock(p_type text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  d record; v_sign int; v_active boolean; v_wait boolean;
  v_main_t text; v_main_r text; v_rev_t text; v_rev_r text;
  v_main jsonb; v_rev jsonb; v_all jsonb; v_pend bigint; v_new bigint;
  v_k numeric := 1; v_sub numeric; v_extra numeric;
begin
  if p_type = 'order' then
    select id, code, status, partner_name, order_date, null::date as expected_date into d from orders where id = p_id;
    v_sign := -1; v_active := d.status in ('dang_giao','hoan_tat'); v_wait := d.status = 'da_xac_nhan';
    v_main_t := 'xuat'; v_main_r := 'ban'; v_rev_t := 'nhap'; v_rev_r := 'tra_ban';
  else
    select id, code, status, partner_name, order_date, expected_date into d from purchases where id = p_id;
    v_sign := 1; v_active := d.status = 'da_nhan'; v_wait := d.status = 'da_dat';
    v_main_t := 'nhap'; v_main_r := 'mua'; v_rev_t := 'xuat'; v_rev_r := 'tra_mua';
  end if;
  if d.id is null then return; end if;
  -- Đơn mua: phí ship, chiết khấu cả đơn và thuế GTGT (khi cài đặt vat_in_cost bật, mặc định bật) chia theo giá trị từng dòng vào giá nhập,
  -- để giá vốn = đúng số tiền phải trả (giống app)
  if p_type = 'purchase' then
    select coalesce(sum(qty * price * (1 - discount / 100)), 0) into v_sub from purchase_items where doc_id = p_id;
    select shipping_fee - discount + case when coalesce((select value from app_settings where key = 'vat_in_cost'), 'true'::jsonb) <> 'false'::jsonb then vat_amount else 0 end
      into v_extra from purchases where id = p_id;
    if v_sub > 0 then v_k := (v_sub + coalesce(v_extra, 0)) / v_sub; end if;
  end if;

  with items as (
    select product_id, qty, price * (1 - discount / 100) as price from order_items where p_type = 'order' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
    union all
    select product_id, qty, price * (1 - discount / 100) * v_k as price from purchase_items where p_type = 'purchase' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
  ), want as (
    select product_id, sum(qty) q, sum(qty * price) / nullif(sum(qty), 0) avgp from items group by product_id
  ), have as (
    select product_id, sum(qty) q from stock_moves where src_type = p_type and src_id = p_id group by product_id
  ), diff as (
    select coalesce(w.product_id, h.product_id) product_id,
           (case when v_active then coalesce(w.q, 0) else 0 end) * v_sign - coalesce(h.q, 0) dq,
           coalesce(w.avgp, 0) avgp
    from want w full join have h on h.product_id = w.product_id
  )
  select
    jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', abs(dq), 'unit_cost', case when p_type = 'purchase' then avgp else 0 end)) filter (where dq * v_sign > 0),
    jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', abs(dq), 'unit_cost', 0)) filter (where dq * v_sign < 0)
  into v_main, v_rev from diff where dq <> 0;

  select id into v_pend from pickings where src_type = p_type and src_id = p_id and status = 'san_sang' order by id limit 1;
  if v_main is not null then
    if v_pend is null then v_pend := new_picking(v_main_t, v_main_r, p_type, p_id, d.code, d.partner_name, current_date, 'san_sang'); end if;
    perform set_picking_lines(v_pend, v_main);
    perform validate_picking(v_pend);
  end if;
  if v_rev is not null then
    v_new := new_picking(v_rev_t, v_rev_r, p_type, p_id, d.code, d.partner_name, current_date, 'san_sang',
                         case when d.status = 'huy' then 'Hoàn kho do huỷ ' || d.code else 'Điều chỉnh theo ' || d.code end);
    perform set_picking_lines(v_new, v_rev);
    perform validate_picking(v_new);
  end if;

  select id into v_pend from pickings where src_type = p_type and src_id = p_id and status = 'san_sang' order by id limit 1;
  if v_wait then
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', q, 'unit_cost', case when p_type = 'purchase' then avgp else 0 end))
      into v_all
      from (select product_id, sum(qty) q, sum(qty * price) / nullif(sum(qty), 0) avgp
              from (select product_id, qty, price * (1 - discount / 100) as price from order_items where p_type = 'order' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
                    union all select product_id, qty, price * (1 - discount / 100) * v_k as price from purchase_items where p_type = 'purchase' and doc_id = p_id and product_id is not null and not public.is_service(product_id)) x
             group by product_id) y;
    if v_all is not null then
      if v_pend is null then
        v_pend := new_picking(v_main_t, v_main_r, p_type, p_id, d.code, d.partner_name,
                              case when p_type = 'purchase' then coalesce(d.expected_date, d.order_date) else d.order_date end, 'san_sang');
      end if;
      perform set_picking_lines(v_pend, v_all);
    end if;
  elsif v_pend is not null then
    update pickings set status = 'huy' where id = v_pend;
  end if;
end $$;

create or replace function public.after_doc_change() returns trigger language plpgsql security definer set search_path = public as $$
declare t text := case tg_table_name when 'orders' then 'order' else 'purchase' end;
begin
  if tg_op = 'INSERT' then
    insert into doc_history (doc_type, doc_id, action, to_status, changed_by) values (t, new.id, 'tao', new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into doc_history (doc_type, doc_id, action, from_status, to_status, changed_by) values (t, new.id, 'doi_trang_thai', old.status, new.status, auth.uid());
    perform sync_doc_stock(t, new.id);
  else
    insert into doc_history (doc_type, doc_id, action, from_status, to_status, changed_by) values (t, new.id, 'sua', old.status, new.status, auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists orders_after on public.orders;
create trigger orders_after after insert or update on public.orders for each row execute function public.after_doc_change();
drop trigger if exists purchases_after on public.purchases;
create trigger purchases_after after insert or update on public.purchases for each row execute function public.after_doc_change();

create or replace function public.before_doc_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'orders' and old.status in ('dang_giao','hoan_tat')) or (tg_table_name = 'purchases' and old.status = 'da_nhan') then
    raise exception 'Chứng từ đã xuất/nhập kho, hãy Huỷ trước rồi mới xoá';
  end if;
  update pickings set status = 'huy' where src_type = case tg_table_name when 'orders' then 'order' else 'purchase' end and src_id = old.id and status = 'san_sang';
  return old;
end $$;
drop trigger if exists orders_before_delete on public.orders;
create trigger orders_before_delete before delete on public.orders for each row execute function public.before_doc_delete();
drop trigger if exists purchases_before_delete on public.purchases;
create trigger purchases_before_delete before delete on public.purchases for each row execute function public.before_doc_delete();

-- ---------- 9. Quyền sửa chứng từ ----------
create or replace function public.can_edit_doc(p_type text, p_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_manager() or (public.is_member() and (
    (p_type = 'order' and exists (select 1 from orders o where o.id = p_id and o.created_by = auth.uid() and o.status not in ('hoan_tat','huy')))
    or (p_type = 'purchase' and exists (select 1 from purchases o where o.id = p_id and o.created_by = auth.uid() and o.status not in ('da_nhan','huy')))
  ));
$$;

-- ---------- 10. Lưu chứng từ + dòng hàng trong 1 giao dịch ----------
create or replace function public.save_doc(p_type text, p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_id bigint := nullif(p_head->>'id', '')::bigint;
  v_ship numeric := coalesce(nullif(p_head->>'shipping_fee', '')::numeric, 0);
  v_disc numeric := coalesce(nullif(p_head->>'discount', '')::numeric, 0);
  v_sub numeric; v_out jsonb; v_old record; v_max numeric; v_list numeric; v_new boolean := nullif(p_head->>'id', '') is null;
begin
  if p_type not in ('order','purchase') then raise exception 'Loại chứng từ không hợp lệ'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Chứng từ cần ít nhất 1 dòng hàng'; end if;
  select coalesce(sum(round((i->>'qty')::numeric * coalesce(nullif(i->>'price', '')::numeric, 0) * (1 - coalesce(nullif(i->>'discount', '')::numeric, 0) / 100))), 0)
    into v_sub from jsonb_array_elements(p_items) i;
  -- Hạn mức chiết khấu nhân viên (bản 6.3): không chặn khi lưu; vượt hạn mức và vượt bảng giá thì đơn chuyển "Chờ duyệt giá" (mark_price_approval)

  if v_id is null then
    if p_type = 'order' then
      insert into orders (order_date, partner_id, partner_name, phone, address, subtotal, shipping_fee, discount, total, note, salesperson_id)
      values (coalesce(nullif(p_head->>'order_date','')::date, current_date), nullif(p_head->>'partner_id','')::bigint, trim(p_head->>'partner_name'),
              coalesce(p_head->>'phone',''), coalesce(p_head->>'address',''), v_sub, v_ship, v_disc, greatest(v_sub + v_ship - v_disc, 0), coalesce(p_head->>'note',''),
              case when public.is_manager() then coalesce(nullif(p_head->>'salesperson_id','')::uuid, auth.uid()) else auth.uid() end)
      returning id into v_id;
    else
      insert into purchases (order_date, expected_date, partner_id, partner_name, phone, address, subtotal, shipping_fee, discount, total, note)
      values (coalesce(nullif(p_head->>'order_date','')::date, current_date), nullif(p_head->>'expected_date','')::date, nullif(p_head->>'partner_id','')::bigint,
              trim(p_head->>'partner_name'), coalesce(p_head->>'phone',''), coalesce(p_head->>'address',''), v_sub, v_ship, v_disc, greatest(v_sub + v_ship - v_disc, 0), coalesce(p_head->>'note',''))
      returning id into v_id;
    end if;
  else
    if not public.can_edit_doc(p_type, v_id) then raise exception 'Bạn không có quyền sửa chứng từ này (chỉ người tạo sửa được khi chưa đóng)'; end if;
    if p_type = 'order' then
      select status, order_date into v_old from orders where id = v_id;
      if v_old.status <> 'moi' then
        perform public.check_lock(v_old.order_date);
        perform public.check_lock(nullif(p_head->>'order_date','')::date);
      end if;
      delete from order_items where doc_id = v_id;
    else
      delete from purchase_items where doc_id = v_id;
    end if;
  end if;

  if p_type = 'order' then
    insert into order_items (doc_id, line_no, product_id, product_name, unit, qty, price, discount, price_rule, unit_cost)
    select v_id, t.ord::int, nullif(t.i->>'product_id','')::bigint, trim(t.i->>'product_name'), coalesce(t.i->>'unit',''),
           (t.i->>'qty')::numeric, coalesce(nullif(t.i->>'price','')::numeric, 0), coalesce(nullif(t.i->>'discount','')::numeric, 0), left(coalesce(t.i->>'price_rule', ''), 200),
           coalesce((select cost from products p where p.id = nullif(t.i->>'product_id','')::bigint), 0)
    from jsonb_array_elements(p_items) with ordinality as t(i, ord);
  else
    insert into purchase_items (doc_id, line_no, product_id, product_name, unit, qty, price, discount, unit_cost)
    select v_id, t.ord::int, nullif(t.i->>'product_id','')::bigint, trim(t.i->>'product_name'), coalesce(t.i->>'unit',''),
           (t.i->>'qty')::numeric, coalesce(nullif(t.i->>'price','')::numeric, 0), coalesce(nullif(t.i->>'discount','')::numeric, 0),
           round(coalesce(nullif(t.i->>'price','')::numeric, 0) * (1 - coalesce(nullif(t.i->>'discount','')::numeric, 0) / 100))
    from jsonb_array_elements(p_items) with ordinality as t(i, ord);
  end if;

  if nullif(p_head->>'id', '') is not null then
    if p_type = 'order' then
      update orders set order_date = coalesce(nullif(p_head->>'order_date','')::date, order_date),
        partner_id = nullif(p_head->>'partner_id','')::bigint, partner_name = trim(p_head->>'partner_name'),
        phone = coalesce(p_head->>'phone',''), address = coalesce(p_head->>'address',''),
        subtotal = v_sub, shipping_fee = v_ship, discount = v_disc, total = greatest(v_sub + v_ship - v_disc, 0), note = coalesce(p_head->>'note',''),
        salesperson_id = case when public.is_manager() then coalesce(nullif(p_head->>'salesperson_id','')::uuid, salesperson_id, created_by) else coalesce(salesperson_id, created_by) end
      where id = v_id;
    else
      update purchases set order_date = coalesce(nullif(p_head->>'order_date','')::date, order_date), expected_date = nullif(p_head->>'expected_date','')::date,
        partner_id = nullif(p_head->>'partner_id','')::bigint, partner_name = trim(p_head->>'partner_name'),
        phone = coalesce(p_head->>'phone',''), address = coalesce(p_head->>'address',''),
        subtotal = v_sub, shipping_fee = v_ship, discount = v_disc, total = greatest(v_sub + v_ship - v_disc, 0), note = coalesce(p_head->>'note','')
      where id = v_id;
    end if;
    if not found then raise exception 'Không tìm thấy chứng từ hoặc bạn không có quyền sửa'; end if;
    perform public.sync_doc_stock(p_type, v_id);
  end if;

  -- Hoa hồng: đơn mới tự gán chính sách mặc định cho người lập; Quản lý gửi kèm danh sách người hưởng thì dùng danh sách đó
  if p_type = 'order' and (v_new or p_head ? 'commissions') then
    perform public.apply_order_commissions(v_id, case when p_head ? 'commissions' then p_head->'commissions' else null end, v_new);
  end if;

  -- Bản 6.4: kho của chứng từ; đơn mua ghi thuế GTGT riêng, tổng phải trả gồm thuế
  if p_type = 'order' then update orders set location_id = nullif(p_head->>'location_id', '')::bigint where id = v_id;
  else update purchases set location_id = nullif(p_head->>'location_id', '')::bigint,
      vat_rate = coalesce(nullif(p_head->>'vat_rate', '')::numeric, 0), vat_amount = greatest(coalesce(nullif(p_head->>'vat_amount', '')::numeric, 0), 0),
      total = greatest(subtotal + shipping_fee - discount + greatest(coalesce(nullif(p_head->>'vat_amount', '')::numeric, 0), 0), 0) where id = v_id; end if;
  if p_type = 'order' then perform public.mark_price_approval(v_id); end if;
  if p_type = 'order' then select to_jsonb(o) into v_out from orders o where id = v_id;
  else select to_jsonb(o) into v_out from purchases o where id = v_id; end if;
  return v_out;
end $$;

-- ---------- 11. Phiếu nhập / xuất khác ----------
create or replace function public.save_picking(p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p_head->>'id', '')::bigint; pk record; v_out jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'Phiếu cần ít nhất 1 dòng hàng'; end if;
  if (p_head->>'type') = 'nhap' and (p_head->>'reason') <> 'nhap_khac' then raise exception 'Lý do nhập không hợp lệ'; end if;
  if (p_head->>'type') = 'xuat' and (p_head->>'reason') not in ('hang_hong','qua_tang','noi_bo','xuat_khac','bao_hanh') then raise exception 'Lý do xuất không hợp lệ'; end if;
  if v_id is null then
    v_id := new_picking(p_head->>'type', p_head->>'reason', null, null, '', p_head->>'partner_name',
                        nullif(p_head->>'pick_date', '')::date, 'nhap', p_head->>'note');
  else
    select * into pk from pickings where id = v_id;
    if pk.id is null or pk.src_type is not null or pk.status <> 'nhap' then raise exception 'Chỉ sửa được phiếu khác đang nháp'; end if;
    if not (public.is_manager() or pk.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    update pickings set reason = p_head->>'reason', partner_name = coalesce(p_head->>'partner_name', ''),
      pick_date = coalesce(nullif(p_head->>'pick_date', '')::date, pick_date), note = coalesce(p_head->>'note', '') where id = v_id;
  end if;
  perform set_picking_lines(v_id, p_items);
  select to_jsonb(p) into v_out from pickings p where id = v_id;
  return v_out;
end $$;

create or replace function public.picking_action(p_id bigint, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare pk record;
begin
  select * into pk from pickings where id = p_id;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is not null then
    -- Phiếu sinh từ đơn: xác nhận phiếu = chuyển đơn sang trạng thái đã xuất / đã nhận
    if p_action <> 'validate' then raise exception 'Phiếu sinh từ đơn hàng: huỷ ở đơn gốc'; end if;
    if pk.status <> 'san_sang' then raise exception 'Phiếu không ở trạng thái chờ'; end if;
    if not public.can_edit_doc(pk.src_type, pk.src_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    if pk.src_type = 'order' then update orders set status = 'dang_giao' where id = pk.src_id;
    else update purchases set status = 'da_nhan' where id = pk.src_id; end if;
    return;
  end if;
  if p_action = 'validate' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    perform validate_picking(p_id);
  elsif p_action = 'cancel' then
    if not (public.is_manager() or (public.is_member() and pk.created_by = auth.uid())) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    if pk.status = 'hoan_tat' then raise exception 'Phiếu đã ghi sổ, không huỷ được. Lập phiếu ngược lại nếu cần.'; end if;
    update pickings set status = 'huy' where id = p_id;
  elsif p_action = 'delete' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    if pk.status = 'hoan_tat' then raise exception 'Phiếu đã ghi sổ, không xoá được'; end if;
    delete from pickings where id = p_id;
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
end $$;

-- ---------- 12. Kiểm kê ----------
create or replace function public.save_count(p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p_head->>'id', '')::bigint; c record; v_out jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if v_id is null then
    insert into stock_counts (count_date, note) values (coalesce(nullif(p_head->>'count_date', '')::date, current_date), coalesce(p_head->>'note', ''))
    returning id into v_id;
  else
    select * into c from stock_counts where id = v_id;
    if c.id is null or c.status <> 'nhap' then raise exception 'Chỉ sửa được phiếu kiểm kê nháp'; end if;
    update stock_counts set count_date = coalesce(nullif(p_head->>'count_date', '')::date, count_date), note = coalesce(p_head->>'note', note) where id = v_id;
  end if;
  delete from count_items where doc_id = v_id;
  insert into count_items (doc_id, line_no, product_id, product_name, unit, system_qty, counted_qty, unit_cost)
  select v_id, t.ord::int, p.id, p.name, p.unit,
         coalesce((select sum(qty) from stock_moves m where m.product_id = p.id), 0),
         nullif(t.i->>'counted_qty', '')::numeric, p.cost
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(i, ord)
  join products p on p.id = (t.i->>'product_id')::bigint;
  select to_jsonb(s) into v_out from stock_counts s where id = v_id;
  return v_out;
end $$;

create or replace function public.count_action(p_id bigint, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare c record; it record; v_onhand numeric; v_cost numeric;
begin
  select * into c from stock_counts where id = p_id for update;
  if c.id is null then raise exception 'Không tìm thấy phiếu kiểm kê'; end if;
  if c.status <> 'nhap' then raise exception 'Phiếu đã xử lý'; end if;
  if p_action = 'apply' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    for it in select * from count_items where doc_id = p_id and counted_qty is not null loop
      select coalesce(sum(qty), 0) into v_onhand from stock_moves where product_id = it.product_id;
      select cost into v_cost from products where id = it.product_id;
      update count_items set system_qty = v_onhand, unit_cost = v_cost where id = it.id;
      if it.counted_qty <> v_onhand then
        insert into stock_moves (product_id, product_name, qty, unit_cost, kind, count_id, ref_code, note, created_by)
        values (it.product_id, it.product_name, it.counted_qty - v_onhand, v_cost, 'kiem_ke', c.id, c.code, c.note, auth.uid());
      end if;
    end loop;
    update stock_counts set status = 'da_ap_dung', applied_at = now() where id = p_id;
  elsif p_action = 'cancel' then
    if not (public.is_manager() or (public.is_member() and c.created_by = auth.uid())) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    update stock_counts set status = 'huy' where id = p_id;
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
end $$;

-- ---------- 12b. Chiết khấu, hoa hồng (bản 4.0) ----------
create table if not exists public.app_settings (
  key text primary key, value jsonb not null default 'null'::jsonb
);
insert into public.app_settings (key, value) values ('staff_max_discount', '10') on conflict (key) do nothing;

-- Chính sách chiết khấu: khach (theo khách), san_pham (khuyến mãi), so_luong (mua từ N), don_hang (đơn từ X ₫)
create table if not exists public.discount_rules (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('khach','san_pham','so_luong','don_hang')),
  customer_id bigint references public.customers(id) on delete cascade,
  product_id bigint references public.products(id) on delete cascade,
  min_qty numeric(12,2) not null default 0, min_amount numeric(14,0) not null default 0,
  percent numeric(5,2) not null check (percent > 0 and percent <= 100),
  from_date date, to_date date, active boolean not null default true, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (to_date is null or from_date is null or to_date >= from_date)
);
create table if not exists public.agents (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  phone text not null default '', email text not null default '', bank_info text not null default '', note text not null default '',
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.commission_plans (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  applies_to text not null default 'nhan_vien' check (applies_to in ('nhan_vien','ctv','tat_ca')),
  base text not null default 'doanh_thu' check (base in ('doanh_thu','lai_gop')),
  rate numeric(5,2) not null check (rate >= 0 and rate <= 100),
  is_default boolean not null default false, active boolean not null default true, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
-- Mỗi dòng: phần hoa hồng của 1 người trên 1 đơn
create table if not exists public.order_commissions (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.orders(id) on delete cascade,
  recipient_type text not null check (recipient_type in ('nhan_vien','ctv')),
  profile_id uuid references public.profiles(id) on delete set null,
  agent_id bigint references public.agents(id) on delete restrict,
  recipient_name text not null default '',
  base text not null default 'doanh_thu' check (base in ('doanh_thu','lai_gop')),
  rate numeric(5,2) not null check (rate >= 0 and rate <= 100),
  plan_id bigint references public.commission_plans(id) on delete set null,
  note text not null default '',
  payment_id bigint references public.payments(id) on delete set null,
  paid_amount numeric(14,0), paid_at timestamptz,
  check ((recipient_type = 'ctv' and agent_id is not null) or (recipient_type = 'nhan_vien' and profile_id is not null) or payment_id is not null)
);
create index if not exists order_commissions_doc_idx on public.order_commissions (doc_id);

do $$ declare t text; begin
  foreach t in array array['discount_rules','agents','commission_plans'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
  end loop;
end $$;

-- Chỉ 1 chính sách mặc định
create or replace function public.plans_one_default() returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_default then update commission_plans set is_default = false where id <> new.id and is_default; end if;
  return new;
end $$;
drop trigger if exists plans_one_default on public.commission_plans;
create trigger plans_one_default after insert or update of is_default on public.commission_plans for each row when (new.is_default) execute function public.plans_one_default();

-- Tiền hoa hồng của 1 dòng: đã chi thì lấy số đã chi; chưa chi thì tính theo đơn hiện tại
create or replace function public.comm_amount(l public.order_commissions)
returns numeric language sql stable security definer set search_path = public as $$
  select case when l.payment_id is not null then l.paid_amount else
    greatest(0, round((o.total - o.shipping_fee
      - case when l.base = 'lai_gop' then coalesce((select sum(qty * unit_cost) from order_items i where i.doc_id = o.id), 0) else 0 end) * l.rate / 100)) end
  from orders o where o.id = l.doc_id;
$$;

create or replace function public.apply_order_commissions(p_order_id bigint, p_lines jsonb, p_new boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o record; pl record;
begin
  select * into o from orders where id = p_order_id;
  if o.id is null then return; end if;
  if public.is_manager() and p_lines is not null then
    if o.status <> 'moi' then perform public.check_lock(o.order_date); end if;
    delete from order_commissions where doc_id = p_order_id and payment_id is null;
    insert into order_commissions (doc_id, recipient_type, profile_id, agent_id, recipient_name, base, rate, plan_id, note)
    select p_order_id, case when l->>'recipient_type' = 'ctv' then 'ctv' else 'nhan_vien' end,
           case when l->>'recipient_type' = 'ctv' then null else nullif(l->>'profile_id', '')::uuid end,
           case when l->>'recipient_type' = 'ctv' then nullif(l->>'agent_id', '')::bigint else null end,
           coalesce(case when l->>'recipient_type' = 'ctv' then (select name from agents a where a.id = nullif(l->>'agent_id', '')::bigint)
                         else (select full_name from profiles p where p.id = nullif(l->>'profile_id', '')::uuid) end, ''),
           case when l->>'base' = 'lai_gop' then 'lai_gop' else 'doanh_thu' end, coalesce(nullif(l->>'rate', '')::numeric, 0),
           nullif(l->>'plan_id', '')::bigint, coalesce(l->>'note', '')
    from jsonb_array_elements(p_lines) l where l->>'payment_id' is null;
  elsif p_new then
    select * into pl from commission_plans where active and is_default and applies_to <> 'ctv' order by id limit 1;
    if pl.id is not null then
      insert into order_commissions (doc_id, recipient_type, profile_id, recipient_name, base, rate, plan_id)
      values (p_order_id, 'nhan_vien', coalesce(o.salesperson_id, o.created_by), coalesce((select full_name from profiles where id = coalesce(o.salesperson_id, o.created_by)), ''), pl.base, pl.rate, pl.id);
    end if;
  end if;
end $$;

create or replace function public.save_commissions(p_order_id bigint, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  perform public.apply_order_commissions(p_order_id, coalesce(p_lines, '[]'::jsonb), false);
end $$;

-- Chi hoa hồng: chỉ dòng đủ điều kiện (đơn đã xác nhận, khách đã trả đủ), cùng 1 người hưởng; tạo 1 phiếu chi
create or replace function public.pay_commissions(p_line_ids bigint[], p_head jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_total numeric := 0; v_name text; v_n int; v_pay record; l record;
begin
  if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select count(distinct coalesce(profile_id::text, 'a' || agent_id)), min(recipient_name), count(*) into v_n, v_name, v_total
    from order_commissions where id = any(p_line_ids);
  if v_n <> 1 then raise exception 'Mỗi lần chi cho 1 người hưởng'; end if;
  v_total := 0;
  for l in select c.*, o.status, o.total, (select coalesce(sum(amount), 0) from payments p where p.order_id = o.id and p.direction = 'thu') paid
             from order_commissions c join orders o on o.id = c.doc_id where c.id = any(p_line_ids) for update of c loop
    if l.payment_id is not null then raise exception 'Có dòng đã chi rồi'; end if;
    if l.status not in ('da_xac_nhan','dang_giao','hoan_tat') or l.paid < l.total then raise exception 'Có dòng chưa đủ điều kiện (đơn chưa xác nhận hoặc khách chưa trả đủ)'; end if;
    v_total := v_total + public.comm_amount((select c from order_commissions c where c.id = l.id));
  end loop;
  if v_total <= 0 then raise exception 'Tổng hoa hồng bằng 0'; end if;
  insert into payments (pay_date, direction, category, partner_name, amount, method, note)
  values (coalesce(nullif(p_head->>'pay_date', '')::date, current_date), 'chi', 'hoa_hong', v_name, v_total,
          coalesce(nullif(p_head->>'method', ''), 'chuyen_khoan'), coalesce(p_head->>'note', ''))
  returning * into v_pay;
  update order_commissions c set paid_amount = public.comm_amount(c), paid_at = now(), payment_id = v_pay.id where c.id = any(p_line_ids);
  return to_jsonb(v_pay);
end $$;

-- Xoá phiếu chi hoa hồng: các dòng quay về "đủ điều kiện"; không cho sửa số tiền phiếu chi hoa hồng
create or replace function public.payments_comm_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update order_commissions set payment_id = null, paid_amount = null, paid_at = null where payment_id = old.id;
    return old;
  end if;
  if old.category = 'hoa_hong' and (new.amount <> old.amount or new.category <> old.category) then
    raise exception 'Phiếu chi hoa hồng không sửa số tiền, loại. Xoá phiếu rồi chi lại ở trang Hoa hồng.';
  end if;
  return new;
end $$;
drop trigger if exists payments_comm_guard on public.payments;
create trigger payments_comm_guard before update or delete on public.payments for each row execute function public.payments_comm_guard();

-- Không xoá đơn đã chi hoa hồng
create or replace function public.orders_comm_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from order_commissions where doc_id = old.id and payment_id is not null) then raise exception 'Đơn đã chi hoa hồng, không xoá được'; end if;
  return old;
end $$;
drop trigger if exists orders_comm_guard on public.orders;
create trigger orders_comm_guard before delete on public.orders for each row execute function public.orders_comm_guard();

-- ---------- 13. RLS ----------
do $$ declare t text; begin
  foreach t in array array['profiles','customers','suppliers','products','orders','order_items','purchases','purchase_items',
                           'pickings','picking_items','stock_counts','count_items','stock_moves','payments','period_closings','doc_history',
                           'app_settings','discount_rules','agents','commission_plans','order_commissions'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (public.is_member() or id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (public.is_manager()) with check (public.is_manager());

-- Khách hàng, NCC: thành viên xem, thêm, sửa; Quản lý xoá
do $$ declare t text; begin
  foreach t in array array['customers','suppliers'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_member())', t||'_insert', t);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_member()) with check (public.is_member())', t||'_update', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_manager())', t||'_delete', t);
  end loop;
end $$;

drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated using (public.is_member());
drop policy if exists products_insert on public.products;
create policy products_insert on public.products for insert to authenticated with check (public.is_manager());
drop policy if exists products_update on public.products;
create policy products_update on public.products for update to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists products_delete on public.products;
create policy products_delete on public.products for delete to authenticated using (public.is_manager());

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated using (public.is_member());
drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders for insert to authenticated with check (public.is_member() and created_by = auth.uid() and status = 'moi');
drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders for update to authenticated
  using (public.is_manager() or (public.is_member() and created_by = auth.uid() and status not in ('hoan_tat','huy')))
  with check (public.is_manager() or (public.is_member() and created_by = auth.uid()));
drop policy if exists orders_delete on public.orders;
create policy orders_delete on public.orders for delete to authenticated using (public.is_manager());

drop policy if exists purchases_select on public.purchases;
create policy purchases_select on public.purchases for select to authenticated using (public.is_member());
drop policy if exists purchases_insert on public.purchases;
create policy purchases_insert on public.purchases for insert to authenticated with check (public.is_member() and created_by = auth.uid() and status = 'nhap');
drop policy if exists purchases_update on public.purchases;
create policy purchases_update on public.purchases for update to authenticated
  using (public.is_manager() or (public.is_member() and created_by = auth.uid() and status not in ('da_nhan','huy')))
  with check (public.is_manager() or (public.is_member() and created_by = auth.uid()));
drop policy if exists purchases_delete on public.purchases;
create policy purchases_delete on public.purchases for delete to authenticated using (public.is_manager());

do $$ declare t text; k text; begin
  foreach t in array array['order_items','purchase_items'] loop
    k := case t when 'order_items' then 'order' else 'purchase' end;
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_doc(%L, doc_id))', t||'_insert', t, k);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_edit_doc(%L, doc_id)) with check (public.can_edit_doc(%L, doc_id))', t||'_update', t, k, k);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_doc(%L, doc_id))', t||'_delete', t, k);
  end loop;
end $$;

-- Kho, kiểm kê, sổ, lịch sử: chỉ xem; ghi qua các hàm save_picking, picking_action, save_count, count_action
do $$ declare t text; begin
  foreach t in array array['pickings','picking_items','stock_counts','count_items','stock_moves','doc_history','period_closings'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t||'_select', t);
  end loop;
end $$;
drop policy if exists period_closings_insert on public.period_closings;
create policy period_closings_insert on public.period_closings for insert to authenticated with check (public.is_manager());
drop policy if exists period_closings_delete on public.period_closings;
create policy period_closings_delete on public.period_closings for delete to authenticated using (public.is_manager());

-- Chiết khấu, CTV, chính sách hoa hồng, cài đặt: thành viên xem, Quản lý thêm sửa xoá
do $$ declare t text; begin
  foreach t in array array['app_settings','discount_rules','agents','commission_plans'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())', t||'_write', t);
  end loop;
end $$;
-- Hoa hồng: Quản lý xem hết, nhân viên chỉ xem phần của mình; ghi qua save_doc / save_commissions / pay_commissions
drop policy if exists order_commissions_select on public.order_commissions;
create policy order_commissions_select on public.order_commissions for select to authenticated
  using (public.is_manager() or (public.is_member() and profile_id = auth.uid()));

-- Phiếu thu chi: nhân viên chỉ lập phiếu thu tiền khách; phiếu chi, chi phí, thu khác, sửa, xoá: Quản lý
drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated using (public.is_member());
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check (public.is_member() and created_by = auth.uid() and ((direction = 'thu' and category = 'ban_hang') or (public.is_manager() and category <> 'hoa_hong')));
drop policy if exists payments_update on public.payments;
create policy payments_update on public.payments for update to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists payments_delete on public.payments;
create policy payments_delete on public.payments for delete to authenticated using (public.is_manager());

-- ---------- 14. Quyền truy cập API ----------
revoke all on public.profiles, public.customers, public.suppliers, public.products, public.orders, public.order_items,
              public.purchases, public.purchase_items, public.pickings, public.picking_items, public.stock_counts, public.count_items,
              public.stock_moves, public.payments, public.period_closings, public.doc_history from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.customers, public.suppliers, public.products, public.orders,
      public.order_items, public.purchases, public.purchase_items, public.payments to authenticated;
grant select on public.pickings, public.picking_items, public.stock_counts, public.count_items, public.stock_moves, public.doc_history to authenticated;
grant select, insert, delete on public.period_closings to authenticated;
grant select, insert, update, delete on public.app_settings, public.discount_rules, public.agents, public.commission_plans to authenticated;
grant select on public.order_commissions to authenticated;
revoke all on public.app_settings, public.discount_rules, public.agents, public.commission_plans, public.order_commissions from anon;

-- Hàm gọi từ giao diện
do $$ declare f text; begin
  foreach f in array array['public.save_doc(text, jsonb, jsonb)','public.save_picking(jsonb, jsonb)','public.picking_action(bigint, text)',
                           'public.save_count(jsonb, jsonb)','public.count_action(bigint, text)','public.can_edit_doc(text, bigint)',
                           'public.is_member()','public.is_manager()','public.lock_date()',
                           'public.save_commissions(bigint, jsonb)','public.pay_commissions(bigint[], jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Hàm nội bộ: không cho gọi thẳng từ API (save_doc chạy quyền người gọi nên vẫn cần sync_doc_stock)
  foreach f in array array['public.new_picking(text, text, text, bigint, text, text, date, text, text)','public.set_picking_lines(bigint, jsonb)',
                           'public.validate_picking(bigint)','public.handle_new_user()','public.after_doc_change()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function public.sync_doc_stock(text, bigint) from public, anon';
  execute 'grant execute on function public.sync_doc_stock(text, bigint) to authenticated';
  -- save_doc chạy quyền người gọi nên cần gọi được; hàm tự kiểm tra Quản lý trước khi đổi danh sách người hưởng
  execute 'revoke execute on function public.apply_order_commissions(bigint, jsonb, boolean) from public, anon';
  execute 'grant execute on function public.apply_order_commissions(bigint, jsonb, boolean) to authenticated';
end $$;
drop function if exists public.stock_adjust(bigint, numeric, text);


-- =====================================================================
-- BẢN 6.0: HOẠT ĐỘNG, TRAO ĐỔI, NGƯỜI THEO DÕI, THÔNG BÁO (giống mail.activity / mail.thread của Odoo)
-- Chưa chạy thử trên Postgres thật: chạy cùng lúc với phần vị trí / lô (Bước 2 trong KE-HOACH.md)
-- =====================================================================
create table if not exists public.followers (
  id bigint generated always as identity primary key,
  model text not null, res_id bigint not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  unique (model, res_id, profile_id)
);
create table if not exists public.activities (
  id bigint generated always as identity primary key,
  model text, res_id bigint, res_name text not null default '',
  type text not null default 'todo' check (type in ('todo','call','email','meeting','remind','upload')),
  summary text not null default '', note text not null default '',
  due_date date not null, user_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now()
);
create index if not exists activities_user_idx on public.activities (user_id, due_date);
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  model text, res_id bigint, res_name text not null default '',
  kind text not null check (kind in ('comment','note','tracking','activity_done')),
  body text not null default '', "values" jsonb,
  author_id uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now()
);
create index if not exists messages_res_idx on public.messages (model, res_id);
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  message_id bigint references public.messages(id) on delete cascade,
  model text, res_id bigint, res_name text not null default '',
  kind text not null, body text not null default '', "values" jsonb,
  author_id uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  read boolean not null default false
);
create index if not exists notifications_profile_idx on public.notifications (profile_id, read);

alter table public.followers enable row level security;
alter table public.activities enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
drop policy if exists followers_rw on public.followers;
create policy followers_rw on public.followers for all to authenticated
  using (public.is_member()) with check (public.is_member() and (profile_id = auth.uid() or public.is_manager()));
drop policy if exists activities_sel on public.activities;
create policy activities_sel on public.activities for select to authenticated using (public.is_member());
drop policy if exists activities_ins on public.activities;
create policy activities_ins on public.activities for insert to authenticated with check (public.is_member());
drop policy if exists activities_upd on public.activities;
create policy activities_upd on public.activities for update to authenticated using (public.is_manager() or user_id = auth.uid() or created_by = auth.uid());
drop policy if exists activities_del on public.activities;
create policy activities_del on public.activities for delete to authenticated using (public.is_manager() or user_id = auth.uid() or created_by = auth.uid());
drop policy if exists messages_sel on public.messages;
create policy messages_sel on public.messages for select to authenticated using (public.is_member());
drop policy if exists messages_ins on public.messages;
create policy messages_ins on public.messages for insert to authenticated with check (public.is_member() and author_id = auth.uid() and kind in ('comment','note'));
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for select to authenticated using (profile_id = auth.uid());
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- Tên hiển thị của bản ghi (mã chứng từ, tên đối tác...)
create or replace function public.res_name(p_model text, p_id bigint) returns text language sql stable security definer set search_path = public as $$
  select coalesce(case p_model
    when 'order' then (select code || ' · ' || partner_name from orders where id = p_id)
    when 'purchase' then (select code || ' · ' || partner_name from purchases where id = p_id)
    when 'customer' then (select name from customers where id = p_id)
    when 'supplier' then (select name from suppliers where id = p_id)
    when 'product' then (select '[' || sku || '] ' || name from products where id = p_id)
    when 'picking' then (select code from pickings where id = p_id)
    when 'count' then (select code from stock_counts where id = p_id) end, '');
$$;

-- Tin nhắn mới: điền tên bản ghi, người gửi tự theo dõi (tin nhắn), tạo thông báo cho người nhận
-- comment / tracking: người theo dõi + người được @nhắc; note: chỉ người được @nhắc; activity_done: người theo dõi + người giao việc (truyền qua values->>'notify')
create or replace function public.messages_fanout() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.res_name = '' then new.res_name := public.res_name(new.model, new.res_id); end if;
  if tg_op = 'INSERT' and new.kind = 'comment' and new.model is not null and new.author_id is not null then
    insert into followers (model, res_id, profile_id) values (new.model, new.res_id, new.author_id) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists messages_fanout_b on public.messages;
create trigger messages_fanout_b before insert on public.messages for each row execute function public.messages_fanout();

create or replace function public.messages_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (profile_id, message_id, model, res_id, res_name, kind, body, "values", author_id, created_at)
  select distinct r.pid, new.id, new.model, new.res_id, new.res_name, new.kind, new.body, new."values", new.author_id, new.created_at
  from (
    select f.profile_id as pid from followers f where new.kind <> 'note' and f.model = new.model and f.res_id = new.res_id
    union select p.id from profiles p where p.active and position('@' || p.full_name in new.body) > 0
    union select (new."values"->0->>'notify')::uuid where new.kind = 'activity_done' and new."values"->0->>'notify' is not null
  ) r where r.pid is not null and r.pid is distinct from new.author_id;
  return null;
end $$;
drop trigger if exists messages_notify_a on public.messages;
create trigger messages_notify_a after insert on public.messages for each row execute function public.messages_notify();

-- Giao việc: người được giao theo dõi bản ghi và nhận thông báo
create or replace function public.activities_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.res_name := public.res_name(new.model, new.res_id);
  if new.model is not null then insert into followers (model, res_id, profile_id) values (new.model, new.res_id, new.user_id) on conflict do nothing; end if;
  if (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) and new.user_id is distinct from auth.uid() then
    insert into notifications (profile_id, model, res_id, res_name, kind, body, "values", author_id)
    values (new.user_id, new.model, new.res_id, new.res_name, 'activity', new.summary,
      jsonb_build_array(jsonb_build_object('f','type','label','Loại','old','','new',new.type), jsonb_build_object('f','due','label','Hạn','old','','new',new.due_date)), auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists activities_notify_b on public.activities;
create trigger activities_notify_b before insert or update on public.activities for each row execute function public.activities_notify();

-- Đánh dấu xong: xoá hoạt động, ghi vào trao đổi, báo người giao
create or replace function public.done_activity(p_id bigint, p_feedback text) returns void language plpgsql security definer set search_path = public as $$
declare a activities;
begin
  select * into a from activities where id = p_id;
  if not found then raise exception 'Không tìm thấy hoạt động'; end if;
  if not (public.is_manager() or a.user_id = auth.uid() or a.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  delete from activities where id = p_id;
  insert into messages (model, res_id, res_name, kind, body, "values", author_id)
  values (a.model, a.res_id, a.res_name, 'activity_done', coalesce(p_feedback, ''),
    jsonb_build_array(jsonb_build_object('f','type','label',a.type,'old','','new',a.summary,'notify',a.created_by)), auth.uid());
end $$;
revoke execute on function public.done_activity(bigint, text) from public, anon;
-- res_name trả tên khách / NCC: chỉ trigger nội bộ dùng, không cho gọi qua API (kể cả người chưa đăng nhập)
revoke execute on function public.res_name(text, bigint) from public, anon, authenticated;
grant execute on function public.done_activity(bigint, text) to authenticated;

-- Người tạo chứng từ tự theo dõi; đổi trạng thái thì ghi 1 dòng thay đổi (tracking) để báo người theo dõi
create or replace function public.history_track() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'tao' and new.changed_by is not null then
    insert into followers (model, res_id, profile_id) values (new.doc_type, new.doc_id, new.changed_by) on conflict do nothing;
  elsif new.action = 'doi_trang_thai' and new.from_status is distinct from new.to_status then
    insert into messages (model, res_id, kind, "values", author_id)
    values (new.doc_type, new.doc_id, 'tracking', jsonb_build_array(jsonb_build_object('f','status','label','Trạng thái','old',new.from_status,'new',new.to_status)), new.changed_by);
  end if;
  return null;
end $$;
drop trigger if exists doc_history_track on public.doc_history;
create trigger doc_history_track after insert on public.doc_history for each row execute function public.history_track();

-- =====================================================================
-- Bản 6.2 (03/12/2026): tài khoản, mật khẩu, bảo mật
-- =====================================================================
-- Mật khẩu tạm do Quản lý cấp: bắt đổi ở lần đăng nhập đầu
alter table public.profiles add column if not exists must_change_password boolean not null default false;

-- Người dùng tự sửa họ tên của mình (không sửa được vai trò, trạng thái)
create or replace function public.update_my_profile(p_full_name text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if length(trim(coalesce(p_full_name, ''))) not between 1 and 120 then raise exception 'Họ tên từ 1 đến 120 ký tự'; end if;
  update profiles set full_name = trim(p_full_name) where id = auth.uid();
end $$;
revoke execute on function public.update_my_profile(text) from public, anon;
grant execute on function public.update_my_profile(text) to authenticated;

-- Bỏ cờ mật khẩu tạm sau khi người dùng đã tự đặt mật khẩu
create or replace function public.clear_must_change_password() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Chưa đăng nhập'; end if;
  update profiles set must_change_password = false where id = auth.uid();
end $$;
revoke execute on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;

-- Tự đăng xuất sau 30 phút không dùng (Quản lý đổi trong app)
insert into public.app_settings (key, value) values ('idle_logout_minutes', '30') on conflict (key) do nothing;

-- Luôn còn ít nhất 1 Quản lý đang hoạt động (chặn cả khi sửa thẳng qua API)
create or replace function public.keep_one_manager() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (old.role = 'quan_ly' and old.active) and not (new.role = 'quan_ly' and new.active)
     and not exists (select 1 from profiles where id <> old.id and role = 'quan_ly' and active) then
    raise exception 'Cần ít nhất 1 Quản lý đang hoạt động';
  end if;
  return new;
end $$;
drop trigger if exists profiles_keep_manager on public.profiles;
create trigger profiles_keep_manager before update on public.profiles for each row execute function public.keep_one_manager();

-- Nhân viên bán hàng: chỉ Quản lý đổi được, kể cả khi ghi thẳng vào bảng qua API
create or replace function public.guard_salesperson() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_manager() then
    if tg_op = 'INSERT' then new.salesperson_id := coalesce(new.salesperson_id, new.created_by, auth.uid()); end if;
    return new;
  end if;
  if tg_op = 'INSERT' then new.salesperson_id := auth.uid();
  elsif new.salesperson_id is distinct from old.salesperson_id then raise exception 'Chỉ Quản lý đổi được nhân viên bán hàng';
  end if;
  return new;
end $$;
drop trigger if exists orders_guard_salesperson on public.orders;
create trigger orders_guard_salesperson before insert or update on public.orders for each row execute function public.guard_salesperson();

-- =====================================================================
-- Bản 6.3 (03/12/2026): brand, hình ảnh, bảng giá kiểu Odoo, giai đoạn đơn bán + thời gian từng giai đoạn,
-- duyệt giá ngoài chính sách, cần hỗ trợ, lý do mất đơn, vòng đời khách
-- =====================================================================
create table if not exists public.brands (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0), code_prefix text not null default '', logo text not null default '', note text not null default '',
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.pricelists (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0), note text not null default '', active boolean not null default true, is_default boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create table if not exists public.pricelist_items (
  id bigint generated always as identity primary key,
  pricelist_id bigint not null references public.pricelists(id) on delete cascade,
  apply text not null default 'all' check (apply in ('all','brand','product')),
  brand_id bigint references public.brands(id) on delete cascade, product_id bigint references public.products(id) on delete cascade,
  min_qty numeric not null default 0 check (min_qty >= 0), from_date date, to_date date,
  compute text not null default 'pct' check (compute in ('pct','fixed','minus','promo')),
  value numeric not null default 0 check (value >= 0), buy_qty numeric not null default 0, free_qty numeric not null default 0,
  note text not null default '', sequence int not null default 10,
  check ((apply <> 'brand' or brand_id is not null) and (apply <> 'product' or product_id is not null)),
  check (compute <> 'pct' or value <= 100),
  check (compute <> 'promo' or (buy_qty > 0 and free_qty > 0))
);
create index if not exists pricelist_items_pl_idx on public.pricelist_items (pricelist_id);

alter table public.products add column if not exists brand_id bigint references public.brands(id) on delete set null;
alter table public.products add column if not exists image text not null default '';
alter table public.products add column if not exists invoice_name text not null default '';
alter table public.products add column if not exists category text not null default '';
alter table public.customers add column if not exists province text not null default '';
alter table public.customers add column if not exists pricelist_id bigint references public.pricelists(id) on delete set null;
alter table public.customers add column if not exists lifecycle text check (lifecycle in ('tiem_nang','moi','dang_mua','nguy_co','ngu_dong','mat'));
alter table public.customers add column if not exists lifecycle_manual boolean not null default false;
alter table public.customers add column if not exists lifecycle_at timestamptz;

alter table public.orders add column if not exists stage text not null default 'bao_gia' check (stage in ('bao_gia','dam_phan'));
alter table public.orders add column if not exists approval_state text check (approval_state in ('can_duyet','duyet','tu_choi'));
alter table public.orders add column if not exists approval_note text not null default '';
alter table public.orders add column if not exists approval_sig text;
alter table public.orders add column if not exists approval_by uuid references public.profiles(id) on delete set null;
alter table public.orders add column if not exists approval_at timestamptz;
alter table public.orders add column if not exists help_reason text check (help_reason in ('gia','ton_kho','giao_hang','cong_no','ky_thuat','khac'));
alter table public.orders add column if not exists help_note text not null default '';
alter table public.orders add column if not exists help_to uuid references public.profiles(id) on delete set null;
alter table public.orders add column if not exists help_at timestamptz;
alter table public.orders add column if not exists help_by uuid references public.profiles(id) on delete set null;
alter table public.orders add column if not exists lost_reason text not null default '';

-- Nhật ký giai đoạn đơn bán và vòng đời khách: chỉ trigger / hàm hệ thống ghi, không ai sửa xoá được
create table if not exists public.order_stages (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.orders(id) on delete cascade,
  stage text not null, at timestamptz not null default now(), by uuid references public.profiles(id) on delete set null default auth.uid()
);
create index if not exists order_stages_doc_idx on public.order_stages (doc_id, at);
create table if not exists public.customer_stages (
  id bigint generated always as identity primary key,
  customer_id bigint not null references public.customers(id) on delete cascade,
  state text not null, manual boolean not null default false, note text not null default '',
  at timestamptz not null default now(), by uuid references public.profiles(id) on delete set null default auth.uid()
);
create index if not exists customer_stages_c_idx on public.customer_stages (customer_id, at);

do $$ declare t text; begin
  foreach t in array array['brands','pricelists'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
  end loop;
end $$;

alter table public.brands enable row level security;
alter table public.pricelists enable row level security;
alter table public.pricelist_items enable row level security;
alter table public.order_stages enable row level security;
alter table public.customer_stages enable row level security;
do $$ declare t text; begin
  foreach t in array array['brands','pricelists','pricelist_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())', t || '_write', t);
  end loop;
  foreach t in array array['order_stages','customer_stages'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t || '_select', t);
  end loop;
end $$;
-- Nhân viên không tự đổi bảng giá của khách (ảnh hưởng giá bán)
create or replace function public.guard_customer_pricelist() returns trigger language plpgsql set search_path = public as $$
begin
  if not public.is_manager() and current_setting('app.bypass', true) is distinct from 'on' then
    if tg_op = 'INSERT' then new.pricelist_id := null; new.lifecycle := null; new.lifecycle_manual := false;
    elsif new.pricelist_id is distinct from old.pricelist_id or new.lifecycle is distinct from old.lifecycle or new.lifecycle_manual is distinct from old.lifecycle_manual then
      raise exception 'Chỉ Quản lý đổi được bảng giá và trạng thái vòng đời của khách';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists customers_guard_pl on public.customers;
create trigger customers_guard_pl before insert or update on public.customers for each row execute function public.guard_customer_pricelist();

-- ---------- Bảng giá: % chiết khấu theo bảng giá của khách cho 1 dòng (cùng thứ tự ưu tiên với giao diện) ----------
create or replace function public.pricelist_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  with pl as (
    select coalesce((select c.pricelist_id from customers c join pricelists x on x.id = c.pricelist_id and x.active where c.id = p_customer),
                    (select id from pricelists where is_default and active order by id limit 1)) as id
  ), p as (select id, price, brand_id from products where id = p_product)
  select coalesce((
    select greatest(0, least(100, case r.compute when 'pct' then r.value
      when 'fixed' then case when p.price > 0 then (1 - r.value / p.price) * 100 else 0 end
      else case when p.price > 0 then r.value / p.price * 100 else 0 end end))
    from pricelist_items r, pl, p
    where r.pricelist_id = pl.id and r.compute <> 'promo' and p_qty >= r.min_qty
      and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date)
      and (r.apply = 'all' or (r.apply = 'brand' and r.brand_id = p.brand_id) or (r.apply = 'product' and r.product_id = p.id))
    order by case r.apply when 'product' then 0 when 'brand' then 1 else 2 end, r.min_qty desc, r.sequence, r.id limit 1), 0);
$$;

-- ---------- Giai đoạn đơn bán ----------
create or replace function public.order_stage_key(o public.orders) returns text language sql immutable as $$
  select case o.status when 'moi' then (case when o.approval_state = 'can_duyet' then 'cho_duyet' else coalesce(o.stage, 'bao_gia') end)
    when 'da_xac_nhan' then 'don_ban' when 'dang_giao' then 'xuat_kho' when 'hoan_tat' then 'da_giao' else 'huy' end;
$$;
create or replace function public.order_stage_log() returns trigger language plpgsql security definer set search_path = public as $$
declare k text := public.order_stage_key(new); last text;
begin
  select stage into last from order_stages where doc_id = new.id order by at desc, id desc limit 1;
  if last is distinct from k then insert into order_stages (doc_id, stage, by) values (new.id, k, auth.uid()); end if;
  return null;
end $$;
drop trigger if exists orders_stage_log on public.orders;
create trigger orders_stage_log after insert or update on public.orders for each row execute function public.order_stage_log();
-- Đơn cũ trước bản 6.3: ghi 1 dòng giai đoạn hiện tại theo giờ sửa cuối
insert into public.order_stages (doc_id, stage, at, by)
select o.id, public.order_stage_key(o), o.updated_at, o.updated_by from public.orders o
where not exists (select 1 from public.order_stages s where s.doc_id = o.id);

-- Chốt chặn trên đơn: các cột duyệt giá, hỗ trợ, giai đoạn chỉ đổi qua hàm hệ thống; chưa duyệt giá thì nhân viên không chốt đơn
create or replace function public.guard_order_meta() returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('app.bypass', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.approval_state := null; new.approval_by := null; new.approval_at := null; new.help_reason := null; new.help_to := null; new.help_at := null; new.help_by := null; new.stage := 'bao_gia';
    elsif (new.approval_state, new.approval_by, new.help_reason, new.help_to, new.stage, new.lost_reason) is distinct from (old.approval_state, old.approval_by, old.help_reason, old.help_to, old.stage, old.lost_reason) then
      raise exception 'Dùng nút trên đơn để đổi giai đoạn, duyệt giá, cần hỗ trợ';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'moi' and new.status = 'da_xac_nhan' and old.approval_state = 'can_duyet' then
    if not public.is_manager() then raise exception 'Đơn có giá ngoài chính sách đang chờ Quản lý duyệt, chưa chốt được.'; end if;
    new.approval_state := 'duyet'; new.approval_by := auth.uid(); new.approval_at := now();
  end if;
  if tg_op = 'UPDATE' and new.status <> 'huy' and old.status = 'huy' then new.lost_reason := ''; end if;
  return new;
end $$;
drop trigger if exists orders_guard_meta on public.orders;
create trigger orders_guard_meta before insert or update on public.orders for each row execute function public.guard_order_meta();

-- Đánh dấu cần duyệt giá sau khi lưu đơn (gọi từ save_doc): đọc dòng hàng đã lưu trong database, không nhận dữ liệu từ ngoài
-- Nhân viên cho chiết khấu vượt cả hạn mức lẫn bảng giá của khách thì chờ duyệt; giá không đổi so với lúc đã duyệt thì giữ "đã duyệt"
create or replace function public.mark_price_approval(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare o orders; v_max numeric; v_list numeric; v_sub numeric; v_allowed numeric; v_over boolean; v_sig text; v_pct numeric;
begin
  select * into o from orders where id = p_id;
  if not found or o.status <> 'moi' or public.is_manager() then return; end if;
  select coalesce((select (value #>> '{}')::numeric from app_settings where key = 'staff_max_discount'), 10) into v_max;
  with l as (select i.*, greatest(v_max, public.pricelist_pct(o.partner_id, i.product_id, i.qty, o.order_date)) as allow from order_items i where i.doc_id = p_id)
  select coalesce(sum(qty * price), 0), coalesce(sum(round(qty * price * (1 - discount / 100))), 0),
         coalesce(sum(round(qty * price * (1 - least(discount, allow) / 100))), 0), coalesce(bool_or(discount > allow + 0.000001), false)
    into v_list, v_sub, v_allowed, v_over from l;
  v_pct := case when v_list > 0 then (v_list - v_sub + o.discount) / v_list * 100 else 0 end;
  v_over := v_over or (v_list > 0 and v_pct > greatest(v_max, (v_list - v_allowed) / v_list * 100) + 0.01);
  select md5(coalesce(string_agg(coalesce(product_id::text, product_name) || ':' || price::text || ':' || discount::text, ',' order by coalesce(product_id::text, product_name), price), '') || '|' || o.discount::text)
    into v_sig from order_items where doc_id = p_id;
  perform set_config('app.bypass', 'on', true);
  if v_over and not (o.approval_state = 'duyet' and o.approval_sig = v_sig) then
    if o.approval_state is distinct from 'can_duyet' then
      update orders set approval_state = 'can_duyet', approval_sig = v_sig, approval_note = format('Chiết khấu %s%% vượt hạn mức %s%% (ngoài bảng giá, chính sách)', round(v_pct, 1), v_max) where id = p_id;
      insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id)
      select p.id, 'order', o.id, o.code || ' · ' || o.partner_name, 'note', 'Gửi Quản lý duyệt giá đơn ' || o.code, auth.uid() from profiles p where p.role = 'quan_ly' and p.active;
    else update orders set approval_sig = v_sig where id = p_id; end if;
  elsif not v_over and o.approval_state = 'can_duyet' then
    update orders set approval_state = null, approval_note = '' where id = p_id;
  end if;
  perform set_config('app.bypass', 'off', true);
end $$;
revoke execute on function public.mark_price_approval(bigint) from public, anon;
grant execute on function public.mark_price_approval(bigint) to authenticated;

-- ---------- Hàm cho giao diện ----------
create or replace function public.set_order_stage(p_id bigint, p_stage text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_id;
  if not found then raise exception 'Không tìm thấy đơn'; end if;
  if not public.can_edit_doc('order', p_id) then raise exception 'Bạn không có quyền sửa đơn này'; end if;
  if o.status <> 'moi' then raise exception 'Chỉ báo giá mới chuyển giữa Báo giá và Đàm phán'; end if;
  if p_stage not in ('bao_gia','dam_phan') then raise exception 'Giai đoạn không hợp lệ'; end if;
  if o.approval_state = 'can_duyet' then raise exception 'Đơn đang chờ duyệt giá'; end if;
  perform set_config('app.bypass', 'on', true);
  update orders set stage = p_stage where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into messages (model, res_id, res_name, kind, "values") values ('order', p_id, o.code || ' · ' || o.partner_name, 'tracking',
    jsonb_build_array(jsonb_build_object('f','stage','label','Giai đoạn','old', case o.stage when 'dam_phan' then 'Đàm phán' else 'Báo giá' end, 'new', case p_stage when 'dam_phan' then 'Đàm phán' else 'Báo giá' end)));
end $$;

create or replace function public.approve_order_price(p_id bigint, p_ok boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  if not public.is_manager() then raise exception 'Chỉ Quản lý duyệt giá'; end if;
  select * into o from orders where id = p_id;
  if not found or o.approval_state is distinct from 'can_duyet' then raise exception 'Đơn không ở trạng thái chờ duyệt giá'; end if;
  perform set_config('app.bypass', 'on', true);
  update orders set approval_state = case when p_ok then 'duyet' else 'tu_choi' end, approval_by = auth.uid(), approval_at = now(),
    approval_note = coalesce(nullif(trim(p_note), ''), approval_note), stage = case when p_ok then stage else 'dam_phan' end where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into messages (model, res_id, res_name, kind, body) values ('order', p_id, o.code || ' · ' || o.partner_name, 'note',
    case when p_ok then 'Đã duyệt giá' else 'Từ chối giá, sửa lại giá theo chính sách' end || coalesce(': ' || nullif(trim(p_note), ''), ''));
  insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id)
  values (coalesce(o.salesperson_id, o.created_by), 'order', p_id, o.code || ' · ' || o.partner_name, 'note', case when p_ok then 'Đã duyệt giá đơn ' else 'Từ chối giá đơn ' end || o.code, auth.uid());
end $$;

create or replace function public.request_order_help(p_id bigint, p_reason text, p_note text, p_to uuid) returns void language plpgsql security definer set search_path = public as $$
declare o orders; v_to uuid;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into o from orders where id = p_id;
  if not found then raise exception 'Không tìm thấy đơn'; end if;
  v_to := coalesce(p_to, (select id from profiles where role = 'quan_ly' and active order by created_at limit 1));
  if not exists (select 1 from profiles where id = v_to and active) then raise exception 'Người hỗ trợ không hợp lệ'; end if;
  perform set_config('app.bypass', 'on', true);
  update orders set help_reason = p_reason, help_note = left(coalesce(p_note, ''), 500), help_to = v_to, help_at = now(), help_by = auth.uid() where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into activities (model, res_id, res_name, type, summary, note, due_date, user_id)
  values ('order', p_id, o.code || ' · ' || o.partner_name, 'todo', 'Hỗ trợ: ' || p_reason, coalesce(p_note, ''), current_date, v_to);
  insert into followers (model, res_id, profile_id) values ('order', p_id, v_to) on conflict do nothing;
  insert into messages (model, res_id, res_name, kind, body) values ('order', p_id, o.code || ' · ' || o.partner_name, 'note', 'Cần hỗ trợ (' || p_reason || ')' || coalesce(': ' || nullif(trim(p_note), ''), ''));
end $$;

create or replace function public.resolve_order_help(p_id bigint, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_id;
  if not found or o.help_reason is null then raise exception 'Đơn không có yêu cầu hỗ trợ'; end if;
  if not (public.is_manager() or o.help_to = auth.uid() or o.help_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  delete from activities where model = 'order' and res_id = p_id and summary like 'Hỗ trợ:%';
  perform set_config('app.bypass', 'on', true);
  update orders set help_reason = null, help_note = '', help_to = null, help_at = null, help_by = null where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into messages (model, res_id, res_name, kind, body) values ('order', p_id, o.code || ' · ' || o.partner_name, 'note', 'Đã hỗ trợ xong' || coalesce(': ' || nullif(trim(p_note), ''), ''));
end $$;

create or replace function public.set_lost_reason(p_id bigint, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_manager() or exists (select 1 from orders where id = p_id and created_by = auth.uid() and public.is_member())) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_reason not in ('gia_cao','het_hang','khach_hoan','hang_khac','cong_no','tra_hang','nhap_sai','khac') then raise exception 'Lý do không hợp lệ'; end if;
  perform set_config('app.bypass', 'on', true);
  update orders set lost_reason = p_reason where id = p_id and status = 'huy';
  perform set_config('app.bypass', 'off', true);
end $$;

create or replace function public.set_customer_lifecycle(p_id bigint, p_state text, p_manual boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare c customers;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_manual and not public.is_manager() then raise exception 'Chỉ Quản lý đặt tay trạng thái khách'; end if;
  if p_state not in ('tiem_nang','moi','dang_mua','nguy_co','ngu_dong','mat') then raise exception 'Trạng thái không hợp lệ'; end if;
  select * into c from customers where id = p_id;
  if not found then raise exception 'Không tìm thấy khách'; end if;
  if c.lifecycle is not distinct from p_state and c.lifecycle_manual = p_manual then return; end if;
  -- Tự tính (không đặt tay) thì không ghi đè trạng thái Quản lý đã đặt tay
  if not p_manual and c.lifecycle_manual and not public.is_manager() then return; end if;
  perform set_config('app.bypass', 'on', true);
  update customers set lifecycle = p_state, lifecycle_manual = p_manual, lifecycle_at = now() where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into customer_stages (customer_id, state, manual, note) values (p_id, p_state, p_manual, left(coalesce(p_note, ''), 300));
end $$;

do $$ declare f text; begin
  foreach f in array array['set_order_stage(bigint, text)','approve_order_price(bigint, boolean, text)','request_order_help(bigint, text, text, uuid)','resolve_order_help(bigint, text)','set_lost_reason(bigint, text)','set_customer_lifecycle(bigint, text, boolean, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.pricelist_pct(bigint, bigint, numeric, date) from public, anon;
grant execute on function public.pricelist_pct(bigint, bigint, numeric, date) to authenticated;

insert into public.app_settings (key, value) values ('stage_sla', '{"bao_gia":3,"dam_phan":5,"cho_duyet":1,"don_ban":2,"xuat_kho":3,"da_giao":15}') on conflict (key) do nothing;

-- ---------- Kho ảnh (logo brand, ảnh sản phẩm): bucket công khai để hiện ảnh, chỉ thành viên được tải lên ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 2097152, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/webp','image/jpeg','image/png'];
drop policy if exists media_insert on storage.objects;
create policy media_insert on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.is_member());
drop policy if exists media_update on storage.objects;
create policy media_update on storage.objects for update to authenticated using (bucket_id = 'media' and public.is_manager());
drop policy if exists media_delete on storage.objects;
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and public.is_manager());


-- =====================================================================
-- Bản 6.4 (04/12/2026): bảo hành, khách trả hàng, thuế GTGT đơn mua, kho của chứng từ, góp ý luồng
-- =====================================================================
-- Vị trí kho (bảng tối thiểu; tồn theo vị trí / lô trên database còn nằm trong danh sách SQL Bước 2 của KE-HOACH)
create table if not exists public.locations (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null default '', active boolean not null default true, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now()
);
insert into public.locations (code, name, note) select 'KHO', 'Kho chính', 'Vị trí mặc định' where not exists (select 1 from public.locations);
alter table public.locations enable row level security;
drop policy if exists locations_select on public.locations;
create policy locations_select on public.locations for select to authenticated using (public.is_member());
drop policy if exists locations_write on public.locations;
create policy locations_write on public.locations for all to authenticated using (public.is_manager()) with check (public.is_manager());
alter table public.pickings add column if not exists location_id bigint references public.locations(id) on delete set null;
alter table public.pickings add column if not exists dest_location_id bigint references public.locations(id) on delete set null;
alter table public.products add column if not exists warranty_months numeric not null default 0 check (warranty_months >= 0);
alter table public.orders add column if not exists location_id bigint references public.locations(id) on delete set null;
alter table public.purchases add column if not exists location_id bigint references public.locations(id) on delete set null;
alter table public.purchases add column if not exists vat_rate numeric not null default 0;
alter table public.purchases add column if not exists vat_amount numeric not null default 0 check (vat_amount >= 0);
alter table public.pickings drop constraint if exists pickings_reason_check;
alter table public.pickings add constraint pickings_reason_check check (reason in ('mua','tra_ban','nhap_khac','ban','tra_mua','hang_hong','qua_tang','noi_bo','xuat_khac','bao_hanh','chuyen_kho'));

-- Phiếu kho sinh từ đơn bán / đơn mua lấy kho của chứng từ (không chọn thì kho mặc định)
create or replace function public.picking_doc_location() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null and new.src_type = 'order' then select location_id into new.location_id from orders where id = new.src_id;
  elsif new.location_id is null and new.src_type = 'purchase' then select location_id into new.location_id from purchases where id = new.src_id; end if;
  return new;
end $$;
drop trigger if exists pickings_doc_location on public.pickings;
create trigger pickings_doc_location before insert on public.pickings for each row execute function public.picking_doc_location();

-- Phiếu bảo hành
create table if not exists public.warranty_claims (
  id bigint generated always as identity primary key,
  code text unique,
  customer_id bigint references public.customers(id) on delete set null, partner_name text not null default '', phone text not null default '',
  product_id bigint references public.products(id) on delete set null, product_name text not null default '',
  order_id bigint references public.orders(id) on delete set null, serial text not null default '', qty numeric not null default 1 check (qty > 0),
  issue text not null default '', received_date date not null default current_date,
  status text not null default 'tiep_nhan' check (status in ('tiep_nhan','kiem_tra','gui_hang','dang_xu_ly','cho_tra','da_tra','tu_choi','huy')),
  resolution text check (resolution in ('sua','doi_moi','tra_tien','tu_choi')),
  assigned_to uuid references public.profiles(id) on delete set null, supplier_id bigint references public.suppliers(id) on delete set null,
  cost numeric not null default 0 check (cost >= 0), note text not null default '',
  done_date date, returned_date date, in_warranty boolean not null default false, warranty_end date,
  picking_id bigint references public.pickings(id) on delete set null, payment_id bigint references public.payments(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create index if not exists warranty_claims_status_idx on public.warranty_claims (status);
drop trigger if exists warranty_claims_audit on public.warranty_claims;
create trigger warranty_claims_audit before insert or update on public.warranty_claims for each row execute function public.set_audit();
drop trigger if exists warranty_claims_code on public.warranty_claims;
create trigger warranty_claims_code before insert or update on public.warranty_claims for each row execute function public.set_code();
alter table public.warranty_claims enable row level security;
drop policy if exists warranty_select on public.warranty_claims;
create policy warranty_select on public.warranty_claims for select to authenticated using (public.is_member());
drop policy if exists warranty_insert on public.warranty_claims;
create policy warranty_insert on public.warranty_claims for insert to authenticated with check (public.is_member());
drop policy if exists warranty_update on public.warranty_claims;
create policy warranty_update on public.warranty_claims for update to authenticated
  using (public.is_manager() or (public.is_member() and status not in ('da_tra','tu_choi','huy')))
  with check (public.is_member());
drop policy if exists warranty_delete on public.warranty_claims;
create policy warranty_delete on public.warranty_claims for delete to authenticated using (public.is_manager());
insert into public.app_settings (key, value) values ('warranty_sla', '7') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('vat_in_cost', 'true') on conflict (key) do nothing;

-- Góp ý trên sơ đồ hệ thống
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  node text not null, title text not null default '', body text not null check (length(trim(body)) between 1 and 4000),
  status text not null default 'moi' check (status in ('moi','ghi_nhan','da_xu_ly')), reply text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated using (public.is_member());
drop policy if exists feedback_insert on public.feedback;
create policy feedback_insert on public.feedback for insert to authenticated with check (public.is_member() and created_by = auth.uid() and status = 'moi' and reply = '');
drop policy if exists feedback_update on public.feedback;
create policy feedback_update on public.feedback for update to authenticated using (public.is_manager() or created_by = auth.uid()) with check (public.is_manager() or (created_by = auth.uid() and status = 'moi'));
drop policy if exists feedback_delete on public.feedback;
create policy feedback_delete on public.feedback for delete to authenticated using (public.is_manager());

-- ================= Bản 6.5: hàng hoá / dịch vụ, vòng đời khách tự động =================
-- Sản phẩm chia 2 loại: hàng hoá (có tồn kho) và dịch vụ (bảo hành, lắp đặt, vận chuyển...: không có tồn kho)
alter table public.products add column if not exists kind text not null default 'hang_hoa';
alter table public.products drop constraint if exists products_kind_check;
alter table public.products add constraint products_kind_check check (kind in ('hang_hoa','dich_vu'));
create or replace function public.is_service(p_id bigint) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select kind = 'dich_vu' from products where id = p_id), false) $$;
-- Đổi sang dịch vụ khi đã có sổ kho sẽ làm lệch tồn: chặn; dịch vụ không theo lô, không có tồn tối thiểu
create or replace function public.guard_product_kind() returns trigger language plpgsql set search_path = public as $$
begin
  if new.kind = 'dich_vu' then
    if tg_op = 'UPDATE' and old.kind <> 'dich_vu' and exists (select 1 from stock_moves where product_id = new.id) then
      raise exception 'Sản phẩm đã có nhập xuất kho nên không đổi sang dịch vụ được. Tạo mã dịch vụ mới và ngừng bán mã này.';
    end if;
    new.tracking := 'none'; new.min_qty := 0;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_product_kind on public.products;
create trigger trg_guard_product_kind before insert or update on public.products for each row execute function public.guard_product_kind();
-- Phiếu kho, phiếu kiểm kê không nhận dòng dịch vụ
create or replace function public.guard_no_service_line() returns trigger language plpgsql set search_path = public as $$
begin
  if new.product_id is not null and public.is_service(new.product_id) then
    raise exception '"%" là dịch vụ, không có tồn kho nên không đưa vào phiếu kho, kiểm kê.', (select name from products where id = new.product_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_no_service_pick on public.picking_items;
create trigger trg_no_service_pick before insert or update on public.picking_items for each row execute function public.guard_no_service_line();
drop trigger if exists trg_no_service_count on public.count_items;
create trigger trg_no_service_count before insert or update on public.count_items for each row execute function public.guard_no_service_line();

-- Vòng đời khách: máy chủ tự tính từ đơn đã chốt, bỏ qua trạng thái gửi lên; không còn đặt tay
create or replace function public.customer_lifecycle_calc(p_id bigint) returns text language plpgsql stable security definer set search_path = public as $$
declare v_n int; v_first date; v_last date; v_cycle numeric; v_since int; v_since_first int;
begin
  select count(distinct order_date), min(order_date), max(order_date) into v_n, v_first, v_last
    from orders where partner_id = p_id and status in ('da_xac_nhan','dang_giao','hoan_tat');
  if coalesce(v_n, 0) = 0 then return 'tiem_nang'; end if;
  v_since := current_date - v_last; v_since_first := current_date - v_first;
  v_cycle := case when v_n > 1 then round((v_last - v_first)::numeric / (v_n - 1)) else 0 end;
  if v_since > 180 then return 'mat'; end if;
  if v_since > 90 then return 'ngu_dong'; end if;
  if v_since_first <= 30 then return 'moi'; end if;
  if v_since > greatest(coalesce(nullif(v_cycle, 0), 30) * 1.5, 30) then return 'nguy_co'; end if;
  return 'dang_mua';
end $$;
create or replace function public.set_customer_lifecycle(p_id bigint, p_state text, p_manual boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare c customers; v_state text;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_manual then raise exception 'Vòng đời khách do app tự tính, không đổi tay được'; end if;
  select * into c from customers where id = p_id;
  if not found then raise exception 'Không tìm thấy khách'; end if;
  v_state := public.customer_lifecycle_calc(p_id);
  if c.lifecycle is not distinct from v_state and not c.lifecycle_manual then return; end if;
  perform set_config('app.bypass', 'on', true);
  update customers set lifecycle = v_state, lifecycle_manual = false, lifecycle_at = now() where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into customer_stages (customer_id, state, manual, note) values (p_id, v_state, false, left(coalesce(p_note, ''), 300));
end $$;
revoke execute on function public.customer_lifecycle_calc(bigint) from public, anon;
grant execute on function public.customer_lifecycle_calc(bigint) to authenticated;
revoke execute on function public.is_service(bigint) from public, anon;
grant execute on function public.is_service(bigint) to authenticated;
-- Khách từng đặt tay ở bản 6.3, 6.4: trả về tự tính
do $$ begin
  perform set_config('app.bypass', 'on', true);
  update public.customers set lifecycle_manual = false where lifecycle_manual;
  perform set_config('app.bypass', 'off', true);
end $$;
-- Cột vòng đời chỉ ghi được qua set_customer_lifecycle (kể cả Quản lý); bảng giá vẫn chỉ Quản lý đổi
create or replace function public.guard_customer_pricelist() returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('app.bypass', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.lifecycle := null; new.lifecycle_manual := false;
      if not public.is_manager() then new.pricelist_id := null; end if;
    else
      if new.lifecycle is distinct from old.lifecycle or new.lifecycle_manual is distinct from old.lifecycle_manual or new.lifecycle_at is distinct from old.lifecycle_at then
        raise exception 'Vòng đời khách do app tự tính, không đổi tay được';
      end if;
      if not public.is_manager() and new.pricelist_id is distinct from old.pricelist_id then
        raise exception 'Chỉ Quản lý đổi được bảng giá của khách';
      end if;
    end if;
  end if;
  return new;
end $$;

-- =====================================================================
-- Bản 6.6 (03/12/2026): danh mục sản phẩm cha / con kiểu Odoo (product.category)
-- Sau khi chạy: vào Kho vận > Sản phẩm > Danh mục sản phẩm, bấm "Tự động phân nhóm" để gắn danh mục cho sản phẩm đang có.
-- =====================================================================
create table if not exists public.product_categories (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0 and position('/' in name) = 0),
  parent_id bigint references public.product_categories(id) on delete restrict,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create unique index if not exists product_categories_name_uq on public.product_categories (coalesce(parent_id, 0), lower(trim(name)));
create index if not exists product_categories_parent_idx on public.product_categories (parent_id);

-- Không cho chọn danh mục cha là chính nó hoặc danh mục con của nó
create or replace function public.guard_category_parent() returns trigger language plpgsql set search_path = public as $$
declare c bigint := new.parent_id; n int := 0;
begin
  while c is not null and n < 50 loop
    if c = new.id then raise exception 'Danh mục cha không được là chính nó hoặc danh mục con của nó'; end if;
    select parent_id into c from product_categories where id = c;
    n := n + 1;
  end loop;
  return new;
end $$;
drop trigger if exists product_categories_guard on public.product_categories;
create trigger product_categories_guard before insert or update of parent_id on public.product_categories for each row execute function public.guard_category_parent();
drop trigger if exists product_categories_audit on public.product_categories;
create trigger product_categories_audit before insert or update on public.product_categories for each row execute function public.set_audit();

-- Sản phẩm: 1 danh mục; danh mục đang gắn sản phẩm thì không xoá được
alter table public.products add column if not exists categ_id bigint references public.product_categories(id) on delete restrict;
create index if not exists products_categ_idx on public.products (categ_id);

-- Bảng giá: thêm cách áp "Theo danh mục" (gồm cả danh mục con)
alter table public.pricelist_items add column if not exists categ_id bigint references public.product_categories(id) on delete cascade;
alter table public.pricelist_items drop constraint if exists pricelist_items_apply_check;
alter table public.pricelist_items add constraint pricelist_items_apply_check check (apply in ('all','brand','categ','product'));
alter table public.pricelist_items drop constraint if exists pricelist_items_categ_chk;
alter table public.pricelist_items add constraint pricelist_items_categ_chk check (apply <> 'categ' or categ_id is not null);

alter table public.product_categories enable row level security;
drop policy if exists product_categories_select on public.product_categories;
create policy product_categories_select on public.product_categories for select to authenticated using (public.is_member());
drop policy if exists product_categories_write on public.product_categories;
create policy product_categories_write on public.product_categories for all to authenticated using (public.is_manager()) with check (public.is_manager());

-- % chiết khấu theo bảng giá: thứ tự ưu tiên sản phẩm > danh mục (danh mục gần sản phẩm nhất trước) > brand > tất cả, giống giao diện
create or replace function public.pricelist_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  with recursive pl as (
    select coalesce((select c.pricelist_id from customers c join pricelists x on x.id = c.pricelist_id and x.active where c.id = p_customer),
                    (select id from pricelists where is_default and active order by id limit 1)) as id
  ), p as (select id, price, brand_id, categ_id from products where id = p_product),
  anc as (
    select c.id, c.parent_id, 1 as up from product_categories c join p on c.id = p.categ_id
    union all
    select c.id, c.parent_id, anc.up + 1 from product_categories c join anc on c.id = anc.parent_id where anc.up < 50
  )
  select coalesce((
    select greatest(0, least(100, case r.compute when 'pct' then r.value
      when 'fixed' then case when p.price > 0 then (1 - r.value / p.price) * 100 else 0 end
      else case when p.price > 0 then r.value / p.price * 100 else 0 end end))
    from pricelist_items r cross join pl cross join p
    left join anc on r.apply = 'categ' and anc.id = r.categ_id
    where r.pricelist_id = pl.id and r.compute <> 'promo' and p_qty >= r.min_qty
      and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date)
      and (r.apply = 'all' or (r.apply = 'brand' and r.brand_id = p.brand_id) or (r.apply = 'categ' and anc.id is not null) or (r.apply = 'product' and r.product_id = p.id))
    order by case r.apply when 'product' then 0 when 'categ' then 1 when 'brand' then 2 else 3 end, anc.up nulls last, r.min_qty desc, r.sequence, r.id limit 1), 0);
$$;

-- Người chưa đăng nhập (anon) không truy vấn được các bảng thêm từ bản 6.3 trở đi (RLS đã chặn dữ liệu, đây là lớp chặn thứ hai)
do $$ declare t text; begin
  foreach t in array array['warranty_claims','pricelists','pricelist_items','product_categories','feedback','brands','order_stages','customer_stages','locations'] loop
    if to_regclass('public.' || t) is not null then execute format('revoke all on public.%I from anon', t); end if;
  end loop;
end $$;

-- Bản 6.6.3: sản phẩm theo dõi theo lô / serial (app gửi cột này khi lưu sản phẩm)
alter table public.products add column if not exists tracking text not null default 'none';
alter table public.products drop constraint if exists products_tracking_check;
alter table public.products add constraint products_tracking_check check (tracking in ('none','lot'));

-- =====================================================================
-- Bản 6.7 (04/12/2026): nhật ký hệ thống (audit log) cho Quản lý
-- Ai, lúc nào, làm gì, đổi gì. Do trigger trong cơ sở dữ liệu ghi nên người dùng không bỏ qua được,
-- không ai (kể cả Quản lý) sửa hay xoá từng dòng; chỉ dọn theo tuổi bằng hàm audit_purge.
-- =====================================================================
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,                              -- người thực hiện (null = hệ thống / chạy từ SQL Editor)
  actor_name text not null default '',        -- tên lúc thực hiện, giữ lại kể cả khi tài khoản đổi tên
  action text not null,                       -- tao, sua, xoa, trang_thai, dang_nhap, dang_xuat, xuat_excel, xuat_du_lieu, nhap_du_lieu, doi_mat_khau, don_nhat_ky
  model text not null default '',             -- tên bảng
  res_id bigint,                              -- id bản ghi (bảng có khoá không phải số thì để trống)
  label text not null default '',             -- mã / tên bản ghi lúc đó
  detail jsonb                                -- [{f: trường, old: cũ, new: mới}]
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_model_idx on public.audit_log (model, res_id);
alter table public.audit_log enable row level security;
drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated using (public.is_manager());
-- Không có policy insert / update / delete: chỉ trigger và hàm security definer bên dưới ghi được
revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

create or replace function public.audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('UPDATE', 'INSERT') then to_jsonb(new) end;
  r jsonb;
  d jsonb;
  skip text[] := array['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'image', 'logo', 'photo', 'approval_sig'];   -- ảnh không đưa vào nhật ký
begin
  r := coalesce(n, o);
  if tg_op = 'UPDATE' then
    select jsonb_agg(jsonb_build_object('f', k, 'old', o -> k, 'new', n -> k)) into d
    from jsonb_object_keys(n) as k
    where not (k = any (skip)) and (o -> k) is distinct from (n -> k);
    if d is null then return null; end if;   -- chỉ đổi các cột kỹ thuật thì không ghi
  end if;
  insert into audit_log (actor_id, actor_name, action, model, res_id, label, detail)
  values (
    auth.uid(),
    coalesce((select full_name from profiles where id = auth.uid()), ''),
    case tg_op when 'INSERT' then 'tao' when 'DELETE' then 'xoa'
      else case when d @> '[{"f":"status"}]'::jsonb then 'trang_thai' else 'sua' end end,
    tg_table_name,
    case when (r ->> 'id') ~ '^[0-9]+$' then (r ->> 'id')::bigint end,
    left(coalesce(r ->> 'code', r ->> 'name', r ->> 'full_name', r ->> 'partner_name', r ->> 'key', ''), 200),
    d
  );
  return null;
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['profiles','customers','suppliers','products','product_categories','brands','pricelists','pricelist_items','discount_rules',
                           'orders','purchases','pickings','stock_counts','payments','period_closings','app_settings','agents','commission_plans','locations','warranty_claims',
                           'sales_visits','sales_targets','payroll_runs'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_nhatky', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_nhatky', t);
    end if;
  end loop;
end $$;

-- Sự kiện phía giao diện (đăng nhập, đăng xuất, xuất file...): chỉ nhận hành động trong danh sách, người gọi phải là thành viên đang hoạt động
create or replace function public.log_event(p_action text, p_detail jsonb default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_action not in ('dang_nhap', 'dang_xuat', 'xuat_excel', 'xuat_du_lieu', 'nhap_du_lieu', 'doi_mat_khau') then raise exception 'Hành động không hợp lệ'; end if;
  insert into audit_log (actor_id, actor_name, action, model, label)
  values (auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), p_action,
          left(coalesce(p_detail ->> 'model', ''), 60), left(coalesce(p_detail ->> 'label', ''), 200));
end $$;
revoke execute on function public.log_event(text, jsonb) from public, anon;
grant execute on function public.log_event(text, jsonb) to authenticated;

-- Dọn nhật ký cũ: chỉ Quản lý, giữ tối thiểu 30 ngày, việc dọn cũng được ghi lại
create or replace function public.audit_purge(p_days int) returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_days is null or p_days < 30 then raise exception 'Giữ nhật ký ít nhất 30 ngày'; end if;
  delete from audit_log where at < now() - make_interval(days => p_days);
  get diagnostics v_n = row_count;
  insert into audit_log (actor_id, actor_name, action, model, label, detail)
  values (auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), 'don_nhat_ky', 'audit_log',
          format('Xoá nhật ký cũ hơn %s ngày', p_days), jsonb_build_array(jsonb_build_object('f', 'so_dong', 'old', v_n, 'new', 0)));
  return v_n;
end $$;
revoke execute on function public.audit_purge(int) from public, anon;
grant execute on function public.audit_purge(int) to authenticated;

-- =====================================================================
-- Bản 6.7 (04/12/2026): vá bảo mật sau đợt rà phân quyền
-- Chạy lại nhiều lần được. Không xoá, không sửa dữ liệu.
-- =====================================================================
-- (1) comm_amount: trước đây người CHƯA đăng nhập gọi được qua /rpc và đọc được doanh thu, lãi gộp của đơn bất kỳ
revoke execute on function public.comm_amount(public.order_commissions) from public, anon;
grant execute on function public.comm_amount(public.order_commissions) to authenticated;

-- (2) apply_order_commissions: trước đây nhân viên gọi lặp lại để tự nhân thêm dòng hoa hồng trên đơn; tài khoản bị khoá vẫn gọi được
create or replace function public.apply_order_commissions(p_order_id bigint, p_lines jsonb, p_new boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o record; pl record;
begin
  -- Người gọi phải là thành viên đang hoạt động (tài khoản bị khoá không gọi được). Chạy từ SQL Editor (không có auth.uid()) vẫn được
  if auth.uid() is not null and not public.is_member() then return; end if;
  select * into o from orders where id = p_order_id;
  if o.id is null then return; end if;
  if public.is_manager() and p_lines is not null then
    if o.status <> 'moi' then perform public.check_lock(o.order_date); end if;
    delete from order_commissions where doc_id = p_order_id and payment_id is null;
    insert into order_commissions (doc_id, recipient_type, profile_id, agent_id, recipient_name, base, rate, plan_id, note)
    select p_order_id, case when l->>'recipient_type' = 'ctv' then 'ctv' else 'nhan_vien' end,
           case when l->>'recipient_type' = 'ctv' then null else nullif(l->>'profile_id', '')::uuid end,
           case when l->>'recipient_type' = 'ctv' then nullif(l->>'agent_id', '')::bigint else null end,
           coalesce(case when l->>'recipient_type' = 'ctv' then (select name from agents a where a.id = nullif(l->>'agent_id', '')::bigint)
                         else (select full_name from profiles p where p.id = nullif(l->>'profile_id', '')::uuid) end, ''),
           case when l->>'base' = 'lai_gop' then 'lai_gop' else 'doanh_thu' end, coalesce(nullif(l->>'rate', '')::numeric, 0),
           nullif(l->>'plan_id', '')::bigint, coalesce(l->>'note', '')
    from jsonb_array_elements(p_lines) l where l->>'payment_id' is null;
  elsif p_new then
    select * into pl from commission_plans where active and is_default and applies_to <> 'ctv' order by id limit 1;
    -- Chỉ tạo dòng mặc định khi đơn chưa có dòng hoa hồng nào (gọi lặp lại không nhân thêm dòng)
    if pl.id is not null and not exists (select 1 from order_commissions where doc_id = p_order_id) then
      insert into order_commissions (doc_id, recipient_type, profile_id, recipient_name, base, rate, plan_id)
      values (p_order_id, 'nhan_vien', coalesce(o.salesperson_id, o.created_by), coalesce((select full_name from profiles where id = coalesce(o.salesperson_id, o.created_by)), ''), pl.base, pl.rate, pl.id);
    end if;
  end if;
end $$;
revoke execute on function public.apply_order_commissions(bigint, jsonb, boolean) from public, anon;
grant execute on function public.apply_order_commissions(bigint, jsonb, boolean) to authenticated;

-- (3) Tài khoản mới: mặc định CHƯA hoạt động (trừ tài khoản đầu tiên = Quản lý). Nếu lỡ bật "Allow new users to sign up",
--     người lạ đăng ký xong vẫn không đọc được dữ liệu cho tới khi Quản lý kích hoạt. Thêm thành viên qua app (hàm quan-ly-thanh-vien) vẫn hoạt động ngay.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, email, full_name, role, active)
  values (new.id, new.email,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1)),
    case when v_first then 'quan_ly' else 'nhan_vien' end, v_first)
  on conflict (id) do nothing;
  return new;
end $$;

-- (4) Lớp chặn thứ hai cho người chưa đăng nhập trên các bảng còn sót
do $$ declare t text; begin
  foreach t in array array['followers','activities','messages','notifications','audit_log'] loop
    if to_regclass('public.' || t) is not null then execute format('revoke all on public.%I from anon', t); end if;
  end loop;
end $$;

-- =====================================================================
-- Bản 6.8 (03/12/2026): lương thưởng Sales theo chính sách NTK
-- Viếng thăm đại lý (check-in / check-out, GPS, ảnh), chỉ tiêu tháng, bảng lương đã chốt.
-- Chính sách (lương cơ bản, phụ cấp, KPI, bảng thưởng năng suất) lưu ở app_settings, key 'sales_policy'.
-- Không xoá dữ liệu nào; chạy lại nhiều lần được.
-- =====================================================================
create table if not exists public.sales_visits (
  id bigint generated always as identity primary key,
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  customer_id bigint references public.customers(id) on delete set null,
  partner_name text not null default '',
  visit_date date not null default current_date,
  check_in_at timestamptz not null default now(),
  in_lat numeric, in_lng numeric, in_acc numeric, photo text not null default '',
  check_out_at timestamptz, out_lat numeric, out_lng numeric,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  check (check_out_at is null or check_out_at >= check_in_at)
);
create index if not exists sales_visits_who_idx on public.sales_visits (profile_id, visit_date);
create index if not exists sales_visits_cust_idx on public.sales_visits (customer_id);
-- Mỗi Sales chỉ có 1 lượt đang mở (chưa check-out)
create unique index if not exists sales_visits_open_uq on public.sales_visits (profile_id) where check_out_at is null;

create table if not exists public.sales_targets (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  revenue_target numeric not null default 0 check (revenue_target >= 0),
  base_salary numeric check (base_salary is null or base_salary >= 0),
  allowance boolean not null default true,
  work_days numeric check (work_days is null or (work_days >= 0 and work_days <= 31)),
  update_score numeric check (update_score is null or (update_score >= 0 and update_score <= 100)),
  adjust numeric not null default 0, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
  unique (profile_id, month)
);

create table if not exists public.payroll_runs (
  id bigint generated always as identity primary key,
  month text not null unique check (month ~ '^\d{4}-\d{2}$'),
  status text not null default 'chot' check (status in ('chot','da_chi')),
  lines jsonb not null default '[]'::jsonb, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['sales_visits','sales_targets','payroll_runs'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
  end loop;
end $$;

-- Viếng thăm: nhân viên chỉ ghi cho chính mình, chỉ được check-out 1 lần, không sửa giờ / GPS / ảnh check-in
create or replace function public.guard_sales_visit() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() then return new; end if;
  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then raise exception 'Chỉ ghi được viếng thăm của chính mình'; end if;
    new.check_in_at := now(); new.visit_date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
    return new;
  end if;
  if old.check_out_at is not null then raise exception 'Lượt viếng thăm đã check-out, không sửa được'; end if;
  if new.profile_id is distinct from old.profile_id or new.customer_id is distinct from old.customer_id or new.check_in_at is distinct from old.check_in_at
     or new.in_lat is distinct from old.in_lat or new.in_lng is distinct from old.in_lng or new.photo is distinct from old.photo or new.visit_date is distinct from old.visit_date then
    raise exception 'Chỉ được check-out, không sửa thông tin check-in';
  end if;
  if new.check_out_at is not null then new.check_out_at := now(); end if;
  return new;
end $$;
drop trigger if exists sales_visits_guard on public.sales_visits;
create trigger sales_visits_guard before insert or update on public.sales_visits for each row execute function public.guard_sales_visit();

-- Bảng lương đã chi thì không xoá (mở lại) được; chỉ tiêu tháng đã chốt lương thì khoá
create or replace function public.guard_payroll_run() returns trigger language plpgsql set search_path = public as $$
begin
  if old.status = 'da_chi' then raise exception 'Bảng lương đã chi, không mở lại được'; end if;
  return old;
end $$;
drop trigger if exists payroll_runs_guard on public.payroll_runs;
create trigger payroll_runs_guard before delete on public.payroll_runs for each row execute function public.guard_payroll_run();
create or replace function public.guard_sales_target() returns trigger language plpgsql set search_path = public as $$
declare m text := case when tg_op = 'DELETE' then old.month else new.month end;
begin
  if exists (select 1 from payroll_runs where month = m) or (tg_op = 'UPDATE' and exists (select 1 from payroll_runs where month = old.month)) then
    raise exception 'Bảng lương tháng này đã chốt, mở lại bảng lương rồi mới sửa chỉ tiêu';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists sales_targets_guard on public.sales_targets;
create trigger sales_targets_guard before insert or update or delete on public.sales_targets for each row execute function public.guard_sales_target();

alter table public.sales_visits enable row level security;
alter table public.sales_targets enable row level security;
alter table public.payroll_runs enable row level security;
-- Viếng thăm, chỉ tiêu: Quản lý thấy hết, nhân viên thấy của mình. Bảng lương: chỉ Quản lý
drop policy if exists sales_visits_select on public.sales_visits;
create policy sales_visits_select on public.sales_visits for select to authenticated using (public.is_manager() or (public.is_member() and profile_id = auth.uid()));
drop policy if exists sales_visits_insert on public.sales_visits;
create policy sales_visits_insert on public.sales_visits for insert to authenticated with check (public.is_manager() or (public.is_member() and profile_id = auth.uid()));
drop policy if exists sales_visits_update on public.sales_visits;
create policy sales_visits_update on public.sales_visits for update to authenticated using (public.is_manager() or (public.is_member() and profile_id = auth.uid())) with check (public.is_manager() or profile_id = auth.uid());
drop policy if exists sales_visits_delete on public.sales_visits;
create policy sales_visits_delete on public.sales_visits for delete to authenticated using (public.is_manager());
drop policy if exists sales_targets_select on public.sales_targets;
create policy sales_targets_select on public.sales_targets for select to authenticated using (public.is_manager() or (public.is_member() and profile_id = auth.uid()));
drop policy if exists sales_targets_write on public.sales_targets;
create policy sales_targets_write on public.sales_targets for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists payroll_runs_all on public.payroll_runs;
create policy payroll_runs_all on public.payroll_runs for all to authenticated using (public.is_manager()) with check (public.is_manager());
do $$ declare t text; begin
  foreach t in array array['sales_visits','sales_targets','payroll_runs'] loop execute format('revoke all on public.%I from anon', t); end loop;
end $$;

-- Bản 6.8: gắn nhật ký hệ thống cho 3 bảng lương thưởng (các bảng này được tạo SAU khối gắn trigger của bản 6.7 nên phải gắn lại ở đây)
do $$ declare t text; begin
  if to_regprocedure('public.audit_row()') is null then return; end if;
  foreach t in array array['sales_visits','sales_targets','payroll_runs'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_nhatky', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_nhatky', t);
    end if;
  end loop;
end $$;

-- =====================================================================
-- Bản 6.9 (03/12/2026): kết quả viếng thăm ghi lúc check-out (báo cáo viếng thăm)
-- =====================================================================
alter table public.sales_visits add column if not exists result text check (result is null or result in ('co_don','thu_tien','hen_lai','gioi_thieu','cham_soc','khong_nhu_cau','dong_cua','khac'));
-- Chỉ check-in, không check-out (Khang chốt 03/12/2026): bỏ ràng buộc 1 lượt đang mở,
-- nhân viên chỉ sửa được kết quả và ghi chú của lượt mình, không sửa giờ / GPS / ảnh / khách
drop index if exists public.sales_visits_open_uq;
create or replace function public.guard_sales_visit() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() then return new; end if;
  if tg_op = 'INSERT' then
    if new.profile_id is distinct from auth.uid() then raise exception 'Chỉ ghi được viếng thăm của chính mình'; end if;
    new.check_in_at := now(); new.visit_date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id or new.customer_id is distinct from old.customer_id or new.check_in_at is distinct from old.check_in_at
     or new.in_lat is distinct from old.in_lat or new.in_lng is distinct from old.in_lng or new.photo is distinct from old.photo or new.visit_date is distinct from old.visit_date
     or new.check_out_at is distinct from old.check_out_at then
    raise exception 'Chỉ sửa được kết quả và ghi chú của lượt check-in';
  end if;
  return new;
end $$;

-- =====================================================================
-- Bản 6.9.2 (03/12/2026): tải toàn bộ dữ liệu trong MỘT lượt gọi (thay cho ~38 lượt song song)
-- Dùng khi mở app, sau mỗi lần lưu, khi tải lại ở nền. Máy chủ ở Tokyo: mỗi lượt gọi tốn 150-250 ms đường truyền,
-- gom lại thì chỉ tốn một lần. Chạy với quyền của CHÍNH người gọi (security invoker): RLS từng bảng áp y như khi gọi lẻ.
-- App tự quay về cách cũ nếu hàm chưa có hoặc lỗi, nên chạy khối này lúc nào cũng được. Không đọc / sửa dữ liệu gì khác.
-- =====================================================================
create or replace function public.app_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  tabs text[] := array['profiles','customers','suppliers','products','orders','order_items','purchases','purchase_items','pickings','picking_items',
                       'stock_counts','count_items','payments','stock_moves','period_closings','discount_rules','agents','commission_plans','order_commissions','app_settings',
                       'locations','picking_ops','brands','pricelists','pricelist_items','order_stages','customer_stages','warranty_claims','feedback','product_categories',
                       'sales_visits','sales_targets','payroll_runs','inventory_counts','activities','messages','followers','notifications'];
  ords text[] := array['created_at','name','name','name','id','id','id','id','id','id',
                       'id','id','id','id','to_date','id','name','id','id','key',
                       'code','id','name','name','id','at','at','id','created_at','name',
                       'check_in_at','month','month','id','due_date','created_at','id','created_at'];
  out jsonb := '{}'::jsonb;
  v jsonb;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập'; end if;
  for i in 1 .. array_length(tabs, 1) loop
    if to_regclass('public.' || tabs[i]) is null then continue; end if;   -- bảng của bản sau chưa tạo: bỏ qua
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.%I nulls last, x.%I), ''[]''::jsonb) from public.%I x',
                   ords[i], case when tabs[i] = 'app_settings' then 'key' else 'id' end, tabs[i])
      into v;
    out := out || jsonb_build_object(tabs[i], v);
  end loop;
  return out;
end $$;
revoke execute on function public.app_snapshot() from public, anon;
grant execute on function public.app_snapshot() to authenticated;

-- =====================================================================
-- Bản 6.9.1 (03/12/2026): kiểm kê kiểu Odoo Physical Inventory
-- Số đếm đang dở theo sản phẩm × vị trí × lô (như inventory_quantity trên stock.quant). Áp dụng vẫn qua save_count + count_action.
-- =====================================================================
create table if not exists public.inventory_counts (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products(id) on delete cascade,
  location_id bigint references public.locations(id) on delete cascade,
  lot text not null default '',
  counted_qty numeric(12,2) check (counted_qty is null or counted_qty >= 0),
  assigned_to uuid references public.profiles(id) on delete set null,
  scheduled_date date, note text not null default '',
  created_by uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
create unique index if not exists inventory_counts_key_uq on public.inventory_counts (product_id, coalesce(location_id, 0), lot);
drop trigger if exists inventory_counts_audit on public.inventory_counts;
create trigger inventory_counts_audit before insert or update on public.inventory_counts for each row execute function public.set_audit();
-- Nhân viên nhập số đếm; chỉ Quản lý giao việc đếm; dòng đã giao người khác thì nhân viên không sửa
create or replace function public.guard_inventory_count() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() then return new; end if;
  if tg_op = 'INSERT' then
    if new.assigned_to is not null then raise exception 'Chỉ Quản lý giao việc đếm'; end if;
    return new;
  end if;
  if old.assigned_to is not null and old.assigned_to is distinct from auth.uid() then raise exception 'Dòng này đã giao cho người khác đếm'; end if;
  if new.assigned_to is distinct from old.assigned_to or new.scheduled_date is distinct from old.scheduled_date
     or new.product_id is distinct from old.product_id or new.location_id is distinct from old.location_id or new.lot is distinct from old.lot then
    raise exception 'Nhân viên chỉ nhập được số đếm';
  end if;
  return new;
end $$;
drop trigger if exists inventory_counts_guard on public.inventory_counts;
create trigger inventory_counts_guard before insert or update on public.inventory_counts for each row execute function public.guard_inventory_count();
alter table public.inventory_counts enable row level security;
drop policy if exists inventory_counts_select on public.inventory_counts;
create policy inventory_counts_select on public.inventory_counts for select to authenticated using (public.is_member());
drop policy if exists inventory_counts_insert on public.inventory_counts;
create policy inventory_counts_insert on public.inventory_counts for insert to authenticated with check (public.is_member());
drop policy if exists inventory_counts_update on public.inventory_counts;
create policy inventory_counts_update on public.inventory_counts for update to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists inventory_counts_delete on public.inventory_counts;
create policy inventory_counts_delete on public.inventory_counts for delete to authenticated using (public.is_manager());
revoke all on public.inventory_counts from anon;
