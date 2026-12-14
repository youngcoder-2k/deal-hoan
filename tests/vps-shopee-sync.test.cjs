const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const loadTs = require("./helpers/load-ts.cjs");

async function loadVpsHelpers() {
  const href = pathToFileURL(
    path.join(process.cwd(), "scripts", "vps-shopee-helpers.mjs")
  ).href;
  return import(href);
}

test("isAuthorizedBearerCron enforces explicit Bearer secret and rejects header-only x-vercel-cron", () => {
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "vps_test_secret_1234567890";
  try {
    const { isAuthorizedBearerCron, isAuthorizedCron } = loadTs({})("lib/cron/auth.ts");

    assert.equal(
      isAuthorizedBearerCron(
        new Request("https://dealhoan.com/api/admin/shopee/sync", {
          headers: { authorization: "Bearer vps_test_secret_1234567890" },
        })
      ),
      true
    );

    // Must NOT accept x-vercel-cron without Bearer token
    const vercelHeaderOnly = new Request("https://dealhoan.com/api/admin/shopee/sync", {
      headers: { "x-vercel-cron": "1" },
    });
    assert.equal(isAuthorizedBearerCron(vercelHeaderOnly), false);
    assert.equal(isAuthorizedCron(vercelHeaderOnly), true);

    assert.equal(
      isAuthorizedBearerCron(
        new Request("https://dealhoan.com/api/admin/shopee/sync", {
          headers: { authorization: "Bearer wrong_secret" },
        })
      ),
      false
    );
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

test("POST /api/admin/shopee/sync allows Bearer CRON_SECRET only for CSV ingestion and blocks config changes", async () => {
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "vps_test_secret_abcdef";
  const recordedCalls = [];
  const auditLogs = [];
  let savedConfig = null;

  try {
    const route = loadTs({
      "next/server": {
        NextResponse: {
          json: (body, init = {}) => ({ status: init.status ?? 200, body }),
        },
      },
      "@/lib/auth/admin-server": {
        checkAdminApiAuth: async () => ({ isAuthorized: false, user: null }),
      },
      "@/lib/auth/admin": {
        getSupabaseAdminClient: () => null,
      },
      "@/lib/deals/order-sync-config": {
        loadOrderSyncConfig: async () => ({ autoSyncEnabled: true }),
        saveOrderSyncConfig: async (patch) => {
          savedConfig = patch;
          return patch;
        },
        publicOrderSyncConfig: (c) => c,
      },
      "@/lib/deals/order-sync": {
        syncShopeeOrders: async () => ({ code: 200, body: { success: true } }),
        syncShopeeFoodOrders: async () => ({ code: 200, body: { success: true } }),
      },
      "@/lib/deals/cashback": {
        loadAllAuthUserIds: async () => new Set(["11111111-1111-4111-8111-111111111111"]),
        recordCashbackOrder: async (params) => {
          recordedCalls.push(params);
          return {
            success: true,
            order: {
              user_id: "11111111-1111-4111-8111-111111111111",
              cashback_amount: params.cashbackAmount,
              note: params.note,
            },
          };
        },
      },
      "@/lib/deals/cashback-booster": {
        getBoosterSettings: async () => ({ userCashbackPercent: 88, safetyMarginPercent: 12 }),
      },
      "@/lib/audit/logger": {
        logAuditEvent: async (evt) => {
          auditLogs.push(evt);
        },
      },
    })("app/api/admin/shopee/sync/route.ts");

    // 1. Config mutation using Bearer CRON_SECRET MUST be rejected (403)
    const cfgReq = new Request("https://dealhoan.com/api/admin/shopee/sync", {
      method: "POST",
      headers: {
        authorization: "Bearer vps_test_secret_abcdef",
        "content-type": "application/json",
      },
      body: JSON.stringify({ autoSyncEnabled: false }),
    });
    const cfgRes = await route.POST(cfgReq);
    assert.equal(cfgRes.status, 403);
    assert.equal(savedConfig, null);

    // 2. Unauthorized request MUST be rejected (403)
    const unauthReq = new Request("https://dealhoan.com/api/admin/shopee/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ csvContent: "Mã đơn hàng,Sub_id1\n123,dh1" }),
    });
    const unauthRes = await route.POST(unauthReq);
    assert.equal(unauthRes.status, 403);

    // 3. Valid CSV push with Bearer CRON_SECRET succeeds with actorType=cron
    const csvContent = [
      "Mã đơn hàng,Loại đơn hàng,Thời gian đặt hàng,Sub_id1,Tên sản phẩm,Giá trị đơn hàng,Tổng hoa hồng đơn hàng,Trạng thái đơn hàng",
      "261207VPS0001,Shopee,2026-12-07 09:00,dh11111111111141118111111111111111,Áo thun Cotton,250000,25000,Đang chờ xử lý",
    ].join("\n");

    const csvReq = new Request("https://dealhoan.com/api/admin/shopee/sync", {
      method: "POST",
      headers: {
        authorization: "Bearer vps_test_secret_abcdef",
        "content-type": "application/json",
      },
      body: JSON.stringify({ csvContent, source: "vps_nhanhoa_shopee" }),
    });
    const csvRes = await route.POST(csvReq);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.body.success, true);
    assert.equal(csvRes.body.importedCount, 1);
    assert.equal(recordedCalls.length, 1);
    assert.equal(recordedCalls[0].actorType, "cron");
    assert.equal(recordedCalls[0].actorId, "vps_nhanhoa_shopee");
    assert.equal(auditLogs.length, 1);
    assert.equal(auditLogs[0].action, "vps_shopee_csv_sync");
    assert.match(savedConfig.lastSyncResult, /^VPS đồng bộ CSV:/);

    // 4. Valid ShopeeFood tenant=2 JSON push with Bearer CRON_SECRET records platform="ShopeeFood"
    const foodReq = new Request("https://dealhoan.com/api/admin/shopee/sync", {
      method: "POST",
      headers: {
        authorization: "Bearer vps_test_secret_abcdef",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        shopeeFoodReport: {
          code: 0,
          data: {
            list: [
              {
                checkout_id: "1899001122",
                purchase_time: 1786100000,
                conversion_status: 1,
                capped_commission: 900000000,
                utm_content: "dh11111111111141118111111111111111----",
                tenant: 2,
                orders: [
                  {
                    order_id: "1899001122",
                    order_sn: "",
                    display_order_status: 1,
                    items: [
                      {
                        item_name: "Trà Đào Cam Sả",
                        shop_name: "Highlands Coffee",
                        actual_amount: 10000000000,
                        item_commission: 900000000,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
        source: "vps_nhanhoa_shopee",
      }),
    });
    const foodRes = await route.POST(foodReq);
    assert.equal(foodRes.status, 200);
    assert.equal(foodRes.body.success, true);
    assert.equal(foodRes.body.importedCount, 1);
    assert.equal(foodRes.body.foodImportedCount, 1);
    assert.equal(recordedCalls.length, 2);
    assert.equal(recordedCalls[1].platform, "ShopeeFood");
    assert.equal(recordedCalls[1].orderId, "1899001122");
    assert.equal(recordedCalls[1].commissionAmount, 9000);
    assert.equal(recordedCalls[1].orderValue, 100000);
    assert.equal(auditLogs[1].action, "vps_shopeefood_sync");
    assert.equal(auditLogs[1].targetId, "ShopeeFood");
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

test("parseShopeeCookieJson normalizes J2TEAM Cookies JSON, filters domains/expiry, and reports auth TTL", async () => {
  const { parseShopeeCookieJson } = await loadVpsHelpers();
  const nowMs = Date.UTC(2026, 11, 7, 12, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);

  const j2teamJson = JSON.stringify({
    url: "https://affiliate.shopee.vn/report/conversion",
    cookies: [
      {
        domain: ".shopee.vn",
        expirationDate: nowSec + 48 * 3600,
        hostOnly: false,
        httpOnly: true,
        name: "SPC_EC",
        path: "/",
        sameSite: "no_restriction",
        secure: false,
        session: false,
        value: "secret-ec",
      },
      {
        domain: ".shopee.vn",
        expirationDate: nowSec - 100,
        name: "SPC_ST",
        path: "/",
        value: "expired-token",
      },
      {
        domain: ".google.com",
        expirationDate: nowSec + 3600,
        name: "NID",
        path: "/",
        value: "ignored-domain",
      },
    ],
  });

  const result = parseShopeeCookieJson(j2teamJson, nowMs);
  assert.equal(result.cookies.length, 1);
  assert.equal(result.cookies[0].name, "SPC_EC");
  assert.equal(result.cookies[0].sameSite, "None");
  assert.equal(result.cookies[0].secure, true, "SameSite=None must enforce secure=true");
  assert.equal(result.authCookieCount, 2);
  assert.equal(result.expiredAuthCookies, 1);
  assert.equal(result.hoursUntilAuthExpiry, 48);
});

test("detectShopeeAuthOrChallenge identifies login redirects and verification screens cleanly", async () => {
  const { detectShopeeAuthOrChallenge } = await loadVpsHelpers();

  assert.equal(
    detectShopeeAuthOrChallenge("https://affiliate.shopee.vn/report/conversion", "Báo cáo chuyển đổi").blocked,
    false
  );
  assert.equal(
    detectShopeeAuthOrChallenge("https://shopee.vn/buyer/login?next=...").reason,
    "login_required"
  );
  assert.equal(
    detectShopeeAuthOrChallenge("https://shopee.vn/verify/traffic", "Xác minh bảo mật").reason,
    "verification_required"
  );
});

test("chunkShopeeCsvByOrder keeps multi-item rows of the same Order ID in the same chunk and respects quoted newlines", async () => {
  const { chunkShopeeCsvByOrder } = await loadVpsHelpers();
  const header = "Mã đơn hàng,Tên sản phẩm,Hoa hồng";
  const csv = [
    header,
    'ORD_A,"Sản phẩm A\ndòng 2",10000',
    'ORD_A,"Sản phẩm A món 2",15000',
    'ORD_B,"Sản phẩm B dài hơn một chút để ép tách chunk",20000',
    'ORD_C,"Sản phẩm C",30000',
  ].join("\n");

  const chunks = chunkShopeeCsvByOrder(csv, 130);
  assert.ok(chunks.length >= 2, "Should split into multiple chunks when exceeding maxBytes");

  // Every chunk starts with the header
  for (const ch of chunks) {
    assert.ok(ch.startsWith(header + "\n"));
  }

  // ORD_A rows must appear together in exactly one chunk
  const chunksWithOrdA = chunks.filter((ch) => ch.includes("ORD_A"));
  assert.equal(chunksWithOrdA.length, 1);
  assert.ok(chunksWithOrdA[0].includes("Sản phẩm A\ndòng 2"));
  assert.ok(chunksWithOrdA[0].includes("Sản phẩm A món 2"));
});

test("uploadShopeeCsvToDealHoan retries transient 502 and aggregates chunk summaries", async () => {
  const { uploadShopeeCsvToDealHoan } = await loadVpsHelpers();
  const calls = [];
  let attemptCount = 0;

  const mockFetch = async (url, init) => {
    attemptCount++;
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, body });

    // Simulate one transient 502 on first attempt
    if (attemptCount === 1) {
      return new Response(JSON.stringify({ error: "Upstream temporary error" }), { status: 502 });
    }

    return new Response(
      JSON.stringify({
        success: true,
        importedCount: 1,
        totalRows: 1,
        unmatchedOrders: [],
        failedOrders: [],
        warnings: [],
      }),
      { status: 200 }
    );
  };

  const csv = [
    "Mã đơn hàng,Tên sản phẩm",
    "ORD_1,San pham so mot voi ten dai hon mot chut",
    "ORD_2,San pham so hai voi ten dai hon mot chut",
  ].join("\n");

  const res = await uploadShopeeCsvToDealHoan({
    siteUrl: "https://dealhoan.com/",
    cronSecret: "secret_token_xyz",
    csvContent: csv,
    maxChunkBytes: 85,
    fetcher: mockFetch,
  });

  assert.equal(res.success, true);
  assert.equal(res.chunks, 2);
  assert.equal(res.importedCount, 2);
  assert.equal(res.totalRows, 2);
  assert.equal(calls.length, 3); // 1 failed + 1 retry for chunk 1, 1 success for chunk 2
  assert.equal(calls[0].auth, "Bearer secret_token_xyz");
  assert.equal(calls[1].body.skipConfigUpdate, true);
  assert.equal(calls[2].body.skipConfigUpdate, false);
  assert.deepEqual(calls[2].body.summary, {
    importedCount: 1,
    totalRows: 1,
    unmatchedCount: 0,
    failedCount: 0,
  });
});

test("buildShopeeFoodReportApiUrl, extractShopeeFoodOrdersFromPayload, and uploadShopeeFoodReportToDealHoan handle tenant=2 sync", async () => {
  const {
    buildShopeeFoodReportApiUrl,
    extractShopeeFoodOrdersFromPayload,
    uploadShopeeFoodReportToDealHoan,
  } = await loadVpsHelpers();

  const apiUrl = new URL(
    buildShopeeFoodReportApiUrl({
      startTimeSec: 1785000000,
      endTimeSec: 1786000000,
      page: 2,
      pageSize: 150, // clamped to 100
    })
  );
  assert.equal(apiUrl.origin + apiUrl.pathname, "https://affiliate.shopee.vn/api/v3/report/list");
  assert.equal(apiUrl.searchParams.get("version"), "1");
  assert.equal(apiUrl.searchParams.get("tenant"), "2");
  assert.equal(apiUrl.searchParams.get("page_num"), "2");
  assert.equal(apiUrl.searchParams.get("page_size"), "100");
  assert.equal(apiUrl.searchParams.get("purchase_time_s"), "1785000000");
  assert.equal(apiUrl.searchParams.get("purchase_time_e"), "1786000000");

  const extracted = extractShopeeFoodOrdersFromPayload(
    JSON.stringify({ code: 0, data: { list: [{ checkout_id: "A" }, { checkout_id: "B" }, { checkout_id: "C" }] } })
  );
  assert.equal(extracted.length, 3);

  const postedBodies = [];
  let attempt = 0;
  const res = await uploadShopeeFoodReportToDealHoan({
    siteUrl: "https://dealhoan.com",
    cronSecret: "secret_food_123",
    list: extracted,
    maxChunkItems: 2,
    fetcher: async (_url, init) => {
      attempt++;
      const parsed = JSON.parse(init.body);
      postedBodies.push(parsed);
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: "temporary 503" }), { status: 503 });
      }
      const n = parsed.shopeeFoodReport.data.list.length;
      return new Response(
        JSON.stringify({
          success: true,
          importedCount: n,
          totalRows: n,
          unmatchedOrders: [],
          failedOrders: [],
          warnings: [],
        }),
        { status: 200 }
      );
    },
  });

  assert.equal(res.success, true);
  assert.equal(res.chunks, 2);
  assert.equal(res.importedCount, 3);
  assert.equal(res.totalRows, 3);
  assert.equal(postedBodies.length, 3); // chunk1 fail + chunk1 retry + chunk2 ok
  assert.equal(postedBodies[1].skipConfigUpdate, true);
  assert.equal(postedBodies[2].skipConfigUpdate, false);
});

test("syncShopeeFoodOrders queries affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2 and records ShopeeFood orders", async () => {
  const { syncShopeeFoodOrders } = loadTs({
    "./cashback": { recordCashbackOrder: async () => ({ success: true }) },
    "./order-sync-config": { loadOrderSyncConfig: async () => ({ autoSyncEnabled: true, shopeeCookie: "" }) },
  })("lib/deals/order-sync.ts");

  const seenUrls = [];
  const recorded = [];
  const res = await syncShopeeFoodOrders({
    cookie: "SPC_ST=test_cookie",
    daysBack: 30,
    fetcher: async (url) => {
      seenUrls.push(String(url));
      return Response.json({
        code: 0,
        data: {
          total_count: 1,
          list: [
            {
              checkout_id: "1880001234",
              purchase_time: 1786100000,
              conversion_status: 2,
              capped_commission: 650000000,
              utm_content: "dh11111111111141118111111111111111----",
              tenant: 2,
              orders: [
                {
                  order_id: "1880001234",
                  order_sn: "",
                  display_order_status: 2,
                  items: [
                    {
                      item_name: "Bánh Mì Thập Cẩm",
                      shop_name: "Bánh Mì Huynh Hoa",
                      actual_amount: 7200000000,
                      item_commission: 650000000,
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
    },
    record: async (params) => {
      recorded.push(params);
      return { success: true };
    },
  });

  assert.equal(res.code, 200);
  assert.equal(res.body.processed, 1);
  assert.equal(seenUrls.length, 1);
  assert.ok(seenUrls[0].includes("/api/v3/report/list"));
  assert.ok(seenUrls[0].includes("tenant=2"));
  assert.equal(recorded[0].platform, "ShopeeFood");
  assert.equal(recorded[0].orderId, "1880001234");
  assert.equal(recorded[0].commissionAmount, 6500);
  assert.equal(recorded[0].orderValue, 72000);
});
