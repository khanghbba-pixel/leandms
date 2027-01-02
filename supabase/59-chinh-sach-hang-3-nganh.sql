-- Bản 1.1.177 (GY_0127_642), chạy sau file 57, 58. Chạy lại được. Không sửa đơn, khách hay chính sách nào đang có.
-- Chính sách hạng của Điện cơ, Nông cơ, Máy hàn nằm chung cài đặt hang_nganh: {"dc": {"A": [mức mua năm, "10+5%", CK1, CK2 tối đa], "E": [1000000000, "riêng"]}, "nc": {...}, "mh": {...}}.
-- Hạng không có CK1 là duyệt riêng, đơn không tự áp. Chỉ người giao chỉ tiêu sửa (khoá ở file 58). Chưa lưu lần nào thì Điện cơ theo mức 2027 như file 57.
create or replace function public.hang_dc_goc() returns jsonb language sql immutable set search_path = public as $$
  select '{"A": [150000000, "10+5%", 10, 5], "B": [200000000, "15+5%", 15, 5], "C": [300000000, "20+5%", 20, 5], "D": [500000000, "25+3%", 25, 3], "E": [1000000000, "riêng"]}'::jsonb $$;
revoke execute on function public.hang_dc_goc() from public, anon, authenticated;

-- 1. Kiểm khi lưu chính sách, và tự giữ các mức Điện cơ cũ (dc_cu) để đơn lập trước lúc đổi vẫn sửa, giao được theo mức cũ
create or replace function public.hang_nganh_kiem() returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb; cu jsonb; k text; h text; x jsonb; truoc numeric; ten text; ma text;
begin
  if tg_op <> 'INSERT' and old.key = 'hang_nganh' and (tg_op = 'DELETE' or new.key <> 'hang_nganh') then
    if auth.uid() is null then return case when tg_op = 'DELETE' then old else new end; end if;
    raise exception 'Không xoá được chính sách hạng, chỉ sửa từng hạng';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.key <> 'hang_nganh' then return new; end if;
  -- Lưu kiểu thêm hoặc sửa: dòng đã có thì để lượt sửa kiểm, kẻo Điện cơ bị điền lại mức gốc
  if tg_op = 'INSERT' and exists (select 1 from app_settings where key = 'hang_nganh') then return new; end if;
  v := new.value; if jsonb_typeof(v) is distinct from 'object' then raise exception 'Chính sách hạng chưa đúng'; end if;
  cu := case when tg_op = 'UPDATE' then old.value else '{}'::jsonb end;
  if jsonb_typeof(cu->'dc') is distinct from 'object' then cu := jsonb_set(cu, '{dc}', public.hang_dc_goc()); end if;
  if jsonb_typeof(v->'dc') is distinct from 'object' then v := jsonb_set(v, '{dc}', cu->'dc'); end if;   -- app bản cũ chỉ gửi nông cơ, máy hàn
  for k in select jsonb_object_keys(v) loop if k not in ('dc', 'nc', 'mh', 'dc_cu') then raise exception 'Ngành hàng chưa đúng'; end if; end loop;
  foreach k in array array['dc', 'nc', 'mh'] loop
    if v->k is null then v := jsonb_set(v, array[k], '{}'); end if;
    if jsonb_typeof(v->k) <> 'object' then raise exception 'Chính sách hạng chưa đúng'; end if;
    ten := case k when 'dc' then 'Điện cơ' when 'nc' then 'Nông cơ' else 'Máy hàn' end; truoc := 0;
    for h, x in select * from jsonb_each(v->k) order by 1 loop
      ma := upper(k) || h;
      if h !~ '^[A-Z]$' or jsonb_typeof(x) <> 'array' or jsonb_array_length(x) not between 1 and 4 or jsonb_typeof(x->0) <> 'number' or (x->>0)::numeric <= 0 then raise exception 'Hạng % cần mức mua một năm', ma; end if;
      if (x->>0)::numeric <= truoc then raise exception '%: hạng sau phải có mức mua cao hơn hạng trước', ten; end if; truoc := (x->>0)::numeric;
      if length(coalesce(x->>1, '')) > 20 then raise exception 'Chiết khấu hạng % quá dài', ma; end if;
      if jsonb_array_length(x) > 2 and (coalesce(x->>2, '') !~ '^\d{1,2}$' or coalesce(x->>3, '0') !~ '^\d{1,2}$' or (x->>2)::int + coalesce(x->>3, '0')::int > 90) then raise exception 'Chiết khấu hạng % phải là số nguyên, CK1 cộng CK2 không quá 90', ma; end if;
      if k = 'dc' and jsonb_array_length(x) = 2 and coalesce(x->>1, '') <> 'riêng' then raise exception 'Hạng % cần CK1, hoặc để duyệt riêng', ma; end if;
    end loop;
    -- Bớt hạng đang có khách thì khách đó mất chính sách
    for h in select jsonb_object_keys(coalesce(nullif(cu->k, 'null'::jsonb), '{}')) loop
      if not (v->k) ? h and exists (select 1 from customers c where not coalesce(c.is_trial, false) and (upper(trim(c.cust_group)) = upper(k) || h or upper(trim(c.nhom_nganh->>k)) = upper(k) || h)) then
        raise exception 'Hạng % đang có khách, chuyển khách sang hạng khác rồi mới bớt', upper(k) || h;
      end if;
    end loop;
  end loop;
  -- dc_cu chỉ máy chủ ghi. Mỗi lần CK của Điện cơ đổi thì cất mức vừa thay, kèm lúc thay
  v := v - 'dc_cu';
  if (select jsonb_object_agg(e.key, jsonb_build_array(e.value->2, e.value->3)) from jsonb_each(v->'dc') e) is distinct from (select jsonb_object_agg(e.key, jsonb_build_array(e.value->2, e.value->3)) from jsonb_each(cu->'dc') e) then
    v := jsonb_set(v, '{dc_cu}', coalesce(cu->'dc_cu', '[]') || jsonb_build_array(jsonb_build_object('den', clock_timestamp(), 'dc', cu->'dc')));
  elsif cu ? 'dc_cu' then v := jsonb_set(v, '{dc_cu}', cu->'dc_cu');
  end if;
  new.value := v; return new;
end $$;
revoke execute on function public.hang_nganh_kiem() from public, anon, authenticated;
drop trigger if exists app_settings_hang_nganh on public.app_settings;
create trigger app_settings_hang_nganh before insert or update or delete on public.app_settings for each row execute function public.hang_nganh_kiem();

-- 2. CK1 và CK2 tối đa của một nhóm, tính theo lúc lập đơn
create or replace function public.muc_ck_dai_ly(p_nhom text, p_luc timestamptz) returns numeric[] language plpgsql stable security definer set search_path = public as $$
declare v jsonb; x jsonb;
begin
  if p_nhom ~ '^DC[A-Z]$' then
    select value into v from app_settings where key = 'hang_nganh';
    select e->'dc' into x from jsonb_array_elements(case when jsonb_typeof(v->'dc_cu') = 'array' then v->'dc_cu' else '[]'::jsonb end) e where (e->>'den')::timestamptz > p_luc order by (e->>'den')::timestamptz limit 1;
    x := coalesce(x, case when jsonb_typeof(v->'dc') = 'object' then v->'dc' end, public.hang_dc_goc())->substr(p_nhom, 3, 1);
    return case when x->>2 is not null then array[(x->>2)::numeric, coalesce(x->>3, '0')::numeric] end;
  end if;
  return (select array[p.ck1, p.cap]::numeric[] from (values ('DLA', 10, 5), ('DLB', 15, 3), ('DLC', 20, 3), ('DLD', 20, 5), ('DLE', 25, 3), ('LE', 5, 5), ('DA1', 0, 0), ('DA2', 0, 0), ('DA3', 0, 0)) p(name, ck1, cap) where p.name = p_nhom);
end $$;
revoke execute on function public.muc_ck_dai_ly(text, timestamptz) from public, anon, authenticated;

-- 3. Như file 57, chỉ khác chỗ lấy CK1, CK2 tối đa
create or replace function public.check_order_dealer_discount() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  terms text[];
  muc numeric[];
  group_ck1 numeric;
  group_cap numeric;
  ck2 numeric;
  cash numeric;
  listed numeric;
  cash_each numeric;
  net numeric;
  effective numeric;
begin
  if new.price_rule !~ '^[A-Z0-9]+ · CK1 ' then
    return new;
  end if;

  terms := regexp_match(new.price_rule, '^([A-Z0-9]+) · CK1 ([0-9]+)% · CK2 ([0-9]{1,3}(?:[.][0-9]{1,8})?)% · Giảm ([0-9]+)₫/(đv|dòng) · Niêm yết ([0-9]+)₫$');
  if terms is null then
    raise exception 'Thông tin chiết khấu đại lý không hợp lệ';
  end if;

  muc := public.muc_ck_dai_ly(terms[1], coalesce((select o.created_at from orders o where o.id = new.doc_id), now()));
  group_ck1 := muc[1]; group_cap := muc[2];
  if group_ck1 is null or terms[2]::numeric <> group_ck1 then
    raise exception 'CK1 không hợp lệ cho nhóm khách';
  end if;

  ck2 := terms[3]::numeric;
  cash := terms[4]::numeric;
  listed := terms[6]::numeric;
  if new.qty::text in ('NaN', 'Infinity', '-Infinity') or new.price::text in ('NaN', 'Infinity', '-Infinity')
     or new.discount::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Số lượng, đơn giá hoặc chiết khấu không hợp lệ';
  end if;
  if new.qty <= 0 or (listed = 0 and cash > 0) then
    raise exception 'Số lượng hoặc số tiền giảm không hợp lệ';
  end if;

  cash_each := case when terms[5] = 'dòng' then cash / new.qty else cash end;
  if ck2 > group_cap + 0.000001
     or (listed > 0 and ck2 + cash_each / listed * (100 - ck2) > group_cap + 0.000001) then
    raise exception 'Giảm tiền và CK2 tối đa % cho nhóm %', group_cap || '%', terms[1];
  end if;

  if new.price <> round(listed * (1 - group_ck1 / 100)) then
    raise exception 'Đơn giá sau CK1 không khớp với giá niêm yết';
  end if;
  net := (case when cash > 0 then (listed - cash_each) * (1 - group_ck1 / 100) else new.price end) * (1 - ck2 / 100);
  effective := case when new.price > 0 then round(least(100, greatest(0, 100 - net / new.price * 100)), 8) else 0 end;
  if abs(new.discount - effective) > 0.00000001 then
    raise exception 'Chiết khấu dòng không khớp với thành tiền';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_order_dealer_discount() from public, anon, authenticated;
insert into public.app_settings (key, value) values ('hang_dc_mo', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
do $$ declare mo text := $c$current_user = 'leandms_app' or key not in ('debt_policy', 'hang_nganh', 'kh_nhieu_nganh', 'hang_dc_mo', 'ck_dai_ly_2027') or (select public.duoc_giao_cty())$c$; begin
  drop policy if exists app_settings_hang_them on public.app_settings; drop policy if exists app_settings_hang_sua on public.app_settings; drop policy if exists app_settings_hang_xoa on public.app_settings;
  execute format('create policy app_settings_hang_them on public.app_settings as restrictive for insert to authenticated with check (%s)', mo);
  execute format('create policy app_settings_hang_sua on public.app_settings as restrictive for update to authenticated using (%s) with check (%s)', mo, mo);
  execute format('create policy app_settings_hang_xoa on public.app_settings as restrictive for delete to authenticated using (%s)', mo);
end $$;
select public.trial_setup();
notify pgrst, 'reload schema';
