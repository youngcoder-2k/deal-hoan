"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { DealHubSwapIcon, WalletAvatarSwap } from "@/app/components/header-swap-icon";
import { HeaderLogo } from "@/app/components/header-logo";
import { UtilitySnowflake } from "@/app/components/christmas-accents";
import styles from "../home-redesign.module.css";

export type SiteHeaderSection = "home" | "deals" | "vouchers" | "assistant";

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
  | { loading?: false; search?: SiteHeaderSearch; account: SiteHeaderAccount }
);

function formatHeaderBalance(amount: number) {
  if (amount <= 0) return "0đ";
  if (amount < 1000) return `${amount}đ`;
  return `${Math.round(amount / 100) / 10}k`;
}

/**
 * Ô nút đơn trên màn tablet/mobile tự đảo giữa "Săn Deal 1K" và "Mã giảm giá" mỗi 3 giây.
 */
function DealVoucherSwapPill({ initialVoucher = false }: { initialVoucher?: boolean }) {
  const [showVoucher, setShowVoucher] = useState(initialVoucher);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) return;
    const id = window.setInterval(() => {
      setShowVoucher((prev) => !prev);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  const href = showVoucher ? "/ma-giam-gia" : "/san-deal";
  const label = showVoucher ? "Mã giảm giá" : "Săn Deal 1K";

  return (
    <Link
      href={href}
      className={styles.swapDealsPill}
      aria-label={label}
      title="Săn Deal 1K & Mã giảm giá"
    >
      <span key={showVoucher ? "voucher" : "deal"} className={styles.swapDealsPillInner}>
        {showVoucher ? (
          <TagIcon size={14} weight="fill" aria-hidden="true" />
        ) : (
          <FlameIcon size={14} weight="fill" aria-hidden="true" />
        )}
        <span>{label}</span>
      </span>
    </Link>
  );
}

export function SiteHeader({ section, loading, account }: SiteHeaderProps) {
  const home = section === "home";
  const deals = section === "deals";
  const assistant = section === "assistant";
  const user = account?.user;

  function warmWallet() {
    void import("@/app/components/account-modal");
    account?.fetchUserBalance();
  }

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
            <UtilitySnowflake />
            <span>Mua sắm · Hoàn tiền</span>
          </div>
          <div className="utility-right">
            <Link href={home ? "#how" : "/#how"} className={styles.utilityNavLink}>Cách hoạt động</Link>
            <Link href={home ? "#faq" : "/#faq"} className={styles.utilityNavLink}>Câu hỏi thường gặp</Link>
            <Link href={home ? "#contact" : "/#contact"}>Liên hệ</Link>
          </div>
        </div>
      </div>

      <header className={styles.header}>
        <div className="container nav">
          <HeaderLogo />

          <nav className={styles.desktopNav} aria-label="Điều hướng chính">
            <Link className={assistant ? undefined : "active"} href="/san-deal">
              <DealHubSwapIcon size={18} /> Săn Deal &amp; Mã
            </Link>
            <Link className={assistant ? "active" : undefined} href="/tro-ly-ai">
              <SparkleIcon size={16} weight="fill" aria-hidden="true" /> Trợ lý AI
            </Link>
          </nav>

          <div className={`account ${styles.desktopAccount}`}>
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

          <div className={styles.mobileHeaderActions}>
            <DealVoucherSwapPill initialVoucher={deals} />
            {account && user && account.isUserAdmin && (
              <Link
                href="/admin"
                className={styles.mobileAdminIconBtn}
                aria-label="Quản trị"
                title="Bảng Quản Trị Hệ Thống (Admin)"
              >
                <GearSixIcon size={16} weight="bold" aria-hidden="true" />
              </Link>
            )}
            {account && user ? (
              <button
                type="button"
                className={styles.mobileQuickAccountBtn}
                onMouseEnter={warmWallet}
                onTouchStart={warmWallet}
                onClick={() => account.openAccountDialog()}
                aria-label={`Mở ví và tài khoản ${userDisplayName}`}
                title="Mở ví hoàn tiền & tài khoản"
              >
                <WalletAvatarSwap
                  avatarUrl={user.user_metadata?.avatar_url}
                  fallbackInitial={userInitial}
                />
                <span className={styles.mobileQuickAccountName}>{userFirstName}</span>
                <span className={styles.mobileQuickBalance}>
                  {account.userBalance !== null ? formatHeaderBalance(account.userBalance) : "Ví"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className={styles.mobileQuickLoginBtn}
                disabled={loading || account?.authPending}
                onClick={() => account?.signInWithGoogle()}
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
