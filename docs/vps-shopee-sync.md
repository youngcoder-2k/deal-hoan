# Tự động đồng bộ đơn Shopee Affiliate bằng VPS Việt Nam (Nhân Hòa)

Hướng dẫn thiết lập worker trên VPS đặt tại Việt Nam (như **VPS Nhân Hòa**) để định kỳ tải file CSV báo cáo chuyển đổi từ `affiliate.shopee.vn` và đẩy thẳng vào DealHoàn (`POST /api/admin/shopee/sync`).

- **Cookie chỉ lưu trên VPS của bạn** (không gửi cho bên thứ 3).
- **Dùng lại 100% logic parser chuẩn của DealHoàn** (hỗ trợ cả **Shopee** từ CSV `tenant=0` lẫn **ShopeeFood** từ API `tenant=2`, gộp đơn nhiều sản phẩm, giữ đơn Admin đã duyệt).
- **Tự động lấy cả đơn ShopeeFood (`tenant=2`):** Trang web `affiliate.shopee.vn/report/conversion_report` và nút Xuất CSV mặc định của Shopee **chỉ chứa đơn hàng thương mại điện tử (`tenant=0`)**, không có đơn ShopeeFood. Worker sẽ tự gọi `https://affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2` ngay trong phiên trình duyệt đã đăng nhập trên VPS để đồng bộ đầy đủ đơn ShopeeFood về DealHoàn.
- Khi phiên hết hạn (~7 ngày) hoặc Shopee yêu cầu xác minh, worker sẽ **tự dừng an toàn**, chụp ảnh màn hình lỗi vào `output/` và gửi cảnh báo Telegram (nếu cấu hình) để bạn tự làm mới cookie.

---

## 1. Yêu cầu VPS
- **IP Việt Nam** (Nhân Hòa, Vietnix, TinoHost, VNPT, Viettel...)
- **RAM:** tối thiểu 1–2 GB (Ubuntu 22.04/24.04 hoặc Windows Server)
- Đảm bảo trên **Vercel → Settings → Environment Variables** đã có biến `CRON_SECRET` (khớp với `CRON_SECRET` điền trên VPS).

---

## 2. Kiểm tra nhanh trên VPS Ubuntu/Debian

SSH vào VPS Nhân Hòa và chạy:

```bash
uname -a && free -h && curl -sI --max-time 10 https://affiliate.shopee.vn | head -n 5
```

Nếu thấy phản hồi `HTTP/2 200` hoặc `302` (không timeout) là IP Nhân Hòa kết nối Shopee tốt.

---

## 3. Cài đặt gọn nhẹ trên VPS Ubuntu

Bạn chỉ cần Node.js 20+ và Playwright Chromium (không cần build Next.js trên VPS):

```bash
# 1. Cài Node.js 20 (nếu chưa có)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git

# 2. Clone repo (hoặc copy 2 file scripts/vps-shopee-sync.mjs và scripts/vps-shopee-helpers.mjs)
mkdir -p ~/dealhoan-worker && cd ~/dealhoan-worker
git clone https://github.com/youngcoder-2k/deal-hoan.git .
mkdir -p ~/dealhoan-worker/output

# 3. Cài riêng Playwright & trình duyệt Chromium + thư viện hệ thống
npm install --no-save playwright
npx playwright install --with-deps chromium
```

---

## 4. Cấu hình `.env.vps` và nạp Cookie Shopee

### 4.1 Tạo file `.env.vps` trên VPS

```bash
cat <<'EOF' > ~/dealhoan-worker/.env.vps
DEALHOAN_URL=https://dealhoan.com
CRON_SECRET=THAY_BANG_CRON_SECRET_TREN_VERCEL
SHOPEE_COOKIE_FILE=.secrets/shopee-cookies.json
VPS_SYNC_SOURCE=vps_nhanhoa_shopee

# Tuỳ chọn: Nhận thông báo Telegram khi cookie hết hạn hoặc lỗi đồng bộ
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
TELEGRAM_NOTIFY_SUCCESS=0
EOF
chmod 600 ~/dealhoan-worker/.env.vps
```

### 4.2 Xuất cookie từ máy cá nhân & đưa lên VPS

1. Mở cửa sổ **Ẩn danh (Incognito)** trên Chrome máy bạn → đăng nhập `https://affiliate.shopee.vn`.
2. Dùng tiện ích **J2TEAM Cookies** (hoặc **Cookie-Editor**) bấm **Export JSON** để lưu thành file `shopee-cookies.json`.
3. Đóng thẳng cửa sổ ẩn danh (**không bấm Đăng xuất** để giữ cookie sống đủ ~7 ngày).
4. Copy file đó lên VPS:

```bash
mkdir -p ~/dealhoan-worker/.secrets
chmod 700 ~/dealhoan-worker/.secrets
# Chạy từ máy cá nhân của bạn:
scp ~/Downloads/shopee-cookies.json root@IP_VPS_NHAN_HOA:~/dealhoan-worker/.secrets/shopee-cookies.json
# Sau đó khoá quyền file trên VPS:
ssh root@IP_VPS_NHAN_HOA "chmod 600 ~/dealhoan-worker/.secrets/shopee-cookies.json"
```

---

## 5. Chạy kiểm tra 3 bước trước khi bật Cron

```bash
cd ~/dealhoan-worker

# (A) Kiểm tra kết nối VPS -> DealHoàn bằng file CSV/JSON có sẵn (nếu muốn test nhanh API):
# node scripts/vps-shopee-sync.mjs --csv /duong/dan/file.csv
# node scripts/vps-shopee-sync.mjs --json /duong/dan/shopeefood-orders.json

# (B) Kiểm tra cookie & mở thử trang báo cáo Shopee (không tải file):
node scripts/vps-shopee-sync.mjs --check

# (C) Chạy đồng bộ thật lần đầu (cả Shopee CSV + ShopeeFood tenant=2):
node scripts/vps-shopee-sync.mjs --debug

# (D) Chỉ chạy riêng đồng bộ đơn ShopeeFood (tenant=2, 60 ngày gần nhất):
# node scripts/vps-shopee-sync.mjs --food-only
```

Khi thấy dòng:
`✅ [DealHoàn VPS] Đồng bộ Shopee thành công: X/Y đơn...`
là bạn có thể mở trang Admin DealHoàn → tab **Đơn hàng / Audit Log** để xác nhận đơn đã về đầy đủ.

---

## 6. Cài Cron tự động chạy hằng ngày (giờ Việt Nam)

Đặt lịch chạy 3 lần/ngày (09:15, 14:15, 20:15 giờ Việt Nam — trùng nhịp Shopee cập nhật đơn ngày hôm trước sau 9h sáng):

```bash
crontab -e
```

Thêm 2 dòng sau (đổi `/root/dealhoan-worker` nếu bạn đặt ở thư mục khác):

```cron
CRON_TZ=Asia/Ho_Chi_Minh
15 9,14,20 * * * cd /root/dealhoan-worker && /usr/bin/node scripts/vps-shopee-sync.mjs >> /root/dealhoan-worker/output/vps-shopee-sync.log 2>&1
```

*(Nếu VPS dùng **Windows Server**, tạo Basic Task trong **Task Scheduler** chạy `node scripts\vps-shopee-sync.mjs` trong thư mục dự án vào 09:15, 14:15, 20:15 hằng ngày.)*

---

## 7. Khi cookie hết hạn (~7 ngày/lần)
- Worker sẽ tự dừng và gửi cảnh báo Telegram (kèm ảnh lỗi trong `output/vps-shopee-auth-blocked.png`).
- Bạn chỉ cần lặp lại mục **4.2** (xuất file `shopee-cookies.json` mới và ghi đè lên VPS) là các lượt cron tiếp theo tự chạy lại bình thường.
- Bất cứ lúc nào cần đối soát gấp, nút **Nạp CSV thủ công** trong Admin DealHoàn vẫn hoạt động song song bình thường.
