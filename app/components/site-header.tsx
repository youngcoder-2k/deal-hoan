"use client";

import type { FormEvent } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { DealHubSwapIcon, WalletAvatarSwap } from "@/app/components/header-swap-icon";
import { HeaderLogo } from "@/app/components/header-logo";
import { SITE_CONTACT } from "@/lib/content/contact";
import styles from "../home-redesign.module.css";

export type SiteHeaderSection = "home" | "deals" | "vouchers";

export type SiteHeaderSearch = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export type SiteHeaderAccount = {
  user: User | null;
  isUserAdmin: boolean;
  isReferredUser: boolean | null;
  userBalance: number | null;
  authPending: boolean;
  signInWithGoogle: () => void;
  openAccountDialog: () => void;
  fetchUserBalance: () => void;
};

type SiteHeaderProps = {
  section: SiteHeaderSection;
} & (
  | { loading: true; search?: never; account?: never }
  | { loading?: false; search: SiteHeaderSearch; account: SiteHeaderAccount }
);

function formatHeaderBalance(amount: number) {
  if (amount <= 0) return "0đ";
  if (amount < 1000) return `${amount}đ`;
  return `${Math.round(amount / 100) / 10}k`;
}

export function SiteHeader({ section, loading, search, account }: SiteHeaderProps) {
  const home = section === "home";
  const vouchers = section === "vouchers";
  const user = account?.user;

  function warmWallet() {
    void import("@/app/components/account-modal");
    account?.fetchUserBalance();
  }

  return (
    <>
      <div className="utility">
        <div className="container">
          <div className="utility-left">
            <span>Mua sắm thông minh · Hoàn tiền thật · Tiết kiệm mỗi ngày</span>
          </div>
          <div className="utility-right">
            <a href={SITE_CONTACT.hotlineHref} className={styles.utilityContact}>
              <PhoneCallIcon size={14} weight="fill" aria-hidden="true" />
              <span>Hotline: {SITE_CONTACT.hotlineDisplay}</span>
            </a>
            <a href={SITE_CONTACT.facebookUrl} target="_blank" rel="noopener noreferrer" className={styles.utilityContact}>
              <FacebookLogoIcon size={14} weight="fill" aria-hidden="true" />
              <span>Facebook</span>
            </a>
            <span className={styles.utilityDivider} aria-hidden="true" />
            <Link href={home ? "#how" : "/#how"} className={styles.utilityNavLink}>Cách hoạt động</Link>
            <Link href={home ? "#faq" : "/#faq"} className={styles.utilityNavLink}>Câu hỏi thường gặp</Link>
            <Link href={home ? "#contact" : "/#contact"}>Liên hệ</Link>
          </div>
        </div>
      </div>

      <header className={styles.header}>
        <div className="container nav">
          <HeaderLogo />
          <form className="search" role="search" onSubmit={search?.onSubmit}>
            <MagnifyingGlassIcon size={19} aria-hidden="true" />
            <input
              type={vouchers ? "search" : "text"}
              aria-label={vouchers ? "Tìm mã giảm giá hoặc dán link sản phẩm" : "Tìm sản phẩm, deal hoàn tiền"}
              placeholder={vouchers ? "Tìm mã giảm giá" : "Tìm sản phẩm, deal hoàn tiền…"}
              value={search?.value ?? ""}
              onChange={(event) => search?.onChange(event.target.value)}
              disabled={loading}
            />
            <button type="submit" disabled={loading}>{vouchers ? "Tìm mã" : "Tìm deal"}</button>
          </form>
          <nav aria-label="Điều hướng chính">
            <Link className="active" href="/san-deal">
              <DealHubSwapIcon size={18} /> Săn Deal &amp; Mã
            </Link>
          </nav>
          <div className="account">
            {home && (
              <Link href="/san-deal" className={styles.mobileDealsPill} title="Săn Deal 1K & Mã giảm giá Shopee">
                <DealHubSwapIcon size={14} />
                <span>Săn Deal</span>
              </Link>
            )}
            {account && user ? (
              <>
                {account.isUserAdmin && (
                  <Link href="/admin" className="header-admin-btn" aria-label="Quản trị" title="Bảng Quản Trị Hệ Thống (Admin)">
                    <GearSixIcon size={15} weight="bold" aria-hidden="true" />
                    <span>Quản trị</span>
                  </Link>
                )}
                <button
                  type="button"
                  className="account-wallet-btn"
                  onMouseEnter={warmWallet}
                  onTouchStart={warmWallet}
                  onClick={() => account.openAccountDialog()}
                  title={account.isReferredUser ? "Mở ví hoàn tiền, quà chào mừng & rút tiền" : "Mở ví hoàn tiền, mời bạn nhận 5% & rút tiền"}
                >
                  <WalletAvatarSwap
                    avatarUrl={user.user_metadata?.avatar_url}
                    fallbackInitial={(user.user_metadata?.full_name || user.email || "U").charAt(0).toUpperCase()}
                  />
                  <span className="account-name">
                    {String(user.user_metadata?.full_name ?? user.email ?? "Tài khoản").split(" ")[0]}
                  </span>
                  <span className="account-balance-tag">
                    {account.userBalance !== null ? formatHeaderBalance(account.userBalance) : "Ví tiền"}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={loading || account?.authPending}
                onClick={() => account?.signInWithGoogle()}
                className="account-login-btn"
              >
                {account?.authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
