const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./helpers/load-ts.cjs');

test('detectOrderAnomaly flags exact 1,000x inflated order 2612150RS4AV87 and computes exact 585đ fix', () => {
  const { detectOrderAnomaly } = loadTs({})('lib/deals/order-anomaly.ts');

  const inflated = detectOrderAnomaly(
    {
      order_id: '2612150RS4AV87',
      platform: 'Shopee',
      user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
      sub_id: 'dh668a48523510472f8fb2cfe6e8f5a58b',
      product_name: '[Top Value] Thảm Lau Chân 40x60cm',
      order_value: 29895,
      commission_amount: 747375,
      cashback_amount: 585344,
      status: 'pending',
      ordered_at: '2026-12-15T09:36:53Z',
    },
    88
  );

  assert.ok(inflated, 'Must flag inflated 1,000x order');
  assert.equal(inflated.anomalyType, 'inflated_1000x');
  assert.equal(inflated.autoFixable, true);
  assert.equal(inflated.suggestedCommission, 747);
  assert.equal(inflated.suggestedNetCommission, 665);
  assert.equal(inflated.suggestedCashback, 585);
  assert.equal(inflated.overcreditedCashback, 584759);
});

test('detectOrderAnomaly ignores normal Shopee/ShopeeFood orders and warns on high rates without auto-dividing', () => {
  const { detectOrderAnomaly } = loadTs({})('lib/deals/order-anomaly.ts');

  // Normal Shopee order (7% commission)
  assert.equal(
    detectOrderAnomaly(
      {
        order_id: '2612150RS4AV86',
        platform: 'Shopee',
        user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
        order_value: 182764,
        commission_amount: 12793,
        cashback_amount: 10020,
        status: 'pending',
      },
      88
    ),
    null
  );

  // Normal Xtra order (15% commission)
  assert.equal(
    detectOrderAnomaly(
      {
        order_id: '261107KVSDXB5H',
        platform: 'Shopee',
        user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
        order_value: 193086,
        commission_amount: 18343,
        cashback_amount: 14366,
        status: 'completed',
      },
      88
    ),
    null
  );

  // Rejected 0đ order is never flagged
  assert.equal(
    detectOrderAnomaly(
      {
        order_id: '261212REJECT01',
        platform: 'Shopee',
        user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
        order_value: 100000,
        commission_amount: 0,
        cashback_amount: 0,
        status: 'rejected',
      },
      88
    ),
    null
  );

  // High-rate (>40% but <=100%) order is warning only, NOT auto-fixed
  const highRate = detectOrderAnomaly(
    {
      order_id: '261212HIGH0001',
      platform: 'Shopee',
      user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
      order_value: 100000,
      commission_amount: 55000,
      cashback_amount: 43076,
      status: 'pending',
    },
    88
  );
  assert.ok(highRate);
  assert.equal(highRate.anomalyType, 'high_rate_warning');
  assert.equal(highRate.autoFixable, false);

  // Cashback exceeding 89% post-tax net commission is flagged as cashback_exceeds_net
  const overNet = detectOrderAnomaly(
    {
      order_id: '261212NET00001',
      platform: 'Shopee',
      user_id: '668a4852-3510-472f-8fb2-cfe6e8f5a58b',
      order_value: 200000,
      commission_amount: 20000,
      cashback_amount: 19500,
      status: 'pending',
    },
    88
  );
  assert.ok(overNet);
  assert.equal(overNet.anomalyType, 'cashback_exceeds_net');
  assert.equal(overNet.autoFixable, false);
});
