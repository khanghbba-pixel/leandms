-- Bản 1.1.143, chạy sau file 51. Chạy lại được. Không sửa dữ liệu, chỉ đổi quyền đọc bảng chỉ tiêu.
-- Trước đây mọi thành viên tải được toàn bộ sales_goals, màn hình chỉ ẩn bớt. Từ file này máy chủ chỉ trả cho nhân viên:
-- chỉ tiêu công ty, chỉ tiêu đội mình (thành viên hoặc trưởng nhóm) và chỉ tiêu của chính mình. Quản lý đọc hết như cũ. Khớp với canSee ở js/v-sales-plan.js.
-- app_snapshot là hàm chạy bằng quyền người gọi nên tự theo chính sách này.
drop policy if exists sales_goals_select on public.sales_goals;
create policy sales_goals_select on public.sales_goals for select to authenticated using (
  (select public.is_member()) and (
    (select public.is_manager())
    or scope = 'cong_ty'
    or (scope = 'nhan_vien' and profile_id = (select auth.uid()))
    or (scope = 'nhom' and (
      exists (select 1 from public.sales_team_members m where m.team_id = sales_goals.team_id and m.profile_id = (select auth.uid()))
      or exists (select 1 from public.sales_teams t where t.id = sales_goals.team_id and t.leader_id = (select auth.uid()))))
  ));
