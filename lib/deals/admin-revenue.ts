export type AdminRevenuePlatform = "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";

export interface RevenueOrderLike {
  platform?: string | null;
  status?: string | null;
  commissionAmount?: number | null;
  commission_amount?: number | null;
  cashbackAmount?: number | null;
  cashback_amount?: number | null;
}

export interface PlatformRevenueBucket {
  key: AdminRevenuePlatform;
  dot: string;
  orderCount: number;
  cancelledCount: number;
  totalCommission: number;
  totalNetCommission: number;
  totalCustomerCashback: number;
  profit: number;
}

export interface AdminFinancialSummary {
  activeOrderCount: number;
  excludedCancelledCount: number;
  totalCommission: number;
  completedCommission: number;
  pendingCommission: number;
  totalNetCommission: number;
  totalCustomerCashback: number;
  completedCustomerCashback: number;
  pendingCustomerCashback: number;
  totalCashback: number;
  completedCashback: number;
  pendingCashback: number;
  realDealHoanProfit: number;
  dealHoanTotalProfit: number;
  dealHoanCompletedProfit: number;
  dealHoanPendingProfit: number;
  totalWithdrawn: number;
  systemCashBalance: number;
  systemNetReserve: number;
}

export const REVENUE_PLATFORMS: ReadonlyArray<{ key: AdminRevenuePlatform; dot: string }> = [
  { key: "Shopee", dot: "bg-orange-500" },
  { key: "ShopeeFood", dot: "bg-rose-500" },
  { key: "TikTok Shop", dot: "bg-stone-900" },
  { key: "Lazada", dot: "bg-violet-600" },
] as const;

/**
 * Only `completed` and `pending` orders count toward commission, cashback, and profit.
 * Cancelled/rejected orders (`rejected`, `cancelled`, `canceled`, etc.) are strictly excluded.
 */
export function isCountableRevenueOrder(status?: string | null): boolean {
  const norm = String(status || "").trim().toLowerCase();
  return norm === "completed" || norm === "pending";
}

export function computeAdminFinancialSummary(
  orders: RevenueOrderLike[],
  options: {
    platformFilter: "all" | AdminRevenuePlatform;
    userCashbackPercent?: number | null;
    fallbackStats?: {
      totalCommission?: number;
      totalCompletedCommission?: number;
      totalPendingCommission?: number;
      totalBalance?: number;
      totalPendingBalance?: number;
      totalWithdrawn?: number;
    };
  }
): AdminFinancialSummary {
  const userPercent = (options.userCashbackPercent ?? 88) / 100;
  const stats = options.fallbackStats || {};
  let activeOrderCount = 0;
  let excludedCancelledCount = 0;
  let totalCommission = 0;
  let completedCommission = 0;
  let pendingCommission = 0;
  let totalNetCommission = 0;
  let totalCustomerCashback = 0;
  let completedCustomerCashback = 0;
  let pendingCustomerCashback = 0;

  if (orders.length > 0) {
    for (const ord of orders) {
      if (!isCountableRevenueOrder(ord.status)) {
        excludedCancelledCount += 1;
        continue;
      }

      const comm = Math.max(0, Number(ord.commissionAmount ?? ord.commission_amount) || 0);
      const netComm = Math.round(comm * 0.89);
      const cash = Math.round(netComm * userPercent);
      const normStatus = String(ord.status || "").trim().toLowerCase();

      activeOrderCount += 1;
      totalCommission += comm;
      totalNetCommission += netComm;
      totalCustomerCashback += cash;
      if (normStatus === "completed") {
        completedCommission += comm;
        completedCustomerCashback += cash;
      } else if (normStatus === "pending") {
        pendingCommission += comm;
        pendingCustomerCashback += cash;
      }
    }
  } else if (options.platformFilter === "all") {
    totalCommission = stats.totalCommission || 0;
    totalNetCommission = Math.round(totalCommission * 0.89);
    completedCommission = stats.totalCompletedCommission || 0;
    pendingCommission = stats.totalPendingCommission || 0;
    totalCustomerCashback = Math.round(totalNetCommission * userPercent);
    completedCustomerCashback = Math.round((stats.totalBalance || 0) * 0.89);
    pendingCustomerCashback = Math.round((stats.totalPendingBalance || 0) * 0.89);
  }

  const realDealHoanProfit = Math.max(0, totalNetCommission - totalCustomerCashback);
  const dealHoanCompletedProfit = Math.max(
    0,
    Math.round(completedCommission * 0.89) - completedCustomerCashback
  );
  const dealHoanPendingProfit = Math.max(
    0,
    Math.round(pendingCommission * 0.89) - pendingCustomerCashback
  );

  const totalWithdrawn = stats.totalWithdrawn || 0;
  const systemCashBalance = Math.round(completedCommission * 0.89) - totalWithdrawn;
  const systemNetReserve = systemCashBalance - (stats.totalBalance || 0);

  return {
    activeOrderCount,
    excludedCancelledCount,
    totalCommission,
    completedCommission,
    pendingCommission,
    totalNetCommission,
    totalCustomerCashback,
    completedCustomerCashback,
    pendingCustomerCashback,
    totalCashback: totalCustomerCashback,
    completedCashback: completedCustomerCashback,
    pendingCashback: pendingCustomerCashback,
    realDealHoanProfit,
    dealHoanTotalProfit: realDealHoanProfit,
    dealHoanCompletedProfit,
    dealHoanPendingProfit,
    totalWithdrawn,
    systemCashBalance,
    systemNetReserve,
  };
}

export function computePlatformBreakdownStats(
  orders: RevenueOrderLike[],
  userCashbackPercent?: number | null
): PlatformRevenueBucket[] {
  const userPercent = (userCashbackPercent ?? 88) / 100;
  const buckets = new Map<AdminRevenuePlatform, PlatformRevenueBucket>();

  for (const p of REVENUE_PLATFORMS) {
    buckets.set(p.key, {
      key: p.key,
      dot: p.dot,
      orderCount: 0,
      cancelledCount: 0,
      totalCommission: 0,
      totalNetCommission: 0,
      totalCustomerCashback: 0,
      profit: 0,
    });
  }

  for (const ord of orders) {
    const key = (ord.platform || "Shopee") as AdminRevenuePlatform;
    const bucket = buckets.get(key);
    if (!bucket) continue;

    if (!isCountableRevenueOrder(ord.status)) {
      bucket.cancelledCount += 1;
      continue;
    }

    const comm = Math.max(0, Number(ord.commissionAmount ?? ord.commission_amount) || 0);
    const netComm = Math.round(comm * 0.89);
    const cash = Math.round(netComm * userPercent);

    bucket.orderCount += 1;
    bucket.totalCommission += comm;
    bucket.totalNetCommission += netComm;
    bucket.totalCustomerCashback += cash;
  }

  return REVENUE_PLATFORMS.map((p) => {
    const bucket = buckets.get(p.key)!;
    return {
      ...bucket,
      profit: Math.max(0, bucket.totalNetCommission - bucket.totalCustomerCashback),
    };
  });
}
