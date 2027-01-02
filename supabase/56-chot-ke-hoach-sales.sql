-- Bản 1.1.153, 1.1.158 (GY_0127_529, 530, 539, 566, 575), chạy sau file 55. Chạy lại được. Không sửa chỉ tiêu, đơn, khách đang có.
-- Trạng thái kế hoạch năm của từng sales: dang_lap, cho_chot, can_sua, da_chot. Chỉ đổi qua hàm ke_hoach_chuyen, không ghi thẳng bảng.
create table if not exists public.ke_hoach_chot (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  nam int not null check (nam between 2020 and 2100),
  trang_thai text not null default 'dang_lap' check (trang_thai in ('dang_lap', 'cho_chot', 'can_sua', 'da_chot')),
  de_xuat numeric check (de_xuat is null or (de_xuat > 0 and de_xuat <= 10000000000000)),   -- số sales tự đề xuất cho chỉ tiêu năm, người giao chỉ tiêu nhận thì mới thành chỉ tiêu
  ghi_chu text not null default '' check (length(ghi_chu) <= 1000),
  lich_su jsonb not null default '[]',
  thoi_vu jsonb,   -- thời vụ của sales tại lúc gửi hoặc chốt, để đổi thời vụ sau đó không làm lệch kế hoạch đã chốt
  updated_by uuid, updated_at timestamptz not null default now()
);
alter table public.ke_hoach_chot add column if not exists thoi_vu jsonb;
-- Dọn bản nháp cũ của hàm, không để sót bản thiếu kiểm tra
drop function if exists public.ke_hoach_chuyen(uuid, int, text, text, numeric);
create index if not exists ke_hoach_chot_idx on public.ke_hoach_chot (profile_id, nam);
alter table public.ke_hoach_chot enable row level security;
revoke all on public.ke_hoach_chot from public, anon, authenticated;
grant select on public.ke_hoach_chot to authenticated;
grant select, insert, update, delete on public.ke_hoach_chot to leandms_app;
drop policy if exists ke_hoach_chot_xem on public.ke_hoach_chot;
create policy ke_hoach_chot_xem on public.ke_hoach_chot for select to authenticated using (
  (select public.is_member()) and (profile_id = (select auth.uid()) or (select public.duoc_giao_cty()) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')));

-- p_moc: giờ cập nhật của bản người duyệt đang xem, khác bản trên máy chủ thì không cho chốt. p_ep: chốt dù sales chưa gửi
-- p_viec: sales dùng gui, rut, de_xuat cho chính mình; người giao chỉ tiêu dùng yeu_cau (kèm lời nhắn), chot, mo, nhan_so
create or replace function public.ke_hoach_chuyen(p_nguoi uuid, p_nam int, p_viec text, p_ghi text default '', p_so numeric default null, p_moc timestamptz default null, p_ep boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r ke_hoach_chot; v_giao boolean := coalesce(public.duoc_giao_cty(), false); v_toi boolean := p_nguoi = auth.uid(); v_ten text; v_moi text; v_bao text := ''; v_ghi text := left(trim(coalesce(p_ghi, '')), 1000); v_tao boolean := false; v_g bigint;
begin
  if not coalesce(public.is_member(), false) then raise exception 'Bạn cần đăng nhập'; end if;
  if p_nam is null or p_nam not between 2020 and 2100 then raise exception 'Năm kế hoạch chưa đúng'; end if;
  select full_name into v_ten from profiles where id = p_nguoi and active and role <> 'admin';
  if v_ten is null then raise exception 'Không tìm thấy nhân viên'; end if;
  if p_viec in ('gui', 'rut', 'de_xuat') then
    if not coalesce(v_toi, false) then raise exception 'Mỗi người tự gửi kế hoạch của mình'; end if;
  elsif p_viec in ('yeu_cau', 'chot', 'mo', 'nhan_so') then
    if not v_giao then raise exception 'Chỉ người giao chỉ tiêu mới chốt kế hoạch'; end if;
  else raise exception 'Thao tác chưa đúng'; end if;
  perform pg_advisory_xact_lock(hashtext('ke_hoach_chot:' || p_nguoi || ':' || p_nam));
  select * into r from ke_hoach_chot where profile_id = p_nguoi and nam = p_nam order by id desc limit 1 for update;
  if r.id is null then insert into ke_hoach_chot (profile_id, nam, updated_by) values (p_nguoi, p_nam, auth.uid()) returning * into r; v_tao := true; end if;
  v_moi := r.trang_thai;
  if p_viec = 'gui' then
    if r.trang_thai not in ('dang_lap', 'can_sua') then raise exception 'Kế hoạch đã gửi rồi'; end if; v_moi := 'cho_chot'; v_bao := v_ten || ' đề nghị chốt kế hoạch năm ' || p_nam;
  elsif p_viec = 'rut' then
    if r.trang_thai <> 'cho_chot' then raise exception 'Kế hoạch không ở trạng thái chờ chốt'; end if; v_moi := 'dang_lap';
  elsif p_viec = 'de_xuat' then
    if r.trang_thai not in ('dang_lap', 'can_sua') then raise exception 'Kế hoạch đang chờ chốt hoặc đã chốt, chưa sửa được'; end if;
    if p_so is null or not (p_so > 0 and p_so <= 10000000000000) then raise exception 'Số đề xuất chưa đúng'; end if; v_bao := v_ten || ' đề xuất chỉ tiêu năm ' || p_nam;
  elsif p_viec = 'yeu_cau' then
    if v_ghi = '' then raise exception 'Ghi rõ chỗ cần sửa'; end if; v_moi := 'can_sua'; v_bao := 'Kế hoạch năm ' || p_nam || ' cần sửa: ' || left(v_ghi, 200);
  elsif p_viec = 'chot' then
    if r.trang_thai = 'da_chot' then raise exception 'Kế hoạch đã chốt rồi'; end if;
    if not v_tao and r.updated_at is distinct from p_moc then raise exception 'Kế hoạch vừa thay đổi, mở lại xem bản mới rồi chốt'; end if;
    if r.trang_thai <> 'cho_chot' and not coalesce(p_ep, false) then raise exception 'Sales chưa gửi đề nghị chốt'; end if;
    if not exists (select 1 from sales_goals where scope = 'nhan_vien' and profile_id = p_nguoi and dim = 'tong' and cust_seg = '' and revenue_target > 0 and extract(year from date_from) = p_nam) then raise exception 'Chưa giao chỉ tiêu năm % nên chưa chốt được', p_nam; end if;
    v_moi := 'da_chot'; v_bao := 'Kế hoạch năm ' || p_nam || ' đã chốt';
  elsif p_viec = 'nhan_so' then
    if r.de_xuat is null or p_so is distinct from r.de_xuat then raise exception 'Số đề xuất vừa thay đổi, mở lại xem số mới'; end if;
    -- Ghi luôn chỉ tiêu năm trong cùng một bước, không để lệch giữa số đã nhận và chỉ tiêu
    update sales_goals set revenue_target = r.de_xuat, note = 'Nhận số sales đề xuất' where scope = 'nhan_vien' and profile_id = p_nguoi and dim = 'tong' and cust_seg = '' and parent_id is null and period_type = 'nam' and date_from = make_date(p_nam, 1, 1) returning id into v_g;
    if v_g is null then insert into sales_goals (period_type, date_from, date_to, scope, profile_id, dim, revenue_target, note, created_by) values ('nam', make_date(p_nam, 1, 1), make_date(p_nam, 12, 31), 'nhan_vien', p_nguoi, 'tong', r.de_xuat, 'Nhận số sales đề xuất', auth.uid()); end if;
    v_bao := 'Chỉ tiêu năm ' || p_nam || ' đã nhận theo số bạn đề xuất';
  elsif p_viec = 'mo' then
    if r.trang_thai <> 'da_chot' then raise exception 'Kế hoạch chưa chốt'; end if; v_moi := 'dang_lap'; v_bao := 'Kế hoạch năm ' || p_nam || ' được mở lại để sửa';
  end if;
  update ke_hoach_chot set trang_thai = v_moi,
    de_xuat = case when p_viec = 'de_xuat' then p_so when p_viec in ('chot', 'nhan_so') then null else de_xuat end,
    thoi_vu = case when p_viec = 'gui' or (p_viec = 'chot' and r.trang_thai <> 'cho_chot') then coalesce((select s.value from app_settings s where s.key = 'thoi_vu:' || p_nguoi::text), '[]'::jsonb) when p_viec in ('rut', 'mo', 'yeu_cau') then null else thoi_vu end,
    ghi_chu = case when p_viec in ('yeu_cau', 'gui') then v_ghi when p_viec in ('chot', 'mo', 'rut') then '' else ghi_chu end,
    lich_su = (select coalesce(jsonb_agg(e order by n), '[]'::jsonb) from (select e, n from jsonb_array_elements(lich_su || jsonb_build_array(jsonb_build_object('luc', now(), 'boi', auth.uid(), 'viec', p_viec, 'ghi', v_ghi, 'so', p_so))) with ordinality t(e, n) order by n desc limit 40) z),
    updated_by = auth.uid(), updated_at = clock_timestamp() where id = r.id returning * into r;
  -- Báo chuông: sales gửi thì báo người giao chỉ tiêu, người giao chỉ tiêu làm gì thì báo sales. Không báo cho chính mình
  if v_bao <> '' then
    insert into notifications (profile_id, model, res_id, res_name, kind, body, topic, author_id)
    select p.id, 'ke_hoach_chot', r.id, v_ten, 'ke_hoach', v_bao, 'viec', auth.uid() from profiles p
    where p.active and p.id <> auth.uid() and case when p_viec in ('gui', 'de_xuat')
      then p.role in ('quan_ly', 'admin') and coalesce((select s.value ? p.id::text from app_settings s where s.key = 'giao_cty' and jsonb_typeof(s.value) = 'array' and jsonb_array_length(s.value) > 0), p.role = 'quan_ly')
      else p.id = p_nguoi end;
  end if;
  return to_jsonb(r);
end $$;
revoke execute on function public.ke_hoach_chuyen(uuid, int, text, text, numeric, timestamptz, boolean) from public, anon;
grant execute on function public.ke_hoach_chuyen(uuid, int, text, text, numeric, timestamptz, boolean) to authenticated;

-- Thời vụ theo vùng hoặc tỉnh và ba ngành: {"tay": {"dc": [12 số], "nc": [12 số], "mh": [12 số]}, "Đồng Nai": {...}}
create or replace function public.thoi_vu_nganh_hop_le(p jsonb) returns boolean language plpgsql immutable set search_path = public as $$
declare a record; b record;
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 60000 then return false; end if;
  for a in select * from jsonb_each(p) loop
    if length(a.key) > 60 or jsonb_typeof(a.value) <> 'object' then return false; end if;
    for b in select * from jsonb_each(a.value) loop
      if b.key not in ('dc', 'nc', 'mh') or not public.thoi_vu_hop_le(b.value) or jsonb_array_length(b.value) <> 12 then return false; end if;
    end loop;
  end loop;
  return true;
end $$;
revoke execute on function public.thoi_vu_nganh_hop_le(jsonb) from public, anon;
grant execute on function public.thoi_vu_nganh_hop_le(jsonb) to authenticated;

-- Kế hoạch tuần (GY_0127_575): mỗi sales tự lập từng tuần rồi gửi, người giao chỉ tiêu duyệt riêng từng người từng tuần. App không tự chia số sẵn
create table if not exists public.ke_hoach_tuan (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tuan date not null check (extract(isodow from tuan) = 1),   -- thứ hai đầu tuần
  so numeric not null check (so > 0 and so <= 1000000000000),
  viec text not null default '' check (length(viec) <= 2000),
  trang_thai text not null default 'cho_chot' check (trang_thai in ('dang_lap', 'cho_chot', 'can_sua', 'da_chot')),
  ghi_chu text not null default '' check (length(ghi_chu) <= 1000),
  lich_su jsonb not null default '[]',
  updated_by uuid, updated_at timestamptz not null default now()
);
create index if not exists ke_hoach_tuan_idx on public.ke_hoach_tuan (profile_id, tuan);
alter table public.ke_hoach_tuan enable row level security;
revoke all on public.ke_hoach_tuan from public, anon, authenticated;
grant select on public.ke_hoach_tuan to authenticated;
grant select, insert, update, delete on public.ke_hoach_tuan to leandms_app;
drop policy if exists ke_hoach_tuan_xem on public.ke_hoach_tuan;
create policy ke_hoach_tuan_xem on public.ke_hoach_tuan for select to authenticated using (
  (select public.is_member()) and (profile_id = (select auth.uid()) or (select public.duoc_giao_cty()) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')));
-- p_viec: sales dùng gui (kèm số và việc), rut; người giao chỉ tiêu dùng yeu_cau, chot, mo. p_moc: giờ cập nhật của bản đang xem
create or replace function public.ke_hoach_tuan_chuyen(p_nguoi uuid, p_tuan date, p_viec text, p_ghi text default '', p_so numeric default null, p_moc timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r ke_hoach_tuan; v_ten text; v_moi text; v_bao text := ''; v_ghi text := trim(coalesce(p_ghi, '')); v_ky text;
begin
  if not coalesce(public.is_member(), false) then raise exception 'Bạn cần đăng nhập'; end if;
  if p_tuan is null or extract(isodow from p_tuan) <> 1 or p_tuan not between current_date - 400 and current_date + 400 then raise exception 'Tuần chưa đúng'; end if;
  select full_name into v_ten from profiles where id = p_nguoi and active and role <> 'admin';
  if v_ten is null then raise exception 'Không tìm thấy nhân viên'; end if;
  if p_viec in ('gui', 'rut') then if p_nguoi is distinct from auth.uid() then raise exception 'Mỗi người tự gửi kế hoạch tuần của mình'; end if;
  elsif p_viec in ('yeu_cau', 'chot', 'mo') then if not coalesce(public.duoc_giao_cty(), false) then raise exception 'Chỉ người giao chỉ tiêu mới duyệt kế hoạch tuần'; end if;
  else raise exception 'Thao tác chưa đúng'; end if;
  perform pg_advisory_xact_lock(hashtext('ke_hoach_tuan:' || p_nguoi || ':' || p_tuan));
  select * into r from ke_hoach_tuan where profile_id = p_nguoi and tuan = p_tuan order by id desc limit 1 for update;
  v_ky := to_char(p_tuan, 'DD/MM') || ' đến ' || to_char(p_tuan + 6, 'DD/MM');
  if p_viec = 'gui' then
    if r.id is not null and r.trang_thai not in ('dang_lap', 'can_sua') then raise exception 'Kế hoạch tuần này đã gửi rồi'; end if;
    if p_so is null or not (p_so > 0 and p_so <= 1000000000000) then raise exception 'Nhập doanh số tuần'; end if;
    if length(v_ghi) > 2000 then raise exception 'Việc trong tuần dài quá'; end if;
    if r.id is null then insert into ke_hoach_tuan (profile_id, tuan, so, viec, updated_by) values (p_nguoi, p_tuan, p_so, v_ghi, auth.uid()) returning * into r; end if;
    v_moi := 'cho_chot'; v_bao := v_ten || ' gửi kế hoạch tuần ' || v_ky;
  else
    if r.id is null then raise exception 'Sales chưa lập kế hoạch tuần này'; end if;
    if p_viec = 'rut' then if r.trang_thai <> 'cho_chot' then raise exception 'Kế hoạch tuần không ở trạng thái chờ chốt'; end if; v_moi := 'dang_lap';
    elsif p_viec = 'yeu_cau' then if v_ghi = '' or length(v_ghi) > 1000 then raise exception 'Ghi rõ chỗ cần sửa'; end if; v_moi := 'can_sua'; v_bao := 'Kế hoạch tuần ' || v_ky || ' cần sửa: ' || left(v_ghi, 200);
    elsif p_viec = 'chot' then
      if r.trang_thai <> 'cho_chot' then raise exception 'Kế hoạch tuần này chưa gửi duyệt'; end if;
      if r.updated_at is distinct from p_moc then raise exception 'Kế hoạch tuần vừa thay đổi, mở lại xem bản mới rồi chốt'; end if;
      v_moi := 'da_chot'; v_bao := 'Kế hoạch tuần ' || v_ky || ' đã chốt';
    else if r.trang_thai <> 'da_chot' then raise exception 'Kế hoạch tuần chưa chốt'; end if; v_moi := 'can_sua'; v_bao := 'Kế hoạch tuần ' || v_ky || ' được mở lại để sửa'; end if;
  end if;
  update ke_hoach_tuan set trang_thai = v_moi, so = case when p_viec = 'gui' then p_so else so end, viec = case when p_viec = 'gui' then v_ghi else viec end,
    ghi_chu = case when p_viec = 'yeu_cau' then v_ghi else '' end,
    lich_su = (select coalesce(jsonb_agg(e order by n), '[]'::jsonb) from (select e, n from jsonb_array_elements(lich_su || jsonb_build_array(jsonb_build_object('luc', now(), 'boi', auth.uid(), 'viec', p_viec, 'ghi', case when p_viec = 'yeu_cau' then v_ghi else '' end, 'so', case when p_viec = 'gui' then p_so end))) with ordinality t(e, n) order by n desc limit 30) z),
    updated_by = auth.uid(), updated_at = clock_timestamp() where id = r.id returning * into r;
  if v_bao <> '' then
    insert into notifications (profile_id, model, res_id, res_name, kind, body, topic, author_id)
    select p.id, 'ke_hoach_tuan', r.id, v_ten, 'ke_hoach', v_bao, 'viec', auth.uid() from profiles p
    where p.active and p.id <> auth.uid() and case when p_viec = 'gui'
      then p.role in ('quan_ly', 'admin') and coalesce((select s.value ? p.id::text from app_settings s where s.key = 'giao_cty' and jsonb_typeof(s.value) = 'array' and jsonb_array_length(s.value) > 0), p.role = 'quan_ly')
      else p.id = p_nguoi end;
  end if;
  return to_jsonb(r);
end $$;
revoke execute on function public.ke_hoach_tuan_chuyen(uuid, date, text, text, numeric, timestamptz) from public, anon;
grant execute on function public.ke_hoach_tuan_chuyen(uuid, date, text, text, numeric, timestamptz) to authenticated;

-- Đang chờ chốt hoặc đã chốt thì sales không sửa khách, sản phẩm mục tiêu của năm đó; người giao chỉ tiêu vẫn sửa được
-- Xét mọi năm mà dòng chỉ tiêu chạm tới, để không lách bằng dòng kéo dài qua hai năm
create or replace function public.ke_hoach_khoa(p_nguoi uuid, p_tu date, p_den date) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from ke_hoach_chot k where k.profile_id = p_nguoi and k.nam between extract(year from least(p_tu, p_den))::int and extract(year from greatest(p_tu, p_den))::int and k.trang_thai in ('cho_chot', 'da_chot')
    and not exists (select 1 from ke_hoach_chot z where z.profile_id = k.profile_id and z.nam = k.nam and z.id > k.id)) $$;
revoke execute on function public.ke_hoach_khoa(uuid, date, date) from public, anon;
grant execute on function public.ke_hoach_khoa(uuid, date, date) to authenticated;
do $$ declare
  mo text := $c$current_user = 'leandms_app' or scope <> 'nhan_vien' or (select public.duoc_giao_cty()) or not public.ke_hoach_khoa(profile_id, date_from, date_to)$c$;
  khac text := $c$current_user = 'leandms_app' or (key in ('thoi_vu', 'thoi_vu_nganh', 'khong_giao') and (select public.duoc_giao_cty())) or (key not in ('thoi_vu', 'thoi_vu_nganh', 'khong_giao', 'ke_hoach_chot_mo') and key not like 'thoi\_vu:%') or key = 'thoi_vu:' || (select auth.uid())::text$c$;
  dang text := $c$case when key in ('thoi_vu') then public.thoi_vu_hop_le(value) when key = 'thoi_vu_nganh' then public.thoi_vu_nganh_hop_le(value) when key = 'khong_giao' then jsonb_typeof(value) = 'array' else true end$c$;
begin
  drop policy if exists sales_goals_chot_them on public.sales_goals; drop policy if exists sales_goals_chot_sua on public.sales_goals; drop policy if exists sales_goals_chot_xoa on public.sales_goals;
  execute format('create policy sales_goals_chot_them on public.sales_goals as restrictive for insert to authenticated with check (%s)', mo);
  execute format('create policy sales_goals_chot_sua on public.sales_goals as restrictive for update to authenticated using (%s) with check (%s)', mo, mo);
  execute format('create policy sales_goals_chot_xoa on public.sales_goals as restrictive for delete to authenticated using (%s)', mo);
  -- Thời vụ hai ngành và danh sách người không giao chỉ tiêu: chỉ người giao chỉ tiêu sửa (thay ba chính sách cùng tên ở file 55)
  drop policy if exists app_settings_thoi_vu_khoa_them on public.app_settings; drop policy if exists app_settings_thoi_vu_khoa_sua on public.app_settings; drop policy if exists app_settings_thoi_vu_khoa_xoa on public.app_settings;
  execute format('create policy app_settings_thoi_vu_khoa_them on public.app_settings as restrictive for insert to authenticated with check ((%s) and (%s))', khac, dang);
  execute format('create policy app_settings_thoi_vu_khoa_sua on public.app_settings as restrictive for update to authenticated using (%s) with check ((%s) and (%s))', khac, khac, dang);
  execute format('create policy app_settings_thoi_vu_khoa_xoa on public.app_settings as restrictive for delete to authenticated using (%s)', khac);
end $$;
-- Chỉ tiêu theo nhóm khách nhận thêm Đại lý nông cơ
alter table public.sales_goals drop constraint if exists sales_goals_cust_seg_chk;
alter table public.sales_goals add constraint sales_goals_cust_seg_chk check (cust_seg in ('', 'dai_ly', 'dai_ly_nc', 'du_an'));
drop function if exists public.ke_hoach_khoa(uuid, date);
-- Sửa chỉ tiêu hoặc thời vụ thì giờ cập nhật của kế hoạch đổi theo, người duyệt đang xem bản cũ sẽ không chốt nhầm. Sửa đúng lúc đang chốt thì chặn
create or replace function public.ke_hoach_cham() returns trigger language plpgsql security definer set search_path = public as $$
declare x record; v_nam int; r ke_hoach_chot;
begin
  if tg_table_name = 'app_settings' then
    update ke_hoach_chot set updated_at = clock_timestamp() where profile_id::text = substr(case when tg_op = 'DELETE' then old.key else new.key end, 9) and trang_thai in ('dang_lap', 'can_sua');
    return null;
  end if;
  for x in select * from (select (to_jsonb(old)->>'profile_id')::uuid p, old.scope sc, old.date_from tu, old.date_to den, old.is_trial thu where tg_op <> 'INSERT'
      union select (to_jsonb(new)->>'profile_id')::uuid, new.scope, new.date_from, new.date_to, new.is_trial where tg_op <> 'DELETE') z
    where z.sc = 'nhan_vien' and not coalesce(z.thu, false) and exists (select 1 from profiles where id = z.p) loop
    for v_nam in select generate_series(greatest(2020, extract(year from x.tu)::int), least(2100, extract(year from x.den)::int)) loop
      -- Cùng khoá với ke_hoach_chuyen: lúc chưa có dòng nào thì for update không giữ được gì, thiếu khoá này hai bên chạy cùng lúc sẽ lọt
      perform pg_advisory_xact_lock(hashtext('ke_hoach_chot:' || x.p || ':' || v_nam));
      select * into r from ke_hoach_chot where profile_id = x.p and nam = v_nam order by id desc limit 1 for update;
      if r.id is null then insert into ke_hoach_chot (profile_id, nam, updated_by, updated_at) values (x.p, v_nam, auth.uid(), clock_timestamp());
      elsif r.trang_thai in ('cho_chot', 'da_chot') and auth.uid() is not null and not coalesce(public.duoc_giao_cty(), false) then raise exception 'Kế hoạch năm % đang chờ chốt hoặc đã chốt nên chưa sửa được', v_nam;
      else update ke_hoach_chot set updated_at = clock_timestamp() where id = r.id; end if;
    end loop;
  end loop;
  return null;
end $$;
revoke execute on function public.ke_hoach_cham() from public, anon, authenticated;
drop trigger if exists sales_goals_ke_hoach_cham on public.sales_goals;
create trigger sales_goals_ke_hoach_cham after insert or update or delete on public.sales_goals for each row execute function public.ke_hoach_cham();
drop trigger if exists app_settings_ke_hoach_cham_ghi on public.app_settings; drop trigger if exists app_settings_ke_hoach_cham_xoa on public.app_settings;
create trigger app_settings_ke_hoach_cham_ghi after insert or update on public.app_settings for each row when (new.key like 'thoi\_vu:%') execute function public.ke_hoach_cham();
create trigger app_settings_ke_hoach_cham_xoa after delete on public.app_settings for each row when (old.key like 'thoi\_vu:%') execute function public.ke_hoach_cham();
insert into public.app_settings (key, value) values ('ke_hoach_chot_mo', 'true'::jsonb) on conflict (key) do update set value = excluded.value;

-- Tải kèm trạng thái kế hoạch trong một lượt (như file 34, thêm bảng ke_hoach_chot ở cuối)
create or replace function public.app_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  tabs text[] := array['profiles','customers','suppliers','products','orders','order_items','purchases','purchase_items','pickings','picking_items',
                       'stock_counts','count_items','payments','stock_moves','period_closings','discount_rules','agents','commission_plans','order_commissions','app_settings',
                       'locations','picking_ops','brands','pricelists','pricelist_items','order_stages','customer_stages','warranty_claims','feedback','product_categories',
                       'sales_visits','sales_targets','payroll_runs','inventory_counts','activities','messages','followers','notifications','invoice_requests',
                       'customer_markets','customer_photos','sales_programs','program_joins','sales_teams','sales_team_members','sales_goals','master_items','ke_hoach_chot','ke_hoach_tuan'];
  ords text[] := array['created_at','name','name','name','id','id','id','id','id','id',
                       'id','id','id','id','to_date','id','name','id','id','key',
                       'code','id','name','name','id','at','at','id','created_at','name',
                       'check_in_at','month','month','id','due_date','created_at','id','created_at','id',
                       'seen_date','taken_at','id','id','name','id','date_from','seq','id','id'];
  statement text;
  snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập'; end if;
  -- Chỉ tham chiếu bảng đã cài. Mỗi nhánh vẫn sắp xếp như bản cũ và chịu RLS của người gọi.
  select string_agg(format(
    'select %L as k, coalesce(jsonb_agg(to_jsonb(x) order by x.%I nulls last, x.%I), ''[]''::jsonb) as v from public.%I x',
    t, o, case when t = 'app_settings' then 'key' else 'id' end, t
  ), ' union all ' order by n)
  into statement
  from unnest(tabs, ords) with ordinality as src(t, o, n)
  where to_regclass('public.' || t) is not null;

  if statement is null then return '{}'::jsonb; end if;
  execute 'select jsonb_object_agg(k, v) from (' || statement || ') snapshot_tables' into snapshot;
  return snapshot;
end $$;

revoke execute on function public.app_snapshot() from public, anon;
grant execute on function public.app_snapshot() to authenticated;
select public.trial_setup();
notify pgrst, 'reload schema';
