-- Bản 1.1.129 (GY_1226_1311 và trả lời của Quản lý trên Telegram 31/12). Chạy sau 49, chạy lại được. Không sửa dòng dữ liệu nào.
-- 1. Người phụ trách kho: chọn ở Phân quyền, lưu app_settings 'phu_trach_kho' (mảng id tài khoản). Chưa chọn ai thì quyền như cũ.
-- 2. Hoàn thành giao hàng phải có ảnh phiếu giao đã ký; xuất kho thì không cần.
-- 3. Nhân viên tự lập kế hoạch khách và sản phẩm của mình.
create or replace function public.co_nguoi_kho() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_settings s join profiles p on p.active and s.value ? p.id::text where s.key = 'phu_trach_kho' and jsonb_typeof(s.value) = 'array') $$;
create or replace function public.la_kho() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member() and exists (select 1 from app_settings s where s.key = 'phu_trach_kho' and jsonb_typeof(s.value) = 'array' and s.value ? auth.uid()::text) $$;
create or replace function public.kiem_quyen_kho(p_type text, p_id bigint) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_manager() then return; end if;
  if p_type = 'order' and public.co_nguoi_kho() then
    if not public.la_kho() then raise exception 'Bước này do người phụ trách kho xác nhận.'; end if;
    return;
  end if;
  if not public.can_edit_doc(p_type, p_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
end $$;
-- Đơn có hàng đã rời kho, kể cả mới giao một phần
create or replace function public.don_da_xuat(p_order bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders o where o.id = p_order and o.status in ('dang_giao','hoan_tat'))
      or exists (select 1 from pickings k where k.src_type = 'order' and k.src_id = p_order and k.type = 'xuat' and k.status = 'hoan_tat') $$;
create or replace function public.co_phieu_ky(p_order bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from messages m where m.model = 'order' and m.res_id = p_order and jsonb_typeof(m.values) = 'object' and m.values ? 'phieu_ky') $$;
do $$ declare f text; begin
  foreach f in array array['co_nguoi_kho()','la_kho()','kiem_quyen_kho(text,bigint)','co_phieu_ky(bigint)','don_da_xuat(bigint)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.picking_action(p_id bigint, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pk record;
begin
  select * into pk from pickings where id = p_id;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is not null then
    -- Phiếu sinh từ đơn: xác nhận phiếu = chuyển đơn sang trạng thái đã xuất / đã nhận
    if p_action <> 'validate' then raise exception 'Phiếu sinh từ đơn hàng: huỷ ở đơn gốc'; end if;
    if pk.status <> 'san_sang' then raise exception 'Phiếu không ở trạng thái chờ'; end if;
    perform public.kiem_quyen_kho(pk.src_type, pk.src_id);
    if pk.src_type = 'order' then update orders set status = 'dang_giao' where id = pk.src_id;
    else update purchases set status = 'da_nhan' where id = pk.src_id; end if;
    return;
  end if;
  if p_action = 'validate' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    perform validate_picking(p_id);
  elsif p_action = 'cancel' then
    if not (public.is_manager() or (public.is_member() and pk.created_by = auth.uid())) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    if pk.status = 'hoan_tat' then raise exception 'Phiếu đã ghi sổ, không huỷ được. Lập phiếu ngược lại nếu cần.'; end if;
    update pickings set status = 'huy' where id = p_id;
  elsif p_action = 'delete' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    if pk.status = 'hoan_tat' then raise exception 'Phiếu đã ghi sổ, không xoá được'; end if;
    delete from pickings where id = p_id;
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.save_picking_ops(p_id bigint, p_ops jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pk pickings;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_id for update;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.status not in ('nhap','san_sang') then raise exception 'Phiếu đã xử lý, không sửa chi tiết được'; end if;
  if pk.src_type is not null then
    perform public.kiem_quyen_kho(pk.src_type, pk.src_id);
  elsif not (public.is_manager() or pk.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  perform public.set_ops(p_id, case when jsonb_typeof(p_ops) = 'string' then public.auto_ops(p_id) else coalesce(p_ops, '[]'::jsonb) end);
end $function$;

CREATE OR REPLACE FUNCTION public.deliver_partial(p_id bigint, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pk pickings; o orders; bad record; v_done jsonb; v_left jsonb; v_back bigint; v_n int;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_id for update;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is distinct from 'order' or pk.reason <> 'ban' then raise exception 'Chỉ giao theo lần với phiếu xuất của đơn bán'; end if;
  if pk.status <> 'san_sang' then raise exception 'Phiếu không ở trạng thái chờ'; end if;
  perform public.kiem_quyen_kho('order', pk.src_id);
  select * into o from orders where id = pk.src_id for update;
  if o.status <> 'da_xac_nhan' then raise exception 'Đơn phải ở trạng thái Đã xác nhận mới giao theo lần'; end if;

  select x.product_id, x.q, n.q as need, n.nm, (n.product_id is null) as missing into bad
    from (select (e->>'product_id')::bigint product_id, sum(coalesce(nullif(e->>'qty', '')::numeric, 0)) q
            from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e group by 1) x
    left join (select product_id, sum(qty) q, min(product_name) nm from picking_items where doc_id = p_id and product_id is not null group by product_id) n
      on n.product_id = x.product_id
   where n.product_id is null or x.q < 0 or x.q > n.q + 0.000000001
   limit 1;
  if found then
    if bad.missing then raise exception 'Có mặt hàng không nằm trên phiếu'; end if;
    raise exception 'Số giao của "%" phải từ 0 tới %', bad.nm, trim(to_char(bad.need, 'FM999999990.##'), '.');
  end if;

  with n as (select product_id, sum(qty) q from picking_items where doc_id = p_id and product_id is not null group by product_id),
       x as (select (e->>'product_id')::bigint product_id, sum(coalesce(nullif(e->>'qty', '')::numeric, 0)) q
               from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e group by 1)
  select jsonb_agg(jsonb_build_object('product_id', n.product_id, 'qty', x.q, 'unit_cost', 0)) filter (where coalesce(x.q, 0) > 0),
         jsonb_agg(jsonb_build_object('product_id', n.product_id, 'qty', n.q - coalesce(x.q, 0), 'unit_cost', 0)) filter (where n.q - coalesce(x.q, 0) > 0.000000001)
    into v_done, v_left
    from n left join x on x.product_id = n.product_id;
  if v_done is null then raise exception 'Nhập số thực giao cho ít nhất 1 dòng'; end if;

  select count(*) + 1 into v_n from pickings where src_type = 'order' and src_id = o.id and reason = 'ban' and status = 'hoan_tat';
  if v_left is null then
    perform public.set_doc_status('order', o.id, 'dang_giao');
    return jsonb_build_object('done', p_id, 'back', null, 'lan', v_n, 'full', true);
  end if;

  perform set_picking_lines(p_id, v_done);
  update pickings set note = btrim(coalesce(note, '') || ' Giao lần ' || v_n), pick_date = current_date, updated_by = auth.uid(), updated_at = now() where id = p_id;
  perform validate_picking(p_id);
  v_back := new_picking('xuat', 'ban', 'order', o.id, o.code, o.partner_name, current_date, 'san_sang',
                        'Phần còn lại sau lần giao ' || v_n || ' (' || pk.code || ')');
  perform set_picking_lines(v_back, v_left);
  insert into messages (model, res_id, res_name, kind, body)
  values ('order', o.id, o.code || ' · ' || o.partner_name, 'note', 'Giao lần ' || v_n || ' (' || pk.code || '). Phần còn lại chờ giao ở phiếu ' || (select code from pickings where id = v_back) || '.');
  if to_regprocedure('public.tg_live_add(text,text,text)') is not null then
    execute 'select public.tg_live_add($1, $2, $3)' using 'giao_hang', 'o' || o.id, o.code || ' · ' || o.partner_name || ': giao lần ' || v_n || ', còn hàng chờ giao';
  end if;
  return jsonb_build_object('done', p_id, 'back', v_back, 'lan', v_n, 'full', false);
end $function$;

CREATE OR REPLACE FUNCTION public.set_doc_status(p_type text, p_id bigint, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_old text; v_flow text[]; v_counted text[]; a int; b int; v_out jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_type = 'order' then
    v_flow := array['moi','da_xac_nhan','dang_giao','hoan_tat']; v_counted := array['da_xac_nhan','dang_giao','hoan_tat'];
    select status into v_old from orders where id = p_id for update;
  elsif p_type = 'purchase' then
    v_flow := array['nhap','da_dat','da_nhan']; v_counted := array['da_nhan'];
    select status into v_old from purchases where id = p_id for update;
  else raise exception 'Loại chứng từ không hợp lệ'; end if;
  if v_old is null then raise exception 'Không tìm thấy chứng từ'; end if;
  if not (p_status = 'huy' or p_status = any(v_flow)) then raise exception 'Trạng thái không hợp lệ'; end if;
  -- 1.1.129: xuất kho và hoàn thành giao hàng là việc của người phụ trách kho (nếu đã chọn), Quản lý làm thay được
  if p_type = 'order' and p_status in ('dang_giao','hoan_tat') then perform public.kiem_quyen_kho('order', p_id);
  elsif not public.can_edit_doc(p_type, p_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  -- Hàng đã rời kho thì huỷ đơn là đổi tồn kho: có người phụ trách kho rồi thì chỉ Quản lý huỷ
  -- (giao một phần thì đơn vẫn ở Đã chốt, nên xét cả phiếu xuất đã hoàn tất)
  if p_type = 'order' and p_status = 'huy' and public.co_nguoi_kho() and not public.is_manager() and public.don_da_xuat(p_id) then
    raise exception 'Hàng đã xuất kho, nhờ Quản lý huỷ đơn.';
  end if;
  if p_type = 'order' and p_status = 'hoan_tat' and v_old is distinct from 'hoan_tat' and not public.co_phieu_ky(p_id) then
    raise exception 'Cần ảnh phiếu giao hàng có chữ ký rồi mới hoàn thành giao hàng được.';
  end if;
  a := array_position(v_flow, v_old); b := array_position(v_flow, p_status);
  if not (p_status = 'huy' or (a is not null and b > a) or public.is_manager()) then raise exception 'Chỉ Quản lý được đưa chứng từ về trạng thái trước'; end if;
  if v_old = 'huy' and p_status <> 'huy' and not public.is_manager() then raise exception 'Chỉ Quản lý được mở lại chứng từ đã huỷ'; end if;
  -- Đơn chờ duyệt giá: nhân viên không chốt, kể cả nhảy cóc từ Báo giá sang Đang giao / Hoàn tất
  if p_type = 'order' and not public.is_manager() and p_status not in ('moi','huy')
     and (select approval_state from orders where id = p_id) = 'can_duyet' then
    raise exception 'Đơn có giá ngoài chính sách đang chờ Quản lý duyệt, chưa chốt được.';
  end if;
  if p_type = 'order' and v_old = any(v_counted) and not (p_status = any(v_counted))
     and exists (select 1 from order_commissions where doc_id = p_id and payment_id is not null) then
    raise exception 'Đơn đã chi hoa hồng, không huỷ hay mở lại được. Thu hồi hoa hồng trước (xoá phiếu chi hoa hồng ở Phiếu thu chi) rồi làm lại.';
  end if;
  if p_type = 'order' then
    update orders set status = p_status, lost_reason = case when p_status = 'huy' then lost_reason else '' end where id = p_id;
    select to_jsonb(o) into v_out from orders o where id = p_id;
  else
    update purchases set status = p_status where id = p_id;
    select to_jsonb(o) into v_out from purchases o where id = p_id;
  end if;
  return v_out;
end $function$;

CREATE OR REPLACE FUNCTION public.request_invoice(p_picking bigint, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pk pickings; o orders; c customers; r invoice_requests; v_rate numeric; v_k numeric := 1; v_first boolean; v_lines jsonb;
  v_incl boolean := coalesce((select value from app_settings where key = 'price_incl_vat'), 'false'::jsonb) = 'true'::jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_picking;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is distinct from 'order' or pk.reason <> 'ban' then raise exception 'Chỉ đề nghị xuất hoá đơn cho phiếu xuất bán hàng'; end if;
  if pk.status <> 'hoan_tat' then raise exception 'Phiếu chưa xuất kho: giao xong mới đề nghị xuất hoá đơn'; end if;
  select * into o from orders where id = pk.src_id for update;
  if not (public.is_manager() or public.la_kho() or o.created_by = auth.uid() or o.salesperson_id = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if o.status = 'huy' then raise exception 'Đơn đã huỷ'; end if;
  if exists (select 1 from invoice_requests where picking_id = p_picking and status <> 'huy') then raise exception 'Lần giao này đã có đề nghị xuất hoá đơn'; end if;
  select * into c from customers where id = o.partner_id;
  v_rate := public.vat_out_rate(coalesce(pk.done_at::date, current_date));
  if o.subtotal > 0 then v_k := greatest(o.subtotal - o.discount, 0) / o.subtotal; end if;
  v_first := not exists (select 1 from invoice_requests where order_id = o.id and status <> 'huy');

  with pl as (select product_id, sum(qty) q from picking_items where doc_id = p_picking and product_id is not null group by product_id),
       ol as (select product_id, min(product_name) nm, min(unit) un, min(line_no) ln, sum(amount) a, sum(qty) q
                from order_items where doc_id = o.id and product_id is not null group by product_id),
       goods as (select ol.ln, ol.product_id, ol.nm, ol.un, pl.q, round(ol.a / nullif(ol.q, 0) * v_k) price
                   from pl join ol on ol.product_id = pl.product_id),
       svc as (select i.line_no ln, i.product_id, i.product_name nm, i.unit un, i.qty q, round(i.amount / nullif(i.qty, 0) * v_k) price
                 from order_items i where v_first and i.doc_id = o.id and (i.product_id is null or public.is_service(i.product_id))),
       ship as (select 100000 ln, null::bigint product_id, 'Phí vận chuyển'::text nm, ''::text un, 1::numeric q, o.shipping_fee price where v_first and o.shipping_fee > 0),
       g as (select *, round(q * price) gross from (select * from goods union all select * from svc union all select * from ship) u),
       -- Giá trên đơn đã gồm thuế (cài đặt price_incl_vat): tách ngược ra tiền hàng chưa thuế + thuế, tổng giữ đúng số trên đơn
       l as (select *, case when v_incl then round(gross * 100 / (100 + v_rate)) else gross end amt,
                       case when v_incl then round(price * 100 / (100 + v_rate)) else price end net_price from g)
  select jsonb_agg(jsonb_build_object('product_id', product_id, 'product_name', nm, 'unit', un, 'qty', q, 'price', net_price, 'amount', amt,
                                      'vat_rate', v_rate, 'vat', case when v_incl then gross - amt else round(amt * v_rate / 100) end) order by ln)
    into v_lines from l;
  if v_lines is null then raise exception 'Phiếu không có dòng hàng nào để xuất hoá đơn'; end if;

  insert into invoice_requests (order_id, picking_id, partner_id, partner_name, tax_code, address, lines, amount_untaxed, vat_amount, total, note)
  select o.id, pk.id, o.partner_id, o.partner_name, coalesce(c.tax_code, ''), coalesce(nullif(c.address, ''), o.address, ''), v_lines,
         s.u, s.v, s.u + s.v, left(coalesce(p_note, ''), 500)
    from (select sum((x->>'amount')::numeric) u, sum((x->>'vat')::numeric) v from jsonb_array_elements(v_lines) x) s
  returning * into r;
  insert into messages (model, res_id, res_name, kind, body)
  values ('order', o.id, o.code || ' · ' || o.partner_name, 'note', 'Đề nghị xuất hoá đơn ' || r.code || ' cho lần giao ' || pk.code || ': ' || public.vnd(r.total) || ' đ');
  perform public.invoice_notify(r.id, 'new');
  return to_jsonb(r);
end $function$;

CREATE OR REPLACE FUNCTION public.messages_phieu_ky_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare f jsonb;
begin
  if jsonb_typeof(new.values) is distinct from 'object' or not (new.values ? 'phieu_ky') then return new; end if;
  if new.model is distinct from 'order' or not (public.is_manager() or public.la_kho()
       or exists (select 1 from orders o where o.id = new.res_id and (o.created_by = auth.uid() or o.salesperson_id = auth.uid()))) then
    raise exception 'Chỉ Quản lý, người phụ trách kho hoặc người bán đơn này được gắn phiếu giao đã ký';
  end if;
  if jsonb_typeof(new.values->'files') is distinct from 'array' or jsonb_array_length(new.values->'files') not between 1 and 10 then
    raise exception 'Phiếu giao cần từ 1 đến 10 tệp';
  end if;
  for f in select * from jsonb_array_elements(new.values->'files') loop
    if jsonb_typeof(f) <> 'object' or jsonb_typeof(f->'path') is distinct from 'string'
       or (f->>'path') !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
       or jsonb_typeof(f->'name') is distinct from 'string' or coalesce(jsonb_typeof(f->'size'), 'number') <> 'number' then
      raise exception 'Tệp phiếu giao không hợp lệ';
    end if;
  end loop;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.save_doc(p_type text, p_head jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id bigint := nullif(p_head->>'id', '')::bigint;
  v_ship numeric := coalesce(nullif(p_head->>'shipping_fee', '')::numeric, 0);
  v_disc numeric := coalesce(nullif(p_head->>'discount', '')::numeric, 0);
  v_vat numeric := greatest(round(coalesce(nullif(p_head->>'vat_amount', '')::numeric, 0)), 0);
  v_vat_in numeric; v_k numeric := 1;
  v_sub numeric; v_out jsonb; v_old jsonb; v_new boolean := nullif(p_head->>'id', '') is null;
  v_notes jsonb := '{}'::jsonb;
  v_partner bigint := nullif(p_head->>'partner_id', '')::bigint; v_sp uuid; v_keep jsonb := '{}'::jsonb; v_status text;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_type not in ('order','purchase') then raise exception 'Loại chứng từ không hợp lệ'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Chứng từ cần ít nhất 1 dòng hàng'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where coalesce(nullif(i->>'qty', '')::numeric, 0) <= 0) then raise exception 'Số lượng phải lớn hơn 0'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where coalesce(nullif(i->>'price', '')::numeric, 0) < 0) then raise exception 'Đơn giá không được âm'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where coalesce(nullif(i->>'discount', '')::numeric, 0) not between 0 and 100) then raise exception 'Chiết khấu dòng phải từ 0 đến 100%%'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where length(trim(coalesce(i->>'product_name', ''))) = 0) then raise exception 'Có dòng chưa nhập tên sản phẩm'; end if;
  if v_ship < 0 or v_disc < 0 then raise exception 'Phí ship và chiết khấu đơn không được âm'; end if;
  select coalesce(sum(round((i->>'qty')::numeric * coalesce(nullif(i->>'price', '')::numeric, 0) * (1 - coalesce(nullif(i->>'discount', '')::numeric, 0) / 100))), 0)
    into v_sub from jsonb_array_elements(p_items) i;
  -- Đơn mua: giá vốn dòng = giá sau chiết khấu, cộng phần chia của phí ship, chiết khấu đơn và thuế GTGT (khi thuế tính vào giá vốn)
  v_vat_in := case when p_type = 'purchase' and coalesce((select value from app_settings where key = 'vat_in_cost'), 'true'::jsonb) <> 'false'::jsonb then v_vat else 0 end;
  if p_type = 'purchase' and v_sub > 0 then v_k := (v_sub + v_ship - v_disc + v_vat_in) / v_sub; end if;

  if v_id is null then
    if p_type = 'order' then
      v_sp := case when public.is_manager() then coalesce(nullif(p_head->>'salesperson_id','')::uuid, auth.uid()) else auth.uid() end;
      if not public.is_manager() and nullif(p_head->>'salesperson_id','') is not null and (p_head->>'salesperson_id')::uuid is distinct from auth.uid() then
        raise exception 'Chỉ Quản lý đổi được nhân viên bán hàng';
      end if;
      insert into orders (order_date, partner_id, partner_name, phone, address, subtotal, shipping_fee, discount, total, note, salesperson_id)
      values (coalesce(nullif(p_head->>'order_date','')::date, current_date), v_partner, trim(p_head->>'partner_name'),
              coalesce(p_head->>'phone',''), coalesce(p_head->>'address',''), v_sub, v_ship, v_disc, greatest(v_sub + v_ship - v_disc, 0), coalesce(p_head->>'note',''), v_sp)
      returning id into v_id;
    else
      insert into purchases (order_date, expected_date, partner_id, partner_name, phone, address, subtotal, shipping_fee, discount, total, note)
      values (coalesce(nullif(p_head->>'order_date','')::date, current_date), nullif(p_head->>'expected_date','')::date, v_partner,
              trim(p_head->>'partner_name'), coalesce(p_head->>'phone',''), coalesce(p_head->>'address',''), v_sub, v_ship, v_disc, greatest(v_sub + v_ship - v_disc + v_vat, 0), coalesce(p_head->>'note',''))
      returning id into v_id;
    end if;
  else
    if p_type = 'order' then select to_jsonb(o) into v_old from orders o where id = v_id for update;
    else select to_jsonb(o) into v_old from purchases o where id = v_id for update; end if;
    if v_old is null then raise exception 'Không tìm thấy chứng từ'; end if;
    if not public.can_edit_doc(p_type, v_id) then raise exception 'Bạn không có quyền sửa chứng từ này (chỉ người tạo sửa được khi chưa đóng)'; end if;
    v_status := v_old->>'status';
    -- Hai người cùng sửa: người lưu sau phải tải lại, không đè lên bản người kia vừa lưu
    if nullif(p_head->>'expected_updated_at', '') is not null
       and date_trunc('milliseconds', (v_old->>'updated_at')::timestamptz) <> date_trunc('milliseconds', (p_head->>'expected_updated_at')::timestamptz) then
      raise exception 'Chứng từ vừa được người khác sửa. Tải lại trang để xem bản mới rồi sửa tiếp.';
    end if;
    if v_status <> (case p_type when 'order' then 'moi' else 'nhap' end) then
      perform public.check_lock((v_old->>'order_date')::date);
      perform public.check_lock(nullif(p_head->>'order_date','')::date);
    end if;
    -- Đổi khách / NCC khi đơn đã có phiếu thu chi: công nợ 2 bên sẽ lệch, phải xử lý phiếu trước
    if v_partner is distinct from nullif(v_old->>'partner_id', '')::bigint and exists (
        select 1 from payments where (p_type = 'order' and order_id = v_id) or (p_type = 'purchase' and purchase_id = v_id)) then
      raise exception '%', case when p_type = 'order' then 'Đơn đã có phiếu thu, không đổi khách hàng được. Xoá hoặc chuyển phiếu trước.'
                                else 'Đơn đã có phiếu chi, không đổi nhà cung cấp được. Xoá hoặc chuyển phiếu trước.' end;
    end if;
    -- Đơn mua đã đặt: giá, chiết khấu, phí ship chỉ Quản lý sửa (ảnh hưởng giá vốn)
    if p_type = 'purchase' and not public.is_manager() and v_status <> 'nhap' then
      if (select string_agg(coalesce('p' || product_id, 'n' || trim(product_name)) || ':' || round(price) || ':' || round(discount, 6), ',' order by 1) from
            (select product_id, product_name, price, discount from purchase_items where doc_id = v_id) a)
         is distinct from
         (select string_agg(coalesce('p' || nullif(i->>'product_id', '')::bigint, 'n' || trim(i->>'product_name')) || ':' || round(coalesce(nullif(i->>'price','')::numeric, 0)) || ':' || round(coalesce(nullif(i->>'discount','')::numeric, 0), 6), ',' order by 1)
            from jsonb_array_elements(p_items) i)
         or (v_old->>'shipping_fee')::numeric <> v_ship or (v_old->>'discount')::numeric <> v_disc
         -- VAT cũng vào giá vốn (khi vat_in_cost bật) nên khoá như giá
         or round(coalesce(nullif(v_old->>'vat_amount', '')::numeric, 0)) <> v_vat
         or coalesce(nullif(v_old->>'vat_rate', '')::numeric, 0) <> coalesce(nullif(p_head->>'vat_rate', '')::numeric, 0) then
        raise exception 'Đơn mua đã đặt hàng: giá, chiết khấu, phí ship, VAT chỉ Quản lý sửa được (ảnh hưởng giá vốn).';
      end if;
    end if;
    -- 1.1.132: hàng đã rời kho mà đổi số lượng là đổi tồn kho. Có người phụ trách kho rồi thì chỉ Quản lý sửa số lượng
    if p_type = 'order' and public.co_nguoi_kho() and not public.is_manager() and public.don_da_xuat(v_id)
       and (select coalesce(jsonb_object_agg(k, q), '{}'::jsonb) from (select case when product_id is not null then 'p:' || product_id else 'n:' || trim(product_name) end || '|' || round(price) || '|' || round(discount, 6) k, sum(qty) q from order_items where doc_id = v_id group by 1) x)
           is distinct from
           (select coalesce(jsonb_object_agg(k, q), '{}'::jsonb) from (select case when nullif(i->>'product_id', '') is not null then 'p:' || (i->>'product_id')::bigint else 'n:' || trim(i->>'product_name') end || '|' || round(coalesce(nullif(i->>'price','')::numeric, 0)) || '|' || round(coalesce(nullif(i->>'discount','')::numeric, 0), 6) k, sum((i->>'qty')::numeric) q from jsonb_array_elements(p_items) i group by 1) y) then
      raise exception 'Hàng đã xuất kho, nhờ Quản lý sửa số lượng.';
    end if;
    -- Đơn bán đã chốt: giá, chiết khấu chỉ Quản lý sửa (duyệt giá chỉ chạy lúc còn Báo giá, chốt rồi mới tăng chiết khấu là lách duyệt giá)
    if p_type = 'order' and not public.is_manager() and v_status <> 'moi' then
      if (select string_agg(coalesce('p' || product_id, 'n' || trim(product_name)) || ':' || round(price) || ':' || round(discount, 6), ',' order by 1) from
            (select product_id, product_name, price, discount from order_items where doc_id = v_id) a)
         is distinct from
         (select string_agg(coalesce('p' || nullif(i->>'product_id', '')::bigint, 'n' || trim(i->>'product_name')) || ':' || round(coalesce(nullif(i->>'price','')::numeric, 0)) || ':' || round(coalesce(nullif(i->>'discount','')::numeric, 0), 6), ',' order by 1)
            from jsonb_array_elements(p_items) i)
         or (v_old->>'discount')::numeric <> v_disc then
        raise exception 'Đơn đã chốt: giá, chiết khấu chỉ Quản lý sửa được. Cần đổi thì nhờ Quản lý hoặc huỷ đơn rồi lập lại.';
      end if;
    end if;
    if p_type = 'order' then
      v_sp := coalesce(nullif(v_old->>'salesperson_id', '')::uuid, nullif(v_old->>'created_by', '')::uuid);
      if nullif(p_head->>'salesperson_id','') is not null and (p_head->>'salesperson_id')::uuid is distinct from v_sp then
        if not public.is_manager() then raise exception 'Chỉ Quản lý đổi được nhân viên bán hàng'; end if;
        if not exists (select 1 from profiles where id = (p_head->>'salesperson_id')::uuid and active) then raise exception 'Nhân viên bán hàng không hợp lệ hoặc đã bị khoá'; end if;
        v_sp := (p_head->>'salesperson_id')::uuid;
      end if;
      -- Đơn đã xuất kho: giữ giá vốn đã ghi của từng sản phẩm, không lấy lại theo giá vốn hôm sửa
      if v_status in ('dang_giao','hoan_tat') then
        select coalesce(jsonb_object_agg(product_id::text, unit_cost), '{}'::jsonb) into v_keep
          from (select product_id, max(unit_cost) unit_cost from order_items where doc_id = v_id and product_id is not null group by product_id) k;
      end if;
      -- App cũ không gửi note. Giữ ghi chú cho dòng cũ còn cùng vị trí và mặt hàng.
      select coalesce(jsonb_object_agg(line_no, jsonb_build_object('product', coalesce(product_id::text, product_name), 'note', note)), '{}'::jsonb)
        into v_notes from order_items where doc_id = v_id and note <> '';
      delete from order_items where doc_id = v_id;
    else
      delete from purchase_items where doc_id = v_id;
    end if;
  end if;

  if p_type = 'order' then
    insert into order_items (doc_id, line_no, product_id, product_name, unit, qty, price, discount, price_rule, unit_cost, note)
    select v_id, t.ord::int, nullif(t.i->>'product_id','')::bigint, trim(t.i->>'product_name'), coalesce(t.i->>'unit',''),
           (t.i->>'qty')::numeric, coalesce(nullif(t.i->>'price','')::numeric, 0), round(coalesce(nullif(t.i->>'discount','')::numeric, 0), 8), left(coalesce(t.i->>'price_rule', ''), 200),
           coalesce((v_keep->>(t.i->>'product_id'))::numeric, (select cost from products p where p.id = nullif(t.i->>'product_id','')::bigint), 0),
           case when t.i ? 'note' then left(trim(coalesce(t.i->>'note', '')), 500)
                when v_notes->(t.ord::text)->>'product' = coalesce(nullif(t.i->>'product_id', ''), trim(t.i->>'product_name'))
                  then v_notes->(t.ord::text)->>'note'
                else '' end
    from jsonb_array_elements(p_items) with ordinality as t(i, ord);
  else
    insert into purchase_items (doc_id, line_no, product_id, product_name, unit, qty, price, discount, unit_cost)
    select v_id, t.ord::int, nullif(t.i->>'product_id','')::bigint, trim(t.i->>'product_name'), coalesce(t.i->>'unit',''),
           (t.i->>'qty')::numeric, coalesce(nullif(t.i->>'price','')::numeric, 0), round(coalesce(nullif(t.i->>'discount','')::numeric, 0), 8),
           round(coalesce(nullif(t.i->>'price','')::numeric, 0) * (1 - coalesce(nullif(t.i->>'discount','')::numeric, 0) / 100) * v_k)
    from jsonb_array_elements(p_items) with ordinality as t(i, ord);
  end if;

  if not v_new then
    if p_type = 'order' then
      update orders set order_date = coalesce(nullif(p_head->>'order_date','')::date, order_date),
        partner_id = v_partner, partner_name = trim(p_head->>'partner_name'),
        phone = coalesce(p_head->>'phone',''), address = coalesce(p_head->>'address',''),
        subtotal = v_sub, shipping_fee = v_ship, discount = v_disc, total = greatest(v_sub + v_ship - v_disc, 0), note = coalesce(p_head->>'note',''),
        salesperson_id = v_sp
      where id = v_id;
    else
      update purchases set order_date = coalesce(nullif(p_head->>'order_date','')::date, order_date), expected_date = nullif(p_head->>'expected_date','')::date,
        partner_id = v_partner, partner_name = trim(p_head->>'partner_name'),
        phone = coalesce(p_head->>'phone',''), address = coalesce(p_head->>'address',''),
        subtotal = v_sub, shipping_fee = v_ship, discount = v_disc, total = greatest(v_sub + v_ship - v_disc + v_vat, 0), note = coalesce(p_head->>'note','')
      where id = v_id;
    end if;
  end if;

  if p_type = 'order' and (v_new or p_head ? 'commissions') then
    perform public.apply_order_commissions(v_id, case when p_head ? 'commissions' then p_head->'commissions' else null end, v_new);
  end if;
  if p_type = 'order' then update orders set location_id = nullif(p_head->>'location_id', '')::bigint where id = v_id;
  else update purchases set location_id = nullif(p_head->>'location_id', '')::bigint,
      vat_rate = coalesce(nullif(p_head->>'vat_rate', '')::numeric, 0), vat_amount = v_vat where id = v_id; end if;
  if not v_new then perform public.sync_doc_stock(p_type, v_id); end if;
  if p_type = 'order' then perform public.mark_price_approval(v_id); end if;
  if p_type = 'order' then select to_jsonb(o) into v_out from orders o where id = v_id;
  else select to_jsonb(o) into v_out from purchases o where id = v_id; end if;
  return v_out;
end $function$;

-- 3. Nhân viên ghi được kế hoạch của chính mình: khách mình phụ trách, sản phẩm mình bán. Mục tiêu do Quản lý giao thì không sửa, không xoá. Chỉ tiêu tổng vẫn chỉ Quản lý giao.
create or replace function public.ke_hoach_cua_toi(p_scope text, p_profile uuid, p_dim text, p_customer bigint, p_parent bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_member() and p_scope = 'nhan_vien' and p_profile = auth.uid() and p_dim in ('khach','product')
     and (p_dim <> 'khach' or exists (select 1 from customers c where c.id = p_customer and c.salesperson_id = auth.uid()))
     and (p_parent is null or exists (select 1 from sales_goals g where g.id = p_parent and g.scope = 'nhan_vien' and g.profile_id = auth.uid() and g.dim = p_dim and g.customer_id is not distinct from p_customer)) $$;
revoke execute on function public.ke_hoach_cua_toi(text, uuid, text, bigint, bigint) from public, anon;
grant execute on function public.ke_hoach_cua_toi(text, uuid, text, bigint, bigint) to authenticated;
drop policy if exists sales_goals_nv_them on public.sales_goals;
create policy sales_goals_nv_them on public.sales_goals for insert to authenticated with check (public.ke_hoach_cua_toi(scope, profile_id, dim, customer_id, parent_id));
drop policy if exists sales_goals_nv_sua on public.sales_goals;
create policy sales_goals_nv_sua on public.sales_goals for update to authenticated
  using (created_by = auth.uid() and scope = 'nhan_vien' and profile_id = auth.uid() and dim in ('khach','product')) with check (created_by = auth.uid() and public.ke_hoach_cua_toi(scope, profile_id, dim, customer_id, parent_id));
drop policy if exists sales_goals_nv_xoa on public.sales_goals;
create policy sales_goals_nv_xoa on public.sales_goals for delete to authenticated using (created_by = auth.uid() and scope = 'nhan_vien' and profile_id = auth.uid() and dim in ('khach','product'));

-- Giao diện đọc cờ này để biết nhân viên đã lập kế hoạch được chưa
insert into public.app_settings (key, value) values ('ke_hoach_nv', 'true'::jsonb) on conflict (key) do update set value = excluded.value;

-- Hàm security definer mới phải thuộc leandms_app như các hàm khác (chế độ dùng thử)
select public.trial_setup();
notify pgrst, 'reload schema';
