"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { SlidersHorizontalIcon } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { HeartIcon } from "@phosphor-icons/react/dist/csr/Heart";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { ShuffleIcon } from "@phosphor-icons/react/dist/csr/Shuffle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { SITE_CONTACT } from "@/lib/content/contact";
import { DealHubTabs } from "@/app/components/deal-hub-tabs";
import { DealHubSwapIcon, WalletAvatarSwap } from "@/app/components/header-swap-icon";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import {
  FLASH_SALE_SLOTS,
  getVietnamNowParts,
  slotToMinutes,
  type FlashDealItem,
  type FlashDealSort,
  type FlashDealTier,
  type FlashDealsQueryResult,
} from "@/lib/deals/flash-deals-shared";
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
import { formatPrice } from "@/lib/deals/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import homeStyles from "../home-redesign.module.css";
import s from "./san-deal.module.css";

const FAV_STORAGE_KEY = "dealhoan_flash_favs_v1";
const HIDDEN_STORAGE_KEY = "dealhoan_flash_hidden_v1";

type ViewMode = "live" | "favorites" | "hidden";

function formatHeaderBalance(amount: number): string {
  if (amount <= 0) return "0đ";
  if (amount < 1000) return `${amount}đ`;
  const inK = amount / 1000;
  if (Number.isInteger(inK)) {
    return `${inK}k`;
  }
  const rounded = Math.round(inK * 10) / 10;
  return `${rounded}k`;
}

function getNextSlotCountdown(nowMs: number) {
  const vn = getVietnamNowParts(nowMs);
  const nowSec = vn.hour * 3600 + vn.minute * 60 + vn.second;

  let activeSlot: string = FLASH_SALE_SLOTS[0];
  let nextSlot: string = FLASH_SALE_SLOTS[0];
  let secondsUntilNext = 0;

  for (let i = 0; i < FLASH_SALE_SLOTS.length; i++) {
    const slotSec = slotToMinutes(FLASH_SALE_SLOTS[i]) * 60;
    if (slotSec <= nowSec) {
      activeSlot = FLASH_SALE_SLOTS[i];
    }
    if (slotSec > nowSec) {
      nextSlot = FLASH_SALE_SLOTS[i];
      secondsUntilNext = slotSec - nowSec;
      break;
    }
  }

  if (secondsUntilNext === 0) {
    // Next slot is 00:00 tomorrow
    nextSlot = FLASH_SALE_SLOTS[0];
    secondsUntilNext = 24 * 3600 - nowSec;
  }

  const hh = String(Math.floor(secondsUntilNext / 3600)).padStart(2, "0");
  const mm = String(Math.floor((secondsUntilNext % 3600) / 60)).padStart(2, "0");
  const ss = String(secondsUntilNext % 60).padStart(2, "0");
  const clock = `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}:${String(vn.second).padStart(2, "0")}`;

  return { activeSlot, nextSlot, hh, mm, ss, clock, todayDate: vn.dateStr };
}

function getTierBadgeLabel(price: number): string | null {
  if (price <= 1500) return "DEAL 1K";
  if (price <= 9500) return "DEAL 9K";
  if (price <= 29500) return "DEAL 29K";
  return null;
}

function getStockTone(amount: number): { className: string; label: string } {
  if (amount >= 50) return { className: s.stockHigh, label: `SL: ${amount}` };
  if (amount >= 10) return { className: s.stockMid, label: `SL: ${amount}` };
  if (amount > 0) return { className: s.stockLow, label: `Còn ${amount}` };
  return { className: s.stockLow, label: "Sắp mở" };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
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

export default function SanDealClient({
  initialData,
  initialQuery = "",
  initialTier = "all",
  initialSlot = "all",
}: {
  initialData: FlashDealsQueryResult;
  initialQuery?: string;
  initialTier?: FlashDealTier;
  initialSlot?: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<FlashDealsQueryResult>(initialData);
  const [items, setItems] = useState<FlashDealItem[]>(initialData.items);

  // Filters
  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [date, setDate] = useState<string>(initialData.activeDate || "today");
  const [slot, setSlot] = useState<string>(initialSlot);
  const [tier, setTier] = useState<FlashDealTier>(initialTier);
  const [sort, setSort] = useState<FlashDealSort>("hot");
  const [minAmount, setMinAmount] = useState<number>(0);
  const [searchInput, setSearchInput] = useState<string>(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialQuery);
  const [seed, setSeed] = useState<number>(0);

  // Loading & UI state
  const [loading, setLoading] = useState<boolean>(false);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [fetchError, setFetchError] = useState("");
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string>("");
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Auth & wallet state (shared header parity with homepage)
  const [user, setUser] = useState<User | null>(null);
  const [isServerAdmin, setIsServerAdmin] = useState(false);
  const isUserAdmin = Boolean(user?.app_metadata?.role === "admin" || isServerAdmin);
  const [authPending, setAuthPending] = useState<boolean>(false);
  const [accountOpen, setAccountOpen] = useState<boolean>(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"orders" | "referral" | "withdraw">("orders");
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [isReferredUser, setIsReferredUser] = useState<boolean | null>(null);
  const [authModalDeal, setAuthModalDeal] = useState<{
    deal: FlashDealItem;
    intent: "hunt" | "copy";
  } | null>(null);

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
      if (!user?.id) return;
      void fetchUserAccount(user.id, { force }).then(applyAccountSnapshot);
    },
    [user?.id, applyAccountSnapshot]
  );

  // LocalStorage favorites & hidden
  const [favorites, setFavorites] = useState<FlashDealItem[]>([]);
  const [hiddenMap, setHiddenMap] = useState<Record<string, FlashDealItem>>({});

  // Live Vietnam countdown (initialized deterministically from SSR timestamp to avoid hydration mismatch)
  const [countdown, setCountdown] = useState(() => {
    const baseMs = Date.parse(initialData.updatedAt);
    return getNextSlotCountdown(Number.isFinite(baseMs) ? baseMs : 0);
  });

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const didMountRef = useRef(false);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 2400);
  }, []);

  // Live clock tick
  useEffect(() => {
    const tick = () => setCountdown(getNextSlotCountdown(Date.now()));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  // Load Supabase user
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (mounted) {
        setUser(sessionData.session?.user ?? null);
      }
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

  // Load wallet snapshot when signed in (same as homepage header)
  useEffect(() => {
    if (!user?.id) return;
    let mounted = true;
    const cached = getCachedAccount(user.id);
    if (cached) {
      queueMicrotask(() => {
        if (mounted) applyAccountSnapshot(cached);
      });
    }
    const loadAccount = (force = false) => {
      void fetchUserAccount(user.id, { force }).then((snap) => {
        if (mounted && snap) applyAccountSnapshot(snap);
      });
    };
    loadAccount(false);
    const onReferralUpdated = () => loadAccount(true);
    window.addEventListener("dealhoan:referral-updated", onReferralUpdated);
    return () => {
      mounted = false;
      window.removeEventListener("dealhoan:referral-updated", onReferralUpdated);
    };
  }, [user?.id, applyAccountSnapshot]);

  // Load favorites & hidden deals from localStorage
  useEffect(() => {
    try {
      const rawFavs = localStorage.getItem(FAV_STORAGE_KEY);
      if (rawFavs) {
        const parsed = JSON.parse(rawFavs);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
      const rawHidden = localStorage.getItem(HIDDEN_STORAGE_KEY);
      if (rawHidden) {
        const parsed = JSON.parse(rawHidden);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          setHiddenMap(parsed);
        }
      }
    } catch {
      // Ignore corrupted storage
    }
  }, []);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 260);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Fetch filtered deals from server API
  const fetchDeals = useCallback(
    async (opts: { page: number; append: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (opts.append) setLoadingMore(true);
      else setLoading(true);

      setFetchError("");
      try {
        const qs = new URLSearchParams({
          date,
          slot,
          tier,
          sort,
          page: String(opts.page),
          limit: "24",
        });
        if (debouncedQuery) qs.set("q", debouncedQuery);
        if (minAmount > 0) qs.set("minAmount", String(minAmount));
        if (sort === "random" && seed > 0) qs.set("seed", String(seed));

        const res = await fetch(`/api/flash-deals?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: FlashDealsQueryResult = await res.json();

        setData(next);
        setItems((prev) => {
          if (!opts.append) return next.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...next.items.filter((x) => !seen.has(x.id))];
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setFetchError("Chưa tải được danh sách deal. Vui lòng thử lại.");
        notify("Chưa tải được danh sách deal, vui lòng thử lại");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [date, slot, tier, sort, debouncedQuery, minAmount, seed, notify]
  );

  // Trigger API fetch when filters change (skip initial mount since SSR preloaded it)
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    void fetchDeals({ page: 1, append: false });
  }, [fetchDeals]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const signInWithGoogle = async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      notify("Tính năng đăng nhập chưa khả dụng lúc này");
      return;
    }
    setAuthPending(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=/san-deal`,
      },
    });
    if (error) {
      setAuthPending(false);
      notify("Lỗi đăng nhập Google, vui lòng thử lại");
    }
  };

  const signOut = async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setAuthPending(true);
    const { error } = await supabase.auth.signOut();
    setAuthPending(false);
    if (error) return notify("Lỗi đăng xuất, vui lòng thử lại");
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
    setViewMode("live");
    setDebouncedQuery(searchInput.trim());
  };

  const buildTrackedUrl = useCallback(
    (deal: FlashDealItem, allowGuest = false) => {
      const subId = user?.id
        ? formatSubIdForUser(user.id)
        : allowGuest
          ? "dealhoan"
          : "dealhoan";
      return buildShopeeAffiliateUrl(deal.productUrl, {
        affiliateId: DEFAULT_SHOPEE_AFFILIATE_ID,
        subId,
      });
    },
    [user?.id]
  );

  const openAffiliateDestination = (url: string) => {
    const isMobile =
      typeof navigator !== "undefined" &&
      /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = url;
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleHuntClick = (deal: FlashDealItem) => {
    if (!user) {
      setAuthModalDeal({ deal, intent: "hunt" });
      return;
    }
    openAffiliateDestination(buildTrackedUrl(deal));
  };

  const handleCopyDealLink = async (deal: FlashDealItem) => {
    if (!user) {
      setAuthModalDeal({ deal, intent: "copy" });
      return;
    }
    const tracked = buildTrackedUrl(deal);
    const ok = await copyTextWithFallback(tracked);
    if (ok) {
      setCopiedId(deal.id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
      notify("✓ Đã copy link hoàn tiền");
    } else {
      notify("Không thể sao chép link trên trình duyệt này");
    }
  };

  const favoriteIdSet = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const hiddenList = useMemo(() => Object.values(hiddenMap), [hiddenMap]);

  const toggleFavorite = (deal: FlashDealItem) => {
    setFavorites((prev) => {
      const exists = prev.some((d) => d.id === deal.id);
      const next = exists
        ? prev.filter((d) => d.id !== deal.id)
        : [deal, ...prev].slice(0, 120);
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      notify(exists ? "Đã bỏ khỏi Yêu thích" : "♥ Đã lưu vào Yêu thích");
      return next;
    });
  };

  const toggleHidden = (deal: FlashDealItem) => {
    setHiddenMap((prev) => {
      const next = { ...prev };
      const wasHidden = Boolean(next[deal.id]);
      if (wasHidden) {
        delete next[deal.id];
        notify("Đã hiện lại deal");
      } else {
        const keys = Object.keys(next);
        if (keys.length >= 300) {
          delete next[keys[0]];
        }
        next[deal.id] = deal;
        notify("Đã ẩn deal khỏi danh sách");
      }
      try {
        localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleRandomShuffle = () => {
    setViewMode("live");
    setSort("random");
    setSeed(Math.floor(Date.now() % 1_000_000_000) + Math.floor(Math.random() * 10000));
  };

  const resetAllFilters = () => {
    setViewMode("live");
    setSlot("all");
    setTier("all");
    setMinAmount(0);
    setSearchInput("");
    setDebouncedQuery("");
    setSort("hot");
  };

  const displayedItems = useMemo(() => {
    if (viewMode === "favorites") return favorites;
    if (viewMode === "hidden") return hiddenList;
    return items.filter((item) => !hiddenMap[item.id]);
  }, [viewMode, favorites, hiddenList, items, hiddenMap]);

  const isViewingToday = data.activeDate === countdown.todayDate;

  const visibleSlots = useMemo(() => {
    const active = data.availableSlots.filter(
      (slotKey) => (data.slotCounts[slotKey] || 0) > 0 || slot === slotKey
    );
    return active.length > 0 ? active : data.availableSlots;
  }, [data.availableSlots, data.slotCounts, slot]);

  const tierChips: { key: FlashDealTier; label: string }[] = [
    { key: "all", label: "Tất cả" },
    { key: "1k", label: "1K" },
    { key: "9k", label: "9K" },
    { key: "29k", label: "29K" },
    { key: "99k", label: "99K" },
    { key: "deep", label: "Giảm ≥ 50%" },
  ];

  return (
    <div className={`${homeStyles.page} ${s.page}`}>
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
              aria-label="Tìm sản phẩm, deal hoàn tiền"
              value={searchInput}
              onChange={(e) => {
                setViewMode("live");
                setSearchInput(e.target.value);
              }}
              placeholder="Tìm sản phẩm, deal hoàn tiền…"
            />
            <button type="submit">Tìm deal</button>
          </form>

          <nav>
            <Link className="active" href="/san-deal">
              <DealHubSwapIcon size={18} /> Săn Deal &amp; Mã
            </Link>
          </nav>

          <div className="account">
            {user ? (
              <>
                {isUserAdmin && (
                  <Link
                    href="/admin"
                    className="header-admin-btn"
                    title="Bảng Quản Trị Hệ Thống (Admin)"
                  >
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
                className="account-login-btn"
              >
                {authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className={s.main}>
        <DealHubTabs active="deals" />

        <section className={s.scheduleBanner} aria-label="Săn deal theo khung giờ">
          <div className={s.scheduleIntro}>
            <Image src="/brand/deal-clock.png" alt="" width={140} height={140}
              className={s.scheduleArt} />
            <div>
              <h1 className={s.scheduleTitle}>Săn deal theo giờ</h1>
              <label className={s.scheduleDate}>
                <CalendarBlankIcon size={22} aria-hidden="true" />
                <select value={date} aria-label="Chọn ngày Flash Sale"
                  onChange={(e) => { setViewMode("live"); setDate(e.target.value); }}>
                  {data.availableDates.map((d) => (
                    <option key={d.date} value={d.date}>
                      {d.date === countdown.todayDate ? `Hôm nay, ${d.date}` : `Ngày ${d.date}`}
                    </option>
                  ))}
                  <option value="all">Tất cả ngày</option>
                </select>
              </label>
            </div>
          </div>
          <div className={s.timelineScroll}>
            <div className={s.timeline} role="group" aria-label="Khung giờ Flash Sale">
              {["all", ...visibleSlots].map((slotKey) => {
                const selected = viewMode === "live" && slot === slotKey;
                const count = slotKey === "all" ? data.totalForDate : data.slotCounts[slotKey] || 0;
                const live = isViewingToday && slotKey === countdown.activeSlot;
                const upcoming = isViewingToday && slotKey !== "all" &&
                  slotToMinutes(slotKey) > slotToMinutes(countdown.activeSlot);
                return (
                  <button key={slotKey} type="button" aria-pressed={selected}
                    className={`${s.timelineSlot} ${selected ? s.timelineSelected : ""} ${live ? s.timelineLive : ""}`}
                    onClick={() => { setViewMode("live"); setSlot(slotKey); }}>
                    <span className={s.timelineTime}>{slotKey === "all" ? "Tất cả" : slotKey}</span>
                    <span className={s.timelineNode} aria-hidden="true" />
                    <span className={s.timelineStatus}>
                      {live ? "Đang mở" : upcoming ? "Sắp mở" : count.toLocaleString("vi-VN")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <section className={s.filterSection} aria-label="Bộ lọc deal">
          <div className={s.filterToolbar}>
            <div className={s.filterHeading}>
              <h2>{viewMode === "favorites" ? "Deal yêu thích" : viewMode === "hidden" ? "Deal đã ẩn" :
                slot === "all" ? "Tất cả deal" :
                isViewingToday && slot === countdown.activeSlot ? "Deal đang mở" : `Deal khung ${slot}`}</h2>
              {viewMode === "live" && isViewingToday && slot === countdown.activeSlot &&
                <span className={s.liveDot} aria-label="Đang mở" />}
            </div>
            <div className={s.filterActions}>
              <select className={s.selectControl} value={tier} aria-label="Mức giá"
                onChange={(e) => { setViewMode("live"); setTier(e.target.value as FlashDealTier); }}>
                {tierChips.map((chip) => <option key={chip.key} value={chip.key}>
                  {chip.key === "all" ? "Mức giá" : chip.label}
                </option>)}
              </select>
              <details className={s.moreFilters} onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector("summary")?.focus();
                }
              }}>
                <summary><SlidersHorizontalIcon size={18} aria-hidden="true" /> Bộ lọc
                  {(minAmount > 0 || tier !== "all" || viewMode !== "live") && <span className={s.filterIndicator} />}
                </summary>
                <div className={s.filterPanel}>
                  <div className={s.panelHeading}><strong>Tùy chọn lọc</strong>
                    <button type="button" onClick={resetAllFilters}>Đặt lại</button>
                  </div>
                  {/* Mobile-only Search (desktop uses the main header search bar) */}
                  <div className={s.mobileSearchWrap}>
                    <div className={s.searchWrap}>
                      <MagnifyingGlassIcon size={17} aria-hidden="true" />
                      <input
                        type="search"
                        value={searchInput}
                        onChange={(e) => {
                          setViewMode("live");
                          setSearchInput(e.target.value);
                        }}
                        placeholder="Tìm sản phẩm..."
                        aria-label="Tìm kiếm deal theo tên sản phẩm"
                      />
                      {searchInput && (
                        <button
                          type="button"
                          className={s.clearBtn}
                          onClick={() => {
                            setSearchInput("");
                            setDebouncedQuery("");
                          }}
                          aria-label="Xóa từ khóa tìm kiếm"
                        >
                          <XIcon size={13} weight="bold" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Price Tier + Quick Action Chips */}
                  <div className={s.chipRow}>
                    {tierChips.map((chip) => {
                      const isActive = viewMode === "live" && tier === chip.key;
                      const count = data.tierCounts[chip.key] ?? 0;
                      const isEmpty = chip.key !== "all" && count === 0;
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          className={`${s.chip} ${isActive ? s.chipActive : ""} ${
                            isEmpty && !isActive ? s.chipDim : ""
                          }`}
                          onClick={() => {
                            setViewMode("live");
                            setTier(chip.key);
                          }}
                        >
                          <span>{chip.label}</span>
                        </button>
                      );
                    })}

                    <span className={s.chipDivider} aria-hidden="true" />

                    <button
                      type="button"
                      className={`${s.chip} ${viewMode === "live" && minAmount >= 50 ? s.chipActive : ""}`}
                      onClick={() => {
                        setViewMode("live");
                        setMinAmount((prev) => (prev >= 50 ? 0 : 50));
                      }}
                      title="Chỉ hiện deal còn từ 50 suất trở lên"
                    >
                      <span>SL ≥ 50</span>
                    </button>

                    <button
                      type="button"
                      className={`${s.chip} ${viewMode === "live" && sort === "random" ? s.chipActive : ""}`}
                      onClick={handleRandomShuffle}
                      title="Xáo trộn ngẫu nhiên"
                    >
                      <ShuffleIcon size={14} weight="bold" aria-hidden="true" />
                      <span>Ngẫu nhiên</span>
                    </button>

                    <button
                      type="button"
                      className={`${s.chip} ${viewMode === "favorites" ? s.chipSavedActive : ""}`}
                      onClick={() => setViewMode((m) => (m === "favorites" ? "live" : "favorites"))}
                    >
                      <HeartIcon
                        size={14}
                        weight={viewMode === "favorites" ? "fill" : "bold"}
                        aria-hidden="true"
                      />
                      <span>Yêu thích</span>
                      {favorites.length > 0 && (
                        <span className={s.chipCount}>{favorites.length}</span>
                      )}
                    </button>

                    {hiddenList.length > 0 && (
                      <button
                        type="button"
                        className={`${s.chip} ${viewMode === "hidden" ? s.chipActive : ""}`}
                        onClick={() => setViewMode((m) => (m === "hidden" ? "live" : "hidden"))}
                      >
                        <EyeSlashIcon size={14} aria-hidden="true" />
                        <span>Đã ẩn ({hiddenList.length})</span>
                      </button>
                    )}
                  </div>
                  <button type="button" className={s.refreshBtn} disabled={loading}
                    onClick={() => void fetchDeals({ page: 1, append: false })}
                    aria-label="Làm mới danh sách">
                    <ArrowClockwiseIcon size={18} className={loading ? s.spin : ""} aria-hidden="true" />
                  </button>
                </div>
              </details>
              <select className={s.selectControl} value={sort} aria-label="Sắp xếp deal"
                onChange={(e) => {
                  setViewMode("live");
                  const nextSort = e.target.value as FlashDealSort;
                  setSort(nextSort);
                  if (nextSort === "random" && seed === 0) setSeed(Math.floor(Date.now() % 1_000_000_000));
                }}>
                <option value="hot">Nổi bật</option>
                <option value="price_asc">Giá rẻ</option>
                <option value="discount_desc">Giảm sâu</option>
                <option value="stock_desc">SL nhiều</option>
                <option value="random">Ngẫu nhiên</option>
              </select>
              <div className={s.layoutSwitch} role="group" aria-label="Cách hiển thị deal">
                <button type="button" aria-label="Hiển thị danh sách" aria-pressed={layout === "list"}
                  onClick={() => setLayout("list")}><ListIcon size={20} aria-hidden="true" /></button>
                <button type="button" aria-label="Hiển thị lưới" aria-pressed={layout === "grid"}
                  onClick={() => setLayout("grid")}><SquaresFourIcon size={20} aria-hidden="true" /></button>
              </div>
            </div>
          </div>

        </section>

        {/* Summary Bar */}
        <div className={s.summaryRow}>
          <div>
            {viewMode === "favorites" ? (
              <>
                <span className={s.summaryStrong}>{favorites.length} deal</span> yêu thích
              </>
            ) : viewMode === "hidden" ? (
              <>
                <span className={s.summaryStrong}>{hiddenList.length} deal</span> đã ẩn
              </>
            ) : (
              <>
                <span className={s.summaryStrong}>{data.total.toLocaleString("vi-VN")} deal</span>
                {slot !== "all" ? ` · ${slot}` : ""}
              </>
            )}
          </div>
          {data.stale && (
            <span className={s.staleBadge}>Đang hiển thị dữ liệu đệm gần nhất</span>
          )}
        </div>

        {fetchError && <div className={s.fetchError} role="alert">
          {fetchError}
          <button type="button" onClick={() => void fetchDeals({ page: 1, append: false })}>Thử lại</button>
        </div>}

        {/* Grid / Loading / Empty */}
        {loading && viewMode === "live" ? (
          <div className={s.grid} aria-busy="true" aria-label="Đang tải danh sách deal">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className={s.skeletonCard}>
                <div className={s.skeletonThumb} />
                <div className={s.skeletonBody}>
                  <div className={s.skeletonLine} style={{ width: "92%" }} />
                  <div className={s.skeletonLine} style={{ width: "68%" }} />
                  <div className={s.skeletonLine} style={{ width: "48%", height: 18 }} />
                </div>
              </div>
            ))}
          </div>
        ) : displayedItems.length === 0 ? (
          <div className={s.emptyState}>
            <h3>
              {viewMode === "favorites"
                ? "Chưa có deal yêu thích nào"
                : viewMode === "hidden"
                  ? "Chưa có deal nào bị ẩn"
                  : "Không tìm thấy deal phù hợp"}
            </h3>
            <p>
              {viewMode === "favorites"
                ? "Bấm biểu tượng trái tim ♥ trên deal bất kỳ để lưu lại săn khi đến khung giờ."
                : "Thử đổi khung giờ khác, chọn Tất cả ngày hoặc bỏ bớt bộ lọc giá."}
            </p>
            <button type="button" className={s.resetFiltersBtn} onClick={resetAllFilters}>
              Xem tất cả deal hôm nay
            </button>
          </div>
        ) : (
          <>
            <div className={`${s.grid} ${layout === "list" ? s.listView : ""}`}>
              {displayedItems.map((deal) => {
                const isFav = favoriteIdSet.has(deal.id);
                const isHidden = Boolean(hiddenMap[deal.id]);
                const tierLabel = getTierBadgeLabel(deal.price);
                const stock = getStockTone(deal.amount);
                const isCopied = copiedId === deal.id;
                const imgBroken = Boolean(brokenImages[deal.id]);

                return (
                  <article key={deal.id} className={s.card}>
                    <div className={s.thumbWrap}>
                      {deal.imageUrl && !imgBroken ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={deal.imageUrl}
                          alt={deal.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className={s.thumbImg}
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [deal.id]: true }))
                          }
                        />
                      ) : (
                        <div className={s.thumbFallback}>Shopee Deal</div>
                      )}

                      <div className={s.badgeTopLeft}>
                        {deal.discountPercent > 0 && (
                          <span className={s.discountBadge}>-{deal.discountPercent}%</span>
                        )}
                        {tierLabel && <span className={s.tierBadge}>{tierLabel}</span>}
                      </div>

                      <div className={s.thumbActions}>
                        <button
                          type="button"
                          className={`${s.thumbIconBtn} ${isFav ? s.thumbIconBtnFav : ""}`}
                          onClick={() => toggleFavorite(deal)}
                          aria-label={isFav ? "Bỏ yêu thích" : "Lưu yêu thích"}
                          title={isFav ? "Bỏ yêu thích" : "Lưu vào Yêu thích"}
                        >
                          <HeartIcon size={16} weight={isFav ? "fill" : "bold"} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={s.thumbIconBtn}
                          onClick={() => toggleHidden(deal)}
                          aria-label={isHidden ? "Hiện lại deal" : "Ẩn deal này"}
                          title={isHidden ? "Hiện lại deal" : "Ẩn deal này"}
                        >
                          {isHidden ? (
                            <EyeIcon size={16} weight="bold" aria-hidden="true" />
                          ) : (
                            <EyeSlashIcon size={16} aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <span className={s.slotOverlay}>
                        <ClockIcon size={11} weight="bold" aria-hidden="true" />
                        {deal.saleSlot} · {deal.saleDate}
                      </span>
                    </div>

                    <div className={s.cardBody}>
                      <h2 className={s.cardTitle} title={deal.title}>
                        {deal.title}
                      </h2>

                      <div className={s.priceRow}>
                        <span className={s.salePrice}>{formatPrice(deal.price)}</span>
                        {deal.originalPrice > deal.price && (
                          <span className={s.origPrice}>{formatPrice(deal.originalPrice)}</span>
                        )}
                      </div>

                      <div className={s.metaRow}>
                        <span className={`${s.stockPill} ${stock.className}`}>{stock.label}</span>
                        <span className={s.shopLabel}>{deal.shopName || "Shopee"}</span>
                      </div>

                      <div className={s.cardActions}>
                        <button
                          type="button"
                          className={s.huntBtn}
                          onClick={() => handleHuntClick(deal)}
                        >
                          <LightningIcon size={15} weight="fill" aria-hidden="true" />
                          <span>Săn ngay</span>
                        </button>
                        <button
                          type="button"
                          className={`${s.copyBtn} ${isCopied ? s.copyBtnCopied : ""}`}
                          onClick={() => void handleCopyDealLink(deal)}
                          aria-label="Copy link hoàn tiền"
                          title="Copy link hoàn tiền DealHoàn"
                        >
                          {isCopied ? (
                            <CheckIcon size={16} weight="bold" aria-hidden="true" />
                          ) : (
                            <CopyIcon size={16} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {viewMode === "live" && data.hasMore && (
              <div className={s.loadMoreWrap}>
                <button
                  type="button"
                  className={s.loadMoreBtn}
                  disabled={loadingMore}
                  onClick={() => void fetchDeals({ page: data.page + 1, append: true })}
                >
                  {loadingMore ? "Đang tải thêm…" : "Xem thêm deal"}
                </button>
                <span className={s.loadMoreHint}>
                  Đang hiện {displayedItems.length.toLocaleString("vi-VN")} /{" "}
                  {data.total.toLocaleString("vi-VN")} deal
                </span>
              </div>
            )}
          </>
        )}
      </main>

      {/* Auth Cashback Nudge Modal for guests */}
      {authModalDeal && (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="san-deal-auth-title"
          onClick={() => setAuthModalDeal(null)}
        >
          <div className={s.modalCard} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={s.modalClose}
              onClick={() => setAuthModalDeal(null)}
              aria-label="Đóng"
            >
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
            <h2 id="san-deal-auth-title" className={s.modalTitle}>
              Đăng nhập để nhận hoàn tiền
            </h2>
            <p className={s.modalDesc}>
              {authModalDeal.intent === "copy"
                ? "Đăng nhập Google để link copy được gắn mã hoàn tiền về ví DealHoàn của riêng bạn."
                : "Đăng nhập Google 1 chạm để đơn săn deal này được tự động ghi nhận tiền hoàn về ví của bạn."}
            </p>
            <div className={s.modalPreview}>
              {authModalDeal.deal.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={authModalDeal.deal.imageUrl} alt="" referrerPolicy="no-referrer" />
              )}
              <div>
                <div className={s.modalPreviewTitle}>{authModalDeal.deal.title}</div>
                <div className={s.modalPreviewPrice}>
                  {formatPrice(authModalDeal.deal.price)} · Khung {authModalDeal.deal.saleSlot}
                </div>
              </div>
            </div>

            <button
              type="button"
              className={s.modalPrimaryBtn}
              disabled={authPending}
              onClick={() => void signInWithGoogle()}
            >
              <ShoppingCartIcon size={18} weight="bold" aria-hidden="true" />
              {authPending ? "Đang mở Google…" : "Đăng nhập Google · Nhận hoàn tiền"}
            </button>

            {authModalDeal.intent === "hunt" && (
              <button
                type="button"
                className={s.modalSecondaryLink}
                onClick={() => {
                  const target = buildTrackedUrl(authModalDeal.deal, true);
                  setAuthModalDeal(null);
                  openAffiliateDestination(target);
                }}
              >
                <span>Mở Shopee ngay (không nhận hoàn tiền)</span>
                <ArrowRightIcon size={14} aria-hidden="true" />
              </button>
            )}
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
