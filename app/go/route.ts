import { after, NextRequest, NextResponse } from "next/server";
import {
  buildShopeeAffiliateUrl,
  buildShopeeFoodAffiliateUrl,
  isShopeeUrl,
  isShopeeFoodUrl,
  unshortenShopeeFoodUrl,
  extractShopeeFoodRestaurantId,
  formatSubIdForUser,
  parseUserIdFromSubId,
  DEFAULT_SHOPEE_AFFILIATE_ID,
  cleanShopeeUrl,
  isLazadaUrl,
  cleanLazadaUrl,
  isTikTokUrl,
  cleanTikTokUrl,
  generateAccessTradeTikTokLink,
} from "@/lib/deals/affiliate";
import { generateLazadaAffiliateLink } from "@/lib/deals/lazada-affiliate";
import { generateRioHubTikTokLink, isRioHubConfigured } from "@/lib/deals/riohub-affiliate";
import { lookupFastShopeeProduct } from "@/lib/deals/providers/fast-shopee";
import { lookupAddLiveTagShopeeFoodStore } from "@/lib/deals/providers/addlivetag";
import { getAccessTradeToken } from "@/lib/deals/shopee-sync-config";
import { logAuditEvent } from "@/lib/audit/logger";
import { parseClientEnvironment } from "@/lib/deals/click-tracking";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { verifyGoToken } from "@/lib/security/go-token";
import { extractClientIp } from "@/lib/security/guard";
import { recordSecurityEvent } from "@/lib/security/telemetry";

export const dynamic = "force-dynamic";

const RECENT_GO_AUDIT_WINDOW_MS = 5_000;
const recentGoAuditCache = new Map<string, number>();

function scheduleGoAudit(params: {
  platform: string;
  subId: string;
  rawUrl: string;
  trackedLink: string;
  productName?: string;
  restaurantId?: string | null;
  brandId?: number | null;
  hasContract?: boolean | null;
  userAgent: string;
}) {
  const now = Date.now();
  const dedupeKey = `${params.subId}|${params.platform}|${params.rawUrl}`;
  const lastLoggedAt = recentGoAuditCache.get(dedupeKey);
  if (lastLoggedAt && now - lastLoggedAt < RECENT_GO_AUDIT_WINDOW_MS) {
    return;
  }
  recentGoAuditCache.set(dedupeKey, now);
  if (recentGoAuditCache.size > 300) {
    for (const [k, ts] of recentGoAuditCache) {
      if (now - ts >= RECENT_GO_AUDIT_WINDOW_MS) recentGoAuditCache.delete(k);
    }
  }

  const clientEnv = parseClientEnvironment(params.userAgent);
  const parsedUid = parseUserIdFromSubId(params.subId);
  const input = {
    category: "link_resolve" as const,
    action: "go_redirect_click",
    level: clientEnv.isInAppBrowser ? ("warn" as const) : ("info" as const),
    status: "success" as const,
    actorType: parsedUid ? ("user" as const) : ("system" as const),
    actorId: parsedUid || "guest",
    targetType: "link",
    targetId: params.platform,
    summary: `Chuyển tiếp /go (${params.platform})${params.productName ? `: ${params.productName.slice(0, 100)}` : ""}`,
    metadata: {
      actionType: "go_redirect",
      platform: params.platform,
      productName: params.productName || `Chuyển tiếp ${params.platform}`,
      subId: params.subId,
      rawUrl: params.rawUrl,
      trackedLink: params.trackedLink,
      restaurantId: params.restaurantId ?? null,
      brandId: params.brandId ?? null,
      hasContract: params.hasContract ?? null,
      ...clientEnv,
    },
  };
  try {
    after(async () => {
      await logAuditEvent(input);
    });
  } catch {
    void logAuditEvent(input);
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function isAllowedRedirectUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    const allowed = [
      "shopee.vn",
      "shope.ee",
      "shp.ee",
      "tiktok.com",
      "tiktokv.com",
      "lazada.vn",
      "lzd.co",
      "shopeefood.vn",
      "now.vn",
      "accesstrade.vn",
    ];
    return allowed.some((d) => h === d || h.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function renderZaloRedirectHtml(targetUrl: string, platformLabel = "Shopee"): string {
  const cleanTarget = targetUrl.replace(/^https?:\/\//, "");
  const safeTargetHref = escapeHtml(targetUrl);
  const safePlatform = escapeHtml(platformLabel);
  const jsonTarget = JSON.stringify(targetUrl);
  const jsonCleanTarget = JSON.stringify(cleanTarget);

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Đang mở ${safePlatform} — DealHoàn</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #faf3ef; color: #17212f; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; text-align: center; }
    .card { background: white; border-radius: 20px; padding: 32px 24px; max-width: 420px; width: 100%; box-shadow: 0 10px 30px rgba(0,0,0,0.08); border: 1px solid #fed7aa; }
    .logo { font-size: 24px; font-weight: 800; color: #ee4c23; margin-bottom: 12px; }
    .notice { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 14px; margin: 16px 0; font-size: 13px; color: #9a3412; line-height: 1.5; text-align: left; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; background: #ee4c23; color: white; padding: 14px 24px; border-radius: 12px; font-weight: 700; font-size: 15px; text-decoration: none; width: 100%; box-sizing: border-box; margin-top: 8px; }
    .hint { font-size: 12px; color: #64748b; margin-top: 14px; line-height: 1.4; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">DealHoàn</div>
    <h2 style="font-size: 18px; margin: 0 0 8px 0; color: #0f172a;">Đang chuyển tiếp tới ${safePlatform}</h2>
    <div class="notice">
      <b>⚠️ Bạn đang mở qua Zalo:</b><br />
      Vui lòng bấm dấu <b>[ ··· ]</b> ở góc trên bên phải màn hình → chọn <b>"Mở bằng trình duyệt"</b> (Safari / Chrome) để ${safePlatform} tự động cộng tiền hoàn.
    </div>
    <a href="${safeTargetHref}" class="btn" id="openBtn">Bấm vào đây để mở ${safePlatform}</a>
    <p class="hint">Đang tự động chuyển tiếp trong giây lát...</p>
  </div>
  <script>
    var target = ${jsonTarget};
    var isAndroid = /android/i.test(navigator.userAgent);
    if (isAndroid) {
      try {
        window.location.href = "intent://" + ${jsonCleanTarget} + "#Intent;scheme=https;package=com.android.chrome;end";
      } catch(e) {}
    }
    setTimeout(function() {
      window.location.href = target;
    }, 1500);
  </script>
</body>
</html>`;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const signedToken = searchParams.get("t");
  const s = searchParams.get("s");
  let subId = searchParams.get("sub") || searchParams.get("sub_id") || "dealhoan";
  let targetUrl = searchParams.get("url") || searchParams.get("p");
  let tokenProductName: string | undefined;
  const userAgent = (request.headers.get("user-agent") || "").toLowerCase();
  const isZalo = /zalo/i.test(userAgent);

  // Ưu tiên token ký HMAC ngắn hạn phía server (/go?t=...)
  if (signedToken) {
    const payload = verifyGoToken(signedToken);
    if (!payload) {
      const ip = extractClientIp(request.headers);
      try {
        after(async () => {
          await recordSecurityEvent({
            action: "invalid_go_token",
            level: "warn",
            blocked: true,
            summary: "Token chuyển tiếp /go không hợp lệ hoặc đã hết hạn",
            ip,
            country: request.headers.get("x-vercel-ip-country"),
            city: request.headers.get("x-vercel-ip-city"),
            path: "/go",
            method: "GET",
            userAgent: request.headers.get("user-agent") || "",
            referer: request.headers.get("referer"),
            source: "proxy",
          });
        });
      } catch {}
      return NextResponse.redirect(new URL("/", request.url));
    }
    targetUrl = payload.u;
    tokenProductName = payload.n;
    if (payload.sub) {
      subId = payload.sub;
    }
  } else if (s) {
    // Support legacy short Shopee format: ?s=shopId.itemId or ?s=itemId
    if (s.includes(".")) {
      const [shopId, itemId] = s.split(".");
      targetUrl = `https://shopee.vn/product/${shopId}/${itemId}`;
    } else {
      targetUrl = `https://shopee.vn/product/0/${s}`;
    }
  }

  // Nếu link không gắn sẵn user sub_id (ví dụ link deal/mã chung), tự đọc user từ session HttpOnly cookie phía server
  if (!parseUserIdFromSubId(subId)) {
    try {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const { data } = await supabase.auth.getUser();
        if (data.user?.id) {
          subId = formatSubIdForUser(data.user.id);
        }
      }
    } catch {}
  }

  if (!targetUrl) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // 1. ShopeeFood: Unshorten, enrich real brandId if available, and build direct shopeefood.vn App ShopeeFood Universal Link
  if (isShopeeFoodUrl(targetUrl)) {
    const expanded = await unshortenShopeeFoodUrl(targetUrl).catch(() => targetUrl);
    const restaurantId = extractShopeeFoodRestaurantId(expanded);
    const foodStore = restaurantId
      ? await lookupAddLiveTagShopeeFoodStore(restaurantId, { timeoutMs: 1500 }).catch(() => null)
      : null;
    const affiliateUrl = buildShopeeFoodAffiliateUrl(expanded, {
      affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
      subId,
      brandId: foodStore?.brandId || undefined,
    });
    scheduleGoAudit({
      platform: "ShopeeFood",
      subId,
      rawUrl: targetUrl,
      trackedLink: affiliateUrl,
      productName: foodStore?.name || tokenProductName || undefined,
      restaurantId,
      brandId: foodStore?.brandId ?? null,
      hasContract: foodStore ? foodStore.hasContract : null,
      userAgent: request.headers.get("user-agent") || "",
    });
    if (isZalo) {
      return new NextResponse(renderZaloRedirectHtml(affiliateUrl, "ShopeeFood"), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      });
    }
    return NextResponse.redirect(affiliateUrl, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  // 2. Shopee: Convert to official Shopee Affiliate tracking link
  if (isShopeeUrl(targetUrl)) {
    let cleanTarget = cleanShopeeUrl(targetUrl);
    // If it's a shortlink (s.shopee.vn, vn.shp.ee) without explicit /product/ or -i.
    const isDirectProduct = cleanTarget.includes("/product/") || cleanTarget.includes("-i.");
    if (!isDirectProduct) {
      try {
        const resolved = await lookupFastShopeeProduct(cleanTarget);
        if (resolved?.productLink) {
          cleanTarget = resolved.productLink;
        }
      } catch {}
    }

    const affiliateUrl = buildShopeeAffiliateUrl(cleanTarget, {
      affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
      subId,
    });
    scheduleGoAudit({
      platform: "Shopee",
      subId,
      rawUrl: targetUrl,
      trackedLink: affiliateUrl,
      productName: tokenProductName,
      userAgent: request.headers.get("user-agent") || "",
    });
    if (isZalo) {
      return new NextResponse(renderZaloRedirectHtml(affiliateUrl), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      });
    }
    return NextResponse.redirect(affiliateUrl, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  // 2. Lazada: Convert directly via Official Lazada Open Platform Affiliate API
  if (isLazadaUrl(targetUrl)) {
    const cleanTarget = cleanLazadaUrl(targetUrl);
    const lazadaRes = await generateLazadaAffiliateLink(cleanTarget, { subId });
    const redirectUrl =
      lazadaRes.success && lazadaRes.affiliateUrl ? lazadaRes.affiliateUrl : cleanTarget;
    scheduleGoAudit({
      platform: "Lazada",
      subId,
      rawUrl: targetUrl,
      trackedLink: redirectUrl,
      productName: tokenProductName,
      userAgent: request.headers.get("user-agent") || "",
    });
    if (isZalo) {
      return new NextResponse(renderZaloRedirectHtml(redirectUrl, "Lazada"), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
        },
      });
    }
    return NextResponse.redirect(redirectUrl, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  // 3. TikTok Shop: Convert via RioHub Partner API (fallback AccessTrade)
  if (isTikTokUrl(targetUrl)) {
    const cleanTarget = cleanTikTokUrl(targetUrl);
    let redirectUrl = cleanTarget;
    if (isRioHubConfigured()) {
      const rioRes = await generateRioHubTikTokLink(cleanTarget, { subId });
      if (rioRes.success && rioRes.affiliateUrl) redirectUrl = rioRes.affiliateUrl;
    } else {
      const atToken = getAccessTradeToken();
      const atResult = await generateAccessTradeTikTokLink(cleanTarget, { subId, authToken: atToken });
      if (atResult.success && atResult.affiliateUrl) redirectUrl = atResult.affiliateUrl;
    }
    scheduleGoAudit({
      platform: "TikTok Shop",
      subId,
      rawUrl: targetUrl,
      trackedLink: redirectUrl,
      productName: tokenProductName,
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.redirect(redirectUrl, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  // 3. Bảo vệ Open Redirect: Chỉ chuyển hướng nếu URL thuộc danh sách sàn đối tác tin cậy
  if (isAllowedRedirectUrl(targetUrl)) {
    return NextResponse.redirect(targetUrl, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  // Nếu là domain lạ hoặc không an toàn, chuyển hướng an toàn về trang chủ
  return NextResponse.redirect(new URL("/", request.url));
}
