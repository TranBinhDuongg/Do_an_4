# Kiểm tra luồng báo tin hợp nhất — 31/10/2026

Đã triển khai ảnh/GPS + mô tả hoặc bản ghi 2 phút + lưu và gửi khi có mạng, gọi Internet trong app bằng WebView/iframe của backend, và nút quay số SIM. Tin mới không cần SMS/OTP; phoneVerification để NULL, không giả mạo xác thực số. API cũ vẫn được giữ để replay yêu cầu cũ.

## Kiểm tra đã chạy

- Backend: `RUN_MYSQL_TESTS=1 npm test`, 52/52 qua. Bao gồm upload multipart ảnh + âm thanh vào MySQL fixture riêng, GPS từ hôm trước không bị thay, retry cùng UUID không trùng, đổi consent/nội dung trả 409, không thể lấy âm thanh nếu chưa đăng nhập, tra cứu bằng UUID riêng không lộ GPS/số/âm thanh, không consent thì AI bị chặn, kết quả AI được lưu và tái sử dụng. Phân tích AI trong test dùng stub, không gọi provider thật.
- App: typecheck, lint và 15 kiểm thử. Kiểm tra khôi phục Blob ảnh + âm thanh sau reload, giữ nguyên UUID, ghi file trên native và multipart qua serializer thật của SDK 58.
- Web điều phối: build production và 5 kiểm thử qua.
- Expo export Android, iOS, web thành công tại `frontend/mobile-nguoi-bao-tin/dist/reporter-unified`. Đây là bundle export, không phải APK/IPA.
- UI web ở 390 × 844: mở biểu mẫu, chặn thiếu ảnh/GPS, phục hồi số/lựa chọn/nội dung sau reload, có khung ghi âm, mở màn hình gọi trong app và tải form WebRTC từ backend. Không bấm gọi số SIM thật, không tạo tin thử vào database đang dùng. Đã xóa nội dung nhập thử khỏi biểu mẫu.

## Cần kiểm tra trên điện thoại trước khi dùng thực tế

- Quyền camera/GPS/micro, ghi âm thật/nghe lại, gián đoạn do cuộc gọi SIM, tắt/mở app khi đang ghi.
- Cuộc gọi hai chiều Android/iOS → web với HTTPS hợp lệ và TURN giữa hai mạng khác nhau. Phiên này chỉ xác minh giao diện gọi tích hợp và kiểm thử API, chưa xác minh âm thanh hai thiết bị thật.
- Chưa có xử lý gọi nền/CallKit/ConnectionService. Gửi chờ hoạt động khi app mở, không đảm bảo gửi khi app bị đóng hẳn. Web preview không có service worker để khởi động ngoại tuyến; app cài native mới giữ được mã ứng dụng trên máy.
- Gọi SIM mở dialer, chưa tích hợp SIM gateway/PBX. Không có SMS fallback.

Ảnh QA: `ghi-loi-nhan.png`, `goi-trong-app.png`.
