# Kiểm tra app báo tin — 30/10/2026

## Thay đổi

- Hai bước: thông tin hiện trường, rồi xác nhận OTP và gửi.
- Chụp ảnh rồi tự lấy GPS; có thể nhập số và nội dung trong lúc tìm vị trí.
- Chọn nhanh loài và tình huống; các lựa chọn được ghép vào mô tả gửi cho điều phối.
- Ảnh, GPS đủ mới/đủ chính xác và số điện thoại xác thực vẫn bắt buộc.
- Lưu bản nháp trên thiết bị. Yêu cầu đang chờ giữ nguyên ảnh, nội dung và requestId khi mở lại; không lưu token OTP.
- Nhập trực tiếp các bộ biểu tượng đang dùng, loại bỏ 15 tệp font không cần thiết khỏi bản xuất.

## Kết quả

- `npm run typecheck`: đạt.
- `npm run lint`: đạt.
- `npm test`: 15/15 đạt. Có kiểm tra khôi phục ảnh và mã gửi lại, lỗi lưu, thứ tự các lần lưu, loại trừ token OTP, upload native và trạng thái gửi không chắc chắn.
- `expo export --platform android --platform ios --output-dir dist/reporter-ux-final`: đạt cả hai nền tảng.
- Trình duyệt ở 390×844 và 360×740: biểu mẫu đọc được, lựa chọn nhanh xuống dòng, nút tiếp tục cố định phía dưới. Không thấy lỗi JavaScript trong lần kiểm tra.
- Tải lại trang khôi phục đúng số, lựa chọn và mô tả của dữ liệu thử. Thiếu ảnh/GPS/số hợp lệ bị chặn và hiển thị lỗi cạnh trường tương ứng. Đã làm trống nội dung thử sau kiểm tra; không gửi tin báo thật.

Dung lượng đo từ tệp xuất, trước/sau thay đổi cách nhập biểu tượng:

| Thành phần | Trước (byte) | Sau (byte) |
| --- | ---: | ---: |
| Bundle Android | 3.248.322 | 2.926.677 |
| Bundle iOS | 2.954.942 | 2.630.534 |
| Tổng thư mục xuất hai nền tảng, gồm tài nguyên | 11.279.282 | 6.980.585 |

Đây không phải dung lượng APK/IPA hoặc phép đo tốc độ trên điện thoại. Bản xuất nằm trong `frontend/mobile-nguoi-bao-tin/dist/reporter-ux-final`.

## Giới hạn kiểm tra

Chưa thử camera, GPS, bàn phím và vòng đời app trên điện thoại thật; chưa tạo APK/IPA. OTP backend vẫn ở chế độ mô phỏng, cần cấu hình SMS thật trước khi vận hành. Kiểm tra giao diện không gửi dữ liệu vào backend. Bản nháp chưa có đồng bộ đám mây hoặc tự gửi nền; thay đổi cuối có thể mất nếu đóng cưỡng bức trước khi lưu xong.

Ảnh `lua-chon-nhanh.jpg` chụp dữ liệu thử để minh họa; `thong-tin-hien-truong.jpg` chụp biểu mẫu trống.
