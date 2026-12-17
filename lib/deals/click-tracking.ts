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
