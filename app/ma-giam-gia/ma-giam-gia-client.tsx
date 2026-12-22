"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { DealHubShell } from "@/app/components/deal-hub-shell";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { VoucherControls, VoucherSkeleton } from "./voucher-shell";
import { VoucherRow } from "./voucher-row";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";
import {
  type LiveVoucherCategory,
  type LiveVoucherLink,
  type LiveVoucherPost,
} from "@/lib/deals/telegram-vouchers";
import { buildVoucherSlotTimeline } from "@/lib/deals/voucher-slots";
import type { LiveVouchersQueryResult } from "@/lib/deals/live-vouchers-store";
import {
  extractUrlFromText,
  isLazadaUrl,
  isShopeeFoodUrl,
  isShopeeUrl,
  isTikTokUrl,
} from "@/lib/deals/affiliate";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import s from "./ma-giam-gia.module.css";

function formatShortTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const vn = getVietnamNowParts(ms);
  return `${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")}`;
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

const AccountModal = dynamic(() => import("@/app/components/account-modal"), {
  ssr: false,
});

export default function MaGiamGiaClient({
  initialData,
  initialNowMs,
  initialCategory = "all",
  initialQuery = "",
  initialSlot = "all",
}: {
  initialData: LiveVouchersQueryResult;
  initialNowMs?: number;
  initialCategory?: "all" | LiveVoucherCategory;
  initialQuery?: string;
  initialSlot?: string;
}) {
  const router = useRouter();
  const [result, setResult] = useState({ data: initialData, category: initialCategory, query: initialQuery });
  const { data } = result;
  const [category, setCategory] = useState<"all" | LiveVoucherCategory>(initialCategory);
  const [selectedSlot, setSelectedSlot] = useState<string>(initialSlot);
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);

  // Sync deep-link query params (?category=&q=&slot=) on client so /ma-giam-gia HTML stays CDN-cached via ISR
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.search) return;
    const sp = new URLSearchParams(window.location.search);
    const rawCat = (sp.get("category") || "").trim().toLowerCase();
    const qParam = (sp.get("q") || "").trim();
    const rawSlot = (sp.get("slot") || "").trim().toLowerCase();
    if (["all", "back", "voucher", "deal"].includes(rawCat)) {
      setCategory(rawCat as "all" | LiveVoucherCategory);
    }
    if (qParam) {
      setSearchInput(qParam);
      setDebouncedQuery(qParam);
    }
    if (rawSlot === "all" || /^\d{2}:\d{2}$/.test(rawSlot)) {
      setSelectedSlot(rawSlot);
    }
  }, []);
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
    const baseMs = initialNowMs ?? Date.parse(initialData.updatedAt);
    return Number.isFinite(baseMs) ? baseMs : 0;
  });
  const slotTimeline = useMemo(
    () => buildVoucherSlotTimeline(data.items, nowTickMs, selectedSlot),
    [data.items, nowTickMs, selectedSlot]
  );
  const countdown = slotTimeline.schedule;
  const updatedMs = Date.parse(data.updatedAt);
  const freshness = nowTickMs - updatedMs < 60000
    ? "Vừa cập nhật"
    : "Cập nhật " + formatShortTime(data.updatedAt);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
        const qs = new URLSearchParams({ category, limit: "60" });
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

  const previousRequest = useRef(loadFeed);
  useEffect(() => {
    if (previousRequest.current !== loadFeed) {
      previousRequest.current = loadFeed;
      void loadFeed("filter");
    }
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [loadFeed]);

  useEffect(() => {
    if (authModalLink) dialogRef.current?.showModal();
  }, [authModalLink]);

  useEffect(() => {
    const intervalMs = countdown.isBurst ? 45000 : 300000;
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
        queryParams: {
          prompt: "select_account",
        },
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

  const openShopeeLink = (link: LiveVoucherLink | string) => {
    const tracked =
      typeof link === "string"
        ? `/go?url=${encodeURIComponent(link)}`
        : link.goUrl || `/go?url=${encodeURIComponent(link.cleanShopeeUrl)}`;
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
    openShopeeLink(link);
  };

  const handleCopyCode = async (postId: string, code: string, hasLink = false) => {
    const ok = await copyTextWithFallback(code);
    if (ok) {
      const k = `${postId}:${code}`;
      setCopiedKey(k);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 2200);
      notify(
        hasLink
          ? `Đã chép mã ${code} — bấm "Mở Shopee" để dán khi thanh toán`
          : `Đã sao chép mã ${code}`
      );
    } else {
      notify("Không sao chép được mã");
    }
  };

  return (
    <div className={s.page}>
      <DealHubShell
        section="vouchers"
        mainClassName={s.main}
        search={{ value: searchInput, onChange: setSearchInput, onSubmit: handleHeaderSearchSubmit }}
        account={{
          user, isUserAdmin, isReferredUser, userBalance, authPending,
          signInWithGoogle, openAccountDialog, fetchUserBalance,
        }}
      >
        <VoucherControls state={{
          countdown,
          category,
          searchInput,
          loading,
          failed,
          status: failed ? "Chưa cập nhật" : countdown.isBurst ? "Đang lên mã mới" : freshness,
          slotTimeline: {
            visibleSlots: slotTimeline.visibleSlots,
            slotCounts: slotTimeline.slotCounts,
            totalCount: slotTimeline.todayTotal,
            selectedSlot: slotTimeline.resolvedSlot,
            activeSlot: countdown.activeSlot,
            nowMinutes: countdown.nowMinutes,
            onSlot: setSelectedSlot,
          },
          onSubmit: handleHeaderSearchSubmit,
          onSearch: setSearchInput,
          onCategory: (nextCat) => {
            setCategory(nextCat);
            setSelectedSlot("all");
          },
          onRefresh: () => void loadFeed("refresh"),
        }} />
        {failed && (
          <div className={s.error} role="alert">
            Chưa tải được mã mới.
            <button type="button" onClick={() => void loadFeed("refresh")}>Thử lại</button>
          </div>
        )}
        <section aria-label="Danh sách mã giảm giá" aria-busy={loading}>
          {filterChanged ? (
            loading && <VoucherSkeleton />
          ) : slotTimeline.filteredItems.length ? (
            <div className={s.list}>
              {slotTimeline.filteredItems.map(post => (
                <VoucherRow
                  key={post.id}
                  post={post}
                  slotLabel={slotTimeline.postSlots[post.id]?.slot}
                  copiedKey={copiedKey}
                  expired={post.category === "back" && nowTickMs - Date.parse(post.postedAt) > 15 * 60 * 1000}
                  onCopy={handleCopyCode}
                  onOpen={handleActionClick}
                />
              ))}
            </div>
          ) : !failed && (
            <div className={s.empty} role="status">
              <h2>
                {slotTimeline.resolvedSlot !== "all"
                  ? `Chưa có mã ở khung ${slotTimeline.resolvedSlot}`
                  : "Chưa có mã phù hợp"}
              </h2>
              <p>
                {slotTimeline.resolvedSlot !== "all"
                  ? "Khung giờ này chưa lên mã mới hoặc bạn có thể xem tất cả khung trong ngày."
                  : "Thử chọn mục khác hoặc tìm với từ khóa ngắn hơn."}
              </p>
              <button type="button" className={s.action} onClick={() => {
                if (category === "all" && !debouncedQuery && slotTimeline.resolvedSlot === "all") {
                  void loadFeed("refresh");
                }
                setCategory("all");
                setSelectedSlot("all");
                setSearchInput("");
                setDebouncedQuery("");
              }}>Xem tất cả</button>
            </div>
          )}
        </section>
      </DealHubShell>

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
                const target = authModalLink.link;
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
