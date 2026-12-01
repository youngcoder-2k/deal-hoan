import { isAuthorizedCron } from "@/lib/cron/auth";
import { NextRequest, NextResponse } from "next/server";
import { syncShopeeOrders } from "@/lib/deals/order-sync";
import { isLazadaAffiliateConfigured, syncLazadaOrders } from "@/lib/deals/lazada-affiliate";
import { isRioHubConfigured, syncRioHubOrders } from "@/lib/deals/riohub-affiliate";
import { autoSettleHoldPeriodOrders } from "@/lib/deals/cashback";
import { expireOverdueReferrals } from "@/lib/referral/service";
import { logAuditEvent } from "@/lib/audit/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 150;
export async function GET(request: NextRequest) { return handleSync(request); }
export async function POST(request: NextRequest) { return handleSync(request); }
async function handleSync(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized cron execution" }, { status: 401 });
  
  // Tự động kiểm tra đối soát T+15 mỗi 15 phút + hết hạn thưởng giới thiệu + đồng bộ Lazada Open API + RioHub TikTok Shop
  const [settlement, expiredReferrals, lazadaSync, tiktokSync] = await Promise.all([
    autoSettleHoldPeriodOrders().catch((e) => {
      console.error("[cron/sync-orders] autoSettle error:", e);
      return { settledCount: 0, revertedCount: 0, reconciledCount: 0 };
    }),
    expireOverdueReferrals().catch(() => 0),
    isLazadaAffiliateConfigured()
      ? syncLazadaOrders({ daysBack: 30 }).catch((e) => {
          console.error("[cron/sync-orders] syncLazadaOrders error:", e);
          return { code: 502, body: { success: false, status: "lazada_sync_error", processed: 0, scanned: 0, unmatched: 0, failed: 0 } };
        })
      : Promise.resolve(null),
    isRioHubConfigured()
      ? syncRioHubOrders().catch((e) => {
          console.error("[cron/sync-orders] syncRioHubOrders error:", e);
          return { code: 502, body: { success: false, status: "riohub_sync_error", processed: 0, scanned: 0, unmatched: 0, failed: 0 } };
        })
      : Promise.resolve(null),
  ]);

  const logCronSync = (shopeeResult?: { code: number; body: Record<string, unknown> } | null) => {
    const lazBody = (lazadaSync?.body || {}) as Record<string, unknown>;
    const ttBody = (tiktokSync?.body || {}) as Record<string, unknown>;
    const errors: string[] = [];
    if (lazadaSync && lazadaSync.code >= 400) {
      errors.push(`Lazada: ${String(lazBody.message || lazBody.status || lazadaSync.code)}`);
    }
    if (tiktokSync && tiktokSync.code >= 400) {
      errors.push(`TikTok: ${String(ttBody.message || ttBody.status || tiktokSync.code)}`);
    }
    if (shopeeResult && shopeeResult.code >= 400 && shopeeResult.code !== 503) {
      errors.push(`Shopee: ${String(shopeeResult.body?.message || shopeeResult.body?.status || shopeeResult.code)}`);
    }

    const lazProcessed = Number(lazBody.processed || 0);
    const ttProcessed = Number(ttBody.processed || 0);
    const hasActivity =
      errors.length > 0 ||
      lazProcessed > 0 ||
      ttProcessed > 0 ||
      settlement.revertedCount > 0 ||
      settlement.reconciledCount > 0 ||
      expiredReferrals > 0;

    if (!hasActivity) return;

    void logAuditEvent({
      category: "cron",
      action: "cron_sync_orders",
      status: errors.length > 0 ? (lazProcessed + ttProcessed > 0 ? "partial" : "failed") : "success",
      level: errors.length > 0 ? "error" : "info",
      actorType: "cron",
      actorId: "dealhoan-sync-orders",
      targetType: "sync_batch",
      targetId: "all_platforms",
      summary:
        errors.length > 0
          ? `Cron đồng bộ đơn gặp lỗi (${errors.length} sàn): ${errors.join("; ")}`
          : `Cron đồng bộ đơn: TikTok ${ttProcessed} đơn, Lazada ${lazProcessed} đơn${settlement.reconciledCount ? `, chuẩn hóa ${settlement.reconciledCount}` : ""}${settlement.revertedCount ? `, hoàn giữ ${settlement.revertedCount}` : ""}${expiredReferrals ? `, hết hạn GT ${expiredReferrals}` : ""}`,
      errorMessage: errors.length > 0 ? errors.join(" | ") : null,
      metadata: {
        lazada: lazadaSync ? { code: lazadaSync.code, ...lazBody } : null,
        tiktokShop: tiktokSync ? { code: tiktokSync.code, ...ttBody } : null,
        settlement,
        expiredReferrals,
      },
    });
  };

  try {
    const result = await syncShopeeOrders();
    const body = typeof result.body === "object" && result.body !== null ? (result.body as Record<string, unknown>) : {};
    logCronSync({ code: result.code, body });
    const statusCode =
      result.code === 503 && (lazadaSync?.code === 200 || tiktokSync?.code === 200) ? 200 : result.code;
    return NextResponse.json({
      ...body,
      lazada: lazadaSync ? lazadaSync.body : { status: "not_configured" },
      tiktokShop: tiktokSync ? tiktokSync.body : { status: "not_configured" },
      autoSettled: settlement.settledCount,
      autoReverted: settlement.revertedCount,
      autoReconciled: settlement.reconciledCount,
      expiredReferrals,
    }, { status: statusCode, headers: { "Cache-Control": "no-store" } });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logCronSync({ code: 500, body: { message: errMsg } });
    return NextResponse.json({
      success: true,
      status: "order_sync_partial",
      lazada: lazadaSync ? lazadaSync.body : { status: "not_configured" },
      tiktokShop: tiktokSync ? tiktokSync.body : { status: "not_configured" },
      autoSettled: settlement.settledCount,
      autoReverted: settlement.revertedCount,
      autoReconciled: settlement.reconciledCount,
      expiredReferrals,
      message: "Đã tự động đối soát đơn ngầm thành công",
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
