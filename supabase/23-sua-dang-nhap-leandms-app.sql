-- Bản 1.1.22 (06/12/2026): sửa lỗi không đăng nhập được ("Tài khoản chưa được cấp quyền hoặc đã bị khoá").
--
-- Nguyên nhân: SQL 17 đổi chủ 137 hàm máy chủ sang vai trò leandms_app. Lệnh "grant usage on schema auth to leandms_app"
-- trong SQL 17 không có tác dụng trên Supabase (postgres không có quyền cấp lại schema auth), nên các hàm như
-- is_member(), is_manager() gọi auth.uid() bị lỗi "permission denied for schema auth". Chính sách đọc bảng profiles
-- gọi is_member() nên app không đọc được hồ sơ người dùng và báo tài khoản bị khoá.
--
-- Cách sửa: cho leandms_app kế thừa vai trò authenticated (có sẵn quyền dùng auth.uid(), auth.jwt()).
-- leandms_app vẫn không vượt RLS, chế độ dùng thử giữ nguyên. Chạy lại nhiều lần không sao.

grant authenticated to leandms_app with inherit true;

-- Kiểm tra: cả 2 cột phải là true
select has_schema_privilege('leandms_app', 'auth', 'usage') as vao_auth,
       has_function_privilege('leandms_app', 'auth.uid()', 'execute') as goi_uid;
