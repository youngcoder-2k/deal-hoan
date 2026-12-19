import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseJsonBody, handleApiError } from "@/lib/api/response";
import { after, NextRequest, NextResponse } from "next/server";
import {
  buildShopeeFoodAffiliateUrl,
  cleanShopeeUrl,
  isShopeeUrl,
  isShopeeFoodUrl,
  isTrackableShopeeFoodUrl,
  isLazadaUrl,
  isShopeeShortlinkUrl,
  isShopeeErrorOrGateUrl,
  resolveShopeeShortlink,
  isTikTokUrl,
  cleanTikTokUrl,
  generateAccessTradeTikTokLink,
  extractUrlFromText,
  extractShopeeFoodRestaurantId,
  formatSubIdForUser,
  DEFAULT_SHOPEE_AFFILIATE_ID,
} from "@/lib/deals/affiliate";
import { buildSignedGoUrl } from "@/lib/security/go-token";
import {
  extractResolveCacheKey,
  getCachedResolvedProduct,
  setCachedResolvedProduct,
  type CachedResolvedProductCore,
} from "@/lib/deals/resolve-cache";
import { resolveLazadaProduct } from "@/lib/deals/lazada-affiliate";
import {
  resolveRioHubTikTokProduct,
  TIKTOK_SHOP_NOT_SUPPORTED_MESSAGE,
} from "@/lib/deals/riohub-affiliate";
import type { Platform } from "@/lib/deals/types";
import { resolveProductLocally, type CalculatedProduct } from "@/lib/deals/resolve";
import { lookupAccessTradeProduct } from "@/lib/deals/providers/accesstrade";
import { lookupAddLiveTagShopeeFoodStore } from "@/lib/deals/providers/addlivetag";
import { lookupHoanNgayProduct, getShopeeCategoryRate } from "@/lib/deals/providers/hoanngay";
import { boostCashbackRate, getBoosterSettings } from "@/lib/deals/cashback-booster";
import { getAccessTradeToken } from "@/lib/deals/shopee-sync-config";
import { getVouchers } from "@/lib/deals/vouchers";
import { matchVouchersForProduct, type MatchedCoupon } from "@/lib/deals/matching";
import { logAuditEvent, type AuditLogInput } from "@/lib/audit/logger";
import { getUserReferralSharePercent } from "@/lib/referral/service";
import { parseClientEnvironment } from "@/lib/deals/click-tracking";

export const dynamic = "force-dynamic";

function resolveSiteBase(request: NextRequest): string {
  const requestHost =
    request.headers?.get("x-forwarded-host") || request.headers?.get("host");
  const proto =
    request.headers?.get("x-forwarded-proto") ||
    (requestHost?.includes("localhost") ? "http" : "https");
  return requestHost
    ? `${proto}://${requestHost}`
    : request.nextUrl?.origin || process.env.NEXT_PUBLIC_SITE_URL || "https://dealhoan.com";
}

function scheduleAudit(input: AuditLogInput): void {
  try {
    after(async () => {
      await logAuditEvent(input);
    });
  } catch {
    void logAuditEvent(input);
  }
}

function applyRefereeCommissionShare(
  cashback: number,
  rate: number,
  price: number,
  refSharePct: number
): { cashback: number; rate: number } {
  if (!Number.isFinite(refSharePct) || refSharePct <= 0) {
    return { cashback, rate };
  }
  const safePct = Math.min(50, refSharePct);
  const adjustedCashback =
    cashback > 0
      ? Math.max(0, cashback - Math.round((cashback * safePct) / 100))
      : 0;
  const adjustedRate =
    price > 0 && adjustedCashback > 0
      ? Math.max(0.1, Number(((adjustedCashback / price) * 100).toFixed(1)))
      : rate > 0
        ? Math.max(0.1, Number((rate * (1 - safePct / 100)).toFixed(1)))
        : 0;
  return { cashback: adjustedCashback, rate: adjustedRate };
}

function extractMeta(html: string, propertyOrName: string): string | null {
  const p = propertyOrName.replace(/:/g, "\\:");
  // Match property="..." content="..."
  const r1 = new RegExp(`<meta[^>]+property=["']${p}["'][^>]+content=["']([^"']+)["']`, "i");
  // Match content="..." property="..."
  const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${p}["']`, "i");
  // Match name="..." content="..."
  const r3 = new RegExp(`<meta[^>]+name=["']${p}["'][^>]+content=["']([^"']+)["']`, "i");
  // Match content="..." name="..."
  const r4 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${p}["']`, "i");

  const m = html.match(r1) || html.match(r2) || html.match(r3) || html.match(r4);
  return m ? m[1].trim() : null;
}

function extractShopeeBreadcrumbCategory(html: string): string | null {
  try {
    const allLd = [...html.matchAll(/<script data-rh="true" type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    for (const match of allLd) {
      if (match[1].includes("BreadcrumbList")) {
        const parsed = JSON.parse(match[1]);
        const items = parsed?.itemListElement;
        if (Array.isArray(items) && items.length >= 2) {
          const topCat = items[1]?.item?.name;
          if (topCat) return String(topCat).trim();
        }
      }
    }
  } catch {}
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await parseJsonBody<Record<string, unknown>>(request)) || {};
    const rawInput = body.url ? String(body.url).trim() : "";
    let rawUrl = extractUrlFromText(rawInput);
    if (rawUrl && !rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
      rawUrl = `https://${rawUrl}`;
    }
    let inputUrl: URL;
    try {
      inputUrl = new URL(rawUrl);
      if (!["https:", "http:"].includes(inputUrl.protocol)) throw new Error("invalid_protocol");
    } catch {
      return NextResponse.json({ error: "invalid_url", message: "Link chưa hợp lệ. Hãy sao chép liên kết sản phẩm rồi dán lại." }, { status: 400 });
    }
    const host = inputUrl.hostname.toLowerCase();
    const allowedDomains = [
      "shopee.vn",
      "shopeefood.vn",
      "shopeefood.com.vn",
      "now.vn",
      "shope.ee",
      "shp.ee",
      "lazada.vn",
      "lzd.co",
      "tiktok.com",
      "tiktokv.com",
    ];
    const allowedHost = allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
    if (!allowedHost) {
      return NextResponse.json({ error: "unsupported_platform", message: "Hãy dán link sản phẩm Shopee, ShopeeFood, Lazada hoặc TikTok Shop." }, { status: 400 });
    }
    if (inputUrl?.hostname === "sv.shopee.vn" && inputUrl.pathname.startsWith("/share-video/")) {
      return NextResponse.json({
        error: "video_link_not_product",
        message: "Link Shopee Video: mở giỏ hàng trong video → chọn sản phẩm → Chia sẻ → Sao chép link.",
      }, { status: 422 });
    }
    if (inputUrl?.hostname === "live.shopee.vn" || inputUrl?.pathname.startsWith("/live/")) {
      return NextResponse.json({
        error: "live_link_not_product",
        message: "Link Shopee Live: mở giỏ hàng trong livestream → chọn sản phẩm → Chia sẻ → Sao chép link.",
      }, { status: 422 });
    }
    const auth = await createSupabaseServerClient();
    const session = auth ? await auth.auth.getUser() : null;
    const currentUserId = session?.data.user?.id || null;
    const subId = formatSubIdForUser(currentUserId || undefined);
    const clientEnv = parseClientEnvironment(request.headers?.get?.("user-agent") || null);
    const refSharePctPromise = currentUserId
      ? getUserReferralSharePercent(currentUserId).catch(() => 0)
      : Promise.resolve(0);

    if (!rawUrl) {
      return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
    }

    const siteBase = resolveSiteBase(request);
    const rawCacheKey = extractResolveCacheKey(rawUrl);

    // Normalized product-ID lookup cache (20m TTL): protects Shopee/Lazada/TikTok upstream quotas from scrapers
    // while computing live booster, referral share, voucher matching, and per-user HMAC /go link fresh.
    const cachedCore = getCachedResolvedProduct([rawCacheKey]);
    if (cachedCore) {
      const [boosterSettings, refSharePct] = await Promise.all([
        getBoosterSettings(),
        refSharePctPromise,
      ]);

      let finalCashback = 0;
      let cashbackRate = 0;
      if (cachedCore.isShopeeFood) {
        const userShare = Math.max(
          0.5,
          Math.min(0.98, (boosterSettings.userCashbackPercent ?? 88.0) / 100)
        );
        cashbackRate = Number((9.0 * 0.89 * userShare).toFixed(1));
        finalCashback =
          cachedCore.price > 0 ? Math.round(cachedCore.price * (cashbackRate / 100)) : 0;
      } else if (cachedCore.platform === "Lazada" || cachedCore.platform === "TikTok Shop") {
        if ((cachedCore.rawCommission ?? 0) > 0 || (cachedCore.rawCashbackRate ?? 0) > 0) {
          const boosted = boostCashbackRate(
            cachedCore.rawCashbackRate ?? 0,
            cachedCore.price,
            (cachedCore.rawCommission ?? 0) > 0 ? cachedCore.rawCommission : undefined,
            boosterSettings
          );
          finalCashback = boosted.cashbackAmount;
          cashbackRate = boosted.finalRate;
        }
      } else if (
        cachedCore.hasRealCommission &&
        (cachedCore.rawCashbackRate ?? 0) === 0 &&
        (cachedCore.rawCommission ?? 0) === 0
      ) {
        finalCashback = 0;
        cashbackRate = 0;
      } else if ((cachedCore.rawCommission ?? 0) > 0 && cachedCore.price > 0) {
        const rawRate = Number(
          (((cachedCore.rawCommission as number) / cachedCore.price) * 100).toFixed(2)
        );
        const boosted = boostCashbackRate(
          rawRate,
          cachedCore.price,
          cachedCore.rawCommission,
          boosterSettings,
          cachedCore.cap
        );
        finalCashback = boosted.cashbackAmount;
        cashbackRate = boosted.finalRate;
      } else if ((cachedCore.rawCashbackRate ?? 0) > 0) {
        const boosted = boostCashbackRate(
          cachedCore.rawCashbackRate as number,
          cachedCore.price,
          cachedCore.rawCommission,
          boosterSettings,
          cachedCore.cap
        );
        finalCashback = boosted.cashbackAmount;
        cashbackRate = boosted.finalRate;
      }

      if (refSharePct > 0 && (finalCashback > 0 || cashbackRate > 0)) {
        const adjusted = applyRefereeCommissionShare(
          finalCashback,
          cashbackRate,
          cachedCore.price,
          refSharePct
        );
        finalCashback = adjusted.cashback;
        cashbackRate = adjusted.rate;
      }

      const discountPercent =
        cachedCore.originalPrice > cachedCore.price && cachedCore.price > 0
          ? Math.round(
              ((cachedCore.originalPrice - cachedCore.price) / cachedCore.originalPrice) * 100
            )
          : 0;

      const trackedLink = cachedCore.isShopeeFood
        ? buildShopeeFoodAffiliateUrl(cachedCore.canonicalUrl, {
            affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
            subId,
            brandId: cachedCore.brandId || undefined,
          })
        : buildSignedGoUrl(siteBase, {
            url: cachedCore.cleanShopeeLink || cachedCore.canonicalUrl,
            subId,
            productName: cachedCore.name,
          });

      let matchedVouchers: MatchedCoupon[] = [];
      let bestVoucherDiscount = 0;
      if (cachedCore.platform !== "TikTok Shop") {
        try {
          const allCoupons = await getVouchers();
          const matchResult = matchVouchersForProduct(
            cachedCore.price,
            cachedCore.platform,
            allCoupons
          );
          matchedVouchers = matchResult.matched;
          bestVoucherDiscount = matchResult.bestDiscount;
        } catch {}
      }

      const resolvedProduct: CalculatedProduct = {
        name: cachedCore.name,
        imageUrl: cachedCore.imageUrl,
        price: cachedCore.price,
        originalPrice: cachedCore.originalPrice,
        cashback: finalCashback,
        platform: cachedCore.platform,
        seller: cachedCore.seller,
        trackedLink,
        discountPercent,
        savingsPercent: cashbackRate,
        isVerifiedPrice: cachedCore.isVerifiedPrice,
        priceType: cachedCore.priceType,
        cap: cachedCore.cap,
        isExactCashback: cachedCore.isExactCashback,
        cashbackRate,
        matchedVouchers,
        bestVoucherDiscount,
        canonicalUrl: cachedCore.canonicalUrl,
        ...(cachedCore.isShopeeFood
          ? {
              restaurantId: cachedCore.restaurantId || undefined,
              brandId: cachedCore.brandId || undefined,
              hasContract: cachedCore.hasContract ?? null,
            }
          : {}),
      };

      scheduleAudit({
        category: "link_resolve",
        action: cachedCore.isShopeeFood ? "resolve_shopeefood_link" : "resolve_deal_link",
        level: clientEnv.isInAppBrowser ? "warn" : "info",
        status: "success",
        actorType: currentUserId ? "user" : "system",
        actorId: currentUserId || "guest",
        targetType: "link",
        targetId: cachedCore.platform,
        summary: `Kiểm tra link ${cachedCore.platform} (cache): ${cachedCore.name.slice(0, 120)}`,
        metadata: {
          platform: cachedCore.platform,
          productName: cachedCore.name,
          price: cachedCore.price,
          cashback: finalCashback,
          cashbackRate,
          subId,
          rawUrl,
          canonicalUrl: cachedCore.canonicalUrl,
          trackedLink,
          cached: true,
          ...clientEnv,
        },
      });

      return NextResponse.json({
        success: true,
        product: resolvedProduct,
        trackedLink,
      });
    }

    // Direct Official Lazada Open Platform Affiliate flow (no AccessTrade)
    if (isLazadaUrl(rawUrl)) {
      const [lazadaResult, boosterSettings, refSharePct] = await Promise.all([
        resolveLazadaProduct(rawUrl, { subId }),
        getBoosterSettings(),
        refSharePctPromise,
      ]);

      if (!lazadaResult.ok || !lazadaResult.product) {
        return NextResponse.json(
          {
            error: lazadaResult.errorCode || "product_unresolved",
            message:
              lazadaResult.message ||
              "Chưa tìm thấy sản phẩm từ link Lazada này. Hãy sao chép lại link sản phẩm trên Lazada rồi thử lại.",
          },
          { status: lazadaResult.errorCode === "lazada_not_configured" ? 503 : 422 }
        );
      }

      const lp = lazadaResult.product;
      let finalName = lp.name;
      let finalImage = lp.imageUrl;
      let finalPrice = lp.price;
      let isVerifiedPrice = lp.isVerifiedPrice;

      // Best-effort OG metadata fallback only when /marketing/product/feed lacks price or image
      if (!finalName || !finalImage || finalPrice <= 0) {
        try {
          const metaRes = await fetch(lp.canonicalUrl, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
              Accept: "text/html,application/xhtml+xml",
              "Accept-Language": "vi-VN,vi;q=0.9",
            },
            redirect: "follow",
            signal: AbortSignal.timeout(2200),
          });
          if (metaRes.ok) {
            const html = await metaRes.text();
            if (!finalImage) {
              const img = extractMeta(html, "og:image") || extractMeta(html, "twitter:image");
              if (img && img.startsWith("http")) finalImage = img;
            }
            if (!finalName) {
              const title =
                extractMeta(html, "og:title") ||
                html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
              if (title) {
                finalName = title
                  .replace(/&amp;/g, "&")
                  .replace(/\s*[|–-]\s*Lazada(\.vn)?.*$/i, "")
                  .trim();
              }
            }
            if (finalPrice <= 0) {
              const rawPriceStr =
                extractMeta(html, "product:price:amount") ||
                extractMeta(html, "og:price:amount");
              if (rawPriceStr) {
                const parsed = Number(rawPriceStr.replace(/[,.]/g, ""));
                if (Number.isFinite(parsed) && parsed > 1000) {
                  finalPrice = parsed;
                  isVerifiedPrice = true;
                }
              }
            }
          }
        } catch {}
      }

      if (!finalName) {
        finalName = "Sản phẩm Lazada";
      }

      const grossCommission =
        lp.grossCommission > 0
          ? lp.grossCommission
          : finalPrice > 0 && lp.commissionRatePercent > 0
            ? Math.round((finalPrice * lp.commissionRatePercent) / 100)
            : 0;

      let finalCashback = 0;
      let cashbackRate = 0;
      if (grossCommission > 0 || lp.commissionRatePercent > 0) {
        const boosted = boostCashbackRate(
          lp.commissionRatePercent,
          finalPrice,
          grossCommission > 0 ? grossCommission : undefined,
          boosterSettings
        );
        const adjusted = applyRefereeCommissionShare(
          boosted.cashbackAmount,
          boosted.finalRate,
          finalPrice,
          refSharePct
        );
        finalCashback = adjusted.cashback;
        cashbackRate = adjusted.rate;
      }

      let matchedVouchers: MatchedCoupon[] = [];
      let bestVoucherDiscount = 0;
      try {
        const allCoupons = await getVouchers();
        const matchResult = matchVouchersForProduct(finalPrice, "Lazada", allCoupons);
        matchedVouchers = matchResult.matched;
        bestVoucherDiscount = matchResult.bestDiscount;
      } catch (e) {
        console.error("[VoucherMatching] Lỗi so khớp mã giảm giá Lazada:", e);
      }

      const lazadaCore: CachedResolvedProductCore = {
        name: finalName,
        imageUrl: finalImage || "/brand/lazada-icon.png",
        price: finalPrice,
        originalPrice: finalPrice,
        rawCommission: grossCommission,
        rawCashbackRate: lp.commissionRatePercent,
        hasRealCommission: true,
        platform: "Lazada",
        seller: lp.seller || "Lazada",
        isVerifiedPrice,
        priceType: isVerifiedPrice ? "exact" : "estimated",
        isExactCashback: true,
        canonicalUrl: lp.canonicalUrl,
        isShopeeFood: false,
        isShopee: false,
        isTikTok: false,
      };
      setCachedResolvedProduct(
        [rawCacheKey, extractResolveCacheKey(lp.canonicalUrl)],
        lazadaCore
      );

      const resolvedProduct: CalculatedProduct = {
        name: finalName,
        imageUrl: finalImage || "/brand/lazada-icon.png",
        price: finalPrice,
        originalPrice: finalPrice,
        cashback: finalCashback,
        platform: "Lazada",
        seller: lp.seller || "Lazada",
        trackedLink: lp.affiliateUrl,
        discountPercent: 0,
        savingsPercent: cashbackRate,
        isVerifiedPrice,
        priceType: isVerifiedPrice ? "exact" : "estimated",
        isExactCashback: true,
        cashbackRate,
        matchedVouchers,
        bestVoucherDiscount,
        canonicalUrl: lp.canonicalUrl,
      };

      scheduleAudit({
        category: "link_resolve",
        action: "resolve_deal_link",
        level: clientEnv.isInAppBrowser ? "warn" : "info",
        status: "success",
        actorType: currentUserId ? "user" : "system",
        actorId: currentUserId || "guest",
        targetType: "link",
        targetId: "Lazada",
        summary: `Kiểm tra link Lazada: ${finalName.slice(0, 120)}`,
        metadata: {
          platform: "Lazada",
          productName: finalName,
          price: finalPrice,
          cashback: finalCashback,
          cashbackRate,
          subId,
          rawUrl,
          canonicalUrl: lp.canonicalUrl,
          trackedLink: lp.affiliateUrl,
          ...clientEnv,
        },
      });

      return NextResponse.json({
        success: true,
        product: resolvedProduct,
        trackedLink: lp.affiliateUrl,
      });
    }

    // Direct TikTok Shop Affiliate via RioHub Partner API (no AccessTrade)
    if (isTikTokUrl(rawUrl)) {
      const [rioResult, boosterSettings, refSharePct] = await Promise.all([
        resolveRioHubTikTokProduct(rawUrl, { subId }),
        getBoosterSettings(),
        refSharePctPromise,
      ]);

      if (!rioResult.ok || !rioResult.product) {
        return NextResponse.json(
          {
            error: rioResult.errorCode || "product_unresolved",
            message: rioResult.message || TIKTOK_SHOP_NOT_SUPPORTED_MESSAGE,
          },
          { status: rioResult.errorCode === "riohub_not_configured" ? 503 : 422 }
        );
      }

      const rp = rioResult.product;
      const finalPrice = rp.price;
      const finalOriginalPrice = rp.originalPrice > finalPrice ? rp.originalPrice : finalPrice;
      const grossCommission =
        rp.grossCommission > 0
          ? rp.grossCommission
          : finalPrice > 0 && rp.commissionRatePercent > 0
            ? Math.round((finalPrice * rp.commissionRatePercent) / 100)
            : 0;

      let finalCashback = 0;
      let cashbackRate = 0;
      if (grossCommission > 0 || rp.commissionRatePercent > 0) {
        const boosted = boostCashbackRate(
          rp.commissionRatePercent,
          finalPrice,
          grossCommission > 0 ? grossCommission : undefined,
          boosterSettings
        );
        const adjusted = applyRefereeCommissionShare(
          boosted.cashbackAmount,
          boosted.finalRate,
          finalPrice,
          refSharePct
        );
        finalCashback = adjusted.cashback;
        cashbackRate = adjusted.rate;
      }

      const discountPercent =
        finalOriginalPrice > finalPrice && finalPrice > 0
          ? Math.round(((finalOriginalPrice - finalPrice) / finalOriginalPrice) * 100)
          : 0;

      const tiktokCore: CachedResolvedProductCore = {
        name: rp.name || "Sản phẩm TikTok Shop",
        imageUrl: rp.imageUrl || "/brand/tiktok.svg",
        price: finalPrice,
        originalPrice: finalOriginalPrice,
        rawCommission: grossCommission,
        rawCashbackRate: rp.commissionRatePercent,
        hasRealCommission: true,
        platform: "TikTok Shop",
        seller: rp.seller || "TikTok Shop",
        isVerifiedPrice: rp.isVerifiedPrice,
        priceType: rp.isVerifiedPrice ? "exact" : "estimated",
        isExactCashback: true,
        canonicalUrl: rawUrl,
        isShopeeFood: false,
        isShopee: false,
        isTikTok: true,
      };
      setCachedResolvedProduct(
        [rawCacheKey, rp.productId ? `tiktok:${rp.productId}` : null],
        tiktokCore
      );

      const resolvedProduct: CalculatedProduct = {
        name: rp.name || "Sản phẩm TikTok Shop",
        imageUrl: rp.imageUrl || "/brand/tiktok.svg",
        price: finalPrice,
        originalPrice: finalOriginalPrice,
        cashback: finalCashback,
        platform: "TikTok Shop",
        seller: rp.seller || "TikTok Shop",
        trackedLink: rp.affiliateUrl,
        discountPercent,
        savingsPercent: cashbackRate,
        isVerifiedPrice: rp.isVerifiedPrice,
        priceType: rp.isVerifiedPrice ? "exact" : "estimated",
        isExactCashback: true,
        cashbackRate,
        matchedVouchers: [],
        bestVoucherDiscount: 0,
        canonicalUrl: rawUrl,
      };

      scheduleAudit({
        category: "link_resolve",
        action: "resolve_deal_link",
        level: clientEnv.isInAppBrowser ? "warn" : "info",
        status: "success",
        actorType: currentUserId ? "user" : "system",
        actorId: currentUserId || "guest",
        targetType: "link",
        targetId: "TikTok Shop",
        summary: `Kiểm tra link TikTok Shop: ${resolvedProduct.name.slice(0, 120)}`,
        metadata: {
          platform: "TikTok Shop",
          productName: resolvedProduct.name,
          price: finalPrice,
          cashback: finalCashback,
          cashbackRate,
          subId,
          rawUrl,
          canonicalUrl: rawUrl,
          trackedLink: rp.affiliateUrl,
          ...clientEnv,
        },
      });

      return NextResponse.json({
        success: true,
        product: resolvedProduct,
        trackedLink: rp.affiliateUrl,
      });
    }

    const isShopeeFood = isShopeeFoodUrl(rawUrl);
    const isShopee = isShopeeUrl(rawUrl) || isShopeeFood;

    if (!isShopee) {
      return NextResponse.json(
        {
          error: "unsupported_platform",
          message: "DealHoàn hiện hỗ trợ nhận hoàn tiền cho link Shopee, ShopeeFood, Lazada và TikTok Shop.",
        },
        { status: 400 }
      );
    }

    const isTikTok = isTikTokUrl(rawUrl);

    let canonicalUrl = rawUrl;
    if (isShopeeFood || isShopeeShortlinkUrl(rawUrl)) {
      const unshortened = await resolveShopeeShortlink(rawUrl).catch(() => null);
      if (unshortened && unshortened !== rawUrl && !isShopeeErrorOrGateUrl(unshortened)) {
        canonicalUrl = unshortened;
      }
    }
    const isFoodResolved = isShopeeFood || isShopeeFoodUrl(canonicalUrl);
    let ogTitle: string | null = null;
    let ogImage: string | null = null;
    let extractedPrice: number | null = null;
    let showDiscount: number | null = null;

    // 1. Resolve Shopee and TikTok share/direct links through the same HoanNgay provider.
    const hoanNgayDirectPromise = (!isFoodResolved && (isShopee || isTikTok))
      ? lookupHoanNgayProduct(canonicalUrl).catch(() => null)
      : Promise.resolve(null);

    // 1b. For ShopeeFood, concurrently look up real restaurant profile (brand_id, name, logo)
    const initialFoodRestaurantId = isFoodResolved ? extractShopeeFoodRestaurantId(canonicalUrl) : null;
    const foodStoreDirectPromise = initialFoodRestaurantId
      ? lookupAddLiveTagShopeeFoodStore(initialFoodRestaurantId).catch(() => null)
      : Promise.resolve(null);

    // 2. Concurrently expand shortlink or fetch OpenGraph metadata with quick 2500ms timeout
    //    Note: `shopeefood.vn/u/<code>` serves real restaurant og:title & og:image ONLY with a mobile UA,
    //    whereas expanded `shopeefood.vn/now-food/shop/<id>` is an empty CSR SPA shell.
    const shouldFetchFoodShortlinkMeta = isFoodResolved && isShopeeShortlinkUrl(rawUrl);
    const metadataTargetUrl = shouldFetchFoodShortlinkMeta ? rawUrl : canonicalUrl;
    const metadataPromise = (async () => {
      try {
        const fetchHeaders: HeadersInit = shouldFetchFoodShortlinkMeta
          ? {
              "User-Agent":
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
              Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
            }
          : isFoodResolved
            ? {
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
              }
            : isShopee
              ? {
                  "User-Agent":
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
                  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
                }
              : {
                  "User-Agent":
                    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
                  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
                  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
                };

        const res = await fetch(metadataTargetUrl, {
          headers: fetchHeaders,
          redirect: "follow",
          signal: AbortSignal.timeout(2500),
        });

        if (res.ok) {
          const finalFetchedUrl = res.url || metadataTargetUrl;
          const html = await res.text();
          return { finalFetchedUrl, html };
        }
      } catch {}
      return null;
    })();

    // Await concurrent tasks in parallel
    const [hoanNgayDirect, metaResult, foodStoreDirect] = await Promise.all([
      hoanNgayDirectPromise,
      metadataPromise,
      foodStoreDirectPromise,
    ]);

    if (metaResult) {
      const alreadyTrackableFood = isFoodResolved && isTrackableShopeeFoodUrl(canonicalUrl);
      if (
        metaResult.finalFetchedUrl &&
        !isShopeeErrorOrGateUrl(metaResult.finalFetchedUrl) &&
        !isShopeeShortlinkUrl(metaResult.finalFetchedUrl) &&
        (!isFoodResolved ||
          (isShopeeFoodUrl(metaResult.finalFetchedUrl) &&
            (!alreadyTrackableFood || isTrackableShopeeFoodUrl(metaResult.finalFetchedUrl))))
      ) {
        canonicalUrl = metaResult.finalFetchedUrl;
      }
      const html = metaResult.html;

      // Extract destination URL if shortlink contains CONFIG.httpUrl or CONFIG.deepLinkUrl
      let unpackedUrl = "";
      const configMatch = html.match(/CONFIG\s*=\s*(\{[\s\S]*?\});/);
      if (configMatch) {
        const httpMatch = configMatch[1].match(/httpUrl:\s*"([^"]+)"/);
        if (httpMatch?.[1]) {
          try {
            const candidate = httpMatch[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
            if (!candidate.includes("apps.apple.com") && !candidate.includes("play.google.com")) {
              unpackedUrl = candidate;
            }
          } catch {}
        }
        if (!unpackedUrl) {
          const deepMatch = configMatch[1].match(/deepLinkUrl:\s*"([^"]+)"/);
          if (deepMatch?.[1]) {
            const deepRaw = deepMatch[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
            const nestedMatch = deepRaw.match(/[?&](?:url|navigate_url|origin_link)=([^"&'\s]+)/i);
            if (nestedMatch?.[1]) {
              try {
                const decoded = decodeURIComponent(nestedMatch[1]);
                if (decoded.startsWith("http") && !isShopeeShortlinkUrl(decoded)) {
                  unpackedUrl = decoded;
                }
              } catch {}
            }
          }
        }
      }
      if (!unpackedUrl) {
        const foodEmbeds = html.matchAll(
          /https?:\\?\/\\?\/(?:(?:www\.)?shopeefood\.vn|shopeefood\.shopee\.vn|(?:www\.)?shopee\.vn\\?\/(?:universal-link\\?\/)?now-food)[^"'\\\s<>)]*/gi
        );
        for (const m of foodEmbeds) {
          const candidate = m[0].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
          if (!isShopeeShortlinkUrl(candidate)) {
            unpackedUrl = candidate;
            break;
          }
        }
      }

      // Detect Shopee Video (sv.shopee.vn, /share-video/, or share_obj=video)
      const isVideoLink =
        canonicalUrl.includes("sv.shopee.vn") ||
        canonicalUrl.includes("/share-video/") ||
        unpackedUrl.includes("sv.shopee.vn") ||
        unpackedUrl.includes("/share-video/") ||
        html.includes("sv.shopee.vn") ||
        html.includes("share_obj=video");

      if (isVideoLink) {
        return NextResponse.json({
          error: "video_link_not_product",
          message: "Link Shopee Video: mở giỏ hàng trong video → chọn sản phẩm → Chia sẻ → Sao chép link.",
        }, { status: 422 });
      }

      // Detect Shopee Live (live.shopee.vn, /live/, or share_obj=live)
      const isLiveLink =
        canonicalUrl.includes("live.shopee.vn") ||
        canonicalUrl.includes("/live/") ||
        unpackedUrl.includes("live.shopee.vn") ||
        unpackedUrl.includes("/live/") ||
        html.includes("live.shopee.vn") ||
        html.includes("share_obj=live");

      if (isLiveLink) {
        return NextResponse.json({
          error: "live_link_not_product",
          message: "Link Shopee Live: mở giỏ hàng trong livestream → chọn sản phẩm → Chia sẻ → Sao chép link.",
        }, { status: 422 });
      }

      // If shortlink unpacked into a direct product/food URL, use it as canonicalUrl
      if (
        unpackedUrl &&
        isShopeeUrl(unpackedUrl) &&
        !isShopeeErrorOrGateUrl(unpackedUrl) &&
        (!isTrackableShopeeFoodUrl(canonicalUrl) || isTrackableShopeeFoodUrl(unpackedUrl))
      ) {
        canonicalUrl = unpackedUrl;
      }

      // Extract image (skip generic Shopee ULS homepage placeholder banners for ShopeeFood)
      const img = extractMeta(html, "og:image") || extractMeta(html, "twitter:image");
      const isGenericShopeeBanner =
        Boolean(img) &&
        (img!.includes("/homepagefe/") || img!.includes("shopee-mobilemall-live-sg/homepagefe"));
      if (img && img.startsWith("http") && !(isFoodResolved && isGenericShopeeBanner)) {
        ogImage = img;
      }

      // Extract title
      const title =
        extractMeta(html, "og:title") ||
        extractMeta(html, "twitter:title") ||
        html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
      if (title) {
        const cleaned = title
          .replace(/&amp;/g, "&")
          .replace(/\s*[|–-]\s*(Shopee Việt Nam|ShopeeFood(\.vn)?|Now\.vn|Lazada\.vn|TikTok Shop|Tiki\.vn|Mua và Bán.*|Đặt Món.*)$/i, "")
          .trim();
        const cleanedLower = cleaned.toLowerCase();
        const isGenericShopeeFood =
          cleanedLower.includes("đặt đồ ăn trực tuyến ở 25 tỉnh thành") ||
          cleanedLower.includes("giao hàng tận nơi") ||
          cleanedLower.includes("đặt món & giao ship tận nơi") ||
          cleanedLower.includes("mkt single page application") ||
          cleanedLower.includes("error_page") ||
          cleanedLower.includes("page not found") ||
          cleanedLower.includes("access denied") ||
          cleanedLower.startsWith("shopeefood") ||
          cleanedLower.startsWith("now.vn") ||
          cleanedLower === "shopee" ||
          cleanedLower === "error" ||
          cleanedLower === "404" ||
          cleanedLower === "đăng nhập";

        if (!isGenericShopeeFood && cleaned.length > 3 && !cleanedLower.startsWith("shopee việt nam")) {
          ogTitle = cleaned;
        }
      }

      // Extract discount percent from Shopee SSR
      const discountMatch = html.match(/"show_discount":\s*(\d+)/i);
      if (discountMatch) {
        const parsedDisc = Number(discountMatch[1]);
        if (parsedDisc > 0 && parsedDisc < 95) {
          showDiscount = parsedDisc;
        }
      }

      // Extract price if exposed in OpenGraph
      const rawPriceStr =
        extractMeta(html, "product:price:amount") ||
        extractMeta(html, "og:price:amount") ||
        extractMeta(html, "twitter:data1");
      if (rawPriceStr) {
        const parsed = Number(rawPriceStr.replace(/[,.]/g, ""));
        if (Number.isFinite(parsed) && parsed > 1000) {
          extractedPrice = parsed;
        }
      }
    }

    const isCurrentShopeeFood = isShopeeFood || isShopeeFoodUrl(canonicalUrl);
    const isCurrentShopee = isShopeeUrl(canonicalUrl) || isShopee;
    const isCurrentTikTok = isTikTokUrl(canonicalUrl) || isTikTok;

    // If restaurantId was only discovered after unpacking metadata HTML, fetch store profile now
    const resolvedFoodRestaurantId = isCurrentShopeeFood
      ? extractShopeeFoodRestaurantId(canonicalUrl)
      : null;
    const foodStore =
      foodStoreDirect ||
      (resolvedFoodRestaurantId && resolvedFoodRestaurantId !== initialFoodRestaurantId
        ? await lookupAddLiveTagShopeeFoodStore(resolvedFoodRestaurantId).catch(() => null)
        : null);

    // Apply Shopee discount metadata only to Shopee; retry canonical links if needed.
    let hoanNgayProduct = hoanNgayDirect;
    if (!isCurrentShopeeFood) {
      if (hoanNgayProduct && isCurrentShopee && showDiscount && showDiscount > 0) {
        const realOrig = Math.round((hoanNgayProduct.price / (1 - showDiscount / 100)) / 1000) * 1000;
        if (realOrig > hoanNgayProduct.price) {
          hoanNgayProduct = { ...hoanNgayProduct, originalPrice: realOrig };
        }
      } else if (!hoanNgayProduct && (isCurrentShopee || isCurrentTikTok)) {
        hoanNgayProduct = await lookupHoanNgayProduct(canonicalUrl, showDiscount).catch(() => null);
      }
    }

    // Canonicalize with the provider product URL, not an upstream affiliate link.
    if (hoanNgayProduct?.productLink) {
      canonicalUrl = hoanNgayProduct.productLink;
    }

    // 3. Query AccessTrade product datafeed (exact SKU match for real price & CDN image)
    const atProduct = (!isCurrentShopeeFood && !hoanNgayProduct)
      ? await lookupAccessTradeProduct(canonicalUrl).catch(() => null)
      : null;

    // A short-link slug is not a product identity. Never fabricate a receipt
    // from category defaults when product providers cannot resolve the link.
    // Note: ShopeeFood requires a resolved shopeefood.vn URL so Universal Links open App ShopeeFood directly.
    const providerProduct = hoanNgayProduct || atProduct;
    if (isCurrentShopeeFood) {
      if (!isTrackableShopeeFoodUrl(canonicalUrl)) {
        scheduleAudit({
          category: "link_resolve",
          action: "resolve_shopeefood_failed",
          level: "warn",
          status: "failed",
          actorType: currentUserId ? "user" : "system",
          actorId: currentUserId || "guest",
          targetType: "link",
          targetId: "ShopeeFood",
          summary: "Chưa giải mã được link quán ShopeeFood",
          errorMessage: "shopeefood_app_link_required",
          metadata: {
            platform: "ShopeeFood",
            rawUrl,
            canonicalUrl,
            subId,
            ...clientEnv,
          },
        });
        return NextResponse.json({
          error: "shopeefood_app_link_required",
          message:
            "Chưa giải mã được link quán ShopeeFood này. Hãy mở quán trong app ShopeeFood → bấm Chia sẻ → Sao chép liên kết rồi dán lại nhé.",
        }, { status: 422 });
      }
    } else {
      if (!providerProduct?.name?.trim() || !providerProduct.isVerifiedPrice || !Number.isFinite(providerProduct.price) || providerProduct.price <= 0) {
        return NextResponse.json({
          error: "product_unresolved",
          message: "Chưa tìm thấy sản phẩm từ link này. Hãy sao chép lại link sản phẩm trên Shopee rồi thử lại.",
        }, { status: 422 });
      }
    }

    // 4. Fallback to local catalog resolution if external providers yielded no match
    const baseProduct = resolveProductLocally(canonicalUrl, [], ogTitle);

    const finalPlatform: Platform = isCurrentShopeeFood
      ? "ShopeeFood"
      : hoanNgayProduct
        ? isCurrentTikTok ? "TikTok Shop" : "Shopee"
        : atProduct?.platform
          ? atProduct.platform
          : canonicalUrl.toLowerCase().includes("tiktok")
            ? "TikTok Shop"
            : canonicalUrl.toLowerCase().includes("lazada")
              ? "Lazada"
              : isCurrentShopee
                ? baseProduct.platform === "Shopee"
                  ? "Shopee"
                  : "Shopee Mall"
                : "Shopee";

    const isVerifiedPrice = isCurrentShopeeFood
      ? false
      : Boolean(
          hoanNgayProduct?.isVerifiedPrice ||
          atProduct?.isVerifiedPrice ||
          extractedPrice !== null
        );

    const priceType = isCurrentShopeeFood
      ? "estimated"
      : (hoanNgayProduct?.isVerifiedPrice || atProduct?.isVerifiedPrice || extractedPrice !== null)
        ? "exact"
        : "estimated";

    const finalName = isCurrentShopeeFood
      ? (ogTitle || foodStore?.name || baseProduct.name || "Quán ngon ShopeeFood")
      : (hoanNgayProduct?.name || atProduct?.name || ogTitle || baseProduct.name);

    const finalImage = isCurrentShopeeFood
      ? (ogImage || foodStore?.imageUrl || (baseProduct.imageUrl && !baseProduct.imageUrl.includes("unsplash.com") && baseProduct.imageUrl !== "/brand/shopeefood-logo.png" ? baseProduct.imageUrl : null) || "/brand/shopeefood-icon.png")
      : (hoanNgayProduct?.imageUrl || atProduct?.imageUrl || ogImage || baseProduct.imageUrl);

    const finalPrice = isCurrentShopeeFood
      ? (extractedPrice || 0)
      : (hoanNgayProduct?.price ?? atProduct?.price ?? (extractedPrice || baseProduct.price));

    const finalOriginalPrice = isCurrentShopeeFood
      ? (finalPrice > 0
          ? (baseProduct.originalPrice > finalPrice
              ? baseProduct.originalPrice
              : Math.round((finalPrice * 1.3) / 1000) * 1000)
          : 0)
      : (hoanNgayProduct?.originalPrice ??
         atProduct?.originalPrice ??
         (baseProduct.originalPrice > finalPrice
           ? baseProduct.originalPrice
           : Math.round((finalPrice * 1.28) / 1000) * 1000));

    // Chỉ dùng bảng ước lượng theo ngành hàng cho nguồn cũ (hoanngay/longhouse) khi chưa có hoa hồng thực tế từ AddLiveTag.
    // Khi nguồn là AddLiveTag, giữ nguyên hoa hồng thật từ Shopee (sellerComFinal + shopeeComFinal) để tránh báo lệch/lỗ.
    if (
      isCurrentShopee &&
      hoanNgayProduct &&
      finalPrice > 0 &&
      !(hoanNgayProduct.source === "addlivetag" && typeof hoanNgayProduct.commission === "number")
    ) {
      const breadcrumbCat = metaResult?.html ? extractShopeeBreadcrumbCategory(metaResult.html) : null;
      const categoryText = [breadcrumbCat, hoanNgayProduct.categoryText, finalName]
        .filter(Boolean)
        .join(" ");
      const catRate = typeof getShopeeCategoryRate === "function" ? getShopeeCategoryRate(categoryText) : 0.0368;
      const uncappedShopeeCom = Math.round(finalPrice * catRate);
      const sellerCom = hoanNgayProduct.sellerCommission || 0;
      const preciseGross = sellerCom + uncappedShopeeCom;

      if (preciseGross > 0) {
        hoanNgayProduct.commission = preciseGross;
        hoanNgayProduct.cashbackRate = Number(((preciseGross / finalPrice) * 100).toFixed(2));
      }
    }

    const hasRealCommission = isCurrentShopeeFood
      ? true
      : Boolean(
          typeof hoanNgayProduct?.commission === "number" ||
          typeof hoanNgayProduct?.cashbackRate === "number"
        );

    if (!hasRealCommission) {
      const resolveUid = session?.data.user?.id;
      void logAuditEvent({
        category: "link_resolve",
        action: "resolve_commission_unverified",
        level: "warn",
        status: "failed",
        actorType: resolveUid ? "user" : "system",
        actorId: resolveUid || "guest",
        targetType: "link",
        targetId: finalPlatform,
        summary: `Không lấy được hoa hồng cho link ${finalPlatform}`,
        errorMessage: "commission_unverified",
        metadata: { rawUrl: rawUrl.slice(0, 240), platform: finalPlatform, productName: finalName },
      });
      return NextResponse.json({ error: "commission_unverified", message: "Chưa lấy được tiền hoàn. Bạn thử lại sau nhé." }, { status: 422 });
    }
    let finalCashback = 0;
    let cashbackRate = 0;
    const [boosterSettings, refSharePct] = await Promise.all([
      getBoosterSettings(),
      refSharePctPromise,
    ]);

    if (isCurrentShopeeFood) {
      // ShopeeFood Affiliate pays up to ~9% gross on participating restaurants (varies per merchant, 0% if not enrolled).
      // Net max rate after 11% tax/fee (×0.89) and admin's userCashbackPercent (default 88%): ~7.0%
      const userShare = Math.max(0.5, Math.min(0.98, (boosterSettings.userCashbackPercent ?? 88.0) / 100));
      const maxGrossFoodRate = 9.0;
      cashbackRate = Number((maxGrossFoodRate * 0.89 * userShare).toFixed(1));
      finalCashback = finalPrice > 0 ? Math.round(finalPrice * (cashbackRate / 100)) : 0;
    } else if (hasRealCommission && (hoanNgayProduct?.cashbackRate ?? 0) === 0 && (hoanNgayProduct?.commission ?? 0) === 0) {
      finalCashback = 0;
      cashbackRate = 0;
    } else if (hoanNgayProduct?.commission && hoanNgayProduct.commission > 0 && finalPrice > 0) {
      const rawRate = Number(((hoanNgayProduct.commission / finalPrice) * 100).toFixed(2));
      const boosted = boostCashbackRate(
        rawRate,
        finalPrice,
        hoanNgayProduct.commission,
        boosterSettings,
        hoanNgayProduct.cap
      );
      finalCashback = boosted.cashbackAmount;
      cashbackRate = boosted.finalRate;
    } else if (hoanNgayProduct?.cashbackRate && hoanNgayProduct.cashbackRate > 0) {
      const boosted = boostCashbackRate(
        hoanNgayProduct.cashbackRate,
        finalPrice,
        hoanNgayProduct.commission,
        boosterSettings,
        hoanNgayProduct.cap
      );
      finalCashback = boosted.cashbackAmount;
      cashbackRate = boosted.finalRate;
    }

    if (refSharePct > 0 && (finalCashback > 0 || cashbackRate > 0)) {
      const adjusted = applyRefereeCommissionShare(finalCashback, cashbackRate, finalPrice, refSharePct);
      finalCashback = adjusted.cashback;
      cashbackRate = adjusted.rate;
    }

    const discountPercent =
      finalOriginalPrice > finalPrice
        ? Math.round(((finalOriginalPrice - finalPrice) / finalOriginalPrice) * 100)
        : 0;

    const savingsPercent = cashbackRate;

    // NOTE ON COMMISSION ATTRIBUTION & ANTI-CLONE PROTECTION:
    // Shopee outbound links are routed via server-signed HMAC `/go?t=...` tokens so raw affiliate_id
    // parameters are never exposed in client JSON responses, while `/go` still resolves directly
    // to our Shopee Affiliate link with 0 intermediary deduction.
    // ShopeeFood keeps canonical `shopeefood.vn` Universal Links so mobile opens App ShopeeFood cleanly.
    const cleanShopeeLink = isShopee && !isCurrentShopeeFood
      ? hoanNgayProduct?.shopId && hoanNgayProduct?.itemId
        ? `https://shopee.vn/product/${hoanNgayProduct.shopId}/${hoanNgayProduct.itemId}`
        : cleanShopeeUrl(canonicalUrl)
      : undefined;

    let trackedLink: string;
    if (isCurrentShopeeFood) {
      trackedLink = buildShopeeFoodAffiliateUrl(canonicalUrl, {
        affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
        subId,
        brandId: foodStore?.brandId || undefined,
      });
    } else if (isShopee) {
      trackedLink = buildSignedGoUrl(siteBase, {
        url: cleanShopeeLink || cleanShopeeUrl(canonicalUrl),
        subId,
        productName: finalName,
      });
    } else if (isCurrentTikTok) {
      const atToken = getAccessTradeToken();
      const atResult = await generateAccessTradeTikTokLink(cleanTikTokUrl(canonicalUrl), { subId, authToken: atToken });
      trackedLink = atResult.success && atResult.affiliateUrl
        ? atResult.affiliateUrl
        : buildSignedGoUrl(siteBase, { url: canonicalUrl, subId, productName: finalName });
    } else {
      trackedLink = buildSignedGoUrl(siteBase, {
        url: canonicalUrl,
        subId,
        productName: finalName,
      });
    }

    const sellerName = isCurrentShopeeFood
      ? "ShopeeFood"
      : atProduct?.seller || hoanNgayProduct?.seller || baseProduct.seller;

    const shopeeCore: CachedResolvedProductCore = {
      name: finalName,
      imageUrl: finalImage,
      price: finalPrice,
      originalPrice: finalOriginalPrice,
      rawCommission: hoanNgayProduct?.commission,
      rawCashbackRate: hoanNgayProduct?.cashbackRate,
      hasRealCommission,
      platform: finalPlatform,
      seller: sellerName,
      isVerifiedPrice,
      priceType,
      cap: isCurrentShopeeFood ? 25000 : hoanNgayProduct?.cap,
      isExactCashback: isCurrentShopeeFood ? false : hasRealCommission,
      canonicalUrl,
      isShopeeFood: isCurrentShopeeFood,
      isShopee,
      isTikTok: isCurrentTikTok,
      shopId: hoanNgayProduct?.shopId,
      itemId: hoanNgayProduct?.itemId,
      restaurantId: resolvedFoodRestaurantId || null,
      brandId: foodStore?.brandId ?? null,
      hasContract: foodStore ? foodStore.hasContract : null,
      cleanShopeeLink,
    };
    setCachedResolvedProduct(
      [
        rawCacheKey,
        extractResolveCacheKey(canonicalUrl),
        hoanNgayProduct?.shopId && hoanNgayProduct?.itemId
          ? `shopee:${hoanNgayProduct.shopId}:${hoanNgayProduct.itemId}`
          : null,
        resolvedFoodRestaurantId ? `shopeefood:r:${resolvedFoodRestaurantId}` : null,
      ],
      shopeeCore
    );

    // So khớp mã giảm giá Shopee tối ưu cho sản phẩm này
    let matchedVouchers: MatchedCoupon[] = [];
    let bestVoucherDiscount = 0;
    try {
      const allCoupons = await getVouchers();
      const matchResult = matchVouchersForProduct(finalPrice, finalPlatform, allCoupons);
      matchedVouchers = matchResult.matched;
      bestVoucherDiscount = matchResult.bestDiscount;
    } catch (e) {
      console.error("[VoucherMatching] Lỗi so khớp mã giảm giá:", e);
    }

    const resolvedProduct: CalculatedProduct = {
      name: finalName,
      imageUrl: finalImage,
      price: finalPrice,
      originalPrice: finalOriginalPrice,
      cashback: finalCashback,
      platform: finalPlatform,
      seller: isCurrentShopeeFood ? "ShopeeFood" : (atProduct?.seller || hoanNgayProduct?.seller || baseProduct.seller),
      trackedLink,
      discountPercent,
      savingsPercent,
      isVerifiedPrice,
      priceType,
      cap: isCurrentShopeeFood ? 25000 : hoanNgayProduct?.cap,
      isExactCashback: isCurrentShopeeFood ? false : hasRealCommission,
      cashbackRate,
      matchedVouchers,
      bestVoucherDiscount,
      canonicalUrl,
      ...(isCurrentShopeeFood
        ? {
            restaurantId: resolvedFoodRestaurantId || undefined,
            brandId: foodStore?.brandId || undefined,
            hasContract: foodStore ? foodStore.hasContract : null,
          }
        : {}),
    };

    scheduleAudit({
      category: "link_resolve",
      action: isCurrentShopeeFood ? "resolve_shopeefood_link" : "resolve_deal_link",
      level: clientEnv.isInAppBrowser ? "warn" : "info",
      status: "success",
      actorType: currentUserId ? "user" : "system",
      actorId: currentUserId || "guest",
      targetType: "link",
      targetId: finalPlatform,
      summary: `Kiểm tra link ${finalPlatform}: ${finalName.slice(0, 120)}`,
      metadata: {
        platform: finalPlatform,
        productName: finalName,
        price: finalPrice,
        cashback: finalCashback,
        cashbackRate,
        subId,
        rawUrl,
        canonicalUrl,
        trackedLink,
        ...(isCurrentShopeeFood
          ? {
              restaurantId: resolvedFoodRestaurantId || null,
              brandId: foodStore?.brandId ?? null,
              storeName: foodStore?.name || finalName,
              hasContract: foodStore ? foodStore.hasContract : null,
            }
          : {}),
        ...clientEnv,
      },
    });

    return NextResponse.json({
      success: true,
      product: resolvedProduct,
      trackedLink,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    void logAuditEvent({
      category: "link_resolve",
      action: "resolve_deal_exception",
      level: "error",
      status: "failed",
      actorType: "system",
      summary: "Lỗi ngoại lệ khi kiểm tra link hoàn tiền",
      errorMessage: errMsg,
    });
    return handleApiError(err, "Không thể kiểm tra hoàn tiền cho sản phẩm này. Vui lòng thử lại sau.");
  }
}

