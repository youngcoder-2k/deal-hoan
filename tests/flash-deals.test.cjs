const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

test("normalizeFlashDealItem sanitizes anomalous upstream percent, original_price, shop_name, and URLs", () => {
  const load = loadTs({});
  const { normalizeFlashDealItem } = load("lib/deals/flash-deals.ts");

  // 1. Upstream percent > 100 (e.g. 145.86) must never leak; calculate from original_price > price
  const item1 = normalizeFlashDealItem({
    id: 101,
    title: "Áo thun cotton nam nữ",
    img: "https://down-vn.img.susercontent.com/file/abc123",
    link: "https://shopee.vn/product/111/222",
    shop_name: null,
    price: 9000,
    original_price: 45000,
    percent: 145.86,
    amount: 65,
    sold: 12,
    sale_time: 1796605200,
    sale_date: "07/12",
    sale_slot: "12:00",
    shopid: 111,
    itemid: 222,
  });

  assert.ok(item1);
  assert.equal(item1.id, "101");
  assert.equal(item1.price, 9000);
  assert.equal(item1.originalPrice, 45000);
  assert.equal(item1.discountPercent, 80);
  assert.equal(item1.shopName, null);
  assert.equal(item1.productUrl, "https://shopee.vn/product/111/222");

  // 2. When original_price <= price AND percent > 100, discountPercent must clamp safely to 0 and hide bogus originalPrice
  const item2 = normalizeFlashDealItem({
    id: 102,
    title: "Cáp sạc nhanh Type-C",
    img: "vn-11134207-abc.jpg",
    shop_name: "null",
    price: 5130,
    original_price: 5000,
    percent: 145.86,
    amount: 8,
    sale_date: "7/12",
    sale_slot: "9:00",
    shopid: 333,
    itemid: 444,
  });

  assert.ok(item2);
  assert.equal(item2.originalPrice, 0);
  assert.equal(item2.discountPercent, 0);
  assert.equal(item2.shopName, null);
  assert.equal(item2.saleDate, "07/12");
  assert.equal(item2.saleSlot, "09:00");
  assert.equal(item2.imageUrl, "https://down-vn.img.susercontent.com/file/vn-11134207-abc.jpg");

  // 3. Invalid records (missing title or price <= 0) are dropped
  assert.equal(normalizeFlashDealItem({ id: 103, title: "", price: 1000, shopid: 1, itemid: 2 }), null);
  assert.equal(normalizeFlashDealItem({ id: 104, title: "Test", price: 0, shopid: 1, itemid: 2 }), null);
});

test("filterAndPaginateFlashDeals filters by date, slot, tier, minAmount, Vietnamese search, and sorts cleanly", () => {
  const load = loadTs({});
  const { normalizeFlashDealItem, filterAndPaginateFlashDeals } = load("lib/deals/flash-deals.ts");

  const sampleRaw = [
    {
      id: 1,
      title: "Bông tẩy trang 1K siêu mịn",
      price: 1000,
      original_price: 25000,
      amount: 100,
      sale_time: 1796619600,
      sale_date: "07/12",
      sale_slot: "12:00",
      shopid: 10,
      itemid: 1001,
    },
    {
      id: 2,
      title: "Ốp lưng iPhone trong suốt",
      price: 9000,
      original_price: 30000,
      amount: 60,
      sale_time: 1796619600,
      sale_date: "07/12",
      sale_slot: "12:00",
      shopid: 10,
      itemid: 1002,
    },
    {
      id: 3,
      title: "Áo thun unisex cotton dày",
      price: 29000,
      original_price: 120000,
      amount: 15,
      sale_time: 1796630400,
      sale_date: "07/12",
      sale_slot: "15:00",
      shopid: 20,
      itemid: 1003,
    },
    {
      id: 4,
      title: "Tai nghe Bluetooth chống ồn",
      price: 149000,
      original_price: 250000,
      amount: 80,
      sale_time: 1796446800,
      sale_date: "05/12",
      sale_slot: "19:00",
      shopid: 30,
      itemid: 1004,
    },
  ];
  const deals = sampleRaw.map(normalizeFlashDealItem).filter(Boolean);

  // Vietnam time: 2026-12-07 11:30:00 +07:00
  const nowMs = Date.parse("2026-12-07T04:30:00Z");

  // Default "today" selects 07/12 (3 items)
  const todayRes = filterAndPaginateFlashDeals(deals, { date: "today", nowMs });
  assert.equal(todayRes.activeDate, "07/12");
  assert.equal(todayRes.totalForDate, 3);
  assert.equal(todayRes.totalInFeed, 4);
  assert.equal(todayRes.slotCounts["12:00"], 2);
  assert.equal(todayRes.slotCounts["15:00"], 1);
  assert.equal(todayRes.tierCounts["1k"], 1);
  assert.equal(todayRes.tierCounts["9k"], 2);
  assert.equal(todayRes.tierCounts["29k"], 3);
  assert.equal(todayRes.tierCounts.deep, 3);

  // Fallback when today has no deals -> picks latest date in feed (07/12)
  const futureRes = filterAndPaginateFlashDeals(deals, {
    date: "today",
    nowMs: Date.parse("2026-12-10T04:30:00Z"),
  });
  assert.equal(futureRes.activeDate, "07/12");
  assert.equal(futureRes.total, 3);

  // Diacritic-insensitive Vietnamese search ("ao thun" matches "Áo thun unisex cotton dày")
  const searchRes = filterAndPaginateFlashDeals(deals, {
    date: "all",
    q: "ao thun cotton",
    nowMs,
  });
  assert.equal(searchRes.total, 1);
  assert.equal(searchRes.items[0].id, "3");

  // Tier 1K + minAmount >= 50
  const tier1kRes = filterAndPaginateFlashDeals(deals, {
    date: "07/12",
    tier: "1k",
    minAmount: 50,
    nowMs,
  });
  assert.equal(tier1kRes.total, 1);
  assert.equal(tier1kRes.items[0].price, 1000);

  // Seeded random sort is deterministic across pages
  const randPage1 = filterAndPaginateFlashDeals(deals, {
    date: "all",
    sort: "random",
    seed: 123456,
    page: 1,
    limit: 2,
    nowMs,
  });
  const randPage2 = filterAndPaginateFlashDeals(deals, {
    date: "all",
    sort: "random",
    seed: 123456,
    page: 2,
    limit: 2,
    nowMs,
  });
  assert.equal(randPage1.hasMore, true);
  assert.equal(randPage2.hasMore, false);
  const combinedIds = new Set([...randPage1.items, ...randPage2.items].map((d) => d.id));
  assert.equal(combinedIds.size, 4, "Seeded pagination must visit every item once without duplicates");
});

test("queryFlashDeals deduplicates upstream rows, caches responses, and falls back to stale cache on failure", async () => {
  const load = loadTs({});
  const { queryFlashDeals } = load("lib/deals/flash-deals.ts");

  let calls = 0;
  const okFetcher = async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      async json() {
        return [
          {
            id: 1,
            title: "Deal trùng 1 (giá cao)",
            price: 19000,
            original_price: 50000,
            amount: 20,
            sale_date: "07/12",
            sale_slot: "12:00",
            shopid: 100,
            itemid: 999,
          },
          {
            id: 2,
            title: "Deal trùng 1 (giá thấp hơn)",
            price: 9000,
            original_price: 50000,
            amount: 20,
            sale_date: "07/12",
            sale_slot: "12:00",
            shopid: 100,
            itemid: 999,
          },
        ];
      },
    };
  };

  const first = await queryFlashDeals(
    { date: "07/12", nowMs: Date.parse("2026-12-07T04:00:00Z") },
    { forceRefresh: true, fetcher: okFetcher }
  );
  assert.equal(calls, 1);
  assert.equal(first.total, 1, "Duplicate itemId in same date+slot must deduplicate");
  assert.equal(first.items[0].price, 9000, "Deduplication must retain lower price");
  assert.equal(first.stale, false);

  // Cached hit should not call fetcher again
  const second = await queryFlashDeals(
    { date: "07/12", nowMs: Date.parse("2026-12-07T04:01:00Z") },
    { fetcher: okFetcher }
  );
  assert.equal(calls, 1);
  assert.equal(second.total, 1);

  // Forced refresh failure must gracefully serve stale cache
  const failingFetcher = async () => {
    throw new Error("upstream timeout");
  };
  const fallback = await queryFlashDeals(
    { date: "07/12", nowMs: Date.parse("2026-12-07T04:02:00Z") },
    { forceRefresh: true, fetcher: failingFetcher }
  );
  assert.equal(fallback.stale, true);
  assert.equal(fallback.total, 1);
});

test("Flash deal Shopee affiliate tracking link attaches user sub_id and affiliate_id cleanly", () => {
  const load = loadTs({});
  const { buildShopeeAffiliateUrl, formatSubIdForUser } = load("lib/deals/affiliate.ts");

  const userId = "845a3143-b2e5-4728-9250-fd6038ed39c6";
  const tracked = buildShopeeAffiliateUrl("https://shopee.vn/product/12345/67890", {
    affiliateId: "17333200656",
    subId: formatSubIdForUser(userId),
  });

  const parsed = new URL(tracked);
  assert.equal(parsed.origin + parsed.pathname, "https://s.shopee.vn/an_redir");
  assert.equal(parsed.searchParams.get("origin_link"), "https://shopee.vn/product/12345/67890");
  assert.equal(parsed.searchParams.get("affiliate_id"), "17333200656");
  assert.equal(parsed.searchParams.get("sub_id"), "dh845a3143b2e547289250fd6038ed39c6");
});
