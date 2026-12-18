import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, handleApiError } from "@/lib/api/response";
import {
  buildShopeeFoodAffiliateUrl,
  cleanShopeeUrl,
  isShopeeUrl,
  isShopeeFoodUrl,
  unshortenShopeeFoodUrl,
  isTrackableShopeeFoodUrl,
  extractShopeeFoodRestaurantId,
  isLazadaUrl,
  cleanLazadaUrl,
  isTikTokUrl,
  cleanTikTokUrl,
  generateAccessTradeTikTokLink,
  formatSubIdForUser,
  DEFAULT_SHOPEE_AFFILIATE_ID,
} from "@/lib/deals/affiliate";
import { generateLazadaAffiliateLink } from "@/lib/deals/lazada-affiliate";
import { lookupAddLiveTagShopeeFoodStore } from "@/lib/deals/providers/addlivetag";
import {
  generateRioHubTikTokLink,
  isRioHubConfigured,
  TIKTOK_SHOP_NOT_SUPPORTED_MESSAGE,
} from "@/lib/deals/riohub-affiliate";
import { getAccessTradeToken } from "@/lib/deals/shopee-sync-config";
import { buildSignedGoUrl } from "@/lib/security/go-token";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await parseJsonBody<Record<string, unknown>>(request)) || {};
    const rawUrl = body.url ? String(body.url).trim() : "";
    const productName = typeof body.title === "string" ? body.title.trim() : undefined;
    const auth = await createSupabaseServerClient();
    const session = auth ? await auth.auth.getUser() : null;
    const subId = formatSubIdForUser(session?.data.user?.id);

    if (!rawUrl) {
      return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
    }

    const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
    const proto = request.headers.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https");
    const origin = host ? `${proto}://${host}` : request.nextUrl.origin || "https://dealhoan.com";

    // 1. SHOPEEFOOD (giữ Universal Link shopeefood.vn trực tiếp để mở đúng App ShopeeFood)
    if (isShopeeFoodUrl(rawUrl)) {
      const expanded = await unshortenShopeeFoodUrl(rawUrl).catch(() => rawUrl);
      const restaurantId = extractShopeeFoodRestaurantId(expanded);
      const foodStore = restaurantId
        ? await lookupAddLiveTagShopeeFoodStore(restaurantId, { timeoutMs: 1500 }).catch(() => null)
        : null;
      const cleanUrl = cleanShopeeUrl(expanded);
      const trackable = isTrackableShopeeFoodUrl(cleanUrl);
      const affiliateUrl = buildShopeeFoodAffiliateUrl(cleanUrl, {
        affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
        subId,
        brandId: foodStore?.brandId || undefined,
      });
      const customShortLink = buildSignedGoUrl(origin, {
        url: cleanUrl,
        subId,
        productName: foodStore?.name || productName,
      });

      return NextResponse.json({
        success: true,
        platform: "shopeefood",
        isShopeeFood: true,
        cleanUrl,
        affiliateUrl,
        shortUrl: customShortLink,
        trackedLink: affiliateUrl,
        hasCommission: trackable,
      });
    }

    // 2. SHOPEE (trả về /go?t=... đã ký HMAC phía server — giấu affiliate_id & tham số ghép link)
    if (isShopeeUrl(rawUrl)) {
      const cleanUrl = cleanShopeeUrl(rawUrl);
      const customShortLink = buildSignedGoUrl(origin, {
        url: cleanUrl,
        subId,
        productName,
      });

      return NextResponse.json({
        success: true,
        platform: "shopee",
        isShopee: true,
        cleanUrl,
        affiliateUrl: customShortLink,
        shortUrl: customShortLink,
        trackedLink: customShortLink,
        hasCommission: true,
      });
    }

    // 3. LAZADA (Direct Official Lazada Open Platform API — no AccessTrade)
    if (isLazadaUrl(rawUrl)) {
      const cleanUrl = cleanLazadaUrl(rawUrl);
      const lazadaRes = await generateLazadaAffiliateLink(cleanUrl, { subId });
      const customShortLink = buildSignedGoUrl(origin, {
        url: cleanUrl,
        subId,
        productName,
      });

      return NextResponse.json({
        success: true,
        platform: "lazada",
        isLazada: true,
        cleanUrl,
        affiliateUrl: lazadaRes.affiliateUrl,
        shortUrl: lazadaRes.success ? lazadaRes.affiliateUrl : customShortLink,
        trackedLink: lazadaRes.success ? lazadaRes.affiliateUrl : customShortLink,
        hasCommission: lazadaRes.success && lazadaRes.commissionRatePercent > 0,
        commissionRatePercent: lazadaRes.commissionRatePercent,
        message: lazadaRes.success
          ? "Đã gắn mã hoàn tiền Lazada Affiliate chính chủ"
          : (lazadaRes.error || "Không thể tạo link Lazada Affiliate cho sản phẩm này"),
      });
    }

    // 4. TIKTOK SHOP (Prioritize RioHub Official API, fallback to AccessTrade)
    if (isTikTokUrl(rawUrl)) {
      const cleanUrl = cleanTikTokUrl(rawUrl);
      const customShortLink = buildSignedGoUrl(origin, {
        url: cleanUrl,
        subId,
        productName,
      });

      if (isRioHubConfigured()) {
        const rioRes = await generateRioHubTikTokLink(cleanUrl, { subId });
        return NextResponse.json({
          success: true,
          platform: "tiktok",
          isTikTok: true,
          cleanUrl,
          affiliateUrl: rioRes.affiliateUrl,
          shortUrl: rioRes.success ? rioRes.affiliateUrl : customShortLink,
          trackedLink: rioRes.success ? rioRes.affiliateUrl : customShortLink,
          hasCommission: rioRes.success,
          message: rioRes.success
            ? "Đã gắn mã hoàn tiền TikTok Shop qua RioHub"
            : (rioRes.message || TIKTOK_SHOP_NOT_SUPPORTED_MESSAGE),
        });
      }

      const atToken = getAccessTradeToken();
      const atResult = await generateAccessTradeTikTokLink(cleanUrl, { subId, authToken: atToken });

      return NextResponse.json({
        success: true,
        platform: "tiktok",
        isTikTok: true,
        cleanUrl,
        affiliateUrl: atResult.affiliateUrl,
        shortUrl: atResult.shortUrl || customShortLink,
        trackedLink: atResult.affiliateUrl || customShortLink,
        hasCommission: atResult.success,
        message: atResult.success
          ? "Đã gắn mã hoàn tiền TikTok Shop qua AccessTrade"
          : (atResult.message || "Sản phẩm chưa mở hoa hồng affiliate"),
      });
    }

    // 5. OTHER PLATFORMS
    const customShortLink = buildSignedGoUrl(origin, {
      url: rawUrl,
      subId,
      productName,
    });

    return NextResponse.json({
      success: true,
      platform: "other",
      cleanUrl: rawUrl,
      affiliateUrl: rawUrl,
      shortUrl: customShortLink,
      trackedLink: customShortLink,
      hasCommission: false,
    });
  } catch (err: unknown) {
    return handleApiError(err, "Không thể chuyển đổi liên kết lúc này.");
  }
}
