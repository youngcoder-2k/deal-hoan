const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const loadTs = require("./helpers/load-ts.cjs");

function render(slot = "all", tier = "all", items = []) {
  const styles = new Proxy({}, { get: (_, key) => key });
  // Icon rendering is covered in the real-browser pass; isolate the component contract here.
  const source = require("node:fs").readFileSync("app/san-deal/san-deal-client.tsx", "utf8");
  const iconStubs = Object.fromEntries([...source.matchAll(/import \{ (\w+) \} from "(@phosphor-icons[^"]+)"/g)]
    .map(([, name, path]) => [path, { [name]: () => null }]));
  const load = loadTs({
    ...iconStubs,
    "next/dynamic": () => () => null,
    "next/link": ({ children, ...props }) => React.createElement("a", props, children),
    "next/image": ({ ...props }) => React.createElement("img", props),
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "../home-redesign.module.css": { __esModule: true, default: styles },
    "./san-deal.module.css": { __esModule: true, default: styles },
    "@/app/components/deal-hub-tabs": { DealHubTabs: () => null },
    "@/app/components/header-swap-icon": { DealHubSwapIcon: () => null, WalletAvatarSwap: () => null },
  });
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
test("schedule renders accessible real-data filters, selected grid and a collapsed filter panel", () => {
  const html = render("19:00", "1k", [deal]);
  assert.match(html, /Săn deal theo giờ/);
  assert.match(html, /Hôm nay, 10\/12/);
  assert.match(html, /aria-label="Mức giá"/);
  assert.match(html, /value="1k" selected/);
  assert.match(html, /aria-label="Sắp xếp deal"/);
  assert.match(html, /aria-label="Hiển thị lưới" aria-pressed="true"/);
  assert.match(html, /<details class="moreFilters">/);
  assert.match(html, /Deal đang mở/);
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
