# Báo cáo kiểm tra – Máy tính thông minh PWA

## Đã kiểm tra bằng chương trình

- Cú pháp JavaScript (`node --check app.js`).
- 40 kiểm thử logic bằng Node.js: **40 đạt, 0 lỗi**.
- Cộng/trừ/nhân/chia và thứ tự ưu tiên; ngoặc; phần trăm; chia cho 0.
- Số thập phân được tính bằng phân số BigInt, tránh sai số kiểu `0,1 + 0,2`.
- Làm tròn thông thường, luôn lên và luôn xuống; số âm; số chữ số thập phân.
- Làm tròn đơn hàng theo từng dòng hoặc chỉ làm tròn tổng cuối.
- Phân cách hàng nghìn và bật/tắt phân cách.
- Nhận dạng mẫu câu tiếng Việt: “một cộng hai bằng”, “ba tỷ chia cho một nghìn bảy trăm sáu mươi bảy bằng”, số có nhóm 0, số đọc thập phân và số viết dạng `1.697.793`.
- Từ lạ trong câu nói bị báo lỗi, không tự bỏ từ để tạo phép tính khác.
- Cách đọc `1.697.793`: “một triệu sáu trăm chín mươi bảy nghìn bảy trăm chín mươi ba”.
- Cài đặt cũ được chuyển tiếp; thay đổi cài đặt được ghi vào bộ nhớ cục bộ.
- Tự đọc bật/tắt theo cài đặt đã được kiểm tra bằng bộ giả lập TTS.
- Kiểm tra các ID giao diện được JavaScript tham chiếu đều tồn tại trong HTML.
- Kiểm tra manifest JSON, các đường dẫn biểu tượng và kích thước PNG.

## Chưa thể xác nhận trong môi trường này

- Chưa thử cấp quyền micro, nhận dạng giọng nói và chất lượng giọng đọc trực tiếp trên Oppo Find X8.
- Chưa thể xác nhận Chrome trên điện thoại đã hiện lời mời **Cài đặt ứng dụng**, vì ZIP chưa được tải lên GitHub Pages và điều kiện cài đặt do Chrome quyết định.
- Chưa kiểm thử chế độ ngoại tuyến trên thiết bị Android thật.

Vì vậy, kết quả “36/36” là kiểm thử logic và mã nguồn, không phải tuyên bố đã kiểm thử phần cứng/Chrome trên điện thoại.
