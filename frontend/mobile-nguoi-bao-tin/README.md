# App báo tin cứu hộ động vật

Expo SDK 58. Ba cách liên hệ trên màn hình chính: **Báo tin cứu hộ**, **Gọi qua Internet**, **Gọi qua SIM**.

## Báo tin chung: ảnh + ghi âm + ngoại tuyến

1. Chụp một ảnh; app lấy GPS ở hiện trường. Điền số liên hệ, chọn nhanh tình huống.
2. Gõ mô tả hoặc ghi lời nhắn tối đa 2 phút. Có thể nghe lại, xóa và ghi lại. Ghi âm không bắt buộc; ảnh, GPS và số liên hệ vẫn bắt buộc.
3. Xem lại rồi bấm **Gửi tin báo**. Không dùng SMS/OTP trong luồng mới. Số điện thoại là thông tin tự khai, nhân viên phải gọi lại xác minh.
4. Khi mất mạng, chọn **Lưu để gửi khi có mạng**. App lưu nguyên ảnh, âm thanh, vị trí, nội dung và UUID trước khi gửi. Tự thử lại khi mở app có mạng; không gửi những bản nháp chưa được người dùng bấm gửi.
5. Chỉ hiển thị **Trung tâm đã nhận tin** khi API trả mã TB. Gửi thành công chưa có nghĩa đội cứu hộ đã xuất phát.

Ảnh tối đa 5 MB, chuẩn hóa JPEG tối đa 1600px. GPS cần sai số không quá 200 m khi lấy. Tin gửi muộn giữ tọa độ và thời điểm hiện trường; không buộc lấy vị trí mới sau khi người báo đã rời đi. Web điều phối đánh dấu tin gửi muộn. Mô tả và lựa chọn nhanh cộng lại tối đa 500 ký tự; bản ghi tối đa 5 MB.

Bản nháp tự lưu sau 350 ms. Android/iOS sao chép ảnh và âm thanh vào thư mục tài liệu của app; web lưu Blob và metadata cùng giao dịch IndexedDB. Một bản nháp trên thiết bị, tối đa 100 mã tra cứu gần nhất được giữ riêng. Xóa dữ liệu app/trình duyệt sẽ mất bản nháp và mã. Việc gửi chờ không chạy khi app đã bị đóng hẳn. Bản web cần tải được app trước; chưa có service worker để khởi động lại web khi hoàn toàn ngoại tuyến.

Gửi lại dùng cùng UUID và đúng nội dung cũ, không tạo trùng. Trong thời gian chưa rõ kết quả, không sửa nội dung. Lỗi lưu được hiển thị; chờ trạng thái đã lưu trước khi thoát. Tin cũ đang chờ từ phiên bản OTP vẫn dùng cơ chế cũ để tránh đổi nhận dạng yêu cầu đã gửi.

## Tin đã gửi

Tra cứu bằng UUID riêng đã lưu trên thiết bị qua `POST /api/reports/saved`, không dùng số điện thoại làm bằng chứng sở hữu. Mã TB tuần tự không đủ để tra cứu. Người báo chỉ thấy trạng thái và phản hồi, không thấy ảnh/GPS/nhật ký nội bộ. Có mục tra cứu phiên bản cũ để tương thích lịch sử OTP trước đây.

## Gọi Internet và SIM

**Gọi qua Internet** mở route `/goi-ho-tro` trong app, dùng WebView trên Android/iOS và iframe trên web, tải giao diện WebRTC của chính backend dự án. Không mở trình duyệt ngoài hoặc web của nhà cung cấp khác. Nhận cuộc gọi trên mục Cuộc gọi của web điều phối. Giao diện hiện tại là WebView tích hợp, chưa phải bộ gọi WebRTC native hoặc CallKit/ConnectionService. Không bảo đảm gọi khi khóa màn hình/chuyển app. Kết thúc và xử lý bản ghi còn chờ trước khi rời màn hình.

Điện thoại thật cần `EXPO_PUBLIC_API_URL=https://<máy-chủ>/api` với chứng chỉ hợp lệ. Web preview cục bộ dùng `EXPO_PUBLIC_WEB_API_URL=http://localhost:5000/api`. Kết nối khác mạng cần TURN phù hợp; xem [VOICE.md](../../backend/VOICE.md).

**Gọi qua SIM** mở trình quay số hệ điều hành với `EXPO_PUBLIC_RESCUE_PHONE`. Không cần mobile data nhưng cần dịch vụ thoại của nhà mạng, có thể tính cước. Chưa tích hợp gateway/PBX: cuộc gọi SIM không tự lên web, không tự gửi ảnh/GPS hoặc ghi âm. Phải cấu hình số trực thật; không gọi thử số này bằng automation.

## Âm thanh trên web điều phối

Hồ sơ có trình nghe bản ghi. Nếu người báo chọn đồng ý gửi đến dịch vụ AI, nhân viên có thể bấm chép lời/tóm tắt. Bản ghi vẫn được lưu khi AI thiếu khóa, hết quota hoặc lỗi. Kết quả AI chỉ là gợi ý, không tự thay nội dung gốc hay quyết định điều phối.

## Chạy và kiểm tra

- Backend: `node scripts/migrate-reports.js`, `node scripts/migrate-dispatch.js`, `npm run dev` (cổng 5000). Migration báo tin chỉ bổ sung cột, có thể chạy lại.
- App: cấu hình `.env` theo `.env.example`, `npm start` (8081). `EXPO_PUBLIC_*` không được chứa secrets.
- Web điều phối: `npm run dev` (5173). Backend cần cho phép origin web preview trong `MOBILE_WEB_ORIGINS`.
- App: `npm test`, `npm run typecheck`, `npm run lint`, `npx expo export --platform all`.
- Backend: `npm test`; đặt `RUN_MYSQL_TESTS=1` để chạy thêm fixture DB riêng, kiểm tra upload âm thanh, chống trùng, quyền tra cứu, xác minh/phân công/cập nhật kết quả. Fixture tự dọn DB kiểm thử, không ghi tin giả vào DB đang dùng.

Sau khi thêm module/đổi quyền cần build lại app cài trên điện thoại. Bundle export không phải APK/IPA và không thay cho kiểm thử camera/GPS/micro/cuộc gọi hai thiết bị thật.
