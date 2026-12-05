-- =====================================================================
-- LeanDMS × Telegram, Mini App tạo đơn + duyệt giá một chạm (bản 1, 05/12/2026)
-- Chạy SAU 01, 02, 03. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Chỉ service_role (Edge Function telegram-app) gọi các hàm này; người dùng xác định qua chat Telegram đã liên kết (tg_actor),
-- mọi ghi đi qua save_doc / set_doc_status với đúng quyền của người đó, nên luật giá, hạn mức chiết khấu, chờ duyệt y như app.
-- =====================================================================

-- Đóng vai người dùng đã liên kết trong phạm vi 1 giao dịch (để save_doc, set_doc_status thấy auth.uid() đúng người)
create or replace function public.tg_app_as(p_chat bigint) returns profiles
language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  a := public.tg_actor(p_chat);
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS. Gõ /start MÃ trong bot.'; end if;
  perform set_config('request.jwt.claim.sub', a.id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a.id, 'role', 'authenticated')::text, true);
  return a;
end $$;

-- Dữ liệu mở biểu mẫu: người dùng, khách, hàng (giá niêm yết + tồn), hạn mức chiết khấu nhân viên
create or replace function public.tg_app_boot(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  a := public.tg_actor(p_chat);
  if a.id is null then return null; end if;
  return jsonb_build_object(
    'who', jsonb_build_object('name', a.full_name, 'role', a.role),
    'max_disc', coalesce((select (value #>> '{}')::numeric from app_settings where key = 'staff_max_discount'), 10),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'province', coalesce(c.province, '')) order by c.name)
                           from customers c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit, 'price', p.price,
                                                             'onhand', public.onhand(p.id)) order by p.name)
                          from products p where coalesce(to_jsonb(p)->>'active', 'true') <> 'false' and coalesce(p.kind, 'hang_hoa') = 'hang_hoa'), '[]'::jsonb));
end $$;

-- Báo giá nháp (không ghi): chiết khấu theo bảng giá / chính sách cho từng dòng, theo đúng khách và số lượng
create or replace function public.tg_app_quote(p_chat bigint, p_customer bigint, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles; v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  a := public.tg_actor(p_chat);
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', p.id, 'qty', (i->>'qty')::numeric,
             'rule_pct', round(public.line_rule_pct(p_customer, p.id, (i->>'qty')::numeric, v_day), 4)))
    from jsonb_array_elements(p_items) i join products p on p.id = (i->>'product_id')::bigint), '[]'::jsonb);
end $$;

-- Ghi đơn từ Mini App. p_confirm = true: chốt luôn (chuyển Đã xác nhận) nếu giá trong chính sách;
-- giá ngoài chính sách thì để Chờ duyệt (trigger bên dưới nhắn Quản lý kèm nút Duyệt / Từ chối).
create or replace function public.tg_app_order(p_chat bigint, p_customer bigint, p_items jsonb, p_note text, p_confirm boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles; c customers; v jsonb; v_id bigint; o orders; v_items jsonb; v_state text;
begin
  a := public.tg_app_as(p_chat);
  select * into c from customers where id = p_customer;
  if c.id is null then raise exception 'Không thấy khách hàng'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Đơn cần ít nhất 1 dòng hàng'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Tối đa 50 dòng hàng'; end if;

  -- Giá luôn lấy giá niêm yết trên máy chủ; người dùng chỉ gửi số lượng và % chiết khấu
  select jsonb_agg(jsonb_build_object('product_id', p.id, 'product_name', p.name, 'unit', p.unit,
           'qty', greatest((i->>'qty')::numeric, 0), 'price', p.price,
           'discount', least(greatest(coalesce((i->>'discount')::numeric, 0), 0), 100)) order by ord)
    into v_items
  from jsonb_array_elements(p_items) with ordinality as t(i, ord) join products p on p.id = (i->>'product_id')::bigint
  where (i->>'qty')::numeric > 0;
  if v_items is null then raise exception 'Số lượng phải lớn hơn 0'; end if;

  v := public.save_doc('order', jsonb_build_object('partner_id', c.id, 'partner_name', c.name, 'phone', c.phone, 'address', c.address,
                       'note', left(coalesce(p_note, ''), 500) || case when coalesce(p_note, '') = '' then '' else ' · ' end || 'Tạo từ Telegram'), v_items);
  v_id := (v->>'id')::bigint;
  select * into o from orders where id = v_id;
  v_state := coalesce(o.approval_state, '');

  if v_state = 'can_duyet' then
    null;   -- tin duyệt kèm nút do trigger tg_order_approval_news gửi cho mọi Quản lý đã liên kết
  elsif p_confirm then
    perform public.set_doc_status('order', v_id, 'da_xac_nhan');
  end if;

  select * into o from orders where id = v_id;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return jsonb_build_object('id', o.id, 'code', o.code, 'date', o.order_date, 'status', o.status, 'approval', coalesce(o.approval_state, ''),
    'approval_note', coalesce(o.approval_note, ''), 'partner', o.partner_name, 'province', coalesce(c.province, ''), 'salesperson', a.full_name,
    'subtotal', o.subtotal, 'discount', o.discount, 'total', o.total,
    'items', (select jsonb_agg(jsonb_build_object('sku', p.sku, 'name', it.product_name, 'unit', it.unit, 'qty', it.qty, 'price', it.price,
                                                  'discount', it.discount, 'amount', it.amount) order by it.line_no)
              from order_items it left join products p on p.id = it.product_id where it.doc_id = o.id));
end $$;

-- ---------- Duyệt giá một chạm ----------
-- Đơn chuyển sang Chờ duyệt (tạo từ app hay Mini App): mỗi Quản lý đã liên kết nhận tin có dòng hàng + 2 nút.
-- Có kết quả: người bán nhận tin; được duyệt mà đơn còn là Báo giá thì kèm nút Chốt đơn.
-- callback_data: ap:1:<id> duyệt, ap:0:<id> từ chối, ch:<id> chốt đơn. Bot chỉ dùng id, quyền kiểm lại trên máy chủ.
create or replace function public.tg_vnd(p numeric) returns text
language sql immutable as $$ select replace(to_char(round(coalesce(p, 0)), 'FM999G999G999G999G990'), ',', '.') || ' đ' $$;

create or replace function public.tg_order_approval_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sp text; v_lines text; v_more int; v_by text; m record; v_seller uuid := coalesce(new.salesperson_id, new.created_by);
begin
  if new.approval_state is not distinct from old.approval_state then return new; end if;
  select full_name into v_sp from profiles where id = v_seller;
  if new.approval_state = 'can_duyet' then
    select string_agg('• ' || x.product_name || ' × ' || trim_scale(x.qty)::text
                      || case when coalesce(x.discount, 0) > 0 then ' · CK ' || trim_scale(x.discount)::text || '%' else '' end, E'\n' order by x.line_no)
      into v_lines
      from (select * from order_items where doc_id = new.id order by line_no limit 6) x;
    select greatest(count(*) - 6, 0) into v_more from order_items where doc_id = new.id;
    for m in select l.chat_id from tg_links l join profiles p on p.id = l.profile_id
             where p.role = 'quan_ly' and p.active and p.id is distinct from v_seller loop
      insert into tg_outbox (chat_id, body, reply_markup, dedupe_key)
      values (m.chat_id,
        'Đơn ' || new.code || ' chờ duyệt giá' || E'\nKhách: ' || new.partner_name || E'\nNV: ' || coalesce(v_sp, 'chưa gán')
          || E'\nGiá trị: ' || public.tg_vnd(new.total)
          || coalesce(E'\nLý do: ' || nullif(new.approval_note, ''), '')
          || coalesce(E'\n\n' || v_lines, '') || case when v_more > 0 then E'\n… và ' || v_more || ' dòng nữa' else '' end,
        jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(
          jsonb_build_object('text', 'Duyệt', 'callback_data', 'ap:1:' || new.id),
          jsonb_build_object('text', 'Từ chối', 'callback_data', 'ap:0:' || new.id)))),
        'duyet:' || new.id || ':' || m.chat_id || ':' || coalesce(new.approval_sig, ''))
      on conflict (dedupe_key) do nothing;
    end loop;
  elsif new.approval_state in ('duyet', 'tu_choi') and old.approval_state = 'can_duyet' then
    select full_name into v_by from profiles where id = new.approval_by;
    for m in select l.chat_id from tg_links l join profiles p on p.id = l.profile_id where l.profile_id = v_seller and p.active loop
      insert into tg_outbox (chat_id, body, reply_markup, dedupe_key)
      values (m.chat_id,
        case when new.approval_state = 'duyet'
          then 'Đơn ' || new.code || ' đã được duyệt giá' || coalesce(' (' || v_by || ')', '')
               || case when new.status = 'moi' then E'\nBấm Chốt đơn để chuyển thành Đơn bán.' else '' end
          else 'Đơn ' || new.code || ' bị từ chối giá' || coalesce(' (' || v_by || ')', '')
               || E'\nSửa chiết khấu theo chính sách trong LeanDMS rồi gửi lại.' end,
        case when new.approval_state = 'duyet' and new.status = 'moi'
          then jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(
                 jsonb_build_object('text', 'Chốt đơn', 'callback_data', 'ch:' || new.id)))) end,
        'kq:' || new.id || ':' || new.approval_state || ':' || coalesce(new.approval_sig, ''))
      on conflict (dedupe_key) do nothing;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists tg_order_approval_news on public.orders;
create trigger tg_order_approval_news after update of approval_state on public.orders for each row execute function public.tg_order_approval_news();

create or replace function public.tg_approval_label(p text) returns text
language sql immutable as $$ select case p when 'duyet' then 'Đã duyệt' when 'tu_choi' then 'Đã từ chối' when 'can_duyet' then 'Chờ duyệt' else 'Không cần duyệt' end $$;

-- Bấm Duyệt / Từ chối. Trả {ok, done, msg, line}: done = đơn đã được người khác xử lý (sửa tin gốc, không báo lỗi to)
create or replace function public.tg_cb_approve(p_chat bigint, p_id bigint, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); o orders; v_err text;
begin
  if a.id is null then return jsonb_build_object('ok', false, 'msg', 'Chưa liên kết tài khoản LeanDMS.'); end if;
  if a.role <> 'quan_ly' then return jsonb_build_object('ok', false, 'msg', 'Chỉ Quản lý duyệt giá.'); end if;
  select * into o from orders where id = p_id;
  if o.id is null then return jsonb_build_object('ok', false, 'done', true, 'msg', 'Không thấy đơn này nữa.'); end if;
  if o.approval_state is distinct from 'can_duyet' then
    return jsonb_build_object('ok', false, 'done', true, 'msg', 'Đơn ' || o.code || ' đã được xử lý: ' || public.tg_approval_label(o.approval_state) || '.');
  end if;
  perform public.tg_app_as(p_chat);
  begin
    perform public.approve_order_price(p_id, p_ok, '');
  exception when others then v_err := sqlerrm;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  if v_err is not null then return jsonb_build_object('ok', false, 'msg', v_err); end if;
  return jsonb_build_object('ok', true,
    'msg', case when p_ok then 'Đã duyệt giá đơn ' else 'Đã từ chối giá đơn ' end || o.code,
    'line', case when p_ok then 'Đã duyệt bởi ' else 'Đã từ chối bởi ' end || a.full_name
            || ' lúc ' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM'));
end $$;

-- Bấm Chốt đơn sau khi được duyệt: chỉ người lập / người bán của đơn hoặc Quản lý (access right giống app)
create or replace function public.tg_cb_confirm(p_chat bigint, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); o orders; v_err text;
begin
  if a.id is null then return jsonb_build_object('ok', false, 'msg', 'Chưa liên kết tài khoản LeanDMS.'); end if;
  select * into o from orders where id = p_id;
  if o.id is null then return jsonb_build_object('ok', false, 'done', true, 'msg', 'Không thấy đơn này nữa.'); end if;
  if not (a.role = 'quan_ly' or o.salesperson_id = a.id or o.created_by = a.id) then
    return jsonb_build_object('ok', false, 'msg', 'Chỉ người lập đơn hoặc Quản lý chốt được đơn này.');
  end if;
  if o.status <> 'moi' then
    return jsonb_build_object('ok', false, 'done', true, 'msg', 'Đơn ' || o.code || ' đang là ' || public.tg_status_label(o.status) || ', không cần chốt nữa.');
  end if;
  perform public.tg_app_as(p_chat);
  begin
    perform public.set_doc_status('order', p_id, 'da_xac_nhan');
  exception when others then v_err := sqlerrm;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  if v_err is not null then return jsonb_build_object('ok', false, 'msg', v_err); end if;
  return jsonb_build_object('ok', true, 'msg', 'Đã chốt đơn ' || o.code,
    'line', 'Đã chốt đơn lúc ' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM'));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.tg_app_as(bigint)', 'public.tg_app_boot(bigint)', 'public.tg_app_quote(bigint, bigint, jsonb)',
                           'public.tg_app_order(bigint, bigint, jsonb, text, boolean)',
                           'public.tg_cb_approve(bigint, bigint, boolean)', 'public.tg_cb_confirm(bigint, bigint)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
