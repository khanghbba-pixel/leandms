-- =====================================================================
-- LeanDMS bản 8.8 (05/12/2026): hồ sơ khách đầy đủ kiểu AMIS CRM, tỉnh cũ / tỉnh mới sau sáp nhập
--   1. Thêm ô hồ sơ khách: mã khách, loại hình, nhóm khách, nguồn khách, người liên hệ, website, phường / xã,
--      tỉnh cũ, thông tin xuất hoá đơn, địa chỉ giao hàng, chành xe, hạn mức nợ, số ngày được nợ, tài khoản ngân hàng.
--   2. Tỉnh / thành: province = tỉnh mới (34 tỉnh từ 01/07/2025), province_old = tỉnh cũ (63 tỉnh).
--      Nhập tỉnh cũ ở bất kỳ ô nào thì máy chủ tự đổi sang tỉnh mới và giữ tên cũ ở province_old.
--      Bảng tỉnh giống js/vn-tinh.js: sửa thì sửa cả 2 chỗ.
--   3. Khách đang có tỉnh cũ được đổi 1 lần sang tỉnh mới (giữ tên cũ ở province_old, không mất dữ liệu).
-- Chạy SAU 01 → 08. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 1. Cột mới ----------
alter table public.customers add column if not exists code text not null default '';
alter table public.customers add column if not exists party_type text not null default 'to_chuc';
alter table public.customers add column if not exists cust_group text not null default '';
alter table public.customers add column if not exists source text not null default '';
alter table public.customers add column if not exists contact_name text not null default '';
alter table public.customers add column if not exists contact_phone text not null default '';
alter table public.customers add column if not exists website text not null default '';
alter table public.customers add column if not exists ward text not null default '';
alter table public.customers add column if not exists province_old text not null default '';
alter table public.customers add column if not exists bill_name text not null default '';
alter table public.customers add column if not exists bill_address text not null default '';
alter table public.customers add column if not exists bill_email text not null default '';
alter table public.customers add column if not exists ship_address text not null default '';
alter table public.customers add column if not exists ship_contact text not null default '';
alter table public.customers add column if not exists ship_phone text not null default '';
alter table public.customers add column if not exists chanh_name text not null default '';
alter table public.customers add column if not exists chanh_phone text not null default '';
alter table public.customers add column if not exists chanh_address text not null default '';
alter table public.customers add column if not exists debt_limit numeric check (debt_limit is null or debt_limit >= 0);
alter table public.customers add column if not exists debt_days integer check (debt_days is null or debt_days between 0 and 365);
alter table public.customers add column if not exists bank_account text not null default '';
alter table public.customers add column if not exists bank_name text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customers_party_type_chk') then
    alter table public.customers add constraint customers_party_type_chk check (party_type in ('to_chuc', 'ca_nhan'));
  end if;
end $$;
-- Mã khách không trùng (bỏ qua khách chưa có mã)
create unique index if not exists customers_code_uq on public.customers (lower(code)) where code <> '';

-- ---------- 2. Tỉnh cũ → tỉnh mới ----------
create or replace function public.vn_tinh_moi(p text) returns text language sql immutable parallel safe as $$
  select case trim(coalesce(p, ''))
    when 'Thừa Thiên Huế' then 'Huế' when 'Hà Giang' then 'Tuyên Quang' when 'Yên Bái' then 'Lào Cai' when 'Bắc Kạn' then 'Thái Nguyên'
    when 'Vĩnh Phúc' then 'Phú Thọ' when 'Hòa Bình' then 'Phú Thọ' when 'Bắc Giang' then 'Bắc Ninh' when 'Thái Bình' then 'Hưng Yên'
    when 'Hải Dương' then 'Hải Phòng' when 'Hà Nam' then 'Ninh Bình' when 'Nam Định' then 'Ninh Bình' when 'Quảng Bình' then 'Quảng Trị'
    when 'Quảng Nam' then 'Đà Nẵng' when 'Kon Tum' then 'Quảng Ngãi' when 'Bình Định' then 'Gia Lai' when 'Ninh Thuận' then 'Khánh Hòa'
    when 'Đắk Nông' then 'Lâm Đồng' when 'Bình Thuận' then 'Lâm Đồng' when 'Phú Yên' then 'Đắk Lắk'
    when 'Bình Dương' then 'TP.HCM' when 'Bà Rịa - Vũng Tàu' then 'TP.HCM' when 'Bình Phước' then 'Đồng Nai' when 'Long An' then 'Tây Ninh'
    when 'Sóc Trăng' then 'Cần Thơ' when 'Hậu Giang' then 'Cần Thơ' when 'Bến Tre' then 'Vĩnh Long' when 'Trà Vinh' then 'Vĩnh Long'
    when 'Tiền Giang' then 'Đồng Tháp' when 'Bạc Liêu' then 'Cà Mau' when 'Kiên Giang' then 'An Giang'
    when 'Hà Nội' then 'Hà Nội' when 'Lai Châu' then 'Lai Châu' when 'Điện Biên' then 'Điện Biên' when 'Sơn La' then 'Sơn La'
    when 'Lạng Sơn' then 'Lạng Sơn' when 'Quảng Ninh' then 'Quảng Ninh' when 'Thanh Hóa' then 'Thanh Hóa' when 'Nghệ An' then 'Nghệ An'
    when 'Hà Tĩnh' then 'Hà Tĩnh' when 'Cao Bằng' then 'Cao Bằng' when 'Tuyên Quang' then 'Tuyên Quang' when 'Lào Cai' then 'Lào Cai'
    when 'Thái Nguyên' then 'Thái Nguyên' when 'Phú Thọ' then 'Phú Thọ' when 'Bắc Ninh' then 'Bắc Ninh' when 'Hưng Yên' then 'Hưng Yên'
    when 'Hải Phòng' then 'Hải Phòng' when 'Ninh Bình' then 'Ninh Bình' when 'Quảng Trị' then 'Quảng Trị' when 'Đà Nẵng' then 'Đà Nẵng'
    when 'Quảng Ngãi' then 'Quảng Ngãi' when 'Gia Lai' then 'Gia Lai' when 'Khánh Hòa' then 'Khánh Hòa' when 'Lâm Đồng' then 'Lâm Đồng'
    when 'Đắk Lắk' then 'Đắk Lắk' when 'TP.HCM' then 'TP.HCM' when 'Đồng Nai' then 'Đồng Nai' when 'Tây Ninh' then 'Tây Ninh'
    when 'Cần Thơ' then 'Cần Thơ' when 'Vĩnh Long' then 'Vĩnh Long' when 'Đồng Tháp' then 'Đồng Tháp' when 'Cà Mau' then 'Cà Mau'
    when 'An Giang' then 'An Giang' when 'Huế' then 'Huế'
    else null end;
$$;

create or replace function public.customers_chuan_tinh() returns trigger language plpgsql set search_path = public as $$
declare m text;
begin
  new.province := trim(coalesce(new.province, '')); new.province_old := trim(coalesce(new.province_old, ''));
  -- Có tỉnh cũ: tỉnh mới lấy theo tỉnh cũ
  m := public.vn_tinh_moi(new.province_old);
  if m is not null then new.province := m; return new; end if;
  -- Ghi tỉnh cũ vào ô tỉnh: đổi sang tỉnh mới, giữ tên cũ
  m := public.vn_tinh_moi(new.province);
  if m is not null and m <> new.province then new.province_old := new.province; new.province := m; end if;
  return new;
end $$;
drop trigger if exists customers_chuan_tinh on public.customers;
create trigger customers_chuan_tinh before insert or update of province, province_old on public.customers
  for each row execute function public.customers_chuan_tinh();

-- ---------- 2b. Hạn mức nợ: chỉ Quản lý đặt / đổi ----------
create or replace function public.guard_customer_limit() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_manager() or current_setting('app.bypass', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then new.debt_limit := null;
  elsif new.debt_limit is distinct from old.debt_limit then raise exception 'Chỉ Quản lý đặt hạn mức nợ của khách';
  end if;
  return new;
end $$;
drop trigger if exists customers_guard_limit on public.customers;
create trigger customers_guard_limit before insert or update on public.customers for each row execute function public.guard_customer_limit();

-- ---------- 3. Đổi khách đang có tỉnh cũ sang tỉnh mới (1 lần, giữ tên cũ) ----------
do $$ begin
  perform set_config('app.bypass', 'on', true);
  update public.customers set province_old = province
   where province_old = '' and public.vn_tinh_moi(province) is not null;
  perform set_config('app.bypass', 'off', true);
end $$;
