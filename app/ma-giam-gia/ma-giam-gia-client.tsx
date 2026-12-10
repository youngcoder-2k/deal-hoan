"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { HandbagSimpleIcon } from "@phosphor-icons/react/dist/csr/HandbagSimple";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { AlarmIcon } from "@phosphor-icons/react/dist/csr/Alarm";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { WalletAvatarSwap } from "@/app/components/header-swap-icon";
import { VoucherNavigation, VoucherSkeleton } from "./voucher-shell";
import { VoucherRow } from "./voucher-row";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";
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
    today: vn.dateStr,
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

const filters = [
  { key: "all", label: "Tất cả", Icon: HandbagSimpleIcon },
  { key: "back", label: "Mã Back", Icon: LightningIcon },
  { key: "voucher", label: "Khung giờ", Icon: ClockIcon },
  { key: "deal", label: "Deal hời", Icon: TagIcon },
] as const;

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

const AccountModal = dynamic(() => import("@/app/components/account-modal"), {
  ssr: false,
});

const preloadAccountModal = () => {
  void import("@/app/components/account-modal");
};

export default function MaGiamGiaClient({
  initialData,
  initialCategory = "all",
  initialQuery = "",
}: {
  initialData: LiveVouchersQueryResult;
  initialCategory?: "all" | LiveVoucherCategory;
  initialQuery?: string;
}) {
  const router = useRouter();
  const [result, setResult] = useState({ data: initialData, category: initialCategory, query: initialQuery });
  const { data } = result;
  const [category, setCategory] = useState<"all" | LiveVoucherCategory>(initialCategory);
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const filterChanged = result.category !== category || result.query !== debouncedQuery;
  const loading = refreshing || (filterChanged && !failed);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState("");

  // Auth & wallet state
  const [user, setUser] = useState<User | null>(null);
  const [isServerAdmin, setIsServerAdmin] = useState(false);
  const isUserAdmin = Boolean(user?.app_metadata?.role === "admin" || isServerAdmin);
  const [authPending, setAuthPending] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"orders" | "referral" | "withdraw">("orders");
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [isReferredUser, setIsReferredUser] = useState<boolean | null>(null);
  const [authModalLink, setAuthModalLink] = useState<{
    postTitle: string;
    link: LiveVoucherLink;
  } | null>(null);

  const [nowTickMs, setNowTickMs] = useState(() => {
    const baseMs = Date.parse(initialData.updatedAt);
    return Number.isFinite(baseMs) ? baseMs : 0;
  });
  const countdown = getNextPeakSlotCountdown(nowTickMs);
  const updatedMs = Date.parse(data.updatedAt);
  const freshness = nowTickMs - updatedMs < 60000
    ? "Vừa cập nhật"
    : "Cập nhật " + formatShortTime(data.updatedAt);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didMountRef = useRef(false);
  const userId = user?.id;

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
      setIsReferredUser(snap.isReferredUser);
      if (snap.isAdmin) setIsServerAdmin(true);
    },
    []
  );

  const fetchUserBalance = useCallback(
    (force = false) => {
      if (!userId) return;
      void fetchUserAccount(userId, { force }).then(applyAccountSnapshot);
    },
    [userId, applyAccountSnapshot]
  );

  useEffect(() => {
    const tick = () => setNowTickMs(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (mounted) setUser(sessionData.session?.user ?? null);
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
    if (!userId) return;
    let mounted = true;
    const cached = getCachedAccount(userId);
    if (cached) {
      queueMicrotask(() => {
        if (mounted) applyAccountSnapshot(cached);
      });
    }
    void fetchUserAccount(userId, { force: false }).then((snap) => {
      if (mounted && snap) applyAccountSnapshot(snap);
    });
    return () => {
      mounted = false;
    };
  }, [userId, applyAccountSnapshot]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // A slow poll or a previous search must never overwrite the current filter.
  const loadFeed = useCallback(
    async (mode: "filter" | "poll" | "refresh") => {
      if (mode === "poll" && requestRef.current) return;
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (mode !== "poll") {
        setRefreshing(mode === "refresh");
        setFailed(false);
      }
      try {
        const qs = new URLSearchParams({ category, limit: "50" });
        if (debouncedQuery) qs.set("q", debouncedQuery);
        if (mode === "refresh") qs.set("refresh", "1");
        const res = await fetch(`/api/live-vouchers?${qs}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: LiveVouchersQueryResult = await res.json();
        if (!controller.signal.aborted) {
          setResult({ data: next, category, query: debouncedQuery });
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (requestRef.current === controller) {
          requestRef.current = null;
          setRefreshing(false);
        }
      }
    },
    [category, debouncedQuery]
  );

  useEffect(() => {
    if (didMountRef.current) void loadFeed("filter");
    didMountRef.current = true;
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [loadFeed]);

  useEffect(() => {
    if (authModalLink) dialogRef.current?.showModal();
  }, [authModalLink]);

  useEffect(() => {
    const intervalMs = countdown.isBurst ? 3000 : 60000;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadFeed("poll");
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
      router.push("/");
      return;
    }
    setDebouncedQuery(searchInput.trim());
  };

  const openShopeeLink = (cleanUrl: string) => {
    const subId = userId ? formatSubIdForUser(userId) : "dealhoan";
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
      notify(`Đã sao chép ${code}`);
    } else {
      notify("Không sao chép được mã");
    }
  };

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.nav}>
          <VoucherNavigation />
          <form className={s.search} role="search" onSubmit={handleHeaderSearchSubmit}>
            <button type="submit" aria-label="Tìm mã"><MagnifyingGlassIcon aria-hidden="true" /></button>
            <input
              type="search"
              aria-label="Tìm mã giảm giá hoặc dán link sản phẩm"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="Tìm mã giảm giá"
            />
          </form>
          <div className={user ? "account" : s.guest}>
            {user ? (
              <>
                {isUserAdmin && (
                  <Link href="/admin" className="header-admin-btn" title="Bảng Quản Trị">
                    <GearSixIcon size={15} weight="bold" aria-hidden="true" />
                    <span>Quản trị</span>
                  </Link>
                )}
                <button
                  type="button"
                  className="account-wallet-btn"
                  onMouseEnter={() => {
                    preloadAccountModal();
                    fetchUserBalance(false);
                  }}
                  onTouchStart={() => {
                    preloadAccountModal();
                    fetchUserBalance(false);
                  }}
                  onClick={() => openAccountDialog("orders")}
                  title={isReferredUser ? "Mở ví hoàn tiền, quà chào mừng & rút tiền" : "Mở ví hoàn tiền, mời bạn nhận 5% & rút tiền"}
                >
                  <WalletAvatarSwap
                    avatarUrl={user.user_metadata?.avatar_url}
                    fallbackInitial={(user.user_metadata?.full_name || user.email || "U").charAt(0).toUpperCase()}
                  />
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
                className={s.login}
              >
                {authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className={s.main}>
        <section className={s.banner} aria-label="Lịch săn mã Shopee">
          <div className={s.intro}>
            <Image src="/brand/voucher-ticket.webp" className={s.mascot} alt=""
              width={504} height={420} unoptimized />
            <div>
              <h1>Mã giảm giá Shopee</h1>
              <p><CalendarBlankIcon aria-hidden="true" />Hôm nay, {countdown.today}</p>
            </div>
          </div>
          <div className={s.clock}>
            <AlarmIcon className={s.alarm} aria-hidden="true" />
            <div className={s.slot}>
              <strong>Khung {countdown.nextSlot}</strong>
              <span>Bắt đầu sau</span>
            </div>
            <div className={s.timer} role="timer" aria-label="Đếm ngược đến khung tiếp theo">
              <span>{countdown.hh}</span>:<span>{countdown.mm}</span>:<span>{countdown.ss}</span>
            </div>
          </div>
        </section>

        <div className={s.toolbar}>
          <div className={s.filters} role="group" aria-label="Loại mã">
            {filters.map(({ key, label, Icon }) => (
              <button key={key} type="button" aria-pressed={category === key}
                onClick={() => setCategory(key)}>
                <Icon aria-hidden="true" />{label}
              </button>
            ))}
          </div>
          <div className={s.update}>
            <span className={s.status} role="status" data-error={failed}>
              {loading ? "Đang tải…" : failed ? "Chưa cập nhật" : countdown.isBurst ? "Đang back mã" : freshness}
            </span>
            <button type="button" disabled={loading} onClick={() => void loadFeed("refresh")}
              aria-label="Cập nhật mới nhất" title="Cập nhật mới nhất">
              <ArrowClockwiseIcon className={loading ? s.spin : undefined} aria-hidden="true" />
            </button>
          </div>
        </div>
        {failed && (
          <div className={s.error} role="alert">
            Chưa tải được mã mới.
            <button type="button" onClick={() => void loadFeed("refresh")}>Thử lại</button>
          </div>
        )}
        <section aria-label="Danh sách mã giảm giá" aria-busy={loading}>
          {filterChanged ? (
            loading && <VoucherSkeleton />
          ) : data.items.length ? (
            <div className={s.list}>
              {data.items.map(post => (
                <VoucherRow key={post.id} post={post} copiedKey={copiedKey}
                  expired={post.category === "back" && nowTickMs - Date.parse(post.postedAt) > 15 * 60 * 1000}
                  onCopy={handleCopyCode} onOpen={handleActionClick} />
              ))}
            </div>
          ) : !failed && (
            <div className={s.empty} role="status">
              <h2>Chưa có mã phù hợp</h2>
              <p>Thử chọn mục khác hoặc tìm với từ khóa ngắn hơn.</p>
              <button type="button" className={s.action} onClick={() => {
                if (category === "all" && !debouncedQuery) void loadFeed("refresh");
                setCategory("all");
                setSearchInput("");
                setDebouncedQuery("");
              }}>Xem tất cả</button>
            </div>
          )}
        </section>
      </main>

      {/* Guest Auth Modal */}
      {authModalLink && (
        <dialog ref={dialogRef} className={s.dialog} aria-labelledby="voucher-auth-title"
          onCancel={() => setAuthModalLink(null)} onClick={e => {
            if (e.target === e.currentTarget) setAuthModalLink(null);
          }}>
          <div className={s.modalCard}>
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
                openShopeeLink(target);
              }}
            >
              <span>Mở Shopee ngay (không hoàn)</span>
              <ArrowRightIcon size={13} aria-hidden="true" />
            </button>
          </div>
        </dialog>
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
