import { extractShopeeFoodRestaurantId } from "@/lib/deals/affiliate";
import type { Platform } from "@/lib/deals/types";

/**
 * Normalized product-ID lookup cache for `/api/deals/resolve`.
 * Prevents scrapers from exhausting Shopee / Lazada / TikTok / AccessTrade upstream quotas
 * by caching user-agnostic product pricing & commission metadata by normalized marketplace product ID.
 * Per-user sub_id, referral share, voucher matching, and HMAC `/go` links are always computed fresh.
 */
export interface CachedResolvedProductCore {
  name: string;
  imageUrl: string | null;
  price: number;
  originalPrice: number;
  rawCommission?: number;
  rawCashbackRate?: number;
  hasRealCommission: boolean;
  platform: Platform;
  seller?: string;
  isVerifiedPrice: boolean;
  priceType?: "exact" | "estimated" | "user_input";
  cap?: number;
  isExactCashback: boolean;
  canonicalUrl: string;
  isShopeeFood: boolean;
  isShopee: boolean;
  isTikTok: boolean;
  shopId?: string;
  itemId?: string;
  restaurantId?: string | null;
  brandId?: number | null;
  hasContract?: boolean | null;
  /** Optional platform-level pre-resolved fallback URL */
  cleanShopeeLink?: string;
}

interface CacheEntry {
  data: CachedResolvedProductCore;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 20 * 60 * 1000; // 20 minutes
const MAX_CACHE_ENTRIES = 1000;
const resolveStore = new Map<string, CacheEntry>();

export function extractResolveCacheKey(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. ShopeeFood restaurant ID or shortlink
  if (
    host.includes("shopeefood") ||
    host.includes("now.vn") ||
    pathname.includes("/now-food/")
  ) {
    const rid = extractShopeeFoodRestaurantId(parsed.toString());
    if (rid) return `shopeefood:r:${rid}`;
    const cleanPath = pathname.replace(/\/+$/, "");
    if (cleanPath && cleanPath !== "/") return `shopeefood:p:${host}${cleanPath}`;
    return null;
  }

  // 2. Shopee product ID (handles -i.shop.item, /product/shop/item, and /opaanlp/shop/item)
  if (host.includes("shopee.vn")) {
    const iMatch = pathname.match(/-i\.(\d+)\.(\d+)/i);
    if (iMatch) return `shopee:${iMatch[1]}:${iMatch[2]}`;
    const prodMatch = pathname.match(/\/(?:product|opaanlp)\/(\d+)\/(\d+)/i);
    if (prodMatch) return `shopee:${prodMatch[1]}:${prodMatch[2]}`;
  }

  // 3. Shopee shortlinks (strip tracking query params)
  if (host === "s.shopee.vn" || host === "shope.ee" || host.endsWith(".shp.ee") || host === "shp.ee") {
    const cleanPath = pathname.replace(/\/+$/, "");
    if (cleanPath && cleanPath !== "/") return `short:${host}${cleanPath}`;
  }

  // 4. Lazada product ID (-i<digits> or itemId=)
  if (host.includes("lazada.vn") || host.includes("lzd.co")) {
    const lazMatch = pathname.match(/-i(\d+)(?:-s\d+)?(?:\.html)?/i);
    if (lazMatch) return `lazada:${lazMatch[1]}`;
    const qItem = parsed.searchParams.get("itemId") || parsed.searchParams.get("item_id");
    if (qItem && /^\d+$/.test(qItem)) return `lazada:${qItem}`;
    const cleanPath = pathname.replace(/\/+$/, "");
    if (cleanPath && cleanPath !== "/") return `short:${host}${cleanPath}`;
  }

  // 5. TikTok Shop product ID
  if (host.includes("tiktok.com") || host.includes("tiktokv.com")) {
    const ttMatch = pathname.match(/\/(?:view\/)?product\/(\d+)/i);
    if (ttMatch) return `tiktok:${ttMatch[1]}`;
    const cleanPath = pathname.replace(/\/+$/, "");
    if (cleanPath && cleanPath !== "/") return `short:${host}${cleanPath}`;
  }

  return null;
}

export function getCachedResolvedProduct(
  keys: Array<string | null | undefined>,
  now = Date.now()
): CachedResolvedProductCore | null {
  for (const key of keys) {
    if (!key) continue;
    const hit = resolveStore.get(key);
    if (!hit) continue;
    if (hit.expiresAt <= now) {
      resolveStore.delete(key);
      continue;
    }
    return hit.data;
  }
  return null;
}

export function setCachedResolvedProduct(
  keys: Array<string | null | undefined>,
  data: CachedResolvedProductCore,
  ttlMs = DEFAULT_TTL_MS,
  now = Date.now()
): void {
  const validKeys = keys.filter((k): k is string => Boolean(k));
  if (validKeys.length === 0) return;

  if (resolveStore.size >= MAX_CACHE_ENTRIES) {
    for (const [k, v] of resolveStore) {
      if (v.expiresAt <= now) resolveStore.delete(k);
    }
    while (resolveStore.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = resolveStore.keys().next().value;
      if (!oldestKey) break;
      resolveStore.delete(oldestKey);
    }
  }

  const entry: CacheEntry = {
    data,
    expiresAt: now + Math.max(60_000, ttlMs),
  };
  for (const key of validKeys) {
    resolveStore.set(key, entry);
  }
}

export function resetResolveCacheForTest(): void {
  resolveStore.clear();
}
