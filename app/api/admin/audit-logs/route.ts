import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

const ALLOWED_CATEGORIES = new Set([
  "order_sync",
  "order_settlement",
  "withdrawal",
  "wallet_adjust",
  "referral",
  "settings",
  "webhook",
  "link_resolve",
  "cron",
  "security",
  "system",
]);

const ALLOWED_LEVELS = new Set(["info", "warn", "error"]);
const ALLOWED_STATUSES = new Set(["success", "partial", "failed"]);

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập nhật ký hệ thống." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({
        success: true,
        entries: [],
        summary: { total: 0, errors24h: 0, warns24h: 0, failedCount: 0 },
      });
    }

    const { searchParams } = new URL(request.url);
    const category = (searchParams.get("category") || "all").trim();
    const level = (searchParams.get("level") || "all").trim();
    const status = (searchParams.get("status") || "all").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const from = (searchParams.get("from") || "").trim();
    const to = (searchParams.get("to") || "").trim();
    const limit = Math.max(20, Math.min(300, Number(searchParams.get("limit") || 150) || 150));

    let query = db
      .from("system_audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (category !== "all" && ALLOWED_CATEGORIES.has(category)) {
      query = query.eq("category", category);
    }
    if (level !== "all" && ALLOWED_LEVELS.has(level)) {
      query = query.eq("level", level);
    }
    if (status !== "all" && ALLOWED_STATUSES.has(status)) {
      query = query.eq("status", status);
    }
    if (from) {
      query = query.gte("created_at", `${from}T00:00:00+07:00`);
    }
    if (to) {
      query = query.lte("created_at", `${to}T23:59:59+07:00`);
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [logsRes, err24Res, warn24Res] = await Promise.all([
      query,
      db
        .from("system_audit_logs")
        .select("id", { count: "exact", head: true })
        .eq("level", "error")
        .gte("created_at", since24h),
      db
        .from("system_audit_logs")
        .select("id", { count: "exact", head: true })
        .eq("level", "warn")
        .gte("created_at", since24h),
    ]);

    if (logsRes.error) {
      return NextResponse.json(
        { error: logsRes.error.message || "Không thể tải nhật ký hệ thống." },
        { status: 500 }
      );
    }

    let entries = Array.isArray(logsRes.data) ? logsRes.data : [];
    if (q) {
      entries = entries.filter((item) => {
        const hay = [
          item.action,
          item.category,
          item.actor_id,
          item.target_id,
          item.summary,
          item.error_message,
          JSON.stringify(item.metadata || {}),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }

    const failedCount = entries.filter((e) => e.status === "failed" || e.level === "error").length;

    return NextResponse.json({
      success: true,
      entries,
      summary: {
        total: entries.length,
        errors24h: err24Res.count ?? 0,
        warns24h: warn24Res.count ?? 0,
        failedCount,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
