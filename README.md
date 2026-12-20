# Chỉnh Ảnh Offline

👉 **Dùng ngay:** https://vietpham130398-ship-it.github.io/chinh-anh-office/

App chỉnh ảnh **miễn phí, mã nguồn mở, chạy 100% trên máy bạn**. Ảnh không tải lên đâu cả, không cần tài khoản, không quảng cáo. Dùng được trên **iPhone, Android, PC, Mac**.

## Tính năng
- **Hơn 100 preset màu**: Phim, Hàn Quốc, Hoài cổ, Điện ảnh, Đen trắng, Ẩm thực, Phong cảnh, Chân dung, Đêm & Neon, Pastel. Có thanh độ mạnh.
- **Copy màu**: thả một ảnh mẫu có màu bạn thích, app chép tông màu đó sang ảnh của bạn và lưu thành preset dùng lại.
- **Chỉnh tay**: phơi sáng, tương phản, vùng sáng/tối, nhiệt độ, tông, bão hoà, độ rực, phai màu, làm nét, tối góc, hạt phim.
- **Chỉnh từng màu (HSL 8 màu)** như CapCut/Lightroom: đỏ, cam, vàng, xanh lá, xanh ngọc, xanh dương, tím, hồng.
- **Làm đẹp**: mịn da tự nhận vùng da; **bóp gọn** mặt, thon tay chân, to mắt bằng cọ (Đẩy, Thu gọn, Phóng to, Khôi phục), có hoàn tác.
- **Chèn chữ/caption** đủ dấu tiếng Việt, 8 font, viền, bóng, nền chữ, kéo thả vị trí.
- **Khổ ảnh**: 9:16 (Reels/TikTok), 4:5, 1:1, 16:9…, xoay, lật, phóng to.
- **Hàng loạt**: áp cùng một kiểu chỉnh cho nhiều ảnh, tải về file ZIP.
- **File .cube**: nhập LUT từ nơi khác, hoặc xuất màu hiện tại ra .cube để dùng cho video (Premiere, DaVinci, CapCut PC).

## Dùng như app trên điện thoại (không cần App Store)
1. Mở link trang web của app.
2. **iPhone**: mở bằng **Safari** › bấm nút **Chia sẻ** › **Thêm vào MH chính**.
   **Android**: mở bằng Chrome › menu **⋮** › **Cài đặt ứng dụng** (hoặc Thêm vào màn hình chính).
   **PC**: mở bằng Chrome/Edge › bấm biểu tượng **Cài đặt** trên thanh địa chỉ.
3. Mở app một lần khi có mạng, sau đó dùng được cả khi **không có mạng**.

Trên điện thoại, nút **Lưu ảnh** mở bảng Chia sẻ, chọn **Lưu hình ảnh** để ảnh vào thẳng thư viện Ảnh.

## Tự đưa lên mạng miễn phí (GitHub Pages)
1. Tạo repo trên GitHub, đẩy toàn bộ thư mục này lên.
2. Vào **Settings › Pages**, phần *Source* chọn **Deploy from a branch**, nhánh `main`, thư mục `/ (root)`, bấm Save.
3. Sau 1–2 phút có link dạng `https://<tên-bạn>.github.io/<tên-repo>/`. Gửi link này cho mọi người.

Không tốn phí: GitHub Pages miễn phí, mọi xử lý chạy trên máy người dùng nên không có server nào phải trả tiền.

## Chạy trên máy để sửa code
```bash
python3 -m http.server 8080     # hoặc: npx http-server -p 8080
```
Mở http://localhost:8080. Code thuần HTML/CSS/JS, không cần build.
Sau khi sửa code, chạy `python3 tools/build-sw.py` để cập nhật bản offline (nếu không, người dùng có thể vẫn thấy bản cũ).

## Cấu trúc
| File | Việc |
|---|---|
| `js/engine.js` | Bộ máy màu: gộp mọi chỉnh sửa thành LUT 3D, copy màu (Lab), HSL, mịn da, làm nét, tối góc, hạt |
| `js/presets.js` | Thư viện preset. Thêm preset = thêm 1 dòng |
| `js/warp.js` | Bóp gọn (liquify) bằng lưới dịch chuyển |
| `js/text.js` | Lớp chữ và mẫu chữ |
| `js/zip.js` | Tạo file ZIP không cần thư viện |
| `js/app.js` | Giao diện |
| `sw.js` | Lưu app để chạy offline (tạo bởi `tools/build-sw.py`) |

## Sắp có
- Tách nền, xoá vật thể, làm nét ảnh mờ (upscale) bằng AI chạy ngay trên máy.
- Tự nhận khuôn mặt để gọn mặt/to mắt một chạm.

## Giấy phép
Mã nguồn: MIT. Font: SIL Open Font License (Google Fonts).
