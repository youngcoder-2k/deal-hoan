"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FlameIcon } from "@phosphor-icons/react/dist/csr/Flame";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { ShoppingCartIcon } from "@phosphor-icons/react/dist/csr/ShoppingCart";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { GiftIcon } from "@phosphor-icons/react/dist/csr/Gift";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { SITE_CONTACT } from "@/lib/content/contact";
import HomeDiscovery from "./components/home-discovery";
import { CashbackStory, CashbackEmpty, CashbackReceipt } from "./components/cashback-hero";
import TopToast, { type ToastData } from "./components/top-toast";
import styles from "./home-redesign.module.css";
import motionStyles from "./components/home-motion.module.css";
import { setupHomeMotion, homeScrollBehavior } from "@/lib/ui/home-motion";
import confetti from "canvas-confetti";
import type { User } from "@supabase/supabase-js";
import AccountModal from "@/app/components/account-modal";
import { formatPrice, formatSold, formatCashbackPercent } from "@/lib/deals/format";
import type { Deal, DealBundle, Coupon, CouponCategory, Platform } from "@/lib/deals/types";
import { getDailyShopeeCoupons } from "@/lib/deals/coupons-static";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  buildShopeeAffiliateUrl,
  buildShopeeFoodAffiliateUrl,
  isShopeeUrl,
  isShopeeFoodUrl,
  isLazadaUrl,
  isTikTokUrl,
  buildCustomShortUrl,
  extractUrlFromText,
  formatSubIdForUser,
} from "@/lib/deals/affiliate";
import { cashbackFor } from "@/lib/deals/score";
import { type CalculatedProduct } from "@/lib/deals/resolve";
import { getPendingRefCode } from "@/lib/referral/device-fingerprint";
import {
  clearAccountCache,
  fetchUserAccount,
  getCachedAccount,
} from "@/lib/wallet/client-cache";

/**
 * Tabs over "Deal hot hôm nay". Every sort is backed by a field the marketplace
 * actually reports, so no tab implies data we do not have.
 */
/**
 * The card grids must never imply a marketplace they did not come from, so the
 * live source is stated next to them.
 */
const SOURCE_NOTE: Record<DealBundle["source"], string> = {
  shopee: "Dữ liệu thật từ Shopee Affiliate API · cập nhật mỗi 15 phút.",
  "shopee-scrape":
    "Dữ liệu thật cào trực tiếp từ Shopee (phiên đăng nhập cục bộ) · hoàn tiền là ước tính, chưa gắn link affiliate thật.",
  accesstrade:
    "Dữ liệu thật từ AccessTrade (Shopee · Lazada · TikTok Shop) · cập nhật mỗi 15 phút.",
  lazada:
    "Dữ liệu thật từ Lazada · cập nhật mỗi 15 phút. Chưa cắm khoá Shopee Affiliate.",
  seed: "Đang hiển thị dữ liệu mẫu — chưa cắm khoá API của sàn nào.",
};

const HOT_TABS = [
  "Tất cả",
  "Cashback cao",
  "Giảm sâu",
  "Đánh giá cao",
  "Đang được săn",
] as const;

const HOT_SORTERS: ((a: Deal, b: Deal) => number)[] = [
  (a, b) => b.dealScore - a.dealScore,
  (a, b) => b.cashback - a.cashback,
  (a, b) => b.discountPercent - a.discountPercent,
  (a, b) => b.ratingAverage - a.ratingAverage || b.reviewCount - a.reviewCount,
  (a, b) => (b.sold ?? 0) - (a.sold ?? 0),
];

const COUPON_TABS: { key: CouponCategory; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "social", label: "Mạng xã hội" },
  { key: "freeship", label: "Freeship" },
  { key: "mall", label: "Shopee Mall" },
  { key: "vip", label: "Shopee VIP" },
];

function getCardLogoAndTheme(c: Coupon) {
  const cat = c.category;
  if (cat === "facebook" || c.socialType === "facebook") {
    return {
      cardClass: "fb-card",
      logoClass: "fb",
      tag: c.badge || "ĐỘC QUYỀN",
      svg: (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M14 8h3V4.5c-.5-.1-2-.2-3.4-.2-3.3 0-5.6 2-5.6 5.7V13H4v4h4v7h5v-7h3.4l.6-4H13V10.4C13 9.2 13.4 8 14 8z" />
        </svg>
      ),
    };
  }
  if (cat === "instagram" || c.socialType === "instagram") {
    return {
      cardClass: "ig-card",
      logoClass: "ig",
      tag: c.badge || "ĐỘC QUYỀN",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      ),
    };
  }
  if (cat === "youtube" || c.socialType === "youtube") {
    return {
      cardClass: "yt-card",
      logoClass: "yt",
      tag: c.badge || "ĐỘC QUYỀN",
      svg: (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M22 12s0-3.4-.4-5c-.2-1-1-1.8-2-2C18 4.5 12 4.5 12 4.5S6 4.5 4.4 5c-1 .2-1.8 1-2 2C2 8.6 2 12 2 12s0 3.4.4 5c.2 1 1 1.8 2 2 1.6.5 7.6.5 7.6.5s6 0 7.6-.5c1-.2 1.8-1 2-2 .4-1.6.4-5 .4-5zM10 15.5v-7l6 3.5-6 3.5z" />
        </svg>
      ),
    };
  }
  if (cat === "freeship") {
    return {
      cardClass: "ship-card",
      logoClass: "ship",
      tag: c.badge || "TOÀN SÀN",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 6h11v10H3z" />
          <path d="M14 10h4l3 3v3h-7z" />
          <circle cx="7" cy="18" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
      ),
    };
  }
  if (cat === "mall") {
    return {
      cardClass: "mall-card",
      logoClass: "mall",
      tag: c.badge || "SHOPEE MALL",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 8h12l-1 12H7L6 8z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </svg>
      ),
    };
  }
  if (cat === "vip") {
    return {
      cardClass: "vip-card",
      logoClass: "vip",
      tag: c.badge || "THÀNH VIÊN",
      svg: (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M3 8l4 3 5-6 5 6 4-3-2 11H5L3 8z" />
        </svg>
      ),
    };
  }
  return {
    cardClass: "ship-card",
    logoClass: "ship",
    tag: c.badge || "TOÀN SÀN",
    svg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 6h11v10H3z" />
        <path d="M14 10h4l3 3v3h-7z" />
        <circle cx="7" cy="18" r="2" />
        <circle cx="18" cy="18" r="2" />
      </svg>
    ),
  };
}


function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      className="deal-fav-icon"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? "1.5" : "2"}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function getNextShopeeSlotEndMs(): number {
  const now = new Date();
  const vnTime = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const vnHour = vnTime.getHours();

  // Các mốc chuyển khung giờ Flash Sale của Shopee: 2, 9, 12, 15, 17, 21, 24 (0h)
  const slotHours = [2, 9, 12, 15, 17, 21, 24];
  const nextHour = slotHours.find((h) => h > vnHour) ?? 24;

  const target = new Date(vnTime);
  target.setHours(nextHour, 0, 0, 0);

  const diffMs = target.getTime() - vnTime.getTime();
  return Date.now() + diffMs;
}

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

export default function HomeClient({
  flashDeals,
  hotDeals,
  vouchers: initialVouchers,
  source,
  flashEndTime,
  flashSlot,
}: {
  flashDeals: Deal[];
  hotDeals: Deal[];
  vouchers?: Coupon[];
  source: DealBundle["source"];
  flashEndTime?: number;
  flashSlot?: string;
}) {
  const pageRef = useRef<HTMLElement>(null);
  useEffect(() => setupHomeMotion(pageRef.current), []);
  const pasteActionRef = useRef<HTMLButtonElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const [showManualInput, setShowManualInput] = useState(true);

  // Mặc định vào trang tự động focus vào ô input
  useEffect(() => {
    const timer = setTimeout(() => {
      linkInputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);
  const calculationIdRef = useRef(0);
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const flashScrollRef = useRef<HTMLDivElement>(null);
  const isFlashHoveredRef = useRef(false);
  const flashPauseTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pauseFlash = (ms = 6000) => {
    isFlashHoveredRef.current = true;
    if (flashPauseTimeoutRef.current) clearTimeout(flashPauseTimeoutRef.current);
    flashPauseTimeoutRef.current = setTimeout(() => {
      isFlashHoveredRef.current = false;
    }, ms);
  };
  const [link, setLink] = useState("");
  const [result, setResult] = useState("");
  const [resultClosing, setResultClosing] = useState(false);
  const visibleFlashDeals = useMemo(
    () => flashDeals.filter((deal) => deal.price > 0 && deal.price <= 1_500_000),
    [flashDeals]
  );
  const [savedDealIds, setSavedDealIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored = localStorage.getItem("dealhoan_favorite_deal_ids");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.map(String);
      }
    } catch {}
    return [];
  });
  const [tab, setTab] = useState(0);
  const [showAllHotDeals, setShowAllHotDeals] = useState(false);
  const [couponTab, setCouponTab] = useState<CouponCategory>("all");
  const [showAllCoupons, setShowAllCoupons] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [topToast, setTopToast] = useState<ToastData | null>(null);

  const showTopToast = (data: ToastData) => {
    setTopToast({
      id: Date.now(),
      ...data,
      message: data.message || "Vui lòng nhập đúng link sản phẩm Shopee",
    });
  };

  const allCoupons = useMemo(() => {
    if (initialVouchers && initialVouchers.length > 0) {
      return initialVouchers;
    }
    return getDailyShopeeCoupons();
  }, [initialVouchers]);

  const displayedCoupons =
    couponTab === "all"
      ? allCoupons
      : couponTab === "social"
      ? allCoupons.filter(
          (c) =>
            c.category === "facebook" ||
            c.category === "instagram" ||
            c.category === "youtube" ||
            c.category === "social",
        )
      : allCoupons.filter((c) => c.category === couponTab);


  const [seconds, setSeconds] = useState(() => {
    const endMs = flashEndTime && flashEndTime > Date.now() ? flashEndTime : getNextShopeeSlotEndMs();

    return Math.max(0, Math.floor((endMs - Date.now()) / 1000));
  });
  const [busy, setBusy] = useState(false);
  const [calcPercent, setCalcPercent] = useState(1);
  const [trackedLink, setTrackedLink] = useState("");
  const [copiedTracked, setCopiedTracked] = useState(false);
  const [calculatedProduct, setCalculatedProduct] = useState<CalculatedProduct | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isServerAdmin, setIsServerAdmin] = useState(false);
  const isUserAdmin = Boolean(user?.app_metadata?.role === "admin" || isServerAdmin);
  const [authPending, setAuthPending] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<"orders" | "referral" | "withdraw">("orders");
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [userLockedBalance, setUserLockedBalance] = useState<number>(0);
  const [isReferredUser, setIsReferredUser] = useState<boolean | null>(null);
  const openAccountDialog = (tab: "orders" | "referral" | "withdraw" = "orders") => {
    setAccountInitialTab(tab);
    setAccountOpen(true);
  };
  const applyAccountSnapshot = (snap: Awaited<ReturnType<typeof fetchUserAccount>>) => {
    if (!snap) return;
    setUserBalance(snap.wallet.balance);
    setUserLockedBalance(Number(snap.wallet.locked_balance ?? 0));
    setIsReferredUser(snap.isReferredUser);
    if (snap.isAdmin) {
      setIsServerAdmin(true);
    }
  };
  const fetchUserBalance = (force = false) => {
    if (!user?.id) return;
    void fetchUserAccount(user.id, { force }).then(applyAccountSnapshot);
  };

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
  }, [user?.id]);

  useEffect(() => {
    if (!busy) {
      const t = setTimeout(() => setCalcPercent(1), 0);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setCalcPercent(1), 0);
    const interval = setInterval(() => {
      setCalcPercent((prev) => {
        if (prev >= 95) return prev;
        if (prev < 35) return prev + Math.floor(Math.random() * 4 + 3);
        if (prev < 70) return prev + Math.floor(Math.random() * 3 + 2);
        if (prev < 88) return prev + 1;
        return Math.min(95, prev + (Math.random() > 0.6 ? 1 : 0));
      });
    }, 45);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [busy]);

  useEffect(() => {
    const tick = () => {
      const endMs = flashEndTime && flashEndTime > Date.now() ? flashEndTime : getNextShopeeSlotEndMs();
      setSeconds(Math.max(0, Math.floor((endMs - Date.now()) / 1000)));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [flashEndTime]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (isFlashHoveredRef.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = flashScrollRef.current;
      if (!el) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max > 0)
        el.scrollTo({
          left:
            el.scrollLeft >= max - 10 ? 0 : Math.min(el.scrollLeft + 246, max),
          behavior: homeScrollBehavior(),
        });
    }, 3000);
    return () => {
      clearInterval(timer);
      if (flashPauseTimeoutRef.current) clearTimeout(flashPauseTimeoutRef.current);
    };
  }, []);
  // Announce feedback to assistive technology without floating toast overlays.
  const notify = (message: string) => setAnnouncement(message);

  const toggleFavoriteDeal = (deal: Deal, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const dealId = String(deal.id);
    const exists = savedDealIds.includes(dealId);
    const nextIds = exists
      ? savedDealIds.filter((id) => id !== dealId)
      : [...savedDealIds, dealId];

    setSavedDealIds(nextIds);

    try {
      localStorage.setItem("dealhoan_favorite_deal_ids", JSON.stringify(nextIds));

      const rawDeals = localStorage.getItem("dealhoan_favorite_deals");
      let storedDeals: Deal[] = [];
      if (rawDeals) {
        try {
          const parsed = JSON.parse(rawDeals);
          if (Array.isArray(parsed)) storedDeals = parsed;
        } catch {
          storedDeals = [];
        }
      }

      if (exists) {
        storedDeals = storedDeals.filter((d) => String(d?.id) !== dealId);
      } else {
        storedDeals = [deal, ...storedDeals.filter((d) => String(d?.id) !== dealId)].slice(0, 100);
      }
      localStorage.setItem("dealhoan_favorite_deals", JSON.stringify(storedDeals));
    } catch {
      // ignore localStorage errors
    }

    notify(
      exists
        ? "Đã bỏ lưu deal"
        : "❤️ Đã lưu vào yêu thích",
    );
  };
  const handleRequireAuth = (source?: "copy" | "link" | "buy") => {
    showTopToast({
      type: "warning",
      message: "Vui lòng đăng nhập để nhận hoàn tiền",
    });
    notify("Vui lòng đăng nhập để nhận hoàn tiền");
    if (source === "buy") {
      void signInWithGoogle(false);
    }
  };

  const signInWithGoogle = async (options?: { openAccountModal?: boolean } | boolean) => {
    const openAccountModal = typeof options === "boolean" ? options : (options?.openAccountModal ?? true);
    if (link) {
      try {
        sessionStorage.setItem("dealhoan_pending_calc_link", link);
      } catch {}
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      notify("Đang mở tài khoản Demo...");
      const demoUser = {
        id: "demo-user-123",
        email: "demo@dealhoan.vn",
        app_metadata: {},
        user_metadata: {
          full_name: "Huy Quang Vũ",
          name: "Huy Quang Vũ",
          avatar_url: "",
        },
        aud: "authenticated",
        created_at: new Date().toISOString(),
      } as User;
      setUser(demoUser);
      if (openAccountModal) {
        setAccountOpen(true);
      }
      return;
    }

    setAuthPending(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setAuthPending(false);
      notify("Lỗi đăng nhập, vui lòng thử lại");
    }
  };
  const signOut = async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      clearAccountCache();
      setUser(null);
      setUserBalance(null);
      setUserLockedBalance(0);
      setIsReferredUser(null);
      notify("Đã đăng xuất Demo");
      return;
    }

    setAuthPending(true);
    const { error } = await supabase.auth.signOut();
    setAuthPending(false);
    if (error) return notify("Lỗi đăng xuất, vui lòng thử lại");
    clearAccountCache();
    setUser(null);
    setUserBalance(null);
    setUserLockedBalance(0);
    setIsReferredUser(null);
    notify("Đã đăng xuất");
  };
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    let mounted = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (mounted && session?.user) setUser(session.user);
    });
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setUser(data.user);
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
  const getAffiliateUrl = (url?: string | null) => {
    if (!url) return "https://shopee.vn";
    const baseUrl = typeof window !== "undefined" ? window.location.origin : (process.env.NEXT_PUBLIC_SITE_URL || "https://dealhoan.com");
    const subId = user ? formatSubIdForUser(user.id) : "dealhoan";
    if (isShopeeUrl(url)) {
      return buildShopeeAffiliateUrl(url, { affiliateId: "17333200656", subId });
    }
    return buildCustomShortUrl(url, { baseUrl, subId });
  };

  const recordDealClick = (_deal: Deal) => {
    // Không ghi nhận đơn giả lập khi click; đơn chỉ hiển thị khi Shopee đồng bộ
  };

  const executeCalculation = async (targetUrl: string) => {
    // Invalidate old requests and receipts even when the next pasted URL is invalid.
    const calculationId = ++calculationIdRef.current;
    setResult("");
    setCalculatedProduct(null);
    setTrackedLink("");
    setBusy(false);
    const rawClean = extractUrlFromText(targetUrl);
    const trimmed = (rawClean || targetUrl).trim();
    if (!trimmed) {
      showTopToast({
        type: "warning",
        title: "Chưa có đường link",
        message: "Hãy dán link Shopee, ShopeeFood, Lazada hoặc TikTok Shop.",
      });
      setTimeout(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      }, 1000);
      return notify("Vui lòng dán link sản phẩm 🙂");
    }

    // Kiểm tra tính hợp lệ: Chấp nhận link Shopee, ShopeeFood, Lazada hoặc TikTok Shop
    const isFood = isShopeeFoodUrl(trimmed);
    const isShopee = isShopeeUrl(trimmed) || isFood;
    const isLazada = isLazadaUrl(trimmed);
    const isTikTok = isTikTokUrl(trimmed);

    if (!isShopee && !isLazada && !isTikTok) {
      setBusy(false);

      const lower = trimmed.toLowerCase();
      let errorTitle = "Chưa hỗ trợ đường link này";
      let errorMsg = "Hãy dán link Shopee, ShopeeFood, Lazada hoặc TikTok Shop.";

      if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
        errorTitle = "Đường dẫn không hợp lệ";
        errorMsg = "Hãy sao chép link sản phẩm rồi dán lại.";
      }

      showTopToast({
        type: "error",
        title: errorTitle,
        message: errorMsg,
      });
      return notify("Link không hợp lệ: Chỉ hỗ trợ link Shopee, ShopeeFood, Lazada và TikTok Shop.");
    }

    if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedTracked(false);
    setResultClosing(false);

    if (rawClean && rawClean !== targetUrl) {
      setLink(rawClean);
    }

    (document.activeElement as HTMLElement | null)?.blur();
    setBusy(true);

    const subId = user ? formatSubIdForUser(user.id) : "calc";

    // 2. For pasted/entered links: reset previous receipt so no stale/old price is shown
    if (result) {
      setResult("");
      setCalculatedProduct(null);
    }
    setTrackedLink("");

    // 3. Wait until server returns ALL real data before dropping down receipt
    let resolvedProduct: CalculatedProduct | null = null;
    let resolvedTracked = "";
    let resolveMessage = "Hãy sao chép link sản phẩm rồi dán lại.";
    try {
      const res = await fetch("/api/deals/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed, subId }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.product) {
          resolvedProduct = data.product;
          if (data.trackedLink) {
            resolvedTracked = data.trackedLink;
          }
        }
      } else {
        const failure = await res.json().catch(() => null);
        if (typeof failure?.message === "string") resolveMessage = failure.message;
        throw new Error("Server resolve failed");
      }
    } catch {
      // Do not substitute a catalog/demo product when the pasted link fails.
      resolvedProduct = null;
      resolvedTracked = "";
    } finally {
      if (calculationId !== calculationIdRef.current) return;
      if (resolvedProduct) {
        setCalcPercent(100);
        await new Promise((r) => setTimeout(r, 200));
        if (calculationId !== calculationIdRef.current) return;
        setCalculatedProduct(resolvedProduct);
        if (resolvedTracked) {
          setTrackedLink(resolvedTracked);
        }
        setCopiedTracked(false);
        setResultClosing(false);
        setResult(resolvedProduct.platform);
      }
      setBusy(false);
      if (!resolvedProduct) showTopToast({
        type: "warning",
        title: "Chưa tìm thấy sản phẩm",
        message: resolveMessage,
      });
      notify(resolvedProduct ? "✓ Đã gắn mã hoàn tiền DealHoàn" : "Chưa lấy được thông tin sản phẩm. Bạn thử lại nhé.");
    }
  };

  useEffect(() => {
    if (!user) return;
    try {
      const pending = sessionStorage.getItem("dealhoan_pending_calc_link");
      if (pending) {
        sessionStorage.removeItem("dealhoan_pending_calc_link");
        if (!calculatedProduct) {
          setLink(pending);
          void executeCalculation(pending);
        }
      }
    } catch {}
  }, [user, calculatedProduct]);

  useEffect(() => {
    if (!user || !trackedLink) return;
    const userSubId = formatSubIdForUser(user.id);
    if (trackedLink.includes("s.shopee.vn/an_redir") || trackedLink.includes("spf.shopee.vn/an_redir")) {
      try {
        const u = new URL(trackedLink);
        if (u.searchParams.get("sub_id") !== userSubId) {
          u.searchParams.set("sub_id", userSubId);
          const updated = u.toString();
          setTrackedLink(updated);
          setCalculatedProduct((prev) => (prev ? { ...prev, trackedLink: updated } : null));
        }
      } catch {}
    } else if (trackedLink.includes("s.lazada.vn/") || trackedLink.includes("c.lazada.vn/")) {
      try {
        const u = new URL(trackedLink);
        if (u.searchParams.get("sub_aff_id") !== userSubId || u.searchParams.get("sub_id1") !== userSubId) {
          u.searchParams.set("sub_aff_id", userSubId);
          u.searchParams.set("sub_id1", userSubId);
          const updated = u.toString();
          setTrackedLink(updated);
          setCalculatedProduct((prev) => (prev ? { ...prev, trackedLink: updated } : null));
        }
      } catch {}
    } else if (calculatedProduct?.platform === "TikTok Shop" && isTikTokUrl(trackedLink)) {
      // TikTok Shop shortlinks bind sub_id server-side in RioHub; refresh once after login so the link belongs to this user
      const refreshKey = `${user.id}:${trackedLink}`;
      if (typeof window !== "undefined" && sessionStorage.getItem("dealhoan_tiktok_refreshed") !== refreshKey) {
        sessionStorage.setItem("dealhoan_tiktok_refreshed", refreshKey);
        fetch("/api/affiliate/convert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: link || trackedLink }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.affiliateUrl && data.affiliateUrl !== trackedLink) {
              sessionStorage.setItem("dealhoan_tiktok_refreshed", `${user.id}:${data.affiliateUrl}`);
              setTrackedLink(data.affiliateUrl);
              setCalculatedProduct((prev) => (prev ? { ...prev, trackedLink: data.affiliateUrl } : null));
            }
          })
          .catch(() => {});
      }
    }
  }, [user, trackedLink, calculatedProduct?.platform, link]);

  const [readingClipboard, setReadingClipboard] = useState(false);
  const pasteCopiedLink = async () => {
    if (busy || readingClipboard) return;
    try {
      if (!navigator.clipboard?.readText) throw new Error("clipboard_unavailable");
      // Call readText immediately on user gesture so iOS Safari keeps transient activation
      const readPromise = navigator.clipboard.readText();
      setReadingClipboard(true);
      const text = await readPromise;
      const url = extractUrlFromText(text);
      if (!url && !text.trim()) {
        setShowManualInput(true);
        showTopToast({
          type: "info",
          title: "Chưa sao chép link",
          message: "Bộ nhớ tạm chưa có link. Hãy sao chép link hoặc chạm giữ vào ô để Dán nhé.",
        });
        notify("Vui lòng sao chép link hoặc dán vào ô nhé.");
        setTimeout(() => linkInputRef.current?.focus(), 150);
        return;
      }
      const target = url || text.trim();
      setLink(target);
      await executeCalculation(target);
    } catch {
      setShowManualInput(true);
      showTopToast({
        type: "info",
        title: "Dán link thủ công",
        message: "Trình duyệt chưa cho phép đọc tự động. Hãy chạm giữ vào ô và chọn “Dán”.",
      });
      notify("Chạm giữ vào ô để Dán link nhé!");
      setTimeout(() => linkInputRef.current?.focus(), 150);
    } finally { setReadingClipboard(false); }
  };
  const calc = (e: React.FormEvent) => {
    e.preventDefault();
    executeCalculation(link);
  };
  const resetCalculation = (clearInput = true) => {
    calculationIdRef.current += 1;
    setBusy(false);
    if (clearInput) setLink("");
    if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedTracked(false);
    if (result) {
      setResultClosing(true);
      closingTimerRef.current = setTimeout(() => {
        setResult("");
        setCalculatedProduct(null);
        setTrackedLink("");
        setResultClosing(false);
        if (clearInput) (showManualInput ? linkInputRef.current : pasteActionRef.current)?.focus({ preventScroll: true });
      }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 320);
    } else if (clearInput) {
      (showManualInput ? linkInputRef.current : pasteActionRef.current)?.focus({ preventScroll: true });
    }
  };
  // A calculation made before login must not keep an anonymous sub_id after login.
  const currentTrackedLink = useMemo(() => {
    if (!trackedLink) return trackedLink;
    if (isShopeeFoodUrl(trackedLink)) {
      return buildShopeeFoodAffiliateUrl(trackedLink, { subId: formatSubIdForUser(user?.id) });
    }
    if (!isShopeeUrl(trackedLink)) return trackedLink;
    return buildShopeeAffiliateUrl(trackedLink, { subId: formatSubIdForUser(user?.id) });
  }, [trackedLink, user?.id]);

  const copyTrackedLink = async () => {
    if (!user) {
      handleRequireAuth("copy");
      return;
    }
    const calculationId = calculationIdRef.current;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentTrackedLink);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = currentTrackedLink;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (!ok) throw new Error("copy_failed");
      }
      if (calculationId !== calculationIdRef.current) return;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      setCopiedTracked(true);
      confetti({ particleCount: 65, spread: 65, origin: { y: 0.65 }, disableForReducedMotion: true });
      copyTimerRef.current = setTimeout(() => setCopiedTracked(false), 1500);
      notify("✓ Đã copy link hoàn tiền");
    } catch {
      if (calculationId !== calculationIdRef.current) return;
      notify("Chưa copy được. Bạn có thể nhấn giữ link để sao chép.");
    }
  };
  useEffect(() => () => {
    calculationIdRef.current += 1;
    if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);
  const filteredHotDeals = hotDeals
    .filter((deal) => deal.name.toLocaleLowerCase("vi").includes(searchQuery.toLocaleLowerCase("vi")))
    .sort(HOT_SORTERS[tab]);
  const visibleHotDeals = showAllHotDeals ? filteredHotDeals : filteredHotDeals.slice(0, 12);
  const tm = [
    Math.floor(seconds / 3600),
    Math.floor((seconds % 3600) / 60),
    seconds % 60,
  ].map((x) => String(x).padStart(2, "0"));
  return (
    <main ref={pageRef} className={`${styles.page} ${motionStyles.motionPage}`}>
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
            <a
              href={SITE_CONTACT.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.utilityContact}
            >
              <FacebookLogoIcon size={14} weight="fill" aria-hidden="true" />
              <span>Facebook</span>
            </a>
            <span className={styles.utilityDivider} aria-hidden="true" />
            <a href="#how" className={styles.utilityNavLink}>Cách hoạt động</a>
            <a href="#faq" className={styles.utilityNavLink}>Câu hỏi thường gặp</a>
            <a href="#contact">Liên hệ</a>
          </div>
        </div>
      </div>
      <header className={styles.header}>
        <div className="container nav">
          <Link className="brand" href="/" title="DealHoàn — dán link, nhận hoàn tiền">
            <span className="brand-mark" aria-hidden="true">
              <img src="/brand/deal-hoan-mark.png" alt="" />
            </span>
            <span className="brand-wordmark">
              <img src="/brand/deal-hoan-logo.png" alt="DealHoàn — Săn deal · Hoàn tiền" />
            </span>
          </Link>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              const rawUrl = extractUrlFromText(searchQuery);
              if (rawUrl) {
                if (!isShopeeUrl(rawUrl) && !isShopeeFoodUrl(rawUrl) && !isLazadaUrl(rawUrl) && !isTikTokUrl(rawUrl)) {
                  showTopToast({
                    type: "error",
                    title: "Chưa hỗ trợ đường link này",
                    message: "Hãy dán link Shopee, ShopeeFood, Lazada hoặc TikTok Shop.",
                  });
                  return;
                }
                setLink(rawUrl);
                void executeCalculation(rawUrl);
                return;
              }
              const kw = searchQuery.trim();
              window.location.href = kw
                ? `/san-deal?q=${encodeURIComponent(kw)}`
                : "/san-deal";
            }}
          >
            <MagnifyingGlassIcon size={19} aria-hidden="true" />
            <input aria-label="Tìm sản phẩm, deal hoàn tiền" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Tìm sản phẩm, deal hoàn tiền…" />
            <button>Tìm deal</button>
          </form>
          <nav>
            <Link className="active" href="/san-deal">
              <FlameIcon size={19} weight="fill" aria-hidden="true" /> Săn Deal 1K
            </Link>
            <Link href="/ma-giam-gia">
              <TagIcon size={18} weight="fill" aria-hidden="true" /> Mã giảm giá
            </Link>
            <a href="#how">Cashback</a>
          </nav>
          <div className="account">
            <Link href="/ma-giam-gia" className={styles.mobileDealsPill} title="Bản tin mã giảm giá & mã back">
              <TagIcon size={14} weight="fill" aria-hidden="true" />
              <span>Mã</span>
            </Link>
            <Link href="/san-deal" className={styles.mobileDealsPill} title="Săn Deal Flash Sale 1K, 9K, 29K">
              <FlameIcon size={14} weight="fill" aria-hidden="true" />
              <span>Deal 1K</span>
            </Link>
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
                {isReferredUser === false && !getPendingRefCode() && (
                  <button
                    type="button"
                    className="header-ref-btn"
                    onMouseEnter={() => fetchUserBalance(false)}
                    onTouchStart={() => fetchUserBalance(false)}
                    onClick={() => openAccountDialog("referral")}
                    title="Mời bạn bè nhận 5% hoa hồng trọn đời"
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
                    title="Xem tiến độ mở khóa quà chào mừng"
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
              <button disabled={authPending} onClick={() => void signInWithGoogle()} className="account-login-btn">
                {authPending ? "Đang mở…" : "Đăng nhập"}
              </button>
            )}
          </div>
        </div>
      </header>
      <section className={styles.hero} aria-label="Tính tiền hoàn sản phẩm">
        <div className={styles.heroGrid}>
          <CashbackStory />
          <div className={`${styles.calculatorPanel} ${result && calculatedProduct ? "" : styles.calculatorIntro}`} aria-busy={busy}>
            <form className={`${styles.calculator} ${styles.pasteActionForm}`} onSubmit={calc}>
              <div className={styles.inputActionRow}>
                <input
                  ref={linkInputRef}
                  autoFocus
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={link}
                  placeholder="Dán link sản phẩm vào đây"
                  onChange={(e) => {
                    const next = e.target.value;
                    setLink(next);
                    const extracted = extractUrlFromText(next);
                    if (extracted && (isShopeeUrl(extracted) || isShopeeFoodUrl(extracted) || isLazadaUrl(extracted) || isTikTokUrl(extracted))) {
                      executeCalculation(extracted);
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text");
                    const extracted = extractUrlFromText(pasted) || pasted.trim();
                    if (extracted) {
                      e.preventDefault();
                      setLink(extracted);
                      executeCalculation(extracted);
                    }
                  }}
                />
                {link && (
                  <button type="button" className={styles.manualClearBtn} onClick={() => setLink("")} aria-label="Xóa">
                    ✕
                  </button>
                )}
                <button
                  ref={pasteActionRef}
                  type="button"
                  className={styles.inlineCalcBtn}
                  disabled={busy || readingClipboard}
                  aria-busy={busy || readingClipboard}
                  onClick={() => {
                    if (link.trim()) {
                      void executeCalculation(link);
                    } else {
                      void pasteCopiedLink();
                    }
                  }}
                >
                  <LightningIcon size={16} weight="fill" aria-hidden="true" />
                  <span aria-live="polite">
                    {busy ? `${calcPercent}%` : readingClipboard ? "Đang dán…" : "Tính"}
                  </span>
                </button>
              </div>
            </form>
            <div className={styles.calculatorState}>
              {result && calculatedProduct ? (
                <div className={`${styles.resultState} ${resultClosing ? styles.resultClosing : ""}`}>
                  <CashbackReceipt
                    product={calculatedProduct}
                    trackedLink={currentTrackedLink}
                    copied={copiedTracked}
                    onCopy={copyTrackedLink}
                    onBuy={() => {
                      if (!user) {
                        handleRequireAuth("buy");
                        return false;
                      }
                      notify(`Đang chuyển tới ${result || "Shopee"} để nhận hoàn tiền!`);
                    }}
                    onClear={() => resetCalculation()}
                    isLoggedIn={Boolean(user)}
                    onRequireAuth={handleRequireAuth}
                  />
                </div>
              ) : <CashbackEmpty busy={busy} />}
            </div>
            <span className="sr-only" role="status">{busy ? "Đang kiểm tra thông tin sản phẩm." : result ? "Đã có kết quả hoàn tiền." : ""}</span>
          </div>
        </div>
      </section>
      <section className={styles.socialProof} aria-label="Cộng đồng DealHoàn">
        <div className="container">
          <div className="live" aria-label="Hoạt động hoàn tiền trực tiếp">
            <b>
              <i />
              LIVE
            </b>
            <div className="live-ticker">
              <div className="live-ticker-items">
                <span>
                  Minh T. vừa nhận hoàn <strong>86.000đ</strong> từ Shopee
                </span>
                <span>
                  Hằng N. vừa nhận hoàn <strong>42.500đ</strong> từ ShopeeFood
                </span>
                <span>
                  Quốc B. vừa nhận hoàn <strong>129.000đ</strong> từ Shopee
                </span>
                <span>
                  Thảo V. vừa nhận hoàn <strong>58.000đ</strong> từ Shopee
                </span>
                <span>
                  Minh T. vừa nhận hoàn <strong>86.000đ</strong> từ Shopee
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* Tạm thời ẩn phần Deal chớp nhoáng */}
      {false && (
      <section className="container flash-section" id="flash">
        <div className="flash" data-motion="rise">
          <div className="flash-top">
            <div className="flash-top-left">
              <h2>⚡ Deal chớp nhoáng</h2>
              <div className="flash-countdown-group">
                <div className="timer">
                  {/* The live clock can tick between server render and hydration. */}
                  <span suppressHydrationWarning>{tm[0]}</span>
                  <span className="timer-colon">:</span>
                  <span suppressHydrationWarning>{tm[1]}</span>
                  <span className="timer-colon">:</span>
                  <span className="timer-sec" suppressHydrationWarning>{tm[2]}</span>
                </div>
              </div>
            </div>
            <div className="flash-top-right">
              <div className="flash-nav-btns">
                <button
                  type="button"
                  className="flash-nav-btn"
                  title="Cuộn trái"
                  onClick={() => {
                    pauseFlash(8000);
                    if (flashScrollRef.current) {
                      flashScrollRef.current.scrollBy({ left: -260, behavior: homeScrollBehavior() });
                    }
                  }}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="flash-nav-btn"
                  title="Cuộn phải"
                  onClick={() => {
                    pauseFlash(8000);
                    if (flashScrollRef.current) {
                      flashScrollRef.current.scrollBy({ left: 260, behavior: homeScrollBehavior() });
                    }
                  }}
                >
                  ›
                </button>
              </div>
            </div>
          </div>
          <div
            className="flash-scroll"
            ref={flashScrollRef}
            onMouseEnter={() => {
              isFlashHoveredRef.current = true;
            }}
            onMouseLeave={() => {
              isFlashHoveredRef.current = false;
            }}
            onTouchStart={() => {
              isFlashHoveredRef.current = true;
            }}
            onTouchEnd={() => {
              pauseFlash(6000);
            }}
            onWheel={() => {
              pauseFlash(6000);
            }}
          >
            {visibleFlashDeals.length === 0 ? (
              <p role="status" style={{ padding: "24px", margin: 0, textAlign: "center", color: "#677182" }}>
                Đang cập nhật sản phẩm hoàn từ 10%. Bạn có thể dán link để kiểm tra khoản hoàn.
              </p>
            ) : (
              <div className="flash-grid">
                {visibleFlashDeals.map((deal) => (
                  <article key={deal.id}>
                    <div className="placeholder">
                      {formatCashbackPercent(deal.cashback, deal.price) !== null && (
                        <b
                          className="flash-cashback-rate"
                          title="Tỷ lệ quy đổi từ khoản hoàn dự kiến và giá bán, làm tròn lên số nguyên."
                        >
                          Hoàn <span className="flash-cashback-percent">{formatCashbackPercent(deal.cashback, deal.price)}</span>
                        </b>
                      )}
                      <a
                        href={getAffiliateUrl(deal.productUrl)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="deal-image-link"
                        aria-label={deal.name}
                        onClick={() => recordDealClick(deal)}
                      >
                        {deal.imageUrl ? (
                          // Scraped deal images come from unpredictable CDN hosts, so
                          // next/image's static host allowlist doesn't fit here.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={deal.imageUrl} alt={deal.name} className="deal-image" loading="lazy" />
                        ) : (
                          "ảnh sản phẩm"
                        )}
                      </a>
                    </div>
                    <strong>
                      <a
                        href={getAffiliateUrl(deal.productUrl)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        onClick={() => recordDealClick(deal)}
                      >
                        {deal.name}
                      </a>
                    </strong>
                    <div>
                      <em>{formatPrice(deal.price)}</em>
                      {deal.originalPrice > deal.price && (
                        <s>{formatPrice(deal.originalPrice)}</s>
                      )}
                    </div>
                    <small>
                      Hoàn <b>{formatPrice(deal.cashback)}</b>
                      {deal.platform && (
                        <span className="flash-platform-pill">{deal.platform}</span>
                      )}
                    </small>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
      )}
      {/* Tạm thời ẩn phần Deal hot hôm nay */}
      {false && (
      <section className="container block" id="deals">
        <div className="heading">
          <div>
            <h2>Deal hot hôm nay</h2>
          </div>
          {filteredHotDeals.length > 12 && (
            <button
              type="button"
              className="heading-more-btn"
              onClick={() => setShowAllHotDeals((prev) => !prev)}
            >
              {showAllHotDeals ? "Thu gọn bớt ↑" : "Xem tất cả →"}
            </button>
          )}
        </div>
        <div className="preview-tabs">
          {HOT_TABS.map((x, i) => (
            <button
              key={x}
              className={`preview-tab ${tab === i ? "active" : ""}`}
              onClick={() => {
                setTab(i);
                setShowAllHotDeals(false);
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <div className="deal-grid" key={`hot-deals-${tab}`}>
          {visibleHotDeals.length === 0 && (
            <div className={styles.searchEmpty} role="status">
              <p>Chưa tìm thấy deal phù hợp. Bạn thử từ khóa khác nhé.</p>
              <button type="button" onClick={() => setSearchQuery("")}>Xem lại tất cả deal</button>
            </div>
          )}
          {visibleHotDeals.map((deal, idx) => (
            <article
              className="deal deal-fade-in"
              key={deal.id}
              style={{ animationDelay: `${Math.min(idx * 35, 280)}ms` }}
            >
              <div className="placeholder">
                <a
                  href={getAffiliateUrl(deal.productUrl)}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="deal-image-link"
                  aria-label={deal.name}
                  onClick={() => recordDealClick(deal)}
                >
                  {deal.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- see flash-grid note above
                    <img src={deal.imageUrl} alt={deal.name} className="deal-image" loading="lazy" />
                  ) : (
                    "ảnh sản phẩm"
                  )}
                </a>
              </div>
              <div className="deal-body">
                <small>
                  <b>{deal.platform}</b>
                  {formatSold(deal.sold)
                    ? ` · đã bán ${formatSold(deal.sold)}`
                    : ""}
                </small>
                <strong>
                  <a
                    href={getAffiliateUrl(deal.productUrl)}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    onClick={() => recordDealClick(deal)}
                  >
                    {deal.name}
                  </a>
                </strong>
                <div>
                  <em>{formatPrice(deal.price)}</em>
                  {deal.originalPrice > deal.price && (
                    <s>{formatPrice(deal.originalPrice)}</s>
                  )}
                </div>
                <footer>
                  <b>₫ Hoàn {formatPrice(deal.cashback)}</b>
                  <a
                    href={getAffiliateUrl(deal.productUrl)}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    onClick={() => recordDealClick(deal)}
                  >
                    Mua ngay →
                  </a>
                </footer>
              </div>
            </article>
          ))}
        </div>
      </section>
      )}
      {/* Tạm thời ẩn phần Mã giảm giá nổi bật */}
      {false && (
        <section className="container block" id="coupons">
        {/* Hero banner section from preview.html */}
        <div className="coupon-hero">
          <div>
            <div className="brand">
              <span className="bag-logo">S</span> Shopee
            </div>
            <h2>
              Mã giảm giá <span>Shopee</span>
            </h2>
            <p className="hero-sub">
              Săn mã dễ dàng – mua sắm tiết kiệm – ưu tiên những mã hot nhất theo từng kênh.
            </p>
            <div className="benefits">
              <div className="benefit">
                <i>⚡</i>
                <span>Cập nhật mỗi ngày</span>
              </div>
              <div className="benefit">
                <i>✓</i>
                <span>Áp dụng nhanh</span>
              </div>
              <div className="benefit">
                <i>₫</i>
                <span>Tiết kiệm hơn</span>
              </div>
            </div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="coupon-float one">%</div>
            <div className="coupon-float two">%</div>
            <div className="coupon-float three">SALE</div>
            <div className="shop-bag">Shopee</div>
          </div>
        </div>

        <div className="preview-section-head">
          <div>
            <h2>🔥 Mã giảm giá nổi bật</h2>
          </div>
        </div>

        <div className="preview-tabs">
          {COUPON_TABS.map((t) => (
            <button
              key={t.key}
              className={`preview-tab ${couponTab === t.key ? "active" : ""}`}
              onClick={() => {
                setCouponTab(t.key);
                setShowAllCoupons(false);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="preview-grid" key={`coupons-${couponTab}-${showAllCoupons}`}>
          {displayedCoupons.slice(0, showAllCoupons ? undefined : 6).map((c, idx) => {
            const theme = getCardLogoAndTheme(c);
            const isSocial =
              c.category === "facebook" ||
              c.category === "instagram" ||
              c.category === "youtube" ||
              c.category === "social";

            return (
              <article
                className={`preview-card ${theme.cardClass} coupon-fade-in`}
                key={c.id}
                style={{ animationDelay: `${Math.min(idx * 30, 200)}ms` }}
              >
                <div className="preview-card-top">
                  <div className={`preview-logo ${theme.logoClass}`} aria-label={c.title}>
                    {theme.svg}
                  </div>
                  <div className="preview-card-info">
                    <div className="preview-card-title-wrap">
                      <h3>{c.title}</h3>
                      <span className="preview-tag">{theme.tag}</span>
                    </div>
                    <div className="sub">{c.subtitle || `${c.amount} ${c.unit}`}</div>
                  </div>
                </div>
                <div className="preview-meta">{c.condition}</div>
                {isSocial ? (
                  <button
                    type="button"
                    className="preview-cta"
                    onClick={() => {
                      pasteActionRef.current?.scrollIntoView({ behavior: homeScrollBehavior(), block: "center" });
                      pasteActionRef.current?.focus();
                      notify("⚡ Dán link vào ô trên rồi bấm Tính nhé");
                    }}
                  >
                    Lấy mã ngay <span>→</span>
                  </button>
                ) : (
                  <a
                    href={getAffiliateUrl(c.url || "https://shopee.vn/m/ma-giam-gia")}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="preview-cta"
                    onClick={() => {
                      if (c.code) {
                        navigator.clipboard?.writeText(c.code);
                        setCopiedCode(c.code);
                        notify(`✓ Đã copy mã ${c.code}`);
                        setTimeout(() => setCopiedCode(null), 3000);
                      }
                    }}
                  >
                    {copiedCode === c.code ? (
                      "✓ Đang mở Shopee"
                    ) : (
                      <>
                        {c.category === "vip" ? "Xem ưu đãi" : "Lấy mã ngay"} <span>→</span>
                      </>
                    )}
                  </a>
                )}
              </article>
            );
          })}
        </div>

        {displayedCoupons.length > 6 && (
          <div className="preview-more-wrap">
            <button
              type="button"
              className="preview-more-btn"
              onClick={() => setShowAllCoupons((prev) => !prev)}
            >
              {showAllCoupons ? (
                <>
                  Thu gọn bớt <span>↑</span>
                </>
              ) : (
                <>
                  Xem thêm {displayedCoupons.length - 6} mã khác <span>↓</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>
      )}
      <HomeDiscovery
        signedIn={Boolean(user)}
        accountPending={authPending}
        onStart={() => {
          pasteActionRef.current?.scrollIntoView({ behavior: homeScrollBehavior(), block: "center" });
          pasteActionRef.current?.focus({ preventScroll: true });
        }}
        onAccount={() => {
          if (user) openAccountDialog("orders");
          else void signInWithGoogle();
        }}
      />
      {buyOpen && (
        <div className="buy-overlay" onClick={() => setBuyOpen(false)}>
          <div className="buy-modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setBuyOpen(false)}>
              ✕
            </button>
            <span className="modal-badge">Lưu ý</span>
            <h3>Để không mất hoàn tiền</h3>
            <p>
              <span className="buy-sub-desktop">
                Đây là các lỗi thường gặp khiến đơn không được ghi nhận hoặc bị
                sàn từ chối.{" "}
              </span>
              <a href="#how" onClick={() => setBuyOpen(false)}>
                Xem hướng dẫn ▸
              </a>
            </p>
            <div className="buy-rules">
              {[
                "Không xoá sản phẩm khỏi giỏ hàng",
                "Không bấm link, banner hay video khác",
                "Chờ khoảng 10 giây sau khi mở app",
                "Không dùng trình duyệt ẩn danh",
                "Không tự mua qua tài khoản affiliate",
                "Không hủy, hoàn trả hàng",
              ].map((head) => (
                <div key={head}>
                  <b>✓</b>
                  <span>
                    <strong>{head}</strong>
                  </span>
                </div>
              ))}
            </div>
            <div className="buy-bottom">
              <div className="buy-actions">
                <button onClick={() => setBuyOpen(false)}>Đóng</button>
                <button
                  className="primary"
                  onClick={() => {
                    setBuyOpen(false);
                    const targetUrl = currentTrackedLink || (link ? getAffiliateUrl(link) : "https://shopee.vn");
                    const isMobileOrInApp = typeof navigator !== "undefined" && (
                      /iphone|ipad|ipod|android/i.test(navigator.userAgent) ||
                      /zalo|fbav|fban|tiktok/i.test(navigator.userAgent)
                    );
                    if (isMobileOrInApp) {
                      window.location.href = targetUrl;
                    } else {
                      window.open(targetUrl, "_blank", "noopener");
                    }
                    notify(`Đang chuyển tới ${result}...`);
                  }}
                >
                  <ShoppingCartIcon size={22} weight="duotone" aria-hidden="true" /> Mua ngay
                </button>
              </div>
            </div>
            <footer>
              Mở <strong>{result || "Shopee Mall"}</strong> trong tab mới · ghi nhận trong 24 giờ · nhận
              hoàn 10–15 ngày sau khi nhận hàng
            </footer>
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
            signOut();
          }}
          onNotify={notify}
        />
      )}
      <TopToast toast={topToast} onClose={() => setTopToast(null)} />
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
    </main>
  );
}
