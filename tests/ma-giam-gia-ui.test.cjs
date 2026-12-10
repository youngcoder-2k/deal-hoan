const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const loadTs = require("./helpers/load-ts.cjs");

// Exercise the real component tree without a Next server or a signed-in session.
const files = ["ma-giam-gia-client", "voucher-row", "voucher-shell"];
const iconStubs = {};
for (const file of files) {
  const source = readFileSync(`app/ma-giam-gia/${file}.tsx`, "utf8");
  for (const [, name, path] of source.matchAll(/import \{ (\w+) \} from "(@phosphor-icons[^"]+)"/g)) {
    iconStubs[path] = { [name]: () => null };
  }
}
const load = loadTs({
  ...iconStubs,
  "next/dynamic": () => () => null,
  "next/link": ({ children, ...props }) => React.createElement("a", props, children),
  "next/image": ({ src, alt }) => React.createElement("img", { src, alt }),
  "next/navigation": { useRouter: () => ({}) },
  "./ma-giam-gia.module.css": { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) },
  "@/app/components/header-swap-icon": { WalletAvatarSwap: () => null },
});
const Component = load("app/ma-giam-gia/ma-giam-gia-client.tsx").default;
const updatedAt = "2026-12-10T14:17:42Z";
const sample = {
  id: "voucher/1", category: "back", title: "Giảm 50% tối đa 500K/0Đ ShopeeVip",
  usedPercent: 65, body: "", codes: ["INTERNAL"], postedAt: updatedAt,
  links: [{ label: "Lưu mã", isProduct: false, cleanShopeeUrl: "https://shopee.vn/m/collection" }],
};

function render(items, initialCategory = "all", now = updatedAt) {
  return renderToStaticMarkup(React.createElement(Component, {
    initialCategory, initialData: { updatedAt: now, items },
  }));
}

test("Vietnam slot clock, date and filter state match the feed; handles midnight", () => {
  const html = render([], "voucher");
  assert.match(html, /Hôm nay, 10\/12/);
  assert.match(html, /Khung 22:00/);
  assert.match(html, /<span>00<\/span>:<span>42<\/span>:<span>18<\/span>/);
  assert.match(html, /aria-pressed="true">Khung giờ/);
  assert.equal((html.match(/aria-pressed=/g) || []).length, 4);
  assert.match(html, /Chưa có mã phù hợp/);
  assert.match(html, /Xem tất cả/);
  const midnight = render([], "all", "2026-12-10T16:59:59Z");
  assert.match(midnight, /Khung 00:00/);
  assert.match(midnight, /<span>00<\/span>:<span>00<\/span>:<span>01<\/span>/);
});

test("banner-only alerts never expose a manual copy action or internal code", () => {
  const html = render([sample]);
  assert.match(html, /Giảm 50% cho Shopee VIP/);
  assert.match(html, /Tối đa 500K · Đơn từ 0đ/);
  assert.match(html, /Lưu trên Shopee/);
  assert.doesNotMatch(html, /Sao chép mã|INTERNAL/);
  assert.match(render([sample], "back", "2026-12-10T14:40:00Z"), /Qua khung/);
});

test("manual codes, product links and information-only posts have distinct actions", () => {
  const html = render([
    { ...sample, id: "1", category: "voucher", codes: ["NHACUAXINH"] },
    { ...sample, id: "2", category: "deal", codes: [], links: [{ ...sample.links[0], isProduct: true }] },
    { ...sample, id: "3", codes: [], links: [] },
  ]);
  assert.match(html, /Sao chép mã/);
  assert.match(html, /Săn ngay/);
  assert.match(html, /Chi tiết/);
  assert.equal((html.match(/<article/g) || []).length, 3);
});
