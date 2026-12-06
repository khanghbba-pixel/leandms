-- Bản 9.6: gộp group "Việc" vào group "Bản tin" (1 group duy nhất, có thêm chủ đề "Việc cần bấm")
--   Sau khi chạy file này, Quản lý gõ /nhomviec trong group Bản tin (đã bật Chủ đề): bot đặt group đó làm group Việc,
--   tạo chủ đề "Việc cần bấm", đăng và ghim tin có nút Tạo đơn trong chủ đề đó.
--   Từ đó tin [Duyệt] giá và [Hoá đơn] vào chủ đề "Việc cần bấm"; kế toán gửi file XML / PDF hoá đơn vào group này (chủ đề nào cũng được).
--   Chưa gõ /nhomviec trong group Bản tin (group Việc riêng như cũ, hoặc chưa có group Việc) thì mọi thứ chạy như trước.
-- Không chứa ID group hay token: ID group lấy từ lệnh gõ trong Telegram. Chạy lại không sao, không xoá dữ liệu.

-- 1. Nhãn chủ đề mới
create or replace function public.tg_topic_label(p_topic text) returns text
language sql immutable as $$
  select case p_topic when 'doanh_so' then 'Doanh số' when 'nhac_viec' then 'Nhắc việc' when 'giao_hang' then 'Giao hàng'
    when 'canh_bao' then 'Cảnh báo' when 'viec' then 'Việc cần bấm' when 'chung' then 'Chung' else coalesce(p_topic, '') end
$$;

-- 2. Đã gộp chưa: group Việc trùng group Bản tin
create or replace function public.tg_merged() returns boolean
language sql stable security definer set search_path = public as $$
  select public.tg_work_chat() is not null and public.tg_work_chat() = public.tg_news_chat()
$$;

-- 3. Danh sách chủ đề: thêm "Việc cần bấm" (đứng đầu) khi đã gộp; chưa gộp thì giữ 4 chủ đề như cũ
create or replace function public.tg_topics() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_build_object('key', k, 'name', public.tg_topic_label(k), 'color', c, 'thread', public.tg_topic_thread(k)) order by o)
  from (values (0, 'viec', 16766590), (1, 'doanh_so', 7322096), (2, 'nhac_viec', 13338331), (3, 'giao_hang', 9367192), (4, 'canh_bao', 16478047)) v(o, k, c)
  where k <> 'viec' or public.tg_merged()
$$;

-- 4. Tin gửi vào group Việc chưa có chủ đề (duyệt giá, hoá đơn): khi đã gộp thì tự vào chủ đề "Việc cần bấm".
--    Đặt ở 1 chỗ (trigger trên hàng gửi) nên không phải sửa từng hàm gửi tin.
create or replace function public.tg_outbox_work_topic() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.message_thread_id is null and (new.topic is null or new.topic = 'viec')
     and public.tg_merged() and new.chat_id = public.tg_work_chat() then
    new.message_thread_id := public.tg_topic_thread('viec');
    if new.message_thread_id is not null then new.topic := 'viec'; end if;
  end if;
  return new;
end $$;
drop trigger if exists tg_outbox_work_topic on public.tg_outbox;
create trigger tg_outbox_work_topic before insert on public.tg_outbox for each row execute function public.tg_outbox_work_topic();

-- 5. Quyền: như các hàm tg_* khác, chỉ máy chủ (bot) gọi
do $$
declare f text;
begin
  foreach f in array array['public.tg_merged()', 'public.tg_topics()', 'public.tg_outbox_work_topic()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Kiểm tra: đã gộp chưa, các chủ đề và group đang đặt
select public.tg_merged() as da_gop, public.tg_topics() as chu_de,
       (select value from tg_config where key = 'group_news_chat_id') as group_ban_tin,
       (select value from tg_config where key = 'group_work_chat_id') as group_viec;
