-- Bản 1.1.4: Chế độ dùng thử (chạy sau 01..16, chạy lại nhiều lần không sao).
--
-- Cách hoạt động
-- 1. App đang bật dùng thử gửi kèm header x-leandms-trial: 1 trong mọi yêu cầu. public.in_trial() đọc header này.
-- 2. Mọi bảng nghiệp vụ có cột is_trial, trial_by. Trigger a0_trial:
--    - thêm dòng khi đang dùng thử: đánh dấu is_trial = true, trial_by = người tạo;
--    - đang dùng thử mà sửa / xoá dòng thật: chặn, báo lỗi. Một vài cột phụ ngầm đổi (giá vốn bình quân, toạ độ khách,
--      vòng đời khách) thì bỏ qua lặng lẽ để thao tác thử vẫn chạy mà dữ liệu thật không đổi; cột "đã đọc" của thông báo thì cho đổi.
-- 3. Chính sách RLS hạn chế trial_vis: dòng dùng thử chỉ thấy khi đang dùng thử. Tắt dùng thử là ẩn hẳn, không vào báo cáo.
-- 4. Hàm máy chủ (security definer) đổi chủ sang vai trò leandms_app không vượt RLS, nên tồn kho, công nợ, hoa hồng,
--    bot Telegram, Mini App... tự bỏ qua dòng dùng thử, không phải sửa từng hàm.
-- 5. Bảng cài đặt, người dùng, khoá kỳ, liên kết Telegram: đang dùng thử thì không ghi được.
-- 6. public.clear_trial(): xoá dữ liệu dùng thử của mình (Quản lý: của mọi người). Lúc dọn, dòng thật vẫn bị chặn:
--    dòng thật nào trỏ tới dòng thử (khoá ngoại xoá dây chuyền) thì dòng thử đó được giữ lại và báo "còn lại".
--
-- File SQL viết sau file này: tạo bảng hay hàm security definer mới thì cuối file gọi lại  select public.trial_setup();

-- ===== Nhận biết đang dùng thử =====
create or replace function public.in_trial() returns boolean language sql stable set search_path = public as $$
  select coalesce((nullif(current_setting('request.headers', true), '')::json ->> 'x-leandms-trial') = '1', false)
$$;
create or replace function public.trial_see() returns boolean language sql stable set search_path = public as $$
  select public.in_trial() or coalesce(current_setting('app.trial_all', true), '') = 'on'
$$;
grant execute on function public.in_trial(), public.trial_see() to anon, authenticated, service_role;

-- ===== Vai trò chạy hàm máy chủ, không vượt RLS =====
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'leandms_app') then create role leandms_app nologin noinherit; end if;
end $$;
grant leandms_app to current_user;
grant usage on schema public to leandms_app;
-- Supabase không cho postgres cấp lại quyền schema auth: kế thừa vai trò authenticated để hàm gọi được auth.uid() (SQL 23)
grant authenticated to leandms_app with inherit true;
grant all on all tables in schema public to leandms_app;
grant all on all sequences in schema public to leandms_app;
grant execute on all functions in schema public to leandms_app;
alter default privileges in schema public grant all on tables to leandms_app;
alter default privileges in schema public grant all on sequences to leandms_app;
alter default privileges in schema public grant execute on functions to leandms_app;

-- ===== Trigger đánh dấu và chặn =====
-- Tham số: TG_ARGV[0] = '' | 'skip' | 'allow', các tham số sau là tên cột phụ.
--   skip : đang dùng thử, sửa dòng thật mà chỉ đổi các cột này thì bỏ qua (không lỗi, không ghi)
--   allow: đang dùng thử, sửa dòng thật mà chỉ đổi các cột này thì cho ghi
create or replace function public.trial_guard() returns trigger language plpgsql set search_path = public as $$
declare v_mode text := coalesce(tg_argv[0], ''); v_cols text[] := '{}'; i int;
  v_clean boolean := coalesce(current_setting('app.trial_all', true), '') = 'on';
begin
  -- Đang dọn dữ liệu thử (clear_trial): dòng thử thì cho qua; dòng thật vẫn bị chặn như lúc dùng thử,
  -- để khoá ngoại xoá dây chuyền hay trigger phụ không chạm được dữ liệu thật.
  if tg_op = 'INSERT' then
    new.is_trial := v_clean or public.in_trial();
    new.trial_by := case when new.is_trial then auth.uid() end;
    return new;
  end if;
  if v_clean and old.is_trial then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if (public.in_trial() or v_clean) and not old.is_trial then
    if tg_op = 'UPDATE' and v_mode in ('skip', 'allow') then
      for i in 1 .. tg_nargs - 1 loop v_cols := v_cols || tg_argv[i]; end loop;
      if (to_jsonb(new) - v_cols) = (to_jsonb(old) - v_cols) then
        if v_mode = 'skip' then return null; end if;
        return new;
      end if;
    end if;
    raise exception 'Đang ở chế độ dùng thử: không sửa, xoá được dữ liệu thật. Tắt dùng thử để làm trên dữ liệu thật.';
  end if;
  if tg_op = 'UPDATE' then new.is_trial := old.is_trial; new.trial_by := old.trial_by; return new; end if;
  return old;
end $$;

create or replace function public.trial_lock() returns trigger language plpgsql set search_path = public as $$
begin
  if public.in_trial() then
    raise exception 'Đang ở chế độ dùng thử: không đổi được cài đặt, người dùng, khoá sổ, liên kết Telegram.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ===== Gắn vào các bảng, đổi chủ hàm máy chủ =====
create or replace function public.trial_setup() returns text language plpgsql set search_path = public as $$
declare
  v_lock text[] := array['profiles', 'app_settings', 'period_closings', 'tg_config', 'tg_links', 'tg_link_codes'];
  v_skip text[] := array['customer_code_counters', 'tg_inbox', 'tg_updates'];
  r record; nt int := 0; nf int := 0; v_args text;
begin
  for r in select c.relname t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
    execute format('alter table public.%I enable row level security', r.t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = r.t and policyname = 'app_all') then
      execute format('create policy app_all on public.%I for all to leandms_app using (true) with check (true)', r.t);
    end if;
    if r.t = any(v_skip) then continue; end if;
    if r.t = any(v_lock) then
      execute format('drop trigger if exists a0_trial on public.%I', r.t);
      execute format('create trigger a0_trial before insert or update or delete on public.%I for each row execute function public.trial_lock()', r.t);
      continue;
    end if;
    execute format('alter table public.%I add column if not exists is_trial boolean not null default false', r.t);
    execute format('alter table public.%I add column if not exists trial_by uuid', r.t);
    v_args := case r.t
      when 'products' then '''skip'', ''cost'', ''updated_at'''
      when 'customers' then '''skip'', ''lat'', ''lng'', ''lifecycle'', ''lifecycle_manual'', ''lifecycle_at'', ''updated_at'''
      when 'notifications' then '''allow'', ''read'''
      else '' end;
    execute format('drop trigger if exists a0_trial on public.%I', r.t);
    execute format('create trigger a0_trial before insert or update or delete on public.%I for each row execute function public.trial_guard(%s)', r.t, v_args);
    execute format('drop policy if exists trial_vis on public.%I', r.t);
    execute format('create policy trial_vis on public.%I as restrictive for all to public using (not is_trial or (select public.trial_see()))', r.t);
    execute format('create index if not exists %I on public.%I (trial_by) where is_trial', r.t || '_trial_idx', r.t);
    nt := nt + 1;
  end loop;
  -- Hàm máy chủ chạy bằng leandms_app (chịu RLS). Giữ nguyên chủ cũ: hàm đụng vault / auth.users, và hàm cài đặt này.
  -- Đổi chủ hàm đòi chủ mới có quyền CREATE trên schema (lỗi 42501 trên Supabase vì postgres không phải superuser):
  -- cấp tạm trong lúc đổi chủ rồi thu lại ngay, để leandms_app không tự tạo được đối tượng mới.
  execute 'grant create on schema public to leandms_app';
  for r in select p.oid::regprocedure f from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proowner <> 'leandms_app'::regrole
             and p.proname not in ('handle_new_user', 'tg_vault_cron_secret', 'trial_setup')
             and p.prosrc not ilike '%vault.%' and p.prosrc not ilike '%auth.users%' loop
    execute format('alter function %s owner to leandms_app', r.f);
    nf := nf + 1;
  end loop;
  execute 'revoke create on schema public from leandms_app';
  return format('%s bảng có đánh dấu dùng thử, %s hàm đổi chủ', nt, nf);
end $$;
revoke execute on function public.trial_setup() from public, anon, authenticated;

-- ===== Xoá dữ liệu dùng thử =====
-- Chứng từ đã xuất / nhập kho không xoá được (01-tao-bang.sql); khi dọn dữ liệu dùng thử thì cho xoá.
create or replace function public.before_doc_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.trial_all', true), '') = 'on' and old.is_trial then return old; end if;
  if (tg_table_name = 'orders' and old.status in ('dang_giao','hoan_tat')) or (tg_table_name = 'purchases' and old.status = 'da_nhan') then
    raise exception 'Chứng từ đã xuất/nhập kho, hãy Huỷ trước rồi mới xoá';
  end if;
  update pickings set status = 'huy' where src_type = case tg_table_name when 'orders' then 'order' else 'purchase' end and src_id = old.id and status = 'san_sang';
  return old;
end $$;

create or replace function public.trial_stats() returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_me bigint := 0; v_all bigint := 0; a bigint; m bigint;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  perform set_config('app.trial_all', 'on', true);
  for r in select c.relname t from pg_class c join pg_attribute x on x.attrelid = c.oid and x.attname = 'is_trial' and not x.attisdropped
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('select count(*), count(*) filter (where trial_by = auth.uid()) from public.%I where is_trial', r.t) into a, m;
    v_all := v_all + a; v_me := v_me + m;
  end loop;
  perform set_config('app.trial_all', 'off', true);
  return jsonb_build_object('mine', v_me, 'all', v_all);
end $$;

create or replace function public.clear_trial(p_all boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_all boolean := coalesce(p_all, false); v_n bigint := 0; v_k bigint; v_rc bigint; v_pass int := 0; v_left bigint := 0; v_err text := '';
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if v_all and not public.is_manager() then raise exception 'Chỉ Quản lý xoá được dữ liệu dùng thử của mọi người'; end if;
  perform set_config('app.trial_all', 'on', true);
  perform set_config('app.bypass', 'on', true);
  -- Xoá nhiều lượt: bảng con trước, bảng cha lượt sau (khoá ngoại)
  loop
    v_pass := v_pass + 1; v_k := 0;
    for r in select c.relname t from pg_class c join pg_attribute x on x.attrelid = c.oid and x.attname = 'is_trial' and not x.attisdropped
             where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
      begin
        execute format('delete from public.%I where is_trial and ($1 or trial_by = auth.uid())', r.t) using v_all;
        get diagnostics v_rc = row_count; v_k := v_k + v_rc;
      exception when others then v_err := r.t || ': ' || sqlerrm;
      end;
    end loop;
    v_n := v_n + v_k;
    exit when v_k = 0 or v_pass >= 15;
  end loop;
  for r in select c.relname t from pg_class c join pg_attribute x on x.attrelid = c.oid and x.attname = 'is_trial' and not x.attisdropped
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('select count(*) from public.%I where is_trial and ($1 or trial_by = auth.uid())', r.t) into v_rc using v_all;
    v_left := v_left + v_rc;
  end loop;
  perform set_config('app.bypass', 'off', true);
  perform set_config('app.trial_all', 'off', true);
  return jsonb_build_object('deleted', v_n, 'left', v_left, 'error', case when v_left > 0 then v_err else '' end);
end $$;

do $$ declare f text; begin
  foreach f in array array['public.trial_stats()', 'public.clear_trial(boolean)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

select public.trial_setup();
