const { test } = require("node:test");
const assert = require("node:assert/strict");
const loadTs = require("./helpers/load-ts.cjs");

const rev = loadTs({})("lib/deals/admin-revenue.ts");
const adminServer = loadTs({
  "next/headers": { cookies: async () => ({ getAll: () => [] }) },
  "@/lib/supabase/server": { createSupabaseServerClient: async () => null },
  "@/lib/auth/admin": {
    ADMIN_EMAILS: [],
    DEMO_ADMIN_USERS: [],
    getSupabaseAdminClient: () => null,
    isAdminEmail: () => false,
  },
})("lib/auth/admin-server.ts");

test("computeAdminFinancialSummary & computePlatformBreakdownStats strictly exclude rejected/cancelled orders", () => {
  const orders = [
    { platform: "Shopee", status: "completed", commissionAmount: 100_000, cashbackAmount: 78_320 },
    { platform: "Shopee", status: "pending", commissionAmount: 50_000, cashbackAmount: 39_160 },
    { platform: "Shopee", status: "rejected", commissionAmount: 500_000, cashbackAmount: 391_600 },
    { platform: "ShopeeFood", status: "completed", commissionAmount: 20_000, cashbackAmount: 15_664 },
    { platform: "TikTok Shop", status: "rejected", commissionAmount: 300_000, cashbackAmount: 234_960 },
    { platform: "Lazada", status: "cancelled", commissionAmount: 100_000, cashbackAmount: 78_320 },
  ];

  const summary = rev.computeAdminFinancialSummary(orders, {
    platformFilter: "all",
    userCashbackPercent: 88,
  });

  // Only 100k + 50k + 20k = 170,000đ valid commission (900k rejected/cancelled excluded!)
  assert.equal(summary.activeOrderCount, 3);
  assert.equal(summary.excludedCancelledCount, 3);
  assert.equal(summary.totalCommission, 170_000);
  assert.equal(summary.completedCommission, 120_000);
  assert.equal(summary.pendingCommission, 50_000);
  assert.equal(summary.totalNetCommission, 89_000 + 44_500 + 17_800);
  assert.equal(
    summary.realDealHoanProfit,
    summary.totalNetCommission - summary.totalCustomerCashback
  );

  // Breakdown across 4 platforms matches summary identically
  const breakdown = rev.computePlatformBreakdownStats(orders, 88);
  const byKey = Object.fromEntries(breakdown.map((b) => [b.key, b]));

  assert.equal(byKey["Shopee"].orderCount, 2);
  assert.equal(byKey["Shopee"].cancelledCount, 1);
  assert.equal(byKey["Shopee"].totalCommission, 150_000);

  assert.equal(byKey["ShopeeFood"].orderCount, 1);
  assert.equal(byKey["ShopeeFood"].totalCommission, 20_000);

  assert.equal(byKey["TikTok Shop"].orderCount, 0);
  assert.equal(byKey["TikTok Shop"].cancelledCount, 1);
  assert.equal(byKey["TikTok Shop"].totalCommission, 0);

  assert.equal(byKey["Lazada"].orderCount, 0);
  assert.equal(byKey["Lazada"].cancelledCount, 1);
  assert.equal(byKey["Lazada"].totalCommission, 0);

  const sumPlatformComm = breakdown.reduce((s, b) => s + b.totalCommission, 0);
  const sumPlatformNet = breakdown.reduce((s, b) => s + b.totalNetCommission, 0);
  const sumPlatformCash = breakdown.reduce((s, b) => s + b.totalCustomerCashback, 0);
  const sumPlatformProfit = breakdown.reduce((s, b) => s + b.profit, 0);

  assert.equal(sumPlatformComm, summary.totalCommission);
  assert.equal(sumPlatformNet, summary.totalNetCommission);
  assert.equal(sumPlatformCash, summary.totalCustomerCashback);
  assert.equal(sumPlatformProfit, summary.realDealHoanProfit);
});

test("when a filtered platform has only rejected orders, summary returns 0 instead of falling back to global stats", () => {
  const onlyRejected = [
    { platform: "TikTok Shop", status: "rejected", commissionAmount: 200_000, cashbackAmount: 156_640 },
  ];
  const summary = rev.computeAdminFinancialSummary(onlyRejected, {
    platformFilter: "TikTok Shop",
    userCashbackPercent: 88,
    fallbackStats: { totalCommission: 999_999 },
  });
  assert.equal(summary.activeOrderCount, 0);
  assert.equal(summary.excludedCancelledCount, 1);
  assert.equal(summary.totalCommission, 0);
  assert.equal(summary.realDealHoanProfit, 0);
});

test("backend calculateKPIStats excludes rejected orders from totalCommission and totalCashback", () => {
  const kpi = adminServer.calculateKPIStats([], [
    { status: "completed", commission_amount: 100_000, cashback_amount: 78_320 },
    { status: "pending", commission_amount: 50_000, cashback_amount: 39_160 },
    { status: "rejected", commission_amount: 400_000, cashback_amount: 313_280 },
  ]);
  assert.equal(kpi.totalCommission, 150_000);
  assert.equal(kpi.totalCompletedCommission, 100_000);
  assert.equal(kpi.totalPendingCommission, 50_000);
  assert.equal(kpi.totalCashback, 117_480);
});
