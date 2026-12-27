import { parseUserIdFromSubId } from "./affiliate";

export type BrowserEnv =
  | "zalo"
  | "messenger"
  | "facebook"
  | "tiktok"
  | "instagram"
  | "line"
  | "webview"
  | "ios_safari"
  | "ios_chrome"
  | "ios_other"
  | "android_chrome"
  | "android_samsung"
  | "android_other"
  | "desktop"
  | "unknown";

export type DeviceType = "ios" | "android" | "desktop" | "unknown";

export interface ClientEnvironmentInfo {
  browserEnv: BrowserEnv;
  browserLabel: string;
  deviceType: DeviceType;
  isInAppBrowser: boolean;
  inAppName: string | null;
}

export type PlatformFamily = "ShopeeFood" | "Shopee" | "Lazada" | "TikTok Shop" | "Other";

export type TrackingActionType =
  | "resolve_link"
  | "buy_click"
  | "link_click"
  | "copy_link"
  | "go_redirect"
  | "resolve_failed";

export interface TrackingEventRecord {
  id: string;
  source: "audit_log" | "shopping_session";
  createdAt: string;
  eventKind: "click" | "resolve" | "error";
  actionType: TrackingActionType;
  actionLabel: string;
  platform: string;
  platformFamily: PlatformFamily;
  userId: string | null;
  userEmail?: string | null;
  userName?: string | null;
  subId: string | null;
  productName: string;
  orderValue: number;
  cashbackAmount: number;
  rawUrl: string | null;
  canonicalUrl: string | null;
  trackedLink: string | null;
  restaurantId: string | null;
  brandId: number | null;
  hasContract: boolean | null;
  browserEnv: BrowserEnv;
  browserLabel: string;
  deviceType: DeviceType;
  isInAppBrowser: boolean;
  inAppName: string | null;
  errorMessage?: string | null;
  note?: string | null;
  rawMetadata?: Record<string, unknown>;
  repeatCount?: number;
}

export interface CandidateOrderRow {
  order_id: string;
  platform: string | null;
  user_id: string | null;
  sub_id: string | null;
  product_name: string | null;
  order_value: number | null;
  commission_amount: number | null;
  cashback_amount: number | null;
  status: string | null;
  ordered_at: string | null;
  note: string | null;
}

export interface MatchedOrderSummary {
  orderId: string;
  platform: string;
  productName: string;
  orderValue: number;
  commissionAmount: number;
  cashbackAmount: number;
  status: string;
  orderedAt: string;
  note: string | null;
  deltaMinutes: number;
}

export type DiagnosticSeverity = "ok" | "info" | "warn" | "error";

export interface TrackingDiagnosticBadge {
  code:
    | "order_matched"
    | "in_app_browser"
    | "food_desktop"
    | "anonymous_sub_id"
    | "food_no_contract_flag"
    | "food_no_restaurant_id"
    | "within_reporting_window"
    | "no_order_after_window"
    | "resolve_failed"
    | "resolve_only_no_click";
  severity: DiagnosticSeverity;
  label: string;
  detail: string;
}

export interface DiagnosedTrackingEvent extends TrackingEventRecord {
  matchStatus: "matched" | "pending_window" | "unmatched" | "resolve_only" | "failed";
  matchedOrder: MatchedOrderSummary | null;
  diagnostics: TrackingDiagnosticBadge[];
  primaryVerdict: string;
}

export function normalizePlatformFamily(platform?: string | null): PlatformFamily {
  const lower = String(platform || "").trim().toLowerCase();
  if (!lower) return "Other";
  if (lower.includes("food") || lower.includes("nowfood")) return "ShopeeFood";
  if (lower.includes("shopee")) return "Shopee";
  if (lower.includes("lazada")) return "Lazada";
  if (lower.includes("tiktok")) return "TikTok Shop";
  return "Other";
}

/**
 * Classifies User-Agent into device type, browser family, and in-app WebView risk.
 * Zalo / Facebook / Messenger / TikTok in-app WebViews frequently intercept iOS Universal Links
 * and Android App Links, preventing the standalone ShopeeFood / Shopee app from opening.
 */
export function parseClientEnvironment(userAgent?: string | null): ClientEnvironmentInfo {
  const ua = String(userAgent || "").trim();
  if (!ua) {
    return {
      browserEnv: "unknown",
      browserLabel: "Không rõ trình duyệt",
      deviceType: "unknown",
      isInAppBrowser: false,
      inAppName: null,
    };
  }

  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isAndroid = /android/i.test(ua);
  const deviceType: DeviceType = isIos ? "ios" : isAndroid ? "android" : /windows|macintosh|linux|cros/i.test(ua) ? "desktop" : "unknown";
  const osSuffix = isIos ? " (iOS)" : isAndroid ? " (Android)" : "";

  if (/zalo/i.test(ua)) {
    return {
      browserEnv: "zalo",
      browserLabel: `Zalo WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "Zalo",
    };
  }

  if (/fb_iab.*messenger|fban\/messenger|messengerforios|orca-android/i.test(ua)) {
    return {
      browserEnv: "messenger",
      browserLabel: `Messenger WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "Messenger",
    };
  }

  if (/fban|fbav|fb_iab|fbios|fbsv/i.test(ua)) {
    return {
      browserEnv: "facebook",
      browserLabel: `Facebook WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "Facebook",
    };
  }

  if (/tiktok|bytedancewebview|musical_ly|trill_/i.test(ua)) {
    return {
      browserEnv: "tiktok",
      browserLabel: `TikTok WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "TikTok",
    };
  }

  if (/instagram/i.test(ua)) {
    return {
      browserEnv: "instagram",
      browserLabel: `Instagram WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "Instagram",
    };
  }

  if (/\bline\//i.test(ua)) {
    return {
      browserEnv: "line",
      browserLabel: `LINE WebView${osSuffix}`,
      deviceType,
      isInAppBrowser: true,
      inAppName: "LINE",
    };
  }

  if (isAndroid && /; wv\)/i.test(ua)) {
    return {
      browserEnv: "webview",
      browserLabel: "Android WebView",
      deviceType: "android",
      isInAppBrowser: true,
      inAppName: "Ứng dụng nhúng",
    };
  }

  if (isIos) {
    if (/crios/i.test(ua)) {
      return {
        browserEnv: "ios_chrome",
        browserLabel: "Chrome (iOS)",
        deviceType: "ios",
        isInAppBrowser: false,
        inAppName: null,
      };
    }
    if (/safari/i.test(ua) && !/fxios|edgios|opios/i.test(ua)) {
      return {
        browserEnv: "ios_safari",
        browserLabel: "Safari (iOS)",
        deviceType: "ios",
        isInAppBrowser: false,
        inAppName: null,
      };
    }
    return {
      browserEnv: "ios_other",
      browserLabel: "Trình duyệt iOS",
      deviceType: "ios",
      isInAppBrowser: false,
      inAppName: null,
    };
  }

  if (isAndroid) {
    if (/samsungbrowser/i.test(ua)) {
      return {
        browserEnv: "android_samsung",
        browserLabel: "Samsung Internet (Android)",
        deviceType: "android",
        isInAppBrowser: false,
        inAppName: null,
      };
    }
    if (/chrome/i.test(ua)) {
      return {
        browserEnv: "android_chrome",
        browserLabel: "Chrome (Android)",
        deviceType: "android",
        isInAppBrowser: false,
        inAppName: null,
      };
    }
    return {
      browserEnv: "android_other",
      browserLabel: "Trình duyệt Android",
      deviceType: "android",
      isInAppBrowser: false,
      inAppName: null,
    };
  }

  if (deviceType === "desktop") {
    const isMac = /macintosh/i.test(ua);
    const isWin = /windows/i.test(ua);
    const osLabel = isMac ? "macOS" : isWin ? "Windows" : "Desktop";
    return {
      browserEnv: "desktop",
      browserLabel: `Máy tính (${osLabel})`,
      deviceType: "desktop",
      isInAppBrowser: false,
      inAppName: null,
    };
  }

  return {
    browserEnv: "unknown",
    browserLabel: "Trình duyệt khác",
    deviceType: "unknown",
    isInAppBrowser: false,
    inAppName: null,
  };
}

export function isInAppBrowserUserAgent(userAgent?: string | null): {
  isInApp: boolean;
  appName: string | null;
} {
  const info = parseClientEnvironment(userAgent);
  return { isInApp: info.isInAppBrowser, appName: info.inAppName };
}

function resolveEffectiveUserId(userId?: string | null, subId?: string | null): string | null {
  const direct = String(userId || "").trim();
  if (direct && direct !== "guest" && direct !== "system" && direct !== "dealhoan") {
    return direct.toLowerCase();
  }
  const fromSub = parseUserIdFromSubId(subId);
  return fromSub ? fromSub.toLowerCase() : null;
}

function normalizeComparableUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    // Ignore `/go` wrapper URLs for product equality because signed tokens change per resolve
    if (path === "/go") return null;
    return `${host}${path}`.toLowerCase();
  } catch {
    return null;
  }
}

function isGenericRedirectProductName(name?: string | null): boolean {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return true;
  return (
    n.startsWith("chuyển tiếp") ||
    n.startsWith("link ") ||
    n.startsWith("phiên mua ") ||
    n === "sản phẩm mua qua dealhoàn"
  );
}

function normalizeComparableProductName(name?: string | null): string | null {
  if (isGenericRedirectProductName(name)) return null;
  const clean = String(name || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return clean ? clean.slice(0, 80) : null;
}

function getEventActorKey(ev: TrackingEventRecord): string | null {
  const uid = resolveEffectiveUserId(ev.userId, ev.subId);
  if (uid) return `u:${uid}`;
  const sub = String(ev.subId || "").trim().toLowerCase();
  if (sub && sub !== "dealhoan" && sub !== "calc") return `s:${sub}`;
  return null;
}

function eventRichnessScore(ev: TrackingEventRecord): number {
  let score = 0;
  if (ev.actionType === "buy_click" || ev.actionType === "link_click") score += 40;
  else if (ev.actionType === "copy_link") score += 30;
  else if (ev.actionType === "resolve_link") score += 20;
  else if (ev.actionType === "go_redirect") score += 5;

  if (ev.source === "audit_log") score += 10;
  if (!isGenericRedirectProductName(ev.productName)) score += 25;
  if (ev.orderValue > 0) score += 15;
  if (ev.cashbackAmount > 0) score += 15;
  if (ev.canonicalUrl || ev.rawUrl) score += 5;
  if (ev.trackedLink && !ev.trackedLink.includes("/go?")) score += 5;
  return score;
}

function mergeTrackingEvents(primary: TrackingEventRecord, secondary: TrackingEventRecord): TrackingEventRecord {
  const keepPrimary = eventRichnessScore(primary) >= eventRichnessScore(secondary);
  const rich = keepPrimary ? primary : secondary;
  const other = keepPrimary ? secondary : primary;

  const pMs = Date.parse(primary.createdAt) || 0;
  const sMs = Date.parse(secondary.createdAt) || 0;
  const latestCreatedAt = pMs >= sMs ? primary.createdAt : secondary.createdAt;

  // Prefer final resolved affiliate URL over intermediate `/go?t=...` wrapper when merging
  const richTrackedIsGo = Boolean(rich.trackedLink && rich.trackedLink.includes("/go?"));
  const otherTrackedIsAffiliate = Boolean(other.trackedLink && !other.trackedLink.includes("/go?"));
  const mergedTrackedLink =
    richTrackedIsGo && otherTrackedIsAffiliate
      ? other.trackedLink
      : rich.trackedLink || other.trackedLink;

  return {
    ...rich,
    createdAt: latestCreatedAt,
    productName: !isGenericRedirectProductName(rich.productName)
      ? rich.productName
      : other.productName,
    orderValue: rich.orderValue > 0 ? rich.orderValue : other.orderValue,
    cashbackAmount: rich.cashbackAmount > 0 ? rich.cashbackAmount : other.cashbackAmount,
    rawUrl: rich.rawUrl || other.rawUrl,
    canonicalUrl: rich.canonicalUrl || other.canonicalUrl,
    trackedLink: mergedTrackedLink,
    restaurantId: rich.restaurantId || other.restaurantId,
    brandId: rich.brandId ?? other.brandId,
    hasContract: rich.hasContract ?? other.hasContract,
    userEmail: rich.userEmail || other.userEmail,
    userName: rich.userName || other.userName,
  };
}

function eventsReferToSameProduct(a: TrackingEventRecord, b: TrackingEventRecord): boolean {
  const aName = normalizeComparableProductName(a.productName);
  const bName = normalizeComparableProductName(b.productName);
  if (aName && bName) {
    const namesMatch = aName === bName || aName.startsWith(bName) || bName.startsWith(aName);
    if (!namesMatch) return false;
    return true;
  }

  const aUrl = normalizeComparableUrl(a.canonicalUrl) || normalizeComparableUrl(a.rawUrl);
  const bUrl = normalizeComparableUrl(b.canonicalUrl) || normalizeComparableUrl(b.rawUrl);
  if (aUrl && bUrl && aUrl === bUrl) return true;

  return false;
}

const GO_REDIRECT_PAIR_WINDOW_MS = 15_000;
const RAPID_BURST_DEDUPE_WINDOW_MS = 120_000;

/**
 * Cleans up duplicate tracking rows produced by:
 * 1) Paired homepage click (`outbound_buy_click` / `outbound_link_click`) + server `/go` redirect (`go_redirect`)
 *    within ±15s for the same user & platform — merged into 1 click without incrementing repeatCount.
 * 2) Rapid repeated clicks or link resolves on the exact same product within 2 minutes — collapsed into
 *    1 clean row with `repeatCount` reflecting how many times the user repeated the action.
 */
export function deduplicateTrackingEvents(events: TrackingEventRecord[]): TrackingEventRecord[] {
  if (events.length <= 1) {
    return events.map((e) => ({ ...e, repeatCount: e.repeatCount ?? 1 }));
  }

  // Sort newest first so merging always retains the latest event in each cluster
  const sorted = [...events].sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );

  // Pass 1: Drop redundant `go_redirect` rows that pair with an explicit `buy_click`/`link_click` within ±15s
  const pairedGoIds = new Set<string>();
  const mergedByClickId = new Map<string, TrackingEventRecord>();

  const explicitClicks = sorted.filter(
    (e) => e.actionType === "buy_click" || e.actionType === "link_click"
  );

  for (const goEv of sorted) {
    if (goEv.actionType !== "go_redirect") continue;
    const goActor = getEventActorKey(goEv);
    const goMs = Date.parse(goEv.createdAt);
    if (!goActor || !Number.isFinite(goMs)) continue;

    let bestClick: TrackingEventRecord | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const clickEv of explicitClicks) {
      if (clickEv.platformFamily !== goEv.platformFamily) continue;
      if (getEventActorKey(clickEv) !== goActor) continue;
      const clickMs = Date.parse(clickEv.createdAt);
      if (!Number.isFinite(clickMs)) continue;
      const delta = Math.abs(goMs - clickMs);
      if (delta > GO_REDIRECT_PAIR_WINDOW_MS) continue;
      // When both carry specific product names, verify they match (otherwise generic "Chuyển tiếp ..." pairs directly)
      const bothSpecific =
        !isGenericRedirectProductName(goEv.productName) &&
        !isGenericRedirectProductName(clickEv.productName);
      if (bothSpecific && !eventsReferToSameProduct(goEv, clickEv)) continue;

      if (delta < bestDelta) {
        bestDelta = delta;
        bestClick = clickEv;
      }
    }

    if (bestClick) {
      pairedGoIds.add(goEv.id);
      const current = mergedByClickId.get(bestClick.id) || bestClick;
      mergedByClickId.set(bestClick.id, mergeTrackingEvents(current, goEv));
    }
  }

  const afterPass1: TrackingEventRecord[] = [];
  for (const ev of sorted) {
    if (pairedGoIds.has(ev.id)) continue;
    afterPass1.push(mergedByClickId.get(ev.id) || ev);
  }

  // Pass 2: Collapse rapid repeat bursts (same user + eventKind + platform + same product within 2 minutes)
  const collapsed: Array<{ event: TrackingEventRecord; oldestMs: number; count: number }> = [];

  for (const ev of afterPass1) {
    const actor = getEventActorKey(ev);
    const evMs = Date.parse(ev.createdAt);
    if (!actor || !Number.isFinite(evMs) || ev.eventKind === "error") {
      collapsed.push({ event: ev, oldestMs: evMs || 0, count: ev.repeatCount ?? 1 });
      continue;
    }

    const matchCluster = collapsed.find((cluster) => {
      const rep = cluster.event;
      if (rep.eventKind !== ev.eventKind) return false;
      if (rep.platformFamily !== ev.platformFamily) return false;
      if (getEventActorKey(rep) !== actor) return false;
      // Only collapse copy_link with copy_link; buy_click/link_click/go_redirect can collapse together
      if (
        (rep.actionType === "copy_link") !== (ev.actionType === "copy_link")
      ) {
        return false;
      }
      if (Math.abs(cluster.oldestMs - evMs) > RAPID_BURST_DEDUPE_WINDOW_MS) return false;
      if (eventsReferToSameProduct(rep, ev)) return true;
      // Generic redirect within 15s of same user/platform click
      if (
        ev.eventKind === "click" &&
        (isGenericRedirectProductName(rep.productName) ||
          isGenericRedirectProductName(ev.productName)) &&
        Math.abs(cluster.oldestMs - evMs) <= GO_REDIRECT_PAIR_WINDOW_MS
      ) {
        return true;
      }
      return false;
    });

    if (matchCluster) {
      matchCluster.event = mergeTrackingEvents(matchCluster.event, ev);
      matchCluster.oldestMs = Math.min(matchCluster.oldestMs, evMs);
      matchCluster.count += ev.repeatCount ?? 1;
    } else {
      collapsed.push({ event: ev, oldestMs: evMs, count: ev.repeatCount ?? 1 });
    }
  }

  return collapsed.map((c) => ({
    ...c.event,
    repeatCount: c.count,
  }));
}

const MATCH_GRACE_BEFORE_MS = 5 * 60 * 1000; // 5 phút chống lệch đồng hồ
const MATCH_WINDOW_AFTER_MS = 72 * 60 * 60 * 1000; // 72 giờ hậu kiểm đơn sàn

/**
 * Matches a tracking event against real synced `cashback_orders` rows and produces
 * automated root-cause diagnostics explaining why an order has or hasn't appeared yet.
 */
export function diagnoseTrackingEvent(
  event: TrackingEventRecord,
  candidateOrders: CandidateOrderRow[],
  nowMs: number = Date.now(),
  hasSiblingClick = false
): DiagnosedTrackingEvent {
  const diagnostics: TrackingDiagnosticBadge[] = [];
  const eventMs = Date.parse(event.createdAt);
  const effectiveUserId = resolveEffectiveUserId(event.userId, event.subId);

  let matchedOrder: MatchedOrderSummary | null = null;
  if (Number.isFinite(eventMs) && effectiveUserId) {
    let bestScore = Number.POSITIVE_INFINITY;
    for (const order of candidateOrders) {
      const orderFamily = normalizePlatformFamily(order.platform);
      const isLegacyMisclassifiedFood =
        event.platformFamily === "ShopeeFood" &&
        orderFamily === "Shopee" &&
        (/^\d{7,15}$/.test(String(order.order_id || "").trim()) ||
          /shopeefood/i.test(String(order.note || "")));
      if (orderFamily !== event.platformFamily && !isLegacyMisclassifiedFood) continue;
      const orderUid = resolveEffectiveUserId(order.user_id, order.sub_id);
      if (!orderUid || orderUid !== effectiveUserId) continue;

      const orderMs = order.ordered_at ? Date.parse(order.ordered_at) : NaN;
      if (!Number.isFinite(orderMs)) continue;

      const deltaMs = orderMs - eventMs;
      if (deltaMs < -MATCH_GRACE_BEFORE_MS || deltaMs > MATCH_WINDOW_AFTER_MS) continue;

      // Prefer exact platform match over legacy misclassified fallback, then closest subsequent order
      const platformPenalty = isLegacyMisclassifiedFood ? 1_000_000_000 : 0;
      const score = platformPenalty + (deltaMs >= 0 ? deltaMs : Math.abs(deltaMs) + 60_000);
      if (score < bestScore) {
        bestScore = score;
        matchedOrder = {
          orderId: String(order.order_id || ""),
          platform: String(order.platform || event.platform),
          productName: String(order.product_name || ""),
          orderValue: Math.max(0, Math.round(Number(order.order_value) || 0)),
          commissionAmount: Math.max(0, Math.round(Number(order.commission_amount) || 0)),
          cashbackAmount: Math.max(0, Math.round(Number(order.cashback_amount) || 0)),
          status: String(order.status || "pending"),
          orderedAt: order.ordered_at || "",
          note: order.note || null,
          deltaMinutes: Math.round(deltaMs / 60_000),
        };
      }
    }
  }

  if (event.eventKind === "error" || event.actionType === "resolve_failed") {
    diagnostics.push({
      code: "resolve_failed",
      severity: "error",
      label: "Lỗi khi kiểm tra link",
      detail: event.errorMessage || "Không lấy được hoa hồng hoặc giải mã link từ sàn.",
    });
    return {
      ...event,
      matchStatus: "failed",
      matchedOrder: null,
      diagnostics,
      primaryVerdict: event.errorMessage || "Lỗi khi kiểm tra link hoàn tiền.",
    };
  }

  // Flag environment & link risks regardless of whether matched (useful for audit)
  if (event.isInAppBrowser) {
    diagnostics.push({
      code: "in_app_browser",
      severity: matchedOrder ? "info" : "error",
      label: `Mở trong ${event.inAppName || "WebView"}`,
      detail:
        event.platformFamily === "ShopeeFood"
          ? `Trình duyệt nhúng ${event.inAppName || "in-app"} thường chặn Universal Link mở app ShopeeFood riêng → rất dễ rơi đơn 0đ. Khách cần mở bằng Safari/Chrome.`
          : `Trình duyệt nhúng ${event.inAppName || "in-app"} hay chặn mở app sàn và làm mất cookie tracking. Khách nên mở bằng Safari/Chrome.`,
    });
  }

  if (event.platformFamily === "ShopeeFood" && event.deviceType === "desktop") {
    diagnostics.push({
      code: "food_desktop",
      severity: matchedOrder ? "info" : "warn",
      label: "Mở trên máy tính",
      detail:
        "ShopeeFood Affiliate chỉ ghi nhận ổn định khi đặt trong app ShopeeFood trên điện thoại.",
    });
  }

  const normalizedSub = String(event.subId || "").trim().toLowerCase();
  if (!effectiveUserId || !normalizedSub || normalizedSub === "dealhoan" || normalizedSub === "calc") {
    diagnostics.push({
      code: "anonymous_sub_id",
      severity: "warn",
      label: "Chưa gắn tài khoản (Guest)",
      detail:
        "Link được tạo khi khách chưa đăng nhập nên sub_id là chung (dealhoan/calc), không tự khớp vào ví khách nếu phát sinh đơn.",
    });
  }

  if (event.platformFamily === "ShopeeFood" && event.hasContract === false) {
    diagnostics.push({
      code: "food_no_contract_flag",
      severity: matchedOrder ? "info" : "warn",
      label: "Quán chưa rõ hợp đồng Aff",
      detail:
        "Hồ sơ quán trả về has_contract = false — khả năng cao quán không tham gia ShopeeFood Affiliate (sàn ghi nhận 0đ dù click hợp lệ).",
    });
  }

  if (event.platformFamily === "ShopeeFood" && !event.restaurantId) {
    diagnostics.push({
      code: "food_no_restaurant_id",
      severity: matchedOrder ? "info" : "warn",
      label: "Thiếu mã quán (restaurantId)",
      detail: "Link không trích xuất được restaurantId dạng số để kiểm tra hồ sơ quán.",
    });
  }

  if (matchedOrder) {
    const statusLabel =
      matchedOrder.status === "completed"
        ? "đã duyệt"
        : matchedOrder.status === "rejected"
          ? "bị hủy/từ chối"
          : "chờ duyệt";
    diagnostics.unshift({
      code: "order_matched",
      severity: matchedOrder.status === "rejected" ? "warn" : "ok",
      label: `Đã khớp đơn (${statusLabel})`,
      detail: `Khớp đơn ${matchedOrder.orderId} · Hoàn ${matchedOrder.cashbackAmount.toLocaleString("vi-VN")}đ · sau ${Math.max(0, matchedOrder.deltaMinutes)} phút.`,
    });
    return {
      ...event,
      matchStatus: "matched",
      matchedOrder,
      diagnostics,
      primaryVerdict: `Đã ghi nhận đơn ${matchedOrder.orderId} (${statusLabel}).`,
    };
  }

  if (event.eventKind === "resolve" && !hasSiblingClick) {
    diagnostics.push({
      code: "resolve_only_no_click",
      severity: "info",
      label: "Chỉ dán link · chưa bấm đặt",
      detail: "Khách mới kiểm tra tiền hoàn trên web, chưa bấm nút Mua ngay / Đặt món ngay hoặc Copy link.",
    });
    return {
      ...event,
      matchStatus: "resolve_only",
      matchedOrder: null,
      diagnostics,
      primaryVerdict: "Khách mới kiểm tra link, chưa bấm nút đặt hàng.",
    };
  }

  const ageMs = Number.isFinite(eventMs) ? Math.max(0, nowMs - eventMs) : Number.POSITIVE_INFINITY;
  const reportingWindowMs =
    event.platformFamily === "ShopeeFood" ? 48 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

  if (ageMs < reportingWindowMs) {
    const windowLabel = event.platformFamily === "ShopeeFood" ? "24–48 giờ" : "24 giờ";
    diagnostics.push({
      code: "within_reporting_window",
      severity: "info",
      label: `Đang trong khung chờ (${windowLabel})`,
      detail:
        event.platformFamily === "ShopeeFood"
          ? "ShopeeFood Affiliate cập nhật đơn theo chu kỳ T+1 (24–48 giờ sau khi giao thành công). Hãy kiểm tra lại sau khi qua ngày."
          : "Sàn đang trong khung thời gian đối soát và đẩy báo cáo đơn hàng.",
    });

    const riskWarning = diagnostics.find((d) => d.severity === "error" || d.severity === "warn");
    return {
      ...event,
      matchStatus: "pending_window",
      matchedOrder: null,
      diagnostics,
      primaryVerdict: riskWarning
        ? `${riskWarning.label} · ${riskWarning.detail}`
        : `Chưa thấy đơn · đang trong khung đối soát ${windowLabel}.`,
    };
  }

  diagnostics.push({
    code: "no_order_after_window",
    severity: "warn",
    label: "Chưa thấy đơn khớp từ sàn",
    detail:
      event.platformFamily === "ShopeeFood"
        ? "Đã qua 48h chưa có đơn khớp. Nguyên nhân thường gặp: quán không tham gia ShopeeFood Affiliate, khách đặt trong app Shopee thay vì app ShopeeFood riêng, khách đặt lặp quán trong 7 ngày, tự đặt trên tài khoản Affiliate, hoặc khách chưa hoàn tất đơn."
        : "Đã qua 24h chưa có đơn khớp. Có thể khách chưa thanh toán, bị đè link Affiliate khác (Last-Click), dùng mã/luồng Live-Video không tính hoàn, hoặc tự đặt trên tài khoản Affiliate.",
  });

  const topRisk =
    diagnostics.find((d) => d.severity === "error") ||
    diagnostics.find((d) => d.code !== "no_order_after_window" && d.severity === "warn") ||
    diagnostics.find((d) => d.code === "no_order_after_window");

  return {
    ...event,
    matchStatus: "unmatched",
    matchedOrder: null,
    diagnostics,
    primaryVerdict: topRisk ? `${topRisk.label}: ${topRisk.detail}` : "Chưa thấy đơn khớp từ sàn.",
  };
}
