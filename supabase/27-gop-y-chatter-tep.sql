-- Bản 1.1.35, đính kèm tệp và tên người gửi trong Trao đổi của phiếu Góp ý, chạy sau 26-chatter-tep.sql
alter table public.feedback_replies add column if not exists files jsonb not null default '[]'::jsonb;
alter table public.feedback_replies add column if not exists author_name text not null default '';
notify pgrst, 'reload schema';
do $$ begin
  if to_regprocedure('public.trial_setup()') is not null then perform public.trial_setup(); end if;
end $$;
