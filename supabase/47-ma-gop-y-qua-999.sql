-- 1.1.94: góp ý thứ 1000 trong tháng bị cắt mã còn "100" (lpad cắt bớt chữ số), từ đó không gửi được góp ý mới. Chạy sau 45, chạy lại được.
-- Định nghĩa hàm lấy từ bản thật ngày 29/12, chỉ đổi dòng cấp mã.
begin;
CREATE OR REPLACE FUNCTION public.feedback_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      v_n := greatest(v_n, 500) + 1;
      new.code := v_pre || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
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
end $function$;

-- Đổi mã phiếu đã bị cắt (trigger giữ nguyên mã khi sửa nên phải tắt tạm)
alter table public.feedback disable trigger feedback_guard;
update public.feedback f set code = 'GY-1226-1000'
 where f.code = 'GY-1226-100' and f.created_at >= '2026-12-29'
   and exists (select 1 from public.feedback x where x.code = 'GY-1226-999')
   and not exists (select 1 from public.feedback x where x.code = 'GY-1226-1000');
alter table public.feedback enable trigger feedback_guard;
commit;
