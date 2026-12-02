const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const addlivetag = loadTs({})("lib/deals/providers/addlivetag.ts");

test("extractShopeeItemIdFromUrl parses product, slug, and origin_link URLs", () => {
  assert.equal(
    addlivetag.extractShopeeItemIdFromUrl("https://shopee.vn/product/1904989182/57215495704"),
    "57215495704"
  );
  assert.equal(
    addlivetag.extractShopeeItemIdFromUrl("https://shopee.vn/Tai-nghe-i.1904989182.57215495704?sp_atk=1"),
    "57215495704"
  );
  assert.equal(
    addlivetag.extractShopeeItemIdFromUrl(
      "https://s.shopee.vn/an_redir?origin_link=https%3A%2F%2Fshopee.vn%2Fproduct%2F1608621545%2F43363310862&affiliate_id=17333200656"
    ),
    "43363310862"
  );
  assert.equal(addlivetag.extractShopeeItemIdFromUrl("https://s.shopee.vn/Zdvy2iud"), null);
});

test("lookupAddLiveTagShopeeProduct uses item_id, sends X-API-Key, and parses category + commissions", async () => {
  const seen = [];
  const mockFetcher = async (url, init) => {
    seen.push({ url, apiKey: init.headers["X-API-Key"] });
    return new Response(
      JSON.stringify({
        status: "success",
        productInfo: {
          itemId: 26643750654,
          shopId: 123456,
          catName: "Gương",
          catPath: ["Nhà cửa & Đời sống", "Trang trí nhà cửa", "Gương"],
          catGroup: "Nhà cửa",
          productName: "Gương Cánh Trượt Toàn Thân WOOD DECOR",
          shopName: "Wood Decor Store",
          price: 699000,
          imageUrl: "https://cf.shopee.vn/file/mirror.jpg",
          productLink: "https://shopee.vn/product/123456/26643750654",
          rating: "4.90",
          commission: 59415,
          sellerComFinal: 41940,
          shopeeComFinal: 17475,
          totalRatePercent: 8.5,
          isXtra: true,
          isCapped: false,
        },
      }),
      { status: 200 }
    );
  };

  const res = await addlivetag.lookupAddLiveTagShopeeProduct(
    "https://shopee.vn/product/123456/26643750654",
    { apiKey: "test_key_123", fetcher: mockFetcher }
  );

  assert.equal(seen.length, 1);
  assert.equal(seen[0].apiKey, "test_key_123");
  assert.match(seen[0].url, /item_id=26643750654/);
  assert.equal(res.source, "addlivetag");
  assert.equal(res.price, 699000);
  assert.equal(res.sellerCommission, 41940);
  assert.equal(res.shopeeCommission, 17475);
  assert.equal(res.commission, 59415);
  assert.equal(res.isXtra, true);
  assert.equal(res.seller, "Wood Decor Store");
  assert.equal(res.rating, "4.9");
  assert.match(res.categoryText, /Nhà cửa & Đời sống/);
});

test("lookupAddLiveTagShopeeProduct falls back to url param for shortlinks and returns null on HTTP error", async () => {
  let calledUrl = "";
  const okShort = await addlivetag.lookupAddLiveTagShopeeProduct("https://s.shopee.vn/abc123", {
    apiKey: "test_key",
    fetcher: async (url) => {
      calledUrl = url;
      return new Response("Rate Limited", { status: 429 });
    },
  });

  assert.equal(okShort, null);
  assert.match(calledUrl, /url=https%3A%2F%2Fs\.shopee\.vn%2Fabc123/);

  const noKey = await addlivetag.lookupAddLiveTagShopeeProduct(
    "https://shopee.vn/product/1/2",
    { apiKey: "" }
  );
  assert.equal(noKey, null);
});

test("lookupAddLiveTagTikTokProduct parses TikTok Shop price, shop, image and commission", async () => {
  const res = await addlivetag.lookupAddLiveTagTikTokProduct("https://vt.tiktok.com/ZSs66vgaD/", {
    apiKey: "test_key",
    fetcher: async (url, init) => {
      assert.equal(init.headers["X-API-Key"], "test_key");
      assert.match(url, /tiktok\/product\.php\?url=/);
      return new Response(
        JSON.stringify({
          status: "success",
          productInfo: {
            productId: "1736270422342206747",
            productName: "Cơ Bida Way Cues LD Series",
            shopName: "Như Ý Billiards Shops",
            price: 4999999,
            imageUrl: "https://p16-oec-sg.ibyteimg.com/test.jpg",
            hasCommission: true,
            commission: 300000,
            commissionRatePercent: 6,
          },
        }),
        { status: 200 }
      );
    },
  });

  assert.equal(res.productId, "1736270422342206747");
  assert.equal(res.price, 4999999);
  assert.equal(res.grossCommission, 300000);
  assert.equal(res.commissionRatePercent, 6);
  assert.equal(res.seller, "Như Ý Billiards Shops");
});

test("POST /api/deals/resolve applies 11% tax/fee deduction then admin userCashbackPercent for both Shopee (AddLiveTag) and TikTok Shop (RioHub)", async () => {
  const customBooster = {
    userCashbackPercent: 80.0,
    safetyMarginPercent: 20.0,
    boostFactor: 1.0,
    maxBonusRate: 1.0,
    minBonusRate: 0.3,
    autoScaleWithUsers: false,
  };
  const booster = loadTs({})("lib/deals/cashback-booster.ts");

  const post = loadTs({
    "@/lib/supabase/server": { createSupabaseServerClient: async () => null },
    "@/lib/deals/cashback-booster": {
      ...booster,
      getBoosterSettings: async () => customBooster,
    },
    "@/lib/deals/providers/hoanngay": {
      lookupHoanNgayProduct: async () => ({
        name: "Tai nghe Bluetooth thể thao",
        price: 530800,
        originalPrice: 717000,
        imageUrl: "https://cf.shopee.vn/file/earbud.jpg",
        seller: "Audio Store",
        isVerifiedPrice: true,
        commission: 39810, // 26.540 Xtra + 13.270 Shopee (2.5%)
        sellerCommission: 26540,
        cashbackRate: 7.5,
        productLink: "https://shopee.vn/product/1904989182/57215495704",
        shopId: "1904989182",
        itemId: "57215495704",
        categoryText: "Thiết Bị Âm Thanh Tai nghe nhét tai & chụp tai Điện tử",
        platform: "Shopee",
        source: "addlivetag",
      }),
      getShopeeCategoryRate: () => 0.045,
    },
    "@/lib/deals/riohub-affiliate": {
      TIKTOK_SHOP_NOT_SUPPORTED_MESSAGE: "Hiện tại shop bạn mua chưa hỗ trợ hoàn tiền.",
      resolveRioHubTikTokProduct: async () => ({
        ok: true,
        product: {
          productId: "1736270422342206747",
          name: "Cơ Bida Way Cues",
          price: 4999999,
          originalPrice: 6500000,
          imageUrl: "https://p16-oec-sg.ibyteimg.com/test.jpg",
          seller: "Như Ý Billiards",
          affiliateUrl: "https://www.tiktok.com/t/ZSs66vgaD/",
          grossCommission: 300000,
          commissionRatePercent: 0, // Edge case: rate missing while grossCommission is known
          isVerifiedPrice: true,
        },
      }),
    },
    "@/lib/deals/vouchers": { getVouchers: async () => [] },
  })("app/api/deals/resolve/route.ts").POST;

  const oldFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("offline");
  };
  try {
    // 1. Shopee AddLiveTag: gross 39.810 -> -11% tax/fee = 35.431 -> * 80% admin config = 28.345đ
    const shopeeRes = await post({
      json: async () => ({ url: "https://shopee.vn/product/1904989182/57215495704" }),
      headers: new Headers(),
      nextUrl: new URL("https://dealhoan.com/api/deals/resolve"),
    });
    const shopeeData = await shopeeRes.json();
    assert.equal(shopeeRes.status, 200);
    assert.equal(shopeeData.product.cashback, Math.round(Math.round(39810 * 0.89) * 0.8));

    // 2. TikTok RioHub: gross 300.000 -> -11% tax/fee = 267.000 -> * 80% admin config = 213.600đ
    const tiktokRes = await post({
      json: async () => ({ url: "https://vt.tiktok.com/ZSs66vgaD/" }),
      headers: new Headers(),
      nextUrl: new URL("https://dealhoan.com/api/deals/resolve"),
    });
    const tiktokData = await tiktokRes.json();
    assert.equal(tiktokRes.status, 200);
    assert.equal(tiktokData.product.cashback, Math.round(Math.round(300000 * 0.89) * 0.8));
  } finally {
    global.fetch = oldFetch;
  }
});
