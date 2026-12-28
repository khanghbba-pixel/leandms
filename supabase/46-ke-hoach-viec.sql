-- Bản 1.1.86 (GY_1226_837): ô "Việc sẽ làm" của Kế hoạch hành động. Chạy sau 45, chạy lại được. Không sửa, không xoá dòng nào.
alter table public.ke_hoach_don_bay add column if not exists viec jsonb not null default '{}';
alter table public.ke_hoach_don_bay drop constraint if exists ke_hoach_don_bay_viec;
alter table public.ke_hoach_don_bay add constraint ke_hoach_don_bay_viec check (jsonb_typeof(viec) = 'object' and length(viec::text) <= 4000);
notify pgrst, 'reload schema';
