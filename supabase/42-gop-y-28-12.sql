-- Bản 1.1.82 (GY_1226_742, 743, 773, 774, 784, 789), chạy sau 41 (dùng cột của 39; không cần 37). Chạy lại được.
-- Chỉ thêm cột, thêm bảng, nới danh sách lý do kho. Không sửa, không xoá dòng dữ liệu nào.

-- 1. Giao doanh số tách theo công ty (chỉ tiêu công ty để trống = Thành Khang, đơn cũ đều của Thành Khang)
alter table public.sales_goals add column if not exists don_vi text not null default '';
alter table public.sales_goals drop constraint if exists sales_goals_don_vi_chk;
alter table public.sales_goals add constraint sales_goals_don_vi_chk check (don_vi in ('', 'TK', 'TPT'));

-- 2. Nguồn đơn (TikTok, Shopee, Fanpage, YouTube...). Đơn cũ để trống.
alter table public.orders add column if not exists kenh text not null default '';
alter table public.orders drop constraint if exists orders_kenh_chk;
alter table public.orders add constraint orders_kenh_chk check (kenh in ('', 'truc_tiep', 'zalo', 'fanpage', 'tiktok', 'shopee', 'youtube', 'web', 'khac'));

create or replace function public.dat_nguon_don(p_id bigint, p_kenh text) returns void language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'Không tìm thấy đơn'; end if;
  if not (public.is_manager() or o.created_by = auth.uid() or o.salesperson_id = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  update orders set kenh = coalesce(p_kenh, '') where id = p_id;
end $$;
revoke execute on function public.dat_nguon_don(bigint, text) from public, anon;
grant execute on function public.dat_nguon_don(bigint, text) to authenticated;

-- 3. Thêm lý do nhập, xuất kho
alter table public.pickings drop constraint if exists pickings_reason_check;
alter table public.pickings add constraint pickings_reason_check check (reason in (
  'mua', 'tra_ban', 'nhap_khac', 'ban', 'tra_mua', 'hang_hong', 'qua_tang', 'noi_bo', 'xuat_khac', 'bao_hanh', 'chuyen_kho',
  'nhap_tra_bh', 'nhap_sua', 'nhap_muon', 'nhap_phe_lieu', 'nhap_thua',
  'sua_co_phi', 'sua_khong_phi', 'phe_lieu_bo', 'cho_muon', 'hang_mau', 'mat_mat'));

-- Hàm lưu phiếu kho có danh sách lý do viết cứng: thay đúng hai dòng kiểm tra, giữ nguyên phần còn lại, chủ hàm và quyền
do $$
declare d text; moi text;
begin
  d := pg_get_functiondef('public.save_picking(jsonb,jsonb)'::regprocedure);
  if position('nhap_tra_bh' in d) > 0 then return; end if;
  moi := replace(d, 'v_reason <> ''nhap_khac''', 'v_reason not in (''nhap_khac'',''nhap_tra_bh'',''nhap_sua'',''nhap_muon'',''nhap_phe_lieu'',''nhap_thua'')');
  moi := replace(moi, 'v_reason not in (''hang_hong'',''qua_tang'',''noi_bo'',''xuat_khac'',''bao_hanh'')',
                      'v_reason not in (''hang_hong'',''qua_tang'',''noi_bo'',''xuat_khac'',''bao_hanh'',''sua_co_phi'',''sua_khong_phi'',''phe_lieu_bo'',''cho_muon'',''hang_mau'',''mat_mat'')');
  if position('nhap_tra_bh' in moi) = 0 or position('mat_mat' in moi) = 0 then raise exception 'Hàm save_picking khác bản chờ, dừng lại, chưa đổi gì'; end if;
  -- Đổi nội dung hàm đang thuộc leandms_app (SQL 17): cấp tạm quyền tạo rồi thu ngay
  execute 'grant create on schema public to leandms_app';
  execute moi;
  execute 'revoke create on schema public from leandms_app';
end $$;

-- 4. Kế hoạch hành động: mục tiêu 8 chỉ số theo tuần, tháng, quý, năm
create table if not exists public.ke_hoach_don_bay (
  id bigint generated always as identity primary key,
  ky text not null check (ky in ('tuan', 'thang', 'quy', 'nam')),
  tu_ngay date not null,
  don_vi text not null default '' check (don_vi in ('', 'TK', 'TPT')),
  muc_tieu jsonb not null default '{}' check (jsonb_typeof(muc_tieu) = 'object' and length(muc_tieu::text) <= 2000),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  is_trial boolean not null default false,
  unique (ky, tu_ngay, don_vi, is_trial)
);
alter table public.ke_hoach_don_bay enable row level security;
revoke all on public.ke_hoach_don_bay from public, anon, authenticated;
grant select, insert, update, delete on public.ke_hoach_don_bay to authenticated;
drop policy if exists ke_hoach_don_bay_xem on public.ke_hoach_don_bay;
create policy ke_hoach_don_bay_xem on public.ke_hoach_don_bay for select to authenticated using (public.is_manager());
drop policy if exists ke_hoach_don_bay_ghi on public.ke_hoach_don_bay;
create policy ke_hoach_don_bay_ghi on public.ke_hoach_don_bay for all to authenticated using (public.is_manager()) with check (public.is_manager());

notify pgrst, 'reload schema';
select public.trial_setup();
