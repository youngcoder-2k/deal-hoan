"use client";

import Link from "next/link";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import s from "./deal-hub-tabs.module.css";

interface DealHubTabsProps {
  active: "deals" | "vouchers";
}

export function DealHubTabs({ active }: DealHubTabsProps) {
  return (
    <div className={s.wrap}>
      <nav className={s.bar} aria-label="Chuyển mục Săn Deal và Mã giảm giá">
        <Link
          href="/san-deal"
          prefetch
          aria-current={active === "deals" ? "page" : undefined}
          className={`${s.tab} ${active === "deals" ? s.tabActive : ""}`}
        >
          <FlameIcon size={17} weight="fill" aria-hidden="true" />
          <span>Săn Deal 1K</span>
        </Link>
        <Link
          href="/ma-giam-gia"
          prefetch
          aria-current={active === "vouchers" ? "page" : undefined}
          className={`${s.tab} ${active === "vouchers" ? s.tabActive : ""}`}
        >
          <TagIcon size={16} weight="fill" aria-hidden="true" />
          <span>Mã giảm giá</span>
          <span className={s.liveDot} aria-hidden="true" />
        </Link>
      </nav>
    </div>
  );
}
