-- Bản 1.1.75 (GY_1226_728): tiện ích Mục tiêu & công việc cá nhân, theo bảng tính anh Hai gửi. Bảng mới, không đụng dữ liệu cũ. Chạy lại được, không cần file 37, 38, 39.
-- Mỗi người ghi việc của mình; Quản lý xem được cả đội nhưng không sửa việc của người khác.
create table if not exists public.muc_tieu_viec (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  ma text not null default '',                                  -- CV-001, đánh số riêng từng người
  noi_dung text not null check (length(btrim(noi_dung)) between 1 and 300),
  don_vi text not null default '' check (length(don_vi) <= 60),
  phoi_hop text not null default '' check (length(phoi_hop) <= 60),
  dau_moi text not null default '' check (length(dau_moi) <= 60),
  nhom text not null default '' check (length(nhom) <= 60),
  deadline date, bat_dau date,
  gio_du_kien numeric(7,1) check (gio_du_kien >= 0),
  uu_tien text not null default '' check (uu_tien in ('', 'lam_ngay', 'lap_kh', 'uy_quyen', 'cat_giam')),
  trang_thai text not null default 'chua' check (trang_thai in ('chua', 'dang', 'phoi_hop', 'danh_gia', 'xong', 'dung', 'huy')),
  muc_dich text not null default '' check (length(muc_dich) <= 4000),
  muc_tieu text not null default '' check (length(muc_tieu) <= 4000),
  cach_lam text not null default '' check (length(cach_lam) <= 4000),
  nguon_luc text not null default '' check (length(nguon_luc) <= 4000),
  nhom_vuong text not null default '' check (length(nhom_vuong) <= 60),
  vuong_mac text not null default '' check (length(vuong_mac) <= 4000),
  ket_qua text not null default '' check (length(ket_qua) <= 4000),
  dat_muc_dich text not null default '' check (dat_muc_dich in ('', 'dat', 'mot_phan', 'chua_dat')),
  bai_hoc text not null default '' check (length(bai_hoc) <= 4000),
  buoc jsonb not null default '[]' check (jsonb_typeof(buoc) = 'array' and jsonb_array_length(buoc) <= 50 and length(buoc::text) <= 60000),   -- các bước: {viec, dieu_kien, han, tt, dat, phoi_hop, dau_moi, nguon_luc, ket_qua}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, ma)
);
create index if not exists muc_tieu_viec_nguoi_idx on public.muc_tieu_viec (user_id, deadline);

-- Người ghi, mã, giờ sửa do máy chủ đặt
create or replace function public.muc_tieu_buoc_ok(b jsonb) returns boolean language plpgsql immutable set search_path = public as $$
declare e jsonb; k text; v jsonb;
begin
  if jsonb_typeof(b) is distinct from 'array' then return false; end if;
  for e in select * from jsonb_array_elements(b) loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    for k, v in select * from jsonb_each(e) loop
      if k <> all (array['viec', 'dieu_kien', 'han', 'tt', 'dat', 'phoi_hop', 'dau_moi', 'nguon_luc', 'ket_qua']) or jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 1000 then return false; end if;
    end loop;
    if coalesce(e->>'han', '') !~ '^(\d{4}-\d{2}-\d{2})?$' or coalesce(e->>'tt', 'chua') not in ('chua', 'dang', 'phoi_hop', 'xong') or coalesce(e->>'dat', '') not in ('', 'dat', 'chua_dat') then return false; end if;
  end loop;
  return true;
end $$;
revoke execute on function public.muc_tieu_buoc_ok(jsonb) from public, anon;
grant execute on function public.muc_tieu_buoc_ok(jsonb) to authenticated;
create or replace function public.muc_tieu_viec_chuan() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    perform pg_advisory_xact_lock(hashtext('muc_tieu_viec'), hashtext(new.user_id::text));
    select 'CV-' || lpad((coalesce(max(substring(ma from '^CV-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.ma from muc_tieu_viec where user_id = new.user_id;
    new.created_at := now();
  else
    new.user_id := old.user_id; new.ma := old.ma; new.created_at := old.created_at;
  end if;
  if not public.muc_tieu_buoc_ok(new.buoc) then raise exception 'Các bước không đúng định dạng' using errcode = '22023'; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.muc_tieu_viec_chuan() from public, anon, authenticated;
drop trigger if exists muc_tieu_viec_chuan on public.muc_tieu_viec;
create trigger muc_tieu_viec_chuan before insert or update on public.muc_tieu_viec for each row execute function public.muc_tieu_viec_chuan();

alter table public.muc_tieu_viec enable row level security;
revoke all on public.muc_tieu_viec from public, anon, authenticated;
grant select, insert, update, delete on public.muc_tieu_viec to authenticated;
drop policy if exists muc_tieu_viec_xem on public.muc_tieu_viec;
create policy muc_tieu_viec_xem on public.muc_tieu_viec for select to authenticated using (public.is_manager() or (public.is_member() and user_id = auth.uid()));
drop policy if exists muc_tieu_viec_them on public.muc_tieu_viec;
create policy muc_tieu_viec_them on public.muc_tieu_viec for insert to authenticated with check (public.is_member() and user_id = auth.uid());
drop policy if exists muc_tieu_viec_sua on public.muc_tieu_viec;
create policy muc_tieu_viec_sua on public.muc_tieu_viec for update to authenticated using (public.is_member() and user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists muc_tieu_viec_xoa on public.muc_tieu_viec;
create policy muc_tieu_viec_xoa on public.muc_tieu_viec for delete to authenticated using (public.is_member() and user_id = auth.uid());
notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: file SQL đổi bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
