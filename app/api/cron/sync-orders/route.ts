import { isAuthorizedCron } from "@/lib/cron/auth";
import { NextRequest, NextResponse } from "next/server";
import { isLazadaAffiliateConfigured, syncLazadaOrders } from "@/lib/deals/lazada-affiliate";
import { isRioHubConfigured, syncRioHubOrders } from "@/lib/deals/riohub-affiliate";
import { autoSettleHoldPeriodOrders } from "@/lib/deals/cashback";
import { expireOverdueReferrals } from "@/lib/referral/service";
import { logAuditEvent } from "@/lib/audit/logger";
import { getSupabaseServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;
export async function GET(request: NextRequest) { return handleSync(request); }
export async function POST(request: NextRequest) { return handleSync(request); }

async function getLatestLedgerSeq(): Promise<number> {
  try {
    const db = getSupabaseServiceClient();
    if (!db) return 0;
    const { data } = await db
      .from("wallet_ledger")
      .select("seq")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle();
    return Number(data?.seq || 0);
  } catch {
    return 0;
  }
}

async function handleSync(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Unauthorized cron execution" }, { status: 401 });

  const seqBefore = await getLatestLedgerSeq();

  // Tự động chạy mỗi 15 phút: kiểm tra chuẩn hóa pending + hết hạn thưởng giới thiệu + đồng bộ Lazada Open API + RioHub TikTok Shop.
  // Lưu ý: Đơn Shopee đồng bộ thủ công qua File CSV (endpoint cookie cũ của Shopee đã ngưng hoạt động / HTTP 404).
  const [settlement, expiredReferrals, lazadaSync, tiktokSync] = await Promise.all([
    autoSettleHoldPeriodOrders().catch((e) => {
      console.error("[cron/sync-orders] autoSettle error:", e);
      return { settledCount: 0, revertedCount: 0, reconciledCount: 0 };
    }),
    expireOverdueReferrals().catch(() => 0),
    isLazadaAffiliateConfigured()
      ? syncLazadaOrders({ daysBack: 30 }).catch((e) => {
          console.error("[cron/sync-orders] syncLazadaOrders error:", e);
          return {
            code: 502,
            body: {
              success: false,
              status: "lazada_sync_error",
              message: e instanceof Error ? e.message : "Lỗi đồng bộ Lazada",
              processed: 0,
              scanned: 0,
              unmatched: 0,
              failed: 0,
            },
          };
        })
      : Promise.resolve(null),
    isRioHubConfigured()
      ? syncRioHubOrders().catch((e) => {
          console.error("[cron/sync-orders] syncRioHubOrders error:", e);
          return {
            code: 502,
            body: {
              success: false,
              status: "riohub_sync_error",
              message: e instanceof Error ? e.message : "Lỗi đồng bộ TikTok Shop",
              processed: 0,
              scanned: 0,
              unmatched: 0,
              failed: 0,
            },
          };
        })
      : Promise.resolve(null),
  ]);

  const seqAfter = await getLatestLedgerSeq();
  const ledgerDeltaCount = Math.max(0, seqAfter - seqBefore);

  const lazBody = (lazadaSync?.body || {}) as Record<string, unknown>;
  const ttBody = (tiktokSync?.body || {}) as Record<string, unknown>;
  const errors: string[] = [];
  if (lazadaSync && lazadaSync.code >= 400) {
    errors.push(`Lazada: ${String(lazBody.message || lazBody.status || lazadaSync.code)}`);
  }
  if (tiktokSync && tiktokSync.code >= 400) {
    errors.push(`TikTok: ${String(ttBody.message || ttBody.status || tiktokSync.code)}`);
  }

  const lazProcessed = Number(lazBody.processed || 0);
  const ttProcessed = Number(ttBody.processed || 0);
  const hasMeaningfulChange =
    errors.length > 0 ||
    ledgerDeltaCount > 0 ||
    settlement.revertedCount > 0 ||
    settlement.reconciledCount > 0 ||
    expiredReferrals > 0;

  if (hasMeaningfulChange) {
    void logAuditEvent({
      category: "cron",
      action: "cron_sync_orders",
      status: errors.length > 0 ? (ledgerDeltaCount > 0 ? "partial" : "failed") : "success",
      level: errors.length > 0 ? "error" : "info",
      actorType: "cron",
      actorId: "dealhoan-sync-orders",
      targetType: "sync_batch",
      targetId: "all_platforms",
      summary:
        errors.length > 0
          ? `Cron đồng bộ đơn gặp lỗi (${errors.length} sàn): ${errors.join("; ")}`
          : `Cron đồng bộ đơn: phát sinh ${ledgerDeltaCount} biến động mới (TikTok ${ttProcessed} đơn, Lazada ${lazProcessed} đơn)${settlement.reconciledCount ? `, chuẩn hóa ${settlement.reconciledCount}` : ""}${settlement.revertedCount ? `, hoàn giữ ${settlement.revertedCount}` : ""}${expiredReferrals ? `, hết hạn GT ${expiredReferrals}` : ""}`,
      errorMessage: errors.length > 0 ? errors.join(" | ") : null,
      metadata: {
        ledgerDeltaCount,
        shopee: { status: "csv_import_only" },
        lazada: lazadaSync ? { code: lazadaSync.code, ...lazBody } : null,
        tiktokShop: tiktokSync ? { code: tiktokSync.code, ...ttBody } : null,
        settlement,
        expiredReferrals,
      },
    });
  }

  const hasError = errors.length > 0;
  return NextResponse.json(
    {
      success: !hasError,
      status: hasError ? "order_sync_partial" : "synced",
      shopee: { status: "csv_import_only", message: "Đơn Shopee đồng bộ qua File CSV." },
      lazada: lazadaSync ? lazadaSync.body : { status: "not_configured" },
      tiktokShop: tiktokSync ? tiktokSync.body : { status: "not_configured" },
      autoSettled: settlement.settledCount,
      autoReverted: settlement.revertedCount,
      autoReconciled: settlement.reconciledCount,
      expiredReferrals,
      ledgerDeltaCount,
    },
    { status: hasError ? 502 : 200, headers: { "Cache-Control": "no-store" } }
  );
}
