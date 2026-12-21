# DealHoàn Official Brand Mascot (Linh Vật Chính Thức)

Tài liệu chuẩn hóa linh vật chibi chính thức của **DealHoàn** để tái sử dụng đồng bộ cho video TikTok/Reels, ảnh bìa, banner khuyến mãi, bài đăng Facebook và giao diện web.

## 1. Nhận diện nhân vật (Character Identity)
- **Kiểu dáng:** Linh vật chibi 2 đầu toàn thân (tỷ lệ đầu tròn to, thân onesie mũm mĩm, chân tay ngắn dễ thương — không vẽ thành thiếu niên người lớn).
- **Trang phục:** Bộ onesie liền thân màu cam **DealHoàn** (`#FA4B23`), mũ tai gấu tròn, dây rút trắng, mảng bụng bầu dục màu kem (`#FEF2D6`) in chữ **`đ`** cam đậm có gạch chân, đi giày sneaker chibi cam-trắng.
- **Chi tiết thương hiệu đặc trưng:**
  - Quai túi mua sắm màu vàng bóng (`#FACC15`) gắn trên đỉnh mũ.
  - Huy hiệu đồng xu vàng **`đ`** nằm chính giữa trán mũ.
  - Lọn tóc xanh dương (`#2B8CEE`) ló nhẹ dưới vành mũ.
- **Phong cách vẽ:** 2D comic sticker viền mực tối (`#18181B`) sắc nét, tô bóng cel-shading 2 lớp rõ khối, đồng bộ với nhân vật nữ (`output/characters/DealHoan_Nu_Vo_6BieuCam.jpg`).

## 2. Thư viện file sẵn sàng tái sử dụng (`public/brand/mascot/`)

| File | Mã video | Biểu cảm | Công dụng gợi ý |
|---|---|---|---|
| `public/brand/mascot/dealhoan-mascot-sheet.jpg` | Master sheet | Đủ 6 biểu cảm (3×2, nền `#FFFFFF`) | Ảnh gốc tham chiếu khi tạo thêm tư thế/cảnh mới |
| `public/brand/mascot/mascot-smug.png` | `anh_1` | Tự tin, giơ ngón trỏ bật mí | Mở đầu hook, chia sẻ mẹo hoàn tiền |
| `public/brand/mascot/mascot-laugh.png` | `anh_2` | Cười ra nước mắt, ôm bụng | Phản ứng hài hước khi khách hỏi "đào lửa à?" |
| `public/brand/mascot/mascot-explain.png` | `anh_3` | Dang tay giải thích thân thiện | Hướng dẫn 3 bước, giải thích cơ chế hoàn tiền |
| `public/brand/mascot/mascot-thumbsup.png` | `anh_4` | Nháy mắt, giơ 2 ngón cái Like | Chốt ý "Chuẩn luôn!", xác nhận lợi ích |
| `public/brand/mascot/mascot-facepalm.png` | `anh_5` | Bất lực, vỗ trán đổ mồ hôi | Tình huống hài hước / quên lấy tiền hoàn |
| `public/brand/mascot/mascot-celebrate.png` | `anh_6` | Nhảy ăn mừng, sao lấp lánh | Cảnh nhận tiền hoàn / kết thúc CTA |

### File hỗ trợ Lip-sync (chuyển động miệng theo giọng nói)
- Thư mục `public/brand/mascot/lipsync/mascot-*-base.png`: 6 bản tách nền đã xóa sạch miệng để ghép SVG miệng mấp máy theo biên độ âm thanh.
- File `public/brand/mascot/mascot-meta.json`: tọa độ chuẩn hóa `%` (`cx`, `cy`, `rx`, `ry`, `mood`) và kích thước (`w × h`) cho từng tư thế.

## 3. Quy tắc khi tạo thêm tư thế mới
Khi cần sinh thêm cảnh hoặc biểu cảm mới cho linh vật, luôn truyền ảnh tham chiếu `public/brand/mascot/dealhoan-mascot-sheet.jpg` kèm yêu cầu giữ đúng:
1. Tỷ lệ chibi 2 đầu toàn thân + bộ onesie cam tai gấu + giày sneaker cam-trắng.
2. Quai túi vàng + đồng xu vàng **`đ`** trên trán + lọn tóc xanh dương + bụng kem chữ **`đ`**.
3. Nền trắng tinh `#FFFFFF` (hoặc đồng bộ bối cảnh), nét viền mực tối và cel-shading 2 lớp.
