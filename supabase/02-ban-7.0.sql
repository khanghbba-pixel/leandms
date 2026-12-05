
-- =====================================================================
-- Bản 7.0 (05/12/2026): làm theo rà soát 05/12 (RA-SOAT-05-12.md)
-- SQL là bản chuẩn của mọi quy tắc nghiệp vụ; bản chạy thử (js/store.js) làm theo đúng các quy tắc này.
-- 1. Kho theo vị trí / lô, chi tiết thao tác (save_picking_ops), chuyển kho nội bộ
-- 2. Ghi chứng từ chỉ qua hàm máy chủ (save_doc, set_doc_status): nhân viên không sửa thẳng tổng tiền, dòng hàng, trạng thái
-- 3. Khoá kỳ cho đơn mua; giữ giá vốn đơn đã xuất kho; giá vốn dòng đơn mua gồm ship, chiết khấu, thuế
-- 4. Hạn mức chiết khấu có cả chính sách chiết khấu; điều kiện chi hoa hồng tính cả phiếu thu chưa gắn đơn
-- 5. Vá S2, S3 (BAO-MAT-6.7.md), chặn hai người sửa đè nhau
-- Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 0. Sửa lỗi bản 6.7: trigger nhật ký hệ thống trùng tên "<bảng>_audit" đã thay mất trigger ghi người tạo / người sửa ----------
-- Hậu quả: created_by / updated_by bị bỏ trống, nhân viên tạo đơn bị RLS chặn. Đổi tên trigger nhật ký thành "<bảng>_nhatky", gắn lại set_audit
do $$ declare t text; begin
  foreach t in array array['profiles','customers','suppliers','products','product_categories','brands','pricelists','pricelist_items','discount_rules',
                           'orders','purchases','pickings','stock_counts','payments','period_closings','app_settings','agents','commission_plans','locations','warranty_claims',
                           'sales_visits','sales_targets','payroll_runs','inventory_counts'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    if exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = t || '_audit' and tgfoid = 'public.audit_row()'::regprocedure) then
      execute format('drop trigger %I on public.%I', t || '_audit', t);
    end if;
    if to_regprocedure('public.audit_row()') is not null and t <> 'inventory_counts' then
      execute format('drop trigger if exists %I on public.%I', t || '_nhatky', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_nhatky', t);
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'updated_by')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'created_by')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'updated_at')
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'created_at') then
      execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit()', t || '_audit', t);
    end if;
  end loop;
end $$;

-- ---------- 1. Kho theo vị trí / lô ----------
alter table public.pickings drop constraint if exists pickings_type_check;
alter table public.pickings add constraint pickings_type_check check (type in ('nhap','xuat','noi_bo'));
alter table public.stock_moves add column if not exists location_id bigint references public.locations(id) on delete set null;
alter table public.stock_moves add column if not exists lot text not null default '';
alter table public.count_items add column if not exists location_id bigint references public.locations(id) on delete set null;
alter table public.count_items add column if not exists lot text not null default '';
alter table public.count_items add column if not exists counted_at timestamptz;
create index if not exists stock_moves_loc_idx on public.stock_moves (product_id, location_id, lot);

-- Chi tiết thao tác (như stock.move.line của Odoo): sản phẩm + vị trí + lô + số lượng của 1 phiếu
create table if not exists public.picking_ops (
  id bigint generated always as identity primary key,
  doc_id bigint not null references public.pickings(id) on delete cascade,
  product_id bigint not null references public.products(id) on delete cascade,
  location_id bigint not null references public.locations(id),
  dest_location_id bigint references public.locations(id),
  lot text not null default '',
  qty numeric(12,2) not null check (qty > 0)
);
create index if not exists picking_ops_doc_idx on public.picking_ops (doc_id);
alter table public.picking_ops enable row level security;
drop policy if exists picking_ops_select on public.picking_ops;
create policy picking_ops_select on public.picking_ops for select to authenticated using (public.is_member());
revoke all on public.picking_ops from anon;
revoke insert, update, delete on public.picking_ops from authenticated;
grant select on public.picking_ops to authenticated;

-- Vị trí mặc định: cài đặt default_location_id, không có thì vị trí đang dùng đầu tiên
create or replace function public.def_loc() returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(
    (select l.id from app_settings s join locations l on l.id::text = (s.value #>> '{}') where s.key = 'default_location_id'),
    (select id from locations where active order by id limit 1),
    (select id from locations order by id limit 1));
$$;
-- Sổ kho cũ (trước bản 7.0) chưa có vị trí: gán vị trí mặc định
update public.stock_moves set location_id = public.def_loc() where location_id is null;
update public.count_items set location_id = public.def_loc() where location_id is null;

-- Tồn theo sản phẩm, và (nếu truyền) theo vị trí, lô
create or replace function public.onhand(p_product bigint, p_loc bigint default null, p_lot text default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0) from stock_moves
  where product_id = p_product and (p_loc is null or location_id = p_loc) and (p_lot is null or lot = p_lot);
$$;

-- Đặt lại dòng nhu cầu; số lượng từng sản phẩm đổi thì bỏ chi tiết thao tác cũ (sẽ phân bổ lại)
create or replace function public.set_picking_lines(p_id bigint, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text; v_new text;
begin
  select string_agg(product_id || ':' || round(q, 4), ',' order by product_id) into v_old
    from (select product_id, sum(qty) q from picking_items where doc_id = p_id and product_id is not null group by product_id) x;
  select string_agg(pid || ':' || round(q, 4), ',' order by pid) into v_new
    from (select (l->>'product_id')::bigint pid, sum((l->>'qty')::numeric) q from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
          where nullif(l->>'product_id', '') is not null group by 1) y;
  if v_old is distinct from v_new then delete from picking_ops where doc_id = p_id; end if;
  delete from picking_items where doc_id = p_id;
  insert into picking_items (doc_id, line_no, product_id, product_name, unit, qty, unit_cost)
  select p_id, t.ord::int, (t.l->>'product_id')::bigint, coalesce(p.name, t.l->>'product_name', ''), coalesce(p.unit, ''),
         (t.l->>'qty')::numeric, round(coalesce(nullif(t.l->>'unit_cost', '')::numeric, 0))
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as t(l, ord)
  left join products p on p.id = (t.l->>'product_id')::bigint;
end $$;

-- Tự phân bổ: nhập vào vị trí của phiếu (hàng theo lô lấy mã phiếu làm số lô); xuất lấy từ vị trí / lô đang còn hàng, lô cũ trước;
-- trả hàng đi ngược đúng vị trí, lô đã xuất / nhập; chuyển kho đi từ vị trí đi sang vị trí đến
create or replace function public.auto_ops(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pk pickings; it record; q record; v_need numeric; v_take numeric; v_out jsonb := '[]'::jsonb; v_sign int; v_def bigint := public.def_loc(); v_track text;
begin
  select * into pk from pickings where id = p_id;
  for it in select product_id, sum(qty) qty from picking_items where doc_id = p_id and product_id is not null group by product_id order by min(line_no) loop
    v_need := it.qty;
    if pk.type = 'noi_bo' then
      v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', it.product_id, 'location_id', coalesce(pk.location_id, v_def),
                 'dest_location_id', coalesce(pk.dest_location_id, v_def), 'lot', '', 'qty', v_need));
      continue;
    end if;
    if pk.reason in ('tra_ban', 'tra_mua') and pk.src_type is not null then
      v_sign := case when pk.reason = 'tra_ban' then -1 else 1 end;
      for q in select location_id, lot, sum(abs(qty)) q from stock_moves
                where src_type = pk.src_type and src_id = pk.src_id and product_id = it.product_id and sign(qty) = v_sign
                group by location_id, lot order by min(id) loop
        exit when v_need <= 0;
        v_take := least(q.q, v_need); v_need := v_need - v_take;
        v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', it.product_id, 'location_id', coalesce(q.location_id, v_def), 'lot', q.lot, 'qty', v_take));
      end loop;
    end if;
    if v_need > 0 and pk.type = 'nhap' then
      select tracking into v_track from products where id = it.product_id;
      v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', it.product_id, 'location_id', coalesce(pk.location_id, v_def),
                 'lot', case when v_track = 'lot' then pk.code else '' end, 'qty', v_need));
      continue;
    end if;
    if v_need > 0 then
      for q in select location_id, lot, sum(qty) q from stock_moves
                where product_id = it.product_id and (pk.location_id is null or location_id = pk.location_id)
                group by location_id, lot having sum(qty) > 0 order by lot, location_id loop
        exit when v_need <= 0.000000001;
        v_take := least(q.q, v_need); v_need := v_need - v_take;
        v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', it.product_id, 'location_id', q.location_id, 'lot', q.lot, 'qty', v_take));
      end loop;
      if v_need > 0.000000001 then
        v_out := v_out || jsonb_build_array(jsonb_build_object('product_id', it.product_id, 'location_id', coalesce(pk.location_id, v_def), 'lot', '', 'qty', v_need));
      end if;
    end if;
  end loop;
  return v_out;
end $$;

create or replace function public.set_ops(p_id bigint, p_ops jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from picking_ops where doc_id = p_id;
  insert into picking_ops (doc_id, product_id, location_id, dest_location_id, lot, qty)
  select p_id, (o->>'product_id')::bigint, coalesce(nullif(o->>'location_id', '')::bigint, public.def_loc()), nullif(o->>'dest_location_id', '')::bigint,
         trim(coalesce(o->>'lot', '')), (o->>'qty')::numeric
  from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) o where coalesce(nullif(o->>'qty', '')::numeric, 0) > 0;
end $$;

-- Chi tiết thao tác phải khớp nhu cầu từng sản phẩm; hàng theo lô phải có số lô; chuyển kho cần 2 vị trí khác nhau
create or replace function public.check_ops(p_id bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare it record; v_got numeric; pk pickings;
begin
  select * into pk from pickings where id = p_id;
  for it in select i.product_id, min(i.product_name) product_name, sum(i.qty) qty, min(p.tracking) tracking
              from picking_items i left join products p on p.id = i.product_id where i.doc_id = p_id and i.product_id is not null group by i.product_id loop
    select coalesce(sum(qty), 0) into v_got from picking_ops where doc_id = p_id and product_id = it.product_id;
    if abs(v_got - it.qty) > 0.000000001 then
      raise exception 'Chi tiết thao tác của "%" là %, khác nhu cầu %. Sửa lại cho khớp hoặc bấm "Tự phân bổ".', it.product_name, v_got, it.qty;
    end if;
    if it.tracking = 'lot' and exists (select 1 from picking_ops where doc_id = p_id and product_id = it.product_id and lot = '') then
      raise exception '"%" theo dõi theo lô: nhập số lô cho từng dòng chi tiết.', it.product_name;
    end if;
  end loop;
  if pk.type = 'noi_bo' and exists (select 1 from picking_ops where doc_id = p_id and (dest_location_id is null or dest_location_id = location_id)) then
    raise exception 'Chuyển kho cần vị trí đi và vị trí đến khác nhau';
  end if;
end $$;

-- Xác nhận phiếu: ghi sổ kho theo chi tiết thao tác; hàng nhập cập nhật giá vốn bình quân gia quyền (Odoo AVCO).
-- Xuất bán: giá vốn trên dòng đơn bán = giá vốn lúc xuất kho thật (không phải lúc lập báo giá)
create or replace function public.validate_picking(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare pk record; it record; op record; v_onhand numeric; v_old numeric; v_cost numeric;
begin
  select * into pk from pickings where id = p_id for update;
  if pk.status not in ('nhap','san_sang') then raise exception 'Phiếu đã được xử lý'; end if;
  if not exists (select 1 from picking_ops where doc_id = p_id) then perform public.set_ops(p_id, public.auto_ops(p_id)); end if;
  perform public.check_ops(p_id);
  for it in select product_id, min(product_name) product_name, sum(qty) qty,
                   case when bool_and(unit_cost > 0) then sum(qty * unit_cost) / nullif(sum(qty), 0) else 0 end unit_cost
              from picking_items where doc_id = p_id and product_id is not null group by product_id order by min(line_no) loop
    select cost into v_old from products where id = it.product_id for update;
    v_onhand := public.onhand(it.product_id);
    if pk.type = 'nhap' then
      v_cost := case when it.unit_cost > 0 then it.unit_cost else v_old end;
      update products set cost = round(case when v_onhand > 0 and v_onhand + it.qty > 0
          then (v_onhand * v_old + it.qty * v_cost) / (v_onhand + it.qty) else v_cost end)
       where id = it.product_id;
    else
      v_cost := v_old;
    end if;
    update picking_items set unit_cost = round(v_cost) where doc_id = p_id and product_id = it.product_id;
    if pk.src_type = 'order' and pk.reason = 'ban' then
      update order_items set unit_cost = round(v_cost) where doc_id = pk.src_id and product_id = it.product_id;
    end if;
    for op in select * from picking_ops where doc_id = p_id and product_id = it.product_id order by id loop
      if pk.type in ('xuat', 'noi_bo') then
        insert into stock_moves (product_id, product_name, qty, unit_cost, kind, picking_id, ref_code, src_type, src_id, src_code, note, created_by, location_id, lot)
        values (it.product_id, it.product_name, -op.qty, round(v_cost), pk.reason, pk.id, pk.code, pk.src_type, pk.src_id, pk.src_code, pk.note, auth.uid(), op.location_id, op.lot);
      end if;
      if pk.type in ('nhap', 'noi_bo') then
        insert into stock_moves (product_id, product_name, qty, unit_cost, kind, picking_id, ref_code, src_type, src_id, src_code, note, created_by, location_id, lot)
        values (it.product_id, it.product_name, op.qty, round(v_cost), pk.reason, pk.id, pk.code, pk.src_type, pk.src_id, pk.src_code, pk.note, auth.uid(),
                case when pk.type = 'noi_bo' then op.dest_location_id else op.location_id end, op.lot);
      end if;
    end loop;
  end loop;
  update pickings set status = 'hoan_tat', done_at = now() where id = p_id;
end $$;

-- Cân phiếu kho theo trạng thái chứng từ gốc (khoá dòng chứng từ: hai lượt gọi cùng lúc không hoàn kho hai lần).
-- Đơn mua: tiền hàng tính theo từng dòng đã làm tròn (giống app)
create or replace function public.sync_doc_stock(p_type text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  d record; v_sign int; v_active boolean; v_wait boolean;
  v_main_t text; v_main_r text; v_rev_t text; v_rev_r text;
  v_main jsonb; v_rev jsonb; v_all jsonb; v_pend bigint; v_new bigint;
  v_k numeric := 1; v_sub numeric; v_extra numeric;
begin
  if auth.uid() is not null and not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_type = 'order' then
    select id, code, status, partner_name, order_date, null::date as expected_date into d from orders where id = p_id for update;
    v_sign := -1; v_active := d.status in ('dang_giao','hoan_tat'); v_wait := d.status = 'da_xac_nhan';
    v_main_t := 'xuat'; v_main_r := 'ban'; v_rev_t := 'nhap'; v_rev_r := 'tra_ban';
  else
    select id, code, status, partner_name, order_date, expected_date into d from purchases where id = p_id for update;
    v_sign := 1; v_active := d.status = 'da_nhan'; v_wait := d.status = 'da_dat';
    v_main_t := 'nhap'; v_main_r := 'mua'; v_rev_t := 'xuat'; v_rev_r := 'tra_mua';
  end if;
  if d.id is null then return; end if;
  if p_type = 'purchase' then
    select coalesce(sum(round(qty * price * (1 - discount / 100))), 0) into v_sub from purchase_items where doc_id = p_id;
    select shipping_fee - discount + case when coalesce((select value from app_settings where key = 'vat_in_cost'), 'true'::jsonb) <> 'false'::jsonb then vat_amount else 0 end
      into v_extra from purchases where id = p_id;
    if v_sub > 0 then v_k := (v_sub + coalesce(v_extra, 0)) / v_sub; end if;
  end if;

  with items as (
    select product_id, qty, round(qty * price * (1 - discount / 100)) as amt from order_items where p_type = 'order' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
    union all
    select product_id, qty, round(qty * price * (1 - discount / 100)) * v_k as amt from purchase_items where p_type = 'purchase' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
  ), want as (
    select product_id, sum(qty) q, sum(amt) / nullif(sum(qty), 0) avgp from items group by product_id
  ), have as (
    select product_id, sum(qty) q from stock_moves where src_type = p_type and src_id = p_id group by product_id
  ), diff as (
    select coalesce(w.product_id, h.product_id) product_id,
           (case when v_active then coalesce(w.q, 0) else 0 end) * v_sign - coalesce(h.q, 0) dq,
           coalesce(w.avgp, 0) avgp
    from want w full join have h on h.product_id = w.product_id
  )
  select
    jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', abs(dq), 'unit_cost', case when p_type = 'purchase' then avgp else 0 end)) filter (where dq * v_sign > 0),
    jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', abs(dq), 'unit_cost', 0)) filter (where dq * v_sign < 0)
  into v_main, v_rev from diff where abs(dq) > 0.000000001;

  select id into v_pend from pickings where src_type = p_type and src_id = p_id and status = 'san_sang' order by id limit 1;
  if v_main is not null then
    if v_pend is null then v_pend := new_picking(v_main_t, v_main_r, p_type, p_id, d.code, d.partner_name, current_date, 'san_sang'); end if;
    perform set_picking_lines(v_pend, v_main);
    perform validate_picking(v_pend);
  end if;
  if v_rev is not null then
    v_new := new_picking(v_rev_t, v_rev_r, p_type, p_id, d.code, d.partner_name, current_date, 'san_sang',
                         case when d.status = 'huy' then 'Hoàn kho do huỷ ' || d.code else 'Điều chỉnh theo ' || d.code end);
    perform set_picking_lines(v_new, v_rev);
    perform validate_picking(v_new);
  end if;

  select id into v_pend from pickings where src_type = p_type and src_id = p_id and status = 'san_sang' order by id limit 1;
  if v_wait then
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', q, 'unit_cost', case when p_type = 'purchase' then avgp else 0 end))
      into v_all
      from (select product_id, sum(qty) q, sum(amt) / nullif(sum(qty), 0) avgp
              from (select product_id, qty, round(qty * price * (1 - discount / 100)) as amt from order_items where p_type = 'order' and doc_id = p_id and product_id is not null and not public.is_service(product_id)
                    union all select product_id, qty, round(qty * price * (1 - discount / 100)) * v_k from purchase_items where p_type = 'purchase' and doc_id = p_id and product_id is not null and not public.is_service(product_id)) x
             group by product_id) y;
    if v_all is not null then
      if v_pend is null then
        v_pend := new_picking(v_main_t, v_main_r, p_type, p_id, d.code, d.partner_name,
                              case when p_type = 'purchase' then coalesce(d.expected_date, d.order_date) else d.order_date end, 'san_sang');
      end if;
      perform set_picking_lines(v_pend, v_all);
    end if;
  elsif v_pend is not null then
    update pickings set status = 'huy' where id = v_pend;
  end if;
end $$;

-- Sửa chi tiết thao tác của 1 phiếu (hoặc "auto" = tự phân bổ)
create or replace function public.save_picking_ops(p_id bigint, p_ops jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare pk pickings;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_id for update;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.status not in ('nhap','san_sang') then raise exception 'Phiếu đã xử lý, không sửa chi tiết được'; end if;
  if pk.src_type is not null then
    if not public.can_edit_doc(pk.src_type, pk.src_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  elsif not (public.is_manager() or pk.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  perform public.set_ops(p_id, case when jsonb_typeof(p_ops) = 'string' then public.auto_ops(p_id) else coalesce(p_ops, '[]'::jsonb) end);
end $$;

-- Phiếu nhập / xuất khác, chuyển kho nội bộ (không gắn chứng từ). Dòng trùng sản phẩm được gộp
create or replace function public.save_picking(p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p_head->>'id', '')::bigint; pk record; v_out jsonb; v_items jsonb; v_type text := p_head->>'type'; v_reason text := p_head->>'reason';
  v_loc bigint := nullif(p_head->>'location_id', '')::bigint; v_dest bigint := nullif(p_head->>'dest_location_id', '')::bigint;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Phiếu cần ít nhất 1 dòng hàng'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i where coalesce(nullif(i->>'qty', '')::numeric, 0) <= 0) then raise exception 'Số lượng phải lớn hơn 0'; end if;
  if v_type = 'nhap' and v_reason <> 'nhap_khac' then raise exception 'Lý do nhập không hợp lệ'; end if;
  if v_type = 'xuat' and v_reason not in ('hang_hong','qua_tang','noi_bo','xuat_khac','bao_hanh') then raise exception 'Lý do xuất không hợp lệ'; end if;
  if v_type = 'noi_bo' and v_reason <> 'chuyen_kho' then raise exception 'Lý do chuyển kho không hợp lệ'; end if;
  if v_type not in ('nhap','xuat','noi_bo') then raise exception 'Loại phiếu không hợp lệ'; end if;
  if v_type = 'noi_bo' and (v_loc is null or v_dest is null or v_loc = v_dest) then raise exception 'Chuyển kho cần vị trí đi và vị trí đến khác nhau'; end if;
  select jsonb_agg(jsonb_build_object('product_id', pid, 'product_name', nm, 'qty', q, 'unit_cost', case when q > 0 then v / q else 0 end) order by o)
    into v_items
    from (select min(pid) pid, min(nm) nm, sum(q) q, sum(q * uc) v, min(ord) o
            from (select nullif(i->>'product_id', '') pid, i->>'product_name' nm, (i->>'qty')::numeric q,
                         coalesce(nullif(i->>'unit_cost', '')::numeric, 0) uc, ord,
                         coalesce(nullif(i->>'product_id', ''), 'n:' || coalesce(i->>'product_name', '')) k
                    from jsonb_array_elements(p_items) with ordinality as t(i, ord)) x
           group by k) g;
  if v_id is null then
    v_id := new_picking(v_type, v_reason, null, null, '', p_head->>'partner_name', nullif(p_head->>'pick_date', '')::date, 'nhap', p_head->>'note');
  else
    select * into pk from pickings where id = v_id for update;
    if pk.id is null or pk.src_type is not null or pk.status <> 'nhap' then raise exception 'Chỉ sửa được phiếu khác đang nháp'; end if;
    if not (public.is_manager() or pk.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    update pickings set reason = v_reason, partner_name = coalesce(p_head->>'partner_name', ''),
      pick_date = coalesce(nullif(p_head->>'pick_date', '')::date, pick_date), note = coalesce(p_head->>'note', '') where id = v_id;
  end if;
  update pickings set location_id = v_loc, dest_location_id = v_dest where id = v_id;
  perform set_picking_lines(v_id, v_items);
  if p_head ? 'ops' and jsonb_typeof(p_head->'ops') = 'array' then perform public.set_ops(v_id, p_head->'ops'); end if;
  select to_jsonb(p) into v_out from pickings p where id = v_id;
  return v_out;
end $$;

-- ---------- 2. Kiểm kê theo vị trí / lô ----------
-- Số đếm không đổi so với lần lưu trước thì giữ số tồn hệ thống của lúc đếm; chỉ người tạo hoặc Quản lý sửa phiếu nháp
create or replace function public.save_count(p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p_head->>'id', '')::bigint; c record; v_out jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if v_id is null then
    insert into stock_counts (count_date, note) values (coalesce(nullif(p_head->>'count_date', '')::date, current_date), coalesce(p_head->>'note', ''))
    returning id into v_id;
  else
    select * into c from stock_counts where id = v_id for update;
    if c.id is null or c.status <> 'nhap' then raise exception 'Chỉ sửa được phiếu kiểm kê nháp'; end if;
    if not (public.is_manager() or c.created_by = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    update stock_counts set count_date = coalesce(nullif(p_head->>'count_date', '')::date, count_date), note = coalesce(p_head->>'note', note) where id = v_id;
  end if;
  create temp table if not exists _old_count (product_id bigint, location_id bigint, lot text, counted_qty numeric, system_qty numeric, counted_at timestamptz) on commit drop;
  delete from _old_count;
  insert into _old_count select product_id, location_id, lot, counted_qty, system_qty, counted_at from count_items where doc_id = v_id;
  delete from count_items where doc_id = v_id;
  insert into count_items (doc_id, line_no, product_id, product_name, unit, location_id, lot, system_qty, counted_qty, counted_at, unit_cost)
  select v_id, t.ord::int, p.id, p.name, p.unit, l.loc, l.lot,
         case when o.counted_at is not null and l.cq is not null and o.counted_qty = l.cq then o.system_qty else public.onhand(p.id, l.loc, l.lot) end,
         l.cq,
         case when l.cq is null then null when o.counted_at is not null and o.counted_qty = l.cq then o.counted_at else now() end,
         p.cost
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as t(i, ord)
  cross join lateral (select coalesce(nullif(t.i->>'location_id', '')::bigint, public.def_loc()) loc, trim(coalesce(t.i->>'lot', '')) lot,
                             nullif(t.i->>'counted_qty', '')::numeric cq) l
  join products p on p.id = (t.i->>'product_id')::bigint
  left join _old_count o on o.product_id = p.id and o.location_id = l.loc and o.lot = l.lot;
  select to_jsonb(s) into v_out from stock_counts s where id = v_id;
  return v_out;
end $$;

-- Áp dụng: chênh lệch = số đếm - tồn hệ thống lúc đếm; giao dịch phát sinh sau lúc đếm giữ nguyên
create or replace function public.count_action(p_id bigint, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare c record; it record; v_sys numeric; v_cost numeric;
begin
  select * into c from stock_counts where id = p_id for update;
  if c.id is null then raise exception 'Không tìm thấy phiếu kiểm kê'; end if;
  if c.status <> 'nhap' then raise exception 'Phiếu đã xử lý'; end if;
  if p_action = 'apply' then
    if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    for it in select * from count_items where doc_id = p_id and counted_qty is not null order by line_no loop
      v_sys := case when it.counted_at is null then public.onhand(it.product_id, it.location_id, it.lot) else it.system_qty end;
      select cost into v_cost from products where id = it.product_id;
      update count_items set system_qty = v_sys, unit_cost = v_cost where id = it.id;
      if abs(it.counted_qty - v_sys) > 0.000000001 then
        insert into stock_moves (product_id, product_name, qty, unit_cost, kind, count_id, ref_code, note, created_by, location_id, lot)
        values (it.product_id, it.product_name, it.counted_qty - v_sys, v_cost, 'kiem_ke', c.id, c.code, c.note, auth.uid(), it.location_id, it.lot);
      end if;
    end loop;
    update stock_counts set status = 'da_ap_dung', applied_at = now() where id = p_id;
  elsif p_action = 'cancel' then
    if not (public.is_manager() or (public.is_member() and c.created_by = auth.uid())) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    update stock_counts set status = 'huy' where id = p_id;
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
end $$;

-- ---------- 3. Khoá kỳ đơn mua (trước đây chỉ khoá đơn bán và phiếu thu chi) ----------
create or replace function public.purchases_lock() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'nhap' then perform public.check_lock(old.order_date); end if;
    return old;
  end if;
  if (old.status = 'da_nhan') <> (new.status = 'da_nhan') then
    perform public.check_lock(old.order_date); perform public.check_lock(new.order_date);
  end if;
  if old.status <> 'nhap' and (old.total is distinct from new.total or old.order_date is distinct from new.order_date) then
    perform public.check_lock(old.order_date); perform public.check_lock(new.order_date);
  end if;
  return new;
end $$;
drop trigger if exists purchases_lock on public.purchases;
create trigger purchases_lock before update or delete on public.purchases for each row execute function public.purchases_lock();

-- ---------- 4. Hạn mức chiết khấu: bảng giá của khách, không khớp quy tắc nào thì chính sách chiết khấu (giống giao diện) ----------
create or replace function public.pricelist_hit_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  with recursive pl as (
    select coalesce((select c.pricelist_id from customers c join pricelists x on x.id = c.pricelist_id and x.active where c.id = p_customer),
                    (select id from pricelists where is_default and active order by id limit 1)) as id
  ), p as (select id, price, brand_id, categ_id from products where id = p_product),
  anc as (
    select c.id, c.parent_id, 1 as up from product_categories c join p on c.id = p.categ_id
    union all
    select c.id, c.parent_id, anc.up + 1 from product_categories c join anc on c.id = anc.parent_id where anc.up < 50
  )
  select greatest(0, least(100, case r.compute when 'pct' then r.value
      when 'fixed' then case when p.price > 0 then (1 - r.value / p.price) * 100 else 0 end
      else case when p.price > 0 then r.value / p.price * 100 else 0 end end))
  from pricelist_items r cross join pl cross join p
  left join anc on r.apply = 'categ' and anc.id = r.categ_id
  where r.pricelist_id = pl.id and r.compute <> 'promo' and p_qty >= r.min_qty
    and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date)
    and (r.apply = 'all' or (r.apply = 'brand' and r.brand_id = p.brand_id) or (r.apply = 'categ' and anc.id is not null) or (r.apply = 'product' and r.product_id = p.id))
  order by case r.apply when 'product' then 0 when 'categ' then 1 when 'brand' then 2 else 3 end, anc.up nulls last, r.min_qty desc, r.sequence, r.id limit 1;
$$;
create or replace function public.line_rule_pct(p_customer bigint, p_product bigint, p_qty numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(public.pricelist_hit_pct(p_customer, p_product, p_qty, p_date),
    (select max(percent) from discount_rules r where r.active and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date)
       and ((r.kind = 'khach' and p_customer is not null and r.customer_id = p_customer)
         or (r.kind = 'san_pham' and p_product is not null and r.product_id = p_product)
         or (r.kind = 'so_luong' and p_product is not null and (r.product_id is null or r.product_id = p_product) and p_qty >= r.min_qty))), 0);
$$;
create or replace function public.order_rule_pct(p_amount numeric, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(max(percent), 0) from discount_rules r where r.kind = 'don_hang' and r.active and p_amount >= r.min_amount
    and (r.from_date is null or p_date >= r.from_date) and (r.to_date is null or p_date <= r.to_date);
$$;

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
  elsif not v_over and o.approval_state = 'can_duyet' then
    update orders set approval_state = null, approval_note = '' where id = p_id;
  end if;
  perform set_config('app.bypass', 'off', true);
end $$;

-- ---------- 5. Lưu chứng từ: chạy quyền chủ, tự kiểm quyền và mọi chốt chặn ----------
create or replace function public.save_doc(p_type text, p_head jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id bigint := nullif(p_head->>'id', '')::bigint;
  v_ship numeric := coalesce(nullif(p_head->>'shipping_fee', '')::numeric, 0);
  v_disc numeric := coalesce(nullif(p_head->>'discount', '')::numeric, 0);
  v_vat numeric := greatest(round(coalesce(nullif(p_head->>'vat_amount', '')::numeric, 0)), 0);
  v_vat_in numeric; v_k numeric := 1;
  v_sub numeric; v_out jsonb; v_old jsonb; v_new boolean := nullif(p_head->>'id', '') is null;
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
      delete from order_items where doc_id = v_id;
    else
      delete from purchase_items where doc_id = v_id;
    end if;
  end if;

  if p_type = 'order' then
    insert into order_items (doc_id, line_no, product_id, product_name, unit, qty, price, discount, price_rule, unit_cost)
    select v_id, t.ord::int, nullif(t.i->>'product_id','')::bigint, trim(t.i->>'product_name'), coalesce(t.i->>'unit',''),
           (t.i->>'qty')::numeric, coalesce(nullif(t.i->>'price','')::numeric, 0), round(coalesce(nullif(t.i->>'discount','')::numeric, 0), 8), left(coalesce(t.i->>'price_rule', ''), 200),
           coalesce((v_keep->>(t.i->>'product_id'))::numeric, (select cost from products p where p.id = nullif(t.i->>'product_id','')::bigint), 0)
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

-- Đổi trạng thái chứng từ (trước đây giao diện ghi thẳng bảng). Nhân viên chỉ đi tới; lùi trạng thái, mở lại đơn huỷ: Quản lý
create or replace function public.set_doc_status(p_type text, p_id bigint, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if not public.can_edit_doc(p_type, p_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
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
end $$;
-- lost_reason chỉ đổi qua hàm hệ thống; set_doc_status được phép xoá lý do mất đơn khi mở lại đơn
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
  if tg_op = 'UPDATE' and old.status = 'moi' and new.status not in ('moi','huy') and old.approval_state = 'can_duyet' then
    if not public.is_manager() then raise exception 'Đơn có giá ngoài chính sách đang chờ Quản lý duyệt, chưa chốt được.'; end if;
    new.approval_state := 'duyet'; new.approval_by := auth.uid(); new.approval_at := now();
  end if;
  if tg_op = 'UPDATE' and new.status <> 'huy' and old.status = 'huy' then new.lost_reason := ''; end if;
  return new;
end $$;

-- ---------- 6. Điều kiện chi hoa hồng: số đã thu của đơn tính như công nợ (phiếu không gắn đơn trừ vào đơn cũ nhất còn nợ, trừ hoàn tiền) ----------
create or replace function public.order_paid(p_order bigint) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare o orders; v_pool numeric; r record; v_left numeric; v_use numeric; v_direct numeric;
begin
  select * into o from orders where id = p_order;
  if o.id is null then return 0; end if;
  select coalesce(sum(case when direction = 'thu' then amount else -amount end), 0) into v_direct from payments where order_id = p_order;
  if o.partner_id is null then return v_direct; end if;
  select coalesce(sum(case when direction = 'thu' then amount else -amount end), 0) into v_pool from payments where customer_id = o.partner_id and order_id is null;
  if v_pool <= 0 then return v_direct; end if;
  for r in select x.id, x.total, (select coalesce(sum(case when p.direction = 'thu' then p.amount else -p.amount end), 0) from payments p where p.order_id = x.id) paid
             from orders x where x.partner_id = o.partner_id and x.status in ('da_xac_nhan','dang_giao','hoan_tat') order by x.order_date, x.id loop
    v_left := r.total - r.paid;
    if v_left <= 0 then continue; end if;
    v_use := least(v_left, v_pool);
    if r.id = p_order then return r.paid + v_use; end if;
    v_pool := v_pool - v_use;
    exit when v_pool <= 0;
  end loop;
  return v_direct;
end $$;

create or replace function public.pay_commissions(p_line_ids bigint[], p_head jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_total numeric := 0; v_name text; v_n int; v_pay record; l record;
begin
  if not public.is_manager() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select count(distinct coalesce(profile_id::text, 'a' || agent_id)), min(recipient_name) into v_n, v_name
    from order_commissions where id = any(p_line_ids);
  if coalesce(v_n, 0) = 0 then raise exception 'Chưa chọn dòng hoa hồng nào'; end if;
  if v_n <> 1 then raise exception 'Mỗi lần chi cho 1 người hưởng'; end if;
  for l in select c.*, o.status, o.total, o.code from order_commissions c join orders o on o.id = c.doc_id where c.id = any(p_line_ids) for update of c loop
    if l.payment_id is not null then raise exception 'Có dòng đã chi rồi'; end if;
    if l.status not in ('da_xac_nhan','dang_giao','hoan_tat') then raise exception 'Có dòng thuộc đơn chưa xác nhận hoặc đã huỷ'; end if;
    if public.order_paid(l.doc_id) < l.total - 0.5 then raise exception 'Đơn % chưa thu đủ tiền, chưa chi hoa hồng được', l.code; end if;
    v_total := v_total + public.comm_amount((select c from order_commissions c where c.id = l.id));
  end loop;
  if v_total <= 0 then raise exception 'Tổng hoa hồng bằng 0'; end if;
  insert into payments (pay_date, direction, category, partner_name, amount, method, note)
  values (coalesce(nullif(p_head->>'pay_date', '')::date, current_date), 'chi', 'hoa_hong', v_name, v_total,
          coalesce(nullif(p_head->>'method', ''), 'chuyen_khoan'), coalesce(nullif(p_head->>'note', ''), 'Chi hoa hồng ' || array_length(p_line_ids, 1) || ' đơn'))
  returning * into v_pay;
  update order_commissions c set paid_amount = public.comm_amount(c), paid_at = now(), payment_id = v_pay.id where c.id = any(p_line_ids);
  return to_jsonb(v_pay);
end $$;

-- ---------- 7. Phân quyền ----------
-- S1: chứng từ, dòng hàng, trạng thái chỉ ghi qua save_doc / set_doc_status (đã kiểm quyền, hạn mức, khoá kỳ). Quản lý vẫn xoá chứng từ trực tiếp
revoke insert, update on public.orders, public.purchases from authenticated;
revoke insert, update, delete on public.order_items, public.purchase_items from authenticated;

-- S2: nhân viên chỉ đọc đơn mua của mình, phiếu thu chi liên quan khách; chốt sổ (số liệu lời lỗ) chỉ Quản lý
drop policy if exists purchases_select on public.purchases;
create policy purchases_select on public.purchases for select to authenticated using (public.is_manager() or (public.is_member() and created_by = auth.uid()));
drop policy if exists purchase_items_select on public.purchase_items;
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (public.is_manager() or (public.is_member() and exists (select 1 from purchases p where p.id = doc_id and p.created_by = auth.uid())));
drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using (public.is_manager() or (public.is_member() and (category in ('ban_hang','hoan_khach') or created_by = auth.uid())));
drop policy if exists period_closings_select on public.period_closings;
create policy period_closings_select on public.period_closings for select to authenticated using (public.is_manager());

-- S3: phiếu thu của nhân viên chỉ gắn đơn của mình; bảo hành chỉ người tạo, người được giao, Quản lý sửa;
--     người tạo hoạt động do máy chủ ghi; chỉ bỏ theo dõi của chính mình (Quản lý bỏ được của người khác)
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check (public.is_member() and created_by = auth.uid() and (
    public.is_manager() and category <> 'hoa_hong'
    or (direction = 'thu' and category = 'ban_hang' and (order_id is null or exists (
        select 1 from orders o where o.id = order_id and (o.created_by = auth.uid() or o.salesperson_id = auth.uid()))))));
drop policy if exists warranty_update on public.warranty_claims;
create policy warranty_update on public.warranty_claims for update to authenticated
  using (public.is_manager() or (public.is_member() and (created_by = auth.uid() or assigned_to = auth.uid()) and status not in ('da_tra','tu_choi','huy')))
  with check (public.is_member());
create or replace function public.activities_owner() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.created_by := coalesce(auth.uid(), new.created_by); new.created_at := now();
  else new.created_by := old.created_by; new.created_at := old.created_at; end if;
  return new;
end $$;
drop trigger if exists activities_owner on public.activities;
create trigger activities_owner before insert or update on public.activities for each row execute function public.activities_owner();
drop policy if exists followers_rw on public.followers;
drop policy if exists followers_sel on public.followers;
create policy followers_sel on public.followers for select to authenticated using (public.is_member());
drop policy if exists followers_ins on public.followers;
create policy followers_ins on public.followers for insert to authenticated with check (public.is_member() and (profile_id = auth.uid() or public.is_manager()));
drop policy if exists followers_upd on public.followers;
create policy followers_upd on public.followers for update to authenticated using (public.is_member() and (profile_id = auth.uid() or public.is_manager())) with check (public.is_member() and (profile_id = auth.uid() or public.is_manager()));
drop policy if exists followers_del on public.followers;
create policy followers_del on public.followers for delete to authenticated using (public.is_member() and (profile_id = auth.uid() or public.is_manager()));

-- Cần hỗ trợ: chỉ người lập, nhân viên bán hàng của đơn, Quản lý
create or replace function public.request_order_help(p_id bigint, p_reason text, p_note text, p_to uuid) returns void language plpgsql security definer set search_path = public as $$
declare o orders; v_to uuid;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into o from orders where id = p_id;
  if not found then raise exception 'Không tìm thấy đơn'; end if;
  if not (public.is_manager() or o.created_by = auth.uid() or o.salesperson_id = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if p_reason not in ('gia','ton_kho','giao_hang','cong_no','ky_thuat','khac') then raise exception 'Chọn vướng mắc'; end if;
  v_to := coalesce(p_to, (select id from profiles where role = 'quan_ly' and active order by created_at limit 1));
  if not exists (select 1 from profiles where id = v_to and active) then raise exception 'Người hỗ trợ không hợp lệ'; end if;
  perform set_config('app.bypass', 'on', true);
  update orders set help_reason = p_reason, help_note = left(coalesce(p_note, ''), 500), help_to = v_to, help_at = now(), help_by = auth.uid() where id = p_id;
  perform set_config('app.bypass', 'off', true);
  insert into activities (model, res_id, res_name, type, summary, note, due_date, user_id)
  values ('order', p_id, o.code || ' · ' || o.partner_name, 'todo', 'Hỗ trợ: ' || p_reason, coalesce(p_note, ''), current_date, v_to);
  insert into followers (model, res_id, profile_id) values ('order', p_id, v_to) on conflict do nothing;
  insert into messages (model, res_id, res_name, kind, body) values ('order', p_id, o.code || ' · ' || o.partner_name, 'note', 'Cần hỗ trợ (' || p_reason || ')' || coalesce(': ' || nullif(trim(p_note), ''), ''));
end $$;

-- Hàm gọi từ giao diện / hàm nội bộ
do $$ declare f text; begin
  foreach f in array array['public.save_doc(text, jsonb, jsonb)','public.set_doc_status(text, bigint, text)','public.save_picking(jsonb, jsonb)',
                           'public.save_picking_ops(bigint, jsonb)','public.save_count(jsonb, jsonb)','public.count_action(bigint, text)',
                           'public.pay_commissions(bigint[], jsonb)','public.request_order_help(bigint, text, text, uuid)','public.order_paid(bigint)',
                           'public.def_loc()','public.onhand(bigint, bigint, text)','public.line_rule_pct(bigint, bigint, numeric, date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Trước đây phải cho gọi vì save_doc chạy quyền người gọi; nay save_doc chạy quyền chủ nên thu lại
  foreach f in array array['public.sync_doc_stock(text, bigint)','public.apply_order_commissions(bigint, jsonb, boolean)','public.mark_price_approval(bigint)',
                           'public.validate_picking(bigint)','public.set_picking_lines(bigint, jsonb)','public.auto_ops(bigint)','public.set_ops(bigint, jsonb)',
                           'public.check_ops(bigint)','public.pricelist_hit_pct(bigint, bigint, numeric, date)','public.order_rule_pct(numeric, date)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
