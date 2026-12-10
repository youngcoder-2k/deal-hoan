const { test } = require("node:test");
const assert = require("node:assert/strict");
const { getVoucherDisplay } = require("./helpers/load-ts.cjs")()("app/ma-giam-gia/voucher-display.ts");

function display(title, body = "", codes = []) {
  return { ...getVoucherDisplay({ title, body, codes }) };
}

test("summarizes live back posts without their internal ID or usage suffix", () => {
  assert.deepEqual(display("🔥 Back Mã FBLPPL12 Giảm 28% max 100K bách hoá. Đã dùng 96%"), {
    title: "Giảm 28% ngành Bách hóa", subtitle: "Tối đa 100K", icon: "basket",
  });
  assert.deepEqual(display("Giảm 50% tối đa 500K/0Đ ShopeeVip"), {
    title: "Giảm 50% cho Shopee VIP", subtitle: "Tối đa 500K · Đơn từ 0đ", icon: "bag",
  });
  assert.equal(display("Giảm 30% max 12TR shopeevip").subtitle, "Tối đa 12 triệu");
  assert.equal(display("Giảm 28% max 50k/100k hàng việt").subtitle, "Tối đa 50K · Đơn từ 100K");
  assert.deepEqual(display("Giảm 50K/0Đ toàn sàn"), {
    title: "Giảm 50K toàn sàn", subtitle: "Đơn từ 0đ", icon: "bag",
  });
});

test("retains conditions and manual codes without inventing terms for products or events", () => {
  assert.deepEqual(display("⚡ SHOPEE 21H 🔥", "► Siêu hội thành viên\nXem thêm"), {
    title: "Shopee 21h", subtitle: "Siêu hội thành viên", icon: "bag",
  });
  assert.equal(display("NHACUAXINH", "", ["NHACUAXINH"]).title, "NHACUAXINH");
  assert.equal(display("Nồi cơm điện Lock&Lock giảm 78% cực rẻ", "⭐️Đơn >400K cào xu").subtitle, "Đơn >400K cào xu");
  assert.equal(display("Giảm 30K cho đơn ShopeeFood từ 30K").icon, "food");
  assert.equal(display("Giảm 25% thời trang").icon, "shirt");
  assert.equal(display("Giảm 30% đồ gia dụng").icon, "home");
  assert.equal(display("Combo Torriden 398K").subtitle, "");
});
