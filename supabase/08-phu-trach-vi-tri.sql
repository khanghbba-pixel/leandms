-- =====================================================================
-- LeanDMS bản 8.7 (05/12/2026): nhân viên phụ trách khách, vị trí cửa hàng, check-in đúng chỗ
--   Theo ghi âm buổi trao đổi với anh Hai (05/12/2026):
--   1. Mỗi khách có một nhân viên phụ trách (để xem công nợ theo nhân viên, tuyến khách cố định của Sales).
--      Chỉ Quản lý giao / đổi người phụ trách. Nhân viên tạo khách mới thì tự là người phụ trách.
--   2. Mỗi khách có vị trí cửa hàng (lat, lng). Ai cũng ghim được khi khách chưa có vị trí;
--      đã ghim rồi thì chỉ Quản lý sửa. Chưa có vị trí thì lần check-in đầu tiên tự ghim.
--   3. Check-in: máy chủ tự tính khoảng cách tới vị trí cửa hàng (dist_m). Xa hơn bán kính cho phép thì
--      không cho check-in, áp cho mọi người kể cả Quản lý (đội hiện tại đều là Quản lý).
--      Bán kính cho phép = visit_radius_m (Chính sách lương thưởng, mặc định 10 m) + sai số GPS máy báo (tối đa 50 m).
-- Chạy SAU 01 → 07. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 1. Cột mới ----------
alter table public.customers add column if not exists salesperson_id uuid references public.profiles(id) on delete set null;
alter table public.customers add column if not exists lat numeric check (lat is null or lat between -90 and 90);
alter table public.customers add column if not exists lng numeric check (lng is null or lng between -180 and 180);
alter table public.customers add column if not exists loc_by uuid references public.profiles(id) on delete set null;
alter table public.customers add column if not exists loc_at timestamptz;
create index if not exists customers_sales_idx on public.customers (salesperson_id);
alter table public.sales_visits add column if not exists dist_m numeric;

-- ---------- 2. Khoảng cách 2 điểm (mét), công thức haversine ----------
create or replace function public.geo_dist_m(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric) returns numeric
language sql immutable parallel safe as $$
  select round((2 * 6371000 * asin(sqrt(
    power(sin(radians((lat2 - lat1)::float8) / 2), 2)
    + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lng2 - lng1)::float8) / 2), 2))))::numeric, 1);
$$;

-- ---------- 3. Khách: người phụ trách và vị trí ----------
create or replace function public.guard_customer_owner() returns trigger language plpgsql set search_path = public as $$
begin
  -- Ghi lại ai ghim / sửa vị trí, lúc nào
  if (tg_op = 'INSERT' and new.lat is not null) or (tg_op = 'UPDATE' and (new.lat is distinct from old.lat or new.lng is distinct from old.lng)) then
    new.loc_by := auth.uid(); new.loc_at := now();
  elsif tg_op = 'UPDATE' then
    new.loc_by := old.loc_by; new.loc_at := old.loc_at;
  end if;
  if (new.lat is null) <> (new.lng is null) then raise exception 'Vị trí cửa hàng cần đủ vĩ độ và kinh độ'; end if;
  if public.is_manager() or current_setting('app.bypass', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.salesperson_id := coalesce(auth.uid(), new.salesperson_id);
    return new;
  end if;
  if new.salesperson_id is distinct from old.salesperson_id then
    raise exception 'Chỉ Quản lý giao khách cho nhân viên';
  end if;
  if old.lat is not null and (new.lat is distinct from old.lat or new.lng is distinct from old.lng) then
    raise exception 'Vị trí cửa hàng đã ghim, chỉ Quản lý sửa được';
  end if;
  return new;
end $$;
drop trigger if exists customers_guard_owner on public.customers;
create trigger customers_guard_owner before insert or update on public.customers for each row execute function public.guard_customer_owner();

-- ---------- 4. Check-in: tính khoảng cách, chặn khi quá xa ----------
create or replace function public.visit_check_distance() returns trigger language plpgsql set search_path = public as $$
declare c record; pol jsonb; radius numeric; allowed numeric;
begin
  if new.customer_id is null or new.in_lat is null or new.in_lng is null then new.dist_m := null; return new; end if;
  if tg_op = 'UPDATE' and new.in_lat is not distinct from old.in_lat and new.in_lng is not distinct from old.in_lng
     and new.customer_id is not distinct from old.customer_id then
    new.dist_m := old.dist_m; return new;
  end if;
  select lat, lng, name into c from customers where id = new.customer_id;
  if c.lat is null then new.dist_m := null; return new; end if;
  new.dist_m := public.geo_dist_m(c.lat, c.lng, new.in_lat, new.in_lng);
  select value into pol from app_settings where key = 'sales_policy';
  radius := coalesce(nullif(pol ->> 'visit_radius_m', '')::numeric, 10);
  allowed := radius + least(greatest(coalesce(new.in_acc, 0), 0), 50);
  if tg_op = 'INSERT' and new.dist_m > allowed then
    raise exception 'Bạn đang cách cửa hàng % khoảng % m (cho phép % m). Tới đúng cửa hàng rồi lấy lại vị trí.',
      c.name, round(new.dist_m), round(allowed);
  end if;
  return new;
end $$;
drop trigger if exists sales_visits_vitri on public.sales_visits;
create trigger sales_visits_vitri before insert or update on public.sales_visits for each row execute function public.visit_check_distance();

-- Khách chưa có vị trí: lượt check-in đầu tiên có GPS tự ghim vị trí cửa hàng
create or replace function public.visit_pin_customer() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.customer_id is not null and new.in_lat is not null and new.in_lng is not null then
    update customers set lat = new.in_lat, lng = new.in_lng where id = new.customer_id and lat is null;
  end if;
  return null;
end $$;
revoke execute on function public.visit_pin_customer() from public, anon, authenticated;
drop trigger if exists sales_visits_ghim on public.sales_visits;
create trigger sales_visits_ghim after insert on public.sales_visits for each row execute function public.visit_pin_customer();
