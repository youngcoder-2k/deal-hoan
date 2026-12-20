const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const loadTs = require("./helpers/load-ts.cjs");

function render(slot = "all", tier = "all", items = [], pending = false) {
  const css = { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
  // Icon rendering is covered in the real-browser pass; isolate the component contract here.
  const source = ["san-deal/san-deal-client", "san-deal/deal-controls", "components/site-header", "components/deal-hub-tabs"]
    .map(file => readFileSync(`app/${file}.tsx`, "utf8")).join("\n");
  const iconStubs = Object.fromEntries([...source.matchAll(/import \{ (\w+) \} from "(@phosphor-icons[^"]+)"/g)]
    .map(([, name, path]) => [path, { [name]: () => null }]));
  const load = loadTs({
    ...iconStubs,
    "next/dynamic": () => () => null,
    "next/link": ({ children, prefetch, ...props }) => React.createElement("a", props, children),
    "next/image": ({ ...props }) => React.createElement("img", props),
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "../home-redesign.module.css": css,
    "./san-deal.module.css": css,
    "./deal-hub-tabs.module.css": css,
    "@/app/components/header-swap-icon": { DealHubSwapIcon: () => null, WalletAvatarSwap: () => null },
  });
  if (pending) return renderToStaticMarkup(React.createElement(load("app/san-deal/loading.tsx").default));
  const Component = load("app/san-deal/san-deal-client.tsx").default;
  return renderToStaticMarkup(React.createElement(Component, {
    initialQuery: "", initialSlot: slot, initialTier: tier,
    initialData: {
      items, activeDate: "10/12", todayDate: "10/12",
      updatedAt: "2026-12-10T12:00:00Z", total: items.length, totalForDate: items.length,
      availableDates: [{ date: "10/12", count: items.length }],
      availableSlots: ["15:00", "17:00", "19:00", "21:00"],
      slotCounts: { "15:00": 0, "17:00": 0, "19:00": items.length, "21:00": 0 },
      tierCounts: { all: items.length, "1k": items.length }, page: 1, hasMore: false,
    },
  }));
}
const deal = {
  id: "test-1", title: "Bông tắm thử nghiệm", price: 1000, originalPrice: 15000,
  discountPercent: 93, amount: 12, saleSlot: "19:00", saleDate: "10/12",
  imageUrl: "https://example.com/product.jpg", productUrl: "https://shopee.vn/product/1/2",
};
test("the shared site header omits search and hamburger menu, and selects only the deals tab", () => {
  const html = render();
  assert.match(html, /class="utility".*Cách hoạt động.*Liên hệ/);
  assert.doesNotMatch(html, /class="utility"[\s\S]*?(?:href="tel:|facebook\.com)/);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  const header = html.match(/<header\b.*?<\/header>/)[0];
  assert.doesNotMatch(header, /role="search"/);
  assert.doesNotMatch(header, /aria-label="Mở menu"/);
  assert.match(header, /class="swapDealsPill"/);
  assert.match(header, /href="\/san-deal"[^>]*>\s*Săn Deal &amp; Mã/);
  assert.match(header, /Đăng nhập/);
  const tabs = html.match(/<nav [^>]*aria-label="Chuyển mục Săn Deal và Mã giảm giá".*?<\/nav>/)?.[0];
  assert.ok(tabs, "Missing deal hub tabs");
  assert.match(tabs, /href="\/san-deal"[^>]*aria-current="page"/);
  assert.match(tabs, /href="\/ma-giam-gia"/);
  assert.equal((tabs.match(/aria-current="page"/g) || []).length, 1);
});
test("schedule renders accessible real-data filters, selected grid and a collapsed filter panel", () => {
  const html = render("19:00", "1k", [deal]);
  assert.match(html, /Săn deal theo giờ/);
  assert.match(html, /Hôm nay, 10\/12/);
  assert.match(html, /role="group" aria-label="Mức giá"/);
  assert.match(html, /aria-pressed="true"><span>1K<\/span>/);
  assert.match(html, /aria-label="Sắp xếp deal"/);
  assert.match(html, /aria-label="Hiển thị lưới" aria-pressed="true"/);
  assert.match(html, /<details class="moreFilters">/);
  assert.match(html, /1 deal · 19:00/);
  assert.match(html, /class="mobileSearch"/);
  assert.doesNotMatch(html, /class="heroBanner"|class="controlsCard"/);
});
test("product card contract remains intact below the new filters", () => {
  const html = render("all", "all", [deal]);
  for (const text of ["Bông tắm thử nghiệm", "1.000đ", "15.000đ", "SL: 12", "Shopee", "Săn ngay",
    "Copy link hoàn tiền", "Lưu yêu thích", "Ẩn deal này", "DEAL 1K"]) assert.ok(html.includes(text), text);
  assert.match(html, /<div class="grid "><article class="card">/);
  assert.match(html, /aria-label="Hiển thị danh sách" aria-pressed="false"/);
});
test("empty result keeps the reset action and favorites remain accessible in expanded filters", () => {
  const html = render();
  assert.match(html, /Không tìm thấy deal phù hợp/);
  assert.match(html, /Xem tất cả deal hôm nay/);
  assert.match(html, /Yêu thích/);
  assert.match(html, /SL ≥ 50/);
  assert.match(html, /Làm mới danh sách/);
});

test("first paint uses the real schedule, toolbar and product grid, not the old promo banner", () => {
  const shell = render("all", "all", [], true);
  const ready = render("all", "all", [deal]);
  for (const html of [shell, ready]) {
    assert.equal((html.match(/<header\b/g) || []).length, 1);
    assert.match(html, /<main [^>]*>.*aria-current="page".*Săn Deal 1K/);
    assert.match(html, /class="scheduleBanner".*deal-clock.png.*Săn deal theo giờ.*Khung giờ Flash Sale/);
    assert.match(html, /class="filterToolbar".*Mức giá.*Sắp xếp deal.*Bộ lọc.*Hiển thị lưới.*Làm mới danh sách/);
    assert.doesNotMatch(html, /Săn Deal Flash Sale 1K|Bản Tin Mã Back/);
  }
  assert.match(shell, /aria-busy="true"/);
  assert.match(shell, /class="grid".*class="skeletonCard"/);
  assert.doesNotMatch(shell, /Không tìm thấy deal|Chưa tải được/);
  assert.doesNotMatch(ready, /class="skeletonCard"|inert=/);
});
