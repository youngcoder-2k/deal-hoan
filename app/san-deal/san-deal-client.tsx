"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { DealHubShell } from "@/app/components/deal-hub-shell";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { HeartIcon } from "@phosphor-icons/react/dist/csr/Heart";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { ShuffleIcon } from "@phosphor-icons/react/dist/csr/Shuffle";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import {
  getFlashSlotSchedule,
  type FlashDealItem,
  type FlashDealSort,
  type FlashDealTier,
  type FlashDealsQueryResult,
} from "@/lib/deals/flash-deals-shared";
import {
  extractUrlFromText,
  isLazadaUrl,
  isShopeeFoodUrl,
  isShopeeUrl,
  isTikTokUrl,
} from "@/lib/deals/affiliate";
import { formatPrice } from "@/lib/deals/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { DealSchedule, DealSkeleton, DealToolbar, sortOptions } from "./deal-controls";
import s from "./san-deal.module.css";

const FAV_STORAGE_KEY = "dealhoan_flash_favs_v1";
const HIDDEN_STORAGE_KEY = "dealhoan_flash_hidden_v1";

type ViewMode = "live" | "favorites" | "hidden";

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

export default function SanDealClient({
  initialData,
  initialNowMs,
  initialQuery = "",
  initialTier = "all",
  initialSlot = "all",
  initialSlotAuto = false,
}: {
  initialData: FlashDealsQueryResult;
  initialNowMs?: number;
  initialQuery?: string;
  initialTier?: FlashDealTier;
  initialSlot?: string;
  initialSlotAuto?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState<FlashDealsQueryResult>(initialData);
  const [items, setItems] = useState<FlashDealItem[]>(initialData.items);

  // Filters
  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [date, setDate] = useState<string>(initialData.activeDate || "today");
  const [slot, setSlot] = useState<string>(initialSlot);
  const autoFollowSlotRef = useRef<boolean>(initialSlotAuto);
  const [tier, setTier] = useState<FlashDealTier>(initialTier);
  const [sort, setSort] = useState<FlashDealSort>("hot");
  const [minAmount, setMinAmount] = useState<number>(0);
  const [searchInput, setSearchInput] = useState<string>(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialQuery);
  const [seed, setSeed] = useState<number>(0);

  // Sync deep-link query params (?q=&tier=&slot=) on client so /san-deal HTML stays CDN-cached via ISR
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.search) return;
    const sp = new URLSearchParams(window.location.search);
    const qParam = (sp.get("q") || "").trim();
    const rawTier = (sp.get("tier") || "").trim().toLowerCase();
    const rawSlot = (sp.get("slot") || "").trim().toLowerCase();
    if (qParam) {
      setSearchInput(qParam);
      setDebouncedQuery(qParam);
    }
    if (["all", "1k", "9k", "29k", "99k", "deep"].includes(rawTier)) {
      setTier(rawTier as FlashDealTier);
    }
    if (rawSlot === "all" || /^\d{2}:\d{2}$/.test(rawSlot)) {
      autoFollowSlotRef.current = false;
      setSlot(rawSlot);
    }
  }, []);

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
  const userId = user?.id;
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
      if (!userId) return;
      void fetchUserAccount(userId, { force }).then(applyAccountSnapshot);
    },
    [userId, applyAccountSnapshot]
  );

  // LocalStorage favorites & hidden
  const [favorites, setFavorites] = useState<FlashDealItem[]>([]);
  const [hiddenMap, setHiddenMap] = useState<Record<string, FlashDealItem>>({});

  // Live Vietnam clock tick (initialized deterministically from SSR timestamp to avoid hydration mismatch)
  const [nowTickMs, setNowTickMs] = useState<number>(() => {
    const baseMs = initialNowMs ?? Date.parse(initialData.updatedAt);
    return Number.isFinite(baseMs) ? baseMs : 0;
  });

  const countdown = useMemo(
    () =>
      getFlashSlotSchedule(
        data.availableSlots,
        data.slotCounts,
        nowTickMs,
        data.activeDate === data.todayDate
      ),
    [data.availableSlots, data.slotCounts, data.activeDate, data.todayDate, nowTickMs]
  );

  const effectiveSlot =
    slot === "auto" ? (data.resolvedSlot ?? countdown.defaultSelectedSlot) : slot;

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 2400);
  }, []);

  const latestScheduleRef = useRef({
    activeDate: data.activeDate,
    todayDate: data.todayDate,
    availableSlots: data.availableSlots,
    slotCounts: data.slotCounts,
    viewMode,
    slot,
  });

  useEffect(() => {
    latestScheduleRef.current = {
      activeDate: data.activeDate,
      todayDate: data.todayDate,
      availableSlots: data.availableSlots,
      slotCounts: data.slotCounts,
      viewMode,
      slot,
    };
  });

  // Live clock tick + auto-advance to newly opened slot when crossing a slot boundary
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setNowTickMs(now);
      const cur = latestScheduleRef.current;
      if (!autoFollowSlotRef.current || cur.viewMode !== "live") return;
      const sched = getFlashSlotSchedule(
        cur.availableSlots,
        cur.slotCounts,
        now,
        cur.activeDate === cur.todayDate
      );
      if (
        cur.activeDate === sched.todayDate &&
        sched.defaultSelectedSlot !== "all" &&
        cur.slot !== "auto" &&
        cur.slot !== sched.defaultSelectedSlot
      ) {
        setSlot(sched.defaultSelectedSlot);
      }
    };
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
    if (!userId) return;
    let mounted = true;
    const cached = getCachedAccount(userId);
    if (cached) {
      queueMicrotask(() => {
        if (mounted) applyAccountSnapshot(cached);
      });
    }
    const loadAccount = (force = false) => {
      void fetchUserAccount(userId, { force }).then((snap) => {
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
  }, [userId, applyAccountSnapshot]);

  // Keep SSR and hydration identical. Only the active mount restores local preferences.
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      try {
        const saved = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) ?? "null");
        if (Array.isArray(saved)) setFavorites(saved);
      } catch { /* Missing or malformed favorites do not affect hidden deals. */ }
      try {
        const hidden = JSON.parse(localStorage.getItem(HIDDEN_STORAGE_KEY) ?? "null");
        if (hidden && typeof hidden === "object" && !Array.isArray(hidden)) setHiddenMap(hidden);
      } catch { /* Storage may be unavailable in private browsing. */ }
    });
    return () => { mounted = false; };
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

  // Server data already matches the initial filters, even if Strict Mode replays effects.
  const previousRequest = useRef(fetchDeals);
  useEffect(() => {
    if (previousRequest.current === fetchDeals) return;
    previousRequest.current = fetchDeals;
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
        queryParams: {
          prompt: "select_account",
        },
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

  const handleSearchChange = (value: string) => {
    setViewMode("live");
    setSearchInput(value);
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

  const buildTrackedUrl = useCallback((deal: FlashDealItem) => {
    if (deal.goUrl) return deal.goUrl;
    if (deal.shopId && deal.itemId) {
      return `/go?s=${encodeURIComponent(`${deal.shopId}.${deal.itemId}`)}`;
    }
    return `/go?url=${encodeURIComponent(deal.productUrl)}`;
  }, []);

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
    const origin = typeof window !== "undefined" ? window.location.origin : "https://dealhoan.com";
    let tracked = `${origin}${buildTrackedUrl(deal)}`;
    try {
      const res = await fetch("/api/affiliate/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: deal.productUrl, title: deal.title }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.shortUrl) tracked = data.shortUrl;
      }
    } catch {}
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
    autoFollowSlotRef.current = false;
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

  const statusText = fetchError
    ? "Chưa cập nhật"
    : viewMode === "favorites"
      ? `${favorites.length} yêu thích`
      : viewMode === "hidden"
        ? `${hiddenList.length} đã ẩn`
        : `${data.total.toLocaleString("vi-VN")} deal${effectiveSlot !== "all" ? ` · ${effectiveSlot}` : ""}`;

  return (
    <div className={s.page}>
      <DealHubShell
        section="deals"
        mainClassName={s.main}
        search={{ value: searchInput, onChange: handleSearchChange, onSubmit: handleHeaderSearchSubmit }}
        account={{
          user, isUserAdmin, isReferredUser, userBalance, authPending,
          signInWithGoogle, openAccountDialog, fetchUserBalance,
        }}
      >
        <DealSchedule state={{
          data,
          date,
          todayDate: countdown.todayDate,
          activeSlot: countdown.activeSlot,
          nowMinutes: countdown.nowMinutes,
          slot: viewMode === "live" ? effectiveSlot : "",
          onDate: (next) => {
            setViewMode("live");
            setDate(next);
            if (next === "all") {
              autoFollowSlotRef.current = false;
              setSlot("all");
            } else {
              autoFollowSlotRef.current = next === countdown.todayDate;
              setSlot("auto");
            }
          },
          onSlot: (next) => {
            autoFollowSlotRef.current = false;
            setViewMode("live");
            setSlot(next);
          },
        }} />
        <DealToolbar state={{
          viewMode,
          tier,
          tierCounts: data.tierCounts,
          sort,
          layout,
          searchInput,
          loading,
          failed: Boolean(fetchError),
          status: statusText,
          filtered: minAmount > 0 || viewMode !== "live" || sort === "random",
          onSubmit: handleHeaderSearchSubmit,
          onSearch: handleSearchChange,
          onClearSearch: () => {
            setSearchInput("");
            setDebouncedQuery("");
          },
          onTier: (next) => { setViewMode("live"); setTier(next); },
          onSort: (next) => {
            setViewMode("live");
            setSort(next);
            if (next === "random" && seed === 0) setSeed(Math.floor(Date.now() % 1_000_000_000));
          },
          onLayout: setLayout,
          onRefresh: () => void fetchDeals({ page: 1, append: false }),
        }}>
          <div className={s.filterPanel}>
            <div className={s.panelHeading}>
              <strong>Tùy chọn lọc</strong>
              <button type="button" onClick={resetAllFilters}>Đặt lại</button>
            </div>

            <div className={s.panelMobileSort}>
              <span className={s.panelSectionLabel}>Sắp xếp</span>
              <div className={s.chipRow}>
                {sortOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`${s.chip} ${viewMode === "live" && sort === opt.value ? s.chipActive : ""}`}
                    onClick={() => {
                      if (opt.value === "random") {
                        handleRandomShuffle();
                      } else {
                        setViewMode("live");
                        setSort(opt.value);
                      }
                    }}
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={s.panelTabletLayout}>
              <span className={s.panelSectionLabel}>Hiển thị</span>
              <div className={s.chipRow}>
                <button
                  type="button"
                  className={`${s.chip} ${layout !== "list" ? s.chipActive : ""}`}
                  onClick={() => setLayout("grid")}
                >
                  <SquaresFourIcon size={14} aria-hidden="true" />
                  <span>Lưới</span>
                </button>
                <button
                  type="button"
                  className={`${s.chip} ${layout === "list" ? s.chipActive : ""}`}
                  onClick={() => setLayout("list")}
                >
                  <ListIcon size={14} aria-hidden="true" />
                  <span>Danh sách</span>
                </button>
              </div>
            </div>

            <div className={s.chipRow}>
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
                className={`${s.chip} ${s.panelDesktopShuffle} ${viewMode === "live" && sort === "random" ? s.chipActive : ""}`}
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
          </div>
        </DealToolbar>

        {(viewMode !== "live" || data.stale) && (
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
              ) : null}
            </div>
            <div className={s.summaryActions}>
              {viewMode !== "live" && (
                <button
                  type="button"
                  className={s.summaryResetBtn}
                  onClick={() => setViewMode("live")}
                >
                  Xem tất cả deal
                </button>
              )}
              {data.stale && (
                <span className={s.staleBadge}>Đang hiển thị dữ liệu đệm gần nhất</span>
              )}
            </div>
          </div>
        )}

        {fetchError && <div className={s.fetchError} role="alert">
          {fetchError}
          <button type="button" onClick={() => void fetchDeals({ page: 1, append: false })}>Thử lại</button>
        </div>}

        {/* Grid / Loading / Empty */}
        {loading && viewMode === "live" ? (
          <DealSkeleton />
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
      </DealHubShell>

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
                  const target = buildTrackedUrl(authModalDeal.deal);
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
