-- Bản 1.1.34, kho lưu trữ riêng tư cho tệp đính kèm trong Trao đổi (chatter), chạy sau 25-gop-y-trang-thai.sql
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('chatter', 'chatter', false, 10485760, null)
    on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = null;
    execute 'drop policy if exists chatter_select on storage.objects';
    execute $p$create policy chatter_select on storage.objects for select to authenticated using (bucket_id = 'chatter' and public.is_member())$p$;
    execute 'drop policy if exists chatter_insert on storage.objects';
    execute $p$create policy chatter_insert on storage.objects for insert to authenticated with check (bucket_id = 'chatter' and public.is_member() and split_part(name, '/', 1) = auth.uid()::text)$p$;
    execute 'drop policy if exists chatter_delete on storage.objects';
    execute $p$create policy chatter_delete on storage.objects for delete to authenticated using (bucket_id = 'chatter' and (public.is_manager() or split_part(name, '/', 1) = auth.uid()::text))$p$;
  end if;
end $$;

do $$ begin
  if to_regprocedure('public.trial_setup()') is not null then perform public.trial_setup(); end if;
end $$;
