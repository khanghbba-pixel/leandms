-- =====================================================================
-- LeanDMS × Telegram, thông báo không loãng (bản 1, 05/12/2026)
-- Chạy SAU 01, 02, 03, 04. Chạy lại nhiều lần được. Không xoá dữ liệu.
-- Khang chốt 05/12/2026:
--   - 2 group: "Việc" (tin cần bấm: duyệt giá, hoá đơn) và "Bản tin" (chỉ bot đăng, bật Chủ đề / Topics).
--   - Bản tin chia 4 chủ đề: Doanh số, Nhắc việc, Giao hàng, Cảnh báo; trao đổi dùng chủ đề General (bot đổi tên "Trao đổi chung"). Mọi tin có tiền tố [Doanh số] [Nhắc việc]...
--   - Tin thường (đơn chốt, huỷ, giao) không gửi tin mới: sửa 1 tin "Hôm nay" mỗi chủ đề (sửa tin thì điện thoại không kêu).
--   - Kêu: bản tin 9h30 / 17h30, việc cần bấm, cảnh báo. 21h tới 7h: chỉ việc gấp mới kêu (bot tự tắt tiếng phần còn lại).
-- Chưa đặt group nào thì mọi thứ chạy như 03 / 04 (tin riêng cho Quản lý, group bảng tin cũ nếu có).
-- =====================================================================

-- ---------- 1. Cột, bảng ----------
alter table public.tg_outbox add column if not exists topic text;                 -- doanh_so, nhac_viec, giao_hang, canh_bao, chung
alter table public.tg_outbox add column if not exists message_thread_id bigint;   -- chủ đề trong group Bản tin
alter table public.tg_outbox add column if not exists urgent boolean not null default false;   -- gấp: kêu cả ngoài giờ

-- Tin "Hôm nay" của từng chủ đề: 1 tin / chủ đề / ngày, bot sửa dần
create table if not exists public.tg_live (
  key        text primary key,            -- <chủ đề>:<ngày>
  topic      text not null,
  day        date not null,
  chat_id    bigint not null,
  thread_id  bigint,
  message_id bigint,
  lines      jsonb not null default '[]'::jsonb,   -- [{ref, t}], ref trùng thì thay dòng cũ
  dirty      boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.tg_live enable row level security;
revoke all on public.tg_live from anon, authenticated;

-- ---------- 2. Cấu hình ----------
create or replace function public.tg_cfg(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select nullif(value, '') from tg_config where key = p_key
$$;

-- Group Bản tin (lùi về group bảng tin cũ của 03 nếu chưa đặt) và group Việc
create or replace function public.tg_news_chat() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(public.tg_cfg('group_news_chat_id'), public.tg_cfg('group_chat_id'))::bigint
$$;
create or replace function public.tg_work_chat() returns bigint
language sql stable security definer set search_path = public as $$ select public.tg_cfg('group_work_chat_id')::bigint $$;

create or replace function public.tg_topic_thread(p_topic text) returns bigint
language sql stable security definer set search_path = public as $$
  select public.tg_cfg('topic_' || coalesce(p_topic, ''))::bigint
$$;

create or replace function public.tg_topic_label(p_topic text) returns text
language sql immutable as $$
  select case p_topic when 'doanh_so' then 'Doanh số' when 'nhac_viec' then 'Nhắc việc' when 'giao_hang' then 'Giao hàng'
    when 'canh_bao' then 'Cảnh báo' when 'chung' then 'Chung' else coalesce(p_topic, '') end
$$;

-- Danh sách chủ đề cho lệnh /bantin (thứ tự hiện trong group, màu biểu tượng theo bảng màu Telegram cho phép)
create or replace function public.tg_topics() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_build_object('key', k, 'name', public.tg_topic_label(k), 'color', c, 'thread', public.tg_topic_thread(k)) order by o)
  from (values (1, 'doanh_so', 7322096), (2, 'nhac_viec', 13338331), (3, 'giao_hang', 9367192), (4, 'canh_bao', 16478047)) v(o, k, c)  -- trao đổi chung dùng chủ đề General có sẵn của Telegram (bot đổi tên)
$$;

-- Quản lý gõ /bantin hoặc /nhomviec trong group. p_actor = id người gõ (chat riêng = id Telegram)
create or replace function public.tg_set_group_kind(p_actor bigint, p_group bigint, p_kind text) returns boolean
language plpgsql security definer set search_path = public as $$
declare a profiles := public.tg_actor(p_actor); v_old text;
begin
  if a.id is null or a.role <> 'quan_ly' or p_kind not in ('news', 'work') then return false; end if;
  if p_kind = 'news' then
    v_old := public.tg_cfg('group_news_chat_id');
    insert into tg_config (key, value) values ('group_news_chat_id', p_group::text), ('group_chat_id', p_group::text)
      on conflict (key) do update set value = excluded.value;
    -- Đổi sang group khác thì chủ đề cũ không dùng được nữa
    if v_old is distinct from p_group::text then delete from tg_config where key like 'topic\_%'; end if;
  else
    insert into tg_config (key, value) values ('group_work_chat_id', p_group::text)
      on conflict (key) do update set value = excluded.value;
  end if;
  return true;
end $$;

create or replace function public.tg_set_topic(p_topic text, p_thread bigint) returns void
language sql security definer set search_path = public as $$
  insert into tg_config (key, value) values ('topic_' || p_topic, p_thread::text)
  on conflict (key) do update set value = excluded.value
$$;

-- ---------- 3. Hàng gửi: chủ đề, tiền tố, gấp ----------
-- Thay tg_enqueue của 03: nhận thêm topic (gắn chủ đề khi gửi vào group Bản tin) và urgent
create or replace function public.tg_enqueue(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_news bigint := public.tg_news_chat();
begin
  insert into tg_outbox (chat_id, body, parse_mode, dedupe_key, topic, message_thread_id, urgent)
  select (r->>'chat_id')::bigint, r->>'body', coalesce(nullif(r->>'parse_mode', ''), ''), r->>'dedupe_key',
         nullif(r->>'topic', ''),
         case when (r->>'chat_id')::bigint = v_news then public.tg_topic_thread(nullif(r->>'topic', '')) end,
         coalesce((r->>'urgent')::boolean, false)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where (r->>'chat_id') is not null and coalesce(r->>'body', '') <> ''
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- 4. Tin "Hôm nay" ----------
-- Thêm / thay 1 dòng vào tin Hôm nay của chủ đề. ref trùng (vd cùng 1 đơn) thì thay dòng cũ, dòng mới nhất lên cuối.
create or replace function public.tg_live_add(p_topic text, p_ref text, p_line text) returns void
language plpgsql security definer set search_path = public as $$
declare v_chat bigint := public.tg_news_chat(); v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; v_new jsonb;
begin
  if v_chat is null then return; end if;
  v_new := jsonb_build_object('ref', p_ref, 't', left(p_line, 200));
  insert into tg_live (key, topic, day, chat_id, thread_id, lines)
  values (p_topic || ':' || v_day, p_topic, v_day, v_chat, public.tg_topic_thread(p_topic), jsonb_build_array(v_new))
  on conflict (key) do update set
    lines = (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(tg_live.lines) x where x->>'ref' is distinct from p_ref) || v_new,
    -- Đổi group Bản tin / chủ đề giữa ngày: gửi tin Hôm nay mới ở chỗ mới
    message_id = case when tg_live.chat_id = excluded.chat_id and tg_live.thread_id is not distinct from excluded.thread_id then tg_live.message_id end,
    chat_id = excluded.chat_id, thread_id = excluded.thread_id,
    dirty = true, updated_at = now();
end $$;

-- Bot lấy các tin Hôm nay cần gửi / sửa. Nội dung dựng sẵn: tối đa 25 dòng mới nhất.
create or replace function public.tg_live_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_out jsonb := '[]'::jsonb; v_n int; v_body text;
begin
  for r in select * from tg_live where dirty for update skip locked loop
    v_n := jsonb_array_length(r.lines);
    select string_agg('• ' || (x->>'t'), E'\n' order by i) into v_body
      from jsonb_array_elements(r.lines) with ordinality t(x, i) where i > v_n - 25;
    v_out := v_out || jsonb_build_object('key', r.key, 'chat_id', r.chat_id, 'thread_id', r.thread_id, 'message_id', r.message_id,
      'text', '[' || public.tg_topic_label(r.topic) || '] Hôm nay ' || to_char(r.day, 'DD/MM')
              || ' · cập nhật ' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI')
              || case when v_n > 25 then ' · ' || v_n || ' việc, hiện 25 việc mới nhất' else '' end
              || E'\n' || coalesce(v_body, ''));
    update tg_live set dirty = false where key = r.key;
  end loop;
  return v_out;
end $$;

-- Gửi / sửa xong: lưu message_id. p_retry: lỗi tạm thì để lượt sau làm lại; p_lost: tin bị xoá thì gửi tin mới.
create or replace function public.tg_live_done(p_key text, p_message_id bigint, p_retry boolean default false, p_lost boolean default false) returns void
language sql security definer set search_path = public as $$
  update tg_live set message_id = case when p_lost then null else coalesce(p_message_id, message_id) end,
                     dirty = dirty or p_retry or p_lost
  where key = p_key
$$;

-- ---------- 5. Bảng tin đơn: thay tg_order_news của 03 ----------
-- Đơn chốt / huỷ → tin Hôm nay chủ đề Doanh số; xuất kho / giao xong → chủ đề Giao hàng. Không tin mới, không kêu.
create or replace function public.tg_order_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sp text; v_head text; v_val text;
begin
  if new.status is not distinct from old.status then return new; end if;
  select full_name into v_sp from profiles where id = coalesce(new.salesperson_id, new.created_by);
  v_head := new.code || ' · ' || new.partner_name;
  v_val := public.tg_vnd(new.total);
  if new.status = 'da_xac_nhan' and old.status = 'moi' then
    perform public.tg_live_add('doanh_so', 'o' || new.id, v_head || ' · ' || coalesce(v_sp, 'chưa gán') || ' · ' || v_val || ': đã chốt');
  elsif new.status = 'huy' and old.status <> 'moi' then
    perform public.tg_live_add('doanh_so', 'o' || new.id, v_head || ' · ' || v_val || ': đã huỷ');
  elsif new.status = 'dang_giao' then
    perform public.tg_live_add('giao_hang', 'o' || new.id, v_head || ': đã xuất kho, đang giao');
  elsif new.status = 'hoan_tat' then
    perform public.tg_live_add('giao_hang', 'o' || new.id, v_head || ': giao xong');
  end if;
  return new;
end $$;
drop trigger if exists tg_order_news on public.orders;
create trigger tg_order_news after update of status on public.orders for each row execute function public.tg_order_news();

-- ---------- 6. Duyệt giá: thay tg_order_approval_news của 04 ----------
-- Có group Việc: 1 tin [Duyệt] vào group (ai đã liên kết vai Quản lý bấm cũng được, máy chủ kiểm quyền).
-- Chưa có group Việc: tin riêng cho từng Quản lý như 04. Kết quả vẫn gửi riêng người bán.
create or replace function public.tg_order_approval_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sp text; v_lines text; v_more int; v_by text; v_debt numeric; v_late int; v_body text; v_kb jsonb; m record;
  v_seller uuid := coalesce(new.salesperson_id, new.created_by); v_work bigint := public.tg_work_chat();
begin
  if new.approval_state is not distinct from old.approval_state then return new; end if;
  select full_name into v_sp from profiles where id = v_seller;
  if new.approval_state = 'can_duyet' then
    select string_agg('• ' || x.product_name || ' × ' || trim_scale(x.qty)::text
                      || case when coalesce(x.discount, 0) > 0 then ' · CK ' || trim_scale(x.discount)::text || '%' else '' end, E'\n' order by x.line_no)
      into v_lines from (select * from order_items where doc_id = new.id order by line_no limit 6) x;
    select greatest(count(*) - 6, 0) into v_more from order_items where doc_id = new.id;
    -- Công nợ hiện tại của khách (cùng công thức tg_debt) và đơn cũ nhất còn nợ
    select coalesce((select sum(o.total) from orders o where o.partner_id = new.partner_id and o.status in ('da_xac_nhan','dang_giao','hoan_tat')), 0)
         - coalesce((select sum(case when p.direction = 'thu' then p.amount else -p.amount end) from payments p
                     where p.customer_id = new.partner_id and p.category in ('ban_hang','hoan_khach')), 0) into v_debt;
    select max((now() at time zone 'Asia/Ho_Chi_Minh')::date - o.order_date) into v_late
      from orders o where o.partner_id = new.partner_id and o.status in ('da_xac_nhan','dang_giao','hoan_tat')
        and o.total > public.order_paid(o.id);
    v_body := '[Duyệt] Đơn ' || new.code || ' chờ duyệt giá' || E'\nKhách: ' || new.partner_name || E'\nNV: ' || coalesce(v_sp, 'chưa gán')
          || E'\nGiá trị: ' || public.tg_vnd(new.total)
          || coalesce(E'\nLý do: ' || nullif(new.approval_note, ''), '')
          || case when v_debt > 0 then E'\nKhách đang nợ ' || public.tg_vnd(v_debt) || coalesce(', đơn nợ lâu nhất ' || v_late || ' ngày', '') else '' end
          || coalesce(E'\n\n' || v_lines, '') || case when v_more > 0 then E'\n… và ' || v_more || ' dòng nữa' else '' end;
    v_kb := jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(
              jsonb_build_object('text', 'Duyệt', 'callback_data', 'ap:1:' || new.id),
              jsonb_build_object('text', 'Từ chối', 'callback_data', 'ap:0:' || new.id))));
    if v_work is not null then
      insert into tg_outbox (chat_id, body, reply_markup, dedupe_key, urgent)
      values (v_work, v_body, v_kb, 'duyet:' || new.id || ':nhom:' || coalesce(new.approval_sig, ''), true)
      on conflict (dedupe_key) do nothing;
    else
      for m in select l.chat_id from tg_links l join profiles p on p.id = l.profile_id
               where p.role = 'quan_ly' and p.active and p.id is distinct from v_seller loop
        insert into tg_outbox (chat_id, body, reply_markup, dedupe_key, urgent)
        values (m.chat_id, v_body, v_kb, 'duyet:' || new.id || ':' || m.chat_id || ':' || coalesce(new.approval_sig, ''), true)
        on conflict (dedupe_key) do nothing;
      end loop;
    end if;
  elsif new.approval_state in ('duyet', 'tu_choi') and old.approval_state = 'can_duyet' then
    select full_name into v_by from profiles where id = new.approval_by;
    for m in select l.chat_id from tg_links l join profiles p on p.id = l.profile_id where l.profile_id = v_seller and p.active loop
      insert into tg_outbox (chat_id, body, reply_markup, dedupe_key, urgent)
      values (m.chat_id,
        case when new.approval_state = 'duyet'
          then '[Duyệt] Đơn ' || new.code || ' đã được duyệt giá' || coalesce(' (' || v_by || ')', '')
               || case when new.status = 'moi' then E'\nBấm Chốt đơn để chuyển thành Đơn bán.' else '' end
          else '[Duyệt] Đơn ' || new.code || ' bị từ chối giá' || coalesce(' (' || v_by || ')', '')
               || E'\nSửa chiết khấu theo chính sách trong LeanDMS rồi gửi lại.' end,
        case when new.approval_state = 'duyet' and new.status = 'moi'
          then jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(
                 jsonb_build_object('text', 'Chốt đơn', 'callback_data', 'ch:' || new.id)))) end,
        'kq:' || new.id || ':' || new.approval_state || ':' || coalesce(new.approval_sig, ''), true)
      on conflict (dedupe_key) do nothing;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists tg_order_approval_news on public.orders;
create trigger tg_order_approval_news after update of approval_state on public.orders for each row execute function public.tg_order_approval_news();

-- ---------- 7. Cảnh báo tồn kho ----------
-- Bot gọi mỗi 15 phút: hàng tồn âm hoặc dưới mức tối thiểu → 1 tin [Cảnh báo] (kêu), mỗi mặt hàng tối đa 1 lần / ngày.
create or replace function public.tg_stock_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare v_chat bigint := public.tg_news_chat(); v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; v_lines text; v_keys text[]; n int;
begin
  if v_chat is null then return 0; end if;
  with low as (
    select p.id, p.sku, p.name, p.unit, public.onhand(p.id) q, coalesce(p.min_qty, 0) mn
    from products p where p.active and coalesce(p.kind, 'hang_hoa') = 'hang_hoa'),
  hit as (
    select * from low where (q < 0 or (mn > 0 and q < mn))
      and not exists (select 1 from tg_outbox o where o.dedupe_key = 'ton:' || low.id || ':' || v_day))
  select string_agg('• ' || name || ' (' || sku || '): còn ' || trim_scale(q)::text || ' ' || coalesce(unit, '')
                    || case when q < 0 then ', tồn âm' else ', dưới mức tối thiểu ' || trim_scale(mn)::text end, E'\n' order by q),
         array_agg('ton:' || id || ':' || v_day)
    into v_lines, v_keys from hit;
  if v_lines is null then return 0; end if;
  insert into tg_outbox (chat_id, body, dedupe_key, topic, message_thread_id, urgent)
  values (v_chat, '[Cảnh báo] Hàng sắp hết' || E'\n' || v_lines || E'\nMở LeanDMS › Mua hàng để đặt thêm.',
          v_keys[1], 'canh_bao', public.tg_topic_thread('canh_bao'), true)
  on conflict (dedupe_key) do nothing;
  -- Ghi khoá các mặt hàng còn lại để không báo lại trong ngày (dòng đánh dấu, không gửi)
  insert into tg_outbox (chat_id, body, dedupe_key, status, sent_at)
  select v_chat, 'đánh dấu đã báo', k, 'da_gui', now() from unnest(v_keys[2:]) k
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n + 1;
end $$;

-- ---------- Quyền gọi hàm ----------
do $$ declare f text; begin
  foreach f in array array['public.tg_cfg(text)', 'public.tg_news_chat()', 'public.tg_work_chat()', 'public.tg_topic_thread(text)', 'public.tg_topics()',
      'public.tg_set_group_kind(bigint, bigint, text)', 'public.tg_set_topic(text, bigint)', 'public.tg_enqueue(jsonb)',
      'public.tg_live_add(text, text, text)', 'public.tg_live_claim()', 'public.tg_live_done(text, bigint, boolean, boolean)', 'public.tg_stock_alerts()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
