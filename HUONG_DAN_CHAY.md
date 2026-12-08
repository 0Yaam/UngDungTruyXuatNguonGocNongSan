# AgriTrace – Hướng dẫn chạy nhanh

## Yêu cầu
- Docker Desktop (Windows bật WSL 2).
- Trống các cổng: 3000, 5000, 8545, 27017, 8554, 8888, 8889.

## Chạy trên Windows (`start-all.bat`)
Bấm đúp `start-all.bat` (hoặc chạy trong terminal tại thư mục gốc):

```bat
start-all.bat
```

Lần đầu mất vài phút để build/tải image, tự động nạp dữ liệu demo (nếu database trống) và đồng bộ trạng thái blockchain. Các lệnh tiện ích đi kèm:
- `start-all.bat fast` — Khởi động nhanh từ image cục bộ đã build sẵn (chạy được khi offline).
- `start-all.bat status` — Xem trạng thái các container.
- `start-all.bat logs` — Xem log trực tiếp.
- `start-all.bat seed` — Chuẩn hóa / nạp lại dữ liệu demo.
- `start-all.bat stop` — Dừng và gỡ container (giữ nguyên dữ liệu MongoDB).

Hoặc chạy trực tiếp bằng Docker Compose:

```bash
docker compose up -d --build --wait
```

## Nạp lại dữ liệu demo thủ công (khi cần)

```bash
start-all.bat seed
```

Hoặc qua Docker Compose (tương thích cả `cmd.exe`, PowerShell và Bash):

```bash
docker compose exec api sh -c "set -a; [ -f /shared/contract.env ] && . /shared/contract.env; set +a; node dist/scripts/normalize-mongo-data.js"
```

Lệnh này tạo tài khoản demo, 11 vùng trồng, 10 lô nông sản, nhật ký, kiểm nghiệm, chứng nhận, chuỗi cung ứng, camera và ghi nhật ký lên blockchain. Chạy lại nhiều lần không bị trùng.

## Truy cập
- Web: <http://localhost:3000>
- API: <http://localhost:5000>

## Tài khoản demo
Mật khẩu chung: `Demo@2026`

| Vai trò    | Email                        |
|------------|------------------------------|
| Quản trị   | demo.admin@agritrace.vn      |
| Điều phối  | demo.manager@agritrace.vn    |
| Nông hộ    | demo.farmer@agritrace.vn     |
| Người dùng | demo.consumer@agritrace.vn   |

Dùng **demo.admin@agritrace.vn** để xem đầy đủ chức năng.

Trang truy xuất công khai (không cần đăng nhập), ví dụ: <http://localhost:3000/trace/6b2000000000000000000005>

## Dừng
```bash
docker compose stop
```
Xóa sạch dữ liệu để làm lại từ đầu: `docker compose down -v`.

## Lỗi thường gặp
- Không lên web: kiểm tra Docker Desktop đang chạy, xem log `docker compose logs --tail=100`.
- Báo trùng cổng: tắt ứng dụng đang dùng cổng đó rồi chạy lại.
