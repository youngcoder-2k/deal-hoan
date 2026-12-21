import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { isRioHubConfigured, syncRioHubOrders } from "@/lib/deals/riohub-affiliate";
import { logAuditEvent } from "@/lib/audit/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

export async function GET(request: NextRequest) {
  const auth = await checkAdminApiAuth(request);
  if (!auth.isAuthorized) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const configured = isRioHubConfigured();
  const supabaseAdmin = getSupabaseAdminClient();
  let recentOrders: Record<string, unknown>[] = [];

  if (supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from("cashback_orders")
      .select("*")
      .eq("platform", "TikTok Shop")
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

  const result = await syncRioHubOrders();
  const body = result.body as Record<string, unknown>;
  const ok = result.code === 200 && body.success === true;
  void logAuditEvent({
    category: "order_sync",
    action: "riohub_tiktok_sync",
    status: ok ? "success" : Number(body.processed || 0) > 0 ? "partial" : "failed",
    actorType: "admin",
    actorId: auth.user?.email || "admin",
    targetType: "sync_batch",
    targetId: "TikTok Shop",
    summary: ok
      ? `Đồng bộ TikTok Shop (RioHub): khớp ${body.processed ?? 0}/${body.scanned ?? 0} đơn`
      : `Đồng bộ TikTok Shop (RioHub) thất bại (${body.status || result.code})`,
    errorMessage: ok ? null : String(body.message || body.status || `HTTP ${result.code}`),
    metadata: {
      code: result.code,
      status: body.status,
      scanned: body.scanned,
      processed: body.processed,
      unmatched: body.unmatched,
      failed: body.failed,
      creatorUsername: body.creatorUsername,
    },
  });
  return NextResponse.json(result.body, { status: result.code });
}
