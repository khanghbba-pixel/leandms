-- Bản 1.1.158, chạy sau file 56. Chạy lại được. Không sửa đơn nào đang có.
-- Chính sách 2027 cho đại lý điện cơ (trả lời trong nhóm ngày 02/01/2027): DCA 10+5, DCB 15+5, DCC 20+5, DCD 25+3. DCE duyệt riêng nên không có mức tự động.
-- Đơn cũ giữ mã DL và mức cũ trong nguồn giá nên không đổi. Chỉ dòng mới mang mã DC mới theo mức này.
create or replace function public.check_order_dealer_discount() returns trigger
language plpgsql set search_path = public as $$
declare
  terms text[];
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

  select p.ck1, p.cap into group_ck1, group_cap
  from (values ('DLA', 10, 5), ('DLB', 15, 3), ('DLC', 20, 3), ('DLD', 20, 5), ('DLE', 25, 3), ('LE', 5, 5),
    ('DCA', 10, 5), ('DCB', 15, 5), ('DCC', 20, 5), ('DCD', 25, 3),
    ('DA1', 0, 0), ('DA2', 0, 0), ('DA3', 0, 0)) p(name, ck1, cap)
  where p.name = terms[1];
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
insert into public.app_settings (key, value) values ('ck_dai_ly_2027', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
