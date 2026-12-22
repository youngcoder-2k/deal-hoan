import { unstable_cache } from "next/cache";
import { runInBackground } from "@/lib/cache/next-runtime";
import { buildSignedGoPath } from "@/lib/security/go-token";
import {
  FLASH_SALE_SLOTS,
  getFlashSlotSchedule,
  getVietnamNowParts,
  normalizeVietnameseSearch,
  pickNearbySlots,
  slotToMinutes,
  type FlashDealItem,
  type FlashDealSort,
  type FlashDealTier,
  type FlashDealsQueryParams,
  type FlashDealsQueryResult,
} from "@/lib/deals/flash-deals-shared";

export {
  FLASH_SALE_SLOTS,
  getVietnamNowParts,
  normalizeVietnameseSearch,
  slotToMinutes,
  type FlashDealItem,
  type FlashDealSort,
  type FlashDealTier,
  type FlashDealsQueryParams,
  type FlashDealsQueryResult,
};

/**
 * Server-side Flash Sale 1K / 9K / 29K feed powered by AddLiveTag's live deal API.
 * Caches, normalizes, filters, sorts, and paginates ~6,000 live Shopee flash deals
 * server-side so browsers only receive lightweight paginated JSON slices.
 */

export type RawAddLiveTagDeal = {
  id?: number | string;
  src_id?: string | null;
  img?: string | null;
  title?: string | null;
  link?: string | null;
  shop_name?: string | null;
  price?: number | string | null;
  original_price?: number | string | null;
  percent?: number | string | null;
  amount?: number | string | null;
  sold?: number | string | null;
  sale_time?: number | string | null;
  time_raw?: string | null;
  sale_date?: string | null;
  sale_slot?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  itemid?: number | string | null;
  shopid?: number | string | null;
};

type IndexedFlashDeal = FlashDealItem & {
  _search: string;
};

const UPSTREAM_DEALS_URL =
  process.env.ADDLIVETAG_DEALS_URL || "https://addlivetag.com/api/data_dealxk.php";

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes fresh
const STALE_TTL_MS = 30 * 60 * 1000; // Serve stale immediately for up to 30 minutes while refreshing in background

type FeedCache = {
  items: IndexedFlashDeal[];
  fetchedAt: number;
};

let feedCache: FeedCache | null = null;
let inFlightFetch: Promise<FeedCache> | null = null;

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim();
    if (!cleaned) return 0;
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function normalizeImageUrl(rawImg?: string | null): string {
  const value = String(rawImg ?? "").trim();
  if (!value) return "";
  if (value.startsWith("https://")) return value;
  if (value.startsWith("http://")) return `https://${value.slice(7)}`;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^[a-z0-9_-]+(\.[a-z0-9]+)?$/i.test(value)) {
    return `https://down-vn.img.susercontent.com/file/${value}`;
  }
  return value;
}

function normalizeProductUrl(raw: RawAddLiveTagDeal, shopId: string, itemId: string): string {
  if (shopId && itemId && /^\d+$/.test(shopId) && /^\d+$/.test(itemId)) {
    return `https://shopee.vn/product/${shopId}/${itemId}`;
  }
  const rawLink = String(raw.link ?? "").trim();
  if (rawLink.startsWith("https://") || rawLink.startsWith("http://")) {
    return rawLink;
  }
  return "";
}

function normalizeSlot(rawSlot?: string | null, timeRaw?: string | null): string {
  const s = String(rawSlot ?? "").trim();
  const m1 = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m1) {
    return `${m1[1].padStart(2, "0")}:${m1[2]}`;
  }
  const m2 = /(\d{1,2}):(\d{2})/.exec(String(timeRaw ?? ""));
  if (m2) {
    return `${m2[1].padStart(2, "0")}:${m2[2]}`;
  }
  return "00:00";
}

function normalizeDate(rawDate?: string | null, timeRaw?: string | null, saleTimeSec = 0): string {
  const d = String(rawDate ?? "").trim();
  const m1 = /^(\d{1,2})\/(\d{1,2})$/.exec(d);
  if (m1) {
    return `${m1[1].padStart(2, "0")}/${m1[2].padStart(2, "0")}`;
  }
  const m2 = /(\d{1,2})\/(\d{1,2})/.exec(String(timeRaw ?? ""));
  if (m2) {
    return `${m2[1].padStart(2, "0")}/${m2[2].padStart(2, "0")}`;
  }
  if (saleTimeSec > 0) {
    return getVietnamNowParts(saleTimeSec * 1000).dateStr;
  }
  return getVietnamNowParts().dateStr;
}

/**
 * Normalizes one raw AddLiveTag deal record and guards against upstream anomalies
 * (such as `percent` > 100%, null `shop_name`, or `original_price` <= `price`).
 */
export function normalizeFlashDealItem(raw: RawAddLiveTagDeal): FlashDealItem | null {
  const title = String(raw.title ?? "").trim();
  if (!title) return null;

  const price = Math.round(toNumber(raw.price));
  if (price <= 0) return null;

  const shopId = raw.shopid != null ? String(raw.shopid).trim() : "";
  const itemId = raw.itemid != null ? String(raw.itemid).trim() : "";
  const productUrl = normalizeProductUrl(raw, shopId, itemId);
  if (!productUrl) return null;

  const rawOriginal = Math.round(toNumber(raw.original_price));
  const rawPercent = toNumber(raw.percent);

  let originalPrice = rawOriginal > price ? rawOriginal : 0;
  let discountPercent = 0;

  if (originalPrice > price) {
    discountPercent = Math.min(99, Math.max(1, Math.round((1 - price / originalPrice) * 100)));
  } else if (rawPercent > 0 && rawPercent < 100) {
    discountPercent = Math.min(99, Math.max(1, Math.round(rawPercent)));
    // Keep originalPrice = 0 when upstream didn't supply a higher original_price
    originalPrice = 0;
  }

  const saleTime = Math.max(0, Math.round(toNumber(raw.sale_time)));
  const timeRaw = String(raw.time_raw ?? "").trim();
  const saleSlot = normalizeSlot(raw.sale_slot, timeRaw);
  const saleDate = normalizeDate(raw.sale_date, timeRaw, saleTime);
  const amount = Math.max(0, Math.round(toNumber(raw.amount)));
  const sold = Math.max(0, Math.round(toNumber(raw.sold)));
  const rawShopName = typeof raw.shop_name === "string" ? raw.shop_name.trim() : "";
  const shopName = rawShopName && rawShopName.toLowerCase() !== "null" ? rawShopName : null;

  const id =
    raw.id != null && String(raw.id).trim()
      ? String(raw.id).trim()
      : `${saleDate}_${saleSlot}_${shopId}_${itemId}`;

  return {
    id,
    itemId,
    shopId,
    title,
    imageUrl: normalizeImageUrl(raw.img),
    productUrl,
    shopName,
    price,
    originalPrice,
    discountPercent,
    amount,
    sold,
    saleTime,
    saleDate,
    saleSlot,
    timeRaw: timeRaw || `${saleDate} Khung: ${saleSlot}`,
  };
}

function indexDeals(rawList: RawAddLiveTagDeal[]): IndexedFlashDeal[] {
  const deduped = new Map<string, IndexedFlashDeal>();
  for (const raw of rawList) {
    const item = normalizeFlashDealItem(raw);
    if (!item) continue;
    const dedupeKey = item.itemId
      ? `${item.saleDate}_${item.saleSlot}_${item.itemId}`
      : item.id;
    const existing = deduped.get(dedupeKey);
    if (
      !existing ||
      item.price < existing.price ||
      (item.price === existing.price && item.amount > existing.amount)
    ) {
      deduped.set(dedupeKey, {
        ...item,
        _search: normalizeVietnameseSearch(`${item.title} ${item.shopName ?? ""}`),
      });
    }
  }
  return Array.from(deduped.values());
}

/** Deterministic seeded PRNG (Mulberry32) so "Ngẫu nhiên" keeps stable pagination per seed. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function matchesTier(item: FlashDealItem, tier: FlashDealTier): boolean {
  switch (tier) {
    case "1k":
      return item.price <= 1500;
    case "9k":
      return item.price <= 9500;
    case "29k":
      return item.price <= 29500;
    case "99k":
      return item.price <= 99500;
    case "deep":
      return item.discountPercent >= 50;
    case "all":
    default:
      return true;
  }
}

function getSlotStatusRank(slot: string, nowMinutes: number): number {
  const slotMin = slotToMinutes(slot);
  // Active window: started within last 2 hours, or next upcoming slot today
  if (slotMin <= nowMinutes && nowMinutes - slotMin < 120) return 0; // đang diễn ra
  if (slotMin > nowMinutes) return 1; // sắp mở
  return 2; // đã qua trong ngày
}

function computeHotScore(item: FlashDealItem, nowMinutes: number, isToday: boolean): number {
  let score = 0;
  if (isToday) {
    const rank = getSlotStatusRank(item.saleSlot, nowMinutes);
    if (rank === 0) score += 260;
    else if (rank === 1) score += 180;
    else score += 40;
  }
  if (item.price <= 1500) score += 140;
  else if (item.price <= 9500) score += 110;
  else if (item.price <= 29500) score += 75;
  else if (item.price <= 99500) score += 35;

  score += item.discountPercent * 2.2;
  if (item.amount >= 50) score += 25;
  else if (item.amount >= 10) score += 12;
  else if (item.amount === 0) score -= 20;

  return score;
}

function stripIndex(item: IndexedFlashDeal): FlashDealItem {
  const { _search: _omit, ...clean } = item;
  void _omit;
  return clean;
}

/**
 * Pure filter/sort/paginate engine (exported directly for unit tests).
 */
export function filterAndPaginateFlashDeals(
  allDeals: (FlashDealItem | IndexedFlashDeal)[],
  params: FlashDealsQueryParams = {},
  meta?: { updatedAt?: string; stale?: boolean }
): FlashDealsQueryResult {
  const nowMs = params.nowMs ?? Date.now();
  const vnNow = getVietnamNowParts(nowMs);
  const todayDate = vnNow.dateStr;

  const allIndexed =
    allDeals.length === 0 ||
    allDeals.every((item) => "_search" in item && typeof item._search === "string");
  const indexed: IndexedFlashDeal[] = allIndexed
    ? (allDeals as IndexedFlashDeal[])
    : allDeals.map((item) =>
        "_search" in item && typeof item._search === "string"
          ? item
          : { ...item, _search: normalizeVietnameseSearch(`${item.title} ${item.shopName ?? ""}`) }
      );

  // Build available dates ordered freshest-first by max saleTime
  const dateStats = new Map<string, { count: number; maxTime: number }>();
  for (const item of indexed) {
    const entry = dateStats.get(item.saleDate);
    if (!entry) {
      dateStats.set(item.saleDate, { count: 1, maxTime: item.saleTime });
    } else {
      entry.count += 1;
      if (item.saleTime > entry.maxTime) entry.maxTime = item.saleTime;
    }
  }
  const availableDates = Array.from(dateStats.entries())
    .sort((a, b) => b[1].maxTime - a[1].maxTime || b[0].localeCompare(a[0]))
    .map(([date, info]) => ({ date, count: info.count }));

  // Resolve requested date ("today" -> VN today if present, else freshest available date)
  const rawDate = (params.date || "today").trim();
  let activeDate: string;
  if (rawDate === "all") {
    activeDate = "all";
  } else if (rawDate === "today") {
    const hasToday = availableDates.some((d) => d.date === todayDate);
    activeDate = hasToday ? todayDate : (availableDates[0]?.date ?? todayDate);
  } else if (availableDates.some((d) => d.date === rawDate)) {
    activeDate = rawDate;
  } else {
    activeDate = availableDates[0]?.date ?? todayDate;
  }

  const dateSlice =
    activeDate === "all"
      ? indexed
      : indexed.filter((item) => item.saleDate === activeDate);

  // Slot counts for the active date slice
  const slotSet = new Set<string>(FLASH_SALE_SLOTS);
  const slotCounts: Record<string, number> = {};
  for (const s of FLASH_SALE_SLOTS) slotCounts[s] = 0;
  for (const item of dateSlice) {
    slotSet.add(item.saleSlot);
    slotCounts[item.saleSlot] = (slotCounts[item.saleSlot] || 0) + 1;
  }
  const allAvailableSlots = Array.from(slotSet).sort((a, b) => slotToMinutes(a) - slotToMinutes(b));
  const isViewingToday = activeDate === todayDate;
  const schedule = getFlashSlotSchedule(allAvailableSlots, slotCounts, nowMs, isViewingToday);

  // Filter by slot ("auto" resolves to current active Vietnam time slot with deals), minAmount, keyword search
  const rawSlot = (params.slot || "all").trim();
  const requestedSlot =
    rawSlot === "auto"
      ? activeDate === "all"
        ? "all"
        : schedule.defaultSelectedSlot
      : rawSlot;

  // On today's view, keep ONLY [previous, current, upcoming] slots (drop expired morning/far-future slots)
  const populatedSlots = allAvailableSlots.filter((s) => (slotCounts[s] || 0) > 0);
  const availableSlots = isViewingToday
    ? pickNearbySlots(
        populatedSlots.length > 0 ? populatedSlots : allAvailableSlots,
        schedule.activeSlot,
        requestedSlot
      )
    : allAvailableSlots;
  const nearbySlotSet = new Set(availableSlots);
  const scopedDateSlice =
    isViewingToday && nearbySlotSet.size > 0
      ? dateSlice.filter((item) => nearbySlotSet.has(item.saleSlot))
      : dateSlice;

  const minAmount = Math.max(0, Number(params.minAmount || 0));
  const queryNorm = normalizeVietnameseSearch(params.q || "");
  const queryTokens = queryNorm ? queryNorm.split(" ").filter(Boolean) : [];

  const preTierSlice = (requestedSlot === "all" ? scopedDateSlice : dateSlice).filter((item) => {
    if (requestedSlot !== "all" && item.saleSlot !== requestedSlot) return false;
    if (minAmount > 0 && item.amount < minAmount) return false;
    if (queryTokens.length > 0) {
      for (const token of queryTokens) {
        if (!item._search.includes(token)) return false;
      }
    }
    return true;
  });

  // Compute tier counts on preTierSlice so chips stay accurate under slot/search filters
  const tierCounts: Record<FlashDealTier, number> = {
    all: preTierSlice.length,
    "1k": 0,
    "9k": 0,
    "29k": 0,
    "99k": 0,
    deep: 0,
  };
  for (const item of preTierSlice) {
    if (item.price <= 1500) tierCounts["1k"] += 1;
    if (item.price <= 9500) tierCounts["9k"] += 1;
    if (item.price <= 29500) tierCounts["29k"] += 1;
    if (item.price <= 99500) tierCounts["99k"] += 1;
    if (item.discountPercent >= 50) tierCounts.deep += 1;
  }

  const tier: FlashDealTier =
    params.tier && ["all", "1k", "9k", "29k", "99k", "deep"].includes(params.tier)
      ? params.tier
      : "all";

  const filtered = tier === "all" ? [...preTierSlice] : preTierSlice.filter((item) => matchesTier(item, tier));

  // Sort
  const sort: FlashDealSort =
    params.sort && ["hot", "price_asc", "discount_desc", "stock_desc", "random"].includes(params.sort)
      ? params.sort
      : "hot";

  if (sort === "price_asc") {
    filtered.sort(
      (a, b) =>
        a.price - b.price ||
        b.discountPercent - a.discountPercent ||
        b.amount - a.amount
    );
  } else if (sort === "discount_desc") {
    filtered.sort(
      (a, b) =>
        b.discountPercent - a.discountPercent ||
        a.price - b.price ||
        b.amount - a.amount
    );
  } else if (sort === "stock_desc") {
    filtered.sort(
      (a, b) =>
        b.amount - a.amount ||
        b.discountPercent - a.discountPercent ||
        a.price - b.price
    );
  } else if (sort === "random") {
    const seed = Number.isFinite(params.seed) && (params.seed ?? 0) > 0
      ? Math.floor(params.seed as number)
      : Math.floor(nowMs / (1000 * 60 * 5));
    const rand = mulberry32(seed);
    for (let i = filtered.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = filtered[i];
      filtered[i] = filtered[j];
      filtered[j] = tmp;
    }
  } else {
    const isToday = activeDate === todayDate;
    const scored = filtered.map((item) => ({
      item,
      score: computeHotScore(item, vnNow.minutesOfDay, isToday),
    }));
    scored.sort((a, b) => {
      const scoreDiff = b.score - a.score;
      if (scoreDiff !== 0) return scoreDiff;
      return a.item.price - b.item.price || b.item.amount - a.item.amount;
    });
    for (let i = 0; i < scored.length; i++) {
      filtered[i] = scored[i].item;
    }
  }

  // Paginate
  const limit = Math.min(60, Math.max(1, Math.floor(Number(params.limit) || 24)));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number(params.page) || 1)));
  const start = (page - 1) * limit;
  const pageItems = filtered.slice(start, start + limit).map((item) => {
    const clean = stripIndex(item);
    return {
      ...clean,
      goUrl: buildSignedGoPath({ url: clean.productUrl, productName: clean.title }),
    };
  });

  return {
    items: pageItems,
    total,
    totalInFeed: indexed.length,
    totalForDate: scopedDateSlice.length,
    page,
    limit,
    totalPages,
    hasMore: page < totalPages,
    activeDate,
    todayDate,
    resolvedSlot: requestedSlot,
    availableDates,
    availableSlots,
    slotCounts,
    tierCounts,
    updatedAt: meta?.updatedAt ?? new Date(nowMs).toISOString(),
    stale: Boolean(meta?.stale),
  };
}

async function fetchUpstreamFeed(fetcher: typeof fetch = fetch): Promise<FeedCache> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "DealHoan/1.0 (+https://dealhoan.com)",
  };
  if (process.env.ADDLIVETAG_API_KEY) {
    headers["X-API-Key"] = process.env.ADDLIVETAG_API_KEY;
  }

  const res = await fetcher(UPSTREAM_DEALS_URL, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`AddLiveTag API HTTP ${res.status}`);
  }

  const data = (await res.json()) as unknown;
  const rawList: RawAddLiveTagDeal[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { data?: unknown })?.data)
      ? ((data as { data: RawAddLiveTagDeal[] }).data)
      : [];

  const items = indexDeals(rawList);
  return {
    items,
    fetchedAt: Date.now(),
  };
}

function isDefaultLandingQuery(params: FlashDealsQueryParams): boolean {
  const date = (params.date || "today").trim();
  const slot = (params.slot || "all").trim();
  const tier = params.tier || "all";
  const sort = params.sort || "hot";
  const q = (params.q || "").trim();
  const minAmount = Math.max(0, Number(params.minAmount || 0));
  const page = Math.floor(Number(params.page) || 1);
  const limit = Math.floor(Number(params.limit) || 24);

  return (
    date === "today" &&
    (slot === "auto" || slot === "all") &&
    tier === "all" &&
    sort === "hot" &&
    !q &&
    minAmount === 0 &&
    page === 1 &&
    limit === 24 &&
    params.seed == null &&
    params.nowMs == null
  );
}

async function refreshFeedCache(fetcher?: typeof fetch): Promise<FeedCache> {
  if (!inFlightFetch) {
    inFlightFetch = fetchUpstreamFeed(fetcher)
      .then((next) => {
        if (next.items.length > 0 || !feedCache) {
          feedCache = next;
        }
        return next;
      })
      .finally(() => {
        inFlightFetch = null;
      });
  }
  return inFlightFetch;
}

const getCachedDefaultFlashDeals = unstable_cache(
  async (slotMode: "auto" | "all"): Promise<FlashDealsQueryResult> => {
    const now = Date.now();
    try {
      const fresh =
        feedCache && now - feedCache.fetchedAt < CACHE_TTL_MS
          ? feedCache
          : await refreshFeedCache();
      const active = fresh.items.length > 0 || !feedCache ? fresh : feedCache;
      const isStale = active !== fresh;
      return filterAndPaginateFlashDeals(
        active.items,
        { date: "today", slot: slotMode, tier: "all", sort: "hot", page: 1, limit: 24 },
        { updatedAt: new Date(active.fetchedAt).toISOString(), stale: isStale }
      );
    } catch (err) {
      console.warn("[flash-deals] upstream fetch failed:", err instanceof Error ? err.message : err);
      if (feedCache) {
        return filterAndPaginateFlashDeals(
          feedCache.items,
          { date: "today", slot: slotMode, tier: "all", sort: "hot", page: 1, limit: 24 },
          { updatedAt: new Date(feedCache.fetchedAt).toISOString(), stale: true }
        );
      }
      return filterAndPaginateFlashDeals(
        [],
        { date: "today", slot: slotMode, tier: "all", sort: "hot", page: 1, limit: 24 },
        { updatedAt: new Date(now).toISOString(), stale: true }
      );
    }
  },
  ["flash-deals-default-v2"],
  { revalidate: 120 }
);

/**
 * Fetches & caches the full live AddLiveTag deal dataset on the server, then
 * filters, sorts, and paginates according to query params.
 */
export async function queryFlashDeals(
  params: FlashDealsQueryParams = {},
  options?: { forceRefresh?: boolean; fetcher?: typeof fetch }
): Promise<FlashDealsQueryResult> {
  const now = Date.now();
  const canUseMemory = !options?.forceRefresh && feedCache !== null;
  const ageMs = feedCache ? now - feedCache.fetchedAt : Infinity;

  // 1. Fresh in-memory hit (~3ms)
  if (canUseMemory && ageMs < CACHE_TTL_MS && feedCache) {
    return filterAndPaginateFlashDeals(feedCache.items, params, {
      updatedAt: new Date(feedCache.fetchedAt).toISOString(),
      stale: false,
    });
  }

  // 2. Stale-While-Revalidate in-memory hit (serve instantly, refresh in background)
  if (canUseMemory && !options?.fetcher && ageMs < STALE_TTL_MS && feedCache) {
    const staleCache = feedCache;
    runInBackground(() => refreshFeedCache());
    return filterAndPaginateFlashDeals(staleCache.items, params, {
      updatedAt: new Date(staleCache.fetchedAt).toISOString(),
      stale: false,
    });
  }

  // 3. Cold lambda default landing slice via cross-instance Next.js Data Cache (~15KB, 120s TTL)
  if (!options?.forceRefresh && !options?.fetcher && isDefaultLandingQuery(params)) {
    try {
      const slotMode: "auto" | "all" = params.slot === "auto" ? "auto" : "all";
      const cachedSlice = await getCachedDefaultFlashDeals(slotMode);
      const cachedUpdatedMs = Date.parse(cachedSlice.updatedAt);
      const cachedAgeMs = Number.isFinite(cachedUpdatedMs) ? now - cachedUpdatedMs : Infinity;
      const vnToday = getVietnamNowParts(now).dateStr;
      const isSameVnDay = cachedSlice.todayDate === vnToday;
      const expectedSlot =
        slotMode === "auto"
          ? getFlashSlotSchedule(
              cachedSlice.availableSlots,
              cachedSlice.slotCounts,
              now,
              cachedSlice.activeDate === vnToday
            ).defaultSelectedSlot
          : "all";
      const isSameActiveSlot = (cachedSlice.resolvedSlot ?? "all") === expectedSlot;

      // Warm full in-memory feed in background so subsequent filter/search clicks stay instant
      if (!feedCache && !inFlightFetch) {
        runInBackground(() => refreshFeedCache());
      }
      // Reject stale Data Cache SWR entries older than STALE_TTL_MS, from a previous VN day, or after a slot rollover
      if (
        cachedSlice.items.length > 0 &&
        cachedAgeMs < STALE_TTL_MS &&
        isSameVnDay &&
        isSameActiveSlot
      ) {
        return cachedSlice;
      }
    } catch {
      // Outside Next.js request/cache context (e.g. unit tests) -> fall through to direct fetch
    }
  }

  let activeCache: FeedCache | null = null;
  let stale = false;

  try {
    activeCache = await refreshFeedCache(options?.fetcher);
    if (activeCache.items.length === 0 && feedCache && feedCache.items.length > 0) {
      activeCache = feedCache;
      stale = true;
    }
  } catch (err) {
    console.warn("[flash-deals] upstream fetch failed:", err instanceof Error ? err.message : err);
    if (feedCache) {
      activeCache = feedCache;
      stale = true;
    } else {
      return filterAndPaginateFlashDeals([], params, {
        updatedAt: new Date(now).toISOString(),
        stale: true,
      });
    }
  }

  return filterAndPaginateFlashDeals(activeCache.items, params, {
    updatedAt: new Date(activeCache.fetchedAt).toISOString(),
    stale,
  });
}
