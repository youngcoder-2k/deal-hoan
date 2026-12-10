"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { slotToMinutes, type FlashDealsQueryResult, type FlashDealTier, type FlashDealSort } from "@/lib/deals/flash-deals-shared";
import s from "./san-deal.module.css";

export const tierChips: { key: FlashDealTier; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "1k", label: "1K" },
  { key: "9k", label: "9K" },
  { key: "29k", label: "29K" },
  { key: "99k", label: "99K" },
  { key: "deep", label: "Giảm ≥ 50%" },
];

type ScheduleState = {
  data: FlashDealsQueryResult;
  date: string;
  todayDate: string;
  activeSlot: string;
  slot: string;
  onDate: (date: string) => void;
  onSlot: (slot: string) => void;
};

export function DealSchedule({ state }: { state?: ScheduleState }) {
  const data = state?.data;
  const isViewingToday = state && state.data.activeDate === state.todayDate;
  const populated = data?.availableSlots.filter(key => data.slotCounts[key] > 0 || state?.slot === key);
  const visibleSlots = populated?.length ? populated : data?.availableSlots ?? ["", "", "", ""];
  return (
    <section className={s.scheduleBanner} aria-label="Săn deal theo khung giờ" inert={!state}>
      <div className={s.scheduleIntro}>
        <Image src="/brand/deal-clock.png" alt="" width={140} height={140}
          className={s.scheduleArt} />
        <div>
          <h1 className={s.scheduleTitle}>Săn deal theo giờ</h1>
          <label className={s.scheduleDate}>
            <CalendarBlankIcon size={22} aria-hidden="true" />
            <select value={state?.date ?? ""} aria-label="Chọn ngày Flash Sale"
              onChange={(e) => state?.onDate(e.target.value)}>
              {!data && <option value="">Hôm nay, --/--</option>}
              {data?.availableDates.map((d) => (
                <option key={d.date} value={d.date}>
                  {d.date === state?.todayDate ? `Hôm nay, ${d.date}` : `Ngày ${d.date}`}
                </option>
              ))}
              <option value="all">Tất cả ngày</option>
            </select>
          </label>
        </div>
      </div>
      <div className={s.timelineScroll}>
        <div className={s.timeline} role="group" aria-label="Khung giờ Flash Sale">
          {["all", ...visibleSlots].map((slotKey, index) => {
            const selected = (state?.slot ?? "all") === slotKey;
            const count = slotKey === "all" ? data?.totalForDate : data && (data.slotCounts[slotKey] || 0);
            const live = isViewingToday && slotKey === state.activeSlot;
            const upcoming = isViewingToday && slotKey !== "all" &&
              slotToMinutes(slotKey) > slotToMinutes(state.activeSlot);
            return (
              <button key={slotKey || index} type="button" aria-pressed={selected}
                className={`${s.timelineSlot} ${selected ? s.timelineSelected : ""} ${live ? s.timelineLive : ""}`}
                onClick={() => state?.onSlot(slotKey)}>
                <span className={s.timelineTime}>{slotKey === "all" ? "Tất cả" : slotKey || "––:––"}</span>
                <span className={s.timelineNode} aria-hidden="true" />
                <span className={s.timelineStatus}>
                  {live ? "Đang mở" : upcoming ? "Sắp mở" : count?.toLocaleString("vi-VN") ?? "—"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

type ToolbarState = {
  title: string;
  live: boolean;
  tier: FlashDealTier;
  sort: FlashDealSort;
  layout: "grid" | "list";
  filtered: boolean;
  onTier: (tier: FlashDealTier) => void;
  onSort: (sort: FlashDealSort) => void;
  onLayout: (layout: "grid" | "list") => void;
};

export function DealToolbar({ state, children }: { state?: ToolbarState; children?: ReactNode }) {
  return (
    <section className={s.filterSection} aria-label="Bộ lọc deal" inert={!state}>
      <div className={s.filterToolbar}>
        <div className={s.filterHeading}>
          <h2>{state?.title ?? "Tất cả deal"}</h2>
          {state?.live && <span className={s.liveDot} aria-label="Đang mở" />}
        </div>
        <div className={s.filterActions}>
          <select className={s.selectControl} value={state?.tier ?? "all"} aria-label="Mức giá"
            onChange={(e) => state?.onTier(e.target.value as FlashDealTier)}>
            {tierChips.map((chip) => <option key={chip.key} value={chip.key}>
              {chip.key === "all" ? "Mức giá" : chip.label}
            </option>)}
          </select>
          <details className={s.moreFilters} onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary")?.focus();
            }
          }}>
            <summary><SlidersHorizontalIcon size={18} aria-hidden="true" /> Bộ lọc
              {state?.filtered && <span className={s.filterIndicator} />}
            </summary>
            {children}
          </details>
          <select className={s.selectControl} value={state?.sort ?? "hot"} aria-label="Sắp xếp deal"
            onChange={(e) => state?.onSort(e.target.value as FlashDealSort)}>
            <option value="hot">Nổi bật</option>
            <option value="price_asc">Giá rẻ</option>
            <option value="discount_desc">Giảm sâu</option>
            <option value="stock_desc">SL nhiều</option>
            <option value="random">Ngẫu nhiên</option>
          </select>
          <div className={s.layoutSwitch} role="group" aria-label="Cách hiển thị deal">
            <button type="button" aria-label="Hiển thị danh sách" aria-pressed={state?.layout === "list"}
              onClick={() => state?.onLayout("list")}><ListIcon size={20} aria-hidden="true" /></button>
            <button type="button" aria-label="Hiển thị lưới" aria-pressed={state?.layout !== "list"}
              onClick={() => state?.onLayout("grid")}><SquaresFourIcon size={20} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function DealSkeleton() {
  return (
    <div className={s.grid} aria-busy="true" aria-label="Đang tải danh sách deal">
      {Array.from({ length: 8 }).map((_, idx) => (
        <div key={idx} className={s.skeletonCard}>
          <div className={s.skeletonThumb} />
          <div className={s.skeletonBody}>
            <div className={s.skeletonLine} style={{ width: "92%" }} />
            <div className={s.skeletonLine} style={{ width: "68%" }} />
            <div className={s.skeletonLine} style={{ width: "48%", height: 18 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
