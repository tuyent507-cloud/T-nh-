# Máy tính thông minh – PWA

Bản PWA tĩnh, không cần cài Node.js hay chạy bước build. Có thể đưa trực tiếp lên GitHub Pages hoặc máy chủ HTTPS tĩnh.

## Tệp trong gói

- `index.html`: giao diện máy tính, đơn hàng, lịch sử, cài đặt và cài PWA.
- `app.js`: bộ tính toán số học chính xác bằng phân số BigInt, nhận dạng câu nói tiếng Việt, đọc số, lịch sử và lưu cài đặt.
- `styles.css`: giao diện điện thoại và máy tính.
- `manifest.webmanifest`: khai báo ứng dụng cài đặt.
- `sw.js`: Service Worker, lưu bộ tệp lõi để hỗ trợ mở ngoại tuyến và cập nhật phiên bản.
- `icons/`: biểu tượng PNG 192×192, 512×512 và bản maskable 512×512.

## Đưa lên GitHub Pages

1. Giải nén ZIP.
2. Mở repository GitHub đang dùng cho Máy tính thông minh.
3. Tải **các tệp bên trong gói** lên đúng thư mục gốc đang được GitHub Pages xuất bản. Không tải nguyên thư mục `MayTinhThongMinh_PWA_HoanChinh` thành một thư mục con.
4. Bảo đảm `index.html`, `app.js`, `styles.css`, `manifest.webmanifest`, `sw.js` và thư mục `icons` nằm cùng cấp như trong ZIP.
5. Trong GitHub, vào **Settings → Pages** và kiểm tra đúng nhánh/thư mục xuất bản hiện tại.
6. Chờ GitHub Pages xuất bản xong rồi mở lại địa chỉ HTTPS của ứng dụng bằng Google Chrome trên Android.

## Cài thành ứng dụng trên Android

1. Mở trang bằng Google Chrome qua địa chỉ HTTPS.
2. Bấm nút **Cài app** trên thanh đầu trang. Nếu Chrome gửi lời mời cài đặt, xác nhận **Cài đặt**.
3. Nếu nút chưa nhận được lời mời, mở menu Chrome (⋮) và tìm **Cài đặt ứng dụng / Install app**.
4. Nếu Chrome chỉ có **Thêm lối tắt vào màn hình chính** và biểu tượng vẫn là Chrome, đừng chọn mục đó: Chrome chưa nhận trang là PWA có thể cài. Hãy kiểm tra lại các tệp đã được tải lên đúng thư mục gốc, sau đó tải lại trang.

Sau khi cài thành công, ứng dụng có biểu tượng riêng và mở ở chế độ độc lập. Việc Chrome hiển thị lời mời cài đặt còn phụ thuộc điều kiện của chính Chrome và trạng thái cài đặt trên thiết bị; ZIP không thể tự xuất bản thay bạn lên GitHub Pages.

## Sử dụng

- Bàn phím trong ứng dụng có `AC`, xóa lùi, phần trăm, ngoặc, phép tính và `=`. Bấm phím không gọi bàn phím ảo Android.
- Kết quả dự kiến tự cập nhật khi nhập. Bấm `=` để chốt; nếu bật **Tự đọc kết quả**, ứng dụng đọc kết quả ngay.
- Bấm micro, đọc phép tính bằng tiếng Việt. Kết quả dự kiến cập nhật khi nhận được câu nói. Nói **“bằng”** để chốt và tự đọc nếu cài đặt đang bật. Có thể nói phép tính trước rồi nói “bằng” ở lượt tiếp theo trong cùng phiên nghe.
- Nhập số theo định dạng Việt Nam: dấu chấm phân cách hàng nghìn, dấu phẩy cho phần thập phân.
- Tab **Đơn hàng** nhận nhiều dòng; mỗi dòng có thể ghi `Tên hàng: phép tính`.
- Tab **Lịch sử** lưu tối đa 100 phép tính trên thiết bị.
- Các lựa chọn trong **Cài đặt** được lưu tự động trong bộ nhớ trình duyệt. Có nút khôi phục mặc định. Bản này có chuyển tiếp các thiết lập/lịch sử từ một số phiên bản cũ.

## Lưu ý về giọng nói

- Nhận dạng giọng nói dùng Web Speech Recognition của trình duyệt; Chrome Android thường cần Internet và quyền micro.
- Đọc kết quả dùng giọng tiếng Việt có sẵn trong Android/trình duyệt. Ứng dụng cho chọn ưu tiên nam/nữ và chọn giọng tiếng Việt cụ thể nếu thiết bị cung cấp, nhưng không thể tạo thêm giọng mà Android chưa cài.
- Đã có bộ phân tích câu số tiếng Việt; nếu câu nói chứa từ không hiểu, ứng dụng báo lỗi thay vì âm thầm bỏ từ rồi tính một biểu thức khác.

## Lưu trữ và riêng tư

Phép tính, lịch sử và cài đặt được lưu cục bộ trong trình duyệt bằng `localStorage`. Ứng dụng không có máy chủ riêng và không gửi lịch sử tính toán lên máy chủ của người tạo gói. Dịch vụ nhận dạng giọng nói của trình duyệt có thể xử lý âm thanh theo chính sách của nhà cung cấp trình duyệt.
