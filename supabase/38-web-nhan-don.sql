-- 38: nhận đơn, nhận yêu cầu gọi lại từ trang bán hàng (Thành Khang trước; Trường Phú Thành chờ tách sổ hai công ty). Chạy sau 36. Chạy lại được.
-- Luồng: khách đặt trên web -> web_don (cho) -> người bán gọi, ghi đủ nơi giao và giá -> web_tao_don_ban tạo đơn bán thật trong LeanDMS
--        -> từ đó đơn bán là gốc: chốt, xuất kho, giao, huỷ ở đơn bán thì trang tra đơn của khách tự đổi theo (trigger web_theo_don_ban).
-- Khách không đăng nhập (vai anon) chỉ gọi được 6 hàm: web_trang, web_dat_don, web_tra_don, web_khach_doi, web_khach_ghi, web_gui_yeu_cau. Không đọc, ghi thẳng bảng nào.
-- Giá, phí, tổng tiền luôn tính lại ở máy chủ; số tiền trình duyệt gửi lên bị bỏ qua.
-- Trang mới tạo ở chế độ 'thu': chạy file này xong chưa nhận đơn nào, Quản lý bấm mở bán trong LeanDMS mới nhận.
begin;

-- ---------- 0. Cửa kiểm phiên (SQL 33) đang chặn mọi khách chưa đăng nhập ----------
-- Một biểu thức IF gộp cả hai điều kiện làm Postgres kiểm quyền schema leandms_session ngay cả khi người gọi là anon,
-- nên mọi yêu cầu từ trang web đều bị "permission denied". Tách thành hai IF lồng nhau: người đăng nhập vẫn bị kiểm như cũ.
create or replace function public.require_live_session() returns void language plpgsql stable set search_path = '' as $$
begin
  if auth.role() = 'authenticated' then
    if not leandms_session.is_live() then
      raise sqlstate 'PT401' using message = 'Phiên đăng nhập đã kết thúc';
    end if;
  end if;
end $$;

-- ---------- 1. Bảng ----------
create table if not exists public.web_cau_hinh (
  site text primary key check (site in ('tpt', 'tk')),
  che_do text not null default 'thu' check (che_do in ('thu', 'mo', 'nghi')),   -- thu: bản xem thử; mo: bán thật; nghi: tạm ngừng nhận đơn
  lien_he jsonb not null default '{}',                            -- {ten, mst, dien_thoai, zalo, email, dia_chi, gio_mo} hiện trên web
  ngan_hang jsonb not null default '{}',                          -- {ma, so_tk, chu_tk} hiện cho khách chọn chuyển khoản
  phi_giao numeric(14,0) check (phi_giao >= 0),                   -- null = báo khi gọi xác nhận
  phi_vung jsonb not null default '[]',                           -- [{"ten":"Miền Tây","tinh":["Cà Mau"],"phi":25000},{"ten":"Nơi khác","tinh":"*","phi":50000}]
  mien_phi_tu numeric(14,0) check (mien_phi_tu >= 0),
  si_toi_thieu int not null default 0 check (si_toi_thieu between 0 and 9999),
  giam_het timestamptz,                                           -- hết giờ này thì mọi mức giảm tự tắt
  hien_het_hang boolean not null default false,                   -- bật thì món hết tồn hiện "Hết hàng" trên web (không bao giờ lộ số tồn)
  updated_at timestamptz not null default now()
);
create table if not exists public.web_san_pham (
  site text not null references public.web_cau_hinh(site) on delete cascade,
  ma text not null check (ma ~ '^[a-z0-9]{1,20}$'),               -- mã món trên trang web
  ten text not null default '',
  product_id bigint references public.products(id) on delete set null,   -- hàng trong kho LeanDMS
  cach_gia text not null default 'bao_gia' check (cach_gia in ('bao_gia', 'danh_muc', 'rieng')),   -- shop báo giá | theo giá bán trong danh mục | giá riêng cho web
  gia numeric(14,0) not null default 0 check (gia >= 0),
  giam numeric(5,2) not null default 0 check (giam between 0 and 70),
  ban boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (site, ma)
);
create table if not exists public.web_don (
  id bigint generated always as identity primary key,
  site text not null, ma text not null unique,
  khoa uuid not null unique,                                      -- khoá một lần gửi, bấm hai lần vẫn ra một đơn
  ma_tra uuid not null default gen_random_uuid(),                 -- khoá riêng của người đặt, chỉ trả về lúc đặt; cần có mới huỷ hay đồng ý giá được
  loai text not null check (loai in ('le', 'si')),
  trang_thai text not null default 'cho' check (trang_thai in ('cho', 'bao_gia', 'chot', 'giao', 'xong', 'huy')),
  ten text not null default '', sdt text not null, cua_hang text not null default '', email text not null default '',
  nhan text not null check (nhan in ('giao', 'lay')), tinh text not null default '', xa text not null default '', dia_chi text not null default '',
  thanh_toan text not null check (thanh_toan in ('cod', 'ck', 'no')),
  hoa_don jsonb, ghi_chu text not null default '', noi_bo text not null default '',   -- noi_bo: ghi chú của người bán, khách không thấy
  mon jsonb not null, tam numeric(16,0) not null default 0, giam numeric(16,0) not null default 0,
  phi numeric(14,0), tong numeric(16,0) not null default 0, thieu_gia boolean not null default false,
  tin_shop text not null default '', van_don text not null default '',
  nhat_ky jsonb not null default '[]',
  phu_trach uuid references public.profiles(id) on delete set null,
  order_id bigint references public.orders(id) on delete set null, -- đơn bán trong LeanDMS sau khi chuyển
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.web_yeu_cau (
  id bigint generated always as identity primary key,
  site text not null, khoa uuid not null unique,
  loai text not null check (loai in ('goi_lai', 'dai_ly', 'bao_hanh', 'bao_hang', 'hoi')),
  sdt text not null, ten text not null default '', noi_dung text not null default '', ma text not null default '',
  xong boolean not null default false, ket_qua text not null default '',
  phu_trach uuid references public.profiles(id) on delete set null,
  xong_boi uuid references public.profiles(id) on delete set null, xong_luc timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- Tra đơn sai: đếm để chặn dò mã theo số điện thoại
create table if not exists public.web_tra_sai (id bigint generated always as identity primary key, sdt text not null, luc timestamptz not null default now());
create index if not exists web_tra_sai_idx on public.web_tra_sai (sdt, luc desc);
create index if not exists web_don_sdt_idx on public.web_don (sdt, created_at desc);
create index if not exists web_don_moi_idx on public.web_don (trang_thai, created_at desc);
create unique index if not exists web_don_order_idx on public.web_don (order_id) where order_id is not null;
create index if not exists web_yeu_cau_moi_idx on public.web_yeu_cau (xong, created_at desc);

-- ---------- 2. Quyền: Quản lý thấy hết, nhân viên chỉ thấy đơn và yêu cầu được giao ----------
alter table public.web_cau_hinh enable row level security;
alter table public.web_san_pham enable row level security;
alter table public.web_don enable row level security;
alter table public.web_yeu_cau enable row level security;
alter table public.web_tra_sai enable row level security;
revoke all on public.web_tra_sai, public.web_don, public.web_yeu_cau, public.web_san_pham, public.web_cau_hinh from anon, authenticated;
grant select, insert, update, delete on public.web_cau_hinh, public.web_san_pham to authenticated;
grant select on public.web_yeu_cau to authenticated;
-- khoa, ma_tra là khoá riêng của khách: không cho ai đọc, kể cả thành viên
grant select (id, site, ma, loai, trang_thai, ten, sdt, cua_hang, email, nhan, tinh, xa, dia_chi, thanh_toan, hoa_don, ghi_chu, noi_bo, mon, tam, giam, phi, tong, thieu_gia, tin_shop, van_don, nhat_ky, phu_trach, order_id, created_at, updated_at) on public.web_don to authenticated;
drop policy if exists web_cau_hinh_xem on public.web_cau_hinh;
create policy web_cau_hinh_xem on public.web_cau_hinh for select to authenticated using (public.is_member());
drop policy if exists web_cau_hinh_sua on public.web_cau_hinh;
create policy web_cau_hinh_sua on public.web_cau_hinh for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists web_san_pham_xem on public.web_san_pham;
create policy web_san_pham_xem on public.web_san_pham for select to authenticated using (public.is_member());
drop policy if exists web_san_pham_sua on public.web_san_pham;
create policy web_san_pham_sua on public.web_san_pham for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists web_don_xem on public.web_don;
create policy web_don_xem on public.web_don for select to authenticated using (public.is_manager() or (public.is_member() and phu_trach = auth.uid()));
drop policy if exists web_yeu_cau_xem on public.web_yeu_cau;
create policy web_yeu_cau_xem on public.web_yeu_cau for select to authenticated using (public.is_manager() or (public.is_member() and phu_trach = auth.uid()));

-- ---------- 3. Hàm dùng chung ----------
create or replace function public.web_sdt(p text) returns text language sql immutable set search_path = public as $$
  select case when x ~ '^84\d{9}$' then '0' || substr(x, 3) else x end from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') x) s $$;
-- Ô điện thoại của khách có khi ghi hai số, có khi ghi +84
create or replace function public.web_khop_sdt(p text, p_sdt text) returns boolean language sql immutable set search_path = public as $$
  select length(p_sdt) >= 10 and (public.web_sdt(p) = p_sdt or position(p_sdt in regexp_replace(coalesce(p, ''), '\D', '', 'g')) > 0) $$;
-- Số tiền gửi từ biểu mẫu: rỗng thì null, sai dạng thì báo lỗi dễ hiểu
create or replace function public.web_so(p text) returns numeric language plpgsql immutable set search_path = public as $$
begin
  if coalesce(trim(p), '') = '' then return null; end if;
  if trim(p) !~ '^\d{1,12}$' then raise exception 'Số tiền chưa đúng'; end if;
  return trim(p)::numeric;
end $$;
-- Giá một món trên web lúc này, chưa trừ giảm giá; 0 = shop báo giá
create or replace function public.web_gia(s public.web_san_pham) returns numeric language sql stable security definer set search_path = public as $$
  select case s.cach_gia when 'rieng' then s.gia when 'danh_muc' then coalesce((select p.price from products p where p.id = s.product_id and p.active), 0) else 0 end $$;
create or replace function public.web_ton_het(p_product bigint) returns boolean language sql stable security definer set search_path = public as $$
  select p_product is not null
    and coalesce((select sum(m.qty) from stock_moves m where m.product_id = p_product), 0)
      - coalesce((select sum(i.qty) from picking_items i join pickings k on k.id = i.doc_id where i.product_id = p_product and k.type = 'xuat' and k.status = 'san_sang'), 0) <= 0
    and exists (select 1 from products p where p.id = p_product and p.kind <> 'dich_vu') $$;
-- Báo người xử lý trong LeanDMS (chuông, thông báo đẩy). Không ghi tên hay số điện thoại khách vào thông báo
create or replace function public.web_bao(p_model text, p_id bigint, p_ten text, p_nd text, p_phu_trach uuid) returns void
language sql security definer set search_path = public as $$
  insert into notifications (profile_id, model, res_id, res_name, kind, body, topic)
  select id, p_model, p_id, p_ten, 'web', p_nd, case when role = 'quan_ly' then 'don_hang' else 'viec' end
  from profiles where active and (role = 'quan_ly' or id = p_phu_trach) $$;
create or replace function public.web_duoc_lam(p_phu_trach uuid) returns boolean language sql stable security definer set search_path = public as $$
  -- coalesce: đơn chưa giao cho ai thì so sánh ra null, thiếu nó là ai cũng sửa được
  select public.is_manager() or (public.is_member() and coalesce(p_phu_trach = auth.uid(), false)) $$;

-- Muốn mở bán phải đủ thông tin người bán, có món để bán
create or replace function public.web_cau_hinh_chan() returns trigger language plpgsql set search_path = public as $$
declare v jsonb;
begin
  new.updated_at := now();
  if jsonb_typeof(new.phi_vung) <> 'array' or jsonb_typeof(new.lien_he) <> 'object' or jsonb_typeof(new.ngan_hang) <> 'object' then raise exception 'Cài đặt trang web chưa đúng dạng'; end if;
  for v in select * from jsonb_array_elements(new.phi_vung) loop
    if coalesce(v->>'phi', '') !~ '^\d{1,9}$' or not (v->'tinh' = '"*"'::jsonb or jsonb_typeof(v->'tinh') = 'array') then raise exception 'Phí giao theo vùng chưa đúng'; end if;
  end loop;
  if new.che_do <> 'thu' then
    if new.site = 'tpt' then raise exception 'Trường Phú Thành chưa tách sổ riêng, chưa mở bán trên web được'; end if;
    if length(trim(coalesce(new.lien_he->>'ten', ''))) < 3 or public.web_sdt(new.lien_he->>'dien_thoai') !~ '^0\d{9,10}$' or length(trim(coalesce(new.lien_he->>'dia_chi', ''))) < 8 or coalesce(new.lien_he->>'mst', '') !~ '^\d{10}(-?\d{3})?$|^\d{12}$' then
      raise exception 'Điền đủ tên công ty, mã số thuế, điện thoại, địa chỉ rồi mới mở bán';
    end if;
    if not exists (select 1 from web_san_pham where site = new.site and ban and product_id is not null) then raise exception 'Chưa có món nào đang bán'; end if;
  end if;
  return new;
end $$;
drop trigger if exists web_cau_hinh_chan on public.web_cau_hinh;
create trigger web_cau_hinh_chan before insert or update on public.web_cau_hinh for each row execute function public.web_cau_hinh_chan();

-- ---------- 4. Khách ----------
-- Trang web đọc lúc mở: chế độ, liên hệ, phí giao, giá từng món. Không có giá vốn, số tồn, giá đại lý
create or replace function public.web_trang(p_site text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c web_cau_hinh;
begin
  select * into c from web_cau_hinh where site = p_site;
  if not found or c.che_do = 'thu' then return jsonb_build_object('che_do', 'thu'); end if;
  return jsonb_build_object('che_do', c.che_do, 'lien_he', c.lien_he, 'ngan_hang', c.ngan_hang, 'phi_giao', c.phi_giao, 'phi_vung', c.phi_vung, 'mien_phi_tu', c.mien_phi_tu, 'si_toi_thieu', c.si_toi_thieu,
    'giam_het', case when c.giam_het > now() then c.giam_het end,
    'sp', coalesce((select jsonb_object_agg(s.ma, jsonb_strip_nulls(jsonb_build_object('g', nullif(web_gia(s), 0), 'p', case when c.giam_het > now() then nullif(s.giam, 0) end,
        'h', case when c.hien_het_hang and web_ton_het(s.product_id) then true end))) from web_san_pham s where s.site = p_site and s.ban), '{}'::jsonb));
end $$;

create or replace function public.web_dat_don(p_site text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c web_cau_hinh; d web_don; v_sdt text := web_sdt(p->>'sdt'); v_loai text := coalesce(p->>'loai', ''); v_nhan text := coalesce(p->>'nhan', '');
  v_khoa uuid; v_mon jsonb := '[]'; v_tam numeric := 0; v_thieu boolean := false; v_phi numeric; v_ma text; r record; sp web_san_pham; v_gia numeric; v_sl int := 0; i int := 0;
begin
  begin v_khoa := (p->>'khoa')::uuid; exception when others then v_khoa := null; end;
  if v_khoa is null then raise exception 'Thiếu mã gửi đơn'; end if;
  select * into d from web_don where khoa = v_khoa;                -- gửi lại do mạng chậm: trả đúng đơn cũ
  if found then return jsonb_build_object('ma', d.ma, 'ma_tra', d.ma_tra, 'mon', (select jsonb_agg(x - 'product_id') from jsonb_array_elements(d.mon) x), 'tam', d.tam, 'tong', d.tong, 'phi', d.phi, 'thieu_gia', d.thieu_gia); end if;
  select * into c from web_cau_hinh where site = p_site;
  if not found or c.che_do <> 'mo' then raise exception 'Trang đang tạm ngừng nhận đơn'; end if;

  if v_loai not in ('le', 'si') or v_nhan not in ('giao', 'lay') then raise exception 'Đơn chưa đúng dạng'; end if;
  if v_sdt !~ '^0([35789]\d{8}|2\d{8,9})$' then raise exception 'Số điện thoại chưa đúng'; end if;
  -- Khách lẻ chỉ cần số điện thoại: tên và nơi giao người bán hỏi khi gọi
  if v_loai = 'si' then
    if length(trim(coalesce(p->>'cua_hang', ''))) < 2 then raise exception 'Ghi tên cửa hàng'; end if;
    if v_nhan = 'giao' and (trim(coalesce(p->>'tinh', '')) = '' or length(trim(coalesce(p->>'dia_chi', ''))) < 4) then raise exception 'Ghi nơi nhận hàng'; end if;
  end if;
  if coalesce(p->>'thanh_toan', '') not in ('cod', 'ck', 'no') or (p->>'thanh_toan' = 'no' and v_loai <> 'si') then raise exception 'Cách thanh toán chưa đúng'; end if;
  if jsonb_typeof(p->'mon') is distinct from 'array' or jsonb_array_length(p->'mon') not between 1 and 200 then raise exception 'Đơn chưa có món nào'; end if;

  -- Chặn gửi dồn: khoá theo trang để hai đơn cùng lúc không lọt
  perform pg_advisory_xact_lock(hashtext('web_don:' || p_site));
  if (select count(*) from web_don where sdt = v_sdt and created_at > now() - interval '10 minutes') >= 5 then raise exception 'Vừa gửi nhiều đơn. Chờ ít phút rồi gửi tiếp'; end if;
  if (select count(*) from web_don where site = p_site and created_at > now() - interval '10 minutes') >= 100 then raise exception 'Trang đang nhận quá nhiều đơn. Thử lại sau ít phút'; end if;

  for r in select x->>'ma' as ma, sum(case when x->>'n' ~ '^\d{1,3}$' then (x->>'n')::int else 0 end) as n from jsonb_array_elements(p->'mon') x group by 1 order by 1 loop
    select * into sp from web_san_pham where site = p_site and ma = r.ma and ban;
    if not found then raise exception 'Có món không còn bán: %', left(coalesce(r.ma, ''), 20); end if;
    if r.n not between 1 and 999 then raise exception 'Số lượng chưa đúng'; end if;
    if v_loai = 'le' and c.hien_het_hang and web_ton_het(sp.product_id) then raise exception 'Món % vừa hết hàng', sp.ten; end if;
    -- Đại lý luôn chờ báo giá riêng; giá đại lý không bao giờ gửi ra cho người chưa xác nhận
    v_gia := case when v_loai = 'si' then 0 else web_gia(sp) end;
    if v_gia > 0 and sp.giam > 0 and c.giam_het > now() then v_gia := round(v_gia * (100 - sp.giam) / 100, -3); end if;
    if v_gia = 0 then v_thieu := true; end if;
    v_tam := v_tam + v_gia * r.n; v_sl := v_sl + r.n;
    v_mon := v_mon || jsonb_build_object('ma', sp.ma, 'ten', sp.ten, 'n', r.n, 'gia', v_gia, 'product_id', sp.product_id);
  end loop;
  if v_loai = 'si' and v_sl < c.si_toi_thieu then raise exception 'Đơn đại lý từ % cái', c.si_toi_thieu; end if;

  if v_nhan = 'lay' then v_phi := 0;
  elsif v_loai = 'si' then v_phi := null;                          -- phí giao của đại lý nằm trong báo giá
  elsif not v_thieu and c.mien_phi_tu > 0 and v_tam >= c.mien_phi_tu then v_phi := 0;
  elsif trim(coalesce(p->>'tinh', '')) <> '' then
    select (x->>'phi')::numeric into v_phi from jsonb_array_elements(c.phi_vung) with ordinality t(x, stt)
      where x->'tinh' = '"*"'::jsonb or (jsonb_typeof(x->'tinh') = 'array' and exists (select 1 from jsonb_array_elements_text(x->'tinh') k where right(trim(p->>'tinh'), length(k)) = k)) order by stt limit 1;
    v_phi := coalesce(v_phi, c.phi_giao);
  elsif jsonb_array_length(c.phi_vung) = 0 then v_phi := c.phi_giao;
  end if;

  loop
    i := i + 1;
    v_ma := upper(p_site) || '-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'DDMM') || '-' || lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
    exit when not exists (select 1 from web_don where ma = v_ma) or i > 20;
  end loop;
  insert into web_don (site, ma, khoa, loai, ten, sdt, cua_hang, email, nhan, tinh, xa, dia_chi, thanh_toan, hoa_don, ghi_chu, mon, tam, phi, tong, thieu_gia, nhat_ky)
  values (p_site, v_ma, v_khoa, v_loai, left(trim(coalesce(p->>'ten', '')), 80), v_sdt, left(trim(coalesce(p->>'cua_hang', '')), 80), left(trim(coalesce(p->>'email', '')), 120), v_nhan,
    case v_nhan when 'giao' then left(trim(coalesce(p->>'tinh', '')), 60) else '' end, case v_nhan when 'giao' then left(trim(coalesce(p->>'xa', '')), 60) else '' end, case v_nhan when 'giao' then left(trim(coalesce(p->>'dia_chi', '')), 200) else '' end, p->>'thanh_toan',
    case when jsonb_typeof(p->'hoa_don') = 'object' then jsonb_build_object('ten', left(coalesce(p->'hoa_don'->>'ten', ''), 150), 'mst', left(coalesce(p->'hoa_don'->>'mst', ''), 20), 'dc', left(coalesce(p->'hoa_don'->>'dc', ''), 200)) end,
    left(trim(coalesce(p->>'ghi_chu', '')), 600), v_mon, v_tam, v_phi, v_tam + coalesce(v_phi, 0), v_thieu, jsonb_build_array(jsonb_build_array('cho', now())))
  returning * into d;
  perform web_bao('web_don', d.id, d.ma, 'Đơn web mới ' || d.ma || case d.loai when 'si' then ', đại lý chờ báo giá' else ', gọi khách xác nhận' end, null);
  return jsonb_build_object('ma', d.ma, 'ma_tra', d.ma_tra, 'mon', (select jsonb_agg(x - 'product_id') from jsonb_array_elements(d.mon) x), 'tam', d.tam, 'tong', d.tong, 'phi', d.phi, 'thieu_gia', d.thieu_gia);
end $$;

-- Khách tra đơn: đúng cả mã và số điện thoại, chỉ xem, không trả tên và nơi giao. Sai 10 lần trong 15 phút thì số đó tạm không tra được
create or replace function public.web_tra_don(p_site text, p_ma text, p_sdt text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_sdt text := web_sdt(p_sdt); v jsonb;
begin
  if v_sdt !~ '^0\d{9,10}$' then return null; end if;
  perform pg_advisory_xact_lock(hashtext('web_tra:' || v_sdt));
  if (select count(*) from web_tra_sai where sdt = v_sdt and luc > now() - interval '15 minutes') >= 10 then return jsonb_build_object('cho', true); end if;
  select jsonb_build_object('ma', ma, 'loai', loai, 'trang_thai', trang_thai, 'nhat_ky', nhat_ky, 'tam', tam, 'giam', giam, 'phi', phi, 'tong', tong, 'thieu_gia', thieu_gia, 'nhan', nhan, 'thanh_toan', thanh_toan, 'tin_shop', tin_shop, 'van_don', van_don,
    'mon', (select jsonb_agg(x - 'product_id') from jsonb_array_elements(mon) x)) into v
  from web_don where site = p_site and ma = upper(trim(p_ma)) and sdt = v_sdt;
  if v is null then
    delete from web_tra_sai where luc < now() - interval '1 day';
    insert into web_tra_sai (sdt) values (v_sdt);
  end if;
  return v;
end $$;

-- Khách tự huỷ, đồng ý báo giá, xin báo lại: phải có khoá riêng nhận lúc đặt. Đồng ý thì gửi kèm số tiền đang thấy, shop vừa sửa giá thì không tính là đồng ý
create or replace function public.web_khach_doi(p_ma_tra uuid, p_viec text, p_tong numeric default null) returns text
language plpgsql security definer set search_path = public as $$
declare d web_don; v text;
begin
  select * into d from web_don where ma_tra = p_ma_tra for update;
  if not found then raise exception 'Không thấy đơn. Gọi shop để được giúp'; end if;
  if p_viec = 'huy' and d.trang_thai in ('cho', 'bao_gia') then v := 'huy';
  elsif p_viec = 'dong_y' and d.trang_thai = 'bao_gia' then
    if p_tong is distinct from d.tong then raise exception 'Giá vừa được cập nhật. Xem lại tổng tiền rồi bấm đồng ý'; end if;
    v := 'chot';
  elsif p_viec = 'xin_lai' and d.trang_thai = 'bao_gia' then v := 'cho';
  else raise exception 'Đơn này không đổi được nữa. Gọi shop để được giúp'; end if;
  update web_don set trang_thai = v, nhat_ky = nhat_ky || jsonb_build_array(jsonb_build_array(v, now())), updated_at = now() where id = d.id;
  perform web_bao('web_don', d.id, d.ma, 'Đơn web ' || d.ma || case v when 'huy' then ': khách huỷ' when 'chot' then ': đại lý đồng ý giá' else ': đại lý xin báo giá lại' end, d.phu_trach);
  return v;
end $$;

-- Khách ghi thêm tên và nơi giao sau khi đặt bằng số điện thoại
create or replace function public.web_khach_ghi(p_ma_tra uuid, p_ten text, p_dia_chi text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update web_don set ten = left(trim(coalesce(p_ten, '')), 80), dia_chi = case when nhan = 'giao' then left(trim(coalesce(p_dia_chi, '')), 200) else '' end, updated_at = now()
    where ma_tra = p_ma_tra and trang_thai = 'cho';
  if not found then raise exception 'Đơn này không sửa được nữa. Gọi shop để được giúp'; end if;
end $$;

-- Nhờ gọi lại, đăng ký đại lý, bảo hành, báo khi có hàng, câu hỏi
create or replace function public.web_gui_yeu_cau(p_site text, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_khoa uuid; v_sdt text := web_sdt(p->>'sdt'); v_loai text := coalesce(p->>'loai', ''); v_id bigint;
begin
  begin v_khoa := (p->>'khoa')::uuid; exception when others then v_khoa := null; end;
  if v_khoa is null then raise exception 'Thiếu mã gửi'; end if;
  if exists (select 1 from web_yeu_cau where khoa = v_khoa) then return true; end if;
  if not exists (select 1 from web_cau_hinh where site = p_site and che_do in ('mo', 'nghi')) then raise exception 'Trang chưa nhận yêu cầu'; end if;
  if v_loai not in ('goi_lai', 'dai_ly', 'bao_hanh', 'bao_hang', 'hoi') then raise exception 'Yêu cầu chưa đúng dạng'; end if;
  if v_sdt !~ '^0([35789]\d{8}|2\d{8,9})$' then raise exception 'Số điện thoại chưa đúng'; end if;
  perform pg_advisory_xact_lock(hashtext('web_yeu_cau:' || p_site));
  if (select count(*) from web_yeu_cau where sdt = v_sdt and created_at > now() - interval '10 minutes') >= 5 then raise exception 'Vừa gửi nhiều lần. Chờ ít phút rồi gửi tiếp'; end if;
  if (select count(*) from web_yeu_cau where site = p_site and created_at > now() - interval '10 minutes') >= 100 then raise exception 'Trang đang nhận quá nhiều yêu cầu. Thử lại sau ít phút'; end if;
  insert into web_yeu_cau (site, khoa, loai, sdt, ten, noi_dung, ma)
  values (p_site, v_khoa, v_loai, v_sdt, left(trim(coalesce(p->>'ten', '')), 80), left(trim(coalesce(p->>'noi_dung', '')), 600), left(coalesce(p->>'ma', ''), 20)) returning id into v_id;
  perform web_bao('web_yeu_cau', v_id, 'Khách web', case v_loai when 'goi_lai' then 'Khách web nhờ gọi lại' when 'dai_ly' then 'Có cửa hàng xin làm đại lý trên web' when 'bao_hanh' then 'Khách web cần bảo hành' when 'bao_hang' then 'Khách web chờ báo khi có hàng' else 'Khách web gửi câu hỏi' end, null);
  return true;
end $$;

-- ---------- 5. Người bán xử lý đơn web ----------
-- Ghi lúc gọi khách: tên, nơi giao, giá, giảm, phí, vận đơn, ghi chú nội bộ. p chỉ gồm ô muốn đổi. p.gia = {"mkp1013": 1000000}
create or replace function public.web_ghi_don(p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d web_don; v_mon jsonb; v_tam numeric; v_giam numeric; v_phi numeric; v_thieu boolean; v_tien boolean := p ?| array['gia', 'giam', 'phi'];
begin
  select * into d from web_don where id = p_id for update;
  if not found or not web_duoc_lam(d.phu_trach) then raise exception 'Không thấy đơn hoặc bạn chưa được giao đơn này'; end if;
  if p ? 'phu_trach' then
    if not is_manager() then raise exception 'Chỉ Quản lý giao đơn web cho nhân viên'; end if;
    if nullif(p->>'phu_trach', '') is not null and not exists (select 1 from profiles where id = (p->>'phu_trach')::uuid and active) then raise exception 'Nhân viên không hợp lệ hoặc đã bị khoá'; end if;
    update web_don set phu_trach = nullif(p->>'phu_trach', '')::uuid, updated_at = now() where id = p_id;
    if nullif(p->>'phu_trach', '')::uuid is distinct from d.phu_trach and nullif(p->>'phu_trach', '') is not null and (p->>'phu_trach')::uuid <> auth.uid() then
      insert into notifications (profile_id, model, res_id, res_name, kind, body, topic, author_id) values ((p->>'phu_trach')::uuid, 'web_don', d.id, d.ma, 'web', 'Bạn được giao đơn web ' || d.ma, 'viec', auth.uid());
    end if;
  end if;
  update web_don set van_don = case when p ? 'van_don' then left(trim(coalesce(p->>'van_don', '')), 80) else van_don end,
    noi_bo = case when p ? 'noi_bo' then left(trim(coalesce(p->>'noi_bo', '')), 600) else noi_bo end, updated_at = now() where id = p_id;
  if not (v_tien or p ?| array['ten', 'cua_hang', 'nhan', 'tinh', 'xa', 'dia_chi', 'tin']) then return; end if;
  if d.order_id is not null then raise exception 'Đơn này đã thành đơn bán, sửa ở đơn bán'; end if;
  if d.trang_thai not in ('cho', 'bao_gia', 'chot') then raise exception 'Đơn này không sửa được nữa'; end if;
  if p ? 'nhan' and p->>'nhan' not in ('giao', 'lay') then raise exception 'Cách nhận hàng chưa đúng'; end if;
  update web_don set ten = case when p ? 'ten' then left(trim(coalesce(p->>'ten', '')), 80) else ten end, cua_hang = case when p ? 'cua_hang' then left(trim(coalesce(p->>'cua_hang', '')), 80) else cua_hang end,
    nhan = coalesce(p->>'nhan', nhan), tinh = case when p ? 'tinh' then left(trim(coalesce(p->>'tinh', '')), 60) else tinh end, xa = case when p ? 'xa' then left(trim(coalesce(p->>'xa', '')), 60) else xa end,
    dia_chi = case when p ? 'dia_chi' then left(trim(coalesce(p->>'dia_chi', '')), 200) else dia_chi end, tin_shop = case when p ? 'tin' then left(trim(coalesce(p->>'tin', '')), 200) else tin_shop end where id = p_id;
  if v_tien then
    if d.loai = 'si' and d.trang_thai = 'chot' then raise exception 'Đại lý đã đồng ý giá này. Cần đổi giá thì sửa ở đơn bán'; end if;
    select jsonb_agg(x || jsonb_build_object('gia', g)), sum(g * (x->>'n')::int), bool_or(g = 0) into v_mon, v_tam, v_thieu
      from (select x, coalesce(web_so(p->'gia'->>(x->>'ma')), (x->>'gia')::numeric, 0) g from jsonb_array_elements(d.mon) x) t;
    v_giam := case when p ? 'giam' then coalesce(web_so(p->>'giam'), 0) else d.giam end;
    v_phi := case when p ? 'phi' then web_so(p->>'phi') else d.phi end;
    if v_giam > v_tam then raise exception 'Số tiền giảm lớn hơn tiền hàng'; end if;
    update web_don set mon = v_mon, tam = v_tam, giam = v_giam, phi = v_phi, tong = v_tam - v_giam + coalesce(v_phi, 0), thieu_gia = v_thieu where id = p_id;
  end if;
end $$;

-- Gửi báo giá cho khách xem, ghi đại lý đã đồng ý qua điện thoại, huỷ đơn. Chốt đơn lẻ, giao hàng, xong: đi theo đơn bán
create or replace function public.web_doi_don(p_id bigint, p_trang_thai text, p jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare d web_don;
begin
  if p <> '{}'::jsonb then perform web_ghi_don(p_id, p); end if;
  select * into d from web_don where id = p_id for update;
  if not found or not web_duoc_lam(d.phu_trach) then raise exception 'Không thấy đơn hoặc bạn chưa được giao đơn này'; end if;
  if d.order_id is not null then raise exception 'Đơn này đã thành đơn bán, đổi trạng thái ở đơn bán'; end if;
  if not ((d.trang_thai in ('cho', 'bao_gia') and p_trang_thai = 'bao_gia') or (d.trang_thai = 'bao_gia' and p_trang_thai = 'chot') or (d.trang_thai in ('cho', 'bao_gia', 'chot') and p_trang_thai = 'huy')) then raise exception 'Không chuyển được từ bước này'; end if;
  if p_trang_thai = 'bao_gia' then
    if d.thieu_gia then raise exception 'Ghi đủ giá cho mọi món'; end if;
    if d.phi is null then raise exception 'Ghi phí giao, không thu phí thì ghi 0'; end if;
  end if;
  update web_don set trang_thai = p_trang_thai, nhat_ky = nhat_ky || jsonb_build_array(jsonb_build_array(p_trang_thai, now())), updated_at = now() where id = p_id;
end $$;

-- Tạo đơn bán thật từ đơn web: tìm khách theo số điện thoại, chưa có thì thêm khách mới, rồi lưu qua save_doc để mọi chốt chặn của đơn bán vẫn chạy
create or replace function public.web_tao_don_ban(p_id bigint, p_khach bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d web_don; k customers; v_items jsonb; v_thieu text; v_out jsonb; v_oid bigint; v_dc text; v_ten text; v_sp uuid; v_shop text;
begin
  select * into d from web_don where id = p_id for update;
  if not found or not web_duoc_lam(d.phu_trach) then raise exception 'Không thấy đơn hoặc bạn chưa được giao đơn này'; end if;
  if d.order_id is not null then raise exception 'Đơn này đã có đơn bán'; end if;
  if d.site <> 'tk' then raise exception 'Trường Phú Thành chưa tách sổ riêng, chưa tạo đơn bán được'; end if;
  if d.loai = 'si' and d.trang_thai <> 'chot' then raise exception 'Đại lý chưa đồng ý giá'; end if;
  if d.trang_thai not in ('cho', 'bao_gia', 'chot') then raise exception 'Đơn này không tạo đơn bán được nữa'; end if;
  if d.thieu_gia then raise exception 'Ghi đủ giá cho mọi món trước'; end if;
  if d.phi is null then raise exception 'Ghi phí giao, không thu phí thì ghi 0'; end if;
  v_ten := coalesce(nullif(d.cua_hang, ''), nullif(d.ten, ''));
  if v_ten is null then raise exception 'Ghi tên khách trước'; end if;
  if d.nhan = 'giao' and length(d.dia_chi) < 4 then raise exception 'Ghi nơi giao hàng trước'; end if;
  -- Món nối với hàng trong kho: lấy theo cài đặt hiện tại, lỡ lúc đặt chưa nối thì nay nối vẫn dùng được
  select jsonb_agg(jsonb_build_object('product_id', pr.id, 'product_name', pr.name, 'unit', pr.unit, 'qty', (t.x->>'n')::int, 'price', (t.x->>'gia')::numeric, 'discount', 0, 'price_rule', 'Đơn web ' || d.ma) order by t.stt), min(case when pr.id is null then t.x->>'ten' end)
    into v_items, v_thieu
    from jsonb_array_elements(d.mon) with ordinality t(x, stt)
    left join web_san_pham s on s.site = d.site and s.ma = t.x->>'ma'
    left join products pr on pr.id = coalesce(nullif(t.x->>'product_id', '')::bigint, s.product_id);
  if v_thieu is not null then raise exception 'Món "%" chưa nối với hàng trong kho. Quản lý nối ở Bán hàng, Trang web, Hàng trên web', v_thieu; end if;

  v_dc := case when d.nhan = 'lay' then '' else concat_ws(', ', nullif(d.dia_chi, ''), nullif(d.xa, ''), nullif(d.tinh, '')) end;
  v_shop := 'Web Thành Khang';
  if p_khach is not null then
    select * into k from customers where id = p_khach;
    if not found then raise exception 'Không thấy khách đã chọn'; end if;
  else
    select * into k from customers where web_khop_sdt(phone, d.sdt) or web_khop_sdt(contact_phone, d.sdt) or web_khop_sdt(ship_phone, d.sdt) order by id limit 1;
    if not found then
      insert into customers (name, phone, email, address, province, ward, party_type, source, contact_name, contact_phone, salesperson_id, created_by)
      values (v_ten, d.sdt, d.email, v_dc, regexp_replace(regexp_replace(d.tinh, '^(Tỉnh|Thành phố) ', ''), '^Hồ Chí Minh$', 'TP.HCM'), d.xa, case d.loai when 'si' then 'ho_kinh_doanh' else 'ca_nhan' end, v_shop,
        case when d.cua_hang <> '' then d.ten else '' end, case when d.cua_hang <> '' then d.sdt else '' end, coalesce(d.phu_trach, auth.uid()), auth.uid())
      returning * into k;
    end if;
  end if;
  v_sp := case when is_manager() then coalesce(d.phu_trach, k.salesperson_id, auth.uid()) else auth.uid() end;
  if not exists (select 1 from profiles where id = v_sp and active) then v_sp := auth.uid(); end if;
  v_out := save_doc('order', jsonb_build_object('order_date', (now() at time zone 'Asia/Ho_Chi_Minh')::date, 'partner_id', k.id, 'partner_name', k.name, 'phone', d.sdt, 'address', v_dc, 'shipping_fee', d.phi, 'discount', d.giam, 'salesperson_id', v_sp,
    'note', concat_ws('. ', v_shop || ' ' || d.ma, case d.thanh_toan when 'cod' then 'Thu tiền khi giao' when 'ck' then 'Khách chuyển khoản' else 'Khách xin ghi công nợ' end, case when d.nhan = 'lay' then 'Khách tới lấy' end,
      case when d.ten <> '' and d.ten <> k.name then 'Người nhận: ' || d.ten end, case when d.ghi_chu <> '' then 'Khách dặn: ' || d.ghi_chu end)), v_items);
  v_oid := (v_out->>'id')::bigint;
  if d.hoa_don is not null then
    perform save_order_info(v_oid, jsonb_build_object('need', true, 'name', d.hoa_don->>'ten', 'tax_code', d.hoa_don->>'mst', 'address', d.hoa_don->>'dc', 'email', d.email));
  end if;
  update web_don set order_id = v_oid, trang_thai = 'chot', phu_trach = coalesce(phu_trach, v_sp),
    nhat_ky = case when trang_thai = 'chot' then nhat_ky else nhat_ky || jsonb_build_array(jsonb_build_array('chot', now())) end, updated_at = now() where id = p_id;
  return jsonb_build_object('order_id', v_oid, 'code', v_out->>'code', 'customer_id', k.id);
end $$;

-- Đơn bán đổi thì đơn web đổi theo: khách tra đơn thấy đúng hàng, đúng tiền, đúng bước
create or replace function public.web_theo_don_ban() returns trigger language plpgsql security definer set search_path = public as $$
declare d web_don; v text; v_mon jsonb;
begin
  select * into d from web_don where order_id = new.id for update;
  if not found then return null; end if;
  v := case new.status when 'dang_giao' then 'giao' when 'hoan_tat' then 'xong' when 'huy' then 'huy' else 'chot' end;
  select jsonb_agg(jsonb_build_object('ma', coalesce((select s.ma from web_san_pham s where s.site = d.site and s.product_id = i.product_id order by s.ma limit 1), 'khac'), 'ten', i.product_name, 'n', trim_scale(i.qty), 'gia', round(i.amount / i.qty), 'product_id', i.product_id) order by i.line_no)
    into v_mon from order_items i where i.doc_id = new.id;
  update web_don set trang_thai = v, mon = coalesce(v_mon, mon), tam = new.subtotal, giam = new.discount, phi = new.shipping_fee, tong = new.total, thieu_gia = false,
    nhat_ky = case when v = d.trang_thai then nhat_ky else nhat_ky || jsonb_build_array(jsonb_build_array(v, now())) end, updated_at = now() where id = d.id;
  return null;
end $$;
drop trigger if exists web_theo_don_ban on public.orders;
create trigger web_theo_don_ban after update on public.orders for each row execute function public.web_theo_don_ban();

create or replace function public.web_xong_yeu_cau(p_id bigint, p_xong boolean, p_ket_qua text default '', p_phu_trach uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare y web_yeu_cau;
begin
  select * into y from web_yeu_cau where id = p_id for update;
  if not found or not web_duoc_lam(y.phu_trach) then raise exception 'Không thấy yêu cầu hoặc bạn chưa được giao'; end if;
  if p_phu_trach is not null and p_phu_trach is distinct from y.phu_trach then
    if not is_manager() then raise exception 'Chỉ Quản lý giao việc cho nhân viên'; end if;
    if not exists (select 1 from profiles where id = p_phu_trach and active) then raise exception 'Nhân viên không hợp lệ hoặc đã bị khoá'; end if;
    if p_phu_trach <> auth.uid() then
      insert into notifications (profile_id, model, res_id, res_name, kind, body, topic, author_id) values (p_phu_trach, 'web_yeu_cau', y.id, 'Khách web', 'web', 'Bạn được giao gọi lại một khách web', 'viec', auth.uid());
    end if;
  end if;
  update web_yeu_cau set xong = p_xong, ket_qua = left(trim(coalesce(p_ket_qua, '')), 600), phu_trach = coalesce(p_phu_trach, phu_trach),
    xong_boi = case when p_xong then auth.uid() end, xong_luc = case when p_xong then now() end, updated_at = now() where id = p_id;
end $$;

-- ---------- 6. Ai gọi được hàm nào ----------
revoke execute on function public.web_sdt(text), public.web_khop_sdt(text, text), public.web_so(text), public.web_gia(public.web_san_pham), public.web_ton_het(bigint), public.web_bao(text, bigint, text, text, uuid), public.web_duoc_lam(uuid), public.web_cau_hinh_chan(), public.web_theo_don_ban(),
  public.web_trang(text), public.web_dat_don(text, jsonb), public.web_tra_don(text, text, text), public.web_khach_doi(uuid, text, numeric), public.web_khach_ghi(uuid, text, text), public.web_gui_yeu_cau(text, jsonb),
  public.web_ghi_don(bigint, jsonb), public.web_doi_don(bigint, text, jsonb), public.web_tao_don_ban(bigint, bigint), public.web_xong_yeu_cau(bigint, boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.web_trang(text), public.web_dat_don(text, jsonb), public.web_tra_don(text, text, text), public.web_khach_doi(uuid, text, numeric), public.web_khach_ghi(uuid, text, text), public.web_gui_yeu_cau(text, jsonb) to anon, authenticated;
grant execute on function public.web_sdt(text), public.web_ghi_don(bigint, jsonb), public.web_doi_don(bigint, text, jsonb), public.web_tao_don_ban(bigint, bigint), public.web_xong_yeu_cau(bigint, boolean, text, uuid) to authenticated;

-- ---------- 7. Trang Thành Khang: chế độ xem thử, 58 món nối sẵn với hàng trong kho, giá để "shop báo giá" ----------
insert into public.web_cau_hinh (site) values ('tk') on conflict do nothing;
insert into public.web_san_pham (site, ma, ten, product_id)
select 'tk', v.ma, v.ten, (select p.id from public.products p where p.sku = v.sku order by p.id limit 1)
from (values
  ('mkp1013', 'Máy khoan vít pin MKP1013BG2W', 'YMS-MKP1013BG2W'),
  ('mbl1000nw', 'Máy siết ốc pin MBL1000NW', 'YMS-MBL1000NW'),
  ('dx600', 'Laser cân bằng DX600', 'YMS-DX600'),
  ('mcx12pg2', 'Cưa xích pin MCX12PG2', 'YMS-ThanMCX12PG2'),
  ('mcc1400', 'Máy cắt cỏ pin MCC1400', 'YMS-ThanMCC1400'),
  ('x2323r', 'Máy rửa xe áp lực X-2323R', 'X-2323R'),
  ('td100', 'Máy mài điện tay dài TD100G2', 'YMS-TD100G2'),
  ('d380', 'Máy xoa vữa D380', 'YMS-D380'),
  ('m150t', 'Máy khoan pin M150T', 'YMS-ThanM150T'),
  ('16dg2', 'Laser cân bằng 16DG2', 'YMS-16DG2'),
  ('f230ta', 'Máy bơm tăng áp YA-F230TA', 'YA-F230TA'),
  ('cr40a', 'Sạc đôi 21V CR4.0A/2', 'YMS-CR4.0A/2'),
  ('mkp1010', 'Máy khoan vít pin MKP1010G2', 'YMS-ThanMKP1010G2'),
  ('mbt323cn', 'Khoan bê tông pin MBT32-3CN', 'YMS-ThanMBT32-3CN'),
  ('kbt26a01g2', 'Khoan bê tông điện KBT26A01G2', 'YMS-KBT26A01G2'),
  ('dbt0832g2', 'Khoan đục bê tông DBT0832G2', 'YMS-DBT0832G2'),
  ('dbt85ag2', 'Đục phá bê tông DBT85AG2', 'YMS-DBT85AG2'),
  ('mbl10500g2w', 'Máy siết ốc pin MBL10500G2W', 'YMS-MBL10500G2W'),
  ('mbl10330', 'Máy siết ốc pin MBL10330G2W', 'YMS-MBL10330G2W'),
  ('mg31500nw', 'Máy siết ốc pin MG3-1500NW', 'YMS-MG3-1500NW'),
  ('bl330', 'Máy siết ốc pin BL330-OL', 'YMS-ThanBL330-OL'),
  ('mcv10230g2w', 'Máy bắt vít pin MCV10230G2W', 'YMS-MCV10230G2W'),
  ('mcv10330g2', 'Máy bắt vít pin MCV10330G2', 'YMS-ThanMCV10330G2'),
  ('mcv10160g2w', 'Máy bắt vít pin 16V MCV10160G2W', 'YMS-MCV10160G2W'),
  ('gcv16', 'Máy bắt vít pin 16V GCV16-140N', 'YMS-GCV16-140N'),
  ('mvt40nw', 'Máy bắt vít cấp trượt MVT40NW', 'YMS-MVT40NW'),
  ('mmp10101', 'Máy mài pin MMP10101G2W', 'YMS-MMP10101G2W'),
  ('mmp10100', 'Máy mài pin MMP10100G2', 'YMS-ThanMMP10100G2'),
  ('mp1105', 'Máy mài pin MP1105', 'YMS-ThanMP1105'),
  ('yms101', 'Máy mài điện YMS-101', 'YMS-101'),
  ('01100g2', 'Máy mài điện tay ngắn 01100G2', 'YMS-01100G2'),
  ('cg110g2', 'Máy cắt gạch, đá CG110G2', 'YMS-CG110G2'),
  ('1351', 'Máy cắt tường YMS-135-1', 'YMS-135-1'),
  ('mcx1202g2', 'Cưa xích pin MCX1202G2', 'YMS-ThanMCX1202G2'),
  ('mcx08g2', 'Cưa xích pin cầm tay MCX08G2', 'YMS-ThanMCX08G2'),
  ('mcc800g2', 'Máy cắt cỏ pin MCC800G2', 'YMS-ThanMCC800G2'),
  ('mhc001g2', 'Máy hái chè pin MHC001G2', 'YMS-ThanMHC001G2'),
  ('m50kccg2', 'Kéo cắt cành pin M50KCCG2', 'YMS-ThanM50KCCG2'),
  ('mkcc30g2', 'Kéo cắt cành pin MKCC30G2', 'YMS-ThanMKCC30G2'),
  ('12dg2', 'Laser cân bằng 12DG2', 'YMS-12DG2'),
  ('s850', 'Laser cân bằng S850G2', 'YMS-S850G2'),
  ('dx400', 'Laser cân bằng DX400', 'YMS-DX400'),
  ('155g2', 'Laser cân bằng 155G2', 'YMS-155G2'),
  ('303g2', 'Laser cân bằng 303G2', 'YMS-303G2'),
  ('506g2', 'Laser cân bằng 506G2', 'YMS-506G2'),
  ('x2323g', 'Máy rửa xe áp lực X-2323G', 'X-2323G'),
  ('x2233w', 'Máy rửa xe áp lực X-2233W', 'X-2233W'),
  ('x2255w', 'Máy rửa xe chỉnh áp X-2255W', 'X-2255W'),
  ('f430ta', 'Máy bơm tăng áp YA-F430TA', 'YA-F430TA'),
  ('ctn180', 'Máy chà tường CTN180', 'YMS-CTN180'),
  ('mrg130g2', 'Máy hít, rung gạch pin MRG130G2', 'YMS-ThanMRG130G2'),
  ('nks15hp', 'Máy nén khí không dầu NKS1.5HP-12L', 'YMS-NKS1.5HP-12L'),
  ('6002tb', 'Máy thổi bụi điện 6002TBD', 'YMS-6002TBD'),
  ('m09tl', 'Máy thổi bụi pin M09TL', 'YMS-ThanM09TL'),
  ('45ah', 'Pin 4.5Ah hệ M21', 'YMS-4.5AH'),
  ('60ah', 'Pin 6.0Ah hệ M21', 'YMS-6.0A'),
  ('md10', 'Đèn làm việc dùng pin MD10', 'YMS-ThanMD10'),
  ('mq10', 'Quạt dùng pin MQ10', 'YMS-MQ10')
) v(ma, ten, sku)
on conflict (site, ma) do update set product_id = coalesce(web_san_pham.product_id, excluded.product_id);

select public.trial_setup();

-- ---------- Khách chưa đăng nhập chỉ gọi được đúng 6 hàm của web ----------
-- Trước file này khách bị chặn ngay cửa kiểm phiên nên các hàm quyền cao còn mở cho PUBLIC không ai gọi tới. Mở cửa rồi thì phải thu lại.
-- Người đã đăng nhập, leandms_app, service_role giữ nguyên quyền đang có.
do $$ declare r record; ai text; co text[]; begin
  for r in select p.oid, p.oid::regprocedure::text f from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosecdef
             and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
             and p.proname not in ('web_trang', 'web_dat_don', 'web_tra_don', 'web_khach_doi', 'web_khach_ghi', 'web_gui_yeu_cau')
             and has_function_privilege('anon', p.oid, 'execute') loop
    select coalesce(array_agg(x), '{}') into co from unnest(array['authenticated', 'service_role', 'leandms_app']) x
      where exists (select 1 from pg_roles where rolname = x) and has_function_privilege(x, r.oid, 'execute');
    foreach ai in array co loop execute format('grant execute on function %s to %I', r.f, ai); end loop;
    execute format('revoke execute on function %s from public, anon', r.f);
  end loop;
end $$;

commit;
