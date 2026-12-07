-- Bản 1.1.33, quy trình 5 trạng thái Góp ý (Yêu cầu -> Tiếp nhận -> Cần xác nhận -> Hoàn thành -> Từ chối), chạy sau 24-thong-bao-chu-de-day.sql
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status in ('moi', 'duyet', 'cho_xac_nhan', 'da_lam', 'tu_choi'));
