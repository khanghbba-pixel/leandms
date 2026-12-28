-- 1.1.85 (GY_1226_806): đổi tên kho "Kho NTK" thành "Kho TK". Chạy sau SQL 44; chạy lại được.
update public.locations set name = 'Kho TK' where name = 'Kho NTK';
