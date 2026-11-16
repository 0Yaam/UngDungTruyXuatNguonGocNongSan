# AgriTrace — Truy xuất nguồn gốc nông sản

Ứng dụng quản lý và truy xuất nguồn gốc nông sản, gồm giao diện web, API, ứng dụng Flutter, MongoDB và blockchain chạy cục bộ bằng Hardhat. Docker Compose cũng khởi chạy MediaMTX cho tính năng camera.

## Yêu cầu

- [Git](https://git-scm.com/) và [Docker Desktop](https://www.docker.com/products/docker-desktop/) có Docker Compose; trên Windows cần bật WSL 2 theo hướng dẫn của Docker.
- Kết nối Internet khi tải mã, image và các gói trong lần chạy đầu.
- Các cổng `3000`, `5000`, `8545`, `27017`, `8554`, `8888`, `8889` và UDP `8189` còn trống.
- Chỉ cần Flutter SDK nếu muốn chạy ứng dụng di động.

## Tải và chạy web

Mở terminal, chạy:

```bash
git clone https://github.com/0Yaam/UngDungTruyXuatNguonGocNongSan.git
cd UngDungTruyXuatNguonGocNongSan
docker compose up -d --build --wait
```

Lần đầu có thể mất vài phút để tải và build. Khi hoàn tất, mở <http://localhost:3000>. API có thể kiểm tra tại <http://localhost:5000/>.

Trên Windows, cũng có thể mở `start-docker.bat` để khởi động. Xem trạng thái và log:

```bash
docker compose ps
docker compose logs --tail=100
```

## Tạo tài khoản đăng nhập

Cơ sở dữ liệu mới chưa có tài khoản. Tạo tài khoản đầu tiên bằng PowerShell trên Windows:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:5000/api/v1/auth/register -ContentType 'application/json' -Body '{"first_name":"Giao","last_name":"Vien","email":"giaovien@example.com","password":"123456"}'
```

Hoặc trên macOS/Linux:

```bash
curl -X POST http://localhost:5000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"first_name":"Giao","last_name":"Vien","email":"giaovien@example.com","password":"123456"}'
```

Đăng nhập trên web bằng `giaovien@example.com` / `123456`. Tài khoản đầu tiên trong cơ sở dữ liệu được cấp quyền quản trị; các tài khoản tạo sau có quyền người dùng. Đây là thông tin dùng cho bản chạy thử cục bộ.

## Tạo dữ liệu demo

Sau khi tạo tài khoản quản trị đầu tiên, chạy lệnh sau để thêm vùng trồng, lô nông sản, ảnh, nhật ký blockchain, kiểm nghiệm, chứng nhận, chuỗi cung ứng và camera mẫu:

```bash
docker compose exec api sh -c 'set -a; . /shared/contract.env; set +a; node dist/scripts/normalize-mongo-data.js'
```

Lệnh có thể chạy lại an toàn để bổ sung hoặc sửa dữ liệu mẫu còn thiếu. Các camera demo dùng ảnh cục bộ nên vẫn hiển thị ổn định khi không có camera thật.

## Ứng dụng di động Flutter

Cài [Flutter](https://docs.flutter.dev/get-started/install), Android Studio/Android SDK và thiết lập thiết bị hoặc trình giả lập. Chạy `flutter doctor -v` để kiểm tra môi trường, sau đó:

```bash
cd "Source code/app"
flutter pub get
flutter run
```

Android Emulator mặc định kết nối API qua `10.0.2.2:5000`; iOS Simulator dùng `localhost:5000`. Với điện thoại thật, cho điện thoại và máy chạy Docker cùng mạng, thay `IP_MAY_TINH` bằng địa chỉ LAN của máy:

```bash
flutter run --dart-define=API_BASE_URL=http://IP_MAY_TINH:5000/api/v1
```

Cho phép thiết bị truy cập cổng 5000 qua tường lửa nếu cần.

Dự án Android dùng Gradle 8.14, tương thích với JDK 17 hoặc 21. Nếu `flutter doctor -v` báo Java 25, chọn một JDK tương thích trước khi build:

```bash
flutter config --jdk-dir="DUONG_DAN_DEN_JDK_17_HOAC_21"
```

## Dừng và chạy lại

```bash
docker compose stop
docker compose start
```

Hoặc `docker compose down` để xóa các container; dữ liệu MongoDB vẫn được giữ trong Docker volume. Tệp tải lên nằm trong `Source code/api/uploads`. Sao lưu dữ liệu trước khi xóa volume hoặc thư mục tải lên.

Blockchain trong Compose chỉ phục vụ thử nghiệm cục bộ; cấu hình và khóa thử nghiệm không phù hợp cho môi trường thật. Sau khi khởi tạo lại blockchain, các địa chỉ hoặc giao dịch cũ có thể không còn hợp lệ.

## Cấu trúc

- `Source code/web`: giao diện React.
- `Source code/api`: API Node.js/TypeScript và mô hình nhận diện bệnh cây.
- `Source code/app`: ứng dụng Flutter.
- `Source code/blockchain`: hợp đồng Solidity và cấu hình Hardhat.
- `docker-compose.yml`: cấu hình khởi chạy các dịch vụ.

Nếu khởi động thất bại, kiểm tra Docker Desktop đã chạy, các cổng không bị chiếm, rồi xem `docker compose logs --tail=100`. Trên Windows, lệnh `start-docker.bat logs` cũng hiển thị log.
