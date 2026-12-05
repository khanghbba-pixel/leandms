-- =====================================================================
-- LeanDMS bản 9.1 (05/12/2026 khuya, Khang chốt):
--   1. Loại hình khách 4 giá trị: Công ty, Hộ kinh doanh, Cá nhân kinh doanh, Người tiêu dùng
--      (giữ key ca_nhan, nay nghĩa là Người tiêu dùng; thêm ca_nhan_kd)
--   2. Mã khách tự sinh khi để trống: <TỈNH>_<TÊN><STT 2 số><MM><YY>
--      vd "Cửa hàng An Phát - Tiền Giang", tỉnh cũ Tiền Giang, khách đầu tiên tháng 12/2026 → TG_ANPHAT011226
--      TỈNH: chữ cái đầu mỗi từ của tỉnh cũ (không có thì tỉnh mới, không có nữa thì KH); TP.HCM = HCM
--      TÊN: tên khách trước " - ", bỏ dấu, bỏ tiền tố (Cửa hàng, Đại lý, Công ty TNHH...), chỉ chữ và số, tối đa 10 ký tự
--      STT: đếm lại từ 01 mỗi tháng (giờ Việt Nam), tính chung toàn bộ khách. Khách cũ giữ nguyên mã. Nhập tay thì giữ.
--   3. Nhóm khách: DLA, DLB, DLC, DA1, DA2, DA3, LE; nhóm mặc định cũ của bản 9.0 ngừng dùng nếu chưa khách nào dùng
--   4. Tách ô "Website, Facebook" thành 4 ô link: Website (cột cũ website), TikTok, Facebook, YouTube
-- Chạy SAU 01 → 11. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 1. Loại hình 4 giá trị ----------
alter table public.customers drop constraint if exists customers_party_type_chk;
alter table public.customers add constraint customers_party_type_chk check (party_type in ('cong_ty','ho_kinh_doanh','ca_nhan_kd','ca_nhan'));
alter table public.customers alter column party_type set default 'ho_kinh_doanh';

-- ---------- 2. Mã khách theo tỉnh + tên + tháng ----------
-- Bỏ dấu tiếng Việt, in hoa (không phụ thuộc extension unaccent)
create or replace function public.vn_ascii_upper(p text) returns text language sql immutable set search_path = public as $$
  select upper(translate(normalize(coalesce(p, ''), NFC),
    'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ',
    'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydAAAAAAAAAAAAAAAAAEEEEEEEEEEEIIIIIOOOOOOOOOOOOOOOOOUUUUUUUUUUUYYYYYD'));
$$;

-- Phần tỉnh: chữ cái đầu mỗi từ (Tiền Giang = TG, Bà Rịa - Vũng Tàu = BRVT), TP.HCM = HCM
create or replace function public.customer_code_prov(p_prov_old text, p_prov text) returns text language plpgsql immutable set search_path = public as $$
declare s text; w text; out text := '';
begin
  s := public.vn_ascii_upper(coalesce(nullif(trim(p_prov_old), ''), nullif(trim(p_prov), ''), ''));
  if s = '' then return 'KH'; end if;
  if regexp_replace(s, '[^A-Z0-9]', '', 'g') in ('TPHCM', 'HCM', 'HOCHIMINH', 'TPHOCHIMINH', 'THANHPHOHOCHIMINH') then return 'HCM'; end if;
  s := regexp_replace(s, '^\s*(THANH PHO\s+|TP\.?\s*)', '');
  s := trim(regexp_replace(s, '[^A-Z0-9]+', ' ', 'g'));
  foreach w in array string_to_array(s, ' ') loop
    if w <> '' then out := out || left(w, 1); end if;
  end loop;
  return coalesce(nullif(out, ''), 'KH');
end $$;

-- Phần tên: bỏ phần sau " - ", bỏ dấu, bỏ tiền tố loại cửa hàng, chỉ chữ số, tối đa 10 ký tự
create or replace function public.customer_code_name(p_name text) returns text language plpgsql immutable set search_path = public as $$
declare s text; pre text; again boolean := true;
  pres text[] := array['CONG TY TNHH','CTY TNHH','NHA PHAN PHOI','HO KINH DOANH','CUA HANG','DAI LY','CONG TY','TNHH','CTY','HKD','TIEM','SHOP','NPP','CH','DL'];
begin
  s := coalesce(p_name, '');
  if position(' - ' in s) > 0 then s := left(s, position(' - ' in s) - 1); end if;
  s := trim(regexp_replace(public.vn_ascii_upper(s), '[^A-Z0-9]+', ' ', 'g'));
  while again loop
    again := false;
    foreach pre in array pres loop
      if s like pre || ' %' then s := trim(substr(s, length(pre) + 2)); again := true; exit; end if;
    end loop;
  end loop;
  s := left(replace(s, ' ', ''), 10);
  return coalesce(nullif(s, ''), 'KH');
end $$;

-- Bộ đếm STT theo tháng (YYYY-MM giờ Việt Nam). Chỉ hàm chủ đọc ghi.
create table if not exists public.customer_code_counters (ym text primary key, n integer not null default 0);
alter table public.customer_code_counters enable row level security;
revoke all on public.customer_code_counters from anon, authenticated;

create or replace function public.customer_code_fmt(p_base text, p_n integer, p_at timestamptz) returns text language sql immutable set search_path = public as $$
  select p_base || case when p_n < 10 then '0' || p_n::text else p_n::text end
    || to_char(p_at at time zone 'Asia/Ho_Chi_Minh', 'MMYY');
$$;

-- Xem trước mã (không tăng bộ đếm), cho form khách mới
create or replace function public.customer_code_suggest(p_name text, p_prov_old text, p_prov text) returns text language plpgsql stable security definer set search_path = public as $$
declare v_base text := public.customer_code_prov(p_prov_old, p_prov) || '_' || public.customer_code_name(p_name);
  v_ym text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM');
  v_n integer := coalesce((select n from customer_code_counters where ym = v_ym), 0) + 1;
  v text;
begin
  loop
    v := public.customer_code_fmt(v_base, v_n, now());
    exit when not exists (select 1 from customers where lower(code) = lower(v));
    v_n := v_n + 1;
  end loop;
  return v;
end $$;
revoke execute on function public.customer_code_suggest(text, text, text) from public, anon;
grant execute on function public.customer_code_suggest(text, text, text) to authenticated;

-- Trigger tự sinh (thay bản KH00001 của bản 9.0, giữ tên trigger customers_auto_code)
create or replace function public.customers_auto_code() returns trigger language plpgsql security definer set search_path = public as $$
declare v text; v_at timestamptz := coalesce(new.created_at, now()); v_ym text; v_n integer; v_base text;
begin
  if coalesce(trim(new.code), '') <> '' then new.code := trim(new.code); return new; end if;
  v_ym := to_char(v_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM');
  v_base := public.customer_code_prov(new.province_old, new.province) || '_' || public.customer_code_name(new.name);
  loop
    insert into customer_code_counters (ym, n) values (v_ym, 1)
      on conflict (ym) do update set n = customer_code_counters.n + 1 returning n into v_n;
    v := public.customer_code_fmt(v_base, v_n, v_at);
    exit when not exists (select 1 from customers where lower(code) = lower(v));
  end loop;
  new.code := v;
  return new;
end $$;
drop trigger if exists customers_auto_code on public.customers;
create trigger customers_auto_code before insert on public.customers for each row execute function public.customers_auto_code();

-- ---------- 3. Nhóm khách DLA ... LE ----------
insert into public.master_items (kind, name, seq)
select 'nhom_khach', n, s from (values ('DLA', 10), ('DLB', 20), ('DLC', 30), ('DA1', 40), ('DA2', 50), ('DA3', 60), ('LE', 70)) x(n, s)
on conflict do nothing;
update public.master_items m set active = false
where m.kind = 'nhom_khach' and m.active
  and m.name in ('Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng', 'Thợ / đội thi công', 'Công trình', 'Khách lẻ')
  and not exists (select 1 from public.customers c where c.cust_group = m.name);

-- ---------- 4. Link mạng xã hội của khách (bản 9.1, 06/12/2026) ----------
alter table public.customers add column if not exists tiktok text not null default '';
alter table public.customers add column if not exists facebook text not null default '';
alter table public.customers add column if not exists youtube text not null default '';
