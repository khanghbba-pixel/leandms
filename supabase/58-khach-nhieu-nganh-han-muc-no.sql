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
    if new.nhom_nganh <> '{}' then new.cust_group := coalesce(new.nhom_nganh->>'dc', new.nhom_nganh->>'nc', new.nhom_nganh->>'mh', new.nhom_nganh->>'da', ''); end if;   -- nhóm chính luôn khớp với nhóm theo ngành
  end if;
  return new;
end $$;
drop trigger if exists customers_nhom_nganh on public.customers;
create trigger customers_nhom_nganh before insert or update on public.customers for each row execute function public.khach_nhom_nganh();
-- Đổi tên một nhóm trong danh mục thì nhóm phụ của khách đổi theo (nhóm chính đã đổi ở hàm master_items_rename)
create or replace function public.nhom_nganh_doi_ten() returns trigger language plpgsql security definer set search_path = public as $$
declare v_cu text := current_setting('app.bypass', true);
begin
  if new.kind = 'nhom_khach' and old.kind = 'nhom_khach' and new.name is distinct from old.name then
    if public.nganh_cua_nhom(new.name) <> public.nganh_cua_nhom(old.name) and exists (select 1 from customers c where c.nhom_nganh ? public.nganh_cua_nhom(new.name) and exists (select 1 from jsonb_each_text(c.nhom_nganh) e where e.value = old.name)) then
      raise exception 'Có khách đã có nhóm khác ở ngành của tên mới, đổi tên sẽ làm mất nhóm đó';
    end if;
    perform set_config('app.bypass', 'on', true);
    update customers c set nhom_nganh = (select coalesce(jsonb_object_agg(case when e.value = old.name then public.nganh_cua_nhom(new.name) else e.key end, case when e.value = old.name then new.name else e.value end), '{}') from jsonb_each_text(c.nhom_nganh) e)
    where exists (select 1 from jsonb_each_text(c.nhom_nganh) e where e.value = old.name);
    perform set_config('app.bypass', coalesce(nullif(v_cu, ''), 'off'), true);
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

-- 3. Hạn mức tiền nợ tự cấp: mục tiêu năm nay x số ngày được nợ / 365 x hệ số, làm tròn 100.000.
-- Chỉ tính mục tiêu đã duyệt: kế hoạch năm của sales đã chốt, hoặc dòng do người trong giao_cty đặt. Sales gõ số cao hay tăng ngày nợ thì không tự nâng được hạn mức.
alter table public.customers add column if not exists han_muc_tu boolean not null default false;   -- hạn mức đang do app cấp
alter table public.customers add column if not exists han_muc_tay numeric;                         -- hạn mức nhập tay trước khi app cấp, để trả lại khi không còn mục tiêu
insert into public.app_settings (key, value) values ('cong_thuc_no', '{"he_so": 1}'::jsonb) on conflict (key) do nothing;
create or replace function public.nguoi_giao_cty(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and active and role in ('quan_ly', 'admin')) and coalesce((select jsonb_typeof(value) <> 'array' or jsonb_array_length(value) = 0 or value ? p::text from app_settings where key = 'giao_cty'), true) $$;
create or replace function public.muc_tieu_nam_khach(p_khach bigint) returns numeric language sql stable security definer set search_path = public as $$
  -- như app: số của sales là chuẩn, ngành nào chưa sales nào nhận thì lấy số công ty giao; ở đây chỉ lấy phần đã duyệt
  with nay as (select extract(year from now() at time zone 'Asia/Ho_Chi_Minh')::int y),
  g as (select case when g.nganh <> '' then g.nganh else coalesce(nullif(public.nganh_cua_nhom(c.cust_group), ''), 'dc') end ng, g.scope, g.revenue_target m,
      g.scope = 'cong_ty' or public.nguoi_giao_cty(g.created_by) or coalesce((select k.trang_thai = 'da_chot' from ke_hoach_chot k, nay where k.profile_id = g.profile_id and k.nam = nay.y order by k.id desc limit 1), false) duyet
    from sales_goals g join customers c on c.id = g.customer_id, nay
    where g.customer_id = p_khach and g.dim = 'khach' and g.parent_id is null and g.period_type = 'nam' and not g.is_trial and extract(year from g.date_from) = nay.y)
  select coalesce(sum(m), 0) from g where duyet and (scope = 'nhan_vien' or not exists (select 1 from g z where z.ng = g.ng and z.scope = 'nhan_vien')) $$;
create or replace function public.han_muc_theo(p_muc numeric, p_ngay int) returns numeric language sql stable security definer set search_path = public as $$
  select case when p_muc > 0 and p_ngay > 0 then round(p_muc * p_ngay / 365 * coalesce((select (value->>'he_so')::numeric from app_settings where key = 'cong_thuc_no' and jsonb_typeof(value->'he_so') = 'number'), 1), -5) end $$;
-- Tính và ghi hạn mức cho một khách
-- p_tra: người giao chỉ tiêu vừa trực tiếp bỏ mục tiêu của đúng khách này, mới được trả về hạn mức cũ cao hơn hoặc không giới hạn
drop function if exists public.cap_han_muc(bigint);
create or replace function public.cap_han_muc(p_khach bigint, p_tra boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare c customers; v numeric; v_cu text := current_setting('app.bypass', true);
begin
  select * into c from customers where id = p_khach and not coalesce(is_trial, false) for update; if c.id is null then return; end if;
  v := public.han_muc_theo(public.muc_tieu_nam_khach(c.id), c.debt_days);
  perform set_config('app.bypass', 'on', true);
  if v is not null then
    update customers set han_muc_tay = case when c.han_muc_tu then c.han_muc_tay else c.debt_limit end, debt_limit = v, han_muc_tu = true where id = c.id and (not c.han_muc_tu or c.debt_limit is distinct from v);
  elsif c.han_muc_tu and not exists (select 1 from sales_goals g where g.customer_id = c.id and g.dim = 'khach' and g.period_type = 'nam' and not g.is_trial and extract(year from g.date_from) = extract(year from now() at time zone 'Asia/Ho_Chi_Minh')) then
    -- Không còn mục tiêu nào: trả lại hạn mức nhập tay. Sales tự xoá mục tiêu thì không được vì thế mà hạn mức tăng lên hoặc thành không giới hạn
    if p_tra or (c.han_muc_tay is not null and c.han_muc_tay <= c.debt_limit) then
      update customers set debt_limit = c.han_muc_tay, han_muc_tu = false, han_muc_tay = null where id = c.id;
    end if;
  end if;
  perform set_config('app.bypass', coalesce(nullif(v_cu, ''), 'off'), true);
end $$;
revoke execute on function public.nguoi_giao_cty(uuid), public.muc_tieu_nam_khach(bigint), public.han_muc_theo(numeric, int), public.cap_han_muc(bigint, boolean) from public, anon, authenticated;
-- Số ngày được nợ tối đa người khác được ghi: theo chính sách chung, không theo nhóm khách (nhóm thì sales đổi được, dễ lách)
drop function if exists public.ngay_no_mac_dinh(text);
create or replace function public.ngay_no_mac_dinh() returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'days')::int from app_settings where key = 'debt_policy' and value->>'days' ~ '^\d{1,3}$'), 30) $$;
revoke execute on function public.ngay_no_mac_dinh() from public, anon, authenticated;
create or replace function public.guard_customer_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare v_tu numeric; v_giao boolean; v_mac int;
begin
  if current_setting('app.bypass', true) = 'on' or coalesce(new.is_trial, false) then return new; end if;
  v_giao := auth.uid() is null or coalesce(public.duoc_giao_cty(), false);
  -- Khách mới hoặc khách chưa ghi số ngày nợ: người khác chỉ ghi tới mức mặc định, muốn cao hơn phải nhờ người giao chỉ tiêu
  if not v_giao and new.debt_days is not null and (tg_op = 'INSERT' or old.debt_days is null) then
    v_mac := public.ngay_no_mac_dinh();
    if new.debt_days > v_mac then raise exception 'Số ngày được nợ tối đa % ngày, muốn cao hơn thì nhờ người giao chỉ tiêu', v_mac; end if;
  end if;
  if tg_op = 'INSERT' then new.han_muc_tu := false; new.han_muc_tay := null; if not v_giao then new.debt_limit := null; end if; return new; end if;
  new.han_muc_tu := old.han_muc_tu; new.han_muc_tay := old.han_muc_tay;   -- hai cột này chỉ hàm máy chủ ghi
  if not v_giao then
    if new.debt_limit is distinct from old.debt_limit then raise exception 'Hạn mức tiền nợ do app tự cấp, chỉ người giao chỉ tiêu đổi được'; end if;
    if old.debt_days is not null and new.debt_days is distinct from old.debt_days and (new.debt_days is null or new.debt_days > old.debt_days) then raise exception 'Chỉ người giao chỉ tiêu tăng được số ngày được nợ'; end if;
  elsif new.debt_limit is distinct from old.debt_limit then new.han_muc_tu := false; new.han_muc_tay := null; return new; end if;
  -- Đổi số ngày được nợ thì tính lại. Người khác đổi thì chỉ được hạ, không nâng
  if new.debt_days is distinct from old.debt_days then
    v_tu := public.han_muc_theo(public.muc_tieu_nam_khach(new.id), new.debt_days);
    if v_tu is not null and (v_giao or v_tu < coalesce(old.debt_limit, v_tu + 1)) then
      if not v_giao and not old.han_muc_tu then return new; end if;
      if not old.han_muc_tu then new.han_muc_tay := old.debt_limit; end if; new.debt_limit := v_tu; new.han_muc_tu := true;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_customer_limit() from public, anon, authenticated;
-- Đổi số ngày nợ của khách nằm trong kế hoạch đang chờ chốt thì người duyệt phải xem lại bản mới, vì hạn mức sẽ cấp đã khác
create or replace function public.ngay_no_cham_ke_hoach() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.debt_days is distinct from old.debt_days and not coalesce(new.is_trial, false) then
    update ke_hoach_chot k set updated_at = clock_timestamp() where k.trang_thai <> 'da_chot' and exists (select 1 from sales_goals g where g.customer_id = new.id and g.dim = 'khach' and g.profile_id = k.profile_id and extract(year from g.date_from) = k.nam);
  end if;
  return null;
end $$;
revoke execute on function public.ngay_no_cham_ke_hoach() from public, anon, authenticated;
drop trigger if exists customers_ngay_no_cham on public.customers;
create trigger customers_ngay_no_cham after update of debt_days on public.customers for each row execute function public.ngay_no_cham_ke_hoach();
-- Mục tiêu năm của khách đổi thì hạn mức đổi theo; dòng chuyển từ khách này sang khách khác thì tính lại cả hai
create or replace function public.khach_cap_han_muc() returns trigger language plpgsql security definer set search_path = public as $$
declare v_cu bigint; v_moi bigint; v_tra boolean := auth.uid() is null or coalesce(public.duoc_giao_cty(), false);
begin
  if tg_op <> 'INSERT' and old.dim = 'khach' and not coalesce(old.is_trial, false) then v_cu := old.customer_id; end if;
  if tg_op <> 'DELETE' and new.dim = 'khach' and not coalesce(new.is_trial, false) then v_moi := new.customer_id; end if;
  if v_cu is not null then perform public.cap_han_muc(v_cu, v_tra); end if;
  if v_moi is not null and v_moi is distinct from v_cu then perform public.cap_han_muc(v_moi, v_tra); end if;
  return null;
end $$;
revoke execute on function public.khach_cap_han_muc() from public, anon, authenticated;
drop trigger if exists sales_goals_cap_han_muc on public.sales_goals;
create trigger sales_goals_cap_han_muc after insert or update of revenue_target, customer_id, dim, scope, profile_id, nganh, date_from, period_type, parent_id or delete on public.sales_goals for each row execute function public.khach_cap_han_muc();
-- Chốt kế hoạch năm nay của một sales thì cấp hạn mức cho các khách trong kế hoạch đó
create or replace function public.chot_cap_han_muc() returns trigger language plpgsql security definer set search_path = public as $$
declare x record;
begin
  if new.trang_thai = 'da_chot' and not coalesce(new.is_trial, false) and new.nam = extract(year from now() at time zone 'Asia/Ho_Chi_Minh')::int then
    for x in select distinct customer_id id from sales_goals where dim = 'khach' and profile_id = new.profile_id and customer_id is not null and extract(year from date_from) = new.nam order by 1 loop perform public.cap_han_muc(x.id); end loop;
  end if;
  return null;
end $$;
revoke execute on function public.chot_cap_han_muc() from public, anon, authenticated;
drop trigger if exists ke_hoach_chot_cap_han_muc on public.ke_hoach_chot;
create trigger ke_hoach_chot_cap_han_muc after update of trang_thai on public.ke_hoach_chot for each row execute function public.chot_cap_han_muc();
-- Đổi công thức thì tính lại cho mọi khách đã có mục tiêu năm nay
create or replace function public.doi_cong_thuc_no() returns trigger language plpgsql security definer set search_path = public as $$
declare x record;
begin
  if jsonb_typeof(new.value) <> 'object' or jsonb_typeof(new.value->'he_so') is distinct from 'number' or (new.value->>'he_so')::numeric not between 0.1 and 10 then raise exception 'Hệ số phải từ 0,1 đến 10'; end if;
  if tg_op = 'UPDATE' and new.value is distinct from old.value then
    for x in select id from customers where not coalesce(is_trial, false) order by id loop perform public.cap_han_muc(x.id); end loop;
  end if;
  return null;
end $$;
revoke execute on function public.doi_cong_thuc_no() from public, anon, authenticated;
drop trigger if exists app_settings_cong_thuc_no on public.app_settings;
create trigger app_settings_cong_thuc_no after insert or update on public.app_settings for each row when (new.key = 'cong_thuc_no') execute function public.doi_cong_thuc_no();
-- Hạn mức, số ngày nợ đặt theo nhóm khách cũng chỉ người giao chỉ tiêu đổi được; tên, thứ tự nhóm thì Quản lý sửa như cũ
create or replace function public.nhom_khach_no_khoa() returns trigger language plpgsql security definer set search_path = public as $$
declare v_cu text[] := array['', '']; v_moi text[] := array['', '']; v_trong text[] := array['', ''];
begin
  if auth.uid() is null or coalesce(public.duoc_giao_cty(), false) then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' and new.kind is distinct from old.kind and 'nhom_khach' in (new.kind, old.kind) then raise exception 'Chỉ người giao chỉ tiêu đổi được loại của nhóm khách'; end if;
  -- Đổi tên sang ngành khác thì nhóm chính của khách có thể nhảy sang nhóm này
  if tg_op = 'UPDATE' and new.kind = 'nhom_khach' and public.nganh_cua_nhom(new.name) <> public.nganh_cua_nhom(old.name)
     and exists (select 1 from customers c where c.cust_group = old.name or exists (select 1 from jsonb_each_text(c.nhom_nganh) e where e.value = old.name)) then
    raise exception 'Nhóm đang có khách, chỉ người giao chỉ tiêu đổi được tên sang ngành khác';
  end if;
  if tg_op <> 'INSERT' and old.kind = 'nhom_khach' then v_cu := array[coalesce(old.data->>'debt_limit', ''), coalesce(old.data->>'debt_days', '')]; end if;
  if tg_op <> 'DELETE' and new.kind = 'nhom_khach' then v_moi := array[coalesce(new.data->>'debt_limit', ''), coalesce(new.data->>'debt_days', '')]; end if;
  if v_cu is distinct from v_moi and not coalesce(case when tg_op = 'DELETE' then old.is_trial else new.is_trial end, false) then
    raise exception 'Chỉ người giao chỉ tiêu đổi được hạn mức và số ngày nợ của nhóm khách';
  end if;
  -- Nhóm có hạn mức mà lấy trùng tên nhóm khách khác đang dùng thì khách đó bị đổi hạn mức theo
  if v_moi <> v_trong and (tg_op = 'INSERT' or new.name is distinct from old.name)
     and exists (select 1 from customers c where c.cust_group = new.name and not coalesce(c.is_trial, false)) then
    raise exception 'Tên nhóm này đang có khách dùng, nhờ người giao chỉ tiêu đổi';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.nhom_khach_no_khoa() from public, anon, authenticated;
drop trigger if exists master_items_no_khoa on public.master_items;
create trigger master_items_no_khoa before insert or update or delete on public.master_items for each row execute function public.nhom_khach_no_khoa();
-- Khách chưa có hạn mức hay ngày nợ riêng thì theo nhóm. Người khác đổi nhóm (được phép) hoặc thêm khách thì không vì thế mà được nợ nhiều hơn, lâu hơn.
-- Mức trần để ở hai cột riêng, không ghi thành hạn mức của khách: sau này nhóm hay chính sách siết lại thì khách vẫn bị siết theo. Người giao chỉ tiêu đổi nhóm hoặc đặt mức thì bỏ trần
alter table public.customers add column if not exists tran_no_tien numeric;
alter table public.customers add column if not exists tran_no_ngay int;
create or replace function public.customer_debt_terms(p_id bigint) returns jsonb language sql stable security definer set search_path = public as $$
  with pol as (select coalesce((select value from app_settings where key = 'debt_policy'), '{}'::jsonb) v),
       c as (select * from customers where id = p_id),
       g as (select m.data from master_items m, c where m.kind = 'nhom_khach' and m.name = c.cust_group limit 1)
  select jsonb_build_object(
    'mode', coalesce(pol.v->>'mode', 'canh_bao'),
    'limit', coalesce(c.debt_limit, least(coalesce(nullif((select data->>'debt_limit' from g), '')::numeric, nullif(pol.v->>'limit', '')::numeric), c.tran_no_tien)),
    'days', coalesce(c.debt_days, least(coalesce(nullif((select data->>'debt_days' from g), '')::int, nullif(pol.v->>'days', '')::int), c.tran_no_ngay)))
  from pol, c;
$$;
-- Tên trigger đứng sau customers_nhom_nganh để thấy nhóm chính cuối cùng
create or replace function public.khach_no_theo_nhom() returns trigger language plpgsql security definer set search_path = public as $$
declare v_pol jsonb; v_g jsonb; v_g0 jsonb; pl numeric; pd int; gl numeric; gd int; nen_l numeric; nen_d int; l numeric; d int; v_ngay int;
begin
  if current_setting('app.bypass', true) = 'on' or coalesce(new.is_trial, false) then return new; end if;
  if auth.uid() is null or coalesce(public.duoc_giao_cty(), false) then
    if tg_op = 'UPDATE' then
      -- Hạn mức do app tính lại (han_muc_tu) không phải là người giao chỉ tiêu tự đặt, nên không bỏ trần
      if new.cust_group is distinct from old.cust_group or (new.debt_limit is distinct from old.debt_limit and not new.han_muc_tu) then new.tran_no_tien := null; end if;
      if new.cust_group is distinct from old.cust_group or new.debt_days is distinct from old.debt_days then new.tran_no_ngay := null; end if;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then new.tran_no_tien := null; new.tran_no_ngay := null;
  else
    new.tran_no_tien := old.tran_no_tien; new.tran_no_ngay := old.tran_no_ngay;   -- hai cột này chỉ hàm máy chủ ghi
    if new.cust_group is not distinct from old.cust_group and new.debt_days is not distinct from old.debt_days and new.debt_limit is not distinct from old.debt_limit then return new; end if;
  end if;
  select value into v_pol from app_settings where key = 'debt_policy'; pl := nullif(v_pol->>'limit', '')::numeric; pd := nullif(v_pol->>'days', '')::int;
  select data into v_g from master_items where kind = 'nhom_khach' and name = new.cust_group limit 1; gl := nullif(v_g->>'debt_limit', '')::numeric; gd := nullif(v_g->>'debt_days', '')::int;
  -- So mức theo nhóm, chính sách (chưa tính hạn mức riêng): khách đang có hạn mức riêng hay app cấp cũng phải ghi trần, vì hạn mức đó sau này có thể bị bỏ
  if tg_op = 'INSERT' then nen_l := least(gl, pl); nen_d := least(gd, pd); v_ngay := nen_d;
  else
    select data into v_g0 from master_items where kind = 'nhom_khach' and name = old.cust_group limit 1;
    nen_l := least(coalesce(nullif(v_g0->>'debt_limit', '')::numeric, pl), old.tran_no_tien); nen_d := least(coalesce(nullif(v_g0->>'debt_days', '')::int, pd), old.tran_no_ngay); v_ngay := coalesce(old.debt_days, nen_d);
  end if;
  if new.debt_days > v_ngay then raise exception 'Số ngày được nợ tối đa % ngày, muốn cao hơn thì nhờ người giao chỉ tiêu', v_ngay; end if;
  l := least(coalesce(gl, pl), new.tran_no_tien); d := least(coalesce(gd, pd), new.tran_no_ngay);
  if nen_d is not null and (d is null or d > nen_d) then new.tran_no_ngay := nen_d; end if;
  if nen_l is not null and (l is null or l > nen_l) then new.tran_no_tien := nen_l; end if;
  return new;
end $$;
revoke execute on function public.khach_no_theo_nhom() from public, anon, authenticated;
drop trigger if exists customers_no_theo_nhom on public.customers;
create trigger customers_no_theo_nhom before insert or update on public.customers for each row execute function public.khach_no_theo_nhom();
-- 4. Chính sách công nợ, công thức nợ và chính sách hạng nông cơ, máy hàn: chỉ người giao chỉ tiêu sửa
do $$ declare mo text := $c$current_user = 'leandms_app' or key not in ('debt_policy', 'cong_thuc_no', 'hang_nganh', 'kh_nhieu_nganh') or (select public.duoc_giao_cty())$c$; begin
  drop policy if exists app_settings_hang_them on public.app_settings; drop policy if exists app_settings_hang_sua on public.app_settings; drop policy if exists app_settings_hang_xoa on public.app_settings;
  execute format('create policy app_settings_hang_them on public.app_settings as restrictive for insert to authenticated with check (%s)', mo);
  execute format('create policy app_settings_hang_sua on public.app_settings as restrictive for update to authenticated using (%s) with check (%s)', mo, mo);
  execute format('create policy app_settings_hang_xoa on public.app_settings as restrictive for delete to authenticated using (%s)', mo);
end $$;
insert into public.app_settings (key, value) values ('kh_nhieu_nganh', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
select public.trial_setup();
notify pgrst, 'reload schema';
