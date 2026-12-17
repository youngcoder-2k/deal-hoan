/**
 * Shopee Affiliate Link Utility
 * Converts any Shopee product link into an official tracked affiliate link
 * using Shopee's official an_redir gateway.
 */

export const DEFAULT_SHOPEE_AFFILIATE_ID =
  process.env.NEXT_PUBLIC_SHOPEE_AFFILIATE_ID ||
  process.env.SHOPEE_AFFILIATE_ID ||
  process.env.DEFAULT_SHOPEE_AFFILIATE_ID ||
  "17333200656";

/**
 * Extracts a clean URL from a string that may contain text around it.
 * e.g.: "Mua Áo thun tại Shopee ngay: https://s.shopee.vn/abcxyz" -> "https://s.shopee.vn/abcxyz"
 * Also handles scheme-less marketplace URLs embedded in Vietnamese share text
 * e.g.: "Đặt món tại Quán A: shopeefood.vn/u/abc123" -> "https://shopeefood.vn/u/abc123"
 */
export function extractUrlFromText(input: string): string {
  if (!input) return "";
  const trimmed = input.trim();
  const match = trimmed.match(/(https?:\/\/[^\s<>"'`]+)/i);
  if (match) {
    let url = match[1];
    // Strip trailing punctuation often attached at the end of sentences
    url = url.replace(/[.,;!?)"'\]>]+$/, "");
    return url;
  }
  const bareMatch = trimmed.match(
    /(?:^|[\s:(\[])((?:[a-z0-9-]+\.)?(?:shopee\.vn|shopeefood\.vn|shopeefood\.com\.vn|now\.vn|shope\.ee|shp\.ee|lazada\.vn|lzd\.co|tiktok\.com|tiktokv\.com)(?:\/[^\s<>"'`]*)?)/i
  );
  if (bareMatch && bareMatch[1]) {
    const bare = bareMatch[1].replace(/[.,;!?)"'\]>]+$/, "");
    return `https://${bare}`;
  }
  return trimmed;
}

/**
 * Strips existing affiliate / UTM query params from Shopee URLs so
 * they don't conflict with our affiliate tracking.
 * Unwraps nested origin_link if an affiliate URL is passed.
 */
export function cleanShopeeUrl(rawUrl: string): string {
  try {
    const extracted = extractUrlFromText(rawUrl);
    if (!extracted.startsWith("http://") && !extracted.startsWith("https://")) {
      return extracted;
    }
    const parsed = new URL(extracted);

    // If an an_redir affiliate link is passed, unpack its origin_link
    if (parsed.searchParams.has("origin_link")) {
      const nested = parsed.searchParams.get("origin_link");
      if (nested) {
        try {
          const decoded = decodeURIComponent(nested);
          return cleanShopeeUrl(decoded);
        } catch {
          return cleanShopeeUrl(nested);
        }
      }
    }

    // Normalize Shopee mobile redirect URLs /opaanlp/<shopId>/<itemId>
    const mOpa = parsed.pathname.match(/\/opaanlp\/(\d+)\/(\d+)/i);
    if (mOpa) {
      parsed.pathname = `/product/${mOpa[1]}/${mOpa[2]}`;
    }

    // Convert ShopeeFood URLs to clean shopeefood.vn so it opens ShopeeFood directly
    const host = parsed.hostname.toLowerCase();
    if (
      host.includes("shopeefood") ||
      host.includes("now.vn") ||
      host.includes("food.shopee.vn") ||
      parsed.pathname.startsWith("/universal-link/now-food") ||
      parsed.pathname.startsWith("/universal-link/shopeefood") ||
      parsed.pathname.startsWith("/now-food")
    ) {
      return toShopeeFoodUniversalUrl(extracted);
    }

    const paramsToKeep = [
      "sp_atk",
      "xptdk",
      "promotionId",
      "signature",
      "channel_type",
      "content_source",
      "content_type",
      "voucherCode",
      "evcode",
      "code",
      "keyword",
      "collection_id",
      "categoryId",
    ];
    const newSearch = new URLSearchParams();
    for (const [key, val] of parsed.searchParams.entries()) {
      if (
        !key.startsWith("utm_") &&
        !key.startsWith("aff_") &&
        key !== "credential_token" &&
        key !== "mmp_pid" &&
        key !== "uls_trackid" &&
        key !== "affiliate_id" &&
        key !== "origin_link"
      ) {
        if (paramsToKeep.includes(key)) {
          newSearch.set(key, val);
        }
      }
    }
    const cleanSearchStr = newSearch.toString();
    return `${parsed.origin}${parsed.pathname}${cleanSearchStr ? `?${cleanSearchStr}` : ""}`;
  } catch {
    return rawUrl;
  }
}

/**
 * Generates an official Shopee Affiliate tracking link
 * Format: https://s.shopee.vn/an_redir?origin_link=<ENCODED_LINK>&affiliate_id=<ID>&sub_id=<SUB_ID>
 */
export function buildShopeeAffiliateUrl(
  rawUrl: string,
  options?: {
    affiliateId?: string;
    subId?: string;
  },
): string {
  const cleanUrl = cleanShopeeUrl(rawUrl);
  const affiliateId = options?.affiliateId || DEFAULT_SHOPEE_AFFILIATE_ID;
  const subId = toShopeeSubId(options?.subId);

  const target = new URL("https://s.shopee.vn/an_redir");
  target.searchParams.set("origin_link", cleanUrl);
  target.searchParams.set("affiliate_id", affiliateId);
  if (subId) {
    target.searchParams.set("sub_id", subId);
  }

  return target.toString();
}

function parseHost(rawUrl: string): { host: string; pathname: string } | null {
  try {
    const extracted = extractUrlFromText(rawUrl);
    if (!extracted) return null;
    const urlStr = extracted.startsWith("http://") || extracted.startsWith("https://")
      ? extracted
      : `https://${extracted}`;
    const parsed = new URL(urlStr);
    return { host: parsed.hostname.toLowerCase(), pathname: parsed.pathname.toLowerCase() };
  } catch {
    return null;
  }
}

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith("." + domain);
}

/**
 * Checks if a URL belongs to ShopeeFood (now.vn, food.shopee.vn, spf.shopee.vn, shopeefood.vn, shopee.vn/now-food)
 */
export function isShopeeFoodUrl(rawUrl: string): boolean {
  const parsed = parseHost(rawUrl);
  if (!parsed) return false;
  const { host, pathname } = parsed;
  if (
    matchesDomain(host, "shopeefood.vn") ||
    matchesDomain(host, "shopeefood.com.vn") ||
    matchesDomain(host, "now.vn")
  ) {
    return true;
  }
  if (matchesDomain(host, "shopee.vn")) {
    if (host.startsWith("food.") || host.startsWith("spf.") || host.startsWith("shopeefood.")) return true;
    if (
      pathname.startsWith("/now-food") ||
      pathname.startsWith("/universal-link/now-food") ||
      pathname.startsWith("/universal-link/shopeefood") ||
      pathname.startsWith("/universal-link/food") ||
      pathname.startsWith("/shopeefood") ||
      pathname.startsWith("/m/shopeefood")
    ) {
      return true;
    }
    // Shopee MMP click gateway for ShopeeFood (`mmp.shopee.vn/mmp/v1/uls_click?...&utm_medium=affiliate_food...`)
    if (host.startsWith("mmp.")) {
      try {
        const extracted = extractUrlFromText(rawUrl);
        const full = extracted.startsWith("http://") || extracted.startsWith("https://") ? extracted : `https://${extracted}`;
        const u = new URL(full);
        const utmMedium = (u.searchParams.get("utm_medium") || "").toLowerCase();
        if (
          utmMedium === "affiliate_food" ||
          u.searchParams.has("restaurantId") ||
          u.searchParams.has("storeId")
        ) {
          return true;
        }
      } catch {}
    }
  }
  // Unwrap nested origin_link / url if already wrapped in an_redir or universal gateway
  try {
    const extracted = extractUrlFromText(rawUrl);
    const full = extracted.startsWith("http://") || extracted.startsWith("https://") ? extracted : `https://${extracted}`;
    const u = new URL(full);
    const nested = u.searchParams.get("origin_link") || u.searchParams.get("url");
    if (nested && nested !== rawUrl) {
      let decoded = nested;
      try {
        decoded = decodeURIComponent(nested);
      } catch {}
      if (decoded !== rawUrl && isShopeeFoodUrl(decoded)) return true;
    }
  } catch {}
  return false;
}

export const DEFAULT_SHOPEEFOOD_URL = "https://shopeefood.vn/now-food";

export function isShopeeErrorOrGateUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const p = u.pathname.toLowerCase();
    return (
      p === "/error_page" ||
      p.startsWith("/error_page/") ||
      p.startsWith("/verify/") ||
      p.startsWith("/buyer/login") ||
      p === "/404" ||
      p.startsWith("/404/")
    );
  } catch {
    return false;
  }
}

export function isShopeeShortlinkUrl(rawUrl: string): boolean {
  const parsed = parseHost(rawUrl);
  if (!parsed) return false;
  const { host, pathname } = parsed;
  if (pathname.startsWith("/an_redir")) return false;
  return (
    host === "spf.shopee.vn" ||
    host === "s.shopee.vn" ||
    host === "vn.shp.ee" ||
    matchesDomain(host, "shp.ee") ||
    matchesDomain(host, "shope.ee") ||
    host === "food.shopee.vn" ||
    ((matchesDomain(host, "shopeefood.vn") || matchesDomain(host, "now.vn")) &&
      (pathname.startsWith("/u/") || pathname.startsWith("/s/") || pathname.startsWith("/share/")))
  );
}

function extractEmbeddedShopeeDestination(html: string): string | null {
  if (!html) return null;
  // 1. Shopee CONFIG.httpUrl & CONFIG.deepLinkUrl
  const configMatch = html.match(/CONFIG\s*=\s*(\{[\s\S]*?\});/);
  if (configMatch) {
    const httpMatch = configMatch[1].match(/httpUrl:\s*"([^"]+)"/);
    if (httpMatch?.[1]) {
      const candidate = httpMatch[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
      const isAppStoreFallback =
        candidate.includes("apps.apple.com") || candidate.includes("play.google.com");
      if (
        candidate.startsWith("http") &&
        !isAppStoreFallback &&
        !isShopeeErrorOrGateUrl(candidate) &&
        !isShopeeShortlinkUrl(candidate)
      ) {
        return candidate;
      }
    }
    const deepMatch = configMatch[1].match(/deepLinkUrl:\s*"([^"]+)"/);
    if (deepMatch?.[1]) {
      const deepRaw = deepMatch[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
      const nestedMatch = deepRaw.match(/[?&](?:url|navigate_url|origin_link)=([^"&'\s]+)/i);
      if (nestedMatch?.[1]) {
        try {
          const decoded = decodeURIComponent(nestedMatch[1]);
          if (decoded.startsWith("http") && !isShopeeErrorOrGateUrl(decoded) && !isShopeeShortlinkUrl(decoded)) {
            return decoded;
          }
        } catch {}
      }
      // Handle double-encoded `shopeevn://main?apprl=rn%2F...TRANSFER_PAGE%3Furl%3Dhttps%253A%252F%252F...`
      const apprlMatch = deepRaw.match(/[?&]apprl=([^"&'\s]+)/i);
      if (apprlMatch?.[1]) {
        try {
          const apprlDecoded = decodeURIComponent(apprlMatch[1]);
          const innerUrlMatch = apprlDecoded.match(/[?&](?:url|navigate_url)=([^"&'\s]+)/i);
          if (innerUrlMatch?.[1]) {
            const innerDecoded = decodeURIComponent(innerUrlMatch[1]);
            if (innerDecoded.startsWith("http") && !isShopeeErrorOrGateUrl(innerDecoded) && !isShopeeShortlinkUrl(innerDecoded)) {
              return innerDecoded;
            }
          }
        } catch {}
      }
    }
  }
  // 2. Direct ShopeeFood or universal-link/now-food URL embedded in ULS bridge HTML / scripts
  //    (ignore shortlink self-references such as <meta property="og:url" content="https://shopeefood.vn/u/...">)
  const directFoodMatches = html.matchAll(
    /https?:\\?\/\\?\/(?:(?:www\.)?shopeefood\.vn|shopeefood\.shopee\.vn|(?:www\.)?shopee\.vn\\?\/(?:universal-link\\?\/)?now-food)[^"'\\\s<>)]*/gi
  );
  for (const m of directFoodMatches) {
    const candidate = m[0].replace(/\\u0026/g, "&").replace(/\\\//g, "/");
    if (!isShopeeErrorOrGateUrl(candidate) && !isShopeeShortlinkUrl(candidate)) {
      return candidate;
    }
  }
  // 3. Query param url=... inside ULS deepLinkUrl
  const matchUrl = html.match(/[?&](?:url|navigate_url|origin_link)=([^"&'\s]+)/i);
  if (matchUrl?.[1]) {
    try {
      const decoded = decodeURIComponent(matchUrl[1]);
      if (decoded.startsWith("http") && !isShopeeErrorOrGateUrl(decoded) && !isShopeeShortlinkUrl(decoded)) {
        return decoded;
      }
    } catch {}
  }
    // 4. Encoded shopeefood.vn / now-food inside deepLinkUrl (e.g. shopeevn://...now-food%2Fshop%2F123456 or dish/rest/item)
    const encodedDishPath = html.match(/(?:now-food|shopeefood)(?:%2F|\/)dish(?:%2F|\/)(\d+)(?:%2F|\/)(\d+)/i);
    if (encodedDishPath) {
      return `https://shopeefood.vn/now-food/dish/${encodedDishPath[1]}/${encodedDishPath[2]}`;
    }
    const encodedFoodPath = html.match(/(?:now-food|shopeefood)(?:%2F|\/)(?:shop|presale-deals-detail)(?:%2F|\/)([0-9A-Za-z_-]+)/i);
    if (encodedFoodPath) {
      const seg = encodedFoodPath[0].replace(/%2F/gi, "/").replace(/^shopeefood\//i, "now-food/");
      return `https://shopeefood.vn/${seg}`;
    }
  return null;
}

/**
 * Safely resolves Shopee & ShopeeFood shortlinks (spf.shopee.vn, shopeefood.vn/u/, food.shopee.vn,
 * vn.shp.ee, s.shopee.vn, shope.ee) hop-by-hop using manual redirects so cloud IPs never lose the
 * real restaurant/product URL when Shopee redirects downstream to /buyer/login or /error_page.
 */
export async function resolveShopeeShortlink(
  rawUrl: string,
  options?: { fetcher?: typeof fetch; maxHops?: number }
): Promise<string> {
  if (!rawUrl) return rawUrl;
  const extracted = extractUrlFromText(rawUrl);
  if (!extracted.startsWith("http://") && !extracted.startsWith("https://")) {
    return extracted;
  }
  if (!isShopeeShortlinkUrl(extracted)) {
    return extracted;
  }

  const fetcher = options?.fetcher ?? fetch;
  const maxHops = options?.maxHops ?? 4;
  let current = extracted;

  for (let hop = 0; hop < maxHops; hop++) {
    if (!isShopeeShortlinkUrl(current)) break;
    try {
      const res = await fetcher(current, {
        method: "GET",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
      });

      const location = res.headers.get("location");
      if (location) {
        const nextUrl = new URL(location, current).toString();
        if (isShopeeErrorOrGateUrl(nextUrl)) {
          break;
        }
        current = nextUrl;
        // Stop immediately once we reach a canonical restaurant or product URL
        if (
          !isShopeeShortlinkUrl(current) &&
          (isShopeeFoodUrl(current) || current.includes("/product/") || /-i\.\d+\.\d+/.test(current))
        ) {
          return current;
        }
        continue;
      }

      if (res.ok) {
        const html = await res.text();
        const embedded = extractEmbeddedShopeeDestination(html);
        if (embedded && embedded !== current && !isShopeeErrorOrGateUrl(embedded)) {
          current = embedded;
          if (!isShopeeShortlinkUrl(current)) return current;
          continue;
        }
      }
      break;
    } catch {
      break;
    }
  }

  return current;
}

/**
 * Unshortens ShopeeFood shortlinks (e.g. shopeefood.vn/u/<slug>, spf.shopee.vn/<slug>, food.shopee.vn/u/<slug>)
 */
export async function unshortenShopeeFoodUrl(
  rawUrl: string,
  options?: { fetcher?: typeof fetch }
): Promise<string> {
  return resolveShopeeShortlink(rawUrl, options);
}

function extractGroupOrderShopId(parsed: URL): string | null {
  if (!parsed.pathname.toLowerCase().includes("/group-order/invite")) return null;
  const token = parsed.searchParams.get("token");
  if (!token || token.length > 2048) return null;
  try {
    const base64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const decoded =
      typeof Buffer !== "undefined"
        ? Buffer.from(padded, "base64").toString("utf8")
        : atob(padded);
    const payload = JSON.parse(decoded) as Record<string, unknown> | null;
    const rawShopId = payload?.shopId ?? payload?.restaurantId ?? payload?.restaurant_id;
    const str = rawShopId !== undefined && rawShopId !== null ? String(rawShopId).trim() : "";
    return /^\d{1,20}$/.test(str) && Number(str) > 0 ? str : null;
  } catch {
    return null;
  }
}

/**
 * Extracts a numeric ShopeeFood restaurantId from a canonical, share, or group-order invite URL.
 */
export function extractShopeeFoodRestaurantId(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const extracted = extractUrlFromText(rawUrl);
    const full = extracted.startsWith("http://") || extracted.startsWith("https://")
      ? extracted
      : `https://${extracted}`;
    const parsed = new URL(full);
    if (parsed.searchParams.has("origin_link")) {
      const nested = parsed.searchParams.get("origin_link");
      if (nested && nested !== rawUrl) {
        try {
          return extractShopeeFoodRestaurantId(decodeURIComponent(nested));
        } catch {
          return extractShopeeFoodRestaurantId(nested);
        }
      }
    }
    const groupShopId = extractGroupOrderShopId(parsed);
    if (groupShopId) return groupShopId;
    const qRest =
      parsed.searchParams.get("restaurantId") ||
      parsed.searchParams.get("restaurant_id") ||
      parsed.searchParams.get("storeId");
    if (qRest && /^\d+$/.test(qRest) && Number(qRest) > 0) return qRest;
    const mShop = parsed.pathname.match(/\/now-food\/(?:shop|dish)\/(\d+)(?:\/|$)/i);
    if (mShop?.[1]) return mShop[1];
  } catch {}
  return null;
}

/**
 * Converts any ShopeeFood, Now.vn, or Shopee universal food link into a canonical `https://shopeefood.vn/...` URL:
 * - `shopeefood.vn` Universal Links (`apple-app-site-association`) and Android App Links (`assetlinks.json`)
 *   bind EXCLUSIVELY to the standalone ShopeeFood app (`vn.foody.DeliveryNow` / `com.deliverynow`), never the
 *   main Shopee app (`com.shopee.vn`).
 * - By contrast, `s.shopee.vn` binds ONLY to App Shopee and `spf.shopee.vn` lists App Shopee FIRST before
 *   ShopeeFood, causing mobile OSes to hijack clicks into App Shopee where web-built ShopeeFood affiliate links
 *   record 0đ commission.
 * - Preserves native ShopeeFood app routes (`/now-food/shop/:id`, `/now-food/dish/:restaurantId/:itemId`,
 *   `/now-food/presale-deals-detail/:id`, `/now-food/collection-detail-page/:id`, `/now-food/affiliate/landing-page`,
 *   and web restaurant slugs `/<city>/<slug>`).
 */
export function toShopeeFoodUniversalUrl(
  rawUrl?: string,
  options?: { brandId?: string | number | null }
): string {
  if (!rawUrl || !rawUrl.trim()) return DEFAULT_SHOPEEFOOD_URL;
  try {
    const extracted = extractUrlFromText(rawUrl);
    if (!extracted.startsWith("http://") && !extracted.startsWith("https://")) {
      return DEFAULT_SHOPEEFOOD_URL;
    }
    if (isShopeeErrorOrGateUrl(extracted)) {
      return DEFAULT_SHOPEEFOOD_URL;
    }
    const parsed = new URL(extracted);

    // Unwrap already-wrapped an_redir origin_link to avoid double-wrapping
    if (parsed.searchParams.has("origin_link")) {
      const nested = parsed.searchParams.get("origin_link");
      if (nested && nested !== extracted) {
        try {
          return toShopeeFoodUniversalUrl(decodeURIComponent(nested), options);
        } catch {
          return toShopeeFoodUniversalUrl(nested, options);
        }
      }
    }

    const host = parsed.hostname.toLowerCase();

    // Unwrap Shopee MMP uls_click URLs (`mmp.shopee.vn/mmp/v1/uls_click?...`) to canonical shopeefood.vn URL
    if (host.startsWith("mmp.") && matchesDomain(host, "shopee.vn")) {
      const mmpSub1 = parsed.searchParams.get("mmp_sub1");
      if (mmpSub1) {
        try {
          const decoded =
            typeof Buffer !== "undefined"
              ? Buffer.from(mmpSub1, "base64").toString("utf8")
              : atob(mmpSub1);
          const navMatch = decoded.match(/[?&](?:navigate_url|url)=([^&\s]+)/i);
          if (navMatch?.[1]) {
            const inner = decodeURIComponent(navMatch[1]);
            if (inner.startsWith("http")) {
              return toShopeeFoodUniversalUrl(inner, options);
            }
          }
        } catch {}
      }
      const restId = parsed.searchParams.get("restaurantId");
      const storeId = parsed.searchParams.get("storeId");
      const merchantId = parsed.searchParams.get("merchantId");
      const brandIdParam = parsed.searchParams.get("brandId");
      const effectiveBrandId =
        options?.brandId !== undefined && options?.brandId !== null && String(options.brandId).trim() !== ""
          ? String(options.brandId).trim()
          : (brandIdParam && /^\d+$/.test(brandIdParam) ? brandIdParam : "0");
      if (restId && /^\d+$/.test(restId)) {
        return `https://shopeefood.vn/now-food/shop/${restId}`;
      }
      if (storeId && /^\d+$/.test(storeId)) {
        const lp = new URLSearchParams();
        lp.set("brandId", effectiveBrandId);
        if (merchantId && /^\d+$/.test(merchantId)) lp.set("merchantId", merchantId);
        lp.set("storeId", storeId);
        return `https://shopeefood.vn/now-food/affiliate/landing-page?${lp.toString()}`;
      }
    }

    // Never mangle an unexpanded shortlink host (e.g. spf.shopee.vn/<code>) onto another host
    if (host === "spf.shopee.vn" || host === "s.shopee.vn" || host === "vn.shp.ee" || matchesDomain(host, "shp.ee") || matchesDomain(host, "shope.ee")) {
      return parsed.toString();
    }

    // Decode group-order invite token (`/group-order/invite?token=<base64 JSON with shopId>`)
    const groupShopId = extractGroupOrderShopId(parsed);
    if (groupShopId) {
      return `https://shopeefood.vn/now-food/shop/${groupShopId}`;
    }

    const cleanSearch = new URLSearchParams();
    for (const [key, val] of parsed.searchParams.entries()) {
      if (
        !key.startsWith("utm_") &&
        !key.startsWith("aff_") &&
        !key.startsWith("af_") &&
        !key.startsWith("stm_") &&
        key !== "smtt" &&
        key !== "shareChannel" &&
        key !== "fbclid" &&
        key !== "uls_trackid" &&
        key !== "mmp_pid" &&
        key !== "sub_id" &&
        key !== "affiliate_id" &&
        !(key === "storeId" && val === "null")
      ) {
        cleanSearch.set(key, val);
      }
    }
    const explicitBrandId =
      options?.brandId !== undefined &&
      options?.brandId !== null &&
      /^\d+$/.test(String(options.brandId).trim()) &&
      Number(options.brandId) > 0
        ? String(options.brandId).trim()
        : null;
    if (explicitBrandId && cleanSearch.has("brandId") && (!cleanSearch.get("brandId") || cleanSearch.get("brandId") === "0")) {
      cleanSearch.set("brandId", explicitBrandId);
    }
    const searchStr = cleanSearch.toString();

    let pathname = parsed.pathname;
    if (pathname.startsWith("/universal-link/now-food")) {
      pathname = pathname.replace(/^\/universal-link/, "");
    } else if (pathname.startsWith("/universal-link/shopeefood")) {
      pathname = pathname.replace(/^\/universal-link\/shopeefood/, "/now-food");
    } else if (pathname.startsWith("/universal-link/food")) {
      pathname = pathname.replace(/^\/universal-link\/food/, "/now-food");
    } else if (pathname === "/shopeefood" || pathname.startsWith("/shopeefood/")) {
      pathname = pathname.replace(/^\/shopeefood/, "/now-food");
    }

    const cleanPath = pathname.replace(/^\/+/, "");
    if (!cleanPath) {
      return DEFAULT_SHOPEEFOOD_URL;
    }

    // Canonical /now-food/shop/:id and /now-food/dish/:restId/:itemId stay clean on shopeefood.vn
    // so the standalone ShopeeFood app (`deliverynow://` / Universal Link) opens the restaurant or dish natively.
    const shopMatch = cleanPath.match(/^now-food\/shop\/(\d+)(?:\/|$)/i);
    if (shopMatch) {
      return `https://shopeefood.vn/now-food/shop/${shopMatch[1]}`;
    }
    const dishMatch = cleanPath.match(/^now-food\/dish\/(\d+)\/(\d+)(?:\/|$)/i);
    if (dishMatch) {
      return `https://shopeefood.vn/now-food/dish/${dishMatch[1]}/${dishMatch[2]}`;
    }

    // Keep /now-food/affiliate/landing-page, /now-food/presale-deals-detail/:id,
    // /now-food/collection-detail-page/:id, and web restaurant paths /<city>/<slug> on shopeefood.vn
    return `https://shopeefood.vn/${cleanPath}${searchStr ? `?${searchStr}` : ""}`;
  } catch {
    return DEFAULT_SHOPEEFOOD_URL;
  }
}

/**
 * Returns true when a ShopeeFood URL resolves to a canonical `https://shopeefood.vn/...` page
 * (app shop/dish/presale/collection/landing-page or web restaurant slug) that opens the standalone
 * ShopeeFood app via Universal Links / App Links with affiliate_food attribution parameters.
 * Unexpanded shortlinks (`shopeefood.vn/u/...`, `spf.shopee.vn/...`) and error/gate pages return false.
 */
export function isTrackableShopeeFoodUrl(rawUrl?: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const targetUrl = toShopeeFoodUniversalUrl(rawUrl);
    if (isShopeeShortlinkUrl(targetUrl) || isShopeeErrorOrGateUrl(targetUrl)) return false;
    const parsed = new URL(targetUrl);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    if (host !== "shopeefood.vn" && host !== "www.shopeefood.vn") return false;
    if (pathname.startsWith("/u/") || pathname.startsWith("/s/") || pathname.startsWith("/share/")) return false;
    return pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * Formats a ShopeeFood Type-A `utm_content` value using Shopee's 5-slot
 * `sub1-sub2-sub3-sub4-sub5` structure (e.g. `dh1f162a518baa404eb16aca4e2d2c4b8d----`).
 */
export function formatShopeeFoodUtmContent(subId?: string | null): string {
  const clean = subId ? toShopeeSubId(subId) : "";
  if (!clean) return "----";
  if (clean.includes("-")) return clean;
  return `${clean}----`;
}

/**
 * Generates a direct ShopeeFood Universal Link / App Link with official affiliate_food tracking params:
 *   https://shopeefood.vn/<path>?...&utm_source=an_<affId>&utm_medium=affiliate_food&utm_campaign=-&utm_content=<subId>----
 *
 * WHY NO `mmp_pid` AND WHY DIRECT `shopeefood.vn`?
 * - `mmp_pid` is ONLY valid when paired with server-minted `uls_trackid` & `utm_term` from `spf.shopee.vn`;
 *   sending a naked `mmp_pid` without `uls_trackid`/`utm_term` causes ShopeeFood MMP validation to drop attribution.
 *   Both live production platforms (Longhousee) and ShopeeFood Affiliate specs strip `mmp_pid` and pass clean UTM params.
 * - `shopeefood.vn` AASA / assetlinks bind EXCLUSIVELY to the standalone ShopeeFood app (`vn.foody.DeliveryNow` /
 *   `com.deliverynow`), whereas `s.shopee.vn` binds ONLY to App Shopee and `spf.shopee.vn` lists App Shopee FIRST.
 * - `utm_content` follows ShopeeFood Type-A 5-slot `sub1----` format so conversion reports (`tenant=2`) map cleanly.
 */
export function buildShopeeFoodAffiliateUrl(
  rawUrl?: string,
  options?: {
    affiliateId?: string;
    subId?: string;
    brandId?: string | number | null;
  }
): string {
  const targetUrl = toShopeeFoodUniversalUrl(rawUrl, { brandId: options?.brandId });
  const affiliateId = options?.affiliateId || DEFAULT_SHOPEE_AFFILIATE_ID;
  const subId = options?.subId ? toShopeeSubId(options.subId) : "";

  try {
    const parsed = new URL(targetUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === "shopeefood.vn" || host === "www.shopeefood.vn") {
      // Strip any stale/unsigned MMP or ULS params before setting clean affiliate_food UTM params
      parsed.searchParams.delete("mmp_pid");
      parsed.searchParams.delete("uls_trackid");
      parsed.searchParams.delete("utm_term");
      if (affiliateId) {
        parsed.searchParams.set("utm_source", `an_${affiliateId}`);
      }
      parsed.searchParams.set("utm_medium", "affiliate_food");
      parsed.searchParams.set("utm_campaign", "-");
      if (options?.subId) {
        parsed.searchParams.set("utm_content", formatShopeeFoodUtmContent(options.subId));
      }
      return parsed.toString();
    }

    if (subId) {
      parsed.searchParams.set("sub_id", subId);
    }
    if (affiliateId) {
      parsed.searchParams.set("affiliate_id", affiliateId);
    }
    return parsed.toString();
  } catch {
    return targetUrl;
  }
}

/**
 * Checks if a URL belongs to Shopee (web, shortlink, universal link, or ShopeeFood)
 */
export function isShopeeUrl(rawUrl: string): boolean {
  const parsed = parseHost(rawUrl);
  if (!parsed) return false;
  const { host } = parsed;
  if (
    matchesDomain(host, "shopee.vn") ||
    matchesDomain(host, "shope.ee") ||
    matchesDomain(host, "shp.ee")
  ) {
    return true;
  }
  return isShopeeFoodUrl(rawUrl);
}

/**
 * Checks if a URL belongs to Lazada Vietnam (web, mobile, shortlinks)
 */
export function isLazadaUrl(rawUrl: string): boolean {
  const parsed = parseHost(rawUrl);
  if (!parsed) return false;
  const { host } = parsed;
  return (
    matchesDomain(host, "lazada.vn") ||
    matchesDomain(host, "lzd.co")
  );
}

/**
 * Extracts numeric Lazada productId (itemId) from standard Lazada PDP or deeplink URLs.
 * Examples:
 * - https://www.lazada.vn/products/pdp-i13415412621-s117139082455.html -> "13415412621"
 * - https://www.lazada.vn/products/ten-san-pham-i987654321.html -> "987654321"
 * - lazada://vn/pdp?itemId=13415412621 -> "13415412621"
 */
export function extractLazadaProductId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  const m1 = rawUrl.match(/-i(\d{5,})(?:-s\d+)?(?:\.html|[/?#]|$)/i);
  if (m1) return m1[1];
  const m2 = rawUrl.match(/[?&](?:itemId|item_id|productId|product_id)=(\d{5,})/i);
  if (m2) return m2[1];
  return null;
}

/**
 * Cleans a Lazada URL before sending to Lazada Open Platform /marketing/getlink.
 * - Preserves required query parameters (like `?t=...`) on shortlinks (`s.lazada.vn`, `c.lazada.vn`, `lzd.co`)
 *   while stripping previous affiliate sub-tracking overrides.
 * - Strips tracking/UTM noise from full `lazada.vn` product URLs.
 */
export function cleanLazadaUrl(rawUrl: string): string {
  const extracted = extractUrlFromText(rawUrl);
  if (!extracted) return rawUrl.trim();
  const normalized =
    extracted.startsWith("http://") || extracted.startsWith("https://")
      ? extracted
      : `https://${extracted}`;
  try {
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    const isShort =
      host === "s.lazada.vn" ||
      host === "c.lazada.vn" ||
      host === "lzd.co" ||
      host.endsWith(".lzd.co");

    const subKeys = [
      "sub_aff_id",
      "subAffId",
      "sub_id1",
      "sub_id2",
      "sub_id3",
      "sub_id4",
      "sub_id5",
      "sub_id6",
      "subId1",
      "subId2",
      "subId3",
      "subId4",
      "subId5",
      "subId6",
    ];
    for (const k of subKeys) u.searchParams.delete(k);

    if (!isShort) {
      const stripKeys = [
        "spm",
        "clickTrackInfo",
        "pvid",
        "scm",
        "exlaz",
        "dsource",
        "laz_share_info",
        "laz_token",
        "from_affiliate",
        "fbclid",
        "gclid",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_content",
        "utm_term",
      ];
      for (const k of stripKeys) u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return normalized;
  }
}

/**
 * Checks if a URL belongs to TikTok or TikTok Shop
 */
export function isTikTokUrl(rawUrl: string): boolean {
  const parsed = parseHost(rawUrl);
  if (!parsed) return false;
  const { host } = parsed;
  return (
    matchesDomain(host, "tiktok.com") ||
    matchesDomain(host, "tiktokv.com") ||
    matchesDomain(host, "douyin.com")
  );
}

/**
 * Extracts numeric TikTok Shop product_id when present in full PDP URLs.
 * e.g. https://shop.tiktok.com/view/product/1736270422342206747 -> "1736270422342206747"
 */
export function extractTikTokProductId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  const m1 = rawUrl.match(/\/product\/(\d{10,})/i);
  if (m1) return m1[1];
  const m2 = rawUrl.match(/[?&](?:product_id|productId)=(\d{10,})/i);
  if (m2) return m2[1];
  return null;
}

/**
 * Cleans a TikTok URL by removing trailing junk or whitespace
 */
export function cleanTikTokUrl(rawUrl: string): string {
  try {
    const extracted = extractUrlFromText(rawUrl);
    if (!extracted.startsWith("http://") && !extracted.startsWith("https://")) {
      return extracted;
    }
    const parsed = new URL(extracted);
    return parsed.toString();
  } catch {
    return extractUrlFromText(rawUrl);
  }
}

export type AccessTradeCreateLinkResult = {
  success: boolean;
  affiliateUrl: string;
  shortUrl?: string;
  message?: string;
  code?: string;
};

/**
 * Generates an official tracked TikTok Shop affiliate link via AccessTrade API (v2)
 */
export async function generateAccessTradeTikTokLink(
  productUrl: string,
  options?: {
    subId?: string;
    authToken?: string;
  }
): Promise<AccessTradeCreateLinkResult> {
  const cleanUrl = cleanTikTokUrl(productUrl);
  const token = options?.authToken || process.env.ACCESSTRADE_TOKEN;
  const subId = options?.subId ? formatSubIdForUser(options.subId) : "dealhoan";

  if (!token) {
    return {
      success: false,
      affiliateUrl: cleanUrl,
      message: "Chưa cấu hình ACCESSTRADE_TOKEN trong hệ thống",
    };
  }

  try {
    const endpoint = "https://api.accesstrade.vn/v2/tiktokshop_product_feeds/create_link";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Token ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        product_url: cleanUrl,
        sub_1: subId,
        utm_source: "dealhoan",
        utm_medium: "affiliate",
      }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        success: false,
        affiliateUrl: cleanUrl,
        message: `Lỗi kết nối AccessTrade API (HTTP ${res.status})`,
      };
    }

    const body = await res.json();
    if (body.status && body.data) {
      const affLink = body.data.short_link || body.data.aff_link || body.data;
      if (typeof affLink === "string" && affLink.startsWith("http")) {
        return {
          success: true,
          affiliateUrl: affLink,
          shortUrl: body.data.short_link || affLink,
          message: "Tạo link affiliate TikTok Shop thành công",
        };
      }
    }

    return {
      success: false,
      affiliateUrl: cleanUrl,
      message:
        body.message === "The link is not part of the campaign"
          ? "Sản phẩm này người bán chưa bật hoa hồng mở trên TikTok Shop"
          : (body.message || "Không thể tạo link tiếp thị cho sản phẩm này"),
      code: body.code,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Network error";
    return {
      success: false,
      affiliateUrl: cleanUrl,
      message: msg,
    };
  }
}

/**
 * Generates a clean, branded DealHoàn short link
 * e.g.:
 * - For Shopee product: https://dealhoan.vn/go?s=401425654.17054556097
 * - For other links: https://dealhoan.vn/go?url=...
 */
export function buildCustomShortUrl(
  rawUrl: string,
  options?: {
    baseUrl?: string;
    subId?: string;
    shopId?: string;
    itemId?: string;
  },
): string {
  let base = (options?.baseUrl || process.env.NEXT_PUBLIC_SITE_URL || "https://dealhoan.com").trim();
  if (!base.startsWith("http://") && !base.startsWith("https://")) {
    base = `https://${base}`;
  }
  const subId = options?.subId || "dealhoan";

  // If shopId and itemId are explicitly provided, immediately build standard /go?s=...
  if (options?.shopId && options?.itemId) {
    const shortUrl = new URL("/go", base);
    shortUrl.searchParams.set("s", `${options.shopId}.${options.itemId}`);
    if (subId && subId !== "dealhoan" && subId !== "calc") {
      shortUrl.searchParams.set("sub", subId);
    }
    return shortUrl.toString();
  }

  const cleanUrl = isTikTokUrl(rawUrl) ? cleanTikTokUrl(rawUrl) : cleanShopeeUrl(rawUrl);

  try {
    const u = new URL(cleanUrl.startsWith("http") ? cleanUrl : `https://${cleanUrl}`);
    const host = u.hostname.toLowerCase();

    // Check if it is a Shopee product
    if (host.includes("shopee.vn") || host.includes("shp.ee")) {
      const match1 = u.pathname.match(/\/product\/(\d+)\/(\d+)/i);
      const match2 = u.pathname.match(/-i\.(\d+)\.(\d+)/i);
      const match = match1 || match2;
      if (match) {
        const shopId = match[1];
        const itemId = match[2];
        const shortUrl = new URL("/go", base);
        shortUrl.searchParams.set("s", `${shopId}.${itemId}`);
        if (subId && subId !== "dealhoan" && subId !== "calc") {
          shortUrl.searchParams.set("sub", subId);
        }
        return shortUrl.toString();
      }
    }

    // Generic fallback for other URLs
    const shortUrl = new URL("/go", base);
    shortUrl.searchParams.set("url", cleanUrl);
    if (subId && subId !== "dealhoan" && subId !== "calc") {
      shortUrl.searchParams.set("sub", subId);
    }
    return shortUrl.toString();
  } catch {
    const shortUrl = new URL("/go", base);
    shortUrl.searchParams.set("url", rawUrl);
    return shortUrl.toString();
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Standardizes subId format for tracking user cashbacks.
 *
 * Shopee Affiliate only accepts letters and digits inside a sub_id and uses "-"
 * to split up to 5 sub_id levels. The old `u_{uuid}` format therefore broke:
 * "_" is rejected and the UUID's hyphens were split into sub_id1..sub_id5, so
 * conversion reports could not be matched back to the customer.
 *
 * Format: dh{uuid-without-hyphens} (e.g. dh1f162a518baa404eb16aca4e2d2c4b8d)
 */
export function formatSubIdForUser(userId?: string | null): string {
  if (!userId) return "dealhoan";
  const cleanId = userId.trim();
  if (!cleanId || cleanId === "calc" || cleanId === "dealhoan") return "dealhoan";
  const parsed = parseUserIdFromSubId(cleanId);
  if (parsed && UUID_PATTERN.test(parsed)) return `dh${parsed.replace(/-/g, "")}`;
  const alnum = cleanId.replace(/[^A-Za-z0-9]/g, "");
  if (!alnum) return "dealhoan";
  return (/^dh[A-Za-z0-9]+$/i.test(alnum) ? alnum : `dh${alnum}`).slice(0, 50);
}

/** Makes any tracking value safe for Shopee's alphanumeric sub_id field. */
export function toShopeeSubId(subId?: string | null): string {
  const clean = subId?.trim();
  if (!clean || clean === "dealhoan" || clean === "calc") return clean || "dealhoan";
  return formatSubIdForUser(clean);
}

/**
 * Extracts userId from a tracking subId string.
 * Handles dh{32 hex}, legacy u_{uuid}, raw {uuid}, legacy split reports
 * (sub_id1..5 joined by "-") and legacy short hex prefixes.
 */
export function parseUserIdFromSubId(subId?: string | null): string | null {
  if (!subId) return null;
  const clean = subId.trim();
  if (!clean || clean === "dealhoan" || clean === "calc") return null;
  // Shopee in-app share links emit `<16-17 digits or 32 hex>-AppS-<platform>-<build>` or `-AccS-...`.
  // That leading ID is a Shopee share token, NEVER a DealHoàn customer userId.
  if (/-(?:AppS|AccS)(?:-|$)/i.test(clean)) return null;
  const uuid = clean.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuid) return uuid[0].toLowerCase();
  // Shopee joins up to 5 sub_ids with "-" (e.g. "dh1f162a518baa404eb16aca4e2d2c4b8d----" or "-dh...").
  // Inspect all non-empty segments so DealHoàn user IDs in sub_id1..5 are matched reliably.
  const segments = clean.split("-").map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const match = seg.match(/^(?:dh|u_?)?([0-9a-f]{8,32})$/i);
    if (!match) continue;
    const hex = match[1].toLowerCase();
    // Require explicit dh/u_ prefix for non-first segments so numeric Shopee tags never false-match
    if (seg !== segments[0] && !/^(?:dh|u_?)/i.test(seg)) continue;
    if (hex.length === 32) {
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    return hex;
  }
  return null;
}

