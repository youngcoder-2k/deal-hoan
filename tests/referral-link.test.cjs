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

test("getUserReferralSummary enforces strict role privacy: User B never sees A's 5% share, User A does not see B's 100k milestone progress", async () => {
  const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const referralRow = {
    id: "11111111-1111-4111-8111-111111111111",
    referrer_id: USER_A,
    referee_id: USER_B,
    ref_code: "u_aaaaaaaa",
    status: "locked",
    referrer_reward: 0,
    referee_reward: 20000,
    referrer_min_qualifying: 0,
    referee_min_qualifying: 100000,
    fraud_status: "clean",
    fraud_reasons: [],
    expires_at: new Date(Date.now() + 80 * 86400 * 1000).toISOString(),
    unlocked_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const makeMockDb = (targetUserId) => ({
    rpc: async (fn, params) => {
      if (fn === "evaluate_referral_unlocks_for_user") {
        return { data: { unlocked: 0, review_pending: 0, expired: 0 }, error: null };
      }
      if (fn === "compute_user_qualifying_cashback") {
        return { data: params.p_user_id === USER_A ? 250000 : 45000, error: null };
      }
      return { data: null, error: null };
    },
    auth: {
      admin: {
        getUserById: async (uid) => ({
          data: {
            user: {
              id: uid,
              email: uid === USER_A ? "user.a@gmail.com" : "user.b@gmail.com",
              created_at: new Date().toISOString(),
              user_metadata: { full_name: uid === USER_A ? "Tuyến Anh" : "Tiến Dũng" },
            },
          },
          error: null,
        }),
      },
    },
    from: (table) => {
      if (table === "user_wallets") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  balance: targetUserId === USER_A ? 5000 : 45000,
                  pending_balance: targetUserId === USER_A ? 2500 : 0,
                  locked_balance: targetUserId === USER_A ? 0 : 20000,
                  total_withdrawn: 0,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "user_referrals") {
        return {
          select: () => ({
            or: () => ({
              order: async () => ({ data: [referralRow], error: null }),
            }),
          }),
        };
      }
      if (table === "cashback_orders") {
        return {
          select: () => ({
            eq: async () => ({ count: 1, error: null }),
          }),
        };
      }
      if (table === "referral_order_commissions") {
        return {
          select: () => ({
            eq: () => ({
              neq: () => ({
                limit: async () => ({
                  data:
                    targetUserId === USER_A
                      ? [
                          {
                            referral_id: referralRow.id,
                            referee_id: USER_B,
                            commission_amount: 2500,
                            status: "pending",
                          },
                        ]
                      : [],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    },
  });

  const makeService = (uid) =>
    loadTs({
      "@/lib/supabase/service": { getSupabaseServiceClient: () => makeMockDb(uid) },
      "./config": {
        getReferralSettings: async () => ({
          enabled: true,
          referrerCommissionSharePercent: 5,
          referrerReward: 0,
          refereeReward: 20000,
          referrerMinQualifyingCashback: 0,
          refereeMinQualifyingCashback: 100000,
          expiryDays: 90,
          blockSameDevice: true,
          blockSameBankAccount: true,
          flagSameIpHours: 24,
          maxReferralsPerIp7d: 3,
          maxAccountAgeDays: 1,
        }),
      },
    })("lib/referral/service.ts");

  // 1. User B: KHÔNG được thấy tỷ lệ 5% của A và KHÔNG thấy tiến độ của A
  const summaryB = await makeService(USER_B).getUserReferralSummary(USER_B, "https://dealhoan.com");
  assert.equal(summaryB.settings.referrerCommissionSharePercent, 0);
  assert.equal(summaryB.settings.referrerReward, 0);
  assert.equal(summaryB.settings.refereeReward, 20000);
  assert.ok(summaryB.incoming);
  assert.equal(summaryB.incoming.rewardAmount, 20000);
  assert.equal(summaryB.incoming.refereeQualifying, 45000);
  assert.equal(summaryB.incoming.refereeTarget, 100000);
  assert.equal(summaryB.incoming.referrerQualifying, 0);
  assert.equal(summaryB.incoming.referrerTarget, 0);

  // 2. User A: thấy đúng 5% hoa hồng trọn đời + hoa hồng từ đơn của B, KHÔNG thấy tiến độ mốc 100k của B
  const summaryA = await makeService(USER_A).getUserReferralSummary(USER_A, "https://dealhoan.com");
  assert.equal(summaryA.settings.referrerCommissionSharePercent, 5);
  assert.equal(summaryA.incoming, null);
  assert.equal(summaryA.totalCommissionPending, 2500);
  assert.equal(summaryA.outgoing.length, 1);
  assert.equal(summaryA.outgoing[0].earnedCommissionPending, 2500);
  assert.equal(summaryA.outgoing[0].refereeQualifying, 0);
  assert.equal(summaryA.outgoing[0].refereeTarget, 0);
});
