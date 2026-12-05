-- =====================================================================
-- LeanDMS bản 8.9 (05/12/2026): đơn gắn theo nhân viên phụ trách khách, nhãn "Đã chốt", vòng đời 60 / 90 ngày
--   1. Đơn bán lấy nhân viên bán = người phụ trách khách:
--      - Quản lý tạo đơn không chọn nhân viên, hoặc máy chủ ghi thẳng: lấy người phụ trách khách.
--      - Đơn đang có (chưa huỷ) mà khách đã có người phụ trách: đổi 1 lần theo người phụ trách.
--        Hoa hồng chưa chi của đơn đó chuyển theo; hoa hồng đã chi giữ nguyên.
--   2. Trạng thái da_xac_nhan hiện "Đã chốt" (trước là "Đơn bán") trên Telegram.
--   3. Vòng đời: trên 60 ngày không mua = Ngủ đông, trên 90 ngày = Mất giao dịch (trước 90 / 180).
-- Chạy SAU 01 → 09. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- =====================================================================

-- ---------- 1. Nhân viên bán hàng ----------
create or replace function public.guard_salesperson() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('app.bypass', true) = 'on' then return new; end if;
  if public.is_manager() then
    if tg_op = 'INSERT' then
      new.salesperson_id := coalesce(new.salesperson_id, (select salesperson_id from customers where id = new.partner_id), new.created_by, auth.uid());
    end if;
    return new;
  end if;
  -- Nhân viên tạo đơn: ghi cho chính mình. Không có phiên đăng nhập (máy chủ ghi thẳng): theo người phụ trách khách, rồi người tạo
  if tg_op = 'INSERT' then
    new.salesperson_id := coalesce(auth.uid(), (select salesperson_id from customers where id = new.partner_id), new.created_by);
  elsif new.salesperson_id is distinct from old.salesperson_id then raise exception 'Chỉ Quản lý đổi được nhân viên bán hàng';
  end if;
  return new;
end $$;

do $$
declare n_ord int; n_com int;
begin
  perform set_config('app.bypass', 'on', true);
  -- Hoa hồng chưa chi đang ghi cho nhân viên bán cũ: chuyển sang người phụ trách
  update public.order_commissions oc
     set profile_id = c.salesperson_id, recipient_name = coalesce(p.full_name, oc.recipient_name)
    from public.orders o join public.customers c on c.id = o.partner_id left join public.profiles p on p.id = c.salesperson_id
   where oc.doc_id = o.id and oc.recipient_type = 'nhan_vien' and oc.payment_id is null
     and c.salesperson_id is not null and o.status <> 'huy'
     and oc.profile_id is not distinct from coalesce(o.salesperson_id, o.created_by)
     and oc.profile_id is distinct from c.salesperson_id;
  get diagnostics n_com = row_count;
  update public.orders o set salesperson_id = c.salesperson_id
    from public.customers c
   where c.id = o.partner_id and c.salesperson_id is not null and o.status <> 'huy'
     and o.salesperson_id is distinct from c.salesperson_id;
  get diagnostics n_ord = row_count;
  perform set_config('app.bypass', 'off', true);
  raise notice 'Đơn đổi nhân viên bán: %, dòng hoa hồng chuyển theo: %', n_ord, n_com;
end $$;

-- ---------- 2. Nhãn trạng thái trên Telegram ----------
create or replace function public.tg_status_label(p_status text) returns text
language sql immutable as $$
  select case p_status when 'moi' then 'Báo giá' when 'da_xac_nhan' then 'Đã chốt' when 'dang_giao' then 'Đã xuất kho'
    when 'hoan_tat' then 'Đã giao' when 'huy' then 'Đã huỷ' else p_status end;
$$;

-- ---------- 3. Vòng đời khách: 60 / 90 ngày ----------
create or replace function public.customer_lifecycle_calc(p_id bigint) returns text language plpgsql stable security definer set search_path = public as $$
declare v_n int; v_first date; v_last date; v_cycle numeric; v_since int; v_since_first int;
begin
  select count(distinct order_date), min(order_date), max(order_date) into v_n, v_first, v_last
    from orders where partner_id = p_id and status in ('da_xac_nhan','dang_giao','hoan_tat');
  if coalesce(v_n, 0) = 0 then return 'tiem_nang'; end if;
  v_since := current_date - v_last; v_since_first := current_date - v_first;
  v_cycle := case when v_n > 1 then round((v_last - v_first)::numeric / (v_n - 1)) else 0 end;
  if v_since > 90 then return 'mat'; end if;
  if v_since > 60 then return 'ngu_dong'; end if;
  if v_since_first <= 30 then return 'moi'; end if;
  if v_since > greatest(coalesce(nullif(v_cycle, 0), 30) * 1.5, 30) then return 'nguy_co'; end if;
  return 'dang_mua';
end $$;
revoke execute on function public.customer_lifecycle_calc(bigint) from public, anon;
grant execute on function public.customer_lifecycle_calc(bigint) to authenticated;
