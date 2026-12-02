const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const links = loadTs({})("lib/referral/links.ts");
const antiFraud = loadTs({})("lib/referral/anti-fraud.ts");
const refRoute = loadTs({})("app/r/[code]/route.ts");

test("formatReferralCode and buildReferralLink generate clean short /r/CODE URLs", () => {
  const uid = "f773c1c7-1234-4abc-8def-0123456789ab";
  assert.equal(links.formatReferralCode(uid), "F773C1C7");
  assert.equal(
    links.buildReferralLink(uid, "https://www.dealhoan.com"),
    "https://dealhoan.com/r/F773C1C7"
  );
  assert.equal(
    links.buildReferralLink("u_f773c1c7", "https://www.dealhoan.com/"),
    "https://dealhoan.com/r/F773C1C7"
  );
  assert.equal(
    links.buildReferralLink(uid, "http://localhost:3000"),
    "http://localhost:3000/r/F773C1C7"
  );
});

test("normalizeRefCode extracts codes from clean codes, legacy codes, and full referral URLs", () => {
  assert.equal(antiFraud.normalizeRefCode("F773C1C7"), "F773C1C7");
  assert.equal(antiFraud.normalizeRefCode("u_f773c1c7"), "u_f773c1c7");
  assert.equal(
    antiFraud.normalizeRefCode("https://dealhoan.com/r/F773C1C7"),
    "F773C1C7"
  );
  assert.equal(
    antiFraud.normalizeRefCode("https://www.dealhoan.com/?ref=u_f773c1c7"),
    "u_f773c1c7"
  );
  assert.equal(
    antiFraud.normalizeRefCode("dealhoan.com/r/F773C1C7"),
    "F773C1C7"
  );
});

test("GET /r/[code] sets dh_ref cookie and redirects cleanly to /?ref=CODE", async () => {
  const req = {
    url: "https://www.dealhoan.com/r/F773C1C7",
    nextUrl: new URL("https://www.dealhoan.com/r/F773C1C7"),
    headers: new Headers({ "x-forwarded-proto": "https" }),
  };

  const res = await refRoute.GET(req, { params: Promise.resolve({ code: "F773C1C7" }) });
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), "https://www.dealhoan.com/?ref=F773C1C7");
  const setCookie = res.headers.get("set-cookie") || "";
  assert.match(setCookie, /dh_ref=F773C1C7/);
  assert.match(setCookie, /SameSite=lax/i);

  // Legacy u_xxxxxxxx format on /r/ also works
  const legacyRes = await refRoute.GET(req, { params: Promise.resolve({ code: "u_f773c1c7" }) });
  assert.equal(legacyRes.status, 307);
  assert.equal(legacyRes.headers.get("location"), "https://www.dealhoan.com/?ref=u_f773c1c7");

  // Invalid code redirects to homepage without setting a bogus cookie
  const badRes = await refRoute.GET(req, { params: Promise.resolve({ code: "not-a-code!!" }) });
  assert.equal(badRes.status, 307);
  assert.equal(badRes.headers.get("location"), "https://www.dealhoan.com/");
  assert.equal(badRes.headers.get("set-cookie"), null);
});

test("POST /api/deals/resolve shows exact 95% net cashback preview for referred User B vs 100% for normal user", async () => {
  const buildRoute = (userId, refSharePct) =>
    loadTs({
      "@/lib/supabase/server": {
        createSupabaseServerClient: async () =>
          userId
            ? { auth: { getUser: async () => ({ data: { user: { id: userId } } }) } }
            : { auth: { getUser: async () => ({ data: { user: null } }) } },
      },
      "@/lib/referral/service": {
        getUserReferralSharePercent: async () => refSharePct,
      },
      "@/lib/deals/cashback-booster": {
        getBoosterSettings: async () => ({
          userCashbackPercent: 88,
          safetyMarginPercent: 12,
          boostFactor: 1,
          maxBonusRate: 1,
          minBonusRate: 0.3,
          autoScaleWithUsers: false,
        }),
        boostCashbackRate: loadTs({})("lib/deals/cashback-booster.ts").boostCashbackRate,
      },
      "@/lib/deals/providers/hoanngay": {
        lookupHoanNgayProduct: async () => ({
          name: "Sản phẩm test 1 triệu",
          price: 1000000,
          originalPrice: 1200000,
          imageUrl: "https://cf.shopee.vn/file/test.jpg",
          seller: "Test Mall",
          isVerifiedPrice: true,
          commission: 100000, // 100.000đ gross -> -11% = 89.000đ -> *88% = 78.320đ pool
          sellerCommission: 70000,
          cashbackRate: 10,
          productLink: "https://shopee.vn/product/123456/78901234",
          shopId: "123456",
          itemId: "78901234",
          categoryText: "Điện Tử",
          platform: "Shopee",
          source: "addlivetag",
        }),
        getShopeeCategoryRate: () => 0.03,
      },
      "@/lib/deals/providers/accesstrade": {
        lookupAccessTradeProduct: async () => null,
      },
      "@/lib/deals/shopee-sync-config": {
        getAccessTradeToken: async () => "",
      },
      "@/lib/deals/vouchers": {
        getVouchers: async () => [],
      },
      "@/lib/deals/matching": {
        matchVouchersForProduct: () => [],
      },
      "@/lib/audit/logger": {
        logAuditEvent: async () => {},
      },
    })("app/api/deals/resolve/route.ts");

  const makeReq = () => {
    const req = new Request("https://www.dealhoan.com/api/deals/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://shopee.vn/product/123456/78901234" }),
    });
    req.nextUrl = new URL("https://www.dealhoan.com/api/deals/resolve");
    return req;
  };

  const oldFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("offline");
  };
  try {
    // 1. User không qua giới thiệu -> nhận trọn 88% sau thuế = 78.320đ
    const normalRoute = buildRoute("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", 0);
    const normalRes = await normalRoute.POST(makeReq());
    assert.equal(normalRes.status, 200);
    const normalJson = await normalRes.json();
    assert.equal(normalJson.product.cashback, 78320);

    // 2. User B được giới thiệu (trích 5% từ quỹ 88% cho A) -> thấy đúng 95% của 78.320đ = 74.404đ
    const referredRoute = buildRoute("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", 5);
    const referredRes = await referredRoute.POST(makeReq());
    assert.equal(referredRes.status, 200);
    const referredJson = await referredRes.json();
    assert.equal(referredJson.product.cashback, 74404);
  } finally {
    global.fetch = oldFetch;
  }
});
