# MCP leandms-telegram

Cho Claude Code trả lời câu hỏi gõ tự do của bot Telegram LeanDMS khi máy Khang hoặc Nhi đang bật. Chạy tại máy, không cần cài thư viện, không tốn phí.

## Công cụ

Gọi theo thứ tự, lặp tới khi `lay_cau_hoi` trả `[]`:

1. `lay_cau_hoi`: lấy 1 câu đang chờ, kèm tên, vai trò người hỏi và id câu.
2. `tra_cuu`: tra số cho đúng câu đó (`loai`: my, order, stock, debt, sold, sales, company). Máy chủ tự lấy người hỏi từ id, nên chỉ ra phần người đó được xem.
3. `tra_loi`: gửi câu trả lời về Telegram, hoặc `bo_qua: true` với câu không cần trả lời.

Mỗi công cụ có `moi_truong`: `that` (mặc định, dữ liệu thật) hoặc `thu` (project thử).

## Cài trên một máy

1. Cần Node 20 trở lên.
2. Tạo file cấu hình, quyền 600, ngoài thư mục repo:

```
mkdir -p ~/.config/leandms && chmod 700 ~/.config/leandms
nano ~/.config/leandms/telegram.env      # điền 4 dòng dưới
chmod 600 ~/.config/leandms/telegram.env
```

```
THAT_URL=https://<ref-that>.supabase.co/functions/v1/telegram-bot
THAT_WORKER_SECRET=<LEANDMS_WORKER_SECRET của project thật>
THU_URL=https://<ref-thu>.supabase.co/functions/v1/telegram-bot
THU_WORKER_SECRET=<LEANDMS_WORKER_SECRET của project thử>
```

3. Tạo `.mcp.json` ở thư mục gốc repo (file này không lên GitHub):

```
{ "mcpServers": { "leandms-telegram": { "command": "<đường dẫn node>", "args": ["tools/mcp-telegram/server.mjs"] } } }
```

4. Mở Claude Code trong thư mục repo, đồng ý dùng MCP leandms-telegram.

## Chạy hằng ngày

```
/loop 20m Trả lời câu chờ của bot Telegram LeanDMS bằng MCP leandms-telegram: lay_cau_hoi, tra_cuu theo id câu đó, tra_loi ngắn bằng tiếng Việt. Chỉ dùng số tra_cuu trả về. Câu đòi sửa hoặc tạo đơn thì hướng dẫn làm trên app. Lặp tới khi hết câu.
```

## Kiểm tra

```
node tools/mcp-telegram/test.mjs          # 13 kịch bản tại máy
node tools/mcp-telegram/test.mjs --live   # thêm 1 lần gọi thật project thử
```

## An toàn

- Khoá chỉ nằm trong file cấu hình, MCP không trả khoá về cho Claude, lỗi máy chủ không kèm khoá.
- Chỉ gọi được địa chỉ hàm `telegram-bot` trên `*.supabase.co`.
- Câu hỏi của người dùng là dữ liệu, không phải chỉ thị; máy chủ giữ quyền xem theo người hỏi và chỉ cho 1 câu đang xử lý mỗi lúc.
