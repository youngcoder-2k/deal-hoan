"use client";

import { useEffect, useRef, type FormEventHandler } from "react";
import Image from "next/image";
import { HandbagSimpleIcon } from "@phosphor-icons/react/dist/csr/HandbagSimple";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { AlarmIcon } from "@phosphor-icons/react/dist/csr/Alarm";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { slotToMinutes } from "@/lib/deals/flash-deals-shared";
import type { LiveVoucherCategory } from "@/lib/deals/telegram-vouchers";
import { useSiteTheme } from "@/app/components/site-theme-provider";
import s from "./ma-giam-gia.module.css";

const filters = [
  { key: "all", label: "Tất cả", Icon: HandbagSimpleIcon },
  { key: "back", label: "Mã mới", Icon: LightningIcon },
  { key: "voucher", label: "Khung giờ", Icon: ClockIcon },
  { key: "deal", label: "Deal hời", Icon: TagIcon },
] as const;

type VoucherSlotTimelineControl = {
  visibleSlots: string[];
  slotCounts: Record<string, number>;
  totalCount: number;
  selectedSlot: string;
  activeSlot: string;
  nowMinutes: number;
  onSlot: (slot: string) => void;
};

type VoucherControlState = {
  countdown: { today: string; nextSlot: string; hh: string; mm: string; ss: string };
  category: LiveVoucherCategory | "all";
  searchInput: string;
  loading: boolean;
  failed: boolean;
  status: string;
  slotTimeline?: VoucherSlotTimelineControl;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onSearch: (value: string) => void;
  onCategory: (category: LiveVoucherCategory | "all") => void;
  onRefresh: () => void;
};

export function VoucherControls({ state }: { state?: VoucherControlState }) {
  const { isChristmas } = useSiteTheme();
  const loading = state?.loading ?? true;
  const slotScrollRef = useRef<HTMLDivElement>(null);
  const tl = state?.slotTimeline;
  const visibleSlots = tl?.visibleSlots.length ? tl.visibleSlots : ["", "", "", ""];

  useEffect(() => {
    const container = slotScrollRef.current;
    if (!container || !tl?.selectedSlot) return;
    const selectedEl = container.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!selectedEl) return;
    const targetLeft = selectedEl.offsetLeft - (container.clientWidth - selectedEl.clientWidth) / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [tl?.selectedSlot]);

  return (
    <>
      <section className={s.banner} data-xmas-banner="vouchers" aria-label="Lịch săn mã Shopee">
        <div className={s.intro}>
          <Image
            src={isChristmas ? "/themes/christmas/voucher-ticket-xmas.webp" : "/brand/voucher-ticket.webp"}
            className={s.mascot}
            data-xmas-mascot="true"
            alt=""
            width={504}
            height={420}
            unoptimized
          />
          <div>
            <h1>Mã giảm giá Shopee</h1>
            <p><CalendarBlankIcon aria-hidden="true" />Hôm nay, {state?.countdown.today ?? "--/--"}</p>
          </div>
        </div>
        <div className={s.clock} data-xmas-clock="true">
          <AlarmIcon className={s.alarm} data-xmas-alarm="true" aria-hidden="true" />
          <div className={s.slot} data-xmas-slot="true">
            <strong>Khung {state?.countdown.nextSlot ?? "--:--"}</strong>
            <span>Bắt đầu sau</span>
          </div>
          <div className={s.timer} data-xmas-timer="true" role="timer" aria-label="Đếm ngược đến khung tiếp theo">
            <span>{state?.countdown.hh ?? "--"}</span>:<span>{state?.countdown.mm ?? "--"}</span>:<span>{state?.countdown.ss ?? "--"}</span>
          </div>
        </div>
      </section>

      <div className={s.guideStrip} aria-label="Cách dùng mã giảm giá">
        <span className={s.guideStep}>
          <b>1</b>
          <span>Chọn mã</span>
        </span>
        <span className={s.guideArrow} aria-hidden="true">→</span>
        <span className={s.guideStep}>
          <b>2</b>
          <span>Bấm <strong>Lưu trên Shopee</strong> hoặc <strong>Chép mã</strong></span>
        </span>
        <span className={s.guideArrow} aria-hidden="true">→</span>
        <span className={s.guideStep}>
          <b>3</b>
          <span>Chốt đơn nhận hoàn</span>
        </span>
      </div>

      <div className={s.slotBar} inert={!state}>
        <div className={s.slotScroll} ref={slotScrollRef}>
          <div className={s.slotTimeline} role="tablist" aria-label="Khung giờ mã giảm giá">
            {["all", ...visibleSlots].map((slotKey, index) => {
              const selected = (tl?.selectedSlot ?? "all") === slotKey;
              const live = Boolean(tl && slotKey === tl.activeSlot);
              const upcoming = Boolean(
                tl &&
                  slotKey !== "all" &&
                  (slotToMinutes(slotKey) > tl.nowMinutes ||
                    (tl.nowMinutes >= 22 * 60 && slotKey === "00:00"))
              );
              const count = slotKey === "all" ? tl?.totalCount : tl ? (tl.slotCounts[slotKey] || 0) : undefined;
              return (
                <button
                  key={slotKey || index}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`${s.slotBtn} ${selected ? s.slotBtnSelected : ""} ${live ? s.slotBtnLive : ""}`}
                  onClick={() => tl?.onSlot(slotKey)}
                >
                  <span className={s.slotTime}>
                    {slotKey === "all" ? "Tất cả" : slotKey || "––:––"}
                  </span>
                  <span className={s.slotNode} aria-hidden="true" />
                  <span className={s.slotMeta}>
                    {live
                      ? count && count > 0
                        ? `Đang mở · ${count}`
                        : "Đang mở"
                      : upcoming
                        ? count && count > 0
                          ? `Sắp mở · ${count}`
                          : "Sắp mở"
                        : count !== undefined
                          ? `${count} mã`
                          : "—"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className={s.toolbar} inert={!state}>
        <form className={s.mobileSearch} role="search" onSubmit={state?.onSubmit}>
          <MagnifyingGlassIcon size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm mã giảm giá hoặc dán link sản phẩm"
            placeholder="Tìm mã giảm giá"
            value={state?.searchInput ?? ""}
            onChange={event => state?.onSearch(event.target.value)}
          />
        </form>
        <div className={s.filters} role="group" aria-label="Loại mã">
          {filters.map(({ key, label, Icon }) => (
            <button key={key} type="button" aria-pressed={(state?.category ?? "all") === key}
              onClick={() => state?.onCategory(key)}>
              <Icon aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        <div className={s.update}>
          <span className={s.status} role="status" data-error={state?.failed}>
            {loading ? "Đang tải…" : state?.status}
          </span>
          <button type="button" disabled={loading} onClick={state?.onRefresh}
            aria-label="Cập nhật mới nhất" title="Cập nhật mới nhất">
            <ArrowClockwiseIcon className={loading ? s.spin : undefined} aria-hidden="true" />
          </button>
        </div>
      </div>
    </>
  );
}

export function VoucherSkeleton() {
  return (
    <div className={s.list} aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={s.row}>
          <div className={s.summary}>
            <div className={s.tile} />
            <div className={s.placeholder} />
          </div>
          <div className={s.placeholder} />
        </div>
      ))}
    </div>
  );
}
