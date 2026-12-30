-- Bản 1.1.122 (GY_1226_1235): khách hàng không được xoá, vì xoá là mất sổ công nợ của khách.
-- Chạy sau 48, chạy lại được. Không sửa, không xoá dòng nào đang có. Dòng dùng thử (is_trial) vẫn dọn được.
drop policy if exists customers_khong_xoa on public.customers;
create policy customers_khong_xoa on public.customers as restrictive for delete to authenticated using (is_trial);
notify pgrst, 'reload schema';
