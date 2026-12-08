/**
 * Pure client-safe constants, types, and time/search utilities shared between
 * server deal engines and client UI components (never imports next/server or next/cache).
 */

export const FLASH_SALE_SLOTS = [
  "00:00",
  "02:00",
  "09:00",
  "12:00",
  "15:00",
  "17:00",
  "19:00",
  "21:00",
] as const;

export type FlashDealTier = "all" | "1k" | "9k" | "29k" | "99k" | "deep";
export type FlashDealSort = "hot" | "price_asc" | "discount_desc" | "stock_desc" | "random";

export type FlashDealItem = {
  id: string;
  itemId: string;
  shopId: string;
  title: string;
  imageUrl: string;
  productUrl: string;
  shopName: string | null;
  price: number;
  originalPrice: number;
  discountPercent: number;
  amount: number;
  sold: number;
  saleTime: number;
  saleDate: string; // "DD/MM"
  saleSlot: string; // "HH:MM"
  timeRaw: string;
};

export type FlashDealsQueryParams = {
  date?: string; // "today" | "all" | "DD/MM"
  slot?: string; // "all" | "HH:MM"
  tier?: FlashDealTier;
  minAmount?: number;
  q?: string;
  sort?: FlashDealSort;
  seed?: number;
  page?: number;
  limit?: number;
  nowMs?: number;
};

export type FlashDealsQueryResult = {
  items: FlashDealItem[];
  total: number;
  totalInFeed: number;
  totalForDate: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  activeDate: string; // "DD/MM" or "all"
  todayDate: string; // Vietnam today "DD/MM"
  availableDates: { date: string; count: number }[];
  availableSlots: string[];
  slotCounts: Record<string, number>;
  tierCounts: Record<FlashDealTier, number>;
  updatedAt: string;
  stale: boolean;
};

const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh UTC+7 (no DST)

/** Strips Vietnamese diacritics and lowercases for forgiving keyword search. */
export function normalizeVietnameseSearch(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function getVietnamNowParts(nowMs = Date.now()) {
  const vn = new Date(nowMs + VN_OFFSET_MS);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth() + 1;
  const day = vn.getUTCDate();
  const hour = vn.getUTCHours();
  const minute = vn.getUTCMinutes();
  const second = vn.getUTCSeconds();
  const dateStr = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    minutesOfDay: hour * 60 + minute,
  };
}

export function slotToMinutes(slot: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(slot.trim());
  if (!match) return 9999;
  return Number(match[1]) * 60 + Number(match[2]);
}
