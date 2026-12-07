-- Bản 1.1.39, thêm trạng thái "Người dùng phản hồi" (nguoi_dung_phan_hoi) và tự chuyển khi người dùng gửi trao đổi, chạy sau 28-nhom-khach-dld-dle.sql
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status in ('moi', 'duyet', 'cho_xac_nhan', 'nguoi_dung_phan_hoi', 'da_lam', 'tu_choi'));

create or replace function public.feedback_reply_auto_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.author_name, '') <> 'LeanDMS Bot' then
    update public.feedback set status = 'nguoi_dung_phan_hoi', status_at = now()
    where id = new.feedback_id and status = 'cho_xac_nhan' and created_by = new.created_by;
  end if;
  return new;
end $$;

drop trigger if exists feedback_reply_auto_status on public.feedback_replies;
create trigger feedback_reply_auto_status after insert on public.feedback_replies for each row execute function public.feedback_reply_auto_status();

do $$ begin
  if to_regprocedure('public.trial_setup()') is not null then perform public.trial_setup(); end if;
end $$;
