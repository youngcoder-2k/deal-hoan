"use client";

import { useEffect, useRef, type FormEventHandler, type ReactNode } from "react";
import Image from "next/image";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { HandbagSimpleIcon } from "@phosphor-icons/react/dist/csr/HandbagSimple";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { slotToMinutes, type FlashDealsQueryResult, type FlashDealTier, type FlashDealSort } from "@/lib/deals/flash-deals-shared";
import { useSiteTheme } from "@/app/components/site-theme-provider";
import s from "./san-deal.module.css";

export const tierChips: {
  key: FlashDealTier;
  label: string;
  Icon?: typeof HandbagSimpleIcon;
}[] = [
  { key: "all", label: "Tất cả", Icon: HandbagSimpleIcon },
  { key: "1k", label: "1K", Icon: LightningIcon },
  { key: "9k", label: "9K" },
  { key: "29k", label: "29K" },
  { key: "99k", label: "99K" },
  { key: "deep", label: "Giảm ≥ 50%", Icon: TagIcon },
];

export const sortOptions: { value: FlashDealSort; label: string }[] = [
  { value: "hot", label: "Nổi bật" },
  { value: "price_asc", label: "Giá rẻ" },
  { value: "discount_desc", label: "Giảm sâu" },
  { value: "stock_desc", label: "SL nhiều" },
  { value: "random", label: "Ngẫu nhiên" },
];

type ScheduleState = {
  data: FlashDealsQueryResult;
  date: string;
  todayDate: string;
  activeSlot: string;
  nowMinutes?: number;
  slot: string;
  onDate: (date: string) => void;
  onSlot: (slot: string) => void;
};

export function DealSchedule({ state }: { state?: ScheduleState }) {
  const { isChristmas } = useSiteTheme();
  const scrollRef = useRef<HTMLDivElement>(null);
  const data = state?.data;
  const isViewingToday = state && state.data.activeDate === state.todayDate;
  const populated = data?.availableSlots.filter(key => data.slotCounts[key] > 0 || state?.slot === key);
  const visibleSlots = populated?.length ? populated : data?.availableSlots ?? ["", "", "", ""];
  const nowMinutes = state?.nowMinutes ?? (state ? slotToMinutes(state.activeSlot) : 0);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !state?.slot) return;
    const selectedEl = container.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!selectedEl) return;
    const targetLeft = selectedEl.offsetLeft - (container.clientWidth - selectedEl.clientWidth) / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [state?.slot, state?.date]);

  return (
    <section className={s.scheduleBanner} data-xmas-banner="deals" aria-label="Săn deal theo khung giờ" inert={!state}>
      <div className={s.scheduleIntro}>
        <Image
          src={isChristmas ? "/themes/christmas/deal-clock-xmas.webp" : "/brand/deal-clock.png"}
          alt=""
          width={140}
          height={140}
          data-xmas-mascot="true"
          className={s.scheduleArt}
        />
        <div>
          <h1 className={s.scheduleTitle}>Săn deal theo giờ</h1>
          <label className={s.scheduleDate}>
            <CalendarBlankIcon aria-hidden="true" />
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
      <div className={s.timelineScroll} data-xmas-timeline="true" ref={scrollRef}>
        <div className={s.timeline} role="group" aria-label="Khung giờ Flash Sale">
          {["all", ...visibleSlots].map((slotKey, index) => {
            const selected = (state?.slot ?? "all") === slotKey;
            const count = slotKey === "all" ? data?.totalForDate : data && (data.slotCounts[slotKey] || 0);
            const live = isViewingToday && slotKey === state.activeSlot;
            const upcoming = isViewingToday && slotKey !== "all" &&
              slotToMinutes(slotKey) > nowMinutes;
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
  viewMode: "live" | "favorites" | "hidden";
  tier: FlashDealTier;
  tierCounts?: Record<string, number>;
  sort: FlashDealSort;
  layout: "grid" | "list";
  searchInput: string;
  loading: boolean;
  failed: boolean;
  status: string;
  liveNow?: boolean;
  filtered: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onSearch: (value: string) => void;
  onClearSearch: () => void;
  onTier: (tier: FlashDealTier) => void;
  onSort: (sort: FlashDealSort) => void;
  onLayout: (layout: "grid" | "list") => void;
  onRefresh: () => void;
};

export function DealToolbar({ state, children }: { state?: ToolbarState; children?: ReactNode }) {
  const { isChristmas } = useSiteTheme();
  const loading = state?.loading ?? true;
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const el = detailsRef.current;
      if (el?.open && event.target instanceof Node && !el.contains(event.target)) {
        el.open = false;
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  return (
    <section className={s.filterSection} aria-label="Bộ lọc deal" inert={!state}>
      <div className={s.filterToolbar}>
        <form className={s.mobileSearch} role="search" onSubmit={state?.onSubmit}>
          <MagnifyingGlassIcon size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm kiếm deal theo tên sản phẩm"
            placeholder="Tìm sản phẩm, deal hoàn tiền"
            value={state?.searchInput ?? ""}
            onChange={(event) => state?.onSearch(event.target.value)}
          />
          {state?.searchInput && (
            <button
              type="button"
              className={s.mobileSearchClear}
              onClick={state.onClearSearch}
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <XIcon size={13} weight="bold" aria-hidden="true" />
            </button>
          )}
        </form>

        {isChristmas && (
          <span className={s.dealHeading} role="status" data-live={state?.liveNow && !loading} title={state?.status}>
            {loading ? "Đang tải…" : state?.liveNow ? "Deal đang mở" : state?.status}
          </span>
        )}
        <div className={s.filters} role="group" aria-label="Mức giá">
          {tierChips.map(({ key, label, Icon }) => {
            const active = state ? state.viewMode === "live" && state.tier === key : key === "all";
            const count = state?.tierCounts?.[key];
            const isEmpty = Boolean(state && key !== "all" && count === 0 && !active);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                className={isEmpty ? s.filterDim : undefined}
                onClick={() => state?.onTier(key)}
              >
                {Icon && <Icon aria-hidden="true" />}
                <span>
                  {key === "deep" ? (
                    <>
                      <span className={s.deepPrefix}>Giảm </span>≥ 50%
                    </>
                  ) : (
                    label
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className={s.update}>
          {isChristmas && (
            <select className={s.priceSelect} aria-label="Mức giá" value={state?.viewMode === "live" ? state.tier : "all"}
              onChange={event => state?.onTier(event.target.value as FlashDealTier)}>
              {tierChips.map(({ key, label }) => (
                <option key={key} value={key}>{key === "all" ? "Mức giá" : label}</option>
              ))}
            </select>
          )}
          <span className={s.status} role="status" data-error={state?.failed}>
            {loading ? "Đang tải…" : state?.status}
          </span>

          <select
            className={s.sortSelect}
            value={state?.sort ?? "hot"}
            aria-label="Sắp xếp deal"
            onChange={(e) => state?.onSort(e.target.value as FlashDealSort)}
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <details
            ref={detailsRef}
            className={s.moreFilters}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.open = false;
                e.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary aria-label="Bộ lọc" title="Tùy chọn lọc">
              <SlidersHorizontalIcon aria-hidden="true" />
              <span className={s.moreFiltersLabel}>Bộ lọc</span>
              {state?.filtered && <span className={s.filterIndicator} />}
            </summary>
            {children}
          </details>

          <div className={s.layoutSwitch} role="group" aria-label="Cách hiển thị deal">
            <button
              type="button"
              aria-label="Hiển thị danh sách"
              aria-pressed={state?.layout === "list"}
              onClick={() => state?.onLayout("list")}
            >
              <ListIcon aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Hiển thị lưới"
              aria-pressed={state?.layout !== "list"}
              onClick={() => state?.onLayout("grid")}
            >
              <SquaresFourIcon aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            className={s.refreshToolbarBtn}
            disabled={loading}
            onClick={state?.onRefresh}
            aria-label="Làm mới danh sách"
            title="Làm mới danh sách"
          >
            <ArrowClockwiseIcon className={loading ? s.spin : undefined} aria-hidden="true" />
          </button>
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
