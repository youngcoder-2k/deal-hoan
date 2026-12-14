import { extractUrlFromText } from "../affiliate";

const ADDLIVETAG_SHOPEE_PRODUCT_ENDPOINT =
  "https://data.addlivetag.com/product-data/product-data.php";
const ADDLIVETAG_TIKTOK_PRODUCT_ENDPOINT =
  "https://data.addlivetag.com/tiktok/product.php";
const ADDLIVETAG_SHOPEEFOOD_STORE_ENDPOINT =
  "https://data.addlivetag.com/shopeefood/store.php";

export function getAddLiveTagApiKey(): string {
  return process.env.ADDLIVETAG_API_KEY?.trim() || "";
}

export function isAddLiveTagConfigured(): boolean {
  return getAddLiveTagApiKey().length > 0;
}

export function extractShopeeItemIdFromUrl(rawUrl: string): string | null {
  try {
    const extracted = extractUrlFromText(rawUrl);
    const u = new URL(extracted.startsWith("http") ? extracted : `https://${extracted}`);
    if (u.searchParams.has("origin_link")) {
      const orig = u.searchParams.get("origin_link");
      if (orig) return extractShopeeItemIdFromUrl(decodeURIComponent(orig));
    }
    const mOpa = u.pathname.match(/\/(?:opaanlp|product)\/(\d+)\/(\d+)/i);
    if (mOpa?.[2]) return mOpa[2];
    const mSlug = u.pathname.match(/-i\.(\d+)\.(\d+)/i);
    if (mSlug?.[2]) return mSlug[2];
  } catch {
    // ignore malformed URL
  }
  return null;
}

export type AddLiveTagShopeeProductInfo = {
  itemId?: string | number;
  shopId?: string | number;
  catId?: string | number | null;
  catName?: string | null;
  catPath?: string[];
  catGroup?: string | null;
  productName?: string;
  shopName?: string;
  price?: number;
  sales?: number;
  imageUrl?: string;
  productLink?: string;
  originLink?: string;
  rating?: string | number;
  commission?: number;
  sellerComFinal?: number;
  shopeeComFinal?: number;
  sellerRatePercent?: number;
  shopeeRatePercent?: number;
  totalRatePercent?: number;
  isXtra?: boolean;
  isCapped?: boolean;
  isLimitCap?: boolean;
  cap?: number;
  latestPriceHistory?: {
    price?: number;
    originalPrice?: number;
    discountPercent?: number;
  };
};

export type AddLiveTagShopeeLookupResult = {
  name: string;
  price: number;
  originalPrice: number;
  imageUrl: string | null;
  seller?: string;
  isVerifiedPrice: boolean;
  commission?: number;
  sellerCommission: number;
  shopeeCommission: number;
  cashbackRate?: number;
  isCapped: boolean;
  isXtra: boolean;
  productLink?: string;
  shopId?: string;
  itemId?: string;
  rating?: string;
  categoryText?: string;
  platform: "Shopee";
  source: "addlivetag";
};

/**
 * Fetches live Shopee product price, category path, Xtra seller commission, and
 * Shopee commission from `data.addlivetag.com/product-data/product-data.php`.
 */
export async function lookupAddLiveTagShopeeProduct(
  rawUrl: string,
  options?: {
    discountPercentHint?: number | null;
    apiKey?: string;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<AddLiveTagShopeeLookupResult | null> {
  const apiKey = options?.apiKey ?? getAddLiveTagApiKey();
  if (!apiKey) return null;

  const cleanUrl = extractUrlFromText(rawUrl);
  if (!cleanUrl) return null;

  const extractedItemId = extractShopeeItemIdFromUrl(cleanUrl);
  const endpoint = new URL(ADDLIVETAG_SHOPEE_PRODUCT_ENDPOINT);
  if (extractedItemId) {
    endpoint.searchParams.set("item_id", extractedItemId);
  } else {
    endpoint.searchParams.set("url", cleanUrl);
  }

  const doFetch = options?.fetcher ?? fetch;
  try {
    const res = await doFetch(endpoint.toString(), {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
        Accept: "application/json",
        "User-Agent": "DealHoan/1.0",
      },
      signal: AbortSignal.timeout(options?.timeoutMs ?? 4500),
      cache: "no-store",
    });

    if (!res.ok) return null;

    const body = (await res.json().catch(() => null)) as {
      status?: string;
      productInfo?: AddLiveTagShopeeProductInfo;
    } | null;

    const info = body?.status === "success" ? body.productInfo : null;
    if (!info) return null;

    const name = String(info.productName || "").trim();
    const price = Math.round(Number(info.price));
    if (!name || !Number.isFinite(price) || price <= 0) return null;

    const sellerCommissionRaw = Number(info.sellerComFinal);
    const sellerCommission =
      Number.isFinite(sellerCommissionRaw) && sellerCommissionRaw >= 0
        ? Math.round(sellerCommissionRaw)
        : 0;

    const shopeeCommissionRaw = Number(info.shopeeComFinal);
    const shopeeCommission =
      Number.isFinite(shopeeCommissionRaw) && shopeeCommissionRaw >= 0
        ? Math.round(shopeeCommissionRaw)
        : 0;

    const totalComRaw = Number(info.commission);
    const commission =
      Number.isFinite(totalComRaw) && totalComRaw >= 0
        ? Math.round(totalComRaw)
        : sellerCommission + shopeeCommission > 0
          ? sellerCommission + shopeeCommission
          : undefined;

    const totalRateRaw = Number(info.totalRatePercent ?? info.shopeeRatePercent);
    const cashbackRate =
      commission === 0
        ? 0
        : Number.isFinite(totalRateRaw) && totalRateRaw > 0
          ? Number(totalRateRaw.toFixed(2))
          : commission && price > 0
            ? Number(((commission / price) * 100).toFixed(2))
            : undefined;

    const histOrig = Math.round(Number(info.latestPriceHistory?.originalPrice ?? 0));
    const discountHint = options?.discountPercentHint;
    let originalPrice = histOrig > price ? histOrig : price;
    if (originalPrice <= price) {
      if (discountHint && discountHint > 0 && discountHint < 90) {
        originalPrice = Math.round(price / (1 - discountHint / 100) / 1000) * 1000;
      } else {
        originalPrice = Math.round((price * 1.35) / 1000) * 1000;
      }
    }

    const productLinkRaw = String(info.productLink || info.originLink || "").trim();
    const productLink = productLinkRaw.startsWith("http") ? productLinkRaw : undefined;

    let shopId = info.shopId !== undefined && info.shopId !== null ? String(info.shopId).trim() : undefined;
    let itemId =
      info.itemId !== undefined && info.itemId !== null
        ? String(info.itemId).trim()
        : extractedItemId || undefined;

    if ((!shopId || !itemId) && productLink) {
      const m =
        productLink.match(/\/product\/(\d+)\/(\d+)/i) ||
        productLink.match(/-i\.(\d+)\.(\d+)/i);
      if (m) {
        shopId = shopId || m[1];
        itemId = itemId || m[2];
      }
    }

    const catParts: string[] = [];
    if (Array.isArray(info.catPath)) {
      for (const p of info.catPath) {
        if (typeof p === "string" && p.trim()) catParts.push(p.trim());
      }
    }
    if (typeof info.catName === "string" && info.catName.trim()) {
      catParts.push(info.catName.trim());
    }
    if (typeof info.catGroup === "string" && info.catGroup.trim()) {
      catParts.push(info.catGroup.trim());
    }
    const categoryText = catParts.length > 0 ? [...new Set(catParts)].join(" ") : undefined;

    const imageRaw = typeof info.imageUrl === "string" ? info.imageUrl.trim() : "";
    const imageUrl = imageRaw.startsWith("http") ? imageRaw : null;

    const ratingNum = Number(info.rating);
    const rating =
      Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum.toFixed(1) : undefined;

    return {
      name,
      price,
      originalPrice: originalPrice > price ? originalPrice : price,
      imageUrl,
      seller: info.shopName ? String(info.shopName).trim() : undefined,
      isVerifiedPrice: true,
      commission,
      sellerCommission,
      shopeeCommission,
      cashbackRate,
      isCapped: Boolean(info.isCapped || info.isLimitCap),
      isXtra: Boolean(info.isXtra),
      productLink,
      shopId,
      itemId,
      rating,
      categoryText,
      platform: "Shopee",
      source: "addlivetag",
    };
  } catch {
    return null;
  }
}

export type AddLiveTagTikTokProductInfo = {
  productId?: string | number;
  itemId?: string | number;
  productName?: string;
  shopName?: string;
  storeName?: string;
  price?: number;
  imageUrl?: string;
  productLink?: string;
  hasCommission?: boolean;
  commission?: number;
  commissionRatePercent?: number;
  commissionRateRaw?: number;
  stockStatus?: number;
};

export type AddLiveTagTikTokLookupResult = {
  productId: string;
  name: string;
  price: number;
  seller: string;
  imageUrl: string | null;
  commissionRatePercent: number;
  grossCommission: number;
  hasCommission: boolean;
  detailLink?: string;
};

/**
 * Fallback TikTok Shop product metadata lookup via `data.addlivetag.com/tiktok/product.php`.
 * Used ONLY when RioHub generates a valid affiliate link but `/partner/tiktok/affiliate/products`
 * has no cached metadata for the SKU.
 */
export async function lookupAddLiveTagTikTokProduct(
  rawUrlOrProductId: string,
  options?: {
    apiKey?: string;
    fetcher?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<AddLiveTagTikTokLookupResult | null> {
  const apiKey = options?.apiKey ?? getAddLiveTagApiKey();
  if (!apiKey) return null;

  const trimmed = String(rawUrlOrProductId || "").trim();
  if (!trimmed) return null;

  const endpoint = new URL(ADDLIVETAG_TIKTOK_PRODUCT_ENDPOINT);
  if (/^\d{10,}$/.test(trimmed)) {
    endpoint.searchParams.set("product_id", trimmed);
  } else {
    endpoint.searchParams.set("url", extractUrlFromText(trimmed) || trimmed);
  }

  const doFetch = options?.fetcher ?? fetch;
  try {
    const res = await doFetch(endpoint.toString(), {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
        Accept: "application/json",
        "User-Agent": "DealHoan/1.0",
      },
      signal: AbortSignal.timeout(options?.timeoutMs ?? 4500),
      cache: "no-store",
    });

    if (!res.ok) return null;

    const body = (await res.json().catch(() => null)) as {
      status?: string;
      productInfo?: AddLiveTagTikTokProductInfo;
    } | null;

    const info = body?.status === "success" ? body.productInfo : null;
    if (!info) return null;

    const name = String(info.productName || "").trim();
    const price = Math.round(Number(info.price ?? 0));
    if (!name && price <= 0) return null;

    const rateRaw = Number(info.commissionRatePercent);
    const rateFromBasis = Number(info.commissionRateRaw);
    const commissionRatePercent =
      Number.isFinite(rateRaw) && rateRaw > 0
        ? Number(rateRaw.toFixed(2))
        : Number.isFinite(rateFromBasis) && rateFromBasis >= 100
          ? Number((rateFromBasis / 100).toFixed(2))
          : 0;

    const commRaw = Math.round(Number(info.commission ?? 0));
    const grossCommission =
      Number.isFinite(commRaw) && commRaw > 0
        ? commRaw
        : price > 0 && commissionRatePercent > 0
          ? Math.round((price * commissionRatePercent) / 100)
          : 0;

    const imgRaw = typeof info.imageUrl === "string" ? info.imageUrl.trim() : "";

    return {
      productId: String(info.productId ?? info.itemId ?? "").trim(),
      name: name || "Sản phẩm TikTok Shop",
      price: Number.isFinite(price) && price > 0 ? price : 0,
      seller: String(info.shopName || info.storeName || "TikTok Shop").trim(),
      imageUrl: imgRaw.startsWith("http") ? imgRaw : null,
      commissionRatePercent,
      grossCommission,
      hasCommission: Boolean(info.hasCommission),
      detailLink:
        typeof info.productLink === "string" && info.productLink.startsWith("http")
          ? info.productLink
          : undefined,
    };
  } catch {
    return null;
  }
}

export type AddLiveTagShopeeFoodStoreResult = {
  restaurantId: string;
  deliveryId?: string;
  brandId: number;
  name: string;
  address?: string;
  imageUrl: string | null;
  webUrl?: string;
  hasContract: boolean;
};

/**
 * Fetches cached ShopeeFood store profile (real brand_id, name, logo) by numeric restaurant_id
 * from `https://data.addlivetag.com/shopeefood/store.php`.
 * Returns null gracefully when the restaurant is not yet indexed or network fails.
 */
export async function lookupAddLiveTagShopeeFoodStore(
  restaurantId: string | number,
  options?: {
    fetcher?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<AddLiveTagShopeeFoodStoreResult | null> {
  const cleanId = String(restaurantId ?? "").trim();
  if (!/^\d+$/.test(cleanId) || Number(cleanId) <= 0) return null;

  const endpoint = new URL(ADDLIVETAG_SHOPEEFOOD_STORE_ENDPOINT);
  endpoint.searchParams.set("restaurant_id", cleanId);

  const doFetch = options?.fetcher ?? fetch;
  try {
    const res = await doFetch(endpoint.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "DealHoan/1.0",
      },
      signal: AbortSignal.timeout(options?.timeoutMs ?? 2000),
      cache: "no-store",
    });
    if (!res.ok) return null;

    const body = (await res.json().catch(() => null)) as {
      status?: string;
      count?: number;
      data?: Array<{
        delivery_id?: number | string;
        restaurant_id?: number | string;
        brand_id?: number | string;
        name?: string;
        address?: string;
        url?: string;
        logo_mms_img_id?: string;
        banner_mms_img_id?: string;
        has_contract?: boolean;
      }>;
    } | null;

    if (body?.status !== "ok" || !Array.isArray(body.data) || body.data.length === 0) {
      return null;
    }

    const row =
      body.data.find((d) => String(d?.restaurant_id ?? "") === cleanId) || body.data[0];
    if (!row) return null;

    const brandNum = Number(row.brand_id ?? 0);
    const brandId = Number.isFinite(brandNum) && brandNum > 0 ? Math.trunc(brandNum) : 0;
    const imgId = String(row.logo_mms_img_id || row.banner_mms_img_id || "").trim();
    const imageUrl = imgId
      ? imgId.startsWith("http")
        ? imgId
        : `https://down-vn.img.susercontent.com/${imgId}`
      : null;

    return {
      restaurantId: cleanId,
      deliveryId: row.delivery_id !== undefined && row.delivery_id !== null ? String(row.delivery_id) : undefined,
      brandId,
      name: String(row.name || "").trim(),
      address: typeof row.address === "string" && row.address.trim() ? row.address.trim() : undefined,
      imageUrl,
      webUrl: typeof row.url === "string" && row.url.startsWith("http") ? row.url : undefined,
      hasContract: Boolean(row.has_contract),
    };
  } catch {
    return null;
  }
}
