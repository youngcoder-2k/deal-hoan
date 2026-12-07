"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { GiftIcon } from "@phosphor-icons/react/dist/csr/Gift";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { SITE_CONTACT } from "@/lib/content/contact";
import AccountModal from "@/app/components/account-modal";
import { getPendingRefCode } from "@/lib/referral/device-fingerprint";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import { getVietnamNowParts } from "@/lib/deals/flash-deals";
import {
  isPeakVoucherBurstWindow,
  PEAK_VOUCHER_HOURS_VN,
  type LiveVoucherCategory,
  type LiveVoucherLink,
  type LiveVoucherPost,
} from "@/lib/deals/telegram-vouchers";
import type { LiveVouchersQueryResult } from "@/lib/deals/live-vouchers-store";
import {
  buildShopeeAffiliateUrl,
  DEFAULT_SHOPEE_AFFILIATE_ID,
  extractUrlFromText,
  formatSubIdForUser,
  isLazadaUrl,
  isShopeeFoodUrl,
  isShopeeUrl,
  isTikTokUrl,
} from "@/lib/deals/affiliate";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import homeStyles from "../home-redesign.module.css";
import s from "./ma-giam-gia.module.css";

function formatHeaderBalance(amount: number): string {
  if (amount <= 0) return "0đ";
  if (amount < 1000) return `${amount}đ`;
  const inK = amount / 1000;
  if (Number.isInteger(inK)) return `${inK}k`;
  return `${Math.round(inK * 10) / 10}k`;
}

function getNextPeakSlotCountdown(nowMs: number) {
  const vn = getVietnamNowParts(nowMs);
  const nowSec = vn.hour * 3600 + vn.minute * 60 + vn.second;

  let nextHour: number = PEAK_VOUCHER_HOURS_VN[0];
  let secondsUntil = 0;

  for (const h of PEAK_VOUCHER_HOURS_VN) {
    const slotSec = h * 3600;
    if (slotSec > nowSec) {
      nextHour = h;
      secondsUntil = slotSec - nowSec;
      break;
    }
  }

  if (secondsUntil === 0) {
    nextHour = PEAK_VOUCHER_HOURS_VN[0];
    secondsUntil = 24 * 3600 - nowSec;
  }

  return {
    nextSlot: `${String(nextHour).padStart(2, "0")}:00`,
    hh: String(Math.floor(secondsUntil / 3600)).padStart(2, "0"),
    mm: String(Math.floor((secondsUntil % 3600) / 60)).padStart(2, "0"),
    ss: String(secondsUntil % 60).padStart(2, "0"),
    isBurst: isPeakVoucherBurstWindow(nowMs),
  };
}

function formatShortTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const vn = getVietnamNowParts(ms);
  return `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}`;
}

/** Trims repeated prefixes like "Back Mã HVLPD1" or "Đã dùng 96%" already shown as pills. */
function getCrispTitle(post: LiveVoucherPost): string {
  let t = post.title;
  t = t.replace(/^back\s+mã\s+[A-Z0-9]{4,24}\s*[:\-–]?\s*/i, "");
  if (post.usedPercent !== null) {
    t = t.replace(/\.?\s*đã\s+dùng\s+\d{1,3}%\s*$/i, "");
  }
  t = t.replace(/^[🔥⚡📣⭐️👉\s]+/, "").replace(/[🔥⚡]+$/g, "").trim();
  if (!t) return post.title;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Banner-only back alerts (linking to shopee.vn/m/...) must be saved on the banner, not typed manually. */
function isBannerOnlyBackPost(post: LiveVoucherPost): boolean {
  if (post.category !== "back") return false;
  const hasBannerLink = post.links.some((l) => /shopee\.vn\/m\//i.test(l.cleanShopeeUrl));
  const hasWalletLink = post.links.some((l) =>
    /shopee\.vn\/user\/voucher-wallet/i.test(l.cleanShopeeUrl)
  );
  return hasBannerLink && !hasWalletLink;
}

/** Shortens verbose button labels to crisp 2-3 word CTAs. */
function getShortButtonLabel(link: LiveVoucherLink, index: number, total: number): string {
  const l = link.label.toLowerCase();
  if (link.isProduct) return total > 1 ? `Săn mẫu ${index + 1}` : "Săn ngay";
  if (l.includes("list")) return "List áp mã";
  if (l.includes("kho voucher")) return "Kho Voucher";
  if (l.includes("shopeevip")) return "Lưu trên banner";
  if (l.includes("ig")) return "Lưu trên banner";
  if (l.includes("nhập mã")) return "Nhập mã";
  if (/shopee\.vn\/m\//i.test(link.cleanShopeeUrl)) return "Lưu trên banner";
  return "Lưu mã";
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function MaGiamGiaClient({
  initialData,
  initialCategory = "all",
  initialQuery = "",
}: {
  initialData: LiveVouchersQueryResult;
  initialCategory?: "all" | LiveVoucherCategory;
  initialQuery?: string;
}) {
  const [data, setData] = useState<LiveVouchersQueryResult>(initialData);
  const [category, setCategory] = useState<"all" | LiveVoucherCategory>(initialCategory);
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedLinkIds, setExpandedLinkIds] = useState<Record<string, boolean>>({});
  const [toastMsg, setToastMsg] = useState("");

  // Auth & wallet state
  const [user, setUser] = useState<User | null>(null);
  const [isServerAdmin, setIsServerAdmin] = useState(false);
  const isUserAdmin = Boolean(user?.app_metadata?.role === "admin" || isServerAdmin);
  const [authPending, setAuthPending] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"orders" | "referral" | "withdraw">("orders");
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [userLockedBalance, setUserLockedBalance] = useState(0);
  const [isReferredUser, setIsReferredUser] = useState<boolean | null>(null);
  const [authModalLink, setAuthModalLink] = useState<{
    postTitle: string;
    link: LiveVoucherLink;
  } | null>(null);

  const [nowTickMs, setNowTickMs] = useState(() => {
    const baseMs = Date.parse(initialData.updatedAt);
    return Number.isFinite(baseMs) ? baseMs : 0;
  });
  const [countdown, setCountdown] = useState(() => {
    const baseMs = Date.parse(initialData.updatedAt);
    return getNextPeakSlotCountdown(Number.isFinite(baseMs) ? baseMs : 0);
  });

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didMountRef = useRef(false);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 2000);
  }, []);

  const openAccountDialog = (tab: "orders" | "referral" | "withdraw" = "orders") => {
    setAccountInitialTab(tab);
    setAccountOpen(true);
  };

  const applyAccountSnapshot = useCallback(
    (snap: Awaited<ReturnType<typeof fetchUserAccount>>) => {
      if (!snap) return;
      setUserBalance(snap.wallet.balance);
      setUserLockedBalance(Number(snap.wallet.locked_balance ?? 0));
      setIsReferredUser(snap.isReferredUser);
      if (snap.isAdmin) setIsServerAdmin(true);
    },
    []
  );

  const fetchUserBalance = useCallback(
    (force = false) => {
      if (!user?.id) return;
      void fetchUserAccount(user.id, { force }).then(applyAccountSnapshot);
    },
    [user?.id, applyAccountSnapshot]
  );

  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setNowTickMs(now);
      setCountdown(getNextPeakSlotCountdown(now));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (mounted && sessionData.session?.user) setUser(sessionData.session.user);
    });
    supabase.auth.getUser().then(({ data: userData }) => {
      if (mounted) setUser(userData.user);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUser(session?.user ?? null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let mounted = true;
    const cached = getCachedAccount(user.id);
    if (cached) {
      queueMicrotask(() => {
        if (mounted) applyAccountSnapshot(cached);
      });
    }
    void fetchUserAccount(user.id, { force: false }).then((snap) => {
      if (mounted && snap) applyAccountSnapshot(snap);
    });
    return () => {
      mounted = false;
    };
  }, [user?.id, applyAccountSnapshot]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadFeed = useCallback(
    async (opts?: { silent?: boolean; forceRefresh?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const qs = new URLSearchParams({ category, limit: "50" });
        if (debouncedQuery) qs.set("q", debouncedQuery);
        if (opts?.forceRefresh) qs.set("refresh", "1");
        const res = await fetch(`/api/live-vouchers?${qs.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: LiveVouchersQueryResult = await res.json();
        setData(next);
      } catch {
        if (!opts?.silent) notify("Chưa tải được mã mới");
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [category, debouncedQuery, notify]
  );

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    void loadFeed({ silent: false });
  }, [loadFeed]);

  useEffect(() => {
    const intervalMs = countdown.isBurst ? 3000 : 60000;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadFeed({ silent: true });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [countdown.isBurst, loadFeed]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const signInWithGoogle = async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return notify("Tính năng đăng nhập chưa khả dụng");
    setAuthPending(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=/ma-giam-gia`,
      },
    });
    if (error) {
      setAuthPending(false);
      notify("Lỗi đăng nhập Google");
    }
  };

  const signOut = async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setAuthPending(true);
    const { error } = await supabase.auth.signOut();
    setAuthPending(false);
    if (error) return notify("Lỗi đăng xuất");
    clearAccountCache();
    setUser(null);
    setUserBalance(null);
    setUserLockedBalance(0);
    setIsReferredUser(null);
    notify("Đã đăng xuất");
  };

  const handleHeaderSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = extractUrlFromText(searchInput);
    if (
      rawUrl &&
      (isShopeeUrl(rawUrl) ||
        isShopeeFoodUrl(rawUrl) ||
        isLazadaUrl(rawUrl) ||
        isTikTokUrl(rawUrl))
    ) {
      try {
        sessionStorage.setItem("dealhoan_pending_calc_link", rawUrl);
      } catch {}
      window.location.href = "/";
      return;
    }
    setDebouncedQuery(searchInput.trim());
  };

  const openShopeeLink = (cleanUrl: string, allowGuest = false) => {
    const subId = user?.id
      ? formatSubIdForUser(user.id)
      : allowGuest
        ? "dealhoan"
        : "dealhoan";
    const tracked = buildShopeeAffiliateUrl(cleanUrl, {
      affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
      subId,
    });
    const isMobile =
      typeof navigator !== "undefined" &&
      /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = tracked;
    } else {
      window.open(tracked, "_blank", "noopener,noreferrer");
    }
  };

  const handleActionClick = (post: LiveVoucherPost, link: LiveVoucherLink) => {
    if (!user) {
      setAuthModalLink({ postTitle: post.title, link });
      return;
    }
    openShopeeLink(link.cleanShopeeUrl);
  };

  const handleCopyCode = async (postId: string, code: string) => {
    const ok = await copyTextWithFallback(code);
    if (ok) {
      const k = `${postId}:${code}`;
      setCopiedKey(k);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1600);
      notify(`Đã copy ${code}`);
    } else {
      notify("Không sao chép được mã");
    }
  };

  const tabs: { key: "all" | LiveVoucherCategory; label: string }[] = useMemo(
    () => [
      { key: "all", label: "Tất cả" },
      { key: "back", label: "Mã Back" },
      { key: "voucher", label: "Khung giờ" },
      { key: "deal", label: "Deal hời" },
    ],
    []
  );

  return (
    <div className={`${homeStyles.page} ${s.page}`}>
      {/* Shared Utility Bar */}
      <div className="utility">
        <div className="container">
          <div className="utility-left">
            <span>Mua sắm thông minh · Hoàn tiền thật · Tiết kiệm mỗi ngày</span>
          </div>
          <div className="utility-right">
            <a href={SITE_CONTACT.hotlineHref} className={homeStyles.utilityContact}>
              <PhoneCallIcon size={14} weight="fill" aria-hidden="true" />
              <span>Hotline: {SITE_CONTACT.hotlineDisplay}</span>
            </a>
            <a
              href={SITE_CONTACT.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={homeStyles.utilityContact}
            >
              <FacebookLogoIcon size={14} weight="fill" aria-hidden="true" />
              <span>Facebook</span>
            </a>
            <span className={homeStyles.utilityDivider} aria-hidden="true" />
            <Link href="/#how" className={homeStyles.utilityNavLink}>Cách hoạt động</Link>
            <Link href="/#faq" className={homeStyles.utilityNavLink}>Câu hỏi thường gặp</Link>
            <a href="#contact">Liên hệ</a>
          </div>
        </div>
      </div>

      {/* Shared Sticky Header */}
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

          <form className="search" onSubmit={handleHeaderSearchSubmit}>
            <MagnifyingGlassIcon size={19} aria-hidden="true" />
            <input
              aria-label="Tìm mã giảm giá hoặc dán link sản phẩm"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã giảm giá, deal hoàn tiền…"
            />
            <button type="submit">Tìm mã</button>
          </form>

          <nav>
            <Link href="/san-deal">
              <FlameIcon size={18} weight="fill" aria-hidden="true" /> Săn Deal 1K
            </Link>
            <Link className="active" href="/ma-giam-gia">
              <TagIcon size={18} weight="fill" aria-hidden="true" /> Mã giảm giá
            </Link>
          </nav>

          <div className="account">
            <Link href="/san-deal" className={homeStyles.mobileDealsPill} title="Săn Deal Flash Sale 1K">
              <FlameIcon size={14} weight="fill" aria-hidden="true" />
              <span>Deal 1K</span>
            </Link>
            {user ? (
              <>
                {isUserAdmin && (
                  <Link href="/admin" className="header-admin-btn" title="Bảng Quản Trị">
                    <GearSixIcon size={15} weight="bold" aria-hidden="true" />
                    <span>Quản trị</span>
                  </Link>
                )}
                {isReferredUser === false && !getPendingRefCode() && (
                  <button
                    type="button"
                    className="header-ref-btn"
                    onMouseEnter={() => fetchUserBalance(false)}
                    onTouchStart={() => fetchUserBalance(false)}
                    onClick={() => openAccountDialog("referral")}
                  >
                    <GiftIcon size={15} weight="fill" aria-hidden="true" />
                    <span className="header-ref-full">Mời bạn · 5%</span>
                    <span className="header-ref-short">+5%</span>
                  </button>
                )}
                {isReferredUser === true && userLockedBalance > 0 && (
                  <button
                    type="button"
                    className="header-ref-btn header-ref-bonus"
                    onMouseEnter={() => fetchUserBalance(false)}
                    onTouchStart={() => fetchUserBalance(false)}
                    onClick={() => openAccountDialog("referral")}
                  >
                    <GiftIcon size={15} weight="fill" aria-hidden="true" />
                    <span className="header-ref-full">Quà {formatHeaderBalance(userLockedBalance)}</span>
                    <span className="header-ref-short">{formatHeaderBalance(userLockedBalance)}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="account-wallet-btn"
                  onMouseEnter={() => fetchUserBalance(false)}
                  onTouchStart={() => fetchUserBalance(false)}
                  onClick={() => openAccountDialog("orders")}
                  title="Mở ví hoàn tiền & rút tiền"
                >
                  <span className="account-avatar">
                    {user.user_metadata?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={user.user_metadata.avatar_url} alt="" />
                    ) : (
                      (user.user_metadata?.full_name || user.email || "U").charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className="account-name">
                    {String(user.user_metadata?.full_name ?? user.email ?? "Tài khoản").split(" ")[0]}
                  </span>
                  <span className="account-balance-tag">
                    {userBalance !== null ? formatHeaderBalance(userBalance) : "Ví tiền"}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authPending}
                onClick={() => void signInWithGoogle()}
                className="account-login-btn"
              >
                {authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className={s.main}>
        {/* Slim Top Strip */}
        <section className={s.topBar} aria-label="Mã giảm giá Shopee">
          <div className={s.topLeft}>
            <h1 className={s.topTitle}>Mã giảm giá Shopee</h1>
            {user ? (
              <span className={s.cashbackPill}>
                <CheckIcon size={13} weight="bold" aria-hidden="true" />
                Tự động hoàn tiền
              </span>
            ) : (
              <button
                type="button"
                className={s.cashbackLoginPill}
                disabled={authPending}
                onClick={() => void signInWithGoogle()}
              >
                Đăng nhập nhận hoàn
              </button>
            )}
          </div>

          <div className={s.clockBox}>
            <span className={s.liveDot} aria-hidden="true" />
            <span className={s.clockText}>
              {countdown.isBurst ? "Đang back mã" : `Khung ${countdown.nextSlot}`}
            </span>
            <div className={s.countdownDigits} aria-label="Đếm ngược khung giờ">
              <span className={s.digitCell}>{countdown.hh}</span>
              <span className={s.digitColon}>:</span>
              <span className={s.digitCell}>{countdown.mm}</span>
              <span className={s.digitColon}>:</span>
              <span className={s.digitCell}>{countdown.ss}</span>
            </div>
          </div>
        </section>

        {/* Minimal Filter Row */}
        <div className={s.filterBar}>
          <div className={s.tabRow} role="tablist" aria-label="Loại mã">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={category === tab.key}
                className={`${s.tabBtn} ${category === tab.key ? s.tabBtnActive : ""}`}
                onClick={() => setCategory(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={s.refreshBtn}
            disabled={loading}
            onClick={() => void loadFeed({ silent: false, forceRefresh: true })}
            title="Cập nhật mới nhất"
            aria-label="Cập nhật mới nhất"
          >
            <ArrowClockwiseIcon
              size={16}
              weight="bold"
              className={loading ? s.spin : ""}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Mobile-only Search */}
        <div className={s.mobileSearchWrap}>
          <div className={s.searchWrap}>
            <MagnifyingGlassIcon size={16} aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã..."
              aria-label="Tìm mã giảm giá"
            />
            {searchInput && (
              <button
                type="button"
                className={s.clearBtn}
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                }}
                aria-label="Xóa"
              >
                <XIcon size={12} weight="bold" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Clean 3-column Voucher Cards */}
        {data.items.length === 0 ? (
          <div className={s.emptyState}>
            <h3>Chưa có mã phù hợp</h3>
            <p>Thử chọn mục khác hoặc tải lại.</p>
            <button
              type="button"
              className={s.primaryBtn}
              onClick={() => {
                setCategory("all");
                setSearchInput("");
                setDebouncedQuery("");
              }}
            >
              Xem tất cả
            </button>
          </div>
        ) : (
          <div className={s.grid}>
            {data.items.map((post) => {
              const isBodyExpanded = Boolean(expandedIds[post.id]);
              const isLinksExpanded = Boolean(expandedLinkIds[post.id]);
              const crispTitle = getCrispTitle(post);
              const showBody = Boolean(post.body) && post.category !== "back";
              const isLongBody = showBody && (post.body.length > 90 || post.body.includes("\n"));

              const visibleLinks = isLinksExpanded ? post.links : post.links.slice(0, 2);
              const hiddenLinkCount = post.links.length - visibleLinks.length;
              const bannerOnly = isBannerOnlyBackPost(post);
              const copyableCodes = bannerOnly ? [] : post.codes;
              const postedMs = Date.parse(post.postedAt) || 0;
              const isExpiredBack =
                post.category === "back" &&
                nowTickMs > 0 &&
                postedMs > 0 &&
                nowTickMs - postedMs > 15 * 60 * 1000;

              const catLabel =
                post.category === "back"
                  ? isExpiredBack
                    ? "QUA KHUNG"
                    : "BACK"
                  : post.category === "voucher"
                    ? "MÃ"
                    : "DEAL";
              const catClass =
                post.category === "back"
                  ? isExpiredBack
                    ? s.catExpired
                    : s.catBack
                  : post.category === "voucher"
                    ? s.catVoucher
                    : s.catDeal;

              return (
                <article
                  key={post.id}
                  className={`${s.card} ${
                    post.category === "back" && !isExpiredBack ? s.cardBack : ""
                  } ${isExpiredBack ? s.cardExpired : ""}`}
                >
                  <div className={s.cardTop}>
                    <div className={s.cardBadges}>
                      <span className={`${s.catBadge} ${catClass}`}>
                        {post.category === "back" && (
                          <LightningIcon size={11} weight="fill" aria-hidden="true" />
                        )}
                        {catLabel}
                      </span>
                      {post.usedPercent !== null && (
                        <span className={s.usedPill}>Dùng {post.usedPercent}%</span>
                      )}
                    </div>
                    <span className={s.timeText}>{formatShortTime(post.postedAt)}</span>
                  </div>

                  <div className={s.cardMain}>
                    {post.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={post.imageUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className={s.thumb}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    <div className={s.cardInfo}>
                      <h2 className={s.cardTitle} title={crispTitle}>
                        {crispTitle}
                      </h2>
                      {showBody && (
                        <>
                          <p
                            className={`${s.cardSub} ${
                              isBodyExpanded ? s.cardSubExpanded : ""
                            }`}
                          >
                            {post.body}
                          </p>
                          {isLongBody && (
                            <button
                              type="button"
                              className={s.expandLink}
                              onClick={() =>
                                setExpandedIds((prev) => ({
                                  ...prev,
                                  [post.id]: !prev[post.id],
                                }))
                              }
                            >
                              {isBodyExpanded ? "Thu gọn" : "Chi tiết"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {copyableCodes.length > 0 && (
                    <div className={s.codeRow}>
                      {copyableCodes.slice(0, 2).map((code) => {
                        const isCopied = copiedKey === `${post.id}:${code}`;
                        return (
                          <button
                            key={code}
                            type="button"
                            className={`${s.codeBtn} ${isCopied ? s.codeBtnCopied : ""}`}
                            onClick={() => void handleCopyCode(post.id, code)}
                            title="Copy mã"
                          >
                            <span>{code}</span>
                            {isCopied ? (
                              <CheckIcon size={13} weight="bold" aria-hidden="true" />
                            ) : (
                              <CopyIcon size={13} aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {visibleLinks.length > 0 && (
                    <div className={s.actionsRow}>
                      {visibleLinks.map((link, idx) => (
                        <button
                          key={`${post.id}-${link.cleanShopeeUrl}`}
                          type="button"
                          className={idx === 0 ? s.primaryBtn : s.secondaryBtn}
                          onClick={() => handleActionClick(post, link)}
                        >
                          <span>{getShortButtonLabel(link, idx, post.links.length)}</span>
                          <ArrowRightIcon size={12} weight="bold" aria-hidden="true" />
                        </button>
                      ))}
                      {hiddenLinkCount > 0 && (
                        <button
                          type="button"
                          className={s.moreLinksBtn}
                          onClick={() =>
                            setExpandedLinkIds((prev) => ({ ...prev, [post.id]: true }))
                          }
                        >
                          +{hiddenLinkCount}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Guest Auth Modal */}
      {authModalLink && (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="voucher-auth-title"
          onClick={() => setAuthModalLink(null)}
        >
          <div className={s.modalCard} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={s.modalClose}
              onClick={() => setAuthModalLink(null)}
              aria-label="Đóng"
            >
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
            <h2 id="voucher-auth-title" className={s.modalTitle}>
              Đăng nhập để nhận hoàn tiền
            </h2>
            <p className={s.modalDesc}>
              Đăng nhập Google để đơn dùng mã này tự động cộng tiền hoàn về ví DealHoàn.
            </p>
            <button
              type="button"
              className={s.modalPrimaryBtn}
              disabled={authPending}
              onClick={() => void signInWithGoogle()}
            >
              <ShoppingCartIcon size={17} weight="bold" aria-hidden="true" />
              {authPending ? "Đang mở…" : "Đăng nhập Google"}
            </button>
            <button
              type="button"
              className={s.modalSecondaryLink}
              onClick={() => {
                const target = authModalLink.link.cleanShopeeUrl;
                setAuthModalLink(null);
                openShopeeLink(target, true);
              }}
            >
              <span>Mở Shopee ngay (không hoàn)</span>
              <ArrowRightIcon size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {accountOpen && user && (
        <AccountModal
          key={`${user.id}-${accountInitialTab}`}
          user={user}
          initialBalance={userBalance ?? undefined}
          initialTab={accountInitialTab}
          isReferredUser={isReferredUser}
          onClose={() => {
            setAccountOpen(false);
            fetchUserBalance();
          }}
          onSignOut={() => {
            setAccountOpen(false);
            void signOut();
          }}
          onNotify={notify}
        />
      )}

      {toastMsg && (
        <div className={s.toast} role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
