import Image from "next/image";
import Link from "next/link";
import s from "./ma-giam-gia.module.css";

export function VoucherNavigation() {
  return (
    <>
      <Link className={s.brand} href="/" aria-label="DealHoàn — Trang chủ">
        <Image src="/brand/deal-hoan-mark.png" alt="" width={48} height={48} />
        <span className={s.wordmark}>
          <Image src="/brand/deal-hoan-logo.png" alt="DealHoàn" width={264} height={176} />
        </span>
      </Link>
      <nav className={s.hub} aria-label="Săn deal và mã giảm giá">
        <Link href="/san-deal">Săn Deal 1K</Link>
        <Link href="/ma-giam-gia" aria-current="page">Mã giảm giá</Link>
      </nav>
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
