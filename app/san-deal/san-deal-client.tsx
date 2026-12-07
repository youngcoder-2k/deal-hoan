"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { HeartIcon } from "@phosphor-icons/react/dist/csr/Heart";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { ShuffleIcon } from "@phosphor-icons/react/dist/csr/Shuffle";
import { SignInIcon } from "@phosphor-icons/react/dist/csr/SignIn";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import {
  FLASH_SALE_SLOTS,
  getVietnamNowParts,
  slotToMinutes,
  type FlashDealItem,
  type FlashDealSort,
  type FlashDealTier,
  type FlashDealsQueryResult,
} from "@/lib/deals/flash-deals";
import {
  buildShopeeAffiliateUrl,
  DEFAULT_SHOPEE_AFFILIATE_ID,
  formatSubIdForUser,
} from "@/lib/deals/affiliate";
import { formatPrice } from "@/lib/deals/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import s from "./san-deal.module.css";

const FAV_STORAGE_KEY = "dealhoan_flash_favs_v1";
const HIDDEN_STORAGE_KEY = "dealhoan_flash_hidden_v1";

type ViewMode = "live" | "favorites" | "hidden";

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
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string>("");
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authPending, setAuthPending] = useState<boolean>(false);
  const [authModalDeal, setAuthModalDeal] = useState<{
    deal: FlashDealItem;
    intent: "hunt" | "copy";
  } | null>(null);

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
      if (mounted && sessionData.session?.user) {
        setUser(sessionData.session.user);
      }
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
        notify("Chưa tải được danh sách deal, vui lòng thử lại");
      } finally {
        setLoading(false);
        setLoadingMore(false);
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

  const tierChips: { key: FlashDealTier; label: string }[] = [
    { key: "all", label: "Tất cả" },
    { key: "1k", label: "🔥 Deal 1K" },
    { key: "9k", label: "⚡ 9K" },
    { key: "29k", label: "🏷️ 29K" },
    { key: "99k", label: "99K" },
    { key: "deep", label: "Giảm ≥ 50%" },
  ];

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.headerInner}>
          <Link href="/" className={s.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/deal-hoan-mark.png" alt="" />
            <span>DealHoàn</span>
          </Link>

          <nav className={s.nav} aria-label="Điều hướng chính">
            <Link href="/" className={s.navLink}>
              <CoinsIcon size={16} weight="duotone" aria-hidden="true" />
              Tính hoàn tiền
            </Link>
            <Link href="/san-deal" className={`${s.navLink} ${s.navLinkActive}`}>
              <FlameIcon size={16} weight="fill" aria-hidden="true" />
              Săn Deal 1K
            </Link>
            <Link href="/docs" className={s.navLink}>
              Cẩm nang
            </Link>
          </nav>

          <div className={s.headerRight}>
            <Link href="/" className={s.backHomeMobile}>
              <ArrowLeftIcon size={14} aria-hidden="true" />
              Tính hoàn
            </Link>
            {user ? (
              <Link href="/" className={s.userChip} title="Về trang chủ để mở ví hoàn tiền">
                <span className={s.userAvatar}>
                  {user.user_metadata?.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.user_metadata.avatar_url} alt="" />
                  ) : (
                    (user.user_metadata?.full_name || user.email || "U")
                      .charAt(0)
                      .toUpperCase()
                  )}
                </span>
                <span>
                  {String(user.user_metadata?.full_name ?? user.email ?? "Tài khoản").split(" ")[0]}
                </span>
              </Link>
            ) : (
              <button
                type="button"
                className={s.loginBtn}
                disabled={authPending}
                onClick={() => void signInWithGoogle()}
              >
                <SignInIcon size={15} weight="bold" aria-hidden="true" />
                {authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className={s.main}>
        {/* Hero Banner */}
        <section className={s.heroBanner} aria-label="Săn deal Flash Sale Shopee theo khung giờ">
          <div className={s.heroLeft}>
            <div className={s.livePill}>
              <span className={s.liveDot} aria-hidden="true" />
              <span>LIVE · {data.totalForDate.toLocaleString("vi-VN")} DEAL</span>
              <span>·</span>
              <span>{data.activeDate === "all" ? "Tất cả ngày" : `Ngày ${data.activeDate}`}</span>
            </div>
            <h1 className={s.heroTitle}>Săn Deal Flash Sale 1K · 9K · 29K</h1>
            <p className={s.heroDesc}>
              Tổng hợp deal Shopee theo từng khung giờ trong ngày. Bấm <strong>Săn ngay</strong> để mở thẳng app Shopee có gắn sẵn hoàn tiền DealHoàn.
            </p>
          </div>

          <div className={s.heroRight}>
            <div className={s.clockBox}>
              <div className={s.clockLabel}>
                <small>Giờ VN: {countdown.clock}</small>
                <strong>Khung {countdown.nextSlot} mở sau</strong>
              </div>
              <div className={s.countdownDigits} aria-label="Đếm ngược khung giờ tiếp theo">
                <span className={s.digitCell}>{countdown.hh}</span>
                <span className={s.digitColon}>:</span>
                <span className={s.digitCell}>{countdown.mm}</span>
                <span className={s.digitColon}>:</span>
                <span className={s.digitCell}>{countdown.ss}</span>
              </div>
            </div>

            {user ? (
              <div className={`${s.cashbackStrip} ${s.cashbackStripLoggedIn}`}>
                <CheckIcon size={14} weight="bold" aria-hidden="true" />
                <span>Đã bật tự động gắn hoàn tiền cho tài khoản của bạn</span>
              </div>
            ) : (
              <div className={s.cashbackStrip}>
                <span>Đăng nhập để tự động cộng tiền hoàn</span>
                <button
                  type="button"
                  className={s.cashbackStripBtn}
                  disabled={authPending}
                  onClick={() => void signInWithGoogle()}
                >
                  Đăng nhập
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Controls Panel */}
        <section className={s.controlsCard} aria-label="Bộ lọc khung giờ và mức giá">
          {/* Time Slot Tabs */}
          <div className={s.slotStrip} role="tablist" aria-label="Khung giờ Flash Sale">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "live" && slot === "all"}
              className={`${s.slotBtn} ${viewMode === "live" && slot === "all" ? s.slotBtnActive : ""}`}
              onClick={() => {
                setViewMode("live");
                setSlot("all");
              }}
            >
              <span className={s.slotTime}>Tất cả</span>
              <span className={s.slotMeta}>
                {data.totalForDate.toLocaleString("vi-VN")} deal
              </span>
            </button>

            {data.availableSlots.map((slotKey) => {
              const count = data.slotCounts[slotKey] || 0;
              const isSelected = viewMode === "live" && slot === slotKey;
              const isLiveNow = isViewingToday && slotKey === countdown.activeSlot && count > 0;
              const isUpcoming = isViewingToday && slotKey === countdown.nextSlot && count > 0;

              return (
                <button
                  key={slotKey}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`${s.slotBtn} ${isSelected ? s.slotBtnActive : ""} ${
                    count === 0 ? s.slotBtnEmpty : ""
                  }`}
                  onClick={() => {
                    setViewMode("live");
                    setSlot(slotKey);
                  }}
                >
                  <span className={s.slotTime}>{slotKey}</span>
                  <span className={`${s.slotMeta} ${isLiveNow ? s.slotStatusLive : ""}`}>
                    {isLiveNow
                      ? `Đang mở · ${count}`
                      : isUpcoming
                        ? `Sắp mở · ${count}`
                        : `${count} deal`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + Date + Sort */}
          <div className={s.filterTopRow}>
            <div className={s.searchWrap}>
              <MagnifyingGlassIcon size={18} aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setViewMode("live");
                  setSearchInput(e.target.value);
                }}
                placeholder="Tìm tên sản phẩm (vd: áo thun, tai nghe, cáp sạc...)"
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

            <div className={s.selectGroup}>
              <select
                className={s.selectControl}
                value={date}
                aria-label="Chọn ngày Flash Sale"
                onChange={(e) => {
                  setViewMode("live");
                  setDate(e.target.value);
                }}
              >
                {data.availableDates.map((d) => (
                  <option key={d.date} value={d.date}>
                    {d.date === data.todayDate ? `Hôm nay (${d.date})` : `Ngày ${d.date}`} ({d.count})
                  </option>
                ))}
                <option value="all">
                  Tất cả ngày ({data.totalInFeed.toLocaleString("vi-VN")})
                </option>
              </select>

              <select
                className={s.selectControl}
                value={sort}
                aria-label="Sắp xếp deal"
                onChange={(e) => {
                  setViewMode("live");
                  const nextSort = e.target.value as FlashDealSort;
                  setSort(nextSort);
                  if (nextSort === "random" && seed === 0) {
                    setSeed(Math.floor(Date.now() % 1_000_000_000));
                  }
                }}
              >
                <option value="hot">Sắp xếp: Nổi bật</option>
                <option value="price_asc">Giá rẻ nhất</option>
                <option value="discount_desc">Giảm sâu nhất</option>
                <option value="stock_desc">SL nhiều nhất</option>
                <option value="random">Ngẫu nhiên</option>
              </select>

              <button
                type="button"
                className={s.refreshBtn}
                disabled={loading}
                onClick={() => void fetchDeals({ page: 1, append: false })}
                title="Tải lại danh sách deal mới nhất"
              >
                <ArrowClockwiseIcon
                  size={15}
                  weight="bold"
                  className={loading ? s.spin : ""}
                  aria-hidden="true"
                />
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* Price Tier + Quick Action Chips */}
          <div className={s.chipRow}>
            {tierChips.map((chip) => {
              const isActive = viewMode === "live" && tier === chip.key;
              const count = data.tierCounts[chip.key] ?? 0;
              return (
                <button
                  key={chip.key}
                  type="button"
                  className={`${s.chip} ${isActive ? s.chipActive : ""}`}
                  onClick={() => {
                    setViewMode("live");
                    setTier(chip.key);
                  }}
                >
                  <span>{chip.label}</span>
                  <span className={s.chipCount}>{count.toLocaleString("vi-VN")}</span>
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
              title="Chỉ hiện deal có từ 50 suất trở lên để dễ săn hơn"
            >
              <span>SL ≥ 50</span>
            </button>

            <button
              type="button"
              className={`${s.chip} ${viewMode === "live" && sort === "random" ? s.chipActive : ""}`}
              onClick={handleRandomShuffle}
              title="Xáo trộn ngẫu nhiên danh sách deal"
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
              <span className={s.chipCount}>{favorites.length}</span>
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
        </section>

        {/* Summary Bar */}
        <div className={s.summaryRow}>
          <div>
            {viewMode === "favorites" ? (
              <>
                Đang xem <span className={s.summaryStrong}>{favorites.length} deal yêu thích</span> đã lưu trên thiết bị này
              </>
            ) : viewMode === "hidden" ? (
              <>
                Đang xem <span className={s.summaryStrong}>{hiddenList.length} deal đã ẩn</span> (bấm biểu tượng mắt để hiện lại)
              </>
            ) : (
              <>
                Tìm thấy <span className={s.summaryStrong}>{data.total.toLocaleString("vi-VN")} deal</span>
                {slot !== "all" ? ` · Khung ${slot}` : ""}
                {tier !== "all" ? ` · Mục ${tier.toUpperCase()}` : ""}
              </>
            )}
          </div>
          {data.stale && (
            <span className={s.staleBadge}>Đang hiển thị dữ liệu đệm gần nhất</span>
          )}
        </div>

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
            <div className={s.grid}>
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

      {toastMsg && (
        <div className={s.toast} role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
