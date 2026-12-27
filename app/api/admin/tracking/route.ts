import { NextRequest, NextResponse } from "next/server";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import { getSupabaseAdminClient } from "@/lib/auth/admin";
import { isSyntheticTestOrder } from "@/lib/deals/shopee-import";
import { parseUserIdFromSubId } from "@/lib/deals/affiliate";
import {
  deduplicateTrackingEvents,
  diagnoseTrackingEvent,
  normalizePlatformFamily,
  type BrowserEnv,
  type CandidateOrderRow,
  type DeviceType,
  type DiagnosedTrackingEvent,
  type TrackingActionType,
  type TrackingEventRecord,
} from "@/lib/deals/click-tracking";

export const dynamic = "force-dynamic";

function mapAuditAction(action: string): {
  eventKind: "click" | "resolve" | "error";
  actionType: TrackingActionType;
  actionLabel: string;
} {
  switch (action) {
    case "outbound_buy_click":
      return { eventKind: "click", actionType: "buy_click", actionLabel: "Bấm Đặt / Mua ngay" };
    case "outbound_link_click":
      return { eventKind: "click", actionType: "link_click", actionLabel: "Bấm Link hoàn tiền" };
    case "outbound_copy_link":
      return { eventKind: "click", actionType: "copy_link", actionLabel: "Copy Link hoàn tiền" };
    case "go_redirect_click":
      return { eventKind: "click", actionType: "go_redirect", actionLabel: "Chuyển tiếp /go" };
    case "resolve_shopeefood_link":
    case "resolve_deal_link":
      return { eventKind: "resolve", actionType: "resolve_link", actionLabel: "Dán link kiểm tra" };
    default:
      return { eventKind: "error", actionType: "resolve_failed", actionLabel: "Lỗi kiểm tra link" };
  }
}

function asString(val: unknown): string | null {
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

function asNumber(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function inferEnvFromSessionNote(note?: string | null): {
  browserEnv: BrowserEnv;
  browserLabel: string;
  deviceType: DeviceType;
  isInAppBrowser: boolean;
  inAppName: string | null;
} {
  const text = String(note || "");
  if (/zalo/i.test(text)) {
    return {
      browserEnv: "zalo",
      browserLabel: "Zalo WebView",
      deviceType: /ios/i.test(text) ? "ios" : /android/i.test(text) ? "android" : "unknown",
      isInAppBrowser: true,
      inAppName: "Zalo",
    };
  }
  if (/messenger/i.test(text)) {
    return {
      browserEnv: "messenger",
      browserLabel: "Messenger WebView",
      deviceType: /ios/i.test(text) ? "ios" : /android/i.test(text) ? "android" : "unknown",
      isInAppBrowser: true,
      inAppName: "Messenger",
    };
  }
  if (/facebook/i.test(text)) {
    return {
      browserEnv: "facebook",
      browserLabel: "Facebook WebView",
      deviceType: /ios/i.test(text) ? "ios" : /android/i.test(text) ? "android" : "unknown",
      isInAppBrowser: true,
      inAppName: "Facebook",
    };
  }
  if (/safari \(ios\)/i.test(text)) {
    return {
      browserEnv: "ios_safari",
      browserLabel: "Safari (iOS)",
      deviceType: "ios",
      isInAppBrowser: false,
      inAppName: null,
    };
  }
  if (/chrome \(android\)/i.test(text)) {
    return {
      browserEnv: "android_chrome",
      browserLabel: "Chrome (Android)",
      deviceType: "android",
      isInAppBrowser: false,
      inAppName: null,
    };
  }
  if (/máy tính/i.test(text)) {
    return {
      browserEnv: "desktop",
      browserLabel: "Máy tính",
      deviceType: "desktop",
      isInAppBrowser: false,
      inAppName: null,
    };
  }
  return {
    browserEnv: "unknown",
    browserLabel: "Không rõ trình duyệt",
    deviceType: "unknown",
    isInAppBrowser: false,
    inAppName: null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json({ error: "Không có quyền truy cập tracking." }, { status: 403 });
    }

    const db = getSupabaseAdminClient();
    if (!db) {
      return NextResponse.json({
        success: true,
        events: [],
        summary: {
          totalEvents: 0,
          totalClicks: 0,
          shopeeFoodClicks: 0,
          matchedCount: 0,
          pendingWindowCount: 0,
          unmatchedClicksCount: 0,
          inAppRiskCount: 0,
          resolveOnlyCount: 0,
        },
      });
    }

    const { searchParams } = new URL(request.url);
    const platformFilter = (searchParams.get("platform") || "all").trim();
    const eventKindFilter = (searchParams.get("eventKind") || "all").trim();
    const matchStatusFilter = (searchParams.get("matchStatus") || "all").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const days = Math.max(1, Math.min(60, Number(searchParams.get("days") || 14) || 14));
    const limit = Math.max(20, Math.min(300, Number(searchParams.get("limit") || 150) || 150));

    const nowMs = Date.now();
    const sinceIso = new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString();
    const orderSinceIso = new Date(nowMs - (days + 2) * 24 * 60 * 60 * 1000).toISOString();

    const [auditRes, sessionsRes, ordersRes] = await Promise.all([
      db
        .from("system_audit_logs")
        .select("id, action, actor_id, target_id, summary, error_message, metadata, created_at")
        .eq("category", "link_resolve")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from("shopping_sessions")
        .select("id, user_id, platform, sub_id, product_name, order_value, cashback_amount, note, created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(120),
      db
        .from("cashback_orders")
        .select("order_id,platform,user_id,sub_id,product_name,order_value,commission_amount,cashback_amount,status,ordered_at,note")
        .gte("ordered_at", orderSinceIso)
        .order("ordered_at", { ascending: false })
        .limit(400),
    ]);

    const auditRows = Array.isArray(auditRes.data) ? auditRes.data : [];
    const sessionRows = Array.isArray(sessionsRes.data) ? sessionsRes.data : [];
    const candidateOrders: CandidateOrderRow[] = (
      Array.isArray(ordersRes.data) ? ordersRes.data : []
    ).filter((o) => !isSyntheticTestOrder(o)) as CandidateOrderRow[];

    const rawEvents: TrackingEventRecord[] = [];
    const auditClickFingerprints: Array<{ userId: string; platformFamily: string; ms: number }> = [];

    for (const row of auditRows) {
      const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
      const mapped = mapAuditAction(String(row.action || ""));
      const platform = asString(meta.platform) || asString(row.target_id) || "Shopee";
      const platformFamily = normalizePlatformFamily(platform);
      const subId = asString(meta.subId);
      const rawActor = asString(row.actor_id);
      const userId =
        rawActor && rawActor !== "guest" && rawActor !== "system"
          ? rawActor
          : parseUserIdFromSubId(subId);

      const createdAt = String(row.created_at || "");
      const ms = Date.parse(createdAt);
      if (mapped.eventKind === "click" && userId && Number.isFinite(ms)) {
        auditClickFingerprints.push({ userId: userId.toLowerCase(), platformFamily, ms });
      }

      const brandNum = Number(meta.brandId);
      const browserEnv = (asString(meta.browserEnv) || "unknown") as BrowserEnv;
      const deviceType = (asString(meta.deviceType) || "unknown") as DeviceType;

      rawEvents.push({
        id: `audit_${String(row.id)}`,
        source: "audit_log",
        createdAt,
        eventKind: mapped.eventKind,
        actionType: mapped.actionType,
        actionLabel: mapped.actionLabel,
        platform,
        platformFamily,
        userId,
        userEmail: asString(meta.userEmail),
        subId,
        productName:
          asString(meta.storeName) ||
          asString(meta.productName) ||
          asString(row.summary) ||
          `Link ${platform}`,
        orderValue: asNumber(meta.orderValue ?? meta.price),
        cashbackAmount: asNumber(meta.cashbackAmount ?? meta.cashback),
        rawUrl: asString(meta.rawUrl),
        canonicalUrl: asString(meta.canonicalUrl),
        trackedLink: asString(meta.trackedLink),
        restaurantId: asString(meta.restaurantId),
        brandId: Number.isFinite(brandNum) && brandNum > 0 ? Math.trunc(brandNum) : null,
        hasContract: typeof meta.hasContract === "boolean" ? meta.hasContract : null,
        browserEnv,
        browserLabel: asString(meta.browserLabel) || "Không rõ trình duyệt",
        deviceType,
        isInAppBrowser: Boolean(meta.isInAppBrowser),
        inAppName: asString(meta.inAppName),
        errorMessage: asString(row.error_message),
        note: asString(row.summary),
        rawMetadata: meta,
      });
    }

    // Merge historical shopping_sessions that don't duplicate an outbound audit_log within ±8s
    for (const sess of sessionRows) {
      const uid = asString(sess.user_id);
      const platform = asString(sess.platform) || "Shopee";
      const platformFamily = normalizePlatformFamily(platform);
      const createdAt = String(sess.created_at || "");
      const sessMs = Date.parse(createdAt);

      const isDuplicate =
        uid &&
        Number.isFinite(sessMs) &&
        auditClickFingerprints.some(
          (fp) =>
            fp.userId === uid.toLowerCase() &&
            fp.platformFamily === platformFamily &&
            Math.abs(fp.ms - sessMs) <= 8000
        );
      if (isDuplicate) continue;

      const env = inferEnvFromSessionNote(asString(sess.note));
      const isCopy = /copy link/i.test(String(sess.note || ""));

      rawEvents.push({
        id: `sess_${String(sess.id)}`,
        source: "shopping_session",
        createdAt,
        eventKind: "click",
        actionType: isCopy ? "copy_link" : "buy_click",
        actionLabel: isCopy ? "Copy Link hoàn tiền" : "Bấm Đặt / Mua ngay",
        platform,
        platformFamily,
        userId: uid,
        subId: asString(sess.sub_id),
        productName: asString(sess.product_name) || `Phiên mua ${platform}`,
        orderValue: asNumber(sess.order_value),
        cashbackAmount: asNumber(sess.cashback_amount),
        rawUrl: null,
        canonicalUrl: null,
        trackedLink: null,
        restaurantId: null,
        brandId: null,
        hasContract: null,
        ...env,
        note: asString(sess.note),
      });
    }

    // Sort newest first & collapse paired `/go` redirects + rapid duplicate bursts
    rawEvents.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const dedupedEvents = deduplicateTrackingEvents(rawEvents);

    // Collect clicks for sibling check (did a resolve lead to a click within 30m?)
    const allClicks = dedupedEvents
      .filter((e) => e.eventKind === "click")
      .map((e) => ({
        userId: e.userId?.toLowerCase() || null,
        platformFamily: e.platformFamily,
        ms: Date.parse(e.createdAt),
      }));

    // Resolve user emails/names in parallel
    const uniqueUserIds = Array.from(
      new Set(dedupedEvents.map((e) => e.userId).filter((u): u is string => Boolean(u)))
    ).slice(0, 60);
    const userInfoMap = new Map<string, { email: string | null; name: string | null }>();
    if (uniqueUserIds.length > 0 && db.auth?.admin) {
      await Promise.all(
        uniqueUserIds.map(async (uid) => {
          try {
            const { data } = await db.auth.admin.getUserById(uid);
            if (data?.user) {
              const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
              userInfoMap.set(uid.toLowerCase(), {
                email: data.user.email || null,
                name: asString(meta.full_name) || asString(meta.name),
              });
            }
          } catch {
            // ignore missing auth user
          }
        })
      );
    }

    const diagnosedAll: DiagnosedTrackingEvent[] = dedupedEvents.map((ev) => {
      const info = ev.userId ? userInfoMap.get(ev.userId.toLowerCase()) : undefined;
      const enriched: TrackingEventRecord = {
        ...ev,
        userEmail: ev.userEmail || info?.email || null,
        userName: info?.name || null,
      };

      const evMs = Date.parse(enriched.createdAt);
      const hasSiblingClick =
        enriched.eventKind === "resolve" &&
        Boolean(enriched.userId) &&
        Number.isFinite(evMs) &&
        allClicks.some(
          (c) =>
            c.userId === enriched.userId?.toLowerCase() &&
            c.platformFamily === enriched.platformFamily &&
            c.ms >= evMs - 10_000 &&
            c.ms <= evMs + 30 * 60 * 1000
        );

      return diagnoseTrackingEvent(enriched, candidateOrders, nowMs, hasSiblingClick);
    });

    // Base filters (platform, eventKind, query) — compute KPI summary before matchStatus filter
    const baseFiltered = diagnosedAll.filter((ev) => {
      if (platformFilter !== "all" && ev.platformFamily !== platformFilter) return false;
      if (eventKindFilter !== "all" && ev.eventKind !== eventKindFilter) return false;
      if (q) {
        const hay = [
          ev.userEmail,
          ev.userName,
          ev.userId,
          ev.subId,
          ev.platform,
          ev.productName,
          ev.restaurantId,
          ev.rawUrl,
          ev.canonicalUrl,
          ev.trackedLink,
          ev.browserLabel,
          ev.primaryVerdict,
          ev.matchedOrder?.orderId,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const clickEvents = baseFiltered.filter((e) => e.eventKind === "click");
    const summary = {
      totalEvents: baseFiltered.length,
      totalClicks: clickEvents.length,
      shopeeFoodClicks: clickEvents.filter(
        (e) => e.platformFamily === "ShopeeFood"
      ).length,
      matchedCount:
        eventKindFilter === "resolve"
          ? baseFiltered.filter((e) => e.matchStatus === "matched").length
          : clickEvents.filter((e) => e.matchStatus === "matched").length,
      pendingWindowCount: clickEvents.filter((e) => e.matchStatus === "pending_window").length,
      unmatchedClicksCount: clickEvents.filter((e) => e.matchStatus === "unmatched").length,
      inAppRiskCount: baseFiltered.filter((e) => e.isInAppBrowser).length,
      resolveOnlyCount: baseFiltered.filter((e) => e.matchStatus === "resolve_only").length,
    };

    const finalEvents = baseFiltered
      .filter((ev) => {
        if (matchStatusFilter === "all") return true;
        if (matchStatusFilter === "in_app_risk") return ev.isInAppBrowser;
        return ev.matchStatus === matchStatusFilter;
      })
      .slice(0, limit);

    return NextResponse.json({
      success: true,
      events: finalEvents,
      summary,
      days,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
