-- Bản 1.1.74 (GY_1226_724, 725): Đơn vị TK / TPT trên khách, kho và đơn bán. Chạy lại nhiều lần được, không cần file 37, 38.
-- Khách thuộc đơn vị nào thì đơn bán lấy hàng ở kho của đơn vị đó. Đơn, khách, kho đang có giữ nguyên (đơn vị để trống).
alter table public.customers add column if not exists don_vi text;
alter table public.locations add column if not exists don_vi text;
alter table public.orders add column if not exists don_vi text;
do $$ declare t text; begin
  foreach t in array array['customers', 'locations', 'orders'] loop
    if not exists (select 1 from pg_constraint where conname = t || '_don_vi_chk') then
      execute format('alter table public.%I add constraint %I check (don_vi in (''TK'', ''TPT''))', t, t || '_don_vi_chk');
    end if;
  end loop;
end $$;

-- Kho của một đơn vị: kho mặc định nếu đúng đơn vị, không thì kho đang dùng khai báo sớm nhất
create or replace function public.kho_don_vi(p_don_vi text) returns bigint language sql stable security definer set search_path = public as $$
  select id from locations where active and don_vi = p_don_vi order by (id = public.def_loc()) desc, id limit 1;
$$;
revoke execute on function public.kho_don_vi(text) from public, anon, authenticated;

-- Đơn mới, đổi khách, hoặc đơn còn là báo giá: lấy đơn vị theo khách; chưa chọn kho thì lấy kho của đơn vị.
-- Đơn đã chốt không tự đổi theo hồ sơ khách.
create or replace function public.orders_don_vi() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or old.status = 'moi' or new.partner_id is distinct from old.partner_id then
    new.don_vi := (select c.don_vi from customers c where c.id = new.partner_id);
    if new.location_id is null and new.don_vi is not null then new.location_id := public.kho_don_vi(new.don_vi); end if;
  end if;
  return new;
end $$;
revoke execute on function public.orders_don_vi() from public, anon, authenticated;
drop trigger if exists orders_don_vi on public.orders;
create trigger orders_don_vi before insert or update on public.orders for each row execute function public.orders_don_vi();
notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: file SQL đổi bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
