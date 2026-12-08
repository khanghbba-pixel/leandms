-- 1.1.69 (GY_1226_685, GY_1226_694, GY_1226_696): ghi chú dòng và đề nghị ghi số. Chạy sau SQL 35.
begin;

alter table public.order_items add column if not exists note text not null default '';

-- Giữ đề nghị ghi số khi người lập vẫn đang chỉnh đơn trong hạn mức.
create or replace function public.mark_price_approval(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare o orders; v_max numeric; v_list numeric; v_sub numeric; v_allowed numeric; v_over boolean; v_sig text; v_pct numeric; v_rule numeric; v_allow_pct numeric;
begin
  select * into o from orders where id = p_id;
  if not found or o.status <> 'moi' or public.is_manager() then return; end if;
  select coalesce((select (value #>> '{}')::numeric from app_settings where key = 'staff_max_discount'), 10) into v_max;
  with l as (select i.*, greatest(v_max, public.line_rule_pct(o.partner_id, i.product_id, i.qty, o.order_date)) as allow from order_items i where i.doc_id = p_id)
  select coalesce(sum(qty * price), 0), coalesce(sum(round(qty * price * (1 - discount / 100))), 0),
         coalesce(sum(round(qty * price * (1 - least(discount, allow) / 100))), 0), coalesce(bool_or(discount > allow + 0.000001), false)
    into v_list, v_sub, v_allowed, v_over from l;
  v_rule := public.order_rule_pct(v_allowed, o.order_date);
  v_pct := case when v_list > 0 then (v_list - v_sub + o.discount) / v_list * 100 else 0 end;
  v_allow_pct := greatest(v_max, case when v_list > 0 then (v_list - v_allowed * (1 - v_rule / 100)) / v_list * 100 else 0 end);
  v_over := v_over or (v_list > 0 and v_pct > v_allow_pct + 0.01);
  select md5(coalesce(string_agg(coalesce(product_id::text, product_name) || ':' || price::text || ':' || discount::text, ',' order by coalesce(product_id::text, product_name), price), '') || '|' || o.discount::text)
    into v_sig from order_items where doc_id = p_id;
  perform set_config('app.bypass', 'on', true);
  -- coalesce: đơn mới có approval_state trống, so sánh với NULL ra NULL làm bản trước không bao giờ đánh dấu chờ duyệt
  if v_over and not coalesce(o.approval_state = 'duyet' and o.approval_sig = v_sig, false) then
    if o.approval_state is distinct from 'can_duyet' then
      update orders set approval_state = 'can_duyet', approval_sig = v_sig,
        approval_note = format('Chiết khấu %s%% vượt mức được phép %s%% (hạn mức nhân viên %s%%, ngoài bảng giá và chính sách)', round(v_pct, 2), round(v_allow_pct, 2), v_max) where id = p_id;
      insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id)
      select p.id, 'order', o.id, o.code || ' · ' || o.partner_name, 'note', 'Gửi Quản lý duyệt giá đơn ' || o.code, auth.uid() from profiles p where p.role = 'quan_ly' and p.active;
    else update orders set approval_sig = v_sig where id = p_id; end if;
  elsif not v_over and o.approval_state = 'can_duyet' and o.approval_note <> 'Đề nghị ghi số' then
    update orders set approval_state = null, approval_note = '' where id = p_id;
  end if;
  perform set_config('app.bypass', 'off', true);
end $$;

-- Ghi ghi chú cùng giao dịch lưu đơn, qua các chốt chặn hiện có.
create or replace function public.save_doc(p_type text, p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
      if (select string_agg(coalesce(product_id::text, product_name) || ':' || round(price) || ':' || round(discount, 6), ',' order by 1) from
            (select product_id, product_name, price, discount from purchase_items where doc_id = v_id) a)
         is distinct from
         (select string_agg(coalesce(nullif(i->>'product_id', ''), i->>'product_name') || ':' || round(coalesce(nullif(i->>'price','')::numeric, 0)) || ':' || round(coalesce(nullif(i->>'discount','')::numeric, 0), 6), ',' order by 1)
            from jsonb_array_elements(p_items) i)
         or (v_old->>'shipping_fee')::numeric <> v_ship or (v_old->>'discount')::numeric <> v_disc
         -- VAT cũng vào giá vốn (khi vat_in_cost bật) nên khoá như giá
         or round(coalesce(nullif(v_old->>'vat_amount', '')::numeric, 0)) <> v_vat
         or coalesce(nullif(v_old->>'vat_rate', '')::numeric, 0) <> coalesce(nullif(p_head->>'vat_rate', '')::numeric, 0) then
        raise exception 'Đơn mua đã đặt hàng: giá, chiết khấu, phí ship, VAT chỉ Quản lý sửa được (ảnh hưởng giá vốn).';
      end if;
    end if;
    -- Đơn bán đã chốt: giá, chiết khấu chỉ Quản lý sửa (duyệt giá chỉ chạy lúc còn Báo giá, chốt rồi mới tăng chiết khấu là lách duyệt giá)
    if p_type = 'order' and not public.is_manager() and v_status <> 'moi' then
      if (select string_agg(coalesce(product_id::text, product_name) || ':' || round(price) || ':' || round(discount, 6), ',' order by 1) from
            (select product_id, product_name, price, discount from order_items where doc_id = v_id) a)
         is distinct from
         (select string_agg(coalesce(nullif(i->>'product_id', ''), i->>'product_name') || ':' || round(coalesce(nullif(i->>'price','')::numeric, 0)) || ':' || round(coalesce(nullif(i->>'discount','')::numeric, 0), 6), ',' order by 1)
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
end $$;

-- Đơn được đề nghị ghi số phải qua lựa chọn duyệt, kể cả khi chốt từ danh sách.
create or replace function public.guard_order_meta() returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('app.bypass', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.approval_state := null; new.approval_by := null; new.approval_at := null; new.help_reason := null; new.help_to := null; new.help_at := null; new.help_by := null; new.stage := 'bao_gia';
    elsif (new.approval_state, new.approval_by, new.help_reason, new.help_to, new.stage) is distinct from (old.approval_state, old.approval_by, old.help_reason, old.help_to, old.stage)
       or (new.lost_reason is distinct from old.lost_reason and not (new.lost_reason = '' and new.status <> 'huy')) then
      raise exception 'Dùng nút trên đơn để đổi giai đoạn, duyệt giá, cần hỗ trợ';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'moi' and new.status not in ('moi','huy') then
    if old.approval_state = 'can_duyet' and old.approval_note = 'Đề nghị ghi số' then
      raise exception 'Đơn đang chờ Quản lý xác nhận ghi số.';
    elsif old.approval_state = 'tu_choi'
       and (old.approval_note like 'Yêu cầu sửa đơn: %' or old.approval_note like 'Từ chối ghi số: %') then
      raise exception 'Đơn cần sửa hoặc đã bị từ chối. Gửi lại đề nghị ghi số sau khi xử lý.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'moi' and new.status not in ('moi','huy') and old.approval_state = 'can_duyet' then
    if not public.is_manager() then raise exception 'Đơn có giá ngoài chính sách đang chờ Quản lý duyệt, chưa chốt được.'; end if;
    new.approval_state := 'duyet'; new.approval_by := auth.uid(); new.approval_at := now();
  end if;
  if tg_op = 'UPDATE' and new.status <> 'huy' and old.status = 'huy' then new.lost_reason := ''; end if;
  return new;
end $$;

-- Dùng quy trình duyệt hiện có; duyệt và xác nhận cùng giao dịch để lỗi xác nhận không để lại đơn đã duyệt dở.
create or replace function public.review_order_recording(p_id bigint, p_action text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o orders; v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if not public.is_member() or not public.can_edit_doc('order', p_id) then
    raise exception 'Bạn không có quyền thực hiện thao tác này';
  end if;
  select * into o from orders where id = p_id for update;
  if not found or o.status <> 'moi' then raise exception 'Chỉ thao tác ghi số trên đơn nháp'; end if;

  if p_action = 'request' then
    if o.approval_state = 'can_duyet' then raise exception 'Đơn đã chờ Quản lý'; end if;
    perform set_config('app.bypass', 'on', true);
    update orders set approval_state = 'can_duyet', approval_note = 'Đề nghị ghi số',
      approval_by = null, approval_at = null where id = p_id;
    perform set_config('app.bypass', 'off', true);
    insert into messages (model, res_id, res_name, kind, body)
    values ('order', p_id, o.code || ' · ' || o.partner_name, 'note', 'Đề nghị ghi số');
    insert into notifications (profile_id, model, res_id, res_name, kind, body, author_id)
    select id, 'order', p_id, o.code || ' · ' || o.partner_name, 'note', 'Đề nghị ghi số đơn ' || o.code, auth.uid()
      from profiles where active and role in ('admin', 'quan_ly');
  elsif p_action = 'approve' then
    perform public.approve_order_price(p_id, true, v_note);
    perform public.set_doc_status('order', p_id, 'da_xac_nhan');
  elsif p_action in ('reject', 'revise') then
    if v_note = '' then raise exception 'Ghi lý do hoặc nội dung cần sửa'; end if;
    perform public.approve_order_price(p_id, false,
      case p_action when 'revise' then 'Yêu cầu sửa đơn: ' else 'Từ chối ghi số: ' end || v_note);
  else
    raise exception 'Thao tác ghi số không hợp lệ';
  end if;
end $$;

revoke execute on function public.review_order_recording(bigint, text, text) from public, anon;
grant execute on function public.review_order_recording(bigint, text, text) to authenticated;

select public.trial_setup();

commit;
