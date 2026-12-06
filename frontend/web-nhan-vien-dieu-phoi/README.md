# Bàn điều phối cứu hộ

Web kết nối dữ liệu thật từ backend: tiếp nhận tin ảnh/GPS, xác minh, phân công và điều chỉnh nhóm, ghi nhận tiến độ, phản hồi cho người báo tin và tra cứu lịch sử.

## Chạy cục bộ

1. Chuẩn bị MySQL với các bảng lõi của dự án và cấu hình `backend/.env`, gồm thông tin DB và `JWT_SECRET`.
2. Trong `backend`, chạy `npm install`, `node scripts/migrate-reports.js`, `node scripts/migrate-dispatch.js`, rồi `npm run dev`.
3. Trong thư mục web này, chạy `npm install` và `npm run dev`. Mở `http://localhost:5173`. Vite chuyển `/api` và WebSocket tới backend cổng 5000. `.env.example` dùng `VITE_API_URL=/api`.
4. Đăng nhập bằng tài khoản đang hoạt động có vai trò `dieu_phoi`. Nhân viên được phân công phải có vai trò `cuu_ho`, tài khoản và vị trí trong `nhan_vien_vi_tri`/`vi_tri_cuu_ho` đang hoạt động. Quản trị viên quản lý các dữ liệu này.

Khi triển khai, cấu hình HTTPS và reverse proxy cho `/api` cùng WebSocket. Không đưa khóa backend hoặc thông tin DB vào biến `VITE_*`.

## Luồng thao tác

1. Người báo gửi ảnh, GPS và số đã xác thực OTP từ app.
2. Điều phối mở tin, xem ảnh/vị trí và liên hệ xác minh. Tiếp nhận với mức ưu tiên sẽ mở ca; không tiếp nhận phải ghi lý do gửi người báo.
3. Chọn nhân viên sẵn sàng, người phụ trách và nhiệm vụ. Một người chỉ được chọn một vị trí và một ca đang hoạt động. Có thể bổ sung/đổi nhóm trước khi ca kết thúc.
4. Sau khi liên hệ nhóm, ghi nhận lần lượt **Đang di chuyển → Đang xử lý → Hoàn thành**. Nhập kết quả cuối để người báo xem trên app. Có thể hủy ca với lý do; ca đã kết thúc được lưu ở **Lịch sử** và giải phóng nhân sự.

Tổng quan và danh sách tự tải lại mỗi 30 giây khi tab đang hiển thị; bấm **Làm mới dữ liệu** để cập nhật cả hồ sơ đang mở. Danh sách và số liệu tính trên tối đa 500 tin gần nhất. Hồ sơ có tối đa 100 dòng nhật ký mới nhất. Trạng thái và phiên bản được kiểm tra khi lưu; nếu người khác vừa cập nhật, tải lại hồ sơ trước khi thao tác lại.

Ảnh được tải bằng token qua header, không có URL công khai. Thiếu kết nối, phiên hết hạn, lỗi tải ảnh, danh sách rỗng và xung đột dữ liệu đều có thông báo riêng. Nếu mất kết nối lúc lưu, tải lại để kiểm tra kết quả trước khi thử lại.

## Cuộc gọi và phạm vi kết nối

Mục **Cuộc gọi** giữ luồng tiếp nhận Internet hiện có khi chuyển mục khác; hiển thị số cuộc gọi chờ. Xem [VOICE.md](../../backend/VOICE.md) để cấu hình micro, WebRTC và AI.

Tin tiếp nhận từ cuộc gọi Internet và tin nhập thủ công qua cuộc gọi SIM đều tạo bản ghi thật trong bảng `tin_bao` (và có thể mở thẳng ca cứu hộ `ca_cuu_ho`). Phân công chưa gửi thông báo đẩy hay đồng bộ nhiệm vụ vào app nhân viên cứu hộ; điều phối liên hệ nhóm trực tiếp. Kết quả cuối là văn bản phản hồi, chưa tạo hồ sơ động vật/bàn giao chuyên biệt.

## Kiểm tra

- Web: `npm test`, `npm run build`.
- Backend: `npm test`; bật `RUN_MYSQL_TESTS=1` để kiểm thử giao dịch, phân công đồng thời, nhật ký và quyền tra cứu trên schema MySQL tạm. Xem [REPORTS.md](../../backend/REPORTS.md).
- Có thể chạy `node scripts/preview-dispatch.js` trong backend để xem bằng dữ liệu giả, thay cho backend thường ở cổng 5000. Tài khoản thử được in trong terminal; Ctrl+C sẽ dọn schema và ảnh thử.
