-- =====================================================================
-- LeanDMS × Telegram, bản 8.5 (05/12/2026): thao tác nhanh trên điện thoại
--   Tra đơn theo khách, SĐT, tỉnh, tên hàng hoặc mã đơn; lọc theo việc cần làm (chờ giao, còn nợ, báo giá...) và theo kỳ.
--   Thu tiền một chạm theo đơn, giao hàng nhập số thực giao, xác nhận khách đã nhận.
--   Tồn kho có lọc (sắp hết, hết / âm), doanh số theo kỳ (hôm nay, tuần, tháng, quý, năm).
-- Chạy SAU 01 → 06. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Chỉ service_role (Edge Function telegram-app, telegram-bot) gọi; người dùng xác định qua chat Telegram đã liên kết (tg_actor).
-- Mọi ghi đều đi qua hàm sẵn có (deliver_partial, set_doc_status) hoặc theo đúng luật của chính sách phiếu thu trong app.
-- =====================================================================

-- ---------- 1. Tiện ích ----------
-- Bỏ dấu tiếng Việt, chữ thường: gõ "an loc phat" vẫn ra "An Lộc Phát"
create or replace function public.vn_fold(t text) returns text
language sql immutable parallel safe as $$
  select lower(translate(coalesce(t, ''),
    'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ',
    'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'));
$$;

-- Kỳ xem số liệu, theo giờ Việt Nam. Trả [từ, đến) và nhãn. 'all' = không giới hạn.
create or replace function public.tg_period(p text)
returns table (d_from date, d_to date, label text)
language plpgsql stable set search_path = public as $$
declare t date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; m date := date_trunc('month', t)::date;
begin
  case coalesce(p, 'month')
    when 'today' then return query select t, t + 1, 'Hôm nay ' || to_char(t, 'DD/MM');
    when 'yesterday' then return query select t - 1, t, 'Hôm qua ' || to_char(t - 1, 'DD/MM');
    when '7d' then return query select t - 6, t + 1, '7 ngày qua';
    when 'week' then return query select date_trunc('week', t)::date, t + 1, 'Tuần này';
    when 'last_month' then return query select (m - interval '1 month')::date, m, 'Tháng ' || to_char(m - interval '1 month', 'MM/YYYY');
    when 'quarter' then return query select date_trunc('quarter', t)::date, (date_trunc('quarter', t) + interval '3 month')::date, 'Quý ' || extract(quarter from t) || '/' || extract(year from t);
    when 'year' then return query select date_trunc('year', t)::date, (date_trunc('year', t) + interval '1 year')::date, 'Năm ' || extract(year from t);
    when 'all' then return query select null::date, null::date, 'Mọi thời gian';
    else return query select m, (m + interval '1 month')::date, 'Tháng ' || to_char(t, 'MM/YYYY');
  end case;
end $$;

-- Phiếu xuất đang chờ giao của đơn (mới nhất)
create or replace function public.tg_pending_pick(p_order bigint) returns pickings
language sql stable security definer set search_path = public as $$
  select * from pickings where src_type = 'order' and src_id = p_order and type = 'xuat' and reason = 'ban' and status = 'san_sang'
  order by id desc limit 1;
$$;

-- Một dòng đơn cho danh sách (dùng chung cho bot và Mini App)
create or replace function public.tg_order_row(o orders, p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_paid numeric := 0; v_counted boolean := o.status in ('da_xac_nhan','dang_giao','hoan_tat'); k pickings; c customers;
begin
  if v_counted then v_paid := public.order_paid(o.id); end if;
  k := public.tg_pending_pick(o.id);
  select * into c from customers where id = o.partner_id;
  return jsonb_build_object('id', o.id, 'code', o.code, 'date', o.order_date, 'partner', o.partner_name,
    'phone', coalesce(c.phone, o.phone, ''), 'province', coalesce(c.province, ''),
    'status', o.status, 'status_label', public.tg_status_label(o.status), 'approval', coalesce(o.approval_state, ''),
    'total', o.total, 'paid', v_paid, 'left', case when v_counted then greatest(o.total - v_paid, 0) else 0 end,
    'ship_id', k.id, 'ship_code', k.code,
    'salesperson', coalesce((select full_name from profiles where id = coalesce(o.salesperson_id, o.created_by)), ''),
    'mine', coalesce(o.salesperson_id, o.created_by) = p_actor or o.created_by = p_actor);
end $$;

-- ---------- 2. Tra đơn nhiều điều kiện ----------
-- p_q: mã đơn, tên khách, SĐT, tỉnh, tên / mã hàng (không cần dấu). p_filter: all | open | quote | ship | shipped | debt.
-- p_period: xem tg_period, mặc định 'all'. p_mine: chỉ đơn của tôi. Tối đa 30 đơn, mới nhất trước.
create or replace function public.tg_app_orders(p_chat bigint, p_q text default '', p_filter text default 'all',
                                                p_period text default 'all', p_mine boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_q text := public.vn_fold(trim(coalesce(p_q, ''))); r record;
  v_f text := coalesce(nullif(p_filter, ''), 'all');
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS'; end if;
  select * into r from public.tg_period(coalesce(nullif(p_period, ''), 'all'));
  return coalesce((select jsonb_agg(x order by (x->>'date') desc, (x->>'id')::bigint desc) from (
    select public.tg_order_row(o, a.id) x
    from orders o left join customers c on c.id = o.partner_id
    where (v_q = '' or public.vn_fold(o.code || ' ' || o.partner_name || ' ' || coalesce(c.phone, o.phone, '') || ' ' || coalesce(c.province, '')) like '%' || v_q || '%'
           or exists (select 1 from order_items i left join products p on p.id = i.product_id
                      where i.doc_id = o.id and public.vn_fold(i.product_name || ' ' || coalesce(p.sku, '')) like '%' || v_q || '%'))
      and (not coalesce(p_mine, false) or coalesce(o.salesperson_id, o.created_by) = a.id or o.created_by = a.id)
      and (r.d_from is null or o.order_date >= r.d_from) and (r.d_to is null or o.order_date < r.d_to)
      and case v_f
            when 'quote' then o.status = 'moi'
            when 'ship' then o.status = 'da_xac_nhan' and (public.tg_pending_pick(o.id)).id is not null
            when 'shipped' then o.status = 'dang_giao'
            when 'debt' then o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.total > public.order_paid(o.id) + 0.5
            when 'open' then o.status in ('moi','da_xac_nhan','dang_giao')
            else true end
    order by o.order_date desc, o.id desc
    limit 30) s), '[]'::jsonb);
end $$;

-- Chi tiết 1 đơn để thao tác: dòng hàng, phiếu chờ giao (kèm tồn), lần giao, phiếu thu, quyền thao tác
create or replace function public.tg_app_order_get(p_chat bigint, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); o orders; k pickings; v jsonb; v_mgr boolean; v_own boolean;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS'; end if;
  select * into o from orders where id = p_id;
  if o.id is null then raise exception 'Không thấy đơn'; end if;
  v_mgr := a.role = 'quan_ly'; v_own := o.created_by = a.id or o.salesperson_id = a.id;
  k := public.tg_pending_pick(o.id);
  v := public.tg_order_row(o, a.id);
  return v || jsonb_build_object(
    'note', o.note,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'sku', coalesce(p.sku, ''), 'unit', i.unit, 'qty', i.qty,
                         'price', i.price, 'discount', i.discount, 'amount', i.amount) order by i.line_no, i.id)
                       from order_items i left join products p on p.id = i.product_id where i.doc_id = o.id), '[]'::jsonb),
    'ship', case when k.id is null then null else jsonb_build_object('id', k.id, 'code', k.code,
              'lines', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', x.nm, 'unit', x.un, 'qty', x.q,
                                   'onhand', public.onhand(x.product_id)) order by x.ln)
                                 from (select product_id, min(product_name) nm, min(unit) un, sum(qty) q, min(line_no) ln
                                       from picking_items where doc_id = k.id and product_id is not null group by product_id) x), '[]'::jsonb)) end,
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('code', d.code, 'date', d.pick_date, 'status', d.status, 'note', d.note) order by d.id)
                            from pickings d where d.src_type = 'order' and d.src_id = o.id and d.type = 'xuat' and d.status in ('hoan_tat','san_sang')), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('code', p.code, 'date', p.pay_date, 'amount', case when p.direction = 'thu' then p.amount else -p.amount end,
                                  'method', p.method) order by p.id)
                          from payments p where p.order_id = o.id), '[]'::jsonb),
    'can_pay', o.status in ('da_xac_nhan','dang_giao','hoan_tat') and (v->>'left')::numeric > 0 and (v_mgr or v_own),
    'can_ship', o.status = 'da_xac_nhan' and k.id is not null and (v_mgr or o.created_by = a.id),
    'can_receive', o.status = 'dang_giao' and (v_mgr or o.created_by = a.id));
end $$;

-- ---------- 3. Thu tiền theo đơn ----------
-- Luật như phiếu thu trong app (chính sách payments_insert): nhân viên chỉ thu đơn của mình, Quản lý thu mọi đơn.
-- Không thu quá số còn nợ của đơn. Phiếu ghi ngày hôm nay, người lập là người bấm.
create or replace function public.tg_app_pay(p_chat bigint, p_order bigint, p_amount numeric, p_method text default 'chuyen_khoan', p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare a profiles; o orders; v_left numeric; v_amt numeric := round(coalesce(p_amount, 0)); pm payments;
  v_method text := case when p_method in ('tien_mat','chuyen_khoan','khac') then p_method else 'chuyen_khoan' end;
begin
  a := public.tg_app_as(p_chat);
  select * into o from orders where id = p_order for update;
  if o.id is null then raise exception 'Không thấy đơn'; end if;
  if o.status not in ('da_xac_nhan','dang_giao','hoan_tat') then raise exception 'Đơn % chưa chốt hoặc đã huỷ, chưa thu tiền được', o.code; end if;
  if a.role <> 'quan_ly' and not (o.created_by = a.id or o.salesperson_id = a.id) then
    raise exception 'Chỉ thu tiền được đơn của mình. Đơn % là của người khác, nhờ Quản lý thu.', o.code;
  end if;
  v_left := greatest(o.total - public.order_paid(o.id), 0);
  if v_amt <= 0 then raise exception 'Số tiền thu phải lớn hơn 0'; end if;
  if v_left <= 0 then raise exception 'Đơn % đã thu đủ', o.code; end if;
  if v_amt > v_left + 0.5 then raise exception 'Số thu lớn hơn số còn nợ của đơn (% ₫)', public.tg_vnd(v_left); end if;
  insert into payments (pay_date, direction, category, customer_id, order_id, partner_name, amount, method, note, created_by, updated_by)
  values ((now() at time zone 'Asia/Ho_Chi_Minh')::date, 'thu', 'ban_hang', o.partner_id, o.id, o.partner_name, v_amt, v_method,
          btrim(left(coalesce(p_note, ''), 300) || ' (thu qua Telegram)'), a.id, a.id)
  returning * into pm;
  insert into messages (model, res_id, res_name, kind, body)
  values ('order', o.id, o.code || ' · ' || o.partner_name, 'note', 'Thu ' || public.tg_vnd(v_amt) || ' ₫ (' || pm.code || ') qua Telegram, người thu ' || a.full_name || '.');
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return jsonb_build_object('code', pm.code, 'amount', v_amt, 'method', v_method, 'order_code', o.code, 'partner', o.partner_name,
                            'left', greatest(v_left - v_amt, 0));
end $$;

-- ---------- 4. Giao hàng ----------
-- p_lines = [{product_id, qty}] số THỰC GIAO lần này. Giao đủ: đơn sang Đã xuất kho. Giao thiếu: phần còn lại thành phiếu chờ mới.
create or replace function public.tg_app_ship(p_chat bigint, p_picking bigint, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles; k pickings; v jsonb; o orders;
begin
  a := public.tg_app_as(p_chat);
  select * into k from pickings where id = p_picking;
  if k.id is null then raise exception 'Không thấy phiếu giao'; end if;
  v := public.deliver_partial(p_picking, p_lines);
  select * into o from orders where id = k.src_id;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return v || jsonb_build_object('order_id', o.id, 'order_code', o.code, 'partner', o.partner_name, 'status_label', public.tg_status_label(o.status),
                                 'back_code', (select code from pickings where id = (v->>'back')::bigint));
end $$;

-- Khách đã nhận hàng: Đã xuất kho → Đã giao
create or replace function public.tg_app_received(p_chat bigint, p_order bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles; o orders;
begin
  a := public.tg_app_as(p_chat);
  select * into o from orders where id = p_order;
  if o.id is null then raise exception 'Không thấy đơn'; end if;
  if o.status <> 'dang_giao' then raise exception 'Đơn % chưa xuất kho hoặc đã xong (đang là %)', o.code, public.tg_status_label(o.status); end if;
  perform public.set_doc_status('order', o.id, 'hoan_tat');
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return jsonb_build_object('order_code', o.code, 'partner', o.partner_name, 'status_label', public.tg_status_label('hoan_tat'));
end $$;

-- ---------- 5. Tồn kho có lọc ----------
-- p_filter: all | low (dưới mức tối thiểu, còn hàng) | out (hết hoặc âm) | wait (đang có đơn chờ giao)
-- Có thể bán = tồn - số đang chờ giao. Không trả giá vốn.
create or replace function public.tg_app_stock(p_chat bigint, p_q text default '', p_filter text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_q text := public.vn_fold(trim(coalesce(p_q, ''))); v_f text := coalesce(nullif(p_filter, ''), 'all');
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'qty')::numeric, x->>'name') from (
    select jsonb_build_object('id', s.id, 'sku', s.sku, 'name', s.name, 'unit', s.unit, 'qty', s.qty, 'min', s.min_qty, 'wait', s.wait,
                              'free', s.qty - s.wait, 'price', s.price) x
    from (select p.id, p.sku, p.name, p.unit, p.min_qty, p.price, public.onhand(p.id) qty,
                 coalesce((select sum(i.qty) from picking_items i join pickings k on k.id = i.doc_id
                           where i.product_id = p.id and k.type = 'xuat' and k.status = 'san_sang'), 0) wait
          from products p
          where p.active and coalesce(p.kind, 'hang_hoa') = 'hang_hoa'
            and (v_q = '' or public.vn_fold(p.name || ' ' || p.sku) like '%' || v_q || '%')) s
    where case v_f when 'low' then s.qty > 0 and s.qty <= s.min_qty
                   when 'out' then s.qty <= 0
                   when 'wait' then s.wait > 0
                   else true end
    order by s.qty, s.name
    limit 60) t), '[]'::jsonb);
end $$;

-- ---------- 6. Doanh số theo kỳ ----------
-- p_scope 'me': của tôi (mọi người); 'all': toàn công ty (chỉ Quản lý). Doanh số = đơn đã chốt trở đi theo ngày đơn.
-- Đã thu = phiếu thu bán hàng trong kỳ (theo ngày phiếu). Kèm top khách, top hàng; Quản lý xem thêm theo người.
create or replace function public.tg_app_sales(p_chat bigint, p_period text default 'month', p_scope text default 'me') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); r record; v_all boolean;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản LeanDMS'; end if;
  v_all := p_scope = 'all' and a.role = 'quan_ly';
  select * into r from public.tg_period(coalesce(nullif(p_period, ''), 'month'));
  return (
    with o as (select * from orders o where o.status in ('da_xac_nhan','dang_giao','hoan_tat')
                 and (r.d_from is null or o.order_date >= r.d_from) and (r.d_to is null or o.order_date < r.d_to)
                 and (v_all or coalesce(o.salesperson_id, o.created_by) = a.id)),
         pm as (select p.* from payments p left join orders x on x.id = p.order_id
                 where p.direction = 'thu' and p.category = 'ban_hang'
                   and (r.d_from is null or p.pay_date >= r.d_from) and (r.d_to is null or p.pay_date < r.d_to)
                   and (v_all or p.created_by = a.id or coalesce(x.salesperson_id, x.created_by) = a.id))
    select jsonb_build_object('label', r.label, 'scope', case when v_all then 'all' else 'me' end, 'name', a.full_name,
      'orders', (select count(*) from o), 'revenue', (select coalesce(sum(total), 0) from o),
      'collected', (select coalesce(sum(amount), 0) from pm),
      'quotes', (select count(*) from orders q where q.status = 'moi' and (v_all or coalesce(q.salesperson_id, q.created_by) = a.id)),
      'by_staff', case when v_all then coalesce((select jsonb_agg(z order by (z->>'revenue')::numeric desc) from (
          select jsonb_build_object('name', coalesce(p.full_name, 'Chưa gán'), 'orders', count(*), 'revenue', sum(o.total)) z
          from o left join profiles p on p.id = coalesce(o.salesperson_id, o.created_by) group by p.full_name) s), '[]'::jsonb) end,
      'top_customers', coalesce((select jsonb_agg(z order by (z->>'revenue')::numeric desc) from (
          select jsonb_build_object('name', o.partner_name, 'orders', count(*), 'revenue', sum(o.total)) z
          from o group by o.partner_name order by sum(o.total) desc limit 5) s), '[]'::jsonb),
      'top_products', coalesce((select jsonb_agg(z order by (z->>'revenue')::numeric desc) from (
          select jsonb_build_object('name', coalesce(max(p.name), max(i.product_name)), 'unit', coalesce(nullif(max(i.unit), ''), max(p.unit), ''),
                                    'qty', sum(i.qty), 'revenue', sum(i.amount)) z
          from order_items i join o on o.id = i.doc_id left join products p on p.id = i.product_id
          group by coalesce(i.product_id::text, i.product_name) order by sum(i.amount) desc limit 5) s), '[]'::jsonb))
  );
end $$;

-- ---------- 7. Mở app: thêm SĐT khách để tìm theo số điện thoại ----------
create or replace function public.tg_app_boot(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  a := public.tg_actor(p_chat);
  if a.id is null then return null; end if;
  return jsonb_build_object(
    'who', jsonb_build_object('name', a.full_name, 'role', a.role),
    'max_disc', coalesce((select (value #>> '{}')::numeric from app_settings where key = 'staff_max_discount'), 10),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'province', coalesce(c.province, ''), 'phone', coalesce(c.phone, '')) order by c.name)
                           from customers c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit, 'price', p.price,
                                                             'onhand', public.onhand(p.id)) order by p.name)
                          from products p where coalesce(to_jsonb(p)->>'active', 'true') <> 'false' and coalesce(p.kind, 'hang_hoa') = 'hang_hoa'), '[]'::jsonb));
end $$;

-- ---------- Quyền: chỉ service_role ----------
do $$ declare f text; begin
  foreach f in array array['public.tg_period(text)', 'public.tg_pending_pick(bigint)', 'public.tg_order_row(orders, uuid)',
                           'public.tg_app_orders(bigint, text, text, text, boolean)', 'public.tg_app_order_get(bigint, bigint)',
                           'public.tg_app_pay(bigint, bigint, numeric, text, text)', 'public.tg_app_ship(bigint, bigint, jsonb)',
                           'public.tg_app_received(bigint, bigint)', 'public.tg_app_stock(bigint, text, text)',
                           'public.tg_app_sales(bigint, text, text)', 'public.tg_app_boot(bigint)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
