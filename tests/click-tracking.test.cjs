const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./helpers/load-ts.cjs');

function loadTracking() {
  return loadTs({})('lib/deals/click-tracking.ts');
}

function baseEvent(overrides = {}) {
  return {
    id: 'audit_1',
    source: 'audit_log',
    createdAt: '2026-12-15T05:00:00.000Z',
    eventKind: 'click',
    actionType: 'buy_click',
    actionLabel: 'Bấm Đặt / Mua ngay',
    platform: 'ShopeeFood',
    platformFamily: 'ShopeeFood',
    userId: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
    subId: 'dh668a48523510472f8fb2cfe6e8f5a58b',
    productName: 'Gà Rán Lotteria',
    orderValue: 0,
    cashbackAmount: 0,
    rawUrl: 'https://shopeefood.vn/u/abc123',
    canonicalUrl: 'https://shopeefood.vn/now-food/shop/181027',
    trackedLink: 'https://shopeefood.vn/now-food/shop/181027?mmp_pid=an_17333200656&utm_source=an_17333200656&utm_medium=affiliate_food&utm_campaign=-&utm_content=dh668a48523510472f8fb2cfe6e8f5a58b',
    restaurantId: '181027',
    brandId: 42,
    hasContract: true,
    browserEnv: 'ios_safari',
    browserLabel: 'Safari (iOS)',
    deviceType: 'ios',
    isInAppBrowser: false,
    inAppName: null,
    ...overrides,
  };
}

test('parseClientEnvironment detects Zalo, Messenger, Facebook, TikTok, Safari iOS, Android Chrome, and Desktop', () => {
  const { parseClientEnvironment, isInAppBrowserUserAgent } = loadTracking();

  const zaloIos = parseClientEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo/240301'
  );
  assert.equal(zaloIos.browserEnv, 'zalo');
  assert.equal(zaloIos.deviceType, 'ios');
  assert.equal(zaloIos.isInAppBrowser, true);
  assert.equal(zaloIos.inAppName, 'Zalo');

  const messenger = parseClientEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/MessengerForiOS;FBAV/440.0]'
  );
  assert.equal(messenger.browserEnv, 'messenger');
  assert.equal(messenger.isInAppBrowser, true);

  const fbAndroid = parseClientEnvironment(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 [FBAN/FB4A;FBAV/450.0.0]'
  );
  assert.equal(fbAndroid.browserEnv, 'facebook');
  assert.equal(fbAndroid.isInAppBrowser, true);

  const safari = parseClientEnvironment(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
  );
  assert.equal(safari.browserEnv, 'ios_safari');
  assert.equal(safari.isInAppBrowser, false);

  const chromeAndroid = parseClientEnvironment(
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(chromeAndroid.browserEnv, 'android_chrome');
  assert.equal(chromeAndroid.isInAppBrowser, false);

  const desktop = parseClientEnvironment(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  );
  assert.equal(desktop.browserEnv, 'desktop');
  assert.equal(desktop.deviceType, 'desktop');
  assert.equal(desktop.isInAppBrowser, false);

  const zaloCheck = isInAppBrowserUserAgent('Zalo/240301');
  assert.equal(zaloCheck.isInApp, true);
  assert.equal(zaloCheck.appName, 'Zalo');
  const safariCheck = isInAppBrowserUserAgent(safari.browserLabel);
  assert.equal(safariCheck.isInApp, false);
  assert.equal(safariCheck.appName, null);
});

test('diagnoseTrackingEvent matches synced order within 72h for same user & platform family', () => {
  const { diagnoseTrackingEvent } = loadTracking();

  const ev = baseEvent();
  const diagnosed = diagnoseTrackingEvent(
    ev,
    [
      {
        order_id: 'SF-999001',
        platform: 'ShopeeFood',
        user_id: null,
        sub_id: 'dh668a48523510472f8fb2cfe6e8f5a58b',
        product_name: 'Gà Rán Lotteria',
        order_value: 120000,
        commission_amount: 10800,
        cashback_amount: 8459,
        status: 'pending',
        ordered_at: '2026-12-15T05:18:00.000Z',
        note: null,
      },
      {
        order_id: 'SP-111',
        platform: 'Shopee',
        user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
        sub_id: 'dh668a48523510472f8fb2cfe6e8f5a58b',
        product_name: 'Shopee Item',
        order_value: 50000,
        commission_amount: 2000,
        cashback_amount: 1566,
        status: 'completed',
        ordered_at: '2026-12-15T05:05:00.000Z',
        note: null,
      },
    ],
    Date.parse('2026-12-16T07:00:00.000Z')
  );

  assert.equal(diagnosed.matchStatus, 'matched');
  assert.equal(diagnosed.matchedOrder?.orderId, 'SF-999001');
  assert.equal(diagnosed.matchedOrder?.deltaMinutes, 18);
  assert.ok(diagnosed.diagnostics.some((d) => d.code === 'order_matched'));
});

test('diagnoseTrackingEvent flags Zalo WebView, has_contract=false, and pending 48h window for ShopeeFood', () => {
  const { diagnoseTrackingEvent } = loadTracking();

  const ev = baseEvent({
    browserEnv: 'zalo',
    browserLabel: 'Zalo WebView (iOS)',
    isInAppBrowser: true,
    inAppName: 'Zalo',
    hasContract: false,
  });

  // 12 hours after click -> pending_window with Zalo & has_contract warnings
  const pending = diagnoseTrackingEvent(ev, [], Date.parse('2026-12-15T17:00:00.000Z'));
  assert.equal(pending.matchStatus, 'pending_window');
  assert.ok(pending.diagnostics.some((d) => d.code === 'in_app_browser' && d.severity === 'error'));
  assert.ok(pending.diagnostics.some((d) => d.code === 'food_no_contract_flag'));
  assert.ok(pending.diagnostics.some((d) => d.code === 'within_reporting_window'));

  // 55 hours after click -> unmatched with no_order_after_window
  const expired = diagnoseTrackingEvent(ev, [], Date.parse('2026-12-17T12:00:00.000Z'));
  assert.equal(expired.matchStatus, 'unmatched');
  assert.ok(expired.diagnostics.some((d) => d.code === 'no_order_after_window'));
  assert.match(expired.primaryVerdict, /Zalo/);
});

test('diagnoseTrackingEvent flags resolve_only when user pasted link without clicking buy', () => {
  const { diagnoseTrackingEvent } = loadTracking();

  const ev = baseEvent({
    eventKind: 'resolve',
    actionType: 'resolve_link',
    actionLabel: 'Dán link kiểm tra',
  });

  const onlyResolve = diagnoseTrackingEvent(ev, [], Date.parse('2026-12-16T07:00:00.000Z'), false);
  assert.equal(onlyResolve.matchStatus, 'resolve_only');
  assert.ok(onlyResolve.diagnostics.some((d) => d.code === 'resolve_only_no_click'));

  const withClick = diagnoseTrackingEvent(ev, [], Date.parse('2026-12-16T07:00:00.000Z'), true);
  assert.equal(withClick.matchStatus, 'pending_window');
});

test('diagnoseTrackingEvent flags guest anonymous subId and desktop ShopeeFood', () => {
  const { diagnoseTrackingEvent } = loadTracking();

  const ev = baseEvent({
    userId: null,
    subId: 'dealhoan',
    browserEnv: 'desktop',
    browserLabel: 'Máy tính (macOS)',
    deviceType: 'desktop',
    restaurantId: null,
  });

  const diagnosed = diagnoseTrackingEvent(ev, [], Date.parse('2026-12-18T00:00:00.000Z'));
  assert.equal(diagnosed.matchStatus, 'unmatched');
  assert.ok(diagnosed.diagnostics.some((d) => d.code === 'anonymous_sub_id'));
  assert.ok(diagnosed.diagnostics.some((d) => d.code === 'food_desktop'));
  assert.ok(diagnosed.diagnostics.some((d) => d.code === 'food_no_restaurant_id'));
});

test('parseShopeeConversionReport auto-detects ShopeeFood tenant=2 JSON without explicit tenant field', () => {
  const { parseShopeeConversionReport } = loadTs({})('lib/deals/shopee-import.ts');
  const sampleTenant2Json = JSON.stringify({
    code: 0,
    msg: 'success',
    data: {
      page_num: 1,
      page_size: 100,
      total_count: 1,
      list: [
        {
          checkout_id: '1872247192',
          purchase_time: 1797400000,
          conversion_status: 1,
          utm_content: 'dh668a48523510472f8fb2cfe6e8f5a58b----',
          checkout_cap: 2500000000,
          gross_commission: 630000000,
          capped_commission: 630000000,
          is_shopee_capped: false,
          affiliate_net_commission: '630000000',
          orders: [
            {
              order_id: '1872247192',
              order_sn: '',
              order_status: 'PAID',
              display_order_status: 1,
              items: [
                {
                  shop_id: 1190358,
                  shop_name: 'Cơm Tấm Sà Bì Chưởng',
                  promotion_id: '0_0_1901361979',
                  item_id: 159006906,
                  item_name: 'Cơm Sườn Bì Chả',
                  item_price: 7000000000,
                  actual_amount: 7000000000,
                  qty: 1,
                  platform_commission_rate: 9000,
                  item_commission: 630000000,
                  affiliate_item_status: 1,
                },
              ],
            },
          ],
        },
      ],
    },
  });

  const report = parseShopeeConversionReport(sampleTenant2Json, { userCashbackPercent: 88 });
  assert.equal(report.validOrders.length, 1);
  assert.equal(report.validOrders[0].platform, 'ShopeeFood');
  assert.equal(report.validOrders[0].orderId, '1872247192');
  assert.equal(report.validOrders[0].userId, '668a4852-3510-472f-8fb2-cfe6e8f5a58b');
  assert.equal(report.validOrders[0].orderValue, 70000);
  assert.equal(report.validOrders[0].commissionAmount, 6300);
});

test('diagnoseTrackingEvent matches legacy misclassified numeric checkout_id ShopeeFood orders', () => {
  const { diagnoseTrackingEvent } = loadTracking();
  const ev = baseEvent();
  const diagnosed = diagnoseTrackingEvent(
    ev,
    [
      {
        order_id: '1872247192',
        platform: 'Shopee',
        user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
        sub_id: 'dh668a48523510472f8fb2cfe6e8f5a58b',
        product_name: 'Gà Rán Lotteria',
        order_value: 95000,
        commission_amount: 8550,
        cashback_amount: 6696,
        status: 'pending',
        ordered_at: '2026-12-15T05:25:00.000Z',
        note: null,
      },
    ],
    Date.parse('2026-12-16T07:00:00.000Z')
  );
  assert.equal(diagnosed.matchStatus, 'matched');
  assert.equal(diagnosed.matchedOrder?.orderId, '1872247192');
});

test('reconcilePayoutOrders includes ShopeeFood orders by ShopeeFood HT tag or orderedAt fallback in from-to filter', () => {
  const {
    extractShopeeCompletedDateKey,
    extractShopeeCompletedLabel,
    buildAdminSettlementNote,
    reconcilePayoutOrders,
  } = loadTs({})('lib/deals/shopee-payout.ts');

  const foodWithTag = {
    orderId: '1973129031',
    platform: 'ShopeeFood',
    userId: 'user-a',
    commissionAmount: 9963,
    status: 'pending',
    orderedAt: '2026-12-04T07:48:00.000Z',
    note: 'ShopeeFood HT 04/12/2026 · Chờ Shopee đối soát',
  };
  const foodNoCompleteTime = {
    orderId: '1971935828',
    platform: 'ShopeeFood',
    userId: 'user-b',
    commissionAmount: 23000,
    status: 'pending',
    orderedAt: '2026-12-03T04:05:00.000Z',
    note: 'Đơn ShopeeFood · Chờ Shopee đối soát',
  };

  assert.equal(extractShopeeCompletedDateKey(foodWithTag), '2026-12-04');
  assert.equal(extractShopeeCompletedLabel(foodWithTag), '04/12/2026');
  assert.equal(extractShopeeCompletedDateKey(foodNoCompleteTime), '2026-12-03');
  assert.equal(extractShopeeCompletedLabel(foodNoCompleteTime), '03/12/2026');
  assert.equal(
    buildAdminSettlementNote('Admin duyệt giải ngân', foodWithTag.note),
    'Admin duyệt giải ngân (ShopeeFood HT 04/12/2026)'
  );

  const summary = reconcilePayoutOrders([foodWithTag, foodNoCompleteTime], {
    fromDate: '2026-12-01',
    toDate: '2026-12-15',
    dateField: 'completedAt',
    userCashbackPercent: 88,
  });
  assert.equal(summary.orders.length, 2);
  assert.equal(summary.totalGrossCommission, 32963);
});

test('deduplicateTrackingEvents merges paired outbound_buy_click + go_redirect and collapses rapid bursts while keeping distinct products and standalone /go clicks', () => {
  const { deduplicateTrackingEvents } = loadTracking();
  const uid = '11111111-2222-3333-4444-555555555555';
  const sub = 'dh11111111222233334444555555555555';

  // Exact reproduction of Duy Bao's TikTok Shop burst + subsequent Shopee clicks
  const raw = [
    // Distinct Shopee product 2 at 15:40
    baseEvent({
      id: 'audit_sp_2',
      createdAt: '2026-12-27T08:40:10.000Z',
      eventKind: 'click',
      actionType: 'go_redirect',
      platform: 'Shopee',
      platformFamily: 'Shopee',
      userId: uid,
      subId: sub,
      productName: 'Củ Sạc Nhanh 2 Cổng HOCO C109A',
      rawUrl: 'https://shopee.vn/product/111/222',
      canonicalUrl: 'https://shopee.vn/product/111/222',
      trackedLink: 'https://s.shopee.vn/an_redir?origin_link=hoco',
    }),
    // Distinct Shopee product 1 at 15:39:45 (standalone /go click from /san-deal)
    baseEvent({
      id: 'audit_sp_1',
      createdAt: '2026-12-27T08:39:45.000Z',
      eventKind: 'click',
      actionType: 'go_redirect',
      platform: 'Shopee',
      platformFamily: 'Shopee',
      userId: uid,
      subId: sub,
      productName: 'Kính cường lực KINGKONG',
      rawUrl: 'https://shopee.vn/product/333/444',
      canonicalUrl: 'https://shopee.vn/product/333/444',
      trackedLink: 'https://s.shopee.vn/an_redir?origin_link=kingkong',
    }),
    // TikTok click #2: /go redirect (generic name, final affiliate URL)
    baseEvent({
      id: 'audit_tt_go_2',
      createdAt: '2026-12-27T08:39:32.000Z',
      eventKind: 'click',
      actionType: 'go_redirect',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Chuyển tiếp TikTok Shop',
      orderValue: 0,
      cashbackAmount: 0,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: null,
      trackedLink: 'https://riohub.vn/tt-final-aff',
    }),
    // TikTok click #2: outbound buy click (rich metadata, wrapper /go URL)
    baseEvent({
      id: 'audit_tt_buy_2',
      createdAt: '2026-12-27T08:39:31.000Z',
      eventKind: 'click',
      actionType: 'buy_click',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Túi Đeo Chéo Nam Màu Xám Chất Liệu Da Khâu May Tỉ Mỉ',
      orderValue: 279000,
      cashbackAmount: 10926,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: 'https://vt.tiktok.com/abc123/',
      trackedLink: 'https://dealhoan.com/go?t=signed_token_2',
    }),
    // TikTok click #1: /go redirect
    baseEvent({
      id: 'audit_tt_go_1',
      createdAt: '2026-12-27T08:39:12.000Z',
      eventKind: 'click',
      actionType: 'go_redirect',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Chuyển tiếp TikTok Shop',
      orderValue: 0,
      cashbackAmount: 0,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: null,
      trackedLink: 'https://riohub.vn/tt-final-aff',
    }),
    // TikTok click #1: outbound buy click
    baseEvent({
      id: 'audit_tt_buy_1',
      createdAt: '2026-12-27T08:39:11.000Z',
      eventKind: 'click',
      actionType: 'buy_click',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Túi Đeo Chéo Nam Màu Xám Chất Liệu Da Khâu May Tỉ Mỉ',
      orderValue: 279000,
      cashbackAmount: 10926,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: 'https://vt.tiktok.com/abc123/',
      trackedLink: 'https://dealhoan.com/go?t=signed_token_1',
    }),
    // TikTok resolve #2 at 15:39:05
    baseEvent({
      id: 'audit_tt_res_2',
      createdAt: '2026-12-27T08:39:05.000Z',
      eventKind: 'resolve',
      actionType: 'resolve_link',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Túi Đeo Chéo Nam Màu Xám Chất Liệu Da Khâu May Tỉ Mỉ',
      orderValue: 279000,
      cashbackAmount: 10926,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: 'https://vt.tiktok.com/abc123/',
    }),
    // TikTok resolve #1 at 15:38:50
    baseEvent({
      id: 'audit_tt_res_1',
      createdAt: '2026-12-27T08:38:50.000Z',
      eventKind: 'resolve',
      actionType: 'resolve_link',
      platform: 'TikTok Shop',
      platformFamily: 'TikTok Shop',
      userId: uid,
      subId: sub,
      productName: 'Túi Đeo Chéo Nam Màu Xám Chất Liệu Da Khâu May Tỉ Mỉ',
      orderValue: 279000,
      cashbackAmount: 10926,
      rawUrl: 'https://vt.tiktok.com/abc123/',
      canonicalUrl: 'https://vt.tiktok.com/abc123/',
    }),
  ];

  const deduped = deduplicateTrackingEvents(raw);
  // 8 raw rows -> 4 clean rows: Shopee HOCO, Shopee KINGKONG, TikTok Buy (x2), TikTok Resolve (x2)
  assert.equal(deduped.length, 4);
  assert.equal(deduped[0].productName, 'Củ Sạc Nhanh 2 Cổng HOCO C109A');
  assert.equal(deduped[0].repeatCount, 1);
  assert.equal(deduped[1].productName, 'Kính cường lực KINGKONG');
  assert.equal(deduped[1].repeatCount, 1);

  const ttClick = deduped[2];
  assert.equal(ttClick.eventKind, 'click');
  assert.equal(ttClick.actionType, 'buy_click');
  assert.equal(ttClick.productName, 'Túi Đeo Chéo Nam Màu Xám Chất Liệu Da Khâu May Tỉ Mỉ');
  assert.equal(ttClick.orderValue, 279000);
  assert.equal(ttClick.cashbackAmount, 10926);
  assert.equal(ttClick.trackedLink, 'https://riohub.vn/tt-final-aff');
  assert.equal(ttClick.repeatCount, 2);

  const ttResolve = deduped[3];
  assert.equal(ttResolve.eventKind, 'resolve');
  assert.equal(ttResolve.repeatCount, 2);
});
