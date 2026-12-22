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
  goUrl?: string;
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
  resolvedSlot?: string; // Actual slot applied after resolving "auto"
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

/**
 * Keeps ONLY the 3-slot window [previous, current, upcoming] around `activeSlot`
 * so users immediately see the relevant slots without scrolling past expired ones.
 */
export function pickNearbySlots(
  slots: readonly string[],
  activeSlot: string,
  extraSlot?: string
): string[] {
  const valid = Array.from(
    new Set(slots.filter((s) => slotToMinutes(s) < 9999))
  ).sort((a, b) => slotToMinutes(a) - slotToMinutes(b));
  if (valid.length === 0) return [];

  const activeMin = slotToMinutes(activeSlot);
  let curIdx = valid.indexOf(activeSlot);
  if (curIdx === -1) {
    for (let i = valid.length - 1; i >= 0; i--) {
      if (slotToMinutes(valid[i]) <= activeMin) {
        curIdx = i;
        break;
      }
    }
  }

  const picked = new Set<string>();
  if (curIdx === -1) {
    for (const s of valid.slice(0, 2)) picked.add(s);
  } else {
    if (curIdx > 0) picked.add(valid[curIdx - 1]);
    picked.add(valid[curIdx]);
    if (curIdx + 1 < valid.length) picked.add(valid[curIdx + 1]);
  }

  if (
    extraSlot &&
    extraSlot !== "all" &&
    extraSlot !== "auto" &&
    slotToMinutes(extraSlot) < 9999 &&
    valid.includes(extraSlot)
  ) {
    picked.add(extraSlot);
  }

  return Array.from(picked).sort((a, b) => slotToMinutes(a) - slotToMinutes(b));
}

export interface FlashSlotSchedule {
  activeSlot: string;
  defaultSelectedSlot: string;
  nextSlot: string;
  secondsUntilNext: number;
  hh: string;
  mm: string;
  ss: string;
  clock: string;
  todayDate: string;
  nowMinutes: number;
}

/**
 * Computes the current live Flash Sale slot, next upcoming slot countdown, and
 * best default selected slot in Asia/Ho_Chi_Minh (UTC+7) using actual populated
 * upstream slots merged with standard Shopee Flash Sale slots.
 */
export function getFlashSlotSchedule(
  availableSlots: readonly string[] = FLASH_SALE_SLOTS,
  slotCounts: Record<string, number> = {},
  nowMs = Date.now(),
  isViewingToday = true
): FlashSlotSchedule {
  const vn = getVietnamNowParts(nowMs);
  const nowSec = vn.hour * 3600 + vn.minute * 60 + vn.second;

  const populatedSlots = Array.from(
    new Set(availableSlots.filter((s) => (slotCounts[s] ?? 0) > 0 && slotToMinutes(s) < 9999))
  ).sort((a, b) => slotToMinutes(a) - slotToMinutes(b));

  const timelineSlots = Array.from(
    new Set([
      ...FLASH_SALE_SLOTS,
      ...availableSlots.filter((s) => slotToMinutes(s) < 9999),
    ])
  ).sort((a, b) => slotToMinutes(a) - slotToMinutes(b));

  let activeSlot: string = timelineSlots[0] ?? FLASH_SALE_SLOTS[0];
  let nextSlot: string = timelineSlots[0] ?? FLASH_SALE_SLOTS[0];
  let secondsUntilNext = 0;

  for (let i = 0; i < timelineSlots.length; i++) {
    const slotSec = slotToMinutes(timelineSlots[i]) * 60;
    if (slotSec <= nowSec) {
      activeSlot = timelineSlots[i];
    }
    if (slotSec > nowSec) {
      nextSlot = timelineSlots[i];
      secondsUntilNext = slotSec - nowSec;
      break;
    }
  }

  if (secondsUntilNext === 0) {
    nextSlot = timelineSlots[0] ?? FLASH_SALE_SLOTS[0];
    secondsUntilNext = 24 * 3600 - nowSec;
  }

  // Pick best default slot so landing immediately shows the active time slot (never empty when deals exist)
  let defaultSelectedSlot = "all";
  if (populatedSlots.length > 0) {
    if (isViewingToday) {
      if ((slotCounts[activeSlot] ?? 0) > 0) {
        defaultSelectedSlot = activeSlot;
      } else {
        const latestStarted = [...populatedSlots]
          .reverse()
          .find((s) => slotToMinutes(s) * 60 <= nowSec);
        const nextUpcoming = populatedSlots.find((s) => slotToMinutes(s) * 60 > nowSec);
        // Prefer nearest upcoming slot if no active slot started within the last 3 hours
        if (
          latestStarted &&
          nowSec - slotToMinutes(latestStarted) * 60 <= 3 * 3600
        ) {
          defaultSelectedSlot = latestStarted;
        } else {
          defaultSelectedSlot = nextUpcoming ?? latestStarted ?? populatedSlots[0];
        }
      }
    } else {
      // Viewing a future/past date (e.g. tomorrow's 00:00/02:00) -> pick its first populated slot
      defaultSelectedSlot = populatedSlots[0];
    }
  }

  const hh = String(Math.floor(secondsUntilNext / 3600)).padStart(2, "0");
  const mm = String(Math.floor((secondsUntilNext % 3600) / 60)).padStart(2, "0");
  const ss = String(secondsUntilNext % 60).padStart(2, "0");
  const clock = `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}:${String(vn.second).padStart(2, "0")}`;

  return {
    activeSlot,
    defaultSelectedSlot,
    nextSlot,
    secondsUntilNext,
    hh,
    mm,
    ss,
    clock,
    todayDate: vn.dateStr,
    nowMinutes: vn.minutesOfDay,
  };
}
