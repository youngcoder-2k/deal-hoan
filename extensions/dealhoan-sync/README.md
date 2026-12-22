# DealHoàn Sync — Chrome Extension tự động đồng bộ Shopee + ShopeeFood

Tiện ích Chrome nội bộ giúp tự động đồng bộ **cả Shopee (`tenant=0`) và ShopeeFood (`tenant=2`)** về DealHoàn **mỗi 30 phút** mỗi khi bạn mở Chrome — không cần xuất CSV hay mở tab copy JSON thủ công.

## Cài đặt trong 30 giây (1 lần duy nhất)

1. Mở Chrome và truy cập: `chrome://extensions`
2. Bật công tắc **Developer mode (Chế độ dành cho nhà phát triển)** ở góc trên bên phải.
3. Bấm **Load unpacked (Tải tiện ích đã giải nén)** → chọn thư mục:
   `extensions/dealhoan-sync`
4. Ghim icon **DealHoàn Sync** lên thanh Chrome (tùy chọn).

## Cách sử dụng

- Chỉ cần bạn đang đăng nhập sẵn **Shopee Affiliate** (`affiliate.shopee.vn`) và **Admin DealHoàn** (`www.dealhoan.com/admin`) trên Chrome đó.
- Mặc định tiện ích tự động chạy ngầm **30 phút/lần** (có thể đổi thành **60 phút** hoặc **Tắt** trong popup).
- Bấm **Đồng bộ Shopee + ShopeeFood ngay** bất cứ lúc nào (từ popup tiện ích hoặc ngay nút 1-click trong trang Admin DealHoàn).

## Cơ chế bảo mật & ẩn danh với Shopee

- Không chèn bất kỳ script hay giao diện nào lên trang `affiliate.shopee.vn`.
- Sử dụng quy tắc `declarativeNetRequest` (`rules.json`) ép `Referer` thành `https://affiliate.shopee.vn/report/conversion_report` và gỡ hoàn toàn `Origin` — mọi truy vấn gửi tới Shopee giống hệt thao tác xem báo cáo gốc trên trang Shopee, không bao giờ lộ tên miền DealHoàn.
- Cookie Shopee không bao giờ rời khỏi trình duyệt của bạn.
- Không lưu cache đơn hàng trên trình duyệt; máy chủ DealHoàn tự bỏ qua các đơn không thay đổi để tối ưu băng thông Supabase.
