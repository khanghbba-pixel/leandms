-- Bản 1.1.84: mục tiêu 8 chỉ số chỉ nhận số (chặn chữ chèn vào trang), chạy sau 43. Chạy lại được. Không sửa, không xoá dòng nào.
alter table public.ke_hoach_don_bay drop constraint if exists ke_hoach_don_bay_chi_so;
alter table public.ke_hoach_don_bay add constraint ke_hoach_don_bay_chi_so check (
  muc_tieu - array['tn','tl','gd','gt','ts','dt','tln','ln'] = '{}'::jsonb
  and coalesce(jsonb_typeof(muc_tieu->'tn'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'tl'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'gd'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'gt'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'ts'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'dt'), 'number') = 'number'
  and coalesce(jsonb_typeof(muc_tieu->'tln'), 'number') = 'number' and coalesce(jsonb_typeof(muc_tieu->'ln'), 'number') = 'number'
);
