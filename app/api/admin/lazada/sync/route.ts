import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import {
  isLazadaAffiliateConfigured,
  syncLazadaOrders,
} from "@/lib/deals/lazada-affiliate";
import { logAuditEvent } from "@/lib/audit/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

export async function GET(request: NextRequest) {
  const auth = await checkAdminApiAuth(request);
  if (!auth.isAuthorized) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const configured = isLazadaAffiliateConfigured();
  const supabaseAdmin = getSupabaseAdminClient();
  let recentOrders: Record<string, unknown>[] = [];

  if (supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from("cashback_orders")
      .select("*")
      .eq("platform", "Lazada")
      .order("ordered_at", { ascending: false })
      .limit(100);
    recentOrders = Array.isArray(data) ? data : [];
  }

  return NextResponse.json({
    success: true,
    configured,
    recentOrders,
  });
}

export async function POST(request: NextRequest) {
  const auth = await checkAdminApiAuth(request);
  if (!auth.isAuthorized) {
    return NextResponse.json({ error: "Không có quyền thực hiện. Yêu cầu quyền Admin." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const daysBack =
    typeof body.daysBack === "number" && Number.isFinite(body.daysBack)
      ? Math.max(1, Math.min(90, Math.round(body.daysBack)))
      : 30;

  const result = await syncLazadaOrders({ daysBack });
  const resBody = result.body as Record<string, unknown>;
  const ok = result.code === 200 && resBody.success === true;
  void logAuditEvent({
    category: "order_sync",
    action: "lazada_open_api_sync",
    status: ok ? "success" : Number(resBody.processed || 0) > 0 ? "partial" : "failed",
    actorType: "admin",
    actorId: auth.user?.email || "admin",
    targetType: "sync_batch",
    targetId: "Lazada",
    summary: ok
      ? `Đồng bộ Lazada (${resBody.dateStart ?? ""}..${resBody.dateEnd ?? ""}): khớp ${resBody.processed ?? 0}/${resBody.scanned ?? 0} đơn`
      : `Đồng bộ Lazada thất bại (${resBody.status || result.code})`,
    errorMessage: ok ? null : String(resBody.message || resBody.status || `HTTP ${result.code}`),
    metadata: {
      code: result.code,
      daysBack,
      dateStart: resBody.dateStart,
      dateEnd: resBody.dateEnd,
      status: resBody.status,
      scanned: resBody.scanned,
      processed: resBody.processed,
      unmatched: resBody.unmatched,
      failed: resBody.failed,
    },
  });
  return NextResponse.json(result.body, { status: result.code });
}
