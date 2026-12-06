-- Bản 1.1.7: Kế hoạch & Hành động (ticket GY-1226-007). Chạy sau 01..18, chạy lại nhiều lần không sao. Không xoá dữ liệu.
--
-- Chỉ tiêu (sales_goals) có thêm "nhóm khách": '' = mọi khách (như cũ), 'dai_ly' = nhóm Đại lý (DLA, DLB, DLC...),
-- 'du_an' = nhóm Dự án (DA1, DA2, DA3...). Khách thuộc nhóm nào xét theo customers.cust_group: bắt đầu bằng DL là Đại lý, DA là Dự án.
-- Thực đạt của chỉ tiêu có nhóm khách chỉ tính đơn của khách thuộc nhóm đó (tính trên app, như mọi chỉ tiêu khác).

alter table public.sales_goals add column if not exists cust_seg text not null default '';
alter table public.sales_goals drop constraint if exists sales_goals_cust_seg_chk;
alter table public.sales_goals add constraint sales_goals_cust_seg_chk check (cust_seg in ('', 'dai_ly', 'du_an'));

-- Chỉ tiêu tháng tổng của nhân viên sang bảng lương: chỉ chỉ tiêu cho mọi khách, không lấy chỉ tiêu riêng nhóm Đại lý / Dự án
create or replace function public.goal_to_payroll() returns trigger language plpgsql security definer set search_path = public as $$
declare m text; v_old numeric;
begin
  if new.period_type <> 'thang' or new.scope <> 'nhan_vien' or new.dim <> 'tong' or coalesce(new.cust_seg, '') <> '' then return null; end if;
  m := to_char(new.date_from, 'YYYY-MM');
  if exists (select 1 from payroll_runs where month = m) then return null; end if;
  v_old := case when tg_op = 'UPDATE' then old.revenue_target else null end;
  begin
    insert into sales_targets (profile_id, month, revenue_target) values (new.profile_id, m, new.revenue_target)
    on conflict (profile_id, month) do update set revenue_target = excluded.revenue_target
      where sales_targets.revenue_target = 0 or sales_targets.revenue_target = v_old;
  exception when others then null;  -- tháng đã chốt lương hoặc lỗi khác: bỏ qua, không chặn việc giao doanh số
  end;
  return null;
end $$;

notify pgrst, 'reload schema';

-- Quy tắc từ bản 1.1.4: file SQL mới đổi bảng hoặc hàm security definer thì gọi lại ở cuối
select public.trial_setup();
