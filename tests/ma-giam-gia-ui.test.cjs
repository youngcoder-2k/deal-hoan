const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const loadTs = require("./helpers/load-ts.cjs");

// Exercise the real component tree without a Next server or a signed-in session.
const files = [
  "ma-giam-gia/ma-giam-gia-client", "ma-giam-gia/voucher-row", "ma-giam-gia/voucher-shell",
  "components/site-header", "components/deal-hub-tabs",
];
const iconStubs = {};
for (const file of files) {
  const source = readFileSync(`app/${file}.tsx`, "utf8");
  for (const [, name, path] of source.matchAll(/import \{ (\w+) \} from "(@phosphor-icons[^"]+)"/g)) {
    iconStubs[path] = { [name]: () => null };
  }
}
const css = { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
const load = loadTs({
  ...iconStubs,
  "next/dynamic": () => () => null,
  "next/link": ({ children, prefetch, ...props }) => React.createElement("a", props, children),
  "next/image": ({ src, alt }) => React.createElement("img", { src, alt }),
  "next/navigation": { useRouter: () => ({}) },
  "./ma-giam-gia.module.css": css,
  "../home-redesign.module.css": css,
  "./deal-hub-tabs.module.css": css,
  "@/app/components/header-swap-icon": { DealHubSwapIcon: () => null, WalletAvatarSwap: () => null },
});
const Component = load("app/ma-giam-gia/ma-giam-gia-client.tsx").default;
const updatedAt = "2026-12-10T14:17:42Z";
const sample = {
  id: "voucher/1", category: "back", title: "Giảm 50% tối đa 500K/0Đ ShopeeVip",
  usedPercent: 65, body: "", codes: ["INTERNAL"], postedAt: updatedAt,
  links: [{ label: "Lưu mã", isProduct: false, cleanShopeeUrl: "https://shopee.vn/m/collection" }],
};

function render(items, initialCategory = "all", now = updatedAt, initialNowMs) {
  return renderToStaticMarkup(React.createElement(Component, {
    initialCategory, initialNowMs, initialData: { updatedAt: now, items },
  }));
}

test("voucher page and loading shell share the site header and active voucher tab", () => {
  const Loading = load("app/ma-giam-gia/loading.tsx").default;
  const pending = renderToStaticMarkup(React.createElement(Loading));
  const ready = render([]);
  for (const html of [pending, ready]) {
    assert.match(html, /class="utility".*Cách hoạt động.*Liên hệ/);
    assert.doesNotMatch(html, /class="utility"[\s\S]*?(?:href="tel:|facebook\.com)/);
    assert.equal((html.match(/<header\b/g) || []).length, 1);
    const header = html.match(/<header\b.*?<\/header>/)[0];
    const logo = header.match(/<a [^>]*aria-label="Deal Hoàn – Trang chủ"[^>]*>.*?<\/a>/)?.[0];
    assert.ok(logo?.includes('href="/"'));
    assert.equal((logo.match(/<img\b/g) || []).length, 1);
    assert.match(logo, /src="\/brand\/deal-hoan-header\.webp"/);
    assert.doesNotMatch(header, /role="search"/);
    assert.doesNotMatch(header, /aria-label="Mở menu"/);
    assert.match(header, /class="swapDealsPill"/);
    assert.match(header, /href="\/san-deal"[^>]*>\s*Săn Deal &amp; Mã/);
    assert.match(header, /Đăng nhập/);
    assert.match(html, /class="banner".*voucher-ticket.webp.*Mã giảm giá Shopee.*role="timer"/);
    assert.match(html, /class="guideStrip".*Chọn mã.*Lưu trên Shopee.*Chốt đơn nhận hoàn/);
    assert.match(html, /class="toolbar".*Loại mã.*Mã mới về.*Theo khung giờ.*Deal hời/);
    const tabs = html.match(/<nav [^>]*aria-label="Chuyển mục Săn Deal và Mã giảm giá".*?<\/nav>/)?.[0];
    assert.ok(tabs, "Missing deal hub tabs");
    assert.match(tabs, /href="\/ma-giam-gia"[^>]*aria-current="page"/);
    assert.match(tabs, /href="\/san-deal"/);
    assert.equal((tabs.match(/aria-current="page"/g) || []).length, 1);
  }
  assert.match(pending, /aria-busy="true"/);
  assert.match(pending, /<button [^>]*disabled[^>]*>Đăng nhập/);
  assert.doesNotMatch(ready, /<button [^>]*disabled[^>]*>Đăng nhập/);
});

test("the shared header shows the wallet for members and the admin link only for admins", () => {
  const { SiteHeader } = load("app/components/site-header.tsx");
  const account = { user: { user_metadata: { full_name: "Hoan Nguyen" } }, userBalance: 12500 };
  for (const section of ["home", "deals", "vouchers"]) {
    for (const isUserAdmin of [false, true]) {
      const html = renderToStaticMarkup(React.createElement(SiteHeader, {
        section, search: { value: "nhà bếp" }, account: { ...account, isUserAdmin },
      }));
      assert.doesNotMatch(html, /role="search"/);
      assert.doesNotMatch(html, /aria-label="Mở menu"/);
      assert.match(html, /class="account-wallet-btn".*>Hoan<.*>12\.5k</);
      assert.match(html, /aria-label="Mở ví và tài khoản Hoan Nguyen".*>Hoan<.*>12\.5k</);
      assert.doesNotMatch(html, /Đăng nhập/);
      assert.equal(html.includes('href="/admin"'), isUserAdmin);
    }
  }
});

test("Vietnam slot clock, date and filter state match the feed; handles midnight", () => {
  const html = render([], "voucher");
  assert.match(html, /Hôm nay, 10\/12/);
  assert.match(html, /Khung 22:00/);
  assert.match(html, /<span>00<\/span>:<span>42<\/span>:<span>18<\/span>/);
  assert.match(html, /aria-pressed="true">Theo khung giờ/);
  assert.equal((html.match(/aria-pressed=/g) || []).length, 4);
  assert.match(html, /Chưa có mã phù hợp/);
  assert.match(html, /Xem tất cả/);
  const midnight = render([], "all", "2026-12-10T16:59:59Z");
  assert.match(midnight, /Khung 00:00/);
  const staleFeed = render([], "all", updatedAt, Date.parse("2026-12-10T16:59:59Z"));
  assert.match(staleFeed, /Khung 00:00/);
  assert.match(staleFeed, /Cập nhật 21:17/);
  assert.match(midnight, /<span>00<\/span>:<span>00<\/span>:<span>01<\/span>/);
});

test("banner-only alerts never expose a manual copy action or internal code", () => {
  const html = render([sample]);
  const item = html.match(/<article[\s\S]*?<\/article>/)?.[0] || "";
  assert.match(item, /Giảm 50% cho Shopee VIP/);
  assert.match(item, /Tối đa 500K · Đơn từ 0đ/);
  assert.match(item, /Lưu trên Shopee/);
  assert.doesNotMatch(item, /Chép mã|INTERNAL/);
  assert.match(render([sample], "back", "2026-12-10T14:40:00Z"), /Có thể đã hết/);
});

test("manual codes, multi-link roundups, product links and information-only posts have distinct actions", () => {
  const html = render([
    { ...sample, id: "1", category: "voucher", codes: ["NHACUAXINH"] },
    { ...sample, id: "2", category: "deal", codes: [], links: [{ ...sample.links[0], isProduct: true }] },
    {
      ...sample,
      id: "3",
      category: "voucher",
      codes: [],
      links: [
        { label: "Lưu mã ShopeeVIP", isProduct: false, cleanShopeeUrl: "https://shopee.vn/m/goi-shopeevip" },
        { label: "Lưu mã Hàng Việt", isProduct: false, cleanShopeeUrl: "https://shopee.vn/m/shopeehangviet" },
      ],
    },
    { ...sample, id: "4", codes: [], links: [] },
  ]);
  assert.match(html, /Chép mã/);
  assert.match(html, /NHACUAXINH/);
  assert.match(html, /Săn ngay/);
  assert.match(html, /Xem 2 link/);
  assert.match(html, /Chi tiết/);
  assert.equal((html.match(/<article/g) || []).length, 4);
});
