const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadTs = require("./helpers/load-ts.cjs");

const EXT_DIR = path.join(process.cwd(), "extensions", "dealhoan-sync");

test("Chrome Extension manifest & DNR rules enforce Shopee-native Referer, remove Origin, and inject zero scripts on Shopee", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  const rules = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "rules.json"), "utf8"));
  const bg = fs.readFileSync(path.join(EXT_DIR, "background.js"), "utf8");

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("alarms"));
  assert.ok(manifest.permissions.includes("declarativeNetRequest"));
  assert.ok(manifest.host_permissions.includes("https://affiliate.shopee.vn/*"));

  // Never inject content scripts onto shopee.vn pages
  for (const cs of manifest.content_scripts || []) {
    for (const match of cs.matches || []) {
      assert.ok(!/shopee\.vn/i.test(match), `Content script must NEVER match Shopee domain: ${match}`);
    }
  }

  // DNR rule rewrites Referer to Shopee's own conversion report page & strips Origin
  assert.equal(Array.isArray(rules), true);
  assert.equal(rules.length, 1);
  assert.match(rules[0].condition.urlFilter, /affiliate\.shopee\.vn\/api\/v3\/report\/list/);
  const reqHeaders = rules[0].action.requestHeaders;
  assert.deepEqual(
    reqHeaders.find((h) => h.header === "Referer"),
    { header: "Referer", operation: "set", value: "https://affiliate.shopee.vn/report/conversion_report" }
  );
  assert.deepEqual(
    reqHeaders.find((h) => h.header === "Origin"),
    { header: "Origin", operation: "remove" }
  );

  // Default background interval is 30 minutes and all icon PNGs exist
  assert.match(bg, /intervalMinutes:\s*30/);
  for (const sz of [16, 48, 128]) {
    assert.equal(fs.existsSync(path.join(EXT_DIR, "icons", `icon-${sz}.png`)), true);
  }
});

test("Security guard permits Chrome Extension / Bearer ONLY on POST /api/admin/shopee/sync and blocks foreign web origins", () => {
  const guard = loadTs({})("lib/security/guard.ts");
  guard.resetRateLimitStoreForTest();

  const CHROME_UA =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  const makeCtx = (overrides) => ({
    pathname: "/api/admin/shopee/sync",
    method: "POST",
    host: "www.dealhoan.com",
    origin: "chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef",
    referer: null,
    userAgent: CHROME_UA,
    secFetchSite: "cross-site",
    secFetchMode: "cors",
    secChUa: '"Google Chrome";v="131"',
    ip: "14.161.10.20",
    country: "VN",
    city: "Hanoi",
    authorization: null,
    extensionSyncClient: "chrome-ext-v1",
    ...overrides,
  });

  // 1. Valid Chrome Extension POST to /api/admin/shopee/sync is allowed
  assert.equal(guard.evaluateRequestSecurity(makeCtx()).blocked, false);

  // 2. Valid Bearer CRON_SECRET POST to /api/admin/shopee/sync is allowed
  assert.equal(
    guard.evaluateRequestSecurity(
      makeCtx({ origin: null, extensionSyncClient: null, authorization: "Bearer secret_token_123456" })
    ).blocked,
    false
  );

  // 3. Foreign http/https origin MUST STILL BE BLOCKED even if spoofing custom extension header
  const spoofedWeb = guard.evaluateRequestSecurity(
    makeCtx({ origin: "https://evil-clone.xyz", extensionSyncClient: "chrome-ext-v1" })
  );
  assert.equal(spoofedWeb.blocked, true);
  assert.equal(spoofedWeb.status, 403);

  // 4. Chrome Extension origin MUST BE BLOCKED on every other API endpoint
  const otherAdminApi = guard.evaluateRequestSecurity(
    makeCtx({ pathname: "/api/admin/users", method: "PATCH" })
  );
  assert.equal(otherAdminApi.blocked, true);
  assert.equal(otherAdminApi.status, 403);
});

test("parseShopeeApiReport splits multi-shop tenant=0 Shopee checkouts by distinct order_sn", () => {
  const { parseShopeeApiReport } = loadTs({})("lib/deals/shopee-import.ts");
  const uid = "11111111-1111-4111-8111-111111111111";

  const payload = {
    code: 0,
    data: {
      list: [
        {
          checkout_id: "99000111",
          purchase_time: 1786100000,
          conversion_status: 2,
          capped_commission: 1500000000, // 15,000đ total across 2 shop orders
          utm_content: `dh${uid.replace(/-/g, "")}----`,
          orders: [
            {
              order_id: "1001",
              order_sn: "261222SHOPA001",
              order_status: "COMPLETED",
              display_order_status: 2,
              complete_time: 1786186400,
              items: [
                {
                  item_name: "Áo khoác gió nam",
                  shop_name: "Shop A",
                  actual_amount: 20000000000,
                  item_commission: 1000000000,
                },
              ],
            },
            {
              order_id: "1002",
              order_sn: "261222SHOPB002",
              order_status: "CANCELLED",
              display_order_status: 3,
              items: [
                {
                  item_name: "Tất cổ ngắn",
                  shop_name: "Shop B",
                  actual_amount: 5000000000,
                  item_commission: 500000000,
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const res = parseShopeeApiReport(payload, { userCashbackPercent: 88, forcePlatform: "Shopee" });
  assert.equal(res.validOrders.length, 2);

  const ordA = res.validOrders.find((o) => o.orderId === "261222SHOPA001");
  const ordB = res.validOrders.find((o) => o.orderId === "261222SHOPB002");
  assert.ok(ordA && ordB);
  assert.equal(ordA.platform, "Shopee");
  assert.equal(ordA.orderValue, 200000);
  assert.equal(ordA.commissionAmount, 10000);
  assert.equal(ordA.status, "pending");
  assert.equal(ordB.platform, "Shopee");
  assert.equal(ordB.status, "rejected");
  assert.equal(ordB.commissionAmount, 0);
});

test("parseShopeeApiReport includes Shopee Xtra brand commission (total_brand_commission / capped_brand_commission) instead of truncating at 40k capped_commission", () => {
  const { parseShopeeApiReport } = loadTs({})("lib/deals/shopee-import.ts");
  const uid = "61f113c9-1111-4111-8111-111111111111";

  const payload = {
    code: 0,
    data: {
      list: [
        // 1. Single-shop Shopee Xtra order (CH-2200 FUJE pattern): 40k platform cap + 229,833.5đ Xtra (13%)
        {
          checkout_id: "99110001",
          purchase_time: 1797984180,
          conversion_status: 1,
          checkout_cap: 4000000000,
          is_shopee_capped: true,
          gross_commission: 4419875000,
          capped_commission: 4000000000, // 40,000đ Shopee base ONLY
          total_brand_commission: 22983350000, // 229,833.5đ Xtra 13%
          estimated_total_commission: 26983350000, // 269,833.5đ combined
          affiliate_net_commission: "26983350000",
          utm_content: `dh${uid.replace(/-/g, "")}----`,
          orders: [
            {
              order_id: "2001",
              order_sn: "261223FUJE0001",
              order_status: "PAID",
              display_order_status: 1,
              items: [
                {
                  item_name: "Máy sưởi gốm CH-2200 FUJE",
                  shop_name: "Fujihome Store",
                  actual_amount: 176795000000, // 1,767,950đ
                  item_commission: 4000000000,
                  capped_brand_commission: 22983350000,
                },
              ],
            },
          ],
        },
        // 2. Xtra order where affiliate_net_commission is "0"/unpopulated on fresh pending checkout
        {
          checkout_id: "99110002",
          purchase_time: 1797984200,
          conversion_status: 1,
          capped_commission: 4000000000,
          total_brand_commission: 15000000000,
          estimated_total_commission: 19000000000,
          affiliate_net_commission: "0",
          utm_content: `dh${uid.replace(/-/g, "")}----`,
          orders: [
            {
              order_id: "2002",
              order_sn: "261223XTRA0002",
              order_status: "PAID",
              display_order_status: 1,
              items: [
                {
                  item_name: "Nồi chiên không dầu",
                  actual_amount: 150000000000,
                  item_commission: 4000000000,
                  capped_brand_commission: 15000000000,
                },
              ],
            },
          ],
        },
        // 3. Xtra order with MCN cut (affiliate_net_commission < estimated_total_commission -> never overpay)
        {
          checkout_id: "99110003",
          purchase_time: 1797984300,
          conversion_status: 1,
          capped_commission: 4000000000,
          total_brand_commission: 20000000000,
          estimated_total_commission: 24000000000,
          affiliate_net_commission: "21600000000", // 10% MCN fee deducted
          utm_content: `dh${uid.replace(/-/g, "")}----`,
          orders: [
            {
              order_id: "2003",
              order_sn: "261223MCN0003",
              order_status: "PAID",
              display_order_status: 1,
              items: [
                {
                  item_name: "Kem dưỡng Obagi",
                  actual_amount: 200000000000,
                  item_commission: 4000000000,
                  capped_brand_commission: 20000000000,
                },
              ],
            },
          ],
        },
        // 4. Multi-shop split checkout: Shop 1 has Xtra (30k Shopee + 200k Brand), Shop 2 has no Xtra (10k Shopee)
        {
          checkout_id: "99110004",
          purchase_time: 1797984400,
          conversion_status: 1,
          capped_commission: 4000000000,
          total_brand_commission: 20000000000,
          estimated_total_commission: 24000000000,
          affiliate_net_commission: "24000000000",
          utm_content: `dh${uid.replace(/-/g, "")}----`,
          orders: [
            {
              order_id: "2004",
              order_sn: "261223SPLITX1",
              order_status: "PAID",
              display_order_status: 1,
              items: [
                {
                  item_name: "Máy lọc không khí Xtra",
                  actual_amount: 200000000000,
                  item_commission: 3000000000,
                  capped_brand_commission: 20000000000,
                },
              ],
            },
            {
              order_id: "2005",
              order_sn: "261223SPLITN2",
              order_status: "PAID",
              display_order_status: 1,
              items: [
                {
                  item_name: "Lọc thay thế",
                  actual_amount: 50000000000,
                  item_commission: 1000000000,
                  capped_brand_commission: 0,
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const res = parseShopeeApiReport(payload, { userCashbackPercent: 88, forcePlatform: "Shopee" });
  assert.equal(res.validOrders.length, 5);

  const fuje = res.validOrders.find((o) => o.orderId === "261223FUJE0001");
  assert.equal(fuje.orderValue, 1767950);
  assert.equal(fuje.commissionAmount, 269834);
  assert.equal(fuje.cashbackAmount, Math.round(Math.round(269834 * 0.89) * 0.88)); // 211,334đ

  const pendingZeroNet = res.validOrders.find((o) => o.orderId === "261223XTRA0002");
  assert.equal(pendingZeroNet.commissionAmount, 190000);

  const mcnOrder = res.validOrders.find((o) => o.orderId === "261223MCN0003");
  assert.equal(mcnOrder.commissionAmount, 216000);

  const splitXtra = res.validOrders.find((o) => o.orderId === "261223SPLITX1");
  const splitNormal = res.validOrders.find((o) => o.orderId === "261223SPLITN2");
  assert.equal(splitXtra.commissionAmount, 230000);
  assert.equal(splitNormal.commissionAmount, 10000);
});

test("POST /api/admin/shopee/sync ingests combined shopeeReport + shopeeFoodReport, skips unchanged DB orders, and stays quiet on 0 changes", async () => {
  const uid = "11111111-1111-4111-8111-111111111111";
  const recordedCalls = [];
  const auditLogs = [];

  const existingDbRows = [
    {
      order_id: "261222UNCHANGED",
      platform: "Shopee",
      status: "pending",
      order_value: 100000,
      commission_amount: 10000,
      cashback_amount: 7832,
      note: "Chờ Shopee đối soát",
    },
  ];

  const fakeAdminDb = {
    from: () => ({
      select: () => ({
        in: () => ({
          in: async () => ({ data: existingDbRows, error: null }),
        }),
      }),
    }),
  };

  const route = loadTs({
    "next/server": {
      NextResponse: {
        json: (body, init = {}) => ({ status: init.status ?? 200, body }),
      },
      after: () => {},
    },
    "@/lib/auth/admin-server": {
      checkAdminApiAuth: async () => ({ isAuthorized: true, user: { email: "admin@dealhoan.com" } }),
    },
    "@/lib/auth/admin": {
      getSupabaseAdminClient: () => fakeAdminDb,
    },
    "@/lib/deals/order-sync-config": {
      loadOrderSyncConfig: async () => ({ autoSyncEnabled: true }),
      saveOrderSyncConfig: async (patch) => patch,
      publicOrderSyncConfig: (c) => c,
    },
    "@/lib/deals/order-sync": {
      syncShopeeOrders: async () => ({ code: 200, body: { success: true } }),
      syncShopeeFoodOrders: async () => ({ code: 200, body: { success: true } }),
    },
    "@/lib/deals/cashback": {
      loadAllAuthUserIds: async () => [uid],
      recordCashbackOrder: async (params) => {
        recordedCalls.push(params);
        return {
          success: true,
          order: {
            user_id: uid,
            cashback_amount: params.cashbackAmount,
            note: params.note,
          },
          balanceEvents: [],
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

  // 1. Extension trying to change config must be rejected (least-privilege)
  const cfgReq = new Request("https://www.dealhoan.com/api/admin/shopee/sync", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-dealhoan-sync-client": "chrome-ext-v1",
    },
    body: JSON.stringify({ autoSyncEnabled: false }),
  });
  const cfgRes = await route.POST(cfgReq);
  assert.equal(cfgRes.status, 403);

  // 2. Combined payload with 1 unchanged Shopee order + 1 new ShopeeFood order
  const combinedReq = new Request("https://www.dealhoan.com/api/admin/shopee/sync", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-dealhoan-sync-client": "chrome-ext-v1",
    },
    body: JSON.stringify({
      source: "chrome_ext_auto_sync",
      shopeeReport: {
        code: 0,
        data: {
          list: [
            {
              checkout_id: "555001",
              purchase_time: 1786100000,
              conversion_status: 1,
              capped_commission: 1000000000,
              utm_content: `dh${uid.replace(/-/g, "")}----`,
              orders: [
                {
                  order_id: "555001",
                  order_sn: "261222UNCHANGED",
                  display_order_status: 1,
                  items: [{ item_name: "Sản phẩm cũ", actual_amount: 10000000000, item_commission: 1000000000 }],
                },
              ],
            },
          ],
        },
      },
      shopeeFoodReport: {
        code: 0,
        data: {
          list: [
            {
              checkout_id: "1899007788",
              purchase_time: 1786100000,
              conversion_status: 1,
              capped_commission: 750000000,
              utm_content: `dh${uid.replace(/-/g, "")}----`,
              tenant: 2,
              orders: [
                {
                  order_id: "1899007788",
                  order_sn: "",
                  display_order_status: 1,
                  items: [
                    {
                      item_name: "Bún Bò Huế",
                      shop_name: "Bún Bò O Xuân",
                      actual_amount: 8500000000,
                      item_commission: 750000000,
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    }),
  });

  const combinedRes = await route.POST(combinedReq);
  assert.equal(combinedRes.status, 200);
  assert.equal(combinedRes.body.success, true);
  assert.equal(combinedRes.body.unchangedCount, 1, "Unchanged Shopee order must skip RPC");
  assert.equal(combinedRes.body.importedCount, 1, "Only the new ShopeeFood order should be written");
  assert.equal(combinedRes.body.foodImportedCount, 1);
  assert.equal(recordedCalls.length, 1);
  assert.equal(recordedCalls[0].orderId, "1899007788");
  assert.equal(recordedCalls[0].platform, "ShopeeFood");
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, "chrome_ext_shopee_sync");

  // 3. Quiet run with ONLY the unchanged order -> 0 RPCs AND 0 noisy audit logs
  const quietReq = new Request("https://www.dealhoan.com/api/admin/shopee/sync", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-dealhoan-sync-client": "chrome-ext-v1",
    },
    body: JSON.stringify({
      source: "chrome_ext_auto_sync",
      shopeeReport: {
        code: 0,
        data: {
          list: [
            {
              checkout_id: "555001",
              purchase_time: 1786100000,
              conversion_status: 1,
              capped_commission: 1000000000,
              utm_content: `dh${uid.replace(/-/g, "")}----`,
              orders: [
                {
                  order_id: "555001",
                  order_sn: "261222UNCHANGED",
                  display_order_status: 1,
                  items: [{ item_name: "Sản phẩm cũ", actual_amount: 10000000000, item_commission: 1000000000 }],
                },
              ],
            },
          ],
        },
      },
    }),
  });

  const quietRes = await route.POST(quietReq);
  assert.equal(quietRes.status, 200);
  assert.equal(quietRes.body.importedCount, 0);
  assert.equal(quietRes.body.unchangedCount, 1);
  assert.equal(recordedCalls.length, 1, "Must not call recordCashbackOrder on unchanged order");
  assert.equal(auditLogs.length, 1, "Quiet extension run with 0 changes must not spam audit log");
});
