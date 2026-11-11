# Tiếp nhận tin báo từ ứng dụng

Chạy `node scripts/migrate-reports.js` một lần trước khi nhận tin. Script kiểm tra cột trước khi thêm và có thể chạy lại. Cơ sở dữ liệu cần có các bảng `tin_bao` và `tep_tin_bao` của hệ thống. Migration bổ sung `mo_ta`, `noi_dung_bam`, `sdt_xac_thuc_bang` và `sdt_xac_thuc_luc`; không sửa tin báo cũ.

Chạy tiếp `node scripts/migrate-dispatch.js` trước khi mở bàn điều phối. Script thêm cột người phụ trách nhóm và khóa ngoại trong `ca_cuu_ho`, có thể chạy lại. Cần có sẵn các bảng lõi `ca_cuu_ho`, `phan_cong_cuu_ho`, `nhat_ky_cuu_ho`, `tai_khoan`, `vai_tro`, `nhan_vien_vi_tri`, `vi_tri_cuu_ho`.

## Luồng hiện tại: ảnh, lời nhắn và gửi muộn (31/10/2026)

`POST /api/reports/intake` nhận multipart gồm các trường của `/reports` bên dưới và `audioConsent` (`true`/`false`), thêm `audio` tùy chọn (M4A/MP4, WebM hoặc Ogg, tối đa 5 MB). Một ảnh vẫn bắt buộc. Không yêu cầu SMS/OTP; số liên hệ tự khai, `sdt_xac_thuc_bang=NULL`, nhân viên xác minh khi tiếp nhận. Route cũ `/reports` vẫn yêu cầu OTP để không thay đổi hành vi các client cũ.

Luồng mới chấp nhận GPS lưu từ trước, giữ nguyên thời điểm hiện trường; vẫn kiểm tra tọa độ, sai số <=200m, thời điểm không ở tương lai. Client chỉ xếp gửi sau thao tác xác nhận của người dùng, lưu payload và UUID trước khi gửi, tự thử lại khi app mở có mạng. Backend so sánh băm cả nội dung, consent, ảnh và âm thanh: replay trả cùng biên nhận, thay nội dung với cùng UUID trả 409. Giới hạn 10 yêu cầu/15 phút/IP. Không tự coi số tự khai là số đã xác thực.

`POST /api/reports/saved` với JSON `{ "keys": ["UUID-v4"] }` trả trạng thái của tối đa 100 mã riêng. UUID là capability bí mật, chỉ lưu trên thiết bị; không đặt vào URL/log, không tra cứu bằng mã TB hoặc số điện thoại. Phản hồi chỉ có dữ liệu tiến độ công khai cho chủ tin, loại bỏ số/ảnh/GPS/âm thanh/AI/nhân sự/nhật ký nội bộ. Giới hạn 90 lần/15 phút/IP.

Chạy `node scripts/migrate-reports.js` để thêm `audio_file`, `audio_mime`, `audio_ai_consent`, `audio_analysis`. Ảnh và bản ghi nằm trong `backend/storage/report-images`, không được public static. `GET /reports/:id/audio` yêu cầu Bearer của điều phối; `POST /reports/:id/analyze-audio` cũng yêu cầu Bearer và consent đã lưu. Phân tích dùng cấu hình AI hiện tại, có tối đa 2 công việc đồng thời, cache kết quả trong MySQL; thiếu dịch vụ/khóa trả lỗi, bản ghi vẫn nghe được. Hồ sơ `/dispatch/:id` thêm `hasAudio`, `audioConsent`, `audioAnalysis`. Kiểm tra định dạng âm thanh dựa MIME và container signature; không khẳng định xác minh nội dung tiếng nói ở bước upload.

Kiểm thử đầy đủ: đặt `RUN_MYSQL_TESTS=1`, chạy `npm test`. Database fixture tách biệt và được dọn sau khi chạy. Các phần OTP dưới đây chỉ mô tả API cũ.

## OTP không cần tài khoản (tương thích phiên bản cũ)

- `POST /api/phone-otp/request` với JSON `{ "phone": "09..." }` trả challenge và thời hạn. Số Việt Nam được chuẩn hóa sang `+84`.
- `POST /api/phone-otp/verify` với JSON `{ "challengeId": "...", "code": "123456" }` trả `token`, `phone`, `method`, `expiresAt`.
- Gửi token bằng header `X-Phone-Verification` khi báo tin. Token có hiệu lực 30 phút và chỉ dùng với số đã xác nhận. Đổi số phải xác nhận lại. Khi token hết hạn, xác nhận lại rồi gửi lại đúng `requestId` và nội dung đang chờ.

Mặc định `OTP_PROVIDER=disabled`: từ chối nhận/xác nhận OTP và không cho tạo tin thiếu xác thực. Để thử cục bộ, đặt `NODE_ENV=development`, `OTP_PROVIDER=mock` rồi khởi động lại backend. Chế độ này trả `demoCode` cho giao diện, **không gửi SMS, không chứng minh quyền sử dụng số điện thoại**. DB ghi `sdt_xac_thuc_bang=mock`, thời điểm xác thực SMS để NULL. Mock bị chặn ở production.

Để gửi SMS thật, cấu hình `OTP_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` và `PHONE_VERIFICATION_SECRET` ngẫu nhiên tối thiểu 32 ký tự (có thể dùng `JWT_SECRET` đủ dài). Tạo Twilio Verify Service với mã 6 chữ số; cấu hình quyền gửi/quốc gia và tài khoản theo nhà cung cấp. Chỉ lưu khóa ở backend. Khi nhà cung cấp xác nhận thành công, DB mới ghi phương thức `sms` và thời điểm xác nhận. Không gửi mã thật xuống frontend.

Mã thử có hạn 5 phút, tối đa 5 lần kiểm tra/challenge; nhận lại sau 60 giây, tối đa 3 lần/15 phút/số. API giới hạn thêm 30 yêu cầu/15 phút/IP. Challenge và bộ đếm hiện lưu trong bộ nhớ: khởi động lại mất challenge; trước khi chạy nhiều instance cần chuyển sang kho dùng chung như Redis và đặt hạn mức chi phí SMS tại nhà cung cấp.

## POST /api/reports

Không yêu cầu tài khoản; bắt buộc header `X-Phone-Verification` hợp lệ. Thiếu/hết hạn token hoặc khác số liên hệ trả 401 với `code: PHONE_VERIFICATION_REQUIRED`. Nhận `multipart/form-data`:

- `photo`: đúng một ảnh, tối đa 5 MB. Máy chủ giải mã ảnh thật, chỉ nhận JPEG/PNG/WebP, tối đa 24 triệu pixel; xuất JPEG tối đa 1600px và bỏ metadata.
- `requestId`: UUID v4 được tạo một lần cho yêu cầu. Giữ nguyên khi gửi lại sau mất mạng.
- `phone`: 8–15 chữ số, có thể bắt đầu bằng `+`.
- `latitude`, `longitude`: tọa độ hợp lệ.
- `accuracy`: sai số từ 0 đến 200 m.
- `capturedAt`: Unix timestamp mili giây, không cũ hơn 5 phút khi tạo mới.
- `note`: mô tả tùy chọn, tối đa 500 ký tự.

HTTP 201 trả `{ success: true, data: { id, code, status, createdAt } }`. `code` có dạng `TB-123`; trạng thái mới `cho_xac_minh`. Chỉ xác nhận máy chủ đã lưu tin, không cam kết thực hiện cứu hộ. Không có API công khai đọc tin bằng mã này.

Mã yêu cầu được băm vào `ma_tra_cuu_bam`, nội dung và ảnh được băm vào `noi_dung_bam`. Cùng yêu cầu, cùng nội dung trả về bản ghi cũ; đổi nội dung với cùng mã trả 409. Việc thử lại tin đã lưu không bị từ chối chỉ vì tọa độ đã cũ sau lần gửi đầu. Giới hạn 10 lần gửi/15 phút/IP; đặt cấu hình proxy đáng tin cậy phù hợp nếu triển khai sau reverse proxy.

Ảnh nằm trong `backend/storage/report-images/`, không được commit và không có đường dẫn static công khai. Sao lưu thư mục này cùng cơ sở dữ liệu. Nếu kết quả commit không xác định do lỗi kết nối, giữ ảnh để tránh làm hỏng tin đã lưu; có thể cần dọn ảnh mồ côi sau khi đối chiếu DB.

## Đọc dữ liệu của điều phối

- `GET /api/reports`: tối đa 100 tin mới nhất, gồm số liên hệ, vị trí, mô tả và trạng thái.
- `GET /api/reports/:id/photo`: ảnh JPEG mới nhất của tin.

Cả hai yêu cầu Bearer token của tài khoản điều phối đang hoạt động. Không đưa token vào URL. Web điều phối tải ảnh bằng Bearer token, tạo URL blob trong trình duyệt rồi thu hồi khi đóng hồ sơ.

## Bàn điều phối và tiến độ cứu hộ

Các endpoint dưới đây đều yêu cầu Bearer token của nhân viên điều phối đang hoạt động:

- `GET /api/reports/dispatch`: `{ reports, staff }`, tối đa 500 tin gần nhất và nhân sự cứu hộ hoạt động. Web dùng endpoint này cho tổng quan, lọc/tìm tin, nhân sự và lịch sử.
- `GET /api/reports/dispatch/:id`: hồ sơ, ảnh qua endpoint riêng, tọa độ, nhóm cứu hộ và tối đa 100 dòng nhật ký mới nhất.
- `POST /api/reports/dispatch/:id/review`: `{ status: "da_xac_minh", priority: "binh_thuong" | "cao" | "khan_cap" }` hoặc `{ status: "tu_choi", reason: "..." }`. Chỉ xử lý tin chờ xác minh; tiếp nhận tạo ca cứu hộ và nhật ký trong cùng giao dịch.
- `POST /api/reports/dispatch/:id/assign`: `{ members: ["1", "2"], leader: "3", note: "...", expectedStatus: "cho_phan_cong" }`. `members` là ID của `nhan_vien_vi_tri`; `leader` là ID tài khoản của một thành viên. Mỗi người chỉ có một vị trí trong nhóm và không thể có hai ca đang hoạt động. Để bổ sung/đổi nhóm, gửi trạng thái hiện tại cùng `expectedRevision`.
- `POST /api/reports/dispatch/:id/progress`: `{ expectedStatus: "da_phan_cong", expectedRevision: "12", status: "dang_di_chuyen", note: "..." }`.

Tiến độ đi theo thứ tự `cho_phan_cong → da_phan_cong → dang_di_chuyen → dang_xu_ly → hoan_thanh`. Ca đang mở có thể chuyển `da_huy` với lý do. Chọn nhóm là thao tác riêng; không cho bỏ qua bước hoặc mở lại ca đã đóng. Ghi nhận xuất phát đồng thời xác nhận tham gia của các thành viên đang chờ. Kết thúc/hủy ca giải phóng nhân sự cho ca khác.

`expectedRevision` là chuỗi ID dòng nhật ký mới nhất từ hồ sơ; dùng `"0"` khi hồ sơ cũ chưa có nhật ký. Máy chủ kiểm tra phiên bản và trạng thái trong giao dịch, trả 409 khi dữ liệu đã thay đổi. Web yêu cầu tải lại hồ sơ trước khi thử lại. Khi mất mạng sau khi lưu, tải lại để kiểm tra kết quả trước khi thao tác tiếp.

Nội dung hoàn thành/hủy ca và lý do không tiếp nhận được hiển thị cho người báo tin. Nhật ký xác nhận nội bộ chỉ hiển thị ở web. Điều phối viên cập nhật theo liên hệ trực tiếp với nhóm; chưa gửi thông báo đẩy hoặc đồng bộ nhiệm vụ sang app nhân viên. Kết quả cuối là văn bản, chưa tạo bản ghi quản lý động vật/bàn giao chuyên biệt.

## Người báo tin theo dõi kết quả

`GET /api/reports/mine` dùng `X-Phone-Verification` còn hạn, không cần tài khoản. Trả tối đa 100 tin gần nhất gắn với số đã xác nhận, gồm mã, mô tả, trạng thái, thời điểm và phản hồi cuối. Không trả số điện thoại, ảnh, tọa độ, nhân sự hay nhật ký nội bộ; không hỗ trợ đoán mã để xem tin của người khác.

Phiên OTP mô phỏng chỉ được đọc các tin mô phỏng của số đó. Xác thực SMS thật mới được đọc lịch sử tương ứng ngoài phạm vi mô phỏng. Thiếu/hết hạn token trả 401 và `PHONE_VERIFICATION_REQUIRED`; app yêu cầu xác nhận lại. Giới hạn tra cứu 90 lần/15 phút/IP, phản hồi `Cache-Control: no-store`. App làm mới khi mở màn hình hoặc bấm **Làm mới**.

## Kiểm tra

`npm test` kiểm tra dữ liệu đầu vào, ảnh giả/quá cỡ, GPS cũ, tệp ảnh thật, yêu cầu song song/chống trùng và chặn truy cập ẩn danh. Ảnh và repository của unit test được cô lập với dữ liệu thật.

Kiểm thử tích hợp MySQL/HTTP được bật riêng. Trong PowerShell:

```powershell
$env:RUN_MYSQL_TESTS='1'
npm test
```

Tài khoản MySQL cần quyền tạo/xóa schema thử. Fixture sao chép cấu trúc các bảng lõi vào schema `dispatch_test_<pid>_<timestamp>`, tạo dữ liệu giả, chạy xác minh/phân công đồng thời, điều chỉnh nhóm, tiến độ, hủy ca và tra cứu đúng chủ số; sau đó xóa schema cùng ảnh thử. Không sao chép dữ liệu thật. Chạy migration trên DB nguồn trước để cấu trúc đầy đủ. Các tích hợp gọi điện/AI được thay bằng router rỗng trong fixture.

Để kiểm tra trình duyệt với dữ liệu giả: dừng backend thường rồi chạy `node scripts/preview-dispatch.js` ở cổng 5000, dùng tài khoản hiển thị trong terminal. Dừng bằng Ctrl+C để dọn dữ liệu thử. Không dùng chế độ này làm máy chủ vận hành.
