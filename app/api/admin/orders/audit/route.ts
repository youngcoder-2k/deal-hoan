import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { getBoosterSettings } from "@/lib/deals/cashback-booster";
import { recordCashbackOrder } from "@/lib/deals/cashback";
import { isSyntheticTestOrder } from "@/lib/deals/shopee-import";
import {
  detectOrderAnomaly,
  type DetectedOrderAnomaly,
  type RawAuditOrderRow,
} from "@/lib/deals/order-anomaly";
import { logAuditEvent } from "@/lib/audit/logger";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

async function fetchAllRealCashbackOrders(
  db: NonNullable<ReturnType<typeof getSupabaseAdminClient>>
): Promise<RawAuditOrderRow[]> {
  const allRows: RawAuditOrderRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await db
      .from("cashback_orders")
      .select(
        "order_id,platform,user_id,sub_id,product_name,order_value,commission_amount,cashback_amount,status,ordered_at,confirmed_at,note"
      )
      .order("ordered_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(error.message || "Không thể truy vấn bảng cashback_orders");
    }
    const batch = (data || []) as RawAuditOrderRow[];
    for (const row of batch) {
      if (!isSyntheticTestOrder(row)) {
        allRows.push(row);
      }
    }
    if (batch.length < PAGE_SIZE) break;
  }
  return allRows;
}

export interface EnrichedOrderAnomaly extends DetectedOrderAnomaly {
  userEmail?: string;
  userName?: string;
  walletBalance: number;
  walletPendingBalance: number;
  walletTotalWithdrawn: number;
  canAbsorbAdjustment: boolean;
}

/**
 * GET /api/admin/orders/audit
 * Quét TOÀN BỘ lịch sử đơn hàng trong `cashback_orders` để tìm các đơn bị nhân ×1.000
 * hoặc bất thường tỷ lệ hoa hồng / tiền hoàn.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({
        success: true,
        totalScanned: 0,
        inflatedCount: 0,
        warningCount: 0,
        totalOvercredited: 0,
        anomalies: [],
      });
    }

    const [allRows, booster] = await Promise.all([
      fetchAllRealCashbackOrders(db),
      getBoosterSettings({ forceRefresh: true }),
    ]);
    const userPercent = booster.userCashbackPercent ?? 88;

    const detected: DetectedOrderAnomaly[] = [];
    for (const row of allRows) {
      const anomaly = detectOrderAnomaly(row, userPercent);
      if (anomaly) detected.push(anomaly);
    }

    // Gắn thông tin ví & email cho các đơn bất thường để Admin biết ngay có trừ được ví hay không
    const affectedUserIds = Array.from(new Set(detected.map((d) => d.userId).filter(Boolean)));
    const walletMap = new Map<
      string,
      { balance: number; pending_balance: number; total_withdrawn: number; bank_account_name?: string | null }
    >();
    const emailMap = new Map<string, { email?: string; name?: string }>();

    if (affectedUserIds.length > 0) {
      const { data: wallets } = await db
        .from("user_wallets")
        .select("user_id,balance,pending_balance,total_withdrawn,bank_account_name")
        .in("user_id", affectedUserIds);
      for (const w of wallets || []) {
        walletMap.set(String(w.user_id), {
          balance: Number(w.balance) || 0,
          pending_balance: Number(w.pending_balance) || 0,
          total_withdrawn: Number(w.total_withdrawn) || 0,
          bank_account_name: w.bank_account_name,
        });
      }

      if (db.auth?.admin) {
        await Promise.all(
          affectedUserIds.slice(0, 50).map(async (uid) => {
            try {
              const { data: uRes } = await db.auth.admin.getUserById(uid);
              if (uRes?.user) {
                emailMap.set(uid, {
                  email: uRes.user.email || undefined,
                  name:
                    String(
                      uRes.user.user_metadata?.full_name ||
                        uRes.user.user_metadata?.name ||
                        ""
                    ).trim() || undefined,
                });
              }
            } catch {}
          })
        );
      }
    }

    const enriched: EnrichedOrderAnomaly[] = detected.map((d) => {
      const w = walletMap.get(d.userId);
      const u = emailMap.get(d.userId);
      const walletBalance = w?.balance ?? 0;
      const walletPendingBalance = w?.pending_balance ?? 0;
      const walletTotalWithdrawn = w?.total_withdrawn ?? 0;
      const needed = d.overcreditedCashback;
      const canAbsorbAdjustment =
        d.autoFixable &&
        (d.status === "pending"
          ? walletPendingBalance >= needed
          : d.status === "completed"
            ? walletBalance >= needed
            : true);

      return {
        ...d,
        userEmail: u?.email,
        userName: u?.name || w?.bank_account_name || undefined,
        walletBalance,
        walletPendingBalance,
        walletTotalWithdrawn,
        canAbsorbAdjustment,
      };
    });

    const inflatedCount = enriched.filter((a) => a.anomalyType === "inflated_1000x").length;
    const warningCount = enriched.length - inflatedCount;
    const totalOvercredited = enriched
      .filter((a) => a.anomalyType === "inflated_1000x")
      .reduce((sum, a) => sum + a.overcreditedCashback, 0);

    return NextResponse.json({
      success: true,
      totalScanned: allRows.length,
      inflatedCount,
      warningCount,
      totalOvercredited,
      userCashbackPercent: userPercent,
      anomalies: enriched,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/admin/orders/audit
 * Tự động sửa nguyên tử các đơn bị nhân ×1.000 (`inflated_1000x`) qua RPC `record_cashback_order`,
 * đồng thời cập nhật lại số dư ví chờ duyệt / khả dụng và ghi nhận audit log.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền thực hiện." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({ error: "Chưa cấu hình kết nối cơ sở dữ liệu." }, { status: 500 });
    }

    const body = await request.json().catch(() => ({}));
    const requestedItems: Array<{ orderId: string; platform?: string }> = Array.isArray(body?.items)
      ? body.items
          .map((it: { orderId?: unknown; platform?: unknown }) => ({
            orderId: String(it?.orderId || "").trim(),
            platform: typeof it?.platform === "string" && it.platform.trim() ? it.platform.trim() : undefined,
          }))
          .filter((it: { orderId: string }) => Boolean(it.orderId))
      : [];

    const [allRows, booster] = await Promise.all([
      fetchAllRealCashbackOrders(db),
      getBoosterSettings({ forceRefresh: true }),
    ]);
    const userPercent = booster.userCashbackPercent ?? 88;

    const requestedKeySet =
      requestedItems.length > 0
        ? new Set(requestedItems.map((it) => `${it.platform || ""}:${it.orderId.toUpperCase()}`))
        : null;

    const fixableTargets: Array<{ row: RawAuditOrderRow; anomaly: DetectedOrderAnomaly }> = [];
    for (const row of allRows) {
      const anomaly = detectOrderAnomaly(row, userPercent);
      if (!anomaly || anomaly.anomalyType !== "inflated_1000x" || !anomaly.autoFixable) continue;
      if (requestedKeySet) {
        const oid = String(row.order_id || "").trim().toUpperCase();
        if (!requestedKeySet.has(`${row.platform}:${oid}`) && !requestedKeySet.has(`:${oid}`)) {
          continue;
        }
      }
      fixableTargets.push({ row, anomaly });
    }

    if (fixableTargets.length === 0) {
      return NextResponse.json({
        success: true,
        message: "Không còn đơn nào bị lỗi nhân ×1.000 cần điều chỉnh.",
        fixedCount: 0,
        failedCount: 0,
        totalRecoveredCashback: 0,
        fixedOrders: [],
        failedOrders: [],
      });
    }

    const fixedOrders: Array<{
      orderId: string;
      platform: string;
      status: string;
      oldCommission: number;
      newCommission: number;
      oldCashback: number;
      newCashback: number;
      recoveredCashback: number;
    }> = [];
    const failedOrders: Array<{ orderId: string; platform: string; error: string }> = [];

    for (const { row, anomaly } of fixableTargets) {
      if (anomaly.suggestedCommission === null || anomaly.suggestedCashback === null) continue;
      const fixNote = row.note
        ? `${row.note} · Đã điều chỉnh lỗi ×1.000 (${anomaly.cashbackAmount.toLocaleString("vi-VN")}đ → ${anomaly.suggestedCashback.toLocaleString("vi-VN")}đ)`
        : `Đã điều chỉnh lỗi ×1.000 (${anomaly.cashbackAmount.toLocaleString("vi-VN")}đ → ${anomaly.suggestedCashback.toLocaleString("vi-VN")}đ)`;

      const rec = await recordCashbackOrder({
        orderId: row.order_id,
        userId: row.user_id,
        subId: row.sub_id || undefined,
        platform: row.platform,
        productName: row.product_name || undefined,
        orderValue: Number(row.order_value) || 0,
        commissionAmount: anomaly.suggestedCommission,
        cashbackAmount: anomaly.suggestedCashback,
        status: row.status,
        orderedAt: row.ordered_at || undefined,
        note: fixNote,
        actorType: "admin",
        actorId: auth.user?.email || "admin_audit_fix",
      });

      if (rec.success) {
        const actualNewCashback = Number(rec.order?.cashback_amount ?? anomaly.suggestedCashback);
        fixedOrders.push({
          orderId: row.order_id,
          platform: row.platform,
          status: row.status,
          oldCommission: anomaly.commissionAmount,
          newCommission: anomaly.suggestedCommission,
          oldCashback: anomaly.cashbackAmount,
          newCashback: actualNewCashback,
          recoveredCashback: Math.max(0, anomaly.cashbackAmount - actualNewCashback),
        });
      } else {
        failedOrders.push({
          orderId: row.order_id,
          platform: row.platform,
          error: rec.error || "Không thể điều chỉnh số dư ví cho đơn này.",
        });
      }
    }

    const totalRecoveredCashback = fixedOrders.reduce((s, o) => s + o.recoveredCashback, 0);

    void logAuditEvent({
      category: "order_settlement",
      action: "admin_fix_inflated_1000x_orders",
      status: failedOrders.length === 0 ? "success" : fixedOrders.length > 0 ? "partial" : "failed",
      level: failedOrders.length > 0 ? "warn" : "info",
      actorType: "admin",
      actorId: auth.user?.email || "admin",
      targetType: "order",
      targetId: fixedOrders.map((o) => `${o.platform}:${o.orderId}`).slice(0, 5).join(",") || "none",
      summary: `Điều chỉnh ${fixedOrders.length}/${fixableTargets.length} đơn lỗi nhân ×1.000 (thu hồi ${totalRecoveredCashback.toLocaleString("vi-VN")}đ)`,
      errorMessage: failedOrders.length > 0 ? failedOrders.map((f) => `${f.orderId}: ${f.error}`).join(" | ") : null,
      metadata: { fixedOrders, failedOrders, totalRecoveredCashback },
    });

    return NextResponse.json({
      success: failedOrders.length === 0 || fixedOrders.length > 0,
      message:
        failedOrders.length === 0
          ? `Đã điều chỉnh thành công ${fixedOrders.length} đơn bị lỗi nhân ×1.000 (khấu trừ lại ${totalRecoveredCashback.toLocaleString("vi-VN")}đ thừa).`
          : `Đã điều chỉnh ${fixedOrders.length}/${fixableTargets.length} đơn. Còn ${failedOrders.length} đơn cần kiểm tra ví thủ công.`,
      fixedCount: fixedOrders.length,
      failedCount: failedOrders.length,
      totalRecoveredCashback,
      fixedOrders,
      failedOrders,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
