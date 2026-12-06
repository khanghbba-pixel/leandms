-- =====================================================================
-- LeanDMS bản 9.6 (06/12/2026, góp ý anh Thái, Khang chốt):
--   1. Mã khách: phần tỉnh = chữ đầu của từ thứ nhất + chữ đầu và chữ cuối của từ thứ 2 trở đi
--      (vần cuối NG, NH, CH lấy chữ đầu của vần). Tiền Giang = TGN, Cần Thơ = CTO, Long An = LAN, TP.HCM = HCM.
--      vd "Cửa hàng An Phát - Tiền Giang", khách đầu tiên tháng 12/2026 → TGN_ANPHAT011226
--   2. Đổi mã khách cũ do app tự tạo (KH00001... của bản 9.0 và mã kiểu TG_ANPHAT011226 của bản 9.1) sang quy tắc mới.
--      Mã gõ tay khác 2 kiểu trên giữ nguyên. STT tính lại theo tháng tạo khách.
--   3. Nhật ký hệ thống: Quản lý bị tắt quyền Cài đặt (profiles.no_settings, SQL 14) không đọc được nữa, chặn ở máy chủ.
-- Chạy SAU 12 và 14. Chạy lại được. Không xoá dữ liệu.
-- =====================================================================

create or replace function public.customer_code_prov(p_prov_old text, p_prov text) returns text language plpgsql immutable set search_path = public as $$
declare s text; ws text[]; w text; out text := ''; i int;
begin
  s := public.vn_ascii_upper(coalesce(nullif(trim(p_prov_old), ''), nullif(trim(p_prov), ''), ''));
  if s = '' then return 'KH'; end if;
  if regexp_replace(s, '[^A-Z0-9]', '', 'g') in ('TPHCM', 'HCM', 'HOCHIMINH', 'TPHOCHIMINH', 'THANHPHOHOCHIMINH') then return 'HCM'; end if;
  s := regexp_replace(s, '^\s*(THANH PHO\s+|TP\.?\s*)', '');
  s := trim(regexp_replace(s, '[^A-Z0-9]+', ' ', 'g'));
  if s = '' then return 'KH'; end if;
  ws := string_to_array(s, ' ');
  for i in 1 .. array_length(ws, 1) loop
    w := ws[i];
    if w = '' then continue; end if;
    if out = '' then
      out := left(w, 1);
      if array_length(ws, 1) = 1 and length(w) > 1 then
        out := out || case when length(w) > 2 and right(w, 2) in ('NG', 'NH', 'CH') then substr(w, length(w) - 1, 1) else right(w, 1) end;
      end if;
    else
      out := out || left(w, 1) || case when length(w) < 2 then '' when length(w) > 2 and right(w, 2) in ('NG', 'NH', 'CH') then substr(w, length(w) - 1, 1) else right(w, 1) end;
    end if;
  end loop;
  return coalesce(nullif(out, ''), 'KH');
end $$;

-- Đổi mã khách cũ do app tự tạo
do $$
declare c record; v text; v_ym text; v_n int; v_base text; v_at timestamptz;
begin
  if not exists (select 1 from public.customers where code ~ '^KH[0-9]{5}$' or code ~ '^[A-Z]{1,12}_[A-Z0-9]{1,10}[0-9]{6}$') then return; end if;
  -- Tính lại bộ đếm theo tháng từ đầu (mã gõ tay không dùng bộ đếm)
  delete from public.customer_code_counters;
  for c in select id, name, province_old, province, created_at from public.customers
           where code ~ '^KH[0-9]{5}$' or code ~ '^[A-Z]{1,12}_[A-Z0-9]{1,10}[0-9]{6}$'
           order by created_at, id loop
    v_at := coalesce(c.created_at, now());
    v_ym := to_char(v_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM');
    v_base := public.customer_code_prov(c.province_old, c.province) || '_' || public.customer_code_name(c.name);
    loop
      insert into public.customer_code_counters (ym, n) values (v_ym, 1)
        on conflict (ym) do update set n = public.customer_code_counters.n + 1 returning n into v_n;
      v := public.customer_code_fmt(v_base, v_n, v_at);
      exit when not exists (select 1 from public.customers where lower(code) = lower(v) and id <> c.id);
    end loop;
    update public.customers set code = v where id = c.id;
  end loop;
end $$;

-- Nhật ký hệ thống: chỉ Quản lý có quyền Cài đặt
drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated
  using (public.is_manager() and not coalesce((select p.no_settings from public.profiles p where p.id = (select auth.uid())), false));

-- Kiểm tra
select public.customer_code_prov('Tiền Giang', '') as tien_giang, public.customer_code_prov('Cần Thơ', '') as can_tho, public.customer_code_prov('', 'TP.HCM') as hcm;
select code, name, province_old, province from public.customers order by created_at, id;
