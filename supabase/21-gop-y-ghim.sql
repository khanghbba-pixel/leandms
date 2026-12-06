-- Bản 1.1.20 (soạn từ 1.1.16): module Góp ý. Ghim góp ý thẳng lên màn hình (như bình luận trên Claude artifact), đính kèm ảnh, tệp; duyệt, từ chối, đã làm;
-- trợ lý trong app nhắn lại cho đúng người góp ý. Chạy sau 01..20, chạy lại nhiều lần không sao. Không xoá dữ liệu.
--
-- 1. Bảng feedback (có từ 01-tao-bang.sql, chưa dùng) thêm cột:
--    node (đã có) = đường dẫn màn hình; anchor = vị trí ghim; files = tệp đính kèm [{path, name, type, size, at}];
--    module, kind (loại chỉnh sửa), done_detail = mô tả theo khung {screen, before, want, change, reason} để đọc hiểu khi tệp đã xoá;
--    author_name (giữ tên người góp ý), status_at, status_by (ai đổi trạng thái lúc nào), seen_at (người góp ý đọc tin trợ lý lúc nào), log (nhật ký).
-- 2. Trạng thái: moi = Chưa duyệt, duyet = Đã duyệt (chưa làm), tu_choi = Không duyệt, da_lam = Đã làm. Giá trị cũ ghi_nhan, da_xu_ly đổi sang duyet, da_lam.
-- 3. Quyền: Quản lý xem tất cả; nhân viên chỉ xem góp ý của mình (cả trả lời, tệp). Chỉ Quản lý duyệt, từ chối, ghi kết quả.
-- 4. Bảng feedback_replies: trao đổi trong từng góp ý.
-- 6. Bản 1.1.20: hành trình gọn còn Yêu cầu (moi) -> Đã thực hiện (da_lam) hoặc Không duyệt (tu_choi); app không còn dùng 'duyet' (vẫn nhận để không vỡ dữ liệu cũ).
--    Mã góp ý code = GY-MMYY-STT như nhóm Telegram: máy chủ tự cấp, góp ý trong app đánh số từ 501 mỗi tháng (dưới 501 dành cho mã cấp từ Telegram).
--    Góp ý đã thực hiện hoặc không duyệt thì khoá nội dung, vị trí: không ai sửa, muốn nói thêm thì gửi góp ý mới.
--    Nạp góp ý cũ (Telegram, Zalo) chạy từ SQL Editor (không có người đăng nhập): giữ nguyên mã, người gửi, trạng thái, nhật ký trong câu insert.
-- 5. Kho tệp riêng tư "gop-y" (mọi loại tệp, tối đa 10 MB/tệp). Tệp giữ tối đa 7 ngày: Quản lý xoá ngay khi xử lý xong, hoặc app tự dọn khi quá hạn.

alter table public.feedback add column if not exists anchor jsonb not null default '{}'::jsonb;
alter table public.feedback add column if not exists files jsonb not null default '[]'::jsonb;
alter table public.feedback add column if not exists files_purged_at timestamptz;
alter table public.feedback add column if not exists app_version text not null default '';
alter table public.feedback add column if not exists device text not null default '';
alter table public.feedback add column if not exists author_name text not null default '';
alter table public.feedback add column if not exists module text not null default '';
alter table public.feedback add column if not exists kind text not null default '';
alter table public.feedback add column if not exists done_detail jsonb not null default '{}'::jsonb;
alter table public.feedback add column if not exists done_version text not null default '';
alter table public.feedback add column if not exists status_at timestamptz not null default now();
alter table public.feedback add column if not exists status_by uuid references public.profiles(id) on delete set null;
alter table public.feedback add column if not exists seen_at timestamptz;
alter table public.feedback add column if not exists log jsonb not null default '[]'::jsonb;
alter table public.feedback add column if not exists code text not null default '';
create unique index if not exists feedback_code_uidx on public.feedback (code) where code <> '';
create index if not exists feedback_node_idx on public.feedback (node);
create index if not exists feedback_owner_idx on public.feedback (created_by, status);

alter table public.feedback drop constraint if exists feedback_status_check;
update public.feedback set status = case status when 'ghi_nhan' then 'duyet' when 'da_xu_ly' then 'da_lam' else status end where status in ('ghi_nhan', 'da_xu_ly');
alter table public.feedback add constraint feedback_status_check check (status in ('moi', 'duyet', 'tu_choi', 'da_lam'));

-- Máy chủ tự điền người gửi và nhật ký; chỉ Quản lý ghi phần xử lý
create or replace function public.feedback_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  v_pre text; v_n int;
begin
  -- Tệp đính kèm chỉ nhận đúng dạng app tạo: {path: "<uid người tải>/<tên an toàn>", size: số, ...}, không có url (chặn chèn link lạ, XSS)
  new.files := coalesce(new.files, '[]'::jsonb);
  if jsonb_typeof(new.files) <> 'array' then raise exception 'Tệp đính kèm không hợp lệ'; end if;
  if tg_op = 'INSERT' or new.files is distinct from old.files then
    if exists (select 1 from jsonb_array_elements(new.files) e
               where (tg_op = 'INSERT' or not coalesce(old.files, '[]'::jsonb) @> jsonb_build_array(e))
                 and (jsonb_typeof(e) <> 'object' or e ? 'url' or jsonb_typeof(e->'size') is distinct from 'number'
                      or coalesce(e->>'path', '') !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
                      or not starts_with(e->>'path', coalesce(auth.uid(), new.created_by)::text || '/'))) then
      raise exception 'Tệp đính kèm không hợp lệ';
    end if;
  end if;
  if tg_op = 'INSERT' then
    -- Mã GY-MMYY-STT: tự cấp khi chưa có. Khoá lại để hai người gửi cùng lúc không trùng số.
    if auth.uid() is not null or coalesce(new.code, '') = '' then
      perform pg_advisory_xact_lock(hashtext('leandms_feedback_code'));
      v_pre := 'GY-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'MMYY') || '-';
      select coalesce(max(substr(code, length(v_pre) + 1)::int), 0) into v_n from public.feedback
        where code like v_pre || '%' and substr(code, length(v_pre) + 1) ~ '^[0-9]{1,6}$';
      new.code := v_pre || lpad((greatest(v_n, 500) + 1)::text, 3, '0');
    end if;
    -- Nạp góp ý cũ từ SQL Editor: không có người đăng nhập, giữ nguyên các cột trong câu insert
    if auth.uid() is null and new.created_by is not null then
      new.author_name := coalesce(nullif(new.author_name, ''), (select full_name from public.profiles where id = new.created_by), '');
      new.status_at := coalesce(new.status_at, now()); new.status_by := coalesce(new.status_by, new.created_by);
      if jsonb_array_length(coalesce(new.log, '[]'::jsonb)) = 0 then
        new.log := jsonb_build_array(jsonb_build_object('at', new.created_at, 'by', new.created_by, 'name', new.author_name, 'ev', 'tao'));
      end if;
      return new;
    end if;
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.author_name := coalesce((select full_name from public.profiles where id = new.created_by), '');
    new.status := 'moi'; new.kind := ''; new.done_detail := '{}'::jsonb; new.done_version := '';
    new.status_at := now(); new.status_by := new.created_by; new.seen_at := now(); new.files_purged_at := null;
    new.log := jsonb_build_array(jsonb_build_object('at', now(), 'by', new.created_by, 'name', new.author_name, 'ev', 'tao'));
    return new;
  end if;
  if not public.is_manager() then
    new.kind := old.kind; new.done_detail := old.done_detail; new.done_version := old.done_version;
    new.status_at := old.status_at; new.status_by := old.status_by;
    if auth.uid() is distinct from old.created_by then new.seen_at := old.seen_at; end if;   -- chỉ người góp ý đánh dấu đã đọc
  end if;
  new.created_by := old.created_by; new.author_name := old.author_name; new.log := old.log; new.created_at := old.created_at; new.code := old.code;
  -- Đã thực hiện hoặc không duyệt: khoá nội dung và vị trí ghim, kể cả với Quản lý
  if old.status in ('da_lam', 'tu_choi') then
    new.body := old.body; new.title := old.title; new.anchor := old.anchor; new.node := old.node;
  end if;
  if new.status is distinct from old.status then
    new.status_at := now(); new.status_by := auth.uid(); new.seen_at := null;   -- trợ lý nhắn lại cho người góp ý
    new.log := old.log || jsonb_build_object('at', now(), 'by', auth.uid(), 'name', v_name, 'ev', 'trang_thai', 'from', old.status, 'to', new.status);
  end if;
  if jsonb_array_length(new.files) < jsonb_array_length(old.files) then
    new.files_purged_at := case when jsonb_array_length(new.files) = 0 then now() else old.files_purged_at end;
    new.log := new.log || jsonb_build_object('at', now(), 'by', auth.uid(), 'name', v_name, 'ev', 'xoa_tep', 'n', jsonb_array_length(old.files) - jsonb_array_length(new.files));
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists feedback_guard on public.feedback;
create trigger feedback_guard before insert or update on public.feedback for each row execute function public.feedback_guard();

drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated using (public.is_manager() or (public.is_member() and created_by = auth.uid()));
drop policy if exists feedback_insert on public.feedback;
create policy feedback_insert on public.feedback for insert to authenticated with check (public.is_member());
drop policy if exists feedback_update on public.feedback;
create policy feedback_update on public.feedback for update to authenticated
  using (public.is_manager() or (created_by = auth.uid() and status = 'moi'))
  with check (public.is_manager() or (created_by = auth.uid() and status = 'moi'));
drop policy if exists feedback_delete on public.feedback;
create policy feedback_delete on public.feedback for delete to authenticated using (public.is_manager() or (created_by = auth.uid() and status = 'moi'));

-- Người góp ý đã đọc tin trợ lý: chỉ đánh dấu góp ý của chính mình
create or replace function public.feedback_seen(p_ids bigint[]) returns int language sql security definer set search_path = public as $$
  with u as (update public.feedback set seen_at = now() where id = any(p_ids) and created_by = auth.uid() returning 1) select count(*)::int from u;
$$;
revoke all on function public.feedback_seen(bigint[]) from public, anon;
grant execute on function public.feedback_seen(bigint[]) to authenticated;

create table if not exists public.feedback_replies (
  id bigint generated always as identity primary key,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists feedback_replies_fb_idx on public.feedback_replies (feedback_id);
alter table public.feedback_replies enable row level security;
-- Thấy, viết trả lời khi thấy được góp ý đó (Quản lý: mọi góp ý; nhân viên: góp ý của mình)
drop policy if exists feedback_replies_select on public.feedback_replies;
create policy feedback_replies_select on public.feedback_replies for select to authenticated using (exists (select 1 from public.feedback f where f.id = feedback_id));
drop policy if exists feedback_replies_insert on public.feedback_replies;
create policy feedback_replies_insert on public.feedback_replies for insert to authenticated
  with check (public.is_member() and created_by = auth.uid() and exists (select 1 from public.feedback f where f.id = feedback_id));
drop policy if exists feedback_replies_delete on public.feedback_replies;
create policy feedback_replies_delete on public.feedback_replies for delete to authenticated using (public.is_manager() or created_by = auth.uid());
grant select, insert, delete on public.feedback_replies to authenticated;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('gop-y', 'gop-y', false, 10485760, null)
    on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = null;
    execute 'drop policy if exists gopy_select on storage.objects';
    execute $p$create policy gopy_select on storage.objects for select to authenticated using (bucket_id = 'gop-y' and (public.is_manager() or (public.is_member() and split_part(name, '/', 1) = auth.uid()::text)))$p$;
    execute 'drop policy if exists gopy_insert on storage.objects';
    execute $p$create policy gopy_insert on storage.objects for insert to authenticated with check (bucket_id = 'gop-y' and public.is_member() and split_part(name, '/', 1) = auth.uid()::text)$p$;
    execute 'drop policy if exists gopy_delete on storage.objects';
    execute $p$create policy gopy_delete on storage.objects for delete to authenticated using (bucket_id = 'gop-y' and (public.is_manager() or split_part(name, '/', 1) = auth.uid()::text))$p$;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: file SQL mới đổi bảng hoặc hàm security definer thì gọi lại ở cuối.
-- File này chạy được cả khi chưa chạy file 17 (chế độ dùng thử): chưa có hàm thì bỏ qua, chạy 17 sau sẽ tự gắn.
do $$ begin
  if to_regprocedure('public.trial_setup()') is not null then perform public.trial_setup(); end if;
end $$;
