-- Bản 1.1.164 (GY_0127_600, 615, 616, 624), chạy sau file 56, 57. Chạy lại được. Không đổi nhóm, hạn mức hay chỉ tiêu đang có; chỉ tính hạn mức từ lần sửa kế tiếp.
-- 1. Một khách có tối đa bốn chính sách, mỗi ngành một: {"dc":"DCA","nc":"NCB","mh":"MHC","da":"DA1"}. cust_group vẫn là nhóm chính (điện cơ trước, rồi nông cơ, máy hàn, dự án) để chiết khấu, báo cáo cũ chạy như trước.
alter table public.customers add column if not exists nhom_nganh jsonb not null default '{}';
create or replace function public.nganh_cua_nhom(p text) returns text language sql immutable set search_path = public as $$
  select case when coalesce(trim(p), '') = '' then '' when upper(trim(p)) ~ '^D[CL]' then 'dc' when upper(trim(p)) ~ '^NC' then 'nc' when upper(trim(p)) ~ '^MH' then 'mh' else 'da' end $$;
create or replace function public.khach_nhom_nganh() returns trigger language plpgsql set search_path = public as $$
declare k text; v text; s text;
begin
  if jsonb_typeof(coalesce(new.nhom_nganh, '{}')) <> 'object' then raise exception 'Nhóm khách theo ngành chưa đúng'; end if;
  if (tg_op = 'INSERT' and new.nhom_nganh <> '{}') or (tg_op = 'UPDATE' and new.nhom_nganh is distinct from old.nhom_nganh) then
    for k, v in select * from jsonb_each_text(new.nhom_nganh) loop
      if k not in ('dc', 'nc', 'mh', 'da') then raise exception 'Ngành hàng chưa đúng'; end if;
      if coalesce(trim(v), '') = '' then new.nhom_nganh := new.nhom_nganh - k;
      elsif length(v) > 60 or public.nganh_cua_nhom(v) <> k then raise exception 'Nhóm % không thuộc ngành đang chọn', v; end if;
    end loop;
    new.cust_group := coalesce(new.nhom_nganh->>'dc', new.nhom_nganh->>'nc', new.nhom_nganh->>'mh', new.nhom_nganh->>'da', '');
  elsif tg_op = 'UPDATE' and new.cust_group is distinct from old.cust_group and new.nhom_nganh <> '{}' then
    -- Đổi nhóm theo lối cũ (đổi tên danh mục, sửa hàng loạt): chỉ thay nhóm của đúng ngành đó, ngành khác giữ nguyên
    s := public.nganh_cua_nhom(old.cust_group); if s <> '' then new.nhom_nganh := new.nhom_nganh - s; end if;
    s := public.nganh_cua_nhom(new.cust_group); if s <> '' then new.nhom_nganh := jsonb_set(new.nhom_nganh, array[s], to_jsonb(trim(new.cust_group))); end if;
  end if;
  return new;
end $$;
drop trigger if exists customers_nhom_nganh on public.customers;
create trigger customers_nhom_nganh before insert or update on public.customers for each row execute function public.khach_nhom_nganh();
-- Đổi tên một nhóm trong danh mục thì nhóm phụ của khách đổi theo (nhóm chính đã đổi ở hàm master_items_rename)
create or replace function public.nhom_nganh_doi_ten() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'nhom_khach' and new.name is distinct from old.name then
    update customers c set nhom_nganh = (select coalesce(jsonb_object_agg(case when e.value = old.name then public.nganh_cua_nhom(new.name) else e.key end, case when e.value = old.name then new.name else e.value end), '{}') from jsonb_each_text(c.nhom_nganh) e)
    where exists (select 1 from jsonb_each_text(c.nhom_nganh) e where e.value = old.name);
  end if;
  return null;
end $$;
drop trigger if exists master_items_nhom_nganh on public.master_items;
create trigger master_items_nhom_nganh after update on public.master_items for each row execute function public.nhom_nganh_doi_ten();
-- Nhóm nông cơ theo danh sách đã gửi; máy hàn tạm theo cùng kiểu. Mức mua và chiết khấu bổ sung sau
insert into public.master_items (kind, name, seq) select 'nhom_khach', n, s from (values ('NCA', 210), ('NCB', 220), ('NCC', 230), ('NCD', 240), ('MHA', 310), ('MHB', 320), ('MHC', 330), ('MHD', 340)) x(n, s)
where not exists (select 1 from public.master_items m where m.kind = 'nhom_khach' and lower(m.name) = lower(x.n));

-- 2. Mục tiêu của khách tách theo ngành. Trống là theo nhóm chính của khách (chỉ tiêu cũ)
alter table public.sales_goals add column if not exists nganh text not null default '';
alter table public.sales_goals drop constraint if exists sales_goals_nganh_chk;
alter table public.sales_goals add constraint sales_goals_nganh_chk check (nganh in ('', 'dc', 'nc', 'mh', 'da') and (nganh = '' or dim = 'khach'));

-- 3. Hạn mức tiền nợ tự cấp: mục tiêu năm nay x số ngày được nợ / 365 x hệ số, làm tròn 100.000. Người ngoài giao_cty không sửa tay được
insert into public.app_settings (key, value) values ('cong_thuc_no', '{"he_so": 1}'::jsonb) on conflict (key) do nothing;
create or replace function public.muc_tieu_nam_khach(p_khach bigint) returns numeric language sql stable security definer set search_path = public as $$
  -- như app: số của sales là chuẩn, ngành nào chưa sales nào nhận thì lấy số công ty giao
  with g as (select case when g.nganh <> '' then g.nganh else coalesce(nullif(public.nganh_cua_nhom(c.cust_group), ''), 'dc') end ng, g.scope, g.revenue_target m
    from sales_goals g join customers c on c.id = g.customer_id
    where g.customer_id = p_khach and g.dim = 'khach' and g.parent_id is null and g.period_type = 'nam' and not g.is_trial and extract(year from g.date_from) = extract(year from now() at time zone 'Asia/Ho_Chi_Minh'))
  select coalesce(sum(m), 0) from g where scope = 'nhan_vien' or not exists (select 1 from g z where z.ng = g.ng and z.scope = 'nhan_vien') $$;
create or replace function public.han_muc_theo(p_muc numeric, p_ngay int) returns numeric language sql stable security definer set search_path = public as $$
  select case when p_muc > 0 and p_ngay > 0 then round(p_muc * p_ngay / 365 * coalesce((select (value->>'he_so')::numeric from app_settings where key = 'cong_thuc_no' and jsonb_typeof(value->'he_so') = 'number'), 1), -5) end $$;
revoke execute on function public.muc_tieu_nam_khach(bigint), public.han_muc_theo(numeric, int) from public, anon, authenticated;
create or replace function public.guard_customer_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare v_tu numeric; v_giao boolean;
begin
  if current_setting('app.bypass', true) = 'on' or coalesce(new.is_trial, false) then return new; end if;
  v_giao := auth.uid() is null or coalesce(public.duoc_giao_cty(), false);
  if tg_op = 'INSERT' then if not v_giao then new.debt_limit := null; end if; return new; end if;
  if new.debt_limit is distinct from old.debt_limit and not v_giao then raise exception 'Hạn mức tiền nợ do app tự cấp, chỉ người giao chỉ tiêu đổi được'; end if;
  -- Đổi số ngày được nợ thì tính lại, trừ khi người giao chỉ tiêu vừa nhập tay số khác
  if new.debt_days is distinct from old.debt_days and new.debt_limit is not distinct from old.debt_limit then
    v_tu := public.han_muc_theo(public.muc_tieu_nam_khach(new.id), new.debt_days); if v_tu is not null then new.debt_limit := v_tu; end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_customer_limit() from public, anon, authenticated;
-- Mục tiêu năm của khách đổi thì hạn mức đổi theo
create or replace function public.khach_cap_han_muc() returns trigger language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_tu numeric; v_cu text := current_setting('app.bypass', true);
begin
  if tg_op <> 'INSERT' and old.dim = 'khach' and not coalesce(old.is_trial, false) then v_id := old.customer_id; end if;
  if tg_op <> 'DELETE' and new.dim = 'khach' and not coalesce(new.is_trial, false) then v_id := new.customer_id; end if;
  if v_id is null then return null; end if;
  select public.han_muc_theo(public.muc_tieu_nam_khach(c.id), c.debt_days) into v_tu from customers c where c.id = v_id;
  if v_tu is not null then
    perform set_config('app.bypass', 'on', true);
    update customers set debt_limit = v_tu where id = v_id and debt_limit is distinct from v_tu;
    perform set_config('app.bypass', coalesce(v_cu, 'off'), true);
  end if;
  return null;
end $$;
revoke execute on function public.khach_cap_han_muc() from public, anon, authenticated;
drop trigger if exists sales_goals_cap_han_muc on public.sales_goals;
create trigger sales_goals_cap_han_muc after insert or update of revenue_target, customer_id, scope, nganh, date_from, period_type, parent_id or delete on public.sales_goals for each row execute function public.khach_cap_han_muc();
-- Đổi công thức thì tính lại cho mọi khách đã có mục tiêu năm nay
create or replace function public.doi_cong_thuc_no() returns trigger language plpgsql security definer set search_path = public as $$
declare v_cu text := current_setting('app.bypass', true);
begin
  if jsonb_typeof(new.value) <> 'object' or jsonb_typeof(new.value->'he_so') is distinct from 'number' or (new.value->>'he_so')::numeric not between 0.1 and 10 then raise exception 'Hệ số phải từ 0,1 đến 10'; end if;
  if tg_op = 'UPDATE' and new.value is distinct from old.value then
    perform set_config('app.bypass', 'on', true);
    update customers c set debt_limit = x.m from (select k.id, public.han_muc_theo(public.muc_tieu_nam_khach(k.id), k.debt_days) m from customers k where not coalesce(k.is_trial, false)) x where x.id = c.id and x.m is not null and c.debt_limit is distinct from x.m;
    perform set_config('app.bypass', coalesce(v_cu, 'off'), true);
  end if;
  return null;
end $$;
revoke execute on function public.doi_cong_thuc_no() from public, anon, authenticated;
drop trigger if exists app_settings_cong_thuc_no on public.app_settings;
create trigger app_settings_cong_thuc_no after insert or update on public.app_settings for each row when (new.key = 'cong_thuc_no') execute function public.doi_cong_thuc_no();
-- 4. Công thức nợ và chính sách hạng nông cơ, máy hàn: chỉ người giao chỉ tiêu sửa
do $$ declare mo text := $c$current_user = 'leandms_app' or key not in ('cong_thuc_no', 'hang_nganh', 'kh_nhieu_nganh') or (select public.duoc_giao_cty())$c$; begin
  drop policy if exists app_settings_hang_them on public.app_settings; drop policy if exists app_settings_hang_sua on public.app_settings; drop policy if exists app_settings_hang_xoa on public.app_settings;
  execute format('create policy app_settings_hang_them on public.app_settings as restrictive for insert to authenticated with check (%s)', mo);
  execute format('create policy app_settings_hang_sua on public.app_settings as restrictive for update to authenticated using (%s) with check (%s)', mo, mo);
  execute format('create policy app_settings_hang_xoa on public.app_settings as restrictive for delete to authenticated using (%s)', mo);
end $$;
insert into public.app_settings (key, value) values ('kh_nhieu_nganh', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
select public.trial_setup();
notify pgrst, 'reload schema';
