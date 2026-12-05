# Kiểm thử SQL tại máy (không cần Supabase)

Chạy `supabase/01-tao-bang.sql` rồi `supabase/02-ban-7.0.sql` trên Postgres chạy trong Node (PGlite), giả lập phần auth của Supabase, rồi đi 44 kịch bản: mua, bán, kho theo vị trí / lô, kiểm kê, khoá kỳ, hạn mức chiết khấu, hoa hồng, phân quyền.

```
cd tests/sql
npm install
npm test
```

Cần Node 20 trở lên. Kết quả cuối: `Kết quả: 44 đạt, 0 hỏng`.
