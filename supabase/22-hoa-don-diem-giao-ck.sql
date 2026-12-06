-- Bản 1.1.19: đơn bán có thông tin xuất hoá đơn (GY-1226-030, 037); phiếu thu chuyển khoản ghi ngày khách chuyển và ảnh CK/UNC (GY-1226-036).
-- Chạy sau 01..20 (không phụ thuộc 21). Chạy lại nhiều lần không sao. Không xoá dữ liệu.
--
-- 1. orders.bill_info: {need, name, tax_code, address, email, note}. Ghi qua hàm save_order_info (cùng quyền sửa đơn với save_doc).
-- 2. payments.transfer_date: ngày khách chuyển, lệch tối đa 2 ngày so với ngày phiếu. Phiếu chuyển khoản không ghi thì máy chủ lấy ngày phiếu.
--    payments.proof_path: ảnh CK/UNC trong kho riêng tư "chung-tu-ck" (thư mục "<người tải>/"), xem bằng link ký.

-- ---------- 1. Thông tin xuất hoá đơn trên đơn bán ----------
alter table public.orders add column if not exists bill_info jsonb not null default '{}'::jsonb;

create or replace function public.save_order_info(p_id bigint, p_bill jsonb)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_bill jsonb; v_at timestamptz;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if not exists (select 1 from orders where id = p_id) then raise exception 'Không tìm thấy đơn'; end if;
  if not public.can_edit_doc('order', p_id) then raise exception 'Bạn không có quyền sửa chứng từ này (chỉ người tạo sửa được khi chưa đóng)'; end if;
  if p_bill is not null and jsonb_typeof(p_bill) <> 'object' then raise exception 'Thông tin xuất hoá đơn không hợp lệ'; end if;
  -- Chỉ nhận đúng các ô của app, mỗi ô tối đa 300 ký tự
  select coalesce(jsonb_object_agg(key, case when key = 'need' then to_jsonb(value in ('true', '1')) else to_jsonb(left(value, 300)) end), '{}'::jsonb)
    into v_bill
    from jsonb_each_text(coalesce(p_bill, '{}'::jsonb))
   where key in ('need', 'name', 'tax_code', 'address', 'email', 'note');
  update orders set bill_info = v_bill where id = p_id returning updated_at into v_at;
  return v_at;
end $$;
revoke all on function public.save_order_info(bigint, jsonb) from public, anon;
grant execute on function public.save_order_info(bigint, jsonb) to authenticated;

-- ---------- 2. Phiếu thu chuyển khoản: ngày khách chuyển, ảnh CK/UNC ----------
alter table public.payments add column if not exists transfer_date date;
alter table public.payments add column if not exists proof_path text not null default '';

create or replace function public.payments_transfer() returns trigger language plpgsql set search_path = public as $$
begin
  if new.method = 'chuyen_khoan' then
    if new.transfer_date is null then new.transfer_date := new.pay_date; end if;   -- bot, phiếu cọc chưa có ô này: lấy ngày phiếu
    if abs(new.transfer_date - new.pay_date) > 2 then
      raise exception 'Ngày khách chuyển chỉ được lệch tối đa 2 ngày so với ngày phiếu thu';
    end if;
  elsif tg_op = 'INSERT' or new.method is distinct from old.method then
    new.transfer_date := null;
  end if;
  new.proof_path := coalesce(new.proof_path, '');
  if new.proof_path <> '' and (tg_op = 'INSERT' or new.proof_path is distinct from old.proof_path) then
    if new.proof_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$' or not starts_with(new.proof_path, coalesce(auth.uid()::text, '') || '/') then
      raise exception 'Ảnh chuyển khoản không hợp lệ';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_transfer on public.payments;
create trigger payments_transfer before insert or update on public.payments for each row execute function public.payments_transfer();

-- Kho ảnh CK/UNC riêng tư: thành viên xem (như phiếu thu), tải lên vào thư mục của mình; chỉ Quản lý xoá
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('chung-tu-ck', 'chung-tu-ck', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists ck_select on storage.objects';
    execute $p$create policy ck_select on storage.objects for select to authenticated using (bucket_id = 'chung-tu-ck' and public.is_member())$p$;
    execute 'drop policy if exists ck_insert on storage.objects';
    execute $p$create policy ck_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'chung-tu-ck' and public.is_member() and split_part(name, '/', 1) = auth.uid()::text)$p$;
    execute 'drop policy if exists ck_delete on storage.objects';
    execute $p$create policy ck_delete on storage.objects for delete to authenticated using (bucket_id = 'chung-tu-ck' and public.is_manager())$p$;
  end if;
end $$;

-- Quy tắc từ bản 1.1.4: file SQL mới đổi bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
