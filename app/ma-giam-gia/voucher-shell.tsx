"use client";

import type { FormEventHandler } from "react";
import Image from "next/image";
import { HandbagSimpleIcon } from "@phosphor-icons/react/dist/csr/HandbagSimple";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { AlarmIcon } from "@phosphor-icons/react/dist/csr/Alarm";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import type { LiveVoucherCategory } from "@/lib/deals/telegram-vouchers";
import s from "./ma-giam-gia.module.css";

const filters = [
  { key: "all", label: "Tất cả", Icon: HandbagSimpleIcon },
  { key: "back", label: "Mã Back", Icon: LightningIcon },
  { key: "voucher", label: "Khung giờ", Icon: ClockIcon },
  { key: "deal", label: "Deal hời", Icon: TagIcon },
] as const;

type VoucherControlState = {
  countdown: { today: string; nextSlot: string; hh: string; mm: string; ss: string };
  category: LiveVoucherCategory | "all";
  searchInput: string;
  loading: boolean;
  failed: boolean;
  status: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onSearch: (value: string) => void;
  onCategory: (category: LiveVoucherCategory | "all") => void;
  onRefresh: () => void;
};

export function VoucherControls({ state }: { state?: VoucherControlState }) {
  const loading = state?.loading ?? true;
  return (
    <>
      <section className={s.banner} aria-label="Lịch săn mã Shopee">
        <div className={s.intro}>
          <Image src="/brand/voucher-ticket.webp" className={s.mascot} alt=""
            width={504} height={420} unoptimized />
          <div>
            <h1>Mã giảm giá Shopee</h1>
            <p><CalendarBlankIcon aria-hidden="true" />Hôm nay, {state?.countdown.today ?? "--/--"}</p>
          </div>
        </div>
        <div className={s.clock}>
          <AlarmIcon className={s.alarm} aria-hidden="true" />
          <div className={s.slot}>
            <strong>Khung {state?.countdown.nextSlot ?? "--:--"}</strong>
            <span>Bắt đầu sau</span>
          </div>
          <div className={s.timer} role="timer" aria-label="Đếm ngược đến khung tiếp theo">
            <span>{state?.countdown.hh ?? "--"}</span>:<span>{state?.countdown.mm ?? "--"}</span>:<span>{state?.countdown.ss ?? "--"}</span>
          </div>
        </div>
      </section>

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
