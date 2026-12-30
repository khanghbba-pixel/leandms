-- Bản 1.1.100 (GY_1226_1043): lịch sử điều chỉnh Kế hoạch hành động; cho phép lưu mục tiêu riêng từng nhân viên (khoá nv).
-- Chạy sau 46, chạy lại được. Không sửa, không xoá dòng nào đang có.
alter table public.ke_hoach_don_bay add column if not exists lich_su jsonb not null default '[]';

create or replace function public.ke_hoach_ghi_lich_su() returns trigger language plpgsql set search_path = public as $$
begin
  -- người sửa, giờ sửa, lịch sử do máy chủ ghi ở mọi nhánh, không nhận từ máy người dùng
  if tg_op = 'INSERT' then
    new.lich_su := '[]'::jsonb;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  elsif (new.ky, new.tu_ngay, new.don_vi) is distinct from (old.ky, old.tu_ngay, old.don_vi) then
    raise exception 'Không đổi được kỳ hoặc công ty của kế hoạch đã lập, hãy lập kế hoạch cho kỳ đó';
  elsif new.muc_tieu is distinct from old.muc_tieu or new.viec is distinct from old.viec then
    new.lich_su := (select coalesce(jsonb_agg(x.e order by x.n), '[]'::jsonb) from (
      select t.e, t.n from jsonb_array_elements(old.lich_su || jsonb_build_array(jsonb_build_object(
        'luc', old.updated_at, 'boi', old.updated_by, 'muc_tieu', old.muc_tieu, 'viec', old.viec))) with ordinality as t(e, n)
      order by t.n desc limit 20) x);
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  else
    new.lich_su := old.lich_su;
    new.updated_at := old.updated_at;
    -- chỉ để trống được khi người đó đã bị xoá (khoá ngoại tự đặt trống)
    if new.updated_by is not null or exists (select 1 from public.profiles where id = old.updated_by) then
      new.updated_by := old.updated_by;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.ke_hoach_ghi_lich_su() from public, anon, authenticated;
drop trigger if exists ke_hoach_lich_su on public.ke_hoach_don_bay;
create trigger ke_hoach_lich_su before insert or update on public.ke_hoach_don_bay for each row execute function public.ke_hoach_ghi_lich_su();

-- Kế hoạch thật không xoá được (xoá rồi lập lại là mất lịch sử). Chỉ dọn được dòng dùng thử.
drop policy if exists ke_hoach_don_bay_khong_xoa on public.ke_hoach_don_bay;
create policy ke_hoach_don_bay_khong_xoa on public.ke_hoach_don_bay as restrictive for delete to authenticated using (is_trial);

alter table public.ke_hoach_don_bay drop constraint if exists ke_hoach_don_bay_chi_so;
alter table public.ke_hoach_don_bay add constraint ke_hoach_don_bay_chi_so check (
  muc_tieu - array['tn','tl','gd','gt','ts','dt','tln','ln','nv'] = '{}'::jsonb
  and coalesce(jsonb_typeof(muc_tieu->'tn'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'tl'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'gd'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'gt'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'ts'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'dt'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'tln'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'ln'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'nv'), 'object') = 'object'
  and not jsonb_path_exists(muc_tieu, '$.nv.*.* ? (@.type() != "number")')
);
notify pgrst, 'reload schema';
