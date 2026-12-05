-- =====================================================================
-- LeanDMS × Telegram, chặng 2 (bot nền) + hàng chờ câu tự do (chặng 5)
-- Chạy SAU 01-tao-bang.sql và 02-ban-7.0.sql. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Không định nghĩa lại hàm lõi (save_doc, set_doc_status, picking_ops, order_paid...), chỉ đọc.
--
-- Nội dung:
--   1. Bảng: tg_links (tài khoản ↔ chat), tg_link_codes (mã liên kết 1 lần), tg_config (group bảng tin),
--      tg_updates (chống xử lý trùng), tg_inbox (câu tự do chờ Claude Code), tg_outbox (tin chờ gửi)
--   2. Hàm cho app (người đã đăng nhập): tạo mã liên kết, xem / huỷ liên kết
--   3. Hàm cho bot (chỉ service_role, Edge Function telegram-bot gọi): tra cứu theo quyền người hỏi
--   4. Bảng tin group khi đơn được chốt / huỷ, nhắc giao hàng mỗi sáng
-- Quyền xem trong bot giống app: chưa có record rule (mọi thành viên xem mọi đơn, khách, số đã bán);
-- access right theo vai trò vẫn giữ (doanh thu công ty, đặt group, duyệt giá chỉ Quản lý).
-- =====================================================================

-- ---------- 1. Bảng ----------
create table if not exists public.tg_links (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  chat_id     bigint not null unique,
  tg_username text not null default '',
  linked_at   timestamptz not null default now()
);
create table if not exists public.tg_link_codes (
  code       text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default now() + interval '15 minutes',
  used_at    timestamptz
);
create table if not exists public.tg_config (key text primary key, value text not null default '');
create table if not exists public.tg_updates (update_id bigint primary key, received_at timestamptz not null default now());
create table if not exists public.tg_inbox (
  id          bigint generated always as identity primary key,
  chat_id     bigint not null,
  profile_id  uuid references public.profiles(id) on delete set null,
  body        text not null,
  status      text not null default 'cho' check (status in ('cho','dang_xu_ly','da_tra_loi','bo_qua')),
  reply       text not null default '',
  created_at  timestamptz not null default now(),
  answered_at timestamptz
);
create index if not exists tg_inbox_status_idx on public.tg_inbox (status, created_at);
create table if not exists public.tg_outbox (
  id           bigint generated always as identity primary key,
  chat_id      bigint not null,
  body         text not null,
  parse_mode   text not null default '' check (parse_mode in ('','HTML')),
  reply_markup jsonb,
  status       text not null default 'cho' check (status in ('cho','dang_gui','da_gui','loi')),
  tries        int not null default 0,
  not_before   timestamptz not null default now(),
  error        text not null default '',
  dedupe_key   text unique,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index if not exists tg_outbox_status_idx on public.tg_outbox (status, not_before);

-- Không ai đọc / ghi thẳng các bảng này từ giao diện, trừ xem liên kết của chính mình
alter table public.tg_links      enable row level security;
alter table public.tg_link_codes enable row level security;
alter table public.tg_config     enable row level security;
alter table public.tg_updates    enable row level security;
alter table public.tg_inbox      enable row level security;
alter table public.tg_outbox     enable row level security;
revoke all on public.tg_links, public.tg_link_codes, public.tg_config, public.tg_updates, public.tg_inbox, public.tg_outbox from anon, authenticated;
grant select on public.tg_links to authenticated;
drop policy if exists tg_links_select on public.tg_links;
create policy tg_links_select on public.tg_links for select to authenticated
  using (public.is_member() and (profile_id = auth.uid() or public.is_manager()));

-- ---------- 2. Hàm cho app ----------
-- Tạo mã liên kết (15 phút, dùng 1 lần). Quản lý tạo được cho thành viên khác.
create or replace function public.tg_link_code(p_profile uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_target uuid := coalesce(p_profile, auth.uid()); v_code text;
begin
  if not public.is_member() then raise exception 'Chưa đăng nhập'; end if;
  if v_target <> auth.uid() and not public.is_manager() then raise exception 'Chỉ Quản lý được tạo mã cho người khác'; end if;
  if not exists (select 1 from profiles where id = v_target and active) then raise exception 'Tài khoản không còn hoạt động'; end if;
  -- Còn mật khẩu tạm thì phải đổi trong app trước (đọc qua jsonb để chạy được cả khi cột chưa có)
  if coalesce((select (to_jsonb(p)->>'must_change_password')::boolean from profiles p where p.id = auth.uid()), false) then
    raise exception 'Đổi mật khẩu tạm trong LeanDMS trước rồi mới liên kết Telegram';
  end if;
  delete from tg_link_codes where profile_id = v_target or expires_at < now() - interval '1 day';
  -- 10 ký tự chữ + số (bỏ 0, O, 1, I, L cho khỏi nhầm), ~50 bit ngẫu nhiên
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b, i) % 31), 1), '' order by i)
    into v_code
    from (select decode(md5(gen_random_uuid()::text || clock_timestamp()::text), 'hex') b) s, generate_series(0, 9) i;
  insert into tg_link_codes (code, profile_id, created_by) values (v_code, v_target, auth.uid());
  return v_code;
end $$;

create or replace function public.tg_unlink(p_profile uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_target uuid := coalesce(p_profile, auth.uid());
begin
  if not public.is_member() then raise exception 'Chưa đăng nhập'; end if;
  if v_target <> auth.uid() and not public.is_manager() then raise exception 'Chỉ Quản lý được huỷ liên kết của người khác'; end if;
  delete from tg_links where profile_id = v_target;
  return found;
end $$;

-- ---------- 3. Hàm cho bot (service_role) ----------
-- Người đang chat là ai. Tài khoản bị khoá thì coi như chưa liên kết.
create or replace function public.tg_actor(p_chat bigint) returns profiles
language sql stable security definer set search_path = public as $$
  select p.* from tg_links l join profiles p on p.id = l.profile_id where l.chat_id = p_chat and p.active;
$$;

create or replace function public.tg_whoami(p_chat bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when a.id is null then null
    else jsonb_build_object('profile_id', a.id, 'name', a.full_name, 'role', a.role) end
  from (select (public.tg_actor(p_chat)).*) a;
$$;

-- Chống xử lý trùng: Telegram gửi lại update khi không nhận được 200. Trả false nếu đã xử lý.
create or replace function public.tg_seen(p_update bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into tg_updates (update_id) values (p_update) on conflict do nothing;
  if not found then return false; end if;
  delete from tg_updates where received_at < now() - interval '3 days';
  return true;
end $$;

create or replace function public.tg_bind(p_code text, p_chat bigint, p_username text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c tg_link_codes; v_name text;
begin
  select * into c from tg_link_codes where code = upper(trim(coalesce(p_code, ''))) for update;
  if c.code is null or c.used_at is not null or c.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'Mã không đúng hoặc đã hết hạn. Tạo mã mới trong LeanDMS.');
  end if;
  select full_name into v_name from profiles where id = c.profile_id and active;
  if v_name is null then return jsonb_build_object('ok', false, 'reason', 'Tài khoản không còn hoạt động.'); end if;
  delete from tg_links where chat_id = p_chat or profile_id = c.profile_id;
  insert into tg_links (profile_id, chat_id, tg_username) values (c.profile_id, p_chat, coalesce(p_username, ''));
  update tg_link_codes set used_at = now() where code = c.code;
  return jsonb_build_object('ok', true, 'name', v_name);
end $$;

create or replace function public.tg_unbind(p_chat bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin delete from tg_links where chat_id = p_chat; return found; end $$;

-- Nhãn trạng thái đơn bán, giống app
create or replace function public.tg_status_label(p_status text) returns text
language sql immutable as $$
  select case p_status when 'moi' then 'Báo giá' when 'da_xac_nhan' then 'Đơn bán' when 'dang_giao' then 'Đã xuất kho'
    when 'hoan_tat' then 'Đã giao' when 'huy' then 'Đã huỷ' else p_status end;
$$;

-- Đơn của tôi: đơn mình là NV bán hàng hoặc người lập, mới nhất trước
create or replace function public.tg_my_orders(p_chat bigint, p_limit int default 8) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat);
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  return coalesce((select jsonb_agg(x order by x->>'date' desc, (x->>'id')::bigint desc) from (
    select jsonb_build_object('id', o.id, 'code', o.code, 'date', o.order_date, 'partner', o.partner_name,
      'status', public.tg_status_label(o.status), 'total', o.total,
      'paid', case when o.status in ('moi','huy') then 0 else public.order_paid(o.id) end) x
    from orders o
    where o.salesperson_id = a.id or o.created_by = a.id
    order by o.order_date desc, o.id desc limit least(greatest(coalesce(p_limit, 8), 1), 20)) s), '[]'::jsonb);
end $$;

-- Tra 1 đơn theo mã. Chưa có record rule (giống app: mọi thành viên xem mọi đơn), chỉ cần đã liên kết.
create or replace function public.tg_order(p_chat bigint, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); o orders; v_sp text; v_paid numeric;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  select * into o from orders where upper(code) = upper(trim(coalesce(p_code, '')));
  if o.id is null then return null; end if;
  select full_name into v_sp from profiles where id = o.salesperson_id;
  v_paid := case when o.status in ('moi','huy') then 0 else public.order_paid(o.id) end;
  return jsonb_build_object('code', o.code, 'date', o.order_date, 'partner', o.partner_name, 'salesperson', coalesce(v_sp, ''),
    'status', public.tg_status_label(o.status), 'total', o.total, 'paid', v_paid,
    'left', case when o.status in ('moi','huy') then 0 else greatest(o.total - v_paid, 0) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'qty', i.qty, 'unit', i.unit, 'amount', i.amount) order by i.line_no, i.id)
                       from order_items i where i.doc_id = o.id), '[]'::jsonb),
    'pickings', coalesce((select jsonb_agg(jsonb_build_object('code', k.code, 'date', k.pick_date,
                       'status', case k.status when 'nhap' then 'Nháp' when 'san_sang' then 'Sẵn sàng' when 'hoan_tat' then 'Đã xuất' else 'Đã huỷ' end) order by k.id)
                       from pickings k where k.src_type = 'order' and k.src_id = o.id and k.type = 'xuat'), '[]'::jsonb));
end $$;

-- Tồn kho theo tên / mã hàng (tối đa 10 dòng). Không trả giá vốn.
create or replace function public.tg_stock(p_chat bigint, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_q text := trim(coalesce(p_q, ''));
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('sku', p.sku, 'name', p.name, 'unit', p.unit, 'qty', public.onhand(p.id), 'min', p.min_qty) x
    from products p
    where p.active and (p.name ilike '%' || v_q || '%' or p.sku ilike '%' || v_q || '%')
    order by (p.sku ilike v_q) desc, p.name limit 10) s), '[]'::jsonb);
end $$;

-- Công nợ khách, cùng công thức với app (js/core.js D.calc.ledger):
-- đơn bán đã xác nhận / đã xuất kho / đã giao, trừ phiếu thu bán hàng, cộng lại phiếu chi hoàn tiền khách.
-- Mọi thành viên thấy mọi khách (chưa có record rule, giống app).
create or replace function public.tg_debt(p_chat bigint, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_q text := trim(coalesce(p_q, ''));
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by (x->>'balance')::numeric desc) from (
    select jsonb_build_object('name', c.name,
      'balance', coalesce((select sum(o.total) from orders o where o.partner_id = c.id and o.status in ('da_xac_nhan','dang_giao','hoan_tat')), 0)
               - coalesce((select sum(case when p.direction = 'thu' then p.amount else -p.amount end) from payments p
                           where p.customer_id = c.id and p.category in ('ban_hang','hoan_khach')), 0),
      'open_orders', (select count(*) from orders o where o.partner_id = c.id and o.status in ('da_xac_nhan','dang_giao'))) x
    from customers c
    where (c.name ilike '%' || v_q || '%' or c.phone like '%' || v_q || '%')
    limit 8) s), '[]'::jsonb);
end $$;

-- Doanh số tháng của tôi (đơn đã xác nhận trở đi, theo ngày đơn)
create or replace function public.tg_my_sales(p_chat bigint, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat);
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Ho_Chi_Minh')::date))::date;
  v_to date := (v_from + interval '1 month')::date;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  return (select jsonb_build_object('month', to_char(v_from, 'MM/YYYY'), 'orders', count(*), 'revenue', coalesce(sum(o.total), 0),
      'collected', coalesce(sum(public.order_paid(o.id)), 0),
      'quotes', (select count(*) from orders q where q.status = 'moi' and coalesce(q.salesperson_id, q.created_by) = a.id))
    from orders o
    where coalesce(o.salesperson_id, o.created_by) = a.id and o.status in ('da_xac_nhan','dang_giao','hoan_tat')
      and o.order_date >= v_from and o.order_date < v_to);
end $$;

-- Số lượng đã bán theo mặt hàng trong tháng (đơn đã xác nhận trở đi, theo ngày đơn).
-- Mọi thành viên xem của mọi người, tách theo NV bán (chưa có record rule).
create or replace function public.tg_product_sales(p_chat bigint, p_q text, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_q text := trim(coalesce(p_q, ''));
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Ho_Chi_Minh')::date))::date;
  v_to date := (v_from + interval '1 month')::date;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  if length(v_q) < 2 then return jsonb_build_object('month', to_char(v_from, 'MM/YYYY'), 'rows', '[]'::jsonb); end if;
  return jsonb_build_object('month', to_char(v_from, 'MM/YYYY'), 'rows', coalesce((select jsonb_agg(x order by (x->>'qty')::numeric desc) from (
    select jsonb_build_object('product', i.product_name, 'unit', coalesce(nullif(max(i.unit), ''), max(pr.unit), ''), 'staff', coalesce(p.full_name, 'Chưa gán'),
             'qty', sum(i.qty), 'revenue', sum(i.amount), 'orders', count(distinct o.id)) x
    from order_items i join orders o on o.id = i.doc_id
    left join products pr on pr.id = i.product_id
    left join profiles p on p.id = coalesce(o.salesperson_id, o.created_by)
    where o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date >= v_from and o.order_date < v_to
      and (i.product_name ilike '%' || v_q || '%' or coalesce(pr.sku, '') ilike '%' || v_q || '%')
    group by i.product_name, p.full_name
    limit 20) s), '[]'::jsonb));
end $$;

-- Doanh thu công ty: chỉ Quản lý
create or replace function public.tg_company(p_chat bigint, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat);
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Ho_Chi_Minh')::date))::date;
  v_to date := (v_from + interval '1 month')::date;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  if a.role <> 'quan_ly' then return null; end if;
  return jsonb_build_object('month', to_char(v_from, 'MM/YYYY'),
    'orders', (select count(*) from orders o where o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date >= v_from and o.order_date < v_to),
    'revenue', (select coalesce(sum(o.total), 0) from orders o where o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date >= v_from and o.order_date < v_to),
    'receivable', (select coalesce(sum(o.total), 0) from orders o where o.partner_id is not null and o.status in ('da_xac_nhan','dang_giao','hoan_tat'))
                - (select coalesce(sum(case when p.direction = 'thu' then p.amount else -p.amount end), 0) from payments p
                   where p.customer_id is not null and p.category in ('ban_hang','hoan_khach')),
    'quotes', (select count(*) from orders o where o.status = 'moi'),
    'to_ship', (select count(*) from pickings k where k.type = 'xuat' and k.status = 'san_sang'),
    'by_staff', coalesce((select jsonb_agg(x order by (x->>'revenue')::numeric desc) from (
        select jsonb_build_object('name', coalesce(p.full_name, 'Chưa gán'), 'revenue', sum(o.total), 'orders', count(*)) x
        from orders o left join profiles p on p.id = coalesce(o.salesperson_id, o.created_by)
        where o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date >= v_from and o.order_date < v_to
        group by p.full_name) s), '[]'::jsonb));
end $$;

-- Đặt group bảng tin: Quản lý gõ /bangtin trong group
create or replace function public.tg_set_group(p_chat bigint, p_group bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  -- p_chat ở đây là id người gửi (chat riêng = id người dùng trên Telegram)
  a := public.tg_actor(p_chat);
  if a.id is null or a.role <> 'quan_ly' then return false; end if;
  insert into tg_config (key, value) values ('group_chat_id', p_group::text)
    on conflict (key) do update set value = excluded.value;
  return true;
end $$;

-- Câu tự do: vào hàng chờ (tối đa 20 câu đang chờ mỗi người)
create or replace function public.tg_inbox_add(p_chat bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_chat); v_id bigint; v_wait int;
begin
  if a.id is null then raise exception 'Chưa liên kết tài khoản'; end if;
  select count(*) into v_wait from tg_inbox where chat_id = p_chat and status in ('cho','dang_xu_ly');
  if v_wait >= 20 then return jsonb_build_object('ok', false, 'waiting', v_wait); end if;
  insert into tg_inbox (chat_id, profile_id, body) values (p_chat, a.id, left(coalesce(p_text, ''), 2000)) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'waiting', v_wait + 1);
end $$;

-- Claude Code lấy câu chờ (kèm người hỏi, vai trò để chỉ tra đúng phần được xem) và đánh dấu đang xử lý.
-- MỖI LÚC CHỈ 1 CÂU đang xử lý: còn câu chưa trả lời thì không lấy câu mới. Nhờ vậy mọi lần tra cứu và câu trả lời
-- đều gắn với đúng 1 người hỏi; câu hỏi có lời dụ ("lấy số ở câu của Quản lý") không có câu nào khác để mượn quyền.
-- p_limit giữ lại cho tương thích, luôn lấy 1.
alter table public.tg_inbox add column if not exists taken_at timestamptz;
create or replace function public.tg_inbox_take(p_limit int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('tg_inbox_take'));   -- 2 máy cùng lấy thì lần lượt
  -- câu lấy ra quá 30 phút chưa trả lời (máy tắt giữa chừng) thì trả lại hàng chờ
  update tg_inbox set status = 'cho' where status = 'dang_xu_ly' and taken_at < now() - interval '30 minutes';
  if exists (select 1 from tg_inbox where status = 'dang_xu_ly') then return '[]'::jsonb; end if;
  with t as (
    update tg_inbox set status = 'dang_xu_ly', taken_at = now()
    where id in (select id from tg_inbox where status = 'cho' order by id limit 1 for update skip locked)
    returning *)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'chat_id', t.chat_id, 'name', p.full_name, 'role', p.role,
                   'text', t.body, 'at', t.created_at) order by t.id), '[]'::jsonb)
    into v from t left join profiles p on p.id = t.profile_id;
  return v;
end $$;

-- Người hỏi của 1 câu đang xử lý. Trợ lý tra cứu theo câu hỏi (inbox_id), không tự chọn chat_id,
-- để câu hỏi có lời dụ ("tra bằng chat của Quản lý") cũng không vượt quyền người hỏi.
create or replace function public.tg_inbox_chat(p_id bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select chat_id from tg_inbox where id = p_id and status = 'dang_xu_ly';
$$;

-- Trả lời 1 câu: ghi lại và đưa vào hàng gửi
create or replace function public.tg_inbox_answer(p_id bigint, p_reply text, p_skip boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare i tg_inbox;
begin
  select * into i from tg_inbox where id = p_id for update;
  if i.id is null or i.status <> 'dang_xu_ly' then return false; end if;   -- chỉ trả lời câu đang xử lý
  update tg_inbox set status = case when p_skip then 'bo_qua' else 'da_tra_loi' end, reply = coalesce(p_reply, ''), answered_at = now() where id = p_id;
  if coalesce(trim(p_reply), '') <> '' then
    insert into tg_outbox (chat_id, body) values (i.chat_id, left(p_reply, 4000));
  end if;
  return true;
end $$;

-- Hàng gửi: lấy tin đến hạn (khoá để 2 lượt chạy không gửi trùng), báo kết quả
create or replace function public.tg_outbox_claim(p_limit int default 20) returns setof public.tg_outbox
language sql security definer set search_path = public as $$
  update tg_outbox set status = 'dang_gui', tries = tries + 1
  where id in (select id from tg_outbox
               where (status = 'cho' and not_before <= now())
                  or (status = 'dang_gui' and not_before <= now() - interval '5 minutes')
               order by id limit least(greatest(coalesce(p_limit, 20), 1), 50) for update skip locked)
  returning *;
$$;

create or replace function public.tg_outbox_done(p_id bigint, p_ok boolean, p_error text default '', p_retry_after int default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update tg_outbox set status = 'da_gui', sent_at = now(), error = '' where id = p_id;
  elsif p_retry_after is not null then
    -- 429 hoặc lỗi tạm: gửi lại sau, tối đa 5 lần
    update tg_outbox set status = case when tries >= 5 then 'loi' else 'cho' end,
      not_before = now() + make_interval(secs => greatest(p_retry_after, 1)), error = left(coalesce(p_error, ''), 500)
    where id = p_id;
  else
    update tg_outbox set status = 'loi', error = left(coalesce(p_error, ''), 500) where id = p_id;
  end if;
end $$;

-- ---------- 4. Bảng tin và nhắc việc ----------
-- Đơn chốt / huỷ: báo group (mã đơn, khách, NV, giá trị đơn; không SĐT). Group nội bộ, thông tin công khai trong đội.
create or replace function public.tg_order_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_group text; v_sp text; v_msg text;
begin
  if new.status is not distinct from old.status then return new; end if;
  select value into v_group from tg_config where key = 'group_chat_id';
  if coalesce(v_group, '') = '' then return new; end if;
  select full_name into v_sp from profiles where id = coalesce(new.salesperson_id, new.created_by);
  v_msg := case
    when new.status = 'da_xac_nhan' and old.status = 'moi' then 'Đơn ' || new.code || ' đã chốt'
    when new.status = 'huy' and old.status <> 'moi' then 'Đơn ' || new.code || ' đã huỷ'
    when new.status = 'hoan_tat' then 'Đơn ' || new.code || ' đã giao xong'
    else null end;
  if v_msg is null then return new; end if;
  insert into tg_outbox (chat_id, body, dedupe_key)
  values (v_group::bigint, v_msg || E'\nKhách: ' || new.partner_name || E'\nNV: ' || coalesce(v_sp, 'chưa gán')
            || E'\nGiá trị: ' || replace(to_char(coalesce(new.total, 0), 'FM999G999G999G990'), ',', '.') || ' đ',
          'tin:' || new.id || ':' || new.status)
  on conflict (dedupe_key) do nothing;
  return new;
end $$;
drop trigger if exists tg_order_news on public.orders;
create trigger tg_order_news after update of status on public.orders for each row execute function public.tg_order_news();

-- Nhắc giao hàng mỗi sáng: phiếu xuất "Sẵn sàng" tới hạn của đơn mình; Quản lý nhận thêm số tổng
-- Gọi nhiều lần trong ngày vẫn chỉ nhắc 1 lần (dedupe_key theo ngày).
create or replace function public.tg_morning(p_day date default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_day date := coalesce(p_day, (now() at time zone 'Asia/Ho_Chi_Minh')::date); r record; v_n int := 0;
begin
  for r in
    select l.chat_id, p.id, p.role,
      (select string_agg('• ' || k.code || ' · ' || o.code || ' · ' || o.partner_name
                         || case when k.pick_date < v_day then ' (trễ ' || (v_day - k.pick_date) || ' ngày)' else '' end, E'\n' order by k.pick_date, k.id)
       from pickings k join orders o on o.id = k.src_id
       where k.src_type = 'order' and k.type = 'xuat' and k.status = 'san_sang' and k.pick_date <= v_day
         and (o.salesperson_id = p.id or o.created_by = p.id)) mine,
      (select count(*) from pickings k where k.type = 'xuat' and k.status = 'san_sang' and k.pick_date < v_day) late_all
    from tg_links l join profiles p on p.id = l.profile_id and p.active
  loop
    continue when r.mine is null and not (r.role = 'quan_ly' and r.late_all > 0);
    insert into tg_outbox (chat_id, body, dedupe_key)
    values (r.chat_id,
      'Chào buổi sáng. Việc giao hàng hôm nay ' || to_char(v_day, 'DD/MM') || ':'
        || coalesce(E'\n' || r.mine, E'\nKhông có phiếu xuất nào của anh/chị tới hạn.')
        || case when r.role = 'quan_ly' and r.late_all > 0 then E'\n\nToàn công ty: ' || r.late_all || ' phiếu xuất quá hạn chưa giao.' else '' end,
      'sang:' || v_day || ':' || r.id)
    on conflict (dedupe_key) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  delete from tg_outbox where status = 'da_gui' and sent_at < now() - interval '30 days';
  return v_n;
end $$;

-- ---------- 5. Bản tin sáng 9h30 / chiều 17h30 (thay nhắc giao hàng 7h) ----------
-- tg_digest gom số liệu cả đội trong 1 lần gọi; hàm máy chủ dựng tin cho từng người + group, nhờ AI viết nhận xét,
-- rồi đưa vào hàng gửi qua tg_enqueue. tg_digest_claim giữ chỗ để mỗi buổi chỉ chạy 1 lần dù cron gọi mỗi phút.
-- Doanh số theo ngày đơn, đơn đã xác nhận trở đi (giống tg_my_sales). Đã thu: phiếu thu bán hàng trong ngày, gắn đơn của người đó.
create or replace function public.tg_digest(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_day date := coalesce(p_day, (now() at time zone 'Asia/Ho_Chi_Minh')::date);
  v_m date := date_trunc('month', v_day)::date;
begin
  return jsonb_build_object(
    'day', v_day,
    -- Group "NTK · Bản tin" (group_news_chat_id, /bantin); chưa đặt thì dùng group bảng tin cũ (group_chat_id)
    'group_chat', (select nullif(value, '')::bigint from tg_config where key in ('group_news_chat_id', 'group_chat_id') and value <> '' order by key = 'group_news_chat_id' desc limit 1),
    'ship_late_all', (select count(*) from pickings k where k.type = 'xuat' and k.status = 'san_sang' and k.pick_date < v_day),
    'people', coalesce((select jsonb_agg(x order by (x->>'revenue_day')::numeric desc, (x->>'revenue_month')::numeric desc, x->>'name') from (
      select jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'role', p.role, 'chat_id', l.chat_id,
        'todo_late', (select count(*) from activities a where a.user_id = p.id and a.due_date < v_day),
        'todo_n', (select count(*) from activities a where a.user_id = p.id and a.due_date <= v_day),
        'todo', coalesce((select jsonb_agg(jsonb_build_object('type', a.type, 'summary', a.summary, 'res', a.res_name, 'late', v_day - a.due_date) order by a.due_date, a.id)
                 from (select * from activities a where a.user_id = p.id and a.due_date <= v_day order by a.due_date, a.id limit 8) a), '[]'::jsonb),
        'next_n', (select count(*) from activities a where a.user_id = p.id and a.due_date = v_day + 1),
        'next', coalesce((select jsonb_agg(jsonb_build_object('type', a.type, 'summary', a.summary, 'res', a.res_name, 'late', 0) order by a.id)
                 from (select * from activities a where a.user_id = p.id and a.due_date = v_day + 1 order by a.id limit 8) a), '[]'::jsonb),
        'ship', coalesce((select jsonb_agg(jsonb_build_object('code', k.code, 'order', o.code, 'partner', o.partner_name, 'late', greatest(v_day - k.pick_date, 0)) order by k.pick_date, k.id)
                 from pickings k join orders o on o.id = k.src_id
                 where k.src_type = 'order' and k.type = 'xuat' and k.status = 'san_sang' and k.pick_date <= v_day and coalesce(o.salesperson_id, o.created_by) = p.id), '[]'::jsonb),
        'ship_next', (select count(*) from pickings k join orders o on o.id = k.src_id
                 where k.src_type = 'order' and k.type = 'xuat' and k.status = 'san_sang' and k.pick_date = v_day + 1 and coalesce(o.salesperson_id, o.created_by) = p.id),
        'quotes', (select count(*) from orders o where o.status = 'moi' and coalesce(o.salesperson_id, o.created_by) = p.id),
        'warranty', (select count(*) from warranty_claims w where w.assigned_to = p.id and w.status not in ('da_tra', 'tu_choi', 'huy')),
        'done_acts', (select count(*) from messages m where m.kind = 'activity_done' and m.author_id = p.id and (m.created_at at time zone 'Asia/Ho_Chi_Minh')::date = v_day),
        'delivered', (select count(*) from pickings k join orders o on o.id = k.src_id
                 where k.src_type = 'order' and k.type = 'xuat' and k.status = 'hoan_tat' and (k.done_at at time zone 'Asia/Ho_Chi_Minh')::date = v_day
                   and coalesce(o.salesperson_id, o.created_by) = p.id),
        'visits', (select count(*) from sales_visits s where s.profile_id = p.id and s.visit_date = v_day),
        'orders_day', (select count(*) from orders o where coalesce(o.salesperson_id, o.created_by) = p.id and o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date = v_day),
        'revenue_day', (select coalesce(sum(o.total), 0) from orders o where coalesce(o.salesperson_id, o.created_by) = p.id and o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date = v_day),
        'revenue_month', (select coalesce(sum(o.total), 0) from orders o where coalesce(o.salesperson_id, o.created_by) = p.id and o.status in ('da_xac_nhan','dang_giao','hoan_tat') and o.order_date >= v_m and o.order_date <= v_day),
        'collected_day', (select coalesce(sum(y.amount), 0) from payments y join orders o on o.id = y.order_id
                 where y.direction = 'thu' and y.category = 'ban_hang' and y.pay_date = v_day and coalesce(o.salesperson_id, o.created_by) = p.id)
      ) x
      from profiles p left join tg_links l on l.profile_id = p.id
      where p.active) s), '[]'::jsonb));
end $$;

-- Giữ chỗ 1 buổi (vd 'bantin:sang:2026-12-05'). Trả false nếu buổi đó đã xong hoặc đang chạy (chạy dở quá 10 phút thì cho chạy lại).
create or replace function public.tg_digest_claim(p_key text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_now bigint := extract(epoch from now())::bigint;
begin
  insert into tg_config (key, value) values (p_key, 'chay:' || v_now)
  on conflict (key) do update set value = excluded.value
    where tg_config.value like 'chay:%' and split_part(tg_config.value, ':', 2)::bigint < v_now - 600;
  if not found then return false; end if;
  delete from tg_config where key like 'bantin:%' and key <> p_key and value = 'xong' and right(key, 10) < to_char(now() - interval '14 days', 'YYYY-MM-DD');
  delete from tg_outbox where status = 'da_gui' and sent_at < now() - interval '30 days';
  return true;
end $$;
create or replace function public.tg_digest_done(p_key text) returns void
language sql security definer set search_path = public as $$ update tg_config set value = 'xong' where key = p_key; $$;

-- Đưa nhiều tin vào hàng gửi; trùng dedupe_key thì bỏ qua. p_rows: [{chat_id, body, parse_mode, dedupe_key}]
create or replace function public.tg_enqueue(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into tg_outbox (chat_id, body, parse_mode, dedupe_key)
  select (r->>'chat_id')::bigint, r->>'body', coalesce(nullif(r->>'parse_mode', ''), ''), r->>'dedupe_key'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where (r->>'chat_id') is not null and coalesce(r->>'body', '') <> ''
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Quyền gọi hàm ----------
do $$
declare f text;
begin
  foreach f in array array['public.tg_link_code(uuid)','public.tg_unlink(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.tg_actor(bigint)','public.tg_whoami(bigint)','public.tg_seen(bigint)','public.tg_bind(text, bigint, text)',
      'public.tg_unbind(bigint)','public.tg_my_orders(bigint, int)','public.tg_order(bigint, text)','public.tg_stock(bigint, text)',
      'public.tg_debt(bigint, text)','public.tg_my_sales(bigint, date)','public.tg_product_sales(bigint, text, date)','public.tg_company(bigint, date)','public.tg_set_group(bigint, bigint)',
      'public.tg_inbox_add(bigint, text)','public.tg_inbox_take(int)','public.tg_inbox_chat(bigint)','public.tg_inbox_answer(bigint, text, boolean)',
      'public.tg_outbox_claim(int)','public.tg_outbox_done(bigint, boolean, text, int)','public.tg_morning(date)',
      'public.tg_digest(date)','public.tg_digest_claim(text)','public.tg_digest_done(text)','public.tg_enqueue(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
