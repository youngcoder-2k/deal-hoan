/**
 * Pure Vietnam (UTC+7) time-slot inference and timeline helpers for Shopee
 * voucher drops (`/ma-giam-gia`). Client-safe and deterministic for SSR/hydration.
 */

import { getVietnamNowParts, pickNearbySlots, slotToMinutes } from "@/lib/deals/flash-deals-shared";
import {
  isPeakVoucherBurstWindow,
  PEAK_VOUCHER_HOURS_VN,
  type LiveVoucherPost,
} from "@/lib/deals/telegram-vouchers";

export const VOUCHER_PEAK_SLOTS = PEAK_VOUCHER_HOURS_VN.map(
  (h) => `${String(h).padStart(2, "0")}:00`
);

const PEAK_HOUR_SET = new Set<number>(PEAK_VOUCHER_HOURS_VN);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface VoucherSlotSchedule {
  today: string; // "DD/MM"
  activeSlot: string; // Currently active peak slot, e.g. "20:00"
  nextSlot: string; // Next upcoming peak slot, e.g. "21:00"
  hh: string;
  mm: string;
  ss: string;
  isBurst: boolean;
  nowMinutes: number;
}

export function getVoucherSlotSchedule(nowMs = Date.now()): VoucherSlotSchedule {
  const vn = getVietnamNowParts(nowMs);
  const nowSec = vn.hour * 3600 + vn.minute * 60 + vn.second;

  let activeHour: number = PEAK_VOUCHER_HOURS_VN[0];
  let nextHour: number = PEAK_VOUCHER_HOURS_VN[0];
  let secondsUntil = 0;

  for (const h of PEAK_VOUCHER_HOURS_VN) {
    const slotSec = h * 3600;
    if (slotSec <= nowSec) {
      activeHour = h;
    }
    if (slotSec > nowSec) {
      nextHour = h;
      secondsUntil = slotSec - nowSec;
      break;
    }
  }

  if (secondsUntil === 0) {
    nextHour = PEAK_VOUCHER_HOURS_VN[0];
    secondsUntil = 24 * 3600 - nowSec;
  }

  return {
    today: vn.dateStr,
    activeSlot: `${String(activeHour).padStart(2, "0")}:00`,
    nextSlot: `${String(nextHour).padStart(2, "0")}:00`,
    hh: String(Math.floor(secondsUntil / 3600)).padStart(2, "0"),
    mm: String(Math.floor((secondsUntil % 3600) / 60)).padStart(2, "0"),
    ss: String(secondsUntil % 60).padStart(2, "0"),
    isBurst: isPeakVoucherBurstWindow(nowMs),
    nowMinutes: vn.minutesOfDay,
  };
}

function formatHourSlot(hour: number): string {
  return `${String(((hour % 24) + 24) % 24).padStart(2, "0")}:00`;
}

function nearestPreviousPeakHour(hour: number): number {
  let matched: number = PEAK_VOUCHER_HOURS_VN[0];
  for (const h of PEAK_VOUCHER_HOURS_VN) {
    if (h <= hour) matched = h;
  }
  return matched;
}

/**
 * Infers the Shopee voucher drop date ("DD/MM") and hourly slot ("HH:00") for a
 * Telegram voucher post using:
 * 1. Explicit slot headline mentions (e.g. "📣SHOPEE 20H", "SOẠN ĐƠN 17H", "Khung 12:00")
 * 2. Pre-drop heads-up window (posted at :45..:59 right before an upcoming peak slot)
 * 3. Active peak slot at `postedAt` in Asia/Ho_Chi_Minh (UTC+7)
 */
export function inferVoucherSlot(post: {
  title: string;
  body?: string;
  postedAt: string;
}): { date: string; slot: string } {
  const postedMs = Date.parse(post.postedAt);
  const safeMs = Number.isFinite(postedMs) ? postedMs : Date.now();
  const vn = getVietnamNowParts(safeMs);

  // 1. Explicit slot hour in title (or opening line) such as "📣SHOPEE 20H", "15H:", "Khung 21:00"
  const titleText = String(post.title || "");
  const explicitMatch =
    titleText.match(/(?:shopee|khung|soạn\s+đơn|lúc|đợt|back|mở)\s*(?:giờ\s*)?(\d{1,2})\s*(?:h|:00|giờ)\b/i) ??
    titleText.match(/^\s*(?:[🔥⚡📣⭐⏰👉►]+\s*)?(\d{1,2})h(?:\b|:00)/i);

  if (explicitMatch?.[1]) {
    const parsedHour = Number(explicitMatch[1]);
    if (Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23) {
      // Late-night heads-up for midnight drop (e.g. posted at 23:20 mentioning "0H") -> tomorrow 00:00
      if (parsedHour === 0 && vn.hour >= 21) {
        return {
          date: getVietnamNowParts(safeMs + DAY_MS).dateStr,
          slot: "00:00",
        };
      }
      // Same-day explicit slot within reasonable window [-1h, +4h] of postedAt
      const delta = parsedHour - vn.hour;
      if (delta >= -1 && delta <= 4) {
        return { date: vn.dateStr, slot: formatHourSlot(parsedHour) };
      }
    }
  }

  // 2. Posted within 15 minutes right before an upcoming peak drop hour -> belongs to that upcoming drop
  if (vn.minute >= 45) {
    const upcomingHour = (vn.hour + 1) % 24;
    if (PEAK_HOUR_SET.has(upcomingHour)) {
      const targetDate =
        upcomingHour === 0 ? getVietnamNowParts(safeMs + DAY_MS).dateStr : vn.dateStr;
      return { date: targetDate, slot: formatHourSlot(upcomingHour) };
    }
  }

  // 3. Default to the active peak slot at the time the alert was posted
  const activeHour = nearestPreviousPeakHour(vn.hour);
  return { date: vn.dateStr, slot: formatHourSlot(activeHour) };
}

export interface VoucherSlotTimeline {
  schedule: VoucherSlotSchedule;
  /** Ordered list of today's relevant slots to display in the timeline strip */
  visibleSlots: string[];
  /** Count of posts per slot (for today's active feed) */
  slotCounts: Record<string, number>;
  /** Total posts belonging to today */
  todayTotal: number;
  /** Resolved slot actually used to filter the list ("all" or "HH:00") */
  resolvedSlot: string;
  /** Map from post.id -> inferred { date, slot } */
  postSlots: Record<string, { date: string; slot: string }>;
  /** Posts filtered by resolvedSlot (preserving newest-first order) */
  filteredItems: LiveVoucherPost[];
}

export function buildVoucherSlotTimeline(
  posts: LiveVoucherPost[],
  nowMs = Date.now(),
  requestedSlot = "auto"
): VoucherSlotTimeline {
  const schedule = getVoucherSlotSchedule(nowMs);
  const tomorrowDate = getVietnamNowParts(nowMs + DAY_MS).dateStr;

  const postSlots: Record<string, { date: string; slot: string }> = {};
  const slotCounts: Record<string, number> = {};
  let todayTotal = 0;

  for (const post of posts) {
    const inferred = inferVoucherSlot(post);
    postSlots[post.id] = inferred;
    // Include today's slots (and late-night 23:xx heads-ups for tomorrow 00:00 if active)
    const isTodayPost = inferred.date === schedule.today;
    const isTonightMidnightPreview =
      schedule.nowMinutes >= 22 * 60 &&
      inferred.date === tomorrowDate &&
      inferred.slot === "00:00";

    if (isTodayPost || isTonightMidnightPreview) {
      slotCounts[inferred.slot] = (slotCounts[inferred.slot] || 0) + 1;
      todayTotal += 1;
    }
  }

  const populatedSlots = Object.keys(slotCounts)
    .filter((k) => slotCounts[k] > 0)
    .sort((a, b) => slotToMinutes(a) - slotToMinutes(b));

  // Keep ONLY [previous, current, upcoming] slots so mobile never scrolls past expired morning slots
  const candidateSlots = Array.from(new Set([...VOUCHER_PEAK_SLOTS, ...populatedSlots]));
  const nearby = pickNearbySlots(candidateSlots, schedule.activeSlot, requestedSlot);

  // Late-night (22:00+): append tomorrow's 00:00 preview at the end (after 22:00)
  const visibleSlots =
    schedule.nowMinutes >= 22 * 60 && !nearby.includes("00:00")
      ? [...nearby, "00:00"]
      : nearby;
  const visibleSlotSet = new Set(visibleSlots);

  const belongsToVisibleSlot = (post: LiveVoucherPost, targetSlot?: string) => {
    const info = postSlots[post.id];
    if (!info) return false;
    if (targetSlot) {
      if (info.slot !== targetSlot) return false;
    } else if (!visibleSlotSet.has(info.slot)) {
      return false;
    }
    if (info.date === schedule.today) return true;
    return (
      schedule.nowMinutes >= 22 * 60 &&
      info.date === tomorrowDate &&
      info.slot === "00:00"
    );
  };

  // Resolve "auto" to the current active slot if populated, else upcoming preview slot, else previous slot, else "all"
  let resolvedSlot = requestedSlot;
  if (requestedSlot === "auto") {
    if ((slotCounts[schedule.activeSlot] || 0) > 0) {
      resolvedSlot = schedule.activeSlot;
    } else if ((slotCounts[schedule.nextSlot] || 0) > 0) {
      resolvedSlot = schedule.nextSlot;
    } else {
      const populatedVisible = visibleSlots.filter((s) => (slotCounts[s] || 0) > 0);
      resolvedSlot =
        populatedVisible.length > 0
          ? populatedVisible[populatedVisible.length - 1]
          : "all";
    }
  }

  const windowItems = posts.filter((post) => belongsToVisibleSlot(post));
  const effectiveAllItems = windowItems.length > 0 ? windowItems : posts;

  const filteredItems =
    resolvedSlot === "all"
      ? effectiveAllItems
      : posts.filter((post) => belongsToVisibleSlot(post, resolvedSlot));

  return {
    schedule,
    visibleSlots,
    slotCounts,
    todayTotal: effectiveAllItems.length,
    resolvedSlot,
    postSlots,
    filteredItems,
  };
}
