# Gọi từ app người báo tin đến web điều phối

## Chạy thử

1. Chạy backend cổng 5000 và web điều phối cổng 5173. Đăng nhập tài khoản điều phối đang hoạt động, bấm **Bật sẵn sàng nhận cuộc**.
2. Trong bàn điều phối, mục **Cuộc gọi qua Internet**, bấm **Mở trang gọi thử**. Có thể mở trực tiếp `http://localhost:5173/api/voice/ui/` trong trình duyệt khác trên cùng máy.
3. Người báo nhập tên, số liên hệ, đọc và chọn đồng ý ghi âm/phân tích; bấm gọi và cấp quyền micro.
4. Nhân viên bấm **Nhận cuộc gọi**, cấp quyền micro. Dùng tai nghe tránh vọng âm khi thử hai cửa sổ trên cùng máy.
5. Kết thúc từ một trong hai bên. Bản ghi hai chiều được tải lên backend. Mở **Lịch sử cuộc gọi**, chọn cuộc gọi, **Nghe lại bản ghi** hoặc **Phân tích bản ghi bằng AI**.
6. Nhân viên kiểm tra/sửa các trường rồi **Xác nhận & lưu tin tiếp nhận**. Tin từ cuộc gọi được lưu trên backend và được tải lại khi mở bàn điều phối. Các thao tác phân công/trạng thái tiếp theo vẫn thuộc giao diện mẫu hiện hữu, chưa lưu trên server.

## App và thiết bị thật

App Expo SDK 58 có nút **Gọi qua Internet**, mở `/goi-ho-tro` ngay trong app. Android/iOS dùng WebView, web preview dùng iframe của chính backend, không mở trình duyệt ngoài. Cơ chế âm thanh là WebRTC trong WebView, chưa phải bộ gọi native/CallKit/ConnectionService. Giữ màn hình gọi mở; không bảo đảm cuộc gọi tiếp tục khi khóa màn hình/chuyển app. App chặn rời màn hình khi cuộc gọi hoặc bản ghi chưa lưu còn mở. Nút SIM mở trình quay số, chưa có gateway/PBX tự chuyển cuộc gọi SIM vào web.

Web preview có biến riêng `EXPO_PUBLIC_WEB_API_URL=http://localhost:5000/api`; điện thoại vẫn dùng `EXPO_PUBLIC_API_URL` với HTTPS hợp lệ. Ghi âm lời nhắn ngoại tuyến nằm trong luồng báo tin riêng, xem [REPORTS.md](./REPORTS.md); không cần tạo cuộc gọi để gửi lời nhắn.

`EXPO_PUBLIC_API_URL` phải trỏ đến API mà điện thoại truy cập được. Khi dùng điện thoại thật cần HTTPS với chứng chỉ hợp lệ; HTTP qua IP LAN thường không được trình duyệt cho dùng micro. Web điều phối cũng cần HTTPS ngoài localhost. Không chỉ đổi localhost thành IP để thử micro.

`VOICE_ICE_SERVERS=[]` chỉ phù hợp thử cùng máy/mạng tương thích. Cuộc gọi khác mạng cần STUN/TURN; không đảm bảo kết nối qua NAT khi chưa có TURN. Cấu hình hiện trả về công khai cho người gọi, nên chỉ dùng thông tin ICE công khai hoặc credentials TURN ngắn hạn cho bản thử nghiệm. Triển khai thực tế cần cấp credentials TURN tạm thời bằng dịch vụ xác thực riêng.

## Phân tích

Chọn `VOICE_AI_PROVIDER=gemini`, đặt `GEMINI_API_KEY` trong `backend/.env`, khởi động lại backend. Không đặt khóa trong frontend/Expo. `GEMINI_ANALYSIS_MODEL=gemini-3.8-flash` chép lời và trích xuất JSON từ âm thanh hoặc lời thoại server đã lưu. Với Gemini, bản ghi inline tối đa 15 MiB (cuộc gọi thử thường nhỏ hơn nhiều). Không tự đổi model khi API lỗi: kiểm tra quyền, tên model và hạn mức trong tài khoản.

`VOICE_AUTO_ANALYZE=true` tự phân tích sau khi lưu bản ghi, hoặc sau khi kết thúc AI nếu đã có lời thoại người báo. Có trạng thái processing/completed/failed/unavailable; bản ghi và lời thoại giữ nguyên khi lỗi để thử lại. Nhân viên vẫn có nút phân tích thủ công. Khóa thiếu/hết hạn mức được báo rõ; không sinh dữ liệu giả. Kết quả gồm bản chép lời, tóm tắt, địa điểm, động vật/số lượng, tình trạng, nguy cơ được báo, người báo còn ở hiện trường không, mức ưu tiên gợi ý và thông tin cần hỏi lại. Nhân viên phải xác minh và lưu tin, AI không tự điều đội cứu hộ.

Vẫn hỗ trợ tùy chọn `VOICE_AI_PROVIDER=openai`: `OPENAI_API_KEY`, `VOICE_TRANSCRIBE_MODEL`, `VOICE_ANALYSIS_MODEL`, `VOICE_REALTIME_MODEL`. Màn hình người gọi hiển thị dịch vụ đang chọn trước khi đồng ý gửi dữ liệu.

## AI đối thoại khi chưa có nhân viên nhận

Người gọi có ô đồng ý riêng cho AI thoại, mặc định không chọn. Sau `VOICE_AI_WAIT_SECONDS` (mặc định 20 giây) chưa ai nhận, trình duyệt đề nghị chuyển sang AI; backend kiểm tra thời gian chờ và đồng ý, khóa trạng thái đồng bộ với thao tác nhận của nhân viên để không có hai bên cùng tiếp nhận. Không đồng ý, thiếu cấu hình hoặc AI lỗi thì tiếp tục chờ nhân viên. Kết nối AI lỗi sẽ nhả cuộc về hàng chờ; không lặp yêu cầu tính phí liên tục cho cùng cuộc.

Với Gemini, micro được AudioWorklet đổi thành PCM16 mono 16 kHz, truyền qua WebSocket xác thực bằng capability token (không chứa khóa Google), backend dùng SDK Google Gen AI để kết nối Gemini Live. Âm thanh trả về PCM24 kHz được phát và trộn vào bản ghi cùng micro. Có ngắt lời AI, tắt micro, kết thúc và nút **Kết thúc AI & chờ nhân viên** (lưu cuộc AI rồi mở lượt chờ nhân viên mới). WebSocket được gắn trong `src/server.js`; reverse proxy cần chuyển tiếp Upgrade. Vite đã bật `ws: true` cho `/api`.

`GEMINI_LIVE_MODEL=gemini-3.8-live`, tối đa `VOICE_AI_MAX_SECONDS=180` giây mỗi cuộc; tối đa `VOICE_AI_MAX_CONCURRENT=5` phiên cùng lúc (có thể tăng đến 10). `VOICE_AI_ENABLED=false` tắt đối thoại AI nhưng vẫn cho phân tích bản ghi. Backend lưu lời thoại do Gemini trả về, không tin bản chép lời do trình duyệt tự gửi. Khi ngắt mạng, phiên AI được dọn; có timeout server và đóng Live session để tránh để phiên tính phí chạy không kiểm soát.

AI nói rõ danh tính, hỏi từng câu bằng tiếng Việt, xác nhận địa chỉ/số liên hệ, hỏi tình trạng và nguy cơ. Không chẩn đoán, kê thuốc, hướng dẫn cứu hộ rủi ro hoặc hứa đã cử đội. Trên bàn điều phối có danh sách AI đang tiếp nhận và AI chờ xác minh; xem lời thoại, nghe lại bản ghi, kiểm tra kết quả và lưu tin. Các cuộc AI có thể được bất kỳ nhân viên điều phối đã đăng nhập xem xét và lưu tin; cuộc do người trực nhận giữ quyền sửa của người tiếp nhận.

Không tự tạo GPS, xác minh số điện thoại hoặc quyết định điều phối từ lời thoại. Người gọi tự nhập số (chưa OTP); UI ghi rõ điều này. AI để trống nội dung không rõ, liệt kê thông tin cần hỏi lại; nhân viên phải xác nhận trước khi lưu tin.

## Lưu trữ và giới hạn bản thử

### Tự động phân cuộc

Chỉ tài khoản có tab đang gửi heartbeat và bật sẵn sàng mới được chọn tự động. Đang nghe gọi, chuẩn bị micro, xử lý tác vụ hoặc còn bản ghi chưa lưu sẽ tạm báo bận. Heartbeat mỗi lần lấy danh sách (khoảng 2,5 giây); sau 15 giây không cập nhật thì loại khỏi nhóm sẵn sàng. Nhiều tab cùng tài khoản chỉ tính một nhân viên.

Các cuộc chờ được xét theo thời điểm gọi; mỗi cuộc chọn ngẫu nhiên bằng crypto.randomInt trong những nhân viên rảnh, không theo thứ tự tài khoản. Mỗi nhân viên chỉ được báo một cuộc tại một thời điểm. Đây là phân công mềm: nhân viên rảnh khác vẫn bấm **Nhận thay** được, backend vẫn bảo đảm chỉ một người nhận thành công và mỗi người chỉ có một cuộc active. Không tự mở micro hay tự trả lời.

Sau 15 giây chưa nhận, phân lại cho người rảnh khác chưa được thử nếu có. Tắt sẵn sàng hoặc heartbeat hết hạn cũng giải phóng phân công. Khi hết lượt sẽ xét lại những người đang sẵn sàng; không có người rảnh thì cuộc vẫn trong hàng chờ đến hạn 90 giây. Trạng thái trực/phân cuộc giữ trong RAM ở một backend process, chưa hỗ trợ nhiều replica.

- `backend/storage/voice/`: JSON metadata, bản ghi riêng theo cuộc gọi; không public directory. Dispatcher phải đăng nhập; ghi âm và phân tích chỉ người tiếp nhận được thực hiện. Caller dùng capability token riêng, không được liệt kê cuộc gọi hay tải bản ghi.
- Cuộc người-người: báo hiệu offer/answer/ICE qua polling HTTP, 0,8 giây khi gọi; danh sách 2,5 giây. Audio qua WebRTC peer-to-peer. Cuộc Gemini: audio qua WebSocket backend. Backend giữ tín hiệu trong RAM; restart kết thúc cuộc gọi cũ, giữ lịch sử và bản ghi đã lưu. Phân tích đang dở được đánh dấu cần thử lại.
- Chờ tối đa 90 giây; phiên gọi tối đa 10 phút; bản ghi tối đa 24 MiB. Có tắt micro, bật loa, kết thúc, ghi âm hai chiều, thử lưu lại/tải bản ghi khi upload lỗi. Đóng tab/thoát đăng nhập trước khi upload xong có thể mất bản ghi; không có ghi âm server liên tục.
- Bản thử một backend process, chưa có HA, hàng đợi AI, thông báo nền, chính sách tự xóa bản ghi hay quản lý retention. Cần bổ sung trước khi dùng với dữ liệu thực tế lâu dài. Không tự cấp hotline/SIM.

Tài liệu: https://ai.google.dev/gemini-api/docs/live-api/capabilities ; https://ai.google.dev/gemini-api/docs/generate-content/audio ; https://ai.google.dev/gemini-api/docs/structured-output ; https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/createMediaStreamDestination
