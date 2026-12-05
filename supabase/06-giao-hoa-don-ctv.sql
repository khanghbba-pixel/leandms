-- =====================================================================
-- LeanDMS 8.4: giao theo lần, đề nghị xuất hoá đơn, nhận hoá đơn điện tử gắn đơn, bảng giá cho cộng tác viên
-- Chạy SAU 01, 02 (03, 04, 05 nếu có Telegram). Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Khang chốt 05/12/2026: hoá đơn theo từng lần giao; kế toán nhận đề nghị xuất HĐ qua Telegram;
-- thuế suất lưu theo dòng (8% đến hết 2026, 10% từ 2027 trừ khi gia hạn); giá giao CTV lấy từ bảng giá CTV do NTK duyệt.
--
-- Nội dung:
--   1. Giao theo lần: deliver_partial (nhập số thực giao, phần thiếu thành phiếu chờ lần sau);
--      sync_doc_stock (bản 7.0) sửa 2 chỗ: đơn "Đã xác nhận" đã giao 1 phần thì giữ nguyên phần đã giao, phiếu chờ = phần còn lại
--   2. Đề nghị xuất hoá đơn theo lần giao: bảng invoice_requests, request_invoice, cancel_invoice_request
--   3. Hoá đơn điện tử: einvoice_match (bot tìm đề nghị khớp), invoice_attach (gắn số HĐ + file), kho file riêng tư "hddt"
--   4. Cộng tác viên: agents.pricelist_id (bảng giá giao CTV)
--   5. app_snapshot thêm invoice_requests
-- Giả định đang dùng (đổi được bằng cài đặt): giá trên đơn bán là giá CHƯA thuế GTGT; thuế suất theo ngày giao,
-- cài đặt vat_out_rate (số) thì dùng số đó cho mọi lần giao mới.
-- =====================================================================

-- ---------- 1. Giao theo lần ----------
-- Bản 7.0 (02-ban-7.0.sql) + 2 chỗ sửa cho giao theo lần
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
  into v_main, v_rev from diff where abs(dq) > 0.000000001 and not (v_wait and p_type = 'order');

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
  if v_wait and p_type = 'order' then
    select jsonb_agg(jsonb_build_object('product_id', w.product_id, 'qty', w.q + coalesce(h.q, 0), 'unit_cost', 0))
      into v_all
      from (select product_id, sum(qty) q from order_items where doc_id = p_id and product_id is not null and not public.is_service(product_id) group by product_id) w
      left join (select product_id, sum(qty) q from stock_moves where src_type = 'order' and src_id = p_id group by product_id) h using (product_id)
     where w.q + coalesce(h.q, 0) > 0.000000001;
    if v_all is not null then
      if v_pend is null then
        v_pend := new_picking(v_main_t, v_main_r, p_type, p_id, d.code, d.partner_name, d.order_date, 'san_sang');
      end if;
      perform set_picking_lines(v_pend, v_all);
    elsif v_pend is not null then
      update pickings set status = 'huy' where id = v_pend;
    end if;
  elsif v_wait then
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

-- Giao 1 phần phiếu xuất của đơn bán. p_lines = [{product_id, qty}] là số THỰC GIAO lần này.
-- Giao đủ = như bấm "Xác nhận xuất kho" (đơn sang Đang giao). Giao thiếu: ghi sổ phần đã giao, phần còn lại thành phiếu chờ mới,
-- đơn vẫn "Đã xác nhận" tới khi giao đủ.
create or replace function public.deliver_partial(p_id bigint, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pk pickings; o orders; bad record; v_done jsonb; v_left jsonb; v_back bigint; v_n int;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_id for update;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is distinct from 'order' or pk.reason <> 'ban' then raise exception 'Chỉ giao theo lần với phiếu xuất của đơn bán'; end if;
  if pk.status <> 'san_sang' then raise exception 'Phiếu không ở trạng thái chờ'; end if;
  if not public.can_edit_doc('order', pk.src_id) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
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
end $$;

-- ---------- 2. Đề nghị xuất hoá đơn theo lần giao ----------
-- Mã số thuế của khách (in trên hoá đơn, bot dùng để khớp file HĐĐT)
alter table public.customers add column if not exists tax_code text not null default '';
create table if not exists public.invoice_requests (
  id             bigint generated always as identity primary key,
  code           text unique,
  order_id       bigint not null references public.orders(id) on delete cascade,
  picking_id     bigint references public.pickings(id) on delete set null,
  partner_id     bigint references public.customers(id) on delete set null,
  partner_name   text not null default '',
  tax_code       text not null default '',
  address        text not null default '',
  lines          jsonb not null default '[]'::jsonb,   -- [{product_id, product_name, unit, qty, price, amount, vat_rate, vat}]
  amount_untaxed numeric(16,0) not null default 0,
  vat_amount     numeric(16,0) not null default 0,
  total          numeric(16,0) not null default 0,
  status         text not null default 'cho_xuat' check (status in ('cho_xuat','da_xuat','huy')),
  note           text not null default '',
  inv_no         text not null default '',
  inv_series     text not null default '',
  inv_date       date,
  inv_tax_code   text not null default '',
  inv_untaxed    numeric(16,0),
  inv_vat        numeric(16,0),
  inv_total      numeric(16,0),
  xml_path       text not null default '',
  pdf_path       text not null default '',
  match_note     text not null default '',
  attached_via   text not null default '',
  requested_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  requested_at   timestamptz not null default now(),
  done_by        uuid references public.profiles(id) on delete set null,
  done_at        timestamptz,
  updated_at     timestamptz not null default now()
);
create unique index if not exists invoice_requests_pick_uq on public.invoice_requests (picking_id) where status <> 'huy';
create index if not exists invoice_requests_order_idx on public.invoice_requests (order_id);
create index if not exists invoice_requests_status_idx on public.invoice_requests (status);
alter table public.invoice_requests enable row level security;
drop policy if exists invoice_requests_select on public.invoice_requests;
create policy invoice_requests_select on public.invoice_requests for select to authenticated using (public.is_member());
revoke all on public.invoice_requests from anon;
revoke insert, update, delete on public.invoice_requests from authenticated;
grant select on public.invoice_requests to authenticated;

create or replace function public.invoice_code() returns trigger language plpgsql set search_path = public as $$
begin
  if new.code is null or new.code = '' then new.code := 'DN' || lpad(new.id::text, 4, '0'); end if;
  return new;
end $$;
drop trigger if exists invoice_requests_code on public.invoice_requests;
create trigger invoice_requests_code before insert on public.invoice_requests for each row execute function public.invoice_code();

-- Thuế suất GTGT đầu ra: cài đặt vat_out_rate (nếu có) hoặc 8% tới hết 2026, 10% từ 2027
create or replace function public.vat_out_rate(p_day date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(nullif((select value #>> '{}' from app_settings where key = 'vat_out_rate'), '')::numeric,
                  case when coalesce(p_day, current_date) < date '2027-01-01' then 8 else 10 end)
$$;

create or replace function public.vnd(p numeric) returns text language sql immutable as $$
  select replace(to_char(round(coalesce(p, 0)), 'FM999,999,999,999,990'), ',', '.')
$$;
create or replace function public.html_esc(p text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- Báo group Việc (kế toán ở đó). Chưa đặt group Việc: gửi riêng Quản lý đã liên kết Telegram. Chưa cài Telegram: bỏ qua.
create or replace function public.invoice_notify(p_id bigint, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare r invoice_requests; o orders; pk pickings; v_body text; v_rows jsonb; v_chat bigint;
begin
  if to_regprocedure('public.tg_enqueue(jsonb)') is null then return; end if;
  select * into r from invoice_requests where id = p_id;
  select * into o from orders where id = r.order_id;
  select * into pk from pickings where id = r.picking_id;
  if p_kind = 'new' then
    v_body := '[Hoá đơn] Đề nghị xuất HĐ <b>' || r.code || '</b>' || chr(10)
      || 'Đơn ' || public.html_esc(o.code) || coalesce(' · lần giao ' || public.html_esc(pk.code), '') || chr(10)
      || 'Khách: ' || public.html_esc(r.partner_name) || chr(10)
      || 'MST: ' || coalesce(nullif(public.html_esc(r.tax_code), ''), '(chưa có, cần bổ sung)')
      || coalesce(nullif(chr(10) || 'Địa chỉ: ' || public.html_esc(r.address), chr(10) || 'Địa chỉ: '), '') || chr(10)
      || 'Tiền hàng: ' || public.vnd(r.amount_untaxed) || chr(10) || 'Thuế GTGT: ' || public.vnd(r.vat_amount) || chr(10)
      || '<b>Tổng: ' || public.vnd(r.total) || '</b>' || chr(10)
      || 'Xuất xong gửi file XML (kèm PDF) của hoá đơn vào đây, ghi chú ' || r.code || '. Bot tự gắn vào đơn.';
  elsif p_kind = 'done' then
    v_body := '[Hoá đơn] ' || r.code || ' đã có hoá đơn số ' || public.html_esc(coalesce(nullif(r.inv_no, ''), '?'))
      || ' · ' || public.html_esc(o.code) || ' · ' || public.html_esc(r.partner_name);
  else
    v_body := '[Hoá đơn] Đã huỷ đề nghị ' || r.code || ' · ' || public.html_esc(o.code);
  end if;
  v_chat := case when to_regprocedure('public.tg_work_chat()') is not null then public.tg_work_chat() end;
  if v_chat is not null then
    v_rows := jsonb_build_array(jsonb_build_object('chat_id', v_chat, 'body', v_body, 'parse_mode', 'HTML', 'dedupe_key', 'inv:' || r.id || ':' || p_kind));
  else
    select jsonb_agg(jsonb_build_object('chat_id', l.chat_id, 'body', v_body, 'parse_mode', 'HTML', 'dedupe_key', 'inv:' || r.id || ':' || p_kind || ':' || l.chat_id))
      into v_rows from tg_links l join profiles p on p.id = l.profile_id where p.role = 'quan_ly' and p.active;
  end if;
  if v_rows is not null then perform public.tg_enqueue(v_rows); end if;
end $$;

-- Đề nghị xuất hoá đơn cho 1 lần giao đã xuất kho. Giá = giá dòng đơn sau chiết khấu dòng, chia chiết khấu cả đơn theo giá trị.
-- Lần đề nghị đầu tiên của đơn gồm thêm dịch vụ (lắp đặt, vận chuyển...) và phí giao hàng.
create or replace function public.request_invoice(p_picking bigint, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare pk pickings; o orders; c customers; r invoice_requests; v_rate numeric; v_k numeric := 1; v_first boolean; v_lines jsonb;
  v_incl boolean := coalesce((select value from app_settings where key = 'price_incl_vat'), 'false'::jsonb) = 'true'::jsonb;
begin
  if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  select * into pk from pickings where id = p_picking;
  if pk.id is null then raise exception 'Không tìm thấy phiếu kho'; end if;
  if pk.src_type is distinct from 'order' or pk.reason <> 'ban' then raise exception 'Chỉ đề nghị xuất hoá đơn cho phiếu xuất bán hàng'; end if;
  if pk.status <> 'hoan_tat' then raise exception 'Phiếu chưa xuất kho: giao xong mới đề nghị xuất hoá đơn'; end if;
  select * into o from orders where id = pk.src_id for update;
  if not (public.is_manager() or o.created_by = auth.uid() or o.salesperson_id = auth.uid()) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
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
end $$;

create or replace function public.cancel_invoice_request(p_id bigint, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r invoice_requests;
begin
  select * into r from invoice_requests where id = p_id for update;
  if r.id is null then raise exception 'Không tìm thấy đề nghị'; end if;
  if not (public.is_manager() or (public.is_member() and r.requested_by = auth.uid() and r.status = 'cho_xuat')) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  if r.status = 'huy' then return; end if;
  update invoice_requests set status = 'huy', match_note = btrim(match_note || ' Huỷ: ' || coalesce(p_reason, '')), updated_at = now() where id = p_id;
  insert into messages (model, res_id, kind, body) values ('order', r.order_id, 'note', 'Huỷ đề nghị xuất hoá đơn ' || r.code || coalesce(': ' || nullif(btrim(p_reason), ''), ''));
  perform public.invoice_notify(p_id, 'huy');
end $$;

-- ---------- 3. Hoá đơn điện tử ----------
-- Bot (service_role) tìm đề nghị khớp với file HĐĐT. p = {code, tax_code, untaxed, vat, total, inv_no}
-- Ưu tiên: mã đề nghị ghi kèm file > số hoá đơn đã gắn (PDF gửi sau XML) > MST + tiền hàng (hoặc tổng) khớp đúng 1 đề nghị chờ xuất.
create or replace function public.einvoice_match(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r invoice_requests; o orders; n int := 0; w text[] := '{}';
  v_code text := upper(btrim(coalesce(p->>'code', '')));
  v_tax text := regexp_replace(coalesce(p->>'tax_code', ''), '\D', '', 'g');
  v_no text := btrim(coalesce(p->>'inv_no', ''));
  v_u numeric := nullif(p->>'untaxed', '')::numeric; v_v numeric := nullif(p->>'vat', '')::numeric; v_t numeric := nullif(p->>'total', '')::numeric;
begin
  if v_code <> '' then
    select * into r from invoice_requests where code = v_code;
  end if;
  if r.id is null and v_no <> '' then
    select * into r from invoice_requests where inv_no = v_no and status = 'da_xuat'
       and (v_tax = '' or regexp_replace(inv_tax_code, '\D', '', 'g') in ('', v_tax)) order by done_at desc limit 1;
  end if;
  if r.id is null and v_code = '' and (v_u is not null or v_t is not null) then
    select count(*) into n from invoice_requests
     where status = 'cho_xuat' and (v_tax = '' or regexp_replace(tax_code, '\D', '', 'g') = v_tax)
       and ((v_u is not null and abs(amount_untaxed - v_u) <= 1) or (v_t is not null and abs(total - v_t) <= 1));
    if n = 1 then
      select * into r from invoice_requests
       where status = 'cho_xuat' and (v_tax = '' or regexp_replace(tax_code, '\D', '', 'g') = v_tax)
         and ((v_u is not null and abs(amount_untaxed - v_u) <= 1) or (v_t is not null and abs(total - v_t) <= 1));
    end if;
  end if;
  if r.id is null then
    return jsonb_build_object('ok', false, 'reason', case
      when v_code <> '' then 'Không có đề nghị ' || v_code || '.'
      when n > 1 then 'Có ' || n || ' đề nghị cùng mã số thuế và số tiền. Gửi lại file kèm ghi chú mã đề nghị (vd DN0001).'
      else 'Không tìm thấy đề nghị xuất hoá đơn khớp mã số thuế và số tiền. Gửi lại file kèm ghi chú mã đề nghị (vd DN0001).' end);
  end if;
  if r.status = 'huy' then return jsonb_build_object('ok', false, 'reason', 'Đề nghị ' || r.code || ' đã huỷ.'); end if;
  if v_tax <> '' and regexp_replace(r.tax_code, '\D', '', 'g') not in ('', v_tax) then w := w || ('MST trên hoá đơn ' || v_tax || ' khác MST khách ' || r.tax_code); end if;
  if v_u is not null and abs(r.amount_untaxed - v_u) > 1 then w := w || ('Tiền hàng ' || public.vnd(v_u) || ' khác đề nghị ' || public.vnd(r.amount_untaxed)); end if;
  if v_v is not null and abs(r.vat_amount - v_v) > 1 then w := w || ('Thuế ' || public.vnd(v_v) || ' khác đề nghị ' || public.vnd(r.vat_amount)); end if;
  if v_t is not null and abs(r.total - v_t) > 1 then w := w || ('Tổng ' || public.vnd(v_t) || ' khác đề nghị ' || public.vnd(r.total)); end if;
  select * into o from orders where id = r.order_id;
  return jsonb_build_object('ok', true, 'id', r.id, 'code', r.code, 'order_code', o.code, 'partner', r.partner_name, 'status', r.status, 'warn', to_jsonb(w));
end $$;

-- Gắn số hoá đơn, file XML / PDF vào đề nghị (bot gọi bằng service_role, hoặc người trong app tải file lên).
-- p = {inv_no, inv_series, inv_date, tax_code, untaxed, vat, total, xml_path, pdf_path, note, via, actor_chat}. File phải nằm trong thư mục "<id>/" của kho hddt.
-- Bot gọi bằng service_role: actor_chat = id Telegram người gửi file, phải đã liên kết tài khoản; quyền xét theo vai trò tài khoản đó như trong app.
-- Đề nghị đã có hoá đơn: chỉ Quản lý sửa số / thay file; người khác chỉ bổ sung file còn thiếu.
create or replace function public.invoice_attach(p_id bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r invoice_requests; v_was text; v_x text := coalesce(p->>'xml_path', ''); v_p text := coalesce(p->>'pdf_path', '');
  v_uid uuid := auth.uid(); v_mgr boolean; v_role text;
begin
  if v_uid is null then
    if to_regclass('public.tg_links') is null or nullif(p->>'actor_chat', '') is null then raise exception 'Không xác định được người gửi file'; end if;
    select pr.id, pr.role into v_uid, v_role from tg_links l join profiles pr on pr.id = l.profile_id
     where l.chat_id = (p->>'actor_chat')::bigint and pr.active;
    if v_uid is null then raise exception 'Người gửi chưa liên kết tài khoản LeanDMS, không gắn hoá đơn được'; end if;
    v_mgr := v_role = 'quan_ly';
  else
    if not public.is_member() then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
    v_mgr := public.is_manager();
  end if;
  select * into r from invoice_requests where id = p_id for update;
  if r.id is null then raise exception 'Không tìm thấy đề nghị'; end if;
  if r.status = 'huy' then raise exception 'Đề nghị đã huỷ'; end if;
  if (v_x <> '' and v_x not like p_id || '/%') or (v_p <> '' and v_p not like p_id || '/%') then raise exception 'Đường dẫn file không hợp lệ'; end if;
  if r.status = 'da_xuat' and not v_mgr then
    if (coalesce(btrim(p->>'inv_no'), '') not in ('', r.inv_no)) or (coalesce(btrim(p->>'inv_series'), '') not in ('', r.inv_series))
       or (v_x <> '' and r.xml_path <> '') or (v_p <> '' and r.pdf_path <> '') then
      raise exception 'Đề nghị đã có hoá đơn số %, chỉ Quản lý sửa được', coalesce(nullif(r.inv_no, ''), '(chưa rõ)');
    end if;
    p := p - 'untaxed' - 'vat' - 'total' - 'tax_code' - 'inv_date' - 'note';   -- chỉ bổ sung file, không đổi số liệu
  end if;
  v_was := r.status;
  update invoice_requests set
    inv_no       = coalesce(nullif(btrim(p->>'inv_no'), ''), inv_no),
    inv_series   = coalesce(nullif(btrim(p->>'inv_series'), ''), inv_series),
    inv_date     = coalesce(nullif(p->>'inv_date', '')::date, inv_date),
    inv_tax_code = coalesce(nullif(btrim(p->>'tax_code'), ''), inv_tax_code),
    inv_untaxed  = coalesce(nullif(p->>'untaxed', '')::numeric, inv_untaxed),
    inv_vat      = coalesce(nullif(p->>'vat', '')::numeric, inv_vat),
    inv_total    = coalesce(nullif(p->>'total', '')::numeric, inv_total),
    xml_path     = coalesce(nullif(v_x, ''), xml_path),
    pdf_path     = coalesce(nullif(v_p, ''), pdf_path),
    match_note   = coalesce(nullif(left(p->>'note', 500), ''), match_note),
    attached_via = coalesce(nullif(p->>'via', ''), attached_via),
    updated_at   = now()
  where id = p_id returning * into r;
  if r.status = 'cho_xuat' and (r.inv_no <> '' or r.xml_path <> '' or r.pdf_path <> '') then
    update invoice_requests set status = 'da_xuat', done_at = now(), done_by = v_uid where id = p_id returning * into r;
  end if;
  if v_was = 'cho_xuat' and r.status = 'da_xuat' then
    insert into messages (model, res_id, kind, body)
    values ('order', r.order_id, 'note', 'Đã nhận hoá đơn ' || coalesce(nullif(r.inv_series || ' ', ' '), '') || coalesce(nullif(r.inv_no, ''), '(chưa rõ số)') || ' cho ' || r.code
            || case when r.attached_via = 'bot' then ' qua Telegram' else '' end);
    perform public.invoice_notify(p_id, 'done');
  end if;
  return to_jsonb(r);
end $$;

-- Kho file hoá đơn riêng tư "hddt": thành viên xem và tải lên, không ai xem được qua đường dẫn công khai
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('hddt', 'hddt', false, 10485760, array['application/xml','text/xml','application/pdf','application/octet-stream'])
    on conflict (id) do nothing;
    execute 'drop policy if exists hddt_select on storage.objects';
    execute $p$create policy hddt_select on storage.objects for select to authenticated using (bucket_id = 'hddt' and public.is_member())$p$;
    execute 'drop policy if exists hddt_insert on storage.objects';
    execute $p$create policy hddt_insert on storage.objects for insert to authenticated with check (bucket_id = 'hddt' and public.is_member())$p$;
  end if;
end $$;

-- ---------- 3b. Telegram: khoá hẹn giờ tự cất vào Vault ----------
-- Bot (service_role) gọi ở bước task=setup, chép khoá LEANDMS_CRON_SECRET của chính nó vào Vault để lịch pg_cron đọc.
-- Không ai phải gõ khoá vào SQL Editor. Chỉ service_role gọi được.
create or replace function public.tg_vault_cron_secret(p_secret text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(length(p_secret), 0) < 16 then return false; end if;
  if to_regclass('vault.secrets') is null then return false; end if;
  execute 'select id from vault.secrets where name = $1' into v_id using 'leandms_cron_secret';
  if v_id is null then
    execute 'select vault.create_secret($1, $2, $3)' using p_secret, 'leandms_cron_secret', 'Khoá hẹn giờ bot Telegram (bot tự cất ở task=setup)';
  else
    execute 'select vault.update_secret($1, $2)' using v_id, p_secret;
  end if;
  return true;
end $$;
revoke execute on function public.tg_vault_cron_secret(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.tg_vault_cron_secret(text) to service_role';
  end if;
end $$;

-- ---------- 4. Cộng tác viên: bảng giá giao CTV ----------
alter table public.agents add column if not exists pricelist_id bigint references public.pricelists(id) on delete set null;

-- ---------- 5. app_snapshot thêm invoice_requests ----------
create or replace function public.app_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  tabs text[] := array['profiles','customers','suppliers','products','orders','order_items','purchases','purchase_items','pickings','picking_items',
                       'stock_counts','count_items','payments','stock_moves','period_closings','discount_rules','agents','commission_plans','order_commissions','app_settings',
                       'locations','picking_ops','brands','pricelists','pricelist_items','order_stages','customer_stages','warranty_claims','feedback','product_categories',
                       'sales_visits','sales_targets','payroll_runs','inventory_counts','activities','messages','followers','notifications','invoice_requests'];
  ords text[] := array['created_at','name','name','name','id','id','id','id','id','id',
                       'id','id','id','id','to_date','id','name','id','id','key',
                       'code','id','name','name','id','at','at','id','created_at','name',
                       'check_in_at','month','month','id','due_date','created_at','id','created_at','id'];
  out jsonb := '{}'::jsonb;
  v jsonb;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập'; end if;
  for i in 1 .. array_length(tabs, 1) loop
    if to_regclass('public.' || tabs[i]) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.%I nulls last, x.%I), ''[]''::jsonb) from public.%I x',
                   ords[i], case when tabs[i] = 'app_settings' then 'key' else 'id' end, tabs[i])
      into v;
    out := out || jsonb_build_object(tabs[i], v);
  end loop;
  return out;
end $$;
revoke execute on function public.app_snapshot() from public, anon;
grant execute on function public.app_snapshot() to authenticated;

-- ---------- Quyền gọi hàm ----------
do $$ declare f text; begin
  foreach f in array array['public.deliver_partial(bigint, jsonb)','public.request_invoice(bigint, text)','public.cancel_invoice_request(bigint, text)',
                           'public.invoice_attach(bigint, jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.einvoice_match(jsonb)','public.invoice_notify(bigint, text)','public.sync_doc_stock(text, bigint)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.einvoice_match(jsonb) to service_role';
    execute 'grant execute on function public.invoice_attach(bigint, jsonb) to service_role';
    execute 'grant select on public.invoice_requests to service_role';
  end if;
end $$;
