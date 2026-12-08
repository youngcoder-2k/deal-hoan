import Link from "next/link";
import { DealHubTabs } from "@/app/components/deal-hub-tabs";
import homeStyles from "@/app/home-redesign.module.css";
import s from "./deal-hub-loading.module.css";

interface DealHubLoadingProps {
  variant: "deals" | "vouchers";
}

const DEAL_SKELETONS = Array.from({ length: 8 }, (_, i) => i);
const VOUCHER_SKELETONS = Array.from({ length: 6 }, (_, i) => i);
const CHIP_WIDTHS = [86, 102, 76, 94, 88, 78];

export function DealHubLoading({ variant }: DealHubLoadingProps) {
  const isDeals = variant === "deals";

  return (
    <div className={s.page} aria-busy="true" aria-label="Đang tải dữ liệu">
      <header className={homeStyles.header}>
        <div className="container nav">
          <Link className="brand" href="/" title="DealHoàn — dán link, nhận hoàn tiền">
            <span className="brand-mark" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/deal-hoan-mark.png" alt="" />
            </span>
            <span className="brand-wordmark">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/deal-hoan-logo.png" alt="DealHoàn — Săn deal · Hoàn tiền" />
            </span>
          </Link>
        </div>
      </header>

      <main className={s.main}>
        <DealHubTabs active={variant} />

        <section className={s.banner}>
          <div>
            <h1 className={s.bannerTitle}>
              {isDeals ? "Săn Deal Flash Sale 1K · 9K · 29K" : "Bản Tin Mã Back & Mã Giảm Giá Shopee"}
            </h1>
            <p className={s.bannerSub}>
              {isDeals
                ? "Đang tải danh sách deal Shopee theo khung giờ…"
                : "Đang tải danh sách mã giảm giá mới nhất…"}
            </p>
          </div>
        </section>

        <div className={s.chips} aria-hidden="true">
          {CHIP_WIDTHS.map((w, idx) => (
            <div key={idx} className={`${s.chip} ${s.shimmer}`} style={{ width: w }} />
          ))}
        </div>

        {isDeals ? (
          <div className={s.grid} aria-hidden="true">
            {DEAL_SKELETONS.map((idx) => (
              <div key={idx} className={s.card}>
                <div className={`${s.shimmer} ${s.thumb}`} />
                <div className={`${s.shimmer} ${s.lineLg}`} />
                <div className={`${s.shimmer} ${s.lineMd}`} />
                <div className={`${s.shimmer} ${s.btnBar}`} />
              </div>
            ))}
          </div>
        ) : (
          <div className={s.voucherGrid} aria-hidden="true">
            {VOUCHER_SKELETONS.map((idx) => (
              <div key={idx} className={s.voucherCard}>
                <div className={`${s.shimmer} ${s.lineSm}`} />
                <div className={`${s.shimmer} ${s.lineLg}`} />
                <div className={`${s.shimmer} ${s.lineMd}`} />
                <div className={`${s.shimmer} ${s.btnBar}`} />
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
