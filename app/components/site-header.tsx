"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { BookOpenIcon } from "@phosphor-icons/react/dist/csr/BookOpen";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChatCircleDotsIcon } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { QuestionIcon } from "@phosphor-icons/react/dist/csr/Question";
import { SignInIcon } from "@phosphor-icons/react/dist/csr/SignIn";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { DealHubSwapIcon, WalletAvatarSwap } from "@/app/components/header-swap-icon";
import { HeaderLogo } from "@/app/components/header-logo";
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuId = useId();

  function warmWallet() {
    void import("@/app/components/account-modal");
    account?.fetchUserBalance();
  }

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    const mq = window.matchMedia("(min-width: 641px)");
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    mq.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      mq.removeEventListener("change", onMediaChange);
    };
  }, [mobileMenuOpen]);

  const userDisplayName = String(
    user?.user_metadata?.full_name ?? user?.email ?? "Tài khoản"
  );
  const userFirstName = userDisplayName.split(" ")[0];
  const userInitial = userDisplayName.charAt(0).toUpperCase() || "U";

  return (
    <>
      <div className="utility">
        <div className="container">
          <div className="utility-left">
            <span>Mua sắm · Hoàn tiền</span>
          </div>
          <div className="utility-right">
            <Link href={home ? "#how" : "/#how"} className={styles.utilityNavLink}>Cách hoạt động</Link>
            <Link href={home ? "#faq" : "/#faq"} className={styles.utilityNavLink}>Câu hỏi thường gặp</Link>
            <Link href={home ? "#contact" : "/#contact"}>Liên hệ</Link>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div
          className={styles.mobileMenuBackdrop}
          aria-hidden="true"
          onClick={closeMobileMenu}
        />
      )}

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
          <div className={`account ${styles.desktopAccount}`}>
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
                    fallbackInitial={userInitial}
                  />
                  <span className="account-name">{userFirstName}</span>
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
          <button
            type="button"
            className={styles.mobileMenuBtn}
            aria-label={mobileMenuOpen ? "Đóng menu" : "Mở menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls={mobileMenuId}
            onClick={() => {
              if (!mobileMenuOpen && account && user) {
                warmWallet();
              }
              setMobileMenuOpen((prev) => !prev);
            }}
          >
            {mobileMenuOpen ? (
              <XIcon size={22} weight="bold" aria-hidden="true" />
            ) : (
              <ListIcon size={23} weight="bold" aria-hidden="true" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div id={mobileMenuId} className={styles.mobileMenuPanel} role="region" aria-label="Menu di động">
            <div className={styles.mobileMenuSection}>
              {account && user ? (
                <>
                  <button
                    type="button"
                    className={styles.mobileMenuAccountCard}
                    onClick={() => {
                      closeMobileMenu();
                      account.openAccountDialog();
                    }}
                  >
                    <WalletAvatarSwap
                      avatarUrl={user.user_metadata?.avatar_url}
                      fallbackInitial={userInitial}
                    />
                    <span className={styles.mobileMenuAccountMeta}>
                      <strong>{userDisplayName}</strong>
                    </span>
                    <span className={styles.mobileMenuBalance}>
                      {account.userBalance !== null ? formatHeaderBalance(account.userBalance) : "Ví tiền"}
                    </span>
                    <CaretRightIcon size={16} weight="bold" className={styles.mobileMenuChevron} aria-hidden="true" />
                  </button>
                  {account.isUserAdmin && (
                    <Link
                      href="/admin"
                      className={`${styles.mobileMenuRow} ${styles.mobileMenuAdminRow}`}
                      onClick={closeMobileMenu}
                    >
                      <span className={`${styles.mobileMenuIconBadge} ${styles.mobileMenuIconAdmin}`} aria-hidden="true">
                        <GearSixIcon size={17} weight="bold" />
                      </span>
                      <span className={styles.mobileMenuItemLabel}>Quản trị</span>
                      <CaretRightIcon size={15} className={styles.mobileMenuChevron} aria-hidden="true" />
                    </Link>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className={styles.mobileMenuLoginBtn}
                  disabled={loading || account?.authPending}
                  onClick={() => {
                    closeMobileMenu();
                    account?.signInWithGoogle();
                  }}
                >
                  <SignInIcon size={18} weight="bold" aria-hidden="true" />
                  <span>{account?.authPending ? "Đang mở…" : "Đăng nhập"}</span>
                </button>
              )}
            </div>

            <nav className={styles.mobileMenuNav} aria-label="Điều hướng di động">
              <Link
                href="/san-deal"
                className={styles.mobileMenuRow}
                onClick={closeMobileMenu}
              >
                <span className={`${styles.mobileMenuIconBadge} ${styles.mobileMenuIconDeals}`} aria-hidden="true">
                  <FlameIcon size={17} weight="fill" />
                </span>
                <span className={styles.mobileMenuItemLabel}>Săn Deal 1K</span>
                <CaretRightIcon size={15} className={styles.mobileMenuChevron} aria-hidden="true" />
              </Link>
              <Link
                href="/ma-giam-gia"
                className={styles.mobileMenuRow}
                onClick={closeMobileMenu}
              >
                <span className={`${styles.mobileMenuIconBadge} ${styles.mobileMenuIconVoucher}`} aria-hidden="true">
                  <TagIcon size={17} weight="fill" />
                </span>
                <span className={styles.mobileMenuItemLabel}>Mã giảm giá</span>
                <CaretRightIcon size={15} className={styles.mobileMenuChevron} aria-hidden="true" />
              </Link>
              <Link
                href="/docs"
                className={styles.mobileMenuRow}
                onClick={closeMobileMenu}
              >
                <span className={`${styles.mobileMenuIconBadge} ${styles.mobileMenuIconGuide}`} aria-hidden="true">
                  <BookOpenIcon size={17} weight="fill" />
                </span>
                <span className={styles.mobileMenuItemLabel}>Hướng dẫn</span>
                <CaretRightIcon size={15} className={styles.mobileMenuChevron} aria-hidden="true" />
              </Link>
            </nav>

            <div className={styles.mobileMenuLinks}>
              <Link href={home ? "#how" : "/#how"} className={styles.mobileMenuQuickTile} onClick={closeMobileMenu}>
                <SparkleIcon size={16} weight="bold" aria-hidden="true" />
                <span>Cách hoạt động</span>
              </Link>
              <Link href={home ? "#faq" : "/#faq"} className={styles.mobileMenuQuickTile} onClick={closeMobileMenu}>
                <QuestionIcon size={16} weight="bold" aria-hidden="true" />
                <span>Hỏi đáp</span>
              </Link>
              <Link href={home ? "#contact" : "/#contact"} className={styles.mobileMenuQuickTile} onClick={closeMobileMenu}>
                <PhoneCallIcon size={16} weight="bold" aria-hidden="true" />
                <span>Liên hệ</span>
              </Link>
            </div>

            <button
              type="button"
              className={styles.mobileMenuAiBtn}
              onClick={() => {
                closeMobileMenu();
                window.dispatchEvent(new CustomEvent("dealhoan:open-support-chat"));
              }}
            >
              <span className={styles.mobileMenuAiIcon} aria-hidden="true">
                <ChatCircleDotsIcon size={18} weight="fill" />
                <span className={styles.mobileMenuAiDot} />
              </span>
              <span className={styles.mobileMenuAiLabel}>Trợ lý AI</span>
              <span className={styles.mobileMenuAiBadge}>24/7</span>
              <CaretRightIcon size={16} weight="bold" className={styles.mobileMenuAiChevron} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>
    </>
  );
}
