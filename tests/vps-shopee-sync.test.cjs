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
