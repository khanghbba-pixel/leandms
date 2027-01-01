-- Bản 1.1.151 (GY_0127_522), chạy sau file 54. Chạy lại được. Không sửa dữ liệu đang có.
-- Mỗi sales điền thời vụ của chính mình: app_settings, key 'thoi_vu:<mã người>', giá trị là 12 số phần trăm hoặc [] khi bỏ. Cả đội đọc được, không ai sửa phần của người khác.
create or replace function public.thoi_vu_hop_le(p jsonb) returns boolean language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) = 0 then true when jsonb_array_length(p) <> 12 then false
    else not exists (select 1 from jsonb_array_elements(p) e where case when jsonb_typeof(e) = 'number' then (e #>> '{}')::numeric not between 0 and 500 else true end) end $$;
revoke execute on function public.thoi_vu_hop_le(jsonb) from public, anon;
grant execute on function public.thoi_vu_hop_le(jsonb) to authenticated;
do $$ declare
  cua text := $c$key = 'thoi_vu:' || (select auth.uid())::text and (select public.is_member())$c$;
  khac text := $c$current_user = 'leandms_app' or (key = 'thoi_vu' and (select public.duoc_giao_cty())) or (key <> 'thoi_vu' and key not like 'thoi\_vu:%') or key = 'thoi_vu:' || (select auth.uid())::text$c$;
begin
  drop policy if exists app_settings_thoi_vu_them on public.app_settings; drop policy if exists app_settings_thoi_vu_sua on public.app_settings;
  execute format('create policy app_settings_thoi_vu_them on public.app_settings for insert to authenticated with check (%s and public.thoi_vu_hop_le(value))', cua);
  execute format('create policy app_settings_thoi_vu_sua on public.app_settings for update to authenticated using (%s) with check (%s and public.thoi_vu_hop_le(value))', cua, cua);
  -- Siết thêm: Quản lý ghi được mọi cài đặt, trừ thời vụ riêng của người khác; mức chung 'thoi_vu' chỉ người trong giao_cty
  drop policy if exists app_settings_thoi_vu_khoa_them on public.app_settings; drop policy if exists app_settings_thoi_vu_khoa_sua on public.app_settings; drop policy if exists app_settings_thoi_vu_khoa_xoa on public.app_settings;
  execute format('create policy app_settings_thoi_vu_khoa_them on public.app_settings as restrictive for insert to authenticated with check (%s)', khac);
  execute format('create policy app_settings_thoi_vu_khoa_sua on public.app_settings as restrictive for update to authenticated using (%s) with check (%s)', khac, khac);
  execute format('create policy app_settings_thoi_vu_khoa_xoa on public.app_settings as restrictive for delete to authenticated using (%s)', khac);
end $$;
insert into public.app_settings (key, value) values ('thoi_vu_tu_dien', 'true'::jsonb) on conflict (key) do update set value = excluded.value;
select public.trial_setup();
