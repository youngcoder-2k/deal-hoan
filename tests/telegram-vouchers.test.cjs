const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

test("extractVoucherCodes, extractUsedPercent, and cleanVoucherBody white-label Telegram voucher messages", () => {
  const load = loadTs({});
  const {
    extractVoucherCodes,
    extractUsedPercent,
    cleanVoucherBody,
    classifyVoucherPost,
  } = load("lib/deals/telegram-vouchers.ts");

  const rawBack = [
    "⏰ 15:00:08: Back Mã FBLPPL12 Giảm 28% max 100K bách hoá. Đã dùng 96%",
    "",
    "Lưu mã tại:  https://dealgiare.com/EuCA #m",
  ].join("\n");

  // Banner-save alerts ("Lưu mã tại") must NOT emit a misleading manual-entry code
  assert.deepEqual([...extractVoucherCodes(rawBack)], []);
  assert.equal(extractUsedPercent(rawBack), 96);
  assert.equal(classifyVoucherPost(rawBack, false), "back");

  // Manual ShopeeFood code, shop code, and standalone 1-line code drops ARE extractable
  assert.deepEqual(
    [...extractVoucherCodes("15H: SPFT2KHAOANXE0D giảm tối đa 30K/30K")],
    ["SPFT2KHAOANXE0D"]
  );
  assert.deepEqual(
    [...extractVoucherCodes("6 bịch Elene rút chỉ 74k\nÁp mã shop: ELEN13K")],
    ["ELEN13K"]
  );
  assert.deepEqual([...extractVoucherCodes("NHACUAXINH")], ["NHACUAXINH"]);

  const cleanedBack = cleanVoucherBody(rawBack);
  assert.equal(
    cleanedBack.title,
    "Back Mã FBLPPL12 Giảm 28% max 100K bách hoá. Đã dùng 96%"
  );
  assert.ok(!cleanedBack.body.includes("dealgiare.com"), "Must strip third-party shortlink");
  assert.ok(!cleanedBack.body.includes("#m"), "Must strip internal hashtags");

  const rawDealWithCompetitor = [
    "SOẠN ĐƠN 17H LÊN TIẾP 30% TOÀN SÀN🔥🔥",
    "👉 Nhập mã NHACUAXINH - Giảm 30%, max 100k",
    "👉 Nhập mã tại: https://dealgiare.com/OKoW",
    "👉 Áp list: https://dealgiare.com/DFa0",
    "⚠️️ Mua hàng Shopee, TiktokShop, Lazada được hoàn tiền tại: https://longhousee.com/tai-app #lan #m",
  ].join("\n");

  assert.deepEqual([...extractVoucherCodes(rawDealWithCompetitor)], ["NHACUAXINH"]);
  const cleanedDeal = cleanVoucherBody(rawDealWithCompetitor);
  assert.ok(!cleanedDeal.title.toLowerCase().includes("longhousee"));
  assert.ok(!cleanedDeal.body.toLowerCase().includes("longhousee"));
  assert.ok(!cleanedDeal.body.includes("dealgiare.com"));
  assert.ok(!cleanedDeal.body.includes("#lan"));
});

test("resolveVoucherShortlink unwraps dealgiare.com -> clean Shopee URL preserving promotionId/signature & rewraps with DealHoan affiliate", async () => {
  const load = loadTs({});
  const { resolveVoucherShortlink } = load("lib/deals/telegram-vouchers.ts");
  const { buildShopeeAffiliateUrl, formatSubIdForUser } = load("lib/deals/affiliate.ts");

  const mockFetcher = async (url) => {
    if (url === "https://dealgiare.com/DFa0") {
      return {
        ok: false,
        status: 302,
        headers: new Map([["location", "https://longhousee.online/DFa0"]]),
        async text() {
          return "";
        },
      };
    }
    if (url === "https://longhousee.online/DFa0") {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        async text() {
          return `<script>window.location="https://s.shopee.vn/an_redir?origin_link=https%3A%2F%2Fshopee.vn%2Fsearch%3FpromotionId%3D1561618027155456%26signature%3D2a8e8efc%26mmp_pid%3Dan_17318960254%26utm_term%3Dabc&affiliate_id=17391230422&sub_id=lanluong";</script>`;
        },
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const clean = await resolveVoucherShortlink("https://dealgiare.com/DFa0", {
    fetcher: mockFetcher,
  });
  assert.ok(clean, "Must resolve clean Shopee URL");
  const parsedClean = new URL(clean);
  assert.equal(parsedClean.origin + parsedClean.pathname, "https://shopee.vn/search");
  assert.equal(parsedClean.searchParams.get("promotionId"), "1561618027155456");
  assert.equal(parsedClean.searchParams.get("signature"), "2a8e8efc");
  assert.equal(parsedClean.searchParams.get("mmp_pid"), null, "Must strip old mmp_pid");
  assert.equal(parsedClean.searchParams.get("affiliate_id"), null, "Must strip old affiliate_id");

  // Re-wrapping through DealHoàn preserves promotionId + signature and injects our affiliate_id + user sub_id
  const dealhoanUrl = buildShopeeAffiliateUrl(clean, {
    affiliateId: "17333200656",
    subId: formatSubIdForUser("845a3143-b2e5-4728-9250-fd6038ed39c6"),
  });
  const parsedDh = new URL(dealhoanUrl);
  assert.equal(parsedDh.origin + parsedDh.pathname, "https://s.shopee.vn/an_redir");
  assert.equal(parsedDh.searchParams.get("affiliate_id"), "17333200656");
  assert.equal(parsedDh.searchParams.get("sub_id"), "dh845a3143b2e547289250fd6038ed39c6");
  const originInside = new URL(parsedDh.searchParams.get("origin_link"));
  assert.equal(originInside.searchParams.get("promotionId"), "1561618027155456");
  assert.equal(originInside.searchParams.get("signature"), "2a8e8efc");
});

test("resolveVoucherShortlink drops unresolved third-party s.shopee.vn shortlinks instead of leaking Last-Click commission", async () => {
  const load = loadTs({});
  const { resolveVoucherShortlink } = load("lib/deals/telegram-vouchers.ts");

  // Simulate Shopee blocking/timing out when unwrapping a third-party s.shopee.vn affiliate shortlink
  const failingFetcher = async () => {
    throw new Error("timeout");
  };

  const leaked = await resolveVoucherShortlink("https://s.shopee.vn/ThirdPartyAffSlug", {
    fetcher: failingFetcher,
  });
  assert.equal(
    leaked,
    null,
    "Must return null when a third-party s.shopee.vn shortlink cannot be unwrapped to a canonical shopee.vn URL"
  );
});

test("isPeakVoucherBurstWindow matches first 5 minutes of VN sale slots only", () => {
  const load = loadTs({});
  const { isPeakVoucherBurstWindow } = load("lib/deals/telegram-vouchers.ts");

  // 15:00:08 VN = 08:00:08 UTC -> burst ON
  assert.equal(isPeakVoucherBurstWindow(Date.parse("2026-12-07T08:00:08Z")), true);
  // 15:04:59 VN = 08:04:59 UTC -> burst ON
  assert.equal(isPeakVoucherBurstWindow(Date.parse("2026-12-07T08:04:59Z")), true);
  // 15:05:00 VN = 08:05:00 UTC -> burst OFF
  assert.equal(isPeakVoucherBurstWindow(Date.parse("2026-12-07T08:05:00Z")), false);
  // 16:01:00 VN = 09:01:00 UTC (16h is not a peak slot) -> burst OFF
  assert.equal(isPeakVoucherBurstWindow(Date.parse("2026-12-07T09:01:00Z")), false);
  // 00:02:00 VN = 17:02:00 UTC -> burst ON
  assert.equal(isPeakVoucherBurstWindow(Date.parse("2026-12-07T17:02:00Z")), true);
});

test("deduplicateVoucherPosts collapses duplicate back-code reposts within 3 minutes and prefers image", () => {
  const load = loadTs({});
  const { deduplicateVoucherPosts } = load("lib/deals/live-vouchers-store.ts");

  const duped = deduplicateVoucherPosts([
    {
      id: "longhousee/136492",
      sourceChannel: "longhousee",
      messageId: 136492,
      category: "back",
      title: "Back Mã SVIPDDVKH112M1C1200A Giảm 30% max 12TR",
      body: "",
      codes: ["SVIPDDVKH112M1C1200A"],
      usedPercent: 85,
      links: [],
      imageUrl: null,
      postedAt: "2026-12-07T06:56:44+00:00",
      syncedAt: "2026-12-07T06:57:00+00:00",
    },
    {
      id: "longhousee/136491",
      sourceChannel: "longhousee",
      messageId: 136491,
      category: "back",
      title: "Back Mã SVIPDDVKH112M1C1200A Giảm 30% max 12TR",
      body: "",
      codes: ["SVIPDDVKH112M1C1200A"],
      usedPercent: 85,
      links: [],
      imageUrl: "https://cdn.example/img.jpg",
      postedAt: "2026-12-07T06:56:12+00:00",
      syncedAt: "2026-12-07T06:56:15+00:00",
    },
  ]);

  assert.equal(duped.length, 1);
  assert.equal(duped[0].id, "longhousee/136491");
  assert.equal(duped[0].imageUrl, "https://cdn.example/img.jpg");
});
