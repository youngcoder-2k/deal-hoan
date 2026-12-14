const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadTs = require("./helpers/load-ts.cjs");

const uidA = "11111111-1111-4111-8111-111111111111";
const uidB = "22222222-2222-4222-8222-222222222222";
const uidDup = "11111111-9999-4999-8999-999999999999";

function loadCashback(db) {
  return loadTs({
    "@/lib/supabase/service": { getSupabaseServiceClient: () => db },
    "@/lib/deals/cashback-booster": {
      getBoosterSettingsSync: () => ({ safetyMarginPercent: 12, userCashbackPercent: 88 }),
    },
  })("lib/deals/cashback.ts");
}

test("resolveUserIdFromSubId uses preloadedUserIds without calling auth.admin.listUsers", async () => {
  let listUsersCalls = 0;
  const db = {
    auth: {
      admin: {
        listUsers: async () => {
          listUsersCalls++;
          return { data: { users: [] }, error: null };
        },
      },
    },
  };
  const { resolveUserIdFromSubId } = loadCashback(db);

  // Unique short prefix match -> resolves in-memory with zero network calls
  assert.equal(await resolveUserIdFromSubId("u_11111111", undefined, [uidA, uidB]), uidA);
  assert.equal(listUsersCalls, 0);

  // Ambiguous short prefix -> rejected safely
  assert.equal(await resolveUserIdFromSubId("u_11111111", undefined, [uidA, uidDup]), null);
  assert.equal(listUsersCalls, 0);

  // Explicit null (failed/truncated directory preload) -> rejected safely without retrying N times
  assert.equal(await resolveUserIdFromSubId("u_11111111", undefined, null), null);
  assert.equal(listUsersCalls, 0);

  // Full UUID still works regardless of preloaded list
  assert.equal(await resolveUserIdFromSubId(`u_${uidA}`, undefined, null), uidA);
});

test("loadAllAuthUserIds fetches directory once and guards against errors", async () => {
  let pagesFetched = 0;
  const dbOk = {
    auth: {
      admin: {
        listUsers: async ({ page }) => {
          pagesFetched++;
          return {
            data: { users: page === 1 ? [{ id: uidA }, { id: uidB }] : [] },
            error: null,
          };
        },
      },
    },
  };
  const { loadAllAuthUserIds } = loadCashback(dbOk);
  const ids = await loadAllAuthUserIds(dbOk);
  assert.deepEqual(Array.from(ids || []), [uidA, uidB]);
  assert.equal(pagesFetched, 1);

  const dbErr = {
    auth: {
      admin: {
        listUsers: async () => ({ data: null, error: { message: "rate limited" } }),
      },
    },
  };
  assert.equal(await loadAllAuthUserIds(dbErr), null);
});

test("Shopee CSV upload batches compact parsed orders on client and avoids N+1 / URL limits on server", () => {
  const clientCode = fs.readFileSync(
    path.join(process.cwd(), "app", "admin", "admin-users-client.tsx"),
    "utf-8"
  );
  const routeCode = fs.readFileSync(
    path.join(process.cwd(), "app", "api", "admin", "shopee", "sync", "route.ts"),
    "utf-8"
  );

  // Client parses CSV locally and sends compact batches with retry and safe JSON handling
  assert.match(clientCode, /parseShopeeConversionReport\(text/, "Client must parse CSV before upload");
  assert.match(clientCode, /BATCH_SIZE\s*=\s*\d+/, "Client must split orders into small batches");
  assert.match(clientCode, /postBatchWithRetry/, "Client must retry transient network failures");
  assert.match(clientCode, /const rawBody = await res\.text\(\)/, "Client must safely read non-JSON HTTP responses");

  // Server handles both pre-parsed orders and raw csvContent, preloads auth users once, chunks .in()
  assert.match(routeCode, /hasOrdersBatch/, "Server must support pre-parsed orders batch");
  assert.match(routeCode, /loadAllAuthUserIds/, "Server must preload auth users once per batch");
  assert.match(routeCode, /EXISTING_CHUNK\s*=\s*100/, "Server must chunk existing order lookups");
  assert.match(routeCode, /CONCURRENCY\s*=\s*5/, "Server must process orders with bounded concurrency");
  assert.match(clientCode, /platform:\s*o\.platform\s*\|\|\s*"Shopee"/, "Client must forward ShopeeFood platform in batch payload");
  assert.match(routeCode, /\.in\("platform",\s*\["Shopee",\s*"ShopeeFood"\]\)/, "Server must query existing Shopee and ShopeeFood orders");
});

test("parseShopeeConversionReport detects ShopeeFood rows and restaurant names without breaking Shopee e-commerce rows", () => {
  const { parseShopeeConversionReport } = loadTs({})("lib/deals/shopee-import.ts");

  // 1. Mixed Shopee + ShopeeFood Conversion Report CSV
  const mixedCsv = `Mã đơn hàng,Loại đơn hàng,Thời gian đặt hàng,Sub_id1,Tên sản phẩm,Tên quán,Giá trị đơn hàng,Tổng hoa hồng đơn hàng,Trạng thái đơn hàng
261201EC0001,Shopee,2026-12-01 10:00,dh11111111111141118111111111111111,Tai nghe Bluetooth,Shop Công Nghệ,350000,35000,Hoàn thành
261201SF0002,ShopeeFood,2026-12-01 12:15,dh11111111111141118111111111111111,,Trà Sữa Mixue Nguyễn Trãi,120000,9600,Hoàn thành`;

  const mixed = parseShopeeConversionReport(mixedCsv, { userCashbackPercent: 88 });
  assert.equal(mixed.validOrders.length, 2);
  const ec = mixed.validOrders.find((o) => o.orderId === "261201EC0001");
  const food = mixed.validOrders.find((o) => o.orderId === "261201SF0002");
  assert.equal(ec.platform, "Shopee");
  assert.equal(ec.productName, "Tai nghe Bluetooth");
  assert.equal(food.platform, "ShopeeFood");
  assert.equal(food.productName, "Trà Sữa Mixue Nguyễn Trãi");
  assert.equal(food.commissionAmount, 9600);

  // 2. Dedicated ShopeeFood CSV (only Merchant / Restaurant Name, no Product Name column)
  const foodOnlyCsv = `ID đơn ShopeeFood,Thời gian đặt hàng,Sub_ID,Tên nhà hàng,Giá trị đơn hàng,Hoa hồng ước tính,Trạng thái đơn hàng
SF99887766,2026-12-02 18:30,dh22222222222242228222222222222222,Phở Thìn 13 Lò Đúc,150000,12000,Đang xử lý`;

  const foodOnly = parseShopeeConversionReport(foodOnlyCsv, { userCashbackPercent: 88 });
  assert.equal(foodOnly.validOrders.length, 1);
  assert.equal(foodOnly.validOrders[0].platform, "ShopeeFood");
  assert.equal(foodOnly.validOrders[0].productName, "Phở Thìn 13 Lò Đúc");
  assert.equal(foodOnly.validOrders[0].userId, uidB);
});

test("parseShopeeApiReport & parseShopeeConversionReport accurately parse ShopeeFood tenant=2 JSON (1e5 scale, cap, fraud, AppS utm_content)", () => {
  const { parseShopeeApiReport, parseShopeeConversionReport } = loadTs({})("lib/deals/shopee-import.ts");

  const tenant2Payload = {
    code: 0,
    msg: "success",
    data: {
      page_num: 1,
      page_size: 100,
      total_count: 4,
      list: [
        // 1. Completed ShopeeFood order with 2 items capped at 25,000đ (checkout_status misleadingly says "Waiting for payment")
        {
          checkout_id: "1833448817",
          purchase_time: 1786000000,
          checkout_complete_time: 1786003600,
          conversion_status: 2,
          checkout_status: "Waiting for payment",
          checkout_cap: 2500000000,
          is_shopee_capped: true,
          gross_commission: 2918700000,
          capped_commission: 2500000000,
          affiliate_net_commission: "2500000000",
          utm_content: "dh11111111111141118111111111111111----",
          tenant: 2,
          orders: [
            {
              order_id: "1833448817",
              order_sn: "",
              order_status: "COMPLETED",
              display_order_status: 2,
              complete_time: 1786003600,
              items: [
                {
                  item_id: 101,
                  promotion_id: "0_0_1",
                  item_name: "Trà Sữa Trân Châu Đường Đen",
                  shop_id: 181027,
                  shop_name: "Ding Tea - Big C Thăng Long",
                  item_price: 5880000000,
                  actual_amount: 19650000000,
                  qty: 2,
                  item_commission: 1768200000,
                  affiliate_item_status: 0,
                  is_fraud: 0,
                },
                {
                  item_id: 102,
                  promotion_id: "0_0_2",
                  item_name: "Hồng Trà Sữa",
                  shop_id: 181027,
                  shop_name: "Ding Tea - Big C Thăng Long",
                  item_price: 4500000000,
                  actual_amount: 8130000000,
                  qty: 1,
                  item_commission: 731800000,
                  affiliate_item_status: 0,
                  is_fraud: 0,
                },
              ],
            },
          ],
        },
        // 2. Pending ShopeeFood order (conversion_status=1, actual_amount differs from item_price*qty due to voucher)
        {
          checkout_id: "1872211334",
          purchase_time: 1786090000,
          checkout_complete_time: 0,
          conversion_status: 1,
          checkout_status: "Pending",
          capped_commission: 405000000,
          affiliate_net_commission: "405000000",
          utm_content: "dh22222222222242228222222222222222----",
          tenant: 2,
          orders: [
            {
              order_id: "1872211334",
              order_sn: "",
              order_status: "PAID",
              display_order_status: 1,
              complete_time: 0,
              items: [
                {
                  item_id: 201,
                  promotion_id: "0_0_9",
                  item_name: "Cơm Thố Đặc Biệt",
                  shop_id: 1170300,
                  shop_name: "Cơm Thố Bách Khoa",
                  item_price: 6500000000,
                  actual_amount: 4500000000,
                  qty: 1,
                  item_commission: 405000000,
                  affiliate_item_status: 1,
                  is_fraud: 0,
                },
              ],
            },
          ],
        },
        // 3. Rejected/Fraud ShopeeFood order (conversion_status=3, must record 0 commission and status=rejected)
        {
          checkout_id: "1872299999",
          purchase_time: 1786095000,
          checkout_complete_time: 0,
          conversion_status: 3,
          capped_commission: 0,
          utm_content: "dh11111111111141118111111111111111----",
          tenant: 2,
          orders: [
            {
              order_id: "1872299999",
              order_sn: "",
              order_status: "PAID",
              display_order_status: 3,
              items: [
                {
                  item_id: 301,
                  promotion_id: "0_0_10",
                  item_name: "Bún Đậu Mắm Tôm",
                  shop_name: "Quán Bún Đậu",
                  actual_amount: 9000000000,
                  item_commission: 0,
                  affiliate_item_status: 3,
                  is_fraud: 1,
                  fraud_status: 3,
                },
              ],
            },
          ],
        },
        // 4. Shopee in-app share order (Format B: 32-hex + "-AppS-ios-1480") MUST be unmatched, never misattributed!
        {
          checkout_id: "1872300000",
          purchase_time: 1786096000,
          conversion_status: 2,
          capped_commission: 500000000,
          utm_content: "0123456789abcdef0123456789abcdef-AppS-ios-1480",
          tenant: 2,
          orders: [
            {
              order_id: "1872300000",
              order_sn: "",
              display_order_status: 2,
              items: [
                {
                  item_name: "Phở Bò",
                  shop_name: "Phở Hà Nội",
                  actual_amount: 6000000000,
                  item_commission: 500000000,
                },
              ],
            },
          ],
        },
      ],
    },
  };

  // Both direct parseShopeeApiReport and auto-detecting parseShopeeConversionReport(JSON) must yield identical results
  const parsedDirect = parseShopeeApiReport(tenant2Payload, { userCashbackPercent: 88 });
  const parsedAuto = parseShopeeConversionReport(JSON.stringify(tenant2Payload), { userCashbackPercent: 88 });
  assert.equal(parsedDirect.totalRows, 4);
  assert.equal(parsedAuto.totalRows, 4);
  assert.equal(parsedDirect.validOrders.length, 3);
  assert.equal(parsedDirect.unmatchedOrders.length, 1);
  assert.equal(parsedDirect.unmatchedOrders[0].orderId, "1872300000");

  // Order 1: Capped at 25,000đ, multi-item actual_amount sum = 277,800đ, status stays pending awaiting Shopee settlement
  const ord1 = parsedDirect.validOrders.find((o) => o.orderId === "1833448817");
  assert.equal(ord1.platform, "ShopeeFood");
  assert.equal(ord1.userId, uidA);
  assert.equal(ord1.subId, "dh11111111111141118111111111111111");
  assert.equal(ord1.orderValue, 277800);
  assert.equal(ord1.commissionAmount, 25000);
  assert.equal(ord1.status, "pending");
  assert.ok(ord1.productName.includes("Ding Tea - Big C Thăng Long"));
  assert.ok(ord1.productName.includes("+1 món"));
  assert.ok(ord1.note.includes("ShopeeFood HT"));

  // Order 2: Pending, actual_amount = 45,000đ (not item_price 65,000đ), commission = 4,050đ
  const ord2 = parsedDirect.validOrders.find((o) => o.orderId === "1872211334");
  assert.equal(ord2.platform, "ShopeeFood");
  assert.equal(ord2.userId, uidB);
  assert.equal(ord2.orderValue, 45000);
  assert.equal(ord2.commissionAmount, 4050);
  assert.equal(ord2.status, "pending");
  assert.equal(ord2.completedAt, undefined);

  // Order 3: Fraud/rejected -> status=rejected, commission=0, cashback=0
  const ord3 = parsedDirect.validOrders.find((o) => o.orderId === "1872299999");
  assert.equal(ord3.platform, "ShopeeFood");
  assert.equal(ord3.status, "rejected");
  assert.equal(ord3.commissionAmount, 0);
  assert.equal(ord3.cashbackAmount, 0);

  // CSV fallback with empty order_sn, checkout_id, utm_content, tenant=2, capped_commission
  const foodCsv = [
    "order_sn,checkout_id,tenant,utm_content,shop_name,actual_amount,capped_commission,conversion_status,purchase_time",
    ",1888111222,2,dh11111111111141118111111111111111----,Bún Chả Hàng Quạt,85000,7650,2,2026-12-09 12:00",
  ].join("\n");
  const parsedFoodCsv = parseShopeeConversionReport(foodCsv, { userCashbackPercent: 88 });
  assert.equal(parsedFoodCsv.validOrders.length, 1);
  assert.equal(parsedFoodCsv.validOrders[0].orderId, "1888111222");
  assert.equal(parsedFoodCsv.validOrders[0].platform, "ShopeeFood");
  assert.equal(parsedFoodCsv.validOrders[0].commissionAmount, 7650);
  assert.equal(parsedFoodCsv.validOrders[0].orderValue, 85000);
});
