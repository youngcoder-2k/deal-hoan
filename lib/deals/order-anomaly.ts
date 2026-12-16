export type OrderAnomalyType =
  | "inflated_1000x"
  | "cashback_exceeds_net"
  | "high_rate_warning";

export interface RawAuditOrderRow {
  order_id: string;
  platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  user_id: string;
  sub_id?: string | null;
  product_name?: string | null;
  order_value: number;
  commission_amount: number;
  cashback_amount: number;
  status: "pending" | "completed" | "rejected";
  ordered_at?: string | null;
  confirmed_at?: string | null;
  note?: string | null;
}

export interface DetectedOrderAnomaly {
  orderId: string;
  platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  userId: string;
  subId: string;
  productName: string;
  status: "pending" | "completed" | "rejected";
  orderedAt: string | null;
  orderValue: number;
  commissionAmount: number;
  cashbackAmount: number;
  commissionRatePercent: number;
  anomalyType: OrderAnomalyType;
  reason: string;
  autoFixable: boolean;
  suggestedCommission: number | null;
  suggestedNetCommission: number | null;
  suggestedCashback: number | null;
  overcreditedCashback: number;
}

/**
 * Detects historical orders with abnormal commission/cashback amounts, especially
 * 1,000x decimal-inflation bugs (e.g. "747.375" parsed as 747,375đ on a 29,895đ order).
 */
export function detectOrderAnomaly(
  row: RawAuditOrderRow,
  userCashbackPercent = 88
): DetectedOrderAnomaly | null {
  const orderValue = Math.max(0, Math.round(Number(row.order_value) || 0));
  const commissionAmount = Math.max(0, Math.round(Number(row.commission_amount) || 0));
  const cashbackAmount = Math.max(0, Math.round(Number(row.cashback_amount) || 0));
  const status = row.status;

  if (status === "rejected" && commissionAmount === 0 && cashbackAmount === 0) {
    return null;
  }

  const safeMultiplier = Math.max(0.5, Math.min(0.98, userCashbackPercent / 100));
  const ratePercent = orderValue > 0 ? Number(((commissionAmount / orderValue) * 100).toFixed(2)) : 0;

  // Case 1: Clear 1,000x inflation — commission or cashback exceeds the entire order value
  // and dividing commission by 1,000 yields a valid realistic commission <= orderValue.
  if (orderValue > 0 && (commissionAmount > orderValue || cashbackAmount > orderValue)) {
    const dividedCommission = commissionAmount >= 1000 ? Math.round(commissionAmount / 1000) : null;
    const isLikely1000x =
      dividedCommission !== null &&
      dividedCommission <= orderValue &&
      (row.platform === "Shopee" || row.platform === "ShopeeFood");

    const suggestedCommission = isLikely1000x ? dividedCommission : null;
    const suggestedNetCommission =
      suggestedCommission !== null ? Math.round(suggestedCommission * 0.89) : null;
    const suggestedCashback =
      suggestedNetCommission !== null
        ? status === "rejected"
          ? 0
          : Math.round(suggestedNetCommission * safeMultiplier)
        : null;

    return {
      orderId: String(row.order_id || "").trim(),
      platform: row.platform,
      userId: String(row.user_id || "").trim(),
      subId: String(row.sub_id || "").trim(),
      productName: String(row.product_name || "Đơn hàng").trim(),
      status,
      orderedAt: row.ordered_at || null,
      orderValue,
      commissionAmount,
      cashbackAmount,
      commissionRatePercent: ratePercent,
      anomalyType: isLikely1000x ? "inflated_1000x" : "high_rate_warning",
      reason: isLikely1000x
        ? `Hoa hồng (${commissionAmount.toLocaleString("vi-VN")}đ) vượt giá trị đơn (${orderValue.toLocaleString("vi-VN")}đ) — dấu hiệu bị nhân ×1.000 từ số thập phân 3 chữ số.`
        : `Hoa hồng (${commissionAmount.toLocaleString("vi-VN")}đ) vượt giá trị đơn (${orderValue.toLocaleString("vi-VN")}đ), cần kiểm tra đối soát lại.`,
      autoFixable: Boolean(isLikely1000x && suggestedCommission !== null && suggestedCashback !== null),
      suggestedCommission,
      suggestedNetCommission,
      suggestedCashback,
      overcreditedCashback:
        suggestedCashback !== null ? Math.max(0, cashbackAmount - suggestedCashback) : 0,
    };
  }

  // Case 2: Non-rejected order where credited cashback exceeds post-tax net commission (89%)
  if (status !== "rejected" && commissionAmount > 0) {
    const maxNet = Math.round(commissionAmount * 0.89);
    const expectedCashback = Math.round(maxNet * safeMultiplier);
    if (cashbackAmount > maxNet + 5) {
      return {
        orderId: String(row.order_id || "").trim(),
        platform: row.platform,
        userId: String(row.user_id || "").trim(),
        subId: String(row.sub_id || "").trim(),
        productName: String(row.product_name || "Đơn hàng").trim(),
        status,
        orderedAt: row.ordered_at || null,
        orderValue,
        commissionAmount,
        cashbackAmount,
        commissionRatePercent: ratePercent,
        anomalyType: "cashback_exceeds_net",
        reason: `Tiền hoàn (${cashbackAmount.toLocaleString("vi-VN")}đ) cao hơn hoa hồng sau thuế 11% (${maxNet.toLocaleString("vi-VN")}đ).`,
        autoFixable: false,
        suggestedCommission: commissionAmount,
        suggestedNetCommission: maxNet,
        suggestedCashback: expectedCashback,
        overcreditedCashback: Math.max(0, cashbackAmount - expectedCashback),
      };
    }
  }

  // Case 3: Unusually high commission rate (> 40% of order value) — flag for manual check only
  if (orderValue > 0 && commissionAmount > 0 && ratePercent > 40) {
    return {
      orderId: String(row.order_id || "").trim(),
      platform: row.platform,
      userId: String(row.user_id || "").trim(),
      subId: String(row.sub_id || "").trim(),
      productName: String(row.product_name || "Đơn hàng").trim(),
      status,
      orderedAt: row.ordered_at || null,
      orderValue,
      commissionAmount,
      cashbackAmount,
      commissionRatePercent: ratePercent,
      anomalyType: "high_rate_warning",
      reason: `Tỷ lệ hoa hồng ${ratePercent}% cao bất thường (> 40% giá trị đơn), nên đối chiếu lại báo cáo sàn.`,
      autoFixable: false,
      suggestedCommission: null,
      suggestedNetCommission: null,
      suggestedCashback: null,
      overcreditedCashback: 0,
    };
  }

  return null;
}
